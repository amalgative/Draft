/**
 * Pure-TS subtractive CAM stock analysis: progressive heightmap carving,
 * material removal rate (MRR), volume metrics, and collision / gouge checks.
 * Zero React, DOM, or `/bim/` imports.
 */

import { stockRectOf, type CamSimPoint3, type CamSimTimeline } from "./camSimulation";
import { computeStockMetrics, type StockHeightmap, type StockRemovalMetrics } from "./heightmapSim";

export type CamCollisionKind = "rapid_collision" | "spoilboard_gouge" | "holder_collision";

export interface CamStockCollision {
  readonly kind: CamCollisionKind;
  readonly segmentIndex: number;
  readonly timeSec: number;
  readonly opId: string;
  readonly opName: string;
  readonly point: CamSimPoint3;
  readonly penetrationMm: number;
}

export interface CamStockAnalysisOpts {
  readonly maxGrid?: number;
  readonly spoilboardToleranceMm?: number;
  readonly holderDiameterMm?: number;
  readonly fluteLengthMm?: number;
}

export interface CamStockAnalysis {
  readonly heightmap: StockHeightmap;
  readonly metrics: StockRemovalMetrics;
  readonly collisions: readonly CamStockCollision[];
  readonly peakMrrCm3PerMin: number;
}

/**
 * Progressively carve `timeline` up to `progress` (`0..1`), computing
 * remaining stock volume, peak MRR, and collision/gouge/holder diagnostics.
 */
