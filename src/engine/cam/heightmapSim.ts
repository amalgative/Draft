import { stockRectOf, type CamSimTimeline } from "./camSimulation";

export interface StockHeightmap {
  readonly nx: number;
  readonly ny: number;
  readonly minX: number;
  readonly minY: number;
  readonly width: number;
  readonly height: number;
  readonly thickness: number;
  /** Row-major `[y * nx + x]` remaining stock height in `[0, thickness]`. */
  readonly heights: Float32Array;
}

export interface HeightmapMeshData {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly colors: Float32Array;
  readonly indices: Uint32Array;
}

export interface StockRemovalMetrics {
  readonly initialVolumeMm3: number;
  readonly remainingVolumeMm3: number;
  readonly removedVolumeMm3: number;
  readonly removedVolumeCm3: number;
  readonly removedPct: number;
  readonly minRemainingMm: number;
  readonly throughCutCells: number;
}

/** Compute volume removal and depth statistics from a carved `StockHeightmap`. */
export function computeStockMetrics(hm: StockHeightmap): StockRemovalMetrics {
  const { nx, ny, width, height, thickness, heights } = hm;
  const cellArea = (width / Math.max(1, nx - 1)) * (height / Math.max(1, ny - 1));
  const totalCells = nx * ny;
  let remainingSum = 0;
  let minRemainingMm = thickness;
  let throughCutCells = 0;
  for (let i = 0; i < totalCells; i++) {
    const h = heights[i]!;
    remainingSum += h;
    if (h < minRemainingMm) minRemainingMm = h;
    if (h <= 1e-4) throughCutCells++;
  }
  const initialVolumeMm3 = totalCells * thickness * cellArea;
  const remainingVolumeMm3 = remainingSum * cellArea;
  const removedVolumeMm3 = Math.max(0, initialVolumeMm3 - remainingVolumeMm3);
  const removedPct = initialVolumeMm3 > 0 ? (removedVolumeMm3 / initialVolumeMm3) * 100 : 0;
  return {
    initialVolumeMm3,
    remainingVolumeMm3,
    removedVolumeMm3,
    removedVolumeCm3: removedVolumeMm3 / 1000,
    removedPct,
    minRemainingMm,
    throughCutCells,
  };
}

/**
 * Rasterize cutting & plunge capsule moves from `timeline` up to `progress` (`0..1`)
 * into a uniform 2.5D heightmap of remaining stock thickness.
 */
export function buildStockHeightmap(
  timeline: CamSimTimeline,
  progress: number,
  opts: { readonly maxGrid?: number } = {},
): StockHeightmap {
  const maxGrid = Math.max(16, Math.min(200, Math.round(opts.maxGrid ?? 96)));
  const sRect = stockRectOf(timeline.stock);
  const width = Math.max(1e-3, sRect.maxX - sRect.minX);
  const height = Math.max(1e-3, sRect.maxY - sRect.minY);
  const thickness = Math.max(0.1, timeline.stock.thickness);

  const aspect = width / height;
  const nx = aspect >= 1 ? maxGrid : Math.max(16, Math.round(maxGrid * aspect));
  const ny = aspect >= 1 ? Math.max(16, Math.round(maxGrid / aspect)) : maxGrid;
  const dx = width / (nx - 1);
  const dy = height / (ny - 1);

  const heights = new Float32Array(nx * ny);
  heights.fill(thickness);

  const p = Math.max(0, Math.min(1, progress));
  const targetSec = p * timeline.totalSec;

  const carveCapsule = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    radius: number,
    vBitAngleDeg?: number,
  ) => {
    const r = Math.max(0.25, radius);
    const r2 = r * r;
    const isCone =
      vBitAngleDeg !== undefined &&
      Number.isFinite(vBitAngleDeg) &&
      vBitAngleDeg > 5 &&
      vBitAngleDeg < 175;
    const tanHalf = isCone ? Math.tan(((vBitAngleDeg * 0.5) * Math.PI) / 180) : 0;

    const minWorldX = Math.min(ax, bx) - r;
    const maxWorldX = Math.max(ax, bx) + r;
    const minWorldY = Math.min(ay, by) - r;
    const maxWorldY = Math.max(ay, by) + r;

    const ix0 = Math.max(0, Math.floor((minWorldX - sRect.minX) / dx));
    const ix1 = Math.min(nx - 1, Math.ceil((maxWorldX - sRect.minX) / dx));
    const iy0 = Math.max(0, Math.floor((minWorldY - sRect.minY) / dy));
    const iy1 = Math.min(ny - 1, Math.ceil((maxWorldY - sRect.minY) / dy));

    const abx = bx - ax;
    const aby = by - ay;
    const abLen2 = abx * abx + aby * aby;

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
          if (rem < heights[idx]!) heights[idx] = rem;
        }
      }
    }
  };

  for (const seg of timeline.segments) {
    if (seg.startSec > targetSec) break;
    if (seg.kind !== "cut" && seg.kind !== "plunge") continue;
    const frac =
      seg.endSec <= seg.startSec
        ? 1
        : Math.max(0, Math.min(1, (targetSec - seg.startSec) / (seg.endSec - seg.startSec)));
    const ex = seg.from.x + (seg.to.x - seg.from.x) * frac;
    const ey = seg.from.y + (seg.to.y - seg.from.y) * frac;
    const ez = seg.from.z + (seg.to.z - seg.from.z) * frac;
    carveCapsule(seg.from.x, seg.from.y, seg.from.z, ex, ey, ez, seg.toolDiameter * 0.5, seg.vBitAngleDeg);
  }

  return { nx, ny, minX: sRect.minX, minY: sRect.minY, width, height, thickness, heights };
}

