import { beforeEach, describe, expect, it } from "vitest";
import { planSet } from "./plotSet";
import { planModelPlot } from "./modelPlotAreas";
import { borderNote } from "./borderNote";
import { plotLayoutToPdf, plotLayoutsToPdf } from "../../engine/export/plotPdf";
import { deviceInk, pageStream } from "../../engine/export/pdfDeviceInk";
import { POINTS_PER_INCH } from "../../engine/export/plotSheet";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { PAPER_SIZES } from "../../engine/scene/layout";
import { modelPlotSettings } from "../../engine/scene/plotPresets";
import {
  fitBorder,
  mediaBorderPoints,
  type MediaArea,
  type PlotOutput,
} from "../../engine/scene/printerBorder";
import {
  drawingPaneRectKey,
  resetCurrentView,
  setCurrentView,
  setCurrentWindow,
  setPaneAspect,
  setPaneRect,
} from "../../engine/render3d/currentView";
import { useSettingsStore } from "../../state/settingsStore";
import { t } from "../../i18n/t";
import { pt } from "../../engine/geometry/vec";
import type { PlotSetup } from "../../ui/common/plotDialogModel";

/**
 * ⛔⛔ **Fit fills the PRINTER's own printable area** (decided 2026-10-06: ask
 * each printer for its real printable area), replacing the quarter-inch
 * stand-in WHEN a printer is the output. A PDF keeps the stand-in; a printer
 * that cannot say keeps it too, and that is SAID.
 *
 * ⚠ The queue below is the REAL one on the machine this was written on —
 * `HL-L2300D-series`, its Letter and A4 lines as `printer_imageable_areas`
 * returned them from the live scheduler: 8 pt at the sides and foot, 16 pt at
 * the head. Asymmetric on purpose, so a border that used the wrong side of a
 * pair, or failed to turn with a landscape page, comes out a different number.
 */
const HL: readonly MediaArea[] = [
  { name: "A4", width: 595, height: 842, left: 8, bottom: 8, right: 8, top: 16 },
  { name: "Letter", width: 612, height: 792, left: 8, bottom: 8, right: 8, top: 16 },
];
const P = POINTS_PER_INCH;
const printer = (areas: readonly MediaArea[] | null): PlotOutput => ({ kind: "printer", printer: "HL", areas });

beforeEach(() => {
  resetCurrentView();
  useSettingsStore.getState().setUnits({ baseUnit: "inches" });
});

describe("matching a queue's paper — by SIZE, either way up", () => {
  it("a landscape Letter page takes the portrait PPD entry TURNED: the head/foot pair becomes the sides", () => {
    // ANSI-A is 11 × 8.5 in Draft; the queue describes 612 × 792.
    expect(mediaBorderPoints(HL, 792, 612)).toEqual({ x: 16, y: 8 });
    expect(mediaBorderPoints(HL, 612, 792)).toEqual({ x: 8, y: 16 });
  });

  it("A4 within the PPD's whole-point rounding (595.28 × 841.89 against 595 × 842)", () => {
    expect(mediaBorderPoints(HL, 595.28, 841.89)).toEqual({ x: 8, y: 16 });
  });

  it("⚠ a paper the queue does not offer is NO answer — not the nearest one", () => {
    // ARCH-A, 12 × 9 in.
    expect(mediaBorderPoints(HL, 864, 648)).toBeNull();
    expect(mediaBorderPoints([], 612, 792)).toBeNull();
  });

  it("⚠ several entries for one size take the LARGEST border of each axis", () => {
    const borderless: MediaArea = { name: "Letter.Borderless", width: 612, height: 792, left: 0, bottom: 0, right: 0, top: 0 };
    const letter: MediaArea = { name: "Letter", width: 612, height: 792, left: 18, bottom: 36, right: 12, top: 30 };
    // ⚠ BOTH orders. With the larger entry last only, "the last one wins" gave
    // the same answer and survived the mutation that tried it (2026-10-06).
    expect(mediaBorderPoints([borderless, letter], 612, 792)).toEqual({ x: 18, y: 36 });
    expect(mediaBorderPoints([letter, borderless], 612, 792)).toEqual({ x: 18, y: 36 });
    // …and per AXIS: the widest sides from one entry, the deepest ends from another.
    const wide: MediaArea = { ...letter, name: "W", left: 24, right: 0, top: 4, bottom: 4 };
    const deep: MediaArea = { ...letter, name: "D", left: 4, right: 4, top: 40, bottom: 0 };
    expect(mediaBorderPoints([wide, deep], 612, 792)).toEqual({ x: 24, y: 40 });
  });

  it("a SQUARE paper matches both ways, so neither pairing is trusted", () => {
    const sq: MediaArea[] = [{ name: "Sq", width: 600, height: 600, left: 5, bottom: 5, right: 5, top: 20 }];
    expect(mediaBorderPoints(sq, 600, 600)).toEqual({ x: 20, y: 20 });
  });
});

