// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PROPBAR_GAP, PROPBAR_MORE_W, PropertiesBar, fitShown, fitUnits, flyoutNeedsLabel } from "./PropertiesBar";
import { CONTEXT_GROUPS, GROUP_FIELDS, LEAD_FIELDS } from "./propBarContext";
import { Drawing } from "../engine/scene/drawing";
import { BY_LAYER, makeLine, makeText, type Entity } from "../engine/scene/entity";
import { makeDimensionFields } from "../engine/scene/dimension";
import { makeHatchFields } from "../engine/scene/hatch";
import { DEFAULT_APPEARANCE } from "../engine/scene/entity";
import { historyFor } from "../engine/commands/historyFor";
import { useSettingsStore } from "../state/settingsStore";
import { registry } from "../commands/registry";
import { bus } from "../ipc/bus";
import type { CommandDef } from "../commands/types";
import { RIBBON_DOCKS, isVertical } from "./ribbonLayout";

/**
 * ⛔⛔ §11.6c's QUICK BAR, MOUNTED — decided 2026-10-07, chosen from options:
 * collapsed by default to layer / text style / plot style / hatch pattern;
 * expanded by the RUNNING COMMAND and the SELECTION; and ALWAYS TWO ROWS, so the
 * UI never jumps.
 *
 * ⚠ jsdom, per file, and the REAL store — `renderToStaticMarkup` reads zustand's
 * initial state whatever the store holds (`propertiesBarCollapse.test.tsx`), so
 * the "Show all" pin is only testable here.
 *
 * ⚠⚠ **What jsdom can and cannot say about the HEIGHT.** It has no layout, so
 * `offsetHeight` is 0 for everything. What it CAN prove is the STRUCTURE the
 * fixed height rests on: two row elements in every state, row 2 present when
 * empty, no control outside them, and — with widths injected — that a row too
 * narrow for its controls moves them to the `»` flyout instead of growing a
 * third row. The CSS that makes two rows one fixed height is pinned in
 * `tools/propbarLayout.test.ts`, and the height itself was MEASURED in
 * WebKitGTK (spec.md §11.6c records the numbers).
 */

// ── widths, injected — jsdom has no layout ───────────────────────────────────
/** What `.propbar-fit` reports as its width; 0 means "not laid out". */
let fitWidth = 0;
/** Every unit's natural width — uniform, so the arithmetic below is legible. */
const UNIT_W = 90;
const observers: ResizeObserverCallback[] = [];
const realRO = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
const widthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
const realRect = HTMLElement.prototype.getBoundingClientRect;

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains("propbar-fit") ? fitWidth : 0;
    },
  });
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const r = realRect.call(this);
    if (!this.classList.contains("propbar-unit")) return r;
    return { ...r, x: 0, y: 0, top: 0, left: 0, right: UNIT_W, bottom: 19, width: UNIT_W, height: 19 } as DOMRect;
  };
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    constructor(private readonly cb: ResizeObserverCallback) {}
    observe() {
      observers.push(this.cb);
    }
    unobserve() {}
    disconnect() {
      const i = observers.indexOf(this.cb);
      if (i >= 0) observers.splice(i, 1);
    }
  };
});

afterAll(() => {
  if (widthDesc) Object.defineProperty(HTMLElement.prototype, "clientWidth", widthDesc);
  HTMLElement.prototype.getBoundingClientRect = realRect;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = realRO;
});

/** Resize the row, as a window drag would, and let the bar re-fit. */
const resize = (w: number) => {
  fitWidth = w;
  act(() => {
    for (const cb of [...observers]) cb([], {} as ResizeObserver);
  });
};

// ── mounting ─────────────────────────────────────────────────────────────────
let root: Root | null = null;
let host: HTMLDivElement | null = null;
let drawing: Drawing;

/** A stand-in session: the bar reads only `activeCommand`. */
const session = { activeCommand: null as CommandDef | null };

const mount = (build: (d: Drawing) => void = () => {}): HTMLElement => {
  drawing = new Drawing("d", "Test");
  build(drawing);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<PropertiesBar drawing={drawing} session={session} />));
  return host;
};

/** Unmount whatever is mounted and mount afresh. */
const mountAgain = (build?: (d: Drawing) => void): HTMLElement => {
  act(() => root?.unmount());
  host?.remove();
  return mount(build);
};

/** Start (or stop, with null) a command, and tell the bar as App does. */
const run = (id: string | null) => {
  const def = id === null ? null : registry.get(id);
  if (id !== null) expect(def, `${id} is not registered`).toBeDefined();
  session.activeCommand = def ?? null;
  act(() => bus.emit("session:state", { busy: def !== null }));
};

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  document.body.innerHTML = "";
  session.activeCommand = null;
  fitWidth = 0;
  useSettingsStore.getState().setDrafting({
    propBarShowAll: false,
    collapsedPropBar: [],
    pinnedPropBar: [],
    propertiesBarDock: useSettingsStore.getInitialState().drafting.propertiesBarDock,
  });
});

