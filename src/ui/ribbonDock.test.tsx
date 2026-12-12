// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Ribbon } from "./Ribbon";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { useSettingsStore } from "../state/settingsStore";
import {
  BUTTON_GAP,
  BUTTON_PX,
  DEFAULT_SIDE_COLUMNS,
  RIBBON_DOCKS,
  effectiveLines,
  sideDockWidth,
  type RibbonDock,
} from "./ribbonLayout";
import { requestedSide } from "./common/TooltipLayer";
import { groupKey } from "./ribbonCustom";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { t } from "../i18n/t";

/**
 * The ribbon's dock, icon size, collapse and stacked lines, as a DRAFTER reaches
 * them (added 2026-10-07).
 *
 * ⛔ **Why this file exists at all.** Icon size and dock shipped in 0.6.5 and
 * both were requested again: they were reachable by typing `RIBBONICONS` and
 * `RIBBONDOCK` and from a Settings tab, and not from the ribbon. So what is held
 * here is that the ribbon's OWN right-click menu changes them, that the
 * minimised state survives (it was a `useState`), and that the handle writes the
 * per-dock line count the strip is then drawn with.
 *
 * ⚠ The REAL store and a real render, not `renderToStaticMarkup` — under static
 * rendering a component reading settings through the zustand hook renders with
 * the SHIPPED DEFAULTS whatever the store holds (`propertiesBarDock.test.tsx`).
 *
 * ⚠ jsdom lays nothing out: every rect is zero. The ribbon treats a drawing area
 * that measures nothing as "no layout yet" rather than as a window too small for
 * it, so nothing here is capped — and `ribbonLines.test.ts` holds the arithmetic
 * that a layout would feed.
 */
/**
 * ⚠⚠ jsdom has no ResizeObserver, and a do-nothing stand-in is NOT neutral here.
 * A real observer reports once after it starts observing, and the ribbon's
 * overflow measurement relies on that report to measure again after its cache is
 * cleared on mount — the first version of this file stubbed it out, and the
 * handle's double-click found no measurement to fit from. `settle()` delivers
 * that first report, as a browser does after layout.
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
const settle = () =>
  act(() => {
    for (const o of [...observers]) o.cb();
  });

let root: Root | null = null;
let host: HTMLDivElement | null = null;

const render = (): HTMLElement => {
  const d = new Drawing("d", "Test");
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<Ribbon session={session} />));
  return host;
};

const ribbon = (el: HTMLElement): HTMLElement => {
  const r = el.querySelector<HTMLElement>(".ribbon");
  expect(r, "no .ribbon rendered at all").not.toBeNull();
  return r!;
};

const drafting = () => useSettingsStore.getState().drafting;
const set = (d: Parameters<ReturnType<typeof useSettingsStore.getState>["setDrafting"]>[0]) =>
  act(() => useSettingsStore.getState().setDrafting(d));

/** Right-click `target` and return the menu's rows. */
const rightClick = (target: Element): HTMLElement[] => {
  act(() => {
    target.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 40 }),
    );
  });
  const menu = document.querySelector<HTMLElement>(".context-menu");
  expect(menu, "the right-click opened no menu").not.toBeNull();
  return [...menu!.children] as HTMLElement[];
};

/** The segmented row whose caption is `label`. */
const choiceRow = (rows: HTMLElement[], label: string): HTMLElement => {
  const row = rows.find(
    (r) =>
      r.classList.contains("context-menu-choices") &&
      r.querySelector(".context-menu-choices-label")?.textContent === label,
  );
  expect(row, `no "${label}" choice row in the menu`).toBeDefined();
  return row!;
};

const segment = (row: HTMLElement, label: string): HTMLButtonElement => {
  const b = [...row.querySelectorAll<HTMLButtonElement>(".seg-btn")].find((x) => x.textContent === label);
  expect(b, `no "${label}" segment`).toBeDefined();
  return b!;
};

const click = (el: Element) =>
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });

const DEFAULTS = useSettingsStore.getInitialState().drafting;

beforeEach(() => {
  set({
    ribbonDock: DEFAULTS.ribbonDock,
    ribbonIconSize: DEFAULTS.ribbonIconSize,
    ribbonLines: { ...DEFAULTS.ribbonLines },
    ribbonMinimized: DEFAULTS.ribbonMinimized,
  });
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
});

