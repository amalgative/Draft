// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { ACTIVITY_PANELS } from "../../commands/panels";
import { registry } from "../../commands/registry";
import { useSettingsStore } from "../../state/settingsStore";
import { ALL_SETTING_ACTIONS, ALL_SETTING_ROWS, SETTINGS_TREE } from "../settings/settingsSchema";
import { recordSuiteActivity, resetSuiteActivityForTests } from "../../net/suiteActivity";
import { SuiteActivitySection } from "./collab/SuiteActivitySection";
import { CollabPanel } from "./CollabPanel";
import { diffSequenceParams, diffSequenceTable } from "../../commands/annotate/sequenceSyncCommand";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../../commands/session";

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

  it("renders suite activity entries and empty state cleanly", () => {
    resetSuiteActivityForTests();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      act(() => {
        root.render(createElement(SuiteActivitySection));
      });
      expect(host.textContent).toMatch(/No Redline or Sequence|suiteActivity\.empty/);

      act(() => {
        recordSuiteActivity({
          kind: "redline.publish",
          heading: "PUBLISHREDLINE:PR-9",
          detail: "Sheet-A",
          targetRef: "PR-9",
        });
      });
      expect(host.textContent).toContain("PUBLISHREDLINE:PR-9");
      expect(host.textContent).toContain("Sheet-A");
    } finally {
      act(() => {
        root.unmount();
      });
      host.remove();
      resetSuiteActivityForTests();
    }
  });

  it("computes non-mutating Sequence table and parameter diffs for inline preview", () => {
    const drawing = new Drawing("d-seq-preview", "Preview");
    const tDiff = diffSequenceTable(null, {
      roomId: "seq-1",
      sheetId: "s-1",
      title: "Door Schedule",
      columns: [
        { id: "c1", name: "Door", index: 0 },
        { id: "c2", name: "Width", index: 1 },
      ],
      rows: [
        { id: "r1", index: 0 },
        { id: "r2", index: 1 },
      ],
      grid: [["Door", "Width"], ["D1", "900"]],
    });
    expect(tDiff.addedRows).toBe(2);
    expect(tDiff.changedCells).toBe(4);
    const pDiff = diffSequenceParams(drawing, [{ name: "Width", value: 900 }]);
    expect(pDiff.unmatched).toBe(1);
    expect(pDiff.changed).toBe(0);
  });

  it("renders aligned collab grids and compact .collab-btn buttons without raw .btn buttons", () => {
    const drawing = new Drawing("d-collab-ui", "Collab");
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      act(() => {
        root.render(createElement(CollabPanel, { drawing, session }));
      });
      const panel = host.querySelector(".views-panel.collab-panel");
      expect(panel).not.toBeNull();

      const fieldRows = panel!.querySelectorAll(".collab-field-row");
      expect(fieldRows.length).toBe(2);
      for (const row of fieldRows) {
        expect(row.querySelector("input.collab-input")).not.toBeNull();
        expect(row.querySelector("button.collab-btn")).not.toBeNull();
      }

      const grids = panel!.querySelectorAll(".collab-actions");
      expect(grids.length).toBeGreaterThanOrEqual(4);
      expect(panel!.querySelector(".collab-actions--1")).not.toBeNull();
      expect(panel!.querySelector(".collab-actions--2")).not.toBeNull();

      const buttons = [...panel!.querySelectorAll("button")];
      expect(buttons.length).toBeGreaterThanOrEqual(10);
      for (const btn of buttons) {
        expect(btn.classList.contains("collab-btn")).toBe(true);
        expect(btn.classList.contains("btn")).toBe(false);
      }
    } finally {
      act(() => {
        root.unmount();
      });
      host.remove();
    }
  });
});
