import { t, tPlural } from "../../i18n/t";
import { entityTypeName } from "../../i18n/entityTypeName";
import type { EntityType } from "../../engine/scene/entity";
import type { CommandContext, CommandDef } from "../types";
import { pickTolerance } from "../pickTolerance";
import {
  DEFAULT_APPEARANCE,
  flatten,
  makePoint,
  type BlockRefEntity,
  type Entity,
} from "../../engine/scene/entity";
import { makeBlockRefFields } from "../../engine/scene/block";
import {
  curveLength,
  divideStations,
  isDivisible,
  measureStations,
  type Station,
} from "../../engine/geometry/along";
import { fmtLen } from "../format";
import { pickAtPlanePoint, noteTiltedPlane, requireSamePlane } from "../planeGuard";

/**
 * DIVIDE and MEASURE (spec.md §5.10).
 *
 * The two halves of the same walk: DIVIDE is told how MANY pieces and works out
 * the interval, MEASURE is told the INTERVAL and places as many as fit. Both
 * mark positions along true arc length, and both offer a block instead of a
 * point — `geometry/along.ts` holds all of that, and these two are the prompts
 * over it.
 *
 * **They were blocked on §5.7's POINT**, which is not a scheduling detail: what
 * they place is points, and until the entity existed the commands had nothing to
 * commit. §5.7 landing is what unblocked §5.10.
 *
 * **The pick point is carried, not just the entity**, because §5.10 gives MEASURE
 * its direction from it — "starting from the end nearest the pick" — and that is
 * the only thing distinguishing MEASURE from DIVIDE on a symmetric curve. A
 * command that selected by name or by a marquee could not answer it.
 */

/** Pick one curve DIVIDE or MEASURE can walk, reporting where it was clicked. */
async function pickCurve(
  ctx: CommandContext,
  prompt: string,
  verb: string,
): Promise<{ entity: Entity; at: { x: number; y: number } } | null> {
  const tol = pickTolerance(ctx);
  const res = await ctx.getPoint({
    prompt,
    onPreview: (p, ghost) => {
      const hit = pickAtPlanePoint(ctx, p, tol);
      if (hit && isDivisible(hit)) for (const span of flatten(hit, 0.01)) ghost.polyline(span);
      ghost.marker(p);
    },
  });
  if (res.kind !== "point") return null;

  const hit = pickAtPlanePoint(ctx, res.point, tol);
  if (!hit) {
    ctx.echo(t("divide.refuse.nothingThere"));
    return null;
  }
  if (!ctx.drawing.selectable(hit)) {
    ctx.echo(t("divide.refuse.lockedLayer"));
    return null;
  }
  if (!requireSamePlane(ctx, [hit])) return null;
  if (!isDivisible(hit)) {
    // Named rather than generic, because the refusal is about the KIND of thing
    // picked: an XLINE is refused for being infinite, and a block reference for
    // having no single path to walk. Both are permanent answers, not gaps.
    // ⚠⚠ THREE holes needing agreement in one sentence: the entity TYPE, the
    // VERB (divide/measure), and the list. The type is a PARENTHETICAL now
    // (decided 2026-08-22) and the verb is two whole keys, because *diviser* and
    // *mesurer* inflect the sentence around them differently.
    ctx.echo(notDivisibleMessage(verb, hit.type), "error");
    return null;
  }
  const len = curveLength(hit);
  if (len === null || len <= 0) {
    ctx.echo(t("divide.refuse.noLength"), "error");
    return null;
  }
  return { entity: hit, at: res.point };
}

/**
 * Ask whether to place a block, and which one — §5.10's "both offer inserting a
 * block instead of a point".
 *
 * Returns the definition id, or null for points. `undefined` means the drafter
 * cancelled and the command should stop, which a caller must tell apart from
 * "points, then" — hence the three-way answer rather than a nullable id.
 */
