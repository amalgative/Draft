import { describe, expect, it } from "vitest";
import {
  DEFAULT_UNITS,
  hasMetricUnit,
  measurementFormatter,
  metricFactor,
  metricUnitForFactor,
  metricUnitShown,
  metricUnitStored,
  type UnitSettings,
} from "./units";
import { defaultDimStyles, type DimOverrides, type DimStyle } from "../scene/dimStyle";
import { makeDimensionFields, type DimType } from "../scene/dimension";
import { measureDimension } from "../dimension/geometry";
import { dimensionPicture } from "../export/dimensionPicture";
import { dimOverrideFields } from "../scene/properties";
import type { Entity } from "../scene/entity";

/**
 * ⛔⛔ **A METRIC drawing's dimension style chooses its unit** (fix/105, the
 * owner's request of 2026-10-30: *for metric dims, you should be able to set
 * mm, cm, etc as default*). A 1200 mm length prints 1200 in millimetres, 120 in
 * centimetres, 1.2 in metres; `null` — the default — is the drawing's own.
 * No symbol is printed: Draft's decimal lengths never carry one.
 */
const MM: UnitSettings = { ...DEFAULT_UNITS, lengthType: "decimal", baseUnit: "millimeters", decimalPlaces: 0 };
const CM: UnitSettings = { ...MM, baseUnit: "centimeters" };
const [STD] = defaultDimStyles() as [DimStyle];
const IN_CM: DimStyle = { ...STD, id: "cm", name: "Cm", metricUnit: "centimeters" };
const IN_M: DimStyle = { ...STD, id: "m", name: "M", metricUnit: "meters", decimalPlaces: 1 };
const fmt = (u: UnitSettings) => measurementFormatter(() => u);

describe("⛔ the formatter", () => {
  it("⛔ 1200 mm: 1200, 120 in centimeters, 1.2 in meters (the style's places)", () => {
    expect(STD.metricUnit).toBeNull();
    expect(fmt(MM)(1200, STD, "length")).toBe("1200");
    expect(fmt(MM)(1200, IN_CM, "length")).toBe("120");
    expect(fmt(MM)(1200, IN_M, "length")).toBe("1.2");
  });

  it("⛔ from a centimeter drawing the other way: 120 cm is 1200 in millimeters", () => {
    expect(fmt(CM)(120, { ...STD, metricUnit: "millimeters" }, "length")).toBe("1200");
    expect(fmt(CM)(120, IN_CM, "length")).toBe("120");
  });

  it("⚠ no other drawing sees it: inches, unitless, feet and inches — and angles never", () => {
    for (const u of [DEFAULT_UNITS, { ...MM, baseUnit: "unitless" as const }, { ...MM, lengthType: "architectural" as const }]) {
      expect(hasMetricUnit(u)).toBe(false);
      expect(fmt(u)(1200, IN_CM, "length")).toBe(fmt(u)(1200, STD, "length"));
    }
    expect(fmt(MM)(Math.PI / 2, IN_CM, "angle")).toBe(fmt(MM)(Math.PI / 2, STD, "angle"));
    const { metricUnit: _gone, ...old } = IN_CM;
    expect(fmt(MM)(1200, old, "length"), "a row from before fix/105").toBe("1200");
  });

  it("⛔ the helpers: factor, shown, stored (the drawing's own is null), and back from a factor", () => {
    expect([metricFactor(MM, "centimeters"), metricFactor(MM, "meters"), metricFactor(CM, "millimeters"), metricFactor(MM, null)]).toEqual([0.1, 0.001, 10, 1]);
    expect([metricUnitShown(MM, null), metricUnitShown(MM, "meters")]).toEqual(["millimeters", "meters"]);
    expect([metricUnitStored(MM, "millimeters"), metricUnitStored(MM, "centimeters")]).toEqual([null, "centimeters"]);
    expect([metricUnitForFactor("millimeters", 0.1), metricUnitForFactor("millimeters", 0.001), metricUnitForFactor("millimeters", 1)]).toEqual(["centimeters", "meters", null]);
    expect([metricUnitForFactor("meters", 1000), metricUnitForFactor("centimeters", 0.01)]).toEqual(["millimeters", "meters"]);
    expect([metricUnitForFactor("millimeters", 0.5), metricUnitForFactor("inches", 0.1)]).toEqual([undefined, undefined]);
  });
});

