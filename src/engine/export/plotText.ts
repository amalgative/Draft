import type { PlotText } from "./plotGeometry";
/**
 * ⚠ `LINE_SPACING` from its OWN module rather than `plotGeometry`'s alias of it
 * (`PLOT_LINE_SPACING = LINE_SPACING`): `scene/textExtent.ts` lays text out
 * through this file for the extents, and the scene must not reach `plotGeometry`
 * at runtime — that module imports `entity.ts`, which imports the extents, and
 * the cycle would close. The type import above is erased.
 */
import { LINE_SPACING as PLOT_LINE_SPACING } from "../scene/textStyle";
/**
 * ⚠⚠ **The SCREEN's wrap, not a second one.** `plotText.ts` exists because two
 * renderers walking one rule separately is what this repository's longest audit
 * is a list of, and this module already carried a private `wrapToWidth` that was
 * that exact hazard in miniature — the same algorithm as `wrapSpans`, written
 * twice. §8.2's runs are what forced the question: a run is a RANGE, so a line
 * has to be known by its offsets rather than by its characters, and `wrapLines`
 * trims so its output is a substring at no known index.
 *
 * ⚠ `wrapSpans` was built for this caller before this caller existed — its own
 * note says measurement is a callback *"so a headless caller can supply an
 * estimate"*. Importing it adds no new layering: `plotSheet` and `plotReport`
 * already read `../render/`.
 */
import { wrapSpans } from "../render/textRenderer";
import { hasRuns, segmentsIn, type RunFormat } from "../scene/textRuns";

/**
 * The mask's padding, as a fraction of the text size.
 *
 * ⚠ The same figure `render/textRenderer.ts` uses, so a masked note is the same
 * size on paper as on screen — the two were already equal by coincidence and
 * are now equal on purpose.
 */
const MASK_PAD = 0.125;

/**
 * Where the lines of a plotted text go, in the TEXT'S OWN FRAME (spec.md §8.2).
 *
 * There are two plot renderers — the PDF writer and the preview canvas — and the
 * alignment rules are the same rules for both. A second copy would be a second
 * chance to place a right-aligned title block entry differently on the paper
 * from the way the preview showed it, which is the one thing a preview must not
 * do.
 *
 * ⚠ **The METRICS are not shared and must not be**: pdf-lib measures a string in
 * the embedded font and a canvas measures it in the browser's, and each renderer
 * has to place text where IT will draw it. So the caller passes `measure`, and
 * what is shared is everything downstream of the width.
 *
 * ⚠ **Offsets are Y-UP and UNROTATED**, in multiples of the text's own size. A
 * caller applies `t.rotation` itself — the PDF page is Y-up and rotates
 * counter-clockwise, a canvas is Y-down and rotates the other way, and a helper
 * that tried to serve both would have to know which.
 */

/**
 * Width of one stretch of text at a given size, in the caller's own units.
 *
 * ⚠⚠ **`format` is what makes §8.2's runs measurable.** A bold face is wider
 * than a regular one, so a sink that measured every segment in the style's own
 * face would centre a heading off its own centre and size its mask too small —
 * the half of this defect that survives *"the text looks bold now"*, and the
 * half `plotPdf` already wrote a note about for STYLE-level bold.
 *
 * ⚠ Optional, so a caller with no runs is unchanged and every existing sink
 * keeps compiling. Absent means the text's own resolved face.
 */
export type TextMeasure = (line: string, size: number, format?: RunFormat) => number;

/**
 * One formatted stretch of a placed line (§8.2).
 *
 * ⚠ `size` is already multiplied by the run's `heightFactor`, so a sink draws
 * at the size it is given and never re-applies the factor. Two places applying
 * one multiplier is how a taller run comes out taller on one surface than the
 * other, which is the class this whole module exists to prevent.
 */
export interface PlacedSegment {
  text: string;
  /** Along the baseline, from the LINE's own start. */
  dx: number;
  /** Device units, `heightFactor` included. */
  size: number;
  format: RunFormat;
}

