import { makePolyline, type PolyVertex } from "../../engine/scene/entity";
import { t, tPlural } from "../../i18n/t";
import type { Point } from "../../engine/geometry/vec";
import type { CommandDef } from "../types";

/**
 * §5.12's BOUNDARY — a closed polyline round the region a click falls inside.
 *
 * **It is §7.6's search and deliberately not a second one.** `regionAt` is what
 * HATCH asks and what §16.11's bounded PRESSPULL asks; a third implementation
 * would be a third opinion about what a room is, and the three would disagree
 * the first time `HPGAPTOL` moved. The refusals are §7.6's own words for the
 * same reason — the two ways a room fails to enclose a point are the same two
 * whether the drafter is filling it, massing it or tracing it.
 *
 * ⚠ **The loops are committed WITHOUT a repeated closing point**, with the
 * polyline's `closed` flag carrying the last edge. That is the arrangement's own
 * convention (`region.ts` documents the seam), and it is the one a polyline
 * wants: closing the array as well would leave a zero-length segment at the
 * start of every boundary, which grips can select and OFFSET divides by.
 */
const asVertices = (points: readonly Point[]): PolyVertex[] =>
  points.map((p) => ({ x: p.x, y: p.y, bulge: 0 }));

export const boundaryCommand: CommandDef = {
  id: "draw.boundary",
  title: "Boundary",
  aliases: ["boundary", "bpoly"],

  async run(ctx) {
    const pick = await ctx.getPoint({ prompt: t("boundary.prompt.internalPoint") });
    if (pick.kind !== "point") return;

    const found = ctx.drawing.regionAt(pick.point);
    if ("refusal" in found) {
      ctx.echo(found.refusal, "error");
      return;
    }

    // ⚠ EVERY loop, not just the outer one. The search returns the containing
    // face plus the maximal faces strictly inside it, and a column standing in a
    // room is one of those — a boundary that enclosed it as though it were floor
    // would be wrong for both things a drafter does next, hatching and measuring.
    const polylines = found.loops.map((loop) =>
      makePolyline(ctx.nextId(), asVertices(loop), true, ctx.drawing.activeLayer),
    );

    // ONE step. A boundary and its islands describe one region, and half of that
    // is not a thing anybody wants back.
    ctx.commit(polylines, "Boundary");
    ctx.echo(tPlural("boundary.echo.created", polylines.length));
  },
};
