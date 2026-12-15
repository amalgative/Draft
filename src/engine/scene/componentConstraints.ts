import { referencedEntityIds, solveConstraints } from "../constraints/solver";
import type { Constraint2D, DimensionalConstraint } from "../constraints/types";
import type { ParamSchema, ParamValue } from "./block";
import type { Entity, EntityId } from "./entity";

const DIM_KINDS = new Set<DimensionalConstraint["kind"]>([
  "distance",
  "dx",
  "dy",
  "angle",
  "radius",
]);

/** Narrow a 2D constraint to one of the dimensional constraint variants. */
export function isDimensionalConstraint(c: Constraint2D): c is DimensionalConstraint {
  return DIM_KINDS.has(c.kind as DimensionalConstraint["kind"]);
}

/** Parameter identifier exposed by a dimensional constraint on a component definition. */
export function constraintParamId(c: DimensionalConstraint): string {
  const pid = c.parameterId?.trim();
  return pid && pid.length > 0 ? pid : c.id;
}

/** Parameter kind exposed for a dimensional constraint (`"angle"` in degrees, else `"length"`). */
export function constraintParamKind(c: DimensionalConstraint): "length" | "angle" {
  return c.kind === "angle" ? "angle" : "length";
}

/** Default numeric parameter value extracted from a dimensional constraint (degrees for angle). */
export function constraintParamDefault(c: DimensionalConstraint): number {
  return c.kind === "angle" ? (c.value * 180) / Math.PI : c.value;
}

/** Convert an effective parameter number into the solver's constraint value (radians for angle). */
export function constraintValueFromParam(c: DimensionalConstraint, paramVal: number): number | null {
  if (!Number.isFinite(paramVal)) return null;
  if (c.kind === "angle") return (paramVal * Math.PI) / 180;
  if ((c.kind === "distance" || c.kind === "radius") && paramVal <= 1e-9) return null;
  return paramVal;
}

/** Declare default parameter values for every dimensional constraint in `constraints`, in order. */
export function constraintParameters(constraints: readonly Constraint2D[] | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  if (!constraints?.length) return out;
  for (const c of constraints) {
    if (!isDimensionalConstraint(c)) continue;
    const id = constraintParamId(c);
    if (!(id in out)) out[id] = constraintParamDefault(c);
  }
  return out;
}

/** Seed default `ParamSchema` entries (`kind` and optional `name`) for dimensional constraints. */
export function constraintDefaultSchemas(
  constraints: readonly Constraint2D[] | undefined,
): Record<string, ParamSchema> {
  const out: Record<string, ParamSchema> = {};
  if (!constraints?.length) return out;
  for (const c of constraints) {
    if (!isDimensionalConstraint(c)) continue;
    const id = constraintParamId(c);
    if (id in out) continue;
    const named = c.parameterId?.trim();
    out[id] = {
      kind: constraintParamKind(c),
      ...(named ? { name: named } : {}),
    };
  }
  return out;
}

/** Filter `constraints` to those fully self-contained within `entities`, cloned. */
export function constraintsForEntities(
  entities: readonly Entity[],
  constraints: readonly Constraint2D[],
): Constraint2D[] {
  if (!constraints.length || !entities.length) return [];
  const alive = new Set<EntityId>(entities.map((e) => e.id));
  return constraints
    .filter((c) => {
      const refs = referencedEntityIds([c]);
      if (refs.size === 0) return false;
      for (const id of refs) {
        if (!alive.has(id)) return false;
      }
      return true;
    })
    .map((c) => JSON.parse(JSON.stringify(c)) as Constraint2D);
}

/** Return cloned `constraints` with the value matching `paramId` updated (degrees converted to radians for angle). */
export function withConstraintParamValue(
  constraints: readonly Constraint2D[],
  id: string,
  value: ParamValue,
): Constraint2D[] {
  if (typeof value !== "number" || !Number.isFinite(value)) return [...constraints];
  return constraints.map((c) => {
    if (!isDimensionalConstraint(c) || constraintParamId(c) !== id) return c;
    const nextVal = constraintValueFromParam(c, value);
    return nextVal === null ? c : { ...c, value: nextVal };
  });
}

/**
 * Solve a parametric component definition's internal 2D constraints at one
 * instance's `effParams`. Falls back to `entities` unchanged if unsolvable.
 */
export function solveComponentConstraints(
  entities: readonly Entity[],
  constraints: readonly Constraint2D[],
  effParams: Readonly<Record<string, ParamValue>>,
): readonly Entity[] {
  if (!constraints.length || !entities.length) return entities;
  const active: Constraint2D[] = constraints.map((c) => {
    if (!isDimensionalConstraint(c)) return c;
    const raw = effParams[constraintParamId(c)];
    if (typeof raw !== "number") return c;
    const nextVal = constraintValueFromParam(c, raw);
    return nextVal === null ? c : { ...c, value: nextVal };
  });

  const byId = new Map<EntityId, Entity>(entities.map((e) => [e.id, e]));
  const res = solveConstraints(active, (id) => byId.get(id));
  if (!res.ok || res.entities.size === 0) return entities;
  return entities.map((e) => res.entities.get(e.id) ?? e);
}
