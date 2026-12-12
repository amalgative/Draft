import {
  canBeAnnotative,
  isAnnotative,
  scalesOf,
  supportsScale,
  withoutScale,
  withScale,
} from "../../engine/scene/annotative";
import { displayHandle, type Entity } from "../../engine/scene/entity";
import { formatScale, parseScale } from "../../engine/scene/layout";
import type { CommandContext, CommandDef } from "../types";
import { t, tPlural } from "../../i18n/t";
import { entityTypeName } from "../../i18n/entityTypeName";

/**
 * CANNOSCALE and ANNOTATIVE (spec.md §8.8).
 *
 * Two commands because the feature has two halves that change independently: the
 * scale everything annotative is currently seen at, and which objects are
 * annotative at all. Neither is reachable any other way, and a flag nothing can
 * set is the "mechanism built and unreachable" mistake this project has recorded
 * twice.
 */

export const annoScaleCommand: CommandDef = {
  id: "annotate.cannoscale",
  title: "Annotation Scale",
  aliases: ["cannoscale", "annoscale"],

  async run(ctx) {
    const current = ctx.drawing.annotationScale;
    const res = await ctx.getString({
      prompt: t("anno.prompt.scale", { current: formatScale(current) }),
      defaultValue: formatScale(current),
      // Parsed rather than guessed, and the same parser §9's viewports use: a
      // drafter types whichever notation their office uses, and a mis-read scale
      // is annotation that is the wrong size everywhere at once.
      validate: (v) =>
        parseScale(v) === null ? t("anno.validate.scale") : null,
    });
    if (res.kind !== "string") return;
    const scale = parseScale(res.value);
    if (scale === null) return;

    for (const line of applyAnnotationScale(ctx.drawing, scale, (b, a, label) =>
      ctx.modify(b, a, label),
    )) {
      ctx.echo(line);
    }
  },
};

/**
 * Set §8.8's annotation scale and do everything that follows from it.
 *
 * ⚠ **Extracted so the PROPERTIES BAR's dropdown is a view of this command rather
 * than a second implementation of it** (§11.4's rule). Setting the scale is one
 * line; what a control that only did that line would silently skip is
 * ANNOAUTOSCALE — a real, undoable edit to the drawing — and the drafter would
 * find out weeks later, from a viewport that had quietly stopped showing a label.
 *
 * ⚠ **The COMMIT is a callback**, because the two callers put an edit on §4.5's
 * stack by different routes: a command has `ctx.modify`, and a chrome control has
 * `history.execute`. What must not differ is WHICH entities change and what the
 * step is called, and that is what lives here. Same seam `plotSheet` uses for its
 * two renderers.
 *
 * Returns the lines to tell the drafter, rather than echoing: one caller has a
 * command line and the other has to reach it through the bus.
 */
export function applyAnnotationScale(
  drawing: CommandContext["drawing"],
  scale: number,
  commit: (before: Entity[], after: Entity[], label: string) => void,
): string[] {
  drawing.annotationScale = scale;
  // ⚠ EVERY space: the setter re-sizes annotative objects in all of them
  // (`reindexAnnotative`), and `all()` counted only the tab on screen.
  const annotative = drawing.everyEntity().filter(isAnnotative).length;
  // ⚠ TWO keys and a `tPlural`: `object(s)` is the parenthesised-`s` dodge that
  // does not survive translation, and rule 3 wants the optional half keyed
  // rather than punctuation living in a value.
  const lines = [
    annotative
      ? tPlural("anno.echo.scaleSetResized", annotative, { scale: formatScale(scale) })
      : t("anno.echo.scaleOnly", { scale: formatScale(scale) }),
  ];

  // ANNOAUTOSCALE (§8.8): "when on, changing the viewport scale automatically
  // adds the new scale to selected annotative objects". Done HERE rather than
  // in the setter for `annotationScale`, and that is the decision worth
  // recording: this is a MUTATION of the drawing, so it has to be undoable,
  // and only a command can put something on §4.5's stack. A property setter
  // that quietly edited entities would be an edit with no undo step.
  if (!drawing.annoAutoScale) return lines;
  const picked = [...drawing.selected]
    .map((id) => drawing.get(id))
    .filter((e): e is Entity => e !== undefined && isAnnotative(e));
  // Only the ones that would actually change, so a no-op leaves the undo stack
  // alone — pressing Enter through CANNOSCALE twice must not cost two undos.
  const changed = picked.filter((e) => !supportsScale(e, scale));
  if (!changed.length) return lines;
  commit(changed, changed.map((e) => withScale(e, scale)), "Annotative scale added");
  lines.push(
    tPlural("anno.echo.autoScaleAdded", changed.length, {
      command: "ANNOAUTOSCALE",
      scale: formatScale(scale),
    }),
  );
  return lines;
}

