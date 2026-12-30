import type { Point } from "./vec";
import type { BlockDefinition } from "../scene/block";
import {
  DEFAULT_APPEARANCE,
  makeCircle,
  makeLine,
  type BlockRefEntity,
  type Entity,
  type SolidEntity,
} from "../scene/entity";
import type { SolidPrimitive } from "../scene/solid";

/**
 * Deterministic Seeded Poisson-Disk & Path-Station 3D Entourage Scatter Engine
 * (`SCATTER3D` / `ENTOURAGE`).
 *
 * Generates shared `BlockDefinition` assets (trees, shrubs, bollards, benches,
 * scale figures) and places non-overlapping `BlockRefEntity` instances with
 * controlled yaw and scale jitter so hundreds of assets stay lightweight.
 */

export type EntourageAssetKind =
  | "deciduous_tree"
  | "conifer_tree"
  | "shrub"
  | "bollard_light"
  | "bench"
  | "person_figure";

export interface ScatterPlacement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotationRad: number;
  readonly scale: number;
}

export interface ScatterOptions {
  readonly asset: EntourageAssetKind;
  readonly minSpacingMm: number;
  readonly maxCount?: number;
  readonly seed?: number;
  readonly scaleJitter?: number;
  readonly elevationMm?: number;
}

export interface ScatterResult {
  readonly blockName: string;
  readonly blockDefinition: BlockDefinition;
  readonly placements: readonly ScatterPlacement[];
  readonly instances: readonly BlockRefEntity[];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pointInPoly(p: Point, poly: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]!.x;
    const yi = poly[i]!.y;
    const xj = poly[j]!.x;
    const yj = poly[j]!.y;
    const intersect =
      yi > p.y !== yj > p.y &&
      p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Build a lightweight shared architectural entourage `BlockDefinition` with both 2D plan symbols and 3D shaded/path-traceable solids. */
export function buildEntourageBlock(
  asset: EntourageAssetKind,
  nextId: () => string,
  layerId = "ENTOURAGE_3D",
): { readonly blockName: string; readonly definition: BlockDefinition } {
  const blockName = "ENT_" + asset.toUpperCase();
  const entities: Entity[] = [];
  const makeSolid = (
    primitive: SolidPrimitive,
    color: string,
    x = 0,
    y = 0,
    z = 0,
  ): SolidEntity => ({
    id: nextId(),
    type: "solid",
    layerId,
    ...DEFAULT_APPEARANCE,
    color,
    elevation: z,
    at: { x, y },
    rotation: 0,
    primitive,
  });

  if (asset === "deciduous_tree") {
    entities.push(
      { ...makeCircle(nextId(), { x: 0, y: 0 }, 2200, layerId), ...DEFAULT_APPEARANCE, color: "#16a34a" },
      { ...makeCircle(nextId(), { x: 0, y: 0 }, 250, layerId), ...DEFAULT_APPEARANCE, color: "#92400e" },
      { ...makeLine(nextId(), { x: -1600, y: 0 }, { x: 1600, y: 0 }, layerId), ...DEFAULT_APPEARANCE, color: "#22c55e" },
      { ...makeLine(nextId(), { x: 0, y: -1600 }, { x: 0, y: 1600 }, layerId), ...DEFAULT_APPEARANCE, color: "#22c55e" },
      makeSolid({ kind: "cylinder", radius: 180, height: 2200 }, "#78350f", 0, 0, 0),
      makeSolid({ kind: "sphere", radius: 1750 }, "#15803d", 0, 0, 3400),
      makeSolid({ kind: "sphere", radius: 1350 }, "#22c55e", 0, 0, 4200),
    );
  } else if (asset === "conifer_tree") {
    entities.push(
      { ...makeCircle(nextId(), { x: 0, y: 0 }, 1500, layerId), ...DEFAULT_APPEARANCE, color: "#15803d" },
      { ...makeCircle(nextId(), { x: 0, y: 0 }, 750, layerId), ...DEFAULT_APPEARANCE, color: "#166534" },
      { ...makeCircle(nextId(), { x: 0, y: 0 }, 180, layerId), ...DEFAULT_APPEARANCE, color: "#78350f" },
      makeSolid({ kind: "cylinder", radius: 140, height: 1400 }, "#78350f", 0, 0, 0),
      makeSolid({ kind: "cone", radius: 1400, topRadius: 150, height: 2800 }, "#166534", 0, 0, 1100),
      makeSolid({ kind: "cone", radius: 1000, topRadius: 0, height: 2400 }, "#15803d", 0, 0, 3100),
    );
  } else if (asset === "shrub") {
    entities.push(
      { ...makeCircle(nextId(), { x: 0, y: 0 }, 650, layerId), ...DEFAULT_APPEARANCE, color: "#4ade80" },
      { ...makeCircle(nextId(), { x: 240, y: 180 }, 380, layerId), ...DEFAULT_APPEARANCE, color: "#22c55e" },
      makeSolid({ kind: "sphere", radius: 580 }, "#16a34a", 0, 0, 450),
      makeSolid({ kind: "sphere", radius: 420 }, "#4ade80", 280, 180, 380),
    );
  } else if (asset === "bollard_light") {
    entities.push(
      { ...makeCircle(nextId(), { x: 0, y: 0 }, 140, layerId), ...DEFAULT_APPEARANCE, color: "#facc15" },
      { ...makeCircle(nextId(), { x: 0, y: 0 }, 75, layerId), ...DEFAULT_APPEARANCE, color: "#94a3b8" },
      makeSolid({ kind: "cylinder", radius: 95, height: 850 }, "#334155", 0, 0, 0),
      makeSolid({ kind: "cylinder", radius: 90, height: 140 }, "#fde047", 0, 0, 850),
    );
  } else if (asset === "bench") {
    entities.push(
      { ...makeLine(nextId(), { x: -900, y: -250 }, { x: 900, y: -250 }, layerId), ...DEFAULT_APPEARANCE, color: "#b45309" },
      { ...makeLine(nextId(), { x: 900, y: -250 }, { x: 900, y: 250 }, layerId), ...DEFAULT_APPEARANCE, color: "#b45309" },
      { ...makeLine(nextId(), { x: 900, y: 250 }, { x: -900, y: 250 }, layerId), ...DEFAULT_APPEARANCE, color: "#b45309" },
      { ...makeLine(nextId(), { x: -900, y: 250 }, { x: -900, y: -250 }, layerId), ...DEFAULT_APPEARANCE, color: "#b45309" },
      makeSolid({ kind: "box", length: 120, width: 460, height: 420 }, "#334155", -720, 0, 0),
      makeSolid({ kind: "box", length: 120, width: 460, height: 420 }, "#334155", 720, 0, 0),
      makeSolid({ kind: "box", length: 1800, width: 480, height: 70 }, "#b45309", 0, 0, 420),
      makeSolid({ kind: "box", length: 1800, width: 70, height: 380 }, "#92400e", 0, 200, 490),
    );
  } else {
    // person_figure
    entities.push(
      { ...makeCircle(nextId(), { x: 0, y: 0 }, 240, layerId), ...DEFAULT_APPEARANCE, color: "#38bdf8" },
      { ...makeLine(nextId(), { x: -240, y: 0 }, { x: 240, y: 0 }, layerId), ...DEFAULT_APPEARANCE, color: "#0ea5e9" },
      makeSolid({ kind: "cylinder", radius: 180, height: 900 }, "#1e293b", 0, 0, 0),
      makeSolid({ kind: "cylinder", radius: 220, height: 560 }, "#0284c7", 0, 0, 900),
      makeSolid({ kind: "sphere", radius: 135 }, "#e2e8f0", 0, 0, 1620),
    );
  }

  return {
    blockName,
    definition: {
      id: blockName,
      name: blockName,
      basePoint: { x: 0, y: 0 },
      entities,
    },
  };
}

/**
 * Scatter non-overlapping 3D entourage block references inside a closed polygon
 * (Poisson-disk dart throwing) or along an open path polyline.
 */
export function scatterEntourageInRegion(
  points: readonly Point[],
  closed: boolean,
  nextId: () => string,
  opts: ScatterOptions,
  layerId = "ENTOURAGE_3D",
): ScatterResult {
  const minDist = Math.max(300, opts.minSpacingMm);
  const maxCount = Math.max(1, Math.min(300, opts.maxCount ?? 60));
  const jitter = Math.max(0, Math.min(0.4, opts.scaleJitter ?? 0.2));
  const elev = opts.elevationMm ?? 0;
  const rng = mulberry32(opts.seed ?? 9043);

  const { blockName, definition } = buildEntourageBlock(opts.asset, nextId, layerId);
  const placements: ScatterPlacement[] = [];

  if (!closed && points.length >= 2) {
    // Path-station scatter along open polyline
    let carry = 0;
    for (let i = 0; i < points.length - 1 && placements.length < maxCount; i++) {
      const a = points[i]!;
      const b = points[i + 1]!;
      const segLen = Math.hypot(b.x - a.x, b.y - a.y);
      if (segLen < 1) continue;
      const heading = Math.atan2(b.y - a.y, b.x - a.x);
      let d = carry;
      while (d <= segLen && placements.length < maxCount) {
        const t = d / segLen;
        placements.push({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          z: elev,
          rotationRad: heading + (rng() - 0.5) * 0.25,
          scale: 1 + (rng() * 2 - 1) * jitter,
        });
        d += minDist;
      }
      carry = d - segLen;
    }
  } else if (points.length >= 3) {
    // Poisson-disk dart throwing inside closed polygon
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
    const minDist2 = minDist * minDist;
    const maxAttempts = maxCount * 24;
    for (let attempt = 0; attempt < maxAttempts && placements.length < maxCount; attempt++) {
      const cand = {
        x: minX + rng() * (maxX - minX),
        y: minY + rng() * (maxY - minY),
      };
      if (!pointInPoly(cand, points)) continue;
      let ok = true;
      for (const p of placements) {
        const d2 = (cand.x - p.x) ** 2 + (cand.y - p.y) ** 2;
        if (d2 < minDist2) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      placements.push({
        x: cand.x,
        y: cand.y,
        z: elev,
        rotationRad: rng() * Math.PI * 2,
        scale: 1 + (rng() * 2 - 1) * jitter,
      });
    }
  }

  const instances: BlockRefEntity[] = placements.map((p) => ({
    id: nextId(),
    type: "blockref",
    layerId,
    ...DEFAULT_APPEARANCE,
    definitionId: blockName,
    at: { x: p.x, y: p.y },
    rotation: p.rotationRad,
    scale: { x: p.scale, y: p.scale },
    elevation: p.z,
  }));

  return {
    blockName,
    blockDefinition: definition,
    placements,
    instances,
  };
}
