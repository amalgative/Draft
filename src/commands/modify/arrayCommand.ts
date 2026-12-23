import { t } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import type { Entity, EntityId } from "../../engine/scene/entity";
import { entityBounds } from "../../engine/scene/entity";
import type { ArrayEntity } from "../../engine/scene/entity";
import { arrayPlacements, refusedPlacements, type ArrayParams } from "../../engine/scene/arrayEntity";
import { pathOf, pathRefusal } from "../../engine/scene/sweep";
import type { Point } from "../../engine/geometry/vec";
import { noteTiltedPlane } from "../planeGuard";
import { bus } from "../../ipc/bus";
import { consumeDialogBypass } from "../dialogBypass";
import { replayInFlight } from "../replayState";
import { angleFromUcs, isTiltedUcs } from "../../engine/scene/ucs";

/**
 * ARRAY — one entity that draws many (spec.md §6.10).
 *
 * "Three types, all **associative** — the array is a live parametric entity, not
 * a one-off copy operation." The sources are CONSUMED, exactly as EXTRUDE
 * consumes a profile, which is what makes §6.10's promised source-edit state true
 * without building one: SOURCE already opens a consumed source and does not need
 * to learn that arrays exist.
 *
 * The three types are asked for as three sets of questions and answered by one
 * entity, because they differ only in where the items go.
 */

/** The sources' shared base point — what the placements are measured from. */
const centreOf = (sources: readonly Entity[]): Point => {
  const all = sources.map((s) => entityBounds(s));
  const minX = Math.min(...all.map((b) => b.minX));
  const maxX = Math.max(...all.map((b) => b.maxX));
  const minY = Math.min(...all.map((b) => b.minY));
  const maxY = Math.max(...all.map((b) => b.maxY));
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
};

/** Rectangular: columns, rows, levels, and the spacing between each. */
async function rectangularParams(ctx: CommandContext): Promise<ArrayParams | null> {
  const cols = await ctx.getValue({
    prompt: t("array.prompt.columns"),
    defaultValue: 4,
    validate: (v) => (Number.isInteger(v) && v >= 1 ? null : t("array.validate.wholeAtLeastOne")),
  });
  if (cols.kind !== "value") return null;
  const rows = await ctx.getValue({
    prompt: t("array.prompt.rows"),
    defaultValue: 3,
    validate: (v) => (Number.isInteger(v) && v >= 1 ? null : t("array.validate.wholeAtLeastOne")),
  });
  if (rows.kind !== "value") return null;
  /**
   * §6.10's third axis.
   *
   * ⚠⚠ **Defaults to ONE, where columns default to 4 and rows to 3.** A drafter
   * running ARRAY wants an array, so those two guess at something; **levels must
   * guess at nothing.** Pressing Enter here has to produce exactly the array this
   * command produced before the axis existed — a default of 2 would add a storey
   * to every array anyone makes, silently, and would look considered.
   */
  const levels = await ctx.getValue({
    prompt: t("array.prompt.levels"),
    defaultValue: 1,
    validate: (v) => (Number.isInteger(v) && v >= 1 ? null : t("array.validate.wholeAtLeastOne")),
  });
  if (levels.kind !== "value") return null;

  // Asked for only when they are USED: a single row has no row spacing to give,
  // and asking for one anyway is a prompt with no answer that matters.
  let columnSpacing = 0;
  if (cols.value > 1) {
    const v = await ctx.getValue({ prompt: t("array.prompt.colDistance") });
    if (v.kind !== "value") return null;
    columnSpacing = v.value;
  }
  let rowSpacing = 0;
  if (rows.value > 1) {
    const v = await ctx.getValue({ prompt: t("array.prompt.rowDistance") });
    if (v.kind !== "value") return null;
    rowSpacing = v.value;
  }
  // ⚠ Same rule as the other two axes: a single level has no spacing to give.
  // ⚠⚠ **`levelDistance` is the PROMPT and `levelSpacing` is the FIELD**, and
  // that divergence is correct rather than an inconsistency to tidy later — a
  // prompt's wording belongs to its siblings on the command line, `colDistance`
  // and `rowDistance`, not to the type it fills in.
  let levelSpacing = 0;
  if (levels.value > 1) {
    const v = await ctx.getValue({ prompt: t("array.prompt.levelDistance") });
    if (v.kind !== "value") return null;
    levelSpacing = v.value;
  }
  return {
    kind: "rectangular",
    columns: cols.value,
    rows: rows.value,
    columnSpacing,
    rowSpacing,
    // ⚠ Along the UCS's own X, as the conventional ARRAY is, on a UCS turned in the
    // plan: an angle of 0 laid the grid along world East there
    // (fix/066-ucs-commands). The grid is a PLAN one (`noteTiltedPlane`), so a
    // TILTED UCS keeps 0 — its in-plane angle is not a bearing in the plan.
    angle: isTiltedUcs(ctx.drawing.ucs.current) ? 0 : angleFromUcs(ctx.drawing.ucs.current, 0),
    // ⚠ Written only when they mean something, so a flat array's params object
    // is byte-for-byte what it was before this axis existed — which is what
    // keeps every older `.amdr` and every existing test unchanged.
    ...(levels.value > 1 ? { levels: levels.value, levelSpacing } : {}),
  };
}

