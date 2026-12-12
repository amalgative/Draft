// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, Profiler } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ModelPlotDialog } from "./ModelPlotDialog";
import { PlotPreview, plotTextNow } from "./PlotPreview";
import { describeOutputScale } from "./common/plotDialogModel";
import { PAPER_SIZES } from "../engine/scene/layout";
import { Drawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { historyFor } from "../engine/commands/historyFor";
import { useSettingsStore } from "../state/settingsStore";
import { pt } from "../engine/geometry/vec";
import { t } from "../i18n/t";
import type { PlotSetup } from "./common/plotDialogModel";

/**
 * The plot dialog's MODEL surface (added 2026-10-06), rendered.
 *
 * ⚠ What only a render can show: which areas it OFFERS, that it has no sheet,
 * that a preset applied here EDITS NOTHING, and that the window pick hides the
 * dialog and brings it back.
 */
let root: Root | null = null;
let host: HTMLDivElement | null = null;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
};

const CHECK: PlotSetup = {
  name: "Check",
  paperIs: "plot",
  paperName: "ARCH-B",
  scaleMode: { kind: "fit" },
  areaId: "sheet",
  ink: "mono",
  monochrome: true,
};

function open(build: (d: Drawing) => void = () => {}, onPickWindow: () => Promise<void> = async () => {}) {
  useSettingsStore.getState().setUnits({ baseUnit: "inches" });
  const d = new Drawing("d", "Test");
  d.add(makeLine("l", pt(0, 0), pt(200, 100), "0"));
  build(d);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root!.render(<ModelPlotDialog open drawing={d} onPickWindow={onPickWindow} onClose={() => {}} />),
  );
  return { d, el: host };
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

/**
 * Render into `root` under a Profiler that THROWS past a ceiling, and fail if
 * it was reached. ⚠ EVERY sheet-dialog render here goes through this: the
 * dialog once re-rendered without end, and an unbounded render of it does not
 * fail — it hangs the whole file (a mutant restoring the loop timed out at
 * 600 s while the one bounded test passed).
 */
function renderBounded(el: React.ReactElement): number {
  let renders = 0;
  let looped = false;
  try {
    act(() =>
      root!.render(
        <Profiler
          id="plot"
          onRender={() => {
            if (++renders > 100) {
              looped = true;
              throw new Error("render loop");
            }
          }}
        >
          {el}
        </Profiler>,
      ),
    );
  } catch (e) {
    if (!looped) throw e;
  }
  expect(looped, `still rendering after ${renders} renders`).toBe(false);
  return renders;
}

/** The labels a custom Select offers. */
function options(el: HTMLElement, aria: string): string[] {
  const sel = el.querySelector<HTMLElement>(`[aria-label="${aria}"]`)!;
  expect(sel, `no control labelled ${aria}`).toBeTruthy();
  act(() => sel.click());
  const labels = [...document.querySelectorAll<HTMLElement>('[role="option"]')].map((o) => o.textContent ?? "");
  act(() => sel.click());
  return labels;
}

function choose(el: HTMLElement, aria: string, label: string): void {
  act(() => el.querySelector<HTMLElement>(`[aria-label="${aria}"]`)!.click());
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent === label);
  expect(option, `no option reads ${label}`).toBeDefined();
  act(() => {
    option!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  });
}

