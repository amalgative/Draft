import type { Point } from "../../engine/geometry/vec";
import type { ElementModel } from "../element/model";
import {
  createBimMepRun,
  createWallPenetrationSleeves,
  resolveBimMepClashes,
  type BimMepSystem,
} from "../element/mepBim";

/**
 * Obstacle-Avoiding 3D MEP Auto-Router (A* with bend penalty),
 * Engineering Duct/Pipe Sizing & Auto Penetration Sleeves (`MEPROUTE` / `MEPSIZE`).
 */

export interface MepSizingResult {
  readonly shape: "round" | "rect";
  readonly widthMm: number;
  readonly heightMm: number;
  readonly diameterMm: number;
  readonly slopePct: number;
  readonly velocityMs: number;
}

export interface MepAutoRouteOptions {
  readonly start: Point;
  readonly end: Point;
  readonly levelId?: string;
  readonly system: BimMepSystem;
  readonly loadValue?: number;
  readonly elevationMm?: number;
  readonly clearanceMm?: number;
  readonly gridStepMm?: number;
}

export interface MepAutoRouteResult {
  readonly runsCreated: number;
  readonly bendsCount: number;
  readonly sleevesCreated: number;
  readonly clashesAdjusted: number;
  readonly sizedWidthMm: number;
  readonly sizedHeightMm: number;
  readonly sizedDiameterMm: number;
  readonly slopePct: number;
  readonly totalLengthM: number;
}

const STANDARD_DN_MM = [25, 32, 40, 50, 65, 80, 100, 125, 150, 200, 250] as const;

function nextStandardDn(rawMm: number): number {
  for (const dn of STANDARD_DN_MM) {
    if (dn >= rawMm) return dn;
  }
  return STANDARD_DN_MM[STANDARD_DN_MM.length - 1]!;
}

/**
 * Compute engineering duct/pipe size from system load:
 *  - HVAC ducts (`supply_air` / `return_air`): `loadValue` = airflow in L/s at 4.5 m/s
 *  - Domestic water (`cold_water` / `hot_water`): `loadValue` = fixture units (FU) at 1.8 m/s
 *  - Sanitary (`sanitary`): `loadValue` = DFU with code minimum slope (2% <= 75mm, 1% >= 100mm)
 *  - Conduit (`conduit`): `loadValue` = cable fill index -> standard DN
 */
export function sizeMepConduitOrDuct(system: BimMepSystem, loadValue = 250): MepSizingResult {
  const load = Math.max(1, loadValue);
  if (system === "supply_air" || system === "return_air") {
    const flowM3s = load / 1000;
    const targetV = 4.5;
    const areaM2 = Math.max(0.02, flowM3s / targetV);
    const heightMm = Math.max(150, Math.min(800, Math.ceil((Math.sqrt(areaM2 * 0.6) * 1000) / 50) * 50));
    const widthMm = Math.max(200, Math.min(1800, Math.ceil(((areaM2 / (heightMm / 1000)) * 1000) / 50) * 50));
    const actualAreaM2 = (widthMm * heightMm) / 1e6;
    const eqDiam = Math.round(2 * Math.sqrt(actualAreaM2 / Math.PI) * 1000);
    return {
      shape: "rect",
      widthMm,
      heightMm,
      diameterMm: eqDiam,
      slopePct: 0,
      velocityMs: Math.round((flowM3s / actualAreaM2) * 100) / 100,
    };
  }
  if (system === "sanitary") {
    const dn = load <= 6 ? 50 : load <= 20 ? 80 : load <= 160 ? 100 : load <= 360 ? 150 : 200;
    return {
      shape: "round",
      widthMm: dn,
      heightMm: dn,
      diameterMm: dn,
      slopePct: dn <= 80 ? 2.0 : 1.0,
      velocityMs: 1.1,
    };
  }
  if (system === "conduit") {
    const dn = load <= 10 ? 25 : load <= 25 ? 32 : load <= 50 ? 50 : 80;
    return {
      shape: "round",
      widthMm: dn,
      heightMm: dn,
      diameterMm: dn,
      slopePct: 0,
      velocityMs: 0,
    };
  }
  // Domestic cold/hot water: Hunter's curve rough L/s approximation
  const flowM3s = Math.max(0.0004, Math.sqrt(load) * 0.00045);
  const rawDiamMm = Math.sqrt((4 * flowM3s) / (Math.PI * 1.8)) * 1000;
  const dn = nextStandardDn(rawDiamMm);
  return {
    shape: "round",
    widthMm: dn,
    heightMm: dn,
    diameterMm: dn,
    slopePct: 0,
    velocityMs: 1.8,
  };
}

