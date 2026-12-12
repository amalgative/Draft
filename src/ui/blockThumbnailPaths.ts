import type { BlockDefinition } from "../engine/scene/block";
import { flattenBlockRef, type BlockLookup } from "../engine/scene/blockGeometry";
import { entityBounds, type Entity } from "../engine/scene/entity";
import { lookupContext, previewPaths } from "../engine/render/previewGeometry";
import type { Bounds } from "../engine/viewport/camera";
import type { Point } from "../engine/geometry/vec";

/**
 * The GEOMETRY behind a block thumbnail, as SVG polyline point lists
 * (spec.md §7.4, §7.5, §11.4).
 *
 * ⚠⚠ **Separated from the component so the projection can be TESTED.** There is
 * no DOM renderer in this suite, and the one thing here that can be wrong in a
 * way nobody sees is the Y flip: drawing Y runs up and SVG's runs down, so a
 * missing negation draws every symbol as its own mirror image — and a mirrored
 * drawing still looks like a drawing. That is the defect a rendered PNG caught
 * once after 4945 tests had passed over it, and this is it made assertable.
 *
 * What a block definition LOOKS like, for the Blocks and Xrefs panels
 * (spec.md §7.4, §7.5, §11.4).
 *
 * §11.4's one-line case for the Blocks panel is "insert by picking rather than
 * by typing a name" — and a name is only half of picking. A drafter with twenty
 * door symbols cannot remember which is which by name any more than they could
 * remember it by id; the thing they recognise is the SHAPE. So the row leads
 * with the geometry and the name follows it.
 *
 * **One component for both panels, because an xref IS a block definition** — the
 * §7.5 sentence is that it "behaves as a block reference whose definition lives
 * in another file", and `XrefSource` is a field on `BlockDefinition` rather than
 * a second type. Anything that draws one draws the other for free, and the two
 * panels cannot drift apart.
 *
 * ⚠⚠ **SVG rather than a canvas, and it is not an aesthetic choice.** The file
 * chooser's preview (`drawingThumbnail.ts`) renders a whole drawing through
 * `drawEntities` onto a canvas and hands back an object URL — right for a 260 px
 * page preview with colours, linetypes and hatch fills, and wrong here. A panel
 * row is ~34 px and there is one per definition: a canvas each would mean a
 * context, a blob and a `URL.revokeObjectURL` per row per repaint, and the
 * drawing repaints constantly. This is markup, so React's own reconciliation is
 * the whole lifecycle and there is nothing to leak.
 *
 * ⚠ It also inherits `currentColor`, so it themes with the panel rather than
 * baking the literal palette `drawingThumbnail` has to hard-code for want of an
 * element to read a computed style from.
 */

/** Breathing room inside the box, in the same units as `size`. */
export const PAD = 3;

/**
 * The chord tolerance, in thumbnail PIXELS.
 *
 * ⚠ Divided by the fitted scale before use, because `flatten`'s tolerance is in
 * DRAWING units: a fixed one tessellates a 10 mm bolt smoothly and a 50 m site
 * plan into a hexagon. Expressing it in pixels makes the curve quality the same
 * at either size, and stops a 34 px thumbnail building more segments than it has
 * pixels.
 *
 * ⚠⚠ **0.15 and not 0.5, and RENDERING IT is what said so.** The first value
 * drew a circle filling the box as a 12-gon and a small one as a visible
 * HEXAGON. The test beside this compared a tiny circle against a huge one and
 * passed, because both fill the box and both were equally coarse — it proved the
 * tolerance was SCALE-FREE, which was true, and said nothing about whether it
 * was FINE ENOUGH. There is a floor on the segment count now as well.
 */
const CHORD_PX = 0.15;

/**
 * Every leaf path a definition draws, in the definition's OWN coordinates.
 *
 * ⚠ Nested references are expanded through `flattenBlockRef`, the same walk
 * rendering, bounds, picking and EXPLODE use. `flatten` alone returns NOTHING
 * for a `blockref` — deliberately, since it cannot see the definition table —
 * so a definition built out of other blocks would otherwise draw as an empty
 * box while being perfectly fine. §7.4's nesting is ordinary, not exotic.
 *
 * ⚠ The children are already in the parent's coordinates, so each nested
 * reference is expanded where it stands. Nothing is synthesised and no identity
 * transform is composed.
 */
