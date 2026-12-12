import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dimOverrideCommand } from "./dimOverrideCommand";
import { dimStyleCommand } from "./dimCommands";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { useSettingsStore } from "../../state/settingsStore";
import { history } from "../../engine/commands/history";
import { makeDimensionFields } from "../../engine/scene/dimension";
import { DEFAULT_APPEARANCE, type DimensionEntity } from "../../engine/scene/entity";
import type { CommandDef } from "../types";

/**
 * ⛔ **FEET AND INCHES, OR INCHES ONLY, on the command line** (fix/098).
 *
 * DIMSTYLE's Units group asks it — only in a feet-and-inches drawing, where
 * the answer prints differently — and DIMOVERRIDE offers it as one property of
 * the same group, under the same condition. Elsewhere neither asks: a
 * question whose answer changes nothing is one a drafter should not be put to.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const prompts: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {
      const p = session.prompt;
      if (p) prompts.push(p);
    },
    onEcho: () => {},
  });
  return { drawing, session, prompts };
}

async function run(session: CommandSession, def: CommandDef, lines: readonly string[]) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  session.cancel();
  await settle();
  await running;
}

const lengthType = (t: "architectural" | "engineering" | "decimal") => useSettingsStore.getState().setUnits({ lengthType: t });

beforeEach(() => {
  history.clear();
  useSettingsStore.getState().setDrafting({ dimStyle: "Standard" });
});
afterEach(() => useSettingsStore.getState().setUnits(useSettingsStore.getInitialState().units));

describe("⛔ DIMSTYLE Units", () => {
  it("⛔ in an architectural drawing it asks, after the places — and Inches makes the style inches only", async () => {
    lengthType("architectural");
    const h = harness();
    await run(h.session, dimStyleCommand, ["Edit", "Standard", "Units", "Drawing", "Inches", "R", "None", ""]);
    const style = h.drawing.dimStyles()[0]!;
    expect([style.footInchForm, style.prefix, style.decimalPlaces]).toEqual(["inches", "R", null]);
    expect(h.prompts.some((p) => p.startsWith("Lengths in feet and inches, or inches only")), h.prompts.join("\n")).toBe(true);
  });

  it("⛔ and Feet takes it back; Enter keeps what it is", async () => {
    lengthType("engineering");
    const h = harness();
    h.drawing.updateDimStyle("Standard", { footInchForm: "inches" });
    await run(h.session, dimStyleCommand, ["Edit", "Standard", "Units", "Drawing", "", "None", "None", ""]);
    expect(h.drawing.dimStyles()[0]!.footInchForm).toBe("inches");
    await run(h.session, dimStyleCommand, ["Edit", "Standard", "Units", "Drawing", "Feet", "None", "None", ""]);
    expect(h.drawing.dimStyles()[0]!.footInchForm).toBe("feet-and-inches");
  });

  it("⚠ in a decimal drawing it is not asked, and the style keeps what it holds", async () => {
    lengthType("decimal");
    const h = harness();
    h.drawing.updateDimStyle("Standard", { footInchForm: "inches" });
    // The old three answers: places, prefix, suffix — exactly as before fix/098.
    await run(h.session, dimStyleCommand, ["Edit", "Standard", "Units", "3", "R", "mm", ""]);
    const style = h.drawing.dimStyles()[0]!;
    expect([style.decimalPlaces, style.prefix, style.suffix, style.footInchForm]).toEqual([3, "R", "mm", "inches"]);
    expect(h.prompts.some((p) => p.startsWith("Lengths in feet"))).toBe(false);
  });
});

describe("⛔ DIMOVERRIDE Units › Inches", () => {
  function addDim(h: ReturnType<typeof harness>): string {
    const f = makeDimensionFields("linear", { x: 0, y: 0 }, { x: 66.5, y: 0 }, { x: 30, y: 5 }, { axis: "horizontal" });
    const e: DimensionEntity = { id: "dm1", layerId: h.drawing.activeLayer, ...DEFAULT_APPEARANCE, ...f, measurement: 66.5 };
    h.drawing.add(e);
    h.drawing.setSelection(["dm1"]);
    return "dm1";
  }
  const overridesOf = (h: ReturnType<typeof harness>) => (h.drawing.get("dm1") as DimensionEntity).overrides;

  it("⛔ in an architectural drawing it is offered, and sets the one override", async () => {
    lengthType("architectural");
    const h = harness();
    addDim(h);
    await run(h.session, dimOverrideCommand, ["Units", "Inches", "Inches", ""]);
    expect(overridesOf(h)).toEqual({ footInchForm: "inches" });
    // ⚠ Back to the style's value REJOINS the style.
    h.drawing.setSelection(["dm1"]);
    await run(h.session, dimOverrideCommand, ["Units", "Inches", "Feet", ""]);
    expect(overridesOf(h)).toBeUndefined();
  });

  it("⚠ in a decimal drawing it is not offered — `Inches` is no answer to the Units group", async () => {
    lengthType("decimal");
    const h = harness();
    addDim(h);
    await run(h.session, dimOverrideCommand, ["Units", "Inches", "Inches", ""]);
    expect(overridesOf(h)).toBeUndefined();
    expect(h.prompts.some((p) => /Places\/Inches/.test(p))).toBe(false);
    expect(h.prompts.some((p) => /\[Places\/Prefix\/Suffix\]/.test(p)), h.prompts.join("\n")).toBe(true);
  });
});

/**
 * ⛔ **ZERO FEET on the command line** (fix/105): DIMSTYLE asks it straight
 * after feet-and-inches — and not after inches only, which has no feet — and
 * DIMOVERRIDE offers it as `ZeroFeet`, both only in a feet-and-inches drawing.
 */
