import { constructionElevation, ucsPlane, worldPoint } from "../../engine/scene/ucs";
import type { Point3 } from "../../engine/geometry/plane";
import { t, tPlural } from "../../i18n/t";
import {
  alignMirroredToSources,
  cloneEntities,
  mirrorEntityInWorld,
  rotateEntityInWorld,
  scaleEntityInWorld,
  translateEntityInWorld,
} from "../../engine/geometry/transform";
import { angleTo, dist, isZero, sub, type Point } from "../../engine/geometry/vec";
import { regroupCopies } from "../../engine/scene/group";
import { gripPoints, type Entity } from "../../engine/scene/entity";
import type { CommandContext, CommandDef } from "../types";
import { ghostEntities } from "../ghost";
import { withSources } from "../operands";
import { refuseViewportOffSheet } from "../planeGuard";

/**
 * MOVE, COPY, ROTATE, SCALE, MIRROR (spec.md §6.2–§6.5).
 *
 * All five share a shape — select, pick a base point, then specify the
 * transform with a live ghost — so the selection and ghosting are factored out
 * and each command supplies only its own transform and prompts.
 */

/**
 * Resolve the command's operand set, honouring noun-verb (spec.md §4.1).
 *
 * ⚠⚠ **THERE IS NO PLANE CHECK HERE ANY MORE, AND THE ABSENCE IS THE POINT.**
 * This function carried an `acrossPlanes` flag while §6's five transforms were
 * being converted one at a time; all five cross planes now, so every caller
 * passed `true` and the other branch could no longer be reached. A parameter
 * that only ever takes one value reads to the next person as a guard that is
 * still doing something, which is worse than no guard at all — so it is gone
 * rather than left defaulting.
 *
 * MOVE, COPY and SCALE never turned a plane. ROTATE and MIRROR do, and they went
 * through `rotateEntityInWorld` / `mirrorEntityInWorld`, which re-derive the
 * entity's axes through the arbitrary axis algorithm (`plan.md` 4.10(b)).
 *
 * ⚠ `requireSamePlane` itself is NOT retired. Who calls it is whatever
 * `grep -rn requireSamePlane src/` answers when you ask — a list of commands is a
 * count in prose and rots the same way. This one rotted within HOURS of being
 * written: it named STRETCH on the day STRETCH stopped calling it.
 *
 * ⚠⚠ STRETCH is a different problem from these five, and its refusal is NOT this
 * guard. It moves SOME vertices, so a delta with a component along the entity's
 * normal would leave the entity non-planar, which §16.1 has no way to store — but
 * that depends on the DELTA and on what the window caught, not on the operand's
 * plane alone, so it lives in the command (`wouldLeavePlane`) rather than here.
 */
async function getOperands(ctx: CommandContext): Promise<Entity[] | null> {
  const sel = await ctx.getSelection({ prompt: t("prompt.selectObjects"), useExisting: true });
  if (sel.kind !== "selection" || !sel.ids.length) return null;
  const entities = sel.ids
    .map((id) => ctx.drawing.get(id))
    .filter((e): e is Entity => e !== undefined && ctx.drawing.selectable(e));
  if (!entities.length) {
    ctx.echo(t("echo.nothingSelectable"), "error");
    return null;
  }
  // CONSUMED SOURCES COME TOO (spec.md §16.11). A solid's profile is hidden and
  // unselectable, so a user cannot include it — and without it the two drift
  // apart on the very first move: the solid goes, the profile stays, and the
  // next regenerate drags the solid's section back to where its source still is.
  // COPY relies on this as well, since `cloneEntities` can only rewire a pair it
  // is given both halves of.
  //
  // ⚠ None of these five COUNTS objects — COPY counts copies placed — so the
  // selected half of `Operands` is not needed here. A message added later that
  // counts objects takes `withSources(...).selected`, not this list.
  return withSources(ctx.drawing, entities).entities;
}

/**
 * The world vector a construction-plane delta stands for (spec.md §16.1).
 *
 * ⚠⚠ **Through `ucsPlane`, and this line said `ucsFrame` for one release.** The
 * reasoning it carried was not wrong about the hazard — a UCS does carry a
 * rotation WITHIN its plane, and a delta in the drafter's axes does have to go
 * through it — it was wrong about WHERE that conversion happens. It has already
 * happened: `constrain.ts` returns a picked point through `fromUcs`, so a point
 * reaches a command in CONSTRUCTION-PLANE coordinates, the same frame
 * `ucsPlane`'s own comment says entities store theirs in. Applying `u.angle` a
 * second time here rotated every delta by TWICE the UCS's angle.
 *
 * ⚠ **It was measured, not reasoned.** On a UCS spun 90 degrees in the plan —
 * no tilt at all — MOVE by the drafter's `10,0` landed the entity at `(-10, 0)`.
 * The correct answer is `(0, 10)`, which is where LINE drawn to the same typed
 * point puts its endpoint: two commands reading one coordinate two ways.
 *
 * ⚠ The regression came in with 4.10(b)'s first slice (`9215eea`), which
 * replaced a correct `translateEntity(e, d.x, d.y)` with this. Nothing caught it
 * because every cross-plane fixture used a UCS with `angle: 0`, where
 * `ucsFrame` and `ucsPlane` are the same frame — a control that cannot tell the
 * right answer from the wrong one.
 */
