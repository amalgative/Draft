import { t, tPlural } from "../../i18n/t";
import { fmtLen } from "../format";
import type { CommandContext, CommandDef } from "../types";
import { holdsOrientation, isOnWorldPlane, type Entity, type SolidEntity, type SurfaceEntity } from "../../engine/scene/entity";
import {
  rotateEntity,
  rotateEntityInWorld,
  scaleEntity,
  scaleEntityInWorld,
  translateEntity,
  translateEntityInWorld,
} from "../../engine/geometry/transform";
import { constructionElevation, worldPoint } from "../../engine/scene/ucs";
import { place, placementFor, planarAngle, type Placement } from "../../engine/geometry/rigid";
import { isUpright, tiltThen, type Point3, type Quaternion } from "../../engine/scene/solid";
import { pt, type Point } from "../../engine/geometry/vec";
import { withSources, type Operands } from "../operands";
import { refuseViewportOffSheet } from "../planeGuard";

/**
 * ALIGN and 3DMOVE (spec.md §16.13).
 *
 * Together because 3DMOVE is ALIGN's one-pair case with its own name, and
 * §16.13 lists both: one is what a drafter reaches for to lift a slab, the other
 * to seat a component on a slope.
 *
 * **ALIGN is the one §16.13 says is "worth having even though every part of it
 * can be done another way".** It is: one pair is a move, two are a move and a
 * turn, three are a full placement — and expressing the third as a ROTATE3D plus
 * a MOVE means working out the axis and the angle yourself, which is the work
 * ALIGN exists to do.
 */

/**
 * A point prompt that takes the height too — §16.2's third ordinate — as a
 * WORLD point, and as the construction-plane point the prompt answered (which
 * is what a later prompt's rubber band is drawn from).
 *
 * ⚠⚠ **Through the current UCS.** A point result is in the construction plane's
 * own frame, with `z` measured from the UCS XY plane (§16.1, `worldToPlane`), and
 * this read it as world X, Y and Z. On the World UCS that is the same thing; on
 * a tilted one 3DMOVE, ALIGN and SOLIDEDIT's Move moved everything by the
 * typed numbers along the WORLD axes — 18 of 18 solid kinds wrong, and any
 * other object with them (fix/066-tilted-ucs-solids measured it;
 * fix/066-ucs-commands fixed it).
 */
export async function get3d(
  ctx: CommandContext,
  prompt: string,
  base?: Point,
): Promise<{ world: Point3; point: Point } | null> {
  const res = await ctx.getPoint({
    prompt,
    basePoint: base ?? null,
    onPreview: base ? (p, ghost) => ghost.line(base, p) : undefined,
  });
  if (res.kind !== "point") return null;
  // §16.2: an omitted Z is the CURRENT ELEVATION, not zero. Reading it as zero
  // here would drag every alignment down to the ground.
  return { world: pickInWorld(ctx, res.point, res.z), point: res.point };
}

/**
 * A point result in the WORLD: on the construction plane, `z` above the UCS XY
 * plane — or at ELEV when the input stated none (§16.2, §16.8).
 */
export const pickInWorld = (ctx: CommandContext, p: Point, z?: number): Point3 => {
  const u = ctx.drawing.ucs.current;
  return worldPoint(u, p, constructionElevation(u, z ?? ctx.drawing.currentElevation));
};

/**
 * The selection, with the consumed sources that travel with it.
 *
 * ⚠ `selected` is what a message counts and `entities` is what moves
 * (`Operands`): 3DMOVE and 3DROTATE counted `entities`, hidden profiles and all,
 * until fix/066-move-count-viewports.
 */
export async function getOperands(ctx: CommandContext, prompt: string): Promise<Operands | null> {
  const sel = await ctx.getSelection({ prompt, useExisting: true });
  if (sel.kind !== "selection" || !sel.ids.length) return null;
  const entities = sel.ids
    .map((id) => ctx.drawing.get(id))
    .filter((e): e is Entity => e !== undefined && ctx.drawing.selectable(e));
  if (!entities.length) {
    ctx.echo(t("align.refuse.nothingSelectable"), "error");
    return null;
  }
  // Consumed sources come too, as they do for every transform (§16.11) — without
  // it a solid and the profile it was made from come apart on the first move.
  return withSources(ctx.drawing, entities);
}