async function chooseBlock(ctx: CommandContext): Promise<string | null | undefined> {
  const blocks = ctx.drawing.blocks();
  if (!blocks.length) {
    ctx.echo(t("avail.noBlocks", { block: "BLOCK" }), "error");
    return undefined;
  }
  // A block reference on a tilted plane is what §16.1 cannot project honestly,
  // and it is refused HERE rather than at the pick: points are fine there, so
  // refusing the whole command would cost the case that works.
  noteTiltedPlane(ctx, "plane.thing.blockReference");
  ctx.echo(t("divide.echo.blockList", { names: blocks.map((b) => b.name).join(", ") }));
  const res = await ctx.getString({
    prompt: t("divide.prompt.blockName", { name: blocks[0].name }),
    defaultValue: blocks[0].name,
    validate: (v) =>
      ctx.drawing.blockByName(v) ? null : t("divide.validate.noBlock", { name: v.trim() }),
  });
  if (res.kind !== "string") return undefined;
  return ctx.drawing.blockByName(res.value)!.id;
}

/**
 * Turn stations into entities and commit them as ONE undoable step.
 *
 * One step because one command: a drafter who divides a kerb line into twenty
 * and then thinks better of it presses U once. Twenty separate commits would be
 * twenty presses, and §4.5 is explicit that an undo step is a command.
 *
 * **The source curve's plane and elevation are carried onto every marker.** The
 * stations were computed in the curve's own coordinates (§16.1), so writing them
 * onto the world plane would silently drop a run of setting-out points to zero
 * on any drawing using §16.8's elevation.
 */
function placeStations(
  ctx: CommandContext,
  source: Entity,
  stations: readonly Station[],
  blockId: string | null,
  label: string,
): void {
  const plane = {
    ...(source.normal === undefined ? {} : { normal: source.normal }),
    ...(source.elevation === undefined ? {} : { elevation: source.elevation }),
  };
  const made: Entity[] = stations.map((s) =>
    blockId === null
      ? { ...makePoint(ctx.nextId(), s.point, ctx.drawing.activeLayer), ...plane }
      : ({
          id: ctx.nextId(),
          layerId: ctx.drawing.activeLayer,
          ...DEFAULT_APPEARANCE,
          ...makeBlockRefFields(blockId, s.point, { rotation: s.angle }),
          ...plane,
        } satisfies BlockRefEntity),
  );
  ctx.commit(made, label);
}

/**
 * ⚠ Named `…Message` for the echo inventory's one allowance: a call opening
 * with that suffix counts as keyed, because the helper resolves the catalogue
 * itself. An echo whose argument is a bare TERNARY does not — the detector
 * reads the call's first token and cannot see inside one, deliberately.
 */
const notDivisibleMessage = (verb: string, type: EntityType): string =>
  verb === "divide"
    ? t("divide.refuse.notDivisible", { type: entityTypeName(type) })
    : t("measure.refuse.notDivisible", { type: entityTypeName(type) });

const placedMessage = (n: number, blockId: string | null, along: EntityType): string =>
  blockId === null
    ? tPlural("divide.echo.pointsPlaced", n, { type: entityTypeName(along) })
    : tPlural("divide.echo.blocksPlaced", n, { type: entityTypeName(along) });

function report(
  ctx: CommandContext,
  n: number,
  blockId: string | null,
  along: EntityType,
): void {
  if (!n) {
    ctx.echo(t("divide.refuse.nothingToPlace"), "error");
    return;
  }
  // ⚠⚠ `${what}${n === 1 ? "" : "s"}` was a NOUN in a hole with a suffix glued
  // on — no language but English inflects that way, and `along` is an entity
  // type on top of it. Two whole `tPlural` families, with the type parenthetical.
  ctx.echo(placedMessage(n, blockId, along));
}

