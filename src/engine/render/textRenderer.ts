import { worldToScreen, type CameraState } from "../viewport/camera";
import type { TextEntity } from "../scene/entity";
import { cssFont, LINE_SPACING, underlineMetrics, type TextStyle } from "../scene/textStyle";
import { hasRuns, segmentsIn, type RunFormat } from "../scene/textRuns";

/**
 * Text rendering (spec.md §8.2).
 *
 * Two things make this different from stroking geometry:
 *
 * 1. Text height is in DRAWING units, so the pixel font size is `height × scale`.
 *    Text therefore grows and shrinks with the model, unlike lineweight. (Keeping
 *    a constant PAPER height regardless of zoom is annotative scaling — spec.md
 *    §8.8, Phase 2.7.)
 * 2. Screen Y is FLIPPED. Naively drawing into the flipped space would mirror every
 *    glyph. The fix is to translate to the anchor and then rotate by the NEGATIVE
 *    of the world rotation, leaving the glyphs themselves in an unflipped frame.
 */

/**
 * Break `content` into display lines, wrapping to `wrapWidth` when set.
 *
 * ⚠⚠ **`widthFactor` is a PARAMETER because `measureText` ignores the
 * transform** (decided 2026-08-13). This function is called from inside
 * the scaled frame — `ctx.scale(style.widthFactor, 1)` is already in force —
 * and a canvas measures the text as if it were not, so a CONDENSED style used
 * to wrap EARLY: at 0.8 the glyphs drew at 0.8× the measured width while the
 * column stayed the same, so **a fifth of every column went unused.** A drafter
 * picks 0.8 precisely to fit MORE into a column and got 20% less.
 *
 * ⚠ **The column is divided rather than the measurement multiplied**, which is
 * the same arithmetic and reads as what it is: the drawn width is
 * `measured × factor`, so the test `measured × factor ≤ column` is
 * `measured ≤ column ÷ factor`. **The column is a WORLD quantity and does not
 * live in the text's scaled frame**, which is exactly why it is the odd one out
 * — the alignment shift and the mask ARE in that frame, are computed unscaled,
 * and are correct because the frame scales them afterwards.
 *
 * ⚠ **This RE-FLOWS existing wrapped notes** in any drawing using a width
 * factor, which is why it needed asking rather than fixing quietly. Nothing
 * moves at 1.0, and 1.0 is every shipped style.
 */
/**
 * The CSS font for one run: the entity's style with the run's overrides on top.
 *
 * ⚠⚠ **A run is a DELTA over `TextStyle`, which is why §8.2 needed no new
 * rendering concept.** `cssFont` already turns `bold`, `italic` and `font` into
 * a canvas font string; a run just changes some of them first.
 *
 * ⚠ `heightFactor` multiplies the PIXEL height rather than the style's, and the
 * floor of 1 is `cssFont`'s own — a zero or negative factor from a file would
 * otherwise ask the canvas for a zero-sized font and get an unpredictable one.
 */
function runFont(style: TextStyle, f: RunFormat, pixelHeight: number): string {
  const over: TextStyle = {
    ...style,
    /**
     * ⛔⛔ **The run's family FIRST, then the style's whole stack** — found on
     * screen, 2026-09-29. A run carries a BARE family (it is what MTEXT's `\f`
     * writes), so a face this machine lacks — Century Gothic in a stock
     * Chromium — fell through to the browser's DEFAULT, a serif: a sans note
     * re-rendered in Times the moment its font was changed. The style's stack
     * ends in a generic on purpose (`fontStackFor`), so it is the fallback the
     * drafter already chose. Quoted, because a family is not always a CSS
     * identifier.
     */
    ...(f.font !== undefined ? { font: `"${f.font.replace(/["']/g, "")}", ${style.font}` } : {}),
    ...(f.bold !== undefined ? { bold: f.bold } : {}),
    ...(f.italic !== undefined ? { italic: f.italic } : {}),
  };
  return cssFont(over, pixelHeight * (f.heightFactor ?? 1));
}

/**
 * Is this run underlined? The run's own value if it has one, else the style's.
 *
 * ⚠ Exactly `runFont`'s resolution rule — a run is a DELTA over `TextStyle` —
 * but it cannot go through `cssFont`, because **underline is not part of a CSS
 * font string.** `bold` and `italic` select a face; underline is a mark drawn
 * beside the glyphs, so it is the one of the three that needs its own painting.
 */
const runUnderlined = (style: TextStyle, f: RunFormat): boolean =>
  f.underline ?? style.underline;

