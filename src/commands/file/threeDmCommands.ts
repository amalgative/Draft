import { exportMesh } from "./meshCommands";
import type { CommandDef } from "../types";

/**
 * `3DMOUT` — write the drawing as a `.3dm` (spec.md §13.2, §16.16).
 *
 * ⚠⚠ **It calls `exportMesh`, which is not about meshes.** That function is the
 * generic Save-As-a-format path: look the extension up in `SAVE_FORMATS`, ask
 * the format's `refusal` **before** opening the chooser, then write. Its name is
 * a leftover from when STL and OBJ were the only two formats that used it.
 *
 * ⚠ Reusing it rather than copying it is deliberate: the refusal-before-dialog
 * ordering is a behaviour `meshCommands.ts` records having already lost once to
 * a delegation, and a second copy of that sequence is a second place to lose it.
 */
export const threeDmOutCommand: CommandDef = {
  id: "file.threedmout",
  // ⚠ The id has no digit in its first segment because it is also a catalogue
  // key (`cmd.file.threedmout.title`). The ALIASES are what a drafter types, and
  // those are the format's real name.
  title: "3DM Export",
  aliases: ["3dmout", "3dm"],

  async run(ctx) {
    await exportMesh(ctx, "3dm");
  },
};
