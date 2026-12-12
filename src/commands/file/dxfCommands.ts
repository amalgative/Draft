import { t } from "../../i18n/t";
import { pickFileToRead, pickSaveAs } from "../../ipc/commands";
import { saveFormatFor } from "./saveFormats";
import { importFormatFor } from "./importFormats";
import type { CommandDef } from "../types";
import { exportBaseName } from "../../state/documents";

/**
 * DXFOUT and DXFIN (spec.md §13.2, plan.md Phase 3.3).
 *
 * The exchange format the rest of the industry reads. §13.2's requirement is not
 * just that it works but that its LOSSES are reported: an entity DXF cannot
 * express is exploded into ones it can, and the drafter is told which.
 */
export const dxfOutCommand: CommandDef = {
  id: "file.dxfout",
  title: "DXF Export",
  aliases: ["dxfout", "dxfexport"],

  /**
   * ⚠ **The writing is `saveFormats.ts`'s now, and this command remains.**
   * §11.1: an action must be reachable by TYPING, and "export a DXF" is one a
   * drafter names directly — so `DXFOUT` is not replaced by Save As's format
   * dropdown. What matters is that both run the SAME writer, because two copies
   * of "how a DXF is written and what it reports" would drift, and the half that
   * drifts is the degradation notes nobody re-reads.
   */
  async run(ctx) {
    const path = await pickSaveAs(`${exportBaseName(ctx.drawing)}.dxf`, "DXF", "dxf");
    if (!path) return;
    const format = saveFormatFor("dxf");
    if (format) await format.write(ctx, path);
  },
};

export const dxfInCommand: CommandDef = {
  id: "file.dxfin",
  title: "DXF Import",
  aliases: ["dxfin", "dxfimport"],

  /**
   * ⚠ **The reading is `importFormats.ts`'s now, and this command remains.**
   * §11.1: an action must be reachable by TYPING, and "import a DXF" is one a
   * drafter names directly — so `DXFIN` is not replaced by IMPORT's chooser.
   * Both run the SAME function, because two copies of what an import does and
   * what it reports would drift.
   *
   * ⚠ It also asks for the DXF filter rather than the drawing one, so the
   * chooser shows what this command can actually read.
   */
  async run(ctx) {
    const path = await pickFileToRead(t("dxf.use.importLabel"), "DXF", ["dxf"]);
    if (!path) return;
    const format = importFormatFor("dxf");
    if (format) await format.importFrom(ctx, path);
  },
};
