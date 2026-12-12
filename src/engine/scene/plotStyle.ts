import type { ResolvedAppearance } from "./appearance";
import { linetypeByName } from "./linetype";
import { ACI_FOREGROUND, ACI_PALETTE } from "../color/aciPalette";

/**
 * Plot styles and plot style tables (spec.md §13.1b).
 *
 * What a drawing looks like on screen and what it looks like on paper are
 * different questions. A table answers the second, without touching the first —
 * nothing here is consulted by the canvas renderer, only by the plot path.
 *
 * ⚠⚠ **TWO KINDS OF TABLE, kept separate (decided 2026-10-06).** This file was
 * written saying the model is NAMED styles and NOT the conventional
 * colour-indexed `.ctb` — that the property belongs to the object rather than to
 * a coincidence of its colour. The ruling kept both: offices arrive with a `.ctb` they
 * have used for twenty years, and "plot red as 0.50 black" is how they think. So:
 *
 * - a NAMED table (`PlotStyleTable`, the conventional `.stb`) — styles assigned to a
 *   layer or an object by NAME; and
 * - a COLOUR-DEPENDENT table (`ColorPenTable`, the conventional `.ctb`) — one PEN per
 *   ACI colour, chosen by the colour the object plots in.
 *
 * ⚠ **A sheet plots through ONE table, of ONE kind** — `PenTable` — never both
 * combined: the conventional rule, and the only one under which "why is this line that
 * weight" has one answer. Under a colour table a layer's or object's plot style
 * NAME is not consulted; under a named one the colour index is not.
 */

/**
 * One style's overrides. Every field is optional and each resolves
 * INDEPENDENTLY, exactly as ByLayer does in §7.1 — a style that sets only a
 * lineweight must leave colour alone rather than forcing it to some default.
 */
export interface PlotStyle {
  name: string;
  /** Plotted colour. Absent: use the object's. */
  color?: string;
  /**
   * Ink coverage, 0–100. 100 is untouched. Implemented as a blend toward the
   * paper rather than a halftone — a vector PDF cannot express a halftone, and
   * a printer would resolve one differently from how it was previewed.
   */
  screening?: number;
  /** Plotted width in millimetres (§7.3). Absent: use the object's. */
  lineweight?: number;
  /** Named linetype (§7.2). Absent: use the object's. */
  linetype?: string;
  /** False suppresses the object entirely. Absent is treated as true. */
  plot?: boolean;
}

export interface PlotStyleTable {
  /**
   * ⚠ ABSENT on every named table, which is every table written before
   * 2026-10-06 — so the discriminant is "is this a colour table", and a named
   * one never needs to say what it is. See `isColorTable`.
   */
  kind?: undefined;
  name: string;
  /**
   * Applied to anything no style is assigned to. This is what makes the common
   * case one setting: a table whose default forces black is "plot this drawing
   * in monochrome", and needs no other entries.
   */
  default?: PlotStyle;
  styles: PlotStyle[];
}

/** The monochrome table, which is what almost every firm's .ctb amounts to. */
export function monochromeTable(): PlotStyleTable {
  return {
    name: "Monochrome",
    default: { name: "Black", color: "#000000" },
    styles: [],
  };
}

export const findPlotStyle = (
  table: PlotStyleTable | undefined,
  name: string | undefined,
): PlotStyle | undefined =>
  name === undefined ? undefined : table?.styles.find((s) => s.name === name);

/**
 * Which style applies, most specific first: the entity's own, then its layer's,
 * then the table's default (spec.md §13.1b).
 *
 * Per-entity assignment has no editing surface. The parameter exists and is
 * honoured either way, so adding one changes nothing here.
 *
 * ⚠⚠ **THE REASON WENT STALE, struck 2026-08-14.** It read *"it needs the
 * Properties palette to be assignable at all (§14 gap 8)"* — and the palette
 * landed (`ui/panels/PropertiesPanel.tsx`, `modify.properties`; `spec.md`'s own
 * §14 gap 8 notes record it as existing). **What is genuinely missing is a
 * plot-style ROW in it**: `engine/scene/properties.ts` names no `plotStyle`
 * field, while `plotSheet.ts` has read `e.plotStyle` since the day this landed.
 * ⚠ Exactly the correction `arrayEditCommand.ts` took about the same palette.
 * **A justification rots like a claim**, and a limit that reads as blocked by a
 * missing surface is one nobody re-prices.
 */
