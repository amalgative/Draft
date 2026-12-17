import { describe, expect, it } from "vitest";
import { defaultDrawingUnitsFor, resolveUnitSystem, unitSettingsForLanguage } from "./unitSystem";
import { DEFAULT_PRECISION, DEFAULT_UNITS } from "./units";
import { defaultNewFileOptions } from "../../commands/file/newFileOptions";

describe("unitSystem — Metric default outside en-US", () => {
  it("resolves en-US to imperial and non-en-US locales to metric under auto", () => {
    expect(resolveUnitSystem("en-US", "auto")).toBe("imperial");
    for (const tag of [
      "en-GB",
      "fr-FR",
      "de-DE",
      "es-ES",
      "it-IT",
      "nl-NL",
      "pt-BR",
      "ja-JP",
      "zh-CN",
      "zh-TW",
      "ko-KR",
      "ar-SA",
      "pl-PL",
      "sv-SE",
      "nb-NO",
      "da-DK",
      "tr-TR",
      "vi-VN",
      "hi-IN",
      "he-IL",
    ]) {
      expect(resolveUnitSystem(tag, "auto"), tag).toBe("metric");
      expect(defaultDrawingUnitsFor(tag, "auto"), tag).toEqual({
        lengthType: "decimal",
        baseUnit: "millimeters",
      });
    }
    expect(defaultDrawingUnitsFor("en-US", "auto")).toEqual({
      lengthType: "architectural",
      baseUnit: "inches",
    });
  });

  it("honours explicit imperial or metric overrides regardless of language", () => {
    expect(defaultDrawingUnitsFor("fr-FR", "imperial")).toEqual({
      lengthType: "architectural",
      baseUnit: "inches",
    });
    expect(defaultDrawingUnitsFor("en-US", "metric")).toEqual({
      lengthType: "decimal",
      baseUnit: "millimeters",
    });
  });

  it("computes precision-aware UnitSettings and NewFileOptions defaults", () => {
    const mm = unitSettingsForLanguage(DEFAULT_UNITS, "ja-JP", "auto", DEFAULT_PRECISION);
    expect(mm.baseUnit).toBe("millimeters");
    expect(mm.lengthType).toBe("decimal");
    expect(mm.decimalPlaces).toBe(DEFAULT_PRECISION.millimeters);

    expect(defaultNewFileOptions()).toMatchObject({ lengthType: "architectural", baseUnit: "inches" });
    expect(defaultNewFileOptions("de-DE", "auto")).toMatchObject({
      lengthType: "decimal",
      baseUnit: "millimeters",
    });
  });
});
