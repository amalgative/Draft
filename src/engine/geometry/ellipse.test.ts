import { describe, expect, it } from "vitest";
import {
  closestOnEllipse,
  closestParamOnEllipse,
  ellipseBounds,
  ellipseFromAxes,
  ellipseLength,
  ellipsePointAt,
  ellipseSweep,
  ellipseTangentAt,
  ellipseTilt,
  flattenEllipse,
  isFullEllipse,
  majorRadius,
  minorRadius,
  paramAtDistance,
  paramOfPoint,
  paramOnEllipse,
  pointOnEllipse,
  QUADRANT_PARAMS,
  transformEllipse,
  angleAtParam,
  paramFromAngle,
  type Ellipse,
} from "./ellipse";
import { compose, fromTRS, IDENTITY, type Mat } from "./mat";
import { dist, normalizeAngle, pt, sub, TAU } from "./vec";

/**
 * Ellipse geometry (spec.md §5.6).
 *
 * The fixtures are deliberately ASYMMETRIC — a 2:1 ellipse tilted 30° off the
 * axes, off the origin. An axis-aligned one at the origin cannot tell a tilt
 * that was applied from one that was dropped, and cannot tell the major axis
 * from the minor: half the properties below hold trivially on it.
 */

/** 2:1, tilted 30°, centred away from the origin. */
const tilted = (): Ellipse => ({
  center: pt(7, -3),
  major: pt(10 * Math.cos(Math.PI / 6), 10 * Math.sin(Math.PI / 6)),
  ratio: 0.5,
});

/** The same shape as an arc over the first quadrant of parameter space. */
const tiltedArc = (): Ellipse => ({ ...tilted(), startParam: 0, endParam: Math.PI / 2 });

const near = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(tol);

describe("the shape it stores", () => {
  it("reads its radii and tilt back off the major axis VECTOR", () => {
    const e = tilted();
    near(majorRadius(e), 10);
    near(minorRadius(e), 5);
    near(ellipseTilt(e), Math.PI / 6);
  });

  it("puts parameter 0 at the major axis endpoint and π/2 at the minor's", () => {
    const e = tilted();
    // Not the compass points: on a tilted ellipse the axis ends are off-axis,
    // which is the whole reason parameters are not angles.
    expect(ellipsePointAt(e, 0)).toEqual({
      x: 7 + 10 * Math.cos(Math.PI / 6),
      y: -3 + 10 * Math.sin(Math.PI / 6),
    });
    const q = ellipsePointAt(e, Math.PI / 2);
    near(dist(e.center, q), 5);
  });

  it("distinguishes a PARAMETER from the ANGLE everywhere but the axes", () => {
    // The two coincide only on a circle and at the axis ends. A consumer that
    // treated one as the other would be right in exactly the four places a test
    // is most likely to check.
    const e = { center: pt(0, 0), major: pt(10, 0), ratio: 0.5 };
    near(angleAtParam(e, 0), 0);
    near(angleAtParam(e, Math.PI / 2), Math.PI / 2);
    // At parameter 45° the point is (7.07, 3.54) — an angle of 26.6°, not 45.
    near(angleAtParam(e, Math.PI / 4), Math.atan2(5 * Math.SQRT1_2, 10 * Math.SQRT1_2));
    expect(angleAtParam(e, Math.PI / 4)).not.toBeCloseTo(Math.PI / 4, 3);
  });

  it("converts angle and parameter back and forth, in every quadrant", () => {
    // The command and the palette both go through this pair, so a one-way error
    // would show up as an arc whose typed end angle is not where it lands.
    const e = tilted();
    for (const p of [0.3, 1.9, 3.4, 4.4, 6.0]) {
      near(paramFromAngle(e, angleAtParam(e, p)), p);
    }
    // And the ANGLE really is the direction of the point in the ellipse's frame.
    for (const p of [0.7, 2.5, 5.2]) {
      const local = paramOfPoint({ center: pt(0, 0), major: pt(1, 0), ratio: 1 },
        sub(ellipsePointAt(e, p), e.center));
      near(normalizeAngle(angleAtParam(e, p) + ellipseTilt(e)), local, 1e-9);
    }
  });

  it("recovers the parameter of a point ON the curve", () => {
    const e = tilted();
    for (const p of [0.3, 1.9, 4.4, 6.0]) {
      near(paramOfPoint(e, ellipsePointAt(e, p)), p);
    }
  });

  it("reads coincident parameters as a FULL ellipse, never a zero sweep", () => {
    // The rule `arcSweep` follows, and for the same reason — a curve with no
    // extent is not something any command should produce.
    expect(isFullEllipse({ ...tilted(), startParam: 1, endParam: 1 })).toBe(true);
    near(ellipseSweep({ ...tilted(), startParam: 1, endParam: 1 }), TAU);
    near(ellipseSweep(tilted()), TAU);
    near(ellipseSweep(tiltedArc()), Math.PI / 2);
  });

  it("sweeps CCW through the far side when end is BEHIND start", () => {
    const e: Ellipse = { ...tilted(), startParam: 3, endParam: 1 };
    near(ellipseSweep(e), TAU - 2);
    expect(paramOnEllipse(e, 5)).toBe(true);
    expect(paramOnEllipse(e, 2)).toBe(false);
  });
});

