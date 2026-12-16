// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { useSettingsStore } from "../state/settingsStore";
import { t } from "../i18n/t";
import { FloatingToolbars, ToolbarEdge } from "./Toolbars";
import { ALL_SETTING_ROWS } from "./settings/settingsSchema";
import { write } from "./settings/settingPath";
import { floatToolbar, floatingToolbars, toolbarsOnEdge, type ToolbarId } from "./toolbarModel";

/**
 * ⛔⛔ fix/114 (2026-10-31) — FLOATING TOOLBARS. The owner: *"option to undock the
 * tool bars should be a thing"*; ruled: float INSIDE the window, over the drawing
 * area, the five toolbars only (the ribbon and the properties bar stay docked —
 * `barMenuDrag.test.tsx` still asserts that a middle drop cancels for both).
 *
 * ⚠ jsdom has no layout, so the drawing area's rect and the palettes' sizes are
 * INJECTED — what a real window reports — and the arithmetic is the code's own.
 * jsdom's window is 1024 × 768; the edge zones are a quarter of it, capped at 160.
 */
const HOST = { left: 100, top: 80, width: 800, height: 600 };
const PALETTE_SIZE = { width: 120, height: 50 };
const PALETTE = { ...PALETTE_SIZE };
const host = { ...HOST };
const rects = new Map<string, DOMRect>();
const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top }) as DOMRect;

const realRect = HTMLElement.prototype.getBoundingClientRect;
const desc = (k: string) => Object.getOwnPropertyDescriptor(HTMLElement.prototype, k) ?? Object.getOwnPropertyDescriptor(Element.prototype, k);
const saved = ["clientWidth", "clientHeight", "offsetWidth", "offsetHeight"].map((k) => [k, desc(k)] as const);
/** The ResizeObservers the layer made, so a test can play a resize. */
const observers: Array<() => void> = [];
/** And the elements each one watches, so a test can play ONE element's resize. */
const watching = new Map<Element, () => void>();
const realRO = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
beforeAll(() => {
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this.dataset.toolbarFloatHost) return rect(host.left, host.top, host.width, host.height);
    const r = this.dataset.toolbar ? rects.get(this.dataset.toolbar) : undefined;
    return r ?? realRect.call(this);
  };
  const size = (k: "width" | "height", own: boolean) =>
    function (this: HTMLElement) {
      if (this.dataset.toolbarFloatHost) return host[k];
      if (!own && this.classList.contains("toolbar-palette")) return PALETTE[k];
      return 0;
    };
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: size("width", true) });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: size("height", true) });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: size("width", false) });
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: size("height", false) });
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    private cb: () => void;
    constructor(cb: () => void) {
      this.cb = cb;
      observers.push(() => this.cb());
    }
    observe(el: Element) {
      watching.set(el, () => this.cb());
    }
    unobserve() {}
    disconnect() {}
  };
});
afterAll(() => {
  HTMLElement.prototype.getBoundingClientRect = realRect;
  for (const [k, d] of saved) {
    if (d) Object.defineProperty(HTMLElement.prototype, k, d);
    else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k];
  }
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = realRO;
});

let roots: Root[] = [];
const initial = useSettingsStore.getInitialState().drafting;
afterEach(() => {
  act(() => roots.forEach((r) => r.unmount()));
  roots = [];
  rects.clear();
  observers.length = 0;
  watching.clear();
  Object.assign(host, HOST);
  Object.assign(PALETTE, PALETTE_SIZE);
  document.body.innerHTML = "";
  useSettingsStore.getState().setDrafting({
    showToolbars: initial.showToolbars,
    toolbarShown: initial.toolbarShown,
    toolbarDock: initial.toolbarDock,
    toolbarFloat: initial.toolbarFloat,
    toolbarIconSize: initial.toolbarIconSize,
    toolbarLines: initial.toolbarLines,
    toolbarOrder: initial.toolbarOrder,
  });
});

const session = () =>
  new CommandSession(new Drawing("d", "Test"), { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });

/** What the drawing heard: every event that reached the CANVAS, or the drawing area around it. */
let heard: string[] = [];
/**
 * The shell as App.tsx lays it out: the four edges, and the drawing area — the
 * canvas, then the floating layer as its SIBLING over it.
 */
