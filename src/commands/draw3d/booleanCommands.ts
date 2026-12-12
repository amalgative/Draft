import type { StringKey } from "../../i18n/catalog";
import { t, tPlural } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import type { Entity, SolidEntity } from "../../engine/scene/entity";
import { solidFacesOf } from "../../engine/scene/entity";
import { evaluateBoolean, loadKernel, operandRefusal } from "../../engine/scene/boolean";
import { evaluateRegionBoolean } from "../../engine/scene/regionBoolean";
import type { RegionEntity } from "../../engine/scene/entity";
import type { BooleanOp } from "../../engine/scene/solid";

/**
 * UNION, SUBTRACT and INTERSECT (spec.md §16.12).
 *
 * All three are one command with one operand order and three verbs, because the
 * only thing that differs between them is the word — and §16.12's failure modes
 * are shared, so writing them three times is how one of them ends up reporting
 * something different from the others.
 *
 * **Every failure mode here is specified behaviour, not defensive coding.** A
 * mesh boolean has real ones, and §16.12 spells each out because "producing a
 * plausible-looking wrong result is how a 3D tool loses trust". The refusals name
 * what is wrong; a no-op says so and leaves the operands alone; a subtraction
 * that removes everything reports that rather than silently doing nothing.
 */

/**
 * ⚠⚠ **§5.14's AREA booleans run through the SAME three commands as §16.12's
 * solid ones, and that is a decision rather than a convenience.**
 *
 * The conventional UNION works on regions and on solids, and a drafter who has learned
 * that a union combines two things should not have to learn a second name for
 * combining two flat things. Draft's own rule asks *"which existing thing is
 * this a KIND of"* before adding anything, and this is a kind of union.
 *
 * ⚠ So the operand TYPE chooses the path, not the command name. A selection of
 * regions runs the area boolean; a selection of solids runs the mesh one; a
 * selection of both refuses, because there is no meaningful union of an area and
 * a body and quietly picking one would be answering a question nobody asked.
 */
async function runRegions(
  ctx: CommandContext,
  op: "union" | "subtract" | "intersect",
  regions: readonly RegionEntity[],
  targets: number,
): Promise<void> {
  const outcome = evaluateRegionBoolean(
    op,
    regions.map((r) => r.loops),
    targets,
  );
  if (!outcome.ok) {
    ctx.echo(t(outcome.refusal.key), "error");
    return;
  }
  /**
   * ⚠⚠ **Nothing changed, which is not the same as everything being removed.**
   * §16.12, applied here from the solid path unchanged: report the no-op and
   * leave the operands alone, rather than consuming them into a result
   * identical to one of them — which the drafter would then have to undo to
   * escape. Before this, INTERSECT of two disjoint regions ERASED BOTH and
   * said "nothing left", and SUBTRACT of a region that misses its target
   * consumed both and committed a copy of the target.
   */
  if ("noop" in outcome) {
    ctx.echo(
      op === "subtract"
        ? t("regionBoolean.refuse.noOverlapSubtract")
        : t("regionBoolean.refuse.noOverlapIntersect"),
      "error",
    );
    return;
  }

  const first = regions[0]!;
  /**
   * ⚠⚠ **ONE ENTITY IS ONE CONNECTED AREA** (§5.14): *"a union of two shapes
   * that do not touch produces two regions, not one entity with two faces — the
   * drafter can select and move them independently."* So a result of several
   * areas becomes several entities, and the engine returns a list for exactly
   * this reason.
   */
  const made: RegionEntity[] = outcome.regions.map((loops) => ({
    ...first,
    id: ctx.nextId(),
    type: "region",
    loops,
  }));

  if (!made.length) {
    /**
     * ⚠ EMPTY IS AN ANSWER, NOT A FAILURE — for two of the three operations.
     * Subtracting a shape from itself is nothing; intersecting two shapes that
     * do not touch is nothing. Both are correct, and §16.12 makes the same
     * ruling for solids: *"a subtraction that removes everything reports that it
     * did and leaves nothing. It is not silently a no-op."*
     *
     * ⚠ Union is the one operation where empty is arithmetically impossible, so
     * it would be a defect rather than an answer — the engine cannot return it.
     */
    if (!ctx.erase(regions.map((r) => r.id))) return;
    ctx.echo(t("regionBoolean.echo.removedEverything"));
    return;
  }

  // Erased FIRST and only committed if that was allowed, exactly as REGION does:
  // committing over sources that survived would leave the drawing holding both.
  if (!ctx.erase(regions.map((r) => r.id))) return;
  // ⚠ PLACED: each result is the first region's, on its plane at its elevation.
  // Stamped as new, a union of regions at Z 0 rose to ELEV
  // (fix/066-tilted-ucs-solids).
  ctx.commit(made, VERB[op].title, "placed");
  ctx.echo(tPlural("regionBoolean.echo.done", made.length, { count: made.length }));
}

