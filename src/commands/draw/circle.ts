import { t } from "../../i18n/t";
import { arcFrom3Points, circleFrom3Points } from "../../engine/geometry/arc";
import { filletBetween, filletCurveOf } from "../../engine/geometry/filletCurve";
import { dist, mid, type Point } from "../../engine/geometry/vec";
import {
  flatten,
  makeArc,
  makeCircle,
  type ArcEntity,
  type CircleEntity,
  type LineEntity,
} from "../../engine/scene/entity";
import { fmtLen } from "../format";
import { pickAtPlanePoint, requireSamePlane } from "../planeGuard";
import { pickTolerance } from "../pickTolerance";
import type { CommandContext, CommandDef } from "../types";

/**
 * CIRCLE (spec.md §5.3). Default mode is Center, Radius.
 *
 * The Diameter keyword is offered only AFTER a centre exists, matching other CAD
 * programs — before that there is nothing for a diameter to be measured from.
 */
export const circleCommand: CommandDef = {
  id: "draw.circle",
  title: "Circle",
  aliases: ["circle", "c"],

  async run(ctx) {
    const first = await ctx.getPoint({
      prompt: t("circle.prompt.center"),
      keywords: ["2Point", "3Point", "Ttr"],
    });

    if (first.kind === "keyword") {
      const made =
        first.keyword === "2Point"
          ? await circleByTwoPoints(ctx)
          : first.keyword === "3Point"
            ? await circleByThreePoints(ctx)
            : first.keyword === "Ttr"
              ? await circleByTtr(ctx)
              : null;
      if (made) {
        ctx.commit([makeCircle(ctx.nextId(), made.center, made.radius, ctx.drawing.activeLayer)], "Circle");
      }
      return;
    }
    if (first.kind !== "point") return;
    const center = first.point;

    // A DISTANCE request, not a point request: a typed number is the radius
    // outright, and a pick is measured from the centre. Using getPoint here would
    // make `CIRCLE 0,0 5` fail until the cursor happened to move, because a bare
    // number there is direct-distance entry and needs a direction.
    let diameterMode = false;
    for (;;) {
      const res = await ctx.getDistance({
        prompt: diameterMode ? t("circle.prompt.diameter") : t("circle.prompt.radius"),
        keywords: diameterMode ? ["Radius"] : ["Diameter"],
        basePoint: center,
        validate: (v) => (v > 0 ? null : t("circle.validate.radius")),
        onPreview: (d, p, ghost) => {
          ghost.circle(center, diameterMode ? d / 2 : d);
          ghost.line(center, p);
        },
      });
      if (res.kind === "cancelled") return;
      if (res.kind === "keyword") {
        diameterMode = res.keyword === "Diameter";
        continue;
      }
      const radius = diameterMode ? res.value / 2 : res.value;
      ctx.commit([makeCircle(ctx.nextId(), center, radius, ctx.drawing.activeLayer)], "Circle");
      return;
    }
  },
};

/**
 * A circle described by one of §5.3's alternate modes — the answer, not yet an
 * entity.
 *
 * ⚠⚠ **Shared with §16.10's CYLINDER and CONE**, whose base circle is described
 * "by the same circle modes as §5.3". The constructions below were private to
 * CIRCLE and committed a circle themselves; they now hand back the circle and
 * CIRCLE commits it, so the primitives take the very prompts, previews and
 * refusals CIRCLE does rather than a copy that could drift from them.
 */
export interface CircleAnswer {
  center: Point;
  radius: number;
}

/** Two points defining the diameter; the centre is their midpoint. */
export async function circleByTwoPoints(ctx: CommandContext): Promise<CircleAnswer | null> {
  const a = await ctx.getPoint({ prompt: t("circle.prompt.diaFirst") });
  if (a.kind !== "point") return null;
  const b = await ctx.getPoint({
    prompt: t("circle.prompt.diaSecond"),
    basePoint: a.point,
    onPreview: (p, ghost) => ghost.circle(mid(a.point, p), dist(a.point, p) / 2),
  });
  if (b.kind !== "point") return null;
  const radius = dist(a.point, b.point) / 2;
  if (radius <= 0) {
    ctx.echo(t("circle.refuse.coincident"), "error");
    return null;
  }
  return { center: mid(a.point, b.point), radius };
}

/** Three points on the perimeter — the circumcircle. */
export async function circleByThreePoints(ctx: CommandContext): Promise<CircleAnswer | null> {
  const a = await ctx.getPoint({ prompt: t("circle.prompt.p1") });
  if (a.kind !== "point") return null;
  const b = await ctx.getPoint({ prompt: t("circle.prompt.p2"), basePoint: a.point });
  if (b.kind !== "point") return null;
  const c = await ctx.getPoint({
    prompt: t("circle.prompt.p3"),
    basePoint: b.point,
    onPreview: (p, ghost) => {
      const circle = circleFrom3Points(a.point, b.point, p);
      if (circle) ghost.circle(circle.center, circle.radius);
    },
  });
  if (c.kind !== "point") return null;

  const circle = circleFrom3Points(a.point, b.point, c.point);
  if (!circle) {
    // Collinear points have no circumcircle; say so rather than emitting
    // something degenerate.
    ctx.echo(t("circle.refuse.collinearCircle"), "error");
    return null;
  }
  return { center: circle.center, radius: circle.radius };
}

