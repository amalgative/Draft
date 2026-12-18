/**
 * Structural membership and flag resolution for BIM elements.
 */

import type { Category } from "./category";
import type { Element } from "./element";
import type { ElementModel } from "./model";

export const STRUCTURAL_PARAMETER = "structural";

/** Categories that are always structural by definition. */
export const ALWAYS_STRUCTURAL_CATEGORIES: ReadonlySet<Category> = new Set<Category>([
  "column",
  "beam",
  "brace",
  "foundation",
]);

/** Whether an element participates in structural schedules and filtering. */
export function isStructural(model: ElementModel, element: Element): boolean {
  if (ALWAYS_STRUCTURAL_CATEGORIES.has(element.category)) return true;
  const inst = element.parameters[STRUCTURAL_PARAMETER];
  if (typeof inst === "boolean") return inst;
  const typeVal = model.type(element.typeId)?.values[STRUCTURAL_PARAMETER];
  if (typeof typeVal === "boolean") return typeVal;
  return false;
}

/** All structural elements in the model. */
export function structuralElements(model: ElementModel): Element[] {
  return model.elements().filter((e) => isStructural(model, e));
}
