import { t, tPlural } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import type { Entity, SolidEntity } from "../../engine/scene/entity";
import { makePolyline, solidFacesOf } from "../../engine/scene/entity";
import { evaluateSlice, loadKernel, operandRefusal, sectionAt } from "../../engine/scene/boolean";
import type { CutPlane, Point3 } from "../../engine/scene/solid";
import { fmtLen } from "../format";

/**
 * SLICE and SECTION — cutting a solid with a plane (spec.md §16.13).
 *
 * Together in one module because they are one gesture with two answers: SLICE
 * keeps a piece of the body, SECTION keeps the outline of the cut and leaves the
 * body alone. §16.13 itself says SECTION "is a §16.14 command in everything but
 * name", and that is the difference — one produces a solid, the other produces
 * drawing.
 */

/** Gather solids to cut, reporting what was skipped and why. */
async function getSolids(ctx: CommandContext, prompt: string): Promise<SolidEntity[] | null> {
  const sel = await ctx.getSelection({ prompt, useExisting: true });
  if (sel.kind !== "selection" || !sel.ids.length) return null;
  const solids: SolidEntity[] = [];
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

/** A world-space cutting plane, before it is expressed in any solid's frame. */
interface WorldPlane {
  normal: Point3;
  /** Distance from the WORLD origin along the normal. */
  offset: number;
}

/**
 * Ask for the cutting plane.
 *
 * §16.13 offers "three points, an object, the view plane, Z-axis, or XY/YZ/ZX of
 * the current UCS". Two are expressible today and they are the two a drafter
 * reaches for: a VERTICAL plane through a line drawn in plan — which is how you
 * say "cut the building along here" — and a HORIZONTAL one at a level, which is
 * how you say "cut it at the second floor". The rest wait on §16.3's UCS and on
 * being able to pick a point that is not on the construction plane (§16.6).
 */
async function getPlane(ctx: CommandContext): Promise<WorldPlane | null> {
  const first = await ctx.getPoint({
    prompt: t("slice.prompt.firstPoint"),
    keywords: ["Level"],
  });

  if (first.kind === "keyword") {
    const z = await ctx.getValue({
      prompt: t("slice.prompt.level", { current: fmtLen(ctx.drawing.currentElevation) }),
      defaultValue: ctx.drawing.currentElevation,
    });
    if (z.kind !== "value") return null;
    // Horizontal, normal up: the kept side is everything ABOVE, and the command
    // below offers the other one.
    return { normal: { x: 0, y: 0, z: 1 }, offset: z.value };
  }
  if (first.kind !== "point") return null;

  const second = await ctx.getPoint({
    prompt: t("slice.prompt.secondPoint"),
    basePoint: first.point,
    onPreview: (p, ghost) => ghost.line(first.point, p),
  });
  if (second.kind !== "point") return null;

  const dx = second.point.x - first.point.x;
  const dy = second.point.y - first.point.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) {
    ctx.echo(t("slice.refuse.samePoints"), "error");
    return null;
  }
  // VERTICAL through the two points: the in-plan perpendicular is the normal,
  // and it has no Z at all, which is what makes the plane stand up.
  const normal = { x: -dy / len, y: dx / len, z: 0 };
  return { normal, offset: normal.x * first.point.x + normal.y * first.point.y };
}

/** The plane, expressed in one solid's own local frame. */
function localise(plane: WorldPlane, solid: SolidEntity, flip: boolean): CutPlane {
  const s = flip ? -1 : 1;
  const cos = Math.cos(-solid.rotation);
  const sin = Math.sin(-solid.rotation);
  // The normal turns with the frame; the offset shifts by where the frame is.
  const n = {
    x: s * (plane.normal.x * cos - plane.normal.y * sin),
    y: s * (plane.normal.x * sin + plane.normal.y * cos),
    z: s * plane.normal.z,
  };
  const origin = { x: solid.at.x, y: solid.at.y, z: solid.elevation ?? 0 };
  const shift =
    plane.normal.x * origin.x + plane.normal.y * origin.y + plane.normal.z * origin.z;
  return { normal: n, offset: s * (plane.offset - shift) };
}

/**
 * SLICE — cut a solid with a plane and keep one side, or **Both** (§16.13).
 *
 * The result is a boolean-kind solid, because that is what it is: keeping one
 * side of a plane is intersecting the body with a half-space. It gets the whole
 * of §16.12's machinery for nothing — a graph edge to the body it was cut from,
 * a consumed source, and a mesh that re-cuts when that body changes. The
 * conventional SLICE is destructive; this one is not, and the difference is free.
 *
 * **Both is two slices with opposite normals**, not a third case. The kept side
 * is the side the stored normal points into, so the second half is the same
 * operation with the sign flipped.
 */