/**
 * Draw the underline for a stretch already painted at `(x, baseline)`.
 *
 * ⚠ `fillRect`, not a stroked line: a stroke straddles its path and lands on a
 * half-pixel at most zooms, which reads as a blurred or doubled rule. A filled
 * rectangle is the mark the drafter asked for at every scale.
 *
 * ⚠ Offset and weight are fractions of the drawn height rather than constants,
 * so an underline tracks `\H0.66667x;` and §8.8's annotation scaling the way the
 * glyphs do. A constant would detach from small runs, which is where the real
 * drawings put their formatting.
 */
function paintUnderline(
  ctx: CanvasRenderingContext2D,
  x: number,
  baseline: number,
  width: number,
  drawnHeight: number,
): void {
  if (!(width > 0) || !(drawnHeight > 0)) return;
  const { offset, weight } = underlineMetrics(drawnHeight);
  // ⚠ A floor of one DEVICE pixel on screen only: at far zoom-out the rule would
  // otherwise round to nothing and an underlined note would look plain. The plot
  // sinks have no such floor, because a plot has no zoom to be far out at.
  ctx.fillRect(x, baseline + offset, width, Math.max(weight, 1));
}

/** Where one displayed line begins and ends within `content`. */
export interface LineSpan {
  readonly from: number;
  readonly to: number;
}

/**
 * The same wrap as `wrapLines`, reported as OFFSETS rather than as strings.
 *
 * ⚠⚠ **§8.2's per-run formatting needs to know WHERE a line is**, not merely
 * what it says. `wrapLines` trims each line, so its output is not a substring at
 * any known index — and a run is a range into `content`, so without offsets a
 * renderer cannot tell which formatting covers the line it is about to draw.
 *
 * ⚠ **Measurement is a callback rather than a canvas.** A run can change the
 * font, so the width of a candidate line is not `ctx.measureText` of it — it is
 * the sum of its segments, each measured in its own font. Passing the measure in
 * keeps the wrapping algorithm ignorant of fonts entirely, and lets a headless
 * caller supply an estimate.
 *
 * ⚠⚠ **This is the same algorithm as `wrapLines`, and that is a hazard**: two
 * implementations of a wrap will eventually disagree, and the one nobody watches
 * will be the one that is wrong. `wrapLines` is therefore the ORACLE in
 * `textWrapSpans.test.ts` — the spans are sliced back out of `content` and must
 * equal its output exactly, over every case including the trimming.
 */
export function wrapSpans(
  content: string,
  wrapWidthPx: number | undefined,
  widthFactor: number,
  measure: (from: number, to: number) => number,
): LineSpan[] {
  const out: LineSpan[] = [];
  // Explicit newlines always break, wrapped or not — and an unwrapped paragraph
  // is NOT trimmed, which `wrapLines` does by returning the split directly.
  let paraStart = 0;
  const wrapping = wrapWidthPx !== undefined && wrapWidthPx > 0;
  const column = wrapping
    ? widthFactor > 0
      ? wrapWidthPx / widthFactor
      : wrapWidthPx
    : 0;

  for (const para of content.split("\n")) {
    const paraEnd = paraStart + para.length;
    if (!wrapping) {
      out.push({ from: paraStart, to: paraEnd });
      paraStart = paraEnd + 1;
      continue;
    }
    // ⚠ Trimmed by LENGTH rather than by a whitespace regex, so it agrees with
    // `String.prototype.trimEnd` on every character it considers whitespace
    // rather than on the ones a hand-written class happens to list.
    const trimmedEnd = (from: number, to: number): LineSpan => ({
      from,
      to: from + content.slice(from, to).trimEnd().length,
    });

    let lineFrom = paraStart;
    let lineTo = paraStart;
    let at = paraStart;
    for (const token of para.split(/(\s+)/).filter((w) => w.length)) {
      const tFrom = at;
      const tTo = at + token.length;
      at = tTo;
      if (lineTo > lineFrom && measure(lineFrom, tTo) > column) {
        out.push(trimmedEnd(lineFrom, lineTo));
        // The carried word, trimStart-ed: a whitespace token leaves the next
        // line empty, which is exactly what `line = word.trimStart()` does.
        lineFrom = tFrom + (token.length - token.trimStart().length);
        lineTo = tTo;
      } else {
        if (lineTo === lineFrom) lineFrom = tFrom;
        lineTo = tTo;
      }
    }
    out.push(trimmedEnd(lineFrom, lineTo));
    paraStart = paraEnd + 1;
  }
  return out;
}