export interface PlacedTextLine {
  /** Along the text's baseline direction, from the anchor. */
  dx: number;
  /** Up from the anchor. */
  dy: number;
  /**
   * The line split by its formatting, in order and covering it exactly.
   *
   * ⚠⚠ **Always present, and a plain line is ONE segment** rather than an empty
   * array or an absent field. A sink that walks segments therefore needs no
   * branch for the unformatted case, and there is no second code path that
   * only formatted text exercises — which is what stops the common case
   * rotting behind the rare one.
   *
   * ⚠⚠ **`text` WAS a field here and was REMOVED, deliberately.** Adding
   * `segments` beside it left all three sinks compiling and still drawing the
   * whole line in one face — `tsc` named nobody, because an ADDITIVE field asks
   * no question of anyone. Taking `text` away is what turned a silent
   * half-landing into three compile errors, which is the same move `splineOf`
   * makes for §5.8's NURBS: **widen the type where the consumers must answer,
   * not where they may ignore it.**
   */
  segments: PlacedSegment[];
}

export interface PlotTextLayout {
  lines: PlacedTextLine[];
  /**
   * §8.2's background mask, in the same unrotated frame. Absent when the text
   * carries no mask.
   */
  mask?: { x: number; y: number; width: number; height: number };
}

/**
 * The vertical shift the anchor's own alignment asks for.
 *
 * One function because the mask and the lines must agree: they were computed
 * from two copies of this expression, which is a defect waiting for one of them
 * to be adjusted.
 */
function verticalShift(vAlign: PlotText["vAlign"], size: number, lineCount: number): number {
  /**
   * ⚠⚠ **It depended on nothing but the alignment, and it had to depend on the
   * LINE COUNT.** These were three constants — `-0.35`, `-1` and `+0.2` times
   * the size — while the screen shifts the whole block by its height
   * (`render/textRenderer.ts`). Two consequences, both silent:
   *
   * - **Single line, `middle`:** the screen drops the baseline half a size
   *   below the anchor and this dropped it 0.35 — so **every dimension number
   *   sat 15% of its own height higher on paper than on screen**, riding the
   *   dimension line rather than centred on it. Dimension text is single-line
   *   and middle-aligned, so this was on every sheet ever plotted.
   * - **Multi-line:** the screen shifts by `(n-1)` line steps and this did not
   *   shift at all, so a three-line bottom-aligned schedule cell sat inside its
   *   box on screen and hung two lines out of it on paper.
   *
   * ⚠ **Written as the negative of the screen's `firstBaseline`**, because that
   * is exactly what it is: the plot frame is Y-UP and the screen's is Y-down.
   * Deriving it any other way would be a second expression of one rule.
   */
  const step = size * PLOT_LINE_SPACING;
  const block = lineCount * step;
  switch (vAlign) {
    case "top":
      return -size;
    case "middle":
      // The AVERAGE of `top` and `bottom`, which is what makes the three
      // mutually consistent — the screen's own note says so.
      return -(size + (-block + step)) / 2;
    case "bottom":
      return block - step;
    default:
      // Baseline: the anchor IS the first line's baseline.
      return 0;
  }
}

/** Horizontal offset for a run of the given width. */
function horizontalShift(hAlign: PlotText["hAlign"], width: number): number {
  return hAlign === "center" ? -width / 2 : hAlign === "right" ? -width : 0;
}

/** The family, weight and slant one segment is actually drawn in. */
export interface ResolvedFace {
  family: string;
  bold: boolean;
  italic: boolean;
  /**
   * ⚠⚠ **Resolved here with the other two, drawn by neither of them.** `family`,
   * `bold` and `italic` select a FACE; underline is a mark beside the glyphs, so
   * each sink paints it itself — a rectangle on canvas, a line on the page.
   *
   * ⚠ It still belongs in this answer rather than in each sink, for this
   * module's own stated reason: the question *"is this stretch underlined"* is
   * identical for both and only the idiom differs. Two sinks each resolving
   * `format.underline ?? t.underline ?? false` is two places to get a
   * precedence wrong.
   */
  underline: boolean;
}

