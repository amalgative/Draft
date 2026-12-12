import { hasTauri, readFileBytes, readTextFile } from "../../ipc/commands";
import { pickBrowserFiles } from "../../ipc/browserFiles";
import { recalledDir, requestFilePath } from "../../ui/common/fileDialogRequest";
import { t } from "../../i18n/t";
import type { ConvertHost } from "./convert";

/**
 * The `ConvertHost` — the READS the conversion router needs, in either build
 * (spec.md §13.2).
 *
 * ⛔⛔ **Only reads, by ruling (2026-10-19): Draft never runs an outside program
 * to open a file.** This host used to also find, run and stage an optional
 * external DWG converter, through five Rust commands, with a desktop-only guard
 * and a browser twin that refused those three effects. The hook went, and with
 * it the only difference between the two builds' hosts: `readFileBytes` and
 * `readTextFile` read what the drafter chose in a tab and the file on disk on
 * the desktop. `browserReadPath.test.ts` holds that nothing brings it back.
 */
export function convertHost(): ConvertHost {
  return { readBytes: readFileBytes, readText: readTextFile };
}

/**
 * Draft's OWN picker for a file to import or identify.
 *
 * ⚠⚠ **This was the FIFTH native picker, and it was missed by the survey that
 * converted the other four** — because it lives in `io/convert/` rather than in
 * `ipc/commands.ts`, so a sweep of that file found nothing. `DWGIN` and
 * `IDENTIFY` were still opening the platform dialog after every other route had
 * stopped, which would have read as a bug in whichever of the two a drafter met
 * first.
 *
 * Separate from `pickDrawing` in `ipc/commands.ts`, which offers `.amdr` and
 * `.dxf` for OPEN. This one is the §13.2 list, and it deliberately offers formats
 * Draft can only IDENTIFY — a drafter with a `.rvt` should be able to select it
 * and be told what it is and why it cannot come in, rather than find it greyed out
 * with no explanation. The refusal is the feature.
 */
export async function pickImportFile(): Promise<string | null> {
  if (!hasTauri()) {
    /**
     * ⚠ The browser's own picker (W1). It answered `null` — "cancelled" — so
     * `DWGIN` and `IDENTIFY` did nothing at all in the web build. `.amdr` is left
     * out for the reason `SLOT_EXTENSIONS` gives in `ipc/commands.ts`.
     */
    const [path] = await pickBrowserFiles(["dxf", "dwg", "rvt", "rfa", "rte", "skp", "3dm"], false);
    return path ?? null;
  }
  return await requestFilePath({
    mode: "open",
    // ⚠⚠ These five are behind `hasTauri()`, so NEITHER vitest NOR the browser
    // preview renders them — the path both harnesses miss. They are keyed for
    // completeness and can only be seen in a `tauri dev` run.
    title: t("convert.dialog.title"),
    /**
     * ⚠ **The identify-only formats are their own row, and that is the point.**
     * A drafter with a `.rvt` must be able to SELECT it and be told what it is
     * and why it cannot come in — a file greyed out with no explanation teaches
     * nothing. §13.2's refusal is the feature.
     */
    formats: [
      { label: t("convert.dialog.allSupported"), extensions: ["amdr", "dxf", "dwg", "rvt", "rfa", "rte", "skp", "3dm"] },
      { label: t("convert.dialog.drawingExchange"), extensions: ["dxf", "dwg"] },
      { label: t("convert.dialog.amalgativeDrawing"), extensions: ["amdr"] },
      { label: t("convert.dialog.buildingModels"), extensions: ["rvt", "rfa", "rte", "skp"] },
    ],
    startDir: recalledDir(),
  });
}

