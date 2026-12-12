// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ⚠⚠ **THE PICTURE IS THE PRINT — wired, in both plot dialogs** (added
 * 2026-10-07).
 *
 * `livePlotExact.test.ts` holds that the picture of a JOB is the file of that
 * job. This holds the other half, which is where the old preview went wrong:
 * that the dialog hands the picture the SAME job it hands Print, and that the
 * picture is told whenever anything it reads changes — the pen table above all,
 * which the old hand-written key forgot.
 */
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
    printerImageableAreas: vi.fn(async () => null),
  };
});

/** What the picture was handed: its fingerprint, and how it composes. */
const views: { fingerprint: string | null; compose: (s: AbortSignal) => Promise<unknown> }[] = [];
vi.mock("./PlotPaperView", () => ({
  PlotPaperView: (props: { fingerprint: string | null; compose: (s: AbortSignal) => Promise<unknown> }) => {
    views.push({ fingerprint: props.fingerprint, compose: props.compose });
    return null;
  },
}));

/** The job the picture composed. */
const pictured: Record<string, unknown>[] = [];
vi.mock("./livePlotPicture", async () => {
  const actual = await vi.importActual<typeof import("./livePlotPicture")>("./livePlotPicture");
  return {
    ...actual,
    pdfPicture: vi.fn(async (_d: unknown, _l: unknown, job: Record<string, unknown>) => {
      pictured.push(job);
      return { kind: "empty", reason: "" };
    }),
  };
});

const printed: Record<string, unknown>[] = [];
const written: Record<string, unknown>[] = [];
vi.mock("../commands/layout/printPlot", async () => {
  const actual = await vi.importActual<typeof import("../commands/layout/printPlot")>("../commands/layout/printPlot");
  return {
    ...actual,
    printPlot: vi.fn(async (_d: unknown, _l: unknown, _p: string, options: Record<string, unknown>) => {
      printed.push(options);
      return { ok: false, message: "" };
    }),
  };
});
vi.mock("../commands/layout/writePlot", async () => {
  const actual = await vi.importActual<typeof import("../commands/layout/writePlot")>("../commands/layout/writePlot");
  return {
    ...actual,
    writePlot: vi.fn(async (_d: unknown, _l: unknown, options: Record<string, unknown>) => {
      written.push(options);
      return { ok: false, message: "" };
    }),
  };
});

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PlotPreview } from "./PlotPreview";
import { ModelPlotDialog } from "./ModelPlotDialog";
import { Drawing } from "../engine/scene/drawing";
import { PAPER_SIZES } from "../engine/scene/layout";
import { makeLine } from "../engine/scene/entity";
import { monochromeColorTable } from "../engine/scene/plotStyle";
import { useSettingsStore } from "../state/settingsStore";
import { pt } from "../engine/geometry/vec";
import { t } from "../i18n/t";

let root: Root | null = null;
let host: HTMLDivElement | null = null;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
};

beforeEach(() => {
  views.length = 0;
  pictured.length = 0;
  printed.length = 0;
  written.length = 0;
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

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}
const last = () => views[views.length - 1]!;

async function press(label: string): Promise<void> {
  const b = [...host!.querySelectorAll<HTMLButtonElement>("footer button")].find((x) => x.textContent === label);
  expect(b, `no button reads ${label}`).toBeTruthy();
  await act(async () => b!.click());
  await settle();
}

function sheetDialog() {
  const d = new Drawing("d", "Wired");
  const a = d.addLayout("A1", PAPER_SIZES["ARCH-D"].size, "layout:a1");
  d.setActiveSpace(a.id);
  d.add(makeLine("l", pt(1, 1), pt(10, 1), "0"));
  d.addPlotStyleTable(monochromeColorTable("mono.ctb"));
  act(() => root!.render(<PlotPreview open drawing={d} layoutId={a.id} onClose={() => {}} />));
  return { d, a };
}

/** The job, without what only says where the bytes go. */
const jobOf = (o: Record<string, unknown>) => {
  const { copies: _c, tray: _t, areas: _a, sheets: _s, outPath: _o, ...job } = o;
  return job;
};

describe("⚠⚠ the SHEET dialog's picture", () => {
  it("⚠⚠ composes the job PRINT sends — the same object, field for field", async () => {
    sheetDialog();
    await settle();
    await act(async () => void (await last().compose(new AbortController().signal)));
    await press(t("plot.btn.print"));
    await press(t("plot.btn.pdf"));
    expect(pictured).toHaveLength(1);
    expect(printed).toHaveLength(1);
    expect(written).toHaveLength(1);
    expect(jobOf(printed[0]!)).toEqual(pictured[0]);
    // ⚠ No printer border differs here, so the PDF's job is the same too.
    expect(jobOf(written[0]!)).toEqual(pictured[0]);
  });

  it("⚠⚠ choosing a PEN TABLE moves the picture — the gap the old key had", async () => {
    const { a } = sheetDialog();
    await settle();
    const before = last().fingerprint;
    const select = host!.querySelector<HTMLElement>('[aria-label="Plot style table"]')!;
    act(() => select.click());
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent === "mono.ctb");
    expect(option, "no mono.ctb option").toBeDefined();
    act(() => {
      option!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    });
    expect(a.plotStyleTable).toBe("mono.ctb");
    expect(last().fingerprint).not.toBe(before);
  });

  it("⚠⚠ a pen table EDITED under the open dialog moves it — the dialog is subscribed", async () => {
    const { d, a } = sheetDialog();
    a.plotStyleTable = "mono.ctb";
    await settle();
    const before = last().fingerprint;
    const renders = views.length;
    const red = monochromeColorTable("mono.ctb");
    red.pens[0] = { aci: 1, color: "#ff0000" };
    act(() => d.addPlotStyleTable(red));
    expect(views.length, "the dialog did not re-render on the edit").toBeGreaterThan(renders);
    expect(last().fingerprint).not.toBe(before);
  });

  it("a SELECTION change does not re-render the picture's answers", async () => {
    const { d } = sheetDialog();
    await settle();
    const before = last().fingerprint;
    act(() => d.setSelection(["l"]));
    expect(last().fingerprint).toBe(before);
  });

  it("every ink moves it", async () => {
    sheetDialog();
    await settle();
    const seen = new Set<string | null>([last().fingerprint]);
    for (const ink of [t("plot.ink.gray"), t("plot.ink.mono")]) {
      act(() => host!.querySelector<HTMLElement>(`[aria-label="${t("plot.ink")}"]`)!.click());
      const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent === ink);
      expect(option, `no ${ink} option`).toBeDefined();
      act(() => {
        option!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      });
      seen.add(last().fingerprint);
    }
    expect(seen.size).toBe(3);
  });
});

describe("⚠⚠ the MODEL dialog's picture", () => {
  it("composes the job Print sends, on the sheet Print plots", async () => {
    const d = new Drawing("m", "Model");
    d.add(makeLine("e", pt(0, 0), pt(200, 100), "0"));
    act(() => root!.render(<ModelPlotDialog open drawing={d} onPickWindow={async () => {}} onClose={() => {}} />));
    await settle();
    await act(async () => void (await last().compose(new AbortController().signal)));
    await press(t("plot.btn.print"));
    expect(pictured).toHaveLength(1);
    expect(jobOf(printed[0]!)).toEqual(pictured[0]);
    expect(last().fingerprint).not.toBeNull();
  });
});
