import { unitName } from "../../engine/units/units";
import { invoke } from "@tauri-apps/api/core";
import { hasTauri } from "../../ipc/commands";
import { printPdfInBrowser, type BrowserPrint } from "../../ipc/browserPrint";
import { plotFileName } from "./writePlot";
import type { MediaArea } from "../../engine/scene/printerBorder";
import { plotPageRect } from "../../engine/export/plotSheet";
import { t, tPlural } from "../../i18n/t";
import { writeFileBytes } from "../../ipc/commands";
import { spoolPdf } from "../../ipc/print";
import { useSettingsStore } from "../../state/settingsStore";
import type { Drawing } from "../../engine/scene/drawing";
import type { Layout } from "../../engine/scene/layout";
import { errorText } from "../errorText";
import { exportBaseName } from "../../state/documents";
import { composePlot, type PlotJob } from "./plotJob";

/**
 * §13.1a's real printer output — compose, stage, spool.
 *
 * ⚠⚠ **The same walk and the same bytes as `writePlot`.** Printing is not a
 * second renderer: `plotLayoutToPdf` composes exactly the file the drafter would
 * have got from Plot…, it is written to a staging path, and `lp` is handed that
 * path. A print that came from its own pipeline would be a third surface to keep
 * in step with the screen and the PDF, and this repo has spent a whole audit on
 * having two.
 *
 * ⚠⚠ **`scaling: "none"`, ALWAYS, and this is the 1:1 promise.** Draft has
 * already decided the page size and the output scale — the composed page IS the
 * paper — so any scaling the driver adds is a second, invisible one on top. CUPS
 * scales to the destination media by DEFAULT, so a dimensionally exact ARCH-D
 * page sent to a queue whose default media is Letter comes out shrunk with every
 * byte of the file correct. A drafter measuring that print off its own scale bar
 * gets a wrong number and no warning.
 *
 * ⚠ **A printer that cannot hold the page prints it cropped rather than fitted**,
 * and that is the intended behaviour: the dialog refuses a sheet that does not
 * fit the chosen paper before it ever gets here, so a crop at this stage means
 * the queue's media is not the paper that was chosen — which is a thing to fix,
 * not to paper over by rescaling a measured drawing.
 */
export interface PrintPlotResult {
  ok: boolean;
  message: string;
}

const pagePrint = (bytes: Uint8Array, name: string): Promise<BrowserPrint> => printPdfInBrowser(bytes, name);
let printInBrowser = pagePrint;

/**
 * ⚠ TEST ONLY — what a browser print hands the bytes to. vitest has no page to
 * print from; a test records the bytes and chooses which way out "happened".
 * `null` restores the page's own.
 */
export function usePrintInBrowser(fn: ((bytes: Uint8Array, name: string) => Promise<BrowserPrint>) | null): void {
  printInBrowser = fn ?? pagePrint;
}