/**
 * Convert a carved `StockHeightmap` into an indexed, depth-colored, finite-normal
 * triangle mesh suitable for Three.js `BufferGeometry`.
 */
export function heightmapToMeshData(hm: StockHeightmap): HeightmapMeshData {
  const { nx, ny, minX, minY, width, height, thickness, heights } = hm;
  const dx = width / (nx - 1);
  const dy = height / (ny - 1);
  const topVerts = nx * ny;
  const posList: number[] = [];
  const normList: number[] = [];
  const colList: number[] = [];
  const idxList: number[] = [];

  for (let iy = 0; iy < ny; iy++) {
    const wy = minY + iy * dy;
    for (let ix = 0; ix < nx; ix++) {
      const wx = minX + ix * dx;
      const h = heights[iy * nx + ix]!;
      posList.push(wx, wy, h);

      const hL = heights[iy * nx + Math.max(0, ix - 1)]!;
      const hR = heights[iy * nx + Math.min(nx - 1, ix + 1)]!;
      const hD = heights[Math.max(0, iy - 1) * nx + ix]!;
      const hU = heights[Math.min(ny - 1, iy + 1) * nx + ix]!;
      const dnx = (hL - hR) / (2 * dx);
      const dny = (hD - hU) / (2 * dy);
      const nLen = Math.hypot(dnx, dny, 1);
      normList.push(dnx / nLen, dny / nLen, 1 / nLen);

      // Color ramp: raw top (warm timber/slate) -> machined cut (cool cyan-blue) -> through-cut (dark amber/red)
      const depth = Math.max(0, Math.min(1, (thickness - h) / Math.max(0.1, thickness)));
      if (depth <= 0.01) {
        colList.push(0.76, 0.67, 0.54);
      } else if (depth >= 0.98) {
        colList.push(0.18, 0.24, 0.34);
      } else {
        colList.push(
          0.76 - depth * 0.42,
          0.67 - depth * 0.22,
          0.54 + depth * 0.24,
        );
      }
    }
  }

  for (let iy = 0; iy < ny - 1; iy++) {
    for (let ix = 0; ix < nx - 1; ix++) {
      const a = iy * nx + ix;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      idxList.push(a, b, d, a, d, c);
    }
  }

  // Add 4 skirt side walls so the carved stock reads as a solid block
  const pushQuad = (
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    p3: readonly [number, number, number],
    n: readonly [number, number, number],
  ) => {
    const base = posList.length / 3;
    posList.push(...p0, ...p1, ...p2, ...p3);
    for (let k = 0; k < 4; k++) {
      normList.push(n[0], n[1], n[2]);
      colList.push(0.48, 0.42, 0.34);
    }
    idxList.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  for (let ix = 0; ix < nx - 1; ix++) {
    const x0 = minX + ix * dx;
    const x1 = x0 + dx;
    // South wall (y = minY)
    pushQuad(
      [x0, minY, 0],
      [x1, minY, 0],
      [x1, minY, heights[ix + 1]!],
      [x0, minY, heights[ix]!],
      [0, -1, 0],
    );
    // North wall (y = minY + height)
    const row = (ny - 1) * nx;
    pushQuad(
      [x1, minY + height, 0],
      [x0, minY + height, 0],
      [x0, minY + height, heights[row + ix]!],
      [x1, minY + height, heights[row + ix + 1]!],
      [0, 1, 0],
    );
  }
  for (let iy = 0; iy < ny - 1; iy++) {
    const y0 = minY + iy * dy;
    const y1 = y0 + dy;
    pushQuad(
      [minX, y1, 0],
      [minX, y0, 0],
      [minX, y0, heights[iy * nx]!],
      [minX, y1, heights[(iy + 1) * nx]!],
      [-1, 0, 0],
    );
    pushQuad(
      [minX + width, y0, 0],
      [minX + width, y1, 0],
      [minX + width, y1, heights[(iy + 1) * nx + nx - 1]!],
      [minX + width, y0, heights[iy * nx + nx - 1]!],
      [1, 0, 0],
    );
  }

  void topVerts;
  return {
    positions: new Float32Array(posList),
    normals: new Float32Array(normList),
    colors: new Float32Array(colList),
    indices: new Uint32Array(idxList),
  };
}

/**
 * Lightweight zero-WebGL isometric shaded heightmap preview for `CamSimulatorModal`.
 */
export function renderHeightmapIso2D(
  ctx: CanvasRenderingContext2D,
  hm: StockHeightmap,
  cssW: number,
  cssH: number,
  yawDeg: number,
  pitchDeg: number,
): void {
  ctx.fillStyle = "#11151d";
  ctx.fillRect(0, 0, cssW, cssH);

  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (Math.max(12, Math.min(78, pitchDeg)) * Math.PI) / 180;
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);

  const cx = hm.minX + hm.width * 0.5;
  const cy = hm.minY + hm.height * 0.5;
  const cz = hm.thickness * 0.5;
  const diag = Math.max(1, Math.hypot(hm.width, hm.height, hm.thickness));
  const scale = (Math.min(cssW, cssH) * 0.72) / diag;

  const project = (wx: number, wy: number, wz: number): [number, number, number] => {
    const x = wx - cx;
    const y = wy - cy;
    const z = wz - cz;
    const rx = x * cosY - y * sinY;
    const ry = x * sinY + y * cosY;
    const sy = ry * sinP - z * cosP;
    const depth = ry * cosP + z * sinP;
    return [cssW * 0.5 + rx * scale, cssH * 0.52 + sy * scale, depth];
  };

  // Subsample stride so 2D canvas stays crisp and instantaneous
  const stepX = Math.max(1, Math.floor(hm.nx / 44));
  const stepY = Math.max(1, Math.floor(hm.ny / 44));
  const dx = hm.width / (hm.nx - 1);
  const dy = hm.height / (hm.ny - 1);

  interface Quad {
    pts: [number, number][];
    depth: number;
    fill: string;
  }
  const quads: Quad[] = [];

  for (let iy = 0; iy < hm.ny - stepY; iy += stepY) {
    const wy0 = hm.minY + iy * dy;
    const wy1 = hm.minY + (iy + stepY) * dy;
    for (let ix = 0; ix < hm.nx - stepX; ix += stepX) {
      const wx0 = hm.minX + ix * dx;
      const wx1 = hm.minX + (ix + stepX) * dx;
      const h00 = hm.heights[iy * hm.nx + ix]!;
      const h10 = hm.heights[iy * hm.nx + ix + stepX]!;
      const h01 = hm.heights[(iy + stepY) * hm.nx + ix]!;
      const h11 = hm.heights[(iy + stepY) * hm.nx + ix + stepX]!;
      const p0 = project(wx0, wy0, h00);
      const p1 = project(wx1, wy0, h10);
      const p2 = project(wx1, wy1, h11);
      const p3 = project(wx0, wy1, h01);
      const avgH = (h00 + h10 + h01 + h11) * 0.25;
      const d = Math.max(0, Math.min(1, (hm.thickness - avgH) / Math.max(0.1, hm.thickness)));
      const slope = (h00 - h10) * 0.6 + (h00 - h01) * 0.4;
      const shade = Math.max(0.55, Math.min(1.2, 0.9 + slope * 0.12));
      const r = Math.round(Math.max(0, Math.min(255, (194 - d * 115) * shade)));
      const g = Math.round(Math.max(0, Math.min(255, (171 - d * 55) * shade)));
      const b = Math.round(Math.max(0, Math.min(255, (138 + d * 68) * shade)));
      quads.push({
        pts: [
          [p0[0], p0[1]],
          [p1[0], p1[1]],
          [p2[0], p2[1]],
          [p3[0], p3[1]],
        ],
        depth: (p0[2] + p1[2] + p2[2] + p3[2]) * 0.25,
        fill: `rgb(${r},${g},${b})`,
      });
    }
  }

  quads.sort((a, b) => a.depth - b.depth);
  for (const q of quads) {
    ctx.beginPath();
    ctx.moveTo(q.pts[0]![0], q.pts[0]![1]);
    ctx.lineTo(q.pts[1]![0], q.pts[1]![1]);
    ctx.lineTo(q.pts[2]![0], q.pts[2]![1]);
    ctx.lineTo(q.pts[3]![0], q.pts[3]![1]);
    ctx.closePath();
    ctx.fillStyle = q.fill;
    ctx.fill();
  }
}
