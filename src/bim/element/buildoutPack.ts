/**
 * Reusable Custom Build-Out Packs (`.ambuildout` JSON bundles).
 *
 * Allows architects to package, apply, export, and import complete firm or regional
 * build-outs across exterior walls, interior partitions, ceilings, roofs, foundations,
 * stairs, doors, and windows in one click.
 */

import type { Category } from "./category";
import { CEILING_STYLE_PARAMETER } from "./ceiling";
import type { ElementType } from "./elementType";
import {
  FOUNDATION_DEPTH_PARAMETER,
  FOUNDATION_KIND_PARAMETER,
  FOUNDATION_THICKNESS_PARAMETER,
  FOUNDATION_WIDTH_PARAMETER,
  PILE_COUNT_PARAMETER,
} from "./foundation";
import { BIM_MATERIAL_IDS } from "./materials";
import type { ElementModel } from "./model";
import { HEIGHT_PARAMETER, SILL_PARAMETER, WIDTH_PARAMETER } from "./opening";
import {
  DOOR_GLAZING_PARAMETER,
  DOOR_OPERATION_PARAMETER,
  FRAME_MATERIAL_PARAMETER,
  MUNTIN_COLS_PARAMETER,
  MUNTIN_ROWS_PARAMETER,
  SIDELITE_WIDTH_PARAMETER,
  TRANSOM_HEIGHT_PARAMETER,
  WINDOW_OPERATION_PARAMETER,
} from "./openingBuildout";
import type { ParameterValue } from "./parameter";
import { STAIR_CONSTRUCTION_PARAMETER, STAIR_SHAPE_PARAMETER } from "./stair";
import { LAYERS_PARAMETER, type WallLayer } from "./wallType";
import { computeAssemblyThermalMetrics } from "./assemblyEditor";

export interface BuildoutPackTypeSpec {
  readonly category: Category;
  readonly name: string;
  readonly role?: "exteriorWall" | "interiorWall" | "entryDoor" | "interiorDoor" | "exteriorWindow";
  readonly layers?: readonly WallLayer[];
  readonly values: Record<string, ParameterValue>;
}

export interface BuildoutPackV1 {
  readonly schema: "amalgative-buildout-pack/v1";
  readonly id: string;
  readonly name: string;
  readonly types: readonly BuildoutPackTypeSpec[];
}

