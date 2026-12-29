/**
 * Pure multi-storey authoring utilities and New BIM Project Setup generator:
 * - `applyBimProjectSetup`: seeds Levels, orthogonal numbered/lettered Grids, Shared
 *   Coordinates, starter multi-layer architectural/structural types, and Plan/Elevation/Section views.
 * - `copyElementsToLevels`: duplicates selected walls, hosted doors/windows/openings
 *   (remapping host IDs onto cloned walls), floors, ceilings, columns, beams, and components
 *   onto one or more target levels in a single batch.
 * - `setViewUnderlayLevel` / `setViewCropBox`: quick underlay ghost level & crop-region controls.
 */

import type { Element } from "./element";
import type { ElementModel } from "./model";
import { DEFAULT_SHARED_COORDINATES } from "./coordinates";
import { ARCHITECTURAL_ASSEMBLY_PRESETS } from "./assemblyPresets";
import { BIM_MATERIAL_IDS } from "./materials";
import { LAYERS_PARAMETER } from "./wallType";
import { HEIGHT_PARAMETER, SILL_PARAMETER, WIDTH_PARAMETER } from "./opening";
import { makeView, type View } from "../views/view";

export type BimStarterKit = "architectural" | "structural" | "minimal";

export interface BimProjectSetupSpec {
  readonly stories: number;
  readonly floorToFloorMm: number;
  readonly basementEnabled: boolean;
  readonly gridXCount: number;
  readonly gridYCount: number;
  readonly gridSpacingMm: number;
  readonly pocheStyle: "solid" | "hatch";
  readonly latitudeDeg: number;
  readonly trueNorthDeg: number;
  readonly starterKit: BimStarterKit;
  /** Seed Imperial-named and nominally sized starter floor/roof/door/window types. */
  readonly imperial?: boolean;
}

export const DEFAULT_BIM_PROJECT_SETUP: BimProjectSetupSpec = {
  stories: 2,
  floorToFloorMm: 3200,
  basementEnabled: false,
  gridXCount: 4,
  gridYCount: 3,
  gridSpacingMm: 5000,
  pocheStyle: "solid",
  latitudeDeg: 37.77,
  trueNorthDeg: 0,
  starterKit: "architectural",
};

export interface BimProjectSetupResult {
  readonly levelIds: readonly string[];
  readonly gridIds: readonly string[];
  readonly viewIds: readonly string[];
  readonly typeIds: readonly string[];
}

