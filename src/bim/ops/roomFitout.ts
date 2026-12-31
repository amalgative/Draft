/**
 * Automated Room Fit-Out & Interior Fixtures Generator (`ROOMFITOUT` / `bim.roomFitout`).
 *
 * Inspects every resolved room in the BIM model (across all levels, or the active
 * level) and automatically populates:
 * 1. Per-room native BIM `ceiling` elements (`600×600` suspended RCP grid for offices,
 *    `tray` ceilings for lobbies/bedrooms, moisture-resistant gypsum for wet cores).
 * 2. 3D recessed LED luminaires / downlights laid out cleanly on the ceiling plane.
 * 3. Program-specific interior fixtures & millwork (conference tables + chairs,
 *    workstation desks, ADA restroom vanities + WC, kitchen cabinetry + island,
 *    bedroom suites, lobby reception desks) while respecting `1100 mm` door-swing
 *    clearance zones.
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
import {
  CEILING_STYLE_PARAMETER,
  CEILING_THICKNESS_PARAMETER,
  OFFSET_PARAMETER,
  TILE_X_PARAMETER,
  TILE_Y_PARAMETER,
  type CeilingStyle,
} from "../element/ceiling";
import type { Element } from "../element/element";
import { graphKey, type ElementId } from "../element/ids";
import { BIM_MATERIAL_IDS } from "../element/materials";
import type { ElementModel } from "../element/model";
import { DISTANCE_PARAMETER } from "../element/opening";
import { ROOM_NAME_PARAMETER, resolveRoom } from "../element/room";

export const ROOM_FITOUT_MODES = [
  "fullFitout",
  "ceilingsAndLights",
  "wetCoreAndMillwork",
] as const;

export type RoomFitoutMode = (typeof ROOM_FITOUT_MODES)[number];

export const FITOUT_KIND_PARAMETER = "fitoutKind";

export const FITOUT_KINDS = [
  "ledTroffer",
  "downlight",
  "conferenceTable",
  "officeDesk",
  "kitchenMillwork",
  "restroomVanity",
  "bedSuite",
  "lobbyReception",
] as const;

export type FitoutKind = (typeof FITOUT_KINDS)[number];

export interface RoomFitoutOptions {
  readonly mode: RoomFitoutMode;
  readonly ceilingHeightMm?: number;
}

export interface RoomFitoutResult {
  readonly mode: RoomFitoutMode;
  readonly roomsProcessed: number;
  readonly ceilingsCreated: number;
  readonly luminairesCreated: number;
  readonly fixturesCreated: number;
  readonly createdIds: readonly ElementId[];
}

const EMIT_LAYER = "0";

type RoomProgram =
  | "wetCore"
  | "kitchen"
  | "conference"
  | "lobby"
  | "bedroom"
  | "office";

export function isBimFitoutElement(element: Element): boolean {
  return (
    element.category === "genericModel" &&
    typeof element.parameters[FITOUT_KIND_PARAMETER] === "string" &&
    (FITOUT_KINDS as readonly string[]).includes(
      String(element.parameters[FITOUT_KIND_PARAMETER]),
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
      height: Math.max(8, height),
    },
    generatedBy: key,
  };
}

function planRectLines(
  idPrefix: string,
  key: string,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): Entity[] {
  const p0 = { x: minX, y: minY };
  const p1 = { x: maxX, y: minY };
  const p2 = { x: maxX, y: maxY };
  const p3 = { x: minX, y: maxY };
  return [
    { ...makeLine(`${idPrefix}:0`, p0, p1, EMIT_LAYER), generatedBy: key },
    { ...makeLine(`${idPrefix}:1`, p1, p2, EMIT_LAYER), generatedBy: key },
    { ...makeLine(`${idPrefix}:2`, p2, p3, EMIT_LAYER), generatedBy: key },
    { ...makeLine(`${idPrefix}:3`, p3, p0, EMIT_LAYER), generatedBy: key },
  ];
}

/** Emit 2D plan symbols and 3D PBR solids for a BIM interior fit-out element. */
export function emitBimFitoutElement(model: ElementModel, element: Element): Entity[] {
  if (!isBimFitoutElement(element)) return [];
  const key = graphKey("element", element.id);
  const kind = String(element.parameters[FITOUT_KIND_PARAMETER]) as FitoutKind;
  const cx = element.location?.kind === "line" ? element.location.start.x : 0;
  const cy = element.location?.kind === "line" ? element.location.start.y : 0;
  const w = Math.max(200, Number(element.parameters.fitoutWidthMm ?? 1200));
  const d = Math.max(200, Number(element.parameters.fitoutDepthMm ?? 600));
  const levelElev = model.level(element.level)?.elevation ?? 0;
  const baseZ = levelElev + Number(element.parameters.baseOffset ?? 0);

  const hw = w * 0.5;
  const hd = d * 0.5;
  const out: Entity[] = [];

  switch (kind) {
    case "ledTroffer": {
      out.push(
        ...planRectLines(`${element.id}:p`, key, cx - hw, cy - hd, cx + hw, cy + hd),
        makeBox(`${element.id}:frame`, key, cx - hw, cy - hd, cx + hw, cy + hd, baseZ - 35, 35, BIM_MATERIAL_IDS.steel),
        makeBox(`${element.id}:lens`, key, cx - hw + 35, cy - hd + 35, cx + hw - 35, cy + hd - 35, baseZ - 42, 16, BIM_MATERIAL_IDS.wallGypsum),
      );
      break;
    }
    case "downlight": {
      const r = Math.min(hw, hd, 95);
      out.push(
        { ...makeCircle(`${element.id}:c`, { x: cx, y: cy }, r, EMIT_LAYER), generatedBy: key },
        makeBox(`${element.id}:can`, key, cx - r, cy - r, cx + r, cy + r, baseZ - 24, 24, BIM_MATERIAL_IDS.wallGypsum),
      );
      break;
    }
    case "conferenceTable": {
      out.push(
        ...planRectLines(`${element.id}:t`, key, cx - hw, cy - hd, cx + hw, cy + hd),
        // Tabletop + dual steel pedestal legs
        makeBox(`${element.id}:top`, key, cx - hw, cy - hd, cx + hw, cy + hd, baseZ + 710, 45, BIM_MATERIAL_IDS.wood),
        makeBox(`${element.id}:legW`, key, cx - hw * 0.58, cy - hd * 0.45, cx - hw * 0.42, cy + hd * 0.45, baseZ, 710, BIM_MATERIAL_IDS.steel),
        makeBox(`${element.id}:legE`, key, cx + hw * 0.42, cy - hd * 0.45, cx + hw * 0.58, cy + hd * 0.45, baseZ, 710, BIM_MATERIAL_IDS.steel),
      );
      // Chairs along north & south edges
      const chairCount = Math.max(2, Math.min(4, Math.floor(w / 720)));
      for (let i = 0; i < chairCount; i++) {
        const tx = cx - hw + ((i + 0.5) * w) / chairCount;
        out.push(
          makeBox(`${element.id}:chS.${i}`, key, tx - 210, cy - hd - 420, tx + 210, cy - hd - 60, baseZ, 460, BIM_MATERIAL_IDS.steel),
          makeBox(`${element.id}:chN.${i}`, key, tx - 210, cy + hd + 60, tx + 210, cy + hd + 420, baseZ, 460, BIM_MATERIAL_IDS.steel),
        );
      }
      break;
    }
    case "officeDesk": {
      out.push(
        ...planRectLines(`${element.id}:d`, key, cx - hw, cy - hd, cx + hw, cy + hd),
        makeBox(`${element.id}:top`, key, cx - hw, cy - hd, cx + hw, cy + hd, baseZ + 720, 35, BIM_MATERIAL_IDS.wood),
        makeBox(`${element.id}:pedL`, key, cx - hw + 30, cy - hd + 30, cx - hw + 100, cy + hd - 30, baseZ, 720, BIM_MATERIAL_IDS.steel),
        makeBox(`${element.id}:pedR`, key, cx + hw - 420, cy - hd + 30, cx + hw - 30, cy + hd - 30, baseZ, 720, BIM_MATERIAL_IDS.steel),
        // Ergonomic task chair
        makeBox(`${element.id}:chair`, key, cx - 220, cy - hd - 480, cx + 220, cy - hd - 80, baseZ, 460, BIM_MATERIAL_IDS.steel),
      );
      break;
    }
    case "kitchenMillwork": {
      out.push(
        ...planRectLines(`${element.id}:k`, key, cx - hw, cy - hd, cx + hw, cy + hd),
        // Base cabinetry + stone countertop + upper wall cabinets
        makeBox(`${element.id}:base`, key, cx - hw, cy - hd, cx + hw, cy + hd, baseZ, 860, BIM_MATERIAL_IDS.wood),
        makeBox(`${element.id}:counter`, key, cx - hw - 15, cy - hd - 15, cx + hw + 15, cy + hd + 15, baseZ + 860, 40, BIM_MATERIAL_IDS.concrete),
        makeBox(`${element.id}:sink`, key, cx - 320, cy - hd + 80, cx + 320, cy + hd - 80, baseZ + 895, 18, BIM_MATERIAL_IDS.steel),
        makeBox(`${element.id}:upper`, key, cx - hw, cy + hd - 340, cx + hw, cy + hd, baseZ + 1450, 760, BIM_MATERIAL_IDS.wallGypsum),
      );
      break;
    }
    case "restroomVanity": {
      out.push(
        ...planRectLines(`${element.id}:v`, key, cx - hw, cy - hd, cx + hw, cy + hd),
        // ADA floating vanity + basin + mirror + adjacent WC
        makeBox(`${element.id}:vanity`, key, cx - hw, cy - hd, cx + 180, cy + hd, baseZ + 680, 170, BIM_MATERIAL_IDS.concrete),
        makeBox(`${element.id}:mirror`, key, cx - hw + 60, cy + hd - 30, cx + 120, cy + hd, baseZ + 1020, 950, BIM_MATERIAL_IDS.glass),
        makeBox(`${element.id}:wcTank`, key, cx + 360, cy + hd - 220, cx + 740, cy + hd, baseZ + 380, 460, BIM_MATERIAL_IDS.wallGypsum),
        makeBox(`${element.id}:wcBowl`, key, cx + 380, cy - hd + 60, cx + 720, cy + hd - 220, baseZ, 410, BIM_MATERIAL_IDS.wallGypsum),
      );
      break;
    }
    case "bedSuite": {
      out.push(
        ...planRectLines(`${element.id}:b`, key, cx - hw, cy - hd, cx + hw, cy + hd),
        makeBox(`${element.id}:frame`, key, cx - hw, cy - hd, cx + hw, cy + hd, baseZ, 340, BIM_MATERIAL_IDS.wood),
        makeBox(`${element.id}:mattress`, key, cx - hw + 40, cy - hd + 40, cx + hw - 40, cy + hd - 40, baseZ + 340, 260, BIM_MATERIAL_IDS.wallGypsum),
        makeBox(`${element.id}:headboard`, key, cx - hw - 40, cy + hd - 90, cx + hw + 40, cy + hd, baseZ, 1180, BIM_MATERIAL_IDS.wood),
      );
      break;
    }
    case "lobbyReception": {
      out.push(
        ...planRectLines(`${element.id}:r`, key, cx - hw, cy - hd, cx + hw, cy + hd),
        makeBox(`${element.id}:desk`, key, cx - hw, cy - hd, cx + hw, cy + hd, baseZ, 1080, BIM_MATERIAL_IDS.wood),
        makeBox(`${element.id}:cap`, key, cx - hw - 20, cy - hd - 20, cx + hw + 20, cy + hd + 20, baseZ + 1080, 45, BIM_MATERIAL_IDS.concrete),
      );
      break;
    }
  }

  return out;
}

