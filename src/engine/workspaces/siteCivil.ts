/**
 * Pure Site / Civil Grading & Topography engine (no DOM / React).
 * Parses survey CSV points, builds an IDW elevation grid, extracts marching-squares
 * contour polylines, computes cut/fill earthwork volumes, and derives setback envelopes.
 */

import {
  DEFAULT_APPEARANCE,
  makeLine,
  makePolyline,
  makeText,
  type Entity,
  type SurfaceEntity,
} from "../scene/entity";
import type { Drawing } from "../scene/drawing";
import type { SurfaceFace } from "../scene/surface";

export interface SurveyPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly label?: string;
}

export interface TopoGrid {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly cols: number;
  readonly rows: number;
  readonly dx: number;
  readonly dy: number;
  readonly values: readonly number[];
}

export interface ContourLine {
  readonly elevation: number;
  readonly isMajor: boolean;
  readonly points: readonly { readonly x: number; readonly y: number }[];
}

export interface GradingPad {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly elevation: number;
}

export interface CutFillResult {
  readonly cutVolumeM3: number;
  readonly fillVolumeM3: number;
  readonly netVolumeM3: number;
  readonly areaM2: number;
}

export interface SetbackSpec {
  readonly front: number;
  readonly back: number;
  readonly left: number;
  readonly right: number;
}

export interface SlopeAnalysis {
  readonly maxSlopePct: number;
  readonly avgSlopePct: number;
  readonly steepCellPct: number;
  readonly steepThresholdPct: number;
}

export const SITE_OWNER = "workspace:site";

export const SAMPLE_TOPO_POINTS: readonly SurveyPoint[] = [
  { x: 0, y: 0, z: 100.0, label: "BM1" },
  { x: 10000, y: 0, z: 100.8 },
  { x: 20000, y: 0, z: 101.6 },
  { x: 30000, y: 0, z: 102.3 },
  { x: 0, y: 10000, z: 100.5 },
  { x: 10000, y: 10000, z: 101.4 },
  { x: 20000, y: 10000, z: 102.1 },
  { x: 30000, y: 10000, z: 102.9 },
  { x: 0, y: 20000, z: 101.2 },
  { x: 10000, y: 20000, z: 101.9 },
  { x: 20000, y: 20000, z: 102.8 },
  { x: 30000, y: 20000, z: 103.5 },
];

export function parseSurveyCsv(csv: string): SurveyPoint[] {
  const out: SurveyPoint[] = [];
  const lines = csv.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const cols = line.split(/[,\t]+/).map((s) => s.trim());
    if (cols.length < 3) continue;
    const x = Number(cols[0]);
    const y = Number(cols[1]);
    const z = Number(cols[2]);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    out.push(cols[3] ? { x, y, z, label: cols[3] } : { x, y, z });
  }
  return out;
}

