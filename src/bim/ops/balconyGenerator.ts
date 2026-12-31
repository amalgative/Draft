/**
 * Architectural Balcony & Entry Canopy Generator (`BALCONY` / `CANOPY` / `bim.balcony`).
 *
 * Generates cantilevered architectural projections cleanly hosted on the building facade:
 * - `glassBalcony`: upper-story cantilevered concrete balcony slab + recessed underside
 *   soffit ceiling + 3-sided structural glass guardrail (`railing` + Low-E glass panels)
 *   + hosted double French / sliding glass balcony door in the upper exterior wall.
 * - `picketBalcony`: upper-story cantilevered balcony slab + underside soffit + 3-sided
 *   architectural steel picket guardrail + hosted French balcony door.
 * - `entryCanopy`: ground-floor architectural steel & Low-E glass entry canopy projecting
 *   above the main entrance with diagonal stainless steel tension tie rods.
 */

import type { Point } from "../../engine/geometry/vec";
import {
  DEFAULT_APPEARANCE,
  makeLine,
  type Entity,
  type SolidEntity,
} from "../../engine/scene/entity";
import { toLocal } from "../../engine/scene/solid";
import { ensureDefaultElementTypeFromModel } from "../commands/bimTypeUtil";
import {
  CEILING_STYLE_PARAMETER,
  CEILING_THICKNESS_PARAMETER,
  OFFSET_PARAMETER,
} from "../element/ceiling";
import type { Element } from "../element/element";
import { LAYERS_PARAMETER } from "../element/wallType";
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
  DOOR_GLAZING_PARAMETER,
  DOOR_OPERATION_PARAMETER,
} from "../element/openingBuildout";
import {
  BALUSTER_SPACING_PARAMETER,
  BALUSTER_WIDTH_PARAMETER,
  POST_WIDTH_PARAMETER,
  RAIL_HEIGHT_PARAMETER,
  RAIL_SECTION_PARAMETER,
  SPACING_RULE_PARAMETER,
} from "../element/railing";

export const BALCONY_PRESETS = [
  "glassBalcony",
  "picketBalcony",
  "entryCanopy",
] as const;

export type BalconyPreset = (typeof BALCONY_PRESETS)[number];

export const BALCONY_ACCESSORY_PARAMETER = "balconyAccessoryKind";

export interface BalconyOptions {
  readonly preset: BalconyPreset;
  readonly widthMm?: number;
  readonly depthMm?: number;
}

export interface BalconyResult {
  readonly preset: BalconyPreset;
  readonly levelId: string;
  readonly createdIds: readonly ElementId[];
  readonly elementCount: number;
  readonly areaM2: number;
}

const EMIT_LAYER = "0";

