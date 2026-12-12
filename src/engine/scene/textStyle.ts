/**
 * Text styles (spec.md §8.2).
 *
 * A named dictionary of font and effects that text entities reference. Editing a
 * style restyles every entity using it — the same indirection layers give
 * appearance, and the reason dimensions can share one typographic decision.
 */
export type TextStyleId = string;

export interface TextStyle {
  readonly id: TextStyleId;
  name: string;
  /** CSS font family stack. */
  font: string;
  /**
   * Default height in drawing units. A text entity may override it; a style height
   * of 0 means "always ask", which is the conventional rule for a
   * variable-height style.
   */
  height: number;
  /** Horizontal stretch. 1 is normal; 0.8 condenses. */
  widthFactor: number;
  /** Oblique (fake-italic) slant in degrees. */
  obliqueAngle: number;
  bold: boolean;
  italic: boolean;
  /**
   * ⚠⚠ **New in §8.2, and the only one of the three that is.** `bold` and
   * `italic` above have been live end to end since runs arrived — written by
   * `dwgImport` from MTEXT's `\f…|b1|i0`, carried on `TextRun`, drawn by
   * `textRenderer` and `plotText`. **`underline` existed nowhere in
   * `src/engine/` or `src/io/`**, which is why it is the one that touches the
   * parser, the writer, the renderer and the round trip.
   *
   * ⚠ Optional on the wire and defaulted `false` on read, so a style written by
   * any earlier build loads unchanged. Absent must mean exactly today's
   * behaviour — `textRuns.ts`'s own rule, applied one level up.
   */
  underline: boolean;
}

/**
 * Where an underline sits and how heavy it is, as fractions of the DRAWN height.
 *
 * ⚠⚠ **Beside `cssFont` and for the same reason.** `cssFont` is the shared rule
 * for which FACE a stretch is drawn in; this is the shared rule for the mark
 * drawn beside it. Three surfaces need the answer — the screen, the canvas plot
 * and the PDF — and the audit this repository keeps is a list of what happens
 * when two renderers each compute the same quantity correctly and differently.
 *
 * ⚠ Fractions rather than constants, so the rule tracks `\H0.66667x;` and §8.8's
 * annotation scaling the way the glyphs do. A constant would detach from small
 * runs, which is exactly where the real drawings put their formatting.
 *
 * ⚠ The sign convention is the CALLER's: `offset` is a distance BELOW the
 * baseline, and a Y-down surface adds it while a Y-up surface subtracts it.
 * Returning a signed number here would be picking one of the two.
 */
export const underlineMetrics = (drawnHeight: number): { offset: number; weight: number } => ({
  offset: drawnHeight * 0.14,
  weight: Math.max(drawnHeight * 0.06, 0),
});

export const DEFAULT_TEXT_STYLE_ID = "Standard";

export function defaultTextStyles(): TextStyle[] {
  return [
    {
      id: DEFAULT_TEXT_STYLE_ID,
      name: "Standard",
      // A stack rather than one family: CAD annotation is conventionally a
      // simple sans, and this degrades sensibly across platforms.
      font: '"Helvetica Neue", Helvetica, Arial, sans-serif',
      height: 0,
      widthFactor: 1,
      obliqueAngle: 0,
      bold: false,
      italic: false,
      underline: false,
    },
  ];
}

/**
 * The style ONE text draws with — its style, with the text's own `stretch` and
 * `lean` folded into the width factor and the oblique (spec.md §7.4).
 *
 * ⚠⚠ **One function, because four surfaces draw text** — the screen, the canvas
 * plot, the PDF and the DWG/DXF writers — and each already applies a style's
 * width factor and oblique correctly. Folding the text's own frame in HERE is
 * what lets all four draw a stretched text without any of them learning that a
 * text can be stretched. A surface that read `stretch` itself would be the fifth
 * copy of the rule, and the one to drift.
 *
 * The composition is exact. Every surface maps a glyph point `(u, v)` — `u`
 * along the baseline, `v` up, in text heights — to `(w·u + w·tanφ·v, v)` for a
 * style's factor `w` and oblique `φ` (`textRenderer`'s `scale` then `transform`).
 * The text's own frame applies after it, `(s·x + k·y, y)`, and the product is
 * the same shape with `w' = s·w` and `w'·tanφ' = s·w·tanφ + k`.
 *
 * ⚠ Returns the style ITSELF when the text carries neither field, so the common
 * case allocates nothing and compares identical.
 */
export function effectiveTextStyle(
  style: TextStyle,
  text: { readonly stretch?: number; readonly lean?: number },
): TextStyle {
  const s = text.stretch ?? 1;
  const k = text.lean ?? 0;
  if (s === 1 && k === 0) return style;
  const w = style.widthFactor * s;
  const tan = Math.tan((style.obliqueAngle * Math.PI) / 180) + (w !== 0 ? k / w : 0);
  return { ...style, widthFactor: w, obliqueAngle: (Math.atan(tan) * 180) / Math.PI };
}

/** Build a CSS font string for a style at a given pixel size. */
export function cssFont(style: TextStyle, pixelHeight: number): string {
  const weight = style.bold ? "700" : "400";
  const slant = style.italic ? "italic" : "normal";
  // Canvas has no width-factor, so the caller applies it as a horizontal scale.
  return `${slant} ${weight} ${Math.max(1, pixelHeight)}px ${style.font}`;
}

/**
 * Estimated width of a string in drawing units, WITHOUT a canvas.
 *
 * `entityBounds` and `hitTest` live in the headless engine and are exercised by
 * tests with no DOM, so they cannot call `measureText`. This uses a per-character
 * average that deliberately OVER-estimates: a bounding box that is slightly too
 * large keeps the entity findable in the R-tree, while one that is too small would
 * make text drop out of selections and snaps near its edges.
 *
 * The renderer measures properly when it wraps, so display is exact; only the
 * broad-phase box is approximate.
 */
const AVG_CHAR_WIDTH_RATIO = 0.62;

export function estimateTextWidth(text: string, height: number, widthFactor = 1): number {
  return text.length * height * AVG_CHAR_WIDTH_RATIO * widthFactor;
}

/** Line spacing as a multiple of height — the usual drafting default. */
export const LINE_SPACING = 1.4;