const mount = (s = session()): HTMLElement => {
  heard = [];
  const el = document.createElement("div");
  document.body.appendChild(el);
  const r = createRoot(el);
  roots.push(r);
  const listen = (who: string) => (node: HTMLDivElement | null) => {
    if (!node || node.dataset.wired) return;
    node.dataset.wired = "1";
    for (const type of ["pointerdown", "pointermove", "pointerup", "mousedown", "click", "dblclick", "wheel", "contextmenu"])
      node.addEventListener(type, (e) => heard.push(`${who}:${type}${e.target === node ? "" : "(bubbled)"}`));
  };
  act(() =>
    r.render(
      <>
        {(["top", "bottom", "left", "right"] as const).map((e) => (
          <div key={e} data-slot={e}>
            <ToolbarEdge session={s} edge={e} />
          </div>
        ))}
        <div data-drawing-area ref={listen("area")} style={{ position: "relative" }}>
          <div data-canvas ref={listen("canvas")} />
          <FloatingToolbars session={s} />
        </div>
      </>,
    ),
  );
  return el;
};
const set = (d: Partial<ReturnType<typeof useSettingsStore.getState>["drafting"]>) =>
  act(() => useSettingsStore.getState().setDrafting(d));
const shown = (ids: ToolbarId[]) => ({
  showToolbars: true,
  toolbarShown: {
    ...initial.toolbarShown,
    draw: ids.includes("draw"),
    modify: ids.includes("modify"),
    annotate: ids.includes("annotate"),
    structure: ids.includes("structure"),
    model: ids.includes("model"),
  },
});
const drafting = () => useSettingsStore.getState().drafting;
const fire = (el: Element, type: string, x: number, y: number, extra: MouseEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, ...extra }));
  });
const escape = () =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
const palette = (id: ToolbarId) => document.querySelector<HTMLElement>(`.toolbar-palette[data-floating="${id}"]`);
const titleOf = (id: ToolbarId) => palette(id)!.querySelector<HTMLElement>(".toolbar-palette-title")!;
const at = (el: HTMLElement) => [parseFloat(el.style.left), parseFloat(el.style.top)];
const menuRow = (label: string) => {
  const popup = document.querySelector<HTMLElement>(".context-menu");
  expect(popup, "no menu").not.toBeNull();
  const row = [...popup!.querySelectorAll<HTMLElement>(".context-menu-choices")].find(
    (r) => r.querySelector(".context-menu-choices-label")?.textContent === label,
  );
  expect(row, `no ${label} row`).toBeDefined();
  return [...row!.querySelectorAll<HTMLButtonElement>("button")];
};
/**
 * The DRAWING AREA's resize, alone: its own observer, not the palettes'. ⚠ A
 * window shrinking does not resize a palette, so playing every observer at once
 * would let a palette's own observer stand in for the area's.
 */
const areaResized = () => {
  const own = watching.get(document.querySelector("[data-toolbar-float-host]")!);
  expect(own, "the layer watches the drawing area's size").toBeDefined();
  own!();
};
const rightClick = (el: Element) => fire(el, "contextmenu", 300, 200, { button: 2 });
const DOCK = () => t("interface.ribbonDock.label");
const FLOATING = () => t("interface.dock.float");