/**
 * DIVIDE — N equal parts (spec.md §5.10).
 *
 * N−1 markers on an open curve and N on a closed one, which `divideStations`
 * argues for at length: the ends of an open curve are already there, and a
 * closed curve has none to leave alone.
 *
 * **The pick is not used for anything here**, deliberately, and §5.10's own
 * asymmetry is why — it gives MEASURE "the end nearest the pick" and gives
 * DIVIDE no such clause, because equal parts are the same set whichever end you
 * count from.
 */
export const divideCommand: CommandDef = {
  id: "draw.divide",
  title: "Divide",
  aliases: ["divide", "div"],

  async run(ctx) {
    const picked = await pickCurve(ctx, t("divide.prompt.select"), "divide");
    if (!picked) return;

    const res = await ctx.getValue({
      prompt: t("divide.prompt.segments"),
      keywords: ["Block"],
      validate: (v) =>
        Number.isInteger(v) && v >= 2 && v <= 32767
          ? null
          : t("divide.validate.segments"),
    });
    let blockId: string | null = null;
    let segments: number;
    if (res.kind === "keyword") {
      const chosen = await chooseBlock(ctx);
      if (chosen === undefined) return;
      blockId = chosen;
      const again = await ctx.getValue({
        prompt: t("divide.prompt.segmentsAgain"),
        validate: (v) =>
          Number.isInteger(v) && v >= 2 && v <= 32767
            ? null
            : t("divide.validate.segments"),
      });
      if (again.kind !== "value") return;
      segments = again.value;
    } else if (res.kind === "value") {
      segments = res.value;
    } else {
      return;
    }

    const stations = divideStations(picked.entity, segments);
    if (!stations) return;
    placeStations(ctx, picked.entity, stations, blockId, "Divide");
    report(ctx, stations.length, blockId, picked.entity.type);
  },
};

/**
 * MEASURE — one marker every D units (spec.md §5.10).
 *
 * **From the end nearest the pick**, which is the whole of what separates it
 * from DIVIDE when D happens to divide the length exactly. A run that does not
 * fit a whole number of times leaves the remainder at the FAR end, so which end
 * is far is a decision the drafter makes by where they click.
 */
export const measureCommand: CommandDef = {
  id: "draw.measure",
  title: "Measure",
  aliases: ["measure", "me"],

  async run(ctx) {
    const picked = await pickCurve(ctx, t("measure.prompt.select"), "measure");
    if (!picked) return;
    const total = curveLength(picked.entity) ?? 0;

    // A length is validated against the OBJECT, not just against zero, and the
    // upper bound is the reason: MEASURE 0.001 on a 200-metre kerb line is a
    // typo that would otherwise commit two hundred thousand entities as one
    // undoable step. Refusing with the count is the honest answer — the same
    // ceiling DIVIDE's segment count carries, said in the units being typed.
    const tooMany = (v: number) =>
      v > 0 && total / v > 32767
        ? tPlural("measure.validate.tooMany", Math.floor(total / v), {
            length: fmtLen(total),
          })
        : null;
    const lengthOk = (v: number) =>
      v > 0 ? tooMany(v) : t("measure.validate.zero");

    const res = await ctx.getValue({
      prompt: t("measure.prompt.length", { length: fmtLen(total) }),
      keywords: ["Block"],
      validate: lengthOk,
    });
    let blockId: string | null = null;
    let step: number;
    if (res.kind === "keyword") {
      const chosen = await chooseBlock(ctx);
      if (chosen === undefined) return;
      blockId = chosen;
      const again = await ctx.getValue({
        prompt: t("measure.prompt.lengthAgain"),
        validate: lengthOk,
      });
      if (again.kind !== "value") return;
      step = again.value;
    } else if (res.kind === "value") {
      step = res.value;
    } else {
      return;
    }

    const stations = measureStations(picked.entity, step, picked.at);
    if (!stations) return;
    placeStations(ctx, picked.entity, stations, blockId, "Measure");
    report(ctx, stations.length, blockId, picked.entity.type);
  },
};
