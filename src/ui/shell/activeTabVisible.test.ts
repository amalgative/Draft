// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { DockviewApi } from "dockview-react";
import { TAB_STRIP, keepActiveTabVisible, keepActiveTabsVisible, scrollToShow } from "./activeTabVisible";

/**
 * ⛔ **The active tab stays visible in its strip** (DRIVE ND1).
 *
 * Measured in WebKitGTK with dockview 7.0.4 and five tabs in a 280 px column, the
 * last one active: dockview scrolls a strip only when a tab is ACTIVATED, so
 * (a) widened to 900 and narrowed back, the strip sat at scroll 0 with the active
 * tab 335–429 px in — wholly in the `⌄` overflow — and (b) even unresized, the `⌄`
 * control appearing after the scroll left the tab 38 px clipped. With the shell
 * re-scrolling on every strip resize, the tab is whole in all three states and the
 * `⌄` count names only the hidden tabs.
 *
 * ⚠ jsdom lays nothing out, so geometry here is STUBBED on the elements; what is
 * proven is the arithmetic, that a strip's resize reaches it, and that the shell
 * installs it.
 */

/** The shell's source, read as text (`windowClosePermission.test.ts`'s form). */
const SHELL = import.meta.glob("../App.tsx", { query: "?raw", import: "default", eager: true }) as Record<
  string,
  string
>;

describe("scrollToShow — the least scroll that shows a tab whole", () => {
  it("leaves a whole tab alone", () => {
    expect(scrollToShow(50, 100, 0, 242)).toBeNull();
    expect(scrollToShow(335, 429, 187, 242)).toBeNull();
  });

  it("⛔ brings a tab past the RIGHT edge in until its end is the strip's end", () => {
    // (a): narrowed back to 242 at scroll 0, the active tab 335–429.
    expect(scrollToShow(335, 429, 0, 242)).toBe(187);
    // (b): scrolled to 149 in a strip 242 wide, the tab at 335–429 ends 38 px past the edge.
    expect(scrollToShow(335, 429, 149, 242)).toBe(187);
  });

  it("brings a tab past the LEFT edge in until its start is the strip's start", () => {
    expect(scrollToShow(20, 80, 100, 242)).toBe(20);
  });

  it("shows a tab WIDER than the strip from its start, where its title begins", () => {
    expect(scrollToShow(100, 400, 0, 242)).toBe(100);
    expect(scrollToShow(100, 400, 100, 242)).toBeNull();
  });
});

/** A strip holding tabs at the given strip-coordinate spans, scrolled to `scroll`. */
function strip(spans: readonly [number, number][], active: number, width: number, scroll = 0): HTMLElement {
  const el = document.createElement("div");
  el.className = TAB_STRIP.slice(1);
  let scrollLeft = scroll;
  Object.defineProperty(el, "clientWidth", { get: () => width });
  Object.defineProperty(el, "scrollLeft", { get: () => scrollLeft, set: (v: number) => void (scrollLeft = v) });
  el.getBoundingClientRect = () => ({ left: 0, right: width, width }) as DOMRect;
  spans.forEach(([a, b], i) => {
    const tab = document.createElement("div");
    tab.className = i === active ? "dv-tab dv-active-tab" : "dv-tab dv-inactive-tab";
    tab.getBoundingClientRect = () => ({ left: a - scrollLeft, right: b - scrollLeft, width: b - a }) as DOMRect;
    el.appendChild(tab);
  });
  return el;
}

const FIVE: [number, number][] = [[0, 90], [90, 160], [160, 245], [245, 335], [335, 429]];

describe("keepActiveTabVisible — one strip", () => {
  it("⛔ scrolls a narrowed strip so the active tab is whole", () => {
    const el = strip(FIVE, 4, 242);
    expect(keepActiveTabVisible(el)).toBe(true);
    expect(el.scrollLeft).toBe(187);
    // ⚠ Settled: asked again, it does not move.
    expect(keepActiveTabVisible(el)).toBe(false);
  });

  it("does nothing to a strip whose active tab already shows", () => {
    const el = strip(FIVE, 0, 242);
    expect(keepActiveTabVisible(el)).toBe(false);
    expect(el.scrollLeft).toBe(0);
  });
});

describe("keepActiveTabsVisible — every group's strip, as it resizes", () => {
  type Listener<T> = (e: T) => void;
  const realRO = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
  afterEach(() => {
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = realRO;
  });

  it("⛔ a strip that resizes is re-scrolled — including a group added later — and a removed one is let go", () => {
    let fire: ((targets: Element[]) => void) | null = null;
    const observed = new Set<Element>();
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
      constructor(cb: (entries: { target: Element }[]) => void) {
        fire = (targets) => cb(targets.map((target) => ({ target })));
      }
      observe(el: Element) { observed.add(el); }
      unobserve(el: Element) { observed.delete(el); }
      disconnect() { observed.clear(); }
    };
    const group = (s: HTMLElement) => {
      const element = document.createElement("div");
      element.appendChild(s);
      return { element };
    };
    const first = strip(FIVE, 4, 242);
    const g1 = group(first);
    let onAdd: Listener<{ element: HTMLElement }> = () => {};
    let onRemove: Listener<{ element: HTMLElement }> = () => {};
    const api = {
      groups: [g1],
      onDidAddGroup: (f: typeof onAdd) => ((onAdd = f), { dispose() {} }),
      onDidRemoveGroup: (f: typeof onRemove) => ((onRemove = f), { dispose() {} }),
      onDidLayoutFromJSON: () => ({ dispose() {} }),
    } as unknown as DockviewApi;
    const stop = keepActiveTabsVisible(api);
    expect(observed.has(first)).toBe(true);
    fire!([first]);
    expect(first.scrollLeft).toBe(187);

    const second = strip(FIVE, 3, 242);
    const g2 = group(second);
    onAdd(g2);
    expect(observed.has(second)).toBe(true);
    fire!([second]);
    expect(second.scrollLeft).toBe(335 - 242);

    onRemove(g2);
    expect(observed.has(second)).toBe(false);
    stop();
    expect(observed.size).toBe(0);
  });

  it("⛔ the shell installs it on its dock (a helper nothing calls fixes nothing)", () => {
    const app = Object.values(SHELL)[0]!
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    expect(app).toMatch(/\bkeepActiveTabsVisible\(api\)/);
  });
});