describe("⛔⛔ a docked toolbar's grip, released away from every edge, FLOATS it there", () => {
  it("⛔ at the drop point, over the drawing area, and the place persists", () => {
    set({ ...shown(["draw", "modify"]), toolbarDock: { ...initial.toolbarDock, draw: "top", modify: "top" } });
    const el = mount();
    const grip = el.querySelector('.bar-dockgrip[data-bar="toolbar:draw"]')!;
    fire(grip, "pointerdown", 5, 10);
    fire(grip, "pointermove", 30, 30);
    fire(grip, "pointermove", 500, 400);
    expect(document.querySelector(".bar-dockdrop")?.getAttribute("data-edge"), "no edge is offered in the middle").toBe("");
    fire(grip, "pointerup", 500, 400);
    expect(drafting().toolbarDock.draw).toBe("float");
    // ⚠ As FRACTIONS of the drawing area, so a window resize keeps its place.
    expect(drafting().toolbarFloat.draw).toEqual({ x: (500 - 100) / 800, y: (400 - 80) / 600 });
    expect(toolbarsOnEdge(drafting(), "top"), "it left the top edge").toEqual(["modify"]);
    const p = palette("draw");
    expect(p, "a palette over the drawing area").not.toBeNull();
    expect(p!.closest("[data-drawing-area]"), "inside the drawing area").not.toBeNull();
    expect(at(p!), "its top-left at the drop point, in the area's coordinates").toEqual([400, 320]);
    expect(drafting().toolbarDock.modify, "the other is untouched").toBe("top");
  });

  it("⚠ a short press is not a drag: nothing floats", () => {
    set({ ...shown(["draw"]), toolbarDock: { ...initial.toolbarDock, draw: "top" } });
    const el = mount();
    const grip = el.querySelector('.bar-dockgrip[data-bar="toolbar:draw"]')!;
    fire(grip, "pointerdown", 500, 400);
    fire(grip, "pointerup", 501, 400);
    expect(drafting().toolbarDock.draw).toBe("top");
  });

  it("⚠ Escape mid-drag cancels: still docked, nowhere floated", () => {
    set({ ...shown(["draw"]), toolbarDock: { ...initial.toolbarDock, draw: "top" } });
    const el = mount();
    const grip = el.querySelector('.bar-dockgrip[data-bar="toolbar:draw"]')!;
    fire(grip, "pointerdown", 5, 10);
    fire(grip, "pointermove", 30, 30);
    fire(grip, "pointermove", 500, 400);
    escape();
    fire(grip, "pointerup", 500, 400);
    expect(drafting().toolbarDock.draw).toBe("top");
    expect(palette("draw")).toBeNull();
  });
});

describe("⛔⛔ Dock ▸ Floating — the right-click menu and Settings", () => {
  it("⛔ the menu's Dock row offers Floating, and choosing it floats the toolbar", () => {
    set({ ...shown(["annotate"]), toolbarDock: { ...initial.toolbarDock, annotate: "left" } });
    const el = mount();
    rightClick(el.querySelector('.toolbar[data-toolbar="annotate"]')!);
    const row = menuRow(DOCK());
    expect(row.map((b) => b.textContent)).toEqual([
      t("interface.dock.top"),
      t("interface.dock.bottom"),
      t("interface.dock.left"),
      t("interface.dock.right"),
      FLOATING(),
    ]);
    act(() => row.find((b) => b.textContent === FLOATING())!.click());
    expect(drafting().toolbarDock.annotate).toBe("float");
    expect(palette("annotate"), "a palette, at its default floating place").not.toBeNull();
  });

  it("⛔ a floating toolbar's own menu has Floating LIT, and an edge docks it again", () => {
    set({ ...shown(["model"]), toolbarDock: { ...initial.toolbarDock, model: "float" } });
    mount();
    rightClick(titleOf("model"));
    const row = menuRow(DOCK());
    const lit = row.filter((b) => b.getAttribute("aria-pressed") === "true" || b.classList.contains("on") || b.getAttribute("aria-checked") === "true");
    expect(lit.map((b) => b.textContent)).toEqual([FLOATING()]);
    act(() => row.find((b) => b.textContent === t("interface.dock.right"))!.click());
    expect(drafting().toolbarDock.model).toBe("right");
    expect(palette("model")).toBeNull();
    expect(document.querySelector('[data-slot="right"] .toolbar[data-toolbar="model"]')).not.toBeNull();
  });

  it("⛔ Settings: each toolbar's position row offers Floating (a dropdown — five do not fit a segmented row), and it writes the same setting", () => {
    for (const id of ["draw", "modify", "annotate", "structure", "model"] as const) {
      const row = ALL_SETTING_ROWS.find((r) => r.key === `toolbarDock.${id}`)!;
      expect(row.control.kind).toBe("choice");
      if (row.control.kind !== "choice") continue;
      expect(row.control.options).toEqual(["top", "bottom", "left", "right", "float"]);
      expect(row.control.optionKeys?.[4]).toBe("interface.dock.float");
      expect(row.control.segmented, `${id}: not a segmented row`).toBeFalsy();
    }
    set(shown(["structure"]));
    act(() => {
      const st = useSettingsStore.getState();
      st.setDrafting(write(st.drafting, "toolbarDock.structure", "float"));
    });
    expect(drafting().toolbarDock.structure).toBe("float");
    mount();
    expect(palette("structure")).not.toBeNull();
  });
});