export const BUILTIN_BUILDOUT_PACKS: readonly BuildoutPackV1[] = [
  {
    schema: "amalgative-buildout-pack/v1",
    id: "mass-timber-passive",
    name: "Passive House Mass Timber",
    types: [
      {
        category: "wall",
        name: "Passive CLT Exterior Wall",
        role: "exteriorWall",
        layers: [
          { material: BIM_MATERIAL_IDS.wood, thickness: 28, function: "finish", priority: 5 },
          { material: "insulation", thickness: 180, function: "thermal", priority: 3 },
          { material: BIM_MATERIAL_IDS.wood, thickness: 140, function: "structure", priority: 1 },
          { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 16, function: "finish", priority: 5 },
        ],
        values: { height: 3200, fireRatingHours: 1.5, buildoutRole: "exteriorWall" },
      },
      {
        category: "wall",
        name: "Acoustic Timber Partition",
        role: "interiorWall",
        layers: [
          { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 16, function: "finish", priority: 5 },
          { material: "insulation", thickness: 90, function: "thermal", priority: 3 },
          { material: BIM_MATERIAL_IDS.wood, thickness: 90, function: "structure", priority: 1 },
          { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 16, function: "finish", priority: 5 },
        ],
        values: { height: 3000, fireRatingHours: 1, buildoutRole: "interiorWall" },
      },
      {
        category: "window",
        name: "Triple Casement Wood 2x2",
        role: "exteriorWindow",
        values: {
          [WIDTH_PARAMETER]: 1500,
          [HEIGHT_PARAMETER]: 1600,
          [SILL_PARAMETER]: 850,
          [WINDOW_OPERATION_PARAMETER]: "casement",
          [MUNTIN_ROWS_PARAMETER]: 2,
          [MUNTIN_COLS_PARAMETER]: 2,
          [FRAME_MATERIAL_PARAMETER]: BIM_MATERIAL_IDS.wood,
          buildoutRole: "exteriorWindow",
        },
      },
      {
        category: "door",
        name: "Half-Glass Timber Entry",
        role: "entryDoor",
        values: {
          [WIDTH_PARAMETER]: 1000,
          [HEIGHT_PARAMETER]: 2200,
          [SILL_PARAMETER]: 0,
          [DOOR_OPERATION_PARAMETER]: "singleSwing",
          [DOOR_GLAZING_PARAMETER]: "halfGlass",
          [FRAME_MATERIAL_PARAMETER]: BIM_MATERIAL_IDS.wood,
          material: BIM_MATERIAL_IDS.wood,
          buildoutRole: "entryDoor",
        },
      },
      {
        category: "stair",
        name: "Open Steel Mono-Stringer",
        values: {
          [STAIR_CONSTRUCTION_PARAMETER]: "openSteelMonoStringer",
          [STAIR_SHAPE_PARAMETER]: "lShape",
          width: 1200,
        },
      },
      {
        category: "ceiling",
        name: "Coffered Acoustic Timber Ceiling",
        layers: [
          { material: BIM_MATERIAL_IDS.wood, thickness: 40, function: "finish", priority: 5 },
          { material: "insulation", thickness: 50, function: "thermal", priority: 3 },
        ],
        values: { [CEILING_STYLE_PARAMETER]: "coffered" },
      },
    ],
  },
  {
    schema: "amalgative-buildout-pack/v1",
    id: "commercial-steel-core",
    name: "Commercial Steel & Storefront",
    types: [
      {
        category: "wall",
        name: "Insulated Metal & CMU Backup",
        role: "exteriorWall",
        layers: [
          { material: BIM_MATERIAL_IDS.steel, thickness: 40, function: "finish", priority: 5 },
          { material: "insulation", thickness: 100, function: "thermal", priority: 3 },
          { material: BIM_MATERIAL_IDS.concrete, thickness: 190, function: "structure", priority: 1 },
          { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 16, function: "finish", priority: 5 },
        ],
        values: { height: 3600, fireRatingHours: 2, buildoutRole: "exteriorWall" },
      },
      {
        category: "wall",
        name: "2-Hr Steel Stud Partition",
        role: "interiorWall",
        layers: [
          { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 32, function: "finish", priority: 5 },
          { material: BIM_MATERIAL_IDS.steel, thickness: 92, function: "structure", priority: 1 },
          { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 32, function: "finish", priority: 5 },
        ],
        values: { height: 3400, fireRatingHours: 2, buildoutRole: "interiorWall" },
      },
      {
        category: "window",
        name: "Commercial Transom Ribbon",
        role: "exteriorWindow",
        values: {
          [WIDTH_PARAMETER]: 2100,
          [HEIGHT_PARAMETER]: 1800,
          [SILL_PARAMETER]: 800,
          [WINDOW_OPERATION_PARAMETER]: "fixed",
          [MUNTIN_ROWS_PARAMETER]: 1,
          [MUNTIN_COLS_PARAMETER]: 3,
          [TRANSOM_HEIGHT_PARAMETER]: 450,
          [FRAME_MATERIAL_PARAMETER]: BIM_MATERIAL_IDS.steel,
          buildoutRole: "exteriorWindow",
        },
      },
      {
        category: "door",
        name: "Double Vision-Lite Corridor",
        role: "entryDoor",
        values: {
          [WIDTH_PARAMETER]: 1800,
          [HEIGHT_PARAMETER]: 2200,
          [SILL_PARAMETER]: 0,
          [DOOR_OPERATION_PARAMETER]: "doubleSwing",
          [DOOR_GLAZING_PARAMETER]: "visionLite",
          [FRAME_MATERIAL_PARAMETER]: BIM_MATERIAL_IDS.steel,
          material: BIM_MATERIAL_IDS.steel,
          fireRatingHours: 1.5,
          buildoutRole: "entryDoor",
        },
      },
      {
        category: "stair",
        name: "Monolithic Concrete Core Stair",
        values: {
          [STAIR_CONSTRUCTION_PARAMETER]: "monolithicConcrete",
          [STAIR_SHAPE_PARAMETER]: "uShape",
          width: 1350,
        },
      },
      {
        category: "ceiling",
        name: "Architectural Tray Ceiling",
        layers: [
          { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 16, function: "finish", priority: 5 },
          { material: BIM_MATERIAL_IDS.steel, thickness: 40, function: "substrate", priority: 2 },
        ],
        values: { [CEILING_STYLE_PARAMETER]: "tray" },
      },
    ],
  },
  {
    schema: "amalgative-buildout-pack/v1",
    id: "traditional-colonial-masonry",
    name: "Traditional Brick & Colonial Millwork",
    types: [
      {
        category: "wall",
        name: "Brick Cavity Wall 350mm",
        role: "exteriorWall",
        layers: [
          { material: BIM_MATERIAL_IDS.wallMasonry, thickness: 100, function: "finish", priority: 5 },
          { material: "insulation", thickness: 75, function: "thermal", priority: 3 },
          { material: BIM_MATERIAL_IDS.concrete, thickness: 150, function: "structure", priority: 1 },
          { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 25, function: "finish", priority: 5 },
        ],
        values: { height: 3200, fireRatingHours: 2, buildoutRole: "exteriorWall" },
      },
      {
        category: "wall",
        name: "Plaster Wood Stud Partition",
        role: "interiorWall",
        layers: [
          { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 19, function: "finish", priority: 5 },
          { material: BIM_MATERIAL_IDS.wood, thickness: 90, function: "structure", priority: 1 },
          { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 19, function: "finish", priority: 5 },
        ],
        values: { height: 3000, fireRatingHours: 0.5, buildoutRole: "interiorWall" },
      },
      {
        category: "window",
        name: "Colonial Double-Hung 3x2 + Sidelites",
        role: "exteriorWindow",
        values: {
          [WIDTH_PARAMETER]: 1900,
          [HEIGHT_PARAMETER]: 1650,
          [SILL_PARAMETER]: 850,
          [WINDOW_OPERATION_PARAMETER]: "doubleHung",
          [MUNTIN_ROWS_PARAMETER]: 2,
          [MUNTIN_COLS_PARAMETER]: 3,
          [SIDELITE_WIDTH_PARAMETER]: 320,
          [FRAME_MATERIAL_PARAMETER]: BIM_MATERIAL_IDS.wood,
          buildoutRole: "exteriorWindow",
        },
      },
      {
        category: "door",
        name: "Double French Storefront Entry",
        role: "entryDoor",
        values: {
          [WIDTH_PARAMETER]: 1700,
          [HEIGHT_PARAMETER]: 2200,
          [SILL_PARAMETER]: 0,
          [DOOR_OPERATION_PARAMETER]: "doubleSwing",
          [DOOR_GLAZING_PARAMETER]: "fullStorefront",
          [FRAME_MATERIAL_PARAMETER]: BIM_MATERIAL_IDS.wood,
          material: BIM_MATERIAL_IDS.wood,
          buildoutRole: "entryDoor",
        },
      },
      {
        category: "foundation",
        name: "Reinforced 4-Pile Cap",
        values: {
          [FOUNDATION_KIND_PARAMETER]: "pileCap",
          [FOUNDATION_WIDTH_PARAMETER]: 1800,
          [FOUNDATION_DEPTH_PARAMETER]: 1800,
          [FOUNDATION_THICKNESS_PARAMETER]: 650,
          [PILE_COUNT_PARAMETER]: 4,
          material: BIM_MATERIAL_IDS.concrete,
        },
      },
    ],
  },
];