const worldDelta = (ctx: CommandContext, d: Point): Point3 => {
  const f = ucsPlane(ctx.drawing.ucs.current);
  return {
    x: d.x * f.x.x + d.y * f.y.x,
    y: d.x * f.x.y + d.y * f.y.y,
    z: d.x * f.x.z + d.y * f.y.z,
  };
};

/**
 * A picked point, which is in construction-plane coordinates, in the WORLD — on
 * the construction plane, at its elevation.
 *
 * ⚠⚠ **`constructionElevation`, not `currentElevation`.** The plane sits at
 * ELEV measured from the UCS XY plane, and a UCS whose origin is lifted off the
 * world origin's plane puts that XY plane somewhere else. Reading ELEV alone
 * put SCALE's base point that far off the construction plane, so everything
 * scaled also moved along the normal — measured on a tilted UCS with its origin
 * at (2, 3, 4): 18 of 18 solid kinds scaled about the wrong point
 * (fix/066-tilted-ucs-solids). ROTATE and MIRROR read the same way and could
 * not show it: their axis and their mirror plane both CONTAIN the normal, so a
 * point slid along it names the same one. One rule for all three.
 */
const pickInWorld = (ctx: CommandContext, p: Point): Point3 => {
  const u = ctx.drawing.ucs.current;
  return worldPoint(u, p, constructionElevation(u, ctx.drawing.currentElevation));
};

export const moveCommand: CommandDef = {
  id: "modify.move",
  title: "Move",
  aliases: ["move", "m"],

  async run(ctx) {
    const entities = await getOperands(ctx);
    if (!entities) return;

    const base = await ctx.getPoint({ prompt: t("prompt.basePoint") });
    if (base.kind !== "point") return;

    const to = await ctx.getPoint({
      prompt: t("prompt.secondPointDisp"),
      basePoint: base.point,
      onPreview: (p, ghost) => {
        const w = worldDelta(ctx, sub(p, base.point));
        ghostEntities(ghost, entities.map((e) => translateEntityInWorld(e, w)), ctx.drawing);
      },
    });
    if (to.kind !== "point") return;

    const d = sub(to.point, base.point);
    if (isZero(d.x) && isZero(d.y)) return; // no-op, nothing to record
    const w = worldDelta(ctx, d);
    ctx.modify(entities, entities.map((e) => translateEntityInWorld(e, w)), "Move");
  },
};

export const copyCommand: CommandDef = {
  id: "modify.copy",
  title: "Copy",
  aliases: ["copy", "co", "cp"],

  async run(ctx) {
    const entities = await getOperands(ctx);
    if (!entities) return;

    const base = await ctx.getPoint({ prompt: t("prompt.basePoint") });
    if (base.kind !== "point") return;

    // COPY loops with the base point FIXED, so repeated clicks drop repeated
    // copies all measured from the same origin (spec.md §6.2).
    let placed = 0;
    for (;;) {
      const to = await ctx.getPoint({
        // ⚠⚠ The third ternary, and its second branch was a SECOND COPY of
        // `prompt.secondPointDisp` — written inline thirty lines below a call
        // that already resolved that very key.
        prompt: placed ? t("copy.prompt.nextPoint") : t("prompt.secondPointDisp"),
        basePoint: base.point,
        onPreview: (p, ghost) => {
          const w = worldDelta(ctx, sub(p, base.point));
          ghostEntities(ghost, entities.map((e) => translateEntityInWorld(e, w)), ctx.drawing);
        },
      });
      if (to.kind !== "point") break;

      const d = sub(to.point, base.point);
      if (isZero(d.x) && isZero(d.y)) continue;
      const w = worldDelta(ctx, d);
      commitCopies(ctx, entities, (e) => translateEntityInWorld(e, w), "Copy");
      placed++;
    }
    if (placed) ctx.echo(tPlural("copy.echo.placed", placed));
  },
};