describe("building one from an axis and a distance (§5.6)", () => {
  it("takes the picked axis as the MAJOR when it is the longer", () => {
    const e = ellipseFromAxes(pt(2, 1), pt(12, 1), 3)!;
    near(majorRadius(e), 10);
    near(minorRadius(e), 3);
    near(ellipseTilt(e), 0);
  });

  it("SWAPS when the picks described the minor axis", () => {
    // §5.6: "the user's first two picks may describe the MINOR axis, so the axes
    // must be sorted on commit." Stored unsorted the ratio would exceed 1, and
    // every consumer reads such an ellipse inside out.
    const e = ellipseFromAxes(pt(0, 0), pt(3, 0), 10)!;
    near(majorRadius(e), 10);
    near(minorRadius(e), 3);
    expect(e.ratio).toBeLessThanOrEqual(1);
  });

  it("puts the swapped major axis PERPENDICULAR to the one that was picked", () => {
    // The whole point of the swap: the shape is the same ellipse either way, so
    // the long axis has to end up across the short one. A swapped axis left
    // pointing along the picked direction would be a DIFFERENT ellipse — one
    // whose long axis lies where the drafter put the short one.
    const picked = pt(3, 4); // 3-4-5, so nothing lines up with an axis
    const e = ellipseFromAxes(pt(0, 0), picked, 10)!;
    near(e.major.x * picked.x + e.major.y * picked.y, 0, 1e-9);
    // And the picked point is still ON the curve — it is the minor axis end.
    expect(dist(picked, closestOnEllipse(e, picked))).toBeLessThan(1e-9);
  });

  it("REFUSES a degenerate axis rather than collapsing the math", () => {
    // §5.6: "a second axis distance of 0 must be rejected or gracefully degraded
    // to a line — never allowed to collapse the math."
    expect(ellipseFromAxes(pt(0, 0), pt(10, 0), 0)).toBeNull();
    expect(ellipseFromAxes(pt(0, 0), pt(0, 0), 5)).toBeNull();
    expect(ellipseFromAxes(pt(0, 0), pt(10, 0), -2)).toBeNull();
  });
});

describe("the tangent", () => {
  it("is perpendicular to the major axis at the major axis endpoint", () => {
    const e = tilted();
    const t = ellipseTangentAt(e, 0);
    near(t.x * e.major.x + t.y * e.major.y, 0);
  });

  it("points along the CCW sweep", () => {
    // Stepping a little past the parameter must move roughly along the tangent.
    const e = tilted();
    for (const p of [0.4, 2.2, 5.1]) {
      const t = ellipseTangentAt(e, p);
      const ahead = ellipsePointAt(e, p + 1e-4);
      const here = ellipsePointAt(e, p);
      expect(t.x * (ahead.x - here.x) + t.y * (ahead.y - here.y)).toBeGreaterThan(0);
    }
  });
});

