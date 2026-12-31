/**
 * Smart Automatic Foundation Generator (`AUTOFOOTING` / `bim.autoFooting`).
 *
 * Generates structural foundations beneath ground-level load-bearing walls and columns
 * in 4 modes:
 * - `stripAndPad`: continuous strip footings under walls + isolated pad footings under columns
 * - `steppedTerrain`: terrain-following stepped strip footings quantized to 400 mm vertical steps
 * - `pileFoundation`: grade beams under walls + 4-pile reinforced concrete pile caps with 3D piles
 * - `matSlab`: thickened reinforced concrete mat/raft foundation slab with perimeter toe overhang
 */

import type { Point } from "../../engine/geometry/vec";
import type { ElementId } from "../element/ids";
import {
  FOUNDATION_COLUMN_PARAMETER,
  FOUNDATION_DEPTH_PARAMETER,
  FOUNDATION_KIND_PARAMETER,
  FOUNDATION_THICKNESS_PARAMETER,
  FOUNDATION_WIDTH_PARAMETER,
  PILE_COUNT_PARAMETER,
  PILE_DIAMETER_PARAMETER,
  PILE_LENGTH_PARAMETER,
} from "../element/foundation";
import { BIM_MATERIAL_IDS } from "../element/materials";
import type { ElementModel } from "../element/model";
import { readLayers, totalThickness } from "../element/wallType";

export const AUTO_FOOTING_MODES = [
  "stripAndPad",
  "steppedTerrain",
  "pileFoundation",
  "matSlab",
] as const;

export type AutoFootingMode = (typeof AUTO_FOOTING_MODES)[number];

export const AUTO_FOOTING_TAG = "autoFooting";

export interface AutoFootingOptions {
  readonly mode?: AutoFootingMode;
  readonly sampleTerrainZ?: (x: number, y: number) => number;
  readonly includeAllWalls?: boolean;
  readonly stepQuantumMm?: number;
  readonly pileLengthMm?: number;
}

export interface AutoFootingResult {
  readonly mode: AutoFootingMode;
  readonly foundationsAdded: number;
  readonly stripCount: number;
  readonly padCount: number;
  readonly pileCapCount: number;
  readonly matCount: number;
  readonly foundationIds: readonly ElementId[];
}

function wallThicknessOf(model: ElementModel, wallId: ElementId): number {
  const w = model.element(wallId);
  if (!w) return 200;
  const ty = model.type(w.typeId);
  const rawLayers = w.parameters.layers ?? ty?.values.layers;
  if (rawLayers) {
    const parsed = readLayers(rawLayers);
    if (parsed.layers.length > 0) return totalThickness(parsed.layers);
  }
  const t = w.parameters.thickness ?? ty?.values.thickness;
  return typeof t === "number" && t > 0 ? t : 200;
}

function ensureFoundationType(
  model: ElementModel,
  name: string,
  values: Record<string, string | number | boolean>,
): string {
  const existing = model.types().find((t) => t.category === "foundation" && t.name === name);
  if (existing) return existing.id;
  const id = model.mint();
  model.addType({
    id,
    category: "foundation",
    name,
    parameters: [],
    values: { material: BIM_MATERIAL_IDS.concrete, ...values },
  });
  return id;
}

