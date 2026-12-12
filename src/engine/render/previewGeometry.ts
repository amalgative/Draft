import type { Entity } from "../scene/entity";
import type { Drawing } from "../scene/drawing";
import { entityBounds, flatten } from "../scene/entity";
import type { Point } from "../geometry/vec";
import type { Tolerance } from "../geometry/tolerance";
import { plotPrimitives, type PlotContext } from "../export/plotGeometry";
import { defaultDimStyles } from "../scene/dimStyle";
import { defaultTextStyles } from "../scene/textStyle";
import { defaultTableStyles } from "../scene/tableStyle";

/**
 * ⚠ A fixed WORLD tolerance for previews: a ghost is transient, and the
 * committed geometry is re-tessellated by the renderer at the true zoom.
 *
 * ⛔ It lives HERE, on the engine side, so `previewContext` and the caller that
 * passes a tolerance to `previewPaths` read the SAME number. Declaring it next
 * to the ghost helper and leaving a literal in the context would have been two
 * numbers with a comment claiming they were one.
 */
export const GHOST_TOLERANCE = 0.01;

/**
 * What an entity LOOKS LIKE — as distinct from what can be OPERATED ON.
 *
 * ## ⛔⛔ THE CONTRACT COLLISION THIS EXISTS TO RESOLVE
 *
 * `flatten` answers *"what PATH does this draw"* and is read by TRIM, FILLET,
 * JOIN, DIVIDE, the hatch boundary walker and the 3D pane — operations that must
 * not treat an annotation as geometry to cut. So it returns **nothing** for
 * table, dimension, text, blockref, array, hatch, image, underlay and viewport,
 * and every one of those returns is deliberate and documented in its own case.
 *
 * ⚠⚠ **But six commands, the grips and the version diff ask `flatten` a
 * different question**: *what does this look like, so I can ghost it.* For those
 * nine types the answer came back empty, and **the preview drew nothing at all**
 * — measured on a table: **0 px of ghost against 1,328 px in an equal control
 * band.** It was reported by moving a table and seeing no preview.
 *
 * ⛔ **Adding a case to `flatten` is the cheap fix and it is wrong**: a table
 * that flattens to its grid becomes a table TRIM can cut. The two questions need
 * two functions, which is what this is.
 *
 * ## ⚠⚠ IT DELEGATES RATHER THAN ENUMERATING, AND THAT IS THE DESIGN
 *
 * `plotPrimitives` **already** answers *"what does this look like"* for all
 * twenty entity types — it has to, or they could not be plotted. So this is not
 * a second pile of per-type geometry to drift against the first; it is the
 * existing answer, reused.
 *
 * ⛔ The alternative — a `switch` here with a case per type — would be a third
 * description of every entity's appearance, and the one that nothing else
 * exercises. `tableParts`, `dimensionRenderer` and `flattenBlockRef` are already
 * two; a third would rot silently the first time a type gained a feature.
 *
 * ⚠ **The fast path stays `flatten`**, which is `WeakMap`-cached per entity, so
 * a selection of lines, arcs and polylines — nearly every selection — costs
 * exactly what it costs today. Only the types that flatten deliberately refuses
 * reach `plotPrimitives`.
 */
export function previewPaths(e: Entity, tolerance: Tolerance, ctx: PlotContext): Point[][] {
  /*
   * ⚠ Real geometry first and unchanged. This is not an optimisation: it keeps
   * the ghost for every path entity BYTE-IDENTICAL to what it drew before, so
   * this change cannot regress the case that already worked.
   */
  const real = flatten(e, tolerance);
  if (real.length) return real;

  const out: Point[][] = [];
  for (const p of plotPrimitives(e, ctx)) {
    if (p.kind === "stroke") {
      if (p.points.length > 1) out.push(p.points);
    } else if (p.kind === "fill") {
      // ⚠ A fill ghosts as its OUTLINE. A ghost is a wireframe hint of where
      // something will land, and a filled shape drawn solid over the drawing
      // would hide what the drafter is aiming at.
      for (const loop of p.loops) if (loop.length > 1) out.push(loop);
    }
    // ⚠ `text` and `raster` carry no outline of their own — a PlotText is a
    // string and a position, a PlotRaster is pixels. They fall through to the
    // box below, which is the honest answer rather than an invented glyph.
  }
  if (out.length) return out;

  /**
   * ⛔ **THE LAST RESORT IS A BOX, AND IT IS A REAL ANSWER RATHER THAN A
   * FALLBACK.** Text, images and underlays have an extent and no stroked path.
   * Every CAD ghosts them as their frame, because *where it will land* is the
   * whole question a preview answers and the frame says it exactly.
   *
   * ⚠ `entityBounds` is total over `Entity`, so this cannot return empty for a
   * type that draws anything — which is the property the defect needed.
   */
  const b = entityBounds(e);
  /*
   * ⛔⛔ **A DEGENERATE BOX IS REFUSED, and finding that out was the point of
   * the point test.** A POINT's bounds are its own position — zero wide and
   * zero high — and the first version of this guard only rejected an INVERTED
   * box, so a point came back as five identical coordinates: a path that draws
   * nothing while telling its caller it is a path. ⚠ The requirement is extent
   * in at least ONE axis, which still admits a genuinely flat underlay while
   * refusing everything that collapses to a dot.
   */
  if (!Number.isFinite(b.minX) || !Number.isFinite(b.minY)) return [];
  if (!(b.maxX > b.minX) && !(b.maxY > b.minY)) return [];
  return [
    [
      { x: b.minX, y: b.minY },
      { x: b.maxX, y: b.minY },
      { x: b.maxX, y: b.maxY },
      { x: b.minX, y: b.maxY },
      { x: b.minX, y: b.minY },
    ],
  ];
}

