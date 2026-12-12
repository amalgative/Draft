import { afterEach, describe, expect, it } from "vitest";
import { unitsCommand } from "./unitsCommand";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { useSettingsStore } from "../../state/settingsStore";
import { DEFAULT_PRECISION, DEFAULT_UNITS } from "../../engine/units/units";
import type { CommandDef } from "../types";

/**
 * ⛔ **UNITS NewDefaults** (fix/106): the command that owns Settings › New
 * drawings. It writes the drafter's preferences and leaves the open drawing's
 * units alone — and `D` still means Decimal.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const prompts: string[] = [];
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {
      if (session.prompt) prompts.push(session.prompt);
    },
    onEcho: (t) => echoes.push(t),
  });
  return { session, prompts, echoes };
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

afterEach(() => {
  useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS });
  useSettingsStore.getState().setDrafting({
    precisionMillimeters: DEFAULT_PRECISION.millimeters,
    precisionCentimeters: DEFAULT_PRECISION.centimeters,
    precisionMeters: DEFAULT_PRECISION.meters,
    precisionInchFraction: DEFAULT_PRECISION.inchFraction,
    precisionInchDecimals: DEFAULT_PRECISION.inchDecimals,
  });
});

describe("⛔ UNITS NewDefaults", () => {
  it("⛔ walks the five and writes them; the open drawing's units do not move", async () => {
    const h = harness();
    await run(h.session, unitsCommand, ["NewDefaults", "2", "3", "4", "128", "1"]);
    const d = useSettingsStore.getState().drafting;
    expect([d.precisionMillimeters, d.precisionCentimeters, d.precisionMeters, d.precisionInchFraction, d.precisionInchDecimals]).toEqual([2, 3, 4, 128, 1]);
    expect(useSettingsStore.getState().units).toEqual(DEFAULT_UNITS);
    expect(h.prompts.some((p) => p.startsWith("Decimal places for new millimeter drawings <0>")), h.prompts.join("\n")).toBe(true);
    expect(h.echoes.some((e) => e.startsWith("New drawings will start with these."))).toBe(true);
  });

  it("⚠ a fraction that is not one of the seven is refused; Enter keeps each", async () => {
    const h = harness();
    await run(h.session, unitsCommand, ["NewDefaults", "", "", "", "3", "64", ""]);
    const d = useSettingsStore.getState().drafting;
    expect([d.precisionMillimeters, d.precisionInchFraction, d.precisionInchDecimals]).toEqual([0, 64, 4]);
  });

  it("⚠ D still means Decimal — NewDefaults did not steal its letter", async () => {
    useSettingsStore.getState().setUnits({ lengthType: "architectural" });
    const h = harness();
    await run(h.session, unitsCommand, ["D"]);
    expect(useSettingsStore.getState().units.lengthType).toBe("decimal");
  });
});