/**
 * What one prompt returned: a set of solids, or a set of regions.
 *
 * ⚠⚠ **Never both.** There is no meaningful union of a flat area and a body, and
 * silently keeping one kind and discarding the other would answer a question
 * nobody asked — the failure §16.12 names as *"producing a plausible-looking
 * wrong result is how a 3D tool loses trust"*, arriving through the selection
 * rather than through the geometry.
 */
type Operands =
  | { readonly kind: "solids"; readonly solids: SolidEntity[] }
  | { readonly kind: "regions"; readonly regions: RegionEntity[] };

/** Gather operands for a boolean, reporting what was skipped and why. */
async function getOperands(
  ctx: CommandContext,
  prompt: string,
  /**
   * Take a PRESELECTION (§4.1's noun-verb) — for UNION and INTERSECT, whose one
   * set of operands has no order. ⚠ Never for SUBTRACT: §16.12 asks for the
   * target first "because reversing it is the single most common way a boolean
   * destroys the wrong body", and a preselection says nothing about which of
   * the highlighted bodies is the target.
   */
  useExisting = false,
): Promise<Operands | null> {
  const sel = await ctx.getSelection({ prompt, useExisting });
  if (sel.kind !== "selection" || !sel.ids.length) return null;

  // ⚠ Regions are looked for FIRST and answered separately, because
  // `operandRefusal` speaks about solids and would report a region as an
  // unsuitable solid — true, unhelpful, and the wrong half of the sentence.
  const regions: RegionEntity[] = [];
  let others = 0;
  for (const id of sel.ids) {
    const e = ctx.drawing.get(id);
    if (!e) continue;
    if (e.type === "region") regions.push(e as RegionEntity);
    else others++;
  }
  if (regions.length) {
    if (others) {
      ctx.echo(t("regionBoolean.refuse.mixed"), "error");
      return null;
    }
    return { kind: "regions", regions };
  }

  const solids = await gatherSolids(ctx, sel.ids);
  return solids ? { kind: "solids", solids } : null;
}

/** Gather solids for a boolean, reporting what was skipped and why. */
async function gatherSolids(
  ctx: CommandContext,
  ids: readonly string[],
): Promise<SolidEntity[] | null> {
  const sel = { ids } as { ids: readonly string[] };

  const solids: SolidEntity[] = [];
  // Reported ONCE PER REASON rather than once per entity, as EXTRUDE's are: a
  // crossing window over a model picks up plenty, and identical messages bury
  // the one that differs.
  const refused = new Map<string, number>();
  for (const id of sel.ids) {
    const e = ctx.drawing.get(id);
    if (!e) continue;
    const why = operandRefusal(e);
    if (why) refused.set(why, (refused.get(why) ?? 0) + 1);
    else solids.push(e as SolidEntity);
  }
  for (const [why, n] of refused) {
    ctx.echo(tPlural("solid.echo.skipped", n, { why }), "error");
  }
  return solids.length ? solids : null;
}

/**
 * Run the operation and commit it, or say why not.
 *
 * The operands are CONSUMED into the result on §16.11's terms — the same
 * mechanism a profile is consumed by, so editing one through source edit
 * regenerates the boolean, and the transform commands carry them along.
 */
