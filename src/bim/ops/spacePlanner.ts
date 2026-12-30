import type { Point } from "../../engine/geometry/vec";
import type { ElementModel } from "../element/model";
import type { Element } from "../element/element";
import {
  DISTANCE_PARAMETER,
  HEIGHT_PARAMETER,
  SILL_PARAMETER,
  WIDTH_PARAMETER,
} from "../element/opening";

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

function ensureWallType(model: ElementModel, thicknessMm: number, label: string): string {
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
    parameters: [{ name: "thickness", kind: "length", binding: "type" }],
    values: { thickness: thicknessMm },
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
    };
  }

  const preset = options.preset ?? "apartment2br";
  const program = options.rooms && options.rooms.length > 0 ? options.rooms : SPACE_PROGRAM_PRESETS[preset];
  const corridorW = Math.max(1200, Math.min(depth * 0.25, options.corridorWidthMm ?? 1500));
  const wallH = options.wallHeightMm ?? 3000;
  const extThick = options.exteriorWallThicknessMm ?? 220;
  const intThick = options.interiorWallThicknessMm ?? 120;

  const extWallType = ensureWallType(model, extThick, `Exterior ${extThick}mm`);
  const intWallType = ensureWallType(model, intThick, `Interior ${intThick}mm`);
  const doorType = ensureOpeningType(model, "door", "ADA Flush 915x2135", 915, 2135, 0);
  const winType = ensureOpeningType(model, "window", "Fixed 1500x1400", 1500, 1400, 900);
  const roomType = ensureRoomType(model);

  let wallsAdded = 0;
  let doorsAdded = 0;
  let windowsAdded = 0;
  let roomsAdded = 0;

  const addWall = (a: Point, b: Point, typeId: string): string | null => {
    const id = model.mint();
    const el: Element = {
      id,
      category: "wall",
      typeId,
      host: { kind: "level", id: levelId },
      level: levelId,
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
      level: levelId,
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

  // Perimeter walls (S, E, N, W)
  const southWallId = addWall({ x: minX, y: minY }, { x: maxX, y: minY }, extWallType);
  const eastWallId = addWall({ x: maxX, y: minY }, { x: maxX, y: maxY }, extWallType);
  const northWallId = addWall({ x: maxX, y: maxY }, { x: minX, y: maxY }, extWallType);
  const westWallId = addWall({ x: minX, y: maxY }, { x: minX, y: minY }, extWallType);

  // Central horizontal corridor band
  const midY = (minY + maxY) * 0.5;
  const corrY0 = midY - corridorW * 0.5;
  const corrY1 = midY + corridorW * 0.5;

  const corrSouthWallId = addWall({ x: minX, y: corrY0 }, { x: maxX, y: corrY0 }, intWallType);
  const corrNorthWallId = addWall({ x: minX, y: corrY1 }, { x: maxX, y: corrY1 }, intWallType);

  // Main exterior exit door on West wall aligned to corridor centerline
  if (westWallId) {
    addOpening(westWallId, "door", depth * 0.5, 965);
  }
  // Secondary exit door on East wall for wider footprints (>= 14m)
  if (eastWallId && width >= 14000) {
    addOpening(eastWallId, "door", depth * 0.5, 965);
  }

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

  let roomIndex = model.elementsOfCategory("room").length + 1;
  let netAreaMm2 = 0;
  let daylightRooms = 0;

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
      if (i > 0) {
        addWall({ x: cursorX, y: y0 }, { x: cursorX, y: y1 }, intWallType);
      }

      const cx = (cursorX + nextX) * 0.5;
      const cy = (y0 + y1) * 0.5;
      const areaMm2 = Math.max(0, (nextX - cursorX) * (y1 - y0));
      netAreaMm2 += areaMm2;
      daylightRooms++;

      // Hosted ADA door into corridor
      if (corrWallId && nextX - cursorX >= 1400) {
        addOpening(corrWallId, "door", cx - minX, 915);
      }
      // Facade daylight window on exterior wall
      if (facadeWallId && nextX - cursorX >= 2200 && !spec.isWetCore) {
        const distOnFacade = facadeReversed ? maxX - cx : cx - minX;
        addOpening(facadeWallId, "window", distOnFacade, Math.min(1800, Math.round((nextX - cursorX) * 0.45)));
      }

      const roomEl: Element = {
        id: model.mint(),
        category: "room",
        typeId: roomType,
        host: { kind: "level", id: levelId },
        level: levelId,
        location: { kind: "line", start: { x: cx, y: cy }, end: { x: cx, y: cy } },
        parameters: { name: spec.name, number: String(100 + roomIndex) },
      };
      if (!model.addElement(roomEl)) {
        roomsAdded++;
        roomIndex++;
      }
      cursorX = nextX;
    }
  };

  packBand(southRooms, minY, corrY0, corrSouthWallId, southWallId, false);
  packBand(northRooms, corrY1, maxY, corrNorthWallId, northWallId, true);

  // Add corridor room element
  const corrEl: Element = {
    id: model.mint(),
    category: "room",
    typeId: roomType,
    host: { kind: "level", id: levelId },
    level: levelId,
    location: { kind: "line", start: { x: (minX + maxX) * 0.5, y: midY }, end: { x: (minX + maxX) * 0.5, y: midY } },
    parameters: { name: "Corridor", number: String(100 + roomIndex) },
  };
  if (!model.addElement(corrEl)) roomsAdded++;

  const grossAreaM2 = (width * depth) / 1e6;
  const netAreaM2 = netAreaMm2 / 1e6;
  const efficiencyPct = grossAreaM2 > 1e-6 ? Math.round((netAreaM2 / grossAreaM2) * 1000) / 10 : 0;
  const daylightRoomsPct =
    program.length > 0 ? Math.round((daylightRooms / program.length) * 1000) / 10 : 0;

  return {
    wallsAdded,
    doorsAdded,
    windowsAdded,
    roomsAdded,
    grossAreaM2,
    netAreaM2,
    efficiencyPct,
    daylightRoomsPct,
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
