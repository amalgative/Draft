// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { useSettingsStore } from "../state/settingsStore";
import { mergeSettings } from "../state/settingsPersistence";
import { t } from "../i18n/t";
import { FloatingToolbars, ToolbarEdge, toolbarToggleItems } from "./Toolbars";
import { sizeBar } from "./barDrag";
import { ALL_SETTING_ROWS } from "./settings/settingsSchema";
import { write } from "./settings/settingPath";
import { TOOLBAR_SIZES } from "./toolbarIds";
import { palettes, toolbarOrder, toolbarsOnEdge, type ToolbarId } from "./toolbarModel";

/**
 * ⛔⛔ fix/121 (2026-10-31) — the owner's follow-ups after trying the toolbars:
 *
 *   1. *"if you set the number of rows on a toolbar that is docked in a location,
 *      all of the other toolbars that are docked in the location should also go
 *      to that number of rows"* — rows per EDGE (and per floating palette).
 *   4. *"if you turn on a toolbar it should go to the location of the current
 *      toolbar that you selected the right click from"*.
 *   5. *"if you undock a tool bar and have it floating in window space you should
 *      be able to dock it to other toolbars in space"* — JOIN ONE PALETTE.
 *   6. *"i think the toolbar size icons should have 2 more larger sizes"*.
 *
 * (Item 2, the grips lining up, is a layout property: `tools/propbarLayout.test.ts`
 * pins it and WebKitGTK measured it.)
 *
 * ⚠ jsdom has no layout, so the drawing area, the palettes and the toolbars'
 * rects are INJECTED — what a real window reports — and the arithmetic is the
 * code's own. jsdom's window is 1024 × 768; the edge zones are 160px.
 */
const HOST = { left: 100, top: 80, width: 800, height: 600 };
const rects = new Map<string, DOMRect>();
const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top }) as DOMRect;
const realRect = HTMLElement.prototype.getBoundingClientRect;
const desc = (k: string) => Object.getOwnPropertyDescriptor(HTMLElement.prototype, k) ?? Object.getOwnPropertyDescriptor(Element.prototype, k);
const saved = ["clientWidth", "clientHeight", "offsetWidth", "offsetHeight"].map((k) => [k, desc(k)] as const);
const realRO = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
beforeAll(() => {
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this.dataset.toolbarFloatHost) return rect(HOST.left, HOST.top, HOST.width, HOST.height);
    const key = this.dataset.palette ? `palette:${this.dataset.palette}` : this.dataset.toolbar;
    const r = key ? rects.get(key) : undefined;
    return r ?? realRect.call(this);
  };
  const size = (k: "width" | "height", own: boolean) =>
    function (this: HTMLElement) {
      if (this.dataset.toolbarFloatHost) return HOST[k];
      if (!own && this.classList.contains("toolbar-palette")) return k === "width" ? 200 : 60;
      return 0;
    };
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: size("width", true) });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: size("height", true) });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: size("width", false) });
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: size("height", false) });
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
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
  document.body.innerHTML = "";
  useSettingsStore.getState().setDrafting({
    showToolbars: initial.showToolbars,
    toolbarShown: initial.toolbarShown,
    toolbarDock: initial.toolbarDock,
    toolbarFloat: initial.toolbarFloat,
    toolbarIconSize: initial.toolbarIconSize,
    toolbarLines: initial.toolbarLines,
    toolbarEdgeLines: initial.toolbarEdgeLines,
    toolbarPalette: initial.toolbarPalette,
    toolbarOrder: initial.toolbarOrder,
    ribbonIconSize: initial.ribbonIconSize,
    propBarSize: initial.propBarSize,
  });
});

const session = () =>
  new CommandSession(new Drawing("d", "Test"), { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
const mount = (): HTMLElement => {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const r = createRoot(el);
  roots.push(r);
  const s = session();
  act(() =>
    r.render(
      <>
        {(["top", "bottom", "left", "right"] as const).map((e) => (
          <div key={e} data-slot={e}>
            <ToolbarEdge session={s} edge={e} />
          </div>
        ))}
        <div data-drawing-area style={{ position: "relative" }}>
          <FloatingToolbars session={s} />
        </div>
      </>,
    ),
  );
  return el;
};
const drafting = () => useSettingsStore.getState().drafting;
const set = (d: Partial<ReturnType<typeof drafting>>) => act(() => useSettingsStore.getState().setDrafting(d));
const show = (ids: ToolbarId[]) => ({
  showToolbars: true,
  toolbarShown: Object.fromEntries((["draw", "modify", "annotate", "structure", "model"] as const).map((k) => [k, ids.includes(k)])) as Record<ToolbarId, boolean>,
});
const fire = (el: Element, type: string, x: number, y: number, extra: MouseEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, ...extra }));
  });
