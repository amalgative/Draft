import { describe, expect, it } from "vitest";
/*
 * ⚠ Review list 5.4 (2026-10-02): Draft's own `stepScale.ts` is DELETED, as
 * plan.md said it would be once the pin moved — the kernel owns the descriptor
 * and now owns its transform. These tests stay, pointed at the kernel's export:
 * they are the rules Draft's import relies on, and a kernel that changed one of
 * them should fail HERE, in the consumer, rather than as a wrong frame.
 */
import { scaleStepCurve, scaleStepSurface } from "@amalgative/geometry-kernel";
import type { StepCurve, StepSurface } from "@amalgative/geometry-kernel";

/**
 * ⚠⚠ **THE THREE UNWITNESSED KINDS ARE TESTED HERE, AND THE DISTINCTION
 * MATTERS.** `nurbs`, `extrusion` and `revolution` occur ZERO times across every
 * fixture, so nothing can say Draft READS one correctly. **But the scaling is
 * pure arithmetic over a plain object** — it needs no file, and leaving it
 * untested because the reader has no witness would have confused two different
 * claims.
 *
 * ⚠ What is still unwitnessed: that a real file's `extrusion` arrives with the
 * fields this test invents. What is settled: that if it does, the transform is
 * right.
 */

const K = 25.4;
const v = (x: number, y: number, z: number) => ({ x, y, z });
const placement = { origin: v(1, 2, 3), x: v(1, 0, 0), y: v(0, 1, 0), z: v(0, 0, 1) };
const tol = { modelling: 1e-7, tessellation: 0.05 } as unknown as {
  modelling: number;
  tessellation: number;
};

describe("⚠⚠ lengths scale, directions do not — EXCEPT where the kernel says otherwise", () => {
  it("⛔⛔ `extrusion.direction` SCALES — it is a direction carrying a magnitude", () => {
    /**
     * ⚠⚠ **The field that refutes the obvious rule.** The kernel annotates it
     * *"Direction times magnitude, as the file's `VECTOR` states it"*, while
     * `revolution.axis` on the adjacent kind is annotated *"Unit."*. **Two
     * `Vec3` fields, opposite answers** — a mapper keyed on the field's TYPE
     * gets one of them wrong and cannot tell which.
     */
    const s = {
      kind: "extrusion",
      id: 1,
      curve: { kind: "line", id: 2, origin: v(1, 1, 1), direction: v(2, 0, 0) },
      direction: v(0, 0, 5),
    } as unknown as StepSurface;
    const out = scaleStepSurface(s, K) as unknown as {
      direction: { z: number };
      curve: { origin: { x: number }; direction: { x: number } };
    };
    expect(out.direction.z).toBeCloseTo(5 * K, 9);
    // ⚠ And the swept curve travels with it, origin AND direction.
    expect(out.curve.origin.x).toBeCloseTo(1 * K, 9);
    expect(out.curve.direction.x).toBeCloseTo(2 * K, 9);
  });

  it("⛔ `revolution.axis` does NOT scale, and its origin does", () => {
    const s = {
      kind: "revolution",
      id: 1,
      curve: { kind: "circle", id: 2, placement, radius: 4 },
      origin: v(3, 0, 0),
      axis: v(0, 0, 1),
    } as unknown as StepSurface;
    const out = scaleStepSurface(s, K) as unknown as {
      origin: { x: number };
      axis: { z: number };
      curve: { radius: number };
    };
    expect(out.origin.x).toBeCloseTo(3 * K, 9);
    expect(out.axis.z, "a unit axis must stay a unit axis").toBe(1);
    expect(out.curve.radius).toBeCloseTo(4 * K, 9);
  });

  it("⚠⚠ a PLACEMENT's origin moves and its axes do not — it is an ORTHONORMAL frame", () => {
    // ⚠ Scaling the axes leaves a frame that is no longer orthonormal and no
    // longer a frame. Measured elsewhere at a worst radial error of 216,119.
    const out = scaleStepSurface(
      { kind: "cylinder", id: 1, placement, radius: 2 } as unknown as StepSurface,
      K,
    ) as unknown as { placement: typeof placement; radius: number };
    expect(out.placement.origin.x).toBeCloseTo(1 * K, 9);
    expect(out.placement.x).toEqual(v(1, 0, 0));
    expect(out.placement.z).toEqual(v(0, 0, 1));
    expect(out.radius).toBeCloseTo(2 * K, 9);
  });

  it("⚠ a cone's SEMI-ANGLE is invariant — an angle does not scale", () => {
    const out = scaleStepSurface(
      { kind: "cone", id: 1, placement, radius: 2, semiAngle: 0.4 } as unknown as StepSurface,
      K,
    ) as unknown as { semiAngle: number; radius: number };
    expect(out.semiAngle).toBe(0.4);
    expect(out.radius).toBeCloseTo(2 * K, 9);
  });

  it("⚠ a torus scales BOTH radii", () => {
    const out = scaleStepSurface(
      { kind: "torus", id: 1, placement, major: 10, minor: 2 } as unknown as StepSurface,
      K,
    ) as unknown as { major: number; minor: number };
    expect(out.major).toBeCloseTo(10 * K, 9);
    expect(out.minor).toBeCloseTo(2 * K, 9);
  });
});

