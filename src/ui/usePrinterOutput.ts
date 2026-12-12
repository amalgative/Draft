import { useEffect, useMemo, useState } from "react";
import { BROWSER_PRINT_DIALOG, printerImageableAreas } from "../ipc/print";
import type { MediaArea, PlotOutput } from "../engine/scene/printerBorder";

/**
 * The chosen PRINTER as an output, with what its queue says it can print —
 * for both PLOT dialogs (decided 2026-10-06: ask each printer for its real
 * printable area).
 *
 * ⚠ `undefined` when there is no queue to ask: none chosen, or a browser's own
 * print dialog. The caller then plots under the PDF rule.
 *
 * ⚠⚠ **Until the queue answers, its areas are `null` — UNKNOWN**, and the
 * dialog says so for the moment it takes. Defaulting quietly while waiting
 * would make a Print pressed in that moment the one silent fallback.
 *
 * ⚠ Keyed on the printer: an answer that arrives for the queue the drafter
 * has since left is not this queue's answer.
 */
export function usePrinterOutput(open: boolean, printerId: string | undefined): PlotOutput | undefined {
  const [answer, setAnswer] = useState<{ printer: string; areas: readonly MediaArea[] | null } | null>(null);
  useEffect(() => {
    if (!open || !printerId || printerId === BROWSER_PRINT_DIALOG) return;
    let live = true;
    printerImageableAreas(printerId)
      .then((areas) => {
        if (live) setAnswer({ printer: printerId, areas });
      })
      .catch(() => {
        if (live) setAnswer({ printer: printerId, areas: null });
      });
    return () => {
      live = false;
    };
  }, [open, printerId]);
  return useMemo(() => {
    if (!printerId || printerId === BROWSER_PRINT_DIALOG) return undefined;
    const areas = answer && answer.printer === printerId ? answer.areas : null;
    return { kind: "printer", printer: printerId, areas };
  }, [printerId, answer]);
}
