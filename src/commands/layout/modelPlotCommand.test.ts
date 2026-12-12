import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Every file PLOT wrote, by path. */
const wrote = new Map<string, Uint8Array>();

vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return {
    ...actual,
    pickSavePdf: vi.fn(async () => "/tmp/chosen.pdf"),
    writeFileBytes: vi.fn(async (path: string, bytes: Uint8Array) => void wrote.set(path, bytes)),
  };
});

import { PDFDocument } from "pdf-lib";
import { plotCommand, preselectPlotPath } from "./plotCommand";
import { plotPreviewCommand } from "./plotPreviewCommand";
import { requestModelWindowPick } from "./modelPlotCommand";
import { bus } from "../../ipc/bus";
import { Drawing } from "../../engine/scene/drawing";
import { PAPER_SIZES } from "../../engine/scene/layout";
import { makeLine } from "../../engine/scene/entity";
import { pt, type Point } from "../../engine/geometry/vec";
import { historyFor } from "../../engine/commands/historyFor";
import { POINTS_PER_INCH } from "../../engine/export/plotSheet";
import { deviceInk, pageStream } from "../../engine/export/pdfDeviceInk";
import {
  drawingPaneRectKey,
  resetCurrentView,
  setCurrentView,
  setCurrentWindow,
  setPaneAspect,
  setPaneRect,
} from "../../engine/render3d/currentView";
import { plotLayoutToPdf } from "../../engine/export/plotPdf";
import { modelPlotSettings } from "../../engine/scene/plotPresets";
import { planModelPlot, splitCells } from "./modelPlotAreas";
import { useSettingsStore } from "../../state/settingsStore";
import { t } from "../../i18n/t";
import { amdrWrite } from "../../ipc/commands";
import { rememberFile, resetWritten, writtenBytes } from "../../ipc/browserFiles";
import { openDrawingAt, type OpenTarget } from "../file/fileCommands";
import { resetDocuments } from "../../state/documents";
import { CommandSession } from "../session";
import { amdrJson, serialize } from "../../io/amdr";
import type { CommandContext } from "../types";

/**
 * PLOT FROM MODEL SPACE — the command's two doors and the window it keeps
 * (decided 2026-10-06).
 */

function building(): Drawing {
  const d = new Drawing("d", "Clinic");
  d.add(makeLine("a", pt(100, 100), pt(300, 100), "0"));
  d.add(makeLine("b", pt(100, 100), pt(100, 250), "0"));
  return d;
}

function ctxFor(d: Drawing, answers: string[], points: Point[] = []) {
  const echoes: { text: string; kind?: string }[] = [];
  const asked: string[] = [];
  return {
    echoes,
    asked,
    ctx: {
      drawing: d,
      history: historyFor(d),
      echo: (text: string, kind?: string) => echoes.push({ text, kind }),
      getString: async ({ prompt }: { prompt: string }) => {
        asked.push(prompt);
        const next = answers.shift();
        return next === undefined ? { kind: "cancelled" as const } : { kind: "string" as const, value: next };
      },
      getPoint: async ({ prompt }: { prompt: string }) => {
        asked.push(prompt);
        const p = points.shift();
        return p ? { kind: "point" as const, point: p } : { kind: "cancelled" as const };
      },
    } as unknown as CommandContext,
  };
}

const offs: (() => void)[] = [];
const heard: { event: string; payload: unknown }[] = [];
function listen(event: "plot:model" | "plot:preview" | "plot:modelWindow") {
  offs.push(bus.on(event, (payload: unknown) => void heard.push({ event, payload })));
}

beforeEach(() => {
  wrote.clear();
  heard.length = 0;
  resetCurrentView();
  useSettingsStore.getState().setUnits({ baseUnit: "inches" });
});
afterEach(() => {
  for (const off of offs.splice(0)) off();
});

