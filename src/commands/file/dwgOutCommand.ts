import { exportMesh } from "./meshCommands";
import type { CommandDef } from "../types";

/**
 * `DWGOUT` — write the drawing as a `.dwg` (spec.md §13.2).
 *
 * ⚠⚠ **Draft writes DWG with its own writer.** No converter, no external
 * program: the container, both CRCs, the object map, eleven sections, sixteen
 * entity types and all four symbol tables, each verified byte-for-byte against
 * real drawings from the reference application. `file.dwgin` is the other half and
 * shares none of this code — reading a DWG and writing one turned out to need
 * different knowledge, and the fields a reader may skip are exactly the fields a
 * writer must supply.
 *
 * ⚠ It calls `exportMesh`, which is not about meshes. That function is the
 * generic Save-As-a-format path — look the extension up in `SAVE_FORMATS`, ask
 * the format's `refusal` BEFORE opening the chooser, then write — and its name
 * is a leftover from when STL and OBJ were the only two formats using it.
 * Reusing it rather than copying it is what keeps the refusal-before-dialog
 * ordering, which `meshCommands.ts` records having lost once already.
 *
 * ⛔⛔ **NO FILE THIS WRITER PRODUCES HAS BEEN OPENED BY THE REFERENCE
 * APPLICATION.** Every claim behind it is either Draft's writers reproducing the
 * reference application's own bytes, or Draft's reader agreeing with Draft's
 * writer. Those are strong and they are not acceptance. The export reports what it
 * does not produce — layouts, viewports, dimension styles — on every run, clean or
 * not, so that nobody concludes from a quiet export that the question has been
 * settled.
 */
export const dwgOutCommand: CommandDef = {
  id: "file.dwgout",
  title: "DWG Export",
  // ⚠ What a drafter types. `dwgout` is the conventional name for this in other
  // CAD programs and is the one a drafter arriving from one will reach for first.
  aliases: ["dwgout", "dwgexport"],

  async run(ctx) {
    await exportMesh(ctx, "dwg");
  },
};
