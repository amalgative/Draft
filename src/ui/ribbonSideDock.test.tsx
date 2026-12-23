// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Ribbon } from "./Ribbon";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { registry } from "../commands/registry";
import { COMMAND_CATEGORIES } from "../commands/categories";
import { useSettingsStore } from "../state/settingsStore";
import { groupKey, visibleGroups } from "./ribbonCustom";
import { categoryTitle, commandGroupTitle } from "./shellText";
import { commandTitle } from "../commands/commandTitle";
import {
  FLYOUT_PAD_PX,
  LABEL_CLEARANCE_PX,
  RIBBON_DOCKS,
  collapseGlyph,
  collapsedPanelGlyph,
  labelsThatCollide,
  sideDockWidth,
  sideFlyoutPlace,
  type LabelSpan,
  type RibbonDock,
} from "./ribbonLayout";

/**
 * ⛔⛔ THE RIBBON DOCKED TO A SIDE (fix/115).
 *
 * Reported 2026-10-31 by the owner: *"when you dock the ribbon to the side its
 * menus stack strangely"*. Rendered in WebKitGTK on the real component and
 * stylesheet, at every icon size, one to three columns, 720/900/1200 px,
 * English and German: the tab row wrapped into two to four ragged rows, the
 * collapse arrow fell to a row of its own and pointed INTO the drawing from
 * the right dock, the dock grip measured zero px wide, a panel's odd last
 * button sat between two columns, long German labels were cut by the strip's
 * edge, the "»" was a 21px chip, and a flyout that scrolled lost a column to
 * its scrollbar.
 *
 * ⚠ jsdom lays nothing out (`rendered-dom-gate.md`, gate B), so the STRUCTURE
 * and the placement ARITHMETIC are held here; the stylesheet's side-dock rules
 * are pinned in `tools/ribbonSideDock.test.ts`, and the pixels were measured
 * in WebKitGTK.
 */
const observers = new Set<{ cb: () => void }>();
(globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
  cb: () => void;
  constructor(cb: () => void) {
    this.cb = cb;
  }
  observe(): void {
    observers.add(this);
  }
  unobserve(): void {}
  disconnect(): void {
    observers.delete(this);
  }
};

let root: Root | null = null;
let host: HTMLDivElement | null = null;

const render = (): HTMLElement => {
  const d = new Drawing("d", "Test");
  const session = new CommandSession(d, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<Ribbon session={session} />));
  return host.querySelector<HTMLElement>(".ribbon")!;
};

const set = (d: Parameters<ReturnType<typeof useSettingsStore.getState>["setDrafting"]>[0]) =>
  act(() => useSettingsStore.getState().setDrafting(d));
const click = (el: Element) =>
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });

const DEFAULTS = useSettingsStore.getInitialState().drafting;
const SIDES: readonly RibbonDock[] = ["left", "right"];

beforeEach(() => {
  set({
    ribbonDock: DEFAULTS.ribbonDock,
    ribbonIconSize: DEFAULTS.ribbonIconSize,
    ribbonLines: { ...DEFAULTS.ribbonLines },
    ribbonMinimized: false,
    showAllRibbonTabs: true,
    collapsedRibbon: [],
  });
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
});

describe("⛔ the tab strip down a side", () => {
  it("⛔⛔ is a VERTICAL tablist down a side and a horizontal one across the top and bottom", () => {
    for (const dock of RIBBON_DOCKS) {
      set({ ribbonDock: dock });
      const tabs = render().querySelector(".ribbon-tabs")!;
      expect(tabs.getAttribute("role")).toBe("tablist");
      expect(tabs.getAttribute("aria-orientation"), dock).toBe(
        dock === "left" || dock === "right" ? "vertical" : "horizontal",
      );
      act(() => root?.unmount());
      host?.remove();
    }
  });

  it("⛔ holds the grip first, then every tab in the top dock's order, then the arrow", () => {
    for (const dock of SIDES) {
      set({ ribbonDock: dock });
      const kids = [...render().querySelector(".ribbon-tabs")!.children] as HTMLElement[];
      expect(kids[0]!.classList.contains("bar-dockgrip"), `${dock}: the grip leads`).toBe(true);
      const tabs = kids.filter((k) => k.classList.contains("ribbon-tab"));
      expect(tabs.map((t) => t.textContent)).toEqual(COMMAND_CATEGORIES.map((c) => categoryTitle(c)));
      expect(kids[kids.length - 1]!.classList.contains("ribbon-collapse"), `${dock}: the arrow ends it`).toBe(true);
      act(() => root?.unmount());
      host?.remove();
    }
  });

  it("⛔⛔ the collapse arrow points toward the window's EDGE to minimise, from each side", () => {
    for (const dock of SIDES) {
      for (const minimised of [false, true]) {
        set({ ribbonDock: dock, ribbonMinimized: minimised });
        const arrow = render().querySelector(".ribbon-collapse")!;
        expect(arrow.textContent, `${dock}, minimised ${minimised}`).toBe(collapseGlyph(dock, minimised));
        act(() => root?.unmount());
        host?.remove();
      }
    }
    // The glyphs themselves: the right dock is the left one mirrored.
    expect([collapseGlyph("left", false), collapseGlyph("left", true)]).toEqual(["◂", "▸"]);
    expect([collapseGlyph("right", false), collapseGlyph("right", true)]).toEqual(["▸", "◂"]);
  });

  it("⚠ top and bottom keep the arrows they always had", () => {
    expect([collapseGlyph("top", false), collapseGlyph("top", true)]).toEqual(["▴", "▾"]);
    expect([collapseGlyph("bottom", false), collapseGlyph("bottom", true)]).toEqual(["▴", "▾"]);
  });
});

