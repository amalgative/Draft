import { t } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import type { SolidEntity } from "../../engine/scene/entity";
import { DEFAULT_APPEARANCE } from "../../engine/scene/entity";
import type { BoxParams, WedgeParams } from "../../engine/scene/solid";
import type { Point } from "../../engine/geometry/vec";
import { constructionElevation } from "../../engine/scene/ucs";
import type { GhostBuffer } from "../ghost";
import { getHeight } from "./prompts";
import { ucsOffset, ucsRectangle } from "../ucsRectangle";
import { stampForCommit } from "../stamp";

/**
 * BOX — a rectangular prism (spec.md §16.10).
 *
 * The first of §16.10's primitives and the shape of all of them: every prompt
 * below is a stored PARAMETER, not a baked mesh, so the solid stays editable
 * and can be re-tessellated later without loss (§16.9).
 *
 * Created on the construction plane, like everything else — the base sits at the
 * current elevation, which `ctx.commit` stamps (§16.8, §16.10) — except about a
 * **Center**, which is the box's middle (`cornerSolid`).
 *
 * The flow is `cornerSolid`'s, which WEDGE ("As BOX") shares.
 */
export const boxCommand: CommandDef = {
  id: "draw3d.box",
  title: "Box",
  aliases: ["box"],

  run: (ctx) =>
    cornerSolid(ctx, {
      undo: "Box",
      refuse: (c) => c.echo(t("box.refuse.cornersAlike"), "error"),
      shape: (rect, length, width, height) => ({
        rotation: rect.bearing,
        primitive: { kind: "box", length, width, height },
      }),
    }),
};

/** What `cornerSolid` asks of the solid it builds — BOX's or WEDGE's. */
export interface CornerSolidShape {
  /** The undo label `ctx.commit` records. */
  undo: string;
  /** Say why two corners that do not span a footprint are refused, in this solid's words. */
  refuse: (ctx: CommandContext) => void;
  /**
   * The bearing and the parameters that the footprint `rect` — from the FIRST
   * corner to the other (`ucsRectangle`) — and a height make.
   */
  shape: (
    rect: ReturnType<typeof ucsRectangle>,
    length: number,
    width: number,
    height: number,
  ) => { rotation: number; primitive: BoxParams | WedgeParams };
  /**
   * Draw the RIDGE in the plan previews, on the first corner's edge — WEDGE's,
   * so the preview shows which way it slopes before the height is asked for.
   */
  ridge?: boolean;
}

/**
 * §16.10's BOX flow, "First corner (or **Center**) → other corner (or **Cube**
 * / **Length**) → height" — BOX's, and WEDGE's, which §16.10 specifies "As BOX".
 *
 * - **Center** makes the point the solid's MIDDLE, in 3D: the footprint is
 *   centred on it and so is the height, so half of the solid lies BELOW the
 *   construction plane, as SPHERE's and TORUS's bodies do (owner, 2026-10-19:
 *   "Centre in 3D", which overrides §16.10's every-base-on-the-plane for this
 *   option only). The corner given next is a corner of the footprint at that
 *   middle height. The height is the whole height, typed or picked; a negative
 *   one makes the same body as a positive, so it is stored positive.
 * - **Cube** asks for one length and makes every side that length — so it asks
 *   for no height.
 * - **Length** asks for the length along the UCS's X, then the width along its
 *   Y, then the height. A TYPED negative runs the other way along that axis, as
 *   a negative height runs down; a picked one is a distance, and positive.
 *
 * ⚠⚠ **Every mode is reduced to the TWO CORNERS the default takes**, and from
 * there the solid is built by the one path the default always used
 * (`fromCorners`): squared to the UCS (`ucsRectangle`), centred between them,
 * refused when they share an X or a Y. So a Length box is the box two corners
 * that far apart make, by construction rather than by a second builder — and
 * a centred one is that box lowered by half its height, not a second placement.
 */
