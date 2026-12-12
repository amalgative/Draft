import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { viewPresetCommand } from "./viewPreset";
import { bus } from "../../ipc/bus";
import {
  resetCurrentView,
  setCurrentView,
  setCurrentWindow,
} from "../../engine/render3d/currentView";
import { PRESET_VIEWS } from "../../engine/render3d/views";
import { useSettingsStore } from "../../state/settingsStore";
import { WORLD_UCS } from "../../engine/scene/ucs";
import type { NamedView } from "../../engine/scene/namedView";
import { PAPER_SIZES } from "../../engine/scene/layout";

/**
 * VIEW at the command line (spec.md §16.4, §14 gap 3).
 *
 * Driven headlessly with no pane and no renderer, which is what the split
 * between `currentView` and the panes buys: the panes PUBLISH a camera and the
 * command reads it, so what a view records can be tested by publishing one.
 */

function harness() {
  const drawing = new Drawing("d1", "Drawing1");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  return { drawing, session, log };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function drive(session: CommandSession, script: string[]) {
  for (const line of script) {
    await settle();
    session.submitText(line);
  }
  await settle();
}

let restored: NamedView[] = [];
let offRestore = () => {};

beforeEach(() => {
  resetCurrentView();
  restored = [];
  offRestore = bus.on("view:restore", (v) => restored.push(v));
  useSettingsStore.getState().setDrafting({ visualStyle: "wireframe" });
});
afterEach(() => offRestore());

describe("VIEW Save", () => {
  it("records the 2D window when no 3D pane has published one", () => {
    // §16.1: the 2D pane IS a top view of the same world, so a view saved
    // without a 3D pane needs no special direction — it has the top one.
    setCurrentWindow({ centre: { x: 12, y: -4 }, halfHeight: 33 });
    const { drawing, session } = harness();
    return (async () => {
      const running = session.run(viewPresetCommand);
      await drive(session, ["Save", "Plan"]);
      await running;

      const v = drawing.views.get("Plan")!;
      expect(v.target.x).toBe(12);
      expect(v.target.y).toBe(-4);
      expect(v.halfHeight).toBe(33);
      expect(v.elevation).toBeCloseTo(PRESET_VIEWS.top.elevation, 9);
    })();
  });

  it("prefers the 3D pane's camera while it is open, and drops it when it closes", async () => {
    setCurrentWindow({ centre: { x: 12, y: -4 }, halfHeight: 33 });
    setCurrentView({
      azimuth: PRESET_VIEWS.sw.azimuth,
      elevation: PRESET_VIEWS.sw.elevation,
      halfHeight: 8,
      target: { x: 1, y: 2, z: 3 },
    });
    const { drawing, session } = harness();
    const running = session.run(viewPresetCommand);
    await drive(session, ["Save", "Iso"]);
    await running;
    expect(drawing.views.get("Iso")!.target.z).toBe(3);
    expect(drawing.views.get("Iso")!.halfHeight).toBe(8);

    // The pane closes: what a view records falls back to the 2D window, rather
    // than an orientation from a pane nobody is looking at any more.
    setCurrentView(null);
    const again = session.run(viewPresetCommand);
    await drive(session, ["Save", "After"]);
    await again;
    expect(drawing.views.get("After")!.halfHeight).toBe(33);
    expect(drawing.views.get("After")!.target.z).toBe(0);
  });

  it("records the UCS and the visual style, not just the camera", async () => {
    // A restore that put the camera back and left the drafter in a different
    // frame with a different style has not restored the view they saved.
    const { drawing, session } = harness();
    drawing.setUcs({ name: "Roof", origin: { x: 4, y: 5, z: 0 }, normal: { x: 0, y: 0, z: 1 }, angle: 0.3 });
    useSettingsStore.getState().setDrafting({ visualStyle: "shaded" });
    const running = session.run(viewPresetCommand);
    await drive(session, ["Save", "Roof view"]);
    await running;

    const v = drawing.views.get("Roof view")!;
    expect(v.ucs.name).toBe("Roof");
    expect(v.ucs.angle).toBeCloseTo(0.3, 9);
    expect(v.visualStyle).toBe("shaded");
  });

  it("says when it REPLACED an existing view rather than added one", async () => {
    const { drawing, session, log } = harness();
    for (const _ of [0, 1]) {
      const running = session.run(viewPresetCommand);
      await drive(session, ["Save", "Plan"]);
      await running;
    }
    expect(drawing.views.size).toBe(1);
    expect(log.join("\n")).toContain('Replaced view "Plan"');
  });

  it("saves NOTHING when the name prompt is answered with Enter", async () => {
    // The command line trims, so whitespace and Enter are the same input — the
    // name prompt offers no default, and a request with no default cancels.
    // `viewNameProblem` still guards the API, which `namedView.test.ts` covers;
    // what matters here is that a cancelled Save leaves no unnamed view behind.
    const { drawing, session } = harness();
    const running = session.run(viewPresetCommand);
    await drive(session, ["Save", "   "]);
    await running;
    expect(drawing.views.size).toBe(0);
  });
});

describe("VIEW Restore", () => {
  const saved = async () => {
    const h = harness();
    setCurrentWindow({ centre: { x: 12, y: -4 }, halfHeight: 33 });
    h.drawing.setUcs({ name: "Roof", origin: { x: 4, y: 5, z: 0 }, normal: { x: 0, y: 0, z: 1 }, angle: 0.3 });
    useSettingsStore.getState().setDrafting({ visualStyle: "shaded" });
    const running = h.session.run(viewPresetCommand);
    await drive(h.session, ["Save", "Plan"]);
    await running;
    // Move everything away from what was saved.
    h.drawing.setUcs(WORLD_UCS);
    useSettingsStore.getState().setDrafting({ visualStyle: "wireframe" });
    return h;
  };

  it("puts back the UCS, the visual style and the camera", async () => {
    const { drawing, session } = await saved();
    const running = session.run(viewPresetCommand);
    await drive(session, ["Restore", "Plan"]);
    await running;

    expect(drawing.ucs.current.name).toBe("Roof");
    expect(useSettingsStore.getState().drafting.visualStyle).toBe("shaded");
    // The camera goes to the PANES, which own it — the command publishes.
    expect(restored).toHaveLength(1);
    expect(restored[0].halfHeight).toBe(33);
  });

  it("REFUSES a view of another space rather than switching underneath", async () => {
    // Restoring a sheet's view while in the model would move a camera the
    // drafter is not looking at and leave them somewhere they did not ask to be.
    const { drawing, session, log } = await saved();
        // ⚠ `ISO_A3`, not `A3` — which is NOT a key, so this passed `undefined` as
    // a paper size and nothing noticed. `layoutCommands.test.ts` documents that
    // exact trap; this file fell into it anyway.
    const sheet = drawing.addLayout("Sheet 1", PAPER_SIZES.ISO_A3.size);
    drawing.views.save({ ...drawing.views.get("Plan")!, name: "OnSheet", space: sheet.id });

    const running = session.run(viewPresetCommand);
    await drive(session, ["Restore", "OnSheet"]);
    await running;
    expect(restored).toHaveLength(0);
    expect(log.join("\n")).toContain("Sheet 1");
  });

  it("says when the 2D pane can only take HALF of a view", async () => {
    // The 2D pane is a fixed top view (§3.1), so an isometric restores its
    // window there and not its direction. Reporting it beats leaving a drafter
    // to notice that half of what they restored did nothing.
    const { session, log } = await saved();
    setCurrentView({
      azimuth: PRESET_VIEWS.se.azimuth,
      elevation: PRESET_VIEWS.se.elevation,
      halfHeight: 8,
      target: { x: 0, y: 0, z: 0 },
    });
    let running = session.run(viewPresetCommand);
    await drive(session, ["Save", "Iso"]);
    await running;

    running = session.run(viewPresetCommand);
    await drive(session, ["Restore", "Iso"]);
    await running;
    expect(log.join("\n")).toContain("only its window applies");

    running = session.run(viewPresetCommand);
    await drive(session, ["Restore", "Plan"]);
    await running;
    // The top-down one says nothing of the sort — there is nothing to drop.
    expect(log.slice(-1)[0]).toBe('Restored "Plan".');
  });

  it("refuses a name that is not a saved view", async () => {
    const { session } = await saved();
    const running = session.run(viewPresetCommand);
    await drive(session, ["Restore", "Nope", "Plan"]);
    await running;
    expect(restored).toHaveLength(1);
    expect(restored[0].name).toBe("Plan");
  });

  it("reports when there is nothing saved at all", async () => {
    const { session, log } = harness();
    const running = session.run(viewPresetCommand);
    await drive(session, ["Restore"]);
    await running;
    expect(log.join("\n")).toContain("No named views have been saved");
  });
});

describe("VIEW Rename, Delete and ?", () => {
  const withTwo = async () => {
    const h = harness();
    for (const name of ["Plan", "Detail"]) {
      const running = h.session.run(viewPresetCommand);
      await drive(h.session, ["Save", name]);
      await running;
    }
    return h;
  };

  it("renames, and refuses a collision", async () => {
    const { drawing, session, log } = await withTwo();
    let running = session.run(viewPresetCommand);
    await drive(session, ["Rename", "Plan", "Overall"]);
    await running;
    expect(drawing.views.get("Overall")).not.toBeNull();
    expect(drawing.views.get("Plan")).toBeNull();

    running = session.run(viewPresetCommand);
    await drive(session, ["Rename", "Overall", "Detail"]);
    await running;
    expect(log.join("\n")).toContain("already exists");
    expect(drawing.views.size).toBe(2);
  });

  it("deletes one and leaves the other", async () => {
    const { drawing, session } = await withTwo();
    const running = session.run(viewPresetCommand);
    await drive(session, ["Delete", "Plan"]);
    await running;
    expect(drawing.views.size).toBe(1);
    expect(drawing.views.get("Detail")).not.toBeNull();
  });

  it("lists by the PRESET's name where the direction is one", async () => {
    // "Top" tells a drafter more than two angles in radians ever will.
    const { session, log } = await withTwo();
    const running = session.run(viewPresetCommand);
    await drive(session, ["?"]);
    await running;
    const said = log.join("\n");
    // ⚠ Was `"2 named view(s):"`. The parenthesised `s` was a refusal to choose
    // a form, and this assertion was PINNING it — migrating the string moved its
    // guard, which is why the change failed here rather than passing silently.
    expect(said).toContain("2 named views:");
    expect(said).toContain("Top");
  });

  it("says the presets are still there when nothing is saved", async () => {
    const { session, log } = harness();
    const running = session.run(viewPresetCommand);
    await drive(session, ["?"]);
    await running;
    expect(log.join("\n")).toContain("presets are always available");
  });
});

describe("the ten presets still work", () => {
  it("emits the preset and says which", async () => {
    const seen: string[] = [];
    const off = bus.on("view3d:preset", (p) => seen.push(p.view));
    const { session, log } = harness();
    const running = session.run(viewPresetCommand);
    await drive(session, ["SW"]);
    await running;
    off();
    expect(seen).toEqual(["sw"]);
    expect(log.join("\n")).toContain("SW Isometric");
  });
});
