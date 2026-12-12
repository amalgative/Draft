import { describe, expect, it } from "vitest";
import {
  DEFAULT_UNITS,
  formatInches,
  hasFootInchForm,
  measurementFormatter,
  type UnitSettings,
} from "./units";
import { defaultDimStyles, type DimOverrides, type DimStyle } from "../scene/dimStyle";
import { makeDimensionFields, type DimType } from "../scene/dimension";
import { measureDimension } from "../dimension/geometry";
import { dimensionPicture } from "../export/dimensionPicture";
import { dimOverrideFields } from "../scene/properties";
import type { Entity } from "../scene/entity";

/**
 * ⛔⛔ **FEET AND INCHES, OR INCHES ONLY — a dimension style's choice** (fix/098,
 * the owner's report of 2026-10-30: *if you are in feet/inches mode you should
 * be able to choose feet/inches or just inches*).
 *
 * The number a dimension prints came from the DRAWING's units alone, so an
 * architectural drawing could only ever say `5'-6 1/2"`. A style now says
 * `footInchForm`, and `66 1/2"` is its other answer.
 *
 * ⚠ 66.5 throughout: over a foot, so the two forms differ, and with a fraction,
 * so the fraction is visibly the drawing's in both.
 */

const ARCH: UnitSettings = { ...DEFAULT_UNITS, lengthType: "architectural", fractionDenominator: 16 };
const ENG: UnitSettings = { ...DEFAULT_UNITS, lengthType: "engineering", decimalPlaces: 2 };
const [STD] = defaultDimStyles() as [DimStyle];
const INCHES: DimStyle = { ...STD, id: "in", name: "Inches", footInchForm: "inches" };

describe("⛔ the formatter: a style's choice, in the drawing's fractions or decimals", () => {
  const fmt = (u: UnitSettings) => measurementFormatter(() => u);

  it("⛔ architectural: feet and inches by default, inches only when the style says so", () => {
    expect(fmt(ARCH)(66.5, STD, "length")).toBe(`5'-6 1/2"`);
    expect(fmt(ARCH)(66.5, INCHES, "length")).toBe(`66 1/2"`);
    // Under a foot, and a whole number of inches: still one mark, no feet.
    expect(fmt(ARCH)(6, INCHES, "length")).toBe(`6"`);
    expect(fmt(ARCH)(-66.5, INCHES, "length")).toBe(`-66 1/2"`);
  });

  it("⛔ engineering: decimal inches — at the style's own places where it has them", () => {
    expect(fmt(ENG)(66.5, STD, "length")).toBe(`5'-6.50"`);
    expect(fmt(ENG)(66.5, INCHES, "length")).toBe(`66.50"`);
    expect(fmt(ENG)(66.5, { ...INCHES, decimalPlaces: 1 }, "length")).toBe(`66.5"`);
  });

  it("⚠ a drawing with no feet ignores it: decimal, fractional, scientific print as they always did", () => {
    for (const lengthType of ["decimal", "fractional", "scientific"] as const) {
      const u = { ...DEFAULT_UNITS, lengthType };
      expect(hasFootInchForm(u), lengthType).toBe(false);
      expect(fmt(u)(66.5, INCHES, "length"), lengthType).toBe(fmt(u)(66.5, STD, "length"));
    }
    expect([hasFootInchForm(ARCH), hasFootInchForm(ENG)]).toEqual([true, true]);
  });

  it("⚠ an angle never sees it", () => {
    expect(fmt(ARCH)(Math.PI / 2, INCHES, "angle")).toBe(fmt(ARCH)(Math.PI / 2, STD, "angle"));
  });

  it("⚠ a style row from before fix/098 — no field at all — prints feet and inches", () => {
    const { footInchForm: _gone, ...old } = INCHES;
    expect(fmt(ARCH)(66.5, old, "length")).toBe(`5'-6 1/2"`);
  });

  it("formatInches agrees with the drawing's own fractions", () => {
    expect(formatInches(66.53125, { ...ARCH, fractionDenominator: 32 })).toBe(`66 17/32"`);
    expect(formatInches(66.53125, { ...ARCH, fractionDenominator: 4 })).toBe(`66 1/2"`);
  });
});

/**
 * ⛔⛔ **EVERY KIND THAT PRINTS A LENGTH**, through the picture every consumer
 * draws from — the screen, the plotter and both writers' `*D` blocks
 * (`dimensionPicture`), with the style RESOLVED: sub-style, then the
 * dimension's own override.
 */
