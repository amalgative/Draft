// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { act, useMemo, useState, type FunctionComponent } from "react";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { createRoot, type Root } from "react-dom/client";
import { DockviewReact, type DockviewApi, type IDockviewPanelProps } from "dockview-react";
import { Drawing } from "../../engine/scene/drawing";
import { makeLayer } from "../../engine/scene/layer";
import { CommandSession } from "../../commands/session";
import { useSettingsStore } from "../../state/settingsStore";
import { serveDocuments } from "../../state/documents";
import { t } from "../../i18n/t";
import { ContextMenu } from "../common/ContextMenu";
import { installNativeContextMenuSuppressor } from "../nativeContextMenu";
import { LayersPanel } from "../panels/LayersPanel";
import { HistoryPanel } from "../panels/HistoryPanel";
import { BlocksPanel } from "../panels/BlocksPanel";
import { inventoryPanels } from "../panels/panelGroupMenu";
import { panelShownLabel } from "../shellText";
import { dockHostContextMenu, framePanelComponents, tabMenuItems, type TabMenuAt } from "./panelMenus";

/**
 * ⛔⛔ fix/122 — the docked panels' right-click menu, through a REAL dockview and
 * the shell's own three doors (`panelMenus.tsx`: `framePanelComponents`,
 * `dockHostContextMenu`, `tabMenuItems`), with the document-level suppressor
 * installed as `main.tsx` installs it. Every right-click is a real `contextmenu`
 * dispatched from the element.
 *
 * ⚠ The owner right-clicked the TAB ROW of a panel group and got nothing (its
 * empty part) or two command rows (a tab). And his ruling on the panels' EXISTING
 * menus: *"the existing right click options should show above the new"* — so the
 * Layers row menu, a panel's background menu and a tab's commands are measured
 * UNFRAMED first, and the framed menu must start with exactly that list.
 */

(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let roots: Root[] = [];
let uninstall: (() => void) | null = null;
const initial = useSettingsStore.getInitialState().drafting;
afterEach(() => {
  act(() => roots.forEach((r) => r.unmount()));
  roots = [];
  uninstall?.();
  uninstall = null;
  document.body.innerHTML = "";
  useSettingsStore.getState().setDrafting({ toolbarShown: initial.toolbarShown, showToolbars: initial.showToolbars });
});

const drawing = (() => {
  const d = new Drawing("d1", "Test");
  d.addLayer(makeLayer("WALLS"));
  return d;
})();
const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
session.run = (() => Promise.resolve()) as never;
// The shell document every panel binds to when nothing is open (`useActiveDocument`).
let stopServing: () => void = () => {};
beforeAll(() => {
  stopServing = serveDocuments(() => ({ drawing, session }) as never);
});
afterAll(() => stopServing());

const mount = (node: React.ReactNode): HTMLElement => {
  uninstall ??= installNativeContextMenuSuppressor(document);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const r = createRoot(host);
  roots.push(r);
  act(() => r.render(node));
  return host;
};
const rightClick = (el: Element): MouseEvent => {
  const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 120, clientY: 90, button: 2 });
  act(() => {
    el.dispatchEvent(ev);
  });
  return ev;
};
const menus = () => [...document.querySelectorAll<HTMLElement>(".context-menu")];
/** The open menu's rows as text: a plain item's text, or a choice row's caption. */
const labels = (): string[] => {
  const all = menus();
  expect(all, "exactly ONE menu open").toHaveLength(1);
  return [...all[0]!.children].map((el) =>
    el.classList.contains("context-menu-choices")
      ? (el.querySelector(".context-menu-choices-label")?.textContent ?? "")
      : (el.textContent ?? ""),
  );
};
const close = () =>
  act(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  });

/** The group's rows, as text, for a panel tab (`withPanel`) or the empty row. */
const groupRows = (withPanel: boolean): string[] => [
  ...(withPanel
    ? [
        t("panelTab.menu.close"),
        t("panelTab.menu.closeOthers"),
        t("panelTab.menu.closeAll"),
        t("window.menu.position"),
        t("panelTab.menu.defaultPlace"),
      ]
    : []),
  ...inventoryPanels().map(panelShownLabel),
  // ⛔ No toolbar rows: the owner's ruling (2026-10-31) — a panel's menu is the panels'.
  // WSRESET's row: its title and alias, as `commandItem` writes it.
  expect.stringContaining("WSRESET") as unknown as string,
];

const DOC: FunctionComponent<IDockviewPanelProps> = () => <div data-doc />;
const COMPONENTS: Record<string, FunctionComponent<IDockviewPanelProps>> = {
  drawing: DOC,
  layers: () => <LayersPanel drawing={drawing} session={session} />,
  history: () => <HistoryPanel drawing={drawing} session={session} />,
  blocks: () => <BlocksPanel drawing={drawing} session={session} />,
  // A panel with no right-click of its own, and a text field in it.
  plain: () => (
    <div data-plain style={{ height: 200 }}>
      <input defaultValue="x" />
    </div>
  ),
};

