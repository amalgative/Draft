import { exportMesh } from "./meshCommands";
import type { CommandDef } from "../types";

/**
 * `STEPOUT` — write the drawing as ISO 10303-21 text (spec.md §13.2).
 *
 * ⚠⚠ **`file.stepin` is the other half and shares NO code with this.** The
 * reader goes through `@amalgative/geometry-kernel`; `stepExport.ts` imports
 * nothing from it and nothing from `stepImport.ts`, deliberately, so that a
 * round trip is two implementations meeting rather than one function inverted.
 *
 * ⛔⛔ **IT IS A WIREFRAME AND IT SAYS SO ON EVERY RUN.** Curves and points, in
 * a `GEOMETRIC_CURVE_SET`; **no solids and no surfaces.** A
 * `MANIFOLD_SOLID_BREP` written with an inconsistent face sense OPENS — it
 * draws, it measures, and its volume is wrong — and the drafter sent the file
 * precisely because they cannot check it here. `saveFormats.ts` echoes that on
 * a clean export as well as a lossy one, exactly as the DWG row does, because
 * **no file this writer produces has been opened by another CAD system.**
 *
 * ⚠ It calls `exportMesh`, which is not about meshes: that function is the
 * generic Save-As-a-format path — look the extension up in `SAVE_FORMATS`, ask
 * the format's `refusal` BEFORE opening the chooser, then write — and its name
 * is a leftover from when STL and OBJ were the only two formats using it.
 * Reusing it rather than copying it is what keeps the refusal-before-dialog
 * ordering, which `meshCommands.ts` records having lost once already.
 */
export const stepOutCommand: CommandDef = {
  id: "file.stepout",
  title: "STEP Export",
  /**
   * ⚠ What a drafter types. `stepout` is the name other CAD programs use for the
   * same action and is the one somebody arriving from one reaches for first;
   * `stpout` is there because `.stp` is as common an extension as `.step` and
   * `sniff.ts` already maps both.
   */
  aliases: ["stepout", "stpout", "stepexport"],

  async run(ctx) {
    await exportMesh(ctx, "step");
  },
};
