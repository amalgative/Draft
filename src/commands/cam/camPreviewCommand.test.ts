import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../registry";
import { registry } from "../registry";
import { CommandSession } from "../session";
import { clearCamPreview, getCamPreview } from "../../engine/cam/camPreviewStore";
import { Drawing } from "../../engine/scene/drawing";
import { makeCircle, makePolyline } from "../../engine/scene/entity";
import { DEFAULT_UNITS } from "../../engine/units/units";
import { useSettingsStore } from "../../state/settingsStore";

const waitForPrompt = async (session: CommandSession) => {
  for (let i = 0; i < 500 && !session.pendingKind; i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe("CAMPREVIEW command", () => {
  beforeEach(() => {
    clearCamPreview();
    useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS, baseUnit: "millimeters", lengthType: "decimal" });
  });

  afterEach(() => {
    clearCamPreview();
    useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS });
  });

  it("populates transient CAM preview for Profile and Pocket modes and clears on Clear", async () => {
    const d = new Drawing("pv", "Preview");
    const box = makePolyline(
      "box",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 80, y: 0, bulge: 0 },
        { x: 80, y: 50, bulge: 0 },
        { x: 0, y: 50, bulge: 0 },
      ],
      true,
      "0",
    );
    const hole = makeCircle("hole", { x: 40, y: 25 }, 8, "0");
    d.add(box);
    d.add(hole);
    d.setSelection([box.id, hole.id]);

    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });

    const def = registry.get("cam.preview")!;
    expect(def).toBeDefined();
    expect(registry.resolve("campreview")?.id).toBe("cam.preview");

    // 1. Profile preview
    const runProfile = session.run(def);
    await waitForPrompt(session);
    session.submitText("Profile");
    await runProfile;

    const prof = getCamPreview();
    expect(prof).not.toBeNull();
    expect(prof!.mode).toBe("profile");
    expect(prof!.paths).toHaveLength(2);
    expect(prof!.leadIns.length).toBeGreaterThan(0);
    expect(prof!.rapids.length).toBe(1);

    // 2. Pocket preview
    const runPocket = session.run(def);
    for (const answer of ["Pocket", "6", "50"]) {
      await waitForPrompt(session);
      session.submitText(answer);
    }
    await runPocket;

    const pocket = getCamPreview();
    expect(pocket).not.toBeNull();
    expect(pocket!.mode).toBe("pocket");
    expect(pocket!.paths.length).toBeGreaterThan(2);
    expect(pocket!.paths.every((p) => p.role === "pocket")).toBe(true);

    // 3. Drill preview
    const runDrill = session.run(def);
    await waitForPrompt(session);
    session.submitText("Drill");
    await runDrill;
    const drill = getCamPreview();
    expect(drill).not.toBeNull();
    expect(drill!.mode).toBe("drill");
    expect(drill!.drillPoints).toHaveLength(1);

    // 4. Clear preview
    const runClear = session.run(def);
    await waitForPrompt(session);
    session.submitText("Clear");
    await runClear;
    expect(getCamPreview()).toBeNull();
  });
});
