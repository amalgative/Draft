import { worldToScreen, type CameraState } from "../viewport/camera";
import { drawText } from "./textRenderer";
import { makeText } from "../scene/entity";
import type { DimensionEntity } from "../scene/entity";
import type { ArrowKind, DimStyle } from "../scene/dimStyle";
import type { DimGeometry } from "../dimension/types";
import type { TextStyle } from "../scene/textStyle";
import { closedFilledTriangle, dotRadius, openArrowPath, tickEnds } from "../dimension/arrowhead";

/**
 * Dimension rendering (spec.md §8.5).
 *
 * The composite geometry is computed elsewhere and arrives already resolved; this
 * only puts it on a canvas. Keeping the split means every fit and readability
 * rule is testable without a canvas, and the renderer has no decisions of its own
 * to get wrong.
 */

/** Draw one arrowhead with its tip AT `at`, pointing along `angle`. */
function drawArrow(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  at: { x: number; y: number },
  angle: number,
  kind: ArrowKind,
  worldSize: number,
  color: string,
): void {
  if (kind === "none") return;
  const size = worldSize * cam.scale;
  // Below a couple of pixels an arrowhead is an indistinct blob; drawing it costs
  // fill time and adds nothing.
  if (size < 2) return;

  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;

  /**
   * ⚠ The SHAPE is `arrowhead.ts`'s, in world coordinates, and only mapped to
   * the screen here — the plot and both writers take it from the same place.
   * Until 2026-09-24 this function drew its own copy in a rotated frame, and
   * the three copies agreed only because none had been changed.
   *
   * The body extends BACKWARD from the tip. Drawing it forward instead points
   * every arrowhead the opposite way — which still looks like a dimension, just
   * one whose arrows aim into the span rather than at the extension lines they
   * belong to.
   */
  const arrow = { at, angle, size: worldSize };
  const path = (points: { x: number; y: number }[]): void => {
    ctx.beginPath();
    points.forEach((p, i) => {
      const s = worldToScreen(cam, p.x, p.y);
      if (i === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    });
  };
  switch (kind) {
    case "closed-filled":
      path(closedFilledTriangle(arrow));
      ctx.closePath();
      ctx.fill();
      break;
    case "open":
      path(openArrowPath(arrow));
      ctx.stroke();
      break;
    case "tick":
      // The architectural slash: a stroke THROUGH the dimension line at 45°,
      // which is why it is its own kind rather than an arrow with odd parameters.
      path(tickEnds(arrow));
      ctx.stroke();
      break;
    case "dot": {
      const c = worldToScreen(cam, at.x, at.y);
      ctx.beginPath();
      ctx.arc(c.x, c.y, dotRadius(worldSize) * cam.scale, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }
  ctx.restore();
}

export function drawDimension(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  entity: DimensionEntity,
  geometry: DimGeometry,
  style: DimStyle,
  textStyle: TextStyle,
  color: string,
  lineWidthPx: number,
  /** §8.2's mask colour — see `RenderColors.canvasBackground`. */
  background?: string,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidthPx;
  // A dashed layer linetype must not dash the dimension's own lines: a dimension
  // is annotation, and reads as broken geometry if it inherits a dash pattern.
  ctx.setLineDash([]);

  ctx.beginPath();
  for (const [a, b] of [
    ...geometry.extensions,
    ...geometry.dimLine,
    ...geometry.centerMark,
  ]) {
    const p = worldToScreen(cam, a.x, a.y);
    const q = worldToScreen(cam, b.x, b.y);
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
  }
  // An angular dimension's line is an ARC (spec.md §8.6). Drawn in the same path
  // as the straight parts so one stroke covers the whole dimension.
  for (const arc of geometry.dimArcs) {
    const c = worldToScreen(cam, arc.center.x, arc.center.y);
    const r = arc.radius * cam.scale;
    if (r < 0.5) continue;
    // Angles are NEGATED and the sweep drawn clockwise, because screen Y is
    // flipped: a CCW world arc traces CW on the canvas.
    ctx.moveTo(
      c.x + r * Math.cos(-arc.startAngle),
      c.y + r * Math.sin(-arc.startAngle),
    );
    ctx.arc(c.x, c.y, r, -arc.startAngle, -arc.endAngle, true);
  }
  ctx.stroke();

  for (const arrow of geometry.arrows) {
    drawArrow(ctx, cam, arrow.at, arrow.angle, arrow.kind, arrow.size, color);
  }

  const t = geometry.text;
  if (t.content) {
    // Routed through the TEXT renderer rather than a second fillText path here, so
    // dimension text and drawing text share one set of rules for rotation, the
    // Y-flip and alignment — and cannot drift apart.
    drawText(
      ctx,
      cam,
      // §8.2's mask is a property of the DIMENSION, carried onto the synthetic
      // text the renderer builds — "MText and dimension text" are the two halves
      // of one sentence and this is where the second half is attached.
      makeText(entity.id, t.at, t.content, t.height, entity.layerId, {
        background: entity.background,
        rotation: t.rotation,
        styleId: style.textStyleId,
        hAlign: t.hAlign,
        vAlign: t.vAlign,
      }),
      textStyle,
      style.textColor ?? color,
      background,
    );
  }

  ctx.restore();
}