export function applyBimProjectSetup(
  model: ElementModel,
  spec: BimProjectSetupSpec,
): BimProjectSetupResult {
  const stories = Math.max(1, Math.min(20, Math.round(spec.stories)));
  const f2f = Math.max(2200, Math.min(8000, Math.round(spec.floorToFloorMm)));
  const gx = Math.max(0, Math.min(12, Math.round(spec.gridXCount)));
  const gy = Math.max(0, Math.min(12, Math.round(spec.gridYCount)));
  const spacing = Math.max(1500, Math.min(20000, Math.round(spec.gridSpacingMm)));

  // 1. Seed Levels (avoid renaming starter "Level 0" -> "Level 1" when another "Level 1" exists)
  const levelIds: string[] = [];
  if (model.elements().length === 0) {
    const existingLvls = model.levels();
    if (
      existingLvls.length === 2 &&
      existingLvls[0]!.name === "Level 0" &&
      Math.abs(existingLvls[0]!.elevation) < 1 &&
      existingLvls[1]!.name === "Level 1" &&
      Math.abs(existingLvls[1]!.elevation - 3000) < 1
    ) {
      model.addLevel({ ...existingLvls[0]!, name: "Level 1", elevation: 0 });
      if (stories >= 2) {
        model.addLevel({ ...existingLvls[1]!, name: "Level 2", elevation: f2f });
      } else {
        model.addLevel({ ...existingLvls[1]!, name: "Roof", elevation: f2f });
      }
    }
  }
  const ensureLevel = (name: string, elevation: number): string => {
    const byElev = model.levels().find((l) => Math.abs(l.elevation - elevation) < 1);
    if (byElev) {
      // Only rename if no other level already owns `name`
      const nameClash = model.levels().some((l) => l.id !== byElev.id && l.name === name);
      model.addLevel({ ...byElev, name: nameClash ? byElev.name : name, elevation });
      levelIds.push(byElev.id);
      return byElev.id;
    }
    const byName = model.levels().find((l) => l.name === name);
    if (byName) {
      model.addLevel({ ...byName, name, elevation });
      levelIds.push(byName.id);
      return byName.id;
    }
    const id = model.mint();
    model.addLevel({ id, name, elevation, story: true, generatesPlan: true });
    levelIds.push(id);
    return id;
  };

  if (spec.basementEnabled) {
    ensureLevel("B1", -f2f);
  }
  const firstLevelId = ensureLevel("Level 1", 0);
  for (let s = 2; s <= stories; s++) {
    ensureLevel(`Level ${s}`, (s - 1) * f2f);
  }
  ensureLevel("Roof", stories * f2f);

  // 2. Seed orthogonal Grids
  const gridIds: string[] = [];
  const totalW = Math.max(spacing, (Math.max(1, gx) - 1) * spacing);
  const totalD = Math.max(spacing, (Math.max(1, gy) - 1) * spacing);
  const margin = Math.round(spacing * 0.35);

  for (let i = 0; i < gx; i++) {
    const name = String(i + 1);
    if (model.grids().some((g) => g.name === name)) continue;
    const x = i * spacing;
    const id = model.mint();
    model.addGrid({
      id,
      name,
      sequence: "number",
      start: { x, y: -margin },
      end: { x, y: totalD + margin },
      bubbleStart: false,
      bubbleEnd: true,
      bottomLevelId: null,
      topLevelId: null,
    });
    gridIds.push(id);
  }
  for (let j = 0; j < gy; j++) {
    const name = String.fromCharCode(65 + j);
    if (model.grids().some((g) => g.name === name)) continue;
    const y = j * spacing;
    const id = model.mint();
    model.addGrid({
      id,
      name,
      sequence: "letter",
      start: { x: -margin, y },
      end: { x: totalW + margin, y },
      bubbleStart: true,
      bubbleEnd: false,
      bottomLevelId: null,
      topLevelId: null,
    });
    gridIds.push(id);
  }

  // 3. Shared Coordinates (True North + Latitude metadata)
  const prevCoords = model.project.sharedCoordinates ?? DEFAULT_SHARED_COORDINATES;
  model.project.sharedCoordinates = {
    ...prevCoords,
    trueNorthDeg: spec.trueNorthDeg,
    crsName: prevCoords.crsName || `LAT:${spec.latitudeDeg.toFixed(2)}`,
  };
  model.project.cutPocheDefault = spec.pocheStyle;

  // 4. Starter Types
  const typeIds: string[] = [];
  const ensureNamedType = (
    category: Element["category"],
    name: string,
    values: Record<string, string | number | boolean>,
  ) => {
    const existing = model.types().find((ty) => ty.category === category && ty.name === name);
    if (existing) {
      typeIds.push(existing.id);
      return;
    }
    const id = model.mint();
    model.addType({
      id,
      category,
      name,
      parameters: Object.keys(values).map((k) => ({
        name: k,
        kind:
          typeof values[k] === "number"
            ? ("length" as const)
            : typeof values[k] === "boolean"
              ? ("yesNo" as const)
              : ("text" as const),
        binding: "type" as const,
      })),
      values,
    });
    typeIds.push(id);
  };

  if (spec.starterKit !== "minimal") {
    for (const preset of ARCHITECTURAL_ASSEMBLY_PRESETS) {
      if (
        spec.starterKit === "structural" &&
        preset.category !== "wall" &&
        preset.category !== "column" &&
        preset.category !== "foundation"
      ) {
        continue;
      }
      if (preset.category === "stair") continue;
      ensureNamedType(preset.category, preset.id, {
        ...preset.values,
        ...(typeof preset.fireRatingHours === "number"
          ? { fireRatingHours: preset.fireRatingHours }
          : {}),
      });
    }
    if (spec.imperial) {
      ensureNamedType("floor", "Concrete Slab 8in", {
        thickness: 203,
        [LAYERS_PARAMETER]: JSON.stringify([
          { material: BIM_MATERIAL_IDS.concrete, thickness: 203, function: "structure", priority: 1 },
        ]),
      });
      ensureNamedType("roof", "Insulated Roof 9.5in", {
        thickness: 241,
        [LAYERS_PARAMETER]: JSON.stringify([
          { material: BIM_MATERIAL_IDS.roof, thickness: 38, function: "finish", priority: 5 },
          { material: "insulation", thickness: 83, function: "thermal", priority: 3 },
          { material: BIM_MATERIAL_IDS.wood, thickness: 120, function: "structure", priority: 1 },
        ]),
      });
      ensureNamedType("door", "Interior Flush 3'-0\" × 7'-0\"", {
        [WIDTH_PARAMETER]: 914,
        [HEIGHT_PARAMETER]: 2134,
        [SILL_PARAMETER]: 0,
      });
      ensureNamedType("window", "Double Glazed 5'-0\" × 4'-6\"", {
        [WIDTH_PARAMETER]: 1524,
        [HEIGHT_PARAMETER]: 1372,
        [SILL_PARAMETER]: 914,
      });
    } else {
      ensureNamedType("floor", "Concrete Slab 200mm", {
        thickness: 200,
        [LAYERS_PARAMETER]: JSON.stringify([
          { material: BIM_MATERIAL_IDS.concrete, thickness: 200, function: "structure", priority: 1 },
        ]),
      });
      ensureNamedType("roof", "Insulated Roof 240mm", {
        thickness: 240,
        [LAYERS_PARAMETER]: JSON.stringify([
          { material: BIM_MATERIAL_IDS.roof, thickness: 40, function: "finish", priority: 5 },
          { material: "insulation", thickness: 80, function: "thermal", priority: 3 },
          { material: BIM_MATERIAL_IDS.wood, thickness: 120, function: "structure", priority: 1 },
        ]),
      });
      ensureNamedType("door", "Interior Flush 850x2100", {
        [WIDTH_PARAMETER]: 850,
        [HEIGHT_PARAMETER]: 2100,
        [SILL_PARAMETER]: 0,
      });
      ensureNamedType("window", "Double Glazed 1500x1400", {
        [WIDTH_PARAMETER]: 1500,
        [HEIGHT_PARAMETER]: 1400,
        [SILL_PARAMETER]: 850,
      });
    }
  }

  // 5. Seed Floor Plan Views per level + South Elevation + Main Section
  const viewIds: string[] = [];
  for (const lvlId of levelIds) {
    const lvl = model.level(lvlId);
    if (!lvl) continue;
    const existing = model.views().find((v) => v.type === "plan" && v.level === lvl.id);
    if (existing) {
      viewIds.push(existing.id);
      continue;
    }
    const v = makeView(model.mint(), `${lvl.name} Plan`, "plan", lvl.id);
    v.pocheStyle = spec.pocheStyle;
    model.addView(v);
    viewIds.push(v.id);
  }
  if (!model.views().some((v) => v.type === "elevation")) {
    const elev = makeView(model.mint(), "South Elevation", "elevation");
    elev.elevationDirection = "south";
    model.addView(elev);
    viewIds.push(elev.id);
  }
  if (!model.views().some((v) => v.type === "section")) {
    const sec = makeView(model.mint(), "Main Section", "section");
    sec.sectionCut = {
      start: { x: -margin, y: totalD / 2 },
      end: { x: totalW + margin, y: totalD / 2 },
    };
    model.addView(sec);
    viewIds.push(sec.id);
  }

  const level1View = model.views().find((v) => v.type === "plan" && v.level === firstLevelId);
  if (level1View) model.setActiveView(level1View.id);

  return { levelIds, gridIds, viewIds, typeIds };
}