function classifyRoom(name: string): RoomProgram {
  const s = name.toLowerCase();
  if (/restroom|bath|toilet|wc|lavatory|washroom/.test(s)) return "wetCore";
  if (/kitchen|pantry|break|cafe|galley|dining/.test(s)) return "kitchen";
  if (/conf|board|meet|training/.test(s)) return "conference";
  if (/lobby|reception|foyer|entry|living|lounge/.test(s)) return "lobby";
  if (/bed|master|suite|guest/.test(s)) return "bedroom";
  return "office";
}

function doorPointsOnLevel(model: ElementModel, levelId: string): Point[] {
  const pts: Point[] = [];
  for (const el of model.elements()) {
    if (el.category !== "door" || el.level !== levelId) continue;
    if (el.host.kind !== "element") continue;
    const hostWall = model.element(el.host.id);
    if (!hostWall || hostWall.location?.kind !== "line") continue;
    const { start, end } = hostWall.location;
    const len = Math.hypot(end.x - start.x, end.y - start.y);
    if (len < 1) continue;
    const dist = Number(el.parameters[DISTANCE_PARAMETER] ?? len * 0.5);
    const t = Math.max(0, Math.min(1, dist / len));
    pts.push({
      x: start.x + (end.x - start.x) * t,
      y: start.y + (end.y - start.y) * t,
    });
  }
  return pts;
}