describe("⛔ the ribbon's own right-click menu sets its icon size and dock", () => {
  it("⛔⛔ Icon size: the current size is lit, and choosing another sets it", () => {
    const rows = rightClick(ribbon(render()).querySelector(".ribbon-panels")!);
    const row = choiceRow(rows, t("interface.ribbonIconSize.label"));
    expect(segment(row, t("interface.iconSize.medium")).getAttribute("aria-checked")).toBe("true");
    expect(segment(row, t("interface.iconSize.large")).getAttribute("aria-checked")).toBe("false");

    click(segment(row, t("interface.iconSize.large")));
    expect(drafting().ribbonIconSize).toBe("large");
    expect(document.querySelector(".context-menu"), "choosing should close the menu").toBeNull();
    expect(ribbon(host!).className.split(/\s+/)).toContain("icons-large");
  });

  it("⛔⛔ Dock: all four edges, and choosing one moves the ribbon", () => {
    const rows = rightClick(ribbon(render()).querySelector(".ribbon-panels")!);
    const row = choiceRow(rows, t("interface.ribbonDock.label"));
    expect(row.querySelectorAll(".seg-btn")).toHaveLength(RIBBON_DOCKS.length);
    click(segment(row, t("interface.dock.left")));
    expect(drafting().ribbonDock).toBe("left");
  });

  it("⛔ from a BUTTON's menu and from the TAB row's too, not only the strip", () => {
    const el = ribbon(render());
    const button = el.querySelector(".ribbon-btn");
    expect(button, "the fixture rendered no buttons").not.toBeNull();
    choiceRow(rightClick(button!), t("interface.ribbonIconSize.label"));
    act(() => document.querySelector<HTMLElement>(".context-menu")!.previousElementSibling!.dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true }),
    ));
    choiceRow(rightClick(el.querySelector(".ribbon-tabs")!), t("interface.ribbonDock.label"));
  });

  it("⚠ pressing the row's CAPTION changes nothing and keeps the menu open", () => {
    const rows = rightClick(ribbon(render()).querySelector(".ribbon-panels")!);
    const row = choiceRow(rows, t("interface.ribbonIconSize.label"));
    act(() => {
      row.querySelector(".context-menu-choices-label")!.dispatchEvent(
        new MouseEvent("pointerdown", { bubbles: true, cancelable: true }),
      );
      row.querySelector(".context-menu-choices-label")!.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
    });
    expect(drafting().ribbonIconSize).toBe("medium");
    expect(document.querySelector(".context-menu")).not.toBeNull();
  });
});

describe("⛔ minimising the ribbon PERSISTS", () => {
  it("⛔⛔ the ▴ button writes the setting, and a fresh ribbon opens minimised", () => {
    const el = ribbon(render());
    expect(el.querySelector(".ribbon-panels"), "the ribbon should open expanded").not.toBeNull();
    click(el.querySelector(".ribbon-collapse")!);
    expect(drafting().ribbonMinimized).toBe(true);
    expect(el.querySelector(".ribbon-panels")).toBeNull();

    // A new mount is what a relaunch is, as far as the component knows.
    act(() => root?.unmount());
    host?.remove();
    const again = ribbon(render());
    expect(again.querySelector(".ribbon-panels"), "it forgot it was minimised").toBeNull();
  });

  it("⚠ the menu does it too, both ways", () => {
    const rows = rightClick(ribbon(render()).querySelector(".ribbon-panels")!);
    const item = rows.find((r) => r.textContent === t("ribbon.aria.collapse"));
    expect(item, "no Collapse item").toBeDefined();
    act(() => item!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true })));
    expect(drafting().ribbonMinimized).toBe(true);
    const back = rightClick(ribbon(host!).querySelector(".ribbon-tabs")!).find(
      (r) => r.textContent === t("ribbon.aria.expand"),
    );
    act(() => back!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true })));
    expect(drafting().ribbonMinimized).toBe(false);
  });

  it("⚠ clicking the ACTIVE tab minimises, and another tab opens it again", () => {
    const el = ribbon(render());
    const tabs = [...el.querySelectorAll<HTMLElement>(".ribbon-tab")];
    click(tabs[0]!);
    expect(drafting().ribbonMinimized).toBe(true);
    click(tabs[1]!);
    expect(drafting().ribbonMinimized).toBe(false);
  });

  it("⚠ no stacking handle on a minimised ribbon — there are no buttons to stack", () => {
    set({ ribbonMinimized: true });
    expect(ribbon(render()).querySelector(".ribbon-grip")).toBeNull();
  });
});