/** Polar: centre, count, angle to fill, and whether items rotate. */
async function polarParams(ctx: CommandContext): Promise<ArrayParams | null> {
  const centre = await ctx.getPoint({ prompt: t("prompt.arrayCenter") });
  if (centre.kind !== "point") return null;
  const count = await ctx.getValue({
    prompt: t("array.prompt.items"),
    defaultValue: 6,
    validate: (v) => (Number.isInteger(v) && v >= 1 ? null : t("array.validate.wholeAtLeastOne")),
  });
  if (count.kind !== "value") return null;
  const fill = await ctx.getAngle({
    prompt: t("array.prompt.fillAngle"),
    measures: "turn",
    basePoint: centre.point,
    defaultValue: Math.PI * 2,
  });
  if (fill.kind !== "angle") return null;
  const rotate = await ctx.getString({
    prompt: t("array.prompt.rotateItems"),
    keywords: ["Yes", "No"],
    defaultValue: "Yes",
    validate: (v) => (/^(y|yes|n|no)?$/i.test(v.trim()) ? null : t("confirm.validate.yesOrNo")),
  });
  if (rotate.kind === "cancelled") return null;
  return {
    kind: "polar",
    centre: centre.point,
    count: count.value,
    fill: fill.radians,
    rotateItems: !/^n/i.test((rotate.kind === "keyword" ? rotate.keyword : rotate.value).trim()),
  };
}

/** Path: the path, Divide or Measure, and whether items align to the tangent. */
async function pathParams(
  ctx: CommandContext,
  sources: readonly Entity[],
): Promise<ArrayParams | null> {
  // Picked by a POINT, as SWEEP's path is: clicking the path is the same gesture
  // either way, and a point prompt also takes a typed coordinate (§3.4).
  const pick = await ctx.getPoint({ prompt: t("array.prompt.pathPoint") });
  if (pick.kind !== "point") return null;
  const found = ctx.drawing.pick(pick.point, 0.5);
  if (!found) {
    ctx.echo(t("array.refuse.noObjectThere"), "error");
    return null;
  }
  const why = pathRefusal(found);
  if (why) {
    ctx.echo(t("array.refuse.notAPath", { why }), "error");
    return null;
  }
  if (sources.some((s) => s.id === found.id)) {
    ctx.echo(t("array.refuse.pathIsSource"), "error");
    return null;
  }
  if (!pathOf(found)) {
    ctx.echo(t("array.refuse.pathTooShort"), "error");
    return null;
  }

  const how = await ctx.getString({
    prompt: t("array.prompt.distribute"),
    keywords: ["Divide", "Measure"],
    defaultValue: "Divide",
    validate: (v) => (/^(d|divide|m|measure)?$/i.test(v.trim()) ? null : t("array.validate.divideOrMeasure")),
  });
  if (how.kind === "cancelled") return null;
  const measure = /^m/i.test((how.kind === "keyword" ? how.keyword : how.value).trim());

  const value = await ctx.getValue({
    // ⚠⚠ The ternary the widened detector found on 2026-08-26 — ARRAY's item
    // count had been English in a French app since the prompt seam was built.
    prompt: measure ? t("array.prompt.itemDistance") : t("array.prompt.itemCount"),
    defaultValue: measure ? undefined : 5,
    validate: measure
      ? (v) => (v > 0 ? null : t("array.validate.distancePositive"))
      : (v) => (Number.isInteger(v) && v >= 1 ? null : t("array.validate.wholeAtLeastOne")),
  });
  if (value.kind !== "value") return null;

  const align = await ctx.getString({
    prompt: t("array.prompt.alignItems"),
    keywords: ["Yes", "No"],
    defaultValue: "Yes",
    validate: (v) => (/^(y|yes|n|no)?$/i.test(v.trim()) ? null : t("confirm.validate.yesOrNo")),
  });
  if (align.kind === "cancelled") return null;

  return {
    kind: "path",
    pathId: found.id,
    rule: measure
      ? { kind: "measure", spacing: value.value }
      : { kind: "divide", count: value.value },
    align: !/^n/i.test((align.kind === "keyword" ? align.keyword : align.value).trim()),
  };
}

