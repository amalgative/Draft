import { DEFAULT_UNITS, type BaseUnit, type LengthType, type PrecisionDefaults, type UnitSettings } from "./units";
import { withPrecisionDefaults } from "./units";

/**
 * Default drawing unit system preference:
 * - `"auto"`: Imperial (Architectural, inches) for `en-US`; Metric (Decimal, millimeters) for every other language.
 * - `"imperial"` / `"metric"`: explicit override regardless of active UI language.
 */
export const UNIT_SYSTEM_PREFS = ["auto", "imperial", "metric"] as const;
export type UnitSystemPref = (typeof UNIT_SYSTEM_PREFS)[number];

export function resolveUnitSystem(language: string, pref: UnitSystemPref = "auto"): "imperial" | "metric" {
  if (pref === "imperial" || pref === "metric") return pref;
  return language === "en-US" ? "imperial" : "metric";
}

export function defaultDrawingUnitsFor(
  language: string,
  pref: UnitSystemPref = "auto",
): { readonly lengthType: LengthType; readonly baseUnit: BaseUnit } {
  return resolveUnitSystem(language, pref) === "metric"
    ? { lengthType: "decimal", baseUnit: "millimeters" }
    : { lengthType: "architectural", baseUnit: "inches" };
}

export function unitSettingsForLanguage(
  current: UnitSettings,
  language: string,
  pref: UnitSystemPref = "auto",
  precision?: PrecisionDefaults,
): UnitSettings {
  const base: UnitSettings = {
    ...DEFAULT_UNITS,
    ...current,
    ...defaultDrawingUnitsFor(language, pref),
  };
  return precision ? withPrecisionDefaults(base, precision) : base;
}
