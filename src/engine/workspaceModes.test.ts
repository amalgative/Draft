import { afterEach, describe, expect, it } from "vitest";
import {
  BUILTIN_WORKSPACE_MODES,
  availableWorkspaceModes,
  defaultModeForDocKind,
  findWorkspaceMode,
  isModeCompatible,
  registerWorkspaceMode,
  ribbonTabsForMode,
  unregisterWorkspaceMode,
  workspaceMode,
  workspaceModes,
} from "./workspaceModes";
import { COMMAND_CATEGORIES } from "../commands/categories";

afterEach(() => {
  unregisterWorkspaceMode("mep-test");
});

describe("workspaceModes", () => {
  it("exposes all six built-in workflow modes with valid ribbon tabs", () => {
    const ids = BUILTIN_WORKSPACE_MODES.map((m) => m.id);
    expect(ids).toEqual([
      "drafting",
      "modeling3d",
      "bim",
      "cam",
      "sheets",
      "render",
      "coordination",
      "millwork",
      "site",
      "mep",
      "specs",
    ]);
    for (const m of BUILTIN_WORKSPACE_MODES) {
      expect(m.ribbonTabs.length).toBeGreaterThan(0);
      expect(m.ribbonTabs).toContain(m.defaultRibbonTab);
      for (const tab of m.ribbonTabs) {
        expect(COMMAND_CATEGORIES).toContain(tab);
      }
    }
  });

  it("enables all six built-in workflow modes in availableWorkspaceModes", () => {
    const avail = availableWorkspaceModes().map((m) => m.id);
    expect(avail).toEqual([
      "drafting",
      "modeling3d",
      "bim",
      "cam",
      "sheets",
      "render",
      "coordination",
      "millwork",
      "site",
      "mep",
      "specs",
    ]);
  });

  it("enforces document-kind compatibility per mode", () => {
    expect(isModeCompatible("drafting", "amdr")).toBe(true);
    expect(isModeCompatible("drafting", "amsys")).toBe(true);
    expect(isModeCompatible("drafting", "ambd")).toBe(false);
    expect(isModeCompatible("cam", "amdr")).toBe(true);
    expect(isModeCompatible("cam", "amsys")).toBe(false);
    expect(isModeCompatible("sheets", "ambd")).toBe(true);
    expect(isModeCompatible("render", "ambd")).toBe(true);
    expect(defaultModeForDocKind("amdr")).toBe("drafting");
    expect(defaultModeForDocKind("amsys")).toBe("drafting");
  });

  it("filters ribbon tabs by mode unless showAllTabs is true", () => {
    expect(ribbonTabsForMode("cam", false, COMMAND_CATEGORIES)).toEqual(["Draw", "Modify", "CAM", "Output"]);
    expect(ribbonTabsForMode("modeling3d", false, COMMAND_CATEGORIES)).toContain("Model");
    expect(ribbonTabsForMode("modeling3d", false, COMMAND_CATEGORIES)).toContain("Surfaces");
    expect(ribbonTabsForMode("drafting", true, COMMAND_CATEGORIES)).toEqual(COMMAND_CATEGORIES);
  });

  it("allows registering and unregistering extension workspace modes", () => {
    registerWorkspaceMode({
      id: "mep-test",
      labelKey: "workspace.mode.drafting",
      shortLabelKey: "workspace.mode.drafting.short",
      descriptionKey: "workspace.mode.drafting.desc",
      defaultDocKind: "ambd",
      compatibleDocKinds: ["ambd"],
      ribbonTabs: ["Structure"],
      defaultRibbonTab: "Structure",
      defaultPanels: ["properties"],
      keyContext: "modeBim",
      aliasPriority: "bim",
      available: true,
    });
    expect(findWorkspaceMode("mep-test")?.id).toBe("mep-test");
    expect(workspaceModes().some((m) => m.id === "mep-test")).toBe(true);
    expect(() => registerWorkspaceMode(BUILTIN_WORKSPACE_MODES[0]!)).toThrow();
    expect(unregisterWorkspaceMode("mep-test")).toBe(true);
    expect(workspaceMode("nonexistent-mode").id).toBe("drafting");
  });
});