/**
 * Apply a placement to one entity.
 *
 * Expressible for ANYTHING. A solid or a surface keeps the turn in its own
 * orientation. 2D geometry is planar (§16.1) — but planar on ANY plane: it
 * carries a `normal` and an elevation, so a placement that turns it out of its
 * plane puts it on the plane the turn names, exactly as ROTATE and MIRROR about
 * a tilted axis do (`rotateEntityInWorld`).
 *
 * ⚠⚠ **This refused until fix/066-small-five**, whenever the turn was not about
 * world Z and the selection held anything 2D, on the reason that "only solids
 * and surfaces can hold a 3D orientation". That stopped being the question when
 * 2D geometry could be stored on a tilted plane; and because a solid's consumed
 * profile travels with it, ALIGN refused to tip an EXTRUDEd solid as well.
 */
function placed(e: Entity, m: Placement, angle: number | null): Entity {
  if (holdsOrientation(e)) return placedSolid(e, m);

  // ⚠⚠ Off the plan, or turned off it, through the WORLD transforms. The three
  // steps below read the placement's world numbers as the entity's own
  // coordinates, which they are only on the world plane and only for a turn
  // about world Z: a line on a tilted plane was moved along its OWN axes by the
  // world delta, and lifted along its own normal by the world rise
  // (fix/066-ucs-commands). The plan keeps the steps below, so a drawing that
  // never leaves it produces the entities it always did.
  if (angle === null || !isOnWorldPlane(e)) {
    const o = { x: 0, y: 0, z: 0 };
    const spin = axisAngle(m.rotation);
    const turned = spin ? rotateEntityInWorld(e, o, spin.axis, spin.angle) : e;
    const sized = m.scale === 1 ? turned : scaleEntityInWorld(turned, o, m.scale);
    return translateEntityInWorld(sized, m.move);
  }

  // Planar: turn about the world origin, then move, then lift — the same three
  // steps, expressed with the transforms 2D geometry already has.
  const turned = angle ? rotateEntity(e, pt(0, 0), angle) : e;
  const scaled = m.scale === 1 ? turned : scaleEntity(turned, pt(0, 0), m.scale);
  const moved = translateEntity(scaled, m.move.x, m.move.y);
  const z = (e.elevation ?? 0) * m.scale + m.move.z;
  return { ...moved, elevation: z === 0 ? undefined : z };
}

/**
 * A unit quaternion as an axis and an angle, or null for no turn at all.
 *
 * `p' = scale · R(p) + move` turns about the world ORIGIN, so this is the axis
 * through it that `rotateEntityInWorld` is handed.
 */
function axisAngle(q: Quaternion): { axis: Point3; angle: number } | null {
  const s = Math.hypot(q.x, q.y, q.z);
  if (s < 1e-15) return null;
  return { axis: { x: q.x / s, y: q.y / s, z: q.z / s }, angle: 2 * Math.atan2(s, q.w) };
}

/**
 * A solid or a SURFACE under a placement — both are placed by the same frame
 * (`at`, `elevation`, `tilt·R(rotation)`), so the one rule serves both. A
 * surface's scale is its placement's only (`scaleEntity` says why), so scaling
 * one about its own base point leaves it as it was, as SCALE does.
 */
function placedSolid(s: SolidEntity | SurfaceEntity, m: Placement): Entity {
  const base = place({ x: s.at.x, y: s.at.y, z: s.elevation ?? 0 }, m);
  // The body's own orientation is composed with the placement's, which is what
  // makes ALIGN work on something that was already leaning.
  const tilt: Quaternion = isUpright(s.tilt)
    ? m.rotation
    : tiltThen(s.tilt as Quaternion, m.rotation);
  const scaled =
    m.scale === 1 ? s : (scaleEntity(s, s.at, m.scale) as SolidEntity | SurfaceEntity);
  return {
    ...scaled,
    at: { x: base.x, y: base.y },
    elevation: base.z === 0 ? undefined : base.z,
    tilt: isUpright(tilt) ? undefined : tilt,
  };
}

/**
 * A placement applied to a selection.
 *
 * Exported because §16.13's GIZMO is the other caller: dragging a handle
 * produces a `Placement` exactly as ALIGN's point pairs do, and the two must
 * place a selection the same way. Two copies of that rule would be two places
 * for them to disagree.
 *
 * ⚠ There is no refusal any more, and so no `string` in the return type: every
 * entity can be placed (`placed`). A result type that still offered a refusal
 * would read to the next caller as a guard that does something.
 */
export function placeEntities(entities: readonly Entity[], m: Placement): Entity[] {
  const angle = planarAngle(m);
  return entities.map((e) => placed(e, m, angle));
}

/**
 * Commit a placement as one undoable step — or refuse it, saying why, and
 * change nothing. True when it was committed.
 *
 * Exported for §16.13's 3DROTATE, which produces a `Placement` exactly as ALIGN
 * does.
 *
 * ⚠⚠ **A layout viewport placed off its sheet is refused HERE**, for ALIGN,
 * 3DMOVE and 3DROTATE at once (`refuseViewportOffSheet`). Until
 * fix/066-move-count-viewports ALIGN tipping a selection up, or 3DROTATE about
 * the gizmo's X, wrote a `normal` onto a viewport. 3DMOVE cannot turn anything
 * and passes through it untouched.
 */