const strip = (id: ToolbarId) => document.querySelector<HTMLElement>(`.toolbar[data-toolbar="${id}"]`)!;
const rightClick = (el: Element) => fire(el, "contextmenu", 300, 200, { button: 2 });
const row = (label: string) => {
  const r = [...document.querySelectorAll<HTMLElement>(".context-menu .context-menu-choices")].find(
    (x) => x.querySelector(".context-menu-choices-label")?.textContent === label,
  );
  expect(r, `no ${label} row`).toBeDefined();
  return [...r!.querySelectorAll<HTMLButtonElement>("button")];
};
const press = (label: string, seg: string) => act(() => row(label).find((b) => b.textContent === seg)!.click());

// ---------------------------------------------------------------------------
describe("⛔⛔ 1 · rows belong to the EDGE: every toolbar there follows", () => {
  it("⛔ Rows 3 from ONE top toolbar's menu: every top toolbar lays out in 3 rows; the left edge is untouched", () => {
    set({ ...show(["draw", "annotate", "modify"]), toolbarDock: { ...initial.toolbarDock, draw: "top", annotate: "top", modify: "left" } });
    mount();
    rightClick(strip("draw"));
    press(t("toolbar.menu.rows"), "3");
    expect(drafting().toolbarEdgeLines.top).toBe(3);
    expect(strip("draw").dataset.lines).toBe("3");
    expect(strip("annotate").dataset.lines, "the OTHER top toolbar follows").toBe("3");
    expect(strip("annotate").style.getPropertyValue("--toolbar-lines")).toBe("3");
    expect(strip("modify").dataset.lines, "not in the same location: disregarded").toBe("1");
  });

  it("⛔ the inner-edge drag on any toolbar at the edge sets the edge — the other follows, live", () => {
    set({ ...show(["draw", "annotate"]), toolbarDock: { ...initial.toolbarDock, draw: "top", annotate: "top" } });
    const el = mount();
    const grip = el.querySelector('.bar-sizegrip[data-bar="toolbar:annotate"]')!;
    fire(grip, "pointerdown", 100, 30);
    fire(grip, "pointermove", 100, 53);
    expect(strip("draw").dataset.lines, "Draw follows Annotate's drag").toBe("2");
    fire(grip, "pointerup", 100, 53);
    expect(drafting().toolbarEdgeLines.top).toBe(2);
  });

  it("⛔ Settings: one row per EDGE (none per toolbar), and a write moves every toolbar there", () => {
    const keys = ALL_SETTING_ROWS.map((r) => r.key);
    expect(keys.filter((k) => k.startsWith("toolbarEdgeLines."))).toEqual([
      "toolbarEdgeLines.top",
      "toolbarEdgeLines.bottom",
      "toolbarEdgeLines.left",
      "toolbarEdgeLines.right",
    ]);
    expect(keys.filter((k) => k.startsWith("toolbarLines.")), "fix/113's per-toolbar rows are gone").toEqual([]);
    set({ ...show(["modify", "structure"]), toolbarDock: { ...initial.toolbarDock, modify: "left", structure: "left" } });
    mount();
    act(() => {
      const st = useSettingsStore.getState();
      st.setDrafting(write(st.drafting, "toolbarEdgeLines.left", 4));
    });
    expect([strip("modify").dataset.lines, strip("structure").dataset.lines]).toEqual(["4", "4"]);
  });

  it("⛔ a toolbar MOVED to another edge takes that edge's count", () => {
    set({
      ...show(["draw", "modify"]),
      toolbarDock: { ...initial.toolbarDock, draw: "top", modify: "left" },
      toolbarEdgeLines: { top: 1, bottom: 1, left: 3, right: 1 },
    });
    mount();
    expect(strip("draw").dataset.lines).toBe("1");
    act(() => {
      const st = useSettingsStore.getState();
      st.setDrafting({ toolbarDock: { ...st.drafting.toolbarDock, draw: "left" } });
    });
    expect(strip("draw").dataset.lines).toBe("3");
  });

  it("⛔ MIGRATION: a profile with per-toolbar rows gets each edge's LARGEST shown count; a saved per-edge count wins", () => {
    const d = useSettingsStore.getInitialState().drafting;
    const old = {
      showToolbars: true,
      toolbarShown: { draw: true, modify: true, annotate: true, structure: false, model: false },
      toolbarDock: { draw: "top", modify: "left", annotate: "top", structure: "top", model: "right" },
      toolbarLines: { draw: 2, modify: 4, annotate: 3, structure: 4, model: 2 },
    };
    // Top: Draw 2 and Annotate 3 shown — 3 (Structure's 4 is hidden). Left: Modify 4.
    // Right: only hidden Model — its 2. Bottom: nothing — 1.
    expect(mergeSettings(d, old).toolbarEdgeLines).toEqual({ top: 3, bottom: 1, left: 4, right: 2 });
    expect(mergeSettings(d, { ...old, toolbarEdgeLines: { top: 1, bottom: 2, left: 1, right: 1 } }).toolbarEdgeLines).toEqual({
      top: 1,
      bottom: 2,
      left: 1,
      right: 1,
    });
    expect(mergeSettings(d, {}).toolbarEdgeLines, "no rows saved at all: the defaults").toEqual(d.toolbarEdgeLines);
  });
});

