import type { SolidPrimitive } from "../scene/solid";
import { uprightTwin } from "../scene/upright";

/**
 * The largest fillet radius a solid can carry, computed by Draft (spec.md §16.13).
 *
 * ⚠⚠ **Draft answers this, not the geometry kernel, and the reason is what a
 * drafter can act on.** "The kernel said no" is not a sentence anyone can do
 * anything with, and — as the geometry-kernel session demonstrated against the reference
 * kernel — "the kernel said yes" is not evidence either: `BRepFilletAPI` reported
 * `IsDone()` and a volume of 17740.09 for a fillet that cannot exist, on a prism
 * 20 tall with r = 11 where both rims need 11. The same shape built another way
 * returned 0.0000. A limit Draft computes itself can be stated to the drafter
 * with the number, and does not depend on which library is behind it.
 *
 * ⚠ **The rule is NOT "half the shortest dimension".** That is only true where
 * the faces meet at a right angle. Where two faces meet at an interior angle φ,
 * a fillet of radius `r` consumes a TANGENT DISTANCE of
 *
 *     t = r / tan(φ / 2)
 *
 * along each face, and `t = r` only when φ = 90°. Every box, cylinder and groove
 * is a right angle, which is exactly why a fixture set built from them cannot
 * tell the two rules apart — the kernel session's `cone-shallow-tight` case
 * exists for no other reason.
 *
 * Two fillets sharing an edge must both fit along it: `t_a + t_b <= length`.
 */

/** Why no radius is possible at all, distinguished from a radius being too big. */
export type FilletLimit =
  | { readonly kind: "limit"; readonly max: number }
  /** The shape has no dimension to fillet — degenerate, not merely tight. */
  | { readonly kind: "degenerate" }
  /** Draft does not compute a limit for this kind; the caller refuses it earlier. */
  | { readonly kind: "unknown" };

/** Tangent distance consumed along a face by a fillet of `r` at interior angle `phi`. */
export const tangentDistance = (r: number, phi: number): number => r / Math.tan(phi / 2);

/**
 * The interior angle between a cone's base disc and its lateral face.
 *
 * ⚠ `alpha` is how far the side leans off the axis: positive when the solid
 * tapers upward. The base angle CLOSES by it and the top angle OPENS by it — a
 * cone that narrows going up is ACUTE where it meets its base.
 *
 * ⚠⚠ **This was the other way round, and every fixture was blind to it.** At
 * `alpha = 0` the two give the same 90 degrees, so a cylinder cannot tell them
 * apart, and a cone told the difference only in a number nobody had a second
 * opinion on. Derived from the cross-section rather than reasoned about: at the
 * base rim one edge runs along the base toward the axis, direction (-1, 0), and
 * the other up the slant, (r1 - r0, h) normalised. For a 10 -> 0 cone 20 tall
 * that angle is 63.435 degrees, and `PI/2 + alpha` gives 116.565 — supplementary,
 * so `tan` of half each are reciprocals, which is exactly why Draft's limit came
 * out 16.18 where the reference kernel brackets 6.18 on a base radius of 10.
 *
 * Found by the geometry-kernel session bracketing `BRepFilletAPI_MakeFillet`
 * itself after Draft and that kernel disagreed and neither could settle it.
 */
export function coneAngles(radius: number, topRadius: number, height: number) {
  const alpha = Math.atan2(radius - topRadius, height);
  return { base: Math.PI / 2 - alpha, top: Math.PI / 2 + alpha };
}