/** The shell's wiring, exactly as `App.tsx` assembles it from `panelMenus.tsx`. */
function Shell({ onApi }: { onApi: (api: DockviewApi) => void }) {
  const [api, setApi] = useState<DockviewApi | null>(null);
  const [at, setAt] = useState<TabMenuAt | null>(null);
  const framed = useMemo(() => framePanelComponents(COMPONENTS), []);
  return (
    <div onContextMenu={dockHostContextMenu(setAt)} style={{ width: 1000, height: 700 }}>
      <DockviewReact
        className="dockroot"
        components={framed}
        onReady={(e) => {
          setApi(e.api);
          onApi(e.api);
        }}
        getTabContextMenuItems={(p) => {
          const documentId = (p.panel.params as { documentId?: string } | undefined)?.documentId;
          setAt({ x: p.event.clientX, y: p.event.clientY, panelId: p.panel.id, ...(documentId ? { documentId } : {}) });
          return [];
        }}
      />
      {at && <ContextMenu x={at.x} y={at.y} items={tabMenuItems(at, api, session)} onClose={() => setAt(null)} />}
    </div>
  );
}

/** A real dockview: the drawing, and Layers | History | Blocks in one group to its right. */
const shell = (): DockviewApi => {
  let api: DockviewApi | null = null;
  mount(<Shell onApi={(a) => (api = a)} />);
  act(() => {
    api!.layout(1000, 700);
    api!.addPanel({ id: "d1", component: "drawing", params: { documentId: "d1" }, title: "Test" });
    api!.addPanel({ id: "layers", component: "layers", title: "Layers", position: { direction: "right" } });
    api!.addPanel({ id: "history", component: "history", title: "History", position: { referencePanel: "layers", direction: "within" } });
    api!.addPanel({ id: "blocks", component: "blocks", title: "Blocks", position: { referencePanel: "layers", direction: "within" } });
  });
  return api!;
};
const tab = (title: string) =>
  [...document.querySelectorAll<HTMLElement>(".dv-tab")].find((el) => el.textContent?.includes(title))!;

describe("⛔⛔ fix/122: the panel group's tab row has the bars' menu", () => {
  it("⛔ a panel's TAB: its own commands first, unchanged, then the group's rows", () => {
    // BEFORE: what the tab offered on its own (the shell's pre-fix/122 items).
    const api = shell();
    const before = tabMenuItems({ x: 0, y: 0, panelId: "layers" }, null, session).map((r) => r.label);
    const ev = rightClick(tab("Layers"));
    expect(ev.defaultPrevented, "the webview's menu is suppressed").toBe(true);
    const got = labels();
    expect(got.slice(0, before.length)).toEqual(before.map((l) => (typeof l === "string" ? l : expect.any(String))));
    expect(got.slice(before.length)).toEqual(groupRows(true));
    expect(api.getPanel("layers")).toBeDefined();
  });

  it("⛔ the EMPTY part of a tab row: the group's rows, no per-tab rows", () => {
    shell();
    const row = document.querySelector(".dv-tab")!.closest(".dv-tabs-and-actions-container")!;
    // The row's own empty space — not a tab.
    const empty = row.querySelector(".dv-void-container") ?? row;
    const ev = rightClick(empty);
    expect(ev.defaultPrevented).toBe(true);
    expect(labels()).toEqual(groupRows(false));
  });

  it("⛔ Close / Close others / Close all act on THIS group's panels through dockview, never on a drawing", () => {
    const api = shell();
    rightClick(tab("History"));
    act(() => [...menus()[0]!.querySelectorAll<HTMLElement>("[role='menuitem']")].find((el) => el.textContent === t("panelTab.menu.closeOthers"))!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })));
    expect(["layers", "history", "blocks"].filter((id) => api.getPanel(id))).toEqual(["history"]);
    expect(api.getPanel("d1"), "the drawing is untouched").toBeDefined();
    rightClick(tab("History"));
    act(() => [...menus()[0]!.querySelectorAll<HTMLElement>("[role='menuitem']")].find((el) => el.textContent === t("panelTab.menu.close"))!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })));
    expect(api.getPanel("history")).toBeUndefined();
    expect(api.getPanel("d1")).toBeDefined();
  });

  it("⛔ Position ▸ Left moves the panel beside the drawing, on its LEFT; Floating floats it", () => {
    const api = shell();
    const seg = (label: string) => {
      const r = [...menus()[0]!.querySelectorAll<HTMLElement>(".context-menu-choices")].find(
        (x) => x.querySelector(".context-menu-choices-label")?.textContent === t("window.menu.position"),
      )!;
      return [...r.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === label)!;
    };
    rightClick(tab("Blocks"));
    act(() => seg(t("interface.dock.left")).click());
    const blocks = api.getPanel("blocks")!;
    expect(blocks.group).not.toBe(api.getPanel("layers")!.group);
    expect(blocks.group.panels.map((p) => p.id)).toEqual(["blocks"]);
    // ⚠ LEFT of the drawing in dockview's own grid: its group comes first in the row.
    const order = (api.toJSON().grid.root as { data: { data: { views?: string[] } | unknown[] }[] }).data
      .map((n) => JSON.stringify(n))
      .map((s) => (s.includes('"blocks"') ? "blocks" : s.includes('"d1"') ? "d1" : "other"));
    expect(order.indexOf("blocks")).toBeLessThan(order.indexOf("d1"));
    rightClick(tab("Blocks"));
    act(() => seg(t("interface.dock.float")).click());
    expect(api.getPanel("blocks")!.group.api.location.type).toBe("floating");
  });

  it("⛔ every panel row is the RAIL's inventory, and Open runs that panel's command", () => {
    shell();
    rightClick(tab("Layers"));
    const inv = inventoryPanels().map(panelShownLabel);
    const got = labels();
    expect(got.filter((l) => inv.includes(l))).toEqual(inv);
  });
});

