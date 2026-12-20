/**
 * Project & Shared Parameters (`.amparam`) for BIM 3.0 Phase A.
 *
 * Lets teams declare typed custom parameters bound to one or more BIM categories
 * (either `instance` or `type`), persisted in `.ambd`, editable in both the
 * Inspector and Schedules, portable via `.amparam` JSON, and exported to IFC4
 * under `Pset_AmalgativeProject`.
 */

import type { Category } from "./category";
import type { Element } from "./element";
import type { ElementModel } from "./model";
import { validateValue, type ParameterBinding, type ParameterValue } from "./parameter";

export const PROJECT_PARAM_KINDS = [
  "text",
  "number",
  "length",
  "area",
  "yesNo",
  "choice",
] as const;
export type ProjectParamKind = (typeof PROJECT_PARAM_KINDS)[number];

export const AMPARAM_FORMAT = "amalgative-project-parameters";
export const AMPARAM_SCHEMA_VERSION = 1;

export interface ProjectParameterDef {
  readonly id: string;
  readonly name: string;
  readonly kind: ProjectParamKind;
  readonly binding: ParameterBinding;
  readonly categories: readonly Category[];
  readonly choices?: readonly string[];
  readonly defaultValue?: ParameterValue;
  readonly group?: string;
}

export function serializeProjectParameters(defs: readonly ProjectParameterDef[]): string {
  return (
    JSON.stringify(
      {
        format: AMPARAM_FORMAT,
        schemaVersion: AMPARAM_SCHEMA_VERSION,
        parameters: defs,
      },
      null,
      2,
    ) + "\n"
  );
}

const VALID_KINDS = new Set<string>(PROJECT_PARAM_KINDS);

export function parseProjectParameters(
  jsonText: string,
): { parameters: ProjectParameterDef[] } | { error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    return { error: "invalid_json" };
  }
  const arr = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { parameters?: unknown }).parameters)
      ? (raw as { parameters: unknown[] }).parameters
      : null;
  if (!arr) return { error: "invalid_format" };

  const out: ProjectParameterDef[] = [];
  for (const item of arr) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === "string" ? rec.id.trim() : "";
    const name = typeof rec.name === "string" ? rec.name.trim() : "";
    const kind = typeof rec.kind === "string" && VALID_KINDS.has(rec.kind)
      ? (rec.kind as ProjectParamKind)
      : null;
    const binding = rec.binding === "type" || rec.binding === "instance" ? rec.binding : null;
    const categories = Array.isArray(rec.categories)
      ? rec.categories.filter((c): c is Category => typeof c === "string" && c.trim().length > 0)
      : [];
    if (!id || !name || !kind || !binding || categories.length === 0) continue;
    const choices = Array.isArray(rec.choices)
      ? rec.choices.filter((c): c is string => typeof c === "string" && c.trim().length > 0)
      : undefined;
    const defaultValue =
      typeof rec.defaultValue === "string" ||
      typeof rec.defaultValue === "number" ||
      typeof rec.defaultValue === "boolean" ||
      rec.defaultValue === null
        ? (rec.defaultValue as ParameterValue)
        : undefined;
    const group = typeof rec.group === "string" && rec.group.trim() ? rec.group.trim() : undefined;
    out.push({
      id,
      name,
      kind,
      binding,
      categories,
      ...(choices && choices.length > 0 ? { choices } : {}),
      ...(defaultValue !== undefined ? { defaultValue } : {}),
      ...(group ? { group } : {}),
    });
  }
  if (out.length === 0) return { error: "no_valid_parameters" };
  return { parameters: out };
}

export function mergeProjectParameters(
  existing: readonly ProjectParameterDef[],
  incoming: readonly ProjectParameterDef[],
): { parameters: ProjectParameterDef[]; added: number; updated: number } {
  const out = [...existing];
  let added = 0;
  let updated = 0;
  for (const def of incoming) {
    const key = def.name.toLowerCase();
    const idx = out.findIndex((p) => p.id === def.id || p.name.toLowerCase() === key);
    if (idx >= 0) {
      out[idx] = def;
      updated += 1;
    } else {
      out.push(def);
      added += 1;
    }
  }
  return { parameters: out, added, updated };
}

export function resolveProjectParamValue(
  model: ElementModel,
  element: Element,
  def: ProjectParameterDef,
): ParameterValue {
  if (def.binding === "type") {
    const typ = model.type(element.typeId);
    if (typ && def.name in typ.values) return typ.values[def.name] ?? null;
  } else if (def.name in element.parameters) {
    return element.parameters[def.name] ?? null;
  }
  return def.defaultValue ?? null;
}

export function setProjectParamValue(
  model: ElementModel,
  element: Element,
  def: ProjectParameterDef,
  value: ParameterValue,
): { ok: true } | { ok: false; reason: string } {
  const err = validateValue(
    {
      name: def.name,
      kind: def.kind,
      binding: def.binding,
      ...(def.choices ? { choices: def.choices } : {}),
    },
    value,
  );
  if (err) return { ok: false, reason: err };

  if (def.binding === "type") {
    const typ = model.type(element.typeId);
    if (!typ) return { ok: false, reason: "element_type_missing" };
    typ.values[def.name] = value;
  } else {
    element.parameters[def.name] = value;
  }
  return { ok: true };
}
