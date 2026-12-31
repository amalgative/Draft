/**
 * Pure composite assembly thermal calculations and ElementType authoring helpers
 * for the visual Type & Composite Assembly Manager modal.
 */

import type { Category } from "./category";
import type { ElementType } from "./elementType";
import type { ElementModel } from "./model";
import type { ParameterKind, ParameterValue } from "./parameter";
import { BIM_MATERIAL_IDS } from "./materials";
import {
  DEFAULT_LAYER_PRIORITIES,
  LAYERS_PARAMETER,
  readLayers,
  totalThickness,
  type LayerFunction,
  type WallLayer,
} from "./wallType";

export interface AssemblyThermalMetrics {
  readonly totalThicknessMm: number;
  readonly coreThicknessMm: number;
  readonly rValue: number;
  readonly uValue: number;
  readonly stcRating: number;
}

/** Approximate thermal conductivity lambda (W / (m * K)) by material token or layer function. */
export function layerConductivityLambda(layer: Pick<WallLayer, "material" | "function">): number {
  const m = layer.material.toLowerCase();
  if (layer.function === "thermal" || /insul|mineral|foam|eps|xps|polyiso|wool/.test(m)) return 0.036;
  if (/wood|timber|oak|pine|ply|osb/.test(m)) return 0.13;
  if (/gypsum|drywall|gwb|plaster/.test(m)) return 0.25;
  if (/brick|masonry|terracotta/.test(m)) return 0.72;
  if (/concrete|cmu|stone/.test(m)) return 1.65;
  if (/glass|glaz/.test(m)) return 1.0;
  if (/steel|metal|alum|iron/.test(m)) return 45.0;
  if (layer.function === "membrane") return 0.2;
  if (layer.function === "substrate") return 0.18;
  return 0.45;
}

/** Approximate material density (kg/m3) for mass-law STC acoustic estimation. */
function layerDensityKgM3(layer: Pick<WallLayer, "material" | "function">): number {
  const m = layer.material.toLowerCase();
  if (layer.function === "thermal" || /insul|mineral|foam|wool/.test(m)) return 45;
  if (/concrete|cmu|stone/.test(m)) return 2300;
  if (/brick|masonry|terracotta/.test(m)) return 1850;
  if (/steel|metal|alum/.test(m)) return 7850;
  if (/glass|glaz/.test(m)) return 2500;
  if (/gypsum|drywall|gwb|plaster/.test(m)) return 850;
  if (/wood|timber|oak|pine|ply|osb/.test(m)) return 600;
  return 900;
}

/**
 * Compute total thickness, structural core thickness, ISO 6946 thermal R/U values
 * (including standard interior + exterior surface resistances Rsi=0.13, Rse=0.04 m2*K/W),
 * and approximate ASTM E413 STC acoustic rating.
 */
export function computeAssemblyThermalMetrics(layers: readonly WallLayer[]): AssemblyThermalMetrics {
  const totalThicknessMm = totalThickness(layers);
  let coreThicknessMm = 0;
  let rLayers = 0;
  let surfaceMassKgM2 = 0;
  let hasThermalCavity = false;
  let gypsumLayers = 0;
  for (const l of layers) {
    if (l.function === "structure") coreThicknessMm += l.thickness;
    if (l.function === "thermal" || /insul|wool/.test(l.material.toLowerCase())) {
      hasThermalCavity = true;
    }
    if (/gypsum|drywall|gwb|plaster/.test(l.material.toLowerCase())) {
      gypsumLayers += 1;
    }
    const lambda = Math.max(0.01, layerConductivityLambda(l));
    rLayers += (l.thickness / 1000) / lambda;
    surfaceMassKgM2 += (l.thickness / 1000) * layerDensityKgM3(l);
  }
  const rValue = Number((0.17 + rLayers).toFixed(2));
  const uValue = rValue > 0 ? Number((1 / rValue).toFixed(2)) : 0;
  const massStc = surfaceMassKgM2 > 1 ? 14.5 * Math.log10(surfaceMassKgM2) + 19 : 26;
  const cavityBonus = hasThermalCavity ? 7 : 0;
  const doubleLeafBonus = gypsumLayers >= 2 ? 4 : 0;
  const stcRating = Math.max(24, Math.min(68, Math.round(massStc + cavityBonus + doubleLeafBonus)));
  return { totalThicknessMm, coreThicknessMm, rValue, uValue, stcRating };
}