export async function printPlot(
  drawing: Drawing,
  layout: Layout,
  printer: string,
  /**
   * ⚠ The PLOT JOB (`plotJob.ts`) — the bag the PDF button and the preview are
   * handed too — and how the bytes leave: copies, tray, the queue's areas.
   *
   * ⚠ **A SET is one job, not one per sheet.** A set is a stack that comes out
   * of the plotter in order; spooling forty jobs puts them at the mercy of a
   * queue that may interleave somebody else's, and "issue the set" then means
   * collating by hand.
   */
  options: PlotJob & {
    copies?: number;
    /**
     * §13.1a's PAPER SOURCE — the queue's own `InputSlot` value (added
     * 2026-08-14). Absent is the queue's default.
     */
    tray?: string;
    /**
     * What this queue says it can print, for a SET's fits (`planSet`); `null`
     * is unknown and is said. ⚠ One sheet's fit arrives already made, as
     * `outputScale`, from the dialog that showed it.
     */
    areas?: readonly MediaArea[] | null;
  } = {},
): Promise<PrintPlotResult> {
  const units = useSettingsStore.getState().units;
  try {
    /**
     * ⚠⚠ **The one composer** (`plotJob.ts`) — the bytes the preview
     * rasterises and the PDF button saves are these bytes, so what was looked at
     * is what is spooled. A SET fits each sheet in `planSet` against the
     * queue's own printable area; a BROWSER's own dialog has no queue Draft can
     * ask, so it gets the stand-in, unremarked, as for a PDF.
     */
    const composed = await composePlot(drawing, layout, options, {
      output: hasTauri() ? { kind: "printer", printer, areas: options.areas ?? null } : { kind: "pdf" },
    });
    if (!composed.ok) return { ok: false, message: composed.message };
    const { bytes, degraded, set } = composed;
    const setNotes = [...composed.setNotes];
    if (composed.borderNote) setNotes.push(composed.borderNote);

    if (!hasTauri()) {
      const name = plotFileName(exportBaseName(drawing), layout.name, options.sheets?.length ?? 1);
      const how = await printInBrowser(bytes, name);
      const said =
        how === "dialog"
          ? t("layout.plot.browserPrintDialog", { name })
          : how === "tab"
            ? t("layout.plot.browserPrintTab", { name })
            : t("layout.plot.browserPrintDownloaded", { name });
      return { ok: true, message: said + appendix([...setNotes, ...degraded]) };
    }
    const path = await invoke<string>("print_staging_path", {
      fileName: plotFileName(exportBaseName(drawing), layout.name, options.sheets?.length ?? 1),
    });
    await writeFileBytes(path, bytes);

    const copies = Math.max(1, Math.round(options.copies ?? 1));
    const said = await spoolPdf(path, printer, {
      copies,
      collate: true,
      duplex: "none",
      // ⚠ The DRIVER converts to grey when asked, but Draft has usually already
      // plotted in black: `monochrome` is a plot decision (§13.1b) applied to
      // the colours, so this is off and the file is what decides.
      // ⚠⚠ GREY asks the DRIVER for greyscale as well (decided 2026-10-06). The
      // file is already grey, but a colour printer builds a PDF grey out of
      // composite colour ink unless told otherwise — and an underlay image,
      // which the file leaves in colour, is greyed only by the driver. MONO
      // keeps it off: its file is black already, and its images stay as they
      // are on purpose (`plotSheet`: a mask and a picture are not ink).
      grayscale: options.ink === "gray",
      scaling: "none",
      // ⚠ Only when one was chosen — see the Rust, where naming a default tray
      // explicitly is not the same request on every driver.
      ...(options.tray ? { input_slot: options.tray } : {}),
      job_name: set
        ? t("layout.plot.jobSheets", { name: exportBaseName(drawing), count: set.length })
        : t("layout.plot.jobSheet", { name: exportBaseName(drawing), sheet: layout.name }),
    });

    const page = plotPageRect(layout, options.window);
    const size =
      `${round(page.max.x - page.min.x)} × ${round(page.max.y - page.min.y)} ${unitName(units.baseUnit)}`;
    if (!said.ok) {
      // ⚠ The staged file is NAMED on failure. The composition succeeded and the
      // bytes are on disk; a drafter whose queue is down can send that file by
      // hand, and telling them only "printing failed" throws away the work.
      return {
        ok: false,
        message: t("layout.plot.printFailedStaged", { reason: said.message, path }),
      };
    }
    if (set) {
      return {
        ok: true,
        message:
          tPlural("layout.plot.sentSet", set.length, {
            printer,
            extras: clauses(copies > 1 ? [t("layout.plot.clause.copies", { count: copies })] : []),
            reason: said.message,
          }) + appendix([...setNotes, ...degraded]),
      };
    }
    return {
      ok: true,
      message:
        t("layout.plot.sentOne", {
          name: layout.name,
          printer,
          size,
          extras: clauses([
            ...(copies > 1 ? [t("layout.plot.clause.copies", { count: copies })] : []),
            ...(options.window ? [t("layout.plot.clause.window")] : []),
          ]),
          reason: said.message,
        }) + appendix(degraded),
    };
  } catch (err) {
    return { ok: false, message: t("layout.plot.printError", { error: errorText(err) }) };
  }
}

const round = (n: number): number => Math.round(n * 100) / 100;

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