export function analyzeCamStock(
  timeline: CamSimTimeline,
  progress: number,
  opts: CamStockAnalysisOpts = {},
): CamStockAnalysis {
  const maxGrid = Math.max(16, Math.min(200, Math.round(opts.maxGrid ?? 64)));
  const spoilTol = Math.max(0, opts.spoilboardToleranceMm ?? 0.5);
  const sRect = stockRectOf(timeline.stock);
  const width = Math.max(1e-3, sRect.maxX - sRect.minX);
  const height = Math.max(1e-3, sRect.maxY - sRect.minY);
  const thickness = Math.max(0.1, timeline.stock.thickness);

  const aspect = width / height;
  const nx = aspect >= 1 ? maxGrid : Math.max(16, Math.round(maxGrid * aspect));
  const ny = aspect >= 1 ? Math.max(16, Math.round(maxGrid / aspect)) : maxGrid;
  const dx = width / (nx - 1);
  const dy = height / (ny - 1);
  const cellArea = dx * dy;

  const heights = new Float32Array(nx * ny);
  heights.fill(thickness);

  const p = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  const targetSec = p * timeline.totalSec;
  const collisions: CamStockCollision[] = [];
  let peakMrrCm3PerMin = 0;

  const sampleHeightAt = (wx: number, wy: number): number | null => {
    if (wx < sRect.minX || wx > sRect.maxX || wy < sRect.minY || wy > sRect.maxY) return null;
    const ix = Math.max(0, Math.min(nx - 1, Math.round((wx - sRect.minX) / dx)));
    const iy = Math.max(0, Math.min(ny - 1, Math.round((wy - sRect.minY) / dy)));
    return heights[iy * nx + ix]!;
  };

  const carveCapsuleAndMeasure = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    radius: number,
    vBitAngleDeg?: number,
  ): number => {
    const r = Math.max(0.25, radius);
    const r2 = r * r;
    const isCone =
      vBitAngleDeg !== undefined &&
      Number.isFinite(vBitAngleDeg) &&
      vBitAngleDeg > 5 &&
      vBitAngleDeg < 175;
    const tanHalf = isCone ? Math.tan(((vBitAngleDeg * 0.5) * Math.PI) / 180) : 0;

    const ix0 = Math.max(0, Math.floor((Math.min(ax, bx) - r - sRect.minX) / dx));
    const ix1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx) + r - sRect.minX) / dx));
    const iy0 = Math.max(0, Math.floor((Math.min(ay, by) - r - sRect.minY) / dy));
    const iy1 = Math.min(ny - 1, Math.ceil((Math.max(ay, by) + r - sRect.minY) / dy));

    const abx = bx - ax;
    const aby = by - ay;
    const abLen2 = abx * abx + aby * aby;
    let deltaHeightSum = 0;

    for (let iy = iy0; iy <= iy1; iy++) {
      const wy = sRect.minY + iy * dy;
      const rowOff = iy * nx;
      for (let ix = ix0; ix <= ix1; ix++) {
        const wx = sRect.minX + ix * dx;
        let t = 0;
        if (abLen2 > 1e-9) {
          t = ((wx - ax) * abx + (wy - ay) * aby) / abLen2;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
        }
        const cx = ax + abx * t;
        const cy = ay + aby * t;
        const d2 = (wx - cx) * (wx - cx) + (wy - cy) * (wy - cy);
        if (d2 <= r2) {
          const z = az + (bz - az) * t;
          const zEff = isCone ? z + Math.sqrt(d2) / tanHalf : z;
          const rem = Math.max(0, Math.min(thickness, thickness + zEff));
          const idx = rowOff + ix;
          const prev = heights[idx]!;
          if (rem < prev) {
            deltaHeightSum += prev - rem;
            heights[idx] = rem;
          }
        }
      }
    }
    return deltaHeightSum * cellArea;
  };

  for (let i = 0; i < timeline.segments.length; i++) {
    const seg = timeline.segments[i]!;
    if (seg.startSec > targetSec) break;
    const frac =
      seg.endSec <= seg.startSec
        ? 1
        : Math.max(0, Math.min(1, (targetSec - seg.startSec) / (seg.endSec - seg.startSec)));
    const ex = seg.from.x + (seg.to.x - seg.from.x) * frac;
    const ey = seg.from.y + (seg.to.y - seg.from.y) * frac;
    const ez = seg.from.z + (seg.to.z - seg.from.z) * frac;

    if (seg.kind === "rapid") {
      // Check sample points along rapid move against remaining stock surface
      const segLen = Math.hypot(ex - seg.from.x, ey - seg.from.y);
      const samples = Math.max(2, Math.min(32, Math.ceil(segLen / Math.max(1, Math.min(dx, dy)))));
      let worstPen = 0;
      let worstPt: CamSimPoint3 | null = null;
      let worstTime = seg.startSec;
      for (let s = 0; s <= samples; s++) {
        const u = s / samples;
        const sx = seg.from.x + (ex - seg.from.x) * u;
        const sy = seg.from.y + (ey - seg.from.y) * u;
        const sz = seg.from.z + (ez - seg.from.z) * u;
        const stockH = sampleHeightAt(sx, sy);
        if (stockH === null) continue;
        const toolTipH = thickness + sz;
        const pen = stockH - toolTipH;
        if (pen > 0.05 && pen > worstPen) {
          worstPen = pen;
          worstPt = { x: sx, y: sy, z: sz };
          worstTime = seg.startSec + (seg.endSec - seg.startSec) * frac * u;
        }
      }
      if (worstPt && worstPen > 0.05) {
        collisions.push({
          kind: "rapid_collision",
          segmentIndex: i,
          timeSec: worstTime,
          opId: seg.opId,
          opName: seg.opName,
          point: worstPt,
          penetrationMm: worstPen,
        });
      }
      continue;
    }

    if (seg.kind !== "cut" && seg.kind !== "plunge") continue;

    // Spoilboard gouge check
    const minZ = Math.min(seg.from.z, ez);
    const gougeDepth = -(thickness + spoilTol) - minZ;
    if (gougeDepth > 0) {
      const atEnd = ez <= seg.from.z;
      collisions.push({
        kind: "spoilboard_gouge",
        segmentIndex: i,
        timeSec: atEnd ? seg.startSec + (seg.endSec - seg.startSec) * frac : seg.startSec,
        opId: seg.opId,
        opName: seg.opName,
        point: atEnd ? { x: ex, y: ey, z: ez } : { ...seg.from },
        penetrationMm: -(thickness) - minZ,
      });
    }

    // Carve stock and track peak MRR
    const removedMm3 = carveCapsuleAndMeasure(
      seg.from.x,
      seg.from.y,
      seg.from.z,
      ex,
      ey,
      ez,
      seg.toolDiameter * 0.5,
      seg.vBitAngleDeg,
    );
    const dtSec = (seg.endSec - seg.startSec) * frac;
    if (seg.kind === "cut" && dtSec > 1e-4 && removedMm3 > 0) {
      const mrr = (removedMm3 / 1000) / (dtSec / 60);
      if (mrr > peakMrrCm3PerMin) peakMrrCm3PerMin = mrr;
    }

    // Tool-holder clearance check when cut depth exceeds flute length
    const fluteLen = opts.fluteLengthMm ?? Math.max(12, seg.toolDiameter * 4);
    if (Math.abs(minZ) > fluteLen && minZ < 0) {
      const holderR = (opts.holderDiameterMm ?? Math.max(18, seg.toolDiameter * 3)) * 0.5;
      const hx = ez <= seg.from.z ? ex : seg.from.x;
      const hy = ez <= seg.from.z ? ey : seg.from.y;
      const holderBottomH = thickness + minZ + fluteLen;
      const ix0 = Math.max(0, Math.floor((hx - holderR - sRect.minX) / dx));
      const ix1 = Math.min(nx - 1, Math.ceil((hx + holderR - sRect.minX) / dx));
      const iy0 = Math.max(0, Math.floor((hy - holderR - sRect.minY) / dy));
      const iy1 = Math.min(ny - 1, Math.ceil((hy + holderR - sRect.minY) / dy));
      let worstHolderPen = 0;
      for (let iy = iy0; iy <= iy1; iy++) {
        const wy = sRect.minY + iy * dy;
        for (let ix = ix0; ix <= ix1; ix++) {
          const wx = sRect.minX + ix * dx;
          if ((wx - hx) * (wx - hx) + (wy - hy) * (wy - hy) > holderR * holderR) continue;
          const pen = heights[iy * nx + ix]! - holderBottomH;
          if (pen > 0.25 && pen > worstHolderPen) worstHolderPen = pen;
        }
      }
      if (worstHolderPen > 0.25) {
        collisions.push({
          kind: "holder_collision",
          segmentIndex: i,
          timeSec: seg.startSec + (seg.endSec - seg.startSec) * frac,
          opId: seg.opId,
          opName: seg.opName,
          point: { x: hx, y: hy, z: minZ },
          penetrationMm: worstHolderPen,
        });
      }
    }
  }

  const heightmap: StockHeightmap = {
    nx,
    ny,
    minX: sRect.minX,
    minY: sRect.minY,
    width,
    height,
    thickness,
    heights,
  };
  return {
    heightmap,
    metrics: computeStockMetrics(heightmap),
    collisions,
    peakMrrCm3PerMin,
  };
}
