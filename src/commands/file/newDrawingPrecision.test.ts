import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newFileCommand } from "./templateCommands";
import { defaultNewFileOptions, unitsFor, type NewFileOptions } from "./newFileOptions";
import { serveNewFile } from "../../ui/newFileRequest";
import { activeDocument, addDocument, resetDocuments, serveDocuments, unitsOf, type DraftDocument } from "../../state/documents";
import { Drawing, createDrawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import { historyFor } from "../../engine/commands/historyFor";
import type { CommandContext } from "../types";
import { precisionDefaults, useSettingsStore } from "../../state/settingsStore";
import {
  DEFAULT_PRECISION,
  DEFAULT_UNITS,
  INCH_FRACTIONS,
  measurementFormatter,
  withPrecisionDefaults,
  type UnitSettings,
} from "../../engine/units/units";
import { defaultDimStyles, type DimStyle } from "../../engine/scene/dimStyle";
import { deserialize, serialize } from "../../io/amdr";

/**
 * ⛔⛔ **THE PRECISION A NEW DRAWING STARTS WITH, the drafter's own** (fix/106,
 * the owner's requests of 2026-10-30: *"re metric yes, and add a user setting
 * for how many they want"*, *"for imperial there should also be a user setting
 * for accuracy"*).
 *
 * A new millimetre drawing printed `1200.0000`: every new drawing took
 * `DEFAULT_UNITS`' four places. NEW now takes the drawing's precision from the
 * drafter's settings for its kind — and changes nothing already open or saved.
 */
const [STD] = defaultDimStyles() as [DimStyle];
const fmt = (u: UnitSettings) => measurementFormatter(() => u);

function docOf(drawing: Drawing): DraftDocument {
  return { drawing, session: new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} }) };
}
const contextFor = (doc: DraftDocument): CommandContext =>
  ({ drawing: doc.drawing, versions: doc.session.versions, history: historyFor(doc.drawing), echo: () => {} }) as unknown as CommandContext;
const shellFactory = () => docOf(createDrawing(undefined, false, undefined, useSettingsStore.getState().units.baseUnit));

async function runNew(o: Partial<NewFileOptions>) {
  const first = activeDocument() ?? addDocument(docOf(new Drawing("first", "First")));
  const off = serveDocuments(shellFactory);
  const offNew = serveNewFile((resolve) => resolve({ ...defaultNewFileOptions(), ...o }));
  try {
    await newFileCommand.run(contextFor(first));
  } finally {
    offNew();
    off();
  }
  const made = activeDocument()!.drawing;
  expect(made, "NEW did not open a document").not.toBe(first.drawing);
  return made;
}

beforeEach(() => resetDocuments());
afterEach(() => {
  useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS });
  useSettingsStore.getState().setDrafting(precisionSettings(DEFAULT_PRECISION));
});

/** The five settings fields, from a `PrecisionDefaults`. */
function precisionSettings(p: typeof DEFAULT_PRECISION) {
  return {
    precisionMillimeters: p.millimeters,
    precisionCentimeters: p.centimeters,
    precisionMeters: p.meters,
    precisionInchFraction: p.inchFraction,
    precisionInchDecimals: p.inchDecimals,
  };
}

describe("⛔ the defaults", () => {
  it("⛔ metric 0, 1, 3 as the owner asked; imperial exactly what new drawings already got", () => {
    expect(DEFAULT_PRECISION).toEqual({ millimeters: 0, centimeters: 1, meters: 3, inchFraction: 16, inchDecimals: 4 });
    expect([DEFAULT_PRECISION.inchFraction, DEFAULT_PRECISION.inchDecimals]).toEqual([DEFAULT_UNITS.fractionDenominator, DEFAULT_UNITS.decimalPlaces]);
    expect(precisionDefaults(useSettingsStore.getInitialState().drafting)).toEqual(DEFAULT_PRECISION);
    expect(INCH_FRACTIONS).toEqual([2, 4, 8, 16, 32, 64, 128]);
  });
});

describe("⛔ withPrecisionDefaults: the kind of drawing picks the setting", () => {
  const P = { millimeters: 0, centimeters: 2, meters: 5, inchFraction: 128, inchDecimals: 3 };
  const of = (lengthType: UnitSettings["lengthType"], baseUnit: UnitSettings["baseUnit"]) =>
    withPrecisionDefaults({ ...DEFAULT_UNITS, lengthType, baseUnit }, P);

  it("⛔ metric: the decimal places of its own unit", () => {
    expect([of("decimal", "millimeters").decimalPlaces, of("decimal", "centimeters").decimalPlaces, of("decimal", "meters").decimalPlaces]).toEqual([0, 2, 5]);
  });

  it("⛔ architectural and fractional: the smallest fraction; engineering and decimal inches: the inch places", () => {
    expect(of("architectural", "inches").fractionDenominator).toBe(128);
    expect(of("fractional", "inches").fractionDenominator).toBe(128);
    expect(of("engineering", "inches").decimalPlaces).toBe(3);
    expect(of("decimal", "inches").decimalPlaces).toBe(3);
    expect(of("decimal", "feet").decimalPlaces).toBe(3);
    // ⚠ Engineering prints feet and decimal INCHES whatever its base unit says.
    expect(of("engineering", "unitless").decimalPlaces).toBe(3);
    expect(of("engineering", "millimeters").decimalPlaces).toBe(3);
  });

  it("⚠ only the field that kind uses moves; unitless is the app's own", () => {
    expect(of("architectural", "inches").decimalPlaces).toBe(DEFAULT_UNITS.decimalPlaces);
    expect(of("decimal", "millimeters").fractionDenominator).toBe(DEFAULT_UNITS.fractionDenominator);
    expect(of("decimal", "unitless")).toEqual({ ...DEFAULT_UNITS, baseUnit: "unitless" });
  });

  it("⚠ an impossible value a hand-edited settings file made falls back to the default", () => {
    const bad = { ...P, millimeters: 9, inchFraction: 3, inchDecimals: 1.5 };
    expect(withPrecisionDefaults({ ...DEFAULT_UNITS, baseUnit: "millimeters" }, bad).decimalPlaces).toBe(0);
    expect(withPrecisionDefaults({ ...DEFAULT_UNITS, lengthType: "architectural" }, bad).fractionDenominator).toBe(16);
    expect(withPrecisionDefaults(DEFAULT_UNITS, bad).decimalPlaces).toBe(4);
  });

  it("⚠ unitsFor without the settings is what it always was", () => {
    expect(unitsFor({ ...defaultNewFileOptions(), lengthType: "decimal", baseUnit: "millimeters" }).decimalPlaces).toBe(DEFAULT_UNITS.decimalPlaces);
  });
});

