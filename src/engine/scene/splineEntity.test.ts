import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import {
  entityBounds,
  flatten,
  gripPoints,
  hitTest,
  intersectsBox,
  makeLine,
  makeSpline,
  splineOf,
  type SplineEntity,
  type FitPointSpline,
} from "./entity";
import { closestOnSpline, splineAt, splineMidpoint, splineSpans } from "../geometry/spline";
import { mirrorEntity, rotateEntity, scaleEntity, translateEntity } from "../geometry/transform";
import { applyGripStretch, gripRoles } from "../geometry/gripEdit";
import { boxCapture, stretchEntity } from "../geometry/stretch";
import { extendEntity, trimEntity } from "../geometry/trim";
import { offsetEntity } from "../geometry/offset";
import { profileRefusal } from "./profile";
import { pathRefusal } from "./sweep";
import { ucsFromObject } from "./ucs";
import { findSnap, DEFAULT_SNAPS, type SnapSettings } from "../snap/snap";
import { editableFields } from "./properties";
import { dist, pt } from "../geometry/vec";

/**
 * The SPLINE entity through the switches that had to grow a case for it
 * (spec.md §5.8, §14 gap 5).
 *
 * The kernel maths is `geometry/spline.test.ts`; this is what each CONSUMER
 * decided — including the three that refuse, which are as much a decision as the
 * ones that answer.
 *
 * Fixtures are unevenly spaced and asymmetric on purpose: an evenly spaced row
 * makes several of these pass whether or not the curve was consulted at all.
 */

const points = () => [pt(0, 0), pt(10, 8), pt(14, -2), pt(30, 4), pt(33, 12)];

const ent = (over: Partial<SplineEntity> = {}): SplineEntity => ({
  ...makeSpline("s1", { points: points(), closed: false }, "0"),
  ...over,
});

const ring = (): SplineEntity =>
  makeSpline("s2", { points: [pt(0, 0), pt(12, 3), pt(15, 14), pt(2, 11)], closed: true }, "0");

const near = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(tol);
const asSpline = (e: unknown) => e as SplineEntity;

describe("what the entity stores", () => {
  it("carries NO tangent fields when neither end is held", () => {
    // Sparse like `elevation`: a plain spline's file says nothing about
    // tangents rather than two numbers that mean "absent".
    const e = ent();
    expect("startTangent" in e).toBe(false);
    expect("endTangent" in e).toBe(false);
    expect("startTangent" in makeSpline("x", { points: points(), closed: false, startTangent: 1 }, "0")).toBe(true);
  });

  it("copies its points rather than aliasing the caller's", () => {
    const p = points();
    const e = makeSpline("x", { points: p, closed: false }, "0");
    p[0].x = 999;
    expect(e.points[0].x).toBe(0);
  });
});

describe("bounds and picking", () => {
  it("bounds the CURVE, reaching past the fit points where it overshoots", () => {
    const b = entityBounds(ent());
    const lowest = Math.min(...points().map((p) => p.y));
    expect(b.minY).toBeLessThan(lowest - 1e-6);
  });

  it("picks on the curve and misses the space beside it", () => {
    const e = ent();
    expect(hitTest(e, splineAt(splineOf(e as FitPointSpline), 0.42), 1e-6)).toBe(true);
    expect(hitTest(e, pt(20, 20), 0.5)).toBe(false);
  });

  it("picks a point BETWEEN two fit points, not just the fit points", () => {
    // The pick has to be against the curve. A test against the fit points, or
    // against the chords between them, would miss most of the entity.
    const e = ent();
    const mid = splineAt(splineOf(e as FitPointSpline), 0.63);
    expect(hitTest(e, mid, 1e-6)).toBe(true);
    // And the chord midpoint between the same two fit points is NOT on it.
    const chord = pt((points()[2].x + points()[3].x) / 2, (points()[2].y + points()[3].y) / 2);
    expect(hitTest(e, chord, 0.2)).toBe(false);
  });

  it("crosses a TINY box the curve runs through", () => {
    // Small on purpose, and away from the fit points: the crossing test scales
    // its flatten to the box, and a fixed subdivision would step over one this
    // size.
    const e = ent();
    const on = splineAt(splineOf(e as FitPointSpline), 0.21);
    expect(
      intersectsBox(e, { minX: on.x - 0.02, minY: on.y - 0.02, maxX: on.x + 0.02, maxY: on.y + 0.02 }),
    ).toBe(true);
  });

  it("does NOT cross a box inside its bounds that it misses", () => {
    const e = ent();
    expect(intersectsBox(e, { minX: 20, minY: 9, maxX: 22, maxY: 11 })).toBe(false);
  });

  it("flattens through its own ends, and closes a closed one", () => {
    const [open] = flatten(ent(), 0.01);
    expect(open[0]).toEqual(pt(0, 0));
    expect(open[open.length - 1]).toEqual(pt(33, 12));
    const [loop] = flatten(ring(), 0.01);
    expect(dist(loop[0], loop[loop.length - 1])).toBeLessThan(1e-9);
  });
});