describe("⚠⚠ PLOT in MODEL SPACE plots the model — its own surface", () => {
  it("opens the MODEL surface, not the sheet dialog, and asks nothing at the prompt", async () => {
    listen("plot:model");
    listen("plot:preview");
    const d = building();
    d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    const { ctx, asked } = ctxFor(d, []);
    await plotCommand.run!(ctx);
    expect(heard.map((h) => h.event)).toEqual(["plot:model"]);
    expect(asked).toEqual([]);
  });

  it("⚠ ON A SHEET, PLOT still opens the sheet dialog — that surface is unchanged", async () => {
    listen("plot:model");
    listen("plot:preview");
    const d = building();
    const sheet = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    d.setActiveSpace(sheet.id);
    const { ctx } = ctxFor(d, []);
    await plotCommand.run!(ctx);
    expect(heard.map((h) => h.event)).toEqual(["plot:preview"]);
  });

  it("PLOTPREVIEW in model space opens the model surface too", async () => {
    listen("plot:model");
    listen("plot:preview");
    const { ctx } = ctxFor(building(), []);
    await plotPreviewCommand.run!(ctx);
    expect(heard.map((h) => h.event)).toEqual(["plot:model"]);
  });

  it("⚠ EXPORT's chosen path rides to the model surface", async () => {
    listen("plot:model");
    preselectPlotPath("/tmp/export-named.pdf");
    const { ctx } = ctxFor(building(), []);
    await plotCommand.run!(ctx);
    expect(heard[0]!.payload).toEqual({ outPath: "/tmp/export-named.pdf" });
  });
});