/**
 * Make the selection annotative, or stop it being so.
 *
 * A TOGGLE over the selection rather than a per-object prompt, because it is
 * almost always applied to a batch — every label on a sheet at once — and
 * because the properties palette (§14 gap 8) is where one object at a time
 * belongs.
 */
export const annotativeCommand: CommandDef = {
  id: "annotate.annotative",
  title: "Annotative",
  aliases: ["annotative", "annoobject"],

  async run(ctx) {
    const selection = await ctx.getSelection({ prompt: t("anno.prompt.selectToMake") });
    if (selection.kind !== "selection" || !selection.ids.length) return;
    const picked = selection.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is NonNullable<typeof e> => e !== undefined);

    const eligible = picked.filter(canBeAnnotative);
    if (!eligible.length) {
      ctx.echo(t("anno.refuse.notEligible"), "error");
      return;
    }

    const res = await ctx.getValue({ prompt: t("anno.prompt.annotative"), keywords: ["Yes", "No"] });
    if (res.kind !== "keyword") return;
    const on = res.keyword === "Yes";

    const changed = eligible.filter((e) => isAnnotative(e) !== on);
    if (!changed.length) {
      // ⚠ TWO keys: the state is the PREDICATE, and a language where it agrees
      // cannot fill one sentence with both (rule 1).
      ctx.echo(on ? t("anno.echo.alreadyOn") : t("anno.echo.alreadyOff"));
      return;
    }
    ctx.modify(
      changed,
      // ON stamps the CURRENT scale as the entity's list (§8.8's supported
      // scales). Without that the list would only ever be ABSENT — which means
      // "every scale" — and ANNOALLVISIBLE, ANNOAUTOSCALE and the selection
      // ghosts would all be vacuous on everything this command ever made.
      //
      // OFF is written SPARSELY: it removes both fields rather than storing
      // `false`, so a drawing that never used the feature is byte-identical to
      // one that used it and changed its mind.
      changed.map((e) =>
        on
          ? { ...e, annotative: true, scales: [ctx.drawing.annotationScale] }
          : stripAnnotative(e),
      ),
      on ? "Annotative" : "Not annotative",
    );

    const skipped = picked.length - eligible.length;
    const said = [
      on
        ? tPlural("anno.echo.nowAnnotative", changed.length)
        : tPlural("anno.echo.noLongerAnnotative", changed.length),
      ...(skipped ? [tPlural("anno.echo.couldNotBe", skipped)] : []),
    ];
    ctx.echo(said.join(" "));
  },
};

const stripAnnotative = <T extends { annotative?: boolean; scales?: number[] }>(e: T): T => {
  const next = { ...e };
  delete next.annotative;
  // The LIST goes with the flag. Leaving it behind would put a field on a
  // non-annotative entity that nothing reads and that would silently come back
  // into force if the flag were ever set again — an entity remembering a
  // decision the drafter reversed.
  delete next.scales;
  return next;
};

/**
 * OBJECTSCALE — the supported-scale list itself (spec.md §8.8).
 *
 * §8.8 names the list and not a command for it, so this is a decided addition
 * rather than a specified one, and the conventional name is kept because the
 * concept is the conventional one. Without it the list is write-once: ANNOTATIVE
 * stamps the current scale and nothing could ever add a second, which is the
 * "mechanism built and unreachable" mistake this project has now recorded three times.
 */
export const objectScaleCommand: CommandDef = {
  id: "annotate.objectscale",
  title: "Object Scale",
  aliases: ["objectscale", "objscale"],

  async run(ctx) {
    const selection = await ctx.getSelection({ prompt: t("anno.prompt.selectAnnotative") });
    if (selection.kind !== "selection" || !selection.ids.length) return;
    const picked = selection.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined && isAnnotative(e));
    if (!picked.length) {
      ctx.echo(t("anno.refuse.noneAnnotative", { command: "ANNOTATIVE" }), "error");
      return;
    }

    const what = await ctx.getValue({
      prompt: t("anno.prompt.objectScale", { current: "List" }),
      keywords: ["Add", "Delete", "List"],
      defaultValue: 0,
    });
    const verb = what.kind === "keyword" ? what.keyword : what.kind === "value" ? "List" : null;
    if (!verb) return;
    if (verb === "List") return report(ctx, picked);

    const res = await ctx.getString({
      prompt: t("anno.prompt.whichScale", { current: formatScale(ctx.drawing.annotationScale) }),
      defaultValue: formatScale(ctx.drawing.annotationScale),
      validate: (v) =>
        parseScale(v) === null ? t("anno.validate.scale") : null,
    });
    if (res.kind !== "string") return;
    const scale = parseScale(res.value);
    if (scale === null) return;

    const map = verb === "Add" ? withScale : withoutScale;
    const next = picked.map((e) => map(e, scale));
    const changed = picked.filter((e, i) => next[i] !== e);
    if (!changed.length) {
      // Three different nothing-happened cases, and a drafter can act on each,
      // so they are not one message. The last is the one that would otherwise
      // look like a bug: OBJECTSCALE Add on an entity from a drawing written
      // before the list existed does nothing, because it already supports
      // everything and adding one scale would NARROW it.
      const noList = picked.some((e) => scalesOf(e) === null);
      ctx.echo(
        noList
          ? t("anno.refuse.noScaleList", { command: "ANNOTATIVE" })
          : verb === "Add"
            ? t("anno.echo.allAlreadySupport", { scale: formatScale(scale) })
            : t("anno.echo.noneSupports", { scale: formatScale(scale) }),
      );
      return;
    }

    ctx.modify(
      changed,
      changed.map((e) => map(e, scale)),
      verb === "Add" ? "Add object scale" : "Remove object scale",
    );
    // ⚠ *added to* / *removed from* is a VERB PHRASE in a hole — the shape
    // `VPLAYER` had. Two whole sentences instead.
    ctx.echo(
      verb === "Add"
        ? tPlural("anno.echo.scaleAdded", changed.length, { scale: formatScale(scale) })
        : tPlural("anno.echo.scaleRemoved", changed.length, { scale: formatScale(scale) }),
    );
  },
};

