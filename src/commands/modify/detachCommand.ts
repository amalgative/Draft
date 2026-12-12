import { t, tPlural } from "../../i18n/t";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { detach, isGenerated } from "../../engine/scene/generated";
import type { CommandDef } from "../types";

/**
 * DETACH (spec.md §17.4).
 *
 * The way out of §17.4's refusal: **severs the link on the selection — clears
 * `generatedBy` and leaves ordinary geometry that its generator no longer owns and no
 * longer regenerates.**
 *
 * ⚠ **Deliberately explicit and deliberately not automatic**, which is §17.4's own
 * wording. The alternative — detaching whatever a drafter tries to edit, silently — is
 * the same mistake as allowing the edit, one step later: they would end up with a
 * drawing whose parametric parts had been quietly converted by their own ordinary
 * editing, and no way to tell which.
 *
 * ⚠ **It does not touch the generator**, and that asymmetry is the point. Detaching
 * leaves the generator in place, still able to produce output; what it loses is these
 * entities. A generator that regenerates will make new ones, which is the correct
 * outcome — the drafter asked to keep a copy they own, not to delete the machinery.
 */
export const detachCommand: CommandDef = {
  id: "modify.detach",
  title: "Detach",
  aliases: ["detach"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("detach.prompt.select"),
      useExisting: true,
    });
    if (sel.kind !== "selection" || !sel.ids.length) return;

    const before = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is NonNullable<typeof e> => e !== undefined);

    const generated = before.filter(isGenerated);
    if (!generated.length) {
      // Not an error: a drafter who selects a whole drawing and runs DETACH has done
      // nothing wrong, and §17.4 gives no reason to scold them for it.
      ctx.echo(t("detach.echo.nothingGenerated"));
      return;
    }

    // ⚠ **This is the one command that cannot use `ctx.modify`**, because §17.4's
    // backstop there refuses exactly what this exists to do. It pushes the same
    // `ModifyEntitiesCommand` the session would — which is what keeps DETACH a single
    // undo step, and undo is not optional here: a detach that could not be taken back
    // would make an accidental one permanent, and §17.4 offers detaching as the safe
    // way out rather than a commitment.
    //
    // Going straight to `history` is an established pattern rather than a hole — the
    // dimension, layer, text and DXF commands all do it where they build their own
    // engine command.
    const after = generated.map(detach);
    ctx.history.execute(new ModifyEntitiesCommand(ctx.drawing, generated, after, "Detach"));
    ctx.echo(tPlural("detach.echo.detached", generated.length));
  },
};
