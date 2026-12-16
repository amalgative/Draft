// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { registry } from "../commands/registry";
import { useSettingsStore } from "../state/settingsStore";
import { EdgeBars, EDGE_STACK, ToolbarEdge } from "./Toolbars";
import { MenuBar } from "./MenuBar";
import { PropertiesBar } from "./PropertiesBar";
import { Ribbon } from "./Ribbon";
import { write } from "./settings/settingPath";
import { TOOLBAR_IDS, toolbarVisible, type ToolbarId } from "./toolbarModel";
import { toolbarCommands } from "./toolbarModel";
import { commandTitle } from "../commands/commandTitle";

// ⚠ jsdom has no ResizeObserver, and the ribbon measures with one.
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

/**
 * ⛔⛔ fix/112 (2026-10-31) — FIVE TOOLBARS, one per ribbon tab, each on or off on
 * its own and docked to its own edge. Through EVERY door: Window ▸ Toolbars, the
 * right-click menu of any toolbar or of the ribbon or the properties bar,
 * Settings, and `TOOLBAR <name>`. Each door writes the same stored settings,
 * which is what persists; these tests read the store and the DOM.
 */
let roots: Root[] = [];
const initial = useSettingsStore.getInitialState().drafting;
afterEach(() => {
  act(() => roots.forEach((r) => r.unmount()));
  roots = [];
  document.body.innerHTML = "";
  useSettingsStore.getState().setDrafting({
    showToolbars: initial.showToolbars,
    toolbarShown: initial.toolbarShown,
    toolbarDock: initial.toolbarDock,
    toolbarIconSize: initial.toolbarIconSize,
    ribbonDock: initial.ribbonDock,
    propertiesBarDock: initial.propertiesBarDock,
  });
});

const session = () =>
  new CommandSession(new Drawing("d", "Test"), { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
const mount = (node: React.ReactNode): HTMLElement => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const r = createRoot(host);
  roots.push(r);
  act(() => r.render(node));
  return host;
};
const edges = (s: CommandSession) =>
  mount(
    <>
      {(["top", "bottom", "left", "right"] as const).map((e) => (
        <div key={e} data-slot={e}>
          <ToolbarEdge session={s} edge={e} />
        </div>
      ))}
    </>,
  );
const onEdge = (el: HTMLElement, edge: string) =>
  [...el.querySelectorAll(`[data-slot="${edge}"] .toolbar`)].map((x) => x.getAttribute("data-toolbar"));
const visible = (id: ToolbarId) => toolbarVisible(useSettingsStore.getState().drafting, id);
const rightClick = (el: Element) =>
  act(() => {
    el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 40, button: 2 }));
  });
