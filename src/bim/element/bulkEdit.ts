import type { ElementModel } from "./model";
import { FLIP_FACING_PARAMETER, FLIP_HAND_PARAMETER } from "./opening";
import { PHASE_CREATED_PARAMETER } from "./phase";
import { SPEC_ITEM_PARAMETER } from "./specLink";

export interface BulkBimPatch {
  readonly typeId?: string;
  readonly level?: string;
  readonly phaseCreated?: string;
  readonly specItemId?: string;
  readonly flipHand?: boolean;
  readonly flipFacing?: boolean;
}

/**
 * Apply bulk metadata/type/opening-flip updates across multiple selected BIM
 * elements in one pass, returning how many elements were mutated.
 */
export function bulkUpdateBimElements(
  model: ElementModel,
  elementIds: readonly string[],
  patch: BulkBimPatch,
): number {
  let updated = 0;
  for (const id of elementIds) {
    const el = model.element(id);
    if (!el) continue;
    let changed = false;
    if (patch.typeId && el.typeId !== patch.typeId) {
      const ty = model.type(patch.typeId);
      if (ty && ty.category === el.category) {
        el.typeId = patch.typeId;
        changed = true;
      }
    }
    if (patch.level && el.level !== patch.level) {
      el.level = patch.level;
      if (el.host.kind === "level") {
        el.host = { kind: "level", id: patch.level };
      }
      changed = true;
    }
    if (patch.phaseCreated !== undefined) {
      el.parameters = { ...el.parameters, [PHASE_CREATED_PARAMETER]: patch.phaseCreated };
      changed = true;
    }
    if (patch.specItemId !== undefined) {
      el.parameters = { ...el.parameters, [SPEC_ITEM_PARAMETER]: patch.specItemId };
      changed = true;
    }
    if (patch.flipHand && (el.category === "door" || el.category === "window")) {
      el.parameters = {
        ...el.parameters,
        [FLIP_HAND_PARAMETER]: !el.parameters[FLIP_HAND_PARAMETER],
      };
      changed = true;
    }
    if (patch.flipFacing && (el.category === "door" || el.category === "window")) {
      el.parameters = {
        ...el.parameters,
        [FLIP_FACING_PARAMETER]: !el.parameters[FLIP_FACING_PARAMETER],
      };
      changed = true;
    }
    if (changed) updated += 1;
  }
  return updated;
}
