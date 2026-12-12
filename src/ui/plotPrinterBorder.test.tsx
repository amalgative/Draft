// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** What the mocked queue answers for its printable area; `null` is "could not say". */
let areas: readonly MediaArea[] | null = null;

vi.mock("../ipc/print", async () => {
  const actual = await vi.importActual<typeof import("../ipc/print")>("../ipc/print");
  return {
    ...actual,
    listPrinters: vi.fn(async () => ({
      ok: true as const,
      printers: [{ id: "HL", name: "HL", is_default: true, media: [] }],
    })),
    listInputSlots: vi.fn(async () => []),
    defaultInputSlot: vi.fn(async () => null),
    printerImageableAreas: vi.fn(async () => areas),
  };
});

/**
 * Every `fingerprint` the picture was handed — a new one is what makes it
 * recompose. ⚠ The live preview's (`PlotPaperView`, 2026-10-07); it was the
 * portable surface's hand-written `renderKey` until then.
 */
const renderKeys: (string | null)[] = [];
vi.mock("./PlotPaperView", () => ({
  PlotPaperView: (props: { fingerprint: string | null }) => {
    renderKeys.push(props.fingerprint);
    return null;
  },
}));

/** What each button handed its writer — the WIRING, not the arithmetic. */
const pdfCalls: { target: unknown; options: Record<string, unknown> }[] = [];
const printCalls: { target: unknown; options: Record<string, unknown> }[] = [];
vi.mock("../commands/layout/writePlot", async () => {
  const actual = await vi.importActual<typeof import("../commands/layout/writePlot")>("../commands/layout/writePlot");
  return {
    ...actual,
    writePlot: vi.fn(async (_d: unknown, target: unknown, options: Record<string, unknown>) => {
      pdfCalls.push({ target, options });
      return { ok: false, message: "" };
    }),
  };
});
vi.mock("../commands/layout/printPlot", async () => {
  const actual = await vi.importActual<typeof import("../commands/layout/printPlot")>("../commands/layout/printPlot");
  return {
    ...actual,
    printPlot: vi.fn(async (_d: unknown, target: unknown, _p: string, options: Record<string, unknown>) => {
      printCalls.push({ target, options });
      return { ok: false, message: "" };
    }),
  };
});

import { act, Profiler } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ModelPlotDialog } from "./ModelPlotDialog";
import { PlotPreview, plotTextNow } from "./PlotPreview";
import { StatusBar } from "./StatusBar";
import { describeOutputScale, type PlotSetup } from "./common/plotDialogModel";
import { PAPER_SIZES } from "../engine/scene/layout";
import { Drawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { useSettingsStore } from "../state/settingsStore";
import { pt } from "../engine/geometry/vec";
import { t } from "../i18n/t";
import { bus } from "../ipc/bus";
import type { MediaArea } from "../engine/scene/printerBorder";
import {
  DRAWING_PANE,
  open2dPane,
  resetCurrentView,
  setActivePane,
  setCurrentView,
} from "../engine/render3d/currentView";
import { initPaneStyle, paneStyle, resetPaneStyles } from "../engine/render3d/paneStyle";
import { visualStyleLabel } from "../engine/render3d/visualStyle";

/**
 * The PLOT dialogs SAY whose border a fit keeps (decided 2026-10-06) — rendered,
 * with the printer bridge mocked to answer as a real queue does (the HL-L2300D
 * on the machine this was written on: 8 pt at the sides and foot, 16 at the
 * head) or not at all.
 */
const HL: readonly MediaArea[] = [
  { name: "Letter", width: 612, height: 792, left: 8, bottom: 8, right: 8, top: 16 },
];

let root: Root | null = null;
let host: HTMLDivElement | null = null;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
};

/** Press the footer button that reads `label`, and let its handler finish. */
async function press(label: string): Promise<void> {
  const b = [...host!.querySelectorAll<HTMLButtonElement>("footer button")].find((x) => x.textContent === label);
  expect(b, `no button reads ${label}`).toBeTruthy();
  await act(async () => b!.click());
  await settle();
}

/** The width of a model sheet's one viewport — the plotted region on paper. */
const tileWidth = (sheet: unknown): number =>
  ([...(sheet as { space: { all(): Iterable<{ width: number }> } }).space.all()][0]!).width;