describe("the MODEL surface", () => {
  it("is titled for the model, states the scale, and offers model areas — no sheet picker", () => {
    const { el } = open();
    expect(el.textContent).toContain(t("modelPlot.title"));
    // Extents 200 × 100 into letter's PRINTABLE 10.5 × 8, fitted: 10.5 / 200 = 0.0525 → 1:19.0476.
    expect(el.textContent).toContain(t("modelPlot.scale.stated", { scale: "1:19.0476" }));
    expect(el.querySelector(`[aria-label="${t("plot.sheetToPreview")}"]`)).toBeNull();
    expect(options(el, t("plot.whatToPlot"))).toEqual([
      t("modelPlot.area.extents"),
      t("modelPlot.area.display"),
      t("modelPlot.area.view"),
    ]);
  });

  it("⚠ offers LAST WINDOW, and opens on it, once the drawing holds one", () => {
    const { el } = open((d) => {
      d.lastPlotWindow = { minX: 0, minY: 0, maxX: 50, maxY: 50 };
    });
    expect(options(el, t("plot.whatToPlot"))[0]).toBe(t("modelPlot.area.last"));
    // 50 × 50 into letter's printable 10.5 × 8 (a square turns it landscape): 8 / 50 = 0.16.
    expect(el.textContent).toContain(t("modelPlot.scale.stated", { scale: "1:6.25" }));
  });

  it("⚠⚠ applying a preset fills in the dialog and EDITS NOTHING", () => {
    const { d, el } = open((dd) => dd.savePageSetup(CHECK));
    const before = JSON.stringify(d.pageSetups());
    const history = historyFor(d);
    const undoable = history.canUndo();
    choose(el, t("plot.pageSetup"), "Check");
    // The preset's paper is now the plot's.
    expect(el.textContent).toContain("(ARCH-B)");
    expect(JSON.stringify(d.pageSetups())).toBe(before);
    expect(history.canUndo()).toBe(undoable);
    expect(d.layouts().every((l) => l.pageSetup === undefined)).toBe(true);
  });

  it("⚠ opens on the drawing's DEFAULT preset — the same presets, not a second system", () => {
    const { el } = open((dd) => {
      dd.savePageSetup(CHECK);
      dd.setDefaultPageSetup("Check");
    });
    expect(el.textContent).toContain("(ARCH-B)");
  });

  it("⚠⚠ a preset is DESCRIBED as model space means it — and a SHEET still says the sheet's version", () => {
    const ISSUE: PlotSetup = { ...CHECK, name: "Issue", paperIs: "sheet", paperName: "ARCH-D" };
    // Model space: the check-plot preset is "onto ARCH-B, at the scale chosen
    // here" — not "fit to paper — NOT to scale", which is a SHEET's output scale.
    const model = open((d) => {
      d.savePageSetup(CHECK);
      d.savePageSetup(ISSUE);
    });
    choose(model.el, t("plot.pageSetup"), "Check");
    expect(model.el.textContent).toContain(t("modelPlot.setupOnto.mono", { paper: "ARCH-B" }));
    expect(model.el.textContent).not.toContain(t("plotModel.setupScaleFit"));
    // …and the "sheet IS this paper" preset re-sizes nothing here.
    choose(model.el, t("plot.pageSetup"), "Issue");
    expect(model.el.textContent).toContain(t("modelPlot.setupOnto.mono", { paper: "ARCH-D" }));
    expect(model.el.textContent).not.toContain(
      t("plotModel.setupMakesSheet.mono", { sheetLabel: t("plot.theSheet"), paperName: "ARCH-D" }),
    );
    act(() => root?.unmount());
    host?.remove();

    // The SHEET dialog, same presets: its own wording, unchanged.
    const d = new Drawing("s", "Sheets");
    const sheet = d.addLayout("A1", PAPER_SIZES["ARCH-D"].size, "layout:a1");
    d.setActiveSpace(sheet.id);
    d.savePageSetup(ISSUE);
    sheet.pageSetup = "Issue";
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    renderBounded(<PlotPreview open drawing={d} layoutId={sheet.id} onClose={() => {}} />);
    expect(host.textContent).toContain(
      t("plotModel.setupMakesSheet.mono", { sheetLabel: t("plot.theSheet"), paperName: "ARCH-D" }),
    );
    expect(host.textContent).not.toContain(t("modelPlot.setupOnto.mono", { paper: "ARCH-D" }));
  });

  it("⛔⛔ the SHEET dialog's Fit states the factor into the PRINTABLE area, not the paper's edge", () => {
    const FIT_A: PlotSetup = { ...CHECK, name: "FitA", paperName: "ARCH-A", ink: "color", monochrome: false };
    const d = new Drawing("s", "Sheets");
    const sheet = d.addLayout("A1", PAPER_SIZES["ARCH-D"].size, "layout:a1");
    d.setActiveSpace(sheet.id);
    d.add(makeLine("e", pt(0, 0), pt(36, 24), "0"));
    d.savePageSetup(FIT_A);
    sheet.pageSetup = "FitA";
    useSettingsStore.getState().setUnits({ baseUnit: "inches" });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    renderBounded(<PlotPreview open drawing={d} layoutId={sheet.id} onClose={() => {}} />);
    const text = plotTextNow();
    const at = (factor: number) =>
      describeOutputScale({ factor, fits: true, exact: false }, text);
    // ARCH-D onto ARCH-A less a quarter inch all round: min(11.5/36, 8.5/24).
    // ⚠ Booleans, not `toContain`: a failing `toContain` diffs the dialog's
    // whole text, which ran past 600 s here and read as a hang.
    const shown = host.textContent ?? "";
    expect(shown.includes(at(11.5 / 36)), `the printable fit is not stated: ${at(11.5 / 36)}`).toBe(true);
    expect(shown.includes(at(12 / 36)), "the edge-to-edge fit is still stated").toBe(false);
  });

  it("⛔⛔ the SHEET dialog SETTLES under a plot-onto-another-paper preset — it re-rendered without end", () => {
    // ⚠ Pre-existing on main (8634fb27): a fresh `paper` object every render
    // re-ran `fit` every render. Counted with a Profiler that THROWS past a
    // ceiling, so a regression fails here in milliseconds instead of hanging
    // the suite — which is how it was found.
    const d = new Drawing("s", "Sheets");
    const sheet = d.addLayout("A1", PAPER_SIZES["ARCH-D"].size, "layout:a1");
    d.setActiveSpace(sheet.id);
    d.savePageSetup({ ...CHECK, name: "OntoA", paperName: "ARCH-A", scaleMode: { kind: "actual" } });
    sheet.pageSetup = "OntoA";
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    const renders = renderBounded(<PlotPreview open drawing={d} layoutId={sheet.id} onClose={() => {}} />);
    expect(renders).toBeLessThan(30);
  });

  it("⚠⚠ Pick window HIDES the dialog while the corners are taken, and brings it back", async () => {
    let release: () => void = () => {};
    const picking = new Promise<void>((r) => (release = r));
    let asked = 0;
    const { el } = open(undefined, () => {
      asked++;
      return picking;
    });
    const button = [...el.querySelectorAll("button")].find((b) => b.textContent === t("modelPlot.btn.pick"))!;
    expect(button).toBeDefined();
    act(() => button.click());
    expect(asked).toBe(1);
    expect(el.textContent, "the dialog stayed over the drawing").toBe("");
    await act(async () => {
      release();
      await picking;
    });
    expect(el.textContent).toContain(t("modelPlot.title"));
  });
});