function leavesOf(def: BlockDefinition, lookup: BlockLookup): Entity[] {
  const out: Entity[] = [];
  for (const child of def.entities) {
    if (child.type === "blockref") out.push(...flattenBlockRef(child, lookup));
    else out.push(child);
  }
  return out;
}

/**
 * The box the geometry occupies, or null when there is nothing to frame.
 *
 * ⚠⚠ **Infinite bounds are SKIPPED, not clamped.** `entityBounds` answers a
 * construction line with ±Infinity on purpose (§5.9), so one XLINE in a
 * definition would otherwise collapse every thumbnail in the panel to a dot at
 * the centre of an infinite box. `Drawing.extents` excludes them for the same
 * reason, and this is that rule applied one level down.
 */
function boundsOf(leaves: readonly Entity[]): Bounds | null {
  let box: Bounds | null = null;
  for (const e of leaves) {
    const b = entityBounds(e);
    if (!Number.isFinite(b.minX) || !Number.isFinite(b.minY)) continue;
    if (!Number.isFinite(b.maxX) || !Number.isFinite(b.maxY)) continue;
    box = box
      ? {
          minX: Math.min(box.minX, b.minX),
          minY: Math.min(box.minY, b.minY),
          maxX: Math.max(box.maxX, b.maxX),
          maxY: Math.max(box.maxY, b.maxY),
        }
      : b;
  }
  return box;
}

/**
 * `null` when there is nothing to frame at all; an EMPTY array when there is a
 * box but no path in it. Two different facts — see the component's three states.
 */
export function thumbnailPaths(
  definition: BlockDefinition,
  lookup: BlockLookup,
  size: number,
): string[] | null {
  const leaves = leavesOf(definition, lookup);
  const box = boundsOf(leaves);
  if (!box) return null;

  const spanX = box.maxX - box.minX;
  const spanY = box.maxY - box.minY;
  const span = Math.max(spanX, spanY);
  // A definition with extent in neither direction — a single point, or several
  // at one place. There is a box and no shape, which is a different fact from
  // having no geometry at all, and `k` below would be Infinity.
  if (span <= 0) return [];

  const k = (size - 2 * PAD) / span;
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  // ⚠ The two ordinates are NAMED before being formatted, and not only for
  // reading. `drafterFacingCensus` calls a template literal a sentence when it
  // starts with `${` and holds three space-separated tokens with three runs of
  // three letters — and an inline `${(size / 2 + (p.x - cx) * k).toFixed(2)}`
  // supplies all of that from the ARITHMETIC, not from any prose. Naming them
  // leaves a literal with no spaces in it at all, which is what it always was.
  const at = (p: Point): string => {
    const x = size / 2 + (p.x - cx) * k;
    // ⚠⚠ NEGATED. Drawing Y runs up, SVG's runs down.
    const y = size / 2 - (p.y - cy) * k;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  };

  const tol = CHORD_PX / k;
  /**
   * ⛔⛔ **THE PREVIEW SEAM, NOT `flatten` — MEASURED: a block whose only content
   * was a table produced an EMPTY thumbnail.** 0 paths, against 1 for the same
   * block holding a line. `boundsOf` above found the box perfectly, so the
   * component showed a framed blank rather than nothing at all, which reads as
   * "this block is empty" about a block that is not.
   *
   * ⚠ `flatten` answers *what PATH does this draw* for TRIM, FILLET and the hatch
   * boundary walker, and therefore returns nothing for table, dimension, text,
   * hatch, blockref, array, image, underlay and viewport — deliberately, with a
   * written reason per type. A thumbnail asks the other question.
   *
   * ⚠⚠ **The styles are DEFAULTS** — `lookupContext`'s own note. A table inside a
   * block thumbnails with default grid metrics, which is invisible at 64 px and
   * would not be acceptable on a surface drawn to scale.
   */
  const ctx = lookupContext(lookup, tol);
  const out: string[] = [];
  for (const e of leaves) {
    for (const path of previewPaths(e, tol, ctx)) {
      if (path.length < 2) continue;
      out.push(path.map(at).join(" "));
    }
  }
  return out;
}