describe("⛔ a side dock is drawn the width its stored columns say", () => {
  it("⛔⛔ the default width is the default columns at each size", () => {
    for (const size of ["small", "medium", "large"] as const) {
      set({ ribbonDock: "left", ribbonIconSize: size });
      const el = ribbon(render());
      expect(el.style.width, size).toBe(`${sideDockWidth(DEFAULT_SIDE_COLUMNS[size], size)}px`);
      act(() => root?.unmount());
      host?.remove();
    }
  });

  it("⛔⛔ PER SIDE: the left's columns do not move the right", () => {
    set({ ribbonDock: "left", ribbonLines: { ...DEFAULTS.ribbonLines, left: 4, right: 1 } });
    expect(ribbon(render()).style.width).toBe(`${sideDockWidth(4, "medium")}px`);
    act(() => root?.unmount());
    set({ ribbonDock: "right" });
    expect(ribbon(render()).style.width).toBe(`${sideDockWidth(1, "medium")}px`);
  });

  it("⚠ a top or bottom dock carries ROWS instead, and no width", () => {
    set({ ribbonDock: "bottom", ribbonLines: { ...DEFAULTS.ribbonLines, bottom: 2 } });
    const el = ribbon(render());
    expect(el.style.width).toBe("");
    expect(el.style.getPropertyValue("--ribbon-rows")).toBe("2");
  });
});

describe("⛔ the handle writes the line count for THIS dock", () => {
  const grip = (el: HTMLElement): HTMLElement => {
    const g = el.querySelector<HTMLElement>(".ribbon-grip");
    expect(g, "no stacking handle").not.toBeNull();
    return g!;
  };
  const key = (el: HTMLElement, k: string) =>
    act(() => {
      el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
    });
  const pointer = (el: HTMLElement, type: string, x: number, y: number) =>
    act(() => {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
    });

  /** Lines a dock is showing, as stored-or-default. */
  const lines = (dock: RibbonDock) =>
    effectiveLines(drafting().ribbonLines[dock], dock, drafting().ribbonIconSize);

  it("⛔⛔ the arrow TOWARD the drawing adds a line, from every dock", () => {
    const toward: Record<RibbonDock, string> = {
      left: "ArrowRight",
      right: "ArrowLeft",
      top: "ArrowDown",
      bottom: "ArrowUp",
    };
    const away: Record<RibbonDock, string> = {
      left: "ArrowLeft",
      right: "ArrowRight",
      top: "ArrowUp",
      bottom: "ArrowDown",
    };
    for (const dock of RIBBON_DOCKS) {
      set({ ribbonDock: dock, ribbonLines: { ...DEFAULTS.ribbonLines } });
      const g = grip(ribbon(render()));
      const before = lines(dock);
      key(g, toward[dock]);
      expect(lines(dock), `${dock}: ${toward[dock]} should add one`).toBe(before + 1);
      key(g, away[dock]);
      key(g, away[dock]);
      expect(lines(dock), `${dock}: ${away[dock]} should take one away`).toBe(Math.max(1, before - 1));
      act(() => root?.unmount());
      host?.remove();
    }
  });

  it("⛔ and never below one", () => {
    set({ ribbonDock: "left", ribbonLines: { ...DEFAULTS.ribbonLines, left: 1 } });
    key(grip(ribbon(render())), "ArrowLeft");
    expect(lines("left")).toBe(1);
  });

  it("⛔⛔ a DRAG snaps to whole columns, toward the drawing on the right dock too", () => {
    // jsdom measures every button as zero, so the pitch is the stylesheet's
    // button plus its gap — the fallback the ribbon uses when nothing is shown.
    const pitch = BUTTON_PX.medium + BUTTON_GAP;
    set({ ribbonDock: "right", ribbonLines: { ...DEFAULTS.ribbonLines, right: 2 } });
    const g = grip(ribbon(render()));
    pointer(g, "pointerdown", 500, 10);
    pointer(g, "pointermove", 500 - pitch * 2 - 5, 10);
    expect(lines("right"), "two columns' drag LEFT widens a right dock by two").toBe(4);
    pointer(g, "pointermove", 500 - pitch * 0.4, 10);
    expect(lines("right"), "back under half a column is where it started").toBe(2);
    pointer(g, "pointerup", 500 - pitch * 0.4, 10);
    pointer(g, "pointermove", 0, 10);
    expect(lines("right"), "moving after the release must not drag").toBe(2);
    expect(drafting().ribbonLines.left, "the LEFT dock's own count was touched").toBe(0);
  });

  it("⚠ the strip is drawn at the new width straight away", () => {
    set({ ribbonDock: "left", ribbonLines: { ...DEFAULTS.ribbonLines, left: 2 } });
    const el = ribbon(render());
    key(grip(el), "ArrowRight");
    expect(el.style.width).toBe(`${sideDockWidth(3, "medium")}px`);
  });

  it("⚠ double-click fits, and the menu offers the same", () => {
    set({ ribbonDock: "left", ribbonLines: { ...DEFAULTS.ribbonLines, left: 5 } });
    const el = ribbon(render());
    settle();
    // Every panel measures zero here, so they all fit at ONE column — which is
    // the answer `linesToFit` gives for that, and proves the gesture reaches it.
    act(() => {
      grip(el).dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
    });
    expect(lines("left")).toBe(1);
    const item = rightClick(el.querySelector(".ribbon-panels")!).find(
      (r) => r.textContent === t("ribbon.menu.fit"),
    );
    expect(item, "no Fit item in the menu").toBeDefined();
  });
});

