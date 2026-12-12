import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../types";

/**
 * ERASE (spec.md §6.1).
 *
 * Supports both paradigms without branching: `getSelection` returns the existing
 * selection immediately when there is one (noun-verb), and otherwise prompts for
 * a selection (verb-noun). The command body is the same either way.
 */
export const eraseCommand: CommandDef = {
  id: "modify.erase",
  title: "Erase",
  aliases: ["erase", "e"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("prompt.selectObjects"),
      useExisting: true,
    });
    if (sel.kind !== "selection" || !sel.ids.length) return;

    // Entities on a locked layer are never erased, even if somehow selected
    // (spec.md §6.1). Filtering here rather than trusting the selection keeps
    // the guarantee local to the destructive operation.
    const erasable = sel.ids.filter((id) => {
      const e = ctx.drawing.get(id);
      return e ? ctx.drawing.selectable(e) : false;
    });

    const skipped = sel.ids.length - erasable.length;
    if (skipped > 0) ctx.echo(tPlural("erase.echo.lockedIgnored", skipped));
    if (!erasable.length) return;

    // ⚠ The result is CHECKED rather than ignored: §17.4's refusal happens at the seam,
    // and reporting "4 erased." under it was the defect that made `erase` return a boolean.
    if (!ctx.erase(erasable)) return;
    ctx.drawing.clearSelection();
    ctx.echo(tPlural("erase.echo.erased", erasable.length));
  },
};