describe("⛔⛔ the floating palette: its title strip moves it, docks it, and closes it", () => {
  const floatDraw = (x = 0.5, y = 0.5) =>
    set({
      ...shown(["draw", "annotate", "model"]),
      toolbarDock: { ...initial.toolbarDock, draw: "float", annotate: "top", model: "top" },
      toolbarFloat: { ...initial.toolbarFloat, draw: { x, y } },
    });

  it("⛔ the strip carries the toolbar's NAME and a close ×; the buttons keep their rows and size", () => {
    floatDraw();
    set({ toolbarLines: { ...initial.toolbarLines, draw: 2 }, toolbarIconSize: "large" });
    mount();
    const p = palette("draw")!;
    expect(p.querySelector(".toolbar-palette-name")!.textContent).toBe(t("toolbar.name.draw"));
    expect(p.querySelector(".toolbar-palette-close")).not.toBeNull();
    const strip = p.querySelector<HTMLElement>(".toolbar")!;
    expect(strip.dataset.lines).toBe("2");
    expect(strip.style.getPropertyValue("--toolbar-lines")).toBe("2");
    expect(strip.dataset.size).toBe("large");
    expect(strip.querySelectorAll(".toolbar-btn").length, "its buttons are there").toBeGreaterThan(0);
    // ⚠ No dock grip and no inner-edge grip: the strip IS its grip.
    expect(p.querySelector(".bar-dockgrip")).toBeNull();
    expect(p.querySelector(".bar-sizegrip")).toBeNull();
  });

  it("⛔ dragging the strip moves it — live, then stored where it was let go", () => {
    floatDraw();
    mount();
    expect(at(palette("draw")!)).toEqual([400, 300]);
    const strip = titleOf("draw");
    fire(strip, "pointerdown", 520, 310);
    fire(strip, "pointermove", 560, 340);
    expect(at(palette("draw")!), "it follows the pointer").toEqual([440, 330]);
    fire(strip, "pointermove", 600, 370);
    fire(strip, "pointerup", 600, 370);
    // Moved by (80, 60) from (400, 300): (480, 360) of 800 × 600.
    expect(drafting().toolbarFloat.draw).toEqual({ x: 0.6, y: 0.6 });
    expect(drafting().toolbarDock.draw).toBe("float");
    expect(at(palette("draw")!)).toEqual([480, 360]);
  });

  it("⛔ dragged to an EDGE, it docks there — at the pointer's place, with the insertion marker", () => {
    floatDraw();
    rects.set("annotate", rect(0, 0, 200, 30));
    rects.set("model", rect(200, 0, 200, 30));
    mount();
    const strip = titleOf("draw");
    fire(strip, "pointerdown", 520, 310);
    fire(strip, "pointermove", 500, 250);
    // Annotate 0–200, Model 200–400: short of Model's middle (300) is before it.
    fire(strip, "pointermove", 250, 20);
    expect(document.querySelector(".bar-dockdrop")?.getAttribute("data-edge")).toBe("top");
    const mark = document.querySelector<HTMLElement>(".bar-insertmark");
    expect(mark, "the insertion marker shows where").not.toBeNull();
    expect(mark!.dataset.index, "between Annotate and Model").toBe("1");
    fire(strip, "pointerup", 250, 20);
    expect(drafting().toolbarDock.draw).toBe("top");
    expect(toolbarsOnEdge(drafting(), "top")).toEqual(["annotate", "draw", "model"]);
    expect(palette("draw")).toBeNull();
  });

  it("⚠ Escape mid-drag puts it back and stores nothing", () => {
    floatDraw();
    mount();
    const strip = titleOf("draw");
    fire(strip, "pointerdown", 520, 310);
    fire(strip, "pointermove", 560, 340);
    fire(strip, "pointermove", 350, 20);
    escape();
    expect(at(palette("draw")!), "back where it was").toEqual([400, 300]);
    expect(document.querySelector(".bar-dockdrop")).toBeNull();
    fire(strip, "pointerup", 350, 20);
    expect(drafting().toolbarDock.draw).toBe("float");
    expect(drafting().toolbarFloat.draw).toEqual({ x: 0.5, y: 0.5 });
  });

  it("⛔ the close × turns the toolbar OFF — and pressing it is not a drag", () => {
    floatDraw();
    mount();
    const x = palette("draw")!.querySelector<HTMLButtonElement>(".toolbar-palette-close")!;
    expect(x.getAttribute("aria-label")).toBe(t("toolbar.float.close", { name: t("toolbar.name.draw") }));
    fire(x, "pointerdown", 600, 310);
    fire(x, "pointermove", 700, 400);
    expect(titleOf("draw").classList.contains("dragging"), "the × started no drag").toBe(false);
    act(() => x.click());
    expect(drafting().toolbarShown.draw).toBe(false);
    expect(palette("draw")).toBeNull();
    expect(drafting().toolbarDock.draw, "its place is kept for when it comes back").toBe("float");
  });

  it("⛔ several float; pressing one brings it to the FRONT", () => {
    set({
      ...shown(["draw", "modify"]),
      toolbarDock: { ...initial.toolbarDock, draw: "float", modify: "float" },
    });
    mount();
    const z = (id: ToolbarId) => Number(palette(id)!.style.zIndex);
    fire(palette("draw")!.querySelector(".toolbar-btn")!, "pointerdown", 0, 0);
    expect(z("draw")).toBeGreaterThan(z("modify"));
    fire(palette("modify")!.querySelector(".toolbar-btn")!, "pointerdown", 0, 0);
    expect(z("modify")).toBeGreaterThan(z("draw"));
  });
});