/**
 * A run's formatting resolved against the text's own style (§8.2).
 *
 * ⚠⚠ **A run is a DELTA and this is the one place that is applied.** Both sinks
 * need the answer and neither may compute it: a canvas builds a CSS font string
 * and a PDF resolves an embedded face, so the IDIOM differs while the question
 * — *which family, bold or not, italic or not* — is identical. That split is
 * this module's whole reason for existing, and `plotTextTransform` above is the
 * same shape for the width factor and the oblique angle.
 *
 * ⚠ `fontFamily` rather than the composed `font` string, because `typographyOf`
 * sets it on every `PlotText` it builds and parsing a family back out of a CSS
 * shorthand is a second grammar to get wrong.
 */
export function faceOf(t: PlotText, format: RunFormat): ResolvedFace {
  return {
    family: format.font ?? t.fontFamily ?? "sans-serif",
    bold: format.bold ?? t.bold ?? false,
    italic: format.italic ?? t.italic ?? false,
    underline: format.underline ?? t.underline ?? false,
  };
}

/**
 * §8.2's width factor and oblique angle, as a transform in the text's OWN
 * frame — applied by each sink around the glyphs, exactly as the screen does.
 *
 * ⚠⚠ **Shared because the MATH must not differ, applied per sink because the
 * IDIOM must.** A canvas takes `scale`/`transform`, a PDF page takes a
 * concatenated matrix, and the audit this closes is a list of what happens when
 * two renderers each compute the same quantity correctly and differently. The
 * screen's own version is `textRenderer.ts:98`; this is the same two lines with
 * the numbers named.
 *
 * ⚠ **`shear` is NEGATIVE**, matching the screen: a positive oblique angle
 * leans the glyphs the same way as a positive world rotation. The sign is the
 * one part of this that looks arbitrary and is not — getting it backwards
 * mirrors the slant instead of removing it, which reads as a font bug rather
 * than a transform bug.
 *
 * ⚠ **Identity when the style says nothing**, so a sink can skip the whole
 * apparatus rather than pushing a no-op matrix around every string on a sheet.
 */
export interface PlotTextTransform {
  /** Horizontal scale about the anchor. */
  scaleX: number;
  /** X shear per unit of Y — `-tan(oblique)`. */
  shear: number;
  /** False when both are the identity and the sink can draw plainly. */
  active: boolean;
}

export function plotTextTransform(t: PlotText): PlotTextTransform {
  const scaleX = t.widthFactor ?? 1;
  const shear = t.obliqueAngle ? -Math.tan((t.obliqueAngle * Math.PI) / 180) : 0;
  return { scaleX, shear, active: scaleX !== 1 || shear !== 0 };
}

/**
 * Lay out one plotted text at a size the caller has already resolved.
 *
 * `size` is in the caller's device units — points for PDF, pixels for a canvas —
 * and every offset comes back in those same units.
 */
