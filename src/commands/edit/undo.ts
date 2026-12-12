import type { CommandDef } from "../types";
import { blocked, needsRedo, needsUndo } from "../availability";

/**
 * UNDO / REDO (spec.md §4.5, §15.4).
 *
 * These are registry commands, not merely keyboard shortcuts: the command line
 * is the primary interface, and a drafter typing `U` expects it to work. The
 * Ctrl+Z binding resolves to this same command rather than reaching into history
 * separately, so there is one code path and one place to change the behaviour.
 *
 * Neither pushes onto the undo stack itself — they move the existing cursor.
 *
 * The "nothing to undo" refusal is a PREDICATE now (`availability.ts`), so the
 * menu can grey the item and show the same sentence the command line echoes.
 * It became an error rather than a plain note in the process, which it always
 * was: the drafter asked for something and did not get it.
 */
export const undoCommand: CommandDef = {
  id: "edit.undo",
  title: "Undo",
  aliases: ["u", "undo"],

  unavailable: needsUndo,

  async run(ctx) {
    if (blocked(undoCommand, ctx)) return;
    ctx.history.undo();
    ctx.echo("Undo.");
  },
};

export const redoCommand: CommandDef = {
  id: "edit.redo",
  title: "Redo",
  aliases: ["redo", "mredo"],

  unavailable: needsRedo,

  async run(ctx) {
    if (blocked(redoCommand, ctx)) return;
    ctx.history.redo();
    ctx.echo("Redo.");
  },
};
