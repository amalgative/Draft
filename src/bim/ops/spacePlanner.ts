import type { Point } from "../../engine/geometry/vec";
import type { ElementModel } from "../element/model";
import type { Element } from "../element/element";
import {
  DISTANCE_PARAMETER,
  HEIGHT_PARAMETER,
  SILL_PARAMETER,
  WIDTH_PARAMETER,
} from "../element/opening";
import { ensureStairwellShaftOpening } from "../element/stair";

/**
 * Generative Space-Planning Solver (`FLOORPLAN`) & Live IBC/ADA Code & Egress
 * Checker (`CODECHECK`).
 */

export type SpaceProgramPreset = "apartment2br" | "officeSuite" | "clinic";

export interface SpaceRoomSpec {
  readonly name: string;
  readonly weight: number;
  readonly needsDaylight?: boolean;
  readonly isWetCore?: boolean;
}

export interface FootprintRect {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface FloorPlanSolveOptions {
  readonly preset?: SpaceProgramPreset;
  readonly rooms?: readonly SpaceRoomSpec[];
  readonly corridorWidthMm?: number;
  readonly wallHeightMm?: number;
  readonly exteriorWallThicknessMm?: number;
  readonly interiorWallThicknessMm?: number;
  readonly includeFloorSlab?: boolean;
  readonly stories?: number;
  readonly storyHeightMm?: number;
}

export interface FloorPlanSolveResult {
  readonly wallsAdded: number;
  readonly doorsAdded: number;
  readonly windowsAdded: number;
  readonly roomsAdded: number;
  readonly grossAreaM2: number;
  readonly netAreaM2: number;
  readonly efficiencyPct: number;
  readonly daylightRoomsPct: number;
  readonly storiesGenerated: number;
  readonly stairsAdded: number;
  readonly topLevelId: string;
}

export interface CodeCheckRules {
  readonly sprinklered?: boolean;
  readonly maxTravelDistanceM?: number;
  readonly minDoorClearWidthMm?: number;
  readonly minCorridorWidthMm?: number;
  readonly maxDeadEndCorridorM?: number;
}

export interface CodeFinding {
  readonly severity: "error" | "warning";
  readonly code: "IBC_EGRESS_TRAVEL" | "ADA_DOOR_WIDTH" | "IBC_CORRIDOR_WIDTH" | "IBC_NO_EXIT";
  readonly elementId?: string;
  readonly measured: number;
  readonly limit: number;
  readonly unit: "m" | "mm";
  readonly at?: Point;
}

export interface CodeAuditResult {
  readonly passed: boolean;
  readonly roomCount: number;
  readonly exitCount: number;
  readonly maxTravelM: number;
  readonly findings: readonly CodeFinding[];
  readonly egressPaths: readonly (readonly Point[])[];
}

export const SPACE_PROGRAM_PRESETS: Readonly<Record<SpaceProgramPreset, readonly SpaceRoomSpec[]>> = {
  apartment2br: [
    { name: "Living / Dining", weight: 2.2, needsDaylight: true },
    { name: "Kitchen", weight: 1.1, isWetCore: true },
    { name: "Primary Bedroom", weight: 1.6, needsDaylight: true },
    { name: "Bedroom 2", weight: 1.3, needsDaylight: true },
    { name: "Bath", weight: 0.7, isWetCore: true },
    { name: "Utility / Entry", weight: 0.6, isWetCore: true },
  ],
  officeSuite: [
    { name: "Open Studio", weight: 2.6, needsDaylight: true },
    { name: "Conference", weight: 1.4, needsDaylight: true },
    { name: "Focus Room 1", weight: 0.9, needsDaylight: true },
    { name: "Focus Room 2", weight: 0.9, needsDaylight: true },
    { name: "Break / Pantry", weight: 1.0, isWetCore: true },
    { name: "Core / Restrooms", weight: 1.0, isWetCore: true },
  ],
  clinic: [
    { name: "Waiting / Reception", weight: 1.8, needsDaylight: true },
    { name: "Exam Room 1", weight: 1.1, needsDaylight: true },
    { name: "Exam Room 2", weight: 1.1, needsDaylight: true },
    { name: "Exam Room 3", weight: 1.1, needsDaylight: true },
    { name: "Nurse Station", weight: 1.0, isWetCore: true },
    { name: "Lab / Sterile", weight: 1.0, isWetCore: true },
  ],
};

function ensureWallType(
  model: ElementModel,
  thicknessMm: number,
  label: string,
  material: string,
): string {
  const existing = model
    .types()
    .filter((t) => t.category === "wall")
    .find((t) => Math.abs(Number(t.values.thickness ?? 0) - thicknessMm) <= 5);
  if (existing) return existing.id;
  const id = model.mint();
  model.addType({
    id,
    category: "wall",
    name: label,
    parameters: [
      { name: "thickness", kind: "length", binding: "type" },
      { name: "material", kind: "text", binding: "type" },
    ],
    values: { thickness: thicknessMm, material },
  });
  return id;
}

function ensureStairType(model: ElementModel): string {
  const existing = model.types().find((t) => t.category === "stair");
  if (existing) return existing.id;
  const id = model.mint();
  model.addType({
    id,
    category: "stair",
    name: "Core Timber/Steel Stair",
    parameters: [
      { name: "width", kind: "length", binding: "type" },
      { name: "treadDepth", kind: "length", binding: "type" },
    ],
    values: { width: 1050, treadDepth: 260 },
  });
  return id;
}

function ensureFloorSlabType(model: ElementModel, thicknessMm = 200): string {
  const existing = model.types().find((t) => t.category === "floor");
  if (existing) return existing.id;
  const id = model.mint();
  model.addType({
    id,
    category: "floor",
    name: `Concrete Slab ${thicknessMm}mm`,
    parameters: [
      { name: "thickness", kind: "length", binding: "type" },
      { name: "material", kind: "text", binding: "type" },
    ],
    values: { thickness: thicknessMm, material: "concrete" },
  });
  return id;
}

function ensureOpeningType(
  model: ElementModel,
  category: "door" | "window",
  name: string,
  width: number,
  height: number,
  sillHeight: number,
): string {
  const existing = model.types().find((t) => t.category === category);
  if (existing) return existing.id;
  const id = model.mint();
  model.addType({
    id,
    category,
    name,
    parameters: [
      { name: WIDTH_PARAMETER, kind: "length", binding: "type" },
      { name: HEIGHT_PARAMETER, kind: "length", binding: "type" },
      { name: SILL_PARAMETER, kind: "length", binding: "type" },
    ],
    values: { width, height, sillHeight },
  });
  return id;
}

function ensureRoomType(model: ElementModel): string {
  const existing = model.types().find((t) => t.category === "room");
  if (existing) return existing.id;
  const id = model.mint();
  model.addType({
    id,
    category: "room",
    name: "Room",
    parameters: [],
    values: {},
  });
  return id;
}

/**
 * Deterministically partition a rectangular building footprint into a double-loaded
 * central corridor with perimeter daylight rooms, wet core bays, native BIM walls,
 * ADA-compliant doors, facade windows, and room elements.
 */
export function generateFloorPlanLayout(
  model: ElementModel,
  rect: FootprintRect,
  levelId: string,
  options: FloorPlanSolveOptions = {},
): FloorPlanSolveResult {
  const minX = Math.min(rect.minX, rect.maxX);
  const maxX = Math.max(rect.minX, rect.maxX);
  const minY = Math.min(rect.minY, rect.maxY);
  const maxY = Math.max(rect.minY, rect.maxY);
  const width = maxX - minX;
  const depth = maxY - minY;
  if (width < 4000 || depth < 4000) {
    return {
      wallsAdded: 0,
      doorsAdded: 0,
      windowsAdded: 0,
      roomsAdded: 0,
      grossAreaM2: (width * depth) / 1e6,
      netAreaM2: 0,
      efficiencyPct: 0,
      daylightRoomsPct: 0,
      storiesGenerated: 0,
      stairsAdded: 0,
      topLevelId: levelId,
    };
  }

  const stories = Math.max(1, Math.min(12, Math.round(options.stories ?? 1)));
  const preset = options.preset ?? "apartment2br";
  const program = options.rooms && options.rooms.length > 0 ? options.rooms : SPACE_PROGRAM_PRESETS[preset];
  const corridorW = Math.max(1200, Math.min(depth * 0.25, options.corridorWidthMm ?? 1500));
  const wallH = options.storyHeightMm ?? options.wallHeightMm ?? 3000;
  const extThick = options.exteriorWallThicknessMm ?? 220;
  const intThick = options.interiorWallThicknessMm ?? 120;

  const customExtWall = model.types().find((t) => t.category === "wall" && t.values.buildoutRole === "exteriorWall");
  const customIntWall = model.types().find((t) => t.category === "wall" && t.values.buildoutRole === "interiorWall");
  const customDoor = model.types().find((t) => t.category === "door" && t.values.buildoutRole === "entryDoor");
  const customWin = model.types().find((t) => t.category === "window" && t.values.buildoutRole === "exteriorWindow");

  const extWallType = customExtWall?.id ?? ensureWallType(model, extThick, `Exterior ${extThick}mm`, "brick");
  const intWallType = customIntWall?.id ?? ensureWallType(model, intThick, `Interior ${intThick}mm`, "gypsum");
  const doorType = customDoor?.id ?? ensureOpeningType(model, "door", "ADA Flush 915x2135", 915, 2135, 0);
  const winType = customWin?.id ?? ensureOpeningType(model, "window", "Fixed 1500x1400", 1500, 1400, 900);
  const roomType = ensureRoomType(model);
  const floorTypeId = options.includeFloorSlab || stories > 1 ? ensureFloorSlabType(model, 200) : null;
  const stairTypeId = stories > 1 ? ensureStairType(model) : null;

  const baseElev = model.level(levelId)?.elevation ?? 0;
  const storyLevelIds: string[] = [];
  for (let s = 0; s < stories; s++) {
    if (s === 0) {
      storyLevelIds.push(levelId);
      continue;
    }
    const targetElev = baseElev + s * wallH;
    const existingLv = model.levels().find((l) => Math.abs(l.elevation - targetElev) <= 50);
    if (existingLv) {
      storyLevelIds.push(existingLv.id);
    } else {
      const newLvId = model.mint();
      model.addLevel({
        id: newLvId,
        name: `Level ${s + 1}`,
        elevation: targetElev,
        story: true,
        generatesPlan: true,
      });
      storyLevelIds.push(newLvId);
    }
  }

  let wallsAdded = 0;
  let doorsAdded = 0;
  let windowsAdded = 0;
  let roomsAdded = 0;
  let stairsAdded = 0;
  let netAreaMm2 = 0;
  let daylightRooms = 0;

  const midY = (minY + maxY) * 0.5;
  const corrY0 = midY - corridorW * 0.5;
  const corrY1 = midY + corridorW * 0.5;

  // Split rooms into North band and South band balancing total weight
  const northRooms: SpaceRoomSpec[] = [];
  const southRooms: SpaceRoomSpec[] = [];
  let nw = 0;
  let sw = 0;
  for (const r of program) {
    if (nw <= sw) {
      northRooms.push(r);
      nw += Math.max(0.2, r.weight);
    } else {
      southRooms.push(r);
      sw += Math.max(0.2, r.weight);
    }
  }

  for (let s = 0; s < stories; s++) {
    const curLevelId = storyLevelIds[s]!;
    if (floorTypeId && (options.includeFloorSlab || s > 0)) {
      model.addElement({
        id: model.mint(),
        category: "floor",
        typeId: floorTypeId,
        host: { kind: "level", id: curLevelId },
        level: curLevelId,
        location: {
          kind: "boundary",
          points: [
            { x: minX, y: minY },
            { x: maxX, y: minY },
            { x: maxX, y: maxY },
            { x: minX, y: maxY },
          ],
        },
        parameters: {},
      });
    }

    const addWall = (a: Point, b: Point, typeId: string): string | null => {
      const id = model.mint();
      const el: Element = {
        id,
        category: "wall",
        typeId,
        host: { kind: "level", id: curLevelId },
        level: curLevelId,
        location: { kind: "line", start: a, end: b },
        parameters: wallH !== 3000 ? { height: wallH } : {},
      };
      if (model.addElement(el)) return null;
      wallsAdded++;
      return id;
    };

    const addOpening = (wallId: string, kind: "door" | "window", distanceMm: number, widthMm: number): void => {
      const el: Element = {
        id: model.mint(),
        category: kind,
        typeId: kind === "door" ? doorType : winType,
        host: { kind: "element", id: wallId },
        level: curLevelId,
        parameters: {
          [DISTANCE_PARAMETER]: Math.round(distanceMm),
          [WIDTH_PARAMETER]: widthMm,
          ...(kind === "window" ? { [SILL_PARAMETER]: 900 } : {}),
        },
      };
      if (!model.addElement(el)) {
        if (kind === "door") doorsAdded++;
        else windowsAdded++;
      }
    };

    // Clockwise perimeter so +perp (EXTERIOR_IS_POSITIVE_PERP) faces outward
    const southWallId = addWall({ x: maxX, y: minY }, { x: minX, y: minY }, extWallType);
    const eastWallId = addWall({ x: maxX, y: maxY }, { x: maxX, y: minY }, extWallType);
    const northWallId = addWall({ x: minX, y: maxY }, { x: maxX, y: maxY }, extWallType);
    const westWallId = addWall({ x: minX, y: minY }, { x: minX, y: maxY }, extWallType);
    const corrSouthWallId = addWall({ x: minX, y: corrY0 }, { x: maxX, y: corrY0 }, intWallType);
    const corrNorthWallId = addWall({ x: minX, y: corrY1 }, { x: maxX, y: corrY1 }, intWallType);

    if (s === 0) {
      if (westWallId) addOpening(westWallId, "door", depth * 0.5, 965);
      if (eastWallId && width >= 14000) addOpening(eastWallId, "door", depth * 0.5, 965);
    } else {
      if (westWallId) addOpening(westWallId, "window", depth * 0.5, 1400);
      if (eastWallId && width >= 14000) addOpening(eastWallId, "window", depth * 0.5, 1400);
    }

    let roomIndex = 1;
    const floorPrefix = (s + 1) * 100;
    const packBand = (
      band: readonly SpaceRoomSpec[],
      y0: number,
      y1: number,
      corrWallId: string | null,
      facadeWallId: string | null,
      facadeReversed: boolean,
    ): void => {
      if (band.length === 0) return;
      const totalW = band.reduce((acc, r) => acc + Math.max(0.2, r.weight), 0);
      let cursorX = minX;
      for (let i = 0; i < band.length; i++) {
        const spec = band[i]!;
        const share = i === band.length - 1 ? maxX - cursorX : width * (Math.max(0.2, spec.weight) / totalW);
        const nextX = i === band.length - 1 ? maxX : cursorX + share;
        if (i > 0) addWall({ x: cursorX, y: y0 }, { x: cursorX, y: y1 }, intWallType);

        const cx = (cursorX + nextX) * 0.5;
        const cy = (y0 + y1) * 0.5;
        netAreaMm2 += Math.max(0, (nextX - cursorX) * (y1 - y0));
        daylightRooms++;

        if (corrWallId && nextX - cursorX >= 1400) {
          addOpening(corrWallId, "door", cx - minX, 915);
        }
        if (facadeWallId && nextX - cursorX >= 2200 && !spec.isWetCore) {
          const distOnFacade = facadeReversed ? maxX - cx : cx - minX;
          addOpening(facadeWallId, "window", distOnFacade, Math.min(1800, Math.round((nextX - cursorX) * 0.45)));
        }

        const roomEl: Element = {
          id: model.mint(),
          category: "room",
          typeId: roomType,
          host: { kind: "level", id: curLevelId },
          level: curLevelId,
          location: { kind: "line", start: { x: cx, y: cy }, end: { x: cx, y: cy } },
          parameters: { name: stories > 1 ? `L${s + 1} ${spec.name}` : spec.name, number: String(floorPrefix + roomIndex) },
        };
        if (!model.addElement(roomEl)) {
          roomsAdded++;
          roomIndex++;
        }
        cursorX = nextX;
      }
    };

    packBand(southRooms, minY, corrY0, corrSouthWallId, southWallId, true);
    packBand(northRooms, corrY1, maxY, corrNorthWallId, northWallId, false);

    const corrEl: Element = {
      id: model.mint(),
      category: "room",
      typeId: roomType,
      host: { kind: "level", id: curLevelId },
      level: curLevelId,
      location: { kind: "line", start: { x: (minX + maxX) * 0.5, y: midY }, end: { x: (minX + maxX) * 0.5, y: midY } },
      parameters: { name: stories > 1 ? `L${s + 1} Corridor` : "Corridor", number: String(floorPrefix + roomIndex) },
    };
    if (!model.addElement(corrEl)) roomsAdded++;

    // Connected vertical stair core linking story `s` to `s + 1`
    if (stairTypeId && s < stories - 1) {
      const stairStartX = minX + Math.min(2000, width * 0.15);
      const stairEndX = Math.min(maxX - 1400, stairStartX + 3600);
      const stairEl: Element = {
        id: model.mint(),
        category: "stair",
        typeId: stairTypeId,
        host: { kind: "level", id: curLevelId },
        level: curLevelId,
        location: {
          kind: "line",
          start: { x: stairStartX, y: midY },
          end: { x: stairEndX, y: midY },
        },
        parameters: {
          width: Math.min(1100, Math.max(900, corridorW - 200)),
          treadDepth: 260,
          riserCount: Math.max(12, Math.round(wallH / 175)),
        },
      };
      if (!model.addElement(stairEl)) {
        stairsAdded++;
        ensureStairwellShaftOpening(model, stairEl);
      }
    }
  }

  const grossAreaM2 = ((width * depth) / 1e6) * stories;
  const netAreaM2 = netAreaMm2 / 1e6;
  const efficiencyPct = grossAreaM2 > 1e-6 ? Math.round((netAreaM2 / grossAreaM2) * 1000) / 10 : 0;
  const daylightRoomsPct =
    program.length * stories > 0 ? Math.round((daylightRooms / (program.length * stories)) * 1000) / 10 : 0;

  return {
    wallsAdded,
    doorsAdded,
    windowsAdded,
    roomsAdded,
    grossAreaM2,
    netAreaM2,
    efficiencyPct,
    daylightRoomsPct,
    storiesGenerated: stories,
    stairsAdded,
    topLevelId: storyLevelIds[storyLevelIds.length - 1]!,
  };
}

function pointOnWall(wall: Element, distMm: number): Point | null {
  if (wall.location?.kind !== "line") return null;
  const { start, end } = wall.location;
  const len = Math.hypot(end.x - start.x, end.y - start.y);
  if (len < 1e-3) return start;
  const t = Math.max(0, Math.min(1, distMm / len));
  return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
}

/**
 * Audit a BIM level for IBC egress travel distance and ADA door clear width.
 */
export function auditCodeAndEgress(
  model: ElementModel,
  levelId: string,
  rules: CodeCheckRules = {},
): CodeAuditResult {
  const maxTravelM = rules.maxTravelDistanceM ?? (rules.sprinklered ? 76 : 61);
  const minDoorW = rules.minDoorClearWidthMm ?? 815;
  const findings: CodeFinding[] = [];

  const walls = model.elementsOfCategory("wall").filter((w) => w.level === levelId);
  const doors = model.elementsOfCategory("door").filter((d) => d.level === levelId);
  const rooms = model.elementsOfCategory("room").filter((r) => r.level === levelId);

  const wallById = new Map(walls.map((w) => [w.id, w]));

  // Compute building bounding box to identify perimeter exit doors.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const w of walls) {
    if (w.location?.kind !== "line") continue;
    for (const p of [w.location.start, w.location.end]) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }

  const exitPoints: Point[] = [];
  const doorPoints: Point[] = [];

  for (const d of doors) {
    const type = model.type(d.typeId);
    const widthMm = Number(d.parameters[WIDTH_PARAMETER] ?? type?.values[WIDTH_PARAMETER] ?? 900);
    const hostWall = d.host.kind === "element" ? wallById.get(d.host.id) : undefined;
    const dist = Number(d.parameters[DISTANCE_PARAMETER] ?? 0);
    const pt = hostWall ? pointOnWall(hostWall, dist) : null;

    if (widthMm < minDoorW) {
      findings.push({
        severity: "error",
        code: "ADA_DOOR_WIDTH",
        elementId: d.id,
        measured: Math.round(widthMm),
        limit: minDoorW,
        unit: "mm",
        ...(pt ? { at: pt } : {}),
      });
    }

    if (pt) {
      doorPoints.push(pt);
      const onPerimeter =
        Math.abs(pt.x - minX) <= 350 ||
        Math.abs(pt.x - maxX) <= 350 ||
        Math.abs(pt.y - minY) <= 350 ||
        Math.abs(pt.y - maxY) <= 350;
      if (onPerimeter) exitPoints.push(pt);
    }
  }

  if (rooms.length > 0 && exitPoints.length === 0) {
    findings.push({
      severity: "error",
      code: "IBC_NO_EXIT",
      measured: 0,
      limit: 1,
      unit: "m",
    });
  }