export const rotateCommand: CommandDef = {
  id: "modify.rotate",
  title: "Rotate",
  aliases: ["rotate", "ro"],

  async run(ctx) {
    // ⚠ Across planes now (`plan.md` 4.10(b)). Unlike MOVE and SCALE this one
    // TURNS the plane, so it is `rotateEntityInWorld` that earns the `true`
    // rather than the exemption being widened.
    const entities = await getOperands(ctx);
    if (!entities) return;

    const base = await ctx.getPoint({ prompt: t("prompt.basePoint") });
    if (base.kind !== "point") return;
    const origin = base.point;
    // The axis is the construction plane's normal through the picked point, both
    // in the world, since the operands may not share that plane.
    const worldOrigin = pickInWorld(ctx, origin);
    const axis = ctx.drawing.ucs.current.normal;

    let keepOriginal = false;
    for (;;) {
      const res = await ctx.getAngle({
        prompt: t("rotate.prompt.angle"),
        measures: "turn",
        keywords: keepOriginal ? ["Reference"] : ["Copy", "Reference"],
        basePoint: origin,
        onPreview: (a, p, ghost) => {
          ghostEntities(
            ghost,
            entities.map((e) => rotateEntityInWorld(e, worldOrigin, axis, a)),
            ctx.drawing,
          );
          ghost.line(origin, p);
        },
      });

      if (res.kind === "cancelled") return;
      if (res.kind === "keyword") {
        if (res.keyword === "Copy") {
          keepOriginal = true;
          ctx.echo(t("rotate.echo.copying"));
          continue;
        }
        if (res.keyword === "Reference") {
          const done = await referenceRotate(ctx, entities, origin, worldOrigin, axis, keepOriginal);
          if (done) return;
          continue;
        }
      }
      if (res.kind !== "angle") return;

      applyResult(
        ctx,
        entities,
        (e) => rotateEntityInWorld(e, worldOrigin, axis, res.radians),
        keepOriginal,
        "Rotate",
      );
      return;
    }
  },
};

/**
 * ROTATE ▸ Reference: pick two points to state the CURRENT angle, then give the
 * desired one; the difference is applied (spec.md §6.3).
 */
async function referenceRotate(
  ctx: CommandContext,
  entities: readonly Entity[],
  origin: Point,
  worldOrigin: Point3,
  axis: Point3,
  keepOriginal: boolean,
): Promise<boolean> {
  const from = await ctx.getPoint({ prompt: t("rotate.prompt.refFirst"), basePoint: origin });
  if (from.kind !== "point") return true;
  const fromAngle = angleTo(origin, from.point);

  // ⚠⚠ The new angle is a DIRECTION, and the turn is it minus the reference —
  // §6.3's "the difference is applied". It was asked for as an angle measured
  // FROM the reference, which a pick honoured and a typed number did not: the
  // session added the reference to a typed one, so a reference line at 30°
  // given a new angle of 60 turned 90° and ended at 120° (fix/066-ucs-commands).
  // The conventional new angle is absolute, read in the UCS.
  const to = await ctx.getAngle({
    prompt: t("rotate.prompt.newAngle"),
    measures: "direction",
    basePoint: origin,
    onPreview: (direction, p, ghost) => {
      ghostEntities(
        ghost,
        entities.map((e) => rotateEntityInWorld(e, worldOrigin, axis, direction - fromAngle)),
        ctx.drawing,
      );
      ghost.line(origin, p);
    },
  });
  if (to.kind !== "angle") return true;

  applyResult(
    ctx,
    entities,
    (e) => rotateEntityInWorld(e, worldOrigin, axis, to.radians - fromAngle),
    keepOriginal,
    "Rotate",
  );
  return true;
}

