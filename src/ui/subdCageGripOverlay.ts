import type { Drawing } from "../engine/scene/drawing";
import {
  subdCageGripData,
  type SubdCageEdge,
  type SubdCageGrip,
} from "../engine/nurbs/subdCageGrips";
import { isSubdSurface } from "../engine/nurbs/subd";

export interface PlacedSubdGrip {
  readonly surfaceId: string;
  readonly grip: SubdCageGrip;
}

const MAX_SUBD_SURFACES = 4;

/**
 * Control-cage vertices and edges for selected SubD surfaces (empty while a
 * command runs, capped at 4 selected SubD surfaces).
 */
export function selectedSubdCageGrips(
  drawing: Drawing,
  busy: boolean,
): { readonly grips: readonly PlacedSubdGrip[]; readonly edges: readonly SubdCageEdge[] } {
  if (busy) return { grips: [], edges: [] };
  const grips: PlacedSubdGrip[] = [];
  const edges: SubdCageEdge[] = [];
  let n = 0;
  for (const id of drawing.selected) {
    const e = drawing.get(id);
    if (!e || !drawing.visible(e) || !isSubdSurface(e)) continue;
    if (++n > MAX_SUBD_SURFACES) return { grips: [], edges: [] };
    const data = subdCageGripData(e);
    for (const g of data.grips) grips.push({ surfaceId: id, grip: g });
    for (const edge of data.edges) edges.push(edge);
  }
  return { grips, edges };
}

/** The SubD cage vertex grip nearest a screen point within `px`, or null. */
export function subdGripUnder(
  grips: readonly PlacedSubdGrip[],
  toScreen: (p: { x: number; y: number; z: number }) => { x: number; y: number },
  at: { x: number; y: number },
  px: number,
): PlacedSubdGrip | null {
  let best: PlacedSubdGrip | null = null;
  let bestD = px;
  for (const g of grips) {
    const s = toScreen(g.grip.at);
    const d = Math.hypot(s.x - at.x, s.y - at.y);
    if (d <= bestD) {
      bestD = d;
      best = g;
    }
  }
  return best;
}

/** Draw control-cage wireframe (highlighting creased edges) and diamond vertex handles. */
export function paintSubdCageGrips(
  ctx: CanvasRenderingContext2D,
  data: { readonly grips: readonly PlacedSubdGrip[]; readonly edges: readonly SubdCageEdge[] },
  toScreen: (p: { x: number; y: number; z: number }) => { x: number; y: number },
  color: string,
  netColor: string,
  creaseColor: string,
  gripSizePx = 8,
  gripStyle: "hollow" | "filled" = "filled",
  gripLineWidthPx = 1.5,
): void {
  if (data.grips.length === 0) return;
  ctx.save();

  const smoothEdges: SubdCageEdge[] = [];
  const creasedEdges: SubdCageEdge[] = [];
  for (const edge of data.edges) {
    if (edge.crease > 0) creasedEdges.push(edge);
    else smoothEdges.push(edge);
  }

  if (smoothEdges.length > 0) {
    ctx.strokeStyle = netColor;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    for (const edge of smoothEdges) {
      const sa = toScreen(edge.a);
      const sb = toScreen(edge.b);
      ctx.moveTo(sa.x, sa.y);
      ctx.lineTo(sb.x, sb.y);
    }
    ctx.stroke();
  }

  if (creasedEdges.length > 0) {
    ctx.strokeStyle = creaseColor;
    ctx.lineWidth = 1.75;
    ctx.setLineDash([]);
    ctx.beginPath();
    for (const edge of creasedEdges) {
      const sa = toScreen(edge.a);
      const sb = toScreen(edge.b);
      ctx.moveTo(sa.x, sa.y);
      ctx.lineTo(sb.x, sb.y);
    }
    ctx.stroke();
  }

  const hollow = gripStyle === "hollow";
  ctx.setLineDash([]);
  ctx.fillStyle = color;
  ctx.strokeStyle = hollow ? color : netColor;
  ctx.lineWidth = hollow ? Math.max(1, Math.min(4, gripLineWidthPx)) : 1.25;
  const r = Math.max(4, Math.min(24, gripSizePx)) * 0.5625;
  for (const g of data.grips) {
    const s = toScreen(g.grip.at);
    ctx.beginPath();
    ctx.moveTo(s.x, s.y - r);
    ctx.lineTo(s.x + r, s.y);
    ctx.lineTo(s.x, s.y + r);
    ctx.lineTo(s.x - r, s.y);
    ctx.closePath();
    if (!hollow) ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}
