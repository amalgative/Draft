import { describe, expect, it } from "vitest";
import { curvesOf } from "./curveIntersect";
import { curvatureAt, nearestOnCurve, offsetCurveAsSpline, sideOfCurve } from "./offsetCurve";
import { closestOnEllipse, ellipsePointAt, type Ellipse } from "./ellipse";
import { closestOnSpline, splineAt, type Spline } from "./spline";
import { makeEllipse, makeSpline } from "../scene/entity";
import { dist, pt, TAU, type Point } from "./vec";

/**
 * Offsetting a curve that has no offset of its own kind (spec.md §6.7, §5.6,
 * §5.8) — the approximation, and the two ways it can fail.
 *
 * **The claim under test is a DISTANCE, everywhere.** Almost any plausible-
 * looking construction — moving the fit points, scaling an ellipse's axes,
 * offsetting a coarse tessellation — produces a curve that is the right distance
 * away at the sample points and wrong between them. So every accuracy test here
 * measures the RESULT at parameters the fit never saw, against the true source
 * curve.
 *
 * Fixtures are tilted and 2:1 or worse for the usual reason: a circle cannot
 * tell a correct offset from one that scaled the wrong axis, and an axis-aligned
 * shape cannot tell a normal from a coordinate direction.
 */

const ELL: Ellipse = {
  center: pt(7, -3),
  major: pt(10 * Math.cos(Math.PI / 6), 10 * Math.sin(Math.PI / 6)),
  ratio: 0.5,
};

const ellipseCurve = (e: Ellipse) => curvesOf(makeEllipse("e", e, "0"))[0];
const splineCurveOf = (s: Spline) => curvesOf(makeSpline("s", s, "0"))[0];

const ok = (r: ReturnType<typeof offsetCurveAsSpline>): Spline => {
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  return r.spline;
};
const refusal = (r: ReturnType<typeof offsetCurveAsSpline>): string => {
  if (r.ok) throw new Error("expected a refusal");
  return r.reason;
};

/** The largest offset the refusal says would have worked. */
function limitIn(reason: string): number {
  const m = /is (\S+)\.$/.exec(reason.trim());
  if (!m) throw new Error(`no limit in: ${reason}`);
  return Number(m[1]);
}

/** The largest error over the whole result, measured against the true source. */
function worstError(out: Spline, nearest: (p: Point) => Point, expected: number): number {
  let worst = 0;
  for (let i = 0; i <= 200; i++) {
    const p = splineAt(out, i / 200);
    worst = Math.max(worst, Math.abs(dist(p, nearest(p)) - expected));
  }
  return worst;
}