export function apply(ctx: CommandContext, entities: Entity[], m: Placement, label: string): boolean {
  const after = placeEntities(entities, m);
  if (refuseViewportOffSheet(ctx, after)) return false;
  ctx.modify(entities, after, label);
  return true;
}

export const alignCommand: CommandDef = {
  id: "modify.align",
  title: "Align",
  aliases: ["align", "al"],

  async run(ctx) {
    const operands = await getOperands(ctx, t("align.prompt.selectObjects"));
    if (!operands) return;

    const pairs: { from: Point3; to: Point3 }[] = [];
    while (pairs.length < 3) {
      const nth = pairs.length + 1;
      const from = await get3d(
        ctx,
        pairs.length
          ? t("align.prompt.sourcePointOrEnter", { nth })
          : t("align.prompt.sourcePoint", { nth }),
      );
      if (!from) break;
      const to = await get3d(ctx, t("align.prompt.destinationPoint", { nth }), from.point);
      if (!to) break;
      pairs.push({ from: from.world, to: to.world });
    }
    if (!pairs.length) return;

    // §16.13's "optionally scale", offered where other CAD programs offer it: with two
    // pairs there are two spans to compare, and their ratio is the factor. With
    // three the answer is over-determined, and with one there is no span at all.
    let scaled = false;
    if (pairs.length === 2) {
      const ask = await ctx.getString({
        prompt: t("align.prompt.scaleToPoints"),
        keywords: ["Yes", "No"],
        defaultValue: "No",
        validate: (v) => (/^(y|yes|n|no)?$/i.test(v.trim()) ? null : t("confirm.validate.yesOrNo")),
      });
      // ⚠ BOTH shapes: a matched keyword arrives as `keyword`, and an empty Enter
      // still returns `defaultValue` as a STRING.
      if (ask.kind === "cancelled") return;
      scaled = /^y/i.test((ask.kind === "keyword" ? ask.keyword : ask.value).trim());
    }

    const m = placementFor(pairs, scaled);
    if (!m) {
      ctx.echo(
        t(pairs.length === 3 ? "align.refuse.collinear" : "align.refuse.noMovement"),
        "error",
      );
      return;
    }
    if (!apply(ctx, operands.entities, m, "Align")) return;
    ctx.echo(
      tPlural("align.echo.aligned", pairs.length) +
        (scaled ? `, scaled ${m.scale.toFixed(4).replace(/\.?0+$/, "")}×.` : "."),
    );
  },
};

export const move3dCommand: CommandDef = {
  id: "modify.move3d",
  title: "3D Move",
  aliases: ["3dmove", "3m"],

  async run(ctx) {
    const operands = await getOperands(ctx, t("align.prompt.selectToMove"));
    if (!operands) return;

    const from = await get3d(ctx, t("align.prompt.basePoint"));
    if (!from) return;
    const to = await get3d(ctx, t("align.prompt.secondPoint"), from.point);
    if (!to) return;

    // ALIGN's one-pair case, which is a pure translation — including in Z, which
    // is the whole of what this adds to §6.2's MOVE.
    const m = placementFor([{ from: from.world, to: to.world }])!;
    if (!apply(ctx, operands.entities, m, "3D Move")) return;
    // "Up" is along the UCS's Z, the direction a typed third ordinate runs.
    const n = ctx.drawing.ucs.current.normal;
    const rise = (to.world.x - from.world.x) * n.x + (to.world.y - from.world.y) * n.y + (to.world.z - from.world.z) * n.z;
    // ⚠ THREE keys rather than a sentence assembled from fragments. "Moved N
    // objects, up 5" reads as one clause in English and needs the direction and
    // the distance in a different ORDER in other languages, so the whole
    // sentence has to belong to the language.
    // ⚠ `rise` is formatted rather than interpolated raw: it is a LENGTH, and it
    // was reaching the drafter as an unrounded float.
    // ⚠ What the drafter SELECTED: the consumed sources that came along are
    // hidden, and counting them said "Moved 2 objects" for one EXTRUDEd solid.
    const objects = tPlural("count.objects", operands.selected.length);
    ctx.echo(
      Math.abs(rise) <= 1e-12
        ? t("align.echo.moved", { objects })
        : t(rise > 0 ? "align.echo.movedUp" : "align.echo.movedDown", {
            objects,
            rise: fmtLen(Math.abs(rise)),
          }),
    );
  },
};