export function effectivePlotStyle(
  table: PlotStyleTable | undefined,
  layerStyleName: string | undefined,
  entityStyleName?: string | undefined,
): PlotStyle | undefined {
  if (!table) return undefined;
  return (
    findPlotStyle(table, entityStyleName) ??
    findPlotStyle(table, layerStyleName) ??
    table.default
  );
}

/** Blend a colour toward white by `1 - screening/100`. */
export function screenColor(color: string, screening: number): string {
  const pct = Math.min(100, Math.max(0, screening));
  if (pct >= 100) return color;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  // A colour this cannot parse is returned UNSCREENED rather than guessed at.
  // Plotting it at full strength is wrong in a visible, correctable way;
  // silently blending an unknown value toward white could erase it.
  if (!hex) return color;
  const h = hex[1].length === 3 ? hex[1].replace(/./g, (c) => c + c) : hex[1];
  const mix = (v: number) => Math.round(v + (255 - v) * (1 - pct / 100));
  const parts = [0, 2, 4].map((i) => mix(parseInt(h.slice(i, i + 2), 16)));
  return `#${parts.map((p) => p.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Apply a style to an already-resolved appearance (§7.1's ByLayer pass runs
 * first; this is the paper-side pass on top of it).
 *
 * Returns null when the style suppresses plotting, so callers drop the object
 * rather than having to check a flag they might forget.
 */
export function applyPlotStyle(
  appearance: ResolvedAppearance,
  style: PlotStyle | undefined,
): ResolvedAppearance | null {
  if (!style) return appearance;
  if (style.plot === false) return null;

  const color = style.color ?? appearance.color;
  const linetype =
    style.linetype !== undefined
      ? (linetypeByName(style.linetype) ?? appearance.linetype)
      : appearance.linetype;

  return {
    /**
     * ⚠⚠ **THE INCOMING APPEARANCE FIRST, so a field this pass has no opinion
     * about survives it.** This literal named three properties and returned
     * them; every property added to `ResolvedAppearance` after it was written
     * would have been silently dropped on any object whose layout names a plot
     * style — resolved correctly, then erased one function later, on some
     * drawings and not others. `transparency` is the first such field and the
     * defect is the pattern, not the field.
     */
    ...appearance,
    color: style.screening !== undefined ? screenColor(color, style.screening) : color,
    lineweight: style.lineweight ?? appearance.lineweight,
    linetype,
  };
}

// --- colour-dependent pen tables (the conventional .ctb), added 2026-10-06 ---

/**
 * One PEN of a colour-dependent table: what an object of one ACI colour plots
 * as. The same overrides a named style has, each optional and each resolving
 * independently — "use the object's" is ABSENCE, exactly as it is there.
 */
export type ColorPen = Omit<PlotStyle, "name">;

/** A pen with the colour index it answers for, 1–255. */
export interface ColorPenEntry extends ColorPen {
  aci: number;
}

/**
 * A COLOUR-DEPENDENT pen table — the conventional `.ctb`.
 *
 * ⚠⚠ **SPARSE: only the pens that override something are stored.** A `.ctb`
 * always holds 255 entries, nearly all "use object"; storing those would put
 * 255 rows into every drawing that attaches one, almost all saying nothing.
 * An index with no entry plots as the object is.
 *
 * ⚠ Shares the drawing's ONE namespace of table names with the named tables,
 * so a sheet's `plotStyleTable` names exactly one table of exactly one kind.
 */
export interface ColorPenTable {
  kind: "color";
  name: string;
  /** The author's prose, carried for a `.ctb` round trip. May be empty. */
  description?: string;
  pens: ColorPenEntry[];
}

/** Any table a sheet can plot through. */
export type PenTable = PlotStyleTable | ColorPenTable;

export const isColorTable = (table: PenTable | undefined): table is ColorPenTable =>
  table !== undefined && table.kind === "color";

/**
 * The colour index an already-resolved colour plots under, for a colour table.
 *
 * ⚠⚠ **BLACK and WHITE are both 7.** ACI 7 is the foreground pen — black on
 * paper, white on a dark screen — and Draft resolves the foreground to
 * `#000000` on the plot path, while a DWG or DXF import writes ACI 7 as
 * `#ffffff`. A `.ctb` mapping 7 is mapping "the default ink", and both
 * spellings are that.
 *
 * ⚠ An exact palette colour takes its LOWEST index (`#ff0000` is both 1 and
 * 10, and is 1). Any other colour takes the NEAREST index by RGB distance: a
 * true colour has no index of its own, and the nearest is what a drafter who
 * set up "red plots heavy" means for a red that is slightly off.
 */
export function aciForPlot(color: string): number {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!hex) return ACI_FOREGROUND;
  const h = (hex[1].length === 3 ? hex[1].replace(/./g, (c) => c + c) : hex[1]).toLowerCase();
  // ⚠ The `ffffff` half is an EQUIVALENT MUTANT (measured 2026-10-06): white is
  // ACI 7's own palette entry, so the exact match below finds 7 anyway. Kept so
  // the rule reads as the rule — both spellings of the foreground are 7 —
  // rather than as a coincidence of the palette's order. Black is NOT in the
  // palette and needs it: removing `000000` sends black to ACI 250.
  if (h === "000000" || h === "ffffff") return ACI_FOREGROUND;
  const rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  let best = ACI_FOREGROUND;
  let bestDistance = Infinity;
  for (let i = 1; i <= 255; i++) {
    const entry = ACI_PALETTE[i];
    if (!entry) continue;
    if (entry === `#${h}`) return i;
    let d = 0;
    for (let k = 0; k < 3; k++) d += (parseInt(entry.slice(1 + k * 2, 3 + k * 2), 16) - rgb[k]!) ** 2;
    if (d < bestDistance) {
      bestDistance = d;
      best = i;
    }
  }
  return best;
}

