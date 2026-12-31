/**
 * Roof Skylight & Dormer Generator (`SKYLIGHT` / `DORMER` / `bim.skylight`).
 *
 * Generates architectural roof openings on the building's roof:
 * - Skylights (`flatCurb`, `ridgeLight`, `pyramidDome`, `sunTunnel`): native
 *   `genericModel` BIM elements emitting 3D insulated flashing curbs, aluminum
 *   frames, mullions, reflective Low-E architectural glazing, and 2D plan symbols.
 * - Dormers (`gableDormer`, `shedDormer`, `eyebrowDormer`): native BIM cheek
 *   walls + front wall, a hosted `2×2` casement window, and a pitched dormer
 *   roof with boxed eave fascia seated directly on the main roof slope.
 */

import type { Point } from "../../engine/geometry/vec";
import {
  DEFAULT_APPEARANCE,
  makeCircle,
  makeLine,
  type Entity,
  type SolidEntity,
} from "../../engine/scene/entity";
import { toLocal } from "../../engine/scene/solid";
import { ensureDefaultElementTypeFromModel } from "../commands/bimTypeUtil";
import type { Element } from "../element/element";
import { graphKey, type ElementId } from "../element/ids";
import { BIM_MATERIAL_IDS } from "../element/materials";
import type { ElementModel } from "../element/model";
import {
  DISTANCE_PARAMETER,
  HEIGHT_PARAMETER,
  SILL_PARAMETER,
  WIDTH_PARAMETER,
} from "../element/opening";
import {
  MUNTIN_ROWS_PARAMETER,
  MUNTIN_COLS_PARAMETER,
  WINDOW_OPERATION_PARAMETER,
} from "../element/openingBuildout";
import {
  EDGE_SLOPES_PARAMETER,
  OVERHANG_PARAMETER,
  SLOPE_PARAMETER,
  THICKNESS_PARAMETER,
  roofHeightAt,
  roofSlope,
  roofThickness,
  writeEdgeSlopes,
} from "../element/roof";
import { addRoofTrimAllEdges, applyRoofPreset } from "../element/roofPresets";
import { LAYERS_PARAMETER } from "../element/wallType";

export const SKYLIGHT_PRESETS = [
  "flatCurb",
  "ridgeLight",
  "pyramidDome",
  "sunTunnel",
] as const;

export const DORMER_PRESETS = [
  "gableDormer",
  "shedDormer",
  "eyebrowDormer",
] as const;

export const ROOF_OPENING_PRESETS = [
  ...SKYLIGHT_PRESETS,
  ...DORMER_PRESETS,
] as const;

export type SkylightPreset = (typeof SKYLIGHT_PRESETS)[number];
export type DormerPreset = (typeof DORMER_PRESETS)[number];
export type RoofOpeningPreset = (typeof ROOF_OPENING_PRESETS)[number];

export const SKYLIGHT_KIND_PARAMETER = "skylightKind";

export interface RoofOpeningOptions {
  readonly preset: RoofOpeningPreset;
  readonly widthMm?: number;
  readonly lengthMm?: number;
  readonly center?: Point;
}

export interface RoofOpeningResult {
  readonly preset: RoofOpeningPreset;
  readonly roofId: ElementId | null;
  readonly createdIds: readonly ElementId[];
  readonly elementCount: number;
  readonly areaM2: number;
}

const EMIT_LAYER = "0";

export function isBimSkylight(element: Element): boolean {
  return (
    element.category === "genericModel" &&
    typeof element.parameters[SKYLIGHT_KIND_PARAMETER] === "string" &&
    (SKYLIGHT_PRESETS as readonly string[]).includes(
      String(element.parameters[SKYLIGHT_KIND_PARAMETER]),
    )
  );
}

function makeBox(
  id: string,
  key: string,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  baseZ: number,
  height: number,
  material: string,
): SolidEntity {
  const loop: Point[] = [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];
  const origin = loop[0]!;
  return {
    id,
    type: "solid",
    layerId: EMIT_LAYER,
    ...DEFAULT_APPEARANCE,
    material,
    at: { x: origin.x, y: origin.y },
    rotation: 0,
    elevation: baseZ,
    primitive: {
      kind: "extrusion",
      profileId: key,
      loop: toLocal(origin, 0, loop),
      height: Math.max(10, height),
    },
    generatedBy: key,
  };
}