describe("grips are the FIT POINTS", () => {
  it("gives one grip per point, all on the curve", () => {
    // The payoff for storing what the drafter picked: every grip is a point
    // they chose and can see.
    const g = gripPoints(ent());
    expect(g).toEqual(points());
    expect(gripRoles(ent())).toEqual(["vertex", "vertex", "vertex", "vertex", "vertex"]);
  });

  it("redraws the curve THROUGH a dragged point", () => {
    const out = asSpline(applyGripStretch(ent(), 2, pt(14, 20)));
    expect(out.points[2]).toEqual(pt(14, 20));
    // And the curve genuinely passes through the new position.
    expect(splineSpans(splineOf(out as FitPointSpline))[2].p0).toEqual(pt(14, 20));
    // The others are untouched — a grip is a targeted edit (§6.11).
    expect(out.points[0]).toEqual(pt(0, 0));
  });

  it("REFUSES a drag onto its neighbour, which would divide by a zero span", () => {
    // Two coincident fit points give a zero-length span, and the interpolating
    // solve divides by it — the whole curve comes back NaN and invisible.
    expect(applyGripStretch(ent(), 2, pt(10, 8))).toBeNull();
  });
});

describe("transforms", () => {
  it("moves only the points; the curve follows", () => {
    const out = asSpline(translateEntity(ent(), 5, -2));
    expect(out.points[0]).toEqual(pt(5, -2));
    expect(out.points).toHaveLength(5);
  });

  it("rotates the points about the pivot AND the held tangents by the angle", () => {
    // A tangent is a DIRECTION: it turns, and it must not pick up the pivot's
    // offset — which is what putting it through the point conversion would do.
    const e = ent({ startTangent: 0 });
    const out = asSpline(rotateEntity(e, pt(40, 25), Math.PI / 2));
    near(out.startTangent!, Math.PI / 2, 1e-9);
    near(dist(out.points[0], pt(40, 25)), dist(pt(0, 0), pt(40, 25)));
  });

  it("scales the points and leaves the ANGLES alone", () => {
    const e = ent({ startTangent: 0.4 });
    const out = asSpline(scaleEntity(e, pt(0, 0), 3));
    expect(out.points[1]).toEqual(pt(30, 24));
    near(out.startTangent!, 0.4);
  });

  it("REFLECTS a held tangent under a mirror", () => {
    // Carried across unchanged, a mirrored spline holds its end curving the way
    // the original did — the same class of bug the arc case fixes by swapping
    // its endpoints.
    const e = ent({ startTangent: Math.PI / 4 });
    const out = asSpline(mirrorEntity(e, pt(0, 0), pt(0, 1))); // mirror in x
    near(Math.abs(out.startTangent!), (3 * Math.PI) / 4, 1e-9);
    expect(out.points[1]).toEqual(pt(-10, 8));
  });

  it("keeps the point ORDER under a mirror", () => {
    // Unlike an arc, whose stored ends swap: a spline's order is the order the
    // points were picked, and the shape BETWEEN them is what reflects.
    const out = asSpline(mirrorEntity(ent(), pt(0, 0), pt(0, 1)));
    expect(out.points.map((p) => p.y)).toEqual(points().map((p) => p.y));
  });
});

describe("STRETCH treats it like a POLYLINE, not a fixed-ratio object", () => {
  it("moves only the fit points inside the window", () => {
    const e = ent();
    const box = { minX: 9, minY: 7, maxX: 11, maxY: 9 }; // catches (10, 8) only
    const out = asSpline(stretchEntity(e, boxCapture(box), 3, 3));
    expect(out.points[1]).toEqual(pt(13, 11));
    expect(out.points[0]).toEqual(pt(0, 0));
  });

  it("reports NO CHANGE when the window catches nothing", () => {
    expect(stretchEntity(ent(), boxCapture({ minX: 100, minY: 100, maxX: 101, maxY: 101 }), 1, 1)).toBeNull();
  });

  it("refuses a stretch that would collapse two points together", () => {
    const e = makeSpline("x", { points: [pt(0, 0), pt(5, 0), pt(10, 0)], closed: false }, "0");
    // A window over the first point only, shifting it exactly onto the second.
    const out = stretchEntity(e, boxCapture({ minX: -1, minY: -1, maxX: 1, maxY: 1 }), 5, 0);
    expect(out).toBeNull();
  });
});

