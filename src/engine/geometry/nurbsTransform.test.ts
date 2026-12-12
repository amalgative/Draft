import { describe, expect, it } from "vitest";
import { flatten, makeSpline, type Entity, type SplineEntity } from "../scene/entity";
import { mirrorEntity, rotateEntity, scaleEntity, translateEntity } from "./transform";
import { applyGripStretch } from "./gripEdit";
import { stretchEntity } from "./stretch";
import type { Point } from "./vec";

/**
 * An imported NURBS curve has to MOVE when a drafter moves it.
 *
 * ⚠⚠ **It did not. MOVE, ROTATE, SCALE, MIRROR and STRETCH all left the curve
 * exactly where it was**, because each mapped `points` — the fit points — and
 * `SplineEntity.nurbs` says in as many words that *"when `nurbs` is set, it IS
 * the curve and nothing derives geometry from `points`"*. Five commands moved a
 * field no geometry path reads.
 *
 * ⚠ **`points` moving is what hid it.** The entity changed, so undo had
 * something to undo and nothing looked inert; the selection box did not move
 * either, because `entityBounds` reads `nurbs`. It failed as *"that object
 * ignored me"* — which is why no test caught it and why the measurement here is
 * **how far the CURVE moved**, not whether the entity differs. A test asserting
 * "the entity is different after MOVE" passed throughout.
 *
 * ## ⚠⚠ The fixture is RATIONAL, and that is the point of it
 *
 * NURBS are affine-invariant: mapping the control net and leaving the weights
 * alone gives the EXACT transformed curve, for move, rotate, scale and mirror
 * alike. There is no accuracy trade.
 *
 * **The cheap way to get it wrong is to transform the weights too** — and the
 * storage is Cartesian (`controls` and `weights` separate, the weight multiplied
 * in at evaluation) rather than homogeneous, so nothing stops you. A curve whose
 * weights were scaled **changes shape while every structural check passes**: the
 * knots are ordered, the weights are positive, the control count matches.
 *
 * ⚠⚠ **A polynomial fixture cannot express that defect at all** — it has no
 * weights to get wrong, and the displacement test would go from 0.000 to a
 * nonzero number and read as fixed. So the fixture below is a **quarter circle
 * as a rational quadratic**, the shape an imported 3DM arc actually is, and
 * the assertion is that a mirrored circle is still a circle.
 */

/**
 * A quarter circle of radius 10 about the origin, exactly — degree 2, three
 * controls, middle weight cos(45°).
 */
const QUARTER = {
  degree: 2,
  controls: [
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ],
  knots: [0, 0, 0, 1, 1, 1],
  weights: [1, Math.SQRT1_2, 1],
};

const rational = (): SplineEntity =>
  makeSpline(
    "s",
    {
      points: [
        { x: 10, y: 0 },
        { x: 7.07, y: 7.07 },
        { x: 0, y: 10 },
      ],
      closed: false,
    },
    "0",
    { ...QUARTER, controls: QUARTER.controls.map((p) => ({ ...p })), weights: [...QUARTER.weights] },
  );

/** The curve itself, sampled finely — the only thing that answers "did it move". */
const path = (e: Entity): Point[] => flatten(e, 0.001)[0] ?? [];

/** How far the CURVE moved, not whether the entity changed. */
function moved(before: Entity, after: Entity | null | undefined): number {
  if (!after) return NaN;
  const a = path(before);
  const b = path(after);
  if (!a.length || a.length !== b.length) return Infinity;
  let d = 0;
  for (let i = 0; i < a.length; i++) d = Math.max(d, Math.hypot(b[i].x - a[i].x, b[i].y - a[i].y));
  return d;
}

/** Every sampled point's distance from `centre`, which a circle keeps constant. */
const radii = (e: Entity, centre: Point): number[] =>
  path(e).map((p) => Math.hypot(p.x - centre.x, p.y - centre.y));

