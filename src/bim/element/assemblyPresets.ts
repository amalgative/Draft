/**
 * Starter architectural & structural assembly presets for the BIM workspace.
 * Each preset registers a reusable `ElementType` with realistic compound layers / section
 * parameters and inserts a sample placed instance on the active level (or host wall/grid).
 */

import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import type { Category } from "./category";
import { hostedBy, type Element } from "./element";
import type { ElementType } from "./elementType";
import type { ElementModel } from "./model";
import { LAYERS_PARAMETER, type WallLayer } from "./wallType";
import { MATERIAL_PARAMETER, SECTION_DEPTH_PARAMETER, SECTION_WIDTH_PARAMETER } from "./column";
import {
  FOUNDATION_DEPTH_PARAMETER,
  FOUNDATION_KIND_PARAMETER,
  FOUNDATION_THICKNESS_PARAMETER,
  FOUNDATION_WIDTH_PARAMETER,
} from "./foundation";
import { HEIGHT_PARAMETER, SILL_PARAMETER, WIDTH_PARAMETER } from "./opening";
import { BIM_MATERIAL_IDS } from "./materials";

export type AssemblyPresetId =
  | "ext-insulated-masonry"
  | "fire-2hr-partition"
  | "int-timber-partition"
  | "entry-storefront-door"
  | "casement-window"
  | "steel-w10-column"
  | "concrete-pad-footing"
  | "curved-masonry-wall"
  | "l-shape-timber-stair";

export interface AssemblyPreset {
  readonly id: AssemblyPresetId;
  readonly category: Category;
  readonly nameKey: StringKey;
  readonly layers?: readonly WallLayer[];
  readonly fireRatingHours?: number;
  readonly values: Record<string, string | number | boolean>;
}

export const ARCHITECTURAL_ASSEMBLY_PRESETS: readonly AssemblyPreset[] = [
  {
    id: "ext-insulated-masonry",
    category: "wall",
    nameKey: "bim.presets.extMasonry",
    fireRatingHours: 2,
    layers: [
      { material: BIM_MATERIAL_IDS.wallMasonry, thickness: 100, function: "finish" },
      { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 50, function: "thermal" },
      { material: BIM_MATERIAL_IDS.concrete, thickness: 150, function: "structure" },
      { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 15, function: "substrate" },
      { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 35, function: "finish" },
    ],
    values: {
      [LAYERS_PARAMETER]: JSON.stringify([
        { material: BIM_MATERIAL_IDS.wallMasonry, thickness: 100, function: "finish" },
        { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 50, function: "thermal" },
        { material: BIM_MATERIAL_IDS.concrete, thickness: 150, function: "structure" },
        { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 15, function: "substrate" },
        { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 35, function: "finish" },
      ]),
      height: 3200,
    },
  },
  {
    id: "fire-2hr-partition",
    category: "wall",
    nameKey: "bim.presets.fire2hr",
    fireRatingHours: 2,
    layers: [
      { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 32, function: "finish" },
      { material: BIM_MATERIAL_IDS.steel, thickness: 116, function: "structure" },
      { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 32, function: "finish" },
    ],
    values: {
      [LAYERS_PARAMETER]: JSON.stringify([
        { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 32, function: "finish" },
        { material: BIM_MATERIAL_IDS.steel, thickness: 116, function: "structure" },
        { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 32, function: "finish" },
      ]),
      height: 3000,
    },
  },
  {
    id: "int-timber-partition",
    category: "wall",
    nameKey: "bim.presets.intTimber",
    fireRatingHours: 0.5,
    layers: [
      { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 16, function: "finish" },
      { material: BIM_MATERIAL_IDS.wood, thickness: 93, function: "structure" },
      { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 16, function: "finish" },
    ],
    values: {
      [LAYERS_PARAMETER]: JSON.stringify([
        { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 16, function: "finish" },
        { material: BIM_MATERIAL_IDS.wood, thickness: 93, function: "structure" },
        { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 16, function: "finish" },
      ]),
      height: 2800,
    },
  },
  {
    id: "entry-storefront-door",
    category: "door",
    nameKey: "bim.presets.storefrontDoor",
    values: {
      [WIDTH_PARAMETER]: 1000,
      [HEIGHT_PARAMETER]: 2200,
      [SILL_PARAMETER]: 0,
    },
  },
  {
    id: "casement-window",
    category: "window",
    nameKey: "bim.presets.casementWindow",
    values: {
      [WIDTH_PARAMETER]: 1200,
      [HEIGHT_PARAMETER]: 1500,
      [SILL_PARAMETER]: 900,
    },
  },
  {
    id: "steel-w10-column",
    category: "column",
    nameKey: "bim.presets.steelW10",
    values: {
      [SECTION_WIDTH_PARAMETER]: 254,
      [SECTION_DEPTH_PARAMETER]: 254,
      [MATERIAL_PARAMETER]: BIM_MATERIAL_IDS.steel,
    },
  },
  {
    id: "concrete-pad-footing",
    category: "foundation",
    nameKey: "bim.presets.padFooting",
    values: {
      [FOUNDATION_KIND_PARAMETER]: "pad",
      [FOUNDATION_WIDTH_PARAMETER]: 1600,
      [FOUNDATION_DEPTH_PARAMETER]: 1600,
      [FOUNDATION_THICKNESS_PARAMETER]: 500,
    },
  },
  {
    id: "curved-masonry-wall",
    category: "wall",
    nameKey: "bim.presets.curvedWall",
    layers: [
      { material: BIM_MATERIAL_IDS.wallMasonry, thickness: 100, function: "finish" },
      { material: BIM_MATERIAL_IDS.concrete, thickness: 150, function: "structure" },
      { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 25, function: "finish" },
    ],
    values: {
      [LAYERS_PARAMETER]: JSON.stringify([
        { material: BIM_MATERIAL_IDS.wallMasonry, thickness: 100, function: "finish" },
        { material: BIM_MATERIAL_IDS.concrete, thickness: 150, function: "structure" },
        { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 25, function: "finish" },
      ]),
      height: 3000,
    },
  },
  {
    id: "l-shape-timber-stair",
    category: "stair",
    nameKey: "bim.presets.lStair",
    values: {
      width: 1100,
      treadDepth: 260,
      stairShape: "lShape",
      turnDirection: "left",
      landingDepth: 1100,
    },
  },
];

