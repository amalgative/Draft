import { t } from "../../i18n/t";
import { arcFrom3Points, bulgeFrom3Points } from "../../engine/geometry/arc";
import { isZero } from "../../engine/geometry/vec";
import { makePolyline, type PolyVertex } from "../../engine/scene/entity";
import type { CommandDef } from "../types";
import { ucsRectangle } from "../ucsRectangle";

/**
 * PLINE (spec.md §5.2) — ONE entity of line and arc spans, not a run of lines.
 *
 * Arc spans are stored as a bulge on the leading vertex, which is what lets a
 * single polyline carry curvature without a separate entity per segment.
 *
 * Contrast LINE, which commits each segment separately as it goes. A polyline is
 * one entity, so nothing can be committed until the user finishes — which means
 * the inline Undo keyword pops a pending vertex rather than erasing anything.
 */
export const polylineCommand: CommandDef = {
  id: "draw.polyline",
  title: "Polyline",
  aliases: ["pline", "pl"],

  async run(ctx) {
    const first = await ctx.getPoint({ prompt: t("polyline.prompt.start") });
    if (first.kind !== "point") return;

    const verts: PolyVertex[] = [{ x: first.point.x, y: first.point.y, bulge: 0 }];
    let arcMode = false;

    const commit = (closed: boolean) => {
      if (verts.length < 2) {
        ctx.echo(t("polyline.refuse.needTwo"), "error");
        return;
      }
      ctx.commit(
        [makePolyline(ctx.nextId(), verts, closed, ctx.drawing.activeLayer)],
        "Polyline",
      );
    };

    for (;;) {
      const prev = verts[verts.length - 1];

      if (arcMode) {
        // Arc span: the user gives a point ON the curve, then its end — the same
        // 3-point construction as ARC, converted to a bulge on `prev`.
        const through = await ctx.getPoint({
          prompt: t("polyline.prompt.arcPoint"),
          keywords: ["Line", "Close", "Undo"],
          basePoint: prev,
          onPreview: (p, ghost) => ghost.line(prev, p),
        });
        if (through.kind === "cancelled") {
          commit(false);
          return;
        }
        if (through.kind === "keyword") {
          if (through.keyword === "Line") arcMode = false;
          else if (through.keyword === "Close") {
            commit(true);
            return;
          } else if (through.keyword === "Undo") popVertex();
          continue;
        }

        const end = await ctx.getPoint({
          prompt: t("polyline.prompt.arcEnd"),
          basePoint: through.point,
          onPreview: (p, ghost) => {
            const arc = arcFrom3Points(prev, through.point, p);
            if (arc) ghost.circle(arc.center, arc.radius);
            ghost.polyline([prev, through.point, p]);
          },
        });
        if (end.kind !== "point") {
          commit(false);
          return;
        }

        const bulge = bulgeFrom3Points(prev, through.point, end.point);
        if (isZero(bulge)) {
          ctx.echo(t("polyline.note.collinearStraight"));
        }
        prev.bulge = bulge;
        verts.push({ x: end.point.x, y: end.point.y, bulge: 0 });
        continue;
      }

      const res = await ctx.getPoint({
        prompt: t("prompt.nextPoint"),
        keywords: ["Arc", "Close", "Undo"],
        basePoint: prev,
        onPreview: (p, ghost) => {
          ghost.line(prev, p);
          // Show the committed run too, so the shape reads while drawing.
          if (verts.length > 1) ghost.polyline(verts.map((v) => ({ x: v.x, y: v.y })));
        },
      });

      if (res.kind === "cancelled") {
        commit(false);
        return;
      }
      if (res.kind === "keyword") {
        if (res.keyword === "Arc") arcMode = true;
        else if (res.keyword === "Close") {
          commit(true);
          return;
        } else if (res.keyword === "Undo") popVertex();
        continue;
      }
      if (res.kind === "point") {
        const p = res.point;
        if (isZero(p.x - prev.x) && isZero(p.y - prev.y)) continue;
        verts.push({ x: p.x, y: p.y, bulge: 0 });
      }
    }

    function popVertex(): void {
      if (verts.length <= 1) {
        ctx.echo(t("polyline.refuse.nothingToUndo"), "error");
        return;
      }
      verts.pop();
      // The new last vertex leads no span yet, so clear any bulge it carried.
      verts[verts.length - 1].bulge = 0;
    }
  },
};

/**
 * RECTANG (spec.md §5.5).
 *
 * Creates a CLOSED POLYLINE with four vertices — there is no rectangle
 * primitive, which is why the result can be filleted, offset and exploded like
 * any other polyline.
 */
export const rectangleCommand: CommandDef = {
  id: "draw.rectangle",
  title: "Rectangle",
  aliases: ["rectang", "rec", "rectangle"],

  async run(ctx) {
    const first = await ctx.getPoint({ prompt: t("prompt.firstCorner") });
    if (first.kind !== "point") return;
    const a = first.point;

    // Square to the UCS's axes (`ucsRectangle`): the corners are typed in the
    // UCS, and on a frame turned within its plane the plane's own axes are not
    // its axes. ⚠ They were the plane's until fix/066-extrude-tilted: on a UCS
    // turned 30° in plan, `0,0` `4,2` drew a rectangle square to the WORLD.
    const corners = (b: { x: number; y: number }): PolyVertex[] =>
      ucsRectangle(ctx.drawing.ucs.current, a, b).corners.map((q) => ({ x: q.x, y: q.y, bulge: 0 }));

    const second = await ctx.getPoint({
      prompt: t("prompt.oppositeCorner"),
      basePoint: a,
      onPreview: (p, ghost) =>
        ghost.polyline(
          corners(p).map((v) => ({ x: v.x, y: v.y })),
          true,
        ),
    });
    if (second.kind !== "point") return;
    const b = second.point;

    // Valid geometry regardless of drag direction: the implied corners are
    // derived from the two picks, so all four quadrants work without special
    // cases (spec.md §5.5). Degenerate along the UCS's axes, where it is drawn.
    const sides = ucsRectangle(ctx.drawing.ucs.current, a, b);
    if (isZero(sides.along) || isZero(sides.across)) {
      ctx.echo(t("rectangle.refuse.degenerate"), "error");
      return;
    }

    ctx.commit(
      [makePolyline(ctx.nextId(), corners(b), true, ctx.drawing.activeLayer)],
      "Rectangle",
    );
  },
};