async function run(
  ctx: CommandContext,
  op: Exclude<BooleanOp, "slice">,
  operands: SolidEntity[],
  /** How many leading operands are the body being cut into — SUBTRACT only. */
  targets = 1,
): Promise<void> {
  // Awaited HERE, once, so that every later regenerate can be synchronous: the
  // recompute pass runs inside the mutation and cannot wait for a WASM module.
  // By the time a drawing contains a boolean at all, the kernel is resident.
  try {
    await loadKernel();
  } catch {
    ctx.echo(t("boolean.refuse.kernelUnavailable"), "error");
    return;
  }

  const target = operands[0];
  // The result is framed on the FIRST operand — for SUBTRACT the body being cut
  // into, which is the one the drafter still thinks of as the object. It is also
  // what keeps the mesh's coordinates small, and the kernel stores vertices in
  // single precision.
  const origin = { x: target.at.x, y: target.at.y, z: target.elevation ?? 0 };
  const outcome = evaluateBoolean(
    op,
    operands.map((s) => solidFacesOf(s)),
    origin,
    targets,
  );

  if (outcome.kind === "refused") {
    ctx.echo(t("boolean.echo.nothingDone", { reason: outcome.reason }), "error");
    return;
  }
  if (outcome.kind === "noop") {
    // §16.12: report the no-op and leave the operands untouched, rather than
    // consuming them into a result identical to one of them — which the drafter
    // would then have to undo to escape.
    ctx.echo(
      op === "subtract"
        ? t("boolean.refuse.noOverlapSubtract")
        : t("boolean.refuse.noOverlapIntersect"),
      "error",
    );
    return;
  }
  if (outcome.kind === "empty") {
    // §16.12: "A subtraction that removes everything reports that it did and
    // leaves nothing. It is not silently a no-op."
    ctx.erase(operands.map((s) => s.id));
    ctx.echo(t(REMOVED_EVERYTHING[op]));
    return;
  }

  const solidId = ctx.nextId();
  const result: SolidEntity = {
    id: solidId,
    type: "solid",
    // Inherited from the first operand, as an extrusion inherits its profile's:
    // the result is that body, cut.
    layerId: target.layerId,
    color: target.color,
    linetype: target.linetype,
    lineweight: target.lineweight,
    elevation: target.elevation,
    at: { ...target.at },
    // The mesh comes out of the kernel in WORLD orientation, so the result's own
    // frame is unrotated. Turning it later turns the mesh with it.
    rotation: 0,
    primitive: {
      kind: "boolean",
      op,
      operandIds: operands.map((s) => s.id),
      targets,
      mesh: outcome.mesh,
      plan: outcome.plan,
    },
  };

  const after: Entity[] = [result];
  for (const s of operands) after.push({ ...s, consumedBy: solidId });
  ctx.modify(operands, after, VERB[op].title);
  ctx.echo(
    t(COMBINED[op], { count: operands.length }),
  );
}

/** The three ways each operation has to be said. */
/**
 * ⚠ Explicit maps rather than `` t(`boolean.echo.combined.${op}`) ``. A key built
 * by template is invisible to the orphan sweep and would have to be declared in
 * its `TEMPLATED` list — and **every entry there is a hole in that guard**. Six
 * keys are not worth one; a Record costs three lines and stays checked.
 */
const REMOVED_EVERYTHING: Record<Exclude<BooleanOp, "slice">, StringKey> = {
  union: "boolean.echo.removedEverything.union",
  subtract: "boolean.echo.removedEverything.subtract",
  intersect: "boolean.echo.removedEverything.intersect",
};

const COMBINED: Record<Exclude<BooleanOp, "slice">, StringKey> = {
  union: "boolean.echo.combined.union",
  subtract: "boolean.echo.combined.subtract",
  intersect: "boolean.echo.combined.intersect",
};

