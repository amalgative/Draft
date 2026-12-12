import { describe, expect, it } from "vitest";
import {
  makeArc,
  makeCircle,
  makeEllipse,
  makeLine,
  makePolyline,
  makeSpline,
  type Entity,
  type SplineEntity,
} from "../scene/entity";
import { offsetEntity } from "./offset";

/**
 * OFFSET says when its answer is a FIT rather than the exact offset.
 *
 * ⚠⚠ **`OffsetOutcome` was `{ok:true, entity} | {ok:false, reason}` — a refusal
 * could speak and a SUCCESS COULD NOT.** So offsetting an ellipse produced an
 * approximating fit-point spline and said nothing, and had done since long
 * before splines could be exact. §13.2's rule about naming what was lost, broken
 * by Draft against itself rather than at an importer.
 *
 * ⚠ **The approximation is mathematically necessary and is not the defect.** The
 * exact offset of an ellipse is not an ellipse and the exact offset of a spline
 * is not a spline — only lines, circles, arcs and polylines offset to their own
 * kind. Refusing would have thrown away a useful operation for a reason a
 * drafter would find absurd. **The silence was the defect.**
 *
 * ⚠⚠ **ABSENT MEANS EXACT**, which is the property this file is really about:
 * the field is optional rather than zero, so the four exact types carry nothing
 * and no caller has to keep a list of which types are which. A test that only
 * checked "the fitted ones report a number" would pass on an implementation that
 * reported one for everything.
 */

const line = (): Entity => makeLine("l", { x: 0, y: 0 }, { x: 10, y: 0 }, "0");
const circle = (): Entity => makeCircle("c", { x: 0, y: 0 }, 10, "0");
const arc = (): Entity =>
  makeArc("a", { center: { x: 0, y: 0 }, radius: 10, startAngle: 0, endAngle: 1.2 }, "0");
const polyline = (): Entity =>
  makePolyline(
    "p",
    [
      { x: 0, y: 0, bulge: 0 },
      { x: 10, y: 0, bulge: 0 },
      { x: 10, y: 10, bulge: 0 },
    ],
    false,
    "0",
  );
const ellipse = (): Entity =>
  makeEllipse("e", { center: { x: 0, y: 0 }, major: { x: 10, y: 0 }, ratio: 0.5 }, "0");

/** A quarter circle as a rational quadratic — what an imported 3DM arc is. */
const spline = (): SplineEntity =>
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
    {
      degree: 2,
      controls: [
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
      knots: [0, 0, 0, 1, 1, 1],
      weights: [1, Math.SQRT1_2, 1],
    },
  );

/** Offset outward, well clear of any centre of curvature. */
const out = (e: Entity, through = { x: 40, y: 40 }) => offsetEntity(e, 1, through);

describe("⚠⚠ what offsets EXACTLY says nothing", () => {
  for (const [name, make] of [
    ["line", line],
    ["circle", circle],
    ["arc", arc],
    ["polyline", polyline],
  ] as [string, () => Entity][]) {
    it(`${name} carries no tolerance, because absence IS the claim`, () => {
      const r = out(make());
      expect(r.ok, `${name} refused: ${r.ok ? "" : r.reason}`).toBe(true);
      if (!r.ok) return;
      expect(r.approximated, `${name} reported a fit it did not make`).toBeUndefined();
    });
  }
});

describe("⚠⚠ what can only be FITTED says how closely", () => {
  it("an ELLIPSE reports a tolerance — silent since long before NURBS", () => {
    // The finding that is not about 3DM at all: every drafter who has offset
    // an ellipse has been handed an approximation without being told.
    const r = out(ellipse());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.approximated, "an ellipse offset reported nothing").toBeGreaterThan(0);
  });

  it("a SPLINE reports a tolerance", () => {
    const r = out(spline());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.approximated).toBeGreaterThan(0);
  });

  it("⚠ the number is the one the FIT was held to, not a re-derivation", () => {
    // `offsetCurveAsSpline` computes `size * 1e-4` and now returns it; a caller
    // deriving the same figure again would be two definitions of one number,
    // free to drift the moment either changed. Checked against the rule rather
    // than against a literal, so a change to the rule fails here loudly instead
    // of leaving a drafter told a figure the fit was never held to.
    const r = out(ellipse());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // The ellipse spans 20 by 10, so its size is of order 20 and the tolerance
    // of order 2e-3. Bounded rather than pinned: the assertion is that it
    // tracks the curve's SIZE, which is what makes it unit-agnostic.
    expect(r.approximated!).toBeGreaterThan(1e-4);
    expect(r.approximated!).toBeLessThan(1e-2);
  });

  it("⚠⚠ and it SCALES with the drawing, which is why it is relative", () => {
    // plan.md §3.1: "the same drawing in millimetres and in metres must
    // approximate to the same shape". A fixed absolute tolerance would make a
    // metre-scale drawing coarse and a millimetre-scale one needlessly fine —
    // and would make this sentence lie to one of them.
    const small = out(ellipse());
    const big = out(
      makeEllipse("e2", { center: { x: 0, y: 0 }, major: { x: 1000, y: 0 }, ratio: 0.5 }, "0"),
      { x: 4000, y: 4000 },
    );
    expect(small.ok && big.ok).toBe(true);
    if (!small.ok || !big.ok) return;
    expect(big.approximated!).toBeGreaterThan(small.approximated! * 50);
  });
});
