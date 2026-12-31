import type { Point } from "./vec";
import type { BlockDefinition } from "../scene/block";
import {
  DEFAULT_APPEARANCE,
  entityBounds,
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
  | "person_figure"
  | "car_sedan"
  | "street_lamp"
  | "planter_box"
  | "hedge_row"
  | "outdoor_table";

export type EntourageSeason = "spring" | "summer" | "autumn" | "winter";

export interface ScatterPlacement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotationRad: number;
  readonly scale: number;
}

export interface ScatterExclusionRect {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export interface CollectExclusionOptions {
  readonly ignoreLayerIds?: ReadonlySet<string>;
  readonly mergeGapMm?: number;
  readonly maxGroundCoverageRatio?: number;
}

export function entourageClearanceMm(asset: EntourageAssetKind): number {
  switch (asset) {
    case "deciduous_tree":
      return 2200;
    case "conifer_tree":
      return 1500;
    case "shrub":
      return 700;
    case "bench":
      return 1000;
    case "bollard_light":
      return 450;
    case "person_figure":
      return 450;
    case "car_sedan":
      return 2400;
    case "street_lamp":
      return 600;
    case "planter_box":
      return 900;
    case "hedge_row":
      return 900;
    case "outdoor_table":
      return 1400;
  }
}

/**
 * Build a Z-elevation sampler from any wide triangulated terrain/TIN solid
 * (`imported` mesh >= 10 m XY span) so scattered trees, benches, and bollards
 * drape flush onto sloped hillsides instead of floating at Z = 0.
 */
export function buildTerrainElevationSampler(
  entities: Iterable<Entity>,
  minSpanMm = 10_000,
): ((x: number, y: number) => number) | undefined {
  interface Tri {
    readonly ax: number;
    readonly ay: number;
    readonly az: number;
    readonly bx: number;
    readonly by: number;
    readonly bz: number;
    readonly cx: number;
    readonly cy: number;
    readonly cz: number;
    readonly minX: number;
    readonly maxX: number;
    readonly minY: number;
    readonly maxY: number;
    readonly invDet: number;
  }

  const tris: Tri[] = [];
  for (const e of entities) {
    if (e.type !== "solid") continue;
    if (e.primitive.kind !== "imported") continue;
    const b = entityBounds(e);
    if (
      !Number.isFinite(b.minX) ||
      !Number.isFinite(b.maxX) ||
      !Number.isFinite(b.minY) ||
      !Number.isFinite(b.maxY)
    ) {
      continue;
    }
    const spanX = b.maxX - b.minX;
    const spanY = b.maxY - b.minY;
    if (spanX < minSpanMm || spanY < minSpanMm) continue;
    const name = (e.primitive.name ?? "").toLowerCase();
    const layer = e.layerId.toLowerCase();
    const looksLikeTerrain =
      name.includes("terrain") ||
      name.includes("topo") ||
      name.includes("grade") ||
      name.includes("hill") ||
      layer.includes("topo") ||
      layer.includes("terrain") ||
      layer.includes("site");
    if (!looksLikeTerrain) continue;

    const { verts, tris: idx } = e.primitive.mesh;
    const ox = e.at.x;
    const oy = e.at.y;
    const oz = e.elevation ?? 0;
    for (let i = 0; i + 2 < idx.length; i += 3) {
      const i0 = idx[i]! * 3;
      const i1 = idx[i + 1]! * 3;
      const i2 = idx[i + 2]! * 3;
      if (i0 + 2 >= verts.length || i1 + 2 >= verts.length || i2 + 2 >= verts.length) continue;
      const ax = verts[i0]! + ox;
      const ay = verts[i0 + 1]! + oy;
      const az = verts[i0 + 2]! + oz;
      const bx = verts[i1]! + ox;
      const by = verts[i1 + 1]! + oy;
      const bz = verts[i1 + 2]! + oz;
      const cx = verts[i2]! + ox;
      const cy = verts[i2 + 1]! + oy;
      const cz = verts[i2 + 2]! + oz;
      const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(det) < 1e-6) continue;
      tris.push({
        ax, ay, az, bx, by, bz, cx, cy, cz,
        minX: Math.min(ax, bx, cx),
        maxX: Math.max(ax, bx, cx),
        minY: Math.min(ay, by, cy),
        maxY: Math.max(ay, by, cy),
        invDet: 1 / det,
      });
    }
  }

