import { StandardFontEmbedder, type StandardFonts } from "pdf-lib";
import { standardFaceFor } from "../export/plotFont";
import { isWinAnsi } from "../export/plotGlyphs";
import { faceOf, plotTextLayout, plotTextTransform, type TextMeasure } from "../export/plotText";
import type { PlotText } from "../export/plotGeometry";
import type { Point } from "../geometry/vec";
import type { RunFormat } from "./textRuns";
import { hasRuns } from "./textRuns";
import { cssFont, defaultTextStyles, effectiveTextStyle, type TextStyle } from "./textStyle";
import type { TextEntity } from "./entity";

/**
 * Where a text's GLYPHS are, without a canvas (spec.md §8.2) — the extent ZOOM
 * Extents, PLOT ▸ Extents and a plot's Fit frame by.
 *
 * ⛔⛔ **THE EXTENTS FRAMED A BOX TEXT BY ITS BOX, AND A WORD WIDER THAN ITS BOX
 * DRAWS PAST IT** (found by driving the built app, 2026-10-07). `NEW`, `TEXT`, a
 * box about 160 px wide, `ABC` — one word cannot wrap, so it drew far wider than
 * its column; `ZOOM E` and a plot's *Extents, Fit* both framed the COLUMN, and the
 * saved PDF had `AB` cut at the paper's right edge and `C` off the page.
 * `textLocalBox` took the width as `wrapWidth` whenever there was one, so
 * overflow was invisible to every extent in the application.
 *
 * ⚠⚠ **THE SAME LAYOUT THE PAPER USES, NOT A THIRD ONE.** There were already two
 * headless guesses at a text's size — `estimateTextWidth`'s 0.62 em average for
 * the R-tree and `plotExtents`' own 0.62 em for a sheet — beside the two real
 * layouts, the screen's and `plotTextLayout`. This module lays a text out with
 * `plotTextLayout` itself (the wrap, the runs, the alignment, the line advance)
 * and measures it with the **standard face the PDF writer would draw it in**,
 * glyph by glyph, so the box is where the plotted ink is rather than where an
 * average says it should be. An average is not a bound: `ABC` is 2.06 em in
 * Helvetica and 0.62 em × 3 is 1.86, so even the sheet's extents shaved the `C`.
 *
 * ⚠ **Advances are summed UNKERNED**, deliberately. `pdf-lib`'s own
 * `widthOfTextAtSize` subtracts kerning, but `drawText` writes a plain `Tj` and
 * no reader kerns one — so the unkerned sum is what lands on the page, and it is
 * never the narrower of the two.
 *
 * ⚠ **A character the standard face cannot encode measures a full em.** The PDF
 * draws a substitute for it (`plotGlyphs.ts`) and the screen draws the real
 * glyph, which for a CJK label is a full-width em; neither is wider than that.
 *
 * ⚠ **What this cannot see**: a plot that EMBEDS a system face (`plotPdf.ts`'s
 * pre-pass) draws in that face's metrics, and the screen in the browser's. A
 * face that is metrically the standard one — Liberation Sans, Nimbus Sans,
 * Arial — lands exactly here; a markedly wider one can still run a little past
 * the frame. That is the known limit, not an oversight.
 */

/** The shipped Standard style — what a text whose style is not in reach is measured in. */
const FALLBACK_STYLE: TextStyle = defaultTextStyles()[0];

const embedders = new Map<StandardFonts, StandardFontEmbedder>();
const advances = new Map<StandardFonts, Map<string, number>>();

/** One character's advance in ems, in one standard face. */
function advanceEm(face: StandardFonts, ch: string): number {
  let table = advances.get(face);
  if (!table) {
    table = new Map();
    advances.set(face, table);
  }
  const known = table.get(ch);
  if (known !== undefined) return known;
  let em = 1;
  if (isWinAnsi(ch)) {
    let embedder = embedders.get(face);
    if (!embedder) {
      embedder = StandardFontEmbedder.for(face as never);
      embedders.set(face, embedder);
    }
    em = embedder.widthOfTextAtSize(ch, 1000) / 1000;
  }
  table.set(ch, em);
  return em;
}

/**
 * The measure for one plotted text: each segment in the standard face its own
 * formatting resolves to — `faceOf` then `standardFaceFor`, the two calls the PDF
 * sink makes — so a bold run is measured bold.
 */