describe("the bounding box", () => {
  it("reaches PAST the axis endpoints on a tilted ellipse", () => {
    // The failure this guards is silent: an R-tree box that stops at the axes
    // loses geometry from selections and snaps exactly where the curve bulges.
    const e = tilted();
    const b = ellipseBounds(e);
    // Closed form for a rotated ellipse: half-extent = hypot(a·cos t, b·sin t).
    const t = Math.PI / 6;
    near(b.maxX - e.center.x, Math.hypot(10 * Math.cos(t), 5 * Math.sin(t)));
    near(b.maxY - e.center.y, Math.hypot(10 * Math.sin(t), 5 * Math.cos(t)));
    // And that is genuinely bigger than the axis endpoints alone would give.
    expect(b.maxX - e.center.x).toBeGreaterThan(10 * Math.cos(t) + 1e-6);
  });

  it("bounds an ARC by its sweep, not by the whole ellipse", () => {
    const e = tiltedArc();
    const b = ellipseBounds(e);
    const full = ellipseBounds(tilted());
    expect(b.minX).toBeGreaterThan(full.minX);
    // Every sampled point is inside, and the box is tight against them.
    let maxY = -Infinity;
    for (let i = 0; i <= 200; i++) {
      const q = ellipsePointAt(e, (Math.PI / 2) * (i / 200));
      expect(q.x).toBeGreaterThanOrEqual(b.minX - 1e-9);
      expect(q.x).toBeLessThanOrEqual(b.maxX + 1e-9);
      maxY = Math.max(maxY, q.y);
    }
    near(b.maxY, maxY, 1e-3);
  });

  it("includes an extreme that lies INSIDE the sweep", () => {
    // A half-ellipse spanning the top: the y extreme is interior to it, so a
    // box built from the endpoints alone would be flat.
    const e: Ellipse = { center: pt(0, 0), major: pt(10, 0), ratio: 0.5, startParam: 0, endParam: Math.PI };
    const b = ellipseBounds(e);
    near(b.maxY, 5);
    near(b.minY, 0);
  });
});

describe("the nearest point", () => {
  it("is NOT the radial point — the difference is the whole reason for Newton", () => {
    // On a 2:1 ellipse, the foot of the perpendicular from a point out to the
    // side is most of a quadrant from where a radial guess lands.
    const e: Ellipse = { center: pt(0, 0), major: pt(10, 0), ratio: 0.5 };
    const p = pt(9, 9);
    const radial = ellipsePointAt(e, paramOfPoint(e, p));
    const nearest = closestOnEllipse(e, p);
    expect(dist(p, nearest)).toBeLessThan(dist(p, radial) - 1e-3);
  });

  it("beats every sampled point on the curve", () => {
    const e = tilted();
    for (const p of [pt(20, 10), pt(7, -3.0001), pt(-5, -12), pt(7.5, 0)]) {
      const best = dist(p, closestOnEllipse(e, p));
      for (let i = 0; i < 720; i++) {
        expect(best).toBeLessThanOrEqual(dist(p, ellipsePointAt(e, (TAU * i) / 720)) + 1e-6);
      }
    }
  });

  it("meets the curve at a RIGHT ANGLE, which is what nearest means", () => {
    const e = tilted();
    const p = pt(22, 6);
    const t = closestParamOnEllipse(e, p);
    const on = ellipsePointAt(e, t);
    const tan = ellipseTangentAt(e, t);
    near((p.x - on.x) * tan.x + (p.y - on.y) * tan.y, 0, 1e-6);
  });

  it("falls back to an END when the foot is outside an arc's sweep", () => {
    const e = tiltedArc();
    // A point beyond the start end: the perpendicular foot is off the sweep.
    const p = ellipsePointAt(tilted(), -0.5);
    const q = closestOnEllipse(e, pt(p.x * 1.2, p.y * 1.2));
    expect(dist(q, ellipsePointAt(e, 0))).toBeLessThan(1e-6);
  });
});

