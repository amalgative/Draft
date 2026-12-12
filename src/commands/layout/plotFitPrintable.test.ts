import { describe, expect, it } from "vitest";
import { planSet } from "./plotSet";
import { plotLayoutsToPdf } from "../../engine/export/plotPdf";
import { deviceInk, pageStream } from "../../engine/export/pdfDeviceInk";
import { POINTS_PER_INCH } from "../../engine/export/plotSheet";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { PAPER_SIZES } from "../../engine/scene/layout";
import { HARDWARE_MARGIN_INCHES, hardwareMargin, paperToFitInto } from "../../engine/scene/plotPresets";
import { PRINTABLE_MARGIN } from "../../engine/render/layoutRenderer";
import { pt } from "../../engine/geometry/vec";
import type { PlotSetup } from "../../ui/common/plotDialogModel";

/**
 * ⛔⛔ **A SHEET's "fit to paper" had the model plot's flaw** (PM, 2026-10-06):
 * an ARCH-D sheet fitted onto ARCH-A filled the paper EDGE TO EDGE, so the
 * border and title block drawn along the sheet's edge landed where a printer
 * cannot print. Measured here in the PDF the set door writes.
 */

/** An ARCH-D sheet whose border runs ALONG its edge — the case that loses ink. */
function sheetWithEdgeBorder(setup: PlotSetup) {
  const d = new Drawing("d", "D");
  const sheet = d.addLayout("A1", PAPER_SIZES["ARCH-D"].size, "layout:a1");
  d.setActiveSpace(sheet.id);
  const c = [pt(0, 0), pt(36, 0), pt(36, 24), pt(0, 24)];
  for (let i = 0; i < 4; i++) d.add(makeLine(`b${i}`, c[i]!, c[(i + 1) % 4]!, "0"));
  d.savePageSetup(setup);
  sheet.pageSetup = setup.name;
  return { d, sheet };
}

const CHECK: PlotSetup = {
  name: "Check",
  paperIs: "plot",
  paperName: "ARCH-A",
  scaleMode: { kind: "fit" },
  areaId: "sheet",
  monochrome: false,
};

const base = { pointsPerPaperUnit: POINTS_PER_INCH, unit: "inches", unitName: "inches" };

describe("⛔⛔ a sheet's FIT fills the PRINTABLE area, not the paper", () => {
  it("ARCH-D onto ARCH-A: the factor is the printable 11.5 × 8.5 over the sheet, and the ink is inside the border", async () => {
    const { d, sheet } = sheetWithEdgeBorder(CHECK);
    const planned = planSet(d, [sheet], base);
    if ("error" in planned) throw new Error(planned.error);
    const factor = planned.plans[0]!.options.outputScale!;
    // min(11.5 / 36, 8.5 / 24) = 0.31944 — and NOT 12 / 36 = 0.3333, the edge-to-edge fit.
    expect(factor).toBeCloseTo(11.5 / 36, 12);

    const { bytes } = await plotLayoutsToPdf(d, planned.plans);
    const ink = deviceInk(await pageStream(bytes));
    const P = POINTS_PER_INCH;
    const xs = ink.map((p) => p.x);
    const ys = ink.map((p) => p.y);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0.25 * P - 1e-6);
    expect(Math.max(...xs)).toBeLessThanOrEqual((12 - 0.25) * P + 1e-6);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0.25 * P - 1e-6);
    expect(Math.max(...ys)).toBeLessThanOrEqual((9 - 0.25) * P + 1e-6);
    // Filling it across: the sheet's 36 inches at the factor, from the border.
    expect(Math.min(...xs)).toBeCloseTo(0.25 * P, 4);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(36 * factor * P, 4);
  });

  it("⚠ ACTUAL SIZE is untouched — a 1:1 plot is never shrunk for the border", async () => {
    const { d, sheet } = sheetWithEdgeBorder({ ...CHECK, name: "Same", paperName: "ARCH-D", scaleMode: { kind: "actual" } });
    const planned = planSet(d, [sheet], base);
    if ("error" in planned) throw new Error(planned.error);
    expect(planned.plans[0]!.options.outputScale ?? 1).toBe(1);
  });
});

describe("paperToFitInto and the one number", () => {
  it("takes the border off for FIT only", () => {
    const paper = { width: 12, height: 9 };
    expect(paperToFitInto(paper, { kind: "fit" }, "inches")).toEqual({ width: 11.5, height: 8.5 });
    expect(paperToFitInto(paper, { kind: "actual" }, "inches")).toEqual(paper);
    expect(paperToFitInto(paper, { kind: "custom", factor: 0.5 }, "inches")).toEqual(paper);
  });

  it("⚠ CONVERTS: a quarter inch is 6.35 mm on a metric drawing, not a quarter of a millimetre", () => {
    expect(hardwareMargin("millimeters")).toBeCloseTo(6.35, 9);
    expect(hardwareMargin("inches")).toBe(0.25);
    expect(paperToFitInto({ width: 297, height: 210 }, { kind: "fit" }, "millimeters").width).toBeCloseTo(297 - 12.7, 9);
  });

  it("is the same number the sheet's dashed hardware frame draws", () => {
    expect(PRINTABLE_MARGIN).toBe(HARDWARE_MARGIN_INCHES);
  });
});
