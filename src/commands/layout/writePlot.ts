import { unitName } from "../../engine/units/units";
import { plotPageRect } from "../../engine/export/plotSheet";
import { t, tPlural } from "../../i18n/t";
import { pickSavePdf, writeFileBytes } from "../../ipc/commands";
import { useSettingsStore } from "../../state/settingsStore";
import type { Drawing } from "../../engine/scene/drawing";
import type { Layout } from "../../engine/scene/layout";
import { errorText } from "../errorText";
import { exportBaseName } from "../../state/documents";
import { composePlot, type PlotJob } from "./plotJob";

/** ⚠ Re-exported: it lives in `plotUnits.ts` now, so `plotJob` can read it. */
export { pointsPerPaperUnit } from "./plotUnits";

/**
 * Writing a sheet to a file — the one implementation (spec.md §13.1a).
 *
 * `PLOT` types it and §14 gap 4's preview modal has a button for it, and those
 * are two VIEWS of one action rather than two plotters. A second copy would be a
 * second place for the unit conversion to be got wrong, which is the one error a
 * plot cannot survive: a sheet that does not measure.
 */

/** Paper sizes read as sizes, not as floating-point noise from a drag. */
const round = (n: number): number => Math.round(n * 100) / 100;

export interface WritePlotResult {
  /** What to tell the drafter. Absent when they cancelled the file dialog. */
  message?: string;
  ok: boolean;
}

/**
 * Ask for a path and write the sheet there.
 *
 * Returns what happened rather than echoing it, because its two callers say it
 * in different places — one on the command line, one in a modal.
 */
/**
 * What a plotted PDF is called before the drafter renames it.
 *
 * ⚠⚠ **A default a drafter retypes is worse than a blank one, because it looks
 * answered.** The same argument that moved the shipped title block's SCALE from
 * `1:48` to `1/4" = 1'-0"`. This one offered **"Ruler check-Ruler check.pdf"** —
 * the drawing name and the sheet name, which are the same string whenever a
 * single-sheet drawing is named after its sheet, and that is the ordinary case
 * for a detail or a check sheet. Seen on `:98` while driving something else.
 *
 * ⚠ **A SET is named after the DRAWING, not after one of its sheets.** The name
 * used to be built from whichever sheet the dialog happened to be previewing, so
 * a forty-sheet issue arrived called `Project-Sheet 3.pdf`. One file holding
 * forty sheets is the drawing, and naming it after the third is a small lie that
 * survives into whatever folder it lands in.
 *
 * ⚠ Nothing here escapes or truncates: `resolveSaveName` in the chooser owns the
 * extension, and the filesystem owns what a name may contain. This decides only
 * which words to offer.
 */
export function plotFileName(
  drawingName: string,
  layoutName: string,
  sheetCount = 1,
): string {
  const drawing = drawingName.trim();
  const sheet = layoutName.trim();
  // A set is the drawing, however many sheets it holds.
  if (sheetCount > 1) return `${drawing || sheet || "Plot"}.pdf`;
  if (!drawing) return `${sheet || "Plot"}.pdf`;
  if (!sheet) return `${drawing}.pdf`;
  // ⚠ Case-insensitive: "Ruler check" and "RULER CHECK" are the same answer to
  // a drafter, and offering "Ruler check-RULER CHECK.pdf" is the same defect
  // wearing a hat.
  if (drawing.toLowerCase() === sheet.toLowerCase()) return `${drawing}.pdf`;
  return `${drawing}-${sheet}.pdf`;
}