describe("fitBorder — whose border, and in the drawing's units", () => {
  const letter = { width: 11, height: 8.5 };
  it("a PDF keeps the quarter-inch stand-in, and says nothing", () => {
    const b = fitBorder(letter, "inches", { kind: "pdf" });
    expect(b).toEqual({ x: 0.25, y: 0.25, source: "default" });
    expect(fitBorder(letter, "inches")).toEqual(b);
    expect(borderNote(b, "inches")).toBeNull();
  });

  it("a printer that answered gives ITS border, converted from points", () => {
    expect(fitBorder(letter, "inches", printer(HL))).toEqual({ x: 16 / 72, y: 8 / 72, source: "printer", printer: "HL" });
    const mm = fitBorder({ width: 297, height: 210 }, "millimeters", printer(HL));
    expect(mm.source).toBe("printer");
    expect(mm.x).toBeCloseTo((16 / 72) * 25.4, 9);
    expect(mm.y).toBeCloseTo((8 / 72) * 25.4, 9);
  });

  it("⛔ a printer that could NOT answer keeps the stand-in AND says so", () => {
    for (const areas of [null, [], HL.filter((a) => a.name === "A4")]) {
      const b = fitBorder(letter, "inches", printer(areas));
      expect(b).toEqual({ x: 0.25, y: 0.25, source: "unknown", printer: "HL" });
      expect(borderNote(b, "inches")).toBe("Printer margins unknown for HL, using 0.25 inches.");
    }
  });
});

/** An ARCH-D sheet with its border ALONG the edge, plotted onto letter with FIT. */
function archDOntoLetter() {
  const d = new Drawing("d", "D");
  const sheet = d.addLayout("A1", PAPER_SIZES["ARCH-D"].size, "layout:a1");
  d.setActiveSpace(sheet.id);
  const c = [pt(0, 0), pt(36, 0), pt(36, 24), pt(0, 24)];
  for (let i = 0; i < 4; i++) d.add(makeLine(`b${i}`, c[i]!, c[(i + 1) % 4]!, "0"));
  const setup: PlotSetup = {
    name: "Check",
    paperIs: "plot",
    paperName: "ANSI-A",
    scaleMode: { kind: "fit" },
    areaId: "sheet",
    monochrome: false,
  };
  d.savePageSetup(setup);
  sheet.pageSetup = setup.name;
  return { d, sheet };
}
const base = { pointsPerPaperUnit: P, unit: "inches", unitName: "inches" };

