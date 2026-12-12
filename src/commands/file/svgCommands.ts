import { t } from "../../i18n/t";
import { pickFileToRead } from "../../ipc/commands";
import { importFormatFor } from "./importFormats";
import type { CommandDef } from "../types";

/**
 * SVGIN (spec.md §13.2).
 *
 * §13.2's format table has two questions, and SVG's answers are "none needed"
 * and "almost" — the geometry maps onto §5 except for the BÉZIER, which is a
 * control-point curve where §5.8's spline is an interpolating one. `svgImport`
 * is where that is paid for, on `dxfImport`'s terms and through its code.
 *
 * ⚠ **It MERGES rather than replacing, through history**, which is `mergeDxf`'s
 * contract and for its reason: a wrong import is one Ctrl+Z away. The merge is
 * not shared with `mergeDxf` because the two importers return different shapes —
 * SVG has no blocks and its layers are NAMES discovered in groups rather than a
 * layer table — and sharing a function whose two halves have no common body
 * would be a seam that only looks like reuse.
 */
export const svgInCommand: CommandDef = {
  id: "file.svgin",
  title: "SVG Import",
  aliases: ["svgin", "svgimport"],

  /**
   * ⚠ The reading is `importFormats.ts`'s now; the command remains because
   * §11.1 asks that an action be reachable by TYPING, and both routes run the
   * same function so the loss reports cannot drift.
   */
  async run(ctx) {
    const path = await pickFileToRead(t("svg.use.importLabel"), "SVG", ["svg"]);
    if (!path) return;
    const format = importFormatFor("svg");
    if (format) await format.importFrom(ctx, path);
  },
};
