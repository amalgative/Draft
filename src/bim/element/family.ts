/**
 * Parametric Architectural Family / Component Library (Track 1 Phase 2).
 *
 * Uses the existing `genericModel` category (preserving Category stability) with
 * structured type/instance parameters for discipline, family ID, dimensions,
 * elevation offset, and rotation. Emits both crisp 2D plan symbols and 3D solids
 * tagged `generatedBy: element:<id>`.
 */

import { t } from "../../i18n/t";
import type { Point } from "../../engine/geometry/vec";
import {
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  makeLine,
  type Entity,
  type SolidEntity,
} from "../../engine/scene/entity";
import type { Element } from "./element";
import { graphKey, type LevelId } from "./ids";
import type { ElementModel } from "./model";
import {
  emitCustomFamilyEntities,
  scaleCustomFamilyToVariant,
  type CustomFamilyDef,
} from "./customFamily";

export const FAMILY_DISCIPLINES = [
  "plumbing",
  "casework",
  "furniture",
  "lighting",
  "equipment",
] as const;
export type FamilyDiscipline = (typeof FAMILY_DISCIPLINES)[number];

export const FAMILY_ID_PARAMETER = "familyId";
export const FAMILY_TYPE_ID_PARAMETER = "familyTypeId";
export const FAMILY_DISCIPLINE_PARAMETER = "discipline";
export const FAMILY_ROTATION_PARAMETER = "rotationDeg";
export const FAMILY_ELEVATION_OFFSET_PARAMETER = "elevationOffset";

export interface BimFamilyDefinition {
  readonly id: string;
  readonly name: string;
  readonly discipline: FamilyDiscipline;
  readonly widthMm: number;
  readonly depthMm: number;
  readonly heightMm: number;
  readonly elevationOffsetMm: number;
  readonly shape: "rect" | "circle" | "toilet" | "basin" | "bed" | "sofa" | "shower";
  readonly specCode?: string;
}

export const BIM_FAMILY_CATALOG: readonly BimFamilyDefinition[] = [
  // Plumbing (4)
  {
    id: "wc-floor",
    name: "Water Closet",
    discipline: "plumbing",
    widthMm: 400,
    depthMm: 680,
    heightMm: 780,
    elevationOffsetMm: 0,
    shape: "toilet",
    specCode: "22 40 00",
  },
  {
    id: "lavatory-wall",
    name: "Lavatory Basin",
    discipline: "plumbing",
    widthMm: 600,
    depthMm: 480,
    heightMm: 850,
    elevationOffsetMm: 0,
    shape: "basin",
    specCode: "22 40 00",
  },
  {
    id: "shower-alcove",
    name: "Shower Stall",
    discipline: "plumbing",
    widthMm: 1000,
    depthMm: 1000,
    heightMm: 2100,
    elevationOffsetMm: 0,
    shape: "shower",
    specCode: "22 40 00",
  },
  {
    id: "kitchen-sink",
    name: "Kitchen Sink",
    discipline: "plumbing",
    widthMm: 840,
    depthMm: 560,
    heightMm: 900,
    elevationOffsetMm: 0,
    shape: "basin",
    specCode: "22 40 00",
  },
  // Casework (3)
  {
    id: "base-cabinet-900",
    name: "Base Cabinet 900",
    discipline: "casework",
    widthMm: 900,
    depthMm: 600,
    heightMm: 900,
    elevationOffsetMm: 0,
    shape: "rect",
    specCode: "12 32 00",
  },
  {
    id: "tall-pantry-600",
    name: "Tall Pantry 600",
    discipline: "casework",
    widthMm: 600,
    depthMm: 600,
    heightMm: 2100,
    elevationOffsetMm: 0,
    shape: "rect",
    specCode: "12 32 00",
  },
  {
    id: "upper-cabinet-900",
    name: "Upper Cabinet 900",
    discipline: "casework",
    widthMm: 900,
    depthMm: 350,
    heightMm: 750,
    elevationOffsetMm: 1400,
    shape: "rect",
    specCode: "12 32 00",
  },
  // Furniture (4)
  {
    id: "desk-rect-1600",
    name: "Work Desk 1600",
    discipline: "furniture",
    widthMm: 1600,
    depthMm: 800,
    heightMm: 750,
    elevationOffsetMm: 0,
    shape: "rect",
    specCode: "12 51 00",
  },
  {
    id: "dining-table-1800",
    name: "Dining Table 1800",
    discipline: "furniture",
    widthMm: 1800,
    depthMm: 950,
    heightMm: 750,
    elevationOffsetMm: 0,
    shape: "rect",
    specCode: "12 50 00",
  },
  {
    id: "sofa-3seat",
    name: "Three-Seat Sofa",
    discipline: "furniture",
    widthMm: 2200,
    depthMm: 900,
    heightMm: 820,
    elevationOffsetMm: 0,
    shape: "sofa",
    specCode: "12 50 00",
  },
  {
    id: "bed-queen",
    name: "Queen Bed",
    discipline: "furniture",
    widthMm: 1520,
    depthMm: 2030,
    heightMm: 600,
    elevationOffsetMm: 0,
    shape: "bed",
    specCode: "12 50 00",
  },
  // Lighting (3)
  {
    id: "recessed-downlight",
    name: "Recessed Downlight",
    discipline: "lighting",
    widthMm: 200,
    depthMm: 200,
    heightMm: 120,
    elevationOffsetMm: 2600,
    shape: "circle",
    specCode: "26 51 00",
  },
  {
    id: "linear-pendant-1200",
    name: "Linear Pendant 1200",
    discipline: "lighting",
    widthMm: 1200,
    depthMm: 100,
    heightMm: 90,
    elevationOffsetMm: 2200,
    shape: "rect",
    specCode: "26 51 00",
  },
  {
    id: "wall-sconce",
    name: "Wall Sconce",
    discipline: "lighting",
    widthMm: 160,
    depthMm: 160,
    heightMm: 280,
    elevationOffsetMm: 1800,
    shape: "circle",
    specCode: "26 51 00",
  },
  // Equipment (2)
  {
    id: "fridge-900",
    name: "Refrigerator 900",
    discipline: "equipment",
    widthMm: 900,
    depthMm: 750,
    heightMm: 1800,
    elevationOffsetMm: 0,
    shape: "rect",
    specCode: "11 31 00",
  },
  {
    id: "range-oven-760",
    name: "Range Oven 760",
    discipline: "equipment",
    widthMm: 760,
    depthMm: 680,
    heightMm: 900,
    elevationOffsetMm: 0,
    shape: "rect",
    specCode: "11 31 00",
  },
];

