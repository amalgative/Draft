import type { Entity, EntityId } from "../scene/entity";
import { referencedEntityIds } from "./solver";
import type { Constraint2D } from "./types";

/** Remove any 2D constraint that references at least one entity id in `removedIds`. */
export function pruneConstraintsForEntities(
  constraints: readonly Constraint2D[],
  removedIds: ReadonlySet<EntityId>,
): readonly Constraint2D[] {
  if (constraints.length === 0 || removedIds.size === 0) return constraints;
  return constraints.filter((c) => {
    for (const id of referencedEntityIds([c])) {
      if (removedIds.has(id)) return false;
    }
    return true;
  });
}

/** Partition `constraints` into surviving constraints and those dropped by removing `removedIds`. */
export function splitPrunedConstraints(
  constraints: readonly Constraint2D[],
  removedIds: ReadonlySet<EntityId>,
): { readonly kept: readonly Constraint2D[]; readonly pruned: readonly Constraint2D[] } {
  if (constraints.length === 0 || removedIds.size === 0) {
    return { kept: constraints, pruned: [] };
  }
  const kept: Constraint2D[] = [];
  const pruned: Constraint2D[] = [];
  for (const c of constraints) {
    let touchesRemoved = false;
    for (const id of referencedEntityIds([c])) {
      if (removedIds.has(id)) {
        touchesRemoved = true;
        break;
      }
    }
    if (touchesRemoved) pruned.push(c);
    else kept.push(c);
  }
  return { kept, pruned };
}

/** Return the subset of `pruned` constraints whose every referenced entity exists in `lookup`. */
export function restorablePrunedConstraints(
  pruned: readonly Constraint2D[],
  lookup: (id: EntityId) => Entity | undefined,
): readonly Constraint2D[] {
  return pruned.filter((c) => {
    for (const id of referencedEntityIds([c])) {
      if (!lookup(id)) return false;
    }
    return true;
  });
}