function shiftAwayFromDoors(
  center: Point,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  doors: readonly Point[],
  clearanceMm = 1100,
): Point {
  let x = center.x;
  let y = center.y;
  for (const d of doors) {
    const dx = x - d.x;
    const dy = y - d.y;
    const dist = Math.hypot(dx, dy);
    if (dist < clearanceMm) {
      const push = clearanceMm - dist + 150;
      const nx = dist > 1 ? dx / dist : 0;
      const ny = dist > 1 ? dy / dist : 1;
      x = Math.max(bounds.minX + 650, Math.min(bounds.maxX - 650, x + nx * push));
      y = Math.max(bounds.minY + 650, Math.min(bounds.maxY - 650, y + ny * push));
    }
  }
  return { x, y };
}

function boundsOfLoop(loop: readonly Point[]): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of loop) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, maxX, minY, maxY };
}

function hasCeilingAt(model: ElementModel, levelId: string, pt: Point): boolean {
  for (const el of model.elements()) {
    if (el.category !== "ceiling" || el.level !== levelId) continue;
    if (el.location?.kind !== "boundary") continue;
    const b = boundsOfLoop(el.location.points);
    if (pt.x >= b.minX && pt.x <= b.maxX && pt.y >= b.minY && pt.y <= b.maxY) {
      return true;
    }
  }
  return false;
}

