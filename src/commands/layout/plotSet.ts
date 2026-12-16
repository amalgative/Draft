import { plotModelText } from "../../ui/plotModelText";
import { plotExtents } from "../../engine/export/plotExtents";
import { t } from "../../i18n/t";
import { inkOptions, plotPageRect, type PaperRect } from "../../engine/export/plotSheet";
import { paperSizeIn, paperStockByName, type Layout } from "../../engine/scene/layout";
import { paperToFitInto, sheetPlotSettings } from "../../engine/scene/plotPresets";
import { fitBorder, type PlotOutput } from "../../engine/scene/printerBorder";
import { borderNote } from "./borderNote";
import { plotStampIdentity } from "./plotStampIdentity";
import type { BaseUnit } from "../../engine/units/units";
import {
  describeOutputScale,
  outputScaleFor,
  outputScaleProblem,
  plotInkOf,
  plotsLineweights,
  type ScaleMode,
} from "../../ui/common/plotDialogModel";
import type { PlotStampValues } from "../../ui/common/plotStamp";

/** Sizes read as sizes rather than as floating-point noise on a stamp. */
const round = (n: number): number => Math.round(n * 100) / 100;
import type { PlotOptions } from "../../engine/export/plotPdf";
import type { Drawing } from "../../engine/scene/drawing";

/**
 * What a SET plots — each sheet resolved through its OWN page setup.
 *
 * ⚠⚠ **Decided 2026-08-12**, asked with the alternatives beside it:
 * forty sheets issue the way each was set up, in one job. That is the whole
 * point of a named library of setups, and it means a set may mix page sizes in
 * one file — which is legal, and is what a real bid set looks like when the
 * detail sheet is smaller.
 *
 * ⚠ **A sheet that cannot plot refuses the SET**, rather than being dropped
 * from it. A set with a sheet quietly missing is worse than no set at all: it
 * is a stack somebody issues, and the absence is discovered by the person
 * building from it.
 */
export interface SheetPlan {
  readonly layout: Layout;
  readonly options: PlotOptions;
  /** What this sheet's setup could not be honoured exactly, if anything. */
  readonly note?: string;
}