const bar = (el: HTMLElement) => el.querySelector<HTMLElement>(".propbar")!;
const rows = (el: HTMLElement) => [...bar(el).children].filter((c) => c.classList.contains("propbar-row"));
/**
 * ⚠ fix/109: the bar is ONE row. "Row 2" in these tests is now what follows the
 * groups' lead controls in the row's fit area — what the context opens.
 */
const row2 = (el: HTMLElement) => el.querySelector<HTMLElement>(".propbar-fit")!;
/** The four lead controls, always on the bar beside their group's toggle. */
const LEADS = ["Layer", "Text style", "Dimension style", "Hatch pattern"];
/** The bar's CONTROLS by accessible name — not fix/111's dock and size grips, which move and size the bar itself. */
const labels = (scope: Element) =>
  [...scope.querySelectorAll("[aria-label]")]
    .filter((c) => !c.matches(".bar-dockgrip, .bar-sizegrip"))
    .map((c) => c.getAttribute("aria-label")!);
const onRow2 = (el: HTMLElement) => labels(row2(el)).filter((a) => a !== "More properties" && !LEADS.includes(a));
const has = (el: HTMLElement, aria: string) => el.querySelector(`[aria-label="${aria}"]`) !== null;

/** Every control the bar carried before the quick bar, by its accessible name. */
const EVERY_CONTROL_BEFORE = [
  "Layer",
  "Color",
  "Linetype",
  "Lineweight",
  "Text style",
  "Font",
  "Text height",
  "Text justification",
  "Vertical alignment",
  "Bold",
  "Italic",
  "Underline",
  "Width factor",
  "Oblique angle",
  "Text rotation",
  "Single-line text",
  "Dimension style",
  "Dimension text style",
  "Dimension font",
  "Dimension text height",
  "Dimension text vertical placement",
  "Dimension text horizontal placement",
  "Dimension text",
  "Hatch pattern",
  "Hatch pattern scale",
  "Hatch islands",
];

const TEXT_ROW = ["Font", "Text height", "Text justification", "Vertical alignment", "Bold", "Italic", "Underline",
  "Width factor", "Oblique angle", "Text rotation", "Single-line text"];
const DIM_ROW = ["Dimension text style", "Dimension font", "Dimension text height",
  "Dimension text vertical placement", "Dimension text horizontal placement", "Dimension text"];
const OBJECT_ROW = ["Color", "Linetype", "Lineweight", "Plot style"];
const HATCH_ROW = ["Hatch pattern scale", "Hatch islands"];

const text = (d: Drawing, id: string) => d.add(makeText(id, { x: 0, y: 0 }, "NOTE", 2.5, d.activeLayer));
const line = (d: Drawing, id: string) => d.add(makeLine(id, { x: 0, y: 0 }, { x: 1, y: 1 }, d.activeLayer));
const hatchIn = (
  d: Drawing,
  id: string,
  opts: { patternName?: string; patternScale?: number; islandMode?: "normal" | "outer" | "ignore"; mask?: true } = {},
) =>
  d.add({ id, layerId: d.activeLayer, ...DEFAULT_APPEARANCE, ...makeHatchFields([], [], opts) } as Entity);
const dim = (d: Drawing, id: string) =>
  d.add({
    id,
    layerId: d.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeDimensionFields("aligned", { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 3 }, { measurement: 10 }),
  } as Entity);

describe("⛔⛔ the bar is COLLAPSED by default", () => {
  it("⛔ the row carries the four leads — layer, text style, dimension style, hatch pattern — and the Show all pin", () => {
    const el = mount();
    expect(labels(el.querySelector(".propbar-row")!)).toEqual([...LEADS, "Show every properties-bar control"]);
  });

  it("⛔ with nothing running or selected, nothing follows the leads", () => {
    const el = mount();
    expect(onRow2(el)).toEqual([]);
  });

  it("⛔⛔ the shipped default is NOT pinned", () => {
    expect(useSettingsStore.getInitialState().drafting.propBarShowAll).toBe(false);
  });
});

describe("⛔⛔ ONE ROW (fix/109) — the structure the fixed height rests on", () => {
  const states: [string, () => HTMLElement][] = [
    ["idle", () => mount()],
    ["TEXT running", () => {
      const el = mount();
      run("draw.text");
      return el;
    }],
    ["a mixed selection", () =>
      mount((d) => {
        line(d, "l1");
        text(d, "t1");
        dim(d, "dm1");
        d.setSelection(["l1", "t1", "dm1"]);
      })],
    ["Show all, narrow", () => {
      act(() => useSettingsStore.getState().setDrafting({ propBarShowAll: true }));
      fitWidth = 400;
      return mount();
    }],
    ["Show all, wide", () => {
      act(() => useSettingsStore.getState().setDrafting({ propBarShowAll: true }));
      fitWidth = 4000;
      return mount();
    }],
  ];

  /**
   * ⛔⛔ fix/109 (2026-10-31) — the owner: *"that is the duplicate Current should
   * just show the line below and there shouldnt be two"*. Exactly one row, in
   * every state, with every control inside it.
   */
  it.each(states)("⛔ %s: exactly ONE row, and every control inside it", (_name, make) => {
    const el = make();
    expect(rows(el).length, "the bar is one row — a second is the duplicate the owner saw").toBe(1);
    // ⚠ fix/111's size grip sits on the bar's inner edge, outside the row, and is not a control row.
    const outside = [...bar(el).children].filter((c) => !c.classList.contains("propbar-row") && !c.matches(".bar-sizegrip"));
    expect(outside, "a control outside the row would be a second").toEqual([]);
    // The leads keep their order whatever the state, LAYER first: a window too
    // narrow for the row sends the LAST of them behind », never the layer.
    const leads = labels(rows(el)[0]).filter((a) => LEADS.includes(a));
    expect(leads[0]).toBe("Layer");
    expect(leads).toEqual(LEADS.slice(0, leads.length));
  });
});