export const arrayCommand: CommandDef = {
  id: "modify.array",
  title: "Array",
  aliases: ["array", "ar"],

  async run(ctx) {
    if (!consumeDialogBypass("modify.array") && !replayInFlight() && bus.hasListeners("dialog:array")) {
      bus.emit("dialog:array", undefined);
      return;
    }
    noteTiltedPlane(ctx, "plane.thing.array");
    const sel = await ctx.getSelection({ prompt: t("array.prompt.select"), useExisting: true });
    if (sel.kind !== "selection" || !sel.ids.length) return;

    const sources = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined && ctx.drawing.selectable(e));
    if (!sources.length) {
      ctx.echo(t("echo.nothingSelectable"), "error");
      return;
    }
    // An array OF an array is expressible and would work — the inner one is just
    // geometry to the outer — but its base point moves as the inner array's
    // parameters change, which makes the outer one's spacing drift for reasons a
    // drafter cannot see. Refused until §6.10's per-item editing exists to make
    // nesting worth having.
    if (sources.some((s) => s.type === "array")) {
      ctx.echo(t("array.refuse.nestedArray"), "error");
      return;
    }

    const type = await ctx.getString({
      prompt: t("array.prompt.type"),
      keywords: ["Rectangular", "Polar", "Path"],
      defaultValue: "Rectangular",
      // ⚠ A bare `p` is ambiguous between Polar and Path, so `matchKeyword`
      // declines it and this refuses it — which is what it already did.
      validate: (v) =>
        /^(r|rect|rectangular|po|polar|pa|path)?$/i.test(v.trim())
          ? null
          : t("array.validate.arrayType"),
    });
    if (type.kind === "cancelled") return;
    const chosen = (type.kind === "keyword" ? type.keyword : type.value).trim().toLowerCase();

    const params = chosen.startsWith("po")
      ? await polarParams(ctx)
      : chosen.startsWith("pa")
        ? await pathParams(ctx, sources)
        : await rectangularParams(ctx);
    if (!params) return;

    // Checked BEFORE anything is committed, so a refusal leaves the drawing
    // exactly as it was rather than consuming the sources into an array with no
    // items — which a drafter would then have to undo to get their objects back.
    const at = centreOf(sources);
    const path =
      params.kind === "path"
        ? (() => {
            const route = pathOf(ctx.drawing.get(params.pathId));
            return route ? { stations: route.points, closed: route.closed } : null;
          })()
        : null;
    const made = arrayPlacements(params, at, path);
    if (refusedPlacements(made)) {
      ctx.echo(t("array.refuse.nothingDone", { why: made.refused }), "error");
      return;
    }

    const id = ctx.nextId();
    const array: ArrayEntity = {
      id,
      type: "array",
      // Inherited from the first source, as an extrusion inherits its profile's:
      // the array IS those objects, and landing on a different layer with a
      // different colour would be a surprise every time.
      layerId: sources[0].layerId,
      color: sources[0].color,
      linetype: sources[0].linetype,
      lineweight: sources[0].lineweight,
      elevation: sources[0].elevation,
      at,
      sourceIds: sources.map((s) => s.id),
      params,
      placements: made,
    };
    const after: Entity[] = [array, ...sources.map((s) => ({ ...s, consumedBy: id }))];
    ctx.modify(sources, after, "Array");
    ctx.echo(t("array.echo.created", { count: made.length }));
  },
};

/** Every id an array consumed, for the commands that need to know. */
export const arraySources = (e: ArrayEntity): EntityId[] => [...e.sourceIds];