describe("⛔ hints open toward the drawing from every dock", () => {
  it("⛔⛔ the strip names the side, and a button inherits it", () => {
    const expected: Record<RibbonDock, string> = {
      top: "bottom",
      bottom: "top",
      left: "right",
      right: "left",
    };
    for (const dock of RIBBON_DOCKS) {
      set({ ribbonDock: dock });
      const el = ribbon(render());
      const button = el.querySelector(".ribbon-btn");
      expect(button, "no button to hover").not.toBeNull();
      const asked = requestedSide(button!);
      expect(asked?.side, dock).toBe(expected[dock]);
      expect(asked?.surface, "the hint must clear the STRIP, not just the button").toBe(el);
      act(() => root?.unmount());
      host?.remove();
    }
  });

  it("⚠ outside any surface that asks, the edge-guess still decides", () => {
    const loose = document.createElement("button");
    document.body.appendChild(loose);
    expect(requestedSide(loose)).toBeUndefined();
    const odd = document.createElement("div");
    odd.setAttribute("data-tip-side", "sideways");
    odd.appendChild(loose);
    expect(requestedSide(loose), "an unknown side is no side").toBeUndefined();
  });
});

describe("⛔⛔ the drawing keeps its minimum, measured from the PARENT", () => {
  /**
   * ⚠ jsdom lays nothing out, so the geometry is stubbed — the shape App.tsx
   * gives a side dock: an activity rail, the ribbon, and a growing drawing area,
   * in a row of a given width. The ribbon's own width is its inline style, which
   * is the one Ribbon.tsx computes.
   *
   * ⚠⚠ The drawing area is stubbed at ZERO wide on purpose. That is what a
   * min-width-0 flex child measures when the strip is already too wide for the
   * window — and the first version read it as "no layout yet", lifted the cap,
   * and left 0 px of drawing (measured headless at 900 px wide).
   */
  let rowWidth = 900;
  const realRect = HTMLElement.prototype.getBoundingClientRect;
  const rect = (w: number, h = 600) =>
    ({ left: 0, top: 0, right: w, bottom: h, width: w, height: h, x: 0, y: 0, toJSON() {} }) as DOMRect;
  beforeEach(() => {
    rowWidth = 900;
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.id === "row") return rect(rowWidth);
      if (this.id === "rail") return rect(40);
      if (this.classList.contains("ribbon")) return rect(parseFloat(this.style.width) || 0);
      return rect(0, 0);
    };
  });
  afterEach(() => {
    HTMLElement.prototype.getBoundingClientRect = realRect;
  });

  const renderInRow = (): HTMLElement => {
    const d = new Drawing("d", "Test");
    const session = new CommandSession(d, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
    host = document.createElement("div");
    host.id = "row";
    host.style.display = "flex";
    document.body.appendChild(host);
    root = createRoot(host);
    act(() =>
      root!.render(
        <>
          <div id="rail" style={{ flexGrow: 0, flexShrink: 0 }} />
          <Ribbon session={session} />
          <div id="drawing" style={{ flexGrow: 1, minWidth: 0 }} />
        </>,
      ),
    );
    return host;
  };

  /** What the drawing is left with at `n` columns in a row `w` wide. */
  const drawingAt = (n: number, w: number) => w - 40 - sideDockWidth(n, "medium");

  it("⛔⛔ twelve columns asked for at 900 px are capped where the drawing keeps 320", () => {
    set({ ribbonDock: "left", ribbonLines: { ...DEFAULTS.ribbonLines, left: 12 } });
    const el = ribbon(renderInRow());
    const n = Number(el.getAttribute("data-lines"));
    expect(drawingAt(n, 900), `${n} columns left the drawing too narrow`).toBeGreaterThanOrEqual(320);
    expect(drawingAt(n + 1, 900), `${n} columns is not the MOST that fits`).toBeLessThan(320);
    expect(n).toBe(8);
    expect(drafting().ribbonLines.left, "the cap was written back over what the drafter asked for").toBe(12);
  });

  it("⛔ a wider window gives the columns back, without being asked again", () => {
    set({ ribbonDock: "left", ribbonLines: { ...DEFAULTS.ribbonLines, left: 12 } });
    const el = ribbon(renderInRow());
    expect(Number(el.getAttribute("data-lines"))).toBe(8);
    rowWidth = 1400;
    settle();
    expect(Number(el.getAttribute("data-lines"))).toBe(12);
  });

  it("⚠ a drag cannot take the drawing under its minimum either", () => {
    set({ ribbonDock: "left", ribbonLines: { ...DEFAULTS.ribbonLines, left: 2 } });
    const el = ribbon(renderInRow());
    const g = el.querySelector<HTMLElement>(".ribbon-grip")!;
    act(() => {
      g.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 200, clientY: 10, button: 0 }));
      g.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 200 + 20 * 59, clientY: 10 }));
    });
    expect(drafting().ribbonLines.left).toBe(8);
  });
});

