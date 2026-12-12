import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../types";

/**
 * SELECT (spec.md §3.6).
 *
 * **A command whose only effect is to leave a selection behind.** Everything it
 * does is already built: the session satisfies a selection request with every
 * gesture of §3.1 and every typed option of §3.4, and this asks for one and
 * keeps the answer. It commits nothing and never reaches `ctx.commit`, so it
 * does not appear in undo.
 *
 * ⚠⚠ **`useExisting: false`, and it is the point of the command rather than a
 * detail.** Every other selection prompt takes §4.1's noun-verb shortcut — an
 * existing selection satisfies it immediately without asking. Here that would
 * make the one command whose purpose is to BUILD a set do nothing at all in
 * exactly the case a drafter ran it to change: with something already selected.
 * This is the only `useExisting: false` in the app that is a decision rather
 * than a command with no selection to inherit.
 *
 * ⚠ **`setSelection` on EVERY route out of the prompt, empty included.** §3.6
 * makes Enter mean "this is my set", and an empty set is a set — `SELECT` then
 * Enter is the only way to clear a selection from the command line. Special-
 * casing zero to leave the old set standing would be the exception a script
 * hits first.
 *
 * ⚠ **Cancelled returns without touching anything**, which leaves whatever the
 * picking reached still highlighted. That is what escaping MOVE's or ERASE's
 * selection prompt already does; SELECT restoring a prior set would be the one
 * command in the app whose Esc means something else. Verified in `session.ts`
 * rather than reasoned from §4.2 — see §3.6's note.
 */
export const selectCommand: CommandDef = {
  id: "modify.select",
  title: "Select",
  aliases: ["select", "sel"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      // ⚠ The SAME prompt string as every other selection-first command, not one
      // of its own. §3.6's "it adds no grammar" reaches the prompt too: a second
      // wording would teach a drafter that this prompt is a different kind of
      // thing, and it is exactly the same one.
      prompt: t("prompt.selectObjects"),
      useExisting: false,
    });
    if (sel.kind !== "selection") return;

    ctx.drawing.setSelection(sel.ids);
    // ⚠ Zero is its OWN sentence, not `tPlural` at 0. "0 selected." reads as a
    // failed pick, and in French the plural rule puts 0 in the `one` category —
    // so the count form would have to be grammatical about a number this
    // command treats as a deliberate act rather than as a quantity.
    //
    // ⚠ TWO calls rather than one `ctx.echo(cond ? … : …)`, and the difference
    // is not style: `echoInventory.test.ts` reads the call's FIRST TOKEN, so a
    // ternary opens with `sel` and the file is listed as holding an unkeyed
    // echo. That inventory is a floor that only shrinks — putting a new file on
    // it to satisfy a regex would be adding debt that does not exist. Splitting
    // the branch is what the code wanted anyway.
    if (!sel.ids.length) {
      ctx.echo(t("select.echo.cleared"));
      return;
    }
    ctx.echo(tPlural("select.echo.selected", sel.ids.length));
  },
};