describe("hit testing", () => {
  it("accepts points on the curve and rejects points off it", () => {
    const e = tilted();
    expect(pointOnEllipse(e, ellipsePointAt(e, 1.3), 1e-6)).toBe(true);
    expect(pointOnEllipse(e, pt(7, -3), 1e-6)).toBe(false); // the centre
  });

  it("rejects a point on the ELLIPSE but off the ARC", () => {
    const e = tiltedArc();
    expect(pointOnEllipse(e, ellipsePointAt(e, 0.5), 1e-6)).toBe(true);
    expect(pointOnEllipse(e, ellipsePointAt(e, 3), 1e-6)).toBe(false);
  });

  it("accepts a point a hair BEFORE the start, within tolerance", () => {
    // The sweep test is done in parameter space, where "just before the start"
    // is `2π − ε` rather than `−ε`. Without the wraparound arm a pick landing a
    // rounding error outside the start endpoint misses the entity entirely —
    // which a drafter experiences as an arc whose end cannot be selected.
    const e = tiltedArc();
    expect(paramOnEllipse(e, TAU - 1e-7, 1e-6)).toBe(true);
    expect(paramOnEllipse(e, TAU - 1e-3, 1e-6)).toBe(false);
  });
});

describe("length and distance along", () => {
  it("gives the circle's circumference when the ratio is 1", () => {
    // The one case with a closed form, which is what makes it worth checking:
    // quadrature that was subtly wrong would still look plausible on an ellipse.
    near(ellipseLength({ center: pt(3, 4), major: pt(0, 7), ratio: 1 }), TAU * 7, 1e-9);
  });

  it("matches Ramanujan's approximation on a real ellipse", () => {
    const a = 10;
    const b = 5;
    const h = ((a - b) * (a - b)) / ((a + b) * (a + b));
    const ramanujan = Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
    // Ramanujan's second approximation is good to ~1e-5 relative here, so this
    // pins the quadrature to well inside its own error.
    expect(Math.abs(ellipseLength(tilted()) - ramanujan) / ramanujan).toBeLessThan(1e-4);
  });

  it("agrees with a dense chord sum", () => {
    let sum = 0;
    const e = tilted();
    for (let i = 0; i < 20000; i++) {
      sum += dist(ellipsePointAt(e, (TAU * i) / 20000), ellipsePointAt(e, (TAU * (i + 1)) / 20000));
    }
    expect(Math.abs(ellipseLength(e) - sum) / sum).toBeLessThan(1e-6);
  });

  it("steps by DISTANCE, not by parameter — they are different points", () => {
    // The visible bug this prevents: DIVIDE by equal parameter bunches points
    // where the curve moves slowest, which on a 2:1 ellipse is obvious.
    const e = tilted();
    const total = ellipseLength(e);
    const half = paramAtDistance(e, total / 2);
    near(half, Math.PI, 1e-6); // exact by symmetry
    const quarterByDistance = paramAtDistance(e, total / 4);
    near(quarterByDistance, Math.PI / 2, 1e-6);

    // A third of the way is NOT a third of the parameter.
    const third = paramAtDistance(e, total / 3);
    expect(Math.abs(third - TAU / 3)).toBeGreaterThan(0.05);
    near(ellipseLength({ ...e, startParam: 0, endParam: third }), total / 3, 1e-6);
  });

  it("clamps rather than running off the end of an arc", () => {
    const e = tiltedArc();
    near(paramAtDistance(e, -5), 0);
    near(paramAtDistance(e, 1e6), Math.PI / 2);
  });

  it("converges on SLIVER arcs, where plain Newton walks off the curve", () => {
    // Newton's step is `error / speed`, and near the ends of the major axis of
    // a very flat ellipse the speed is the MINOR radius — three orders of
    // magnitude shorter than the length being measured. The step is then far
    // too long, the iteration leaves the sweep, and it converges to a parameter
    // on another lap. DIVIDE would silently place its points somewhere else.
    //
    // These fixtures came from FUZZING rather than from reasoning: 20,000
    // random ellipse-arcs and distances, of which plain Newton got 25 wrong —
    // by 20-odd world units, not by a rounding error. None of them is
    // pathological; a 4000:1 ellipse is a shallow arch, and the failures fall
    // at ordinary fractions along it.
    const slivers: Ellipse[] = [
      { center: pt(0, 0), major: pt(4.725, 8.564), ratio: 0.000439, startParam: 5.975, endParam: 11.74 },
      { center: pt(0, 0), major: pt(21.929, 7.019), ratio: 0.000225, startParam: 2.728, endParam: 5.522 },
      { center: pt(0, 0), major: pt(1.435, 6.916), ratio: 0.00032, startParam: 6.048, endParam: 8.173 },
    ];
    const fractions = [0.0473, 0.1482, 0.1335];
    slivers.forEach((sliver, i) => {
      const total = ellipseLength(sliver);
      const p = paramAtDistance(sliver, total * fractions[i]);
      near(ellipseLength({ ...sliver, endParam: p }), total * fractions[i], 1e-6 * total);
    });
  });
});

