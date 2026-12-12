import { describe, expect, it } from "vitest";
import {
  applyPlotStyle,
  effectivePlotStyle,
  monochromeTable,
  screenColor,
  type PlotStyleTable,
} from "./plotStyle";
import type { ResolvedAppearance } from "./appearance";
import { linetypeByName } from "./linetype";

const SOLID = linetypeByName("Continuous")!;
const DASHED = linetypeByName("Dashed")!;
// Guards the linetype tests against passing vacuously: with a `?? SOLID`
// fallback, a missing "Dashed" would make "overrides the linetype" assert
// SOLID === SOLID and prove nothing.
if (!DASHED || DASHED === SOLID) throw new Error("test fixture: Dashed must exist and differ");

const look = (over: Partial<ResolvedAppearance> = {}): ResolvedAppearance => ({
  color: "#ff0000",
  lineweight: 0.35,
  linetype: SOLID,
  transparency: 0,
  ...over,
});

const table: PlotStyleTable = {
  name: "Issue",
  default: { name: "Default", color: "#000000" },
  styles: [
    { name: "Heavy", lineweight: 0.7 },
    { name: "Faint", screening: 50 },
    { name: "Hidden", plot: false },
    { name: "Dashed", linetype: "Dashed" },
  ],
};

describe("effectivePlotStyle", () => {
  it("returns nothing without a table — a layout with none plots as it looks", () => {
    expect(effectivePlotStyle(undefined, "Heavy")).toBeUndefined();
  });

  it("falls back to the table default when nothing is assigned", () => {
    expect(effectivePlotStyle(table, undefined)?.name).toBe("Default");
  });

  it("prefers the layer's style over the default", () => {
    expect(effectivePlotStyle(table, "Heavy")?.name).toBe("Heavy");
  });

  it("prefers the entity's style over the layer's", () => {
    // Not reachable from the UI yet (§14 gap 8) — specified and honoured now so
    // that adding the editing surface later changes no existing behaviour.
    expect(effectivePlotStyle(table, "Heavy", "Faint")?.name).toBe("Faint");
  });

  it("falls through to the default when a name does not exist", () => {
    expect(effectivePlotStyle(table, "NoSuchStyle")?.name).toBe("Default");
  });

  it("returns nothing when a table has no default and nothing matches", () => {
    const bare: PlotStyleTable = { name: "Bare", styles: [] };
    expect(effectivePlotStyle(bare, "Heavy")).toBeUndefined();
  });
});

describe("applyPlotStyle", () => {
  it("passes the appearance through untouched with no style", () => {
    expect(applyPlotStyle(look(), undefined)).toEqual(look());
  });

  it("returns null when the style suppresses plotting", () => {
    expect(applyPlotStyle(look(), { name: "Hidden", plot: false })).toBeNull();
  });

  it("overrides only what it sets — colour left alone by a weight-only style", () => {
    // The independence rule from §13.1b, mirroring ByLayer in §7.1. A style
    // that forced unset properties to some default would make "Heavy" also
    // silently repaint everything.
    const r = applyPlotStyle(look(), { name: "Heavy", lineweight: 0.7 });
    /**
     * ⚠⚠ **`look({ lineweight })` rather than a literal, and the literal is
     * what caught `transparency`.** A hand-written expectation names the fields
     * that existed when it was written, so it fails the day a fourth is added —
     * loudly, which is right — and the tempting repair is to append the new
     * field to the literal, which retires the guard for the fifth. Comparing
     * against the FIXTURE with one override says "everything else unchanged"
     * once and keeps saying it.
     */
    expect(r).toEqual(look({ lineweight: 0.7 }));
  });

  it("overrides colour without touching lineweight", () => {
    const r = applyPlotStyle(look(), { name: "Black", color: "#000000" });
    expect(r?.color).toBe("#000000");
    expect(r?.lineweight).toBe(0.35);
  });

  it("overrides the linetype by name", () => {
    const r = applyPlotStyle(look(), { name: "Dashed", linetype: "Dashed" });
    expect(r?.linetype).toEqual(DASHED);
  });

  it("keeps the object's linetype when the named one does not exist", () => {
    // Losing the dashes is a visible, correctable wrongness; dropping the line
    // would not be.
    const r = applyPlotStyle(look(), { name: "Bad", linetype: "NoSuchLinetype" });
    expect(r?.linetype).toEqual(SOLID);
  });

  it("screens the STYLE's colour, not the object's", () => {
    // Order matters: a style that both recolours and screens must screen what it
    // plots, not what it replaced.
    const r = applyPlotStyle(look(), { name: "S", color: "#000000", screening: 50 });
    expect(r?.color).toBe("#808080");
  });
});

describe("screenColor", () => {
  it("leaves a colour untouched at 100%", () => {
    expect(screenColor("#3366cc", 100)).toBe("#3366cc");
  });

  it("blends halfway to white at 50%", () => {
    expect(screenColor("#000000", 50)).toBe("#808080");
  });

  it("reaches white at 0%", () => {
    expect(screenColor("#000000", 0)).toBe("#ffffff");
  });

  it("expands three-digit hex", () => {
    expect(screenColor("#000", 50)).toBe("#808080");
  });

  it("clamps out-of-range percentages", () => {
    expect(screenColor("#000000", 150)).toBe("#000000");
    expect(screenColor("#000000", -20)).toBe("#ffffff");
  });

  it("returns an unparseable colour UNSCREENED rather than guessing", () => {
    // Plotting at full strength is wrong in a visible, correctable way; blending
    // an unknown value toward white could erase it.
    expect(screenColor("rebeccapurple", 50)).toBe("rebeccapurple");
  });
});

describe("the seeded Monochrome table", () => {
  it("forces black through its default alone", () => {
    const t = monochromeTable();
    const style = effectivePlotStyle(t, undefined);
    expect(applyPlotStyle(look(), style)?.color).toBe("#000000");
  });

  it("leaves lineweights alone", () => {
    // Monochrome is about ink, not weight. A table that also flattened weights
    // would silently destroy the line hierarchy of every drawing it touched.
    const style = effectivePlotStyle(monochromeTable(), undefined);
    expect(applyPlotStyle(look(), style)?.lineweight).toBe(0.35);
  });
});
