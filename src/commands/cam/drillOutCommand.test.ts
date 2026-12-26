import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let savedAs: string | null = "/tmp/cut/holes.nc";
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
import { makeCircle } from "../../engine/scene/entity";
import { DEFAULT_UNITS } from "../../engine/units/units";
import { useSettingsStore } from "../../state/settingsStore";

const waitForPrompt = async (session: CommandSession) => {
  for (let i = 0; i < 500 && !session.pendingKind; i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe("DRILLOUT command", () => {
  beforeEach(() => {
    savedAs = "/tmp/cut/holes.ngc";
    written.length = 0;
    useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS, baseUnit: "millimeters", lengthType: "decimal" });
    useSettingsStore.getState().setDrafting({ camPost: "linuxcnc" });
  });

  afterEach(() => {
    useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS });
    useSettingsStore.getState().setDrafting({ camPost: "grbl" });
  });

  it("extracts circle holes and writes canned-cycle peck drill G-code using active post-processor", async () => {
    const d = new Drawing("dr", "Plate");
    d.add(makeCircle("h1", { x: 15, y: 15 }, 3, "0"));
    d.add(makeCircle("h2", { x: 45, y: 15 }, 3, "0"));
    d.setSelection(["h1", "h2"]);

    const echoes: string[] = [];
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (text) => echoes.push(text),
    });

    const def = registry.get("cam.drillout")!;
    expect(def).toBeDefined();
    expect(registry.resolve("drill")?.id).toBe("cam.drillout");

    const run = session.run(def);
    for (const answer of ["6", "2", "300"]) {
      await waitForPrompt(session);
      session.submitText(answer);
    }
    await run;

    expect(written).toHaveLength(1);
    expect(written[0]!.text).toContain("G64 P0.05");
    expect(written[0]!.text).toContain("G83 X15 Y15 Z-6 R2 Q2 F300");
    expect(echoes.length).toBeGreaterThan(0);
  });
});
