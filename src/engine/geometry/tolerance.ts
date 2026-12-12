/**
 * How finely a curve is flattened into segments — §16.9's tessellation
 * tolerance, expressed so it can be relative to the curve itself.
 *
 * ⚠⚠ **`0.01` in drawing units was consistent everywhere and therefore wrong at
 * one end of the range.** The flattening is a SAGITTA rule — `tessellateArc`
 * computes `2·acos(1 − tolerance/r)` — so the only quantity that has ever
 * mattered is the RATIO of the tolerance to the curve's own radius. A fixed
 * numerator against a varying denominator delivers, measured on a full circle:
 *
 * ```
 * radius     segments    sagitta as a fraction of r
 *   0.1          7          9.9%      <- a detail
 *   1           23          0.9%
 * 1000         703          0.001%    <- a site plan
 * ```
 *
 * ⛔ And below the tolerance there is no rule at all: `tessellateArc`'s formula
 * is guarded by `tolerance < r`, so at `r <= 0.01` it is skipped entirely and
 * every arc falls to a flat 8 segments however small it gets. **Making the
 * tolerance a fraction of `r` deletes that branch rather than clamping it** —
 * `r/100 < r` holds for every positive radius.
 *
 * ⚠ **This argument is not new in this repo; it was already accepted for
 * splines.** `defaultSampleTolerance` says it in as many words: *"RELATIVE to
 * the curve's own size, not absolute, because an importer does not know the
 * drawing's units. A tolerance of 0.01 is invisible on a building and ruinous
 * on a bolt."* The flattening that feeds §16.11's solids never got the same
 * treatment — and passing it an absolute number actively OVERRODE the relative
 * default the spline sampler already had.
 */

/** An absolute sagitta in drawing units, or a fraction of the curve's radius. */
export type Tolerance = number | { readonly ofRadius: number };

/**
 * §16.9's tolerance for geometry that gets BAKED — profile sections and sweep
 * paths, which are frozen into a solid and which nothing downstream recovers.
 *
 * ⚠⚠ **A TWO-HUNDREDTH, and the number is not a taste — it is forced by two
 * thresholds Draft already had.** I first proposed a hundredth on the argument
 * that it leaves `r = 1` byte-identical, which is true and was the wrong
 * criterion: **the count that an absolute `0.01` happened to give at `r = 1`
 * was already sitting on the wrong side of both.** Measured:
 *
 * ```
 *    k    segs   turn/vertex   vs CORNER_TURN 15deg   ring volume  vs 0.99
 * 1/100     23     15.65deg      OVER -- picket fence     0.98761   FAILS
 * 1/200     32     11.25deg      under                    0.99359   OK
 * ```
 *
 * ⚠ `CORNER_TURN` (`solid.ts`) treats a vertex turning more than 15 degrees as
 * a CORNER that earns its own edge. A 23-segment circle turns 15.65 degrees at
 * every vertex, so every facet becomes an edge — **the picket fence §16.9
 * exists to refuse.** And `sweep.test.ts` requires a swept ring's volume within
 * 1% of the analytic figure; an inscribed 23-gon is 1.24% under.
 *
 * ⚠⚠ **Which means Draft picket-fences a UNIT-RADIUS loft today**, before any
 * of this: the old absolute rule gave 24 points at `r = 1` too. The existing
 * test hid it by using `r = 5`, where `0.01` bought 51 points. *The absolute
 * tolerance was not merely coarse at small sizes — at ordinary ones it sat one
 * segment from a visible defect.*
 *
 * ⚠ It is also the kernel's `meshTolerance` constant, which is a coincidence
 * worth noting rather than the reason.
 */
export const SECTION_TOLERANCE: Tolerance = { ofRadius: 1 / 200 };

/** Value equality, for the flatten cache. */
export const sameTolerance = (a: Tolerance, b: Tolerance): boolean =>
  typeof a === "number" || typeof b === "number"
    ? a === b
    : a.ofRadius === b.ofRadius;
