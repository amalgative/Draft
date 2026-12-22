// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
// @ts-expect-error no @types/node in this app tsconfig
import { readFileSync } from "node:fs";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { useSettingsStore } from "../state/settingsStore";
import { t } from "../i18n/t";
import { Ribbon } from "./Ribbon";
import { MenuBar } from "./MenuBar";
import { menuBar } from "./menu";
import { serialiseMenus } from "./nativeMenu";
import { SETTINGS_TREE } from "./settings/settingsSchema";
import { toolbarCommands } from "./toolbarModel";

if (typeof (globalThis as { ResizeObserver?: unknown }).ResizeObserver === "undefined") {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
const initial = useSettingsStore.getInitialState().drafting;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
  useSettingsStore.getState().setDrafting({
    showRibbon: initial.showRibbon,
    ribbonDock: initial.ribbonDock,
    ribbonIconSize: initial.ribbonIconSize,
    ribbonMinimized: initial.ribbonMinimized,
    ribbonShowLabels: initial.ribbonShowLabels,
    ribbonOrder: initial.ribbonOrder,
    hiddenRibbon: initial.hiddenRibbon,
  });
});

function mountRibbon() {
  const d = new Drawing("d", "Test");
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(<Ribbon session={session} />);
  });
  return host;
}

describe("Menus, Toolbars placement, Surfaces grouping & Ribbon labels toggle", () => {
  it("puts Toolbars and Ribbon at the top of the Window dropdown with separator before the first panel", () => {
    const win = menuBar().find((m) => m.title === "Window")!;
    expect(win.items[0]?.label).toBe("Toolbars");
    expect(win.items[0]?.children?.length).toBeGreaterThan(0);
    expect(win.items[1]?.chromeToggle).toBe("showRibbon");
    expect(win.items[1]?.label).toBe("Ribbon");
    expect(win.items[2]?.header).toBe(true);
    expect(win.items[2]?.separatorBefore).toBe(true);
    expect(win.items[3]?.command?.startsWith("panel.")).toBe(true);
  });

  it("places showRibbon in Settings > Interface > Ribbon and removes it from Show & hide", () => {
    const iface = SETTINGS_TREE.find((g) => g.group === "Interface")!;
    const showHide = iface.subs.find((s) => s.sub === "Show & hide")!;
    const ribbonSub = iface.subs.find((s) => s.sub === "Ribbon")!;
    expect(showHide.rows.some((r) => r.key === "showRibbon")).toBe(false);
    expect(ribbonSub.rows[0]?.key).toBe("showRibbon");
  });

  it("toggles showRibbon from Window > Ribbon in MenuBar and serialiseMenus", () => {
    const d = new Drawing("d", "Test");
    const session = new CommandSession(d, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root!.render(<MenuBar session={session} />);
    });

    const winTitle = [...host.querySelectorAll<HTMLButtonElement>(".menu-title")].find((b) => b.textContent === "Window")!;
    act(() => winTitle.click());
    const row = host.querySelector<HTMLButtonElement>('[data-chrome-toggle="showRibbon"]')!;
    expect(row.getAttribute("aria-checked")).toBe("true");
    expect(serialiseMenus(menuBar(), () => null).find((m) => m.label === "Window")!.items[1]).toMatchObject({
      id: "chrome:showRibbon",
      label: "✓ Ribbon",
    });

    act(() => row.click());
    expect(useSettingsStore.getState().drafting.showRibbon).toBe(false);
    expect(serialiseMenus(menuBar(), () => null).find((m) => m.label === "Window")!.items[1]).toMatchObject({
      id: "chrome:showRibbon",
      label: "Ribbon",
    });
  });

  it("hides the ribbon from the ribbon context menu", () => {
    const el = mountRibbon();
    act(() => {
      el.querySelector(".ribbon-tabs")!.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }),
      );
    });
    const hideBtn = [...document.querySelectorAll<HTMLElement>('.context-menu [role="menuitem"]')].find(
      (b) => b.textContent === t("ribbon.menu.hide"),
    )!;
    expect(hideBtn, "Hide ribbon item missing from ribbon context menu").toBeDefined();
    act(() => {
      hideBtn.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }));
    });
    expect(useSettingsStore.getState().drafting.showRibbon).toBe(false);
  });

  it("exposes NURBS surface commands in Surfaces menu and Surfaces toolbar, plus Constraints in Modify toolbar", () => {
    const commands = menuBar().find((m) => m.title === "Commands")!;
    const surfSub = commands.items.find((i) => i.label === "Surfaces")!;
    expect(surfSub).toBeDefined();
    const createHeader = surfSub.children!.find((i) => i.header && i.label === "Create");
    expect(createHeader).toBeDefined();
    const surfCmds = new Set(surfSub.children!.map((c) => c.command).filter(Boolean));
    for (const id of [
      "draw3d.surfextrude",
      "draw3d.surfloft",
      "draw3d.surftrim",
      "draw3d.surfblend",
      "draw3d.thicken",
      "draw3d.surfsculpt",
    ]) {
      expect(surfCmds.has(id)).toBe(true);
    }
    for (const id of ["draw3d.surfextrude", "draw3d.surfloft", "draw3d.surfblend", "draw3d.subdbox"]) {
      expect(toolbarCommands("surfaces")).toContain(id);
    }
    expect(toolbarCommands("modify")).toContain("modify.autoconstrain");
  });

  it("toggles ribbon button names on/off from the ribbon context menu", () => {
    const el = mountRibbon();
    expect(el.querySelector(".ribbon")!.classList.contains("no-labels")).toBe(false);

    act(() => {
      el.querySelector(".ribbon-tabs")!.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }),
      );
    });
    const row = [...document.querySelectorAll<HTMLElement>(".context-menu .context-menu-choices")].find(
      (r) => r.querySelector(".context-menu-choices-label")?.textContent === t("ribbon.menu.showLabels"),
    );
    expect(row, "Button names row missing from ribbon context menu").toBeDefined();

    const offBtn = [...row!.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent === t("propBar.menu.off"),
    )!;
    act(() => offBtn.click());
    expect(useSettingsStore.getState().drafting.ribbonShowLabels).toBe(false);
    expect(el.querySelector(".ribbon")!.classList.contains("no-labels")).toBe(true);
  });

  it("pins fixed 2-line label height on ribbon buttons and vertical scrolling on menus", () => {
    const css = readFileSync("src/theme/tokens.css", "utf8") as string;
    const labelIdx = css.indexOf("\n.ribbon-btn-label {");
    expect(labelIdx).toBeGreaterThanOrEqual(0);
    const labelBlock = css.slice(labelIdx, css.indexOf("}", labelIdx));
    expect(labelBlock).toContain("height: 2.3em;");

    const menuScrollIdx = css.indexOf(".menu-dropdown,\n.menu-submenu {");
    expect(menuScrollIdx).toBeGreaterThanOrEqual(0);
    const menuScrollBlock = css.slice(menuScrollIdx, css.indexOf("}", menuScrollIdx));
    expect(menuScrollBlock).toContain("overflow-y: auto;");
  });

  it("wraps top/bottom overflow flyout panels inside the viewport instead of clipping off-screen", () => {
    const css = readFileSync("src/theme/tokens.css", "utf8") as string;
    const flyoutIdx = css.indexOf(".ribbon.dock-top .ribbon-flyout,\n.ribbon.dock-bottom .ribbon-flyout {");
    expect(flyoutIdx).toBeGreaterThanOrEqual(0);
    const flyoutBlock = css.slice(flyoutIdx, css.indexOf("}", flyoutIdx));
    expect(flyoutBlock).toContain("flex-wrap: wrap;");
    expect(flyoutBlock).toContain("overflow-y: auto;");

    const bodyIdx = css.indexOf(
      ".ribbon.dock-top .ribbon-flyout .ribbon-panel-body,\n.ribbon.dock-bottom .ribbon-flyout .ribbon-panel-body {",
    );
    expect(bodyIdx).toBeGreaterThanOrEqual(0);
    const bodyBlock = css.slice(bodyIdx, css.indexOf("}", bodyIdx));
    expect(bodyBlock).toContain("display: flex;");
    expect(bodyBlock).toContain("flex-wrap: wrap;");
  });

  it("brings forward an individual tool or category via context menu and resets order", () => {
    const el = mountRibbon();
    const btns = [...el.querySelectorAll<HTMLButtonElement>(".ribbon-panel .ribbon-btn")];
    const secondPanel = el.querySelectorAll<HTMLElement>(".ribbon-panel")[1]!;
    const targetBtn = secondPanel.querySelector<HTMLButtonElement>(".ribbon-btn")!;
    const targetName = targetBtn.querySelector(".ribbon-btn-label")!.textContent!;
    expect(btns.length).toBeGreaterThan(1);

    const clickMenuItem = (label: string) => {
      const item = [...document.querySelectorAll<HTMLElement>('.context-menu [role="menuitem"]')].find(
        (b) => b.textContent === label,
      );
      expect(item, `Menu item "${label}" missing`).toBeDefined();
      act(() => {
        item!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }));
      });
    };

    act(() => {
      targetBtn.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 30, clientY: 30 }),
      );
    });
    clickMenuItem(t("ribbon.bringToolForward", { name: targetName }));

    const firstTitleAfterTool = el.querySelector(".ribbon-panel .ribbon-panel-title")!.textContent;
    expect(firstTitleAfterTool).toBe(t("ribbon.group.pinned"));
    const pinnedFirstLabel = el.querySelector(".ribbon-panel .ribbon-btn-label")!.textContent;
    expect(pinnedFirstLabel).toBe(targetName);

    // Right-click a non-pinned group (third panel) and bring it forward, then reset order.
    const panelsAfterPin = [...el.querySelectorAll<HTMLElement>(".ribbon-panel")];
    const nonPinnedPanel = panelsAfterPin[2]!;
    const panelTitle = nonPinnedPanel.querySelector(".ribbon-panel-title")!.textContent!;
    act(() => {
      nonPinnedPanel.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 50, clientY: 50 }),
      );
    });
    clickMenuItem(t("ribbon.bringGroupForward", { name: panelTitle }));
    expect(useSettingsStore.getState().drafting.ribbonOrder.groups).toHaveLength(1);

    // Right-click ribbon tabs to reset ribbon order.
    act(() => {
      el.querySelector(".ribbon-tabs")!.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }),
      );
    });
    clickMenuItem(t("ribbon.resetOrder"));
    expect(useSettingsStore.getState().drafting.ribbonOrder).toEqual({ groups: [], tools: [] });
  });
});