const FAMILY_BY_ID = new Map(BIM_FAMILY_CATALOG.map((f) => [f.id, f]));

export function findFamily(familyId: string): BimFamilyDefinition | undefined {
  return FAMILY_BY_ID.get(familyId);
}

export function familiesByDiscipline(discipline?: FamilyDiscipline | "all"): BimFamilyDefinition[] {
  if (!discipline || discipline === "all") return [...BIM_FAMILY_CATALOG];
  return BIM_FAMILY_CATALOG.filter((f) => f.discipline === discipline);
}

/** Resolve a custom `.amfam` family on `model` first, falling back to the built-in catalog. */
export function findFamilyForModel(
  model: ElementModel,
  familyId: string,
): BimFamilyDefinition | CustomFamilyDef | undefined {
  return model.customFamily(familyId) ?? findFamily(familyId);
}

/** Return built-in plus model-authored custom families filtered by optional discipline. */
export function allFamiliesForModel(
  model: ElementModel,
  discipline?: FamilyDiscipline | "all",
): (BimFamilyDefinition | CustomFamilyDef)[] {
  const builtIn = familiesByDiscipline(discipline);
  const custom = model
    .customFamilies()
    .filter((f) => !discipline || discipline === "all" || f.discipline === discipline);
  return [...custom, ...builtIn];
}

function readNum(raw: unknown, fallback: number): number {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : fallback;
}

