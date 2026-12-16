import { describe, expect, it } from "vitest";
import { ACTIVITY_PANELS } from "../../commands/panels";
import { registry } from "../../commands/registry";
import { useSettingsStore } from "../../state/settingsStore";
import { ALL_SETTING_ACTIONS, ALL_SETTING_ROWS, SETTINGS_TREE } from "../settings/settingsSchema";

describe("Collaboration panel registration & Settings overhaul", () => {
  it("registers the shipped Collaboration panel with unique icon and COLLAB aliases", () => {
    const def = ACTIVITY_PANELS.find((p) => p.id === "collab");
    expect(def).toBeDefined();
    expect(def?.icon).toBe("collaboration");
    expect(def?.stage).toBe("shipped");
    expect(registry.resolve("collabpanel")?.id).toBe("panel.collab");
    expect(registry.resolve("collab")?.id).toBe("panel.collab");
  });

  it("moves non-mouse rows out of Interface > Mouse and keeps zoomSpeed", () => {
    const iface = SETTINGS_TREE.find((g) => g.group === "Interface");
    const mouse = iface?.subs.find((s) => s.sub === "Mouse");
    expect(mouse?.rows.map((r) => r.key)).toEqual(["zoomSpeed"]);
  });

  it("adds Collaboration and AI & Plugins groups with their actions", () => {
    const groups = SETTINGS_TREE.map((g) => g.group);
    expect(groups).toContain("Collaboration");
    expect(groups).toContain("AI & Plugins");

    const rowKeys = new Set(ALL_SETTING_ROWS.map((r) => r.key));
    for (const k of [
      "baseUnit",
      "lengthType",
      "angleType",
      "workingFolder",
      "templatesFolder",
      "dxfVersion",
      "camKerf",
      "textSingleLine",
      "ribbonShowLabels",
      "ribbonMinimized",
      "propBarShowAll",
      "sheetPanelAuto",
      "trimAcrossPlanes",
      "mcpBridgeUrl",
      "pluginFolder",
      "collabServerUrl",
      "collabDisplayName",
      "collabAutoCheckpoint",
      "collabShowCursors",
    ]) {
      expect(rowKeys.has(k), `missing setting row ${k}`).toBe(true);
    }

    const actions = new Set(ALL_SETTING_ACTIONS.map((a) => a.command));
    for (const cmd of [
      "SERVERAUTH",
      "COLLABPANEL",
      "DRAFTSPACE",
      "SHARE",
      "VCOMPACT",
      "AIKEY",
      "AIACCESS",
      "ASSISTANT",
      "PLUGINS",
      "ELEV",
      "LIMITS",
      "SETTINGSRELOAD",
      "STYLE",
      "DIMSTYLE",
      "LTSCALE",
      "WSRESET",
      "MACRO",
    ]) {
      expect(actions.has(cmd), `missing setting action ${cmd}`).toBe(true);
    }
  });

  it("defaults and updates collaboration preferences in settingsStore", () => {
    const initial = useSettingsStore.getInitialState().drafting;
    expect(initial.collabServerUrl).toBe("");
    expect(initial.collabDisplayName).toBe("");
    expect(initial.collabAutoCheckpoint).toBe(false);
    expect(initial.collabShowCursors).toBe(true);

    useSettingsStore.getState().setDrafting({
      collabServerUrl: "https://sync.example.com",
      collabDisplayName: "drafter-1",
      collabAutoCheckpoint: true,
      collabShowCursors: false,
    });
    const next = useSettingsStore.getState().drafting;
    expect(next.collabServerUrl).toBe("https://sync.example.com");
    expect(next.collabDisplayName).toBe("drafter-1");
    expect(next.collabAutoCheckpoint).toBe(true);
    expect(next.collabShowCursors).toBe(false);

    useSettingsStore.getState().setDrafting({
      collabServerUrl: initial.collabServerUrl,
      collabDisplayName: initial.collabDisplayName,
      collabAutoCheckpoint: initial.collabAutoCheckpoint,
      collabShowCursors: initial.collabShowCursors,
    });
  });
});