describe("⛔ the panels down a side", () => {
  it("⛔⛔ every tab's panels are STACKED in `groups.ts` order, each caption its own", () => {
    for (const dock of SIDES) {
      set({ ribbonDock: dock });
      const el = render();
      const tabs = [...el.querySelectorAll<HTMLElement>(".ribbon-tab")];
      COMMAND_CATEGORIES.forEach((cat, i) => {
        if (i > 0) click(tabs[i]!);
        if (cat === "BIM") {
          const subTabs = [...el.querySelectorAll<HTMLElement>("button.ribbon-subtab")];
          const allMenus = subTabs[subTabs.length - 1];
          if (allMenus) click(allMenus);
        }
        const want = visibleGroups(cat, DEFAULTS.hiddenRibbon, (id) => registry.get(id) !== undefined).map((g) =>
          commandGroupTitle(cat, g.title),
        );
        expect(want.length, `${cat} has no panels — the comparison would be vacuous`).toBeGreaterThan(0);
        // ⚠ jsdom measures every panel as 0 px in a 0 px column, so after the
        // first tab the overflow shows one panel and holds the rest behind the
        // `»` — whose hint names them, in order. Strip, then flyout, is the
        // order a drafter meets them in.
        const strip = [
          ...el.querySelectorAll(
            ":scope > .ribbon-panels > .ribbon-panel > .ribbon-panel-title, :scope > .ribbon-panels > .ribbon-panel .ribbon-collapsed-label",
          ),
        ].map((t) => t.textContent);
        const more = el.querySelector(".ribbon-more")?.getAttribute("title");
        const got = [...strip, ...(more ? more.split(", ") : [])];
        expect(got, `${dock} / ${cat}`).toEqual(want);
      });
      act(() => root?.unmount());
      host?.remove();
    }
  });

  it("⛔ the strip is `ribbonLines` whole columns wide, per side", () => {
    for (const dock of SIDES) {
      for (const lines of [1, 2, 3]) {
        set({ ribbonDock: dock, ribbonIconSize: "medium", ribbonLines: { ...DEFAULTS.ribbonLines, [dock]: lines } });
        const el = render();
        expect(el.dataset.lines).toBe(String(lines));
        expect(parseFloat(el.style.width)).toBeCloseTo(sideDockWidth(lines, "medium"), 6);
        act(() => root?.unmount());
        host?.remove();
      }
    }
  });

  it("⛔ a collapsed panel's arrow points the way its flyout opens — sideways, toward the drawing", () => {
    for (const dock of RIBBON_DOCKS) {
      set({ ribbonDock: dock, collapsedRibbon: [groupKey("Draw", "Lines")] });
      const btn = render().querySelector(".ribbon-collapsed-btn")!;
      expect(btn.lastElementChild!.textContent, dock).toBe(collapsedPanelGlyph(dock));
      act(() => root?.unmount());
      host?.remove();
    }
    expect(collapsedPanelGlyph("left")).toBe("▸");
    expect(collapsedPanelGlyph("right")).toBe("◂");
    expect(collapsedPanelGlyph("top")).toBe("▾");
    expect(collapsedPanelGlyph("bottom")).toBe("▾");
    expect(collapsedPanelGlyph(undefined), "a panel rendered with no dock opens as across the top").toBe("▾");
  });
});

