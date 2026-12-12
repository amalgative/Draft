import type { Entity } from "../../engine/scene/entity";
import { onOffPrompt } from "../format";
import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../types";

/**
 * TEXTMASK — §8.2's background mask.
 *
 * "MText and dimension text may draw a solid fill behind themselves, matching
 * the viewport background, so geometry passing behind stays readable."
 *
 * **It takes TEXT and DIMENSIONS**, which is that sentence's two halves. Nothing
 * else is offered one: the mask exists so glyphs stay legible over geometry, and
 * every other entity IS the geometry.
 *
 * §8.2's own note said this "lands with the Properties palette that can switch
 * it on". The palette landed; the mask did not go with it, and the note stayed
 * accurate about the blocker long after the blocker was gone. The COMMAND is
 * what §11.1 actually requires — "every executable action has a unique string
 * id" — and it is the half that anything driving Draft can reach.
 */
const MASKABLE = new Set<Entity["type"]>(["text", "dimension"]);

/** Does this entity draw glyphs that could be masked? */
export const isMaskable = (e: Entity): boolean => MASKABLE.has(e.type);

/** How many of these already have the mask on — for the prompt to open with. */
export const maskedCount = (entities: readonly Entity[]): number =>
  entities.filter((e) => (e as { background?: boolean }).background === true).length;

export const textMaskCommand: CommandDef = {
  id: "annotate.textmask",
  title: "Background Mask",
  // The classic names as well as the plain one, per §0.1's rule that sysvar
  // spellings are accepted: other CAD programs split this across TEXTMASK for text and
  // DIMTFILL for dimensions, and a drafter reaching for either means this.
  aliases: ["textmask", "backgroundmask", "dimtfill"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("textmask.prompt.select"),
      useExisting: true,
    });
    if (sel.kind === "cancelled") return;

    const targets = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined && isMaskable(e));

    if (!targets.length) {
      // Named rather than silent: selecting a wall and running TEXTMASK is an
      // ordinary mistake, and "nothing happened" teaches that it is broken.
      ctx.echo(t("textmask.refuse.notMaskable"), "error");
      return;
    }

    // ⚠⚠ **Driving found BOTH halves of this wrong in English**: the prompt said
    // "1 object … mask THEM" and the report said "1 object now DRAW". The
    // subject is the objects, so every verb and pronoun after it agrees with the
    // count — which no `${many ? "s" : ""}` can express in a language that also
    // inflects the verb. `tPlural` owns all of it now, and the SUBJECT is a
    // whole keyed sentence rather than a noun phrase glued to a suffix.
    const count = targets.length;
    const many = count !== 1;

    const on = maskedCount(targets);
    const res = await ctx.getValue({
      prompt: onOffPrompt(
        // ⚠ TWO keys, not one with an optional tail: rule 3. The count IS the
        // state, and with a mixed selection there is no single "is" — saying how
        // many are already masked is the only honest opening.
        on && on < count
          ? tPlural("textmask.prompt.subjectSome", count, { masked: on })
          : tPlural("textmask.prompt.subject", count),
        on === count,
        many ? t("textmask.action.maskThem") : t("textmask.action.maskIt"),
        t("textmask.action.clear"),
      ),
      keywords: ["ON", "OFf"],
      defaultValue: on === targets.length ? 0 : 1,
    });
    if (res.kind === "cancelled") return;
    const next = res.kind === "keyword" ? res.keyword === "ON" : res.value !== 0;

    const after = targets.map((e) =>
      // Removed rather than set to false, so a drawing that has masked and
      // unmasked reads identically to one that never masked — the rule the
      // field's own note gives.
      next
        ? ({ ...e, background: true } as Entity)
        : (({ ...e, background: undefined } as unknown) as Entity),
    );
    ctx.modify(targets, after, next ? "Background mask on" : "Background mask off");
    ctx.echo(
      next
        ? tPlural("textmask.echo.on", count)
        : tPlural("textmask.echo.off", count),
    );
  },
};