describe("⛔ the RUNNING command expands row 2", () => {
  it("⛔ TEXT raises the text controls — and only those", () => {
    const el = mount();
    run("draw.text");
    expect(onRow2(el)).toEqual(TEXT_ROW);
  });

  it("⛔ a dimension command raises the dimension controls", () => {
    const el = mount();
    run("annotate.dimlinear");
    expect(onRow2(el)).toEqual(DIM_ROW);
  });

  it("⛔ HATCH raises the hatch controls", () => {
    const el = mount();
    run("annotate.hatch");
    expect(onRow2(el)).toEqual(HATCH_ROW);
  });

  it("⛔ LINE raises colour, linetype and lineweight", () => {
    const el = mount();
    run("draw.line");
    expect(onRow2(el)).toEqual(OBJECT_ROW);
  });

  /** ⛔ Both directions: the row must EMPTY when the command ends. */
  it("⛔⛔ and row 2 empties again when the command ends", () => {
    const el = mount();
    run("draw.text");
    expect(onRow2(el).length).toBeGreaterThan(0);
    run(null);
    expect(onRow2(el), "a row that kept TEXT's controls after TEXT ended would lie").toEqual([]);
  });
});

describe("⛔ the SELECTION expands row 2", () => {
  it("⛔ a line brings colour, linetype and lineweight", () => {
    const el = mount((d) => {
      line(d, "l1");
      d.setSelection(["l1"]);
    });
    expect(onRow2(el)).toEqual(OBJECT_ROW);
  });

  it("⛔ a text brings its block, a dimension its block, mixed brings both", () => {
    const el = mount((d) => {
      line(d, "l1");
      text(d, "t1");
      dim(d, "dm1");
      d.setSelection(["l1", "t1", "dm1"]);
    });
    expect(onRow2(el)).toEqual([...OBJECT_ROW, ...TEXT_ROW, ...DIM_ROW]);
  });

  it("⚠ the bar follows the selection as it changes", () => {
    const el = mount((d) => {
      line(d, "l1");
      text(d, "t1");
    });
    expect(onRow2(el)).toEqual([]);
    act(() => drawing.setSelection(["t1"]));
    expect(onRow2(el)).toEqual([...OBJECT_ROW, ...TEXT_ROW]);
    act(() => drawing.setSelection([]));
    expect(onRow2(el)).toEqual([]);
  });
});

describe("⛔ Show all — the pin keeps every control reachable", () => {
  it("⛔⛔ pinned, the bar carries EVERY control it carried before the quick bar, plus plot style", () => {
    act(() => useSettingsStore.getState().setDrafting({ propBarShowAll: true }));
    const el = mount();
    for (const a of EVERY_CONTROL_BEFORE) expect(has(el, a), `${a} is unreachable`).toBe(true);
    expect(has(el, "Plot style")).toBe(true);
  });

  it("⛔ the model's field list and the bar's controls are the same size", () => {
    act(() => useSettingsStore.getState().setDrafting({ propBarShowAll: true }));
    const fields = LEAD_FIELDS.length + CONTEXT_GROUPS.reduce((n, g) => n + GROUP_FIELDS[g].length, 0);
    const count = () => labels(bar(mountAgain())).filter((a) => a !== "Show every properties-bar control").length;
    // ⚠ fix/098's feet-and-inches choice and fix/105's zero feet are the two fields a drawing with no feet leaves off the bar.
    // ⚠ And fix/105's metric unit, which only a metric drawing shows: one of the two families is always off.
    expect(count(), "an inch decimal drawing: every field but the two feet-and-inches ones and the metric one").toBe(fields - 3);
    act(() => useSettingsStore.getState().setUnits({ lengthType: "architectural" }));
    try {
      expect(count(), "feet and inches: every field but the metric one").toBe(fields - 1);
      act(() => useSettingsStore.getState().setUnits({ lengthType: "decimal", baseUnit: "millimeters" }));
      expect(count(), "metric: every field but the two feet-and-inches ones").toBe(fields - 2);
    } finally {
      act(() => useSettingsStore.getState().setUnits(useSettingsStore.getInitialState().units));
    }
  });

  it("⛔ clicking the toggle PINS it, in the store, and it survives a remount", () => {
    const el = mount();
    const pin = el.querySelector<HTMLElement>('[aria-label="Show every properties-bar control"]')!;
    expect(pin.getAttribute("aria-checked")).toBe("false");
    act(() => pin.click());
    expect(useSettingsStore.getState().drafting.propBarShowAll).toBe(true);
    expect(onRow2(el)).toEqual([...OBJECT_ROW, ...TEXT_ROW, ...DIM_ROW, ...HATCH_ROW]);
    act(() => root!.unmount());
    host!.remove();
    const again = mount();
    expect(onRow2(again), "the pin is the store's, not the component's").toContain("Hatch islands");
    act(() => again.querySelector<HTMLElement>('[aria-label="Show every properties-bar control"]')!.click());
    expect(useSettingsStore.getState().drafting.propBarShowAll).toBe(false);
    expect(onRow2(again)).toEqual([]);
  });
});

