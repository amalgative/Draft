import { t } from "../../i18n/t";
import { entityTypeName } from "../../i18n/entityTypeName";
import type { CommandContext, CommandDef } from "../types";
import type { ArrayEntity } from "../../engine/scene/entity";
import { arrayPlacements, refusedPlacements, type ArrayParams } from "../../engine/scene/arrayEntity";
import { pathOf } from "../../engine/scene/sweep";

/**
 * ARRAYEDIT — changing an array's parameters (spec.md §6.10).
 *
 * "**Editing a parameter (e.g. row count 4 → 10) regenerates immediately.**"
 * That sentence had no way to be true: the array entity derives its items from
 * its parameters and regenerates through §3.10 whenever anything it depends on
 * changes, but a drafter could not reach the parameters at all. The same hole
 * SOURCE filled for consumed geometry, in the same shape — the mechanism was
 * built and unreachable.
 *
 * **A command rather than the Properties palette**, which §14 specifies and
 * ~~which does not exist~~ — ⚠ **stale, 2026-08-13: the palette landed**
 * (`PropertiesPanel.tsx`, `modify.properties`), and `hatchEditCommand.ts` says so
 * in its own header. **The DECISION is unchanged and the reason has moved**: this
 * is not a placeholder for a palette, it is the half that has to exist either
 * way — other CAD programs ship both — and a palette editing these fields would
 * go through this same `ctx.modify` path rather than around it.
 * ⚠ **What is genuinely NOT built is the array's row in that palette.** Somebody
 * reading the old sentence would have gone looking for a palette; the work, if
 * anyone wants it, is a section in one that is already there.
 *
 * Everything here goes through `ctx.modify`, so a parameter change is one
 * undoable step and the recompute pass regenerates the items inside it.
 */

/** Ask for one number, keeping the current value as the default. */
async function ask(
  ctx: CommandContext,
  prompt: string,
  current: number,
  whole = false,
): Promise<number | null> {
  const res = await ctx.getValue({
    prompt: t("arrayedit.prompt.default", {
      prompt,
      current: Math.round(current * 1000) / 1000,
    }),
    defaultValue: current,
    validate: whole
      ? (v) => (Number.isInteger(v) && v >= 1 ? null : t("array.validate.wholeAtLeastOne"))
      : undefined,
  });
  return res.kind === "value" ? res.value : null;
}

/** Ask a yes/no, keeping the current answer as the default. */
async function askYesNo(ctx: CommandContext, prompt: string, current: boolean): Promise<boolean | null> {
  const res = await ctx.getString({
    // ⚠ "Yes"/"No" are TYPED and stay canonical; the question in front of them
    // is read, and arrives already resolved.
    // ⚠ They are a `keywords:` array now rather than a bracket list written into
    // the sentence — the session renders the brackets, and a list inside the
    // string was invisible to `promptKeywords.ts`.
    prompt: t("arrayedit.prompt.yesNo", { prompt, current: current ? "Yes" : "No" }),
    keywords: ["Yes", "No"],
    defaultValue: current ? "Yes" : "No",
    validate: (v) => (/^(y|yes|n|no)?$/i.test(v.trim()) ? null : t("confirm.validate.yesOrNo")),
  });
  // ⚠ `null` means CANCELLED here and the caller acts on it, so the keyword and
  // string shapes must both fall on the answered side of this.
  return res.kind === "cancelled" ? null : /^y/i.test((res.kind === "keyword" ? res.keyword : res.value).trim());
}