export function buildTopoGrid(points: readonly SurveyPoint[], resolution = 24): TopoGrid {
  if (points.length === 0) {
    throw new Error("survey-points-empty");
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  if (maxX <= minX) maxX = minX + 1000;
  if (maxY <= minY) maxY = minY + 1000;

  const cols = Math.max(4, Math.min(80, Math.round(resolution)));
  const rows = cols;
  const dx = (maxX - minX) / (cols - 1);
  const dy = (maxY - minY) / (rows - 1);
  const values: number[] = [];

  for (let r = 0; r < rows; r++) {
    const y = minY + r * dy;
    for (let c = 0; c < cols; c++) {
      const x = minX + c * dx;
      let wSum = 0;
      let zSum = 0;
      let exact: number | null = null;
      for (const p of points) {
        const d2 = (x - p.x) * (x - p.x) + (y - p.y) * (y - p.y);
        if (d2 < 1e-6) {
          exact = p.z;
          break;
        }
        const w = 1 / d2;
        wSum += w;
        zSum += w * p.z;
      }
      values.push(exact !== null ? exact : zSum / (wSum || 1));
    }
  }

  return { minX, maxX, minY, maxY, cols, rows, dx, dy, values };
}

function interpEdge(
  x1: number,
  y1: number,
  v1: number,
  x2: number,
  y2: number,
  v2: number,
  iso: number,
): { x: number; y: number } {
  const denom = v2 - v1;
  const t = Math.abs(denom) < 1e-9 ? 0.5 : (iso - v1) / denom;
  const k = Math.max(0, Math.min(1, t));
  return { x: x1 + (x2 - x1) * k, y: y1 + (y2 - y1) * k };
}

export function extractContours(
  grid: TopoGrid,
  interval = 0.5,
  majorEvery = 5,
): ContourLine[] {
  const step = Math.max(0.05, interval);
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const v of grid.values) {
    if (v < minZ) minZ = v;
    if (v > maxZ) maxZ = v;
  }
  const startIso = Math.ceil(minZ / step) * step;
  const contours: ContourLine[] = [];

  const at = (r: number, c: number) => grid.values[r * grid.cols + c]!;

  for (let iso = startIso; iso <= maxZ + 1e-6; iso += step) {
    const idx = Math.round(iso / step);
    const isMajor = idx % Math.max(1, majorEvery) === 0;
    for (let r = 0; r < grid.rows - 1; r++) {
      const y0 = grid.minY + r * grid.dy;
      const y1 = y0 + grid.dy;
      for (let c = 0; c < grid.cols - 1; c++) {
        const x0 = grid.minX + c * grid.dx;
        const x1 = x0 + grid.dx;
        const v0 = at(r, c);
        const v1 = at(r, c + 1);
        const v2 = at(r + 1, c + 1);
        const v3 = at(r + 1, c);

        const hits: { x: number; y: number }[] = [];
        if ((v0 < iso) !== (v1 < iso)) hits.push(interpEdge(x0, y0, v0, x1, y0, v1, iso));
        if ((v1 < iso) !== (v2 < iso)) hits.push(interpEdge(x1, y0, v1, x1, y1, v2, iso));
        if ((v2 < iso) !== (v3 < iso)) hits.push(interpEdge(x1, y1, v2, x0, y1, v3, iso));
        if ((v3 < iso) !== (v0 < iso)) hits.push(interpEdge(x0, y1, v3, x0, y0, v0, iso));

        if (hits.length === 2) {
          contours.push({
            elevation: Math.round(iso * 1000) / 1000,
            isMajor,
            points: hits,
          });
        } else if (hits.length === 4) {
          contours.push({
            elevation: Math.round(iso * 1000) / 1000,
            isMajor,
            points: [hits[0]!, hits[1]!],
          });
          contours.push({
            elevation: Math.round(iso * 1000) / 1000,
            isMajor,
            points: [hits[2]!, hits[3]!],
          });
        }
      }
    }
  }
  return contours;
}

export function buildTopoEntities(
  contours: readonly ContourLine[],
  layerId: string,
): Entity[] {
  const entities: Entity[] = [];
  const labeled = new Set<number>();
  contours.forEach((line, idx) => {
    entities.push({
      ...makePolyline(
        `site:ctr:${idx}`,
        line.points.map((p) => ({ x: p.x, y: p.y, bulge: 0 })),
        false,
        layerId,
      ),
      ...DEFAULT_APPEARANCE,
      color: line.isMajor ? "#22c55e" : "#86efac",
      lineweight: line.isMajor ? 0.35 : 0.15,
      generatedBy: SITE_OWNER,
    });
    if (line.isMajor && !labeled.has(line.elevation) && line.points.length >= 2) {
      labeled.add(line.elevation);
      const mid = line.points[0]!;
      entities.push({
        ...makeText(
          `site:ctrlbl:${idx}`,
          mid,
          `${line.elevation.toFixed(1)}m`,
          280,
          layerId,
        ),
        ...DEFAULT_APPEARANCE,
        color: "#15803d",
        generatedBy: SITE_OWNER,
      });
    }
  });
  return entities;
}