describe("⛔⛔ clamped on screen, as fractions of the drawing area", () => {
  it("⛔ near the far corner it is pulled wholly inside; a SHRUNK window pulls it in again, keeping the stored place", () => {
    set({ ...shown(["draw"]), toolbarDock: { ...initial.toolbarDock, draw: "float" }, toolbarFloat: { ...initial.toolbarFloat, draw: { x: 0.95, y: 0.95 } } });
    mount();
    // 0.95 × 800 = 760, but a 120-wide palette fits only up to 680; 570 → 550.
    expect(at(palette("draw")!)).toEqual([680, 550]);
    Object.assign(host, { width: 400, height: 300 });
    expect(observers.length, "the layer watches the drawing area's size").toBeGreaterThan(0);
    act(() => areaResized());
    expect(at(palette("draw")!), "inside the smaller area").toEqual([280, 250]);
    expect(drafting().toolbarFloat.draw, "the stored place is not rewritten by a clamp").toEqual({ x: 0.95, y: 0.95 });
    Object.assign(host, HOST);
    act(() => areaResized());
    expect(at(palette("draw")!), "and back again when it grows").toEqual([680, 550]);
  });

  it("⚠ the model keeps a stored place within the area (0..1), and a floating toolbar is on no edge", () => {
    const s = { ...initial, toolbarShown: { ...initial.toolbarShown, draw: true }, showToolbars: true };
    const p = floatToolbar(s, "draw", { x: -0.2, y: 1.4 });
    expect(p.toolbarFloat!.draw).toEqual({ x: 0, y: 1 });
    expect(p.toolbarDock!.draw).toBe("float");
    const next = { ...s, ...p } as typeof s;
    expect(floatingToolbars(next)).toEqual(["draw"]);
    for (const e of ["top", "bottom", "left", "right"] as const) expect(toolbarsOnEdge(next, e)).not.toContain("draw");
  });

  it("⛔ a palette that GROWS (Large, more rows, a longer name) is pulled back inside, by its own size alone", () => {
    set({ ...shown(["draw"]), toolbarDock: { ...initial.toolbarDock, draw: "float" }, toolbarFloat: { ...initial.toolbarFloat, draw: { x: 0.8, y: 0.5 } } });
    mount();
    expect(at(palette("draw")!)).toEqual([640, 300]);
    Object.assign(PALETTE, { width: 200 });
    const own = watching.get(palette("draw")!);
    expect(own, "the palette watches its own size").toBeDefined();
    act(() => own!());
    expect(at(palette("draw")!), "800 - 200").toEqual([600, 300]);
  });

  it("⚠ a fraction keeps its place across a resize that has room", () => {
    set({ ...shown(["draw"]), toolbarDock: { ...initial.toolbarDock, draw: "float" }, toolbarFloat: { ...initial.toolbarFloat, draw: { x: 0.25, y: 0.5 } } });
    mount();
    expect(at(palette("draw")!)).toEqual([200, 300]);
    Object.assign(host, { width: 1600, height: 900 });
    act(() => areaResized());
    expect(at(palette("draw")!)).toEqual([400, 450]);
  });
});

