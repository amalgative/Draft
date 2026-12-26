import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let savedAs: string | null = "/tmp/cut/pocket.nc";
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
import { makePolyline } from "../../engine/scene/entity";
import { DEFAULT_UNITS } from "../../engine/units/units";
import { useSettingsStore } from "../../state/settingsStore";

const waitForPrompt = async (session: CommandSession) => {
  for (let i = 0; i < 500 && !session.pendingKind; i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe("POCKETOUT command", () => {
  beforeEach(() => {
    savedAs = "/tmp/cut/pocket.nc";
    written.length = 0;
    useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS, baseUnit: "millimeters", lengthType: "decimal" });
  });

  afterEach(() => {
    useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS });
  });

  it("prompts for pocket toolpath options and writes multi-pass concentric G-code", async () => {
    const d = new Drawing("pk", "PocketPart");
    const pocket = makePolyline(
      "p1",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 60, y: 0, bulge: 0 },
        { x: 60, y: 40, bulge: 0 },
        { x: 0, y: 40, bulge: 0 },
      ],
      true,
      "0",
    );
    d.add(pocket);
    d.setSelection([pocket.id]);

    const echoes: string[] = [];
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (t) => echoes.push(t),
    });

    const def = registry.get("cam.pocketout")!;
    expect(def).toBeDefined();
    expect(registry.resolve("pocketout")?.id).toBe("cam.pocketout");

    const run = session.run(def);
    // tol, toolDia=6, stepover=50%, dir=Inside-out, cutDepth=4, stepDown=2, feed=600
    for (const answer of ["", "6", "50", "Inside-out", "4", "2", "600"]) {
      await waitForPrompt(session);
      session.submitText(answer);
    }
    await run;

    expect(written).toHaveLength(1);
    expect(written[0]!.path).toBe("/tmp/cut/pocket.nc");
    expect(written[0]!.text).toContain("Pocket Clearing");
    expect(written[0]!.text).toContain("G1 Z-2");
    expect(written[0]!.text).toContain("G1 Z-4");
    expect(echoes.length).toBeGreaterThan(0);
  });
});