// ---------------------------------------------------------------------------
describe("⛔⛔ 4 · turned on from a toolbar's menu, a toolbar lands BESIDE it", () => {
  it("⛔ docked: same edge, right after it — not at its own saved edge", () => {
    set({
      ...show(["draw", "annotate"]),
      toolbarDock: { ...initial.toolbarDock, draw: "top", annotate: "top", model: "right" },
      toolbarOrder: ["draw", "annotate", "modify", "structure", "model"],
    });
    mount();
    rightClick(strip("draw"));
    press(t("toolbar.name.model"), t("propBar.menu.on"));
    expect(drafting().toolbarDock.model).toBe("top");
    expect(toolbarsOnEdge(drafting(), "top")).toEqual(["draw", "model", "annotate"]);
  });

  it("⛔ floating: into the same palette, right after it", () => {
    set({ ...show(["draw"]), toolbarDock: { ...initial.toolbarDock, draw: "float", modify: "bottom" } });
    mount();
    rightClick(document.querySelector(".toolbar-palette-title")!);
    press(t("toolbar.name.modify"), t("propBar.menu.on"));
    expect(drafting().toolbarDock.modify).toBe("float");
    expect(palettes(drafting()).map((p) => p.members)).toEqual([["draw", "modify"]]);
  });

  it("⚠ from any other surface (the ribbon, the properties bar, the rail, a window): its own saved place", () => {
    set({ ...show(["draw"]), toolbarDock: { ...initial.toolbarDock, draw: "top", model: "right" } });
    const items = toolbarToggleItems();
    const modelRow = items.find((i) => i.label === t("toolbar.name.model"))!;
    act(() => modelRow.choices!.find((c) => c.label === t("propBar.menu.on"))!.onClick());
    expect(drafting().toolbarDock.model).toBe("right");
  });

  it("⚠ turning OFF from a toolbar's menu moves nothing", () => {
    set({ ...show(["draw", "model"]), toolbarDock: { ...initial.toolbarDock, draw: "top", model: "right" } });
    mount();
    rightClick(strip("draw"));
    press(t("toolbar.name.model"), t("propBar.menu.off"));
    expect(drafting().toolbarShown.model).toBe(false);
    expect(drafting().toolbarDock.model).toBe("right");
  });
});

