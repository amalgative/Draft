import type { BSpline } from "./bspline";

/**
 * The geometry kernel's refusal keys, said in Draft's own words.
 *
 * ⚠⚠ **The ruling of 2026-09-04: Draft's sentences win.** §5.3's option B
 * replaces Draft's B-spline evaluator with the kernel's, and the two refuse
 * exactly the same inputs — measured, sixteen cases, zero disagreements. What
 * they do NOT share is wording: Draft says *"the knot vector is not
 * non-decreasing"*, the kernel says `geometry.refuse.knotsNotNonDecreasing`.
 *
 * Which inputs refuse is a BEHAVIOUR question and it is settled. Which sentence
 * a drafter reads is a UI question, and it stays here — in Draft's voice, in
 * Draft's catalogue, with the French already written.
 *
 * ⚠ So the mapping does not have to be RIGHT about the kernel's intent. It has
 * to be COMPLETE: a key with no sentence would reach a drafter as
 * `geometry.refuse.collapsedEndSpan`, which is worse than either wording.
 * `bsplineRefusalMap.test.ts` gates that against the kernel's own source.
 *
 * ⚠⚠ **A new refusal on the kernel's side is therefore a breaking change for
 * Draft's UI even though no behaviour moves.** Nothing in the kernel can know
 * that; the gate is what makes it visible here.
 *
 * ⚠ Two of Draft's messages carry NUMBERS — "a degree-3 spline needs more than
 * 3 control points" — so they are functions of the spline rather than
 * constants. The kernel's refusals carry the same figures in `params`, but
 * reading them would tie Draft's wording to the kernel's parameter names; the
 * spline is already to hand and cannot drift.
 */
export type KernelRefusalKey =
  | "geometry.refuse.degreeNotAnInteger"
  | "geometry.refuse.degreeBelowOne"
  | "geometry.refuse.tooFewControlPoints"
  | "geometry.refuse.knotCountMismatch"
  | "geometry.refuse.weightCountMismatch"
  | "geometry.refuse.knotNotFinite"
  | "geometry.refuse.coordinateNotFinite"
  | "geometry.refuse.knotsNotNonDecreasing"
  | "geometry.refuse.emptyDomain"
  | "geometry.refuse.collapsedEndSpan"
  | "geometry.refuse.collapsedStartSpan"
  | "geometry.refuse.weightNotPositive";

/**
 * Draft's sentence for a kernel refusal, or `null` if the key is unknown.
 *
 * ⚠ `null` rather than the key itself. Returning the key would put
 * `geometry.refuse.emptyDomain` in front of a drafter and look like a message —
 * the caller must decide what to do about not having one, and the gate exists so
 * it never has to.
 */
export function draftSentenceFor(key: string, s: BSpline): string | null {
  switch (key as KernelRefusalKey) {
    // ⚠ Both degree failures share ONE Draft sentence, and that is deliberate:
    // "degree must be 1 or more" is true of a degree of 0 and of 2.5, and Draft
    // has always said the same thing about both.
    case "geometry.refuse.degreeNotAnInteger":
    case "geometry.refuse.degreeBelowOne":
      return "degree must be 1 or more";
    case "geometry.refuse.tooFewControlPoints":
      return `a degree-${s.degree} spline needs more than ${s.degree} control points`;
    case "geometry.refuse.knotCountMismatch":
      return `expected ${s.controls.length + s.degree + 1} knots for ${s.controls.length} control points at degree ${s.degree}, found ${s.knots.length}`;
    case "geometry.refuse.weightCountMismatch":
      return "there are weights, but not one per control point";
    case "geometry.refuse.knotNotFinite":
      return "every knot must be a finite number";
    case "geometry.refuse.coordinateNotFinite":
      return "every control point must have finite coordinates";
    case "geometry.refuse.knotsNotNonDecreasing":
      return "the knot vector is not non-decreasing";
    case "geometry.refuse.emptyDomain":
      return "the knot vector spans no parameter range";
    case "geometry.refuse.collapsedEndSpan":
      return "the last knot span is empty — the end multiplicity exceeds degree + 1";
    case "geometry.refuse.collapsedStartSpan":
      return "the first knot span is empty — the start multiplicity exceeds degree + 1";
    case "geometry.refuse.weightNotPositive":
      return "every weight must be a positive, finite number";
    default:
      return null;
  }
}