describe("⛔ DIMSTYLE Units › zero feet", () => {
  it("⛔ Feet, then No: the style shows no zero feet; Yes brings them back", async () => {
    lengthType("architectural");
    const h = harness();
    await run(h.session, dimStyleCommand, ["Edit", "Standard", "Units", "Drawing", "Feet", "No", "None", "None", ""]);
    const style = h.drawing.dimStyles()[0]!;
    expect([style.footInchForm, style.showZeroFeet]).toEqual(["feet-and-inches", false]);
    expect(h.prompts.some((p) => p.startsWith("Show zero feet, as in 0'-6\"")), h.prompts.join("\n")).toBe(true);
    await run(h.session, dimStyleCommand, ["Edit", "Standard", "Units", "Drawing", "Feet", "Yes", "None", "None", ""]);
    expect(h.drawing.dimStyles()[0]!.showZeroFeet).toBe(true);
  });

  it("⚠ after Inches it is not asked — the next answer is the prefix", async () => {
    lengthType("architectural");
    const h = harness();
    await run(h.session, dimStyleCommand, ["Edit", "Standard", "Units", "Drawing", "Inches", "R", "None", ""]);
    const style = h.drawing.dimStyles()[0]!;
    expect([style.footInchForm, style.prefix, style.showZeroFeet]).toEqual(["inches", "R", true]);
    expect(h.prompts.some((p) => p.startsWith("Show zero feet"))).toBe(false);
  });
});

describe("⛔ DIMOVERRIDE Units › ZeroFeet", () => {
  function addDim(h: ReturnType<typeof harness>) {
    const f = makeDimensionFields("linear", { x: 0, y: 0 }, { x: 6, y: 0 }, { x: 3, y: 5 }, { axis: "horizontal" });
    const e: DimensionEntity = { id: "dm1", layerId: h.drawing.activeLayer, ...DEFAULT_APPEARANCE, ...f, measurement: 6 };
    h.drawing.add(e);
    h.drawing.setSelection(["dm1"]);
  }
  const overridesOf = (h: ReturnType<typeof harness>) => (h.drawing.get("dm1") as DimensionEntity).overrides;

  it("⛔ in an architectural drawing: No is the override, Yes rejoins the style", async () => {
    lengthType("architectural");
    const h = harness();
    addDim(h);
    await run(h.session, dimOverrideCommand, ["Units", "ZeroFeet", "No", ""]);
    expect(overridesOf(h)).toEqual({ showZeroFeet: false });
    h.drawing.setSelection(["dm1"]);
    await run(h.session, dimOverrideCommand, ["Units", "ZeroFeet", "Yes", ""]);
    expect(overridesOf(h)).toBeUndefined();
  });

  it("⚠ in a decimal drawing it is not offered", async () => {
    lengthType("decimal");
    const h = harness();
    addDim(h);
    await run(h.session, dimOverrideCommand, ["Units", "ZeroFeet", "No", ""]);
    expect(overridesOf(h)).toBeUndefined();
  });
});