export const scaleCommand: CommandDef = {
  id: "modify.scale",
  title: "Scale",
  aliases: ["scale", "sc"],

  async run(ctx) {
    // ⚠ Across planes, like MOVE and COPY: a uniform scale preserves directions,
    // so the entity's normal is untouched (§16.1, `plan.md` 4.10(b)).
    const entities = await getOperands(ctx);
    if (!entities) return;

    const base = await ctx.getPoint({ prompt: t("prompt.basePoint") });
    if (base.kind !== "point") return;
    const origin = base.point;
    // The base point in the WORLD, since the operands may not share its plane.
    const worldOrigin = pickInWorld(ctx, origin);

    // The reference distance for cursor-driven scaling: without one, a drag
    // would have no 1.0 point to scale relative to.
    const refDistance = referenceSpan(entities, origin);

    let keepOriginal = false;
    for (;;) {
      const res = await ctx.getDistance({
        prompt: t("scale.prompt.factor"),
        keywords: keepOriginal ? ["Reference"] : ["Copy", "Reference"],
        basePoint: origin,
        // Zero collapses the geometry to a point; negative is a reflection in
        // disguise. Both are rejected (spec.md §6.4).
        validate: (v) => (v > 0 ? null : t("scale.validate.factorPositive")),
        onPreview: (d, p, ghost) => {
          const f = refDistance > 0 ? d / refDistance : 1;
          if (f > 0) {
            const scaled = entities.map((e) => scaleEntityInWorld(e, worldOrigin, f));
            ghostEntities(ghost, scaled, ctx.drawing);
          }
          ghost.line(origin, p);
        },
      });

      if (res.kind === "cancelled") return;
      if (res.kind === "keyword") {
        if (res.keyword === "Copy") {
          keepOriginal = true;
          ctx.echo(t("scale.echo.copying"));
          continue;
        }
        if (res.keyword === "Reference") {
          const done = await referenceScale(ctx, entities, keepOriginal, worldOrigin);
          if (done) return;
          continue;
        }
      }
      if (res.kind !== "distance") return;

      // A typed value IS the factor. A picked point gives a distance, which is
      // read as a factor relative to the selection's reference span.
      const factor = res.value;
      applyResult(
        ctx,
        entities,
        (e) => scaleEntityInWorld(e, worldOrigin, factor),
        keepOriginal,
        "Scale",
      );
      return;
    }
  },
};

/** SCALE ▸ Reference: current length, then desired length (spec.md §6.4). */
async function referenceScale(
  ctx: CommandContext,
  entities: readonly Entity[],
  keepOriginal: boolean,
  /**
   * The base point in the WORLD (§16.1).
   *
   * ⚠ The construction-plane `origin` this took before is GONE rather than kept
   * beside it: two spellings of one point is how a scale comes to use the wrong
   * one, and everything here now scales in the world.
   */
  worldOrigin: Point3,
): Promise<boolean> {
  const a = await ctx.getPoint({ prompt: t("scale.prompt.refFirst") });
  if (a.kind !== "point") return true;
  const b = await ctx.getPoint({
    prompt: t("scale.prompt.refSecond"),
    basePoint: a.point,
    onPreview: (p, ghost) => ghost.line(a.point, p),
  });
  if (b.kind !== "point") return true;

  const current = dist(a.point, b.point);
  if (isZero(current)) {
    ctx.echo(t("scale.refuse.referenceZero"), "error");
    return true;
  }

  const target = await ctx.getDistance({
    prompt: t("scale.prompt.newLength"),
    basePoint: a.point,
    validate: (v) => (v > 0 ? null : t("scale.validate.newLengthPositive")),
    onPreview: (d, _p, ghost) => {
      const f = d / current;
      if (f > 0) {
        const scaled = entities.map((e) => scaleEntityInWorld(e, worldOrigin, f));
        ghostEntities(ghost, scaled, ctx.drawing);
      }
    },
  });
  if (target.kind !== "distance") return true;

  const factor = target.value / current;
  applyResult(
    ctx,
    entities,
    (e) => scaleEntityInWorld(e, worldOrigin, factor),
    keepOriginal,
    "Scale",
  );
  return true;
}