export function standardMeasure(t: PlotText): TextMeasure {
  return (line: string, size: number, format?: RunFormat): number => {
    const f = faceOf(t, format ?? {});
    const face = standardFaceFor({ family: f.family, bold: f.bold, italic: f.italic }).face;
    let em = 0;
    for (const ch of line) em += advanceEm(face, ch);
    return em * size;
  };
}

/**
 * The typography a `PlotText` carries, from a style.
 *
 * ⚠ **Moved here from `plotGeometry.ts`, unchanged**, so the plot's walk and this
 * module build a text's primitive with ONE function — the extent cannot be of a
 * text set in a different face from the one the paper sets it in.
 *
 * ⚠ **Omitted when they are the identity**, so a plot of ordinary text carries
 * no extra fields and every existing expectation of a `PlotText` still holds.
 */
export function typographyOf(style: TextStyle, height: number) {
  return {
    font: cssFont(style, height),
    fontFamily: style.font,
    ...(style.bold ? { bold: true } : {}),
    ...(style.underline ? { underline: true } : {}),
    ...(style.italic ? { italic: true } : {}),
    ...(style.widthFactor !== 1 ? { widthFactor: style.widthFactor } : {}),
    ...(style.obliqueAngle ? { obliqueAngle: style.obliqueAngle } : {}),
  };
}

/**
 * The plot primitive for one text entity — the plot's walk calls this, and so
 * does every extent below.
 *
 * The text's own stretch and lean (§7.4) fold into the style through
 * `effectiveTextStyle`, exactly as on screen.
 */
export function plotTextOf(e: TextEntity, style: TextStyle, color: string): PlotText {
  return {
    kind: "text",
    at: e.at,
    content: e.content,
    height: e.height,
    rotation: e.rotation,
    hAlign: e.hAlign,
    vAlign: e.vAlign,
    color,
    ...typographyOf(effectiveTextStyle(style, e), e.height),
    // ⚠ Carried, so the paper wraps where the screen wraps.
    // ⚠⚠ This comment read "it was the ONE field of `TextEntity` the plot
    // dropped" and that stopped being true the day §8.2's runs landed
    // (2026-09-07) — a second dropped field, arriving beside a sentence saying
    // there could not be one. **A completeness claim about a struct rots the day
    // the struct grows**, which is why the count is gone rather than corrected.
    ...(e.wrapWidth ? { wrapWidth: e.wrapWidth } : {}),
    ...(e.background ? { background: true } : {}),
    // ⚠ Spread-guarded like its neighbours so a text with no formatting produces
    // a byte-identical primitive to the one it produced before runs existed —
    // which is what lets the existing plot fixtures stay as they are and mean
    // what they meant.
    ...(hasRuns(e.runs) ? { runs: e.runs } : {}),
  };
}

/**
 * A plotted text's glyph box as four corners per line, in the primitive's own
 * units, through its own frame.
 *
 * The same transform `CanvasSink` and the PDF sink apply — rotation, then §8.2's
 * width factor and oblique shear — so a rotated title-block note contributes the
 * box it actually occupies rather than an axis-aligned guess about it.
 *
 * ⚠ Moved from `plotExtents.ts`, which measured with an assumed 0.62 em advance;
 * the box logic is unchanged and the measure is now the face's own.
 */
export function plotTextCorners(t: PlotText, measure: TextMeasure = standardMeasure(t)): Point[] {
  const layout = plotTextLayout(t, t.height, measure);
  const shape = plotTextTransform(t);
  const cos = Math.cos(t.rotation);
  const sin = Math.sin(t.rotation);

  const corners: Point[] = [];
  for (const line of layout.lines) {
    /**
     * ⚠⚠ **Summed over the segments rather than taken from the line's own
     * characters.** This read `line.text.length`, and a line holding a run at
     * `\H2x` is twice as wide as its character count says — so the extents
     * clipped a heading out of its own sheet. The last segment already carries
     * the running offset, so the width is where it ends.
     */
    const last = line.segments[line.segments.length - 1];
    const width = last ? last.dx + measure(last.text, last.size, last.format) : 0;
    /**
     * ⚠ The TALLEST segment sets the ascent, not the text's own height: a run
     * with a height factor above one rises above the line it sits on, and a box
     * measured from `t.height` would cut it off.
     */
    const ascent = line.segments.reduce((h, s) => Math.max(h, s.size), t.height);
    // The glyph box in the text's own frame: the baseline is `dy`, and letters
    // run up from it by the em and down by a descender.
    for (const [x, y] of [
      [line.dx, line.dy - t.height * 0.25],
      [line.dx + width, line.dy - t.height * 0.25],
      [line.dx + width, line.dy + ascent],
      [line.dx, line.dy + ascent],
    ]) {
      // §8.2's stretch and shear, in the text's frame, before the rotation —
      // the order the sinks use.
      const sx = shape.active ? x * shape.scaleX + y * shape.shear : x;
      const sy = y;
      corners.push({ x: t.at.x + sx * cos - sy * sin, y: t.at.y + sx * sin + sy * cos });
    }
  }
  // A text with no lines still occupies its anchor, and returning nothing would
  // silently drop an empty attribute from the extents rather than say so.
  return corners.length ? corners : [t.at];
}

