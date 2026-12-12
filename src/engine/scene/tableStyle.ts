import type { TextHAlign, TextVAlign } from "./entity";
import { DEFAULT_TEXT_STYLE_ID } from "./textStyle";

/**
 * TABLE STYLES (spec.md §8.12).
 *
 * "A named style, of the shape §8.3 gives a dimension style and §8.2 a text
 * style — a dictionary with a guaranteed default, where editing the style
 * updates every table using it."
 *
 * ⚠ **It holds THREE TIERS and nothing else.** §8.12 refuses two things the
 * conventional table style has, and both refusals are decisions rather than omissions:
 *
 * - **No border appearance.** The grid lines draw in the TABLE's own colour,
 *   lineweight and linetype — §7.1's, ByLayer until a drafter says otherwise. A
 *   colour in the style would be a second colour beside the entity's own, which
 *   is the thing §9's VP Freeze column refused: a panel showing both cannot say
 *   which one it is.
 * - **No six borders per tier.** Eighteen settings whose whole expressive range
 *   in practice is "the outside is heavier than the inside".
 */

/** One tier's text appearance — title, header or data (spec.md §8.12). */
export interface CellTierStyle {
  /** The §8.2 text style a cell of this tier draws in. */
  textStyleId: string;
  /** Height in DRAWING units, like every other text height. */
  height: number;
  hAlign: TextHAlign;
  /**
   * Vertical placement WITHIN the cell.
   *
   * ⚠ `baseline` is deliberately not offered a meaning here beyond "the same as
   * bottom": a baseline is measured from where the text is put, and a cell puts
   * it, so the two would be the same answer under a different name.
   */
  vAlign: TextVAlign;
  /** Left and right padding, in drawing units. */
  marginX: number;
  /** Top and bottom padding, in drawing units. */
  marginY: number;
}

export type CellTier = "title" | "header" | "data";

export interface TableStyle {
  readonly id: string;
  name: string;
  title: CellTierStyle;
  header: CellTierStyle;
  data: CellTierStyle;
}

export const DEFAULT_TABLE_STYLE_ID = "Standard";

/**
 * The seeded style.
 *
 * The three tiers differ in exactly the two ways a schedule's tiers differ on
 * paper — SIZE and ALIGNMENT — and in nothing else. A title is bigger and
 * centred, a header is centred at the data's size, and data is left-aligned
 * because a column of left-aligned strings is what a reader scans. Making them
 * differ in font as well would ship an opinion about typography inside what is
 * meant to be a neutral default.
 */
export function defaultTableStyles(): TableStyle[] {
  const base = {
    textStyleId: DEFAULT_TEXT_STYLE_ID,
    vAlign: "middle",
    marginX: 0.06,
    marginY: 0.06,
  } satisfies Pick<CellTierStyle, "textStyleId" | "vAlign" | "marginX" | "marginY">;
  return [
    {
      id: DEFAULT_TABLE_STYLE_ID,
      name: "Standard",
      title: { ...base, height: 0.25, hAlign: "center" },
      header: { ...base, height: 0.18, hAlign: "center" },
      data: { ...base, height: 0.18, hAlign: "left" },
    },
  ];
}

/**
 * The style a table resolves through at an annotation scale (spec.md §8.12,
 * §8.8).
 *
 * ⚠ **A table's paper lengths live in TWO places, and this is the second one.**
 * Its column widths and row heights are on the entity and take the factor there;
 * its text heights and margins are in the style and take it here. That split is
 * NOT a wart — it is exactly the one a dimension already makes, whose sizes are
 * DimStyle fields and are scaled where the style is resolved rather than on the
 * entity (`scaledDimStyle`, and the comment in `annotative.ts` saying why).
 * Following the existing split means an annotative table needs no new mechanism.
 */
export function scaledTableStyle(style: TableStyle, factor: number): TableStyle {
  if (factor === 1) return style;
  const tier = (t: CellTierStyle): CellTierStyle => ({
    ...t,
    height: t.height * factor,
    marginX: t.marginX * factor,
    marginY: t.marginY * factor,
  });
  return {
    ...style,
    title: tier(style.title),
    header: tier(style.header),
    data: tier(style.data),
  };
}