function makePolygonExtrusion(
  id: string,
  key: string,
  loop: readonly Point[],
  baseZ: number,
  height: number,
  material: string,
): SolidEntity {
  const origin = loop[0]!;
  return {
    id,
    type: "solid",
    layerId: EMIT_LAYER,
    ...DEFAULT_APPEARANCE,
    material,
    at: { x: origin.x, y: origin.y },
    rotation: 0,
    elevation: baseZ,
    primitive: {
      kind: "extrusion",
      profileId: key,
      loop: toLocal(origin, 0, [...loop]),
      height: Math.max(10, height),
    },
    generatedBy: key,
  };
}

/** Emit 2D plan symbols and 3D curb + frame + Low-E glazing solids for a BIM skylight. */
export function emitBimSkylight(model: ElementModel, element: Element): Entity[] {
  if (!isBimSkylight(element)) return [];
  const key = graphKey("element", element.id);
  const kind = String(element.parameters[SKYLIGHT_KIND_PARAMETER]) as SkylightPreset;
  const cx = element.location?.kind === "line" ? element.location.start.x : 0;
  const cy = element.location?.kind === "line" ? element.location.start.y : 0;
  const w = Math.max(400, Number(element.parameters.skylightWidthMm ?? 1400));
  const l = Math.max(400, Number(element.parameters.skylightLengthMm ?? 1800));
  const curbH = Math.max(120, Number(element.parameters.skylightCurbHeightMm ?? 260));
  const levelElev = model.level(element.level)?.elevation ?? 0;
  const baseZ = levelElev + Number(element.parameters.baseOffset ?? 3000);

  const entities: Entity[] = [];
  const halfW = w * 0.5;
  const halfL = l * 0.5;
  const frameT = 65;

  if (kind === "sunTunnel") {
    const r = Math.min(halfW, halfL, 350);
    // 2D plan symbol
    entities.push(
      { ...makeCircle(`${element.id}:planOuter`, { x: cx, y: cy }, r, EMIT_LAYER), generatedBy: key },
      { ...makeCircle(`${element.id}:planInner`, { x: cx, y: cy }, r * 0.78, EMIT_LAYER), generatedBy: key },
    );
    // 12-gon collar + acrylic dome
    const segs = 12;
    const collarLoop: Point[] = [];
    const domeLoop: Point[] = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      collarLoop.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
      domeLoop.push({ x: cx + Math.cos(a) * (r * 0.88), y: cy + Math.sin(a) * (r * 0.88) });
    }
    entities.push(
      makePolygonExtrusion(`${element.id}:collar`, key, collarLoop, baseZ - 180, curbH + 180, BIM_MATERIAL_IDS.steel),
      makePolygonExtrusion(`${element.id}:dome`, key, domeLoop, baseZ + curbH, 140, BIM_MATERIAL_IDS.glass),
    );
    return entities;
  }

  // 2D architectural skylight plan symbol (rectangle + X diagonals)
  const p0 = { x: cx - halfW, y: cy - halfL };
  const p1 = { x: cx + halfW, y: cy - halfL };
  const p2 = { x: cx + halfW, y: cy + halfL };
  const p3 = { x: cx - halfW, y: cy + halfL };
  entities.push(
    { ...makeLine(`${element.id}:p0`, p0, p1, EMIT_LAYER), generatedBy: key },
    { ...makeLine(`${element.id}:p1`, p1, p2, EMIT_LAYER), generatedBy: key },
    { ...makeLine(`${element.id}:p2`, p2, p3, EMIT_LAYER), generatedBy: key },
    { ...makeLine(`${element.id}:p3`, p3, p0, EMIT_LAYER), generatedBy: key },
    { ...makeLine(`${element.id}:x0`, p0, p2, EMIT_LAYER), generatedBy: key },
    { ...makeLine(`${element.id}:x1`, p1, p3, EMIT_LAYER), generatedBy: key },
  );

  // 4-sided insulated flashing curb + aluminum cap frame
  entities.push(
    makeBox(`${element.id}:curbS`, key, cx - halfW, cy - halfL, cx + halfW, cy - halfL + frameT, baseZ - 120, curbH + 120, BIM_MATERIAL_IDS.steel),
    makeBox(`${element.id}:curbN`, key, cx - halfW, cy + halfL - frameT, cx + halfW, cy + halfL, baseZ - 120, curbH + 120, BIM_MATERIAL_IDS.steel),
    makeBox(`${element.id}:curbW`, key, cx - halfW, cy - halfL + frameT, cx - halfW + frameT, cy + halfL - frameT, baseZ - 120, curbH + 120, BIM_MATERIAL_IDS.steel),
    makeBox(`${element.id}:curbE`, key, cx + halfW - frameT, cy - halfL + frameT, cx + halfW, cy + halfL - frameT, baseZ - 120, curbH + 120, BIM_MATERIAL_IDS.steel),
  );

  // Low-E insulated glazing + structural aluminum mullions
  const glzMinX = cx - halfW + frameT;
  const glzMaxX = cx + halfW - frameT;
  const glzMinY = cy - halfL + frameT;
  const glzMaxY = cy + halfL - frameT;
  const glzZ = baseZ + curbH - 35;

  if (kind === "pyramidDome") {
    // 3 stepped pyramid tiers in Low-E glass + hip cap mullions
    const tiers = 3;
    for (let t = 0; t < tiers; t++) {
      const frac = t / tiers;
      const insetX = (halfW - frameT) * frac * 0.78;
      const insetY = (halfL - frameT) * frac * 0.78;
      entities.push(
        makeBox(
          `${element.id}:pyr.${t}`,
          key,
          glzMinX + insetX,
          glzMinY + insetY,
          glzMaxX - insetX,
          glzMaxY - insetY,
          glzZ + t * 110,
          105,
          BIM_MATERIAL_IDS.glass,
        ),
      );
    }
    entities.push(
      makeBox(`${element.id}:cap`, key, cx - 90, cy - 90, cx + 90, cy + 90, glzZ + tiers * 110, 45, BIM_MATERIAL_IDS.steel),
    );
  } else if (kind === "ridgeLight") {
    // Continuous double-pitched ridge lantern with central ridge beam and transverse rafters
    const steps = 3;
    for (let s = 0; s < steps; s++) {
      const insetY = (halfL - frameT) * (s / steps) * 0.72;
      entities.push(
        makeBox(
          `${element.id}:ridgeGlass.${s}`,
          key,
          glzMinX,
          glzMinY + insetY,
          glzMaxX,
          glzMaxY - insetY,
          glzZ + s * 95,
          90,
          BIM_MATERIAL_IDS.glass,
        ),
      );
    }
    // Central ridge mullion + 2 cross rafters
    entities.push(
      makeBox(`${element.id}:ridgeBeam`, key, glzMinX, cy - 30, glzMaxX, cy + 30, glzZ + steps * 95, 55, BIM_MATERIAL_IDS.steel),
    );
    const bays = Math.max(2, Math.round(w / 1100));
    for (let b = 1; b < bays; b++) {
      const mx = glzMinX + ((glzMaxX - glzMinX) * b) / bays;
      entities.push(
        makeBox(`${element.id}:rafter.${b}`, key, mx - 20, glzMinY, mx + 20, glzMaxY, glzZ + 60, 120, BIM_MATERIAL_IDS.steel),
      );
    }
  } else {
    // flatCurb: flush Low-E glass unit + central structural mullion
    entities.push(
      makeBox(`${element.id}:glass`, key, glzMinX, glzMinY, glzMaxX, glzMaxY, glzZ, 42, BIM_MATERIAL_IDS.glass),
      makeBox(`${element.id}:mullion`, key, cx - 22, glzMinY, cx + 22, glzMaxY, glzZ - 8, 58, BIM_MATERIAL_IDS.steel),
    );
  }

  return entities;
}

