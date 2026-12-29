import { pickSaveAs } from "../../ipc/commands";
import { saveFormatFor } from "./saveFormats";
import type { CommandContext, CommandDef } from "../types";
import { exportBaseName } from "../../state/documents";

/**
 * STLOUT and OBJOUT (spec.md §16.16, plan.md Phase 4.9).
 *
 * The other half of "does the model leave the building". FLATSHOT (§16.14) sends
 * it out as a drawing; these send it out as a body, which is what a user with a
 * 3D printer or a renderer asks for.
 *
 * ⛔⛔ **THIS FILE USED TO CONTAIN A SECOND WRITER, under a comment saying it did
 * not.** It read *"the writing is `saveFormats.ts`'s now … both routes run the
 * same writer so the loss reports cannot drift"* — and `writeMesh` below it was
 * a complete second implementation: its own emptiness check, its own extension
 * handling, its own echoes, its own loss reporting.
 *
 * ⛔ **And they HAD drifted, in the artefact.** This route called
 * `exportStl(drawing, drawing.name)` and Save As called `exportStl(drawing)`, so
 * one wrote `solid basement` and the other `solid amalgative`. *The same act,
 * two different files.* Found 2026-09-09 by sweeping the export doors and asking
 * whether that comment was true rather than reading it.
 *
 * ⚠⚠ **So the delegation is real now, and it is `DXFOUT`'s shape**: pick the
 * path, then hand it to the ONE writer. §11.1 is why the commands remain — an
 * action must be reachable by TYPING, and "export an STL" is one a drafter names
 * directly — but naming an action is not owning its implementation.
 *
 * ⚠ `oneMeshWriter.test.ts` asserts the invariant instead of asserting it in
 * prose: `exportStl` and `exportObj` have exactly ONE production caller each.
 */

/**
 * Refuse an empty drawing, then pick a path, then hand it to the one writer.
 *
 * ⚠⚠ **`pick` is a PARAMETER for `readDwgInto`'s stated reason** — *"the split
 * is what makes the routing testable"*. What matters here is an ORDER, not a
 * value: the refusal must come BEFORE the chooser. A test cannot observe that
 * from outside a function that opens a real dialog, so the dialog is injected
 * and the test asserts it was never opened. ⛔ Without this the ordering was a
 * surviving mutant: removing the refusal changed nothing any test could see.
 */
export async function exportMesh(
  ctx: CommandContext,
  extension: string,
  pick: typeof pickSaveAs = pickSaveAs,
): Promise<void> {
  const format = saveFormatFor(extension);
  if (!format) return;
  /**
   * ⛔ **BEFORE the dialog, and the first draft of this delegation lost it.**
   * The writer it replaced refused an empty drawing up front, on stated
   * reasoning: *"an empty mesh file is a worse answer than no file, and finding
   * that out at the save prompt wastes the drafter's decision about where to put
   * it."* Delegating moved the check inside `write`, which only runs after the
   * chooser — so the behaviour would have been quietly lost while the comment
   * above still claimed it. `refusal` exists so the ordering survives the
   * delegation.
   */
  const no = format.refusal?.(ctx);
  if (no) {
    ctx.echo(no, "error");
    return;
  }
  const path = await pick(`${exportBaseName(ctx.drawing)}.${extension}`, extension.toUpperCase(), extension);
  if (!path) return;
  await format.write(ctx, path);
}

export const stlOutCommand: CommandDef = {
  id: "file.stlout",
  title: "STL Export",
  aliases: ["stlout", "stl"],

  async run(ctx) {
    await exportMesh(ctx, "stl");
  },
};

export const objOutCommand: CommandDef = {
  id: "file.objout",
  title: "OBJ Export",
  aliases: ["objout", "obj"],

  async run(ctx) {
    await exportMesh(ctx, "obj");
  },
};

export const plyOutCommand: CommandDef = {
  id: "file.plyout",
  title: "PLY Export",
  aliases: ["plyout", "ply"],

  async run(ctx) {
    await exportMesh(ctx, "ply");
  },
};

export const usdOutCommand: CommandDef = {
  id: "file.usdout",
  title: "USD Export",
  aliases: ["usdout", "usdexport", "usda"],

  async run(ctx) {
    await exportMesh(ctx, "usda");
  },
};

export const glbOutCommand: CommandDef = {
  id: "file.glbout",
  title: "GLB Export",
  aliases: ["glbout", "gltfout", "glb"],

  async run(ctx) {
    await exportMesh(ctx, "glb");
  },
};

export const satOutCommand: CommandDef = {
  id: "file.satout",
  title: "ACIS SAT Export",
  aliases: ["satout", "sat"],

  async run(ctx) {
    await exportMesh(ctx, "sat");
  },
};

export const igesOutCommand: CommandDef = {
  id: "file.igesout",
  title: "IGES Export",
  aliases: ["igesout", "iges", "igs"],

  async run(ctx) {
    await exportMesh(ctx, "igs");
  },
};

export const threeMfOutCommand: CommandDef = {
  id: "file.threemfout",
  title: "3MF Export",
  aliases: ["3mfout", "3mf"],

  async run(ctx) {
    await exportMesh(ctx, "3mf");
  },
};