/**
 * ⚠⚠ **ONLY the undo LABEL survives here.** `noun` and `done` were substituted
 * into sentences — *"The union removed everything"*, *"3 solids unioned into
 * one"* — where an article and a past participle both inflect, so each message
 * is three whole keys instead (`boolean.echo.*.{op}`).
 *
 * ⚠ `title` stays English because it is written into the version log and across
 * the collaboration seam: **canonical by the ruling of 2026-08-21.**
 */
const VERB: Record<Exclude<BooleanOp, "slice">, { title: string }> = {
  union: { title: "Union" },
  subtract: { title: "Subtract" },
  intersect: { title: "Intersect" },
};

export const unionCommand: CommandDef = {
  id: "draw3d.union",
  title: "Union",
  aliases: ["union", "uni"],

  async run(ctx) {
    const ops = await getOperands(ctx, t("boolean.prompt.selectUnion"), true);
    if (!ops) return;
    if (ops.kind === "regions") {
      if (ops.regions.length < 2) {
        ctx.echo(t("regionBoolean.refuse.needsTwo"), "error");
        return;
      }
      await runRegions(ctx, "union", ops.regions, 1);
      return;
    }
    if (ops.solids.length < 2) {
      ctx.echo(t("boolean.refuse.unionNeedsTwo"), "error");
      return;
    }
    await run(ctx, "union", ops.solids);
  },
};

export const subtractCommand: CommandDef = {
  id: "draw3d.subtract",
  title: "Subtract",
  aliases: ["subtract", "su"],

  async run(ctx) {
    // **The target is asked for FIRST**, and §16.12 says why in as many words:
    // reversing the order is the single most common way a boolean destroys the
    // wrong body. Two prompts rather than one selection, so the order cannot be
    // a matter of which was picked first.
    const from = await getOperands(ctx, t("boolean.prompt.selectSubtractFrom"));
    if (!from) return;
    const with_ = await getOperands(ctx, t("boolean.prompt.selectSubtract"));
    if (!with_) return;

    // ⚠ Both prompts must have answered with the same KIND. Cutting a region
    // with a solid has no meaning, and the two-prompt shape is exactly where a
    // mixed pair can arrive without either prompt noticing.
    if (from.kind !== with_.kind) {
      ctx.echo(t("regionBoolean.refuse.mixed"), "error");
      return;
    }

    if (from.kind === "regions" && with_.kind === "regions") {
      const overlap = with_.regions.filter((w) => from.regions.some((k) => k.id === w.id));
      if (overlap.length) {
        ctx.echo(t("boolean.refuse.subtractFromItself"), "error");
        return;
      }
      await runRegions(
        ctx,
        "subtract",
        [...from.regions, ...with_.regions],
        from.regions.length,
      );
      return;
    }

    const target = (from as { solids: SolidEntity[] }).solids;
    const tools = (with_ as { solids: SolidEntity[] }).solids;
    const overlap = tools.filter((tool) => target.some((k) => k.id === tool.id));
    if (overlap.length) {
      // Subtracting a body from itself is empty by definition, and almost
      // certainly a mis-pick rather than an intention.
      ctx.echo(t("boolean.refuse.subtractFromItself"), "error");
      return;
    }
    await run(ctx, "subtract", [...target, ...tools], target.length);
  },
};

export const intersectCommand: CommandDef = {
  id: "draw3d.intersect",
  title: "Intersect",
  aliases: ["intersect", "in"],

  async run(ctx) {
    const ops = await getOperands(ctx, t("boolean.prompt.selectIntersect"), true);
    if (!ops) return;
    if (ops.kind === "regions") {
      if (ops.regions.length < 2) {
        ctx.echo(t("regionBoolean.refuse.needsTwo"), "error");
        return;
      }
      await runRegions(ctx, "intersect", ops.regions, 1);
      return;
    }
    if (ops.solids.length < 2) {
      ctx.echo(t("boolean.refuse.intersectNeedsTwo"), "error");
      return;
    }
    await run(ctx, "intersect", ops.solids);
  },
};
