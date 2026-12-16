import type { Drawing } from "./drawing";
import { paperStockByName, type Layout } from "./layout";
import type { PenTable } from "./plotStyle";
import { unitScaleFactor, type BaseUnit } from "../units/units";
import type { FitBorder } from "./printerBorder";
import {
  DEFAULT_SCALE_MODE,
  findSetup,
  printableRect,
  type PlotMargins,
  type PlotSettings,
  type PlotWindow,
  type ScaleMode,
} from "../../ui/common/plotDialogModel";

/**
 * PLOT-SETTINGS PRESETS and PEN TABLES, resolved for one SHEET (added
 * 2026-10-06) — the one place every surface asks "how does this sheet plot".
 *
 * ⚠⚠ **A preset IS a named page setup.** The requested plot-settings presets and the
 * existing page-setup library were two names for one record — every answer the
 * plot dialog asks, under a name, saved in the drawing — so the library was
 * EXTENDED (`PlotSettings` gained ink, lineweights, printer, copies, tray,
 * margins and a pen table; `PlotSetup` gained the DEFAULT flag) rather than a
 * second library built beside it. Two libraries would have been two answers to
 * "which settings does this sheet issue under", and §18's log already carries
 * `pageSetup` rows, so extending kept the wire.
 *
 * ⚠ **Three consumers read this file and nothing else for the answer**: the
 * PLOT dialog, the Sheet panel, and PUBLISH. A fourth resolution order written
 * inside any of them is how two of them would plot the same sheet differently.
 *
 * Not portable — it knows what a Drawing and a Layout are. The RECORD is
 * portable (`plotDialogModel.ts`); where it lives and how a sheet finds it are
 * the host's.
 */

/** Where a sheet's settings came from — said by the surfaces that show them. */
export type SettingsSource =
  /** The sheet's OWN settings — the conventional "Apply to Layout". */
  | "sheet"
  /** The named preset the sheet issues under. */
  | "preset"
  /** The drawing's DEFAULT preset — the sheet names none of its own. */
  | "default"
  /** Nothing: the built-in answers, as every sheet had before presets. */
  | "none";

export interface SheetSettings {
  readonly settings: PlotSettings;
  readonly source: SettingsSource;
  /** The preset's name when `source` is "preset" or "default". */
  readonly presetName?: string;
}

/**
 * The answers a sheet plots under when nothing is saved anywhere — exactly
 * what the PLOT dialog has always opened on: the sheet itself as the paper,
 * actual size, the whole sheet, in colour, at true lineweights.
 */
export function builtinPlotSettings(): PlotSettings {
  return { paperIs: "sheet", scaleMode: DEFAULT_SCALE_MODE, areaId: "sheet", monochrome: false };
}

/**
 * How this sheet plots: ⚠ **its OWN settings, else its named preset, else the
 * drawing's DEFAULT preset, else the built-in answers.**
 *
 * ⚠⚠ The sheet's own settings win over its preset — the rule `Layout.settings`
 * already states ("Apply to Layout" is a departure). The DEFAULT is the new
 * third step: a sheet that names nothing issues under it, so changing the
 * default changes every such sheet, which is what a default is for.
 *
 * ⚠ A sheet naming a preset that has gone falls through to the default rather
 * than to nothing — `deletePageSetup` lets go of such pointers anyway, so this
 * is the hand-edited case.
 */
export function sheetPlotSettings(drawing: Drawing, layout: Layout): SheetSettings {
  if (layout.settings) return { settings: layout.settings, source: "sheet" };
  const named = findSetup(drawing.pageSetups(), layout.pageSetup);
  if (named) return { settings: named, source: "preset", presetName: named.name };
  const dflt = drawing.defaultPageSetup();
  if (dflt) return { settings: dflt, source: "default", presetName: dflt.name };
  return { settings: builtinPlotSettings(), source: "none" };
}