describe("⛔⛔ a palette never steals the drawing's input — nor the drawing its", () => {
  it("⛔ a press, click, wheel or double-click on a palette never reaches the canvas, and a button runs its command", () => {
    set({ ...shown(["draw"]), toolbarDock: { ...initial.toolbarDock, draw: "float" } });
    const s = session();
    const ran: string[] = [];
    s.run = ((def: { id: string }) => {
      ran.push(def.id);
      return Promise.resolve();
    }) as never;
    mount(s);
    const btn = palette("draw")!.querySelector<HTMLButtonElement>(".toolbar-btn")!;
    const up: string[] = [];
    const onWindow = (e: Event) => up.push(e.type);
    const types = ["pointermove", "wheel", "dblclick"];
    for (const ty of types) window.addEventListener(ty, onWindow);
    for (const type of ["pointerdown", "pointermove", "pointerup", "mousedown", "click", "dblclick"]) fire(btn, type, 10, 10);
    act(() => {
      btn.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 100 }));
    });
    for (const ty of types) window.removeEventListener(ty, onWindow);
    expect(ran.length, "the press ran the button's command").toBe(1);
    expect(heard.filter((h) => h.startsWith("canvas:")), "the canvas heard nothing").toEqual([]);
    // ⚠ The hover, the wheel and the double-click are stopped at the palette too,
    //   so no WINDOW listener reads them as the drawing's; a PRESS still reaches
    //   the window, so the menus' click-away listeners close.
    expect(up, "nothing reached the window").toEqual([]);
  });

  it("⛔ the layer passes the pointer through and only a palette takes it (stylesheet), over the drawing area only (App)", () => {
    const css = readFileSync("src/theme/tokens.css", "utf8") as string;
    const rule = (sel: string) => {
      const m = new RegExp(`\\n${sel.replace(".", "\\.")} \\{([^}]*)\\}`).exec(css);
      expect(m, `no ${sel} rule`).not.toBeNull();
      return m![1]!;
    };
    expect(rule(".toolbar-floats")).toMatch(/pointer-events:\s*none/);
    expect(rule(".toolbar-floats")).toMatch(/position:\s*absolute/);
    expect(rule(".toolbar-floats")).toMatch(/inset:\s*0/);
    expect(rule(".toolbar-palette")).toMatch(/pointer-events:\s*auto/);
    // Below the floating command line (z 100), so a palette never covers it.
    expect(Number(/z-index:\s*(\d+)/.exec(rule(".toolbar-floats"))![1])).toBeLessThan(100);
    // ⚠ App: the layer sits inside the drawing area's own box — after the dock,
    //   a sibling of the canvas rather than inside it, and outside every bar.
    const app = readFileSync("src/ui/App.tsx", "utf8") as string;
    const hostAt = app.indexOf("<div ref={dockHostRef}");
    const layerAt = app.indexOf("<FloatingToolbars");
    expect(hostAt).toBeGreaterThan(0);
    expect(layerAt).toBeGreaterThan(app.indexOf("<DockviewReact", hostAt));
    expect(app.indexOf("</div>", app.indexOf("/>", app.indexOf("getTabContextMenuItems", hostAt)))).toBeGreaterThan(layerAt);
    expect(app.match(/<FloatingToolbars/g), "mounted once").toHaveLength(1);
  });

  it("⚠ a click BESIDE a palette reaches the drawing untouched", () => {
    set({ ...shown(["draw"]), toolbarDock: { ...initial.toolbarDock, draw: "float" } });
    const el = mount();
    fire(el.querySelector("[data-canvas]")!, "pointerdown", 10, 10);
    expect(heard).toContain("canvas:pointerdown");
  });
});
