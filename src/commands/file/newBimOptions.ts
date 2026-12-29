import { t } from "../../i18n/t";
import { baseUnitName, lengthTypeName, type BaseUnit, type LengthType } from "../../engine/units/units";
import { defaultDrawingUnitsFor, type UnitSystemPref } from "../../engine/units/unitSystem";

export type BimStarterKitOption = "architectural" | "structural" | "minimal";

export interface NewBimOptions {
  projectName: string;
  projectNumber: string;
  lengthType: LengthType;
  baseUnit: BaseUnit;
  stories: number;
  floorToFloorMm: number;
  basementEnabled: boolean;
  gridXCount: number;
  gridYCount: number;
  gridSpacingMm: number;
  pocheStyle: "solid" | "hatch";
  trueNorthDeg: number;
  starterKit: BimStarterKitOption;
}

export function isImperialUnit(baseUnit: BaseUnit): boolean {
  return baseUnit === "inches" || baseUnit === "feet";
}

/**
 * Format a millimetre length for compact BIM UI readouts according to the
 * active drawing's base unit (`ft-in` for Imperial, rounded `mm` for Metric).
 */
export function formatBimLength(mm: number, baseUnit: BaseUnit): string {
  if (!isImperialUnit(baseUnit)) return `${Math.round(mm)} mm`;
  const sign = mm < 0 ? "-" : "";
  const totalIn = Math.round(Math.abs(mm) / 25.4);
  const feet = Math.floor(totalIn / 12);
  const inches = totalIn % 12;
  return `${sign}${feet}'-${inches}"`;
}

export type BimDisplayUnit = "mm" | "in" | "ft";

export function mmToDisplayNumber(mm: number, unit: BimDisplayUnit): number {
  if (unit === "mm") return Math.round(mm * 100) / 100;
  if (unit === "ft") return Math.round((mm / 304.8) * 100) / 100;
  return Math.abs(mm) < 50
    ? Math.round((mm / 25.4) * 1000) / 1000
    : Math.round((mm / 25.4) * 100) / 100;
}

export function displayNumberToMm(value: number, unit: BimDisplayUnit): number {
  if (unit === "mm") return value;
  if (unit === "in") return Math.round(value * 25.4 * 1000) / 1000;
  return Math.round(value * 304.8 * 100) / 100;
}

export function formatBimInches(mm: number): string {
  return `${mmToDisplayNumber(mm, "in")}"`;
}

export function replaceUnitParen(label: string, unit: BimDisplayUnit): string {
  return unit === "mm" ? label : label.replace(/\(mm\)/i, `(${unit})`);
}

export interface BimScaleOption {
  readonly denominator: number;
  readonly label: string;
}

const IMPERIAL_ARCH_SCALE_LABELS: Readonly<Record<number, string>> = {
  4: '3" = 1\'-0"',
  8: '1-1/2" = 1\'-0"',
  12: '1" = 1\'-0"',
  16: '3/4" = 1\'-0"',
  24: '1/2" = 1\'-0"',
  32: '3/8" = 1\'-0"',
  48: '1/4" = 1\'-0"',
  64: '3/16" = 1\'-0"',
  96: '1/8" = 1\'-0"',
  192: '1/16" = 1\'-0"',
};

const IMPERIAL_ALL_SCALES = [8, 12, 16, 24, 32, 48, 64, 96, 192] as const;
const IMPERIAL_DETAIL_SCALES = [4, 8, 12, 16, 24] as const;
const METRIC_ALL_SCALES = [10, 20, 25, 50, 100, 200, 500] as const;
const METRIC_DETAIL_SCALES = [10, 20, 25] as const;

export function formatBimScale(scale: number, baseUnit: BaseUnit): string {
  if (isImperialUnit(baseUnit)) {
    return IMPERIAL_ARCH_SCALE_LABELS[scale] ?? ["1", String(scale)].join(":");
  }
  return ["1", String(scale)].join(":");
}

export function bimScaleOptions(
  baseUnit: BaseUnit,
  currentScale?: number,
  mode: "all" | "detail" = "all",
): BimScaleOption[] {
  const imperial = isImperialUnit(baseUnit);
  const presets: readonly number[] = imperial
    ? mode === "detail"
      ? IMPERIAL_DETAIL_SCALES
      : IMPERIAL_ALL_SCALES
    : mode === "detail"
      ? METRIC_DETAIL_SCALES
      : METRIC_ALL_SCALES;
  const opts: BimScaleOption[] = presets.map((denominator) => ({
    denominator,
    label: formatBimScale(denominator, baseUnit),
  }));
  if (
    typeof currentScale === "number" &&
    Number.isFinite(currentScale) &&
    currentScale > 0 &&
    !presets.includes(currentScale)
  ) {
    opts.unshift({ denominator: currentScale, label: formatBimScale(currentScale, baseUnit) });
  }
  return opts;
}

export function defaultNewBimOptions(
  language = "en-US",
  unitSystem: UnitSystemPref = "auto",
): NewBimOptions {
  const defaults = defaultDrawingUnitsFor(language, unitSystem);
  const imperial = isImperialUnit(defaults.baseUnit);
  return {
    projectName: "",
    projectNumber: "",
    lengthType: defaults.lengthType,
    baseUnit: defaults.baseUnit,
    stories: 2,
    floorToFloorMm: imperial ? 3048 : 3200,
    basementEnabled: false,
    gridXCount: 4,
    gridYCount: 3,
    gridSpacingMm: imperial ? 6096 : 5000,
    pocheStyle: "solid",
    trueNorthDeg: 0,
    starterKit: "architectural",
  };
}

export function describeNewBim(o: NewBimOptions): string {
  const kitKey =
    o.starterKit === "structural"
      ? "bim.wizard.kitStruct"
      : o.starterKit === "minimal"
        ? "bim.wizard.kitMinimal"
        : "bim.wizard.kitArch";
  const units = t("newFile.describe.units", {
    format: lengthTypeName(o.lengthType),
    unit: baseUnitName(o.baseUnit),
  });
  return [units, String(o.stories) + " " + t("bim.wizard.stories"), t(kitKey)].join(", ");
}
