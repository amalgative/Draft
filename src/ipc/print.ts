import { t } from "../i18n/t";
import { failureText } from "../failureText";
import { invoke } from "@tauri-apps/api/core";
import { hasTauri } from "./commands";
import type { MediaArea } from "../engine/scene/printerBorder";

/**
 * The printer bridge — §13.1a's real printer output.
 *
 * ⚠⚠ **Printing is an EXPORT followed by a SPOOL**, which is the decision the
 * Editor's `print/mod.rs` was written to and the reason Draft can vendor it
 * unchanged: TypeScript composes the exact bytes through `plotLayoutToPdf`, and
 * Rust is handed a path. Nothing across the bridge knows about sheets, scale or
 * windows, so the half of the pipeline that decides what reaches the paper stays
 * where it can be tested.
 *
 * ⚠⚠ **`scaling: "none"` IS THE 1:1 PROMISE.** CUPS scales a job to the
 * destination media by default, so a dimensionally exact sheet sent to a letter
 * printer comes out shrunk — every byte of the PDF correct and the print wrong
 * by a percentage nobody can see. `plotActualSize.test.ts` measures the file;
 * this flag carries the promise the rest of the way, and it is the reason
 * `printDrift.test.ts` guards the Rust it lives in.
 */

/** A printer the platform reports. ⚠ Mirrors Rust's `PrinterInfo`. */
export interface PrinterInfo {
  readonly id: string;
  readonly name: string;
  readonly is_default: boolean;
  readonly media: readonly string[];
}

/** ⚠ Mirrors Rust's `SpoolOptions` field for field, in its snake_case. */
export interface SpoolOptions {
  copies: number;
  collate: boolean;
  duplex: "none" | "long" | "short";
  grayscale: boolean;
  /** ⚠ "none" preserves 1:1. "fit" lets the DRIVER rescale — never for actual size. */
  scaling: "none" | "fit";
  job_name?: string;
  /**
   * The INPUT TRAY, by the queue's own option value, or absent for its default.
   *
   * ⚠⚠ **`input_slot`, matching Rust's field**, and that snake_case is not a
   * style choice: `SpoolOptions` is deserialised by serde with no rename, so a
   * camelCase key would arrive as a MISSING FIELD. With `#[serde(default)]` on
   * the Rust side that is not an error — the job simply spools from the default
   * tray, which is indistinguishable from a drafter not having chosen one.
   */
  input_slot?: string;
}

/**
 * The input trays a queue offers, by the queue's own option values.
 *
 * ⚠ **An empty list is an ordinary answer**, not a failure: plenty of queues
 * have one tray and no `InputSlot` option at all, and the dialog shows no
 * picker for them. The Rust side answers empty rather than erroring for the
 * same reason — a tray picker must not be able to take printing down.
 */
export async function listInputSlots(printer: string): Promise<string[]> {
  if (!hasTauri()) return [];
  try {
    return await invoke<string[]>("printer_input_slots", { printer });
  } catch {
    // ⚠ Swallowed deliberately, and it is the only place in this file that
    // does: there is nothing a drafter can do about a queue that will not list
    // its options, and the plot still prints from the default tray.
    return [];
  }
}

/**
 * The tray this queue would use if the drafter chooses nothing.
 *
 * ⚠⚠ **The picker listed every slot and pre-selected NONE**, so *"absent means
 * the queue's default"* was true and invisible — a drafter had to pick a tray
 * they did not need in order to find out what would otherwise happen. **The
 * safest choice, doing nothing, was the one the interface refused to describe.**
 *
 * ⚠ `null` is an ordinary answer: a queue with one tray, no CUPS, or Windows.
 * **The caller must leave the picker exactly as it is rather than invent a
 * default** — a wrong pre-selection is worse than none, because it looks chosen.
 */
export async function defaultInputSlot(printer: string): Promise<string | null> {
  if (!hasTauri()) return null;
  try {
    return await invoke<string | null>("printer_default_input_slot", { printer });
  } catch {
    // ⚠ Swallowed for `listInputSlots`'s reason: a tray picker must not be able
    // to take printing down.
    return null;
  }
}

/**
 * The papers a queue offers and how much of each it can PRINT — what a fit to
 * paper fills when this queue is the output (`printerBorder.ts`).
 *
 * ⚠⚠ **`null` is UNKNOWN, and the caller must SAY so** rather than treat it as
 * an answer: no CUPS, a scheduler that would not hand over the PPD, a browser.
 * A fit then keeps the stated quarter-inch stand-in and the dialog names it.
 * Swallowed for `listInputSlots`'s reason — a border must not take printing down.
 */
export async function printerImageableAreas(printer: string): Promise<readonly MediaArea[] | null> {
  if (!hasTauri()) return null;
  try {
    return await invoke<MediaArea[]>("printer_imageable_areas", { printer });
  } catch {
    return null;
  }
}

/**
 * The printers the platform reports.
 *
 * ⚠ **A failure is not fatal and the dialog depends on that.** The Rust side
 * returns a descriptive error rather than an empty list, and a plot dialog that
 * can still write a PDF is more use than one that only says no — so this
 * returns the reason and lets the caller degrade.
 */
/**
 * The "printer" a browser offers: its own print dialog (WEB_SCOPE W4).
 *
 * ⚠ An id, never shown — the dialog shows `print.browser.controls` in place of
 * a printer list, because there is no list: the page cannot see the printers.
 */
export const BROWSER_PRINT_DIALOG = "browser-print-dialog";

export async function listPrinters(): Promise<
  | { ok: true; printers: PrinterInfo[] }
  /**
   * ⚠ `browserDialog`: no printers can be LISTED, but Print still works — it
   * opens the browser's own dialog (`browserPrint.ts`). The `reason` then says
   * what that dialog decides and Draft cannot: printer, tray, copies, scale.
   */
  | { ok: false; reason: string; browserDialog?: true }
> {
  /**
   * ⚠⚠ **W4: a browser prints through its OWN dialog** — it cannot list or
   * reach a printer, so the reason is shown where the printer list would be
   * and Print opens that dialog on the plotted PDF. It replaced *"the browser
   * preview cannot reach a printer — the PDF… button writes one instead"*,
   * which was true of the spooler and not of printing.
   */
  if (!hasTauri()) {
    return { ok: false, reason: t("print.browser.controls"), browserDialog: true };
  }
  try {
    return { ok: true, printers: await invoke<PrinterInfo[]>("printers_list") };
  } catch (err) {
    return { ok: false, reason: failureText(err) };
  }
}

/** Spool an already-written PDF. Returns the spooler's own reply. */
export async function spoolPdf(
  path: string,
  printer: string,
  options: SpoolOptions,
): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  if (!hasTauri()) {
    return { ok: false, message: t("print.refuse.previewNoPrinter") };
  }
  try {
    const said = await invoke<string>("print_spool", { path, printer, opts: options });
    // ⚠ `lp`'s own line ("request id is Office_Plotter-42"), because a drafter
    // standing at a plotter can act on a request id and cannot act on "sent".
    return { ok: true, message: said || t("print.echo.sentToPrinter") };
  } catch (err) {
    return { ok: false, message: failureText(err) };
  }
}
