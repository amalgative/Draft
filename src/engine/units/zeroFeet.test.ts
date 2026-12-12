import { describe, expect, it } from "vitest";
import { DEFAULT_UNITS, formatLength, measurementFormatter, type UnitSettings } from "./units";
import { defaultDimStyles, type DimOverrides, type DimStyle } from "../scene/dimStyle";
import { makeDimensionFields } from "../scene/dimension";
import { measureDimension } from "../dimension/geometry";
import { dimensionPicture } from "../export/dimensionPicture";
import { dimOverrideFields } from "../scene/properties";
import type { Entity } from "../scene/entity";

/**
 * ⛔⛔ **ZERO FEET, a dimension style's toggle** (fix/105, the owner's choice of
 * 2026-10-30): on (the default) a length under a foot reads `0'-6"`, as every
 * dimension always has; off it reads `6"` — the reference application's
 * `DIMZIN` 3, which the corpus's feet-and-inches styles all use.
 */
const ARCH: UnitSettings = { ...DEFAULT_UNITS, lengthType: "architectural", fractionDenominator: 16 };
const ENG: UnitSettings = { ...DEFAULT_UNITS, lengthType: "engineering", decimalPlaces: 2 };
const [STD] = defaultDimStyles() as [DimStyle];
const NOZERO: DimStyle = { ...STD, id: "nz", name: "NoZero", showZeroFeet: false };
const fmt = (u: UnitSettings) => measurementFormatter(() => u);

describe("⛔ the formatter", () => {
  it("⛔ architectural: 0'-6\" by default, 6\" with zero feet off — and a foot or more is unchanged", () => {
    expect(STD.showZeroFeet).toBe(true);
    expect(fmt(ARCH)(6, STD, "length")).toBe(`0'-6"`);
    expect(fmt(ARCH)(6, NOZERO, "length")).toBe(`6"`);
    expect(fmt(ARCH)(6.5, NOZERO, "length")).toBe(`6 1/2"`);
    expect(fmt(ARCH)(-6, NOZERO, "length")).toBe(`-6"`);
    expect(fmt(ARCH)(66, NOZERO, "length")).toBe(`5'-6"`);
    // ⚠ Zero INCHES stay shown either way — the corpus's styles show them.
    expect(fmt(ARCH)(60, NOZERO, "length")).toBe(`5'-0"`);
  });

  it("⚠ decided after the carry: 11.99\" at 1/2\" is a whole foot either way", () => {
    const halves = { ...ARCH, fractionDenominator: 2 };
    expect(fmt(halves)(11.99, NOZERO, "length")).toBe(`1'-0"`);
  });

  it("⛔ engineering too", () => {
    expect(fmt(ENG)(6, STD, "length")).toBe(`0'-6.00"`);
    expect(fmt(ENG)(6, NOZERO, "length")).toBe(`6.00"`);
  });

  it("⚠ inches only, decimal drawings, angles and an old row (no field) are untouched", () => {
    expect(fmt(ARCH)(6, { ...NOZERO, footInchForm: "inches" }, "length")).toBe(`6"`);
    expect(fmt(DEFAULT_UNITS)(6, NOZERO, "length")).toBe(fmt(DEFAULT_UNITS)(6, STD, "length"));
    expect(fmt(ARCH)(Math.PI / 2, NOZERO, "angle")).toBe(fmt(ARCH)(Math.PI / 2, STD, "angle"));
    const { showZeroFeet: _gone, ...old } = NOZERO;
    expect(fmt(ARCH)(6, old, "length")).toBe(`0'-6"`);
    // formatLength's own default is unchanged for every other caller.
    expect(formatLength(6, ARCH)).toBe(`0'-6"`);
  });

  it("⛔ through the picture, with the dimension's own override both ways", () => {
    const source = { dimStyle: (id: string) => (id === "nz" ? NOZERO : STD), formatMeasurement: fmt(ARCH) };
    const text = (styleId: string, overrides?: DimOverrides) => {
      const f = { ...makeDimensionFields("linear", { x: 0, y: 0 }, { x: 6, y: 0 }, { x: 3, y: 4 }, { axis: "horizontal", styleId }), ...(overrides ? { overrides } : {}) };
      return dimensionPicture({ ...f, measurement: measureDimension(f) }, source)!.geometry.text.content;
    };
    expect([text("Standard"), text("nz")]).toEqual([`0'-6"`, `6"`]);
    expect([text("Standard", { showZeroFeet: false }), text("nz", { showZeroFeet: true })]).toEqual([`6"`, `0'-6"`]);
  });
});

describe("⛔ the Properties palette's toggle — a feet-and-inches drawing's alone", () => {
  const row = (lengthType?: UnitSettings["lengthType"]) =>
    dimOverrideFields(STD, [], lengthType ? { lengthType } : undefined).find((f) => f.labelKey === "prop.zeroFeet");

  it("⛔ a toggle in architectural and engineering; no row elsewhere", () => {
    expect(row("architectural")?.kind).toBe("toggle");
    expect(row("engineering")?.kind).toBe("toggle");
    expect(row("decimal")).toBeUndefined();
  });

  it("⛔ off is an override; on again rejoins the style", () => {
    const field = row("architectural")!;
    if (field.kind !== "toggle") throw new Error("not a toggle");
    const dim = { id: "d", ...makeDimensionFields("linear", { x: 0, y: 0 }, { x: 6, y: 0 }, { x: 0, y: 5 }) } as unknown as Entity;
    expect(field.get(dim)).toBe(true);
    const off = field.set(dim, false) as Entity & { overrides?: DimOverrides };
    expect([off.overrides, field.get(off)]).toEqual([{ showZeroFeet: false }, false]);
    expect((field.set(off, true) as Entity & { overrides?: DimOverrides }).overrides).toBeUndefined();
  });
});