export function exportBuildoutPackJson(model: ElementModel, packName = "Custom Build-Out Pack"): string {
  const types: BuildoutPackTypeSpec[] = model.types().map((ty) => ({
    category: ty.category,
    name: ty.name,
    values: { ...ty.values },
  }));
  const pack: BuildoutPackV1 = {
    schema: "amalgative-buildout-pack/v1",
    id: `pack-${Date.now().toString(36)}`,
    name: packName,
    types,
  };
  return JSON.stringify(pack, null, 2);
}

export function parseBuildoutPackJson(raw: string): BuildoutPackV1 | null {
  try {
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== "object" ||
      parsed.schema !== "amalgative-buildout-pack/v1" ||
      !Array.isArray(parsed.types)
    ) {
      return null;
    }
    return parsed as BuildoutPackV1;
  } catch {
    return null;
  }
}

export function applyBuildoutPackToModel(
  model: ElementModel,
  pack: BuildoutPackV1,
): { added: number; updated: number } {
  let added = 0;
  let updated = 0;
  for (const spec of pack.types) {
    const values: Record<string, ParameterValue> = { ...spec.values };
    if (spec.layers && spec.layers.length > 0) {
      const m = computeAssemblyThermalMetrics(spec.layers);
      values[LAYERS_PARAMETER] = JSON.stringify(spec.layers);
      values.thickness = m.totalThicknessMm;
      values.rValue = m.rValue;
      values.uValue = m.uValue;
      values.stcRating = m.stcRating;
    }
    if (spec.role) {
      values.buildoutRole = spec.role;
    }

    const existing = model
      .types()
      .find((t) => t.category === spec.category && t.name === spec.name);
    if (existing) {
      const next: ElementType = {
        ...existing,
        values: { ...existing.values, ...values },
      };
      model.addType(next);
      updated += 1;
    } else {
      model.addType({
        id: model.mint(),
        category: spec.category,
        name: spec.name,
        parameters: [],
        values,
      });
      added += 1;
    }
  }
  return { added, updated };
}