describe("⛔⛔ a SHEET fitted for a PRINTER fills that printer's area — measured in the PDF", () => {
  it("ARCH-D onto letter on the HL: 16 pt in at the sides, not 18", async () => {
    const { d, sheet } = archDOntoLetter();
    const planned = planSet(d, [sheet], { ...base, output: printer(HL) });
    if ("error" in planned) throw new Error(planned.error);
    const factor = planned.plans[0]!.options.outputScale!;
    // min((11 − 2·16/72) / 36, (8.5 − 2·8/72) / 24) — the width governs.
    expect(factor).toBeCloseTo((11 - (2 * 16) / 72) / 36, 12);
    expect(planned.borderNote).toBeUndefined();

    const ink = deviceInk(await pageStream((await plotLayoutsToPdf(d, planned.plans)).bytes));
    const xs = ink.map((p) => p.x);
    const ys = ink.map((p) => p.y);
    // ⚠ FILLS the printer's width: the sheet's edge lands ON its 16 pt border.
    expect(Math.min(...xs)).toBeCloseTo(16, 4);
    expect(Math.max(...xs)).toBeCloseTo(11 * P - 16, 4);
    // …and stays inside its 8 pt at the head and foot.
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(8 - 1e-6);
    expect(Math.max(...ys)).toBeLessThanOrEqual(8.5 * P - 8 + 1e-6);
  });

  it("the same sheet as a PDF keeps the quarter inch: 18 pt in, and no note", async () => {
    const { d, sheet } = archDOntoLetter();
    const planned = planSet(d, [sheet], base);
    if ("error" in planned) throw new Error(planned.error);
    expect(planned.plans[0]!.options.outputScale!).toBeCloseTo(10.5 / 36, 12);
    expect(planned.borderNote).toBeUndefined();
    const ink = deviceInk(await pageStream((await plotLayoutsToPdf(d, planned.plans)).bytes));
    expect(Math.min(...ink.map((p) => p.x))).toBeCloseTo(18, 4);
  });

  it("⛔ a printer that could not answer plots at the quarter inch and the SET says so, once", async () => {
    const { d, sheet } = archDOntoLetter();
    const other = d.addLayout("A2", PAPER_SIZES["ARCH-D"].size, "layout:a2");
    other.pageSetup = "Check";
    const planned = planSet(d, [sheet, other], { ...base, output: printer(null) });
    if ("error" in planned) throw new Error(planned.error);
    expect(planned.plans.map((p) => p.options.outputScale)).toEqual([10.5 / 36, 10.5 / 36]);
    expect(planned.borderNote).toBe(t("plot.border.unknown", { printer: "HL", border: 0.25, unit: "inches" }));
  });
});

function building(): Drawing {
  const d = new Drawing("d", "Clinic");
  d.add(makeLine("a", pt(100, 100), pt(300, 100), "0"));
  d.add(makeLine("b", pt(100, 100), pt(100, 250), "0"));
  return d;
}

describe("⛔⛔ a MODEL plot fitted for a printer fills that printer's area — measured in the PDF", () => {
  const choice = (d: Drawing, output?: PlotOutput) =>
    planModelPlot(d, {
      kind: "extents",
      paperName: "ANSI-A",
      orientation: "auto",
      scale: { kind: "fit" },
      settings: modelPlotSettings(d).settings,
      ...(output ? { output } : {}),
    });

  it("the HL's 16 pt at the sides, where a PDF keeps 18", async () => {
    const d = building();
    const plan = choice(d, printer(HL));
    if ("refusal" in plan) throw new Error(plan.refusal);
    expect(plan.border).toEqual({ x: 16 / 72, y: 8 / 72, source: "printer", printer: "HL" });
    const xs = deviceInk(await pageStream((await plotLayoutToPdf(d, plan.sheet)).bytes)).map((p) => p.x);
    expect(Math.min(...xs)).toBeCloseTo(16, 4);
    expect(Math.max(...xs)).toBeCloseTo(11 * P - 16, 4);

    const pdf = choice(d);
    if ("refusal" in pdf) throw new Error(pdf.refusal);
    expect(pdf.border?.source).toBe("default");
    const pdfXs = deviceInk(await pageStream((await plotLayoutToPdf(d, pdf.sheet)).bytes)).map((p) => p.x);
    expect(Math.min(...pdfXs)).toBeCloseTo(18, 4);
    expect(plan.scales[0]!).toBeGreaterThan(pdf.scales[0]!);
  });

  it("⚠ the border is taken AFTER the paper is turned: a tall model on portrait letter gets 8 pt at the sides", () => {
    const d = new Drawing("t", "Tower");
    d.add(makeLine("a", pt(0, 0), pt(0, 300), "0"));
    d.add(makeLine("b", pt(0, 0), pt(100, 0), "0"));
    const plan = choice(d, printer(HL));
    if ("refusal" in plan) throw new Error(plan.refusal);
    expect(plan.sheet.paper).toEqual({ width: 8.5, height: 11 });
    expect(plan.border).toEqual({ x: 8 / 72, y: 16 / 72, source: "printer", printer: "HL" });
  });

  it("⛔ unknown keeps the stand-in and the plan carries the source the dialog SAYS", () => {
    const plan = choice(building(), printer(null));
    if ("refusal" in plan) throw new Error(plan.refusal);
    expect(plan.border).toEqual({ x: 0.25, y: 0.25, source: "unknown", printer: "HL" });
  });

  it("⚠ the preset's own MARGINS still win — the printer replaces only the stand-in", () => {
    const d = building();
    const plan = planModelPlot(d, {
      kind: "extents",
      paperName: "ANSI-A",
      orientation: "auto",
      scale: { kind: "fit" },
      settings: { ...modelPlotSettings(d).settings, margins: { top: 1, right: 1, bottom: 1, left: 1 } },
      output: printer(HL),
    });
    if ("refusal" in plan) throw new Error(plan.refusal);
    expect(plan.border).toBeUndefined();
  });
});

