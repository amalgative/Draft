import { plotSheet, type PaperRect, type PlotSheetOptions, type PlotSink } from "./plotSheet";
import type { PlotPrimitive } from "./plotGeometry";
import { plotTextCorners } from "../scene/textExtent";
import { placedCorners } from "../scene/underlay";
import type { Drawing } from "../scene/drawing";
import type { Layout } from "../scene/layout";
import type { Point } from "../geometry/vec";

/**
 * What is actually ON a sheet — the plot's own extents, in paper units.
 *
 * ⚠⚠ **A SINK on the real walk, not a second opinion about what plots.** The
 * alternative is a loop over `layout.space.all()` re-deciding which layers are
 * plottable, which viewports are on, what a plot style hides and what an
 * annotative label's size is — every one of those a chance to disagree with the
 * thing it is describing. `plotSheet` already answers all of it; this listens.
 *
 * ⚠⚠ **The CLIP is honoured, and that is the whole reason this is not a
 * bounding box of entities.** A viewport onto a four-hundred-foot site plan
 * emits every line of it, clipped to a twelve-inch window; extents taken from
 * the primitives alone would be four hundred feet across, and "plot the
 * extents" would produce a sheet of empty paper with a building somewhere in
 * the middle of it.
 *
 * ⚠ **The paper is NOT included**, which is what distinguishes this from
 * `Drawing.extents()`. That one frames a sheet for the SCREEN and deliberately
 * includes the page, so a blank sheet still has something to zoom to. Here the
 * page is the thing being decided, and a page that always contained the whole
 * sheet would make this option mean nothing.
 */
export function plotExtents(
  drawing: Drawing,
  layout: Layout,
  options: PlotSheetOptions = {},
): PaperRect | null {
  const sink = new BoundsSink();
  plotSheet(drawing, layout, sink, options);
  return sink.result();
}

/**
 * ⛔ Text WAS measured here with an ASSUMED 0.62 em advance — "wider than any of
 * the standard faces averages". An average is not a bound: `ABC` is 2.06 em in
 * Helvetica against 1.86 assumed, so a sheet's extents shaved the end off a
 * line of capitals, which is exactly the quiet loss this note promised it could
 * not cause. The corners now come from `plotTextCorners` (`scene/textExtent.ts`),
 * which measures each glyph in the standard face the PDF sink draws it in —
 * the same function model space's extents use, so the two cannot disagree.
 */
class BoundsSink implements PlotSink {
  private box: Box | null = null;
  /**
   * The clip in force, as boxes.
   *
   * ⚠ A rectangle rather than the polygon, which OVER-estimates for a rotated
   * or L-shaped clip. That is the safe direction — a slightly generous page
   * loses nothing — and the common case, a §9 viewport, is a rectangle.
   */
  private readonly clips: (Box | null)[] = [];

  draw(primitive: PlotPrimitive): void {
    if (primitive.kind === "stroke") {
      this.include(primitive.points);
      return;
    }
    if (primitive.kind === "fill") {
      for (const loop of primitive.loops) this.include(loop);
      return;
    }
    if (primitive.kind === "text") {
      this.include(plotTextCorners(primitive));
      return;
    }
    if (primitive.kind === "raster") {
      // ⚠⚠ **`placedCorners`, NOT a box and NOT a second copy of the maths.**
      // A rotated or mirrored page's extent is its four placed corners, and an
      // axis-aligned box would crop the sheet wherever a tilted scan reaches
      // furthest. `scene/underlay.ts` already owns how a page lands — this
      // primitive carries the scene's own placement fields so that one function
      // can answer here too.
      this.include(placedCorners(primitive));
      return;
    }
    // ⚠⚠ **THE TAIL USED TO ASSUME TEXT.** Every sink here is a chain of `if`s,
    // and whatever fell past them went to the text path unchecked.
    //
    // ⚠ **This sink was in fact already safe, and it is worth saying WHY rather
    // than leaving the guard looking redundant.** Measured 2026-09-06 by adding
    // a fourth member and reverting: the tail hands the whole primitive to a
    // function typed `PlotText`, and `PlotText | PlotRaster` is not assignable
    // to `PlotText` — the `kind` discriminant alone settles it, whatever fields
    // the new member has. **The protection is the parameter type, not the
    // property reads.** A tail that used the fields inline, or one typed loosely
    // enough to take either, would have had none.
    //
    // ⚠⚠ `plotSheet`'s transform had NONE, and that is the case this rule
    // exists for: it spreads the primitive into an object literal, so a
    // text-shaped member compiled clean there while failing in all three sinks.
    //
    // ⚠ Compile-time only, and deliberately not a throw: `PlotPrimitive` is
    // closed, so this is unreachable at runtime, and a sink that crashes mid
    // sheet is worse than one that omits a shape. The value is that adding a
    // member fails HERE, by name, in every sink at once.
    const never: never = primitive;
    void never;
  }

  pushClip(loop: readonly Point[]): void {
    /**
     * ⚠ **Pushed unconditionally, and a degenerate loop clips NOTHING.** Every
     * push is paired with a pop by `plotSheet`, so skipping one here would pop
     * somebody else's clip and let the rest of the sheet escape it. `CanvasSink`
     * makes the same promise in the same words, and for the same reason: a
     * viewport with a broken frame must not silently become unclipped.
     */
    const box = loop.length < 3 ? this.clip() : intersect(this.clip(), boxOf(loop));
    this.clips.push(box);
  }

  popClip(): void {
    this.clips.pop();
  }

  result(): PaperRect | null {
    const b = this.box;
    return b ? { min: { x: b.minX, y: b.minY }, max: { x: b.maxX, y: b.maxY } } : null;
  }

  /** The clip in force, or null for none. */
  private clip(): Box | null {
    return this.clips.length ? this.clips[this.clips.length - 1] : null;
  }

  private include(points: readonly Point[]): void {
    if (!points.length) return;
    const drawn = intersect(boxOf(points), this.clip());
    // ⚠ Wholly outside the clip is not "a box of zero size at the edge" — it is
    // nothing at all, and adding its corner would stretch the extents to a
    // place with no ink on it.
    if (!drawn) return;
    this.box = this.box ? union(this.box, drawn) : drawn;
  }
}

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function boxOf(points: readonly Point[]): Box {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

function union(a: Box, b: Box): Box {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

/** Null when they do not overlap at all. ⚠ A null clip means "no clip". */
function intersect(a: Box | null, b: Box | null): Box | null {
  if (!a) return b;
  if (!b) return a;
  const box = {
    minX: Math.max(a.minX, b.minX),
    minY: Math.max(a.minY, b.minY),
    maxX: Math.min(a.maxX, b.maxX),
    maxY: Math.min(a.maxY, b.maxY),
  };
  return box.maxX >= box.minX && box.maxY >= box.minY ? box : null;
}