export interface CopyToLevelsResult {
  readonly copiedCount: number;
  readonly createdIds: readonly string[];
}

/**
 * Duplicate `elementIds` onto every level in `targetLevelIds`, automatically preserving
 * wall → door/window/opening host relationships when both host wall and openings are copied
 * (or automatically bringing along hosted openings when their parent wall is copied).
 */
export function copyElementsToLevels(
  model: ElementModel,
  elementIds: readonly string[],
  targetLevelIds: readonly string[],
): CopyToLevelsResult {
  const sourceIds = new Set(elementIds);
  const sources: Element[] = [];
  for (const id of sourceIds) {
    const el = model.element(id);
    if (el) sources.push(el);
  }
  // Automatically include hosted openings belonging to any selected wall
  for (const el of model.elements()) {
    if (
      (el.category === "door" || el.category === "window" || el.category === "opening") &&
      el.host.kind === "element" &&
      sourceIds.has(el.host.id) &&
      !sourceIds.has(el.id)
    ) {
      sourceIds.add(el.id);
      sources.push(el);
    }
  }

  const createdIds: string[] = [];
  for (const targetLevelId of targetLevelIds) {
    if (!model.level(targetLevelId)) continue;
    const idMap = new Map<string, string>();
    // Pass 1: non-hosted / level-hosted elements first
    const primary = sources.filter((e) => e.host.kind !== "element");
    const hosted = sources.filter((e) => e.host.kind === "element");

    for (const src of primary) {
      if (src.level === targetLevelId) continue;
      const nextId = model.mint();
      idMap.set(src.id, nextId);
      const clone: Element = {
        ...src,
        id: nextId,
        level: targetLevelId,
        host: src.host.kind === "level" ? { kind: "level", id: targetLevelId } : { ...src.host },
        location: src.location ? structuredClone(src.location) : undefined,
        parameters: { ...src.parameters },
      };
      const refused = model.addElement(clone);
      if (!refused) createdIds.push(nextId);
    }

    // Pass 2: hosted openings remapped to cloned host walls
    for (const src of hosted) {
      if (src.host.kind !== "element") continue;
      const mappedHostId = idMap.get(src.host.id);
      if (!mappedHostId) continue;
      const nextId = model.mint();
      const clone: Element = {
        ...src,
        id: nextId,
        level: targetLevelId,
        host: { kind: "element", id: mappedHostId },
        parameters: { ...src.parameters },
      };
      const refused = model.addElement(clone);
      if (!refused) createdIds.push(nextId);
    }
  }

  return { copiedCount: createdIds.length, createdIds };
}

/** Set or clear a plan view's ghost underlay level. */
export function setViewUnderlayLevel(
  model: ElementModel,
  viewId: string,
  underlayLevelId: string | null,
): View | null {
  const v = model.view(viewId);
  if (!v) return null;
  v.underlayLevelId = underlayLevelId || undefined;
  model.addView(v);
  return v;
}

/** Set or clear a view's rectangular crop box. */
export function setViewCropBox(
  model: ElementModel,
  viewId: string,
  cropBox: View["cropBox"] | null,
): View | null {
  const v = model.view(viewId);
  if (!v) return null;
  v.cropBox = cropBox ?? undefined;
  model.addView(v);
  return v;
}