const menuRow = (label: string) => {
  const popup = document.querySelector<HTMLElement>(".context-menu");
  expect(popup, "no menu").not.toBeNull();
  const row = [...popup!.querySelectorAll<HTMLElement>(".context-menu-choices")].find(
    (r) => r.querySelector(".context-menu-choices-label")?.textContent === label,
  );
  expect(row, `no ${label} row`).toBeDefined();
  return [...row!.querySelectorAll<HTMLButtonElement>("button")];
};
const press = (segs: HTMLButtonElement[], label: string) => act(() => segs.find((b) => b.textContent === label)!.click());
const fire = (el: Element, type: string, x: number, y: number) =>
  act(() => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
  });
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("⛔⛔ each toolbar on and off on its own — through every door", () => {
  it("⛔ Window ▸ Toolbars: one toggle per toolbar, ticked when it shows", () => {
    const s = session();
    const el = mount(<MenuBar session={s} />);
    const win = [...el.querySelectorAll<HTMLButtonElement>(".menu-title")].find((b) => b.textContent === "Window")!;
    act(() => win.click());
    const parent = [...el.querySelectorAll<HTMLElement>(".menu-item, .menu-parent, [role='menuitem']")].find((b) =>
      b.textContent?.includes("Toolbars"),
    )!;
    expect(parent, "no Toolbars submenu").toBeDefined();
    act(() => {
      parent.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
      parent.dispatchEvent(new MouseEvent("pointerenter", { bubbles: true }));
      parent.click();
    });
    const rows = [...el.querySelectorAll<HTMLElement>("[data-toolbar]")];
    expect(rows.map((r) => r.getAttribute("data-toolbar"))).toEqual([...TOOLBAR_IDS]);
    expect(rows.every((r) => r.getAttribute("aria-checked") === "false"), "all off by default").toBe(true);
    act(() => rows.find((r) => r.getAttribute("data-toolbar") === "annotate")!.click());
    expect(TOOLBAR_IDS.filter(visible)).toEqual(["annotate"]);
    expect(useSettingsStore.getState().drafting.toolbarShown.annotate, "persisted").toBe(true);
  });

  it("⛔ a right-click on a TOOLBAR lists all five (fix/123: the ribbon's and the properties bar's menus do NOT)", () => {
    const s = session();
    act(() => useSettingsStore.getState().setDrafting({ showToolbars: true }));
    const bars = edges(s);
    rightClick(bars.querySelector('.toolbar[data-toolbar="draw"]')!);
    press(menuRow("Model toolbar"), "On");
    expect(visible("model")).toBe(true);
    rightClick(bars.querySelector('.toolbar[data-toolbar="draw"]')!);
    press(menuRow("Draw toolbar"), "Off");
    expect(visible("draw")).toBe(false);
    expect(visible("modify"), "the others are untouched").toBe(true);

    const names = ["Draw toolbar", "Modify toolbar", "Annotate toolbar", "Structure toolbar", "Model toolbar"];
    const labels = () =>
      [...document.querySelectorAll(".context-menu .context-menu-choices-label")].map((x) => x.textContent ?? "");
    const ribbon = mount(<Ribbon session={s} />);
    rightClick(ribbon.querySelector(".ribbon-tabs")!);
    expect(document.querySelector(".context-menu"), "the ribbon still has its menu").not.toBeNull();
    expect(labels().filter((l) => names.includes(l)), "no toolbar rows on the ribbon").toEqual([]);
    act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));

    const prop = mount(<PropertiesBar drawing={new Drawing("d", "T")} session={null} />);
    rightClick(prop.querySelector(".propbar-scope")!);
    expect(labels().filter((l) => names.includes(l)), "no toolbar rows on the properties bar").toEqual([]);
  });

  it("⛔ a Settings row writes the same setting, and turning one on turns Toolbars on", () => {
    const st = useSettingsStore.getState();
    st.setDrafting(write(st.drafting, "toolbarShown.structure", true));
    expect(visible("structure")).toBe(true);
    st.setDrafting(write(useSettingsStore.getState().drafting, "toolbarDock.structure", "right"));
    expect(useSettingsStore.getState().drafting.toolbarDock.structure).toBe("right");
  });

  it("⛔ TOOLBAR <name> ON / OFf turns one toolbar; TOOLBAR 0 / 1 still turns them all", async () => {
    const s = session();
    const typed = async (...lines: string[]) => {
      const running = s.run(registry.get("settings.toolbar")!);
      for (const l of lines) {
        await settle();
        s.submitText(l);
      }
      await settle();
      await running;
    };
    await typed("1");
    expect(TOOLBAR_IDS.filter(visible), "TOOLBAR 1 with none chosen: the old two").toEqual(["draw", "modify"]);
    await typed("Annotate", "ON");
    expect(TOOLBAR_IDS.filter(visible)).toEqual(["draw", "modify", "annotate"]);
    await typed("Draw", "OFf");
    expect(TOOLBAR_IDS.filter(visible)).toEqual(["modify", "annotate"]);
    await typed("0");
    expect(TOOLBAR_IDS.filter(visible), "TOOLBAR 0 hides them all").toEqual([]);
    await typed("1");
    expect(TOOLBAR_IDS.filter(visible), "TOOLBAR 1 brings back the ones that were on").toEqual(["modify", "annotate"]);
  });

  it("⚠ TOOLBAR's prompt names the five, canonically", async () => {
    const s = session();
    const running = s.run(registry.get("settings.toolbar")!);
    await settle();
    expect(s.prompt).toContain("[ON/OFf/Draw/Modify/Annotate/Structure/Model/Surfaces/Parametric/Output/Visualize]");
    s.cancel();
    await running;
  });
});

