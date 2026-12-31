/**
 * Parametric Door & Window Build-Out customization (Wave v15).
 *
 * Stored as optional type-level or instance-level parameters (instance overrides type)
 * so existing `.ambd` files and default openings keep 100% identical legacy output
 * while allowing full architectural door/window customization in `BimAssemblyModal`
 * and `solve.ts`.
 */

import type { Element } from "./element";
import { BIM_MATERIAL_IDS } from "./materials";
import type { ElementModel } from "./model";

export const DOOR_OPERATIONS = [
  "singleSwing",
  "doubleSwing",
  "unequalDouble",
  "sliding",
  "pocket",
  "bifold",
  "overheadRollup",
] as const;

export type DoorOperation = (typeof DOOR_OPERATIONS)[number];

export const DOOR_LEAF_GLAZINGS = [
  "flush",
  "visionLite",
  "halfGlass",
  "fullStorefront",
  "louver",
] as const;

export type DoorLeafGlazing = (typeof DOOR_LEAF_GLAZINGS)[number];

export const WINDOW_OPERATIONS = [
  "fixed",
  "casement",
  "doubleHung",
  "sliding",
  "awning",
] as const;

export type WindowOperation = (typeof WINDOW_OPERATIONS)[number];

export const DOOR_OPERATION_PARAMETER = "doorOperation";
export const DOOR_GLAZING_PARAMETER = "doorLeafGlazing";
export const WINDOW_OPERATION_PARAMETER = "windowOperation";
export const MUNTIN_ROWS_PARAMETER = "muntinRows";
export const MUNTIN_COLS_PARAMETER = "muntinCols";
export const TRANSOM_HEIGHT_PARAMETER = "transomHeightMm";
export const SIDELITE_WIDTH_PARAMETER = "sideliteWidthMm";
export const FRAME_MATERIAL_PARAMETER = "frameMaterial";

export interface DoorBuildout {
  readonly operation: DoorOperation;
  readonly glazing: DoorLeafGlazing;
  readonly frameMaterial: string | null;
  readonly isCustom: boolean;
}

export interface WindowBuildout {
  readonly operation: WindowOperation;
  readonly muntinRows: number;
  readonly muntinCols: number;
  readonly transomHeightMm: number;
  readonly sideliteWidthMm: number;
  readonly frameMaterial: string;
  readonly isCustom: boolean;
}

function readParam(model: ElementModel, element: Element, key: string): unknown {
  const inst = element.parameters[key];
  if (inst !== undefined && inst !== null && inst !== "") return inst;
  return model.type(element.typeId)?.values[key];
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function clampNonNeg(raw: unknown, fallback = 0): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n;
}

export function readDoorBuildout(model: ElementModel, opening: Element): DoorBuildout {
  const rawOp = readParam(model, opening, DOOR_OPERATION_PARAMETER);
  const operation: DoorOperation =
    typeof rawOp === "string" && (DOOR_OPERATIONS as readonly string[]).includes(rawOp)
      ? (rawOp as DoorOperation)
      : "singleSwing";

  const rawGlaze = readParam(model, opening, DOOR_GLAZING_PARAMETER);
  const glazing: DoorLeafGlazing =
    typeof rawGlaze === "string" && (DOOR_LEAF_GLAZINGS as readonly string[]).includes(rawGlaze)
      ? (rawGlaze as DoorLeafGlazing)
      : "flush";

  const rawFrame = readParam(model, opening, FRAME_MATERIAL_PARAMETER);
  const frameMaterial = typeof rawFrame === "string" && rawFrame.trim() ? rawFrame.trim() : null;

  const isCustom = operation !== "singleSwing" || glazing !== "flush" || frameMaterial !== null;
  return { operation, glazing, frameMaterial, isCustom };
}

export function readWindowBuildout(model: ElementModel, opening: Element): WindowBuildout {
  const rawOp = readParam(model, opening, WINDOW_OPERATION_PARAMETER);
  const operation: WindowOperation =
    typeof rawOp === "string" && (WINDOW_OPERATIONS as readonly string[]).includes(rawOp)
      ? (rawOp as WindowOperation)
      : "fixed";

  const muntinRows = clampInt(readParam(model, opening, MUNTIN_ROWS_PARAMETER), 1, 6, 1);
  const muntinCols = clampInt(readParam(model, opening, MUNTIN_COLS_PARAMETER), 1, 6, 1);
  const transomHeightMm = clampNonNeg(readParam(model, opening, TRANSOM_HEIGHT_PARAMETER), 0);
  const sideliteWidthMm = clampNonNeg(readParam(model, opening, SIDELITE_WIDTH_PARAMETER), 0);

  const rawFrame = readParam(model, opening, FRAME_MATERIAL_PARAMETER);
  const customFrame = typeof rawFrame === "string" && rawFrame.trim() ? rawFrame.trim() : null;
  const frameMaterial = customFrame ?? BIM_MATERIAL_IDS.steel;

  const isCustom =
    operation !== "fixed" ||
    muntinRows > 1 ||
    muntinCols > 1 ||
    transomHeightMm > 0 ||
    sideliteWidthMm > 0 ||
    customFrame !== null;

  return {
    operation,
    muntinRows,
    muntinCols,
    transomHeightMm,
    sideliteWidthMm,
    frameMaterial,
    isCustom,
  };
}