export function isBimBalconyAccessory(element: Element): boolean {
  const k = element.parameters[BALCONY_ACCESSORY_PARAMETER];
  return k === "glassGuard" || k === "entryCanopy";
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

/** Emit 3D glass guardrail infill panels or cantilevered steel/glass entry canopy + tie rods. */
export function emitBimBalconyAccessory(model: ElementModel, element: Element): Entity[] {
  if (!isBimBalconyAccessory(element)) return [];
  const key = graphKey("element", element.id);
  const kind = String(element.parameters[BALCONY_ACCESSORY_PARAMETER]);
  const cx = element.location?.kind === "line" ? element.location.start.x : 0;
  const cy = element.location?.kind === "line" ? element.location.start.y : 0;
  const w = Math.max(1200, Number(element.parameters.balconyWidthMm ?? 3200));
  const d = Math.max(800, Number(element.parameters.balconyDepthMm ?? 1500));
  const levelElev = model.level(element.level)?.elevation ?? 0;
  const baseZ = levelElev + Number(element.parameters.baseOffset ?? 0);

  const hw = w * 0.5;
  const out: Entity[] = [];

  if (kind === "glassGuard") {
    const railH = Number(element.parameters.guardHeightMm ?? 1070);
    const frontY = cy - d;
    const backY = cy;
    // 3-sided Low-E tempered glass panels + brushed steel top cap rail & corner stanchions
    const panelT = 18;
    out.push(
      makeBox(`${element.id}:glzS`, key, cx - hw + 45, frontY + 25, cx + hw - 45, frontY + 25 + panelT, baseZ + 60, railH - 95, BIM_MATERIAL_IDS.glass),
      makeBox(`${element.id}:glzW`, key, cx - hw + 25, frontY + 45, cx - hw + 25 + panelT, backY - 40, baseZ + 60, railH - 95, BIM_MATERIAL_IDS.glass),
      makeBox(`${element.id}:glzE`, key, cx + hw - 25 - panelT, frontY + 45, cx + hw - 25, backY - 40, baseZ + 60, railH - 95, BIM_MATERIAL_IDS.glass),
      // Top stainless handrail cap
      makeBox(`${element.id}:capS`, key, cx - hw + 15, frontY + 12, cx + hw - 15, frontY + 56, baseZ + railH - 35, 35, BIM_MATERIAL_IDS.steel),
      makeBox(`${element.id}:capW`, key, cx - hw + 12, frontY + 12, cx - hw + 56, backY, baseZ + railH - 35, 35, BIM_MATERIAL_IDS.steel),
      makeBox(`${element.id}:capE`, key, cx + hw - 56, frontY + 12, cx + hw - 12, backY, baseZ + railH - 35, 35, BIM_MATERIAL_IDS.steel),
      // Corner steel stanchion posts
      makeBox(`${element.id}:postSW`, key, cx - hw + 15, frontY + 15, cx - hw + 65, frontY + 65, baseZ, railH, BIM_MATERIAL_IDS.steel),
      makeBox(`${element.id}:postSE`, key, cx + hw - 65, frontY + 15, cx + hw - 15, frontY + 65, baseZ, railH, BIM_MATERIAL_IDS.steel),
    );
    return out;
  }

  // entryCanopy: cantilevered steel perimeter beam frame + Low-E glass roof + tie-rod hangers
  const frontY = cy - d;
  const backY = cy;
  const beamH = 120;
  const beamW = 75;
  out.push(
    // 2D plan outline
    { ...makeLine(`${element.id}:p0`, { x: cx - hw, y: frontY }, { x: cx + hw, y: frontY }, EMIT_LAYER), generatedBy: key },
    { ...makeLine(`${element.id}:p1`, { x: cx + hw, y: frontY }, { x: cx + hw, y: backY }, EMIT_LAYER), generatedBy: key },
    { ...makeLine(`${element.id}:p2`, { x: cx + hw, y: backY }, { x: cx - hw, y: backY }, EMIT_LAYER), generatedBy: key },
    { ...makeLine(`${element.id}:p3`, { x: cx - hw, y: backY }, { x: cx - hw, y: frontY }, EMIT_LAYER), generatedBy: key },
    // Steel canopy fascia frame
    makeBox(`${element.id}:beamS`, key, cx - hw, frontY, cx + hw, frontY + beamW, baseZ, beamH, BIM_MATERIAL_IDS.steel),
    makeBox(`${element.id}:beamN`, key, cx - hw, backY - beamW, cx + hw, backY, baseZ, beamH, BIM_MATERIAL_IDS.steel),
    makeBox(`${element.id}:beamW`, key, cx - hw, frontY + beamW, cx - hw + beamW, backY - beamW, baseZ, beamH, BIM_MATERIAL_IDS.steel),
    makeBox(`${element.id}:beamE`, key, cx + hw - beamW, frontY + beamW, cx + hw, backY - beamW, baseZ, beamH, BIM_MATERIAL_IDS.steel),
    // Laminated Low-E canopy glazing
    makeBox(`${element.id}:glass`, key, cx - hw + beamW, frontY + beamW, cx + hw - beamW, backY - beamW, baseZ + 65, 32, BIM_MATERIAL_IDS.glass),
    // Twin steel outrigger ribs + vertical wall-anchor tie brackets
    makeBox(`${element.id}:ribL`, key, cx - hw * 0.48 - 25, frontY + beamW, cx - hw * 0.48 + 25, backY - beamW, baseZ + 15, 85, BIM_MATERIAL_IDS.steel),
    makeBox(`${element.id}:ribR`, key, cx + hw * 0.48 - 25, frontY + beamW, cx + hw * 0.48 + 25, backY - beamW, baseZ + 15, 85, BIM_MATERIAL_IDS.steel),
    makeBox(`${element.id}:tieL`, key, cx - hw * 0.48 - 22, frontY + 120, cx - hw * 0.48 + 22, backY, baseZ + beamH, 520, BIM_MATERIAL_IDS.steel),
    makeBox(`${element.id}:tieR`, key, cx + hw * 0.48 - 22, frontY + 120, cx + hw * 0.48 + 22, backY, baseZ + beamH, 520, BIM_MATERIAL_IDS.steel),
  );

  return out;
}

/** Generate a cantilevered architectural balcony or ground-floor entry canopy. */
export function generateBalconyOrCanopy(
  model: ElementModel,
  fallbackLevelId: string,
  opts: BalconyOptions,
): BalconyResult {
  const levels = [...model.levels()].sort((a, b) => a.elevation - b.elevation);
  const wallBearingLevels = levels.filter((lvl) =>
    model
      .elements()
      .some(
        (el) =>
          el.category === "wall" &&
          el.level === lvl.id &&
          !el.parameters.elevatorCoreTag &&
          !el.parameters.dormerTag,
      ),
  );

  // Upper story for balconies (when >= 2 wall-bearing levels exist), ground floor for entry canopy
  const targetLevelId =
    opts.preset === "entryCanopy"
      ? (wallBearingLevels[0]?.id ?? levels[0]?.id ?? fallbackLevelId)
      : (wallBearingLevels[wallBearingLevels.length - 1]?.id ??
        levels[levels.length - 1]?.id ??
        fallbackLevelId);

  // Locate the southernmost (front facade) exterior wall on targetLevelId
  let southWall: Element | null = null;
  let minWallY = Infinity;
  let minX = Infinity;
  let maxX = -Infinity;

  for (const el of model.elements()) {
    if (
      el.category !== "wall" ||
      el.level !== targetLevelId ||
      el.parameters.elevatorCoreTag ||
      el.parameters.dormerTag ||
      el.location?.kind !== "line"
    ) {
      continue;
    }
    const { start, end } = el.location;
    minX = Math.min(minX, start.x, end.x);
    maxX = Math.max(maxX, start.x, end.x);
    const avgY = (start.y + end.y) * 0.5;
    const dx = Math.abs(end.x - start.x);
    const dy = Math.abs(end.y - start.y);
    if (dx > dy && avgY < minWallY) {
      minWallY = avgY;
      southWall = el;
    }
  }

  if (!Number.isFinite(minX) || maxX - minX < 1000) {
    minX = 0;
    maxX = 10000;
    minWallY = 0;
  }

  const facadeSpan = maxX - minX;
  const widthMm = Math.max(
    1800,
    Math.min(facadeSpan - 1200, opts.widthMm ?? (opts.preset === "entryCanopy" ? 3200 : 3800)),
  );
  const depthMm = Math.max(
    1000,
    opts.depthMm ?? (opts.preset === "entryCanopy" ? 1600 : 1750),
  );
  const cx = (minX + maxX) * 0.5;
  const facadeY = Number.isFinite(minWallY) ? minWallY : 0;
  const hw = widthMm * 0.5;
  const createdIds: ElementId[] = [];

  if (opts.preset === "entryCanopy") {
    const canopyTypeId = ensureDefaultElementTypeFromModel(
      model,
      "genericModel",
      "Architectural Entry Canopy",
      [],
      {},
    );
    const cid = model.mint();
    model.addElement({
      id: cid,
      category: "genericModel",
      typeId: canopyTypeId,
      host: { kind: "level", id: targetLevelId },
      level: targetLevelId,
      location: { kind: "line", start: { x: cx, y: facadeY }, end: { x: cx + 1, y: facadeY } },
      parameters: {
        [BALCONY_ACCESSORY_PARAMETER]: "entryCanopy",
        balconyWidthMm: widthMm,
        balconyDepthMm: depthMm,
        baseOffset: 2450,
      },
    });
    createdIds.push(cid);
  } else {
    // 1. Cantilevered concrete balcony slab (floor element)
    const slabLoop: Point[] = [
      { x: cx - hw, y: facadeY - depthMm },
      { x: cx + hw, y: facadeY - depthMm },
      { x: cx + hw, y: facadeY },
      { x: cx - hw, y: facadeY },
    ];
    const slabTypeId = ensureDefaultElementTypeFromModel(
      model,
      "floor",
      "Cantilevered Balcony Slab 220mm",
      [{ name: LAYERS_PARAMETER, kind: "text", binding: "type" }],
      {
        [LAYERS_PARAMETER]: JSON.stringify([
          { material: BIM_MATERIAL_IDS.concrete, thickness: 220, function: "structure", priority: 1 },
        ]),
      },
    );
    const slabId = model.mint();
    model.addElement({
      id: slabId,
      category: "floor",
      typeId: slabTypeId,
      host: { kind: "level", id: targetLevelId },
      level: targetLevelId,
      location: { kind: "boundary", points: slabLoop },
      parameters: { balconyTag: opts.preset },
    });
    createdIds.push(slabId);

    // 2. Underside exterior soffit ceiling
    const soffitTypeId = ensureDefaultElementTypeFromModel(
      model,
      "ceiling",
      "Balcony Exterior Soffit",
      [{ name: CEILING_THICKNESS_PARAMETER, kind: "length", binding: "type" }],
      {
        [CEILING_THICKNESS_PARAMETER]: 35,
        [CEILING_STYLE_PARAMETER]: "exteriorSoffit",
      },
    );
    const soffitId = model.mint();
    model.addElement({
      id: soffitId,
      category: "ceiling",
      typeId: soffitTypeId,
      host: { kind: "level", id: targetLevelId },
      level: targetLevelId,
      location: { kind: "boundary", points: slabLoop },
      parameters: {
        [OFFSET_PARAMETER]: 0,
        [CEILING_STYLE_PARAMETER]: "exteriorSoffit",
        balconyTag: opts.preset,
      },
    });
    createdIds.push(soffitId);

    // 3. Guardrail: either 3-sided glass guardrail + handrail or native BIM steel picket railing
    if (opts.preset === "glassBalcony") {
      const guardTypeId = ensureDefaultElementTypeFromModel(
        model,
        "genericModel",
        "Architectural Glass Guardrail",
        [],
        {},
      );
      const gid = model.mint();
      model.addElement({
        id: gid,
        category: "genericModel",
        typeId: guardTypeId,
        host: { kind: "level", id: targetLevelId },
        level: targetLevelId,
        location: { kind: "line", start: { x: cx, y: facadeY }, end: { x: cx + 1, y: facadeY } },
        parameters: {
          [BALCONY_ACCESSORY_PARAMETER]: "glassGuard",
          balconyWidthMm: widthMm,
          balconyDepthMm: depthMm,
          guardHeightMm: 1070,
          baseOffset: 0,
        },
      });
      createdIds.push(gid);
    } else {
      const railTypeId = ensureDefaultElementTypeFromModel(
        model,
        "railing",
        "Steel Picket Guardrail 1070mm",
        [
          { name: RAIL_HEIGHT_PARAMETER, kind: "length", binding: "type" },
          { name: RAIL_SECTION_PARAMETER, kind: "length", binding: "type" },
          { name: BALUSTER_WIDTH_PARAMETER, kind: "length", binding: "type" },
          { name: POST_WIDTH_PARAMETER, kind: "length", binding: "type" },
          { name: BALUSTER_SPACING_PARAMETER, kind: "length", binding: "type" },
          { name: SPACING_RULE_PARAMETER, kind: "text", binding: "type" },
        ],
        {
          [RAIL_HEIGHT_PARAMETER]: 1070,
          [RAIL_SECTION_PARAMETER]: 45,
          [BALUSTER_WIDTH_PARAMETER]: 18,
          [POST_WIDTH_PARAMETER]: 55,
          [BALUSTER_SPACING_PARAMETER]: 100,
          [SPACING_RULE_PARAMETER]: "equalAtMax",
        },
      );
      const rid = model.mint();
      model.addElement({
        id: rid,
        category: "railing",
        typeId: railTypeId,
        host: { kind: "element", id: slabId },
        level: targetLevelId,
        parameters: { balconyTag: opts.preset },
      });
      createdIds.push(rid);
    }

    // 4. Hosted double French / sliding glass balcony door in the south exterior wall
    if (southWall && southWall.location?.kind === "line") {
      const { start, end } = southWall.location;
      const wallLen = Math.hypot(end.x - start.x, end.y - start.y);
      if (wallLen >= 2200) {
        const t = Math.max(0.15, Math.min(0.85, (cx - start.x) / (end.x - start.x || 1)));
        const doorDist = wallLen * t;
        const doorOp = opts.preset === "glassBalcony" ? "sliding" : "doubleSwing";
        const doorTypeId = ensureDefaultElementTypeFromModel(
          model,
          "door",
          opts.preset === "glassBalcony" ? "Sliding Glass Balcony Door 2000mm" : "French Balcony Door 1800mm",
          [
            { name: WIDTH_PARAMETER, kind: "length", binding: "type" },
            { name: HEIGHT_PARAMETER, kind: "length", binding: "type" },
          ],
          {
            [WIDTH_PARAMETER]: opts.preset === "glassBalcony" ? 2000 : 1800,
            [HEIGHT_PARAMETER]: 2200,
            [DOOR_OPERATION_PARAMETER]: doorOp,
            [DOOR_GLAZING_PARAMETER]: "fullStorefront",
          },
        );
        const did = model.mint();
        model.addElement({
          id: did,
          category: "door",
          typeId: doorTypeId,
          host: { kind: "element", id: southWall.id },
          level: targetLevelId,
          parameters: {
            [DISTANCE_PARAMETER]: doorDist,
            [WIDTH_PARAMETER]: opts.preset === "glassBalcony" ? 2000 : 1800,
            [HEIGHT_PARAMETER]: 2200,
            [SILL_PARAMETER]: 0,
            [DOOR_OPERATION_PARAMETER]: doorOp,
            [DOOR_GLAZING_PARAMETER]: "fullStorefront",
          },
        });
        createdIds.push(did);
      }
    }
  }

  const areaM2 = Math.round(((widthMm * depthMm) / 1_000_000) * 10) / 10;
  return {
    preset: opts.preset,
    levelId: targetLevelId,
    createdIds,
    elementCount: createdIds.length,
    areaM2,
  };
}