describe("⛔⛔ a row too narrow moves controls to the » flyout — never to a third row", () => {
  /**
   * 27 units of 90px plus a 6px gap each — 2,592px wants: the four groups' lead
   * units (toggle and lead control, fix/109) and 23 controls after them.
   */
  const pinned = () => act(() => useSettingsStore.getState().setDrafting({ propBarShowAll: true }));
  const units = (el: HTMLElement) => row2(el).querySelectorAll(".propbar-unit").length;
  const more = (el: HTMLElement) => row2(el).querySelector<HTMLElement>(".propbar-more");

  it("⛔ WIDE: everything on the bar, no » button", () => {
    pinned();
    fitWidth = 3000;
    const el = mount();
    expect(units(el)).toBe(27);
    expect(more(el), "a » with nothing behind it is the classic bug").toBeNull();
  });

  /** The four leads are paid for first (fix/109), then the controls after them in order. */
  const fitting = (w: number) => 4 + Math.floor((w - PROPBAR_MORE_W - 4 * (UNIT_W + PROPBAR_GAP)) / (UNIT_W + PROPBAR_GAP));

  it("⛔ NARROW: what fits stays, the rest is behind », and the arithmetic is fitUnits'", () => {
    pinned();
    fitWidth = 1000;
    const el = mount();
    const fit = fitting(1000);
    expect(units(el)).toBe(fit);
    expect(more(el)).not.toBeNull();
    act(() => more(el)!.click());
    const flyout = document.querySelector<HTMLElement>(".propbar-flyout");
    expect(flyout, "» opened nothing").not.toBeNull();
    expect(flyout!.querySelectorAll(".propbar-unit").length, "every unit is either on the bar or behind »").toBe(27 - fit);
    expect(rows(el).length, "still one row").toBe(1);
  });

  it("⛔ a window drag re-fits — narrower hides more, wider brings them back", () => {
    pinned();
    fitWidth = 3000;
    const el = mount();
    expect(units(el)).toBe(27);
    resize(600);
    expect(units(el)).toBe(fitting(600));
    resize(3000);
    expect(units(el)).toBe(27);
    expect(more(el)).toBeNull();
  });

  /**
   * ⛔⛔ Ribbon.tsx's rule, here: *"a drafter who collapses a group to make room
   * and gets no more room has been handed a gesture that does nothing."*
   */
  it("⛔⛔ collapsing a group frees room, and the flyout's units come back out", () => {
    pinned();
    fitWidth = 1700;
    const el = mount();
    expect(more(el), "27 units do not fit 1,700px").not.toBeNull();
    // ⚠ Since fix/109 the collapse control is the Text TOGGLE, and a collapsed
    //   group keeps only its lead unit (the toggle and the text style).
    const toggle = [...el.querySelectorAll<HTMLButtonElement>("button.propbar-gtoggle")].find((b) => b.textContent === "Text")!;
    act(() => toggle.click());
    // 4 leads + 4 + 6 + 2 = 16 units = 1,536px.
    expect(units(el)).toBe(16);
    expect(more(el), "everything fits once Text is collapsed").toBeNull();
  });

  /**
   * ⛔⛔ **The measurement belongs to the UNITS it was taken of.** A bar measured
   * idle has measured nothing; reusing that for TEXT's eleven controls fits
   * none of them and puts them all behind ». Found by mutation: the collapse
   * case above passed with the cache never invalidated, because uniform widths
   * made the stale answer coincide with the right one.
   */
  it("⛔⛔ a command starting AFTER the bar was measured puts its controls on the bar", () => {
    fitWidth = 2400;
    const el = mount();
    expect(units(el), "idle measures the four leads").toBe(4);
    run("draw.text");
    expect(units(el), "TEXT's controls fit 2,400px easily").toBe(4 + 11);
    expect(more(el)).toBeNull();
  });

  it("⚠ an unmeasurable row (width 0) shows everything rather than one unit", () => {
    pinned();
    fitWidth = 0;
    const el = mount();
    expect(units(el)).toBe(27);
  });

  it("⚠ the side docks never fit — their column scrolls", () => {
    pinned();
    for (const dock of RIBBON_DOCKS.filter(isVertical)) {
      act(() => useSettingsStore.getState().setDrafting({ propertiesBarDock: dock }));
      fitWidth = 300;
      const el = mount();
      expect(units(el), `${dock}: a column does not overflow`).toBe(27);
      expect(more(el)).toBeNull();
      act(() => root!.unmount());
      host!.remove();
    }
  });

  /**
   * ⛔⛔ fix/109: on one row a toggle behind » would hide the one control that
   * brings its group back. The toggles and their leads stay; the controls go.
   */
  it("⛔⛔ a short row keeps all four toggles and their leads, and sends controls behind »", () => {
    pinned();
    fitWidth = 1000;
    const el = mount();
    const onBar = [...row2(el).querySelectorAll("button.propbar-gtoggle")].map((b) => b.textContent);
    expect(onBar).toEqual(["Layer", "Text", "Dimension", "Hatch"]);
    for (const a of LEADS) expect(row2(el).querySelector(`[aria-label="${a}"]`), `${a} left the bar`).not.toBeNull();
    expect(more(el)).not.toBeNull();
  });

  it("⚠ fitUnits: leads first, then the rest in order with no hole, and only the leads when even they barely fit", () => {
    const w = [100, 50, 50, 100, 50, 50];
    const lead = [true, false, false, true, false, false];
    expect(fitUnits(w, lead, 400), "everything fits: no »").toBeNull();
    // 399 - 28 for » - 200 for the leads = 171: three of the four, the FIRST three.
    expect(fitUnits(w, lead, 399)).toEqual([true, true, true, true, true, false]);
    // A unit that does not fit stops the run, even if a later, smaller one would.
    expect(fitUnits([100, 120, 10, 100], [true, false, false, true], 300)).toEqual([true, false, false, true]);
    // Too narrow for both leads: the FIRST lead stays.
    expect(fitUnits(w, lead, 150)).toEqual([true, false, false, false, false, false]);
  });

  it("⚠ fitShown keeps one unit at a width too small for any", () => {
    expect(fitShown([96, 96, 96], 10)).toBe(1);
    expect(fitShown([96, 96, 96], 288)).toBe(3);
    expect(fitShown([96, 96, 96], 287)).toBe(2);
  });

  /** ⚠ A group's lead unit carries its toggle, and so its name; any other first unit of a group needs one. */
  it("⚠ the flyout names a group only where it arrives without its toggle", () => {
    const u = [
      { key: "color", group: "object" as const },
      { key: "text:lead", group: "text" as const },
      { key: "font", group: "text" as const },
      { key: "dimFont", group: "dim" as const },
      { key: "hatch:lead", group: "hatch" as const },
    ];
    expect(u.map((_, i) => flyoutNeedsLabel(u, i))).toEqual([true, false, false, true, false]);
    expect(flyoutNeedsLabel([{ key: "textHeight", group: "text" }], 0)).toBe(true);
  });
});

