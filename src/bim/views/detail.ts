/**
 * Detail level (spec.md §11.5).
 *
 * **NEW in Build**, and it closes a gap `solve.ts`'s header has carried since Phase 1:
 * *"every layer boundary is emitted, which is the fine representation — so a 1:200 plan will
 * currently draw layer lines it should not."*
 *
 * > §11.5: *"Coarse, medium, fine — chosen per view, with each element type declaring what it
 * > draws at each. **A wall at coarse is two lines; at fine it is its layers.** This is what
 * > lets a 1:100 general arrangement and a 1:20 enlargement share one model without either
 * > looking wrong."*
 *
 * ⚠ **Detail level changes what is DRAWN, never what the model IS.** The joins are solved on
 * the whole model at full detail and the drawing is thinned afterwards — see `solve.ts`. A
 * coarse view that solved coarse geometry would be a second solver, and B6 exists to refuse
 * exactly that.
 */

import type { DetailLevel } from "./view";
import type { WallLayer } from "../element/wallType";

/**
 * Which of a wall's layer boundaries a view draws (§11.5).
 *
 * A wall with `n` layers has `n + 1` boundaries, outermost first (`wallType.ts`'s convention).
 *
 * | Level | Draws | Because |
 * |---|---|---|
 * | **coarse** | the two outer faces | §11.5's own example: *"a wall at coarse is two lines"* |
 * | **medium** | the faces plus the **core** boundaries | §4.2 makes layer *function* structural, and the core is the one a general-arrangement plan cares about — it is what a setting-out dimension measures to |
 * | **fine** | every boundary | *"at fine it is its layers"* |
 *
 * ⚠ **Medium is a reading, not a quotation.** §11.5 names coarse and fine and leaves medium to
 * the element type — *"each element type declaring what it draws at each"*. Showing the core
 * is the choice that makes medium *useful* rather than a copy of one neighbour, and it is
 * recorded here as a reading so a project that disagrees changes a rule rather than an
 * archaeology problem.
 */
export function drawnBoundaries(layers: readonly WallLayer[], detail: DetailLevel): number[] {
  const last = layers.length; // boundary count is layers.length + 1, indices 0..last
  if (last <= 0) return [0];
  if (detail === "fine") return Array.from({ length: last + 1 }, (_, i) => i);
  if (detail === "coarse") return [0, last];

  // medium: the faces, plus the boundaries either side of the structural core.
  const kept = new Set<number>([0, last]);
  layers.forEach((layer, i) => {
    if (layer.function === "structure") {
      kept.add(i);
      kept.add(i + 1);
    }
  });
  return [...kept].sort((a, b) => a - b);
}

/**
 * Whether a door or window draws its leaf and swing (§11.5, §5.1).
 *
 * ⚠ **At coarse a door is the OPENING and nothing else** — the wall is still cut, so the hole
 * is there; what goes is the leaf and the arc. That is what a 1:200 plan wants, and drawing a
 * swing arc at that scale is the *"black smear"* §1.6 describes for over-dense hatch.
 */
export function drawsOpeningSymbol(detail: DetailLevel): boolean {
  return detail !== "coarse";
}

/**
 * Whether §5.3's reveal returns are drawn (§11.5).
 *
 * ⚠ **Fine only.** A reveal return is a detail of how a finish wraps a jamb — the thing a 1:20
 * enlargement is *for*. At 1:100 it is two extra lines inside an opening a few millimetres
 * wide on paper.
 */
export function drawsReveals(detail: DetailLevel): boolean {
  return detail === "fine";
}
