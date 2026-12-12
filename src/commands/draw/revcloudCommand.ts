import { t, tPlural } from "../../i18n/t";
import { makePolyline } from "../../engine/scene/entity";
import { rectanglePath, revisionCloud } from "../../engine/geometry/revcloud";
import { profileLoop } from "../../engine/scene/profile";
import type { Point } from "../../engine/geometry/vec";
import type { CommandContext, CommandDef } from "../types";
import { inUcsAxes } from "../ucsRectangle";

/**
 * REVCLOUD (spec.md §5.13) — a revision cloud, the mark that says *this changed*.
 *
 * ⚠⚠ **It makes a POLYLINE WITH BULGES, not a new entity type** — see
 * `revcloud.ts`. §5.2's polyline already renders, hits, snaps, plots, exports
 * and grip-edits, and a `revcloud` entity would need every one of those written
 * again to draw a shape the drawing can already hold.
 *
 * ⚠ **Two ways in, and no more.** A rectangle by two corners is the one every
 * drafter reaches for; `Object` clouds something already drawn, which is the
 * other half — a circle round a detail, a polyline round a room. The conventional
 * freehand and polygonal modes are a third and fourth way to say the same thing
 * and are not built.
 */
export const revcloudCommand: CommandDef = {
  id: "draw.revcloud",
  title: "Revision Cloud",
  aliases: ["revcloud"],

  async run(ctx) {
    /**
     * ⚠ **The arc length is asked FIRST and defaulted**, because it is the one
     * answer that depends on the drawing's scale rather than on the pick. A
     * cloud with 5mm scallops on a site plan is a fuzzy line; the drafter has to
     * be able to say so before they start pointing.
     */
    const lengthRes = await ctx.getValue({
      prompt: t("revcloud.prompt.arcLength", { size: String(DEFAULT_ARC) }),
      defaultValue: DEFAULT_ARC,
      // ⚠ VALIDATED at the prompt rather than refused after: a zero or negative
      // scallop is a thing to say while the drafter can still type another one.
      validate: (v) => (v > 0 ? null : t("revcloud.refuse.arcLength")),
    });
    if (lengthRes.kind !== "value") return;
    const arcLength = lengthRes.value;

    const first = await ctx.getPoint({
      prompt: t("revcloud.prompt.firstCorner"),
      keywords: ["Object"],
    });

    let path: Point[] | null = null;
    if (first.kind === "keyword") {
      path = await pathFromObject(ctx);
    } else if (first.kind === "point") {
      // Square to the UCS's axes, as RECTANGLE is (`ucsRectangle`): the corners
      // are typed in the UCS. ⚠ Square to the PLANE's until fix/066-extrude-tilted.
      const rect = (a: Point, b: Point) =>
        inUcsAxes(ctx.drawing.ucs.current, [a, b], ([p, q]) => rectanglePath(p, q));
      const second = await ctx.getPoint({
        prompt: t("revcloud.prompt.oppositeCorner"),
        basePoint: first.point,
        // The rectangle the cloud will follow, so the size is chosen by eye.
        onPreview: (p, ghost) => ghost.polyline([...rect(first.point, p), rect(first.point, p)[0]]),
      });
      if (second.kind !== "point") return;
      path = rect(first.point, second.point);
    }
    if (!path) return;

    const vertices = revisionCloud(path, arcLength);
    if (!vertices.length) {
      // ⚠ Reachable: an arc length longer than the whole perimeter, or a
      // degenerate rectangle from two picks at the same place. Saying so beats a
      // command that ran and drew nothing.
      ctx.echo(t("revcloud.refuse.tooSmall"), "error");
      return;
    }

    const cloud = makePolyline(ctx.nextId(), vertices, true, ctx.drawing.activeLayer);
    ctx.commit([cloud], "Revision cloud");
    ctx.echo(tPlural("revcloud.echo.drawn", vertices.length));
  },
};

/** A sensible scallop for a drawing nobody has told us the scale of. */
const DEFAULT_ARC = 15;

/**
 * The outline of an object already drawn, for `Object` mode.
 *
 * ⚠⚠ **It reads the object's PATH, it does not consume it.** The conventional REVCLOUD
 * erases the source; Draft leaves it, because the two are different marks —
 * §7.6's hatch does not eat its boundary either, and a drafter who clouded the
 * wrong circle should not have lost the circle.
 */
async function pathFromObject(ctx: CommandContext): Promise<Point[] | null> {
  const sel = await ctx.getSelection({
    prompt: t("revcloud.prompt.object"),
    useExisting: true,
  });
  if (sel.kind !== "selection" || !sel.ids.length) return null;
  if (sel.ids.length > 1) {
    // ⚠ ONE object. Clouding several at once would have to decide whether that
    // means one cloud round all of them or one each, and both readings are
    // defensible — so it asks rather than guessing.
    ctx.echo(t("revcloud.refuse.oneObject"), "error");
    return null;
  }
  const e = ctx.drawing.get(sel.ids[0]);
  if (!e) return null;
  /**
   * ⚠ `profileLoop` — the SAME reader `EXTRUDE` uses to turn an object into a
   * closed outline, tessellation and all. A second "what is this object's
   * outline" would answer differently for an ellipse or a spline the day either
   * changed, and this one already refuses what cannot be a loop.
   */
  const path = profileLoop(e);
  if (!path || path.length < 3) {
    ctx.echo(t("revcloud.refuse.notClosed"), "error");
    return null;
  }
  return path;
}
