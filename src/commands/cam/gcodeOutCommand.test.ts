import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let savedAs: string | null = "/tmp/cut/part.nc";
const written: { path: string; text: string }[] = [];

vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return {
    ...actual,
    pickSaveAs: vi.fn(async () => savedAs),
    writeTextFile: vi.fn(async (path: string, text: string) => {
      written.push({ path, text });
    }),
  };
});

import "../registry";
import { registry } from "../registry";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine, makePolyline } from "../../engine/scene/entity";
import { DEFAULT_UNITS } from "../../engine/units/units";
import { useSettingsStore } from "../../state/settingsStore";

const waitForPrompt = async (session: CommandSession) => {
  for (let i = 0; i < 500 && !session.pendingKind; i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe("GCODEOUT command", () => {
  beforeEach(() => {
    savedAs = "/tmp/cut/part.nc";
    written.length = 0;
    useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS, baseUnit: "millimeters", lengthType: "decimal" });
  });

  afterEach(() => {
    useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS });
  });

  it("prompts through the profile export flow and writes multi-pass G-code with holding tabs", async () => {
    const d = new Drawing("g", "Bracket");
    const plate = makePolyline(
      "plate",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 100, y: 0, bulge: 0 },
        { x: 100, y: 60, bulge: 0 },
        { x: 0, y: 60, bulge: 0 },
      ],
      true,
      "0",
    );
    d.add(plate);
    d.add(makeLine("extra", { x: 200, y: 0 }, { x: 250, y: 0 }, "0"));
    d.setSelection([plate.id]);

    const echoes: string[] = [];
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (t) => echoes.push(t),
    });

    const def = registry.get("cam.gcodeout")!;
    expect(def).toBeDefined();
    const run = session.run(def);
    for (const answer of ["", "0", "4", "2", "600", "2"]) {
      await waitForPrompt(session);
      session.submitText(answer);
    }
    await run;

    expect(written).toHaveLength(1);
    expect(written[0]!.path).toBe("/tmp/cut/part.nc");
    expect(written[0]!.text).toContain("G21 G90 G17");
    expect(written[0]!.text).toContain("G1 Z-2");
    expect(written[0]!.text).toContain("G1 Z-4");
    expect(echoes.join("\n")).toContain("2 passes, 2 tabs");
  });
});