export function wrapLines(
  ctx: CanvasRenderingContext2D,
  content: string,
  wrapWidthPx: number | undefined,
  widthFactor = 1,
): string[] {
  /**
   * ⚠⚠ **ONE implementation, not two.** This was the algorithm and `wrapSpans`
   * repeated it in offsets; **two implementations of a wrap will eventually
   * disagree, and the one nobody watches is the one that will be wrong.** So
   * this now delegates, and the existing wrap tests cover both.
   *
   * ⚠ The merge was not taken on faith: before it, `wrapSpans` was compared to
   * this function's own output over **448 combinations** — 14 texts, 8 widths,
   * 4 width factors, trimming included — and agreed on every one. That test has
   * been retired rather than kept, because comparing a function to itself
   * through a delegation proves nothing.
   */
  return wrapSpans(content, wrapWidthPx, widthFactor, (from, to) =>
    ctx.measureText(content.slice(from, to)).width,
  ).map((s) => content.slice(s.from, s.to));
}

/**
 * §8.2's background mask, as the padding around the glyphs.
 *
 * A fraction of the line height rather than a fixed pixel count, so the mask
 * scales with the text instead of pinching at high zoom. §8.2 does not give a
 * figure; the conventional equivalent defaults to no extra border at all, which leaves
 * ascenders and descenders touching the edge and reads as a clipped label. An
 * eighth of a line is the smallest gap that still looks deliberate.
 */
const MASK_PAD = 0.125;

