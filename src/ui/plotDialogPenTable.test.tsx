// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PlotPreview } from "./PlotPreview";
import { PEN_TABLE_AS_DRAWN } from "./common/PlotInkControls";
import { Drawing } from "../engine/scene/drawing";
import { PAPER_SIZES } from "../engine/scene/layout";
import { makeLine } from "../engine/scene/entity";
import { monochromeColorTable } from "../engine/scene/plotStyle";
import { NO_PEN_TABLE, sheetPenTable } from "../engine/scene/plotPresets";
import { historyFor } from "../engine/commands/historyFor";
import { pt } from "../engine/geometry/vec";
import type { PlotSetup } from "./common/plotDialogModel";

/**
 * The pen table's THREE answers in the PLOT dialog, and what a preset records
 * (decided 2026-10-06):
 * 1. "Plot as drawn (no table)" and "Follow the drawing's default" are two
 *    choices, where "None" used to be both;
 * 3. saving a preset from a sheet with no table records "no table"
 *    EXPLICITLY, so applying it to another sheet clears that sheet's table.
 */
let root: Root | null = null;
let host: HTMLDivElement | null = null;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
};

function open(build: (d: Drawing) => void) {
  const d = new Drawing("d", "Test");
  const a = d.addLayout("A1", PAPER_SIZES["ARCH-D"].size, "layout:a1");
  const b = d.addLayout("A2", PAPER_SIZES["ARCH-D"].size, "layout:a2");
  d.setActiveSpace(a.id);
  d.add(makeLine("l", pt(1, 1), pt(10, 1), "0"));
  d.addPlotStyleTable(monochromeColorTable("mono.ctb"));
  build(d);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const render = (layoutId: string) =>
    act(() => root!.render(<PlotPreview open drawing={d} layoutId={layoutId} onClose={() => {}} />));
  render(a.id);
  return { d, a, b, el: host, render };
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

const tableSelect = (el: HTMLElement): HTMLElement =>
  el.querySelector<HTMLElement>('[aria-label="Plot style table"]')!;

/** Open the custom select and click the option reading `label`. */
function choose(el: HTMLElement, label: string): void {
  act(() => tableSelect(el).click());
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (o) => o.textContent === label,
  );
  expect(option, `no option reads ${label}`).toBeDefined();
  act(() => {
    option!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  });
}

describe("the pen table offers both 'as drawn' and 'follow the default'", () => {
  it("the engine's NONE and the control's are the same value", () => {
    expect(PEN_TABLE_AS_DRAWN).toBe(NO_PEN_TABLE);
  });

  it("a sheet naming nothing shows FOLLOW, and the hint names the default it follows", () => {
    const { el } = open((d) => d.setDefaultPlotStyleTable("mono.ctb"));
    expect(tableSelect(el).textContent).toContain("Follow the drawing's default");
    expect(el.textContent).toContain('Follows the drawing\'s default: colors and weights come from "mono.ctb".');
  });

  it("choosing 'Plot as drawn' stores NONE on purpose — the default no longer applies", () => {
    const { d, a, el } = open((dr) => dr.setDefaultPlotStyleTable("mono.ctb"));
    choose(el, "Plot as drawn (no table)");
    expect(a.plotStyleTable).toBe(NO_PEN_TABLE);
    expect(sheetPenTable(d, a).table).toBeUndefined();
    choose(el, "Follow the drawing's default");
    expect(a.plotStyleTable).toBeUndefined();
    expect(sheetPenTable(d, a).name).toBe("mono.ctb");
  });
});

describe("a preset records the pen table, 'no table' included, and applying it clears the sheet's", () => {
  it("saving from a sheet with no table writes penTable NONE; applying it takes another sheet's table off", () => {
    const { d, a, b, el, render } = open(() => {});
    // Save "Clean" from A1, which plots through nothing.
    const add = [...el.querySelectorAll("button")].find((x) => x.textContent === "Add…" || x.textContent === "Add...");
    expect(add, "no Add button").toBeDefined();
    act(() => add!.click());
    const input = el.querySelector<HTMLInputElement>('[aria-label="Name for this page setup"]')!;
    expect(input, "no name box").not.toBeNull();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(input, "Clean");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const save = [...el.querySelectorAll("button")].find((x) => x.textContent === "Save");
    act(() => save!.click());
    const saved = d.pageSetups().find((s: PlotSetup) => s.name === "Clean");
    expect(saved?.penTable).toBe(NO_PEN_TABLE);

    // A2 plots through mono.ctb of its own; applying "Clean" clears it, in ONE undo.
    b.plotStyleTable = "mono.ctb";
    render(b.id);
    act(() => {
      const setupSelect = el.querySelector<HTMLElement>('[aria-label="Page setup"]')!;
      setupSelect.click();
    });
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) =>
      o.textContent?.startsWith("Clean"),
    );
    act(() => {
      option!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    });
    expect(b.pageSetup).toBe("Clean");
    expect(b.plotStyleTable).toBeUndefined();
    expect(sheetPenTable(d, b).table).toBeUndefined();
    historyFor(d).undo();
    expect(b.plotStyleTable).toBe("mono.ctb");
    expect(b.pageSetup).toBeUndefined();
    void a;
  });
});