// ---------------------------------------------------------------------------
describe("⛔⛔ 5 · floating toolbars JOIN one palette", () => {
  /** Draw floating at (100, 100)–(300, 160); Modify floating at (500, 300)–(700, 360). */
  const twoPalettes = () => {
    set({
      ...show(["draw", "modify"]),
      toolbarDock: { ...initial.toolbarDock, draw: "float", modify: "float" },
      toolbarFloat: { ...initial.toolbarFloat, draw: { x: 0, y: 0.033 }, modify: { x: 0.5, y: 0.367 } },
    });
    rects.set("palette:draw", rect(100, 100, 200, 60));
    rects.set("palette:modify", rect(500, 300, 200, 60));
    rects.set("modify", rect(500, 318, 200, 42));
    return mount();
  };
  const title = (key: string) => document.querySelector<HTMLElement>(`.toolbar-palette[data-palette="${key}"] .toolbar-palette-title`)!;

  it("⛔ Draw's title strip dropped on Modify's palette: ONE palette, both side by side, one title — the marker shown inside it", () => {
    twoPalettes();
    const strip0 = title("draw");
    fire(strip0, "pointerdown", 150, 105);
    fire(strip0, "pointermove", 200, 150);
    fire(strip0, "pointermove", 690, 330);
    const mark = document.querySelector<HTMLElement>(".bar-insertmark");
    expect(mark, "the insertion marker, inside the palette").not.toBeNull();
    expect(mark!.dataset.index, "after Modify").toBe("1");
    expect(mark!.style.left).toBe("699px");
    expect(document.querySelector(".bar-dockdrop")?.getAttribute("data-edge"), "no edge offered").toBe("");
    fire(strip0, "pointerup", 690, 330);
    expect(palettes(drafting()).map((p) => p.members)).toEqual([["modify", "draw"]]);
    expect(document.querySelectorAll(".toolbar-palette")).toHaveLength(1);
    const p = document.querySelector<HTMLElement>(".toolbar-palette")!;
    expect(p.querySelectorAll(".toolbar-palette-title"), "one title strip").toHaveLength(1);
    expect(p.querySelector(".toolbar-palette-name")!.textContent).toBe(`${t("category.Modify")} · ${t("category.Draw")}`);
    expect([...p.querySelectorAll<HTMLElement>(".toolbar-palette-body > .toolbar")].map((x) => x.dataset.toolbar)).toEqual(["modify", "draw"]);
    // One place: Draw took the palette's.
    expect(drafting().toolbarFloat.draw).toEqual(drafting().toolbarFloat.modify);
    // Persisted membership.
    expect(drafting().toolbarPalette.draw).toBe(drafting().toolbarPalette.modify);
  });

  it("⛔ a palette inside the TOP edge zone is still a palette: dropping on it joins, it does not dock", () => {
    twoPalettes();
    rects.set("palette:modify", rect(500, 90, 200, 60));
    rects.set("modify", rect(500, 108, 200, 42));
    const strip0 = title("draw");
    fire(strip0, "pointerdown", 150, 105);
    fire(strip0, "pointermove", 200, 150);
    fire(strip0, "pointermove", 520, 120);
    // ⚠ Mid-drag too: the indicator offers the PALETTE, not the top edge.
    expect(document.querySelector(".bar-dockdrop")?.getAttribute("data-edge"), "no edge offered over a palette").toBe("");
    expect(document.querySelector(".bar-insertmark"), "the marker is the palette's").not.toBeNull();
    fire(strip0, "pointerup", 520, 120);
    expect(drafting().toolbarDock.draw).toBe("float");
    expect(palettes(drafting()).map((p) => p.members)).toEqual([["draw", "modify"]]);
  });

  it("⛔ one palette shares its rows; its title strip moves them together; its × closes them all", () => {
    twoPalettes();
    act(() => {
      const st = useSettingsStore.getState();
      st.setDrafting({ toolbarPalette: { ...st.drafting.toolbarPalette, draw: "modify" }, toolbarFloat: { ...st.drafting.toolbarFloat, draw: st.drafting.toolbarFloat.modify } });
    });
    rightClick(title("modify"));
    press(t("toolbar.menu.rows"), "2");
    expect([strip("modify").dataset.lines, strip("draw").dataset.lines]).toEqual(["2", "2"]);
    const tt = title("modify");
    fire(tt, "pointerdown", 600, 305);
    fire(tt, "pointermove", 620, 325);
    fire(tt, "pointerup", 680, 365);
    expect(drafting().toolbarFloat.draw, "moved together").toEqual(drafting().toolbarFloat.modify);
    // Moved by (80, 60) from (0.5, 0.367) of 800 × 600.
    expect(drafting().toolbarFloat.modify.x).toBeCloseTo(0.6, 9);
    expect(drafting().toolbarFloat.modify.y).toBeCloseTo(0.467, 9);
    act(() => document.querySelector<HTMLButtonElement>(".toolbar-palette-close")!.click());
    expect([drafting().toolbarShown.draw, drafting().toolbarShown.modify]).toEqual([false, false]);
  });

  it("⛔ joining FIRST in a palette takes the palette's rows — it does not impose its own", () => {
    twoPalettes();
    act(() => {
      const st = useSettingsStore.getState();
      st.setDrafting({ toolbarLines: { ...st.drafting.toolbarLines, modify: 3, draw: 1 } });
    });
    rects.set("modify", rect(500, 318, 200, 42));
    const strip0 = title("draw");
    fire(strip0, "pointerdown", 150, 105);
    fire(strip0, "pointermove", 200, 150);
    fire(strip0, "pointerup", 505, 330);
    expect(palettes(drafting()).map((p) => p.members), "Draw went in BEFORE Modify").toEqual([["draw", "modify"]]);
    expect([strip("draw").dataset.lines, strip("modify").dataset.lines]).toEqual(["3", "3"]);
  });

  it("⛔ Rows set from the SECOND toolbar's own menu sets the whole palette", () => {
    twoPalettes();
    act(() => {
      const st = useSettingsStore.getState();
      st.setDrafting({ toolbarPalette: { ...st.drafting.toolbarPalette, draw: "modify" } });
    });
    const [first, second] = palettes(drafting())[0]!.members;
    rightClick(strip(second!));
    press(t("toolbar.menu.rows"), "2");
    expect([strip(first!).dataset.lines, strip(second!).dataset.lines]).toEqual(["2", "2"]);
  });

  it("⛔ pulled OUT by its own grip: alone at the drop point; or docked, dropped at an edge", () => {
    twoPalettes();
    act(() => {
      const st = useSettingsStore.getState();
      st.setDrafting({ toolbarPalette: { ...st.drafting.toolbarPalette, draw: "modify" } });
    });
    const own = document.querySelector('.toolbar[data-toolbar="draw"] .bar-dockgrip')!;
    expect(own, "in a palette of several, each toolbar has its own grip").not.toBeNull();
    fire(own, "pointerdown", 650, 330);
    fire(own, "pointermove", 600, 450);
    fire(own, "pointerup", 400, 500);
    const ps = palettes(drafting());
    expect(ps.map((p) => p.members).sort()).toEqual([["draw"], ["modify"]]);
    expect(drafting().toolbarFloat.draw).toEqual({ x: (400 - 100) / 800, y: (500 - 80) / 600 });
    // …and the other one: dock Modify by its own grip? It is alone now — its title strip.
    const tt = title(ps.find((p) => p.members[0] === "modify")!.key);
    fire(tt, "pointerdown", 600, 305);
    fire(tt, "pointermove", 600, 400);
    fire(tt, "pointerup", 1010, 400);
    expect(drafting().toolbarDock.modify).toBe("right");
  });

  it("⚠ a toolbar that floats ALONE again (menu or drop) is never pulled back into an old palette", () => {
    twoPalettes();
    act(() => {
      const st = useSettingsStore.getState();
      st.setDrafting({ toolbarPalette: { ...st.drafting.toolbarPalette, draw: "modify" } });
    });
    rightClick(strip("draw"));
    press(t("interface.ribbonDock.label"), t("interface.dock.top"));
    rightClick(strip("draw"));
    press(t("interface.ribbonDock.label"), t("interface.dock.float"));
    expect(palettes(drafting()).map((p) => p.members).sort()).toEqual([["draw"], ["modify"]]);
  });

  it("⚠ the stored order and membership survive a reload (one settings object)", () => {
    twoPalettes();
    const strip0 = title("draw");
    fire(strip0, "pointerdown", 150, 105);
    fire(strip0, "pointermove", 200, 150);
    fire(strip0, "pointerup", 510, 330);
    const reloaded = mergeSettings(useSettingsStore.getInitialState().drafting, JSON.parse(JSON.stringify(drafting())));
    expect(palettes(reloaded).map((p) => p.members)).toEqual([["draw", "modify"]]);
    expect(toolbarOrder(reloaded).indexOf("draw")).toBeLessThan(toolbarOrder(reloaded).indexOf("modify"));
  });
});