export function computeCutFill(grid: TopoGrid, pad: GradingPad): CutFillResult {
  const cellAreaM2 = (grid.dx / 1000) * (grid.dy / 1000);
  let cut = 0;
  let fill = 0;
  let area = 0;

  for (let r = 0; r < grid.rows; r++) {
    const y = grid.minY + r * grid.dy;
    if (y < pad.minY || y > pad.maxY) continue;
    for (let c = 0; c < grid.cols; c++) {
      const x = grid.minX + c * grid.dx;
      if (x < pad.minX || x > pad.maxX) continue;
      const existingZ = grid.values[r * grid.cols + c]!;
      const delta = existingZ - pad.elevation;
      area += cellAreaM2;
      if (delta > 0) cut += delta * cellAreaM2;
      else fill += -delta * cellAreaM2;
    }
  }

  return {
    cutVolumeM3: Math.round(cut * 100) / 100,
    fillVolumeM3: Math.round(fill * 100) / 100,
    netVolumeM3: Math.round((cut - fill) * 100) / 100,
    areaM2: Math.round(area * 100) / 100,
  };
}

export function buildGradingPadEntities(
  pad: GradingPad,
  result: CutFillResult,
  layerId: string,
): Entity[] {
  return [
    {
      ...makePolyline(
        "site:pad:outline",
        [
          { x: pad.minX, y: pad.minY, bulge: 0 },
          { x: pad.maxX, y: pad.minY, bulge: 0 },
          { x: pad.maxX, y: pad.maxY, bulge: 0 },
          { x: pad.minX, y: pad.maxY, bulge: 0 },
        ],
        true,
        layerId,
      ),
      ...DEFAULT_APPEARANCE,
      color: "#eab308",
      lineweight: 0.4,
      generatedBy: SITE_OWNER,
    },
    {
      ...makeText(
        "site:pad:label",
        { x: (pad.minX + pad.maxX) * 0.5, y: (pad.minY + pad.maxY) * 0.5 },
        ["PAD", pad.elevation.toFixed(2), "C:" + String(result.cutVolumeM3), "F:" + String(result.fillVolumeM3)].join(" "),
        320,
        layerId,
      ),
      ...DEFAULT_APPEARANCE,
      generatedBy: SITE_OWNER,
    },
  ];
}

export function computeSetbackEnvelope(
  lot: { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number },
  setbacks: SetbackSpec,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const minX = lot.minX + Math.max(0, setbacks.left);
  const maxX = lot.maxX - Math.max(0, setbacks.right);
  const minY = lot.minY + Math.max(0, setbacks.front);
  const maxY = lot.maxY - Math.max(0, setbacks.back);
  if (maxX <= minX || maxY <= minY) return null;
  return { minX, minY, maxX, maxY };
}

export function analyzeTopoSlope(
  grid: TopoGrid,
  steepThresholdPct = 15,
  zScale = 1000,
): SlopeAnalysis {
  const at = (r: number, c: number) => grid.values[r * grid.cols + c]!;
  let maxSlope = 0;
  let sumSlope = 0;
  let steep = 0;
  let count = 0;

  for (let r = 0; r < grid.rows - 1; r++) {
    for (let c = 0; c < grid.cols - 1; c++) {
      const z00 = at(r, c) * zScale;
      const z10 = at(r, c + 1) * zScale;
      const z01 = at(r + 1, c) * zScale;
      const z11 = at(r + 1, c + 1) * zScale;
      const dzdx = ((z10 - z00) + (z11 - z01)) * 0.5 / (grid.dx || 1);
      const dzdy = ((z01 - z00) + (z11 - z10)) * 0.5 / (grid.dy || 1);
      const slopePct = Math.hypot(dzdx, dzdy) * 100;
      if (slopePct > maxSlope) maxSlope = slopePct;
      sumSlope += slopePct;
      if (slopePct >= steepThresholdPct) steep += 1;
      count += 1;
    }
  }

  return {
    maxSlopePct: Math.round(maxSlope * 10) / 10,
    avgSlopePct: count > 0 ? Math.round((sumSlope / count) * 10) / 10 : 0,
    steepCellPct: count > 0 ? Math.round((steep / count) * 1000) / 10 : 0,
    steepThresholdPct,
  };
}