beforeEach(() => {
  pdfCalls.length = 0;
  printCalls.length = 0;
  areas = null;
  resetCurrentView();
  resetPaneStyles();
  useSettingsStore.getState().setUnits({ baseUnit: "inches" });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

/** Let the printer list, then the queue's areas, arrive. */
async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

const notes = (): string[] =>
  [...host!.querySelectorAll('[data-testid="plot-border-note"]')].map((n) => n.textContent ?? "");

function model(): Drawing {
  const d = new Drawing("d", "Test");
  d.add(makeLine("l", pt(0, 0), pt(200, 100), "0"));
  act(() => root!.render(<ModelPlotDialog open drawing={d} onPickWindow={async () => {}} onClose={() => {}} />));
  return d;
}

describe("⛔ the MODEL dialog says whose border its fit keeps", () => {
  it("⛔ a printer that cannot say: 'Printer margins unknown for HL, using 0.25 inches.'", async () => {
    areas = null;
    model();
    await settle();
    expect(notes()).toEqual(["Printer margins unknown for HL, using 0.25 inches."]);
  });

  it("a printer that answered: its own border, and what the PDF keeps instead", async () => {
    areas = HL;
    model();
    await settle();
    const said = notes();
    expect(said[0]).toBe(t("plot.border.printer", { printer: "HL", x: 0.22, y: 0.11, unit: "inches" }));
    // Extents 200 × 100 into letter less 16 pt a side: (11 − 32/72) / 200; the PDF's (11 − 0.5) / 200.
    expect(said[1]).toBe(t("plot.border.pdfKeeps", { border: 0.25, unit: "inches", scale: "1:19.0476" }));
    // ⚠ And the scale the header states is the PRINTER's.
    expect(host!.textContent).toContain(t("modelPlot.scale.stated", { scale: "1:18.9474" }));
  });

  it("⚠ the PICTURE redraws when the queue's answer arrives — its key carries the border", async () => {
    areas = HL;
    renderKeys.length = 0;
    model();
    const first = renderKeys[0]!;
    await settle();
    expect(renderKeys[renderKeys.length - 1]).not.toBe(first);
  });

  it("⚠⚠ WIRING: Print sends the printer's plan, PDF… writes the stand-in's", async () => {
    areas = HL;
    model();
    await settle();
    await press(t("plot.btn.print"));
    await press(t("plot.btn.pdf"));
    // The region is 200 wide and the width governs: the room across the paper.
    expect(tileWidth(printCalls[0]!.target)).toBeCloseTo(11 - 32 / 72, 9);
    expect(tileWidth(pdfCalls[0]!.target)).toBeCloseTo(10.5, 9);
  });
});

function sheetOntoLetter(): void {
  const FIT: PlotSetup = {
    name: "Fit",
    paperIs: "plot",
    paperName: "ANSI-A",
    scaleMode: { kind: "fit" },
    areaId: "sheet",
    monochrome: false,
  };
  const d = new Drawing("s", "Sheets");
  const sheet = d.addLayout("A1", PAPER_SIZES["ARCH-D"].size, "layout:a1");
  d.setActiveSpace(sheet.id);
  d.add(makeLine("e", pt(0, 0), pt(36, 24), "0"));
  d.savePageSetup(FIT);
  sheet.pageSetup = "Fit";
  let renders = 0;
  act(() =>
    root!.render(
      <Profiler id="p" onRender={() => void renders++}>
        <PlotPreview open drawing={d} layoutId={sheet.id} onClose={() => {}} />
      </Profiler>,
    ),
  );
  expect(renders).toBeLessThan(100);
}

describe("⛔ the SHEET dialog says whose border its fit keeps", () => {
  const at = (factor: number) => describeOutputScale({ factor, fits: true, exact: false }, plotTextNow());

  it("⛔ unknown is SAID, and the fit is the quarter inch's", async () => {
    areas = null;
    sheetOntoLetter();
    await settle();
    expect(notes()).toEqual(["Printer margins unknown for HL, using 0.25 inches."]);
    expect(host!.textContent!.includes(at(10.5 / 36))).toBe(true);
  });

  it("a queue that answered: the header states ITS fit, the note says what a PDF gets", async () => {
    areas = HL;
    sheetOntoLetter();
    await settle();
    const printed = (11 - 32 / 72) / 36;
    expect(host!.textContent!.includes(at(printed)), `not stated: ${at(printed)}`).toBe(true);
    expect(notes()).toEqual([
      t("plot.border.printer", { printer: "HL", x: 0.22, y: 0.11, unit: "inches" }),
      t("plot.border.pdfKeeps", { border: 0.25, unit: "inches", scale: at(10.5 / 36) }),
    ]);
  });

  it("⚠⚠ WIRING: Print sends the printer's factor, PDF… writes the stand-in's", async () => {
    areas = HL;
    sheetOntoLetter();
    await settle();
    await press(t("plot.btn.print"));
    await press(t("plot.btn.pdf"));
    expect(printCalls[0]!.options.outputScale as number).toBeCloseTo((11 - 32 / 72) / 36, 12);
    expect(pdfCalls[0]!.options.outputScale as number).toBeCloseTo(10.5 / 36, 12);
  });
});

describe("⛔ the status-bar style chip refuses as VS does while the 2D pane has the border", () => {
  const REFUSAL = t("visualStyle.refuse.drawingPane");
  it("says the hint on the log and opens no menu; a 3D pane clicked, it works again", async () => {
    const d = new Drawing("d", "D");
    const close2d = open2dPane(d.id);
    const heard: string[] = [];
    const off = bus.on("cli:output", ({ text }) => void heard.push(text));
    try {
      setCurrentView({ azimuth: 0, elevation: 0.5, roll: 0, halfHeight: 50, target: { x: 0, y: 0, z: 0 } }, "view3d:topRight", d.id);
      initPaneStyle("view3d:topRight", "shaded");
      setActivePane(DRAWING_PANE, d.id);
      act(() => root!.render(<StatusBar drawing={d} />));
      const chip = host!.querySelector<HTMLButtonElement>(`button[aria-label="${t("status.vs.hint")}"]`)!;
      expect(chip, "no style chip").toBeTruthy();
      expect(chip.title).toBe(REFUSAL);
      act(() => chip.click());
      expect(heard).toEqual([REFUSAL]);
      // ⚠ The menu's rows: none — the control below shows this label is what an open menu holds.
      expect(document.body.textContent).not.toContain(visualStyleLabel("xray"));
      expect(paneStyle("view3d:topRight")).toBe("shaded");

      // The control: the drafter clicks the 3D pane.
      act(() => {
        setActivePane("view3d:topRight", d.id);
        bus.emit("vports:active", "view3d:topRight");
      });
      const again = host!.querySelector<HTMLButtonElement>(`button[aria-label="${t("status.vs.hint")}"]`)!;
      expect(again.title).not.toBe(REFUSAL);
      act(() => again.click());
      expect(heard).toEqual([REFUSAL]);
      expect(document.body.textContent).toContain(visualStyleLabel("xray"));
    } finally {
      off();
      close2d();
    }
  });
});