/**
 * ⛔⛔ §11.6c's PLOT STYLE — new on this bar. Current (CPLOTSTYLE) with nothing
 * selected; the selection's own with something selected.
 */
describe("⛔ the plot-style control", () => {
  // ⚠ fix/109: plot style is the Layer group's; with nothing selected the
  //   group is open when the drafter turned its toggle on.
  beforeEach(() => act(() => useSettingsStore.getState().setDrafting({ pinnedPropBar: ["object"] })));
  const withStyles = (d: Drawing) =>
    d.setPlotStyleTables([{ name: "Office", styles: [{ name: "Faint", screening: 30 }, { name: "Heavy", lineweight: 0.7 }] }]);
  const control = (el: HTMLElement) => el.querySelector<HTMLElement>('[aria-label="Plot style"]')!;
  const choose = (el: HTMLElement, label: string) => {
    act(() => control(el).click());
    const opt = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent === label);
    expect(opt, `Plot style offers no "${label}"`).toBeDefined();
    act(() => {
      opt!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    });
  };

  it("⛔ nothing selected: it reads and SETS the current plot style", () => {
    const el = mount(withStyles);
    expect(control(el).textContent).toContain("ByLayer");
    choose(el, "Faint");
    expect(drawing.currentPlotStyle).toBe("Faint");
    expect(control(el).textContent).toContain("Faint");
    choose(el, "ByLayer");
    expect(drawing.currentPlotStyle).toBe(BY_LAYER);
  });

  it("⛔ something selected: it reads and sets THEIRS, as one undo step, and leaves the current alone", () => {
    const el = mount((d) => {
      withStyles(d);
      line(d, "l1");
      line(d, "l2");
      d.setSelection(["l1", "l2"]);
    });
    choose(el, "Heavy");
    expect(drawing.get("l1")!.plotStyle).toBe("Heavy");
    expect(drawing.get("l2")!.plotStyle).toBe("Heavy");
    expect(drawing.currentPlotStyle, "the selection's edit must not move the current").toBe(BY_LAYER);
    act(() => historyFor(drawing).undo());
    expect(drawing.get("l1")!.plotStyle).toBeUndefined();
    expect(drawing.get("l2")!.plotStyle).toBeUndefined();
  });

  /** ⛔ Absence is what means ByLayer on an entity — a stored "ByLayer" is a style NAME. */
  it("⛔ ByLayer REMOVES the field rather than storing the word", () => {
    const el = mount((d) => {
      withStyles(d);
      d.add({ ...makeLine("l1", { x: 0, y: 0 }, { x: 1, y: 1 }, d.activeLayer), plotStyle: "Faint" });
      d.setSelection(["l1"]);
    });
    choose(el, "ByLayer");
    expect("plotStyle" in drawing.get("l1")!, "ByLayer must be absence").toBe(false);
  });

  it("⛔ a selection that DISAGREES reads Varies, not the first one's", () => {
    const el = mount((d) => {
      withStyles(d);
      d.add({ ...makeLine("l1", { x: 0, y: 0 }, { x: 1, y: 1 }, d.activeLayer), plotStyle: "Faint" });
      line(d, "l2");
      d.setSelection(["l1", "l2"]);
    });
    expect(control(el).textContent).toContain("Varies");
  });

  it("⚠ a name no table holds is still shown, not read as Varies", () => {
    const el = mount((d) => {
      withStyles(d);
      d.add({ ...makeLine("l1", { x: 0, y: 0 }, { x: 1, y: 1 }, d.activeLayer), plotStyle: "Imported" });
      d.setSelection(["l1"]);
    });
    expect(control(el).textContent).toContain("Imported");
  });

  it("⛔ DISABLED, with a reason, when the drawing has no named style", () => {
    const el = mount();
    expect(control(el).hasAttribute("disabled")).toBe(true);
    expect(control(el).getAttribute("title")).toMatch(/PLOTSTYLE/);
    act(() => root!.unmount());
    host!.remove();
    const live = mount(withStyles);
    expect(control(live).hasAttribute("disabled")).toBe(false);
  });
});

