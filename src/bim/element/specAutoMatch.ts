/**
 * Rule-based CSI MasterFormat spec auto-matching for unassigned BIM ElementTypes.
 */

import type { Category } from "./category";
import type { ElementModel } from "./model";
import { assignSpecToType, SPEC_ITEM_PARAMETER } from "./specLink";
import { activeSpecItems } from "../io/amspec";

export interface SpecAutoAssignment {
  readonly typeId: string;
  readonly typeName: string;
  readonly category: Category;
  readonly specItemId: string;
  readonly specCode: string;
}

export interface SpecAutoMatchResult {
  readonly assignedCount: number;
  readonly skippedCount: number;
  readonly assignments: readonly SpecAutoAssignment[];
}

const DIVISION_PREFS_BY_CATEGORY: Partial<Record<Category, readonly string[]>> = {
  foundation: ["03"],
  column: ["05", "03", "06"],
  beam: ["05", "06", "03"],
  brace: ["05", "06"],
  floor: ["03", "06", "09"],
  wall: ["09", "04", "06", "03"],
  ceiling: ["09"],
  roof: ["07", "06"],
  door: ["08"],
  window: ["08"],
  curtainWall: ["08"],
  stair: ["05", "06", "03"],
  railing: ["05", "06"],
  ramp: ["03", "05"],
  genericModel: ["10", "11", "12", "22", "26"],
};

const KEYWORDS_BY_CATEGORY: Partial<Record<Category, readonly string[]>> = {
  wall: ["gypsum", "partition", "masonry", "stud", "wall", "framing", "concrete"],
  door: ["door", "frame", "hardware"],
  window: ["window", "glaz", "glass", "storefront"],
  curtainWall: ["curtain", "storefront", "glaz"],
  floor: ["concrete", "slab", "floor", "deck", "wood", "tile"],
  ceiling: ["ceiling", "acoust", "gypsum"],
  roof: ["roof", "membrane", "shingle", "insul"],
  foundation: ["concrete", "footing", "foundation"],
  column: ["steel", "column", "concrete", "timber"],
  beam: ["steel", "beam", "framing", "timber", "joist"],
  brace: ["steel", "brace", "framing"],
  stair: ["stair", "metal", "wood"],
  railing: ["rail", "guard", "metal"],
};

/**
 * Automatically assign active CSI spec sections to unassigned `ElementType`s
 * using material/name keyword overlap and CSI division priority rules.
 */
export function autoAssignSpecsToUnassignedTypes(model: ElementModel): SpecAutoMatchResult {
  const spec = model.spec();
  if (!spec) return { assignedCount: 0, skippedCount: 0, assignments: [] };
  const items = activeSpecItems(spec);
  if (items.length === 0) return { assignedCount: 0, skippedCount: 0, assignments: [] };

  const assignments: SpecAutoAssignment[] = [];
  let skippedCount = 0;

  for (const ty of model.types()) {
    const existing = ty.values[SPEC_ITEM_PARAMETER];
    if (typeof existing === "string" && existing.trim()) continue;
    if (ty.category === "room" || ty.category === "mass" || ty.category === "opening") continue;

    const divPrefs = DIVISION_PREFS_BY_CATEGORY[ty.category] ?? [];
    const catKeys = KEYWORDS_BY_CATEGORY[ty.category] ?? [];
    const matHint = typeof ty.values.material === "string" ? ty.values.material.toLowerCase() : "";
    const nameHint = ty.name.toLowerCase();

    let bestItem = null as (typeof items)[number] | null;
    let bestScore = 0;

    for (const item of items) {
      let score = 0;
      const divIdx = divPrefs.indexOf(item.division);
      if (divIdx >= 0) score += 20 - divIdx * 3;

      const text = [item.title, item.keynote, item.outlineNotes ?? ""].join(" ").toLowerCase();
      for (const kw of catKeys) {
        if (text.includes(kw)) score += 3;
      }
      if (matHint && text.includes(matHint)) score += 8;
      for (const tok of nameHint.split(/[^a-z0-9]+/)) {
        if (tok.length >= 4 && text.includes(tok)) score += 4;
      }
      if (score > bestScore) {
        bestScore = score;
        bestItem = item;
      }
    }

    if (bestItem && bestScore >= 10) {
      assignSpecToType(model, ty.id, bestItem.id);
      assignments.push({
        typeId: ty.id,
        typeName: ty.name,
        category: ty.category,
        specItemId: bestItem.id,
        specCode: bestItem.code,
      });
    } else {
      skippedCount++;
    }
  }

  return {
    assignedCount: assignments.length,
    skippedCount,
    assignments,
  };
}