describe("⚠⚠ an imported NURBS curve moves when it is moved", () => {
  it("the instrument itself: an untouched curve measures ZERO", () => {
    // ⚠ The control. Without it, five zeros below would be indistinguishable
    // from a broken measurement — which is the whole reason the five zeros were
    // believable when they were real.
    expect(moved(rational(), rational())).toBe(0);
  });

  it("the instrument itself: a grip drag measures NON-zero", () => {
    // The other direction. `gripEdit` has always handled `nurbs`, so this is a
    // known-good operation and proves the instrument can see a change at all.
    expect(moved(rational(), applyGripStretch(rational(), 1, { x: 14, y: 14 }))).toBeGreaterThan(0);
  });

  it("MOVE takes the curve with it", () => {
    expect(moved(rational(), translateEntity(rational(), 5, 7))).toBeCloseTo(Math.hypot(5, 7), 9);
  });

  it("ROTATE takes the curve with it", () => {
    expect(moved(rational(), rotateEntity(rational(), { x: 0, y: 0 }, Math.PI / 2))).toBeGreaterThan(1);
  });

  it("SCALE takes the curve with it", () => {
    expect(moved(rational(), scaleEntity(rational(), { x: 0, y: 0 }, 2))).toBeGreaterThan(1);
  });

  it("MIRROR takes the curve with it", () => {
    expect(moved(rational(), mirrorEntity(rational(), { x: 0, y: 0 }, { x: 0, y: 1 }))).toBeGreaterThan(1);
  });

  it("STRETCH takes the curve with it", () => {
    // Every control inside the window, so the whole curve translates.
    expect(moved(rational(), stretchEntity(rational(), () => true, 3, 4))).toBeCloseTo(5, 9);
  });
});

describe("⚠⚠ and it is still the SAME curve afterwards", () => {
  it("the fixture really is a circle — otherwise nothing below means anything", () => {
    // ⚠ The fixture's own control. A rational quadratic with the wrong weight is
    // an ellipse or a parabola, and every assertion in this block would then be
    // asserting that a wrong shape stayed wrong.
    const r = radii(rational(), { x: 0, y: 0 });
    expect(Math.max(...r) - Math.min(...r)).toBeLessThan(1e-9);
  });

  it("⚠⚠ a MIRRORED circle is still exactly a circle", () => {
    // The assertion the polynomial fixture could not make. NURBS are
    // affine-invariant, so mapping the control net and leaving the weights alone
    // is EXACT — but transforming the weights as well would deform the curve
    // while leaving the knot vector ordered, the weights positive and the
    // control count unchanged. Nothing structural would refuse it.
    const out = mirrorEntity(rational(), { x: 0, y: 0 }, { x: 0, y: 1 });
    const r = radii(out, { x: 0, y: 0 });
    expect(Math.max(...r) - Math.min(...r), "the mirrored curve is no longer round").toBeLessThan(1e-9);
    expect(r[0]).toBeCloseTo(10, 9);
  });

  it("⚠ a SCALED circle is still a circle, of the new radius", () => {
    const out = scaleEntity(rational(), { x: 0, y: 0 }, 3);
    const r = radii(out, { x: 0, y: 0 });
    expect(Math.max(...r) - Math.min(...r)).toBeLessThan(1e-9);
    expect(r[0]).toBeCloseTo(30, 9);
  });

  it("⚠⚠ WEIGHTS and KNOTS are carried across untouched, by all four", () => {
    // Stated on the data as well as on the shape: the shape assertions above
    // would catch a weight scaled by the transform factor, and this catches one
    // altered in any way at all — including a rounding pass that left the curve
    // looking right.
    for (const [name, out] of [
      ["translate", translateEntity(rational(), 5, 7)],
      ["rotate", rotateEntity(rational(), { x: 0, y: 0 }, 0.4)],
      ["scale", scaleEntity(rational(), { x: 0, y: 0 }, 3)],
      ["mirror", mirrorEntity(rational(), { x: 0, y: 0 }, { x: 0, y: 1 })],
    ] as [string, Entity][]) {
      const s = out as SplineEntity;
      expect(s.nurbs, `${name} dropped the nurbs entirely`).toBeDefined();
      expect(s.nurbs!.weights, `${name} changed the weights`).toEqual(QUARTER.weights);
      expect(s.nurbs!.knots, `${name} changed the knots`).toEqual(QUARTER.knots);
      expect(s.nurbs!.degree, `${name} changed the degree`).toBe(QUARTER.degree);
      expect(s.nurbs!.controls, `${name} changed the control COUNT`).toHaveLength(3);
    }
  });
});