function report(ctx: CommandContext, picked: readonly Entity[]): void {
  for (const e of picked) {
    const list = scalesOf(e);
    // ⚠ `entityTypeName`, not `e.type` — the entity-type-noun class met in a
    // FOURTH directory. The noun opens the line and takes no article, so no
    // reword is needed here; it just has to be the drafter's word for it.
    ctx.echo(
      list === null
        ? t("anno.echo.everyScale", {
            type: entityTypeName(e.type),
            handle: displayHandle(e.id, ctx.drawing.author),
          })
        : t("anno.echo.scaleList", {
            type: entityTypeName(e.type),
            handle: displayHandle(e.id, ctx.drawing.author),
            scales: list.map(formatScale).join(", "),
          }),
    );
  }
}

/**
 * ANNOALLVISIBLE (spec.md §8.8) — show annotative objects at scales they do not
 * support.
 *
 * A command because the setting would otherwise be unreachable, which is the
 * same argument `VIEWTRANS` records: a setting with nowhere to set it is a
 * mechanism built and hidden.
 */
export const annoAllVisibleCommand: CommandDef = {
  id: "annotate.annoallvisible",
  title: "Annotative Visibility",
  aliases: ["annoallvisible"],

  async run(ctx) {
    const res = await ctx.getValue({
      // ⚠ `Yes`/`No` are typed KEYWORDS, so the default shown stays canonical
      // and retypeable (§8.1). ⚠ French puts a space before `?` — that mark is
      // inside the catalogue string, never in the code that assembles it.
      prompt: t("anno.prompt.allVisible", {
        current: ctx.drawing.annoAllVisible ? "Yes" : "No",
      }),
      keywords: ["Yes", "No"],
      defaultValue: 0,
    });
    const on =
      res.kind === "keyword"
        ? res.keyword === "Yes"
        : res.kind === "value"
          ? ctx.drawing.annoAllVisible
          : null;
    if (on === null) return;
    ctx.drawing.annoAllVisible = on;
    ctx.echo(
      on
        ? t("anno.echo.allVisibleOn", { command: "ANNOALLVISIBLE" })
        : t("anno.echo.allVisibleOff", { command: "ANNOALLVISIBLE" }),
    );
  },
};

/** ANNOAUTOSCALE (spec.md §8.8) — add the new scale on a scale change. */
export const annoAutoScaleCommand: CommandDef = {
  id: "annotate.annoautoscale",
  title: "Annotative Auto Scale",
  aliases: ["annoautoscale"],

  async run(ctx) {
    const res = await ctx.getValue({
      prompt: t("anno.prompt.autoScale", {
        current: ctx.drawing.annoAutoScale ? "Yes" : "No",
      }),
      keywords: ["Yes", "No"],
      defaultValue: 0,
    });
    const on =
      res.kind === "keyword"
        ? res.keyword === "Yes"
        : res.kind === "value"
          ? ctx.drawing.annoAutoScale
          : null;
    if (on === null) return;
    ctx.drawing.annoAutoScale = on;
    ctx.echo(
      on
        ? t("anno.echo.autoScaleOn", { command: "ANNOAUTOSCALE", cannoscale: "CANNOSCALE" })
        : t("anno.echo.autoScaleOff", { command: "ANNOAUTOSCALE" }),
    );
  },
};

/** Exposed for the status bar and for `?`-style reporting. */
export const describeAnnotationScale = (ctx: CommandContext): string =>
  formatScale(ctx.drawing.annotationScale);
