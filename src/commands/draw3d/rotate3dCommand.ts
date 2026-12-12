import { t, tPlural } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import { refuseViewportOffSheet } from "../planeGuard";
import {
  holdsOrientation,
  type Entity,
  type SolidEntity,
  type SurfaceEntity,
} from "../../engine/scene/entity";
import type { Point } from "../../engine/geometry/vec";
import { ucsFrame } from "../../engine/scene/ucs";
import { rotateEntityInWorld } from "../../engine/geometry/transform";
import { getOperands, pickInWorld } from "./alignCommands";
import {
  isUpright,
  tiltAbout,
  tiltThen,
  type Point3,
  type Quaternion,
} from "../../engine/scene/solid";

/**
 * ROTATE3D — turn a solid about an arbitrary axis (spec.md §16.13).
 *
 * The first command the stored orientation unblocks, and the one that shows it
 * has to be a quaternion: rotating a body about X and then about Y is a third
 * rotation about neither, so each ROTATE3D composes with whatever was there
 * before rather than replacing it.
 *
 * **Anything, about any axis.** A solid holds an ORIENTATION, and so does a
 * SURFACE since the ruling of 2026-10-06 (`holdsOrientation`); every 2D
 * object holds a PLANE — §16.1's `normal` and elevation — so a line turned out
 * of the XY plane is a line on the plane the turn names, stored exactly as
 * ROTATE about a tilted UCS and ALIGN store one (`rotateEntityInWorld`).
 *
 * ⚠⚠ **This SKIPPED every 2D object until fix/066-rotate3d-2d**, saying "only
 * solids and surfaces hold a 3D orientation — 2D geometry stays in its plane".
 * That stopped being the question when 2D geometry could be stored on any
 * plane, and ALIGN dropped the same refusal in fix/066-small-five. Worse, the
 * selection never carried a solid's CONSUMED sources: an EXTRUDEd solid turned
 * and its profile stayed put, so the next regenerate rebuilt the body from the
 * profile that had not moved, somewhere else entirely — 8 of 8 axes measured.
 *
 * The one thing refused is a VIEWPORT turned off the sheet: its rectangle is in
 * paper coordinates and the sheet has one plane (`projectToPlan` says so too),
 * so there is nowhere to store it. Refused WHOLE, as ALIGN refused — a
 * selection half-turned is worse than one not turned — through the one check
 * ROTATE, MIRROR, ALIGN and 3DROTATE share (`refuseViewportOffSheet`).
 */

/**
 * The axis to turn about: a point it passes through and a direction, both in the
 * WORLD — and the construction-plane point the drafter gave for it, which is
 * where the angle prompt's rubber band starts.
 */
export interface Axis3 {
  through: Point3;
  direction: Point3;
  label: string;
  /** `through` as the construction-plane point it was picked or typed as. */
  picked: Point;
}

/**
 * Ask for the axis.
 *
 * §16.13 offers "two points, an object, a view direction, or X/Y/Z through a
 * point". The named axes through a point are built, and so are two points.
 *
 * ⚠⚠ **Each point keeps its own Z** (§16.2: an omitted Z is the current
 * elevation). This said two points "both lie ON the construction plane", since
 * nothing could pick one off it — but a point can be TYPED with a Z, and picked
 * with one in the 3D pane, and `PointResult.z` carries it. Reading only X and Y
 * flattened a typed sloping axis onto its plan, and refused a vertical one typed
 * as two points as "the same point" (review list 4.18). Object and View axes
 * remain unbuilt.
 *
 * ⚠⚠ **Through the current UCS, and the named axes ARE the UCS's** (decided
 * 2026-10-06, as the conventional ROTATE3D). A point result is in the construction
 * plane's frame with its `z` measured from the UCS XY plane, and this read both
 * as world coordinates, and named X, Y and Z as the world's: on a tilted UCS the
 * axis ran through the wrong point, and the wrong way — 18 of 18 solid kinds
 * wrong (fix/066-tilted-ucs-solids measured it; fix/066-ucs-commands fixed it).
 */
export async function getAxis(ctx: CommandContext): Promise<Axis3 | null> {
  const first = await ctx.getPoint({
    prompt: t("rotate3d.prompt.axisPointOr"),
    keywords: ["X", "Y", "Z"],
  });

  if (first.kind === "keyword") {
    const named = first.keyword;
    const where = await ctx.getPoint({
      prompt: t("rotate3d.prompt.pointOnNamedAxis", { named }),
    });
    if (where.kind !== "point") return null;
    const f = ucsFrame(ctx.drawing.ucs.current);
    const direction: Point3 = named === "X" ? f.x : named === "Y" ? f.y : f.z;
    return {
      through: pickInWorld(ctx, where.point, where.z),
      direction: { ...direction },
      label: t("rotate3d.use.namedAxis", { named }),
      picked: where.point,
    };
  }
  if (first.kind !== "point") return null;

  const second = await ctx.getPoint({
    prompt: t("rotate3d.prompt.secondAxisPoint"),
    basePoint: first.point,
    onPreview: (p, ghost) => ghost.line(first.point, p),
  });
  if (second.kind !== "point") return null;

  const a = pickInWorld(ctx, first.point, first.z);
  const b = pickInWorld(ctx, second.point, second.z);
  const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
  if (Math.hypot(dx, dy, dz) < 1e-9) {
    ctx.echo(t("rotate3d.refuse.samePoints"), "error");
    return null;
  }
  return {
    through: a,
    direction: { x: dx, y: dy, z: dz },
    label: t("rotate3d.use.theAxis"),
    picked: first.point,
  };
}

