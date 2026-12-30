import type { Point } from "./vec";
import type { Point3 } from "./plane";
import {
  DEFAULT_APPEARANCE,
  makeLine,
  type Entity,
  type PolylineEntity,
} from "../scene/entity";

/**
 * 2D Isovist Viewshed Raycaster & Auditorium / Stadium Sightline C-Value
 * Analyzer (`SIGHTLINE` / `ISOVIST` / `CVALUE`).
 */

export interface Segment2D {
  readonly a: Point;
  readonly b: Point;
}

export interface IsovistResult {
  readonly origin: Point;
  readonly polygon: readonly Point[];
  readonly visibleAreaM2: number;
  readonly perimeterM: number;
  readonly occlusivityPct: number;
  readonly entities: readonly Entity[];
}

export interface SightlineRowInput {
  readonly distanceMm: number;
  readonly eyeElevationMm: number;
}

export interface SightlineRowResult {
  readonly rowIndex: number;
  readonly distanceMm: number;
  readonly eyeElevationMm: number;
  readonly cValueMm: number;
  readonly status: "clear" | "marginal" | "obstructed";
}

export interface SightlineReport {
  readonly focalPoint: Point3;
  readonly minCValueMm: number;
  readonly meanCValueMm: number;
  readonly passPct: number;
  readonly rows: readonly SightlineRowResult[];
  readonly rayEntities: readonly Entity[];
}

function raySegIntersect(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  seg: Segment2D,
): number | null {
  const sx = seg.b.x - seg.a.x;
  const sy = seg.b.y - seg.a.y;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-9) return null;
  const qx = seg.a.x - ox;
  const qy = seg.a.y - oy;
  const t = (qx * sy - qy * sx) / denom;
  const u = (qx * dy - qy * dx) / denom;
  if (t >= 1e-3 && u >= 0 && u <= 1) return t;
  return null;
}

/** Raycast a 360-deg 2D Isovist visibility polygon from `origin` against line obstacles. */
export function computeIsovist2D(
  origin: Point,
  obstacles: readonly Segment2D[],
  nextId: () => string,
  opts?: { readonly rayCount?: number; readonly maxRadiusMm?: number; readonly layerId?: string },
): IsovistResult {
  const rays = Math.max(24, Math.min(360, opts?.rayCount ?? 72));
  const maxR = Math.max(1000, opts?.maxRadiusMm ?? 18000);
  const layerId = opts?.layerId ?? "VIEW_ISOVIST";

  const polygon: Point[] = [];
  let occludedRays = 0;

  for (let i = 0; i < rays; i++) {
    const ang = (i / rays) * Math.PI * 2;
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    let bestT = maxR;
    let hit = false;
    for (const seg of obstacles) {
      const t = raySegIntersect(origin.x, origin.y, dx, dy, seg);
      if (t !== null && t < bestT) {
        bestT = t;
        hit = true;
      }
    }
    if (hit) occludedRays++;
    polygon.push({ x: origin.x + dx * bestT, y: origin.y + dy * bestT });
  }

  let twiceArea = 0;
  let perimMm = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    twiceArea += a.x * b.y - b.x * a.y;
    perimMm += Math.hypot(b.x - a.x, b.y - a.y);
  }

  const visibleAreaM2 = Math.round((Math.abs(twiceArea) * 0.5 / 1_000_000) * 100) / 100;
  const perimeterM = Math.round((perimMm / 1000) * 100) / 100;
  const occlusivityPct = Math.round((occludedRays / rays) * 1000) / 10;

  const polyEnt: PolylineEntity = {
    id: nextId(),
    type: "polyline",
    layerId,
    ...DEFAULT_APPEARANCE,
    color: "#06b6d4",
    closed: true,
    vertices: polygon.map((p) => ({ x: p.x, y: p.y, bulge: 0 })),
  };

  const entities: Entity[] = [polyEnt];
  const stride = Math.max(1, Math.floor(rays / 18));
  for (let i = 0; i < polygon.length; i += stride) {
    entities.push({
      ...makeLine(nextId(), origin, polygon[i]!, layerId),
      ...DEFAULT_APPEARANCE,
      color: "#22d3ee",
    });
  }

  return {
    origin,
    polygon,
    visibleAreaM2,
    perimeterM,
    occlusivityPct,
    entities,
  };
}

/**
 * Evaluate theater / stadium sightline C-Values (`mm` vertical clearance over
 * the front spectator's eye height to the stage focal point).
 */
export function computeAuditoriumSightlines(
  focalPoint: Point3,
  tierRows: readonly SightlineRowInput[],
  nextId: () => string,
  layerId = "VIEW_SIGHTLINE",
): SightlineReport {
  const rows: SightlineRowResult[] = [];
  const rayEntities: Entity[] = [];

  for (let i = 0; i < tierRows.length; i++) {
    const cur = tierRows[i]!;
    let cVal = 150;
    if (i > 0) {
      const prev = tierRows[i - 1]!;
      const dCur = Math.max(1, cur.distanceMm);
      const dPrev = Math.max(0, prev.distanceMm);
      // Ray height from current eye to focal point evaluated at previous row's distance
      const zRayAtPrev = focalPoint.z + ((cur.eyeElevationMm - focalPoint.z) * dPrev) / dCur;
      cVal = Math.round((zRayAtPrev - prev.eyeElevationMm) * 10) / 10;
    }

    const status: "clear" | "marginal" | "obstructed" =
      cVal >= 90 ? "clear" : cVal >= 60 ? "marginal" : "obstructed";
    rows.push({
      rowIndex: i + 1,
      distanceMm: cur.distanceMm,
      eyeElevationMm: cur.eyeElevationMm,
      cValueMm: cVal,
      status,
    });

    const color =
      status === "clear" ? "#22c55e" : status === "marginal" ? "#f59e0b" : "#ef4444";
    rayEntities.push({
      ...makeLine(
        nextId(),
        { x: focalPoint.x, y: focalPoint.y },
        { x: focalPoint.x + cur.distanceMm, y: focalPoint.y + (i - tierRows.length * 0.5) * 180 },
        layerId,
      ),
      ...DEFAULT_APPEARANCE,
      color,
      elevation: cur.eyeElevationMm,
    });
  }

  const evaluated = rows.slice(1);
  const minC = evaluated.length > 0 ? Math.min(...evaluated.map((r) => r.cValueMm)) : 150;
  const meanC =
    evaluated.length > 0
      ? Math.round((evaluated.reduce((s, r) => s + r.cValueMm, 0) / evaluated.length) * 10) / 10
      : 150;
  const passCount = evaluated.filter((r) => r.cValueMm >= 90).length;
  const passPct =
    evaluated.length > 0 ? Math.round((passCount / evaluated.length) * 1000) / 10 : 100;

  return {
    focalPoint,
    minCValueMm: minC,
    meanCValueMm: meanC,
    passPct,
    rows,
    rayEntities,
  };
}