export function buildTopoSurfaceEntity(
  grid: TopoGrid,
  layerId: string,
  opts: { readonly zScale?: number; readonly normalizeBase?: boolean } = {},
): SurfaceEntity {
  const zScale = opts.zScale ?? 1000;
  const normalizeBase = opts.normalizeBase ?? true;
  let minZ = Infinity;
  if (normalizeBase) {
    for (const v of grid.values) {
      if (v < minZ) minZ = v;
    }
  } else {
    minZ = 0;
  }
  if (!Number.isFinite(minZ)) minZ = 0;

  const verts: number[] = [];
  const tris: number[] = [];
  const ptAt = (r: number, c: number) => ({
    x: grid.minX + c * grid.dx,
    y: grid.minY + r * grid.dy,
    z: (grid.values[r * grid.cols + c]! - minZ) * zScale,
  });

  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      const p = ptAt(r, c);
      verts.push(p.x, p.y, p.z);
    }
  }
  for (let r = 0; r < grid.rows - 1; r++) {
    for (let c = 0; c < grid.cols - 1; c++) {
      const i0 = r * grid.cols + c;
      const i1 = i0 + 1;
      const i2 = i0 + grid.cols + 1;
      const i3 = i0 + grid.cols;
      tris.push(i0, i1, i2, i0, i2, i3);
    }
  }

  const ring: { x: number; y: number; z: number }[] = [];
  for (let c = 0; c < grid.cols; c++) ring.push(ptAt(0, c));
  for (let r = 1; r < grid.rows; r++) ring.push(ptAt(r, grid.cols - 1));
  for (let c = grid.cols - 2; c >= 0; c--) ring.push(ptAt(grid.rows - 1, c));
  for (let r = grid.rows - 2; r >= 1; r--) ring.push(ptAt(r, 0));

  const face: SurfaceFace = {
    faceId: 1,
    surface: { kind: "topoGrid", cols: grid.cols, rows: grid.rows },
    mesh: { verts, tris },
    rings: [ring],
    worstDeviation: 0,
    boundaryLimited: false,
  };

  return {
    id: "site:topo:surface",
    type: "surface",
    layerId,
    ...DEFAULT_APPEARANCE,
    color: "#4ade80",
    at: { x: 0, y: 0 },
    rotation: 0,
    faces: [face],
    file: "SiteTopo",
    name: "Topo",
    generatedBy: SITE_OWNER,
  };
}

export function buildSetbackEntities(
  lot: { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number },
  setbacks: SetbackSpec,
  layerId: string,
): Entity[] {
  const entities: Entity[] = [
    {
      ...makePolyline(
        "site:lot:outline",
        [
          { x: lot.minX, y: lot.minY, bulge: 0 },
          { x: lot.maxX, y: lot.minY, bulge: 0 },
          { x: lot.maxX, y: lot.maxY, bulge: 0 },
          { x: lot.minX, y: lot.maxY, bulge: 0 },
        ],
        true,
        layerId,
      ),
      ...DEFAULT_APPEARANCE,
      color: "#94a3b8",
      linetype: "DASHED",
      generatedBy: SITE_OWNER,
    },
  ];
  const env = computeSetbackEnvelope(lot, setbacks);
  if (env) {
    const areaM2 = ((env.maxX - env.minX) / 1000) * ((env.maxY - env.minY) / 1000);
    entities.push({
      ...makePolyline(
        "site:setback:outline",
        [
          { x: env.minX, y: env.minY, bulge: 0 },
          { x: env.maxX, y: env.minY, bulge: 0 },
          { x: env.maxX, y: env.maxY, bulge: 0 },
          { x: env.minX, y: env.maxY, bulge: 0 },
        ],
        true,
        layerId,
      ),
      ...DEFAULT_APPEARANCE,
      color: "#f97316",
      linetype: "DASHED",
      generatedBy: SITE_OWNER,
    });
    entities.push({
      ...makeText(
        "site:setback:area",
        { x: (env.minX + env.maxX) * 0.5, y: env.maxY - 400 },
        `${areaM2.toFixed(1)} m\u00b2`,
        280,
        layerId,
        { hAlign: "center" },
      ),
      ...DEFAULT_APPEARANCE,
      color: "#f97316",
      generatedBy: SITE_OWNER,
    });
  }
  return entities;
}