describe("⛔⛔ each toolbar at its own edge — several on one edge stack", () => {
  it("⛔ two toolbars docked to different edges render there; two on one edge stack in the tabs' order", () => {
    act(() =>
      useSettingsStore.getState().setDrafting({
        showToolbars: true,
        toolbarShown: { ...initial.toolbarShown, draw: true, modify: true, annotate: true, structure: false, model: true },
        toolbarDock: { ...initial.toolbarDock, draw: "top", modify: "top", annotate: "left", structure: "top", model: "bottom" },
      }),
    );
    const el = edges(session());
    expect(onEdge(el, "top")).toEqual(["draw", "modify"]);
    expect(onEdge(el, "left")).toEqual(["annotate"]);
    // ⚠ The bottom reads INWARD-last: the first in the tabs' order is nearest the edge.
    expect(onEdge(el, "bottom")).toEqual(["model"]);
    expect(onEdge(el, "right")).toEqual([]);
    expect(el.querySelector('[data-slot="left"] .toolbar')!.classList.contains("toolbar-vertical"), "a side dock is a column").toBe(true);
  });

  it("⛔ a toolbar's buttons are its groups' commands, in order", () => {
    act(() => useSettingsStore.getState().setDrafting({ showToolbars: true, toolbarShown: { ...initial.toolbarShown, annotate: true } }));
    const el = edges(session());
    const shown = [...el.querySelectorAll('.toolbar[data-toolbar="annotate"] .toolbar-btn')].map((b) => b.getAttribute("aria-label"));
    expect(shown).toEqual(toolbarCommands("annotate").map((c) => commandTitle(registry.get(c)!)));
    expect(shown.length).toBe(toolbarCommands("annotate").length);
  });

  it("⛔ drag a toolbar's grip to the left edge docks IT there; its inner edge sizes it", () => {
    act(() => useSettingsStore.getState().setDrafting({ showToolbars: true }));
    const el = edges(session());
    const grip = el.querySelector('.bar-dockgrip[data-bar="toolbar:modify"]')!;
    fire(grip, "pointerdown", 30, 20);
    fire(grip, "pointermove", 40, 30);
    fire(grip, "pointermove", 10, 400);
    expect(document.querySelector(".bar-dockdrop")?.getAttribute("data-edge")).toBe("left");
    fire(grip, "pointerup", 10, 400);
    const d = useSettingsStore.getState().drafting;
    expect(d.toolbarDock.modify).toBe("left");
    expect(d.toolbarDock.draw, "only the dragged toolbar moved").toBe("top");
    expect(onEdge(el, "left")).toEqual(["modify"]);

    // ⚠ fix/113: the size is a SHIFT-drag now; a plain drag adds rows.
    const size = el.querySelector('.bar-sizegrip[data-bar="toolbar:draw"]')!;
    act(() => {
      size.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true, clientX: 100, clientY: 30, button: 0, shiftKey: true }));
    });
    fire(size, "pointerup", 100, 60);
    expect(useSettingsStore.getState().drafting.toolbarIconSize).toBe("large");
    expect(el.querySelector<HTMLElement>('.toolbar[data-toolbar="draw"]')!.dataset.size).toBe("large");
  });
});

describe("⛔⛔ the stacking order on each edge — ribbon outermost, then the properties bar, then the toolbars", () => {
  it("⛔ every edge, in DOM order, reads from the window's edge inward", () => {
    for (const edge of ["top", "bottom", "left", "right"] as const) {
      const el = mount(
        <div data-edge-test={edge}>
          <EdgeBars
            edge={edge}
            parts={{ ribbon: <i data-part="ribbon" />, propbar: <i data-part="propbar" />, toolbars: <i data-part="toolbars" /> }}
          />
        </div>,
      );
      const order = [...el.querySelectorAll("[data-part]")].map((x) => x.getAttribute("data-part"));
      const inward = edge === "top" || edge === "left" ? order : [...order].reverse();
      expect(inward, edge).toEqual(["ribbon", "propbar", "toolbars"]);
      expect(EDGE_STACK[edge]).toEqual(order);
    }
  });
});
