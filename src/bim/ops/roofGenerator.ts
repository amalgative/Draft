import type { Point } from "../../engine/geometry/vec";
import type { Element } from "../element/element";
import type { ElementModel } from "../element/model";
import {
  EDGE_SLOPES_PARAMETER,
  OVERHANG_PARAMETER,
  SLOPE_PARAMETER,
  THICKNESS_PARAMETER,
  writeEdgeSlopes,
} from "../element/roof";
import {
  addRoofTrimAllEdges,
  applyRoofPreset,
  attachWallsToRoof,
} from "../element/roofPresets";
import {
  WALL_PROFILE_PRESETS,
  WALL_PROFILES_PARAMETER,
} from "../element/wallProfile";
import { ensureDefaultElementTypeFromModel } from "../commands/bimTypeUtil";

/**
 * Smart Architectural Roof Generator (`ROOFGEN` / `AUTOROOF`).
 * Computes the exterior wall footprint on `levelId`, creates a native BIM roof
 * (`hip`, `gable`, `shed`, `butterfly`, `flatParapet`) elevated cleanly at the
 * top of the walls, adds eave fascia trim or parapet coping walls, and attaches
 * walls to the roof plane without wall poke-through.
 */

export type SmartRoofPreset = "hip" | "gable" | "shed" | "butterfly" | "flatParapet";

export type RoofEaveAssembly = "boxedEave" | "fasciaOnly" | "none";

export interface SmartRoofOptions {
  readonly preset: SmartRoofPreset;
  readonly pitchDeg?: number;
  readonly overhangMm?: number;
  readonly parapetHeightMm?: number;
  readonly attachWalls?: boolean;
  readonly addFascia?: boolean;
  readonly eaveAssembly?: RoofEaveAssembly;
}

export interface SmartRoofResult {
  readonly roofId: string;
  readonly secondRoofId?: string;
  readonly parapetWallIds: readonly string[];
  readonly attachedWallCount: number;
  readonly fasciaCount: number;
  readonly areaM2: number;
  readonly footprint: readonly Point[];
}