export function drawText(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  e: TextEntity,
  style: TextStyle,
  color: string,
  /**
   * What §8.2's mask is filled with — "matching the viewport background".
   *
   * Passed IN rather than read from the theme, because the answer differs by
   * SURFACE: on screen it is the canvas background, on a plotted sheet it is the
   * paper. A mask that stored or assumed one colour would print as a grey block
   * on white, which is the one thing a mask must never do.
   *
   * Undefined means the caller has no background to match, and the mask is
   * skipped rather than guessed at.
   */
  background?: string,
): void {
  const pixelHeight = e.height * cam.scale;
  // Below about a pixel, glyphs are illegible mush that also costs real time to
  // rasterise. Other CAD programs hide text at small scales for the same reason.
  if (pixelHeight < 2) return;

  const anchor = worldToScreen(cam, e.at.x, e.at.y);

  ctx.save();
  ctx.fillStyle = color;
  ctx.setLineDash([]); // a dashed layer linetype must not dash the glyphs
  ctx.font = cssFont(style, pixelHeight);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign =
    e.hAlign === "center" ? "center" : e.hAlign === "right" ? "right" : "left";

  ctx.translate(anchor.x, anchor.y);
  // Negative because screen Y is flipped: a CCW world rotation is CW on canvas.
  ctx.rotate(-e.rotation);
  if (style.widthFactor !== 1) ctx.scale(style.widthFactor, 1);
  if (style.obliqueAngle) {
    // Fake italic: shear along X. Negative to lean the same way as the world angle.
    ctx.transform(1, 0, -Math.tan((style.obliqueAngle * Math.PI) / 180), 1, 0, 0);
  }

  const wrapPx = e.wrapWidth === undefined ? undefined : e.wrapWidth * cam.scale;
  /**
   * ⚠⚠ **§8.2's RUNS CHANGE WHAT A LINE MEASURES**, so they change where it
   * WRAPS. A bold word is wider than the same word plain; measuring the line in
   * the entity's own font would break it in the wrong place and the drafter
   * would see a ragged column with no cause on screen.
   *
   * ⚠ The base font is restored afterwards, because everything below — the mask,
   * the plain path — assumes `ctx.font` is still the entity's.
   */
  const base = cssFont(style, pixelHeight);
  const formatted = hasRuns(e.runs);
  const measure = formatted
    ? (from: number, to: number): number => {
        let w = 0;
        for (const seg of segmentsIn(e.content, e.runs, from, to)) {
          ctx.font = runFont(style, seg.format, pixelHeight);
          w += ctx.measureText(seg.text).width;
        }
        ctx.font = base;
        return w;
      }
    : (from: number, to: number): number => ctx.measureText(e.content.slice(from, to)).width;

  const spans = wrapSpans(e.content, wrapPx, style.widthFactor, measure);
  const lines = spans.map((sp) => e.content.slice(sp.from, sp.to));
  const lineStep = pixelHeight * LINE_SPACING;

  // Vertical placement. The first line's baseline sits at the anchor for
  // "baseline"; the others offset the whole block. Screen Y grows DOWNWARD, so a
  // block extending upward from the anchor uses negative offsets.
  const blockHeight = lines.length * lineStep;
  let firstBaseline: number;
  switch (e.vAlign) {
    case "top":
      firstBaseline = pixelHeight;
      break;
    case "middle":
      // The AVERAGE of the two cases either side, which is what makes the three
      // mutually consistent — and what `textLocalBox` has always assumed, so a
      // middle-aligned block's pick box and its glyphs finally agree.
      //
      // The previous form (`blockHeight / 2 - lineStep + pixelHeight`) is right
      // for ONE line and hangs a multi-line block entirely BELOW the anchor:
      // three lines came out two whole lines low, lower even than `top`. It
      // survived because every middle-aligned text in the app so far — dimension
      // text — is a single line, where the two forms differ by a fifth of a line.
      firstBaseline = (pixelHeight + (-blockHeight + lineStep)) / 2;
      break;
    case "bottom":
      firstBaseline = -blockHeight + lineStep;
      break;
    default: // baseline — the anchor IS the first line's baseline
      firstBaseline = 0;
  }

  /**
   * §8.2: "MText and dimension text may draw a solid fill behind themselves …
   * so geometry passing behind stays readable."
   *
   * Drawn HERE, inside the same transform as the glyphs, so the mask rotates,
   * shears and scales with them for free — and one call covers both halves of
   * that sentence, because `dimensionRenderer` routes its text through this
   * function rather than having a second `fillText` path.
   *
   * ⚠ **Measured with `measureText` rather than reusing `textLocalBox`**, which
   * is the box picking and bounds use. That one is deliberately an ESTIMATE —
   * its own comment says so, it does not know about `widthFactor`, and with a
   * wrap width it estimates the line count. An estimate is the right thing for a
   * broad-phase pick box and the wrong thing for a mask: one that fails to cover
   * a glyph edge is worse than no mask, because it draws attention to exactly
   * the thing it was meant to hide. Two boxes, two jobs, said out loud.
   */
  if (e.background && background !== undefined && lines.length) {
    // ⚠ Through the same `measure` the wrap used, so a formatted line's mask is
    // as wide as its glyphs. `ctx.measureText` would size the box in the
    // entity's font and leave a bold word hanging out of its own backing.
    let widest = 0;
    for (const sp of spans) widest = Math.max(widest, measure(sp.from, sp.to));
    const pad = pixelHeight * MASK_PAD;
    // `textAlign` has already been set from `hAlign`, and the glyphs are drawn
    // at x = 0 — so the box hangs off that origin the same way they do.
    const left =
      e.hAlign === "center" ? -widest / 2 : e.hAlign === "right" ? -widest : 0;
    // From the ascent above the first baseline to the descent below the last.
    const top = firstBaseline - pixelHeight;
    const bottom = firstBaseline + (lines.length - 1) * lineStep + pixelHeight * 0.25;
    ctx.save();
    ctx.fillStyle = background;
    ctx.fillRect(left - pad, top - pad, widest + pad * 2, bottom - top + pad * 2);
    ctx.restore();
  }

  if (!formatted) {
    // ⚠⚠ The unformatted path is untouched — one `fillText` per line, with
    // `textAlign` doing the placement. **99.6% of the corpus's MTEXTs land here**, and
    // a text with no runs must draw exactly the pixels it drew before §8.2.
    lines.forEach((line, i) => {
      const y = firstBaseline + i * lineStep;
      ctx.fillText(line, 0, y);
      /**
       * ⚠ Still the unformatted path: no runs, so the STYLE decides, and a style
       * with `underline: false` — every style shipped before 2026-09-11 and
       * every one loaded from an older file — draws exactly the pixels it drew
       * before. The branch costs one boolean test per line.
       */
      if (style.underline) {
        const w = ctx.measureText(line).width;
        const x = e.hAlign === "center" ? -w / 2 : e.hAlign === "right" ? -w : 0;
        paintUnderline(ctx, x, y, w, pixelHeight);
      }
    });
  } else {
    /**
     * ⚠⚠ **SEGMENTED, and the alignment has to be done by hand.** `textAlign`
     * centres or right-aligns whatever single string it is given, so drawing
     * three segments with `textAlign = "center"` would centre each one on the
     * origin and stack them on top of each other. The pen starts where the whole
     * line starts and advances.
     */
    ctx.textAlign = "left";
    spans.forEach((sp, i) => {
      const y = firstBaseline + i * lineStep;
      const total = measure(sp.from, sp.to);
      let x = e.hAlign === "center" ? -total / 2 : e.hAlign === "right" ? -total : 0;
      for (const seg of segmentsIn(e.content, e.runs, sp.from, sp.to)) {
        ctx.font = runFont(style, seg.format, pixelHeight);
        // ⚠ One baseline for every segment, whatever its height factor: a
        // smaller run sits ON the line rather than floating in the middle of it,
        // which is what `\H0.66667x;` means in the drawings that carry it.
        ctx.fillText(seg.text, x, y);
        const w = ctx.measureText(seg.text).width;
        // ⚠ Per SEGMENT, so an underlined stretch inside a plain line underlines
        // only itself — which is what a range-scoped run means, and what a
        // per-line rule would quietly get wrong.
        if (runUnderlined(style, seg.format)) {
          paintUnderline(ctx, x, y, w, pixelHeight * (seg.format.heightFactor ?? 1));
        }
        x += w;
      }
    });
    ctx.font = base;
  }

  ctx.restore();
}