export const sliceCommand: CommandDef = {
  id: "draw3d.slice",
  title: "Slice",
  aliases: ["slice", "sl"],

  async run(ctx) {
    const solids = await getSolids(ctx, t("slice.prompt.selectSolids"));
    if (!solids) return;
    const plane = await getPlane(ctx);
    if (!plane) return;

    const side = await ctx.getPoint({
      prompt: t("slice.prompt.sideToKeep"),
      keywords: ["Both"],
    });
    if (side.kind === "cancelled") return;
    const both = side.kind === "keyword";
    // Which half the picked point falls in decides the sign, so "keep this side"
    // means what it says whichever way the two plane points were given.
    const keepFlipped =
      side.kind === "point" &&
      plane.normal.x * side.point.x + plane.normal.y * side.point.y < plane.offset;

    try {
      await loadKernel();
    } catch {
      ctx.echo(t("slice.refuse.kernelUnavailable"), "error");
      return;
    }

    const before: Entity[] = [];
    const after: Entity[] = [];
    let missed = 0;
    let emptied = 0;

    for (const solid of solids) {
      const origin = { x: solid.at.x, y: solid.at.y, z: solid.elevation ?? 0 };
      const faces = solidFacesOf(solid);
      const halves: CutPlane[] = both
        ? [localise(plane, solid, false), localise(plane, solid, true)]
        : [localise(plane, solid, keepFlipped)];

      const pieces: Entity[] = [];
      let failed = false;
      for (const cut of halves) {
        const outcome = evaluateSlice(faces, origin, cut);
        if (outcome.kind === "refused") {
          ctx.echo(t("slice.echo.nothingSliced", { reason: outcome.reason }), "error");
          return;
        }
        // A plane that misses the body leaves it as it was, and one that passes
        // outside it on the other side would remove all of it. Neither is an
        // error and neither is a slice — §16.12's own distinction, applied here.
        if (outcome.kind === "noop") {
          missed++;
          failed = true;
          break;
        }
        if (outcome.kind === "empty") {
          emptied++;
          failed = true;
          break;
        }
        const id = ctx.nextId();
        pieces.push({
          ...solid,
          id,
          primitive: {
            kind: "boolean",
            op: "slice",
            operandIds: [solid.id],
            targets: 1,
            plane: cut,
            mesh: outcome.mesh,
            plan: outcome.plan,
          },
        });
      }
      if (failed || !pieces.length) continue;

      before.push(solid);
      after.push(...pieces);
      // Consumed by the FIRST piece, as every operation solid's source is. Both
      // halves read the same body, and one of them has to own it.
      after.push({ ...solid, consumedBy: pieces[0].id });
    }

    if (missed) {
      ctx.echo(
        tPlural("slice.echo.missed", missed),
        "error",
      );
    }
    if (emptied) {
      ctx.echo(
        tPlural("slice.echo.emptied", emptied),
        "error",
      );
    }
    if (!after.length) return;

    ctx.modify(before, after, "Slice");
    const n = before.length;
    ctx.echo(
      tPlural(both ? "slice.echo.slicedBoth" : "slice.echo.sliced", n),
    );
  },
};

/**
 * SECTION — the 2D outline where a plane cuts a solid, left in the drawing as
 * geometry, with the solid untouched (§16.13).
 *
 * **The plane is horizontal, and that is a consequence rather than an omission.**
 * §16.1 made every 2D entity planar with an elevation, so a curve lying in a
 * VERTICAL plane is not expressible as Draft geometry at all — there is nowhere
 * to put it. A section at a LEVEL is expressible, and it is the one a drafter
 * wants most: it is a floor plan cut through the model.
 *
 * The result is a SNAPSHOT, on §16.14's terms: closed polylines that do not
 * follow the solid afterwards. Making them associative is the same merge problem
 * FLATSHOT records, and the honest first version says which it is.
 */
export const sectionCommand: CommandDef = {
  id: "draw3d.section",
  title: "Section",
  aliases: ["section", "sec"],

  async run(ctx) {
    const solids = await getSolids(ctx, t("section.prompt.selectSolids"));
    if (!solids) return;

    const z = await ctx.getValue({
      prompt: t("slice.prompt.level", { current: fmtLen(ctx.drawing.currentElevation) }),
      defaultValue: ctx.drawing.currentElevation,
    });
    if (z.kind !== "value") return;

    try {
      await loadKernel();
    } catch {
      ctx.echo(t("section.refuse.kernelUnavailable"), "error");
      return;
    }

    const drawn: Entity[] = [];
    let missed = 0;
    for (const solid of solids) {
      const origin = { x: solid.at.x, y: solid.at.y, z: solid.elevation ?? 0 };
      const loops = sectionAt(
        solidFacesOf(solid),
        origin,
        z.value,
      );
      if (!loops) {
        missed++;
        continue;
      }
      for (const loop of loops) {
        // The closing repeat goes: a closed polyline says it is closed with a
        // flag, and a repeated last vertex would draw a zero-length segment.
        const vertices = loop.slice(0, -1).map((q) => ({ x: q.x, y: q.y, bulge: 0 }));
        if (vertices.length < 3) continue;
        drawn.push({
          ...makePolyline(ctx.nextId(), vertices, true, ctx.drawing.activeLayer),
          // On the plane it was cut at, which is where the geometry actually is.
          elevation: z.value === 0 ? undefined : z.value,
        });
      }
    }

    if (missed) {
      ctx.echo(
        tPlural("section.echo.notReaching", missed),
        "error",
      );
    }
    if (!drawn.length) {
      ctx.echo(t("section.refuse.nothingAtLevel"), "error");
      return;
    }

    // ⚠ PLACED: the outlines are at the level they were cut at, in the world.
    // Stamped as new, a cut at level 0 was stored at ELEV, and on a tilted UCS
    // the outlines were given its normal and moved onto it
    // (fix/066-tilted-ucs-solids).
    ctx.commit(drawn, "Section", "placed");
    ctx.echo(
      tPlural("section.echo.drawn", drawn.length, { level: fmtLen(z.value) }),
    );
  },
};
