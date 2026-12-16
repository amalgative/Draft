import { worldToScreen, type CameraState, type Point } from "../viewport/camera";
import { snapLabel, type SnapCandidate, type SnapKind } from "../snap/snap";

/**
 * Snap markers and the tracking vector (spec.md §2.5, §2.4).
 *
 * Each snap type gets a DISTINCT glyph, not just a highlight. That is what lets a
 * drafter confirm at a glance that they are about to grab an endpoint rather than
 * a midpoint — the whole point of the feedback. Markers are drawn at a fixed
 * SCREEN size on a world anchor, so they neither shrink nor swell with zoom.
 */
export const DEFAULT_SNAP_MARKER_PX = 9;
const MIN_SNAP_MARKER_PX = 5;
const MAX_SNAP_MARKER_PX = 28;

function clampSnapSize(sizePx: number): number {
  return Math.max(MIN_SNAP_MARKER_PX, Math.min(MAX_SNAP_MARKER_PX, sizePx));
}

function glyph(
  ctx: CanvasRenderingContext2D,
  kind: SnapKind,
  x: number,
  y: number,
  size = DEFAULT_SNAP_MARKER_PX,
): void {
  const h = size / 2;
  ctx.beginPath();
  switch (kind) {
    case "endpoint":
      // Square.
      ctx.rect(x - h, y - h, size, size);
      break;
    case "midpoint":
      // Triangle.
      ctx.moveTo(x, y - h);
      ctx.lineTo(x + h, y + h);
      ctx.lineTo(x - h, y + h);
      ctx.closePath();
      break;
    case "center":
      ctx.arc(x, y, h, 0, Math.PI * 2);
      break;
    case "quadrant":
      // Diamond.
      ctx.moveTo(x, y - h);
      ctx.lineTo(x + h, y);
      ctx.lineTo(x, y + h);
      ctx.lineTo(x - h, y);
      ctx.closePath();
      break;
    case "node":
      // Circle with a cross.
      ctx.arc(x, y, h, 0, Math.PI * 2);
      ctx.moveTo(x - h, y);
      ctx.lineTo(x + h, y);
      ctx.moveTo(x, y - h);
      ctx.lineTo(x, y + h);
      break;
    case "insert":
      // Two boxes sharing a corner, which is the conventional insertion glyph and
      // therefore the one a drafter already reads without thinking (§0.1's
      // familiarity principle). Distinct from Endpoint's single square at a
      // glance, which is the point of a marker.
      ctx.rect(x - h, y - h, h, h);
      ctx.rect(x, y, h, h);
      break;
    case "intersection":
      // X.
      ctx.moveTo(x - h, y - h);
      ctx.lineTo(x + h, y + h);
      ctx.moveTo(x + h, y - h);
      ctx.lineTo(x - h, y + h);
      break;
    case "apparent":
      // An X inside a BOX, which is the conventional apparent-intersection glyph and
      // therefore the one a drafter already reads. §16.6 requires it to be
      // "visually distinct from a true Intersection so the two are never
      // confused", and the box is that difference at a glance: the X says where,
      // the box says only in this view.
      ctx.moveTo(x - h, y - h);
      ctx.lineTo(x + h, y + h);
      ctx.moveTo(x + h, y - h);
      ctx.lineTo(x - h, y + h);
      ctx.rect(x - h, y - h, size, size);
      break;
    case "perpendicular":
      // Right-angle symbol.
      ctx.moveTo(x - h, y - h);
      ctx.lineTo(x - h, y + h);
      ctx.lineTo(x + h, y + h);
      ctx.moveTo(x - h, y + 1);
      ctx.lineTo(x - 1, y + 1);
      ctx.lineTo(x - 1, y + h);
      break;
    case "tangent":
      // Circle with a tangent line across its top.
      ctx.arc(x, y + 1, h - 1, 0, Math.PI * 2);
      ctx.moveTo(x - h, y - h);
      ctx.lineTo(x + h, y - h);
      break;
    case "extension":
      // A short dashed lead-in with a plus at its far end, which is the
      // conventional extension glyph. It has to read as "this point is NOT on
      // anything" — every other glyph in this alphabet marks a place where geometry
      // is, and this one marks a place where it would be if the curve went on.
      ctx.moveTo(x - h, y);
      ctx.lineTo(x - 1, y);
      ctx.moveTo(x + 1, y - h);
      ctx.lineTo(x + 1, y + h);
      ctx.moveTo(x + 1 - h / 2, y);
      ctx.lineTo(x + 1 + h / 2, y);
      break;
    case "gcenter":
      /**
       * A TRIANGLE WITH AN INSCRIBED CIRCLE — "the centre of an area", which is
       * literally what the snap finds.
       *
       * ⚠ It has to be distinguishable from BOTH of its neighbours in this
       * alphabet, and each half alone collides with one: a plain triangle is
       * Midpoint and a plain circle is Centre. Only the pair is unambiguous, and
       * on the one shape where the two snaps coincide — a circle — a drafter
       * seeing the wrong glyph would never find out. The inner radius is a little
       * under half so the two strokes stay apart at nine pixels.
       */
      ctx.moveTo(x, y - h);
      ctx.lineTo(x + h, y + h);
      ctx.lineTo(x - h, y + h);
      ctx.closePath();
      ctx.moveTo(x + h * 0.42, y + h * 0.22);
      ctx.arc(x, y + h * 0.22, h * 0.42, 0, Math.PI * 2);
      break;
    case "parallel":
      // TWO SHORT PARALLEL STROKES — the conventional parallel glyph, and the one
      // shape in this alphabet that says a DIRECTION rather than a place. It has
      // to, because the point it marks is not on anything: what a drafter is
      // confirming is which line they are running along, not what they have hit.
      ctx.moveTo(x - h, y - h * 0.45);
      ctx.lineTo(x + h, y - h * 0.45);
      ctx.moveTo(x - h, y + h * 0.55);
      ctx.lineTo(x + h, y + h * 0.55);
      break;
    case "nearest":
      // Hourglass.
      ctx.moveTo(x - h, y - h);
      ctx.lineTo(x + h, y - h);
      ctx.lineTo(x - h, y + h);
      ctx.lineTo(x + h, y + h);
      ctx.closePath();
      break;
  }
  ctx.stroke();
}