describe("the approximation", () => {
  it("is the right distance from the ellipse EVERYWHERE, not just at its points", () => {
    const out = ok(offsetCurveAsSpline(ellipseCurve(ELL), -2, true));
    expect(worstError(out, (p) => closestOnEllipse(ELL, p), 2)).toBeLessThan(0.005);
  });

  it("holds that accuracy on a FLAT ellipse, where the curvature varies 100-fold", () => {
    // A 10:1 ellipse's radius of curvature runs from 0.1 to 100 around one
    // quadrant. A fixed sample count tuned on a round one is visibly wrong here;
    // this is what the measure-and-subdivide loop exists for.
    const flat: Ellipse = { ...ELL, ratio: 0.1 };
    const out = ok(offsetCurveAsSpline(ellipseCurve(flat), -1.5, true));
    expect(worstError(out, (p) => closestOnEllipse(flat, p), 1.5)).toBeLessThan(0.01);
  });

  it("is the right distance from a spline everywhere", () => {
    const src: Spline = {
      points: [pt(0, 0), pt(10, 8), pt(14, -2), pt(30, 4), pt(33, 12)],
      closed: false,
    };
    const out = ok(offsetCurveAsSpline(splineCurveOf(src), 1.5, false));
    expect(worstError(out, (p) => closestOnSpline(src, p), 1.5)).toBeLessThan(0.01);
  });

  it("offsets to the LEFT for a positive distance and the right for a negative one", () => {
    // The sign test the distance tests cannot make: a normal flipped in both the
    // fit and the check would still measure the right distance.
    const c = ellipseCurve(ELL);
    // The ellipse is traversed CCW, so its left normal points INWARD.
    const inward = ok(offsetCurveAsSpline(c, 2, true));
    const outward = ok(offsetCurveAsSpline(c, -2, true));
    for (const p of inward.points) expect(dist(p, ELL.center)).toBeLessThan(10);
    let anyBeyond = false;
    for (const p of outward.points) if (dist(p, ELL.center) > 10) anyBeyond = true;
    expect(anyBeyond).toBe(true);
  });

  it("closes a closed source and leaves an open one open, with its ends PINNED", () => {
    const closed = ok(offsetCurveAsSpline(ellipseCurve(ELL), -2, true));
    expect(closed.closed).toBe(true);
    // A closed curve must not repeat its first point: the C² solve would divide
    // by that zero-length span and hand back a curve of NaNs.
    expect(dist(closed.points[0], closed.points[closed.points.length - 1])).toBeGreaterThan(1e-6);

    const arc: Ellipse = { ...ELL, startParam: 0.3, endParam: 2.1 };
    const open = ok(offsetCurveAsSpline(ellipseCurve(arc), -2, false));
    expect(open.closed).toBe(false);
    // The offset is parallel, so it leaves at the source's own bearing. Natural
    // ends would assume zero curvature there and bend away from the true offset.
    const c = ellipseCurve(arc);
    const d0 = c.deriv(0);
    expect(open.startTangent).toBeCloseTo(Math.atan2(d0.y, d0.x), 9);
    const d1 = c.deriv(1);
    expect(open.endTangent).toBeCloseTo(Math.atan2(d1.y, d1.x), 9);
  });

  it("spaces its points evenly ALONG THE OFFSET, not evenly in the parameter", () => {
    // The decision the whole fit rests on. §5.8's spline gives every span the
    // same parameter step whatever the points are, so the points have to be
    // placed where that assumption holds. Uniform in the ellipse's own parameter
    // — the obvious choice, and free — would put chords ten times longer on this
    // curve's flanks than at its ends.
    const flat = ok(offsetCurveAsSpline(ellipseCurve({ ...ELL, ratio: 0.1 }), -1.5, true));
    const chords: number[] = [];
    for (let i = 0; i < flat.points.length; i++) {
      chords.push(dist(flat.points[i], flat.points[(i + 1) % flat.points.length]));
    }
    expect(Math.max(...chords) / Math.min(...chords)).toBeLessThan(1.05);
  });

  it("costs points in proportion to how hard the curve is, and stays bounded", () => {
    const round = ok(offsetCurveAsSpline(ellipseCurve({ ...ELL, ratio: 1 }), -2, true));
    const flat = ok(offsetCurveAsSpline(ellipseCurve({ ...ELL, ratio: 0.1 }), -1.5, true));
    const needle = ok(offsetCurveAsSpline(ellipseCurve({ ...ELL, ratio: 0.025 }), -0.5, true));
    expect(round.points.length).toBeLessThan(flat.points.length);
    expect(flat.points.length).toBeLessThan(needle.points.length);
    // Bounded: a curve that cannot be fitted to tolerance stops rather than
    // subdividing until the drawing is unusable.
    expect(needle.points.length).toBeLessThanOrEqual(256);
  });
});

describe("the offsets that do not exist", () => {
  it("refuses when the curve bends tighter than the distance, and says how far it can go", () => {
    // The tightest bend of an a × b ellipse is at the ends of the MAJOR axis,
    // where the radius of curvature is b²/a — here 25/10 = 2.5.
    const c = ellipseCurve(ELL);
    expect(offsetCurveAsSpline(c, 2.4, true).ok).toBe(true);
    const reason = refusal(offsetCurveAsSpline(c, 2.6, true));
    expect(reason).toMatch(/cross itself/);
    expect(limitIn(reason)).toBeCloseTo(2.5, 6);
  });

  it("finds a tight bend that falls BETWEEN two scan samples", () => {
    // The curvature peak of a 40:1 ellipse spans a few thousandths of the
    // parameter. A scan that only looked at its samples would report every one
    // of them comfortably safe and emit a knotted curve.
    const needle: Ellipse = { ...ELL, ratio: 0.025 };
    // b²/a = 0.0625/10 = 0.00625.
    const reason = refusal(offsetCurveAsSpline(ellipseCurve(needle), 0.01, true));
    // Reported to six significant figures rather than four decimals: at this
    // scale a fixed-decimal message would say the limit is zero.
    expect(limitIn(reason)).toBeCloseTo(0.00625, 8);
  });

  it("refuses a distance that only a REFINED minimum can see is too far", () => {
    // The scan alone reports the tightest bend it happened to LAND on, which on
    // this arc is 0.0090% shallower than the true one. Every distance in that
    // band is accepted and emits a curve with a cusp in it — too small a loop
    // for the self-crossing chords to catch, so nothing downstream would notice.
    // The arc is placed so its curvature peak (param 0) falls between samples.
    const arc: Ellipse = { ...ELL, ratio: 0.1, startParam: -0.3, endParam: 0.7 };
    const c = ellipseCurve(arc);
    const trueLimit = (10 * 0.1) ** 2 / 10; // b²/a
    expect(offsetCurveAsSpline(c, trueLimit * 0.999, false).ok).toBe(true);
    const reason = refusal(offsetCurveAsSpline(c, trueLimit * 1.00005, false));
    expect(limitIn(reason)).toBeCloseTo(trueLimit, 8);
  });

  it("never degenerates offsetting AWAY from the curvature, however far", () => {
    // Outward, the offset of a convex curve is always well-formed: the factor
    // 1 − mκ only grows. A test that refused on magnitude alone would fail here.
    expect(offsetCurveAsSpline(ellipseCurve(ELL), -1000, true).ok).toBe(true);
  });

  it("refuses a curve that crosses its own offset far from any tight bend", () => {
    // A long U, wide and gently rounded at the bottom (radius ≈ 6) and only 3
    // across at the top. Offsetting inward by 2 brings the two arms 4 closer, so
    // they cross near the ends — while every point on the curve bends no tighter
    // than 6. No local test can see this one.
    const u: Spline = {
      points: [
        pt(-1.5, 30),
        pt(-3, 20),
        pt(-5.5, 10),
        pt(-6, 2),
        pt(0, -4),
        pt(6, 2),
        pt(5.5, 10),
        pt(3, 20),
        pt(1.5, 30),
      ],
      closed: false,
    };
    const c = splineCurveOf(u);
    // The local test really does pass: nothing bends tighter than the offset.
    for (let i = 0; i <= 100; i++) expect(1 - 2 * curvatureAt(c, i / 100)).toBeGreaterThan(0);
    const reason = refusal(offsetCurveAsSpline(c, 2, false));
    expect(reason).toMatch(/doubles back/);
    // And a smaller offset through the same corridor is fine.
    expect(offsetCurveAsSpline(c, 1, false).ok).toBe(true);
  });

  it("refuses a zero distance rather than returning the curve itself", () => {
    expect(refusal(offsetCurveAsSpline(ellipseCurve(ELL), 0, true))).toMatch(/greater than zero/);
  });
});

