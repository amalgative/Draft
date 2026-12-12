import { t } from "../../i18n/t";
import type { CommandDef } from "../types";

/**
 * **UPDATEFIELD — §8.2's fields, brought up to date because the drafter asked.**
 *
 * ⚠⚠ **This command exists because DATE is excluded from the automatic pass.**
 * Fields re-evaluate on OPEN and here, and nowhere else — *if plotting
 * re-evaluated and the screen did not, the approved drawing and the printed
 * drawing would differ by design rather than by accident.* **Without an explicit
 * verb a date field could never be brought up to date at all**, which is why
 * other CAD programs, having made the same exemption, also have this command.
 *
 * ⚠ **`modify`, not `annotate`.** A drafter running it is modifying; `annotate`
 * is where a field is CREATED. It sits beside EDIT TEXT, which is where someone
 * looking for "change what this text says" will look.
 *
 * ⚠⚠ **Through `ctx.modify`, so it is UNDOABLE.** `refreshAllFields` writes
 * straight into the spaces, which is right for OPEN — a document being opened
 * has no history to pollute — and wrong for a command: **a drafter who updates
 * fields and dislikes the result must be able to press Ctrl-Z.** The two callers
 * share `fieldRefreshes` so neither decides for itself which fields move.
 */
export const updateFieldCommand: CommandDef = {
  id: "modify.updatefield",
  title: "Update Fields",
  aliases: ["updatefield", "updatefields"],
  async run(ctx) {
    // ⚠ `false` — EVERY kind, including the date. That is the whole difference
    // between this command and what OPEN does, and it is the reason it exists.
    const { before, after } = ctx.drawing.fieldRefreshes(new Date(), false);
    if (!before.length) {
      // ⚠ Said out loud rather than passing silently. A command that changes
      // the drawing sometimes and says nothing the rest of the time teaches a
      // drafter to press it twice to find out which happened.
      ctx.echo(t("field.echo.noneToUpdate"));
      return;
    }
    ctx.modify(before, after, "Update Fields");
    ctx.echo(t("field.echo.updated"));
  },
};