interface ObstacleRect {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

function collectObstacles(model: ElementModel, levelId: string, padMm: number): ObstacleRect[] {
  const obs: ObstacleRect[] = [];
  for (const el of model.elementsOfCategory("column")) {
    if (el.level !== levelId || el.location?.kind !== "line") continue;
    const w = Number(el.parameters.width ?? model.type(el.typeId)?.values.width ?? 400);
    const half = w * 0.5 + padMm;
    const cx = (el.location.start.x + el.location.end.x) * 0.5;
    const cy = (el.location.start.y + el.location.end.y) * 0.5;
    obs.push({
      minX: cx - half,
      minY: cy - half,
      maxX: cx + half,
      maxY: cy + half,
    });
  }
  for (const el of model.elementsOfCategory("stair")) {
    if (el.level !== levelId || el.location?.kind !== "line") continue;
    const w = Number(el.parameters.width ?? 1100) * 0.5 + padMm;
    obs.push({
      minX: Math.min(el.location.start.x, el.location.end.x) - w,
      minY: Math.min(el.location.start.y, el.location.end.y) - w,
      maxX: Math.max(el.location.start.x, el.location.end.x) + w,
      maxY: Math.max(el.location.start.y, el.location.end.y) + w,
    });
  }
  return obs;
}

function isBlocked(x: number, y: number, obs: readonly ObstacleRect[]): boolean {
  for (const r of obs) {
    if (x >= r.minX && x <= r.maxX && y >= r.minY && y <= r.maxY) return true;
  }
  return false;
}

/** Orthogonal A* pathfinder with bend penalty to minimize elbows. */
export function findOrthogonalMepPath(
  start: Point,
  end: Point,
  obstacles: readonly ObstacleRect[],
  gridStepMm = 400,
): Point[] {
  const step = Math.max(200, gridStepMm);
  const pad = Math.max(2400, step * 6);
  const minX = Math.min(start.x, end.x) - pad;
  const minY = Math.min(start.y, end.y) - pad;
  const maxX = Math.max(start.x, end.x) + pad;
  const maxY = Math.max(start.y, end.y) + pad;
  const cols = Math.min(90, Math.max(4, Math.ceil((maxX - minX) / step)));
  const rows = Math.min(90, Math.max(4, Math.ceil((maxY - minY) / step)));
  const stepX = (maxX - minX) / cols;
  const stepY = (maxY - minY) / rows;

  const toCell = (p: Point): [number, number] => [
    Math.max(0, Math.min(cols, Math.round((p.x - minX) / stepX))),
    Math.max(0, Math.min(rows, Math.round((p.y - minY) / stepY))),
  ];
  const toWorld = (cx: number, cy: number): Point => ({
    x: minX + cx * stepX,
    y: minY + cy * stepY,
  });

  const [sx, sy] = toCell(start);
  const [gx, gy] = toCell(end);
  const key = (cx: number, cy: number) => cy * (cols + 1) + cx;
  const startKey = key(sx, sy);
  const goalKey = key(gx, gy);

  const gScore = new Map<number, number>([[startKey, 0]]);
  const cameFrom = new Map<number, number>();
  const dirFrom = new Map<number, number>();
  const open = new Set<number>([startKey]);
  const closed = new Set<number>();
  const dirs: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  let found = false;
  let iter = 0;
  while (open.size > 0 && iter++ < 4500) {
    let bestK = -1;
    let bestF = Infinity;
    for (const k of open) {
      const cx = k % (cols + 1);
      const cy = Math.floor(k / (cols + 1));
      const h = (Math.abs(gx - cx) + Math.abs(gy - cy)) * step;
      const f = (gScore.get(k) ?? Infinity) + h;
      if (f < bestF) {
        bestF = f;
        bestK = k;
      }
    }
    if (bestK === goalKey) {
      found = true;
      break;
    }
    open.delete(bestK);
    closed.add(bestK);
    const cx = bestK % (cols + 1);
    const cy = Math.floor(bestK / (cols + 1));
    const prevDir = dirFrom.get(bestK) ?? -1;

    for (let d = 0; d < 4; d++) {
      const nx = cx + dirs[d]![0];
      const ny = cy + dirs[d]![1];
      if (nx < 0 || nx > cols || ny < 0 || ny > rows) continue;
      const nk = key(nx, ny);
      if (closed.has(nk)) continue;
      if (nk !== goalKey && nk !== startKey) {
        const w = toWorld(nx, ny);
        if (isBlocked(w.x, w.y, obstacles)) continue;
      }
      const bendPenalty = prevDir !== -1 && prevDir !== d ? step * 1.5 : 0;
      const tentative = (gScore.get(bestK) ?? Infinity) + step + bendPenalty;
      if (tentative < (gScore.get(nk) ?? Infinity)) {
        cameFrom.set(nk, bestK);
        dirFrom.set(nk, d);
        gScore.set(nk, tentative);
        open.add(nk);
      }
    }
  }

  if (!found) {
    return [start, { x: end.x, y: start.y }, end];
  }

  const rawPts: Point[] = [];
  let cur: number | undefined = goalKey;
  while (cur !== undefined) {
    const cx = cur % (cols + 1);
    const cy = Math.floor(cur / (cols + 1));
    rawPts.push(toWorld(cx, cy));
    cur = cameFrom.get(cur);
  }
  rawPts.reverse();
  rawPts[0] = start;
  rawPts[rawPts.length - 1] = end;

  // Simplify collinear interior points
  const simplified: Point[] = [rawPts[0]!];
  for (let i = 1; i < rawPts.length - 1; i++) {
    const prev = simplified[simplified.length - 1]!;
    const curr = rawPts[i]!;
    const next = rawPts[i + 1]!;
    const collinX = Math.abs(prev.x - curr.x) < 1 && Math.abs(curr.x - next.x) < 1;
    const collinY = Math.abs(prev.y - curr.y) < 1 && Math.abs(curr.y - next.y) < 1;
    if (!collinX && !collinY) simplified.push(curr);
  }
  simplified.push(rawPts[rawPts.length - 1]!);
  return simplified;
}

/** Auto-route, auto-size, clash-resolve, and sleeve a native BIM MEP run. */
export function routeMepWithAStar(
  model: ElementModel,
  opts: MepAutoRouteOptions,
): MepAutoRouteResult {
  const level = (opts.levelId ? model.level(opts.levelId) : undefined) ?? model.activeLevel() ?? model.levels()[0];
  if (!level) {
    return {
      runsCreated: 0,
      bendsCount: 0,
      sleevesCreated: 0,
      clashesAdjusted: 0,
      sizedWidthMm: 0,
      sizedHeightMm: 0,
      sizedDiameterMm: 0,
      slopePct: 0,
      totalLengthM: 0,
    };
  }
  const sizing = sizeMepConduitOrDuct(opts.system, opts.loadValue);
  const padMm = opts.clearanceMm ?? Math.max(sizing.widthMm, sizing.heightMm) * 0.6;
  const obstacles = collectObstacles(model, level.id, padMm);
  const waypoints = findOrthogonalMepPath(opts.start, opts.end, obstacles, opts.gridStepMm ?? 400);

  let runsCreated = 0;
  let totalLenMm = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i]!;
    const b = waypoints[i + 1]!;
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (segLen < 10) continue;
    totalLenMm += segLen;
    const el = createBimMepRun(model, {
      start: a,
      end: b,
      levelId: level.id,
      system: opts.system,
      shape: sizing.shape,
      widthMm: sizing.widthMm,
      heightMm: sizing.heightMm,
      diameterMm: sizing.diameterMm,
      elevationMm: opts.elevationMm,
      slopePct: sizing.slopePct,
    });
    if (el) runsCreated++;
  }

  const clashRes = resolveBimMepClashes(model);
  const sleevesRes = createWallPenetrationSleeves(model, 50);

  return {
    runsCreated,
    bendsCount: Math.max(0, waypoints.length - 2),
    sleevesCreated: sleevesRes.created,
    clashesAdjusted: clashRes.adjusted,
    sizedWidthMm: sizing.widthMm,
    sizedHeightMm: sizing.heightMm,
    sizedDiameterMm: sizing.diameterMm,
    slopePct: sizing.slopePct,
    totalLengthM: Math.round((totalLenMm / 1000) * 100) / 100,
  };
}
