import { describe, expect, it } from "vitest";
import { gripRoles, translateEntity, applyGripStretch } from "./gripEdit";
import { gripPoints, bsplineOf, splinePolyline, type SplineEntity } from "../scene/entity";
import { bsplinePointAt, domainOf } from "./bspline";
import { pt } from "./vec";

/**
 * ⛔ **GRIPS ON A CONTROL-VERTEX SPLINE.**
 *
 * ⚠⚠ §5.8 refused control-vertex curves partly because *"its grips sit in empty
 * space"*, and for a curve a drafter DRAWS that reasoning still governs — there
 * is no CV mode in SPLINE. For a curve that ARRIVED as a NURBS the objection is
 * realised rather than dodged: those grips really do sit off the curve, and they
 * are offered anyway because there is nothing else to take hold of. They are
 * grips only — `snapPoints` still refuses to call a control point an endpoint,
 * so nothing labels them as being on the curve.
 */
const circle = (): SplineEntity => ({
  id: "s1",
  type: "spline",
  points: [pt(1, 0), pt(0, 1), pt(-1, 0), pt(0, -1), pt(1, 0)],
  closed: false,
  nurbs: {
    degree: 2,
    controls: [
      pt(1, 0), pt(1, 1), pt(0, 1), pt(-1, 1), pt(-1, 0),
      pt(-1, -1), pt(0, -1), pt(1, -1), pt(1, 0),
    ],
    weights: [1, Math.SQRT1_2, 1, Math.SQRT1_2, 1, Math.SQRT1_2, 1, Math.SQRT1_2, 1],
    knots: [0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4],
  },
  layerId: "0",
  color: "BYLAYER",
  lineweight: -1,
  linetype: "BYLAYER",
});

/** Every point of the curve's own definition, at radius `r` about `c`. */
const radii = (e: SplineEntity): number[] => {
  const b = bsplineOf(e.nurbs!);
  const [lo, hi] = domainOf(b);
  const out: number[] = [];
  for (let i = 0; i <= 64; i++) out.push(i / 64);
  return out.map((u) => bsplinePointAt(b, lo + (hi - lo) * u)).map((p) => Math.hypot(p.x, p.y));
};

describe("the grips are the control points", () => {
  it("⚠ nine of them, not the five cached sample points", () => {
    const e = circle();
    expect(gripPoints(e)).toHaveLength(9);
    expect(gripRoles(e)).toHaveLength(9);
    expect(gripRoles(e).every((r) => r === "vertex")).toBe(true);
  });

  it("⚠⚠ a control point is NOT on the curve — the thing §5.8 objected to", () => {
    // Stated as a test rather than a comment, because it is the cost of this
    // decision and it should be visible to whoever reads the grips again.
    const e = circle();
    const g = gripPoints(e)[1]; // (1, 1) — a corner of the control net
    expect(Math.hypot(g.x, g.y)).toBeGreaterThan(1.4);
  });
});

describe("⛔ moving a control-vertex spline moves the CURVE", () => {
  it("⚠⚠ translate carries the control net — it used to leave it behind", () => {
    /**
     * ⛔⛔ **A defect this test exists for.** `translateEntity` did
     * `{ ...e, points }` — spreading the entity, so `nurbs` came through
     * untouched. Since every geometry path reads `nurbs`, the curve would have
     * stayed exactly where it was while the cache nobody looks at moved. It
     * would have read on screen as a spline that refuses to move.
     */
    const moved = translateEntity(circle(), 10, -5) as SplineEntity;
    expect(moved.nurbs).toBeDefined();
    const b = bsplineOf(moved.nurbs!);
    const [lo, hi] = domainOf(b);
    for (let i = 0; i <= 64; i++) {
      const p = bsplinePointAt(b, lo + ((hi - lo) * i) / 64);
      expect(Math.hypot(p.x - 10, p.y + 5)).toBeCloseTo(1, 12);
    }
    // ...and what Draft actually draws went with it.
    for (const p of splinePolyline(moved, 1e-6)) {
      expect(Math.hypot(p.x - 10, p.y + 5)).toBeCloseTo(1, 5);
    }
  });

  it("⚠ dragging one grip moves that control, and the curve follows", () => {
    const e = circle();
    const before = radii(e);
    expect(Math.max(...before)).toBeCloseTo(1, 9);
    const out = applyGripStretch(e, 1, pt(3, 3)) as SplineEntity;
    expect(out.nurbs!.controls[1].x).toBeCloseTo(3, 12);
    expect(out.nurbs!.controls[1].y).toBeCloseTo(3, 12);
    // The other eight are untouched — a drag moves ONE control.
    expect(out.nurbs!.controls[0]).toEqual(e.nurbs!.controls[0]);
    expect(out.nurbs!.controls[8]).toEqual(e.nurbs!.controls[8]);
    // ...and the curve is no longer a circle, which is the point of the drag.
    expect(Math.max(...radii(out))).toBeGreaterThan(1.05);
  });

  it("⚠ an out-of-range grip index is refused rather than clamped", () => {
    expect(applyGripStretch(circle(), 99, pt(0, 0))).toBeNull();
    expect(applyGripStretch(circle(), -1, pt(0, 0))).toBeNull();
  });
});