describe("⛔⛔ NEW makes the drawing in the drafter's precision; its default style prints in it", () => {
  it("⛔ a new millimeter drawing's 1200 prints 1200 — the readout's precision too", async () => {
    const made = await runNew({ lengthType: "decimal", baseUnit: "millimeters" });
    const u = unitsOf(made);
    expect(u.decimalPlaces).toBe(0);
    expect(fmt(u)(1200, made.dimStyle("Standard"), "length")).toBe("1200");
    expect(made.dimStyle("Standard").decimalPlaces, "the default style FOLLOWS the drawing").toBeNull();
  });

  it("⛔ changed to 2, the NEXT new drawing prints 1200.00 — and the one already open does not move", async () => {
    const before = await runNew({ lengthType: "decimal", baseUnit: "millimeters" });
    useSettingsStore.getState().setDrafting({ precisionMillimeters: 2 });
    const after = await runNew({ lengthType: "decimal", baseUnit: "millimeters" });
    expect(fmt(unitsOf(after))(1200, STD, "length")).toBe("1200.00");
    expect(unitsOf(before).decimalPlaces, "a drawing already open keeps its own").toBe(0);
    expect(fmt(unitsOf(before))(1200, STD, "length")).toBe("1200");
  });

  it("⛔ centimeters and meters take theirs", async () => {
    expect(unitsOf(await runNew({ lengthType: "decimal", baseUnit: "centimeters" })).decimalPlaces).toBe(1);
    expect(fmt(unitsOf(await runNew({ lengthType: "decimal", baseUnit: "meters" })))(1.2, STD, "length")).toBe("1.200");
  });

  it("⛔ default new drawing uses architectural format with 1/16\" precision", async () => {
    const def = await runNew({});
    expect(unitsOf(def).lengthType).toBe("architectural");
    expect(unitsOf(def).fractionDenominator).toBe(16);
    expect(fmt(unitsOf(def))(66.53125, STD, "length")).toBe(`5'-6 9/16"`);
  });

  it("⛔ architectural at 1/16 prints 66.53125\" as 5'-6 9/16\"; at 1/128, 5'-6 17/32\"", async () => {
    const arch = await runNew({ lengthType: "architectural" });
    expect(unitsOf(arch).fractionDenominator).toBe(16);
    expect(fmt(unitsOf(arch))(66.53125, STD, "length")).toBe(`5'-6 9/16"`);
    useSettingsStore.getState().setDrafting({ precisionInchFraction: 128 });
    const fine = await runNew({ lengthType: "architectural" });
    expect(fmt(unitsOf(fine))(66.53125, STD, "length")).toBe(`5'-6 17/32"`);
    expect(fmt(unitsOf(fine))(66.5078125, STD, "length")).toBe(`5'-6 65/128"`);
  });

  it("⛔ engineering and decimal inches take the inch places", async () => {
    useSettingsStore.getState().setDrafting({ precisionInchDecimals: 2 });
    expect(fmt(unitsOf(await runNew({ lengthType: "engineering" })))(66.5, STD, "length")).toBe(`5'-6.50"`);
    expect(fmt(unitsOf(await runNew({ lengthType: "decimal", baseUnit: "inches" })))(66.5, STD, "length")).toBe("66.50");
  });
});

describe("⛔ saved work keeps what it has", () => {
  it("⛔ a drawing saved at four places opens at four, whatever the settings say", () => {
    const d = new Drawing("d", "D");
    const saved = JSON.parse(JSON.stringify(serialize(d, { ...DEFAULT_UNITS, baseUnit: "millimeters", decimalPlaces: 4 })));
    useSettingsStore.getState().setDrafting({ precisionMillimeters: 0 });
    expect(deserialize(saved, "d2").units.decimalPlaces).toBe(4);
  });

  it("⚠ a style with its own precision keeps it in a new drawing", async () => {
    const made = await runNew({ lengthType: "decimal", baseUnit: "millimeters" });
    expect(fmt(unitsOf(made))(1200, { ...STD, decimalPlaces: 3 }, "length")).toBe("1200.000");
  });
});
