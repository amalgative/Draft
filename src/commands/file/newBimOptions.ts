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