/** Extract a rectangular GradingPad bounding box from selected polyline or circle entities. */
export function extractPadFromSelection(
  drawing: Drawing,
  elevation: number,
): GradingPad | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let found = false;

  for (const id of drawing.selected) {
    const e = drawing.get(id);
    if (!e) continue;
    if (e.type === "polyline" && e.vertices.length >= 2) {
      for (const v of e.vertices) {
        if (v.x < minX) minX = v.x;
        if (v.y < minY) minY = v.y;
        if (v.x > maxX) maxX = v.x;
        if (v.y > maxY) maxY = v.y;
        found = true;
      }
    } else if (e.type === "circle") {
      minX = Math.min(minX, e.center.x - e.radius);
      minY = Math.min(minY, e.center.y - e.radius);
      maxX = Math.max(maxX, e.center.x + e.radius);
      maxY = Math.max(maxY, e.center.y + e.radius);
      found = true;
    }
  }
  if (!found || maxX - minX < 1 || maxY - minY < 1) return null;
  return { minX, minY, maxX, maxY, elevation };
}

/** Append a formatted x,y,z[,label] survey spot point row to CSV text. */
export function appendSurveySpotCsv(
  csv: string,
  x: number,
  y: number,
  z: number,
  label?: string,
): string {
  const row = label
    ? `${Math.round(x)},${Math.round(y)},${Number(z.toFixed(2))},${label}`
    : `${Math.round(x)},${Math.round(y)},${Number(z.toFixed(2))}`;
  const trimmed = csv.trimEnd();
  return trimmed ? `${trimmed}\n${row}` : row;
}

export interface DrainageArrow {
  readonly x: number;
  readonly y: number;
  readonly dx: number;
  readonly dy: number;
  readonly slopePct: number;
  readonly isLowPoint: boolean;
}

/** Sample steepest-descent surface drainage flow vectors and low-point basins over a `TopoGrid`. */
export function computeDrainageArrows(grid: TopoGrid, stride = 4): DrainageArrow[] {
  const step = Math.max(1, Math.round(stride));
  const out: DrainageArrow[] = [];
  const dxStep = (grid.maxX - grid.minX) / Math.max(1, grid.cols - 1);
  const dyStep = (grid.maxY - grid.minY) / Math.max(1, grid.rows - 1);

  const zAt = (c: number, r: number) =>
    grid.values[Math.max(0, Math.min(grid.rows - 1, r)) * grid.cols + Math.max(0, Math.min(grid.cols - 1, c))]!;

  for (let r = 1; r < grid.rows - 1; r += step) {
    for (let c = 1; c < grid.cols - 1; c += step) {
      const zc = zAt(c, r);
      const gx = (zAt(c + 1, r) - zAt(c - 1, r)) / Math.max(1e-6, 2 * dxStep);
      const gy = (zAt(c, r + 1) - zAt(c, r - 1)) / Math.max(1e-6, 2 * dyStep);
      // Downhill vector is -gradient
      const mag = Math.hypot(gx, gy);
      const isLow =
        zc <= zAt(c - 1, r) &&
        zc <= zAt(c + 1, r) &&
        zc <= zAt(c, r - 1) &&
        zc <= zAt(c, r + 1);
      const ux = mag > 1e-7 ? -gx / mag : 0;
      const uy = mag > 1e-7 ? -gy / mag : 0;
      // Grid coordinates may be in mm while Z is in m — normalize slope pct safely
      const horizScale = Math.max(grid.maxX - grid.minX, grid.maxY - grid.minY) > 500 ? 1000 : 1;
      const slopePct = Number((mag * horizScale * 100).toFixed(1));
      out.push({
        x: grid.minX + c * dxStep,
        y: grid.minY + r * dyStep,
        dx: ux,
        dy: uy,
        slopePct,
        isLowPoint: isLow,
      });
    }
  }
  return out;
}

