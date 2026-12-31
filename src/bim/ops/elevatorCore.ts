/**
 * Parametric Multi-Story Elevator & Hoistway Core Generator (`ELEVATOR` / `bim.elevator`).
 *
 * Generates a fire-rated concrete hoistway enclosure across all story levels, pit
 * depression slab, per-floor stainless sliding hoistway doors, a multi-story `shaft`
 * opening that cuts every intersecting floor/ceiling slab, and a native `genericModel`
 * elevator cab + full-height steel guide rails + counterweight element emitted in 2D & 3D.
 */

import type { Point } from "../../engine/geometry/vec";
import {
  DEFAULT_APPEARANCE,
  makeLine,
  type Entity,
  type SolidEntity,
} from "../../engine/scene/entity";
import { toLocal } from "../../engine/scene/solid";
import type { Element } from "../element/element";
import {
  FOUNDATION_KIND_PARAMETER,
  FOUNDATION_THICKNESS_PARAMETER,
} from "../element/foundation";
import { graphKey, type ElementId } from "../element/ids";
import { BIM_MATERIAL_IDS } from "../element/materials";
import type { ElementModel } from "../element/model";
import {
  DISTANCE_PARAMETER,
  HEIGHT_PARAMETER,
  SHAFT_PARAMETER,
  SILL_PARAMETER,
  WIDTH_PARAMETER,
} from "../element/opening";
import {
  DOOR_GLAZING_PARAMETER,
  DOOR_OPERATION_PARAMETER,
  FRAME_MATERIAL_PARAMETER,
} from "../element/openingBuildout";
import { LAYERS_PARAMETER } from "../element/wallType";

export const ELEVATOR_PRESETS = [
  "passengerAda",
  "hospitalStretcher",
  "freight",
  "residential",
] as const;

export type ElevatorPreset = (typeof ELEVATOR_PRESETS)[number];

export const ELEVATOR_KIND_PARAMETER = "elevatorKind";
export const ELEVATOR_KIND_CAB = "elevatorCab";
export const ELEVATOR_CORE_TAG_PARAMETER = "elevatorCoreTag";

export interface ElevatorPresetSpec {
  readonly shaftWidthMm: number;
  readonly shaftDepthMm: number;
  readonly doorWidthMm: number;
  readonly doorHeightMm: number;
  readonly cabHeightMm: number;
}

export const ELEVATOR_PRESET_SPECS: Readonly<Record<ElevatorPreset, ElevatorPresetSpec>> = {
  passengerAda: {
    shaftWidthMm: 2400,
    shaftDepthMm: 2100,
    doorWidthMm: 1050,
    doorHeightMm: 2100,
    cabHeightMm: 2400,
  },
  hospitalStretcher: {
    shaftWidthMm: 2800,
    shaftDepthMm: 2650,
    doorWidthMm: 1300,
    doorHeightMm: 2100,
    cabHeightMm: 2500,
  },
  freight: {
    shaftWidthMm: 3400,
    shaftDepthMm: 3500,
    doorWidthMm: 1800,
    doorHeightMm: 2400,
    cabHeightMm: 2700,
  },
  residential: {
    shaftWidthMm: 1650,
    shaftDepthMm: 1750,
    doorWidthMm: 900,
    doorHeightMm: 2100,
    cabHeightMm: 2300,
  },
};

export function isBimElevatorCab(element: Element): boolean {
  return (
    element.category === "genericModel" &&
    element.parameters[ELEVATOR_KIND_PARAMETER] === ELEVATOR_KIND_CAB
  );
}

export interface ElevatorCoreOptions {
  readonly preset?: ElevatorPreset;
  readonly center?: Point;
  readonly wallThicknessMm?: number;
  readonly pitDepthMm?: number;
  readonly ensureMultiStory?: boolean;
  readonly replaceCoreTag?: string;
}

export interface ElevatorCoreResult {
  readonly preset: ElevatorPreset;
  readonly coreTag: string;
  readonly storiesServed: number;
  readonly wallIds: readonly ElementId[];
  readonly doorIds: readonly ElementId[];
  readonly shaftId: ElementId;
  readonly pitSlabId: ElementId;
  readonly cabId: ElementId;
}

const EMIT_LAYER = "0";

