import { t, tPlural } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import type { Entity, EntityType } from "../../engine/scene/entity";
import {
  describeFilter,
  filtersFor,
  selectBy,
  type Filter,
} from "../../engine/scene/filter";

/**
 * SELECT SIMILAR and QSELECT (spec.md §14 gap 7).
 *
 * Both answer "which objects are like this one", and both do it through
 * `filter.ts` so they cannot come to different conclusions — the reason
 * `profile.ts` sits outside EXTRUDE.
 *
 * **They pair with the Properties palette** (§14 gap 8, built alongside): select
 * by criteria, then change what they have in common in one edit. Either half is
 * useful and the two together are the workflow a drafter reaches for when a
 * consultant's drawing arrives with everything on one layer.
 *
 * Both leave their result SELECTED rather than handing it to a command. A
 * selection is a noun (§4.1), and the next verb is the drafter's to choose.
 */

/** Everything the drafter could actually act on. */
const reachable = (ctx: CommandContext): Entity[] =>
  [...ctx.drawing.all()].filter((e) => ctx.drawing.selectable(e) && ctx.drawing.visible(e));

export const selectSimilarCommand: CommandDef = {
  id: "modify.selectsimilar",
  title: "Select Similar",
  aliases: ["selectsimilar", "si"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("qselect.prompt.select"),
      useExisting: true,
    });
    if (sel.kind !== "selection" || !sel.ids.length) return;

    const seeds = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined && ctx.drawing.selectable(e));
    if (!seeds.length) {
      ctx.echo(t("echo.nothingSelectable"), "error");
      return;
    }

    // One filter per distinct type-and-layer, so a door and a window as seeds
    // find doors and windows rather than everything on either layer.
    const filters = filtersFor(seeds);
    const found = selectBy(reachable(ctx), filters);
    ctx.drawing.setSelection(found.map((e) => e.id));
    ctx.echo(
      tPlural("selectsimilar.echo.selected", found.length, {
        filters: filters.map(describeFilter).join("; "),
      }),
    );
  },
};

/** The properties QSELECT can filter on, and how each is asked for. */
const PROPERTIES = ["Type", "Layer", "Color", "Linetype"] as const;

export const quickSelectCommand: CommandDef = {
  id: "modify.qselect",
  title: "Quick Select",
  aliases: ["qselect", "qse"],

  async run(ctx) {
    const filter: Filter = {};
    let named = 0;

    // Looped, so several properties can be combined: "every red line on WALLS"
    // is one selection and three answers, and asking them one command at a time
    // would make the drafter intersect the results by hand.
    for (;;) {
      const chosen = await ctx.getPoint({
        prompt: named ? t("qselect.prompt.another") : t("qselect.prompt.which"),
        keywords: [...PROPERTIES],
      });
      if (chosen.kind !== "keyword") break;

      if (chosen.keyword === "Type") {
        // Offered as the types actually PRESENT, not every type Draft has: a
        // list containing "viewport" in a drawing with none is a list of
        // guesses to scroll past.
        const present = [...new Set(reachable(ctx).map((e) => e.type))].sort();
        if (!present.length) break;
        const answer = await ctx.getString({
          prompt: t("qselect.prompt.type", { types: present.join("/") }),
          validate: (v) =>
            present.some((x) => x.toLowerCase() === v.trim().toLowerCase())
              ? null
              : t("qselect.validate.oneOf", { values: present.join(", ") }),
        });
        if (answer.kind !== "string") continue;
        filter.type = present.find(
          (x) => x.toLowerCase() === answer.value.trim().toLowerCase(),
        ) as EntityType;
        named++;
        continue;
      }

      if (chosen.keyword === "Layer") {
        const layers = ctx.drawing.layers();
        const answer = await ctx.getString({
          prompt: t("qselect.prompt.layer", { layers: layers.map((l) => l.name).join("/") }),
          defaultValue: ctx.drawing.activeLayer,
          validate: (v) =>
            layers.some((l) => l.name.toLowerCase() === v.trim().toLowerCase())
              ? null
              : t("qselect.validate.noLayer"),
        });
        if (answer.kind !== "string") continue;
        filter.layerId = layers.find(
          (l) => l.name.toLowerCase() === answer.value.trim().toLowerCase(),
        )?.id;
        named++;
        continue;
      }

      const which = chosen.keyword === "Color" ? "color" : "linetype";
      const answer = await ctx.getString({
        prompt:
          which === "color" ? t("qselect.prompt.colorValue") : t("qselect.prompt.linetypeValue"),
        defaultValue: "ByLayer",
      });
      if (answer.kind !== "string") continue;
      if (which === "color") filter.color = answer.value.trim();
      else filter.linetype = answer.value.trim();
      named++;
    }

    if (!named) {
      // An empty filter matches everything, which is ALL and not a quick select.
      // Saying so beats selecting the whole drawing for someone who pressed
      // Enter to get out.
      ctx.echo(t("qselect.refuse.noProperty"), "error");
      return;
    }

    const found = selectBy(reachable(ctx), [filter]);
    ctx.drawing.setSelection(found.map((e) => e.id));
    ctx.echo(
      tPlural("qselect.echo.selected", found.length, { filter: describeFilter(filter) }),
    );
  },
};
