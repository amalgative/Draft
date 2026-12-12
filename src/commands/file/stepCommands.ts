import { t } from "../../i18n/t";
import { pickFileToRead } from "../../ipc/commands";
import { importFormatFor } from "./importFormats";
import type { CommandDef } from "../types";

/**
 * STEPIN (spec.md §13.2).
 *
 * §13.2's format table asks two things of a format — what it needs to be read,
 * and how much of it survives. STEP's answers are "the geometry kernel, and
 * nothing external" and "the SOLIDS, and none of the history that made them".
 *
 * ⚠⚠ **STEP is the first format here that does NOT become DXF on the way in.**
 * Every other import routes through `convertToDxf`; a STEP body is a triangle
 * mesh with no parametric history and there is no DXF trip it survives, so it
 * reads directly — as the 3DM row does, and for the same reason.
 *
 * ⚠ **The reading is `importFormats.ts`'s**, and this command exists because
 * §11.1 asks that an action be reachable by TYPING. Both routes run the same
 * `importFrom`, so what an import does and what it reports cannot drift between
 * them — which is the whole reason DXFIN, DWGIN and SVGIN were kept when the
 * IMPORT chooser arrived.
 *
 * ⚠ **There is no STEPOUT and this file does not imply one.** Writing STEP means
 * writing B-rep surfaces, and Draft's solids are meshes with a parametric
 * history the format has no way to carry — a `.step` file exported from a mesh
 * is a worse artefact than the `.amdr` it came from, and nobody has asked for
 * one.
 */
export const stepInCommand: CommandDef = {
  id: "file.stepin",
  title: "STEP Import",
  aliases: ["stepin", "stepimport"],

  async run(ctx) {
    // ⚠ BOTH extensions. `.step` and `.stp` are not variants of one name and
    // neither is derivable from the other — a chooser offering only the longer
    // one would hide half the files a supplier sends. The same pair caught the
    // kernel session out in the opposite direction on the same afternoon.
    const path = await pickFileToRead(t("fileImport.use.stepLabel"), "STEP", ["step", "stp"]);
    if (!path) return;
    const format = importFormatFor("step");
    if (format) await format.importFrom(ctx, path);
  },
};