export async function cornerSolid(ctx: CommandContext, solid: CornerSolidShape): Promise<void> {
  const first = await ctx.getPoint({
    prompt: t("solid.prompt.firstCornerOr"),
    keywords: ["Center"],
  });
  if (first.kind === "cancelled") return;

  let centred = false;
  let anchor: Point;
  if (first.kind === "keyword") {
    // The solid's own centre, as SPHERE's is — not its base's.
    const c = await ctx.getPoint({ prompt: t("solid.prompt.center") });
    if (c.kind !== "point") return;
    centred = true;
    anchor = c.point;
  } else if (first.kind === "point") {
    anchor = first.point;
  } else {
    return;
  }

  const u = ctx.drawing.ucs.current;
  // The two corners a mode describes. A corner given about a CENTRE is
  // mirrored through it; typed sides are laid out along the UCS's axes, from
  // the first corner or about the centre.
  const fromPick = (p: Point): [Point, Point] =>
    centred ? [{ x: 2 * anchor.x - p.x, y: 2 * anchor.y - p.y }, p] : [anchor, p];
  const fromSides = (length: number, width: number): [Point, Point] => {
    const a = centred ? ucsOffset(u, anchor, -length / 2, -width / 2) : anchor;
    return [a, ucsOffset(u, a, length, width)];
  };
  const build = (a: Point, b: Point) => fromCorners(ctx, solid, centred, a, b);
  /** The footprint's outline, and the ridge where the solid has one. */
  const outline = (a: Point, b: Point, ghost: GhostBuffer) => {
    const { corners } = ucsRectangle(u, a, b);
    ghost.polyline(corners, true);
    if (solid.ridge) ghost.line(a, corners[3]);
  };

  const other = await ctx.getPoint({
    prompt: centred ? t("box.prompt.cornerOr") : t("solid.prompt.otherCornerOr"),
    keywords: ["Cube", "Length"],
    basePoint: anchor,
    onPreview: (p, ghost) => outline(...fromPick(p), ghost),
  });
  if (other.kind === "cancelled") return;

  let corners: [Point, Point];
  if (other.kind === "point") {
    corners = fromPick(other.point);
  } else if (other.kind === "keyword" && other.keyword === "Cube") {
    // One length, every side: the preview is the cube itself, since no height
    // prompt follows to show it.
    const side = await ctx.getDistance({
      prompt: t("box.prompt.length"),
      basePoint: anchor,
      validate: (v) => (v === 0 ? t("box.validate.lengthNonZero") : null),
      onPreview: (d, p, ghost) => {
        ghost.line(anchor, p);
        const made = d ? build(...fromSides(d, d)) : null;
        if (made) for (const e of stampForCommit(ctx.drawing, [made.solid(Math.abs(d), "preview")])) ghost.body(e);
      },
    });
    if (side.kind !== "distance") return;
    const made = build(...fromSides(side.value, side.value));
    if (!made) return solid.refuse(ctx);
    ctx.commit([made.solid(Math.abs(side.value), ctx.nextId())], solid.undo);
    return;
  } else if (other.kind === "keyword" && other.keyword === "Length") {
    const length = await ctx.getDistance({
      prompt: t("box.prompt.length"),
      basePoint: anchor,
      validate: (v) => (v === 0 ? t("box.validate.lengthNonZero") : null),
      onPreview: (d, _p, ghost) => {
        const [a, b] = fromSides(d, 0);
        ghost.line(a, b);
      },
    });
    if (length.kind !== "distance") return;
    const width = await ctx.getDistance({
      prompt: t("box.prompt.width"),
      basePoint: anchor,
      validate: (v) => (v === 0 ? t("box.validate.widthNonZero") : null),
      onPreview: (d, _p, ghost) => outline(...fromSides(length.value, d), ghost),
    });
    if (width.kind !== "distance") return;
    corners = fromSides(length.value, width.value);
  } else {
    return;
  }

  const made = build(...corners);
  // Rejected rather than committed, exactly as §6.4 rejects a zero scale: a
  // degenerate solid is not a solid, and one with no footprint would be
  // unpickable and invisible in plan.
  if (!made) return solid.refuse(ctx);
  // §16.10's height, pickable and previewed live (`getHeight`).
  const h = await getHeight(ctx, {
    prompt: t("solid.prompt.height"),
    base: made.at,
    baseZ: ctx.drawing.currentElevation,
    bodies: (v) => [made.solid(v, "preview")],
    fresh: true,
  });
  if (h.kind !== "distance") return;

  ctx.commit([made.solid(h.value, ctx.nextId())], solid.undo);
}

/**
 * The solid two opposite footprint corners make, or null when they do not span
 * one — SILENT, because the Cube preview asks it on every cursor move; the
 * commit path says why (`CornerSolidShape.refuse`).
 *
 * Square to the UCS's axes, not the plane's (`ucsRectangle`): the corners are
 * typed in the UCS, so its X is the solid's length.
 *
 * ⚠ **Centred**, the base is lowered by half the height along the plane's
 * normal: an `elevation` of the construction plane's own less h/2, which
 * `ctx.commit` keeps rather than stamping its own — on a tilted plane too,
 * where it is measured along that plane's normal (`stamp.ts`'s
 * `onTiltedPlane`), so the preview and the commit agree there as well.
 */
function fromCorners(
  ctx: CommandContext,
  solid: CornerSolidShape,
  centred: boolean,
  first: Point,
  other: Point,
): { at: Point; solid: (height: number, id: string) => SolidEntity } | null {
  const u = ctx.drawing.ucs.current;
  const rect = ucsRectangle(u, first, other);
  const length = Math.abs(rect.along);
  const width = Math.abs(rect.across);
  if (!(length > 0) || !(width > 0)) return null;
  const at = { x: (first.x + other.x) / 2, y: (first.y + other.y) / 2 };
  const plane = constructionElevation(u, ctx.drawing.currentElevation);
  // The solid a height makes — the preview and the commit both come from here.
  const build = (height: number, id: string): SolidEntity => {
    const h = centred ? Math.abs(height) : height;
    return {
      id,
      type: "solid",
      layerId: ctx.drawing.activeLayer,
      ...DEFAULT_APPEARANCE,
      at,
      ...(centred ? { elevation: plane - h / 2 } : {}),
      ...solid.shape(rect, length, width, h),
    };
  };
  return { at, solid: build };
}