function findPrimaryRoof(model: ElementModel, fallbackLevelId: string): {
  roof: Element | null;
  levelId: string;
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
} {
  let bestRoof: Element | null = null;
  let bestArea = -1;
  let bestBounds = { minX: 0, maxX: 10000, minY: 0, maxY: 8000 };

  for (const el of model.elements()) {
    if (el.category !== "roof" || el.location?.kind !== "boundary") continue;
    if (el.parameters.dormerTag) continue;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of el.location.points) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    const area = (maxX - minX) * (maxY - minY);
    if (area > bestArea) {
      bestArea = area;
      bestRoof = el;
      bestBounds = { minX, maxX, minY, maxY };
    }
  }

  return {
    roof: bestRoof,
    levelId: bestRoof?.level ?? fallbackLevelId,
    bounds: bestBounds,
  };
}

/** Generate a BIM skylight (`flatCurb`, `ridgeLight`, `pyramidDome`, `sunTunnel`). */
export function generateRoofSkylight(
  model: ElementModel,
  levelId: string,
  opts: RoofOpeningOptions & { readonly preset: SkylightPreset },
): RoofOpeningResult {
  const { roof, levelId: targetLevelId, bounds } = findPrimaryRoof(model, levelId);
  const spanX = bounds.maxX - bounds.minX;
  const spanY = bounds.maxY - bounds.minY;

  const defaultW =
    opts.preset === "ridgeLight"
      ? Math.min(Math.max(2400, spanX * 0.42), 5400)
      : opts.preset === "sunTunnel"
        ? 650
        : opts.preset === "pyramidDome"
          ? 2000
          : 1600;
  const defaultL =
    opts.preset === "ridgeLight"
      ? 1600
      : opts.preset === "sunTunnel"
        ? 650
        : opts.preset === "pyramidDome"
          ? 2000
          : 1200;

  const widthMm = Math.max(450, opts.widthMm ?? defaultW);
  const lengthMm = Math.max(450, opts.lengthMm ?? defaultL);

  const center: Point = opts.center ?? {
    x: (bounds.minX + bounds.maxX) * 0.5,
    y:
      opts.preset === "ridgeLight"
        ? (bounds.minY + bounds.maxY) * 0.5
        : bounds.minY + spanY * 0.34,
  };

  let baseOffset = 3200;
  if (roof) {
    const rBase = Number(roof.parameters.baseOffset ?? 3000);
    const rThick = roofThickness(model, roof);
    const hAt = roofHeightAt(model, roof, center);
    if (hAt !== null && Number.isFinite(hAt)) {
      baseOffset = rBase + hAt + rThick * 0.65;
    } else {
      const distFromEave = Math.min(
        Math.abs(center.y - bounds.minY),
        Math.abs(bounds.maxY - center.y),
      );
      const slope = roofSlope(model, roof);
      baseOffset = rBase + distFromEave * Math.tan(slope) + rThick * 0.65;
    }
  }

  const skyTypeId = ensureDefaultElementTypeFromModel(
    model,
    "genericModel",
    `Skylight ${opts.preset}`,
    [],
    {},
  );
  const skyId = model.mint();
  model.addElement({
    id: skyId,
    category: "genericModel",
    typeId: skyTypeId,
    host: { kind: "level", id: targetLevelId },
    level: targetLevelId,
    location: { kind: "line", start: center, end: { x: center.x + 1, y: center.y } },
    parameters: {
      [SKYLIGHT_KIND_PARAMETER]: opts.preset,
      skylightWidthMm: widthMm,
      skylightLengthMm: lengthMm,
      skylightCurbHeightMm: opts.preset === "sunTunnel" ? 220 : 260,
      baseOffset,
      skylightRoofId: roof?.id ?? "",
    },
  });

  const areaM2 = Math.round(((widthMm * lengthMm) / 1_000_000) * 10) / 10;
  return {
    preset: opts.preset,
    roofId: roof?.id ?? null,
    createdIds: [skyId],
    elementCount: 1,
    areaM2,
  };
}