// ---------------------------------------------------------------------------
describe("⚠ the insertion marker draws ABOVE the floating toolbars", () => {
  /**
   * MEASURED in WebKitGTK (fix/121): a palette dragged onto another covers it, and
   * at z 61 the marker drew UNDER the floating layer (90) — the drafter saw no
   * marker at all. Read from the stylesheet: jsdom stacks nothing.
   */
  it("⛔ marker z > floating layer z, and still below the floating command line (100)", async () => {
    // @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
    const { readFileSync } = await import("node:fs");
    const css = (readFileSync("src/theme/tokens.css", "utf8") as string).replace(/\/\*[\s\S]*?\*\//g, "");
    const z = (sel: string) => Number(new RegExp(`\\n\\${sel} \\{[^}]*z-index:\\s*(\\d+)`).exec(css)![1]);
    expect(z(".bar-insertmark")).toBeGreaterThan(z(".toolbar-floats"));
    expect(z(".bar-insertmark")).toBeLessThan(100);
  });
});

describe("⛔⛔ a quick flick: the release is read from the gesture, not from a render", () => {
  /**
   * ⚠⚠ FOUND by the WebKitGTK render of item 5: a drag whose release arrived
   * before React had re-rendered its last move did NOTHING — the release read
   * render state (`dragging`) and saw none. Here the whole gesture is ONE act(),
   * so no render happens inside it, exactly as in that run.
   */
  const flick = (el: Element, path: [number, number][]) =>
    act(() => {
      const [first, ...rest] = path;
      el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true, clientX: first![0], clientY: first![1], button: 0 }));
      for (const [x, y] of rest.slice(0, -1))
        el.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
      const [x, y] = rest[rest.length - 1]!;
      el.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
    });

  it("⛔ a docked grip flicked to another edge docks there", () => {
    set({ ...show(["draw"]), toolbarDock: { ...initial.toolbarDock, draw: "top" } });
    const el = mount();
    flick(el.querySelector('.bar-dockgrip[data-bar="toolbar:draw"]')!, [[5, 10], [30, 30], [1010, 400], [1010, 400]]);
    expect(drafting().toolbarDock.draw).toBe("right");
  });

  it("⛔ a palette flicked onto another joins it", () => {
    set({
      ...show(["draw", "modify"]),
      toolbarDock: { ...initial.toolbarDock, draw: "float", modify: "float" },
    });
    rects.set("palette:modify", rect(500, 300, 200, 60));
    rects.set("modify", rect(500, 318, 200, 42));
    mount();
    flick(document.querySelector('.toolbar-palette[data-palette="draw"] .toolbar-palette-title')!, [[150, 105], [200, 150], [690, 330], [690, 330]]);
    expect(palettes(drafting()).map((p) => p.members)).toEqual([["modify", "draw"]]);
  });
});