describe("⛔⛔ where a side flyout opens — `sideFlyoutPlace`", () => {
  const vp = { width: 1400, height: 720 };
  const leftStrip = { left: 0, right: 131 };
  const rightStrip = { left: 1269, right: 1400 };
  const pad = FLYOUT_PAD_PX;

  it("⛔⛔ TOWARD THE DRAWING: right of a left dock, left of a right dock, clear of the strip", () => {
    const f = { width: 132, height: 200 };
    const l = sideFlyoutPlace("left", 300, leftStrip, f, vp);
    expect(l.left).toBe(leftStrip.right + pad);
    const r = sideFlyoutPlace("right", 300, rightStrip, f, vp);
    expect(r.left).toBe(rightStrip.left - pad - f.width);
    expect(r.left + f.width, "the right dock's flyout must not cover its strip").toBeLessThanOrEqual(rightStrip.left);
  });

  it("⛔ level with what opened it, while it fits below", () => {
    expect(sideFlyoutPlace("left", 300, leftStrip, { width: 132, height: 200 }, vp).top).toBe(300);
  });

  it("⛔⛔ kept ON SCREEN: pulled up so its foot stays inside, never above the top pad", () => {
    const p = sideFlyoutPlace("left", 650, leftStrip, { width: 132, height: 200 }, vp);
    expect(p.top + 200).toBeLessThanOrEqual(vp.height - pad);
    expect(p.top).toBe(vp.height - pad - 200);
    const tall = sideFlyoutPlace("right", 650, rightStrip, { width: 132, height: 5000 }, vp);
    expect(tall.top).toBe(pad);
    expect(tall.maxHeight).toBe(vp.height - 2 * pad);
    expect(tall.scrolls).toBe(true);
  });

  it("⛔⛔ a SCROLLING flyout is widened by its scrollbar, so it keeps the strip's columns", () => {
    const f = { width: 132, height: 5000 };
    const l = sideFlyoutPlace("left", 400, leftStrip, f, vp, 10);
    expect(l.extraWidth).toBe(10);
    expect(l.left, "a left dock's widens away from the strip").toBe(leftStrip.right + pad);
    const r = sideFlyoutPlace("right", 400, rightStrip, f, vp, 10);
    expect(r.extraWidth).toBe(10);
    expect(r.left, "a right dock's moves left by the scrollbar so it still clears the strip").toBe(
      rightStrip.left - pad - f.width - 10,
    );
  });

  it("⚠ one that fits is not widened, whatever the scrollbar would be", () => {
    const p = sideFlyoutPlace("left", 300, leftStrip, { width: 132, height: 200 }, vp, 10);
    expect(p.scrolls).toBe(false);
    expect(p.extraWidth).toBe(0);
  });

  it("⚠ clamped on screen across too, in a window narrower than the drawing's minimum", () => {
    const tiny = { width: 200, height: 720 };
    const p = sideFlyoutPlace("left", 100, { left: 0, right: 131 }, { width: 132, height: 100 }, tiny);
    expect(p.left + 132).toBeLessThanOrEqual(tiny.width - pad);
    const q = sideFlyoutPlace("right", 100, { left: 69, right: 200 }, { width: 132, height: 100 }, tiny);
    expect(q.left).toBeGreaterThanOrEqual(pad);
  });
});