/**
 * A preview `PlotContext` for a caller that has a **block lookup and no
 * `Drawing`** — the block-definition thumbnail, and the version diff.
 *
 * ## ⚠⚠ WHY THIS EXISTS RATHER THAN A NEW PARAMETER ON THOSE CALLERS
 *
 * `PlotContext` asks for nine required fields, and it was tempting to read that
 * as "it wants a `Drawing`". It does not, and its own comment says so: *"A
 * function rather than the drawing, because plotting is downstream of it."* Of
 * the nine, four are ink the preview layer overrides, one is the tolerance, one
 * is the block lookup the caller already holds — and only **three are style
 * tables**.
 *
 * ⚠⚠ **Those three are supplied as DEFAULTS**, so a dimension or a piece of text
 * inside a block is shaped by the default style rather than the drawing's own.
 *
 * ⚠ **Measured limit of that claim, rather than assumed:** mutating the
 * `tableStyle` here to return nothing killed no test — a table's grid comes from
 * its own `colWidths`/`rowHeights`, so for TABLES the default is harmless. The
 * exposure is dimensions and text, whose geometry does read their style, and
 * **that half is not covered by a test here.** Stated rather than implied, so
 * nobody reads the paragraph above as a guarantee that was checked.
 *
 * ⛔ Either way this is wrong for anything a drafter measures — use
 * `previewContext` with the real drawing on a surface that draws to scale.
 *
 * ⚠ `patternOf` and `arrayItems` are deliberately absent: a hatch falls back to
 * a solid fill, which `previewPaths` then draws as its outline, and an array
 * falls back to its bounding box. Both are the honest answer for a caller that
 * cannot resolve them, and both beat drawing nothing.
 */
export function lookupContext(blocks: PlotContext["blocks"], tolerance: number): PlotContext {
  return {
    color: "#ff00ff",
    lineweight: 0,
    dashes: [],
    blocks,
    dimStyle: () => defaultDimStyles()[0]!,
    textStyle: () => defaultTextStyles()[0]!,
    tableStyle: () => defaultTableStyles()[0]!,
    // ⚠ A dimension's measurement never reaches a path — `plotPrimitives` emits
    // it as a `PlotText`, which has no outline and falls through to the extent
    // box. So the formatting is genuinely unused here, and a real formatter
    // would be a claim about units this caller cannot make.
    formatMeasurement: (v) => String(v),
    tolerance,
  };
}

/**
 * A `PlotContext` for previewing, built from a drawing.
 *
 * ⚠⚠ **The INK fields are neutral on purpose.** A ghost draws in its own
 * colour and weight — the preview layer decides that — so colour, lineweight
 * and dashes here would be read by nothing and are set to values that say so
 * rather than to something that looks meaningful.
 *
 * ⚠ The LOOKUPS are the real ones: a blockref's ghost needs its definition, an
 * array's needs its items, and a table's grid needs its style. Those are what
 * make this a description of the actual entity rather than of a default one.
 */
export function previewContext(
  drawing: Drawing,
  /**
   * ⛔⛔ **IT MUST BE THE SAME NUMBER THE CALLER PASSES TO `previewPaths`, and
   * this parameter exists because it was not.** `tolerance` here is what
   * `plotPrimitives` tessellates with — the ANNOTATION half — while
   * `previewPaths`' own argument governs `flatten`, the PATH half. Hardcoded to
   * `GHOST_TOLERANCE`, INSERT and XATTACH passed 0.05 for their blocks and got
   * 0.05 for the lines and **0.01 for the tables and dimensions in the same
   * ghost**: one preview, two densities.
   *
   * ⚠ It went unnoticed because the test that fixed 0.05 in place measured a
   * CIRCLE — the flatten half. Nothing curved was reaching the other one. The
   * grip-drag preview, which needs a zoom-dependent tolerance rather than a
   * fixed one, is what made the two visibly disagree.
   */
  tolerance: number = GHOST_TOLERANCE,
): PlotContext {
  return {
    // ⚠ Not a colour a ghost will use — the preview layer overrides it. Named
    // rather than `""` so a leak shows up as an obviously wrong colour on
    // screen instead of as a silent default.
    color: "#ff00ff",
    lineweight: 0,
    dashes: [],
    blocks: (id) => drawing.block(id),
    arrayItems: (e) => (e.type === "array" ? drawing.arrayItems(e) : []),
    dimStyle: (id) => drawing.dimStyle(id),
    textStyle: (id) => drawing.textStyle(id),
    tableStyle: (id) => drawing.tableStyle(id),
    // ⚠ Passed by REFERENCE, as plotSheet.ts:436 does. It is a property the
    // shell injects rather than a method, because the shell owns the unit
    // settings — so a dimension's ghost shows the text a drafter will
    // actually read, in their units.
    formatMeasurement: drawing.formatMeasurement,
    patternOf: (name) => drawing.patternDefinition(name),
    patternUnitScale: drawing.patternUnitScale,
    // ⚠ The caller's, not a constant — see the parameter's note.
    tolerance,
  };
}
