import { t } from "../../i18n/t";
import { makePolyline, type PolyVertex } from "../../engine/scene/entity";
import type { Point } from "../../engine/geometry/vec";
import type { CommandDef } from "../types";
import { noteTiltedPlane } from "../planeGuard";

/**
 * POLYGON (spec.md §5.11) — one of §15's twelve refusals, specified before being
 * built.
 *
 * **The result is a closed POLYLINE**, and §5.11 gives the reason: what a
 * drafter needs afterwards is to offset it, fillet its corners, hatch inside it
 * and grip-edit a vertex, and §5.2's polyline already does all four. It keeps no
 * memory of having been a polygon — the same choice RECTANG makes.
 */
export const MIN_SIDES = 3;
/** The conventional ceiling, and a real one: past it the vertices are closer than the line. */
export const MAX_SIDES = 1024;

/**
 * The vertices of a regular polygon.
 *
 * ⚠ **The radius point sets the ROTATION as well as the size** (§5.11). A
 * regular polygon has no other way to say which way up it is, so the first
 * vertex — or, circumscribed, the first edge MIDPOINT — lands where the drafter
 * pointed. A polygon that ignored the angle would come out square-on however it
 * was drawn, which is wrong for every hexagon anyone has ever drafted.
 */
export function polygonPoints(
  centre: Point,
  through: Point,
  sides: number,
  circumscribed: boolean,
): Point[] {
  const dx = through.x - centre.x;
  const dy = through.y - centre.y;
  const angle = Math.atan2(dy, dx);
  const reach = Math.hypot(dx, dy);
  // Circumscribed: the picked point is an edge MIDPOINT, so the circumradius is
  // longer than it by 1/cos(π/n) — and the first VERTEX sits half a step back
  // from the pick, which is what puts the flat where the drafter pointed.
  const step = (Math.PI * 2) / sides;
  const radius = circumscribed ? reach / Math.cos(step / 2) : reach;
  const first = circumscribed ? angle - step / 2 : angle;

  const out: Point[] = [];
  for (let i = 0; i < sides; i++) {
    const a = first + i * step;
    out.push({ x: centre.x + radius * Math.cos(a), y: centre.y + radius * Math.sin(a) });
  }
  return out;
}

/**
 * The vertices of a regular polygon given ONE EDGE.
 *
 * Built to the LEFT of the edge, counter-clockwise (§5.11), so two picks fully
 * determine it — the alternative is a third prompt asking which side, for a
 * question the drafter has already answered by which end they picked first.
 */
export function polygonFromEdge(a: Point, b: Point, sides: number): Point[] {
  const step = (Math.PI * 2) / sides;
  const out: Point[] = [a, b];
  let dir = Math.atan2(b.y - a.y, b.x - a.x);
  const side = Math.hypot(b.x - a.x, b.y - a.y);
  let cur = b;
  for (let i = 2; i < sides; i++) {
    // Each exterior turn is one step, to the LEFT.
    dir += step;
    cur = { x: cur.x + side * Math.cos(dir), y: cur.y + side * Math.sin(dir) };
    out.push(cur);
  }
  return out;
}

const asVertices = (points: readonly Point[]): PolyVertex[] =>
  points.map((p) => ({ x: p.x, y: p.y, bulge: 0 }));

export const polygonCommand: CommandDef = {
  id: "draw.polygon",
  title: "Polygon",
  aliases: ["polygon", "pol"],

  async run(ctx) {
    noteTiltedPlane(ctx, "plane.thing.polygon");

    const sidesRes = await ctx.getValue({
      prompt: t("polygon.prompt.sides"),
      defaultValue: 6,
      validate: (v) =>
        Number.isInteger(v) && v >= MIN_SIDES && v <= MAX_SIDES
          ? null
          : t("polygon.validate.sides", { min: MIN_SIDES, max: MAX_SIDES }),
    });
    if (sidesRes.kind !== "value") return;
    const sides = sidesRes.value;

    const first = await ctx.getPoint({
      prompt: t("polygon.prompt.center"),
      keywords: ["Edge"],
    });
    if (first.kind === "cancelled") return;

    let points: Point[];
    if (first.kind === "keyword") {
      const a = await ctx.getPoint({ prompt: t("polygon.prompt.edgeFirst") });
      if (a.kind !== "point") return;
      const b = await ctx.getPoint({
        prompt: t("polygon.prompt.edgeSecond"),
        basePoint: a.point,
      });
      if (b.kind !== "point") return;
      points = polygonFromEdge(a.point, b.point, sides);
    } else {
      const how = await ctx.getString({
        prompt: t("polygon.prompt.option"),
        keywords: ["Inscribed", "Circumscribed"],
        defaultValue: "Inscribed",
        validate: () => t("polygon.validate.option"),
      });
      if (how.kind === "cancelled") return;
      const word = how.kind === "keyword" ? how.keyword : how.value;
      const circumscribed = /^c/i.test(word);

      const through = await ctx.getPoint({
        // The two readings a drafter actually has: a bolt circle is inscribed,
        // an across-flats hexagon is circumscribed. Named at the prompt so the
        // radius means something before it is typed.
        prompt: circumscribed
          ? t("polygon.prompt.acrossFlats")
          : t("polygon.prompt.acrossCorners"),
        basePoint: first.point,
      });
      if (through.kind !== "point") return;
      points = polygonPoints(first.point, through.point, sides, circumscribed);
    }

    ctx.commit(
      [makePolyline(ctx.nextId(), asVertices(points), true, ctx.drawing.activeLayer)],
      "Polygon",
    );
    // ⚠ `{sides}-sided` is a compound adjective in English and a separate
    // phrase in French — one key, and the number is the only hole.
    ctx.echo(t("polygon.echo.drawn", { sides }));
  },
};