describe("the TYPED route — [Window/Last/Extents/Display/View/All4/Pane], paper, scale, ink", () => {
  it("⚠⚠ Window: two corners, kept as the drawing's last window, plotted at the typed scale onto the paper", async () => {
    const d = building();
    preselectPlotPath("/tmp/w.pdf");
    const { ctx, asked, echoes } = ctxFor(d, ["Window", "ANSI-A", "1:48", "Monochrome"], [pt(50, 50), pt(350, 300)]);
    await plotCommand.run!(ctx);
    expect(asked[0]).toContain(t("modelPlot.prompt.area", { current: "Extents" }).split("<")[0]!.trim());
    expect(d.lastPlotWindow).toEqual({ minX: 50, minY: 50, maxX: 350, maxY: 300 });

    const bytes = wrote.get("/tmp/w.pdf");
    expect(bytes, `nothing written: ${JSON.stringify(echoes)}`).toBeDefined();
    const page = (await PDFDocument.load(bytes!)).getPage(0);
    // ANSI-A, turned to the window's landscape shape.
    expect(page.getWidth()).toBeCloseTo(11 * POINTS_PER_INCH, 6);
    expect(page.getHeight()).toBeCloseTo(8.5 * POINTS_PER_INCH, 6);
    // ⚠ At 1:48 the 200-unit line is 200/48 inches long — measured, in black.
    const stream = await pageStream(bytes!);
    expect(stream).toMatch(/\b0 0 0 RG\b/);
    // The window's centre (200, 175) is the paper's (5.5, 4.25); at 1:48 the
    // corner (100, 100) is 100/48 and 75/48 inches from it, and (300, 100)
    // 200/48 inches further along.
    const ink = deviceInk(stream);
    const at = (x: number, y: number) => ({
      x: (5.5 + (x - 200) / 48) * POINTS_PER_INCH,
      y: (4.25 + (y - 175) / 48) * POINTS_PER_INCH,
    });
    for (const [x, y] of [[100, 100], [300, 100], [100, 250]] as const) {
      const p = at(x, y);
      expect(
        ink.some((q) => Math.abs(q.x - p.x) < 1e-3 && Math.abs(q.y - p.y) < 1e-3),
        `model (${x}, ${y}) is not where 1:48 puts it`,
      ).toBe(true);
    }
    // The scale is SAID before the file is written.
    expect(echoes.some((e) => e.text === t("modelPlot.echo.atScale", { scale: "1:48" }))).toBe(true);
  });

  it("⚠ Fit: the scale is computed AND SAID — the reason the refusal existed", async () => {
    const d = building();
    preselectPlotPath("/tmp/f.pdf");
    const { ctx, echoes } = ctxFor(d, ["Extents", "ANSI-A", "Fit", "Color"]);
    await plotCommand.run!(ctx);
    // Extents 200 × 150 into letter's PRINTABLE 10.5 × 8: min(0.0525, 0.0533) = 1:19.0476.
    expect(echoes.map((e) => e.text)).toContain(
      t("modelPlot.echo.fitScale.one", { scales: "1:19.0476" }),
    );
    expect(wrote.has("/tmp/f.pdf")).toBe(true);
  });

  /**
   * ⛔⛔ **THE PM'S DEFECT (driving 229c5cd1, 2026-10-06):** a 400 × 300
   * rectangle on ANSI-A landscape fitted at 1:36.3636 = 400/11 — its left and
   * right edges ON the paper's edge, where no printer prints. Fit fills the
   * PRINTABLE area: the preset's margins, else a quarter inch all round.
   */
  it("⛔⛔ Fit stays inside the PRINTABLE area — measured: the ink's box, in points, at the stated scale", async () => {
    const d = new Drawing("r", "Rect");
    const corners = [pt(0, 0), pt(400, 0), pt(400, 300), pt(0, 300)];
    for (let i = 0; i < 4; i++) d.add(makeLine(`e${i}`, corners[i]!, corners[(i + 1) % 4]!, "0"));
    preselectPlotPath("/tmp/rect.pdf");
    const { ctx, echoes } = ctxFor(d, ["Extents", "ANSI-A", "Fit", "Color"]);
    await plotCommand.run!(ctx);
    // 400 × 300 into 10.5 × 8: min(0.02625, 0.02667) = 0.02625 = 1:38.0952.
    expect(echoes.map((e) => e.text)).toContain(t("modelPlot.echo.fitScale.one", { scales: "1:38.0952" }));
    const ink = deviceInk(await pageStream(wrote.get("/tmp/rect.pdf")!));
    const P = POINTS_PER_INCH;
    const minX = Math.min(...ink.map((p) => p.x));
    const maxX = Math.max(...ink.map((p) => p.x));
    const minY = Math.min(...ink.map((p) => p.y));
    const maxY = Math.max(...ink.map((p) => p.y));
    // Inside the printable rectangle [0.25, 10.75] × [0.25, 8.25] inches…
    expect(minX).toBeGreaterThanOrEqual(0.25 * P - 1e-6);
    expect(maxX).toBeLessThanOrEqual(10.75 * P + 1e-6);
    expect(minY).toBeGreaterThanOrEqual(0.25 * P - 1e-6);
    expect(maxY).toBeLessThanOrEqual(8.25 * P + 1e-6);
    // …and FILLING it across, which is what a fit is: exactly at the border,
    // 400 units at the stated 0.02625 = 10.5 inches.
    expect(minX).toBeCloseTo(0.25 * P, 4);
    expect(maxX - minX).toBeCloseTo(400 * 0.02625 * P, 4);
  });

  it("⚠ a preset's MARGINS are the printable area when it has them — not the quarter inch", async () => {
    const d = new Drawing("r", "Rect");
    d.add(makeLine("a", pt(0, 0), pt(400, 0), "0"));
    d.add(makeLine("b", pt(0, 0), pt(0, 300), "0"));
    const setup = {
      name: "Wide",
      paperIs: "plot" as const,
      paperName: "ANSI-A",
      scaleMode: { kind: "fit" as const },
      areaId: "sheet",
      monochrome: false,
      margins: { top: 1, right: 1, bottom: 1, left: 1 },
    };
    d.savePageSetup(setup);
    d.setDefaultPageSetup("Wide");
    preselectPlotPath("/tmp/wide.pdf");
    const { ctx, echoes } = ctxFor(d, ["Extents", "ANSI-A", "Fit", "Color"]);
    await plotCommand.run!(ctx);
    // 400 × 300 into 9 × 6.5: min(0.0225, 0.02167) = 0.021667 = 1:46.1538.
    expect(echoes.map((e) => e.text)).toContain(t("modelPlot.echo.fitScale.one", { scales: "1:46.1538" }));
  });

  it("Last with no last window is refused by name, and nothing is written", async () => {
    const { ctx, echoes } = ctxFor(building(), ["Last", "ANSI-A", "Fit", "Color"]);
    await plotCommand.run!(ctx);
    expect(echoes.some((e) => e.kind === "error" && e.text === t("modelPlot.refuse.noLastWindow", { window: "Window" }))).toBe(true);
    expect(wrote.size).toBe(0);
  });

  it("⚠ a scale too big for the paper is REFUSED with both sizes, and nothing is written", async () => {
    const { ctx, echoes } = ctxFor(building(), ["Extents", "ANSI-A", "1:1", "Color"]);
    await plotCommand.run!(ctx);
    const refusal = echoes.find((e) => e.kind === "error");
    expect(refusal?.text).toContain("200 × 150");
    expect(wrote.size).toBe(0);
  });

  it("Pane / All4 with no four-panel view is refused, naming what opens it", async () => {
    for (const area of ["Pane", "All4"]) {
      const { ctx, echoes } = ctxFor(building(), [area, "ANSI-A", "Fit", "Color"]);
      await plotCommand.run!(ctx);
      expect(echoes.some((e) => e.text === t("modelPlot.refuse.noFourUp", { vports: "VPORTS 4" }))).toBe(true);
    }
    expect(wrote.size).toBe(0);
  });
});