export function generateAutoFoundations(
  model: ElementModel,
  opts?: AutoFootingOptions,
): AutoFootingResult {
  const mode: AutoFootingMode = opts?.mode ?? "stripAndPad";

  // Remove previous auto-generated foundations cleanly for idempotent re-runs
  for (const el of model.elementsOfCategory("foundation").slice()) {
    if (el.parameters[AUTO_FOOTING_TAG] === true) {
      model.deleteElement(el.id);
    }
  }

  const levels = model
    .levels()
    .slice()
    .sort((a, b) => a.elevation - b.elevation);
  const groundLevel = levels[0];
  if (!groundLevel) {
    return {
      mode,
      foundationsAdded: 0,
      stripCount: 0,
      padCount: 0,
      pileCapCount: 0,
      matCount: 0,
      foundationIds: [],
    };
  }

  const groundWalls = model
    .elementsOfCategory("wall")
    .filter((w) => w.level === groundLevel.id && w.location?.kind === "line");
  const loadBearing = groundWalls.filter((w) => wallThicknessOf(model, w.id) >= 150);
  const targetWalls = opts?.includeAllWalls || loadBearing.length === 0 ? groundWalls : loadBearing;
  const groundCols = model.elementsOfCategory("column").filter((c) => c.level === groundLevel.id);

  const foundationIds: ElementId[] = [];
  let stripCount = 0;
  let padCount = 0;
  let pileCapCount = 0;
  let matCount = 0;

  if (mode === "matSlab") {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const w of targetWalls) {
      if (w.location?.kind !== "line") continue;
      for (const p of [w.location.start, w.location.end]) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
    }
    if (!Number.isFinite(minX)) {
      minX = 0;
      minY = 0;
      maxX = 10000;
      maxY = 8000;
    }
    const toe = 600;
    const matTypeId = ensureFoundationType(model, "Auto Mat Slab 500mm", {
      [FOUNDATION_KIND_PARAMETER]: "slab",
      [FOUNDATION_THICKNESS_PARAMETER]: 500,
    });
    const id = model.mint();
    model.addElement({
      id,
      category: "foundation",
      typeId: matTypeId,
      host: { kind: "level", id: groundLevel.id },
      level: groundLevel.id,
      location: {
        kind: "boundary",
        points: [
          { x: minX - toe, y: minY - toe },
          { x: maxX + toe, y: minY - toe },
          { x: maxX + toe, y: maxY + toe },
          { x: minX - toe, y: maxY + toe },
        ],
      },
      parameters: {
        [FOUNDATION_KIND_PARAMETER]: "slab",
        [FOUNDATION_THICKNESS_PARAMETER]: 500,
        [AUTO_FOOTING_TAG]: true,
      },
    });
    foundationIds.push(id);
    matCount = 1;
    return {
      mode,
      foundationsAdded: 1,
      stripCount,
      padCount,
      pileCapCount,
      matCount,
      foundationIds,
    };
  }

  const stripTypeId = ensureFoundationType(model, "Auto Strip Footing", {
    [FOUNDATION_KIND_PARAMETER]: "strip",
    [FOUNDATION_WIDTH_PARAMETER]: 650,
    [FOUNDATION_THICKNESS_PARAMETER]: 350,
  });

  if (mode === "steppedTerrain") {
    const quantum = Math.max(200, opts?.stepQuantumMm ?? 400);
    for (const w of targetWalls) {
      if (w.location?.kind !== "line") continue;
      const { start, end } = w.location;
      const len = Math.hypot(end.x - start.x, end.y - start.y);
      if (len < 100) continue;
      const segs = Math.max(1, Math.min(8, Math.ceil(len / 3500)));
      const width = Math.max(600, Math.round(wallThicknessOf(model, w.id) * 2.4));
      for (let i = 0; i < segs; i++) {
        const t0 = i / segs;
        const t1 = (i + 1) / segs;
        const p0: Point = {
          x: start.x + (end.x - start.x) * t0,
          y: start.y + (end.y - start.y) * t0,
        };
        const p1: Point = {
          x: start.x + (end.x - start.x) * t1,
          y: start.y + (end.y - start.y) * t1,
        };
        const mx = (p0.x + p1.x) / 2;
        const my = (p0.y + p1.y) / 2;
        const rawZ = opts?.sampleTerrainZ ? opts.sampleTerrainZ(mx, my) : 0;
        const steppedOffset = Math.min(0, Math.floor((rawZ - groundLevel.elevation) / quantum) * quantum);
        const id = model.mint();
        model.addElement({
          id,
          category: "foundation",
          typeId: stripTypeId,
          host: { kind: "level", id: groundLevel.id },
          level: groundLevel.id,
          location: { kind: "line", start: p0, end: p1 },
          parameters: {
            [FOUNDATION_KIND_PARAMETER]: "strip",
            [FOUNDATION_WIDTH_PARAMETER]: width,
            [FOUNDATION_THICKNESS_PARAMETER]: 400,
            ...(steppedOffset !== 0 ? { baseOffset: steppedOffset } : {}),
            [AUTO_FOOTING_TAG]: true,
          },
        });
        foundationIds.push(id);
        stripCount += 1;
      }
    }
  } else {
    // Continuous strip footings or grade beams under walls
    const thickness = mode === "pileFoundation" ? 450 : 350;
    for (const w of targetWalls) {
      const width =
        mode === "pileFoundation"
          ? 500
          : Math.max(600, Math.round(wallThicknessOf(model, w.id) * 2.4));
      const id = model.mint();
      model.addElement({
        id,
        category: "foundation",
        typeId: stripTypeId,
        host: { kind: "element", id: w.id },
        level: groundLevel.id,
        parameters: {
          [FOUNDATION_KIND_PARAMETER]: "strip",
          [FOUNDATION_WIDTH_PARAMETER]: width,
          [FOUNDATION_THICKNESS_PARAMETER]: thickness,
          [AUTO_FOOTING_TAG]: true,
        },
      });
      foundationIds.push(id);
      stripCount += 1;
    }
  }

  if (mode === "pileFoundation") {
    const pileLen = Math.max(2000, opts?.pileLengthMm ?? 4500);
    const pileTypeId = ensureFoundationType(model, "Auto 4-Pile Cap", {
      [FOUNDATION_KIND_PARAMETER]: "pileCap",
      [FOUNDATION_WIDTH_PARAMETER]: 1800,
      [FOUNDATION_DEPTH_PARAMETER]: 1800,
      [FOUNDATION_THICKNESS_PARAMETER]: 650,
      [PILE_COUNT_PARAMETER]: 4,
      [PILE_DIAMETER_PARAMETER]: 400,
      [PILE_LENGTH_PARAMETER]: pileLen,
    });

    if (groundCols.length > 0) {
      for (const col of groundCols) {
        const id = model.mint();
        model.addElement({
          id,
          category: "foundation",
          typeId: pileTypeId,
          host: { kind: "element", id: col.id },
          level: groundLevel.id,
          parameters: {
            [FOUNDATION_KIND_PARAMETER]: "pileCap",
            [FOUNDATION_COLUMN_PARAMETER]: col.id,
            [FOUNDATION_WIDTH_PARAMETER]: 1800,
            [FOUNDATION_DEPTH_PARAMETER]: 1800,
            [FOUNDATION_THICKNESS_PARAMETER]: 650,
            [PILE_COUNT_PARAMETER]: 4,
            [PILE_DIAMETER_PARAMETER]: 400,
            [PILE_LENGTH_PARAMETER]: pileLen,
            [AUTO_FOOTING_TAG]: true,
          },
        });
        foundationIds.push(id);
        pileCapCount += 1;
      }
    } else {
      // Place 4-pile caps at distinct exterior wall corner nodes so pile foundations always materialize
      const corners = new Map<string, Point>();
      for (const w of targetWalls) {
        if (w.location?.kind !== "line") continue;
        for (const p of [w.location.start, w.location.end]) {
          const k = `${Math.round(p.x / 100)}:${Math.round(p.y / 100)}`;
          if (!corners.has(k)) corners.set(k, p);
        }
      }
      for (const pt of corners.values()) {
        const id = model.mint();
        model.addElement({
          id,
          category: "foundation",
          typeId: pileTypeId,
          host: { kind: "level", id: groundLevel.id },
          level: groundLevel.id,
          location: { kind: "line", start: { ...pt }, end: { x: pt.x + 1, y: pt.y } },
          parameters: {
            [FOUNDATION_KIND_PARAMETER]: "pileCap",
            [FOUNDATION_WIDTH_PARAMETER]: 1800,
            [FOUNDATION_DEPTH_PARAMETER]: 1800,
            [FOUNDATION_THICKNESS_PARAMETER]: 650,
            [PILE_COUNT_PARAMETER]: 4,
            [PILE_DIAMETER_PARAMETER]: 400,
            [PILE_LENGTH_PARAMETER]: pileLen,
            [AUTO_FOOTING_TAG]: true,
          },
        });
        foundationIds.push(id);
        pileCapCount += 1;
      }
    }
  } else {
    // Isolated pad footings under columns
    const padTypeId = ensureFoundationType(model, "Auto Pad Footing 1600x1600", {
      [FOUNDATION_KIND_PARAMETER]: "pad",
      [FOUNDATION_WIDTH_PARAMETER]: 1600,
      [FOUNDATION_DEPTH_PARAMETER]: 1600,
      [FOUNDATION_THICKNESS_PARAMETER]: 500,
    });
    for (const col of groundCols) {
      const id = model.mint();
      model.addElement({
        id,
        category: "foundation",
        typeId: padTypeId,
        host: { kind: "element", id: col.id },
        level: groundLevel.id,
        parameters: {
          [FOUNDATION_KIND_PARAMETER]: "pad",
          [FOUNDATION_COLUMN_PARAMETER]: col.id,
          [FOUNDATION_WIDTH_PARAMETER]: 1600,
          [FOUNDATION_DEPTH_PARAMETER]: 1600,
          [FOUNDATION_THICKNESS_PARAMETER]: 500,
          [AUTO_FOOTING_TAG]: true,
        },
      });
      foundationIds.push(id);
      padCount += 1;
    }
  }

  return {
    mode,
    foundationsAdded: foundationIds.length,
    stripCount,
    padCount,
    pileCapCount,
    matCount,
    foundationIds,
  };
}