export function plotTextLayout(t: PlotText, size: number, measure: TextMeasure): PlotTextLayout {
  /**
   * ⚠ **The wrap column is in the primitive's own units and `size` is in the
   * caller's**, so it makes the same trip the height did. `t.height` is the
   * paper height and `size` the device one, so their ratio IS the conversion —
   * no caller has to be told it, and none can get it wrong differently.
   */
  const toDevice = t.height > 0 ? size / t.height : 1;
  /**
   * ⚠⚠ **The column is divided by the WIDTH FACTOR, exactly as the screen's
   * `wrapLines` divides it** (2026-08-13). `measure` answers in the text's own
   * unscaled frame and the sink applies `scaleX` around the glyphs afterwards,
   * so the drawn width is `measured × scaleX` — while the column is a PAPER
   * quantity that the frame never scales. Comparing the two directly wrapped a
   * condensed style early and left `1 − factor` of every column empty.
   *
   * ⚠ **Both surfaces changed in the same commit and neither could see the
   * other.** This module exists because the screen and the plot walking one
   * rule separately is what this repo's longest audit is a list of; the fix
   * belongs on both sides of it or on neither.
   */
  const factor = plotTextTransform(t).scaleX;
  /**
   * ⚠ `wrapSpans` divides the column by the width factor ITSELF, so this passes
   * the raw column and the factor rather than dividing here. Doing both would
   * wrap a condensed style at `factor` squared, which is the same defect this
   * line was written to fix in 2026-08-13 arriving from the other direction.
   */
  const column = t.wrapWidth === undefined ? undefined : t.wrapWidth * toDevice;

  /**
   * The width of `[from, to)` — the SUM of its segments, each in its own face.
   *
   * ⚠⚠ This is the function `wrapSpans` was given a callback for. Measuring the
   * slice in one face would wrap a line holding a bold word too late, so the
   * bold word runs past the column it was wrapped to.
   */
  const measureRange = (from: number, to: number): number => {
    if (!hasRuns(t.runs)) return measure(t.content.slice(from, to), size);
    let width = 0;
    for (const seg of segmentsIn(t.content, t.runs, from, to)) {
      width += measure(seg.text, size * (seg.format.heightFactor ?? 1), seg.format);
    }
    return width;
  };

  const spans = wrapSpans(t.content, column, factor, measureRange);
  const vShift = verticalShift(t.vAlign, size, spans.length);

  const placed: PlacedTextLine[] = spans.map((span, i) => {
    /**
     * ⚠ `segmentsIn` covers the range EXACTLY and in order including the
     * unformatted gaps, so the pen advances without also consulting `content`.
     * Its own note gives the reason: two ways of deciding what to draw is how a
     * segment gets drawn twice or skipped.
     */
    const raw = hasRuns(t.runs)
      ? segmentsIn(t.content, t.runs, span.from, span.to)
      : [{ text: t.content.slice(span.from, span.to), format: {} as RunFormat }];

    let cursor = 0;
    const segments: PlacedSegment[] = raw.map((seg) => {
      const segSize = size * (seg.format.heightFactor ?? 1);
      const at = cursor;
      cursor += measure(seg.text, segSize, seg.format);
      return { text: seg.text, dx: at, size: segSize, format: seg.format };
    });

    const lineWidth = cursor;
    const dx = horizontalShift(t.hAlign, lineWidth);
    return {
      dx,
      // Lines advance DOWN the text's own frame from the first one.
      dy: -i * size * PLOT_LINE_SPACING + vShift,
      segments,
    };
  });

  if (!t.background) return { lines: placed };

  let widest = 0;
  for (const line of placed) {
    const last = line.segments[line.segments.length - 1];
    widest = Math.max(widest, last ? last.dx + measure(last.text, last.size, last.format) : 0);
  }
  const pad = size * MASK_PAD;
  /**
   * ⚠⚠ **The mask covered the descenders and not the glyphs.** Its top was a
   * quarter of a size above the baseline, so a masked dimension over a hatch
   * plotted with the hatch running straight through the digits and a thin white
   * bar underneath them — **worse than no mask**, which is the exact failure the
   * screen's own note argues against.
   *
   * A full EM of ascent above the first baseline and a quarter below the last,
   * which is what `render/textRenderer.ts` measures.
   */
  const top = vShift + size;
  const bottom = vShift - (placed.length - 1) * size * PLOT_LINE_SPACING - size * 0.25;

  return {
    lines: placed,
    mask: {
      x: horizontalShift(t.hAlign, widest) - pad,
      y: bottom - pad,
      width: widest + pad * 2,
      height: top - bottom + pad * 2,
    },
  };
}