describe("⚠⚠ All4 tiles by the rectangles the PANES published (decided 2026-10-06)", () => {
  it("an unequal on-screen split reaches the page — measured as the PDF's four clips", async () => {
    const d = building();
    // Third angle: the 2D pane top-left; SE top-right; Front bottom-left; Right bottom-right.
    setCurrentWindow({ centre: { x: 200, y: 175 }, halfHeight: 100, aspect: 2 });
    const cam = (azimuth: number, elevation: number) => ({
      azimuth,
      elevation,
      roll: 0,
      halfHeight: 100,
      target: { x: 200, y: 175, z: 0 },
    });
    setCurrentView(cam(-Math.PI / 4, 0.6), "view3d:topRight", d.id);
    setCurrentView(cam(-Math.PI / 2, 0), "view3d:bottomLeft", d.id);
    setCurrentView(cam(0, 0), "view3d:bottomRight", d.id);
    for (const q of ["view3d:topRight", "view3d:bottomLeft", "view3d:bottomRight"]) setPaneAspect(q, 1);
    // The screen: the left column 900 px of 1200, the top row 300 px of 800.
    setPaneRect(drawingPaneRectKey(d.id), { left: 0, top: 0, width: 900, height: 300 });
    setPaneRect("view3d:topRight", { left: 900, top: 0, width: 300, height: 300 });
    setPaneRect("view3d:bottomLeft", { left: 0, top: 300, width: 900, height: 500 });
    setPaneRect("view3d:bottomRight", { left: 900, top: 300, width: 300, height: 500 });

    const plan = planModelPlot(d, {
      kind: "all4",
      paperName: "ANSI-A",
      orientation: "landscape",
      // A stated scale big enough that each window is cropped to its CELL.
      scale: { kind: "ratio", ratio: 1 },
      settings: modelPlotSettings(d).settings,
    });
    if ("refusal" in plan) throw new Error(plan.refusal);
    const stream = await pageStream((await plotLayoutToPdf(d, plan.sheet)).bytes);
    // The clip rectangles, in order — the walk pushes one per tile.
    const rects: { w: number; h: number }[] = [];
    let pts: { x: number; y: number }[] = [];
    for (const raw of stream.split("\n")) {
      const line = raw.trim();
      const m = /^(-?[\d.]+) (-?[\d.]+) [ml]$/.exec(line);
      if (m) pts.push({ x: Number(m[1]), y: Number(m[2]) });
      else if (line === "W" || line.startsWith("W ")) {
        const xs = pts.map((p) => p.x);
        const ys = pts.map((p) => p.y);
        rects.push({ w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
        pts = [];
      } else if (/^(S|f|B|n)$/.test(line)) pts = [];
    }
    expect(rects).toHaveLength(4);
    // The PRINTABLE area: letter less a quarter inch all round, 10.5 × 8.
    const g = 0.02 * 8 * POINTS_PER_INCH;
    const W = 10.5 * POINTS_PER_INCH;
    const H = 8 * POINTS_PER_INCH;
    // Top-left: 75 % across, 37.5 % down.
    expect(rects[0]!.w).toBeCloseTo(0.75 * W - g / 2, 3);
    expect(rects[0]!.h).toBeCloseTo(0.375 * H - g / 2, 3);
    // Bottom-right: 25 % across, 62.5 % down.
    expect(rects[3]!.w).toBeCloseTo(0.25 * W - g / 2, 3);
    expect(rects[3]!.h).toBeCloseTo(0.625 * H - g / 2, 3);
  });

  it("splitCells: each rectangle's share of the union, y measured DOWN as the screen does", () => {
    expect(
      splitCells([
        { left: 100, top: 50, width: 300, height: 100 },
        { left: 400, top: 50, width: 100, height: 300 },
      ]),
    ).toEqual([
      { x0: 0, y0: 0, x1: 0.75, y1: 1 / 3 },
      { x0: 0.75, y0: 0, x1: 1, y1: 1 },
    ]);
    expect(splitCells([{ left: 0, top: 0, width: 1, height: 1 }, null])).toBeNull();
  });
});

describe("⚠⚠ the dialog's 'Pick window' — one run of PLOT takes two corners and stops", () => {
  it("keeps the window and says so on plot:modelWindow; writes nothing and asks nothing else", async () => {
    listen("plot:modelWindow");
    listen("plot:model");
    const d = building();
    requestModelWindowPick();
    const { ctx, asked } = ctxFor(d, [], [pt(0, 0), pt(40, 30)]);
    await plotCommand.run!(ctx);
    expect(d.lastPlotWindow).toEqual({ minX: 0, minY: 0, maxX: 40, maxY: 30 });
    expect(heard).toEqual([{ event: "plot:modelWindow", payload: { picked: true } }]);
    expect(asked).toHaveLength(2);
    expect(wrote.size).toBe(0);
  });

  it("⚠ a cancelled pick says picked: false and keeps the OLD window", async () => {
    listen("plot:modelWindow");
    const d = building();
    d.lastPlotWindow = { minX: 1, minY: 2, maxX: 3, maxY: 4 };
    requestModelWindowPick();
    const { ctx } = ctxFor(d, [], [pt(0, 0)]);
    await plotCommand.run!(ctx);
    expect(heard).toEqual([{ event: "plot:modelWindow", payload: { picked: false } }]);
    expect(d.lastPlotWindow).toEqual({ minX: 1, minY: 2, maxX: 3, maxY: 4 });
  });

  it("⚠ the request is CONSUMED — the next PLOT plots", async () => {
    listen("plot:model");
    requestModelWindowPick();
    const d = building();
    await plotCommand.run!(ctxFor(d, [], [pt(0, 0), pt(1, 1)]).ctx);
    heard.length = 0;
    await plotCommand.run!(ctxFor(d, []).ctx);
    expect(heard.map((h) => h.event)).toEqual(["plot:model"]);
  });
});

describe("⚠⚠ 'Last window' is saved IN THE DRAWING (by ruling) — a setting, not an edit", () => {
  it("it is NOT undoable — U undoes the drafter's last edit, not the plot window", async () => {
    const d = building();
    const { ctx } = ctxFor(d, ["Window"], [pt(0, 0), pt(10, 10)]);
    await plotCommand.run!(ctx);
    expect(d.lastPlotWindow).not.toBeNull();
    historyFor(d).undo();
    expect(d.lastPlotWindow).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 10 });
  });

  it("⚠ but it DOES mark the drawing modified, so closing asks to save it", () => {
    const d = building();
    d.markSaved();
    expect(d.modified).toBe(false);
    d.lastPlotWindow = { minX: 0, minY: 0, maxX: 5, maxY: 5 };
    expect(d.modified).toBe(true);
  });

  it("⛔⛔ survives SAVE and OPEN through the real doors, and Last plots it", async () => {
    const source = building();
    source.lastPlotWindow = { minX: 90, minY: 95, maxX: 310, maxY: 260 };
    resetDocuments();
    resetWritten();
    await amdrWrite("clinic.amdr", amdrJson(serialize(source)));
    const bytes = writtenBytes("clinic.amdr")!;
    const store = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
      key: (i: number) => [...store.keys()][i] ?? null,
      get length() {
        return store.size;
      },
    };
    const path = rememberFile({ name: "clinic.amdr", arrayBuffer: async () => bytes.slice().buffer });
    const opened = new Drawing("opened", "OPENED");
    const session = new CommandSession(opened, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
    const target = {
      drawing: opened,
      versions: session.versions,
      history: historyFor(opened),
      echo: () => {},
    } as unknown as OpenTarget;
    expect(await openDrawingAt(target, path)).toBe(true);
    expect(opened.lastPlotWindow, "SAVE or OPEN dropped the last window").toEqual(source.lastPlotWindow);

    // And Last plots exactly that window: fitted onto letter, centred.
    preselectPlotPath("/tmp/last.pdf");
    const { ctx, echoes } = ctxFor(opened, ["Last", "ANSI-A", "Fit", "Color"]);
    await plotCommand.run!(ctx);
    // 220 × 165 into letter's printable 10.5 × 8 → min(0.04773, 0.04848) = 1:20.9524.
    expect(echoes.map((e) => e.text)).toContain(t("modelPlot.echo.fitScale.one", { scales: "1:20.9524" }));
    expect(wrote.has("/tmp/last.pdf")).toBe(true);
  });
});