describe("flattening", () => {
  it("stays within tolerance of the true curve", () => {
    const e = tilted();
    const points = flattenEllipse(e, 0.01);
    // Every chord midpoint must be within tolerance of the curve — the sagitta
    // is where a subdivision that is too coarse shows up.
    for (let i = 0; i < points.length - 1; i++) {
      const m = pt((points[i].x + points[i + 1].x) / 2, (points[i].y + points[i + 1].y) / 2);
      expect(dist(m, closestOnEllipse(e, m))).toBeLessThanOrEqual(0.01 + 1e-9);
    }
  });

  it("subdivides MORE finely for a tighter tolerance", () => {
    expect(flattenEllipse(tilted(), 0.001).length).toBeGreaterThan(
      flattenEllipse(tilted(), 0.1).length,
    );
  });

  it("spans exactly the arc's sweep, ends included", () => {
    const e = tiltedArc();
    const points = flattenEllipse(e, 0.01);
    expect(dist(points[0], ellipsePointAt(e, 0))).toBeLessThan(1e-9);
    expect(dist(points[points.length - 1], ellipsePointAt(e, Math.PI / 2))).toBeLessThan(1e-9);
  });
});

describe("through an affine transform", () => {
  const sample = (e: Ellipse, n = 64) =>
    Array.from({ length: n }, (_, i) => ellipsePointAt(e, (TAU * i) / n));

  /** Does the transformed ellipse pass through the images of the originals? */
  const agrees = (e: Ellipse, m: Mat) => {
    const out = transformEllipse(e, m);
    for (const p of sample(e)) {
      const image = pt(p.x * m.a + p.y * m.c + m.e, p.x * m.b + p.y * m.d + m.f);
      expect(dist(image, closestOnEllipse(out, image))).toBeLessThan(1e-6);
    }
    return out;
  };

  it("is unchanged by the identity", () => {
    const out = transformEllipse(tilted(), IDENTITY);
    near(majorRadius(out), 10);
    near(out.ratio, 0.5);
  });

  it("carries a rotation into the major axis vector", () => {
    const out = agrees(tilted(), fromTRS(pt(0, 0), Math.PI / 3, 1));
    near(ellipseTilt(out), Math.PI / 6 + Math.PI / 3);
    near(majorRadius(out), 10);
  });

  it("scales UNIFORMLY without changing the ratio", () => {
    const out = agrees(tilted(), fromTRS(pt(4, 4), 0, 3));
    near(majorRadius(out), 30);
    near(out.ratio, 0.5);
  });

  it("finds the new AXES under a non-uniform scale", () => {
    // The case the whole construction exists for: the images of the two axes
    // are conjugate diameters and are no longer perpendicular, so they are not
    // the answer. Squashing a TILTED 2:1 ellipse 3× in x is the arrangement
    // where taking them as the answer is visibly wrong.
    const m: Mat = { a: 3, b: 0, c: 0, d: 1, e: 0, f: 0 };
    const out = agrees(tilted(), m);
    // Axes are perpendicular by construction; the check that matters is that
    // the curve is right, which `agrees` did. Pin the extent too.
    const b = ellipseBounds(out);
    const src = ellipseBounds(tilted());
    near(b.maxX - b.minX, (src.maxX - src.minX) * 3, 1e-6);
    near(b.maxY - b.minY, src.maxY - src.minY, 1e-6);
  });

  it("turns a CIRCLE in a block definition into a real ellipse", () => {
    // §7.4's non-uniform INSERT, which is why an ellipse has to be a primitive:
    // flattening here would cost the centre snap on every scaled block.
    const circle: Ellipse = { center: pt(0, 0), major: pt(4, 0), ratio: 1 };
    const out = transformEllipse(circle, { a: 2, b: 0, c: 0, d: 1, e: 0, f: 0 });
    near(majorRadius(out), 8);
    near(minorRadius(out), 4);
  });

  it("composes: two transforms applied in turn equal their composition", () => {
    const m1 = fromTRS(pt(3, 1), 0.4, 2);
    const m2 = fromTRS(pt(-2, 5), -1.1, 0.5);
    const stepwise = transformEllipse(transformEllipse(tilted(), m1), m2);
    const once = transformEllipse(tilted(), compose(m1, m2));
    near(majorRadius(stepwise), majorRadius(once));
    near(stepwise.ratio, once.ratio);
    expect(dist(stepwise.center, once.center)).toBeLessThan(1e-9);
  });

  it("keeps an ARC's endpoints on the same physical points", () => {
    const e = tiltedArc();
    const m = fromTRS(pt(5, -2), 0.7, 1.5);
    const out = transformEllipse(e, m);
    const image = (p: { x: number; y: number }) =>
      pt(p.x * m.a + p.y * m.c + m.e, p.x * m.b + p.y * m.d + m.f);
    expect(dist(ellipsePointAt(out, out.startParam!), image(ellipsePointAt(e, 0)))).toBeLessThan(1e-6);
    expect(
      dist(ellipsePointAt(out, out.endParam!), image(ellipsePointAt(e, Math.PI / 2))),
    ).toBeLessThan(1e-6);
    near(ellipseSweep(out), Math.PI / 2, 1e-6);
  });

  it("SWAPS an arc's endpoints under a mirror, keeping the sweep CCW", () => {
    // A reflection reverses the parameter direction. Carried across unchanged,
    // the mirrored arc would sweep the complementary 270° — the long way round
    // the ellipse, which is the classic mirror bug in visible form.
    const e = tiltedArc();
    const m: Mat = { a: -1, b: 0, c: 0, d: 1, e: 0, f: 0 }; // mirror in x
    const out = transformEllipse(e, m);
    near(ellipseSweep(out), Math.PI / 2, 1e-6);
    const image = (p: { x: number; y: number }) => pt(-p.x, p.y);
    // The mirrored START point is now the END.
    expect(dist(ellipsePointAt(out, out.endParam!), image(ellipsePointAt(e, 0)))).toBeLessThan(1e-6);
  });

  it("collapses to nothing under a SINGULAR transform rather than producing NaN", () => {
    const flat: Mat = { a: 1, b: 0, c: 1, d: 0, e: 0, f: 0 }; // rank 1
    const out = transformEllipse({ center: pt(0, 0), major: pt(0, 0), ratio: 1 }, flat);
    expect(Number.isFinite(out.major.x)).toBe(true);
    expect(Number.isFinite(out.ratio)).toBe(true);
  });
});

describe("the quadrants a drafter snaps to", () => {
  it("are the ends of the AXES, not the compass points of the box", () => {
    // On a tilted ellipse the two differ, and the axis ends are a property of
    // the shape rather than of the coordinate system it was drawn in.
    const e = tilted();
    const b = ellipseBounds(e);
    const quads = QUADRANT_PARAMS.map((p) => ellipsePointAt(e, p));
    near(dist(e.center, quads[0]), 10);
    near(dist(e.center, quads[1]), 5);
    expect(quads[0].x).toBeLessThan(b.maxX - 1e-6); // strictly inside in x
  });
});
