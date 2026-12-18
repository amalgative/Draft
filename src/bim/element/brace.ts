/**
 * Structural diagonal braces connecting columns, grid intersections, or 3D points.
 */

import { columnAt, columnExtent, gridIntersection } from "./column";
import type { Element } from "./element";
import type { ElementModel } from "./model";

export interface Point3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type BraceEnd =
  | { readonly kind: "column"; readonly columnId: string; readonly at: "base" | "top" }
  | { readonly kind: "grids"; readonly gridA: string; readonly gridB: string; readonly levelId: string }
  | { readonly kind: "point"; readonly x: number; readonly y: number; readonly z: number };

export const BRACE_START_PARAMETER = "braceStart";
export const BRACE_END_PARAMETER = "braceEnd";
export const BRACE_WIDTH_PARAMETER = "sectionWidth";
export const BRACE_DEPTH_PARAMETER = "sectionDepth";
export const MATERIAL_PARAMETER = "material";

export const DEFAULT_BRACE_SECTION = { width: 150, depth: 150 } as const;

export interface BraceSection {
  readonly width: number;
  readonly depth: number;
}

/** Resolved brace section dimensions in millimetres. */
export function braceSection(model: ElementModel, element: Element): BraceSection {
  const values = model.type(element.typeId)?.values ?? {};
  const num = (key: string, fallback: number): number => {
    const v = values[key] ?? element.parameters[key];
    return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : fallback;
  };
  return {
    width: num(BRACE_WIDTH_PARAMETER, DEFAULT_BRACE_SECTION.width),
    depth: num(BRACE_DEPTH_PARAMETER, DEFAULT_BRACE_SECTION.depth),
  };
}

/** Serialize a brace end reference for storage in element parameters. */
export const writeBraceEnd = (end: BraceEnd): string => JSON.stringify(end);

/** Parse a stored brace end reference, returning null when malformed. */
export function readBraceEnd(element: Element, key: string): BraceEnd | null {
  const raw = element.parameters[key];
  if (typeof raw !== "string" || !raw) return null;
  try {
    const parsed = JSON.parse(raw) as BraceEnd;
    if (
      parsed?.kind === "column" &&
      typeof parsed.columnId === "string" &&
      (parsed.at === "base" || parsed.at === "top")
    ) {
      return parsed;
    }
    if (
      parsed?.kind === "grids" &&
      typeof parsed.gridA === "string" &&
      typeof parsed.gridB === "string" &&
      typeof parsed.levelId === "string"
    ) {
      return parsed;
    }
    if (
      parsed?.kind === "point" &&
      typeof parsed.x === "number" &&
      typeof parsed.y === "number" &&
      typeof parsed.z === "number"
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/** Resolve one end of a brace to 3D world coordinates, or return a user-facing refusal. */
export function braceEndAt(
  model: ElementModel,
  end: BraceEnd,
  which: string,
): { at: Point3 } | { refusal: string } {
  if (end.kind === "point") {
    return { at: { x: end.x, y: end.y, z: end.z } };
  }

  if (end.kind === "column") {
    const col = model.element(end.columnId);
    if (!col || col.category !== "column") {
      return { refusal: `The brace's ${which} end sits on a column that no longer exists.` };
    }
    const xy = columnAt(model, col);
    if ("refusal" in xy) return { refusal: `The brace's ${which} end: ${xy.refusal}` };
    const ext = columnExtent(model, col);
    return { at: { x: xy.at.x, y: xy.at.y, z: end.at === "top" ? ext.top : ext.base } };
  }

  const a = model.grid(end.gridA);
  const b = model.grid(end.gridB);
  if (!a || !b) {
    return { refusal: `The brace's ${which} end names a grid that no longer exists.` };
  }
  const level = model.level(end.levelId);
  if (!level) {
    return { refusal: `The brace's ${which} end names a level that no longer exists.` };
  }
  const xy = gridIntersection(a, b);
  if (!xy) {
    return {
      refusal: `The brace's ${which} end grids ${a.name}/${b.name} do not cross at a usable angle.`,
    };
  }
  return { at: { x: xy.x, y: xy.y, z: level.elevation } };
}

/** Resolve both ends and 3D span length of a structural brace. */
export function braceRun(
  model: ElementModel,
  element: Element,
): { a: Point3; b: Point3; length: number } | { refusal: string } {
  const start = readBraceEnd(element, BRACE_START_PARAMETER);
  const end = readBraceEnd(element, BRACE_END_PARAMETER);
  if (!start || !end) {
    return { refusal: `Brace ${element.id} is missing one or both end references.` };
  }
  const a = braceEndAt(model, start, "start");
  if ("refusal" in a) return a;
  const b = braceEndAt(model, end, "end");
  if ("refusal" in b) return b;

  const length = Math.hypot(b.at.x - a.at.x, b.at.y - a.at.y, b.at.z - a.at.z);
  if (!(length > 1e-6)) {
    return { refusal: `Brace ${element.id} has both ends at the same point and has zero length.` };
  }
  return { a: a.at, b: b.at, length };
}