export const mirrorCommand: CommandDef = {
  id: "modify.mirror",
  title: "Mirror",
  aliases: ["mirror", "mi"],

  async run(ctx) {
    // ⚠ Across planes now (`plan.md` 4.10(b)), and REFLECTION is the harder of
    // the two: it reverses orientation, so the entity's frame comes back
    // left-handed and the induced in-plane map is a mirror rather than a turn.
    const entities = await getOperands(ctx);
    if (!entities) return;

    const a = await ctx.getPoint({ prompt: t("mirror.prompt.first") });
    if (a.kind !== "point") return;
    // The mirror plane is the one through the two picked points containing the
    // construction plane's normal — so it is that normal, not a derived one,
    // that is the third direction. Both points go to the world: the operands may
    // be on planes of their own.
    const axis = ctx.drawing.ucs.current.normal;
    const worldOf = (p: Point): Point3 => pickInWorld(ctx, p);
    const worldA = worldOf(a.point);

    const b = await ctx.getPoint({
      prompt: t("mirror.prompt.second"),
      basePoint: a.point,
      onPreview: (p, ghost) => {
        if (isZero(dist(a.point, p))) return;
        ghost.line(a.point, p);
        ghostEntities(
          ghost,
          entities.map((e) => mirrorEntityInWorld(e, worldA, worldOf(p), axis)),
          ctx.drawing,
        );
      },
    });
    if (b.kind !== "point") return;
    if (isZero(dist(a.point, b.point))) {
      ctx.echo(t("mirror.refuse.needTwoPoints"), "error");
      return;
    }

    // Default is to KEEP the source, matching the conventional <No> default — the
    // destructive answer should never be the one you get by pressing Enter.
    const erase = await ctx.getValue({
      prompt: t("mirror.prompt.erase"),
      keywords: ["Yes", "No"],
    });
    const eraseSource = erase.kind === "keyword" && erase.keyword === "Yes";

    // ⚠⚠ A mirror plane containing a TILTED UCS's normal flips a viewport off
    // its sheet, kept or erased alike — refused whole, as ROTATE refuses
    // (fix/066-move-count-viewports).
    const mirrored = (e: Entity) => mirrorEntityInWorld(e, worldA, worldOf(b.point), axis);
    if (refuseViewportOffSheet(ctx, entities.map(mirrored))) return;

    if (eraseSource) {
      // Replace in place rather than add-then-delete, so the whole operation is
      // a single undo step.
      //
      // ⚠ NOT through `commitCopies`: these objects REPLACE the originals, so they
      // stay in the group the originals were in. Minting a new name here would
      // rename a group by mirroring it — the old name would vanish with its last
      // member and a `Group2` nobody asked for would take its place.
      //
      // ⚠ Through `alignMirroredToSources`, which puts a fillet or chamfer of an
      // odd-sided pyramid back into its source's frame — or the regenerate its
      // source's replacement triggers swings the rounded body half round.
      ctx.modify(entities, alignMirroredToSources(entities, entities.map(mirrored)), "Mirror");
    } else {
      commitCopies(ctx, entities, mirrored, "Mirror", alignMirroredToSources);
    }
    ctx.drawing.clearSelection();
  },
};

/**
 * Commit fresh copies of `entities`, each mapped by `fn`, with §7.7's group rule
 * applied — as COPIES, which take nothing of the current state.
 *
 * ⚠⚠ The commit is HERE, not at each call site, so no call site can stamp a
 * copy as something else. Stamped as new geometry, a copy of anything at Z 0
 * rose to ELEV and on a tilted UCS a copy of a plan line was moved onto the
 * tilted plane (fix/066-tilted-ucs-solids); committed as `"placed"`, a copy of
 * a ByLayer object still took the current colour, which it was ruled
 * (2026-10-06) it must not: a copy keeps every property its source had.
 *
 * A copy of a WHOLE group is a group of its own under a generated name, and a
 * copy of SOME of one is loose geometry. Every command that keeps the originals
 * goes through here — COPY, MIRROR, and ROTATE's and SCALE's `Copy` — because
 * the alternative is four places that each have to remember, and three of them
 * would.
 */
function commitCopies(
  ctx: CommandContext,
  entities: readonly Entity[],
  fn: (e: Entity) => Entity,
  label: string,
  /** A pass over the whole transformed batch, `before[i]` → `after[i]` (MIRROR's). */
  batch: (before: readonly Entity[], after: readonly Entity[]) => Entity[] = (_b, a) => [...a],
): void {
  const copies = regroupCopies(entities, cloneEntities(entities, () => ctx.nextId()), ctx.drawing.all());
  ctx.commit(batch(copies, copies.map(fn)), label, "copy");
}

/**
 * Commit a transform either onto the originals or onto fresh clones — or
 * refuse it whole, saying why, when it would put a layout viewport off its
 * sheet.
 *
 * ⚠⚠ ROTATE about a tilted UCS turned a viewport onto the UCS's plane, and a
 * Copy of one too, until fix/066-move-count-viewports (`refuseViewportOffSheet`).
 * SCALE comes through here as well and cannot turn anything, so it never
 * refuses.
 */
function applyResult(
  ctx: CommandContext,
  entities: readonly Entity[],
  fn: (e: Entity) => Entity,
  keepOriginal: boolean,
  label: string,
): void {
  if (refuseViewportOffSheet(ctx, entities.map(fn))) return;
  if (keepOriginal) {
    commitCopies(ctx, entities, fn, label);
  } else {
    ctx.modify(entities, entities.map(fn), label);
  }
  ctx.drawing.clearSelection();
}

/**
 * A characteristic span of the selection, measured from `origin` — the reference
 * a cursor-driven scale is relative to.
 *
 * The farthest grip point is used rather than the bounding-box diagonal, because
 * it is what the user is visually dragging away from.
 */
function referenceSpan(entities: readonly Entity[], origin: Point): number {
  let max = 0;
  for (const e of entities) {
    for (const g of gripPoints(e)) max = Math.max(max, dist(origin, g));
  }
  return max;
}