export function generateElevatorCore(
  model: ElementModel,
  opts?: ElevatorCoreOptions,
): ElevatorCoreResult {
  const preset: ElevatorPreset = opts?.preset ?? "passengerAda";
  const spec = ELEVATOR_PRESET_SPECS[preset];
  const wallT = Math.max(150, opts?.wallThicknessMm ?? 200);
  const pitDepth = Math.max(600, opts?.pitDepthMm ?? 1400);
  const coreTag = opts?.replaceCoreTag ?? `elev-${Date.now().toString(36)}`;

  if (opts?.replaceCoreTag) {
    for (const el of model.elements().slice()) {
      if (el.parameters[ELEVATOR_CORE_TAG_PARAMETER] === opts.replaceCoreTag) {
        model.deleteElement(el.id);
      }
    }
  }

  let levels = model
    .levels()
    .filter((l) => l.story !== false)
    .sort((a, b) => a.elevation - b.elevation);
  const wallLevelIds = new Set<string>();
  for (const el of model.elements()) {
    if (el.category === "wall" && !el.parameters[ELEVATOR_CORE_TAG_PARAMETER]) {
      wallLevelIds.add(el.level);
    }
  }
  const wallBearingLevels = levels.filter((l) => wallLevelIds.has(l.id));
  if (wallBearingLevels.length >= 2) {
    levels = wallBearingLevels;
  }
  if (levels.length === 0) {
    const lv1Id = model.mint();
    model.addLevel({ id: lv1Id, name: "Level 1", elevation: 0, story: true, generatesPlan: true });
    levels = model.levels().slice();
  }
  if (levels.length < 2 && opts?.ensureMultiStory !== false) {
    const lv2Id = model.mint();
    model.addLevel({
      id: lv2Id,
      name: "Level 2",
      elevation: levels[0]!.elevation + 3400,
      story: true,
      generatesPlan: true,
    });
    levels = model
      .levels()
      .filter((l) => l.story !== false)
      .sort((a, b) => a.elevation - b.elevation);
  }

  const center = opts?.center ?? { x: 4000, y: 4000 };
  const hw = spec.shaftWidthMm / 2 + wallT / 2;
  const hd = spec.shaftDepthMm / 2 + wallT / 2;
  const sw: Point = { x: center.x - hw, y: center.y - hd };
  const se: Point = { x: center.x + hw, y: center.y - hd };
  const ne: Point = { x: center.x + hw, y: center.y + hd };
  const nw: Point = { x: center.x - hw, y: center.y + hd };

  // Ensure 2-hr concrete shaft wall type
  let shaftWallTypeId = model
    .types()
    .find((t) => t.category === "wall" && t.name === "Elevator Shaft 2-Hr Concrete")?.id;
  if (!shaftWallTypeId) {
    shaftWallTypeId = model.mint();
    model.addType({
      id: shaftWallTypeId,
      category: "wall",
      name: "Elevator Shaft 2-Hr Concrete",
      parameters: [
        { name: LAYERS_PARAMETER, kind: "text", binding: "type" },
        { name: "thickness", kind: "length", binding: "type" },
        { name: "fireRatingHours", kind: "number", binding: "type" },
      ],
      values: {
        [LAYERS_PARAMETER]: JSON.stringify([
          { material: BIM_MATERIAL_IDS.concrete, thickness: wallT, function: "structure", priority: 1 },
        ]),
        thickness: wallT,
        fireRatingHours: 2,
      },
    });
  }

  // Ensure stainless sliding hoistway door type
  const doorTypeName = `Elevator Hoistway Door ${spec.doorWidthMm}x${spec.doorHeightMm}`;
  let doorTypeId = model.types().find((t) => t.category === "door" && t.name === doorTypeName)?.id;
  if (!doorTypeId) {
    doorTypeId = model.mint();
    model.addType({
      id: doorTypeId,
      category: "door",
      name: doorTypeName,
      parameters: [
        { name: WIDTH_PARAMETER, kind: "length", binding: "type" },
        { name: HEIGHT_PARAMETER, kind: "length", binding: "type" },
      ],
      values: {
        [WIDTH_PARAMETER]: spec.doorWidthMm,
        [HEIGHT_PARAMETER]: spec.doorHeightMm,
        [SILL_PARAMETER]: 0,
        [DOOR_OPERATION_PARAMETER]: "sliding",
        [DOOR_GLAZING_PARAMETER]: "flush",
        [FRAME_MATERIAL_PARAMETER]: BIM_MATERIAL_IDS.steel,
        material: BIM_MATERIAL_IDS.steel,
        fireRatingHours: 1.5,
      },
    });
  }

  // Ensure pit slab foundation type
  let pitTypeId = model.types().find((t) => t.category === "foundation" && t.name === "Elevator Pit Slab")?.id;
  if (!pitTypeId) {
    pitTypeId = model.mint();
    model.addType({
      id: pitTypeId,
      category: "foundation",
      name: "Elevator Pit Slab",
      parameters: [],
      values: {
        [FOUNDATION_KIND_PARAMETER]: "slab",
        [FOUNDATION_THICKNESS_PARAMETER]: 350,
        material: BIM_MATERIAL_IDS.concrete,
      },
    });
  }

  const lowestLevel = levels[0]!;
  const topLevel = levels[levels.length - 1]!;
  const outerPad = wallT / 2 + 150;
  const pitSlabId = model.mint();
  model.addElement({
    id: pitSlabId,
    category: "foundation",
    typeId: pitTypeId,
    host: { kind: "level", id: lowestLevel.id },
    level: lowestLevel.id,
    location: {
      kind: "boundary",
      points: [
        { x: sw.x - outerPad, y: sw.y - outerPad },
        { x: se.x + outerPad, y: se.y - outerPad },
        { x: ne.x + outerPad, y: ne.y + outerPad },
        { x: nw.x - outerPad, y: nw.y + outerPad },
      ],
    },
    parameters: {
      [FOUNDATION_KIND_PARAMETER]: "slab",
      [FOUNDATION_THICKNESS_PARAMETER]: 350,
      baseOffset: -pitDepth,
      [ELEVATOR_CORE_TAG_PARAMETER]: coreTag,
    },
  });

  const wallIds: ElementId[] = [];
  const doorIds: ElementId[] = [];
  let baseFrontWallId: ElementId | null = null;

  levels.forEach((lv, idx) => {
    const nextLv = levels[idx + 1];
    const storyH = nextLv ? Math.max(2600, nextLv.elevation - lv.elevation) : 3600;
    const baseOff = idx === 0 ? -pitDepth : 0;
    const wallH = storyH + (idx === 0 ? pitDepth : 0);

    const edges: readonly [Point, Point, boolean][] = [
      [sw, se, true], // south (front landing side)
      [se, ne, false],
      [ne, nw, false],
      [nw, sw, false],
    ];

    for (const [start, end, isFront] of edges) {
      const wid = model.mint();
      model.addElement({
        id: wid,
        category: "wall",
        typeId: shaftWallTypeId,
        host: { kind: "level", id: lv.id },
        level: lv.id,
        location: { kind: "line", start: { ...start }, end: { ...end } },
        parameters: {
          height: wallH,
          ...(baseOff !== 0 ? { baseOffset: baseOff } : {}),
          fireRatingHours: 2,
          [ELEVATOR_CORE_TAG_PARAMETER]: coreTag,
        },
      });
      wallIds.push(wid);

      if (isFront) {
        if (idx === 0) baseFrontWallId = wid;
        const wallLen = Math.hypot(end.x - start.x, end.y - start.y);
        const did = model.mint();
        model.addElement({
          id: did,
          category: "door",
          typeId: doorTypeId,
          host: { kind: "element", id: wid },
          level: lv.id,
          parameters: {
            [DISTANCE_PARAMETER]: wallLen / 2,
            [WIDTH_PARAMETER]: spec.doorWidthMm,
            [HEIGHT_PARAMETER]: spec.doorHeightMm,
            [SILL_PARAMETER]: idx === 0 ? pitDepth : 0,
            [DOOR_OPERATION_PARAMETER]: "sliding",
            [DOOR_GLAZING_PARAMETER]: "flush",
            [FRAME_MATERIAL_PARAMETER]: BIM_MATERIAL_IDS.steel,
            mark: `EL-${idx + 1}`,
            [ELEVATOR_CORE_TAG_PARAMETER]: coreTag,
          },
        });
        doorIds.push(did);
      }
    }
  });

  // Multi-story vertical shaft opening cutting every intersecting floor/ceiling slab
  let shaftTypeId = model.types().find((t) => t.category === "opening" && t.name === "Elevator Shaft Cut")?.id;
  if (!shaftTypeId) {
    shaftTypeId = model.mint();
    model.addType({
      id: shaftTypeId,
      category: "opening",
      name: "Elevator Shaft Cut",
      parameters: [],
      values: { [SHAFT_PARAMETER]: true },
    });
  }

  const totalSpanMm = Math.max(4000, topLevel.elevation - lowestLevel.elevation + 3800 + pitDepth);
  const shaftId = model.mint();
  model.addElement({
    id: shaftId,
    category: "opening",
    typeId: shaftTypeId,
    host: baseFrontWallId
      ? { kind: "element", id: baseFrontWallId }
      : { kind: "level", id: lowestLevel.id },
    level: lowestLevel.id,
    location: {
      kind: "boundary",
      points: [
        { x: center.x - spec.shaftWidthMm / 2, y: center.y - spec.shaftDepthMm / 2 },
        { x: center.x + spec.shaftWidthMm / 2, y: center.y - spec.shaftDepthMm / 2 },
        { x: center.x + spec.shaftWidthMm / 2, y: center.y + spec.shaftDepthMm / 2 },
        { x: center.x - spec.shaftWidthMm / 2, y: center.y + spec.shaftDepthMm / 2 },
      ],
    },
    parameters: {
      [SHAFT_PARAMETER]: true,
      [DISTANCE_PARAMETER]: hw,
      [WIDTH_PARAMETER]: spec.shaftWidthMm,
      [HEIGHT_PARAMETER]: totalSpanMm,
      [SILL_PARAMETER]: -pitDepth,
      [ELEVATOR_CORE_TAG_PARAMETER]: coreTag,
    },
  });

  // Native genericModel elevator cab + rails + counterweight element
  let cabTypeId = model.types().find((t) => t.category === "genericModel" && t.name === "Elevator Cab & Rails")?.id;
  if (!cabTypeId) {
    cabTypeId = model.mint();
    model.addType({
      id: cabTypeId,
      category: "genericModel",
      name: "Elevator Cab & Rails",
      parameters: [],
      values: { [ELEVATOR_KIND_PARAMETER]: ELEVATOR_KIND_CAB },
    });
  }

  const totalRiseMm = Math.max(3400, topLevel.elevation - lowestLevel.elevation);
  const cabId = model.mint();
  model.addElement({
    id: cabId,
    category: "genericModel",
    typeId: cabTypeId,
    host: { kind: "level", id: lowestLevel.id },
    level: lowestLevel.id,
    location: { kind: "line", start: { ...center }, end: { x: center.x + 1, y: center.y } },
    parameters: {
      [ELEVATOR_KIND_PARAMETER]: ELEVATOR_KIND_CAB,
      preset,
      shaftWidthMm: spec.shaftWidthMm,
      shaftDepthMm: spec.shaftDepthMm,
      cabWidthMm: Math.max(1000, spec.shaftWidthMm - 320),
      cabDepthMm: Math.max(1000, spec.shaftDepthMm - 380),
      cabHeightMm: spec.cabHeightMm,
      totalRiseMm,
      pitDepthMm: pitDepth,
      [ELEVATOR_CORE_TAG_PARAMETER]: coreTag,
    },
  });

  return {
    preset,
    coreTag,
    storiesServed: levels.length,
    wallIds,
    doorIds,
    shaftId,
    pitSlabId,
    cabId,
  };
}