/** Generate per-room ceilings, recessed LED luminaires, and program-matched interior fixtures. */
export function generateRoomFitouts(
  model: ElementModel,
  fallbackLevelId: string,
  opts: RoomFitoutOptions,
): RoomFitoutResult {
  const createdIds: ElementId[] = [];
  let roomsProcessed = 0;
  let ceilingsCreated = 0;
  let luminairesCreated = 0;
  let fixturesCreated = 0;

  const ceilingOffsetMm = Math.max(2200, opts.ceilingHeightMm ?? 2650);

  const fitoutTypeId = ensureDefaultElementTypeFromModel(
    model,
    "genericModel",
    "Interior Fit-Out Fixture",
    [],
    {},
  );

  interface ZoneSpec {
    readonly levelId: string;
    readonly name: string;
    readonly loop: Point[];
  }
  const zones: ZoneSpec[] = [];

  for (const room of model.elementsOfCategory("room")) {
    const geom = resolveRoom(model, room);
    if (!geom.loop || geom.loop.length < 3) continue;
    const name = String(room.parameters[ROOM_NAME_PARAMETER] ?? "Office");
    zones.push({ levelId: room.level, name, loop: geom.loop });
  }

  // Fallback when no explicit room elements exist: fit out the wall-bounded footprint on fallbackLevelId
  if (zones.length === 0) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const el of model.elements()) {
      if (el.category !== "wall" || el.level !== fallbackLevelId) continue;
      if (el.location?.kind !== "line") continue;
      minX = Math.min(minX, el.location.start.x, el.location.end.x);
      maxX = Math.max(maxX, el.location.start.x, el.location.end.x);
      minY = Math.min(minY, el.location.start.y, el.location.end.y);
      maxY = Math.max(maxY, el.location.start.y, el.location.end.y);
    }
    if (Number.isFinite(minX) && maxX - minX >= 2000 && maxY - minY >= 2000) {
      zones.push({
        levelId: fallbackLevelId,
        name: "Open Office",
        loop: [
          { x: minX + 200, y: minY + 200 },
          { x: maxX - 200, y: minY + 200 },
          { x: maxX - 200, y: maxY - 200 },
          { x: minX + 200, y: maxY - 200 },
        ],
      });
    }
  }

  const doorsByLevel = new Map<string, Point[]>();

  for (const zone of zones) {
    const program = classifyRoom(zone.name);
    if (
      opts.mode === "wetCoreAndMillwork" &&
      program !== "wetCore" &&
      program !== "kitchen"
    ) {
      continue;
    }

    roomsProcessed++;
    const b = boundsOfLoop(zone.loop);
    const spanX = b.maxX - b.minX;
    const spanY = b.maxY - b.minY;
    if (spanX < 1200 || spanY < 1200) continue;

    const centroid: Point = {
      x: (b.minX + b.maxX) * 0.5,
      y: (b.minY + b.maxY) * 0.5,
    };

    // 1. Per-room BIM Ceiling
    if (opts.mode !== "wetCoreAndMillwork" && !hasCeilingAt(model, zone.levelId, centroid)) {
      const style: CeilingStyle =
        program === "lobby" || program === "bedroom" ? "tray" : "flat";
      const tileSize = program === "wetCore" || program === "kitchen" ? 0 : 600;
      const ceilTypeName =
        style === "tray"
          ? "Tray Gypsum Ceiling"
          : tileSize === 600
            ? "ACT 600x600 Suspended Ceiling"
            : "Moisture-Resistant Gypsum Ceiling";
      const ceilTypeId = ensureDefaultElementTypeFromModel(
        model,
        "ceiling",
        ceilTypeName,
        [
          { name: CEILING_THICKNESS_PARAMETER, kind: "length", binding: "type" },
          { name: TILE_X_PARAMETER, kind: "length", binding: "type" },
          { name: TILE_Y_PARAMETER, kind: "length", binding: "type" },
        ],
        {
          [CEILING_THICKNESS_PARAMETER]: 80,
          [TILE_X_PARAMETER]: tileSize || 600,
          [TILE_Y_PARAMETER]: tileSize || 600,
          [CEILING_STYLE_PARAMETER]: style,
        },
      );
      const cid = model.mint();
      model.addElement({
        id: cid,
        category: "ceiling",
        typeId: ceilTypeId,
        host: { kind: "level", id: zone.levelId },
        level: zone.levelId,
        location: { kind: "boundary", points: zone.loop },
        parameters: {
          [OFFSET_PARAMETER]: ceilingOffsetMm,
          [CEILING_STYLE_PARAMETER]: style,
        },
      });
      createdIds.push(cid);
      ceilingsCreated++;
    }

    // 2. Recessed 3D LED Luminaires on the ceiling plane
    if (opts.mode !== "wetCoreAndMillwork") {
      const cols = Math.max(1, Math.min(3, Math.floor(spanX / 2400)));
      const rows = Math.max(1, Math.min(3, Math.floor(spanY / 2400)));
      const lightKind: FitoutKind =
        program === "office" || program === "conference" ? "ledTroffer" : "downlight";
      for (let ix = 0; ix < cols; ix++) {
        for (let iy = 0; iy < rows; iy++) {
          const lx = b.minX + ((ix + 0.5) * spanX) / cols;
          const ly = b.minY + ((iy + 0.5) * spanY) / rows;
          const lid = model.mint();
          model.addElement({
            id: lid,
            category: "genericModel",
            typeId: fitoutTypeId,
            host: { kind: "level", id: zone.levelId },
            level: zone.levelId,
            location: { kind: "line", start: { x: lx, y: ly }, end: { x: lx + 1, y: ly } },
            parameters: {
              [FITOUT_KIND_PARAMETER]: lightKind,
              fitoutWidthMm: lightKind === "ledTroffer" ? 1200 : 190,
              fitoutDepthMm: lightKind === "ledTroffer" ? 600 : 190,
              baseOffset: ceilingOffsetMm,
            },
          });
          createdIds.push(lid);
          luminairesCreated++;
        }
      }
    }

    // 3. Program-matched interior fixtures & millwork (door-swing clearance aware)
    if (opts.mode !== "ceilingsAndLights") {
      let doors = doorsByLevel.get(zone.levelId);
      if (!doors) {
        doors = doorPointsOnLevel(model, zone.levelId);
        doorsByLevel.set(zone.levelId, doors);
      }
      const safePt = shiftAwayFromDoors(centroid, b, doors, 1100);
      let kind: FitoutKind = "officeDesk";
      let fw = Math.min(1600, spanX * 0.45);
      let fd = Math.min(800, spanY * 0.35);

      if (program === "conference") {
        kind = "conferenceTable";
        fw = Math.min(2800, Math.max(1600, spanX * 0.52));
        fd = Math.min(1150, Math.max(850, spanY * 0.36));
      } else if (program === "kitchen") {
        kind = "kitchenMillwork";
        fw = Math.min(2600, Math.max(1500, spanX * 0.58));
        fd = 640;
      } else if (program === "wetCore") {
        kind = "restroomVanity";
        fw = Math.min(1600, Math.max(1100, spanX * 0.55));
        fd = 560;
      } else if (program === "bedroom") {
        kind = "bedSuite";
        fw = Math.min(1800, Math.max(1400, spanX * 0.48));
        fd = Math.min(2100, Math.max(1850, spanY * 0.52));
      } else if (program === "lobby") {
        kind = "lobbyReception";
        fw = Math.min(2400, Math.max(1500, spanX * 0.48));
        fd = 780;
      }

      const fid = model.mint();
      model.addElement({
        id: fid,
        category: "genericModel",
        typeId: fitoutTypeId,
        host: { kind: "level", id: zone.levelId },
        level: zone.levelId,
        location: { kind: "line", start: safePt, end: { x: safePt.x + 1, y: safePt.y } },
        parameters: {
          [FITOUT_KIND_PARAMETER]: kind,
          fitoutWidthMm: Math.round(fw),
          fitoutDepthMm: Math.round(fd),
          baseOffset: 0,
        },
      });
      createdIds.push(fid);
      fixturesCreated++;
    }
  }

  return {
    mode: opts.mode,
    roomsProcessed,
    ceilingsCreated,
    luminairesCreated,
    fixturesCreated,
    createdIds,
  };
}