export interface InsertAssemblyResult {
  readonly type: ElementType;
  readonly element: Element | null;
  readonly refusal: string | null;
}

/**
 * Ensure the preset's `ElementType` exists on `model` and insert a starter instance when a valid
 * host exists (level for walls/pad footings, first wall for doors/windows, grid pair for columns).
 */
export function insertAssemblyPreset(
  model: ElementModel,
  presetId: AssemblyPresetId,
  opts?: { origin?: { x: number; y: number } },
): InsertAssemblyResult {
  const preset = ARCHITECTURAL_ASSEMBLY_PRESETS.find((p) => p.id === presetId);
  if (!preset) {
    throw new Error("unknown-preset");
  }

  const label = t(preset.nameKey);
  let type = model.types().find((ty) => ty.category === preset.category && ty.name === label);
  if (!type) {
    type = {
      id: model.mint(),
      category: preset.category,
      name: label,
      parameters: [],
      values: { ...preset.values },
    };
    model.addType(type);
  }

  const level = model.activeLevel() ?? model.levels()[0];
  if (!level) {
    return { type, element: null, refusal: "no-level" };
  }

  const origin = opts?.origin ?? { x: 0, y: 0 };

  if (preset.id === "curved-masonry-wall") {
    const el: Element = {
      id: model.mint(),
      category: "wall",
      typeId: type.id,
      host: { kind: "level", id: level.id },
      level: level.id,
      location: {
        kind: "arc",
        center: { x: origin.x, y: origin.y },
        radius: 3600,
        startAngle: 0,
        endAngle: Math.PI * 0.5,
      },
      parameters: { height: Number(preset.values.height ?? 3000) },
    };
    const err = model.addElement(el);
    return { type, element: err ? null : el, refusal: err };
  }

  if (preset.id === "l-shape-timber-stair") {
    const el: Element = {
      id: model.mint(),
      category: "stair",
      typeId: type.id,
      host: { kind: "level", id: level.id },
      level: level.id,
      location: {
        kind: "line",
        start: { x: origin.x, y: origin.y },
        end: { x: origin.x + 2400, y: origin.y },
      },
      parameters: {
        stairShape: "lShape",
        turnDirection: "left",
        landingDepth: 1100,
        width: 1100,
        treadDepth: 260,
        rise: 3000,
      },
    };
    const err = model.addElement(el);
    return { type, element: err ? null : el, refusal: err };
  }

  if (preset.category === "wall") {
    const wallsOnLevel = model.elementsOfCategory("wall").filter((w) => w.level === level.id).length;
    const yOff = origin.y + wallsOnLevel * 1200;
    const el: Element = {
      id: model.mint(),
      category: "wall",
      typeId: type.id,
      host: { kind: "level", id: level.id },
      level: level.id,
      location: { kind: "line", start: { x: origin.x, y: yOff }, end: { x: origin.x + 4800, y: yOff } },
      parameters: { height: Number(preset.values.height ?? 3000) },
    };
    const err = model.addElement(el);
    return { type, element: err ? null : el, refusal: err };
  }

  if (preset.category === "door" || preset.category === "window") {
    const hostWall = model.elementsOfCategory("wall").find((w) => w.level === level.id) ?? model.elementsOfCategory("wall")[0];
    if (!hostWall) {
      return { type, element: null, refusal: "no-host-wall" };
    }
    const existing = hostedBy(model.elements(), hostWall.id).length;
    const el: Element = {
      id: model.mint(),
      category: preset.category,
      typeId: type.id,
      host: { kind: "element", id: hostWall.id },
      level: hostWall.level,
      parameters: {
        distance: 1500 + existing * 1400,
        [SILL_PARAMETER]: Number(preset.values[SILL_PARAMETER] ?? 0),
      },
    };
    const err = model.addElement(el);
    return { type, element: err ? null : el, refusal: err };
  }

  if (preset.category === "column") {
    const grids = model.grids();
    if (grids.length < 2) {
      return { type, element: null, refusal: "need-two-grids" };
    }
    const el: Element = {
      id: model.mint(),
      category: "column",
      typeId: type.id,
      host: { kind: "grid", id: grids[0]!.id },
      level: level.id,
      parameters: { gridA: grids[0]!.id, gridB: grids[1]!.id },
    };
    const err = model.addElement(el);
    return { type, element: err ? null : el, refusal: err };
  }

  if (preset.category === "foundation") {
    const el: Element = {
      id: model.mint(),
      category: "foundation",
      typeId: type.id,
      host: { kind: "level", id: level.id },
      level: level.id,
      location: { kind: "line", start: { x: origin.x, y: origin.y }, end: { x: origin.x, y: origin.y } },
      parameters: { ...preset.values },
    };
    const err = model.addElement(el);
    return { type, element: err ? null : el, refusal: err };
  }

  return { type, element: null, refusal: "unsupported-category" };
}