describe("curvature", () => {
  it("is signed: positive turning left, negative turning right", () => {
    // A CCW ellipse turns left everywhere, so its curvature is positive
    // everywhere — which is what makes the left normal the inward one.
    const c = ellipseCurve(ELL);
    for (let i = 0; i < 20; i++) expect(curvatureAt(c, i / 20)).toBeGreaterThan(0);
    const cw: Ellipse = { ...ELL, ratio: -0.5 };
    const back = ellipseCurve(cw);
    for (let i = 0; i < 20; i++) expect(curvatureAt(back, i / 20)).toBeLessThan(0);
  });

  it("gives 1/r on a circle of radius r, whatever the parameterisation", () => {
    const round: Ellipse = { center: pt(2, 5), major: pt(0, 4), ratio: 1 };
    const c = ellipseCurve(round);
    for (let i = 0; i < 8; i++) expect(curvatureAt(c, i / 8)).toBeCloseTo(0.25, 9);
  });
});

describe("the pick: which side, and how far", () => {
  it("reports the side against the NEAREST point, not an end", () => {
    const c = ellipseCurve(ELL);
    // Inside a CCW curve is to its left.
    expect(sideOfCurve(c, ELL.center)).toBe(1);
    expect(sideOfCurve(c, pt(60, 60))).toBe(-1);
  });

  it("has NO side for a pick on the curve", () => {
    const c = ellipseCurve(ELL);
    expect(sideOfCurve(c, ellipsePointAt(ELL, 1.234))).toBe(0);
  });

  it("measures the perpendicular distance for Through mode", () => {
    // Taken along the true normal at a known parameter, so the answer is exactly
    // the distance moved — the check a radial approximation would fail on a 2:1
    // ellipse, where the radial direction is nowhere near the normal.
    const c = ellipseCurve(ELL);
    const u = 0.31;
    const on = c.at(u);
    const d = c.deriv(u);
    const n = Math.hypot(d.x, d.y);
    const probe = pt(on.x + (-d.y / n) * 1.75, on.y + (d.x / n) * 1.75);
    expect(nearestOnCurve(c, probe).distance).toBeCloseTo(1.75, 6);
    expect(dist(nearestOnCurve(c, probe).point, on)).toBeLessThan(1e-6);
  });

  it("finds the nearest point on the far side of a closed curve", () => {
    // A pick just outside the flank of a flat ellipse is nearest a point most of
    // a quadrant from the radial one; a sample-then-refine search has to bracket
    // the right minimum rather than the first one it meets.
    const flat: Ellipse = { ...ELL, ratio: 0.15 };
    const c = ellipseCurve(flat);
    const probe = ellipsePointAt(flat, TAU * 0.8);
    const found = nearestOnCurve(c, pt(probe.x + 0.4, probe.y - 0.3));
    expect(found.distance).toBeCloseTo(0.5, 1);
  });
});