/**
 * The border a printer cannot print in, when nothing says what it is — a
 * quarter of an INCH, the conventional hardware margin (the dashed frame the
 * sheet already draws, `layoutRenderer.PRINTABLE_MARGIN`, is this number).
 *
 * ⚠⚠ **Why a FIT needs it (PM, driving 2026-10-06):** "Fit to paper" fitted a
 * 400 × 300 model to ANSI-A at exactly 400 / 11, putting its left and right
 * edges ON the paper's edge — where no printer prints. A fit is now made into
 * the PRINTABLE area: the preset's MARGINS when it has them, else this.
 *
 * ⚠ The stated STAND-IN. Since the ruling of 2026-10-06 a PRINTER's own
 * imageable area replaces it when a printer is the output (`printerBorder.ts`,
 * from the queue's PPD); a PDF has no printer and keeps this, and a printer
 * that cannot say keeps it too and the dialog says so.
 */
export const HARDWARE_MARGIN_INCHES = 0.25;

/** `HARDWARE_MARGIN_INCHES` in the drawing's own paper units. */
export function hardwareMargin(base: BaseUnit): number {
  // ⚠ CONVERTED: a quarter of a MILLIMETRE is no border on a metric sheet.
  // Unitless takes the number as it stands, as `paperSizeIn` does.
  return HARDWARE_MARGIN_INCHES * (unitScaleFactor("inches", base) ?? 1);
}

/**
 * The paper a SHEET's "fit to paper" fits INTO — the paper less the hardware
 * margin all round — for `outputScaleFor`, and only when the mode is FIT.
 *
 * ⚠ `border` is the PRINTER's when one is the output (`fitBorder`), per axis;
 * absent is the stand-in on all four sides.
 *
 * ⚠ The ONE place a sheet's fit is told about the border, used by both doors
 * that compute a sheet's output scale (the PLOT dialog and `planSet`). The
 * shared `fitFactor` itself is portable and drift-locked against Redline, so
 * the border reaches it as a smaller paper rather than as a change to it; the
 * page that is WRITTEN is still the whole paper, and centring puts the sheet
 * in the middle of it, so the border falls equally on every side.
 */
export function paperToFitInto<P extends { readonly width: number; readonly height: number }>(
  paper: P,
  mode: ScaleMode,
  base: BaseUnit,
  border?: Pick<FitBorder, "x" | "y">,
): P {
  if (mode.kind !== "fit") return paper;
  const b = hardwareBorder(paper, base, border);
  if (!b) return paper;
  return { ...paper, width: paper.width - 2 * b.x, height: paper.height - 2 * b.y };
}

/**
 * The hardware border on this `paper`, per axis, in paper units — `border` (a
 * PRINTER's, from `fitBorder`) when given, else the stand-in `hardwareMargin` —
 * or null when it would leave nothing of the paper, in which case no border is
 * applied rather than an inside-out one.
 *
 * ⚠ The ONE place the border's numbers are decided, read by the plot's fit
 * (`paperToFitInto`) and by the sheet's own printable area
 * (`sheetPrintableRect`), so the dashed line and the fit are one number.
 */
export function hardwareBorder(
  paper: { readonly width: number; readonly height: number },
  base: BaseUnit,
  border?: Pick<FitBorder, "x" | "y">,
): { readonly x: number; readonly y: number } | null {
  const x = border ? border.x : hardwareMargin(base);
  const y = border ? border.y : hardwareMargin(base);
  if (!(paper.width > 2 * x) || !(paper.height > 2 * y)) return null;
  return { x, y };
}