describe("⛔⛔ a side dock's flyouts escape the strip's clip", () => {
  /**
   * ⚠⚠ A side dock is `overflow: hidden`, and an absolutely-positioned flyout
   * inside it was clipped wherever it was placed — measured headless, the point
   * at its centre hit the canvas in every side-dock case. Only a FIXED flyout
   * escapes, so that is what is held, for each dock. The `»` flyout and a
   * collapsed panel's are the same `RibbonFlyout`; the collapsed one is what can
   * be opened here, since jsdom measures nothing and so overflows nothing.
   */
  it("⛔ FIXED down a side, left to the stylesheet across the top and bottom", () => {
    for (const dock of RIBBON_DOCKS) {
      set({ ribbonDock: dock, collapsedRibbon: [groupKey("Draw", "Lines")] });
      const el = ribbon(render());
      const open = el.querySelector<HTMLElement>(".ribbon-collapsed-btn");
      expect(open, "no collapsed panel to open").not.toBeNull();
      click(open!);
      const fl = el.querySelector<HTMLElement>(".ribbon-panel-collapsed > .ribbon-flyout");
      expect(fl, `${dock}: the flyout did not open`).not.toBeNull();
      expect(fl!.style.position, dock).toBe(dock === "left" || dock === "right" ? "fixed" : "");
      expect(fl!.getAttribute("data-tip-side"), `${dock}: hints from the flyout`).not.toBeNull();
      act(() => root?.unmount());
      host?.remove();
    }
    set({ collapsedRibbon: DEFAULTS.collapsedRibbon });
  });

  it("⛔ a bottom dock's flyouts open UPWARD — the stylesheet says so", () => {
    const css = readFileSync("src/theme/tokens.css", "utf8") as string;
    const at = css.indexOf(".ribbon.dock-bottom .ribbon-flyout {");
    expect(at, "no bottom-dock flyout rule").toBeGreaterThanOrEqual(0);
    const block = css.slice(at, css.indexOf("}", at));
    expect(block).toMatch(/bottom:\s*100%/);
    expect(block).toMatch(/top:\s*auto/);
  });
});
