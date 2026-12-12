import { t, tPlural } from "../../i18n/t";
import type { Entity } from "../../engine/scene/entity";
import {
  EMPTY_FILTER,
  describeFilter,
  filterIsEmpty,
  passesFilter,
  presentValues,
  pruneFilter,
  type SelectionFilter,
} from "../../engine/scene/selectionFilter";
import type { CommandContext, CommandDef } from "../types";

/**
 * FILTER — §3.3's adjustable selection criteria.
 *
 * §11.4's panel inventory promised a Selection filter as "§3.3's exclusions,
 * made visible and adjustable" for as long as it has existed, and §3.3's
 * exclusions are RULES with nothing adjustable in them. That mismatch was one of
 * the three decisions this project reserved; the answer was to make the promise
 * keepable rather than to strike it, and §3.3 now specifies the criteria.
 *
 * **A loop, like OSNAPS**, because a drafter opening it is usually setting two
 * or three things — and unlike ARRAYEDIT it commits each immediately, since a
 * filter is a MODE rather than an edit: there is no undo step to batch, and a
 * drafter wants to see the count change as they narrow it.
 *
 * **Only values PRESENT are offered** (§3.3). The judgement is `presentValues`,
 * shared with nothing yet but written where QSELECT can reach it — the two must
 * not disagree about what a drawing contains.
 */
const OPTIONS = ["Type", "Layer", "Color", "Off", "?"];

/** Everything a selection could reach, which is what the filter narrows. */
const reachable = (ctx: CommandContext): Entity[] =>
  [...ctx.drawing.all()].filter((e) => ctx.drawing.selectable(e) && ctx.drawing.visible(e));

/** How many of them the filter admits — the number that makes it visible. */
function report(ctx: CommandContext, f: SelectionFilter): void {
  const all = reachable(ctx);
  if (filterIsEmpty(f)) {
    ctx.echo(tPlural("filter.echo.offCount", all.length));
    return;
  }
  const admitted = all.filter((e) => passesFilter(e, f)).length;
  ctx.echo(
    tPlural("filter.echo.state", all.length, { describe: describeFilter(f), admitted }),
  );
}

/**
 * Ask which values of one criterion to admit.
 *
 * Enter with nothing typed CLEARS that criterion, which is the only way back to
 * "any" and is the same shape as `.` in the plot style editor: a criterion that
 * could be set and never unset would strand a drafter behind their own filter.
 */
async function chooseValues(
  ctx: CommandContext,
  label: string,
  present: readonly string[],
  current: readonly string[],
): Promise<readonly string[] | null> {
  if (!present.length) {
    ctx.echo(t("filter.echo.nothing", { label }), "error");
    return null;
  }
  ctx.echo(t("filter.echo.present", { label, values: present.join(", ") }));
  const res = await ctx.getString({
    prompt: current.length
      ? t("filter.prompt.valuesWithDefault", { label, default: current.join(",") })
      : t("filter.prompt.values", { label }),
    // ⚠ `defaultValue: ""` is what makes "Enter alone" possible at all. Without
    // a default, an empty submit falls through to CANCEL, so the one gesture the
    // prompt advertises would have silently done nothing — the same trap as a
    // prompt promising "press Enter to close" when Enter cancels.
    defaultValue: "",
    // Deliberately NOT `keywords`: these are DATA (a drawing's layer names), and
    // the session appends its own bracket list. Two bracket groups meaning
    // different things is the defect the prompt/keyword sweep exists to stop.
    validate: (v) => {
      const bad = v
        .split(",")
        .map((x) => x.trim())
        .filter((x) => x.length)
        .filter((x) => !present.some((p) => p.toLowerCase() === x.toLowerCase()));
      return bad.length
        ? t("filter.validate.notPresent", { values: bad.join(", ") })
        : null;
    },
  });
  if (res.kind !== "string") return null;
  const typed = res.value
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x.length);
  // Matched case-insensitively and stored with the drawing's own casing, since
  // the drafter is typing names they read off the echo above.
  return typed.map((x) => present.find((p) => p.toLowerCase() === x.toLowerCase())!);
}

export const filterCommand: CommandDef = {
  id: "modify.filter",
  title: "Selection Filter",
  aliases: ["filter", "fi", "selectionfilter"],

  async run(ctx) {
    // ⚠ PRUNED on entry, and the drop is reported. A filter naming a layer that
    // has since been renamed or purged admits nothing, and "my picks stopped
    // working" is the least diagnosable bug this feature could produce.
    const present = presentValues(reachable(ctx));
    const pruned = pruneFilter(ctx.drawing.selectionFilter, present);
    if (pruned.dropped.length) {
      ctx.echo(
        t("filter.echo.dropped", { values: pruned.dropped.join(", ") }),
        "error",
      );
      ctx.drawing.setSelectionFilter(pruned.filter);
    }

    let filter = pruned.filter;
    report(ctx, filter);

    for (;;) {
      const res = await ctx.getPoint({
        prompt: t("filter.prompt.option"),
        keywords: OPTIONS,
      });
      if (res.kind !== "keyword") break;

      if (res.keyword === "Off") {
        filter = EMPTY_FILTER;
        ctx.drawing.setSelectionFilter(filter);
        report(ctx, filter);
        continue;
      }
      if (res.keyword === "?") {
        report(ctx, filter);
        continue;
      }

      // ⚠⚠ The KEYWORD and the LABEL share a spelling and must not share a
      // string: `res.keyword` is what the drafter TYPED and stays canonical,
      // while `which[0]` is read inside a sentence and is resolved. They
      // diverge the moment French is on, and `as const` would say nothing.
      const which =
        res.keyword === "Type"
          ? ([t("filter.criterion.type"), present.types, filter.types] as const)
          : res.keyword === "Layer"
            ? ([t("filter.criterion.layer"), present.layers, filter.layers] as const)
            : ([t("filter.criterion.color"), present.colors, filter.colors] as const);

      const chosen = await chooseValues(ctx, which[0], which[1], which[2]);
      if (chosen === null) continue;

      filter =
        res.keyword === "Type"
          ? { ...filter, types: chosen }
          : res.keyword === "Layer"
            ? { ...filter, layers: chosen }
            : { ...filter, colors: chosen };
      // Committed as it goes: a filter is a MODE, not an edit, so there is no
      // undo step to batch and the count should move as the drafter narrows it.
      ctx.drawing.setSelectionFilter(filter);
      report(ctx, filter);
    }
  },
};