export function planSet(
  drawing: Drawing,
  layouts: readonly Layout[],
  base: {
    pointsPerPaperUnit: number;
    /** ⚠ IDENTITY — compared, never shown. See `PlotPage` in `plotDialogModel`. */
    unit: string;
    /** ⚠ DISPLAY — what the refusal and the plot stamp SAY. */
    unitName: string;
    /**
     * The clock reading a plot stamp prints, formatted by the caller.
     *
     * ⚠⚠ **PASSED IN, never taken here** — `ui/common/plotStamp.ts` refuses to
     * compute a date for the reason that applies doubly to a SET: forty sheets
     * composed in a loop would otherwise carry forty timestamps, and a stack
     * whose sheets disagree about when it was issued is worse than one with no
     * date at all. One reading, one job.
     */
    stampedAt?: string;
    /**
     * Where the set goes, for the border a FIT keeps (`printerBorder.ts`).
     * Absent is a PDF: the stated quarter-inch stand-in.
     */
    output?: PlotOutput;
  },
): { plans: SheetPlan[]; borderNote?: string } | { error: string } {
  const plans: SheetPlan[] = [];
  /** ⚠ Said ONCE for the set, not once per sheet that fell back. */
  let unknownBorder: string | undefined;
  for (const layout of layouts) {
    /**
     * ⚠⚠ **`sheetPlotSettings`, the ONE resolution order** (decided 2026-10-06):
     * the sheet's own settings, else its named preset, else the drawing's
     * DEFAULT, else the built-in answers. This read only the named setup until
     * then, so a sheet with "Apply to Layout" settings plotted in a set under
     * the name it no longer issues under — the dialog and the set answering
     * "how does this sheet plot" differently.
     */
    const setup = sheetPlotSettings(drawing, layout).settings;

    /**
     * The AREA, from the setup's region id.
     *
     * ⚠⚠ **A setup naming the picked WINDOW now CARRIES its rectangle** (decided
     * 2026-08-12). It did not until then — the window was dragged on the
     * picture and was never part of the record — so a set fell back to the
     * whole sheet, which is a different drawing on the paper.
     *
     * ⚠ The fallback and its note SURVIVE, for setups written before the field
     * existed. A sheet that silently plots whole when a crop was asked for is
     * the failure this note exists to prevent, and older setups still have no
     * rectangle to give.
     */
    let window: PaperRect | undefined;
    let note: string | undefined;
    if (setup?.areaId === "extents") {
      const drawn = plotExtents(drawing, layout);
      if (drawn) window = drawn;
      // Nothing on the sheet: the extents are empty, so the whole sheet is the
      // only honest page. Not a note — an empty sheet plots empty either way.
    } else if (setup && setup.areaId !== "sheet") {
      if (setup.window) {
        window = {
          min: { x: setup.window.minX, y: setup.window.minY },
          max: { x: setup.window.maxX, y: setup.window.maxY },
        };
      } else {
        note = t("layout.note.setWindowIgnored", { name: layout.name });
      }
    }

    const page = plotPageRect(layout, window);
    const pageSize = {
      id: layout.id,
      label: layout.name,
      width: page.max.x - page.min.x,
      height: page.max.y - page.min.y,
      // ⚠ COMPARED. `unitName` beside it is what the refusal says — see `PlotPage`.
      unit: base.unit,
      unitName: base.unitName,
    };

    /**
     * ⛔⛔ **CONVERTED. This spread the stock's raw numbers and TAGGED them with
     * the drawing's unit** — so a batch plot onto ISO_A4 from an inch drawing
     * produced a 297-INCH page and labelled it inches, which was true of the
     * page and absurd as paper. The same defect the PLOT dialog and LAYOUT
     * carried; a set is not a way round it.
     */
    const stock =
      setup?.paperIs === "plot" && setup.paperName ? paperStockByName(setup.paperName) : undefined;
    const paper = stock ? paperSizeIn(stock, base.unit as BaseUnit) : undefined;
    const paperSize = paper
      ? { ...paper, unit: base.unit, unitName: base.unitName }
      : {
          width: pageSize.width,
          height: pageSize.height,
          unit: base.unit,
          unitName: base.unitName,
        };
    const mode: ScaleMode = setup?.scaleMode ?? { kind: "actual" };

    // ⚠ The SAME refusal the dialog shows for one sheet. A set is not a way
    // round the rule that a drafter is never handed a silently resized sheet.
    // ⚠ The words are built HERE, not defaulted in the model. `plotDialogModel`
    // is portable and holds no English at all now — see `plotModelText.ts`.
    const refusal = outputScaleProblem(pageSize, paperSize, mode, plotModelText());
    if (refusal) return { error: refusal };

    // ⚠ A FIT fits into the printable area — the dialog's rule, one helper —
    // and a PRINTER's own area when one is the output.
    const border = fitBorder(paperSize, base.unit as BaseUnit, base.output);
    if (mode.kind === "fit" && border.source === "unknown") {
      unknownBorder ??= borderNote(border, base.unit as BaseUnit) ?? undefined;
    }
    const scale = outputScaleFor(pageSize, paperToFitInto(paperSize, mode, base.unit as BaseUnit, border), mode);

    /**
     * §13.1a's PLOT STAMP — **each sheet under its OWN setup**, which is the
     * same rule the paper, scale, ink and area already follow here (decided
     * 2026-08-12). A bid set whose detail sheets issue under a check-print
     * setup stamps those and not the rest, which is what naming setups is for.
     *
     * ⚠ The VALUES are per sheet and are not the dialog's: the sheet name, the
     * page size and the effective scale all differ down a set, and reusing the
     * previewed sheet's would print the wrong ones on thirty-nine pages.
     */
    const stamp = setup?.stamp;
    const stampValues: PlotStampValues | undefined = stamp?.enabled
      ? {
          // ⛔ The tab's name, and NO login — the preview's answer, from one
          // place (`plotStampIdentity`); this stamped `DrawingN` and the author tag.
          ...plotStampIdentity(drawing),
          layoutName: layout.name,
          /**
           * ⚠⚠ **THE PLOT STAMP IS TRANSLATED — the ruling of 2026-08-28.**
           *
           * It was the raw identity token; it is the display name now. The
           * question was asked because this is the ONE surface in the plot
           * dialog that leaves the application ON PAPER, where a reader may not
           * share the drafter's language — the argument for keeping it English
           * the way undo labels and typed command names are kept English.
           *
           * ⚠ **The ruling went the other way, and the reason is that a stamp is
           * GENERATED AT PLOT TIME and never stored.** Nothing reads it back,
           * nothing parses it, and it crosses no seam — so it is display like
           * everything else on the sheet, and a French drafter issuing to a
           * French contractor gets a French stamp.
           *
           * ⛔ Do not "fix" this back to the token. It is not the undo-label
           * case: those are persisted into the version log and carried across
           * the collaboration seam, which is exactly what this is not.
           */
          paperSize: `${round(pageSize.width)} × ${round(pageSize.height)} ${base.unitName}`,
          plotScale: describeOutputScale(scale, plotModelText()),
          ...(base.stampedAt ? { date: base.stampedAt } : {}),
        }
      : undefined;

    plans.push({
      layout,
      options: {
        // ⚠ Through `plotInkOf`: a GREY preset read from `monochrome` alone
        // would plot black here and grey in the dialog.
        ...inkOptions({
          ink: plotInkOf(setup),
          ...(plotsLineweights(setup) ? {} : { lineweights: false }),
          ...(setup.margins ? { margins: setup.margins } : {}),
        }),
        ...(setup.placement ? { placement: setup.placement } : {}),
        ...(setup.scaleLineweights ? { scaleLineweights: true } : {}),
        pointsPerPaperUnit: base.pointsPerPaperUnit,
        ...(window ? { window } : {}),
        ...(paper ? { paper } : {}),
        // ⚠ Only when it is not exactly 1, matching what the dialog passes: a
        // factor of 1 and no factor must produce byte-identical pages, or
        // `plotActualSize.test.ts` is measuring a different path from the one
        // a drafter uses.
        ...(scale.exact ? {} : { outputScale: scale.factor }),
        ...(stamp && stampValues ? { stamp, stampValues } : {}),
      },
      ...(note ? { note } : {}),
    });
  }
  return unknownBorder ? { plans, borderNote: unknownBorder } : { plans };
}