/**
 * Where a text entity's glyphs are, in world units — its style when the caller
 * has one, the shipped Standard style when it does not.
 */
export function textGlyphCorners(e: TextEntity, style?: TextStyle): Point[] {
  return plotTextCorners(plotTextOf(e, style ?? FALLBACK_STYLE, ""));
}

/**
 * Is `p` on one of the text's drawn LINES — inside a line's glyph box, or within
 * `tol` of it?
 *
 * ⚠⚠ **Clicking any DRAWN letter selects the text** (decided 2026-10-07), the
 * overflow included, matching the extents. Each line is its own box — the four
 * corners `plotTextCorners` gives it, through rotation, width factor and oblique
 * — so a click in the gap at the end of a SHORT line, or in the empty band below
 * a word that never wrapped, is not a hit: only where a line actually draws.
 */
export function textGlyphHit(e: TextEntity, p: Point, tol: number, style?: TextStyle): boolean {
  const corners = textGlyphCorners(e, style);
  for (let i = 0; i + 3 < corners.length; i += 4) {
    if (inQuad(corners.slice(i, i + 4), p, tol)) return true;
  }
  return false;
}

/** Inside a convex quad, or within `tol` of its outline. */
function inQuad(q: readonly Point[], p: Point, tol: number): boolean {
  let sign = 0;
  let inside = true;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (cross === 0) continue;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) inside = false;
  }
  // ⚠ `sign !== 0`: an EMPTY line's box has no width, every cross product is
  // zero, and without this every point in the plane would be "inside" it.
  if (inside && sign !== 0) return true;
  for (let i = 0; i < 4; i++) {
    if (segmentDistance(p, q[i], q[(i + 1) % 4]) <= tol) return true;
  }
  return false;
}

function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * How many lines a text lays out to — the wrap the paper and the screen both
 * use, rather than an estimate from its total length.
 */
export function textLineCount(e: TextEntity, style?: TextStyle): number {
  const t = plotTextOf(e, style ?? FALLBACK_STYLE, "");
  return plotTextLayout(t, t.height, standardMeasure(t)).lines.length;
}

/**
 * How wide one LINE of text draws, in world units, set in `style` at `height` —
 * its width factor included.
 *
 * The measure `TABLEDIT Fit` sizes a column by, so a column fitted to its text
 * holds that text on one line when the row is wrapped by the same glyphs.
 */
export function textAdvance(line: string, height: number, style?: TextStyle): number {
  const t: PlotText = {
    kind: "text",
    at: { x: 0, y: 0 },
    content: line,
    height,
    rotation: 0,
    hAlign: "left",
    vAlign: "baseline",
    color: "",
    ...typographyOf(style ?? FALLBACK_STYLE, height),
  };
  return standardMeasure(t)(line, height) * plotTextTransform(t).scaleX;
}

/** The placement fields every drawn string carries — a text entity's, or a dimension's number. */
export interface PlacedTextFields {
  at: Point;
  content: string;
  height: number;
  rotation: number;
  hAlign: PlotText["hAlign"];
  vAlign: PlotText["vAlign"];
}

/**
 * Where a placed string's glyphs are, set in `style` — for a string that is
 * not a text entity: a dimension's number, a leader's note.
 *
 * ⚠ Built exactly as `plotGeometry.ts` builds a dimension's text primitive —
 * the placement plus `typographyOf` of the dimension's text style — so the
 * extent is of the string the paper draws.
 */
export function placedTextCorners(text: PlacedTextFields, style?: TextStyle): Point[] {
  return plotTextCorners({
    kind: "text",
    at: text.at,
    content: text.content,
    height: text.height,
    rotation: text.rotation,
    hAlign: text.hAlign,
    vAlign: text.vAlign,
    color: "",
    ...typographyOf(style ?? FALLBACK_STYLE, text.height),
  });
}