describe("⛔ every kind that prints a length, through the picture, with overrides", () => {
  const source = { dimStyle: (id: string) => [STD, IN_CM].find((s) => s.id === id) ?? STD, formatMeasurement: fmt(MM) };
  const O = { x: 0, y: 0 };
  const KINDS: [DimType, ReturnType<typeof makeDimensionFields>][] = [
    ["linear", makeDimensionFields("linear", O, { x: 1200, y: 0 }, { x: 600, y: 200 }, { axis: "horizontal" })],
    ["aligned", makeDimensionFields("aligned", O, { x: 1200, y: 0 }, { x: 600, y: 200 })],
    ["radial", makeDimensionFields("radial", { x: 1200, y: 0 }, { x: 1200, y: 0 }, { x: 1500, y: 0 }, { vertex: O })],
    ["diameter", makeDimensionFields("diameter", { x: 1200, y: 0 }, { x: -1200, y: 0 }, { x: 1500, y: 0 }, { vertex: O })],
    ["ordinate", makeDimensionFields("ordinate", { x: 1200, y: 0 }, O, { x: 1200, y: 300 }, { axis: "horizontal" })],
  ];
  for (const [kind, fields] of KINDS) {
    it(`⛔ ${kind}`, () => {
      const text = (styleId: string, overrides?: DimOverrides) => {
        const f = { ...fields, styleId, ...(overrides ? { overrides } : {}) };
        const e = { ...f, measurement: measureDimension(f) };
        return { t: dimensionPicture(e, source)!.geometry.text.content, m: e.measurement };
      };
      const mm = text("Standard");
      expect(mm.t).toContain(mm.m.toFixed(0));
      expect(text("cm").t).toContain((mm.m / 10).toFixed(0));
      expect(text("Standard", { metricUnit: "centimeters" }).t).toBe(text("cm").t);
      // ⚠ An override of NULL — the drawing's own — wins over the style's centimeters.
      expect(text("cm", { metricUnit: null }).t).toBe(mm.t);
    });
  }
});

describe("⛔ the Properties palette row — a metric drawing's alone", () => {
  const row = (u?: { lengthType: UnitSettings["lengthType"]; baseUnit: UnitSettings["baseUnit"] }, style: DimStyle = STD) =>
    dimOverrideFields(style, [], u).find((f) => f.labelKey === "prop.metricUnit");
  const dim = { id: "d", ...makeDimensionFields("linear", { x: 0, y: 0 }, { x: 1200, y: 0 }, { x: 0, y: 5 }) } as unknown as Entity;

  it("⛔ offered in a metric decimal drawing; not in inches, not in feet and inches", () => {
    expect(row(MM)?.kind).toBe("choice");
    expect(row(DEFAULT_UNITS)).toBeUndefined();
    expect(row({ lengthType: "architectural", baseUnit: "millimeters" })).toBeUndefined();
  });

  it("⛔ choosing centimeters is the override; the drawing's own millimeters rejoins as null", () => {
    const field = row(MM)!;
    if (field.kind !== "choice") throw new Error("not a choice");
    expect(field.get(dim)).toBe("millimeters");
    const cm = field.set(dim, "centimeters") as Entity & { overrides?: DimOverrides };
    expect([cm.overrides, field.get(cm)]).toEqual([{ metricUnit: "centimeters" }, "centimeters"]);
    expect((field.set(cm, "millimeters") as Entity & { overrides?: DimOverrides }).overrides).toBeUndefined();
    expect(field.set(dim, "inches")).toBeNull();
  });

  it("⚠ over a CENTIMETER style, the drawing's own is an override of null — and the row shows it", () => {
    const field = row(MM, IN_CM)!;
    if (field.kind !== "choice") throw new Error("not a choice");
    const own = field.set(dim, "millimeters") as Entity & { overrides?: DimOverrides };
    expect(own.overrides).toEqual({ metricUnit: null });
    expect(field.get(own)).toBe("millimeters");
  });
});
