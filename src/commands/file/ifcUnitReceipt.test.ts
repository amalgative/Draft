import { afterEach, describe, expect, it, vi } from "vitest";
import { IFC_WALLS } from "../../io/__fixtures__/ifc";

vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  // ⚠ Every path reads as the millimetre walls model — the receipt is the subject.
  return { ...actual, readTextFile: vi.fn(async () => IFC_WALLS) };
});

import { useSettingsStore } from "../../state/settingsStore";
import { importFormatFor } from "./importFormats";
import { Drawing } from "../../engine/scene/drawing";
import { History } from "../../engine/commands/history";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";
import type { CommandDef } from "../types";

/**
 * ⚠ **The IFC unit receipt writes its units as words in a sentence.** It took
 * `baseUnitName()` — the capitalised form the New Drawing dropdown shows — and
 * said *"This model is drawn in Millimeters. Draft has converted it to
 * Inches."*, as STEP's did, while the 3DM receipt said *"millimeters"* (the
 * 0.6.4 drive test). `stepImportReporting.test.ts` holds STEP's half.
 */

type Said = { text: string; severity?: string };

async function importing(drawingUnit: "inches" | "millimeters"): Promise<Said[]> {
  useSettingsStore.setState((st) => ({ units: { ...st.units, baseUnit: drawingUnit } }));
  const said: Said[] = [];
  let n = 0;
  const ctx = {
    drawing: new Drawing("d", "D"),
    history: new History(),
    nextId: () => `i${++n}`,
    echo: (text: string, severity?: string) => said.push({ text, severity }),
  } as unknown as Parameters<CommandDef["run"]>[0];
  await importFormatFor("ifc")!.importFrom(ctx, "walls.ifc");
  return said;
}

afterEach(() => resetLanguageSource());

describe("⚠ the IFC unit receipt", () => {
  it("names both units in lower case", async () => {
    const said = await importing("inches");
    expect(said.map((s) => s.text)).toContain(
      "This model is drawn in millimeters. Draft has converted it to inches.",
    );
  });

  it("and in French", async () => {
    setLanguageSource(() => "fr-FR");
    const said = await importing("inches");
    expect(said.map((s) => s.text)).toContain(
      "Cette maquette est dessinée en millimètres. Draft l'a convertie en pouces.",
    );
  });
});
