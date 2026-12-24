/**
 * Curated 12-family parametric `.amfam` Starter Library (pure domain module).
 * Data lives in `starterFamilyLibraryData.json` so catalog definitions stay clean and inspectable.
 */

import rawLibrary from "./starterFamilyLibraryData.json";
import { parseAmfam, type CustomFamilyDef } from "./customFamily";
import type { ElementModel } from "./model";

const parsed = parseAmfam(JSON.stringify(rawLibrary));

export const STARTER_BIM_FAMILIES: readonly CustomFamilyDef[] = parsed.ok
  ? parsed.families
  : [];

/** Import a starter `.amfam` family into `model` (cloned so edits never mutate the catalog). */
export function importStarterFamilyIntoModel(
  model: ElementModel,
  familyId: string,
): CustomFamilyDef | null {
  const found = STARTER_BIM_FAMILIES.find((f) => f.id === familyId);
  if (!found) return null;
  const cloned = JSON.parse(JSON.stringify(found)) as CustomFamilyDef;
  model.addCustomFamily(cloned);
  return cloned;
}