/**
 * ⛔⛔ **A SHEET's printable area: the dashed line the sheet draws, and the
 * rectangle `MVIEW Fit` and the presets 2 / 3 / 4 fill** (ruled 2026-10-19,
 * "Inside the dashed line").
 *
 * **The rule, per SIDE: the TIGHTER of the sheet's own margin and the hardware
 * border.**
 * - No margins (none set, or all zero): the hardware border all round — the
 *   quarter inch converted to the drawing's units, or a PRINTER's own answer
 *   when `border` is given — which is the rectangle a fit to paper fits into
 *   (`paperToFitInto`, through the same `hardwareBorder`).
 * - Margins at least as wide as the hardware border on every side (the usual
 *   case — a preset's half inch): exactly the margins, as before.
 * - A margin NARROWER than the hardware border on some side: the hardware
 *   border on that side, because a printer marks nothing there whatever the
 *   margin says, and a window drawn into it is one whose frame does not print.
 *
 * ⚠⚠ **This overturns 2026-10-06's "no margins means Fit fills the paper"**:
 * that put a window's frame ON the paper's edge, where no printer prints and
 * where it hid against the edge itself.
 *
 * ⚠ The sheet is drawn and edited with no printer chosen, so its callers (the
 * renderer, MVIEW, the Sheet panel's icons) pass no `border` and get the
 * stand-in; `border` exists so the rule is one function when a printer is known.
 */
export function sheetPrintableRect(
  paper: { readonly width: number; readonly height: number },
  margins: PlotMargins | undefined,
  base: BaseUnit,
  border?: Pick<FitBorder, "x" | "y">,
): PlotWindow {
  const b = hardwareBorder(paper, base, border) ?? { x: 0, y: 0 };
  const m = margins ?? { top: 0, right: 0, bottom: 0, left: 0 };
  return printableRect(paper.width, paper.height, {
    top: Math.max(m.top, b.y),
    right: Math.max(m.right, b.x),
    bottom: Math.max(m.bottom, b.y),
    left: Math.max(m.left, b.x),
  });
}

/**
 * How a MODEL-SPACE plot starts (decided 2026-10-06: model space uses the same
 * presets, not a second system) — the drawing's DEFAULT preset, else the
 * built-in answers. ⚠ The third step of `sheetPlotSettings`, because model
 * space is not a sheet and so has no settings or preset of its own to come
 * first; the dialog then applies whichever preset the drafter picks.
 */
export function modelPlotSettings(drawing: Drawing): SheetSettings {
  const dflt = drawing.defaultPageSetup();
  if (dflt) return { settings: dflt, source: "default", presetName: dflt.name };
  return { settings: builtinPlotSettings(), source: "none" };
}

/**
 * The paper a model plot starts on: the preset's, else a desk printer's —
 * letter for an imperial drawing, A4 for a metric one. ⚠ Never the sheet
 * size `LAYOUT New` offers (ARCH-D): a model plot with no answer is most often
 * a check print, and a 36-inch default is a roll of paper nobody asked for.
 */
export function modelPlotPaperName(settings: PlotSettings, base: BaseUnit): string {
  if (settings.paperName && paperStockByName(settings.paperName)) return settings.paperName;
  return base === "millimeters" || base === "centimeters" || base === "meters" ? "ISO_A4" : "ANSI-A";
}

/**
 * ⚠ The value that means NO pen table ON PURPOSE — plot as drawn — where
 * `undefined` means "no opinion, ask the next level". A table cannot be called
 * this: every name is non-empty.
 *
 * ⚠ It is also what 0.6.5 does with it: an empty name finds no table there, so
 * that build plots the sheet as drawn too.
 */
export const NO_PEN_TABLE = "";

/** Where a sheet's pen table came from. */
export type PenTableSource = "sheet" | "preset" | "drawing" | "none";

export interface SheetPenTable {
  /** The table, or undefined when the sheet plots as drawn. */
  readonly table: PenTable | undefined;
  /**
   * The NAME that was asked for, even when no table holds it — so a surface
   * can say "plots through Office.ctb, which this drawing no longer has" rather
   * than silently showing "as drawn".
   */
  readonly name: string | undefined;
  readonly source: PenTableSource;
}

/**
 * The ONE pen table a sheet plots through (decided 2026-10-06): ⚠ **the sheet's
 * own `plotStyleTable`, else its settings' `penTable`, else the drawing's
 * default, else none.**
 *
 * ⚠⚠ **EITHER a colour table OR a named one, never both** — the conventional rule.
 * Each level names ONE table, and the first level with an opinion decides; a
 * level that says `NO_PEN_TABLE` decides "none" and stops the walk, which is
 * how one sheet plots as drawn in a drawing whose default is `monochrome`.
 */