/** Emit directional drainage slope arrows and low-point pond markers on `SITE_OWNER`. */
export function buildDrainageArrowEntities(
  arrows: readonly DrainageArrow[],
  layerId: string,
  arrowLen = 800,
): Entity[] {
  const out: Entity[] = [];
  arrows.forEach((a, idx) => {
    if (a.isLowPoint || Math.hypot(a.dx, a.dy) < 1e-4) {
      out.push({
        ...makePolyline(
          ["site:basin", String(idx)].join(":"),
          [
            { x: a.x - 160, y: a.y, bulge: 0 },
            { x: a.x, y: a.y + 160, bulge: 0 },
            { x: a.x + 160, y: a.y, bulge: 0 },
            { x: a.x, y: a.y - 160, bulge: 0 },
          ],
          true,
          layerId,
        ),
        ...DEFAULT_APPEARANCE,
        color: "#0ea5e9",
        generatedBy: SITE_OWNER,
      });
      return;
    }
    const ex = a.x + a.dx * arrowLen;
    const ey = a.y + a.dy * arrowLen;
    const px = -a.dy;
    const py = a.dx;
    const head = arrowLen * 0.28;
    out.push({
      ...makeLine(["site:drain:shaft", String(idx)].join(":"), { x: a.x, y: a.y }, { x: ex, y: ey }, layerId),
      ...DEFAULT_APPEARANCE,
      color: "#38bdf8",
      generatedBy: SITE_OWNER,
    });
    out.push({
      ...makePolyline(
        ["site:drain:head", String(idx)].join(":"),
        [
          { x: ex - a.dx * head + px * head * 0.55, y: ey - a.dy * head + py * head * 0.55, bulge: 0 },
          { x: ex, y: ey, bulge: 0 },
          { x: ex - a.dx * head - px * head * 0.55, y: ey - a.dy * head - py * head * 0.55, bulge: 0 },
        ],
        false,
        layerId,
      ),
      ...DEFAULT_APPEARANCE,
      color: "#38bdf8",
      generatedBy: SITE_OWNER,
    });
  });
  return out;
}

/** Emit elevation text labels at contour midpoints on `SITE_OWNER`. */
export function buildContourLabelEntities(
  contours: readonly ContourLine[],
  layerId: string,
): Entity[] {
  const out: Entity[] = [];
  contours.forEach((c, idx) => {
    if (c.points.length < 2) return;
    const mid = c.points[Math.floor(c.points.length / 2)]!;
    out.push({
      ...makeText(
        ["site:clbl", String(idx)].join(":"),
        { x: mid.x, y: mid.y },
        c.elevation.toFixed(1),
        140,
        layerId,
      ),
      ...DEFAULT_APPEARANCE,
      color: "#94a3b8",
      generatedBy: SITE_OWNER,
    });
  });
  return out;
}

/**
 * Binary-search the pad elevation `z` that minimizes net earthwork (`|cut - fill|`)
 * inside `bounds` over `grid`.
 */
export function solveBalancedPadElevation(
  grid: TopoGrid,
  bounds: { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number },
): { readonly elevation: number; readonly cutFill: CutFillResult } {
  let lo = Math.min(...grid.values);
  let hi = Math.max(...grid.values);
  if (hi - lo <= 1e-6) {
    const cf = computeCutFill(grid, { ...bounds, elevation: lo });
    return { elevation: Number(lo.toFixed(2)), cutFill: cf };
  }
  for (let iter = 0; iter < 24; iter++) {
    const mid = (lo + hi) * 0.5;
    const cf = computeCutFill(grid, { ...bounds, elevation: mid });
    // netVolumeM3 = cut - fill; positive means pad is too low (more cut than fill)
    if (cf.netVolumeM3 > 0) lo = mid;
    else hi = mid;
  }
  const bestElev = Number(((lo + hi) * 0.5).toFixed(2));
  return {
    elevation: bestElev,
    cutFill: computeCutFill(grid, { ...bounds, elevation: bestElev }),
  };
}

export function formatEarthworkCsv(
  cutFill: CutFillResult,
  slope: SlopeAnalysis | null,
  pad: GradingPad,
): string {
  const rows = [
    "metric,value,unit",
    ["padElevation", pad.elevation.toFixed(2), "m"].join(","),
    ["padArea", cutFill.areaM2.toFixed(2), "m2"].join(","),
    ["cutVolume", cutFill.cutVolumeM3.toFixed(2), "m3"].join(","),
    ["fillVolume", cutFill.fillVolumeM3.toFixed(2), "m3"].join(","),
    ["netVolume", cutFill.netVolumeM3.toFixed(2), "m3"].join(","),
  ];
  if (slope) {
    rows.push(["maxSlope", slope.maxSlopePct.toFixed(1), "%"].join(","));
    rows.push(["avgSlope", slope.avgSlopePct.toFixed(1), "%"].join(","));
  }
  return rows.join("\n");
}