describe("the operations that REFUSE, and say why", () => {
  it("OFFSETS to another spline — and NOT by moving the fit points", () => {
    // Moving each fit point along its own normal is the plausible wrong answer:
    // it is not the offset, and the curve through the moved points is not at the
    // right distance anywhere between them. The real one is approximated by
    // measurement, so every point of the RESULT is `d` from the source curve.
    const src = ent();
    const r = offsetEntity(src, 2, pt(20, 20));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.entity.type).toBe("spline");
    const out = splineOf(r.entity as FitPointSpline);
    // More points than the source had: an offset that merely moved the five fit
    // points would have exactly five.
    expect(out.points.length).toBeGreaterThan(points().length);
    const source = splineOf(src as FitPointSpline);
    for (let i = 0; i <= 64; i++) {
      const p = splineAt(out, i / 64);
      near(dist(p, closestOnSpline(source, p)), 2, 0.01);
    }
  });

  it("refuses an offset that would fold the curve through a cusp", () => {
    // A peak this sharp bends tighter than 2 units, so its offset on the inside
    // reverses direction and loops. §6.7 forbids emitting that.
    const peak = makeSpline("s3", { points: [pt(0, 0), pt(1, 3), pt(2, 0)], closed: false }, "0");
    const r = offsetEntity(peak, 2, pt(1, 1));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toMatch(/cross itself/);
  });

  it("refuses TRIM and EXTEND, pointing at SPLINEDIT instead", () => {
    const t = trimEntity(ent(), [], pt(0, 0), () => "x");
    expect(t.kind).toBe("none");
    expect(t.kind === "none" && t.reason).toMatch(/SPLINEDIT/);
    expect(extendEntity(ent(), [], pt(0, 0)).kind).toBe("none");
  });

  it("accepts a CLOSED spline as a profile and refuses an open one", () => {
    expect(profileRefusal(ring())).toBeNull();
    expect(profileRefusal(ent())).toMatch(/open/);
  });

  it("accepts either form as a SWEEP path", () => {
    expect(pathRefusal(ent())).toBeNull();
    expect(pathRefusal(ring())).toBeNull();
  });

  it("offers NO properties rows, like a polyline", () => {
    // Its geometry is a list of points, and a row of numbers is the wrong shape
    // for it. The grips are the surface for moving them.
    expect(editableFields(ent())).toEqual([]);
  });
});

describe("snapping", () => {
  const only = (k: keyof SnapSettings): SnapSettings =>
    ({
      ...Object.fromEntries(Object.keys(DEFAULT_SNAPS).map((x) => [x, false])),
      [k]: true,
    }) as SnapSettings;

  function withSpline(e: SplineEntity): Drawing {
    const d = new Drawing("d", "t");
    d.add({ ...e, id: d.nextId() });
    return d;
  }

  it("offers every FIT POINT as an endpoint", () => {
    const d = withSpline(ent());
    const s = findSnap(d, { cursor: pt(14.1, -2.1), aperture: 1, enabled: only("endpoint") });
    expect(s?.kind).toBe("endpoint");
    expect(dist(s!.point, pt(14, -2))).toBeLessThan(1e-9);
  });

  it("puts MIDPOINT half the LENGTH along, not half the parameter", () => {
    const e = ent();
    const byLength = splineMidpoint(splineOf(e as FitPointSpline));
    // Genuinely a different point on this fixture, which is what makes the
    // test able to tell them apart.
    expect(dist(byLength, splineAt(splineOf(e as FitPointSpline), 0.5))).toBeGreaterThan(0.1);
    const d = withSpline(e);
    const s = findSnap(d, {
      cursor: pt(byLength.x + 0.05, byLength.y),
      aperture: 1,
      enabled: only("midpoint"),
    });
    expect(s?.kind).toBe("midpoint");
    expect(dist(s!.point, byLength)).toBeLessThan(1e-6);
  });

  it("finds NEAREST on the true curve", () => {
    const d = withSpline(ent());
    const cursor = pt(22, -4);
    const s = findSnap(d, { cursor, aperture: 100, enabled: only("nearest") });
    expect(s?.kind).toBe("nearest");
    for (let i = 0; i <= 500; i++) {
      expect(dist(cursor, s!.point)).toBeLessThanOrEqual(
        dist(cursor, splineAt(splineOf(ent() as FitPointSpline), i / 500)) + 1e-6,
      );
    }
  });

  it("does NOT offer Perpendicular, because there is often more than one foot", () => {
    // A cubic can fold back, so the perpendicular from a point can meet the
    // curve several times. Offering whichever the search found first is a
    // marker that lies about what it found (§2.5).
    const d = withSpline(ent());
    const s = findSnap(d, {
      cursor: pt(20, 30),
      aperture: 200,
      enabled: only("perpendicular"),
      basePoint: pt(20, 30),
    });
    expect(s).toBeNull();
  });
});

describe("UCS Object takes its TANGENT, not its chord", () => {
  it("aligns to the direction the curve leaves its first point", () => {
    // Those differ: the tangent at the start of an interpolating spline is not
    // the chord to the second point, and the chord is the wrong answer for a
    // frame meant to line up with the curve.
    const e = ent();
    const built = ucsFromObject(e);
    if (!("ucs" in built)) throw new Error("expected a frame");
    expect(built.ucs.origin).toEqual({ x: 0, y: 0, z: 0 });
    const chord = Math.atan2(8, 10);
    expect(Math.abs(built.ucs.angle - chord)).toBeGreaterThan(1e-3);
  });

  it("refuses a line-only selection elsewhere, so this is really the spline case", () => {
    const built = ucsFromObject(makeLine("l", pt(0, 0), pt(1, 0), "0"));
    if (!("ucs" in built)) throw new Error("expected a frame");
    near(built.ucs.angle, 0);
  });
});