function normalizeDeg(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

/** Place a parametric family component on the active (or specified) level. */
export function placeFamilyComponent(
  model: ElementModel,
  familyId: string,
  at: Point,
  options?: {
    levelId?: LevelId;
    rotationDeg?: number;
    widthMm?: number;
    depthMm?: number;
    heightMm?: number;
    elevationOffsetMm?: number;
    mark?: string;
    familyTypeId?: string;
  },
): { element: Element } | { refused: string } {
  const fam = findFamilyForModel(model, familyId);
  if (!fam) return { refused: t("bim.families.refuseUnknown", { id: familyId }) };
  const variant =
    options?.familyTypeId && "types" in fam
      ? fam.types?.find((tv) => tv.id === options.familyTypeId)
      : undefined;
  const levelId = options?.levelId ?? model.activeLevel()?.id;
  if (!levelId || !model.level(levelId)) {
    return { refused: t("bim.families.refuseNoLevel") };
  }

  let type = model.types().find(
    (typ) => typ.category === "genericModel" && typ.values[FAMILY_ID_PARAMETER] === fam.id,
  );
  if (!type) {
    const typeId = model.mint();
    type = {
      id: typeId,
      category: "genericModel",
      name: fam.name,
      parameters: [
        { name: "width", kind: "length", binding: "type" },
        { name: "depth", kind: "length", binding: "type" },
        { name: "height", kind: "length", binding: "type" },
      ],
      values: {
        [FAMILY_ID_PARAMETER]: fam.id,
        [FAMILY_DISCIPLINE_PARAMETER]: fam.discipline,
        width: fam.widthMm,
        depth: fam.depthMm,
        height: fam.heightMm,
        [FAMILY_ELEVATION_OFFSET_PARAMETER]: fam.elevationOffsetMm,
      },
    };
    model.addType(type);
  }

  const element: Element = {
    id: model.mint(),
    category: "genericModel",
    typeId: type.id,
    host: { kind: "level", id: levelId },
    level: levelId,
    location: { kind: "line", start: { x: at.x, y: at.y }, end: { x: at.x, y: at.y } },
    parameters: {
      [FAMILY_ID_PARAMETER]: fam.id,
      ...(variant ? { [FAMILY_TYPE_ID_PARAMETER]: variant.id } : {}),
      [FAMILY_DISCIPLINE_PARAMETER]: fam.discipline,
      [FAMILY_ROTATION_PARAMETER]: normalizeDeg(options?.rotationDeg ?? 0),
      ...(options?.widthMm !== undefined
        ? { width: options.widthMm }
        : variant
          ? { width: variant.widthMm }
          : {}),
      ...(options?.depthMm !== undefined
        ? { depth: options.depthMm }
        : variant
          ? { depth: variant.depthMm }
          : {}),
      ...(options?.heightMm !== undefined
        ? { height: options.heightMm }
        : variant
          ? { height: variant.heightMm }
          : {}),
      ...(options?.elevationOffsetMm !== undefined
        ? { [FAMILY_ELEVATION_OFFSET_PARAMETER]: options.elevationOffsetMm }
        : variant?.elevationOffsetMm !== undefined
          ? { [FAMILY_ELEVATION_OFFSET_PARAMETER]: variant.elevationOffsetMm }
          : {}),
      ...(options?.mark ? { mark: options.mark } : {}),
    },
  };

  const refusal = model.addElement(element);
  if (refusal) return { refused: refusal };
  return { element };
}

/** Rotate a placed component in place by `deltaDeg` (default 90°). */
export function rotateComponent(element: Element, deltaDeg = 90): number {
  const cur = readNum(element.parameters[FAMILY_ROTATION_PARAMETER], 0);
  const next = normalizeDeg(cur + deltaDeg);
  element.parameters = { ...element.parameters, [FAMILY_ROTATION_PARAMETER]: next };
  return next;
}

const EMIT_LAYER = "0";

function xf(at: Point, rad: number, lx: number, ly: number): Point {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: at.x + lx * c - ly * s, y: at.y + lx * s + ly * c };
}

function addRect(
  out: Entity[],
  idPrefix: string,
  key: string,
  at: Point,
  rad: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): void {
  const p0 = xf(at, rad, x0, y0);
  const p1 = xf(at, rad, x1, y0);
  const p2 = xf(at, rad, x1, y1);
  const p3 = xf(at, rad, x0, y1);
  out.push({ ...makeLine(`${idPrefix}:0`, p0, p1, EMIT_LAYER), generatedBy: key } as Entity);
  out.push({ ...makeLine(`${idPrefix}:1`, p1, p2, EMIT_LAYER), generatedBy: key } as Entity);
  out.push({ ...makeLine(`${idPrefix}:2`, p2, p3, EMIT_LAYER), generatedBy: key } as Entity);
  out.push({ ...makeLine(`${idPrefix}:3`, p3, p0, EMIT_LAYER), generatedBy: key } as Entity);
}

