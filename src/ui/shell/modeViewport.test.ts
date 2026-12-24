import { afterEach, describe, expect, it, vi } from "vitest";
import type { DockviewApi } from "dockview";
import { Drawing } from "../../engine/scene/drawing";
import { MODEL_SPACE } from "../../engine/scene/layout";
import { getLightingState, resetLightingStateForTests } from "../../engine/render3d/lightingRig";
import { bus } from "../../ipc/bus";
import { useSettingsStore } from "../../state/settingsStore";
import { SPLIT_3D_PANEL_ID, syncModeViewport } from "./modeViewport";

function fakeDock(docId: string) {
  const open = new Map<string, { id: string; api: { close: () => void } }>();
  const makeEntry = (id: string) => ({
    id,
    api: {
      close: () => {
        open.delete(id);
      },
    },
  });
  open.set(docId, makeEntry(docId));
  const api = {
    get panels() {
      return [...open.values()];
    },
    getPanel: (id: string) => open.get(id),
    addPanel: (opts: { id: string }) => {
      open.set(opts.id, makeEntry(opts.id));
      return open.get(opts.id);
    },
  } as unknown as DockviewApi;
  return { api, open };
}

describe("syncModeViewport", () => {
  afterEach(() => {
    resetLightingStateForTests();
    useSettingsStore.getState().setDrafting({ workspaceAutoViewport: true, lightingPreset: "draft" });
    vi.restoreAllMocks();
  });

  it("opens 2D/3D split for modeling3d & bim, paper space for sheets, and full 3D PBR for render", () => {
    const drawing = new Drawing("doc-mv", "MV");
    const { api, open } = fakeDock(drawing.id);
    const events: string[] = [];
    const off = bus.on("pane:mode", ({ mode }) => events.push(mode));

    syncModeViewport({ api, drawing, prevMode: "drafting", nextMode: "modeling3d" });
    expect(open.has(SPLIT_3D_PANEL_ID)).toBe(true);
    expect(events).toEqual(["2d"]);

    syncModeViewport({ api, drawing, prevMode: "modeling3d", nextMode: "sheets" });
    expect(open.has(SPLIT_3D_PANEL_ID)).toBe(false);
    expect(drawing.activeSpace).not.toBe(MODEL_SPACE);
    expect(events[events.length - 1]).toBe("sheets");

    syncModeViewport({ api, drawing, prevMode: "sheets", nextMode: "specs" });
    expect(drawing.activeSpace).toBe(MODEL_SPACE);
    expect(open.has(SPLIT_3D_PANEL_ID)).toBe(false);
    expect(events[events.length - 1]).toBe("specs");

    syncModeViewport({ api, drawing, prevMode: "specs", nextMode: "render" });
    expect(drawing.activeSpace).toBe(MODEL_SPACE);
    expect(open.has(SPLIT_3D_PANEL_ID)).toBe(false);
    expect(events[events.length - 1]).toBe("render");
    expect(getLightingState().preset).toBe("studio");
    expect(useSettingsStore.getState().drafting.lightingPreset).toBe("studio");

    syncModeViewport({ api, drawing, prevMode: "render", nextMode: "bim" });
    expect(open.has(SPLIT_3D_PANEL_ID)).toBe(true);

    syncModeViewport({ api, drawing, prevMode: "bim", nextMode: "cam" });
    expect(open.has(SPLIT_3D_PANEL_ID)).toBe(false);
    expect(events[events.length - 1]).toBe("cam");

    syncModeViewport({ api, drawing, prevMode: "cam", nextMode: "coordination" });
    expect(open.has(SPLIT_3D_PANEL_ID)).toBe(false);
    expect(events[events.length - 1]).toBe("coordination");

    syncModeViewport({ api, drawing, prevMode: "coordination", nextMode: "site" });
    expect(open.has(SPLIT_3D_PANEL_ID)).toBe(false);
    expect(events[events.length - 1]).toBe("site");

    syncModeViewport({ api, drawing, prevMode: "site", nextMode: "millwork" });
    expect(open.has(SPLIT_3D_PANEL_ID)).toBe(false);
    expect(events[events.length - 1]).toBe("millwork");

    syncModeViewport({ api, drawing, prevMode: "millwork", nextMode: "mep" });
    expect(open.has(SPLIT_3D_PANEL_ID)).toBe(false);
    expect(events[events.length - 1]).toBe("mep");

    off();
  });

  it("is a no-op when workspaceAutoViewport is disabled", () => {
    useSettingsStore.getState().setDrafting({ workspaceAutoViewport: false });
    const drawing = new Drawing("doc-mv2", "MV2");
    const { api, open } = fakeDock(drawing.id);
    syncModeViewport({ api, drawing, prevMode: "drafting", nextMode: "modeling3d" });
    expect(open.has(SPLIT_3D_PANEL_ID)).toBe(false);
    expect(drawing.activeSpace).toBe(MODEL_SPACE);
  });
});
