import { dist, type Point } from "./vec";

/**
 * The freehand trail (spec.md §5.15) — how a cursor's motion becomes vertices.
 *
 * Its own module rather than a closure inside the command, because the two
 * rules it holds are the whole of what SKETCH decides and both are worth
 * testing without a session: **sample by DISTANCE**, and **stay inside a vertex
 * budget by coarsening rather than by stopping.**
 *
 * ⚠ Sampling by distance rather than by time is what makes the result
 * independent of how fast the drafter moved. A time-sampled trail records a
 * slow hand densely and a fast one sparsely, so the same gesture drawn twice
 * gives two different polylines and the drafter cannot ask for the one they
 * meant.
 */

/**
 * The DEFAULT number of vertices one stroke may hold.
 *
 * A polyline carries a grip on every vertex; past about a thousand, grip
 * editing is not something a drafter can do, and a freehand line you cannot
 * correct is worse than one drawn coarsely. That is what makes 1000 the right
 * default — it is not what makes it the only answer.
 *
 * ⚠ **This was a bare constant, with a comment arguing it should never be a
 * setting** ("a property of the editor, not a preference"). The argument was
 * weaker than it read: the drafter who wants a denser contour on a big site
 * plan has a real reason, the cap never REFUSES anything, and the increment is
 * already a knob over the same quantity. `SKETCHMAX` writes it now, and this
 * is what a drawing starts with. *(Recorded because "it is a property of the
 * editor" is exactly the shape of argument that makes a limit unquestionable,
 * and this one did not survive being questioned.)*
 */
export const MAX_SKETCH_VERTICES = 1000;

/** What `SKETCHMAX` will accept — see `settingsSchema.ts` for the row. */
export const MIN_SKETCH_VERTICES_SETTING = 50;
export const MAX_SKETCH_VERTICES_SETTING = 50_000;

/**
 * Drop every second vertex, keeping the ends.
 *
 * ⚠⚠ **This is not a degradation applied to a good result.** A chain sampled
 * every `d` becomes a chain sampled every `2d` — precisely what would have been
 * recorded had the drafter asked for the doubled increment to begin with. That
 * equivalence is the entire argument for coarsening instead of refusing.
 *
 * ⚠ The LAST point is kept explicitly. Keeping even indices alone drops it
 * whenever the count is even, and a trail whose end jumps backwards under the
 * cursor reads as the command losing track of the hand.
 */
export function decimate(points: readonly Point[]): Point[] {
  if (points.length < 3) return points.map((p) => ({ ...p }));
  const out: Point[] = [];
  for (let i = 0; i < points.length; i += 2) out.push({ ...points[i] });
  const last = points[points.length - 1];
  const kept = out[out.length - 1];
  if (kept.x !== last.x || kept.y !== last.y) out.push({ ...last });
  return out;
}

/**
 * One stroke, from pen down to pen up.
 *
 * Fed cursor positions; decides which of them become vertices.
 */
export class SketchTrail {
  private readonly pts: Point[] = [];
  private effective: number;

  /** The increment the drafter asked for, kept so the echo can compare. */
  readonly requested: number;

  /** The cap this stroke honours — `SKETCHMAX`, or the default. */
  private readonly cap: number;

  constructor(increment: number, start: Point, cap: number = MAX_SKETCH_VERTICES) {
    this.requested = increment;
    this.effective = increment;
    // ⚠ Floored at 3 whatever the setting says: a cap of 1 or 2 thins the trail
    // to a single SEGMENT on every push, so the stroke stops being a record of
    // anything. `SKETCHMAX`'s own minimum is far above this; the floor is here
    // because the value also arrives from a settings FILE a drafter can edit.
    //
    // ⚠⚠ The `Math.floor` is EQUIVALENT and kept deliberately. The cap is only
    // read as `length > cap`, and a length is whole, so `> 10.7` and `> 10`
    // both first fire at 11 — no test can see the difference. It states what
    // the field means, and it stops being equivalent the day that becomes `>=`.
    this.cap = Math.max(3, Math.floor(cap));
    this.pts.push({ ...start });
  }

  /**
   * Offer a cursor position. Returns whether it became a vertex.
   *
   * ⚠ Measured from the LAST RECORDED VERTEX rather than from the previous
   * cursor position, so a hand that wanders inside the increment and comes back
   * records nothing — which is what "every increment of movement" has to mean
   * for the spacing to be uniform.
   */
  push(p: Point): boolean {
    const last = this.pts[this.pts.length - 1];
    if (dist(last, p) < this.effective) return false;
    this.pts.push({ ...p });

    if (this.pts.length > this.cap) {
      const thinned = decimate(this.pts);
      this.pts.length = 0;
      this.pts.push(...thinned);
      this.effective *= 2;
    }
    return true;
  }

  /** The vertices so far. The array is the trail's own; callers must not keep it. */
  get points(): readonly Point[] {
    return this.pts;
  }

  /** The increment this stroke ended up using, after any coarsening. */
  get increment(): number {
    return this.effective;
  }

  /**
   * Whether the budget forced a coarser increment than the one asked for.
   *
   * ⚠ Read by the command so the echo can SAY so. A drafter who asked for 2 and
   * silently received 8 would read the vertex spacing as a defect in the
   * command rather than as the budget doing its job.
   */
  get coarsened(): boolean {
    return this.effective !== this.requested;
  }
}