/** Emit 2D plan symbol + 3D solid entities for a `genericModel` family instance. */
export function emitFamilyEntities(
  model: ElementModel,
  element: Element,
): { entities: Entity[]; refusal: string | null } {
  const loc = element.location;
  if (!loc || loc.kind !== "line") {
    return { entities: [], refusal: null };
  }
  const typ = model.type(element.typeId);
  const famId = String(element.parameters[FAMILY_ID_PARAMETER] ?? typ?.values[FAMILY_ID_PARAMETER] ?? "");
  const customFam = model.customFamily(famId);
  const fam = customFam ?? findFamily(famId);

  const width = Math.max(20, readNum(element.parameters["width"] ?? typ?.values["width"], fam?.widthMm ?? 600));
  const depth = Math.max(20, readNum(element.parameters["depth"] ?? typ?.values["depth"], fam?.depthMm ?? 600));
  const height = Math.max(20, readNum(element.parameters["height"] ?? typ?.values["height"], fam?.heightMm ?? 750));
  const elevOffset = readNum(
    element.parameters[FAMILY_ELEVATION_OFFSET_PARAMETER] ?? typ?.values[FAMILY_ELEVATION_OFFSET_PARAMETER],
    fam?.elevationOffsetMm ?? 0,
  );
  const rotDeg = readNum(element.parameters[FAMILY_ROTATION_PARAMETER], 0);
  const rad = (rotDeg * Math.PI) / 180;
  const levelZ = model.level(element.level)?.elevation ?? 0;
  const z0 = levelZ + elevOffset;

  const at = loc.start;
  const key = graphKey("element", element.id);
  if (customFam) {
    const typeVariantId =
      typeof element.parameters[FAMILY_TYPE_ID_PARAMETER] === "string"
        ? (element.parameters[FAMILY_TYPE_ID_PARAMETER] as string)
        : undefined;
    const variant = typeVariantId
      ? customFam.types?.find((tv) => tv.id === typeVariantId)
      : undefined;
    const effectiveFam = variant ? scaleCustomFamilyToVariant(customFam, variant) : customFam;
    return {
      entities: emitCustomFamilyEntities(effectiveFam, element.id, key, at, rad, z0, width, depth, height),
      refusal: null,
    };
  }
  const hw = width / 2;
  const hd = depth / 2;
  const shape = fam && "shape" in fam ? fam.shape : "rect";
  const entities: Entity[] = [];

  if (shape === "circle") {
    const r = Math.min(hw, hd);
    entities.push({ ...makeCircle(`${element.id}:c`, at, r, EMIT_LAYER), generatedBy: key } as Entity);
    entities.push({
      ...makeLine(`${element.id}:x1`, xf(at, rad, -r, 0), xf(at, rad, r, 0), EMIT_LAYER),
      generatedBy: key,
    } as Entity);
    entities.push({
      ...makeLine(`${element.id}:x2`, xf(at, rad, 0, -r), xf(at, rad, 0, r), EMIT_LAYER),
      generatedBy: key,
    } as Entity);
  } else if (shape === "toilet") {
    // Rear cistern + oval-like front bowl arc
    addRect(entities, `${element.id}:tank`, key, at, rad, -hw, hd - depth * 0.28, hw, hd);
    const bowlCenter = xf(at, rad, 0, -hd * 0.15);
    entities.push({
      ...makeCircle(`${element.id}:bowl`, bowlCenter, Math.min(hw * 0.85, hd * 0.65), EMIT_LAYER),
      generatedBy: key,
    } as Entity);
  } else if (shape === "basin") {
    addRect(entities, `${element.id}:outer`, key, at, rad, -hw, -hd, hw, hd);
    const r = Math.min(width, depth) * 0.26;
    entities.push({
      ...makeCircle(`${element.id}:drain`, xf(at, rad, 0, 0), r * 0.35, EMIT_LAYER),
      generatedBy: key,
    } as Entity);
    addRect(entities, `${element.id}:inner`, key, at, rad, -hw * 0.76, -hd * 0.66, hw * 0.76, hd * 0.66);
  } else if (shape === "shower") {
    addRect(entities, `${element.id}:tray`, key, at, rad, -hw, -hd, hw, hd);
    entities.push({
      ...makeLine(`${element.id}:d1`, xf(at, rad, -hw, -hd), xf(at, rad, hw, hd), EMIT_LAYER),
      generatedBy: key,
    } as Entity);
    entities.push({
      ...makeLine(`${element.id}:d2`, xf(at, rad, hw, -hd), xf(at, rad, -hw, hd), EMIT_LAYER),
      generatedBy: key,
    } as Entity);
    entities.push({
      ...makeCircle(`${element.id}:drain`, at, Math.min(width, depth) * 0.06, EMIT_LAYER),
      generatedBy: key,
    } as Entity);
  } else if (shape === "sofa") {
    addRect(entities, `${element.id}:base`, key, at, rad, -hw, -hd, hw, hd);
    // Backrest + armrests
    addRect(entities, `${element.id}:back`, key, at, rad, -hw, hd - depth * 0.22, hw, hd);
    addRect(entities, `${element.id}:armL`, key, at, rad, -hw, -hd, -hw + width * 0.1, hd);
    addRect(entities, `${element.id}:armR`, key, at, rad, hw - width * 0.1, -hd, hw, hd);
  } else if (shape === "bed") {
    addRect(entities, `${element.id}:frame`, key, at, rad, -hw, -hd, hw, hd);
    // Two pillows at head (+y) + turned-down blanket line
    addRect(entities, `${element.id}:p1`, key, at, rad, -hw * 0.88, hd - depth * 0.22, -hw * 0.06, hd - depth * 0.04);
    addRect(entities, `${element.id}:p2`, key, at, rad, hw * 0.06, hd - depth * 0.22, hw * 0.88, hd - depth * 0.04);
    entities.push({
      ...makeLine(`${element.id}:fold`, xf(at, rad, -hw, hd * 0.35), xf(at, rad, hw, hd * 0.35), EMIT_LAYER),
      generatedBy: key,
    } as Entity);
  } else {
    addRect(entities, `${element.id}:r`, key, at, rad, -hw, -hd, hw, hd);
    if (fam?.discipline === "lighting") {
      entities.push({
        ...makeArc(
          `${element.id}:la`,
          { center: at, radius: Math.min(hw, hd), startAngle: rad, endAngle: rad + Math.PI },
          EMIT_LAYER,
        ),
        generatedBy: key,
      } as Entity);
    } else {
      entities.push({
        ...makeLine(`${element.id}:d1`, xf(at, rad, -hw, -hd), xf(at, rad, hw, hd), EMIT_LAYER),
        generatedBy: key,
      } as Entity);
    }
  }

  const solid: SolidEntity = {
    id: `${element.id}:S0`,
    type: "solid",
    layerId: EMIT_LAYER,
    ...DEFAULT_APPEARANCE,
    at,
    rotation: rad,
    elevation: z0,
    primitive:
      shape === "circle"
        ? { kind: "cylinder", radius: Math.min(hw, hd), height }
        : { kind: "box", length: width, width: depth, height },
    generatedBy: key,
  };
  entities.push(solid as Entity);

  return { entities, refusal: null };
}