export function generateSmartRoof(
  model: ElementModel,
  levelId: string,
  opts: SmartRoofOptions,
): SmartRoofResult {
  // Automatically target the highest wall-bearing level so multi-story buildings
  // get their roof on the top story cleanly.
  let targetLevelId = levelId;
  let targetElev = model.level(levelId)?.elevation ?? 0;
  for (const el of model.elements()) {
    if (el.category !== "wall" || el.parameters.elevatorCoreTag || el.parameters.dormerTag) continue;
    const elev = model.level(el.level)?.elevation ?? 0;
    if (elev > targetElev) {
      targetElev = elev;
      targetLevelId = el.level;
    }
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let maxWallH = 3000;
  const levelWalls: Element[] = [];

  for (const el of model.elements()) {
    if (el.level !== targetLevelId || el.category !== "wall" || el.parameters.elevatorCoreTag || el.parameters.dormerTag) continue;
    levelWalls.push(el);
    const h = Number(el.parameters.height ?? model.type(el.typeId)?.values.height ?? 3000);
    if (Number.isFinite(h) && h > maxWallH) maxWallH = h;
    if (el.location?.kind === "line") {
      minX = Math.min(minX, el.location.start.x, el.location.end.x);
      maxX = Math.max(maxX, el.location.start.x, el.location.end.x);
      minY = Math.min(minY, el.location.start.y, el.location.end.y);
      maxY = Math.max(maxY, el.location.start.y, el.location.end.y);
    }
  }

  if (!Number.isFinite(minX) || maxX - minX < 500 || maxY - minY < 500) {
    minX = 0;
    minY = 0;
    maxX = 10000;
    maxY = 8000;
  }

  const footprint: Point[] = [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];

  const pitchDeg =
    opts.pitchDeg ??
    (opts.preset === "shed" ? 14 : opts.preset === "butterfly" ? 12 : 28);
  const pitchRad = (pitchDeg * Math.PI) / 180;
  const overhangMm = Math.max(
    0,
    opts.overhangMm ?? (opts.preset === "flatParapet" ? 0 : 450),
  );
  const thicknessMm = 250;

  const roofTypeId = ensureDefaultElementTypeFromModel(
    model,
    "roof",
    "Smart Roof 250mm",
    [
      { name: SLOPE_PARAMETER, kind: "angle", binding: "type" },
      { name: OVERHANG_PARAMETER, kind: "length", binding: "type" },
      { name: THICKNESS_PARAMETER, kind: "length", binding: "type" },
    ],
    {
      [SLOPE_PARAMETER]: pitchRad,
      [OVERHANG_PARAMETER]: overhangMm,
      [THICKNESS_PARAMETER]: thicknessMm,
    },
  );

  let roofId: string;
  let secondRoofId: string | undefined;
  let attachedWallCount = 0;
  let fasciaCount = 0;
  const parapetWallIds: string[] = [];

  if (opts.preset === "butterfly") {
    // Two inward-meeting mono-pitch shed wings rising outward from a central valley
    const midY = (minY + maxY) * 0.5;
    const southLoop: Point[] = [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: midY },
      { x: minX, y: midY },
    ];
    const northLoop: Point[] = [
      { x: minX, y: midY },
      { x: maxX, y: midY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
    ];

    roofId = model.mint();
    const southWing: Element = {
      id: roofId,
      category: "roof",
      typeId: roofTypeId,
      host: { kind: "level", id: targetLevelId },
      level: targetLevelId,
      location: { kind: "boundary", points: southLoop },
      parameters: {
        baseOffset: maxWallH,
        [OVERHANG_PARAMETER]: overhangMm,
        [EDGE_SLOPES_PARAMETER]: writeEdgeSlopes([0, 0, pitchRad, 0]),
      },
    };
    model.addElement(southWing);

    secondRoofId = model.mint();
    const northWing: Element = {
      id: secondRoofId,
      category: "roof",
      typeId: roofTypeId,
      host: { kind: "level", id: targetLevelId },
      level: targetLevelId,
      location: { kind: "boundary", points: northLoop },
      parameters: {
        baseOffset: maxWallH,
        [OVERHANG_PARAMETER]: overhangMm,
        [EDGE_SLOPES_PARAMETER]: writeEdgeSlopes([pitchRad, 0, 0, 0]),
      },
    };
    model.addElement(northWing);

    if (opts.attachWalls !== false && levelWalls.length > 0) {
      const southWalls: string[] = [];
      const northWalls: string[] = [];
      for (const w of levelWalls) {
        if (w.location?.kind !== "line") continue;
        const wy = (w.location.start.y + w.location.end.y) * 0.5;
        if (wy <= midY) southWalls.push(w.id);
        else northWalls.push(w.id);
      }
      attachedWallCount += attachWallsToRoof(model, southWalls, roofId);
      attachedWallCount += attachWallsToRoof(model, northWalls, secondRoofId);
    }

    const eaveMode: RoofEaveAssembly =
      opts.eaveAssembly ?? (opts.addFascia === false ? "none" : "boxedEave");
    if (eaveMode !== "none") {
      fasciaCount += addRoofTrimAllEdges(model, southWing, "fascia");
      fasciaCount += addRoofTrimAllEdges(model, northWing, "fascia");
      if (eaveMode === "boxedEave") {
        fasciaCount += addRoofTrimAllEdges(model, southWing, "soffit");
        fasciaCount += addRoofTrimAllEdges(model, northWing, "soffit");
        fasciaCount += addRoofTrimAllEdges(model, southWing, "gutter");
        fasciaCount += addRoofTrimAllEdges(model, northWing, "gutter");
      }
    }
  } else {
    roofId = model.mint();
    const roofEl: Element = {
      id: roofId,
      category: "roof",
      typeId: roofTypeId,
      host: { kind: "level", id: targetLevelId },
      level: targetLevelId,
      location: { kind: "boundary", points: footprint },
      parameters: {
        baseOffset: maxWallH,
        [OVERHANG_PARAMETER]: overhangMm,
      },
    };
    model.addElement(roofEl);

    const basePreset = opts.preset === "flatParapet" ? "flat" : opts.preset;
    applyRoofPreset(model, roofEl, basePreset, pitchDeg);

    if (opts.preset === "flatParapet") {
      const parapetH = Math.max(300, opts.parapetHeightMm ?? 900);
      const parapetTypeId = ensureDefaultElementTypeFromModel(
        model,
        "wall",
        "Parapet Coping 220mm",
        [{ name: "thickness", kind: "length", binding: "type" }],
        { thickness: 220 },
      );
      const edges: [Point, Point][] = [
        [footprint[0]!, footprint[1]!],
        [footprint[1]!, footprint[2]!],
        [footprint[2]!, footprint[3]!],
        [footprint[3]!, footprint[0]!],
      ];
      for (const [start, end] of edges) {
        const pid = model.mint();
        const pel: Element = {
          id: pid,
          category: "wall",
          typeId: parapetTypeId,
          host: { kind: "level", id: targetLevelId },
          level: targetLevelId,
          location: { kind: "line", start, end },
          parameters: {
            baseOffset: maxWallH,
            height: parapetH,
            [WALL_PROFILES_PARAMETER]: JSON.stringify([
              { id: `${pid}:cap`, ...WALL_PROFILE_PRESETS.parapetCap },
            ]),
          },
        };
        if (!model.addElement(pel)) parapetWallIds.push(pid);
      }
    } else {
      if (opts.attachWalls !== false && levelWalls.length > 0) {
        attachedWallCount = attachWallsToRoof(
          model,
          levelWalls.map((w) => w.id),
          roofId,
        );
      }
      const eaveMode: RoofEaveAssembly =
        opts.eaveAssembly ?? (opts.addFascia === false ? "none" : "boxedEave");
      if (eaveMode !== "none") {
        fasciaCount += addRoofTrimAllEdges(model, roofEl, "fascia");
        if (eaveMode === "boxedEave") {
          fasciaCount += addRoofTrimAllEdges(model, roofEl, "soffit");
          fasciaCount += addRoofTrimAllEdges(model, roofEl, "gutter");
        }
      }
    }
  }

  const wM = (maxX - minX + overhangMm * 2) / 1000;
  const dM = (maxY - minY + overhangMm * 2) / 1000;
  const slopeFactor =
    opts.preset === "flatParapet" ? 1 : 1 / Math.max(0.5, Math.cos(pitchRad));
  const areaM2 = Math.round(wM * dM * slopeFactor * 10) / 10;

  return {
    roofId,
    secondRoofId,
    parapetWallIds,
    attachedWallCount,
    fasciaCount,
    areaM2,
    footprint,
  };
}