export function extractTypeLayers(type: ElementType): WallLayer[] {
  const raw = type.values[LAYERS_PARAMETER];
  if (raw !== undefined) {
    const parsed = readLayers(raw);
    if (parsed.layers.length > 0) return parsed.layers.map((l) => ({ ...l }));
  }
  const thick =
    typeof type.values.thickness === "number" && type.values.thickness > 0
      ? type.values.thickness
      : 200;
  const mat =
    typeof type.values.material === "string" && type.values.material
      ? type.values.material
      : type.category === "floor"
        ? BIM_MATERIAL_IDS.concrete
        : type.category === "roof"
          ? BIM_MATERIAL_IDS.roof
          : BIM_MATERIAL_IDS.wallGypsum;
  return [{ material: mat, thickness: thick, function: "structure", priority: 1 }];
}

export function duplicateElementType(
  model: ElementModel,
  sourceTypeId: string,
  newName: string,
): ElementType | null {
  const src = model.type(sourceTypeId);
  if (!src) return null;
  const created: ElementType = {
    id: model.mint(),
    category: src.category,
    name: newName.trim() || src.name,
    parameters: src.parameters.map((p) => ({ ...p })),
    values: { ...src.values },
  };
  model.addType(created);
  return created;
}

export interface SaveTypeAssemblyPatch {
  readonly name: string;
  readonly layers?: readonly WallLayer[];
  readonly fireRatingHours?: number;
  readonly width?: number;
  readonly height?: number;
  readonly sillHeight?: number;
  readonly sectionWidth?: number;
  readonly sectionDepth?: number;
  readonly depth?: number;
  readonly material?: string;
  readonly frameMaterial?: string;
  readonly doorOperation?: string;
  readonly doorLeafGlazing?: string;
  readonly windowOperation?: string;
  readonly muntinRows?: number;
  readonly muntinCols?: number;
  readonly transomHeightMm?: number;
  readonly sideliteWidthMm?: number;
  readonly ceilingStyle?: string;
  readonly stairConstruction?: string;
  readonly stairShape?: string;
  readonly foundationKind?: string;
  readonly pileCount?: number;
}

export function saveElementTypeAssembly(
  model: ElementModel,
  typeId: string,
  patch: SaveTypeAssemblyPatch,
): ElementType | null {
  const existing = model.type(typeId);
  if (!existing) return null;

  const nextValues: Record<string, ParameterValue> = { ...existing.values };
  const nextParams = existing.parameters.map((p) => ({ ...p }));
  const ensureParam = (name: string, kind: ParameterKind) => {
    if (!nextParams.some((p) => p.name === name)) {
      nextParams.push({ name, kind, binding: "type" });
    }
  };

  if (patch.layers && patch.layers.length > 0) {
    const clean: WallLayer[] = patch.layers.map((l) => ({
      material: l.material.trim() || BIM_MATERIAL_IDS.wallGypsum,
      thickness: Math.max(1, Number(l.thickness) || 10),
      function: l.function as LayerFunction,
      priority: l.priority ?? DEFAULT_LAYER_PRIORITIES[l.function],
      ...(l.specItemId ? { specItemId: l.specItemId } : {}),
    }));
    const metrics = computeAssemblyThermalMetrics(clean);
    nextValues[LAYERS_PARAMETER] = JSON.stringify(clean);
    nextValues.thickness = metrics.totalThicknessMm;
    nextValues.uValue = metrics.uValue;
    nextValues.rValue = metrics.rValue;
    nextValues.stcRating = metrics.stcRating;
    ensureParam(LAYERS_PARAMETER, "text");
    ensureParam("thickness", "length");
  }

  if (typeof patch.fireRatingHours === "number" && Number.isFinite(patch.fireRatingHours)) {
    nextValues.fireRatingHours = Math.max(0, patch.fireRatingHours);
    ensureParam("fireRatingHours", "number");
  }
  if (typeof patch.width === "number" && patch.width > 0) {
    nextValues.width = patch.width;
    ensureParam("width", "length");
  }
  if (typeof patch.height === "number" && patch.height > 0) {
    nextValues.height = patch.height;
    ensureParam("height", "length");
  }
  if (typeof patch.sillHeight === "number" && patch.sillHeight >= 0) {
    nextValues.sillHeight = patch.sillHeight;
    ensureParam("sillHeight", "length");
  }
  if (typeof patch.sectionWidth === "number" && patch.sectionWidth > 0) {
    nextValues.sectionWidth = patch.sectionWidth;
    ensureParam("sectionWidth", "length");
  }
  if (typeof patch.sectionDepth === "number" && patch.sectionDepth > 0) {
    nextValues.sectionDepth = patch.sectionDepth;
    ensureParam("sectionDepth", "length");
  }
  if (typeof patch.depth === "number" && patch.depth > 0) {
    nextValues.depth = patch.depth;
    ensureParam("depth", "length");
  }
  if (typeof patch.material === "string" && patch.material.trim()) {
    nextValues.material = patch.material.trim();
    ensureParam("material", "material");
  }
  if (typeof patch.frameMaterial === "string" && patch.frameMaterial.trim()) {
    nextValues.frameMaterial = patch.frameMaterial.trim();
  }
  if (typeof patch.doorOperation === "string" && patch.doorOperation) {
    nextValues.doorOperation = patch.doorOperation;
  }
  if (typeof patch.doorLeafGlazing === "string" && patch.doorLeafGlazing) {
    nextValues.doorLeafGlazing = patch.doorLeafGlazing;
  }
  if (typeof patch.windowOperation === "string" && patch.windowOperation) {
    nextValues.windowOperation = patch.windowOperation;
  }
  if (typeof patch.muntinRows === "number" && Number.isFinite(patch.muntinRows)) {
    nextValues.muntinRows = Math.max(1, Math.min(6, Math.round(patch.muntinRows)));
  }
  if (typeof patch.muntinCols === "number" && Number.isFinite(patch.muntinCols)) {
    nextValues.muntinCols = Math.max(1, Math.min(6, Math.round(patch.muntinCols)));
  }
  if (typeof patch.transomHeightMm === "number" && Number.isFinite(patch.transomHeightMm)) {
    nextValues.transomHeightMm = Math.max(0, Math.round(patch.transomHeightMm));
  }
  if (typeof patch.sideliteWidthMm === "number" && Number.isFinite(patch.sideliteWidthMm)) {
    nextValues.sideliteWidthMm = Math.max(0, Math.round(patch.sideliteWidthMm));
  }
  if (typeof patch.ceilingStyle === "string" && patch.ceilingStyle) {
    nextValues.ceilingStyle = patch.ceilingStyle;
  }
  if (typeof patch.stairConstruction === "string" && patch.stairConstruction) {
    nextValues.stairConstruction = patch.stairConstruction;
  }
  if (typeof patch.stairShape === "string" && patch.stairShape) {
    nextValues.stairShape = patch.stairShape;
  }
  if (typeof patch.foundationKind === "string" && patch.foundationKind) {
    nextValues.foundationKind = patch.foundationKind;
  }
  if (typeof patch.pileCount === "number" && (patch.pileCount === 2 || patch.pileCount === 4)) {
    nextValues.pileCount = patch.pileCount;
  }

  const updated: ElementType = {
    ...existing,
    name: patch.name.trim() || existing.name,
    parameters: nextParams,
    values: nextValues,
  };
  model.addType(updated);
  return updated;
}

