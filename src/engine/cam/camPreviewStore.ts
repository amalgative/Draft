import type { Point } from "../geometry/vec";
import type { PolyVertex } from "../scene/entity";
import type { CameraState } from "../viewport/camera";
import { worldToScreen } from "../viewport/camera";
import { sampleCamSimulation, stockRectOf, type CamSimTimeline } from "./camSimulation";
import type { FdmSlicedLayer } from "./fdmSlicer";

export interface FdmPreviewData {
  readonly layers: readonly FdmSlicedLayer[];
  readonly maxLayer: number;
  readonly bedX: number;
  readonly bedY: number;
  readonly bedZ: number;
}

export interface CamPreviewLead {
  readonly from: Point;
  readonly to: Point;
}

export interface CamPreviewTabMarker {
  readonly start: Point;
  readonly end: Point;
}

export interface CamPreviewPath {
  readonly vertices: readonly PolyVertex[];
  readonly closed: boolean;
  readonly role: "part" | "hole" | "open" | "pocket";
}

export interface CamPreviewData {
  readonly paths: readonly CamPreviewPath[];
  readonly rapids: readonly { readonly from: Point; readonly to: Point }[];
  readonly leadIns: readonly CamPreviewLead[];
  readonly tabs: readonly CamPreviewTabMarker[];
  readonly drillPoints?: readonly Point[];
  readonly mode: "profile" | "pocket" | "drill";
  readonly simulation?: {
    readonly timeline: CamSimTimeline;
    readonly progress: number;
  };
  readonly show3dStock?: boolean;
  readonly fdmPreview?: FdmPreviewData;
}

let activePreview: CamPreviewData | null = null;
const listeners = new Set<() => void>();

export function getCamPreview(): CamPreviewData | null {
  return activePreview;
}

export function setCamPreview(preview: CamPreviewData | null): void {
  activePreview = preview;
  for (const fn of listeners) fn();
}

export function clearCamPreview(): void {
  if (!activePreview) return;
  activePreview = null;
  for (const fn of listeners) fn();
}

