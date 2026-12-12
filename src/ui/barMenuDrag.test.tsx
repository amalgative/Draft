// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PropertiesBar } from "./PropertiesBar";
import { Ribbon } from "./Ribbon";
import { Drawing } from "../engine/scene/drawing";
import { useSettingsStore } from "../state/settingsStore";
import { nearestEdge, sizeForDrag } from "./barDrag";
import { CommandSession } from "../commands/session";
import type { CommandDef } from "../commands/types";

// ⚠ jsdom has no ResizeObserver, and the ribbon measures with one.
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

/**
 * ⛔⛔ fix/111 (2026-10-31) — the owner: *"is the toolbars suppose to be movable?
 * also it has not right click options"* and *"you should be able to scale the
 * size of the tool bar somehow"*. He chose a right-click menu AND dragging, and
 * sizes by edge drag AND by menu. For BOTH bars, where a bar has the gesture:
 *
 *   · a RIGHT-CLICK MENU on the properties bar — Dock, Size, Show all, groups;
 *   · a DOCK GRIP at each bar's leading end: drag to an edge, see it, let go;
 *   · a SIZE drag on the inner edge: the properties bar's own grip, and the
 *     ribbon's stacking handle with Shift (its plain drag already adds lines).
 *
 * Every door writes the SAME field the Settings row and the typed command do,
 * so these tests read the store, which is what persists.
 *
 * ⚠ jsdom: `window` is 1024x768. Pointer events are dispatched as MouseEvents
 * of the pointer TYPE, which React's synthetic pointer handlers receive.
 */
let root: Root | null = null;
let host: HTMLDivElement | null = null;
const session = { activeCommand: null as CommandDef | null };

const DEFAULTS = useSettingsStore.getInitialState().drafting;
beforeEach(() =>
  useSettingsStore.getState().setDrafting({
    propertiesBarDock: "top",
    ribbonDock: "top",
    propBarSize: "medium",
    ribbonIconSize: "medium",
    propBarShowAll: false,
    pinnedPropBar: [],
    collapsedPropBar: [],
  }),
);
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  document.body.innerHTML = "";
  useSettingsStore.getState().setDrafting({
    propertiesBarDock: DEFAULTS.propertiesBarDock,
    ribbonDock: DEFAULTS.ribbonDock,
    propBarSize: DEFAULTS.propBarSize,
    ribbonIconSize: DEFAULTS.ribbonIconSize,
    propBarShowAll: false,
    pinnedPropBar: [],
    collapsedPropBar: [],
  });
});

const mountBar = (): HTMLElement => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<PropertiesBar drawing={new Drawing("d", "Test")} session={session} />));
  return host;
};
const mountRibbon = (): HTMLElement => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const d = new Drawing("d", "Test");
  const s = new CommandSession(d, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  act(() => root!.render(<Ribbon session={s} />));
  return host;
};

const drafting = () => useSettingsStore.getState().drafting;
const fire = (el: Element, type: string, x: number, y: number, extra: MouseEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, ...extra }));
  });
const rightClick = (el: Element) =>
  act(() => {
    el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 20, button: 2 }));
  });

/** The open menu's row whose caption is `label`, and its segments. */
const menuRow = (label: string) => {
  const popup = document.querySelector<HTMLElement>(".uisel-popup");
  expect(popup, "no menu opened").not.toBeNull();
  const row = [...popup!.querySelectorAll<HTMLElement>("*")].find(
    (n) => n.children.length > 0 && n.firstElementChild?.textContent === label,
  );
  expect(row, `the menu has no ${label} row`).toBeDefined();
  return [...row!.querySelectorAll<HTMLButtonElement>("button")];
};
const lit = (segs: HTMLButtonElement[]) => segs.filter((b) => b.getAttribute("aria-checked") === "true").map((b) => b.textContent);
const choose = (segs: HTMLButtonElement[], label: string) => {
  const b = segs.find((x) => x.textContent === label);
  expect(b, `no ${label} segment`).toBeDefined();
  act(() => b!.click());
};

