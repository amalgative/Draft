import { DEFAULT_APPEARANCE, type Entity, type PolyVertex, type RegionEntity } from "../../engine/scene/entity";
import { t, tPlural } from "../../i18n/t";
import { selfIntersections } from "../../engine/scene/regionSelfIntersect";
import type { CommandDef } from "../types";

/**
 * §5.14's REGION — turn closed shapes into AREAS.
 *
 * ⚠⚠ **This is the creation door, and it needs no boolean engine.** UNION,
 * SUBTRACT and INTERSECT are what a region is FOR, and they are not built; this
 * command is what makes one exist, and an entity type nothing can create is the
 * built-and-unreachable shape this repository has recorded ten times. So the door
 * lands with the type rather than after it.
 *
 * ⚠ **It CONSUMES its sources**, as the conventional REGION does: the closed
 * polyline becomes the region rather than sitting underneath it. Leaving both
 * would put two objects where the drafter sees one outline, and the second is
 * selectable, plottable and exportable while looking like nothing.
 *
 * ⚠⚠ **Only shapes whose boundary Draft can hold EXACTLY are accepted.** A
 * `PolyVertex` loop carries lines and circular arcs, so a closed polyline and a
 * circle convert with nothing lost. An ellipse or a closed spline would have to
 * be tessellated, and a region silently standing in for the curve the drafter
 * drew is the wrong trade to make quietly — §13.2's rule is that an
 * approximation is reported, and the honest report here is a refusal until the
 * loop can hold the curve.
 */

/** A full circle as two semicircular spans — the LWPOLYLINE convention. */
const circleLoop = (cx: number, cy: number, r: number): PolyVertex[] => [
  { x: cx - r, y: cy, bulge: 1 },
  { x: cx + r, y: cy, bulge: 1 },
];

/**
 * The loop a source entity contributes, or a reason it cannot.
 *
 * ⚠ A REASON rather than a boolean, the same shape `profileRefusal` takes and for
 * the same argument: a refusal a drafter cannot act on is barely better than a
 * silent one, and "some of what you picked was skipped" is exactly the message
 * that leaves them guessing which.
 */
export function regionLoopOf(e: Entity): { loop: PolyVertex[] } | { refusal: string } {
  switch (e.type) {
    case "circle":
      return { loop: circleLoop(e.center.x, e.center.y, e.radius) };
    case "polyline":
      if (!e.closed) return { refusal: t("region.refuse.openPolyline") };
      // ⚠ Two vertices can still bound an area — a circle written as two bulged
      // semicircles is exactly that shape — so the floor is 2, not 3.
      if (e.vertices.length < 2) return { refusal: t("region.refuse.degenerate") };
      {
        const loop = e.vertices.map((v) => ({ x: v.x, y: v.y, bulge: v.bulge }));
        /**
         * ⚠⚠ **A crossing boundary is refused HERE, not left to a boolean.**
         * A loop that meets itself has no consistent inside, so its area
         * depends on which winding rule happens to run — and that answer
         * would then travel silently into AREA, MASSPROP and every boolean
         * taken against it. Draft had no such check anywhere: of 34 closed
         * loops taken from three production drawings, two are this shape and
         * this command accepted one of them.
         *
         * ⚠ Only the polyline branch needs it. A circle cannot cross itself,
         * and the other branches refuse before a loop exists.
         */
        const crossings = selfIntersections(loop);
        if (crossings.length > 0)
          return {
            refusal: tPlural("region.refuse.selfIntersecting", crossings.length, {
              count: crossings.length,
            }),
          };
        return { loop };
      }
    case "ellipse":
    case "spline":
      return { refusal: t("region.refuse.approximate") };
    default:
      return { refusal: t("region.refuse.notClosed") };
  }
}

export const regionCommand: CommandDef = {
  id: "draw.region",
  title: "Region",
  aliases: ["region", "reg"],

  async run(ctx) {
    const sel = await ctx.getSelection({ prompt: t("region.prompt.select"), useExisting: true });
    if (sel.kind === "cancelled" || !sel.ids.length) return;

    const made: RegionEntity[] = [];
    const consumed: string[] = [];
    // ⚠ The FIRST refusal, not a tally. A drafter who window-selected a room gets
    // one sentence naming the reason, where "6 objects were skipped" would send
    // them hunting through six.
    let refusal: string | null = null;

    for (const id of sel.ids) {
      const e = ctx.drawing.get(id);
      if (!e) continue;
      const got = regionLoopOf(e);
      if ("refusal" in got) {
        refusal ??= got.refusal;
        continue;
      }
      made.push({
        id: ctx.nextId(),
        layerId: e.layerId,
        ...DEFAULT_APPEARANCE,
        type: "region",
        // ⚠ One loop. Holes come from SUBTRACT, not from picking two circles —
        // "the small one is inside the big one" is a boolean, and guessing it
        // from containment would make REGION a boolean nobody asked to run.
        loops: [got.loop],
      });
      consumed.push(id);
    }

    if (!made.length) {
      ctx.echo(refusal ?? t("region.refuse.notClosed"), "error");
      return;
    }

    // ⚠ Erase FIRST and only commit if it was allowed. §17.4 refuses edits to
    // generated geometry at this seam, and committing regions over sources that
    // survived would leave the drawing holding both.
    if (!ctx.erase(consumed)) return;
    ctx.commit(made, "Region");

    ctx.echo(tPlural("region.echo.made", made.length, { count: made.length }));
    // ⚠ Reported AFTER the success line rather than instead of it: some of the
    // selection did convert, and a drafter needs both facts.
    if (refusal) ctx.echo(refusal, "error");
  },
};