export async function writePlot(
  drawing: Drawing,
  layout: Layout,
  /**
   * ⚠ The PLOT JOB (`plotJob.ts`) — the same bag Print and the preview are
   * handed, so the three cannot describe different plots — and where to put it.
   */
  options: PlotJob & {
    /**
     * **Where to write it, when the CALLER already asked** (the ruling of
     * 2026-09-09) — absent means this raises its own chooser, as it always has.
     *
     * ⛔⛔ **EXPORT is why.** Its dropdown offers PDF beside DXF, STL and OBJ, so
     * the drafter has already typed a filename into a save dialog by the time
     * the plot dialog opens to ask for paper and scale. Without this they would
     * meet a SECOND save dialog, and *the name they typed is not the name they
     * got* — which is the exact sentence `pickSaveAs`'s own note was written
     * about, one command over.
     *
     * ⚠ **PLOT itself passes nothing and is unchanged.** A drafter who types
     * PLOT has named no file, so the derived `plotFileName` is still the right
     * default and still the only thing they see.
     */
    outPath?: string;
  } = {},
): Promise<WritePlotResult> {
  /**
   * ⚠ A path supplied is a question already answered. `plotFileName` is
   * consulted only for the DEFAULT of a chooser this branch does not open.
   *
   * ⚠⚠ **`||`, NOT `??`, and a test pins the difference.** `??` admits the empty
   * string, which the guard below then turns into a bare `{ ok: false }` — a
   * plot that reports failure with no message and no chooser, which is
   * indistinguishable from a cancelled one. An empty path is not a path; it
   * means the caller asked nothing, so the drafter is asked instead.
   */
  const path =
    options.outPath ||
    (await pickSavePdf(plotFileName(exportBaseName(drawing), layout.name, options.sheets?.length ?? 1)));
  if (!path) return { ok: false };

  try {
    const units = useSettingsStore.getState().units;
    // ⚠ The one composer — the bytes the preview rasterises are these bytes.
    // No `output`: a PDF has no printer, so a set fits inside the stand-in.
    const composed = await composePlot(drawing, layout, options);
    if (!composed.ok) return { ok: false, message: composed.message };
    const { bytes, degraded, setNotes, set } = composed;
    await writeFileBytes(path, bytes);
    // ⚠ The reported size is the PAGE's, not the sheet's. A windowed plot whose
    // message named the sheet size would name a piece of paper that does not
    // exist, and the size is the one thing a drafter checks in that line.
    const page = plotPageRect(layout, options.window);
    // ⚠ **The appendix is on the SUCCESS line, because the sheet was written.**
    // A substitution is not a failure — the plot is on the drafter's disk — but
    // it is the kind of thing they must find out now rather than from the
    // printed copy, which is §13.2's rule about a loss being reported.
    return {
      ok: true,
      message: set
        ? tPlural("layout.plot.wroteSet", set.length, { path }) +
          appendix([...setNotes, ...degraded])
        : t("layout.plot.wroteOne", {
            name: layout.name,
            path,
            size: `${round(page.max.x - page.min.x)} × ${round(page.max.y - page.min.y)} ${unitName(units.baseUnit)}`,
            extras: clauses([
              ...(options.window ? [t("layout.plot.clause.window")] : []),
              // ⚠ Two keys, not one with the ink substituted: the word agrees
              // with nothing in English and with plenty elsewhere.
              ...(options.ink === "mono" ? [t("layout.plot.clause.monochrome")] : []),
              ...(options.ink === "gray" ? [t("layout.plot.clause.gray")] : []),
              ...(options.lineweights === false ? [t("layout.plot.clause.noLineweights")] : []),
            ]),
          }) + appendix(degraded),
    };
  } catch (err) {
    // ⚠ `{error}` is the platform's own message and is not ours to translate.
    return { ok: false, message: t("layout.plot.writeFailed", { error: errorText(err) }) };
  }
}

/**
 * The optional clauses a plot line carries — *", a window of the sheet"*,
 * *", monochrome"* — and the warning appendix after them.
 *
 * ⚠⚠ **Rule 3 in `t.ts` says an optional part needs its own key and that
 * punctuation must never be baked into a substituted VALUE.** Four independent
 * options would be sixteen sentences, so the reading applied here is the one
 * that keeps the rule's substance: **the separator is itself a catalogue key**,
 * so the joining punctuation belongs to the LANGUAGE exactly as the sentence
 * does, and nothing punctuation-shaped is written in this file.
 */
const clauses = (parts: readonly string[]): string =>
  parts.length ? t("layout.plot.clauseSep") + parts.join(t("layout.plot.clauseSep")) : "";

/** ⚠ The `⚠ …` appendix, whose leading space is likewise the language's. */
const appendix = (notes: readonly string[]): string =>
  notes.length ? t("layout.plot.warnAppendix", { notes: notes.join(" ") }) : "";