/**
 * Generate a BIM architectural roof dormer (`gableDormer`, `shedDormer`, `eyebrowDormer`)
 * with 2 cheek walls, a front wall, a hosted `2×2` casement window, and a pitched dormer
 * roof + fascia seated cleanly on the main roof slope.
 */
export function generateRoofDormer(
  model: ElementModel,
  levelId: string,
  opts: RoofOpeningOptions & { readonly preset: DormerPreset },
): RoofOpeningResult {
  const { roof, levelId: targetLevelId, bounds } = findPrimaryRoof(model, levelId);
  const spanY = bounds.maxY - bounds.minY;

  const widthMm = Math.max(1600, opts.widthMm ?? (opts.preset === "shedDormer" ? 3200 : 2200));
  const depthMm = Math.max(1400, opts.lengthMm ?? 2100);
  const wallH = opts.preset === "eyebrowDormer" ? 1550 : 1950;
  const halfW = widthMm * 0.5;

  // Position on the front (south) roof slope so it reads dramatically in the hero 3/4 view.
  const cx = opts.center?.x ?? (bounds.minX + bounds.maxX) * 0.5;
  const frontY = opts.center?.y ?? bounds.minY + Math.min(1350, spanY * 0.22);
  const backY = frontY + depthMm;

  let baseOffset = 3300;
  if (roof) {
    const rBase = Number(roof.parameters.baseOffset ?? 3000);
    const hFront = roofHeightAt(model, roof, { x: cx, y: frontY });
    if (hFront !== null && Number.isFinite(hFront)) {
      baseOffset = rBase + hFront + 40;
    } else {
      const slope = roofSlope(model, roof);
      baseOffset = rBase + Math.max(0, frontY - bounds.minY) * Math.tan(slope) + 40;
    }
  }

  // Pick the model's existing exterior wall type if present so dormer cladding matches the building
  let wallTypeId: string | null = null;
  for (const el of model.elements()) {
    if (el.category === "wall" && !el.parameters.elevatorCoreTag && !el.parameters.dormerTag) {
      wallTypeId = el.typeId;
      break;
    }
  }
  if (!wallTypeId) {
    wallTypeId = ensureDefaultElementTypeFromModel(
      model,
      "wall",
      "Dormer Wall 180mm",
      [{ name: LAYERS_PARAMETER, kind: "text", binding: "type" }],
      {
        [LAYERS_PARAMETER]: JSON.stringify([
          { function: "finish", material: "Brick", thickness: 70 },
          { function: "structure", material: "Wood", thickness: 90 },
          { function: "finish", material: "Gypsum", thickness: 20 },
        ]),
      },
    );
  }

  const createdIds: ElementId[] = [];

  // Front wall (drawn west→east? Clockwise perimeter for exterior outward: east→west on south face)
  const pSW: Point = { x: cx - halfW, y: frontY };
  const pSE: Point = { x: cx + halfW, y: frontY };
  const pNW: Point = { x: cx - halfW, y: backY };
  const pNE: Point = { x: cx + halfW, y: backY };

  const frontWallId = model.mint();
  model.addElement({
    id: frontWallId,
    category: "wall",
    typeId: wallTypeId,
    host: { kind: "level", id: targetLevelId },
    level: targetLevelId,
    location: { kind: "line", start: pSE, end: pSW },
    parameters: {
      baseOffset,
      height: wallH,
      dormerTag: opts.preset,
    },
  });
  createdIds.push(frontWallId);

  // West cheek wall (south→north)
  const westCheekId = model.mint();
  model.addElement({
    id: westCheekId,
    category: "wall",
    typeId: wallTypeId,
    host: { kind: "level", id: targetLevelId },
    level: targetLevelId,
    location: { kind: "line", start: pSW, end: pNW },
    parameters: {
      baseOffset,
      height: wallH,
      dormerTag: opts.preset,
    },
  });
  createdIds.push(westCheekId);

  // East cheek wall (north→south)
  const eastCheekId = model.mint();
  model.addElement({
    id: eastCheekId,
    category: "wall",
    typeId: wallTypeId,
    host: { kind: "level", id: targetLevelId },
    level: targetLevelId,
    location: { kind: "line", start: pNE, end: pSE },
    parameters: {
      baseOffset,
      height: wallH,
      dormerTag: opts.preset,
    },
  });
  createdIds.push(eastCheekId);

  // Hosted 2×2 casement dormer window centered in the front wall
  const winW = Math.min(widthMm - 600, opts.preset === "shedDormer" ? 1800 : 1200);
  const winH = Math.min(wallH - 550, 1150);
  const winTypeId = ensureDefaultElementTypeFromModel(
    model,
    "window",
    "Dormer Casement 2x2",
    [
      { name: WIDTH_PARAMETER, kind: "length", binding: "type" },
      { name: HEIGHT_PARAMETER, kind: "length", binding: "type" },
      { name: SILL_PARAMETER, kind: "length", binding: "type" },
    ],
    {
      [WIDTH_PARAMETER]: winW,
      [HEIGHT_PARAMETER]: winH,
      [SILL_PARAMETER]: 350,
      [WINDOW_OPERATION_PARAMETER]: "casement",
      [MUNTIN_ROWS_PARAMETER]: 2,
      [MUNTIN_COLS_PARAMETER]: 2,
    },
  );
  const winId = model.mint();
  model.addElement({
    id: winId,
    category: "window",
    typeId: winTypeId,
    host: { kind: "element", id: frontWallId },
    level: targetLevelId,
    parameters: {
      [DISTANCE_PARAMETER]: widthMm * 0.5,
      [WIDTH_PARAMETER]: winW,
      [HEIGHT_PARAMETER]: winH,
      [SILL_PARAMETER]: 350,
      [WINDOW_OPERATION_PARAMETER]: "casement",
      [MUNTIN_ROWS_PARAMETER]: 2,
      [MUNTIN_COLS_PARAMETER]: 2,
      dormerTag: opts.preset,
    },
  });
  createdIds.push(winId);

  // Dormer roof + fascia
  const pitchDeg =
    opts.preset === "shedDormer" ? 12 : opts.preset === "eyebrowDormer" ? 18 : 28;
  const pitchRad = (pitchDeg * Math.PI) / 180;
  const dormerRoofTypeId = ensureDefaultElementTypeFromModel(
    model,
    "roof",
    "Dormer Roof 180mm",
    [
      { name: SLOPE_PARAMETER, kind: "angle", binding: "type" },
      { name: OVERHANG_PARAMETER, kind: "length", binding: "type" },
      { name: THICKNESS_PARAMETER, kind: "length", binding: "type" },
    ],
    {
      [SLOPE_PARAMETER]: pitchRad,
      [OVERHANG_PARAMETER]: 280,
      [THICKNESS_PARAMETER]: 180,
    },
  );

  const dormerRoofId = model.mint();
  const dormerRoof: Element = {
    id: dormerRoofId,
    category: "roof",
    typeId: dormerRoofTypeId,
    host: { kind: "level", id: targetLevelId },
    level: targetLevelId,
    location: { kind: "boundary", points: [pSW, pSE, pNE, pNW] },
    parameters: {
      baseOffset: baseOffset + wallH,
      [OVERHANG_PARAMETER]: 280,
      dormerTag: opts.preset,
      ...(opts.preset === "gableDormer"
        ? { [EDGE_SLOPES_PARAMETER]: writeEdgeSlopes([0, pitchRad, 0, pitchRad]) }
        : {}),
    },
  };
  model.addElement(dormerRoof);
  createdIds.push(dormerRoofId);

  if (opts.preset === "shedDormer") {
    applyRoofPreset(model, dormerRoof, "shed", pitchDeg);
  } else if (opts.preset === "eyebrowDormer") {
    applyRoofPreset(model, dormerRoof, "hip", pitchDeg);
  }
  addRoofTrimAllEdges(model, dormerRoof, "fascia");

  const areaM2 = Math.round(((widthMm * depthMm) / 1_000_000) * 10) / 10;
  return {
    preset: opts.preset,
    roofId: roof?.id ?? null,
    createdIds,
    elementCount: createdIds.length,
    areaM2,
  };
}

/** Unified dispatcher for `SKYLIGHT` / `DORMER` presets. */
export function generateRoofOpening(
  model: ElementModel,
  levelId: string,
  opts: RoofOpeningOptions,
): RoofOpeningResult {
  if ((DORMER_PRESETS as readonly string[]).includes(opts.preset)) {
    return generateRoofDormer(model, levelId, {
      ...opts,
      preset: opts.preset as DormerPreset,
    });
  }
  return generateRoofSkylight(model, levelId, {
    ...opts,
    preset: opts.preset as SkylightPreset,
  });
}