  if (tris.length === 0) return undefined;
  return (x: number, y: number): number => {
    let bestZ: number | undefined;
    for (let i = 0; i < tris.length; i++) {
      const t = tris[i]!;
      if (x < t.minX || x > t.maxX || y < t.minY || y > t.maxY) continue;
      const w0 = ((t.by - t.cy) * (x - t.cx) + (t.cx - t.bx) * (y - t.cy)) * t.invDet;
      const w1 = ((t.cy - t.ay) * (x - t.cx) + (t.ax - t.cx) * (y - t.cy)) * t.invDet;
      const w2 = 1 - w0 - w1;
      if (w0 >= -1e-4 && w1 >= -1e-4 && w2 >= -1e-4) {
        const z = w0 * t.az + w1 * t.bz + w2 * t.cz;
        if (bestZ === undefined || z > bestZ) bestZ = z;
      }
    }
    return bestZ ?? 0;
  };
}

/**
 * Collect merged 2D XY exclusion footprints from existing solid entities
 * (such as BIM walls, slabs, and roofs) inside a scatter region so entourage
 * stays cleanly outside buildings while still scattering across site terrain.
 */
export function collectScatterExclusionRegions(
  entities: Iterable<Entity>,
  scatterRegion: readonly Point[],
  opts?: CollectExclusionOptions,
): ScatterExclusionRect[] {
  if (scatterRegion.length === 0) return [];
  const mergeGapMm = opts?.mergeGapMm ?? 1500;
  const maxGroundCoverageRatio = opts?.maxGroundCoverageRatio ?? 0.85;
  const ignoreLayerIds = opts?.ignoreLayerIds;

  let sMinX = Infinity;
  let sMaxX = -Infinity;
  let sMinY = Infinity;
  let sMaxY = -Infinity;
  for (const p of scatterRegion) {
    if (p.x < sMinX) sMinX = p.x;
    if (p.x > sMaxX) sMaxX = p.x;
    if (p.y < sMinY) sMinY = p.y;
    if (p.y > sMaxY) sMaxY = p.y;
  }
  const scatterArea = Math.max(1, (sMaxX - sMinX) * (sMaxY - sMinY));
  const pad = mergeGapMm + 3000;
  const expandMinX = sMinX - pad;
  const expandMaxX = sMaxX + pad;
  const expandMinY = sMinY - pad;
  const expandMaxY = sMaxY + pad;

  const boxes: ScatterExclusionRect[] = [];
  for (const e of entities) {
    if (e.type !== "solid") continue;
    if (ignoreLayerIds?.has(e.layerId)) continue;
    const b = entityBounds(e);
    if (
      !Number.isFinite(b.minX) ||
      !Number.isFinite(b.maxX) ||
      !Number.isFinite(b.minY) ||
      !Number.isFinite(b.maxY)
    ) {
      continue;
    }
    if (
      b.maxX < expandMinX ||
      b.minX > expandMaxX ||
      b.maxY < expandMinY ||
      b.minY > expandMaxY
    ) {
      continue;
    }
    const ox = Math.max(0, Math.min(b.maxX, sMaxX) - Math.max(b.minX, sMinX));
    const oy = Math.max(0, Math.min(b.maxY, sMaxY) - Math.max(b.minY, sMinY));
    if (scatterRegion.length >= 3 && (ox * oy) / scatterArea >= maxGroundCoverageRatio) {
      continue;
    }
    boxes.push({ minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: b.maxY });
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i]!;
      for (let j = i + 1; j < boxes.length; j++) {
        const b = boxes[j]!;
        const separated =
          a.maxX + mergeGapMm < b.minX ||
          b.maxX + mergeGapMm < a.minX ||
          a.maxY + mergeGapMm < b.minY ||
          b.maxY + mergeGapMm < a.minY;
        if (separated) continue;
        boxes[i] = {
          minX: Math.min(a.minX, b.minX),
          maxX: Math.max(a.maxX, b.maxX),
          minY: Math.min(a.minY, b.minY),
          maxY: Math.max(a.maxY, b.maxY),
        };
        boxes.splice(j, 1);
        changed = true;
        break;
      }
      if (changed) break;
    }
  }

  return boxes;
}

