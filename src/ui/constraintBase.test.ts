import { describe, expect, it } from "vitest";
import { constraintBase } from "./constraintBase";
import { pt } from "../engine/geometry/vec";

/**
 * What Ortho and Polar measure FROM (spec.md §2.4, §6.11).
 *
 * ⚠ **Neither did anything at all during a grip edit**, reported as
 * Ortho not working during grip editing. It was not a constraint
 * defect: both are RELATIVE constraints, the pane handed the pipeline the base
 * point of the active COMMAND, and a grip drag has no active command — so the
 * base was null and there was nothing to constrain against. **Ortho looked broken
 * because it was inert.**
 *
 * A one-line decision, extracted because it was a one-line decision buried in a
 * React component where nothing could reach it — the same move §2.3's
 * `activeLimits` needed after a mutation survived in the same place.
 */
describe("the base point a constraint is measured from", () => {
  it("is the HOT GRIP's base while one is being edited", () => {
    // The defect, as a claim.
    expect(constraintBase(pt(3, 4), null)).toEqual({ x: 3, y: 4 });
  });

  it("is the COMMAND's base when no grip is hot", () => {
    // Unchanged behaviour for every drawing command — the vacuity guard.
    expect(constraintBase(null, pt(9, 1))).toEqual({ x: 9, y: 1 });
    expect(constraintBase(undefined, pt(9, 1))).toEqual({ x: 9, y: 1 });
  });

  it("is null when there is neither, so an idle cursor is unconstrained", () => {
    expect(constraintBase(null, null)).toBeNull();
  });

  it("⚠ prefers the GRIP when both exist", () => {
    // They never both exist today — grips are live only when no command is
    // running (§6.11) — but the order is a decision rather than an accident: the
    // grip is the thing the drafter has hold of.
    expect(constraintBase(pt(3, 4), pt(9, 1))).toEqual({ x: 3, y: 4 });
  });

  it("⚠ treats the ORIGIN as a real base, not as absent", () => {
    // The trap in writing this with `||`: a grip dragged from (0, 0) is the
    // commonest base in any drawing, and `||` would fall through to the command's
    // — which during a grip edit is null, so Ortho would be inert at exactly the
    // point drafters use most.
    expect(constraintBase(pt(0, 0), null)).toEqual({ x: 0, y: 0 });
  });
});
