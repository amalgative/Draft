import { t, tPlural } from "../../i18n/t";
import { historyFor } from "../../engine/commands/historyFor";
import type { CommandDef } from "../types";
import type { Drawing } from "../../engine/scene/drawing";
import type { AvailabilityState } from "../availability";
import { blocked } from "../availability";
import { AddEntitiesCommand } from "../../engine/commands/entityCommands";
import type { Entity } from "../../engine/scene/entity";

/**
 * OOPS — §4.5's last [OPEN], and it existed because §0 and §4.5 DISAGREED.
 *
 * ⚠ **§0's dropped-features table said "`OOPS` | Dropped — undo covers it", and
 * §4.5 listed it as [OPEN] in the same document.** One of them had to be wrong,
 * and it is §0: undo does not cover it, and §4.5's own sentence says why —
 * "restores the most recently erased set **without undoing the commands executed
 * since**". Undo rolls back everything after the erase; OOPS rolls back nothing
 * and puts the objects on top of the work that followed. They are different
 * operations, and the case OOPS exists for is exactly the one where undo is
 * unusable: erase a set, draw for ten minutes, discover you needed it.
 *
 * ⚠ **The fourth wrong claim this branch has found in its own spec** — after
 * §16.6's "the curves are gone", §7.4's "§17's territory" and §9's "the sheet's
 * grid, in paper units". Every one was a sentence about behaviour written in
 * good faith and then overtaken. **Read the note against the app, not the app
 * against the note.**
 */

/**
 * What OOPS would restore in THIS drawing, or null.
 *
 * ⚠ **It takes a drawing now.** Undo is per document, so "what was last erased"
 * is a question about one of them — and the availability predicate is asked it
 * about whichever drawing is active, not about whichever stack happened to be
 * the module's.
 */
const restorable = (drawing: Drawing): readonly Entity[] | null =>
  (historyFor(drawing).lastErased() as readonly Entity[] | null) ?? null;

/**
 * ⚠ **The predicate and the runtime guard are one sentence** (§11.5), and this
 * one has two reasons rather than one because they need different fixes: there
 * was no erase at all, or the erase has already been taken back.
 */
export const needsErasedSet = (s: AvailabilityState): string | null => {
  const set = restorable(s.drawing);
  if (!set?.length) return t("oops.refuse.nothingErased");
  return null;
};

export const oopsCommand: CommandDef = {
  id: "modify.oops",
  title: "Oops",
  aliases: ["oops"],
  unavailable: needsErasedSet,

  async run(ctx) {
    if (blocked(oopsCommand, ctx)) return;
    const set = restorable(ctx.drawing);
    if (!set) return;

    // ⚠ Only the ones that are ABSENT. An undo has already put its erase back,
    // and adding an entity whose id the drawing already holds would be a
    // duplicate rather than a restoration. Filtered rather than refused outright
    // because "some of them" is the honest answer to a partly-undone erase, and
    // an all-or-nothing rule would make OOPS depend on which half was restored.
    const missing = set.filter((e) => !ctx.drawing.get(e.id));
    if (!missing.length) {
      ctx.echo(t("oops.echo.alreadyPresent"), "error");
      return;
    }

    // Through `AddEntitiesCommand`, so §4.2 holds — OOPS is one undoable step,
    // and undoing it erases them again rather than unwinding the erase it read.
    ctx.history.execute(
      new AddEntitiesCommand(ctx.drawing, missing, missing.length > 1 ? `Oops (${missing.length} objects)` : "Oops"),
    );
    ctx.echo(tPlural("oops.echo.restored", missing.length));
  },
};