export interface ScatterOptions {
  readonly asset: EntourageAssetKind;
  readonly minSpacingMm: number;
  readonly maxCount?: number;
  readonly seed?: number;
  readonly scaleJitter?: number;
  readonly elevationMm?: number;
  readonly season?: EntourageSeason;
  readonly sampleElevationMm?: (x: number, y: number) => number;
  readonly excludeRegions?: readonly ScatterExclusionRect[];
  readonly excludeMarginMm?: number;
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

function foliagePalette(season: EntourageSeason): {
  readonly primary: string;
  readonly mid: string;
  readonly highlight: string;
  readonly coniferDark: string;
  readonly coniferLight: string;
  readonly bark: string;
} {
  if (season === "spring") {
    return {
      primary: "#65a30d",
      mid: "#86efac",
      highlight: "#f9a8d4",
      coniferDark: "#166534",
      coniferLight: "#22c55e",
      bark: "#78350f",
    };
  }
  if (season === "autumn") {
    return {
      primary: "#b45309",
      mid: "#ea580c",
      highlight: "#facc15",
      coniferDark: "#14532d",
      coniferLight: "#166534",
      bark: "#57280b",
    };
  }
  if (season === "winter") {
    return {
      primary: "#94a3b8",
      mid: "#cbd5e1",
      highlight: "#f1f5f9",
      coniferDark: "#334155",
      coniferLight: "#e2e8f0",
      bark: "#475569",
    };
  }
  return {
    primary: "#15803d",
    mid: "#16a34a",
    highlight: "#22c55e",
    coniferDark: "#166534",
    coniferLight: "#15803d",
    bark: "#78350f",
  };
}

/** Build a lightweight shared architectural entourage `BlockDefinition` with both 2D plan symbols and 3D shaded/path-traceable solids. */
export function buildEntourageBlock(
  asset: EntourageAssetKind,
  nextId: () => string,
  layerId = "ENTOURAGE_3D",
  season: EntourageSeason = "summer",
): { readonly blockName: string; readonly definition: BlockDefinition } {
  const seasonSuffix = season === "summer" ? "" : "_" + season.toUpperCase();
  const blockName = "ENT_" + asset.toUpperCase() + seasonSuffix;
  const pal = foliagePalette(season);
  const entities: Entity[] = [];
  const makeSolid = (
    primitive: SolidPrimitive,
    color: string,
    x = 0,
    y = 0,
    z = 0,
    rotation = 0,
  ): SolidEntity => ({
    id: nextId(),
    type: "solid",
    layerId,
    ...DEFAULT_APPEARANCE,
    color,
    elevation: z,
    at: { x, y },
    rotation,
    primitive,
  });

  if (asset === "deciduous_tree") {
    entities.push(
      { ...makeCircle(nextId(), { x: 0, y: 0 }, 2200, layerId), ...DEFAULT_APPEARANCE, color: pal.mid },
      { ...makeCircle(nextId(), { x: 0, y: 0 }, 250, layerId), ...DEFAULT_APPEARANCE, color: pal.bark },
      { ...makeLine(nextId(), { x: -1600, y: 0 }, { x: 1600, y: 0 }, layerId), ...DEFAULT_APPEARANCE, color: pal.highlight },
      { ...makeLine(nextId(), { x: 0, y: -1600 }, { x: 0, y: 1600 }, layerId), ...DEFAULT_APPEARANCE, color: pal.highlight },
      // Tapered trunk + 2 fork limbs
      makeSolid({ kind: "cone", radius: 220, topRadius: 130, height: 2600 }, pal.bark, 0, 0, 0),
      makeSolid({ kind: "cone", radius: 110, topRadius: 65, height: 1450 }, pal.bark, 420, 220, 2000, 0.4),
      makeSolid({ kind: "cone", radius: 100, topRadius: 60, height: 1350 }, pal.bark, -380, -240, 1950, -0.5),
    );
    if (season !== "winter") {
      // 5 asymmetric clustered botanical crown volumes
      entities.push(
        makeSolid({ kind: "sphere", radius: 1450 }, pal.primary, 0, 0, 3650),
        makeSolid({ kind: "sphere", radius: 1100 }, pal.mid, 950, 480, 3300),
        makeSolid({ kind: "sphere", radius: 1050 }, pal.mid, -900, -450, 3250),
        makeSolid({ kind: "sphere", radius: 980 }, pal.highlight, -420, 780, 3950),
        makeSolid({ kind: "sphere", radius: 920 }, pal.highlight, 520, -680, 4150),
      );
    } else {
      // Minimal frosted winter twig clusters
      entities.push(
        makeSolid({ kind: "cone", radius: 75, topRadius: 30, height: 1100 }, pal.bark, 750, -420, 2600),
        makeSolid({ kind: "sphere", radius: 480 }, pal.highlight, 0, 0, 3900),
      );
    }
  } else if (asset === "conifer_tree") {
    entities.push(
      { ...makeCircle(nextId(), { x: 0, y: 0 }, 1500, layerId), ...DEFAULT_APPEARANCE, color: pal.coniferDark },
      { ...makeCircle(nextId(), { x: 0, y: 0 }, 750, layerId), ...DEFAULT_APPEARANCE, color: pal.coniferLight },
      { ...makeCircle(nextId(), { x: 0, y: 0 }, 180, layerId), ...DEFAULT_APPEARANCE, color: pal.bark },
      makeSolid({ kind: "cylinder", radius: 150, height: 1500 }, pal.bark, 0, 0, 0),
      makeSolid({ kind: "cone", radius: 1500, topRadius: 320, height: 2200 }, pal.coniferDark, 0, 0, 1050),
      makeSolid({ kind: "cone", radius: 1180, topRadius: 210, height: 2100 }, pal.coniferLight, 0, 0, 2450),
      makeSolid({ kind: "cone", radius: 820, topRadius: 0, height: 2050 }, pal.coniferDark, 0, 0, 3750),
    );
  } else if (asset === "shrub") {
    entities.push(
      { ...makeCircle(nextId(), { x: 0, y: 0 }, 650, layerId), ...DEFAULT_APPEARANCE, color: pal.mid },
      { ...makeCircle(nextId(), { x: 240, y: 180 }, 380, layerId), ...DEFAULT_APPEARANCE, color: pal.highlight },
      makeSolid({ kind: "sphere", radius: 580 }, pal.primary, 0, 0, 450),
      makeSolid({ kind: "sphere", radius: 420 }, pal.highlight, 280, 180, 380),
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
  } else if (asset === "car_sedan") {
    entities.push(
      { ...makeLine(nextId(), { x: -2250, y: -900 }, { x: 2250, y: -900 }, layerId), ...DEFAULT_APPEARANCE, color: "#64748b" },
      { ...makeLine(nextId(), { x: 2250, y: -900 }, { x: 2250, y: 900 }, layerId), ...DEFAULT_APPEARANCE, color: "#64748b" },
      { ...makeLine(nextId(), { x: 2250, y: 900 }, { x: -2250, y: 900 }, layerId), ...DEFAULT_APPEARANCE, color: "#64748b" },
      { ...makeLine(nextId(), { x: -2250, y: 900 }, { x: -2250, y: -900 }, layerId), ...DEFAULT_APPEARANCE, color: "#64748b" },
      // Lower body + upper greenhouse cabin + 4 wheels
      makeSolid({ kind: "box", length: 4500, width: 1800, height: 680 }, "#475569", 0, 0, 280),
      makeSolid({ kind: "box", length: 2200, width: 1580, height: 540 }, "#94a3b8", -200, 0, 960),
      makeSolid({ kind: "cylinder", radius: 330, height: 220 }, "#0f172a", -1380, -820, 0),
      makeSolid({ kind: "cylinder", radius: 330, height: 220 }, "#0f172a", 1380, -820, 0),
      makeSolid({ kind: "cylinder", radius: 330, height: 220 }, "#0f172a", -1380, 820, 0),
      makeSolid({ kind: "cylinder", radius: 330, height: 220 }, "#0f172a", 1380, 820, 0),
    );
  } else if (asset === "street_lamp") {
    entities.push(
      { ...makeCircle(nextId(), { x: 0, y: 0 }, 240, layerId), ...DEFAULT_APPEARANCE, color: "#fde047" },
      { ...makeLine(nextId(), { x: 0, y: 0 }, { x: 950, y: 0 }, layerId), ...DEFAULT_APPEARANCE, color: "#64748b" },
      makeSolid({ kind: "cylinder", radius: 130, height: 420 }, "#334155", 0, 0, 0),
      makeSolid({ kind: "cone", radius: 95, topRadius: 65, height: 4800 }, "#475569", 0, 0, 420),
      makeSolid({ kind: "box", length: 1150, width: 90, height: 80 }, "#475569", 540, 0, 5140),
      makeSolid({ kind: "box", length: 420, width: 240, height: 90 }, "#fef08a", 960, 0, 5050),
    );
  } else if (asset === "planter_box") {
    entities.push(
      { ...makeLine(nextId(), { x: -750, y: -450 }, { x: 750, y: -450 }, layerId), ...DEFAULT_APPEARANCE, color: "#94a3b8" },
      { ...makeLine(nextId(), { x: 750, y: -450 }, { x: 750, y: 450 }, layerId), ...DEFAULT_APPEARANCE, color: "#94a3b8" },
      { ...makeLine(nextId(), { x: 750, y: 450 }, { x: -750, y: 450 }, layerId), ...DEFAULT_APPEARANCE, color: "#94a3b8" },
      { ...makeLine(nextId(), { x: -750, y: 450 }, { x: -750, y: -450 }, layerId), ...DEFAULT_APPEARANCE, color: "#94a3b8" },
      makeSolid({ kind: "box", length: 1500, width: 900, height: 550 }, "#94a3b8", 0, 0, 0),
      makeSolid({ kind: "sphere", radius: 390 }, pal.primary, -340, 0, 760),
      makeSolid({ kind: "sphere", radius: 420 }, pal.mid, 280, 100, 810),
    );
  } else if (asset === "hedge_row") {
    entities.push(
      { ...makeLine(nextId(), { x: -1200, y: -350 }, { x: 1200, y: -350 }, layerId), ...DEFAULT_APPEARANCE, color: pal.primary },
      { ...makeLine(nextId(), { x: 1200, y: -350 }, { x: 1200, y: 350 }, layerId), ...DEFAULT_APPEARANCE, color: pal.primary },
      { ...makeLine(nextId(), { x: 1200, y: 350 }, { x: -1200, y: 350 }, layerId), ...DEFAULT_APPEARANCE, color: pal.primary },
      { ...makeLine(nextId(), { x: -1200, y: 350 }, { x: -1200, y: -350 }, layerId), ...DEFAULT_APPEARANCE, color: pal.primary },
      makeSolid({ kind: "box", length: 2400, width: 650, height: 950 }, pal.primary, 0, 0, 0),
      makeSolid({ kind: "sphere", radius: 360 }, pal.highlight, -620, 0, 920),
      makeSolid({ kind: "sphere", radius: 380 }, pal.mid, 0, 0, 940),
      makeSolid({ kind: "sphere", radius: 350 }, pal.highlight, 640, 0, 910),
    );
  } else if (asset === "outdoor_table") {
    entities.push(
      { ...makeCircle(nextId(), { x: 0, y: 0 }, 1150, layerId), ...DEFAULT_APPEARANCE, color: "#f8fafc" },
      { ...makeCircle(nextId(), { x: 0, y: 0 }, 520, layerId), ...DEFAULT_APPEARANCE, color: "#b45309" },
      makeSolid({ kind: "cylinder", radius: 80, height: 740 }, "#334155", 0, 0, 0),
      makeSolid({ kind: "cylinder", radius: 520, height: 55 }, "#b45309", 0, 0, 740),
      makeSolid({ kind: "cylinder", radius: 32, height: 1550 }, "#475569", 0, 0, 795),
      makeSolid({ kind: "cone", radius: 1180, topRadius: 60, height: 420 }, "#f1f5f9", 0, 0, 2180),
      makeSolid({ kind: "box", length: 420, width: 420, height: 440 }, "#64748b", -760, 0, 0),
      makeSolid({ kind: "box", length: 420, width: 420, height: 440 }, "#64748b", 760, 0, 0),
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

  const { blockName, definition } = buildEntourageBlock(
    opts.asset,
    nextId,
    layerId,
    opts.season ?? "summer",
  );
  const placements: ScatterPlacement[] = [];
  const sampleZ = opts.sampleElevationMm;
  const excludeRegions = opts.excludeRegions ?? [];
  const excludeMargin = Math.max(
    0,
    opts.excludeMarginMm ?? entourageClearanceMm(opts.asset),
  );
  const isExcluded = (p: Point): boolean => {
    for (const r of excludeRegions) {
      if (
        p.x >= r.minX - excludeMargin &&
        p.x <= r.maxX + excludeMargin &&
        p.y >= r.minY - excludeMargin &&
        p.y <= r.maxY + excludeMargin
      ) {
        return true;
      }
    }
    return false;
  };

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
        const pt = {
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
        };
        if (!isExcluded(pt)) {
          placements.push({
            x: pt.x,
            y: pt.y,
            z: sampleZ ? sampleZ(pt.x, pt.y) : elev,
            rotationRad: heading + (rng() - 0.5) * 0.25,
            scale: 1 + (rng() * 2 - 1) * jitter,
          });
        }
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
    const maxAttempts = maxCount * 48;
    for (let attempt = 0; attempt < maxAttempts && placements.length < maxCount; attempt++) {
      const cand = {
        x: minX + rng() * (maxX - minX),
        y: minY + rng() * (maxY - minY),
      };
      if (!pointInPoly(cand, points) || isExcluded(cand)) continue;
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
        z: sampleZ ? sampleZ(cand.x, cand.y) : elev,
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

export type EntourageBiomeKind = "parkland" | "streetscape" | "courtyard" | "alpine";

export interface BiomeScatterOptions {
  readonly biome: EntourageBiomeKind;
  readonly minSpacingMm?: number;
  readonly maxCount?: number;
  readonly seed?: number;
  readonly season?: EntourageSeason;
  readonly sampleElevationMm?: (x: number, y: number) => number;
  readonly excludeRegions?: readonly ScatterExclusionRect[];
}

export interface BiomeScatterResult {
  readonly blocks: readonly BlockDefinition[];
  readonly instances: readonly BlockRefEntity[];
  readonly countsByBlock: Readonly<Record<string, number>>;
}

const BIOME_SPECS: Readonly<
  Record<
    EntourageBiomeKind,
    readonly { readonly asset: EntourageAssetKind; readonly share: number; readonly spacingScale: number }[]
  >
> = {
  parkland: [
    { asset: "deciduous_tree", share: 0.48, spacingScale: 1.0 },
    { asset: "shrub", share: 0.28, spacingScale: 0.55 },
    { asset: "bench", share: 0.12, spacingScale: 0.85 },
    { asset: "bollard_light", share: 0.12, spacingScale: 0.75 },
  ],
  streetscape: [
    { asset: "street_lamp", share: 0.22, spacingScale: 0.9 },
    { asset: "planter_box", share: 0.24, spacingScale: 0.65 },
    { asset: "hedge_row", share: 0.2, spacingScale: 0.7 },
    { asset: "car_sedan", share: 0.16, spacingScale: 1.15 },
    { asset: "person_figure", share: 0.18, spacingScale: 0.6 },
  ],
  courtyard: [
    { asset: "outdoor_table", share: 0.26, spacingScale: 0.85 },
    { asset: "planter_box", share: 0.24, spacingScale: 0.65 },
    { asset: "shrub", share: 0.22, spacingScale: 0.55 },
    { asset: "bench", share: 0.14, spacingScale: 0.8 },
    { asset: "person_figure", share: 0.14, spacingScale: 0.6 },
  ],
  alpine: [
    { asset: "conifer_tree", share: 0.68, spacingScale: 0.95 },
    { asset: "shrub", share: 0.32, spacingScale: 0.6 },
  ],
};

/**
 * Deterministically scatter a curated multi-species architectural biome mix
 * (`parkland`, `streetscape`, `courtyard`, `alpine`) with cross-species
 * collision avoidance, building-footprint exclusion, and terrain draping.
 */
export function scatterBiomeInRegion(
  points: readonly Point[],
  nextId: () => string,
  opts: BiomeScatterOptions,
  layerId = "ENTOURAGE_3D",
): BiomeScatterResult {
  const spec = BIOME_SPECS[opts.biome];
  const baseSpacing = Math.max(1200, opts.minSpacingMm ?? 4500);
  const totalBudget = Math.max(4, Math.min(200, opts.maxCount ?? 64));
  const baseSeed = opts.seed ?? 9043;
  const season = opts.season ?? "summer";

  const blocks: BlockDefinition[] = [];
  const instances: BlockRefEntity[] = [];
  const countsByBlock: Record<string, number> = {};
  const dynamicExclusions: ScatterExclusionRect[] = [...(opts.excludeRegions ?? [])];

  spec.forEach((layer, idx) => {
    const layerCount = Math.max(1, Math.round(totalBudget * layer.share));
    const layerSpacing = Math.max(900, Math.round(baseSpacing * layer.spacingScale));
    const res = scatterEntourageInRegion(
      points,
      true,
      nextId,
      {
        asset: layer.asset,
        minSpacingMm: layerSpacing,
        maxCount: layerCount,
        seed: baseSeed + idx * 131,
        season,
        sampleElevationMm: opts.sampleElevationMm,
        excludeRegions: dynamicExclusions,
        excludeMarginMm: entourageClearanceMm(layer.asset),
      },
      layerId,
    );
    if (res.instances.length > 0) {
      blocks.push(res.blockDefinition);
      instances.push(...res.instances);
      countsByBlock[res.blockName] = (countsByBlock[res.blockName] ?? 0) + res.instances.length;
      const r = Math.min(1200, entourageClearanceMm(layer.asset) * 0.6);
      for (const p of res.placements) {
        dynamicExclusions.push({
          minX: p.x - r,
          maxX: p.x + r,
          minY: p.y - r,
          maxY: p.y + r,
        });
      }
    }
  });

  return { blocks, instances, countsByBlock };
}