/** What can be changed, per type — the keywords and what they do. */
async function edited(
  ctx: CommandContext,
  params: ArrayParams,
  keyword: string,
): Promise<ArrayParams | null> {
  if (params.kind === "rectangular") {
    switch (keyword) {
      case "Columns": {
        const v = await ask(ctx, t("arrayedit.prompt.columns"), params.columns, true);
        return v === null ? null : { ...params, columns: v };
      }
      case "Rows": {
        const v = await ask(ctx, t("arrayedit.prompt.rows"), params.rows, true);
        return v === null ? null : { ...params, rows: v };
      }
      case "Spacing": {
        const c = await ask(ctx, t("array.prompt.colDistance"), params.columnSpacing);
        if (c === null) return null;
        const r = await ask(ctx, t("array.prompt.rowDistance"), params.rowSpacing);
        return r === null ? null : { ...params, columnSpacing: c, rowSpacing: r };
      }
      case "Angle": {
        const a = await ctx.getAngle({
          prompt: t("arrayedit.prompt.gridAngle"),
          measures: "direction",
          basePoint: { x: 0, y: 0 },
          defaultValue: params.angle,
        });
        return a.kind === "angle" ? { ...params, angle: a.radians } : null;
      }
    }
  }
  if (params.kind === "polar") {
    switch (keyword) {
      case "Items": {
        const v = await ask(ctx, t("arrayedit.prompt.items"), params.count, true);
        return v === null ? null : { ...params, count: v };
      }
      case "Fill": {
        const a = await ctx.getAngle({
          prompt: t("arrayedit.prompt.fillAngle"),
          measures: "turn",
          basePoint: params.centre,
          defaultValue: params.fill,
        });
        return a.kind === "angle" ? { ...params, fill: a.radians } : null;
      }
      case "Center": {
        // ⚠ `prompt.arrayCenter` already existed and ARRAY already used it; this
        // was a second inline copy of the same sentence.
        const p = await ctx.getPoint({ prompt: t("prompt.arrayCenter") });
        return p.kind === "point" ? { ...params, centre: p.point } : null;
      }
      case "Rotate": {
        const v = await askYesNo(ctx, t("arrayedit.prompt.rotateItems"), params.rotateItems);
        return v === null ? null : { ...params, rotateItems: v };
      }
    }
  }
  if (params.kind === "path") {
    switch (keyword) {
      case "Items": {
        // Whichever rule the array uses — asking for a count on a measured array
        // would mean changing the rule underneath the drafter, which is what the
        // Method option is for.
        if (params.rule.kind === "divide") {
          const v = await ask(ctx, t("arrayedit.prompt.items"), params.rule.count, true);
          return v === null ? null : { ...params, rule: { kind: "divide", count: v } };
        }
        const v = await ask(ctx, t("array.prompt.itemDistance"), params.rule.spacing);
        if (v === null) return null;
        if (!(v > 0)) {
          ctx.echo(t("arrayedit.refuse.spacingPositive"), "error");
          return null;
        }
        return { ...params, rule: { kind: "measure", spacing: v } };
      }
      case "Method": {
        const res = await ctx.getString({
          prompt: t("arrayedit.prompt.method", {
            current: params.rule.kind === "divide" ? "Divide" : "Measure",
          }),
          keywords: ["Divide", "Measure"],
          defaultValue: params.rule.kind === "divide" ? "Divide" : "Measure",
          validate: (v) => (/^(d|divide|m|measure)?$/i.test(v.trim()) ? null : t("array.validate.divideOrMeasure")),
        });
        if (res.kind === "cancelled") return null;
        const measure = /^m/i.test((res.kind === "keyword" ? res.keyword : res.value).trim());
        if (measure === (params.rule.kind === "measure")) return params;
        // Switching rules needs the OTHER rule's number, which the array does not
        // carry — so it is asked for rather than guessed at from the current one.
        const v = await ctx.getValue({
          prompt: measure ? t("array.prompt.itemDistance") : t("arrayedit.prompt.items"),
          validate: measure
            ? (n) => (n > 0 ? null : t("array.validate.distancePositive"))
            : (n) => (Number.isInteger(n) && n >= 1 ? null : t("array.validate.wholeAtLeastOne")),
        });
        if (v.kind !== "value") return null;
        return {
          ...params,
          rule: measure ? { kind: "measure", spacing: v.value } : { kind: "divide", count: v.value },
        };
      }
      case "Align": {
        const v = await askYesNo(ctx, t("arrayedit.prompt.alignItems"), params.align);
        return v === null ? null : { ...params, align: v };
      }
    }
  }
  return null;
}

/** The options a given array offers. */
const optionsFor = (params: ArrayParams): string[] =>
  params.kind === "rectangular"
    ? ["Columns", "Rows", "Spacing", "Angle"]
    : params.kind === "polar"
      ? ["Items", "Fill", "Center", "Rotate"]
      : ["Items", "Method", "Align"];

export const arrayEditCommand: CommandDef = {
  id: "modify.arrayedit",
  title: "Array Edit",
  aliases: ["arrayedit", "are"],

  async run(ctx) {
    const pick = await ctx.getPoint({ prompt: t("arrayedit.prompt.select") });
    if (pick.kind !== "point") return;
    const found = ctx.drawing.pick(pick.point, 0.5);
    if (!found) {
      ctx.echo(t("echo.nothingThere"), "error");
      return;
    }
    if (found.type !== "array") {
      // ⚠ The type was the SUBJECT — "That is a {type}, not an array" — and is a
      // PARENTHETICAL now, per the 2026-08-21 ruling.
      ctx.echo(t("arrayedit.refuse.notAnArray", { type: entityTypeName(found.type) }), "error");
      return;
    }

    const array = found as ArrayEntity;
    let params = array.params;
    let changed = false;

    // Looped, so several parameters change in ONE undoable step: a drafter
    // adjusting a grid usually adjusts more than one number, and an undo per
    // field would make backing out of the whole edit a fiddle.
    for (;;) {
      const res = await ctx.getPoint({
        // ⚠ The list is NOT written here; the session appends it from
        // `keywords`. This read `[Columns/Rows/Spacing/Angle] … [Columns/Rows/
        // Spacing/Angle]` from the day ARRAYEDIT landed — the same trap the
        // drafting toggles shipped, found the same way, by looking.
        prompt: t("arrayedit.prompt.option"),
        keywords: optionsFor(params),
      });
      if (res.kind !== "keyword") break;
      const next = await edited(ctx, params, res.keyword);
      if (!next) continue;
      params = next;
      changed = true;
    }
    if (!changed) return;

    // Checked BEFORE committing, so a parameter that makes no array leaves the
    // one on screen exactly as it was — §6.10's regeneration is immediate, and an
    // immediate regeneration into nothing is not an improvement.
    const path =
      params.kind === "path"
        ? (() => {
            const route = pathOf(ctx.drawing.get(params.pathId));
            return route ? { stations: route.points, closed: route.closed } : null;
          })()
        : null;
    const made = arrayPlacements(params, array.at, path);
    if (refusedPlacements(made)) {
      ctx.echo(t("arrayedit.refuse.nothingChanged", { why: made.refused }), "error");
      return;
    }

    ctx.modify([array], [{ ...array, params, placements: made }], "Edit array");
    ctx.echo(t("arrayedit.echo.items", { count: made.length }));
  },
};