export function sheetPenTable(drawing: Drawing, layout: Layout): SheetPenTable {
  const pick = (name: string, source: PenTableSource): SheetPenTable =>
    name === NO_PEN_TABLE
      ? { table: undefined, name: undefined, source }
      : { table: drawing.plotStyleTable(name), name, source };
  if (layout.plotStyleTable !== undefined) return pick(layout.plotStyleTable, "sheet");
  const { settings } = sheetPlotSettings(drawing, layout);
  if (settings.penTable !== undefined) return pick(settings.penTable, "preset");
  const dflt = drawing.defaultPlotStyleTable;
  if (dflt !== undefined) return pick(dflt, "drawing");
  return { table: undefined, name: undefined, source: "none" };
}

/**
 * What a sheet should issue under after ONE answer changes — for
 * `SetLayoutPageSetupCommand` (decided 2026-10-06).
 *
 * ⚠⚠ **The change becomes the sheet's OWN settings** ("Apply to Layout"),
 * built from what the sheet plots under NOW — its own, its preset's or the
 * default's — so changing the ink keeps the scale, the paper and the margins
 * it already had. The preset NAME is kept beside them, so the sheet still says
 * where it started; its own settings win, as `Layout.settings` states.
 *
 * ⚠ The `name` and `default` of a preset are STRIPPED: a sheet's own settings
 * are not a library row, and a `default` flag on one would be a second default.
 * The Sheet panel builds the same record; this is the typed door's copy of it.
 */
export function sheetSettingsWith(
  drawing: Drawing,
  layout: Layout,
  change: (current: PlotSettings) => PlotSettings,
): { name: string | undefined; settings: PlotSettings } {
  const { name: _n, default: _d, ...current } = sheetPlotSettings(drawing, layout).settings as PlotSettings & {
    name?: string;
    default?: boolean;
  };
  void _n;
  void _d;
  return { name: layout.pageSetup, settings: change(current) };
}

/** The sheet's non-printing border, or undefined for none. See `PlotSettings.margins`. */
export function sheetMargins(drawing: Drawing, layout: Layout): PlotMargins | undefined {
  return sheetPlotSettings(drawing, layout).settings.margins;
}

/**
 * ⛔ **No "paper a new sheet should be" lives here.** `defaultSheetPaper` did —
 * the DEFAULT preset's paper, when that preset's paper is the sheet — and
 * nothing ever called it, while the first sheet, the `+` and `LAYOUT New` each
 * answered differently. Ruled 2026-10-21: a sheet nobody chose is sized by its
 * drawing's UNITS, ISO A1 metric and ARCH-D otherwise, not by a preset; so it
 * was deleted rather than wired, and `layout.ts`'s `DEFAULT_SHEET_PAPER` is the
 * one answer (`src/defaultSheetSources.test.ts` holds that). A new sheet still
 * goes UNDER the default preset, by name (`adoptDefaultPreset`, below) — that
 * decides how it ISSUES, not how big it is.
 */

/**
 * Put a NEW sheet under the drawing's default preset, by name.
 *
 * ⚠ A POINTER, not a copy: the sheet then issues under that preset by name, so
 * editing the preset changes it — and it stays under that preset when the
 * default later moves to another, which is what "started from" means.
 * ⚠ Only a sheet with nothing of its own; a sheet that arrives carrying a
 * preset or settings (an import, a restore) keeps them.
 */
export function adoptDefaultPreset(drawing: Drawing, layout: Layout): void {
  if (layout.pageSetup !== undefined || layout.settings !== undefined) return;
  const dflt = drawing.defaultPageSetup();
  // ⚠ Through the drawing's method, never a field write: the only caller is
  // `AddLayoutCommand.do`, whose undo removes the whole sheet, so the pointer
  // goes with it — and the method is what `layoutFieldsGoThroughUndo` allows.
  if (dflt) drawing.setLayoutIssue(layout.id, dflt.name, undefined);
}