export interface ComponentScheduleRow {
  readonly familyId: string;
  readonly name: string;
  readonly discipline: FamilyDiscipline;
  readonly count: number;
  readonly widthMm: number;
  readonly depthMm: number;
  readonly heightMm: number;
  readonly levelIds: readonly LevelId[];
}

/** Aggregate placed `genericModel` family components for scheduling and BOM summaries. */
export function collectComponentSchedule(model: ElementModel): ComponentScheduleRow[] {
  const buckets = new Map<
    string,
    {
      familyId: string;
      name: string;
      discipline: FamilyDiscipline;
      count: number;
      widthMm: number;
      depthMm: number;
      heightMm: number;
      levels: Set<LevelId>;
    }
  >();

  for (const el of model.elementsOfCategory("genericModel")) {
    const typ = model.type(el.typeId);
    const familyId = String(el.parameters[FAMILY_ID_PARAMETER] ?? typ?.values[FAMILY_ID_PARAMETER] ?? el.typeId);
    const fam = findFamilyForModel(model, familyId);
    const widthMm = readNum(el.parameters["width"] ?? typ?.values["width"], fam?.widthMm ?? 0);
    const depthMm = readNum(el.parameters["depth"] ?? typ?.values["depth"], fam?.depthMm ?? 0);
    const heightMm = readNum(el.parameters["height"] ?? typ?.values["height"], fam?.heightMm ?? 0);
    const disciplineRaw = String(el.parameters[FAMILY_DISCIPLINE_PARAMETER] ?? typ?.values[FAMILY_DISCIPLINE_PARAMETER] ?? fam?.discipline ?? "equipment");
    const discipline = (FAMILY_DISCIPLINES as readonly string[]).includes(disciplineRaw)
      ? (disciplineRaw as FamilyDiscipline)
      : "equipment";
    const key = `${familyId}:${Math.round(widthMm)}x${Math.round(depthMm)}x${Math.round(heightMm)}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.count += 1;
      existing.levels.add(el.level);
    } else {
      buckets.set(key, {
        familyId,
        name: fam?.name ?? typ?.name ?? familyId,
        discipline,
        count: 1,
        widthMm: Math.round(widthMm),
        depthMm: Math.round(depthMm),
        heightMm: Math.round(heightMm),
        levels: new Set([el.level]),
      });
    }
  }

  return [...buckets.values()]
    .sort((a, b) => a.discipline.localeCompare(b.discipline) || a.name.localeCompare(b.name))
    .map((b) => ({
      familyId: b.familyId,
      name: b.name,
      discipline: b.discipline,
      count: b.count,
      widthMm: b.widthMm,
      depthMm: b.depthMm,
      heightMm: b.heightMm,
      levelIds: [...b.levels].sort(),
    }));
}