describe("⛔⛔ All four turns the paper to the panes' OWN shape (decided 2026-10-06)", () => {
  /** The four-up open, with each pane's rectangle on screen as given (null: unmeasured). */
  function fourUp(d: Drawing, rects: { w: number; h: number } | null) {
    setCurrentWindow({ centre: { x: 200, y: 175 }, halfHeight: 100, aspect: 1 });
    const cam = (azimuth: number) => ({ azimuth, elevation: 0.3, roll: 0, halfHeight: 100, target: { x: 200, y: 175, z: 0 } });
    setCurrentView(cam(-0.7), "view3d:topRight", d.id);
    setCurrentView(cam(-1.5), "view3d:bottomLeft", d.id);
    setCurrentView(cam(0), "view3d:bottomRight", d.id);
    for (const q of ["view3d:topRight", "view3d:bottomLeft", "view3d:bottomRight"]) setPaneAspect(q, 1);
    if (!rects) return;
    const { w, h } = rects;
    setPaneRect(drawingPaneRectKey(d.id), { left: 0, top: 0, width: w, height: h });
    setPaneRect("view3d:topRight", { left: w, top: 0, width: w, height: h });
    setPaneRect("view3d:bottomLeft", { left: 0, top: h, width: w, height: h });
    setPaneRect("view3d:bottomRight", { left: w, top: h, width: w, height: h });
  }
  const plan = (d: Drawing, orientation: "auto" | "landscape" | "portrait") => {
    const p = planModelPlot(d, {
      kind: "all4",
      paperName: "ANSI-A",
      orientation,
      scale: { kind: "fit" },
      settings: modelPlotSettings(d).settings,
    });
    if ("refusal" in p) throw new Error(p.refusal);
    return p.sheet.paper;
  };

  it("PORTRAIT when the four panes together are taller than wide", () => {
    const d = building();
    fourUp(d, { w: 300, h: 450 });
    expect(plan(d, "auto")).toEqual({ width: 8.5, height: 11 });
  });

  it("landscape when they are wider than tall — and when square", () => {
    const d = building();
    fourUp(d, { w: 450, h: 300 });
    expect(plan(d, "auto")).toEqual({ width: 11, height: 8.5 });
    fourUp(d, { w: 400, h: 400 });
    expect(plan(d, "auto")).toEqual({ width: 11, height: 8.5 });
  });

  it("⚠ an orientation the drafter CHOSE holds against the panes' shape, both ways", () => {
    const d = building();
    fourUp(d, { w: 300, h: 450 });
    expect(plan(d, "landscape")).toEqual({ width: 11, height: 8.5 });
    fourUp(d, { w: 450, h: 300 });
    expect(plan(d, "portrait")).toEqual({ width: 8.5, height: 11 });
  });

  it("panes that have not measured themselves keep the old answer: landscape", () => {
    const d = building();
    fourUp(d, null);
    expect(plan(d, "auto")).toEqual({ width: 11, height: 8.5 });
  });
});