describe("⛔ every dimension kind that prints a length prints in its style's choice", () => {
  const source = (styles: DimStyle[]) => ({
    dimStyle: (id: string) => styles.find((s) => s.id === id) ?? styles[0]!,
    formatMeasurement: measurementFormatter(() => ARCH),
  });
  const O = { x: 0, y: 0 };
  // Each placed so it measures 66.5 (a diameter 133) — over a foot, with a fraction.
  const KINDS: [DimType, ReturnType<typeof makeDimensionFields>][] = [
    ["linear", makeDimensionFields("linear", O, { x: 66.5, y: 0 }, { x: 33, y: 20 }, { axis: "horizontal" })],
    ["aligned", makeDimensionFields("aligned", O, { x: 66.5, y: 0 }, { x: 33, y: 20 })],
    ["radial", makeDimensionFields("radial", { x: 66.5, y: 0 }, { x: 66.5, y: 0 }, { x: 90, y: 0 }, { vertex: O })],
    ["diameter", makeDimensionFields("diameter", { x: 66.5, y: 0 }, { x: -66.5, y: 0 }, { x: 90, y: 0 }, { vertex: O })],
    ["jogged", makeDimensionFields("jogged", { x: 66.5, y: 0 }, { x: 120, y: 30 }, { x: 90, y: 10 }, { vertex: O })],
    ["ordinate", makeDimensionFields("ordinate", { x: 66.5, y: 0 }, O, { x: 66.5, y: 30 }, { axis: "horizontal" })],
    ["arclength", makeDimensionFields("arclength", { x: 66.5, y: 0 }, { x: 0, y: 66.5 }, { x: 70, y: 70 }, { vertex: O })],
  ];

  for (const [kind, fields] of KINDS) {
    it(`⛔ ${kind}`, () => {
      const at = (styleId: string, overrides?: DimOverrides) => {
        const f = { ...fields, styleId, ...(overrides ? { overrides } : {}) };
        const e = { ...f, measurement: measureDimension(f) };
        return { text: dimensionPicture(e, source([STD, INCHES]))!.geometry.text.content, m: e.measurement };
      };
      const feet = at("Standard");
      const inches = at("in");
      expect(feet.m, "the fixture measures over a foot").toBeGreaterThan(12);
      expect(feet.text, "feet and inches").toContain(`'-`);
      expect(inches.text, "inches only").toContain(formatInches(inches.m, ARCH));
      expect(inches.text, "no feet").not.toContain(`'`);
      // ⛔ And the dimension's OWN override, both ways — §8.3's three layers.
      expect(at("Standard", { footInchForm: "inches" }).text).toBe(inches.text);
      expect(at("in", { footInchForm: "feet-and-inches" }).text).toBe(feet.text);
    });
  }

  it("⛔ a SUB-STYLE can vary it for one kind — radius in inches, the rest in feet and inches", () => {
    const style: DimStyle = { ...STD, subStyles: { radial: { footInchForm: "inches" } } };
    const radial = { ...KINDS[2]![1], measurement: 66.5 };
    const linear = { ...KINDS[0]![1], measurement: 66.5 };
    expect(dimensionPicture(radial, source([style]))!.geometry.text.content).toContain(`66 1/2"`);
    expect(dimensionPicture(linear, source([style]))!.geometry.text.content).toContain(`5'-6 1/2"`);
  });

  it("⚠ an angular dimension in an inches-only style still prints its angle", () => {
    const f = makeDimensionFields("angular", { x: 10, y: 0 }, { x: 0, y: 10 }, { x: 8, y: 8 }, { vertex: O, styleId: "in" });
    const e = { ...f, measurement: measureDimension(f) };
    expect(dimensionPicture(e, source([STD, INCHES]))!.geometry.text.content).toBe("90.00°");
  });
});

/** ⛔ The Properties palette's row — offered only where the drawing has feet. */
describe("⛔ the Properties palette offers the choice in a feet-and-inches drawing only", () => {
  const row = (lengthType?: UnitSettings["lengthType"]) =>
    dimOverrideFields(STD, [], lengthType ? { lengthType } : undefined).find((f) => f.labelKey === "prop.footInchForm");

  it("⛔ architectural and engineering: a choice of the two; anything else: no row", () => {
    expect(row("architectural")?.kind).toBe("choice");
    expect(row("engineering")?.kind).toBe("choice");
    expect(row("decimal")).toBeUndefined();
    expect(row()).toBeUndefined();
  });

  it("⛔ it writes an override — and setting the style's own value back rejoins the style", () => {
    const field = row("architectural")!;
    if (field.kind !== "choice") throw new Error("not a choice");
    const dim = { id: "d", ...makeDimensionFields("linear", { x: 0, y: 0 }, { x: 66.5, y: 0 }, { x: 0, y: 5 }) } as unknown as Entity;
    const on = field.set(dim, "inches") as Entity & { overrides?: DimOverrides };
    expect(on.overrides).toEqual({ footInchForm: "inches" });
    expect(field.get(on)).toBe("inches");
    const back = field.set(on, "feet-and-inches") as Entity & { overrides?: DimOverrides };
    expect(back.overrides).toBeUndefined();
    expect(field.set(dim, "yards")).toBeNull();
  });
});