export function filletLimit(source: SolidPrimitive): FilletLimit {
  /**
   * ⚠ A body built DOWNWARD has the limit of its upright twin — it IS that body
   * mirrored, and a mirror changes no distance (`uprightTwin`). Every check
   * below reads `height > 0`, so a negative height was "degenerate": FILLET
   * refused BOX −12 as having no size, and the radius prompt offered no limit.
   */
  const p = uprightTwin(source).primitive;
  /**
   * ⚠⚠ **Non-finite dimensions are degenerate, and INFINITY is the half that got
   * through.** A NaN already landed here, because `!(NaN > 0)` is true and every
   * kind below tests its dimensions that way. Infinity passes `> 0`, so a box of
   * infinite height came back `{ kind: "limit", max: 10 }` — `Math.min(20, 20,
   * Infinity) / 2` — a confident number for a solid that cannot exist, and one
   * `FILLET` quotes to the drafter when it refuses a radius as too large.
   *
   * ⚠ **The two are one fault in two costumes.** Infinity compares as ORDERED, so
   * a range check catches it or not depending on which way the range is written;
   * NaN LOSES every comparison, so it fails `> 0` and is caught by accident. A
   * check written for one costume catches half the fault. The geometry-kernel
   * session found the reference kernel doing exactly this in both directions —
   * its area path lets NaN through and stops Infinity, its fillet path stops NaN
   * and returns `672.175693797` for a cylinder of infinite height.
   *
   * ⚠ `degenerate` rather than a fourth kind, so both costumes give one answer.
   * "No dimension to fillet" is as true of an infinite one as of a zero one.
   *
   * ⚠ **What the tests pin.** Removing this guard fails, and narrowing it to
   * NaN alone fails. Narrowing it to Infinity alone still PASSES — because
   * NaN is caught a second time by the `> 0` tests below. That is redundancy
   * rather than a coverage gap, and it is deliberate: if those range checks
   * are ever rewritten, NaN depends on this line alone. Recorded so the
   * surviving mutant reads as a decision rather than an oversight.
   */
  for (const v of Object.values(p as unknown as Record<string, unknown>)) {
    if (typeof v === "number" && !Number.isFinite(v)) return { kind: "degenerate" };
  }

  switch (p.kind) {
    case "box": {
      const m = Math.min(p.length, p.width, p.height);
      // Right angles throughout, so t = r and two fillets meet across every
      // dimension. This is the case the naive rule gets right.
      return m > 0 ? { kind: "limit", max: m / 2 } : { kind: "degenerate" };
    }

    case "cylinder": {
      if (!(p.radius > 0 && p.height > 0)) return { kind: "degenerate" };
      // Two rims at right angles: 2r <= height. And a rim fillet cuts r into the
      // plan, so it cannot exceed the radius itself.
      return { kind: "limit", max: Math.min(p.height / 2, p.radius) };
    }

    case "cone": {
      const { radius: r0, topRadius: r1, height: h } = p;
      if (!(h > 0) || !(r0 > 0 || r1 > 0)) return { kind: "degenerate" };
      const slant = Math.hypot(r0 - r1, h);
      if (!(slant > 0)) return { kind: "degenerate" };
      const { base, top } = coneAngles(r0, r1, h);

      /**
       * ⚠⚠ A true cone — `topRadius` 0 — has an APEX, not a top rim. There is
       * no second fillet to fit against, and the constraint along the slant is
       * the base fillet alone. Treating the apex as a rim would divide the
       * available slant in half for a fillet that does not exist there.
       */
      const apex = !(r1 > 0);

      // Along the slant, the two rim fillets must both fit.
      const perUnit = apex
        ? 1 / Math.tan(base / 2)
        : 1 / Math.tan(base / 2) + 1 / Math.tan(top / 2);
      const bySlant = perUnit > 0 ? slant / perUnit : Infinity;

      // And radially: each rim fillet consumes its tangent distance into that
      // rim's own disc, so it cannot exceed the disc.
      const byBase = r0 > 0 ? r0 * Math.tan(base / 2) : Infinity;
      const byTop = apex ? Infinity : r1 * Math.tan(top / 2);

      const max = Math.min(bySlant, byBase, byTop);
      return max > 0 && Number.isFinite(max) ? { kind: "limit", max } : { kind: "degenerate" };
    }

    /**
     * ⚠ Everything else answers `unknown` rather than a number, and that is not
     * the same as refusing. A sphere has no edge to fillet at all; a sweep and a
     * loft have edges whose angle varies along them, so a single limit would be
     * a lie wherever it is not the tightest point. The caller refuses these on
     * KIND, before a radius is ever asked for, and a limit computed here would
     * only give it a number to quote that meant nothing.
     */
    default:
      return { kind: "unknown" };
  }
}
