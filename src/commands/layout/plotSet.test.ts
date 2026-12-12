import { describe, expect, it } from "vitest";
import { planSet, type SheetPlan } from "./plotSet";
import { plotLayoutsToPdf } from "../../engine/export/plotPdf";
import { createDrawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { PAPER_SIZES } from "../../engine/scene/layout";
import { pt } from "../../engine/geometry/vec";
import type { PlotSetup } from "../../ui/common/plotDialogModel";

/**
 * Plotting a SET — several sheets, one file, each under its OWN page setup.
 *
 * ⚠⚠ **Decided 2026-08-12**: forty sheets issue the way each was set
 * up. That is what a named library of setups is for, and it means a set may mix
 * page sizes in one file — which is legal and is what a real bid set looks like
 * when the detail sheet is smaller.
 */

/**
 * ⚠ `unit` is IDENTITY and `unitName` is DISPLAY — one field until
 * 2026-08-28, when a French dialog was found saying "9 inches". The two
 * carry the same text HERE only because these fixtures predate the split
 * and every assertion below was written against the token.
 */
const BASE = { pointsPerPaperUnit: 72, unit: "inches", unitName: "inches" };

function withSheets() {
  const d = createDrawing();
  const a = d.addLayout("A-101", PAPER_SIZES["ARCH-D"].size, "L:a");
  const b = d.addLayout("A-501", PAPER_SIZES["ARCH-C"].size, "L:b");
  for (const sheet of [a, b]) {
    d.setActiveSpace(sheet.id);
    d.add(makeLine(d.nextId(), pt(2, 2), pt(10, 8), d.activeLayer));
  }
  return { d, a, b };
}

/** The plans, or a failure naming the refusal — no casts, so `tsc` still reads. */
function plansOf(result: ReturnType<typeof planSet>): SheetPlan[] {
  if ("error" in result) throw new Error(`the set was refused: ${result.error}`);
  return result.plans;
}

const setup = (over: Partial<PlotSetup> & { name: string }): PlotSetup => ({
  paperIs: "plot",
  scaleMode: { kind: "actual" },
  areaId: "sheet",
  monochrome: false,
  ...over,
});

describe("what a set plots", () => {
  it("⚠⚠ takes EACH sheet's own setup, not one answer for all of them", () => {
    const { d, a, b } = withSheets();
    d.savePageSetup(setup({ name: "Mono", monochrome: true }));
    d.savePageSetup(setup({ name: "Colour", monochrome: false }));
    a.pageSetup = "Mono";
    b.pageSetup = "Colour";

    const list = plansOf(planSet(d, [a, b], BASE));
    expect(list.map((p) => p.options.ink)).toEqual(["mono", "color"]);
  });

  it("a sheet with no setup plots as it always did — the whole sheet, actual size", () => {
    const { d, a } = withSheets();
    const list = plansOf(planSet(d, [a], BASE));
    expect(list[0].options.paper).toBeUndefined();
    expect(list[0].options.outputScale).toBeUndefined();
    expect(list[0].options.window).toBeUndefined();
  });

  it("⚠ EXTENTS resolve per sheet, so the page is what is on THAT sheet", () => {
    const { d, a } = withSheets();
    d.savePageSetup(setup({ name: "Extents", areaId: "extents" }));
    a.pageSetup = "Extents";
    const list = plansOf(planSet(d, [a], BASE));
    // The only geometry is the line from (2,2) to (10,8).
    expect(list[0].options.window?.min.x).toBeCloseTo(2, 6);
  });

  it("⚠⚠ a sheet that cannot plot REFUSES THE SET rather than being dropped", () => {
    /**
     * A set with a sheet quietly missing is worse than no set: it is a stack
     * somebody issues, and the absence is found by whoever builds from it.
     */
    const { d, a, b } = withSheets();
    d.savePageSetup(setup({ name: "Onto A", paperName: "ARCH-A" }));
    b.pageSetup = "Onto A"; // a 24 × 18 sheet at actual size onto 12 × 9
    const planned = planSet(d, [a, b], BASE);
    expect("error" in planned).toBe(true);
    expect((planned as { error: string }).error).toMatch(/does not fit/);
  });

  it("⚠ a setup naming a picked WINDOW says the set could not reproduce it", () => {
    // The rectangle was dragged on the picture and was never part of the
    // record, so the whole sheet is the only honest page — and a sheet that
    // silently plots whole when a crop was asked for is a different drawing.
    const { d, a } = withSheets();
    d.savePageSetup(setup({ name: "A window", areaId: "window:picked" }));
    a.pageSetup = "A window";
    const list = plansOf(planSet(d, [a], BASE));
    expect(list[0].note).toMatch(/cannot reproduce/);
  });
});

describe("the file a set produces", () => {
  it("⚠⚠ has a page per sheet, each at its OWN size", async () => {
    const { d, a, b } = withSheets();
    const list = plansOf(planSet(d, [a, b], BASE));
    const { bytes } = await plotLayoutsToPdf(d, list);
    const { PDFDocument } = await import("pdf-lib");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(2);
    // ARCH-D is 36 × 24 and ARCH-C is 24 × 18, in points at 72 per inch.
    expect(doc.getPage(0).getWidth()).toBeCloseTo(36 * 72, 6);
    expect(doc.getPage(1).getWidth()).toBeCloseTo(24 * 72, 6);
  });

  it("⚠ keeps the ORDER it was given, duplicates included", async () => {
    // `parsePageRange` does not sort and does not dedupe, because `3,1,3` is a
    // stack a drafter asked for. Nothing downstream may quietly disagree.
    const { d, a, b } = withSheets();
    const list = plansOf(planSet(d, [b, a, b], BASE));
    const { bytes } = await plotLayoutsToPdf(d, list);
    const { PDFDocument } = await import("pdf-lib");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(3);
    expect(doc.getPage(0).getWidth()).toBeCloseTo(24 * 72, 6);
    expect(doc.getPage(1).getWidth()).toBeCloseTo(36 * 72, 6);
    expect(doc.getPage(2).getWidth()).toBeCloseTo(24 * 72, 6);
  });

  it("⚠ a set of no sheets is refused, not saved as a blank document", async () => {
    // pdf-lib saves a page-less document happily and every viewer opens it
    // blank, which reads as "the drawing was empty".
    const { d } = withSheets();
    await expect(plotLayoutsToPdf(d, [])).rejects.toThrow(/No sheets/);
  });
});
