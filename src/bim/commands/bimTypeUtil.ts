/**
 * Type-lookup helper shared between BIM interactive commands and BIM IFC importers.
 */

import type { Category } from "../element/category";
import type { ElementType } from "../element/elementType";
import type { ElementModel } from "../element/model";
import type { ParameterDef, ParameterValue } from "../element/parameter";

export function ensureDefaultElementTypeFromModel(
  model: ElementModel,
  category: Category,
  name: string,
  parameters: readonly ParameterDef[] = [],
  values: Record<string, ParameterValue> = {},
): string {
  const existing = model
    .types()
    .find(
      (t: ElementType) =>
        t.category === category &&
        t.name === name &&
        JSON.stringify(t.values) === JSON.stringify(values),
    );
  if (existing) return existing.id;
  const type: ElementType = {
    id: model.mint(),
    category,
    name,
    parameters: [...parameters],
    values: { ...values },
  };
  model.addType(type);
  return type.id;
}
