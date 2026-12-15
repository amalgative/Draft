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
import { menuBar } from "./menu";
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
    ribbonDock: initial.ribbonDock,
    ribbonIconSize: initial.ribbonIconSize,
    ribbonMinimized: initial.ribbonMinimized,
    ribbonShowLabels: initial.ribbonShowLabels,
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
  it("puts Toolbars at the top of the Window dropdown with separator before the first panel", () => {
    const win = menuBar().find((m) => m.title === "Window")!;
    expect(win.items[0]?.label).toBe("Toolbars");
    expect(win.items[0]?.children?.length).toBeGreaterThan(0);
    expect(win.items[1]?.command?.startsWith("panel.")).toBe(true);
    expect(win.items[1]?.separatorBefore).toBe(true);
  });

  it("exposes NURBS surface commands in Model menu/Surfaces group and Model toolbar, plus Constraints in Modify toolbar", () => {
    const commands = menuBar().find((m) => m.title === "Commands")!;
    const modelSub = commands.items.find((i) => i.label === "Model")!;
    const surfHeader = modelSub.children!.find((i) => i.header && i.label === "Surfaces");
    expect(surfHeader).toBeDefined();
    const modelCmds = new Set(modelSub.children!.map((c) => c.command).filter(Boolean));
    for (const id of [
      "draw3d.surfextrude",
      "draw3d.surfloft",
      "draw3d.surftrim",
      "draw3d.surfblend",
      "draw3d.thicken",
      "draw3d.surfsculpt",
    ]) {
      expect(modelCmds.has(id)).toBe(true);
      expect(toolbarCommands("model")).toContain(id);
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
});
