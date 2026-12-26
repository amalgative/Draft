import type { Category } from "./category";
import type { ElementModel } from "./model";
import { SPEC_ITEM_PARAMETER } from "./specLink";

export const SCHEDULE_SPEC_CATEGORIES: readonly Category[] = [
  "wall",
  "door",
  "window",
  "floor",
  "roof",
  "room",
];

export interface SpecScheduleCategoryStatus {
  readonly category: Category;
  readonly total: number;
  readonly assigned: number;
  readonly missing: number;
  readonly missingIds: readonly string[];
}

/**
 * Cross-check scheduled BIM categories for elements missing an explicit CSI
 * specification assignment (on either element or owning type).
 */
export function computeSpecScheduleCoverage(
  model: ElementModel,
): SpecScheduleCategoryStatus[] {
  const buckets = new Map<Category, { total: number; assigned: number; missingIds: string[] }>();
  for (const cat of SCHEDULE_SPEC_CATEGORIES) {
    buckets.set(cat, { total: 0, assigned: 0, missingIds: [] });
  }
  for (const el of model.elements()) {
    const b = buckets.get(el.category);
    if (!b) continue;
    b.total += 1;
    const elSpec = typeof el.parameters[SPEC_ITEM_PARAMETER] === "string" ? el.parameters[SPEC_ITEM_PARAMETER].trim() : "";
    const ty = model.type(el.typeId);
    const tySpec = ty && typeof ty.values[SPEC_ITEM_PARAMETER] === "string" ? String(ty.values[SPEC_ITEM_PARAMETER]).trim() : "";
    if (elSpec || tySpec) {
      b.assigned += 1;
    } else {
      b.missingIds.push(el.id);
    }
  }
  const out: SpecScheduleCategoryStatus[] = [];
  for (const cat of SCHEDULE_SPEC_CATEGORIES) {
    const b = buckets.get(cat)!;
    if (b.total === 0) continue;
    out.push({
      category: cat,
      total: b.total,
      assigned: b.assigned,
      missing: b.missingIds.length,
      missingIds: b.missingIds,
    });
  }
  return out;
}