describe("⛔⛔ NURBS — four fields, THREE different answers", () => {
  const curve = {
    kind: "bspline",
    id: 1,
    curve: {
      degree: 3,
      controls: [v(1, 0, 0), v(2, 0, 0)],
      knots: [0, 0, 0, 1, 1, 1],
      weights: [1, 0.5],
      tolerance: tol,
    },
  } as unknown as StepCurve;

  it("⚠⚠ controls scale, KNOTS and WEIGHTS do not, and the TOLERANCE does", () => {
    /**
     * ⚠⚠ **The tolerance is the one most likely to be missed**, because it is a
     * `Tolerance` rather than a coordinate and does not look like geometry.
     * **A curve carried into a 25.4× frame with a millimetre tolerance still
     * attached is sampled 25.4× too finely for the rest of its life, and
     * nothing downstream would say so.**
     */
    const out = (scaleStepCurve(curve, K) as unknown as { curve: typeof curve extends never ? never : {
      controls: { x: number }[];
      knots: number[];
      weights: number[];
      tolerance: { modelling: number; tessellation: number };
    } }).curve;
    expect(out.controls[1].x).toBeCloseTo(2 * K, 9);
    // ⚠ Parameter space. Scaling a knot re-parameterises the curve.
    expect(out.knots).toEqual([0, 0, 0, 1, 1, 1]);
    // ⚠ Dimensionless.
    expect(out.weights).toEqual([1, 0.5]);
    expect(out.tolerance.modelling).toBeCloseTo(1e-7 * K, 15);
    expect(out.tolerance.tessellation).toBeCloseTo(0.05 * K, 9);
  });

  it("⚠ a NURBS SURFACE follows the same three answers, over a grid of controls", () => {
    const s = {
      kind: "nurbs",
      id: 1,
      surface: {
        degreeU: 1,
        degreeV: 1,
        controls: [[v(1, 0, 0), v(0, 1, 0)]],
        knotsU: [0, 1],
        knotsV: [0, 1],
        tolerance: tol,
      },
    } as unknown as StepSurface;
    const out = (scaleStepSurface(s, K) as unknown as {
      surface: {
        controls: { x: number; y: number }[][];
        knotsU: number[];
        tolerance: { tessellation: number };
      };
    }).surface;
    expect(out.controls[0][0].x).toBeCloseTo(1 * K, 9);
    expect(out.controls[0][1].y).toBeCloseTo(1 * K, 9);
    expect(out.knotsU).toEqual([0, 1]);
    expect(out.tolerance.tessellation).toBeCloseTo(0.05 * K, 9);
  });
});

describe("⚠ the identity, which is the common case", () => {
  it("⚠ a factor of 1 gives back an EQUAL descriptor", () => {
    // ⚠ This asserted the SAME object while Draft had its own copy, which
    // short-circuited k = 1. The kernel's rebuilds an equal one, and the
    // short-circuit lives where it matters: both callers (`stepSurfaces.ts`,
    // `scaleBrepRead` in `threeDmBrep.ts`) return the face untouched at k = 1
    // and never call this.
    const s = { kind: "plane", id: 1, placement } as unknown as StepSurface;
    expect(scaleStepSurface(s, 1)).toEqual(s);
  });
});