describe("⛔⛔ the flyout is PLACED by that arithmetic — the wiring, with geometry stubbed", () => {
  /**
   * ⚠ Testing `sideFlyoutPlace` alone would pass with `RibbonFlyout` never
   * calling it. So a collapsed panel's flyout is opened here, against stubbed
   * rects and a stubbed 8px scrollbar, and its inline style is read.
   */
  const realRect = HTMLElement.prototype.getBoundingClientRect;
  const realOffset = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth")!;
  const realClient = Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth")!;
  let stripLeft = 0;
  let flyoutH = 150;
  const box = (left: number, top: number, w: number, h: number) =>
    ({ left, top, right: left + w, bottom: top + h, width: w, height: h, x: left, y: top, toJSON() {} }) as DOMRect;
  beforeEach(() => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1400 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 720 });
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.classList.contains("ribbon")) return box(stripLeft, 26, 131, 670);
      if (this.classList.contains("ribbon-flyout")) return box(0, 0, 132, flyoutH);
      if (this.classList.contains("ribbon-panel-collapsed")) return box(stripLeft + 6, 400, 118, 20);
      return box(0, 0, 0, 0);
    };
    // The probe: a 100px box with a scrollbar forced on, 8px of it the bar.
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      get(this: HTMLElement) {
        return this.style.overflowY === "scroll" ? 100 : 0;
      },
    });
    Object.defineProperty(Element.prototype, "clientWidth", {
      configurable: true,
      get(this: HTMLElement) {
        return this.style?.overflowY === "scroll" ? 92 : 0;
      },
    });
  });
  afterEach(() => {
    HTMLElement.prototype.getBoundingClientRect = realRect;
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", realOffset);
    Object.defineProperty(Element.prototype, "clientWidth", realClient);
  });

  const open = (dock: RibbonDock): HTMLElement => {
    stripLeft = dock === "right" ? 1269 : 0;
    set({ ribbonDock: dock, collapsedRibbon: [groupKey("Draw", "Lines")] });
    const el = render();
    click(el.querySelector(".ribbon-collapsed-btn")!);
    const fl = el.querySelector<HTMLElement>(".ribbon-panel-collapsed > .ribbon-flyout");
    expect(fl, `${dock}: the flyout did not open`).not.toBeNull();
    return fl!;
  };

  it("⛔⛔ beside the strip on the drawing's side, level with the panel, from each side", () => {
    flyoutH = 150;
    const l = open("left");
    expect(l.style.position).toBe("fixed");
    expect(parseFloat(l.style.left)).toBe(131 + FLYOUT_PAD_PX);
    expect(parseFloat(l.style.top)).toBe(400);
    expect(l.style.width, "a flyout that fits keeps the stylesheet's width").toBe("");
    act(() => root?.unmount());
    host?.remove();
    const r = open("right");
    expect(parseFloat(r.style.left)).toBe(1269 - FLYOUT_PAD_PX - 132);
  });

  it("⛔⛔ a flyout taller than the window scrolls AND is widened by the scrollbar", () => {
    flyoutH = 2000;
    const l = open("left");
    expect(l.style.overflowY).toBe("auto");
    expect(parseFloat(l.style.width)).toBe(132 + 8);
    expect(parseFloat(l.style.top)).toBe(FLYOUT_PAD_PX);
    act(() => root?.unmount());
    host?.remove();
    const r = open("right");
    expect(parseFloat(r.style.width)).toBe(140);
    expect(parseFloat(r.style.left), "still clear of the right dock's strip").toBe(1269 - FLYOUT_PAD_PX - 140);
  });

  it("⚠ the scrollbar is measured on a PROBE — the flyout's own overflow is never forced", () => {
    flyoutH = 2000;
    open("left");
    expect(document.querySelectorAll('div[style*="overflow-y: scroll"]'), "the probe was not removed").toHaveLength(0);
  });
});

describe("⛔⛔ a label breaks only where it would RUN INTO something — `labelsThatCollide`", () => {
  /** A 58px button at `left`, its label `w` wide and centred, in a wide panel. */
  const at = (left: number, w: number, room: [number, number] = [-1000, 1000]): LabelSpan => {
    const mid = left + 29;
    return { box: [left, left + 58], ink: [mid - w / 2, mid + w / 2], room };
  };

  it("⛔⛔ an overhanging label that reaches its neighbour's breaks; the neighbour does not", () => {
    // An 80px word ("Konstruktionslinie" at medium, measured) beside a 40px one.
    expect(labelsThatCollide([at(0, 80), at(59, 40)])).toEqual([true, false]);
  });

  it("⛔⛔ one that overhangs into EMPTY space is left alone — 'Construction' in English", () => {
    expect(labelsThatCollide([at(0, 20), at(59, 64), at(118, 14)])).toEqual([false, false, false]);
  });

  it("⛔ near is touching: within the clearance of a neighbour's label breaks, beyond it does not", () => {
    // Neighbour's ink starts at 59 + 29 - 13 = 75; ours ends at 29 + w/2.
    const ends = (gap: number) => 2 * (75 - gap - 29);
    expect(labelsThatCollide([at(0, ends(LABEL_CLEARANCE_PX - 2)), at(59, 26)])[0]).toBe(true);
    expect(labelsThatCollide([at(0, ends(LABEL_CLEARANCE_PX + 2)), at(59, 26)])[0]).toBe(false);
  });

  it("⛔ and the same toward the PREVIOUS label, overhanging to the left", () => {
    // Previous ink ends at 29 + 13 = 42; ours starts at 88 - w/2.
    const starts = (gap: number) => 2 * (88 - 42 - gap);
    expect(labelsThatCollide([at(0, 26), at(59, starts(LABEL_CLEARANCE_PX - 2))])).toEqual([false, true]);
    expect(labelsThatCollide([at(0, 26), at(59, starts(LABEL_CLEARANCE_PX + 2))])).toEqual([false, false]);
  });

  it("⚠ two that overhang toward each other both break", () => {
    expect(labelsThatCollide([at(0, 76), at(59, 76)])).toEqual([true, true]);
  });

  it("⛔ crossing the panel's divider or the strip's edge breaks it, with no neighbour at all", () => {
    expect(labelsThatCollide([at(0, 70, [-2, 1000])])).toEqual([true]);
    expect(labelsThatCollide([at(0, 70, [-10, 1000])])).toEqual([false]);
    expect(labelsThatCollide([at(0, 70, [-1000, 60])])).toEqual([true]);
  });

  it("⚠ a label inside its own button never breaks, whatever runs into it", () => {
    expect(labelsThatCollide([at(0, 90), at(59, 50)])).toEqual([true, false]);
  });
});