export function createStarterTypeForCategory(
  model: ElementModel,
  category: Category,
  name: string,
): ElementType {
  const id = model.mint();
  const base: ElementType =
    category === "wall" || category === "floor" || category === "roof" || category === "ceiling"
      ? {
          id,
          category,
          name,
          parameters: [
            { name: LAYERS_PARAMETER, kind: "text", binding: "type" },
            { name: "thickness", kind: "length", binding: "type" },
          ],
          values: {
            thickness: category === "ceiling" ? 100 : 200,
            [LAYERS_PARAMETER]: JSON.stringify([
              {
                material:
                  category === "floor"
                    ? BIM_MATERIAL_IDS.concrete
                    : category === "roof"
                      ? BIM_MATERIAL_IDS.roof
                      : BIM_MATERIAL_IDS.wallGypsum,
                thickness: category === "ceiling" ? 100 : 200,
                function: "structure",
                priority: 1,
              },
            ]),
          },
        }
      : category === "door" || category === "window"
        ? {
            id,
            category,
            name,
            parameters: [
              { name: "width", kind: "length", binding: "type" },
              { name: "height", kind: "length", binding: "type" },
              { name: "sillHeight", kind: "length", binding: "type" },
            ],
            values:
              category === "window"
                ? { width: 1200, height: 1200, sillHeight: 900 }
                : { width: 900, height: 2100, sillHeight: 0 },
          }
        : category === "column"
          ? {
              id,
              category,
              name,
              parameters: [
                { name: "sectionWidth", kind: "length", binding: "type" },
                { name: "sectionDepth", kind: "length", binding: "type" },
              ],
              values: { sectionWidth: 300, sectionDepth: 300, profile: "rectangle" },
            }
          : {
              id,
              category,
              name,
              parameters: [
                { name: "width", kind: "length", binding: "type" },
                { name: "depth", kind: "length", binding: "type" },
              ],
              values: { width: 250, depth: 450, profile: "rectangle" },
            };
  model.addType(base);
  return base;
}