/**
 * ⛔⛔ Decided 2026-10-07: *selecting hatches brings the hatch group, and its
 * controls EDIT the selected hatches (pattern, scale, islands; one undo step,
 * like the other groups). With nothing selected they still set the next
 * hatch.*
 */
describe("⛔ the hatch controls edit SELECTED hatches", () => {
  const ctl = (el: HTMLElement, aria: string) => el.querySelector<HTMLElement>(`[aria-label="${aria}"]`)!;
  const choose = (el: HTMLElement, aria: string, label: string) => {
    act(() => ctl(el, aria).click());
    const opt = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent === label);
    expect(opt, `${aria} offers no "${label}"`).toBeDefined();
    act(() => {
      opt!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    });
  };
  /** The option the control marks SELECTED — the pattern trigger shows a swatch, not text. */
  const selectedOption = (el: HTMLElement, aria: string): string => {
    act(() => ctl(el, aria).click());
    const sel = document.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
    const text = sel?.textContent ?? "";
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    return text;
  };
  const h = (id: string) => drawing.get(id) as Entity & { patternName: string; patternScale: number; islandMode: string };

  it("⛔ selecting a hatch raises Hatch options: and shows ITS values, live", () => {
    const el = mount((d) => {
      hatchIn(d, "h1", { patternName: "ANSI37", patternScale: 2.5, islandMode: "outer" });
      d.setSelection(["h1"]);
    });
    expect(onRow2(el)).toEqual([...OBJECT_ROW, ...HATCH_ROW]);
    for (const a of ["Hatch pattern", "Hatch pattern scale", "Hatch islands"])
      expect(ctl(el, a).hasAttribute("disabled"), `${a} must be live over a hatch`).toBe(false);
    expect(selectedOption(el, "Hatch pattern")).toBe("ANSI37");
    expect(ctl(el, "Hatch pattern scale").textContent, "2.5 is folded into the list").toContain("2.5");
    expect(ctl(el, "Hatch islands").textContent).toContain("Outer");
  });

  it("⛔⛔ each control edits EVERY selected hatch, in one undo step, and leaves the current hatch alone", () => {
    const el = mount((d) => {
      hatchIn(d, "h1");
      hatchIn(d, "h2", { patternName: "ANSI37" });
      line(d, "l1");
      d.setSelection(["h1", "h2", "l1"]);
    });
    const before = drawing.currentHatch;
    choose(el, "Hatch pattern", "SOLID");
    expect(h("h1").patternName).toBe("SOLID");
    expect(h("h2").patternName).toBe("SOLID");
    expect("patternName" in drawing.get("l1")!, "the line in the selection must be left alone").toBe(false);
    choose(el, "Hatch pattern scale", "5");
    expect([h("h1").patternScale, h("h2").patternScale]).toEqual([5, 5]);
    choose(el, "Hatch islands", "Ignore");
    expect([h("h1").islandMode, h("h2").islandMode]).toEqual(["ignore", "ignore"]);
    expect(drawing.currentHatch, "editing the selection must not move the CURRENT hatch").toEqual(before);
    act(() => historyFor(drawing).undo());
    expect([h("h1").islandMode, h("h2").islandMode], "one undo takes back one control").toEqual(["normal", "normal"]);
    expect(h("h1").patternScale).toBe(5);
    act(() => historyFor(drawing).undo());
    act(() => historyFor(drawing).undo());
    expect([h("h1").patternName, h("h2").patternName]).toEqual(["ANSI31", "ANSI37"]);
  });

  it("⛔ hatches that DISAGREE read Varies, not the first one's", () => {
    const el = mount((d) => {
      hatchIn(d, "h1", { patternScale: 1 });
      hatchIn(d, "h2", { patternScale: 3, patternName: "ANSI37" });
      d.setSelection(["h1", "h2"]);
    });
    expect(ctl(el, "Hatch pattern").textContent).toContain("Varies");
    expect(ctl(el, "Hatch pattern scale").textContent).toContain("Varies");
    expect(ctl(el, "Hatch islands").textContent, "both normal: they agree").toContain("Normal");
  });

  it("⚠ an imported pattern is shown as itself, not as Varies", () => {
    const el = mount((d) => {
      hatchIn(d, "h1", { patternName: "IMPORTED-BRICK" });
      d.setSelection(["h1"]);
    });
    expect(selectedOption(el, "Hatch pattern")).toBe("IMPORTED-BRICK");
  });

  it("⛔ nothing selected: the controls still set the NEXT hatch", () => {
    const el = mount();
    choose(el, "Hatch pattern", "SOLID");
    expect(drawing.currentHatch.patternName).toBe("SOLID");
    run("annotate.hatch");
    choose(el, "Hatch pattern scale", "5");
    choose(el, "Hatch islands", "Outer");
    expect(drawing.currentHatch).toMatchObject({ patternName: "SOLID", patternScale: 5, islandMode: "outer" });
  });

  it("⛔ a selection with NO hatch keeps the pattern control OFF — it must not set the current", () => {
    const el = mount((d) => {
      line(d, "l1");
      d.setSelection(["l1"]);
    });
    expect(ctl(el, "Hatch pattern").hasAttribute("disabled")).toBe(true);
    expect(ctl(el, "Hatch pattern").getAttribute("title")).toBe("Select a hatch to change this");
  });

  /** A wipeout never draws a pattern (`hatch.ts`); it is not a hatch to these controls. */
  it("⚠ a selected MASK raises no hatch group and leaves the pattern OFF", () => {
    const el = mount((d) => {
      hatchIn(d, "m1", { mask: true });
      d.setSelection(["m1"]);
    });
    expect(onRow2(el)).toEqual(OBJECT_ROW);
    expect(ctl(el, "Hatch pattern").hasAttribute("disabled")).toBe(true);
  });
});