describe("⛔⛔ the properties bar's right-click menu", () => {
  it("⛔ opens from the bar with the current dock and size lit; Dock left moves the bar and persists", () => {
    const el = mountBar();
    rightClick(el.querySelector(".propbar-scope")!);
    expect(lit(menuRow("Dock")), "the current dock").toEqual(["Top"]);
    expect(lit(menuRow("Size")), "the current size").toEqual(["Medium"]);
    choose(menuRow("Dock"), "Left");
    expect(drafting().propertiesBarDock, "the SAME field PROPBARDOCK and Settings write").toBe("left");
    expect(el.querySelector(".propbar")!.classList.contains("propbar-left")).toBe(true);
  });

  it("⛔ Size: Large scales the bar and persists", () => {
    const el = mountBar();
    rightClick(el.querySelector(".propbar")!);
    choose(menuRow("Size"), "Large");
    expect(drafting().propBarSize).toBe("large");
    const bar = el.querySelector<HTMLElement>(".propbar")!;
    expect(bar.dataset.size).toBe("large");
    expect(bar.style.getPropertyValue("--propbar-k"), "the text scales with it").toBe("1.25");
  });

  it("⛔ a group in the menu is the group BUTTON — same state, same press", () => {
    const el = mountBar();
    const button = () => [...el.querySelectorAll<HTMLElement>(".propbar-gtoggle")].find((b) => b.textContent === "Dimension")!;
    rightClick(el.querySelector(".propbar")!);
    for (const g of ["Layer", "Text", "Dimension", "Hatch"]) expect(lit(menuRow(g)), g).toEqual(["Off"]);
    choose(menuRow("Dimension"), "On");
    expect(button().getAttribute("aria-pressed")).toBe("true");
    rightClick(el.querySelector(".propbar")!);
    expect(lit(menuRow("Dimension"))).toEqual(["On"]);
    expect(lit(menuRow("Text"))).toEqual(["Off"]);
    expect(lit(menuRow("Show all"))).toEqual(["Off"]);
    choose(menuRow("Show all"), "On");
    expect([...el.querySelectorAll(".propbar-gtoggle")].every((b) => b.getAttribute("aria-pressed") === "true")).toBe(true);
  });

  it("⚠ a right-click INSIDE a dropdown keeps the dropdown's own behaviour", () => {
    const el = mountBar();
    rightClick(el.querySelector('[aria-label="Layer"]')!);
    expect(document.querySelector(".context-menu"), "the bar's menu opened over a dropdown").toBeNull();
    // Positive control: the same right-click on the bar's own label DOES open it.
    rightClick(el.querySelector(".propbar-gtoggle")!);
    expect(document.querySelector(".context-menu"), "a group button opens the bar's menu").not.toBeNull();
  });
});

/** Drag a grip from (x0, y0) to (x1, y1) and let go — or not. */
const drag = (grip: Element, from: [number, number], to: [number, number], release = true) => {
  fire(grip, "pointerdown", ...from);
  fire(grip, "pointermove", from[0] + 10, from[1] + 10);
  fire(grip, "pointermove", ...to);
  if (release) fire(grip, "pointerup", ...to);
};

describe("⛔⛔ drag a bar to an edge — both bars, one setter", () => {
  for (const [name, mount, field, gripSel] of [
    ["the properties bar", mountBar, "propertiesBarDock", '.bar-dockgrip[data-bar="propbar"]'],
    ["the ribbon", mountRibbon, "ribbonDock", '.bar-dockgrip[data-bar="ribbon"]'],
  ] as const) {
    it(`⛔ ${name}: the grip dragged near the LEFT edge shows the drop, and the release docks it left`, () => {
      const el = mount();
      const grip = el.querySelector(gripSel)!;
      expect(grip, "no dock grip").not.toBeNull();
      drag(grip, [20, 20], [15, 400], false);
      expect(document.querySelector(".bar-dockdrop")?.getAttribute("data-edge"), "the drop indicator").toBe("left");
      fire(grip, "pointerup", 15, 400);
      expect(drafting()[field]).toBe("left");
      expect(document.querySelector(".bar-dockdrop"), "the indicator goes with the drag").toBeNull();
    });

    it(`⛔ ${name}: Escape cancels — nothing moves`, () => {
      const el = mount();
      const grip = el.querySelector(gripSel)!;
      drag(grip, [20, 20], [1010, 400], false);
      expect(document.querySelector(".bar-dockdrop")?.getAttribute("data-edge")).toBe("right");
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      expect(document.querySelector(".bar-dockdrop")).toBeNull();
      fire(grip, "pointerup", 1010, 400);
      expect(drafting()[field], "Escape left it where it was").toBe("top");
    });

    // ⚠ fix/114: TOOLBARS float on a middle drop (`floatingToolbars.test.tsx`);
    //   the ribbon and the properties bar still never do.
    it(`⛔ ${name}: a drop in the MIDDLE changes nothing — no floating`, () => {
      const el = mount();
      drag(el.querySelector(gripSel)!, [20, 20], [512, 384]);
      expect(drafting()[field]).toBe("top");
    });
  }
});