describe("⛔⛔ the ribbon MARKS those labels — the wiring, with geometry stubbed", () => {
  /**
   * ⚠ `labelsThatCollide` alone would pass with nothing calling it. So the real
   * ribbon is rendered with rects stubbed: buttons 59px apart, every label 20px
   * wide except two — "Revision Cloud" 130px (runs into "Region" and "Sketch")
   * and "Point" 70px (overhangs into the empty end of its panel).
   */
  const realRect = HTMLElement.prototype.getBoundingClientRect;
  const box = (left: number, top: number, w: number, h: number) =>
    ({ left, top, right: left + w, bottom: top + h, width: w, height: h, x: left, y: top, toJSON() {} }) as DOMRect;
  let stripW = 5000;
  /** Down a side the stub lays buttons out two to a row, as a 131px column does. */
  let columns = 0;
  let benignW = 70;
  const wide = () => commandTitle(registry.get("draw.revcloud")!);
  const benign = () => commandTitle(registry.get("draw.point")!);
  beforeEach(() => {
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      const panel = this.closest(".ribbon-panel");
      const panels = panel ? [...panel.parentElement!.querySelectorAll(":scope > .ribbon-panel")] : [];
      const pi = panel ? panels.indexOf(panel) : 0;
      if (this.classList.contains("ribbon-panels")) return box(0, 50, stripW, 80);
      if (this.classList.contains("ribbon-panel")) return box(pi * 1000, 50, 900, 80);
      const btn = this.closest<HTMLElement>(".ribbon-btn");
      if (btn) {
        const bi = [...btn.parentElement!.children].indexOf(btn);
        const left = columns ? 6 + (bi % columns) * 59 : pi * 1000 + 6 + bi * 59;
        const top = columns ? pi * 1000 + 54 + Math.floor(bi / columns) * 46 : 54;
        if (this === btn) return box(left, top, 58, 45);
        const text = this.textContent ?? "";
        const w = text === wide() ? 130 : text === benign() ? benignW : 20;
        return box(left + 29 - w / 2, top + 26, w, 11);
      }
      if (this.classList.contains("ribbon-overflow")) return box(stripW - 30, 50, 30, 80);
      return box(0, 0, 0, 0);
    };
  });
  afterEach(() => {
    HTMLElement.prototype.getBoundingClientRect = realRect;
  });

  const marked = (el: HTMLElement) =>
    [...el.querySelectorAll(".ribbon-btn-label[data-break]")].map((l) => l.textContent);

  it("⛔⛔ across the top: the label that runs into its neighbours is marked, the benign one is not", () => {
    set({ ribbonDock: "top" });
    const el = render();
    expect(el.querySelectorAll(".ribbon-btn-label").length, "no labels rendered").toBeGreaterThan(5);
    expect(marked(el)).toEqual([wide()]);
  });

  it("⛔ down a side the column's EDGE is what it must not cross", () => {
    // Two columns in a 131px strip. "Revision Cloud" (7th, left column) runs
    // into "Sketch" beside it; "Point" (9th, alone in its row) is 70px in a
    // button at 6px — overhanging into the strip's padding, crossing nothing —
    // until it is 80px and crosses the column's edge.
    set({ ribbonDock: "left" });
    stripW = 131;
    columns = 2;
    try {
      expect(marked(render())).toEqual([wide()]);
      act(() => root?.unmount());
      host?.remove();
      benignW = 80;
      expect(marked(render())).toEqual([wide(), benign()]);
    } finally {
      stripW = 5000;
      columns = 0;
      benignW = 70;
    }
  });

  it("⚠ nothing is marked where nothing is laid out (a container that measures 0)", () => {
    set({ ribbonDock: "top" });
    stripW = 0;
    const el = render();
    expect(marked(el)).toEqual([]);
    stripW = 5000;
  });
});