export function drawSnapMarker(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  snap: SnapCandidate,
  color: string,
  showLabel = true,
  sizePx = DEFAULT_SNAP_MARKER_PX,
): void {
  const p = worldToScreen(cam, snap.point.x, snap.point.y);
  drawSnapMarkerAt(ctx, p, snap.kind, color, showLabel, sizePx);
}

/**
 * The same marker, at a position already in SCREEN pixels.
 *
 * The 3D pane's half of §16.6: a snap there is a point in space, projected by the
 * pane's own camera, so there is no `CameraState` to hand over — but the glyph
 * vocabulary must be the SAME one. A drafter reading a square as Endpoint in one
 * pane and having to learn a second alphabet in the other would be §2.5's feedback
 * rule broken twice over.
 */
export function drawSnapMarkerAt(
  ctx: CanvasRenderingContext2D,
  p: { x: number; y: number },
  kind: SnapKind,
  color: string,
  showLabel = true,
  sizePx = DEFAULT_SNAP_MARKER_PX,
): void {
  const size = clampSnapSize(sizePx);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.5, size * 0.16);
  ctx.setLineDash([]);
  glyph(ctx, kind, p.x, p.y, size);

  if (showLabel) {
    const text = snapLabel(kind);
    ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
    const w = ctx.measureText(text).width;
    const bx = p.x + size;
    const by = p.y - size - 16;
    ctx.fillStyle = "rgba(0,0,0,0.72)";
    ctx.fillRect(bx, by, w + 8, 16);
    ctx.fillStyle = color;
    ctx.fillText(text, bx + 4, by + 12);
  }
  ctx.restore();
}

/**
 * §2.5's EXTENSION lead-line: dashed, from the ACQUIRED endpoint to the snapped
 * point.
 *
 * ⚠ **A segment, not the infinite ray `drawTrackingVector` draws.** A tracking
 * vector says "you are locked to this direction"; this says "this point is the
 * continuation of THAT curve, from THERE" — and the origin is the whole message,
 * because an extension point is out in empty space where nothing else explains
 * where it came from. Drawn past neither end for the same reason: the part of the
 * line that matters is exactly the gap between the geometry and the point.
 */
export function drawExtensionLead(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  from: Point,
  to: Point,
  color: string,
): void {
  const a = worldToScreen(cam, from.x, from.y);
  const b = worldToScreen(cam, to.x, to.y);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.restore();
}

/**
 * The polar/ortho tracking vector — a dashed ray from the base point through the
 * locked direction, extended past the cursor so the alignment reads clearly.
 */
export function drawTrackingVector(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  base: Point,
  angle: number,
  color: string,
  lengthPx = 4000,
): void {
  const a = worldToScreen(cam, base.x, base.y);
  // Screen Y is flipped, so a world CCW angle descends on the canvas.
  drawTrackingVectorAt(ctx, a, { x: Math.cos(angle), y: -Math.sin(angle) }, color, lengthPx);
}

/**
 * The same vector from a screen position and a screen DIRECTION.
 *
 * §16.6's rule 3 has no world angle to give: the axis it locks to is a direction
 * in space, and what a drafter has to see is that direction's PROJECTION — the
 * line they are visibly dragging along. The 2D case above passes its own angle
 * through here so both panes draw one dashed line, from one piece of code.
 */
export function drawTrackingVectorAt(
  ctx: CanvasRenderingContext2D,
  a: { x: number; y: number },
  dir: { x: number; y: number },
  color: string,
  lengthPx = 4000,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  const dx = dir.x;
  const dy = dir.y;
  ctx.moveTo(a.x - dx * lengthPx, a.y - dy * lengthPx);
  ctx.lineTo(a.x + dx * lengthPx, a.y + dy * lengthPx);
  ctx.stroke();
  ctx.restore();
}