/** A line, arc or circle the drafter picked to be tangent to, and where. */
type TangentPick = { entity: LineEntity | ArcEntity | CircleEntity; at: Point };

/**
 * Pick one object for **Ttr** to be tangent to. The object under the cursor is
 * highlighted as it is in FILLET, and the click is kept: it says WHICH of the
 * tangent circles is meant.
 */
async function pickTangent(ctx: CommandContext, prompt: string): Promise<TangentPick | null> {
  const tol = pickTolerance(ctx);
  const res = await ctx.getPoint({
    prompt,
    onPreview: (p, ghost) => {
      const hit = pickAtPlanePoint(ctx, p, tol);
      if (hit) for (const span of flatten(hit, 0.01)) ghost.polyline(span);
      ghost.marker(p);
    },
  });
  if (res.kind !== "point") return null;
  const hit = pickAtPlanePoint(ctx, res.point, tol);
  if (!hit) {
    ctx.echo(t("echo.nothingThere"), "error");
    return null;
  }
  // A tangent circle lies in ONE plane with what it touches — the loci that give
  // its centre are in-plane offsets — so the object has to be on the plane the
  // command is working in (§16.1), as FILLET's picks must.
  if (!requireSamePlane(ctx, [hit])) return null;
  if (hit.type !== "line" && hit.type !== "arc" && hit.type !== "circle") {
    ctx.echo(t("circle.refuse.notTangentable"), "error");
    return null;
  }
  return { entity: hit, at: res.point };
}

/**
 * **Ttr** — tangent, tangent, radius: the circle of a given radius tangent to
 * two lines, arcs or circles.
 *
 * ⚠⚠ **This is FILLET's solver, not a second one.** A fillet's circle is
 * exactly a circle of radius r tangent to two curves (`filletBetween`), chosen
 * by where the two were picked; Ttr is that circle without the trimming. An
 * ARC counts as its whole circle here, as the tangent may touch the circle
 * beyond the arc's ends — nothing is trimmed, so nothing has to be reached.
 *
 * Offered by CIRCLE (§5.3, owner 2026-10-19: "Add Ttr to CIRCLE") and by
 * §16.10's CYLINDER and CONE base circle (`getBaseCircle`) — the one function,
 * so the three cannot pick, preview or refuse differently.
 */
export async function circleByTtr(
  ctx: CommandContext,
  radiusPrompt: string = t("circle.prompt.radius"),
): Promise<CircleAnswer | null> {
  const first = await pickTangent(ctx, t("circle.prompt.tangent1"));
  if (!first) return null;
  const second = await pickTangent(ctx, t("circle.prompt.tangent2"));
  if (!second) return null;

  const solve = (r: number) =>
    filletBetween(filletCurveOf(first.entity), filletCurveOf(second.entity), first.at, second.at, r);
  const r = await ctx.getDistance({
    prompt: radiusPrompt,
    basePoint: second.at,
    validate: (v) => (v > 0 ? null : t("circle.validate.radius")),
    // The circle the radius under the cursor would make, when there is one.
    onPreview: (d, _p, ghost) => {
      const s = d > 0 ? solve(d) : null;
      if (s) ghost.circle(s.centre, d);
    },
  });
  if (r.kind !== "distance") return null;

  const sol = solve(r.value);
  if (!sol) {
    ctx.echo(t("circle.refuse.noTangentCircle", { radius: fmtLen(r.value) }), "error");
    return null;
  }
  return { center: sol.centre, radius: r.value };
}

/**
 * ARC (spec.md §5.4). Default mode is 3-Point: start, a point on the curve, end.
 *
 * The kernel resolves the sweep so the arc passes through the middle point rather
 * than taking the inverse path — the classic ARC failure.
 */
export const arcCommand: CommandDef = {
  id: "draw.arc",
  title: "Arc",
  aliases: ["arc", "a"],

  async run(ctx) {
    const start = await ctx.getPoint({ prompt: t("arc.prompt.start") });
    if (start.kind !== "point") return;

    const second = await ctx.getPoint({
      prompt: t("arc.prompt.second"),
      basePoint: start.point,
      onPreview: (p, ghost) => ghost.line(start.point, p),
    });
    if (second.kind !== "point") return;

    const end = await ctx.getPoint({
      prompt: t("arc.prompt.end"),
      basePoint: second.point,
      onPreview: (p, ghost) => {
        const arc = arcFrom3Points(start.point, second.point, p);
        if (arc) ghost.polyline([start.point, second.point, p]);
        if (arc) ghost.circle(arc.center, arc.radius);
      },
    });
    if (end.kind !== "point") return;

    const arc = arcFrom3Points(start.point, second.point, end.point);
    if (!arc) {
      ctx.echo(t("circle.refuse.collinearArc"), "error");
      return;
    }
    ctx.commit([makeArc(ctx.nextId(), arc, ctx.drawing.activeLayer)], "Arc");
  },
};