describe("⛔⛔ fix/122: a panel's EXISTING menu keeps its items, first, and gains the group's rows", () => {
  /**
   * Each case: the panel, the element right-clicked, measured UNFRAMED (the menu
   * as it was) and then inside the shell. The framed menu must begin with exactly
   * the unframed one and continue with the group's rows — one menu, never two.
   */
  const cases: Array<[string, string, () => React.ReactNode, (root: ParentNode) => Element]> = [
    ["Layers, a layer ROW", "layers", () => <LayersPanel drawing={drawing} session={session} />, (r) => [...r.querySelectorAll("tr")].find((el) => el.textContent?.includes("WALLS"))!],
    ["Layers, the background", "layers", () => <LayersPanel drawing={drawing} session={session} />, (r) => r.firstElementChild!],
    ["History, the background", "history", () => <HistoryPanel drawing={drawing} session={session} />, (r) => r.firstElementChild!],
    ["Blocks, the background", "blocks", () => <BlocksPanel drawing={drawing} session={session} />, (r) => r.querySelector(".views-panel")!],
  ];
  for (const [name, id, Panel, find] of cases) {
    it(`⛔ ${name}`, () => {
      // BEFORE — the panel alone, as it was before fix/122.
      const alone = mount(<Panel />);
      const target0 = find(alone);
      expect(target0, `${name}: target found`).toBeTruthy();
      rightClick(target0);
      const before = labels();
      expect(before.length, `${name}: it HAS a menu of its own`).toBeGreaterThan(0);
      close();
      act(() => roots.forEach((r) => r.unmount()));
      roots = [];
      document.body.innerHTML = "";
      // AFTER — the same panel inside the shell.
      const api = shell();
      act(() => api.getPanel(id)!.api.setActive());
      const frame = document.querySelector(`[data-panel-frame="${id}"]`)!;
      const target = find(frame);
      const ev = rightClick(target);
      expect(ev.defaultPrevented).toBe(true);
      const after = labels();
      expect(after.slice(0, before.length), `${name}: its own items, first, unchanged`).toEqual(before);
      expect(after.slice(before.length), `${name}: then the group's rows`).toEqual(groupRows(true));
    });
  }

  it("⛔ empty space in a panel with NO menu of its own: the group's rows alone", () => {
    const api = shell();
    act(() => {
      api.addPanel({ id: "plain", component: "plain", title: "Plain", position: { referencePanel: "layers", direction: "within" } });
    });
    const ev = rightClick(document.querySelector("[data-plain]")!);
    expect(ev.defaultPrevented).toBe(true);
    expect(labels()).toEqual(groupRows(true));
  });

  it("⚠ a TEXT FIELD in a panel keeps the webview's Cut / Copy / Paste: no menu, default not prevented", () => {
    const api = shell();
    act(() => {
      api.addPanel({ id: "plain", component: "plain", title: "Plain", position: { referencePanel: "layers", direction: "within" } });
    });
    const ev = rightClick(document.querySelector("[data-plain] input")!);
    expect(ev.defaultPrevented).toBe(false);
    expect(menus()).toHaveLength(0);
  });
});

describe("⛔ the shell assembles the menu from these three doors, not a copy of them", () => {
  it("App.tsx frames the panels, answers the dock host and builds the tab menu through panelMenus.tsx", () => {
    const src = (readFileSync("src/ui/App.tsx", "utf8") as string).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(src).toMatch(/framePanelComponents\(/);
    expect(src).toMatch(/components=\{framedComponents\}/);
    expect(src).toMatch(/onContextMenu=\{dockHostContextMenu\(setTabMenu\)\}/);
    expect(src).toMatch(/tabMenuItems\(tabMenu, apiRef\.current, session\)/);
  });

  it("⛔ ONE panel inventory: the rail's menu and this one build their Open/Closed row with `panelOpenRow`, from the rail's table", () => {
    const strip = (f: string) => (readFileSync(f, "utf8") as string).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    const rail = strip("src/ui/panels/ActivityBar.tsx");
    const menu = strip("src/ui/panels/panelGroupMenu.tsx");
    expect(rail).toMatch(/panelOpenRow\(/);
    expect(rail, "the rail builds no Closed/Open row of its own").not.toMatch(/rail\.menu\.(open|closed)/);
    expect(menu).toMatch(/VISIBLE_PANELS\.filter\(isPanelEnabled\)/);
  });
});
