import type { TextHAlign, TextVAlign } from "./entity";
import { DEFAULT_TEXT_STYLE_ID, type TextStyleId } from "./textStyle";
import { DEFAULT_DIM_STYLE_ID, type DimOverrides } from "./dimStyle";

/**
 * What the next `TEXT`, `MTEXT` and `DIM` are MADE with — the status bar's half
 * of §8.2 and §8.5.
 *
 * ⚠⚠ **Drawing state, not settings**, by exactly the argument `CurrentHatch`
 * makes and for the same reason: it changes what the next command MAKES, so it
 * belongs to the thing being made rather than to the machine. A drafter who
 * sends a drawing sends the height they were typing at.
 *
 * ⚠ **The status bar sets the global; properties override per entity.** So every
 * field here is a DEFAULT that a `TextEntity` already carries its own copy of —
 * `styleId`, `height`, `hAlign`, `vAlign` are entity fields today, and bold,
 * italic and underline resolve through the style and the per-run overrides. This
 * type introduces no new authority over an existing entity; it decides what a
 * NEW one starts as.
 *
 * ⚠ Built in `CurrentHatch`'s exact shape — optional in the file, tolerated when
 * absent, adopted by `adoptFrom`, round-trip guarded with the reference taken
 * BEFORE the save. That last one matters: a field the writer drops vanishes from
 * both sides of a round trip compared to itself, and passes.
 */
export interface CurrentTextStyle {
  styleId: TextStyleId;
  /**
   * Height in drawing units for the next text.
   *
   * ⚠ `0` means *"take the style's"*, which is the conventional rule for a
   * variable-height style and is already what `TextStyle.height === 0` means
   * here. Keeping the same sentinel means the status bar and the style
   * dictionary cannot disagree about what zero is.
   */
  height: number;
  hAlign: TextHAlign;
  vAlign: TextVAlign;
  /**
   * ⚠⚠ These three are the per-entity overrides that were requested, held here as the
   * drawing-wide default. **`bold` and `italic` already exist end to end** — on
   * `TextStyle`, on `TextRun`, through `dwgImport`, `textRenderer` and
   * `plotText`. `underline` did not exist anywhere in `src/engine/` or `src/io/`
   * before this change, which is why it is the only one of the three that
   * touches the parser, the writer, the renderer and the round trip.
   */
  bold: boolean;
  italic: boolean;
  underline: boolean;
  /**
   * ⛔⛔ **fix/109 (2026-10-31): the FONT, WIDTH FACTOR and OBLIQUE ANGLE the
   * next text is made with, when the drafter chose one on the properties bar
   * with nothing selected.** The owner could change the text settings on the bar
   * only with a text selected. These three were disabled there with nothing
   * selected, on the ruling that the next text takes them from its STYLE — which
   * still holds when they are ABSENT, the default: absent is "by style".
   *
   * ⚠ Applied at creation exactly as the bar applies them to a selected text
   * (`textProps.ts`'s `withFont` / `withWidthFactor` / `withOblique`), so a value
   * equal to the style's re-attaches rather than storing a copy. A font chosen
   * here is a whole-entity RUN on the new text, as it is on a selected one.
   */
  font?: string;
  widthFactor?: number;
  oblique?: number;
}

/**
 * ⚠ These are the values the text commands have been assuming. Changing one here
 * changes what the next `TEXT` starts as, which is the point — the same relation
 * `DEFAULT_CURRENT_HATCH` has to `HATCH`'s prompts.
 */
export const DEFAULT_CURRENT_TEXT_STYLE: CurrentTextStyle = {
  styleId: DEFAULT_TEXT_STYLE_ID,
  height: 0,
  hAlign: "left",
  vAlign: "baseline",
  bold: false,
  italic: false,
  underline: false,
};

/**
 * What the next dimension is made with.
 *
 * ⚠ **The style, and the drafter's OVERRIDES of it.** A `DimStyle` carries some
 * forty fields; this never copies them — the style carries the rest.
 *
 * ⛔⛔ **`overrides` — fix/109, 2026-10-31.** The owner could not change the
 * dimension settings on the properties bar unless a dimension was selected:
 * with nothing selected they showed the current style's values, disabled. They
 * now set THESE — the conventional "style overrides" that apply to every
 * dimension drawn next — in the same `DimOverrides` shape a dimension carries
 * its own in, and through the same `withOverride`, so a value equal to the
 * style's is not stored. The DIM commands stamp them onto what they make in the
 * current style (`dimCommands.ts`, `withCurrentDimOverrides`). ⚠ Making another
 * style current DISCARDS them — DIMSTYLE's Set always did, by writing
 * `{ styleId }` alone — because overrides are measured against one style.
 */
export interface CurrentDimStyle {
  styleId: string;
  overrides?: DimOverrides;
}

export const DEFAULT_CURRENT_DIM_STYLE: CurrentDimStyle = {
  styleId: DEFAULT_DIM_STYLE_ID,
};

/** Whether a value is the default, so the writer can omit it. */
export const isDefaultCurrentTextStyle = (v: CurrentTextStyle): boolean =>
  v.styleId === DEFAULT_CURRENT_TEXT_STYLE.styleId &&
  v.height === DEFAULT_CURRENT_TEXT_STYLE.height &&
  v.hAlign === DEFAULT_CURRENT_TEXT_STYLE.hAlign &&
  v.vAlign === DEFAULT_CURRENT_TEXT_STYLE.vAlign &&
  v.bold === DEFAULT_CURRENT_TEXT_STYLE.bold &&
  v.italic === DEFAULT_CURRENT_TEXT_STYLE.italic &&
  v.underline === DEFAULT_CURRENT_TEXT_STYLE.underline &&
  v.font === undefined &&
  v.widthFactor === undefined &&
  v.oblique === undefined;

export const isDefaultCurrentDimStyle = (v: CurrentDimStyle): boolean =>
  v.styleId === DEFAULT_CURRENT_DIM_STYLE.styleId && sameDimOverrides(v.overrides, undefined);

/**
 * Two override sets say the same thing — absent and `{}` both mean none.
 * ⚠ By key and value, not by reference: the setter is handed a fresh object on
 * every change, and comparing references would notify for every one.
 */
export function sameDimOverrides(a: DimOverrides | undefined, b: DimOverrides | undefined): boolean {
  const ka = Object.keys(a ?? {}).sort();
  const kb = Object.keys(b ?? {}).sort();
  if (ka.length !== kb.length || ka.some((k, i) => k !== kb[i])) return false;
  return ka.every(
    (k) =>
      JSON.stringify((a as Record<string, unknown>)[k]) === JSON.stringify((b as Record<string, unknown>)[k]),
  );
}