describe("⛔⛔ 6 · five toolbar sizes", () => {
  it("⛔ the Size row offers Small … XX-Large, and XX-Large draws 40px icons in 44px buttons", () => {
    set({ ...show(["draw"]), toolbarDock: { ...initial.toolbarDock, draw: "top" } });
    mount();
    rightClick(strip("draw"));
    expect(row(t("propBar.menu.size")).map((b) => b.textContent)).toEqual([
      t("interface.iconSize.small"),
      t("interface.iconSize.medium"),
      t("interface.iconSize.large"),
      t("toolbar.size.xlarge"),
      t("toolbar.size.xxlarge"),
    ]);
    press(t("propBar.menu.size"), t("toolbar.size.xxlarge"));
    expect(drafting().toolbarIconSize).toBe("xxlarge");
    expect(strip("draw").style.getPropertyValue("--toolbar-btn")).toBe("44");
    expect(strip("draw").querySelector("svg")!.getAttribute("width")).toBe("40");
  });

  it("⛔ Shift + the inner edge snaps through all FIVE (24px a step)", () => {
    set({ ...show(["draw"]), toolbarDock: { ...initial.toolbarDock, draw: "top" } });
    const el = mount();
    const grip = el.querySelector('.bar-sizegrip[data-bar="toolbar:draw"]')!;
    fire(grip, "pointerdown", 100, 30, { shiftKey: true });
    fire(grip, "pointermove", 100, 102);
    fire(grip, "pointerup", 100, 102);
    expect(drafting().toolbarIconSize, "Medium + 3 steps").toBe("xxlarge");
    expect(TOOLBAR_SIZES).toHaveLength(5);
  });

  it("⚠ only TOOLBARS: the ribbon and the properties bar refuse a size they do not have", () => {
    act(() => sizeBar("ribbon", "xlarge"));
    act(() => sizeBar("propbar", "xxlarge"));
    expect(drafting().ribbonIconSize).toBe(initial.ribbonIconSize);
    expect(drafting().propBarSize).toBe(initial.propBarSize);
  });
});