export const rotate3dCommand: CommandDef = {
  id: "draw3d.rotate3d",
  // "Rotate About an Axis" rather than "3D Rotate", because §16.13's 3DROTATE
  // now exists and is a DIFFERENT command: this one turns a body about a line
  // the drafter describes, that one about the gizmo's own frame where it stands.
  // Two menu entries both reading "3D Rotate" would be a coin flip.
  title: "Rotate About an Axis",
  // Typed in full, as §15.6 says: `RO` belongs to the 2D rotate a drafter reaches
  // for constantly, and this is the rarely-used variant.
  //
  // ⚠ `3drotate` and `3r` were HERE, and §15's table assigns them to §16.13's
  // 3DROTATE — so typing `3R` ran this command instead of the one the table
  // names, with nothing saying so. They moved with the command that owns them.
  aliases: ["rotate3d"],

  async run(ctx) {
    // Consumed sources come too (§16.11), as they do for every transform: a
    // solid's profile is hidden and unselectable, and left behind it is what
    // the next regenerate rebuilds the solid from.
    const operands = await getOperands(ctx, t("rotate3d.prompt.selectObjects"));
    if (!operands) return;
    const { entities } = operands;

    const axis = await getAxis(ctx);
    if (!axis) return;

    const angle = await ctx.getAngle({
      prompt: t("rotate3d.prompt.angle"),
      measures: "turn",
      basePoint: axis.picked,
    });
    if (angle.kind !== "angle") return;
    if (Math.abs(angle.radians) < 1e-12) {
      ctx.echo(t("rotate3d.refuse.zeroRotation"), "error");
      return;
    }

    const after = entities.map((e) => turnedAbout(e, axis, angle.radians));
    if (refuseViewportOffSheet(ctx, after)) return;
    ctx.modify(entities, after, "3D Rotate");
    // What the drafter SELECTED: the consumed sources that came along are
    // hidden, and counting them would report objects nobody can see.
    // ⚠ Carried, not inferred from `selectable`: with a source edit open the
    // profile IS selectable, and was counted though nobody picked it.
    const n = operands.selected.length;
    ctx.echo(tPlural("rotate3d.echo.turned", n, { axis: axis.label }));
  },
};

/**
 * Any entity, turned by `angle` about `axis`.
 *
 * A solid or a surface composes the turn onto its orientation (`rotated`);
 * everything else goes onto the plane the turn names through the world
 * transform ROTATE and ALIGN use, so the three commands store a turned line
 * the same way.
 */
export function turnedAbout(e: Entity, axis: Axis3, angle: number): Entity {
  if (holdsOrientation(e)) return rotated(e, axis, tiltAbout(axis.direction, angle));
  return rotateEntityInWorld(e, axis.through, axis.direction, angle);
}

/**
 * One solid or surface, turned about an axis that need not pass through it.
 *
 * Two things move: the body's own ORIENTATION, by composing the turn onto
 * whatever tilt it already had, and its BASE POINT, which swings about the axis
 * — a rotation about a line ten metres away is mostly a move.
 *
 * The base point's Z is the elevation, so a body tipped about a horizontal axis
 * rises or falls, which is exactly what a drafter expects and what makes the
 * elevation part of the answer rather than a separate correction.
 */
export function rotated(s: SolidEntity | SurfaceEntity, axis: Axis3, turn: Quaternion): Entity {
  const base: Point3 = { x: s.at.x, y: s.at.y, z: s.elevation ?? 0 };
  const moved = spinAbout(base, axis, turn);
  const tilt = isUpright(s.tilt) ? turn : tiltThen(s.tilt as Quaternion, turn);
  const at: Point = { x: moved.x, y: moved.y };
  return {
    ...s,
    at,
    tilt,
    // Absent means zero (§16.1), so a body that lands back on the construction
    // plane carries no field rather than a rounded one.
    elevation: Math.abs(moved.z) < 1e-12 ? undefined : moved.z,
  };
}

/** A point turned by `q` about an axis through `axis.through`. */
function spinAbout(p: Point3, axis: Axis3, q: Quaternion): Point3 {
  const v = { x: p.x - axis.through.x, y: p.y - axis.through.y, z: p.z - axis.through.z };
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: axis.through.x + v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: axis.through.y + v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: axis.through.z + v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}