/** The pen a colour table gives this colour, or undefined for "as the object is". */
export function penFor(table: ColorPenTable, color: string): ColorPen | undefined {
  const aci = aciForPlot(color);
  return table.pens.find((p) => p.aci === aci);
}

/**
 * The style ANY table applies to one object — the one entry point the plot
 * walk uses, so the EITHER/OR rule lives in one place.
 *
 * ⚠ `color` is the object's RESOLVED colour, after ByLayer and ByBlock, which
 * is what a `.ctb` keys on: a colour-dependent style reads the colour the
 * object plots in, not the field it stores.
 */
export function styleFor(
  table: PenTable | undefined,
  color: string,
  layerStyleName: string | undefined,
  entityStyleName?: string | undefined,
): PlotStyle | undefined {
  if (!table) return undefined;
  if (isColorTable(table)) {
    const pen = penFor(table, color);
    if (!pen) return undefined;
    const { aci: _aci, ...overrides } = pen as ColorPenEntry;
    void _aci;
    return { name: `ACI ${aciForPlot(color)}`, ...overrides };
  }
  return effectivePlotStyle(table, layerStyleName, entityStyleName);
}

/**
 * A colour table where every pen plots BLACK — the conventional `monochrome.ctb`,
 * offered by `PLOTSTYLE New` as a starting point.
 *
 * ⚠ NOT seeded into new drawings. A seeded table is written into every file
 * this build saves, and 0.6.5 reports a table it cannot read as DROPPED — so
 * every drawing would open there with a warning about something its author
 * never made.
 */
export function monochromeColorTable(name: string): ColorPenTable {
  return {
    kind: "color",
    name,
    pens: Array.from({ length: 255 }, (_, i) => ({ aci: i + 1, color: "#000000" })),
  };
}

/** An empty colour table: every pen "as the object is" until one is edited. */
export function emptyColorTable(name: string): ColorPenTable {
  return { kind: "color", name, pens: [] };
}

/**
 * A colour as its LUMINANCE — §13.1b's GREY ink (added 2026-10-06).
 *
 * ⚠ Rec. 601 luma, `0.299 R + 0.587 G + 0.114 B`, on the stored (gamma-encoded)
 * values: the weighting print drivers use for "greyscale", so a grey plot from
 * Draft and the same sheet sent to a driver set to greyscale come out alike.
 * Pure yellow is a light grey (226) and pure blue a dark one (29), which is
 * the whole difference from MONO: colours stay told apart.
 *
 * ⚠ A colour this cannot parse is returned UNCHANGED, for `screenColor`'s
 * reason: plotting it at full strength is wrong visibly; guessing could erase it.
 */
export function grayColor(color: string): string {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!hex) return color;
  const h = hex[1].length === 3 ? hex[1].replace(/./g, (c) => c + c) : hex[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  const y = Math.round(0.299 * r! + 0.587 * g! + 0.114 * b!);
  const v = Math.max(0, Math.min(255, y)).toString(16).padStart(2, "0");
  return `#${v}${v}${v}`;
}

/**
 * Only the NAMED tables — what a layer's or object's plot style NAME can find.
 *
 * ⚠ Every reader that lists style NAMES goes through this: a colour table has
 * no styles to name, and offering its pens as names would let a layer be
 * assigned something no named table can ever resolve.
 */
export const namedTables = (tables: readonly PenTable[]): PlotStyleTable[] =>
  tables.filter((tbl): tbl is PlotStyleTable => !isColorTable(tbl));