/**
 * ⛔ **A METRIC style's unit on the command line** (fix/105): DIMSTYLE Units
 * asks `mm/cm/m` in a metric drawing, DIMOVERRIDE offers `Unit`; the drawing's
 * own unit is stored as null.
 */
describe("⛔ DIMSTYLE Units › metric unit", () => {
  const metric = () => useSettingsStore.getState().setUnits({ lengthType: "decimal", baseUnit: "millimeters" });

  it("⛔ in a millimeter drawing it asks; cm makes the style centimeters, mm the drawing's own (null)", async () => {
    metric();
    const h = harness();
    await run(h.session, dimStyleCommand, ["Edit", "Standard", "Units", "Drawing", "cm", "None", "None", ""]);
    expect(h.drawing.dimStyles()[0]!.metricUnit).toBe("centimeters");
    expect(h.prompts.some((p) => p.startsWith("Lengths in millimeters, centimeters or meters <mm> [mm/cm/m]")), h.prompts.join("\n")).toBe(true);
    await run(h.session, dimStyleCommand, ["Edit", "Standard", "Units", "Drawing", "mm", "None", "None", ""]);
    expect(h.drawing.dimStyles()[0]!.metricUnit).toBeNull();
  });

  it("⚠ in an inch drawing it is not asked, and the style keeps what it holds", async () => {
    lengthType("decimal");
    const h = harness();
    h.drawing.updateDimStyle("Standard", { metricUnit: "meters" });
    await run(h.session, dimStyleCommand, ["Edit", "Standard", "Units", "3", "R", "mm", ""]);
    const style = h.drawing.dimStyles()[0]!;
    expect([style.decimalPlaces, style.prefix, style.suffix, style.metricUnit]).toEqual([3, "R", "mm", "meters"]);
  });
});

describe("⛔ DIMOVERRIDE Units › Unit", () => {
  function addDim(h: ReturnType<typeof harness>) {
    const f = makeDimensionFields("linear", { x: 0, y: 0 }, { x: 1200, y: 0 }, { x: 600, y: 50 }, { axis: "horizontal" });
    const e: DimensionEntity = { id: "dm1", layerId: h.drawing.activeLayer, ...DEFAULT_APPEARANCE, ...f, measurement: 1200 };
    h.drawing.add(e);
    h.drawing.setSelection(["dm1"]);
  }
  const overridesOf = (h: ReturnType<typeof harness>) => (h.drawing.get("dm1") as DimensionEntity).overrides;

  it("⛔ in a millimeter drawing: cm is the override, mm rejoins the style", async () => {
    useSettingsStore.getState().setUnits({ lengthType: "decimal", baseUnit: "millimeters" });
    const h = harness();
    addDim(h);
    await run(h.session, dimOverrideCommand, ["Units", "Unit", "cm", ""]);
    expect(overridesOf(h)).toEqual({ metricUnit: "centimeters" });
    h.drawing.setSelection(["dm1"]);
    await run(h.session, dimOverrideCommand, ["Units", "Unit", "mm", ""]);
    expect(overridesOf(h)).toBeUndefined();
  });

  it("⚠ in an inch drawing it is not offered", async () => {
    lengthType("decimal");
    const h = harness();
    addDim(h);
    await run(h.session, dimOverrideCommand, ["Units", "Unit", "cm", ""]);
    expect(overridesOf(h)).toBeUndefined();
  });
});