/**
 * ⛔⛔ **FEET AND INCHES, OR INCHES ONLY** (fix/098) — the owner's report of
 * 2026-10-30: *the drop downs for dimension styles: if you are in feet/inches
 * mode you should be able to choose feet/inches or just inches.*
 */
describe("⛔ the dimension lengths dropdown — a feet-and-inches drawing's alone", () => {
  const ARIA = "Dimension lengths in feet and inches or inches only";
  const ZERO = "Show zero feet in dimensions";
  const ctl = (el: HTMLElement) => el.querySelector<HTMLElement>(`[aria-label="${ARIA}"]`);
  const choose = (el: HTMLElement, label: string) => {
    act(() => ctl(el)!.click());
    const opt = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent === label);
    expect(opt, `no "${label}"`).toBeDefined();
    act(() => {
      opt!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    });
  };
  const overrides = (id: string) => (drawing.get(id) as Entity & { overrides?: Record<string, unknown> }).overrides;
  const architectural = () => act(() => useSettingsStore.getState().setUnits({ lengthType: "architectural" }));
  afterEach(() => act(() => useSettingsStore.getState().setUnits(useSettingsStore.getInitialState().units)));

  it("⛔ in a DECIMAL drawing the control is not there at all — there are no feet to drop", () => {
    const el = mount((d) => {
      dim(d, "dm1");
      d.setSelection(["dm1"]);
    });
    expect(ctl(el)).toBeNull();
    expect(onRow2(el)).toEqual([...OBJECT_ROW, ...DIM_ROW]);
  });

  it("⛔ in an ARCHITECTURAL drawing it heads the dimension group, and a selection's choice is its override", () => {
    architectural();
    const el = mount((d) => {
      dim(d, "dm1");
      dim(d, "dm2");
      d.setSelection(["dm1", "dm2"]);
    });
    // ⚠ The style itself is on ROW 1 since fix/109, so these two lead row 2's group.
    expect(onRow2(el)).toEqual([...OBJECT_ROW, ARIA, ZERO, ...DIM_ROW]);
    expect(ctl(el)!.hasAttribute("disabled")).toBe(false);
    expect(ctl(el)!.textContent).toContain("Feet and inches");
    choose(el, "Inches only");
    expect([overrides("dm1"), overrides("dm2")]).toEqual([{ footInchForm: "inches" }, { footInchForm: "inches" }]);
    expect(ctl(el)!.textContent).toContain("Inches only");
    // ⚠ Back to the style's own value REJOINS the style — no frozen override.
    choose(el, "Feet and inches");
    expect([overrides("dm1"), overrides("dm2")]).toEqual([undefined, undefined]);
    act(() => historyFor(drawing).undo());
    expect(overrides("dm1"), "one undo takes back one choice").toEqual({ footInchForm: "inches" });
  });

  /**
   * ⛔⛔ fix/109 (2026-10-31) — the owner: *"i cant mod the dimension setting in
   * place unless i have a drawn object selected"*. This test said the opposite:
   * with nothing selected the control was OFF. It now sets the NEXT dimension's
   * override, and leaves the style alone (DIMSTYLE still edits a style).
   */
  it("⛔ with nothing selected it shows the CURRENT style's choice and SETS the next dimension's", () => {
    architectural();
    const el = mount((d) => d.updateDimStyle("Standard", { footInchForm: "inches" }));
    run("annotate.dimlinear");
    expect(ctl(el)!.hasAttribute("disabled")).toBe(false);
    expect(ctl(el)!.textContent).toContain("Inches only");
    choose(el, "Feet and inches");
    expect(drawing.currentDimStyle.overrides).toEqual({ footInchForm: "feet-and-inches" });
    expect(drawing.dimStyle("Standard").footInchForm, "the style is DIMSTYLE's to edit").toBe("inches");
    expect(ctl(el)!.textContent).toContain("Feet and inches");
    choose(el, "Inches only");
    expect(drawing.currentDimStyle.overrides, "the style's own value rejoins it").toBeUndefined();
  });
});

