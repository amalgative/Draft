/**
 * Parameters (spec.md §1.3), and the type/instance declaration (§1.2).
 *
 * **NEW in Build.** This is the file that makes the model a data model rather than a
 * shape.
 *
 * ⚠ **Every parameter declares whether it belongs to the TYPE or the INSTANCE, and
 * the declaration is not optional.** §1.2's rule is that the distinction is always
 * visible, because *"a user who edits a type parameter thinking it was an instance
 * one has changed the whole building."* Making `binding` a required field is how that
 * rule survives contact with code — there is no default to get wrong.
 */

import type { ElementId, TypeId } from "./ids";

/** What a parameter's value IS (spec.md §1.3's list, in its order). */
export const PARAMETER_KINDS = [
  "length",
  "area",
  "volume",
  "angle",
  "number",
  "integer",
  "text",
  "yesNo",
  "material",
  "choice",
  "elementRef",
] as const;

export type ParameterKind = (typeof PARAMETER_KINDS)[number];

/**
 * Where a parameter lives.
 *
 * - `type` — applies to every instance (layer structure, fire rating, a door's leaf).
 * - `instance` — applies to this one (location, height, mark, comments).
 */
export type ParameterBinding = "type" | "instance";

/**
 * The kinds that are FORMATTED by the project's unit settings (spec.md §1.9).
 *
 * ⚠ **This is why §1.3 promises a parameter and a dimension of the same wall never
 * disagree on screen**: both format through the same engine, from the same project
 * setting. Anything not in this set is displayed as authored.
 */
export const UNIT_FORMATTED: ReadonlySet<ParameterKind> = new Set<ParameterKind>([
  "length",
  "area",
  "volume",
  "angle",
]);

/** A parameter's declaration — its name, kind and binding. Shared by every instance. */
export interface ParameterDef {
  readonly name: string;
  readonly kind: ParameterKind;
  readonly binding: ParameterBinding;
  /** For `choice`: the permitted values. Empty for every other kind. */
  readonly choices?: readonly string[];
  /**
   * A formula over other parameters of the same element (spec.md §1.3).
   *
   * ⚠ **A formula's result is DERIVED: it is shown, scheduled and exported, and it
   * cannot be typed over.** Attempting to type over it explains which formula owns
   * the field rather than silently discarding either the formula or the keystroke.
   *
   * ⚠ Not evaluated at Phase 0 — the expression language is open decision **D2**
   * (share Manage's, or write a smaller one). The field exists because the *shape*
   * of a parameter is settled and its evaluator is not, and a parameter table that
   * had to grow a column later would be a migration.
   */
  readonly formula?: string;
}

/** A parameter value. `null` means declared-but-unset, which is not the same as absent. */
export type ParameterValue = number | string | boolean | null;

/** A bag of values, keyed by parameter name. Opaque to Rust (plan.md B9). */
export type Parameters = Record<string, ParameterValue>;

/** Whether a value is well-formed for a kind. Reported, not thrown — invariant 8. */
export function validateValue(def: ParameterDef, value: ParameterValue): string | null {
  if (value === null) return null; // unset is legal; a required-ness rule is a later concern
  switch (def.kind) {
    case "length":
    case "area":
    case "volume":
    case "angle":
    case "number":
      return typeof value === "number" && Number.isFinite(value)
        ? null
        : `${def.name} takes a number`;
    case "integer":
      return typeof value === "number" && Number.isSafeInteger(value)
        ? null
        : `${def.name} takes a whole number`;
    case "yesNo":
      return typeof value === "boolean" ? null : `${def.name} takes yes or no`;
    case "text":
    case "material":
    case "elementRef":
      return typeof value === "string" ? null : `${def.name} takes text`;
    case "choice":
      if (typeof value !== "string") return `${def.name} takes one of its listed values`;
      return def.choices?.includes(value)
        ? null
        : `${def.name} has no option "${value}" — it takes ${def.choices?.join(", ") ?? "nothing"}`;
  }
}

/**
 * Whether a field may be typed into.
 *
 * ⚠ **A derived field refuses the keystroke and names the formula** (§1.3, and
 * invariant 8's "a refusal is a message with a reason"). Returning the reason rather
 * than a boolean is what lets the properties palette say *which* formula owns the
 * field instead of going grey for no stated cause.
 */
export function refuseEdit(def: ParameterDef): string | null {
  if (!def.formula) return null;
  return `${def.name} is calculated by "${def.formula}" — edit the formula, not the value`;
}

/** A reference to an element, stored as a parameter value (`elementRef`). */
export type ElementRefValue = ElementId;

/** A reference to a type, stored as a parameter value. */
export type TypeRefValue = TypeId;