export function subscribeCamPreview(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function tracePolySpan(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  a: PolyVertex,
  b: PolyVertex,
): void {
  const sa = worldToScreen(cam, a.x, a.y);
  const sb = worldToScreen(cam, b.x, b.y);
  if (Math.abs(a.bulge) <= 1e-6) {
    ctx.lineTo(sb.x, sb.y);
    return;
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const chord = Math.hypot(dx, dy);
  if (chord <= 1e-9) return;
  const factor = (1 / a.bulge - a.bulge) / 2;
  const cx = (a.x + b.x) / 2 - dy * factor / 2;
  const cy = (a.y + b.y) / 2 + dx * factor / 2;
  const radiusWorld = Math.hypot(a.x - cx, a.y - cy);
  const sc = worldToScreen(cam, cx, cy);
  const rPx = Math.hypot(sa.x - sc.x, sa.y - sc.y);
  if (!Number.isFinite(rPx) || rPx <= 0 || radiusWorld <= 1e-9) {
    ctx.lineTo(sb.x, sb.y);
    return;
  }
  const startA = Math.atan2(sa.y - sc.y, sa.x - sc.x);
  const endA = Math.atan2(sb.y - sc.y, sb.x - sc.x);
  // Screen Y is inverted vs world Y: world CCW (bulge > 0) sweeps anticlockwise in screen coords when Y flips.
  ctx.arc(sc.x, sc.y, rPx, startA, endA, a.bulge > 0);
}

/** Draw transient CAM rapid, cut, lead-in, and holding-tab markers on the 2D interaction canvas. */
export function drawCamPreview(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  preview: CamPreviewData,
): void {
  ctx.save();

  // Rapid moves (dashed amber).
  if (preview.rapids.length > 0) {
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 1.25;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    for (const r of preview.rapids) {
      const a = worldToScreen(cam, r.from.x, r.from.y);
      const b = worldToScreen(cam, r.to.x, r.to.y);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
  }

  // Cutting contours & pocket rings (solid green / magenta for pockets).
  ctx.setLineDash([]);
  ctx.lineWidth = 1.75;
  for (const p of preview.paths) {
    if (p.vertices.length < 2) continue;
    ctx.strokeStyle = p.role === "pocket" ? "#c084fc" : p.role === "hole" ? "#38bdf8" : "#22c55e";
    ctx.beginPath();
    const first = p.vertices[0]!;
    const sf = worldToScreen(cam, first.x, first.y);
    ctx.moveTo(sf.x, sf.y);
    const count = p.closed ? p.vertices.length : p.vertices.length - 1;
    for (let i = 0; i < count; i++) {
      const a = p.vertices[i]!;
      const b = p.vertices[(i + 1) % p.vertices.length]!;
      tracePolySpan(ctx, cam, a, b);
    }
    ctx.stroke();
  }

  // Lead-in ramp entries (cyan with small start dot).
  if (preview.leadIns.length > 0) {
    ctx.strokeStyle = "#06b6d4";
    ctx.fillStyle = "#06b6d4";
    ctx.lineWidth = 1.6;
    for (const l of preview.leadIns) {
      const a = worldToScreen(cam, l.from.x, l.from.y);
      const b = worldToScreen(cam, l.to.x, l.to.y);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(a.x, a.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Holding tab bridge markers (bright orange ticks).
  if (preview.tabs.length > 0) {
    ctx.strokeStyle = "#fb923c";
    ctx.lineWidth = 2.5;
    for (const tab of preview.tabs) {
      const a = worldToScreen(cam, tab.start.x, tab.start.y);
      const b = worldToScreen(cam, tab.end.x, tab.end.y);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }

  // Drill center targets (bright rose crosshairs + ring).
  if (preview.drillPoints && preview.drillPoints.length > 0) {
    ctx.strokeStyle = "#f43f5e";
    ctx.lineWidth = 1.6;
    for (const dp of preview.drillPoints) {
      const s = worldToScreen(cam, dp.x, dp.y);
      ctx.beginPath();
      ctx.arc(s.x, s.y, 5, 0, Math.PI * 2);
      ctx.moveTo(s.x - 7, s.y);
      ctx.lineTo(s.x + 7, s.y);
      ctx.moveTo(s.x, s.y - 7);
      ctx.lineTo(s.x, s.y + 7);
      ctx.stroke();
    }
  }

  // Live 2D milled-kerf swath & cutter simulation overlay.
  if (preview.simulation) {
    const { timeline, progress } = preview.simulation;
    const sRect = stockRectOf(timeline.stock);
    const sA = worldToScreen(cam, sRect.minX, sRect.minY);
    const sB = worldToScreen(cam, sRect.maxX, sRect.maxY);
    ctx.strokeStyle = "rgba(148, 163, 184, 0.7)";
    ctx.lineWidth = 1.25;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(
      Math.min(sA.x, sB.x),
      Math.min(sA.y, sB.y),
      Math.abs(sB.x - sA.x),
      Math.abs(sB.y - sA.y),
    );
    ctx.setLineDash([]);

    const snap = sampleCamSimulation(timeline, progress);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (let i = 0; i <= snap.completedIndex; i++) {
      const seg = timeline.segments[i];
      if (!seg || seg.kind !== "cut") continue;
      const depthFrac = seg.passIndex / Math.max(1, seg.passCount);
      ctx.strokeStyle = `rgba(124, 58, 237, ${(0.28 + 0.45 * depthFrac).toFixed(2)})`;
      ctx.lineWidth = Math.max(2, seg.toolDiameter * cam.scale);
      const a = worldToScreen(cam, seg.from.x, seg.from.y);
      const b = worldToScreen(cam, seg.to.x, seg.to.y);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    const curSeg = timeline.segments[snap.completedIndex + 1];
    if (curSeg && curSeg.kind === "cut" && snap.partialEnd) {
      const depthFrac = curSeg.passIndex / Math.max(1, curSeg.passCount);
      ctx.strokeStyle = `rgba(124, 58, 237, ${(0.28 + 0.45 * depthFrac).toFixed(2)})`;
      ctx.lineWidth = Math.max(2, curSeg.toolDiameter * cam.scale);
      const a = worldToScreen(cam, curSeg.from.x, curSeg.from.y);
      const b = worldToScreen(cam, snap.partialEnd.x, snap.partialEnd.y);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    const cp = worldToScreen(cam, snap.x, snap.y);
    const cr = Math.max(4, (snap.toolDiameter / 2) * cam.scale);
    ctx.strokeStyle = "#f43f5e";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cp.x, cp.y, cr, 0, Math.PI * 2);
    ctx.moveTo(cp.x - cr - 3, cp.y);
    ctx.lineTo(cp.x + cr + 3, cp.y);
    ctx.moveTo(cp.x, cp.y - cr - 3);
    ctx.lineTo(cp.x, cp.y + cr + 3);
    ctx.stroke();
  }

  ctx.restore();
}
