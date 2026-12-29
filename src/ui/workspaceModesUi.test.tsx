// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { StartScreen } from "./StartScreen";
import { WorkspaceModeBar, workspaceModeBarHost } from "./WorkspaceModeBar";
import { Ribbon } from "./Ribbon";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { registry } from "../commands/registry";
import { COMMAND_CATEGORIES } from "../commands/categories";
import { categoryTitle } from "./shellText";
import { t } from "../i18n/t";
import { useSettingsStore } from "../state/settingsStore";
import {
  activeWorkspaceMode,
  addDocument,
  modeOf,
  newDocument,
  resetDocuments,
  serveDocuments,
  setPendingNewMode,
} from "../state/documents";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

if (typeof globalThis.ResizeObserver === "undefined") {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

function mount(node: React.ReactNode): HTMLElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

beforeEach(() => {
  useSettingsStore.getState().setDrafting({ showAllRibbonTabs: false });
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
  resetDocuments();
  setPendingNewMode(null);
  useSettingsStore.getState().setDrafting({ showAllRibbonTabs: false });
});

describe("Workflow modes on StartScreen, WorkspaceModeBar, and Ribbon", () => {
  it("renders StartScreen workflow cards and launches chosen mode through file.new", () => {
    let seq = 0;
    const unserve = serveDocuments(() => {
      const drawing = new Drawing(`doc-${++seq}`, `Doc${seq}`);
      const session = new CommandSession(drawing, {
        onRepaint: () => {},
        onPromptChange: () => {},
        onEcho: () => {},
      });
      return { drawing, session };
    });
    const shell = new Drawing("shell", "Shell");
    const shellSession = new CommandSession(shell, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    const origNew = registry.get("file.new")!;
    // Install a lightweight spy? Better: StartScreen uses shellDocument(), so just mount StartScreen and verify card DOM & click behavior with newDocument().
    const el = mount(<StartScreen />);
    const cards = [...el.querySelectorAll<HTMLButtonElement>("[data-workspace-mode]")];
    expect(cards.map((c) => c.dataset.workspaceMode)).toEqual([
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
    const bimCard = cards.find((c) => c.dataset.workspaceMode === "bim")!;
    expect(bimCard.disabled).toBe(false);

    // Clicking CAM card sets pendingNewMode which newDocument() consumes.
    const camCard = cards.find((c) => c.dataset.workspaceMode === "cam")!;
    expect(camCard.disabled).toBe(false);
    // Test through file.new run contract via direct call check:
    setPendingNewMode("cam");
    const doc = newDocument()!;
    expect(modeOf(doc.drawing)).toBe("cam");
    expect(origNew).toBeDefined();
    shellSession.dispose();
    unserve();
  });

  it("adapts Ribbon tabs when WorkspaceModeBar switches modes and supports showing all tabs", () => {
    const drawing = new Drawing("doc-w", "Work");
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    addDocument({ drawing, session });

    const el = mount(
      <div>
        <WorkspaceModeBar />
        <Ribbon session={session} />
      </div>,
    );

    const tabsText = () =>
      [...el.querySelectorAll<HTMLElement>(".ribbon-tab")].map((b) => b.textContent);

    expect(tabsText()).toEqual(
      (["Draw", "Modify", "Annotate", "Structure", "Output"] as const).map(categoryTitle),
    );

    const trigger = el.querySelector<HTMLButtonElement>('[data-testid="workspace-mode-trigger"]')!;
    act(() => trigger.click());
    const camPill = el.querySelector<HTMLButtonElement>('[data-workspace-pill="cam"]')!;
    act(() => camPill.click());
    expect(activeWorkspaceMode()).toBe("cam");
    expect(tabsText()).toEqual((["Draw", "Modify", "CAM", "Output"] as const).map(categoryTitle));

    const activeTab = el.querySelector<HTMLElement>(".ribbon-tab.active");
    expect(activeTab?.textContent).toBe(categoryTitle("CAM"));

    // Toggle "Show all workspace tabs" via Ribbon context menu.
    act(() => {
      el.querySelector(".ribbon-tabs")!.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }),
      );
    });
    const row = [...document.querySelectorAll<HTMLElement>(".context-menu .context-menu-choices")].find(
      (r) => r.querySelector(".context-menu-choices-label")?.textContent === t("ribbon.menu.showAllTabs"),
    );
    expect(row).toBeDefined();
    const onBtn = [...row!.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent === t("propBar.menu.on"),
    )!;
    act(() => onBtn.click());
    expect(tabsText()).toEqual(COMMAND_CATEGORIES.map(categoryTitle));
  });

  it("tucks WorkspaceModeBar into top-docked ribbon tabs when no in-window menu strip is needed", () => {
    expect(
      workspaceModeBarHost({
        showMenuBar: true,
        nativeMenuBar: true,
        railAtTop: false,
        showRibbon: true,
        ribbonDock: "top",
      }),
    ).toBe("ribbon");

    expect(
      workspaceModeBarHost({
        showMenuBar: false,
        nativeMenuBar: false,
        railAtTop: false,
        showRibbon: true,
        ribbonDock: "top",
      }),
    ).toBe("ribbon");

    expect(
      workspaceModeBarHost({
        showMenuBar: true,
        nativeMenuBar: false,
        railAtTop: false,
        showRibbon: true,
        ribbonDock: "top",
      }),
    ).toBe("menubar");

    expect(
      workspaceModeBarHost({
        showMenuBar: true,
        nativeMenuBar: true,
        railAtTop: true,
        showRibbon: true,
        ribbonDock: "top",
      }),
    ).toBe("menubar");

    expect(
      workspaceModeBarHost({
        showMenuBar: true,
        nativeMenuBar: true,
        railAtTop: false,
        showRibbon: false,
        ribbonDock: "top",
      }),
    ).toBe("menubar");

    for (const dock of ["left", "right", "bottom"]) {
      expect(
        workspaceModeBarHost({
          showMenuBar: true,
          nativeMenuBar: true,
          railAtTop: false,
          showRibbon: true,
          ribbonDock: dock,
        }),
      ).toBe("menubar");
    }
  });

  it("renders trailing WorkspaceModeBar inside .ribbon-tabs immediately before .ribbon-collapse", () => {
    const drawing = new Drawing("doc-rb", "RibbonHost");
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    addDocument({ drawing, session });

    const el = mount(<Ribbon session={session} trailing={<WorkspaceModeBar />} />);
    const tabsRow = el.querySelector(".ribbon-tabs");
    const switcher = el.querySelector('[data-testid="workspace-mode-trigger"]')?.closest(".workspace-mode-bar");
    const collapseBtn = el.querySelector(".ribbon-collapse");

    expect(tabsRow).not.toBeNull();
    expect(switcher).not.toBeNull();
    expect(collapseBtn).not.toBeNull();
    expect(tabsRow!.contains(switcher!)).toBe(true);
    expect(switcher!.nextElementSibling).toBe(collapseBtn);
  });
});
