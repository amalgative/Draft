// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Ribbon } from "./Ribbon";
import { menuBar } from "./menu";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { COMMAND_GROUPS } from "../commands/groups";
import { useSettingsStore } from "../state/settingsStore";
import { addDocument, resetDocuments } from "../state/documents";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

if (typeof globalThis.ResizeObserver === "undefined") {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

function mountBimRibbon(): HTMLElement {
  const drawing = new Drawing("bim-ribbon-doc", "BimRibbon");
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  addDocument({
    drawing,
    session,
  });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<Ribbon session={session} />));
  const bimTab = [...host.querySelectorAll<HTMLButtonElement>("button.ribbon-tab")].find(
    (b) => b.textContent === "BIM",
  )!;
  act(() => bimTab.click());
  return host;
}

beforeEach(() => {
  useSettingsStore.getState().setDrafting({
    showAllRibbonTabs: true,
    ribbonMinimized: false,
    hiddenRibbon: { tools: [], groups: [] },
    collapsedRibbon: [],
    ribbonOrder: { groups: [], tools: [] },
  });
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
  resetDocuments();
});

describe("BIM ribbon sub-categories and cascading submenus", () => {
  it("renders 5 BIM sub-categories and switches visible panels cleanly", () => {
    const el = mountBimRibbon();
    const subBar = el.querySelector('[data-testid="ribbon-bim-subcategories"]');
    expect(subBar).not.toBeNull();

    const subTabs = [...subBar!.querySelectorAll<HTMLButtonElement>("button.ribbon-subtab")];
    expect(subTabs.map((b) => b.textContent)).toEqual([
      "Build",
      "Spaces & Structure",
      "Documentation",
      "Coord & Specs",
      "All Menus",
    ]);

    const panelTitles = () => {
      const strip = [...el.querySelectorAll(".ribbon-panels > .ribbon-panel")].map((p) =>
        (p.querySelector(".ribbon-panel-title, .ribbon-collapsed-label")?.textContent ?? "").trim(),
      );
      const more = el.querySelector(".ribbon-more")?.getAttribute("title");
      return [...strip, ...(more ? more.split(", ") : [])];
    };

    expect(panelTitles()).toEqual(["Datum", "Walls & Openings", "Floors & Roofs"]);

    act(() => subTabs[1]!.click());
    expect(panelTitles()).toEqual(["Circulation & Massing", "Structure"]);

    act(() => subTabs[2]!.click());
    expect(panelTitles()).toEqual(["Views & Callouts", "Sheets & Tags"]);

    act(() => subTabs[3]!.click());
    expect(panelTitles()).toEqual(["Phasing & Coordination", "IFC Exchange", "Specs"]);
  });

  it("shows all 10 BIM groups as collapsed submenu dropdowns under All Menus and opens flyout commands", () => {
    const el = mountBimRibbon();
    const allMenusBtn = [...el.querySelectorAll<HTMLButtonElement>("button.ribbon-subtab")].find(
      (b) => b.textContent === "All Menus",
    )!;
    act(() => allMenusBtn.click());

    // jsdom reports clientWidth === 0, so panels past the first sit inside the `»` flyout.
    const moreBtn = el.querySelector<HTMLButtonElement>("button.ribbon-more");
    if (moreBtn) act(() => moreBtn.click());

    const collapsed = [...el.querySelectorAll(".ribbon-panel.ribbon-panel-collapsed")];
    expect(collapsed).toHaveLength(COMMAND_GROUPS.BIM.length);
    expect(collapsed.length).toBe(10);

    const wallsTrigger = [...el.querySelectorAll<HTMLButtonElement>("button.ribbon-collapsed-btn")].find(
      (b) => b.textContent?.includes("Walls & Openings"),
    )!;
    act(() => wallsTrigger.click());

    const wallsPanel = wallsTrigger.closest(".ribbon-panel-collapsed")!;
    const flyout = wallsPanel.querySelector(".ribbon-flyout");
    expect(flyout).not.toBeNull();
    expect(flyout!.querySelectorAll("button.ribbon-btn").length).toBeGreaterThanOrEqual(5);
  });

  it("exposes all 10 BIM groups as cascading submenus under Commands -> BIM", () => {
    const commands = menuBar().find((m) => m.title === "Commands")!;
    const bim = commands.items.find((i) => i.label === "BIM")!;
    expect(bim.children).toHaveLength(10);
    expect(bim.children!.map((c) => c.label)).toEqual(COMMAND_GROUPS.BIM.map((g) => g.title));
    for (const sub of bim.children!) {
      expect(Array.isArray(sub.children)).toBe(true);
      expect(sub.children!.length).toBeGreaterThan(0);
    }
  });
});