/**
 * Emit 2D architectural hoistway diagonal X + cab outline and 3D cab, full-height
 * steel guide rails, and rear counterweight block for a BIM elevator element.
 */
export function emitBimElevatorCab(model: ElementModel, element: Element): Entity[] {
  const loc = element.location;
  if (!loc || loc.kind !== "line") return [];
  const cx = loc.start.x;
  const cy = loc.start.y;
  const levelZ = model.level(element.level)?.elevation ?? 0;
  const key = graphKey("element", element.id);

  const shaftW = Math.max(1200, Number(element.parameters.shaftWidthMm ?? 2400));
  const shaftD = Math.max(1200, Number(element.parameters.shaftDepthMm ?? 2100));
  const cabW = Math.max(900, Number(element.parameters.cabWidthMm ?? shaftW - 320));
  const cabD = Math.max(900, Number(element.parameters.cabDepthMm ?? shaftD - 380));
  const cabH = Math.max(2000, Number(element.parameters.cabHeightMm ?? 2400));
  const totalRise = Math.max(3000, Number(element.parameters.totalRiseMm ?? 3400));
  const pitDepth = Math.max(500, Number(element.parameters.pitDepthMm ?? 1400));

  const out: Entity[] = [];
  const addLine = (suffix: string, a: Point, b: Point) => {
    out.push({
      ...makeLine(`${element.id}:${suffix}`, a, b, EMIT_LAYER),
      generatedBy: key,
      ...(levelZ !== 0 ? { elevation: levelZ } : {}),
    });
  };

  // 2D standard architectural hoistway X and cab footprint
  const hsW = shaftW / 2;
  const hsD = shaftD / 2;
  addLine("x1", { x: cx - hsW, y: cy - hsD }, { x: cx + hsW, y: cy + hsD });
  addLine("x2", { x: cx + hsW, y: cy - hsD }, { x: cx - hsW, y: cy + hsD });

  const hcW = cabW / 2;
  const hcD = cabD / 2;
  const c0: Point = { x: cx - hcW, y: cy - hcD };
  const c1: Point = { x: cx + hcW, y: cy - hcD };
  const c2: Point = { x: cx + hcW, y: cy + hcD };
  const c3: Point = { x: cx - hcW, y: cy + hcD };
  addLine("c0", c0, c1);
  addLine("c1", c1, c2);
  addLine("c2", c2, c3);
  addLine("c3", c3, c0);

  const boxSolid = (
    suffix: string,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    zBase: number,
    height: number,
    material: string,
  ) => {
    const pts: Point[] = [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
    const origin = pts[0]!;
    const solid: SolidEntity = {
      id: `${element.id}:${suffix}`,
      type: "solid",
      layerId: EMIT_LAYER,
      ...DEFAULT_APPEARANCE,
      material,
      at: { x: origin.x, y: origin.y },
      rotation: 0,
      primitive: { kind: "extrusion", profileId: key, loop: toLocal(origin, 0, pts), height },
      generatedBy: key,
    };
    out.push(zBase !== 0 ? { ...solid, elevation: zBase } : solid);
  };

  // 3D Cab floor, 3 cab walls (open front), ceiling canopy
  const tCab = 60;
  boxSolid("cabFloor", cx - hcW, cy - hcD, cx + hcW, cy + hcD, levelZ - 120, 120, BIM_MATERIAL_IDS.steel);
  boxSolid("cabBack", cx - hcW, cy + hcD - tCab, cx + hcW, cy + hcD, levelZ, cabH, BIM_MATERIAL_IDS.wood);
  boxSolid("cabLeft", cx - hcW, cy - hcD, cx - hcW + tCab, cy + hcD, levelZ, cabH, BIM_MATERIAL_IDS.wood);
  boxSolid("cabRight", cx + hcW - tCab, cy - hcD, cx + hcW, cy + hcD, levelZ, cabH, BIM_MATERIAL_IDS.wood);
  boxSolid("cabRoof", cx - hcW, cy - hcD, cx + hcW, cy + hcD, levelZ + cabH, 100, BIM_MATERIAL_IDS.steel);

  // Full-height left & right steel T-guide rails
  const railZ = levelZ - pitDepth;
  const railH = pitDepth + totalRise + cabH + 600;
  boxSolid("railL", cx - hsW + 30, cy - 45, cx - hsW + 110, cy + 45, railZ, railH, BIM_MATERIAL_IDS.steel);
  boxSolid("railR", cx + hsW - 110, cy - 45, cx + hsW - 30, cy + 45, railZ, railH, BIM_MATERIAL_IDS.steel);

  // Rear counterweight block
  boxSolid(
    "counterweight",
    cx - cabW * 0.32,
    cy + hcD + 40,
    cx + cabW * 0.32,
    cy + hsD - 30,
    levelZ + totalRise * 0.45,
    1800,
    BIM_MATERIAL_IDS.steel,
  );

  return out;
}