/** ⛔ fix/105: zero feet, a TOGGLE beside the lengths dropdown — the owner's standing rule. */
describe("⛔ the zero-feet toggle", () => {
  const ZERO = "Show zero feet in dimensions";
  const ctl = (el: HTMLElement) => el.querySelector<HTMLElement>(`[aria-label="${ZERO}"]`);
  const overrides = (id: string) => (drawing.get(id) as Entity & { overrides?: Record<string, unknown> }).overrides;
  afterEach(() => act(() => useSettingsStore.getState().setUnits(useSettingsStore.getInitialState().units)));

  it("⛔ absent in a decimal drawing; in an architectural one a switch, on, that writes the override and rejoins", () => {
    const decimal = mount((d) => {
      dim(d, "dm1");
      d.setSelection(["dm1"]);
    });
    expect(ctl(decimal)).toBeNull();
    act(() => useSettingsStore.getState().setUnits({ lengthType: "architectural" }));
    const el = mountAgain((d) => {
      dim(d, "dm1");
      d.setSelection(["dm1"]);
    });
    expect(ctl(el)!.getAttribute("role"), "a toggle, never a checkbox").toBe("switch");
    expect(ctl(el)!.getAttribute("aria-checked")).toBe("true");
    act(() => ctl(el)!.click());
    expect(overrides("dm1")).toEqual({ showZeroFeet: false });
    expect(ctl(el)!.getAttribute("aria-checked")).toBe("false");
    act(() => ctl(el)!.click());
    expect(overrides("dm1")).toBeUndefined();
  });

  it("⚠ off while the selection prints inches only — there are no feet to show", () => {
    act(() => useSettingsStore.getState().setUnits({ lengthType: "architectural" }));
    const el = mount((d) => {
      d.updateDimStyle("Standard", { footInchForm: "inches" });
      dim(d, "dm1");
      d.setSelection(["dm1"]);
    });
    expect(ctl(el)!.hasAttribute("disabled")).toBe(true);
  });
});

/** ⛔ fix/105: a METRIC drawing's unit dropdown — mm, cm or m — beside the style. */
describe("⛔ the dimension units dropdown — a metric drawing's alone", () => {
  const ARIA = "Dimension lengths in millimeters, centimeters or meters";
  const ctl = (el: HTMLElement) => el.querySelector<HTMLElement>(`[aria-label="${ARIA}"]`);
  const choose = (el: HTMLElement, label: string) => {
    act(() => ctl(el)!.click());
    const opt = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent === label);
    expect(opt, `no "${label}"`).toBeDefined();
    act(() => {
      opt!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    });
  };
  const overrides = (id: string) => (drawing.get(id) as Entity & { overrides?: Record<string, unknown> }).overrides;
  afterEach(() => act(() => useSettingsStore.getState().setUnits(useSettingsStore.getInitialState().units)));

  it("⛔ absent in an inch drawing; in a millimeter one it shows the drawing's own and writes the override", () => {
    const inch = mount((d) => {
      dim(d, "dm1");
      d.setSelection(["dm1"]);
    });
    expect(ctl(inch)).toBeNull();
    act(() => useSettingsStore.getState().setUnits({ lengthType: "decimal", baseUnit: "millimeters" }));
    const el = mountAgain((d) => {
      dim(d, "dm1");
      d.setSelection(["dm1"]);
    });
    expect(onRow2(el)).toEqual([...OBJECT_ROW, ARIA, ...DIM_ROW]);
    expect(ctl(el)!.textContent).toContain("Millimeters");
    choose(el, "Centimeters");
    expect(overrides("dm1")).toEqual({ metricUnit: "centimeters" });
    // ⚠ The drawing's own unit REJOINS — it is stored as null, never as "millimeters".
    choose(el, "Millimeters");
    expect(overrides("dm1")).toBeUndefined();
  });
});