describe("⛔⛔ drag the inner edge to size a bar — snapping to Small, Medium, Large", () => {
  it("⛔ the properties bar's inner edge, in every dock, toward the drawing grows it", () => {
    // Top: the inner edge is the bottom, toward the drawing is DOWN; and so on.
    const toward: Record<string, [number, number]> = { top: [0, 1], bottom: [0, -1], left: [1, 0], right: [-1, 0] };
    for (const dock of ["top", "bottom", "left", "right"] as const) {
      act(() => useSettingsStore.getState().setDrafting({ propertiesBarDock: dock, propBarSize: "medium" }));
      const el = mountBar();
      const grip = el.querySelector(".bar-sizegrip")!;
      expect(grip.classList.contains(`bar-sizegrip-${dock}`)).toBe(true);
      const [dx, dy] = toward[dock]!;
      fire(grip, "pointerdown", 200, 200);
      fire(grip, "pointermove", 200 + dx * 30, 200 + dy * 30);
      expect(el.querySelector<HTMLElement>(".propbar")!.dataset.size, `${dock}: live`).toBe("large");
      expect(drafting().propBarSize, `${dock}: not stored until the release`).toBe("medium");
      fire(grip, "pointerup", 200 + dx * 30, 200 + dy * 30);
      expect(drafting().propBarSize, `${dock}: toward the drawing`).toBe("large");
      fire(grip, "pointerdown", 200, 200);
      fire(grip, "pointerup", 200 - dx * 60, 200 - dy * 60);
      expect(drafting().propBarSize, `${dock}: away from it, two steps`).toBe("small");
      act(() => root!.unmount());
      host!.remove();
    }
  });

  it("⛔ Escape cancels a size drag, back to the size it started at", () => {
    const el = mountBar();
    const grip = el.querySelector(".bar-sizegrip")!;
    fire(grip, "pointerdown", 200, 200);
    fire(grip, "pointermove", 200, 240);
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(el.querySelector<HTMLElement>(".propbar")!.dataset.size).toBe("medium");
    fire(grip, "pointerup", 200, 240);
    expect(drafting().propBarSize).toBe("medium");
  });

  it("⛔ the ribbon: SHIFT-drag on its inner edge snaps the icon size; a plain drag still adds lines", () => {
    const el = mountRibbon();
    const grip = el.querySelector(".ribbon-grip")!;
    fire(grip, "pointerdown", 200, 100, { shiftKey: true });
    fire(grip, "pointermove", 200, 130);
    fire(grip, "pointerup", 200, 130);
    expect(drafting().ribbonIconSize, "the field RIBBONICONS writes").toBe("large");
    fire(grip, "pointerdown", 200, 100);
    fire(grip, "pointermove", 200, 160);
    fire(grip, "pointerup", 200, 160);
    expect(drafting().ribbonIconSize, "no Shift: the size is left alone").toBe("large");
  });
});

describe("the arithmetic", () => {
  it("⚠ nearestEdge: each edge's zone, the nearest wins, and the middle is null", () => {
    expect(nearestEdge(10, 384, 1024, 768)).toBe("left");
    expect(nearestEdge(1014, 384, 1024, 768)).toBe("right");
    expect(nearestEdge(512, 5, 1024, 768)).toBe("top");
    expect(nearestEdge(512, 760, 1024, 768)).toBe("bottom");
    expect(nearestEdge(512, 384, 1024, 768)).toBeNull();
    expect(nearestEdge(20, 10, 1024, 768), "a corner: the nearer edge by share").toBe("top");
  });

  it("⚠ sizeForDrag snaps by 24px steps and clamps at the ends", () => {
    expect(sizeForDrag("medium", 11)).toBe("medium");
    expect(sizeForDrag("medium", 13)).toBe("large");
    expect(sizeForDrag("medium", -13)).toBe("small");
    expect(sizeForDrag("small", -200)).toBe("small");
    expect(sizeForDrag("small", 200)).toBe("large");
  });
});
