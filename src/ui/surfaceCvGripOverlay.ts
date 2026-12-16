import type { Drawing } from "../engine/scene/drawing";
import type { Point3 } from "../engine/geometry/plane";
import { surfaceCvData, type SurfaceCvGrip } from "../engine/nurbs/surfaceCvGrips";

export interface PlacedCvGrip {
  readonly surfaceId: string;
  readonly grip: SurfaceCvGrip;
}

const MAX_CV_SURFACES = 4;

/**
 * Control vertices and control-polygon net edges for selected NURBS surfaces
 * (none while a command runs, capped at 4 selected surfaces).
 */
export function selectedSurfaceCvGrips(
  drawing: Drawing,
  busy: boolean,
): { readonly grips: readonly PlacedCvGrip[]; readonly edges: readonly [Point3, Point3][] } {
  if (busy) return { grips: [], edges: [] };
  const grips: PlacedCvGrip[] = [];
  const edges: [Point3, Point3][] = [];
  let n = 0;
  for (const id of drawing.selected) {
    const e = drawing.get(id);
    if (!e || e.type !== "surface" || !drawing.visible(e)) continue;
    if (++n > MAX_CV_SURFACES) return { grips: [], edges: [] };
    const data = surfaceCvData(e);
    for (const g of data.grips) grips.push({ surfaceId: id, grip: g });
    for (const edge of data.edges) edges.push(edge);
  }
  return { grips, edges };
}

/** The CV grip nearest a screen point within `px`, or null. */
export function cvGripUnder(
  grips: readonly PlacedCvGrip[],
  toScreen: (p: Point3) => { x: number; y: number },
  at: { x: number; y: number },
  px: number,
): PlacedCvGrip | null {
  let best: PlacedCvGrip | null = null;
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

/** Draw dashed control-polygon net lines and circular CV handles on canvas. */
export function paintSurfaceCvGrips(
  ctx: CanvasRenderingContext2D,
  data: { readonly grips: readonly PlacedCvGrip[]; readonly edges: readonly [Point3, Point3][] },
  toScreen: (p: Point3) => { x: number; y: number },
  color: string,
  netColor: string,
  gripSizePx = 8,
  gripStyle: "hollow" | "filled" = "filled",
  gripLineWidthPx = 1.5,
): void {
  if (data.grips.length === 0) return;
  ctx.save();
  if (data.edges.length > 0) {
    ctx.strokeStyle = netColor;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    for (const [a, b] of data.edges) {
      const sa = toScreen(a);
      const sb = toScreen(b);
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
  const r = Math.max(4, Math.min(24, gripSizePx)) * 0.5;
  for (const g of data.grips) {
    const s = toScreen(g.grip.at);
    ctx.beginPath();
    ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
    if (!hollow) ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}