  // Evaluate Manhattan/corridor-routed egress travel distance from every room to nearest exit
  let maxTravelMeasuredM = 0;
  const egressPaths: Point[][] = [];

  for (const r of rooms) {
    if (r.location?.kind !== "line" || exitPoints.length === 0) continue;
    const start = r.location.start;
    let bestDistMm = Infinity;
    let bestPath: Point[] = [start];

    // Pick nearest interior door (if any) then route orthogonally to nearest exterior exit
    const nearestDoor =
      doorPoints.length > 0
        ? doorPoints.reduce((best, p) =>
            Math.hypot(p.x - start.x, p.y - start.y) < Math.hypot(best.x - start.x, best.y - start.y) ? p : best,
          )
        : start;

    for (const exit of exitPoints) {
      const mid: Point = { x: nearestDoor.x, y: exit.y };
      const d1 = Math.hypot(nearestDoor.x - start.x, nearestDoor.y - start.y);
      const d2 = Math.hypot(mid.x - nearestDoor.x, mid.y - nearestDoor.y);
      const d3 = Math.hypot(exit.x - mid.x, exit.y - mid.y);
      const total = d1 + d2 + d3;
      if (total < bestDistMm) {
        bestDistMm = total;
        bestPath = [start, nearestDoor, mid, exit];
      }
    }

    const distM = Math.round((bestDistMm / 1000) * 100) / 100;
    if (distM > maxTravelMeasuredM) maxTravelMeasuredM = distM;
    egressPaths.push(bestPath);

    if (distM > maxTravelM) {
      findings.push({
        severity: "error",
        code: "IBC_EGRESS_TRAVEL",
        elementId: r.id,
        measured: distM,
        limit: maxTravelM,
        unit: "m",
        at: start,
      });
    }
  }

  return {
    passed: findings.filter((f) => f.severity === "error").length === 0,
    roomCount: rooms.length,
    exitCount: exitPoints.length,
    maxTravelM: maxTravelMeasuredM,
    findings,
    egressPaths,
  };
}
