import { describe, expect, test } from "vitest";
import { PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { plotLayoutToPdf } from "./plotPdf";
import { deviceInk } from "./pdfDeviceInk";
import { POINTS_PER_INCH } from "./plotSheet";
import { fitCamera, paintPlotPreview, paperToDevice, plotPaperRect } from "./plotCanvas";
import { Drawing } from "../scene/drawing";
import { makeLine } from "../scene/entity";
import { PAPER_SIZES } from "../scene/layout";
import { pt, type Point } from "../geometry/vec";

/**
 * WHERE ON THE PAPER the sheet lands — the preview against the PDF.
 *
 * ⚠⚠ **This exists because the preview drew the paper and the sheet in
 * different halves of the canvas.** The dialog gained a paper control on
 * 2026-08-12; the paint kept two cameras — the paper through the view's, the
 * sheet through one centred on itself — on the claim that both were centred in
 * the view and so the sheet landed on the paper. The camera was framed on the
 * SHEET, so the paper was not centred at all: measured on the running app, an
 * ARCH-D sheet on ARCH-A paper at Fit painted **zero ink inside the paper** and
 * left a blank white page under a footer reading "This is what will be written".
 *
 * ⚠ **Nothing could have failed.** Both halves were internally correct, the
 * scale readout was right, the PDF was right, and no test compared them. The
 * same shape as every finding in the screen-vs-plot audit, in the one seam that
 * audit did not cover: the PICTURE against the FILE.
 */

/** A 36 × 24 sheet crossed corner to corner, so the drawn extent IS the sheet. */
function sheeted() {
  const d = new Drawing("d1", "D");
  const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
  d.setActiveSpace(layout.id);
  d.add(makeLine(d.nextId(), pt(0, 0), pt(36, 24), d.activeLayer));
  d.add(makeLine(d.nextId(), pt(0, 24), pt(36, 0), d.activeLayer));
  return { d, layout };
}

/** Every point the paint moved or drew to, in canvas pixels. */
function painted(
  drawing: Drawing,
  layout: ReturnType<Drawing["addLayout"]>,
  cam: Parameters<typeof paintPlotPreview>[3],
  options: Parameters<typeof paintPlotPreview>[4],
): Point[] {
  const points: Point[] = [];
  const at = (x: number, y: number) => void points.push(pt(x, y));
  const ctx = {
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    moveTo: at,
    lineTo: at,
    closePath: () => {},
    rect: () => {},
    stroke: () => {},
    fill: () => {},
    clip: () => {},
    setLineDash: () => {},
    fillText: () => {},
    fillRect: () => {},
    strokeRect: () => {},
    clearRect: () => {},
    translate: () => {},
    rotate: () => {},
    transform: () => {},
    measureText: () => ({ width: 0 }),
    strokeStyle: "",
    fillStyle: "",
    lineWidth: 0,
    font: "",
  } as unknown as CanvasRenderingContext2D;
  paintPlotPreview(ctx, drawing, layout, cam, options);
  return points;
}

const extent = (points: readonly Point[]) => ({
  minX: Math.min(...points.map((p) => p.x)),
  maxX: Math.max(...points.map((p) => p.x)),
  minY: Math.min(...points.map((p) => p.y)),
  maxY: Math.max(...points.map((p) => p.y)),
});

/** The page's operators, so the FILE can be measured rather than assumed. */
async function contentStream(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const contents = doc.getPage(0).node.Contents() as unknown as {
    size(): number;
    get(i: number): unknown;
  };
  let text = "";
  for (let i = 0; i < contents.size(); i++) {
    const stream = doc.context.lookup(contents.get(i) as never);
    const raw =
      stream instanceof PDFRawStream
        ? decodePDFRawStream(stream).decode()
        : (stream as unknown as { getContents(): Uint8Array }).getContents();
    text += new TextDecoder().decode(raw);
  }
  return text;
}

/**
 * Every point the page's ink lands on, in PAGE points, Y-UP.
 *
 * ⚠⚠ **This used to read the stream's RAW numbers**, and that is one of the
 * three reasons a PDF sink that mirrored every stroke about the middle of the
 * sheet went undetected. A content stream coordinate means nothing without the
 * CTM in force where it appears; `drawSvgPath` establishes a Y-DOWN frame
 * anchored at the top of the page, so the file held the right number in the
 * wrong frame and a reader comparing numbers could not tell.
 *
 * ⚠ The comment that used to sit below noted that comparing the raw numbers
 * "compares a page with its own mirror — which agrees perfectly for anything
 * centred, and this sheet is." That was true, and it was the blind spot stated
 * out loud rather than fixed. `deviceInk` removes the mirror instead of
 * arranging for it not to matter.
 */
const pdfPoints = deviceInk;

const ARCH_A = PAPER_SIZES["ARCH-A"].size;
/** 36 → 12 wide and 24 → 8 tall: the width fits exactly and the height does not. */
const FIT = 1 / 3;

describe("the page a plot produces", () => {
  test("is the paper when one is chosen, and the sheet when there is not", () => {
    const { layout } = sheeted();
    expect(plotPaperRect(layout)).toEqual({ min: pt(0, 0), max: pt(36, 24) });
    expect(plotPaperRect(layout, { paper: ARCH_A })).toEqual({
      min: pt(0, 0),
      max: pt(ARCH_A.width, ARCH_A.height),
    });
  });

  test("is the WINDOW when one is picked — a window is a smaller page", () => {
    const { layout } = sheeted();
    const window = { min: pt(24, 12), max: pt(36, 24) };
    expect(plotPaperRect(layout, { window })).toEqual({ min: pt(24, 12), max: pt(36, 24) });
  });

  test("shrinks with the output scale when there is no paper — as the PDF's does", () => {
    const { layout } = sheeted();
    expect(plotPaperRect(layout, { outputScale: 0.5 })).toEqual({ min: pt(0, 0), max: pt(18, 12) });
  });

  test("⚠ a scale of zero is refused rather than divided by", () => {
    const { layout } = sheeted();
    expect(plotPaperRect(layout, { outputScale: 0 })).toEqual({ min: pt(0, 0), max: pt(36, 24) });
  });
});

describe("⚠⚠ the sheet lands ON the paper", () => {
  /**
   * ⚠⚠ **The camera is framed on the SHEET, and that is the whole point.**
   *
   * The first version of this file fitted the camera to the PAPER and **passed
   * against the broken paint** — because with the paper centred in the view,
   * "the sheet is centred in the view" and "the sheet is centred on the paper"
   * are the same sentence, which is exactly what the old comment claimed and
   * why nobody noticed. The dialog's own `fit()` framed the sheet. So the
   * camera here is the one the app actually had, and a paint that only works
   * for a camera centred on the page fails it.
   */
  const appCamera = (layout: ReturnType<Drawing["addLayout"]>) =>
    fitCamera(plotPaperRect(layout), 800, 600);

  test("every drawn point is inside the paper, and the sheet fills it", () => {
    const { d, layout } = sheeted();
    const page = plotPaperRect(layout, { paper: ARCH_A, outputScale: FIT });
    const cam = appCamera(layout);

    const points = painted(d, layout, cam, { paper: ARCH_A, outputScale: FIT });
    // ⚠ The vacuity guard. Every assertion below is satisfied by an empty
    // sheet, which is precisely what the defect produced.
    expect(points.length, "nothing was drawn at all").toBeGreaterThan(3);

    const paperTL = paperToDevice(cam, pt(page.min.x, page.max.y));
    const paperBR = paperToDevice(cam, pt(page.max.x, page.min.y));
    const ink = extent(points);
    expect(ink.minX).toBeGreaterThanOrEqual(paperTL.x - 0.5);
    expect(ink.maxX).toBeLessThanOrEqual(paperBR.x + 0.5);
    expect(ink.minY).toBeGreaterThanOrEqual(paperTL.y - 0.5);
    expect(ink.maxY).toBeLessThanOrEqual(paperBR.y + 0.5);

    // A 36 × 24 sheet at 1:3 is 12 × 8 of the 12 × 9 paper.
    expect((ink.maxX - ink.minX) / cam.scale).toBeCloseTo(12, 6);
    expect((ink.maxY - ink.minY) / cam.scale).toBeCloseTo(8, 6);
  });

  test("CENTRED on it, which is where `plotLayoutToPdf` puts it", () => {
    const { d, layout } = sheeted();
    const page = plotPaperRect(layout, { paper: ARCH_A, outputScale: FIT });
    const cam = appCamera(layout);
    const ink = extent(painted(d, layout, cam, { paper: ARCH_A, outputScale: FIT }));

    const paperTL = paperToDevice(cam, pt(page.min.x, page.max.y));
    const paperBR = paperToDevice(cam, pt(page.max.x, page.min.y));
    expect((ink.minX + ink.maxX) / 2).toBeCloseTo((paperTL.x + paperBR.x) / 2, 6);
    expect((ink.minY + ink.maxY) / 2).toBeCloseTo((paperTL.y + paperBR.y) / 2, 6);
  });

  test("and the PICTURE agrees with the FILE about where on the page it sits", async () => {
    /**
     * ⚠⚠ **The seam the screen-vs-plot audit did not cover.** That audit
     * compared the screen renderer with the plot walk; both preview and PDF are
     * downstream of the same walk, so every finding it made was invisible here.
     * Where the sheet sits ON THE PAGE is decided twice — once in points and
     * once in canvas pixels — and this is the only thing comparing them.
     */
    const { d, layout } = sheeted();
    const bytes = (await plotLayoutToPdf(d, layout, { paper: ARCH_A, outputScale: FIT })).bytes;
    const file = extent(pdfPoints(await contentStream(bytes)));
    expect(file.maxX - file.minX).toBeGreaterThan(0);

    const pageW = ARCH_A.width * POINTS_PER_INCH;
    const pageH = ARCH_A.height * POINTS_PER_INCH;

    const page = plotPaperRect(layout, { paper: ARCH_A, outputScale: FIT });
    // ⚠ PANNED, and off the page entirely. Where the sheet sits on the paper is
    // a fact about the plot; a preview whose answer depends on where the drafter
    // last dragged to is not reporting that fact.
    const cam = { ...fitCamera(page, 800, 600), center: pt(-40, 17) };
    const paperTL = paperToDevice(cam, pt(page.min.x, page.max.y));
    const paperBR = paperToDevice(cam, pt(page.max.x, page.min.y));
    const ink = extent(painted(d, layout, cam, { paper: ARCH_A, outputScale: FIT }));

    /** How far across the page a point is, from the left and from the bottom. */
    const acrossFile = (x: number) => x / pageW;
    const upFile = (y: number) => y / pageH;
    const acrossPreview = (x: number) => (x - paperTL.x) / (paperBR.x - paperTL.x);
    /**
     * ⚠ Measured from the BOTTOM, because a canvas's Y axis points down and a
     * page's points up. Both sides are now genuine positions — `pdfPoints` runs
     * the CTM — so this converts between two real frames rather than, as it once
     * did, cancelling a mirror by measuring both ends of it.
     *
     * ⚠⚠ **This file still cannot see an upside-down plot**, and that is a
     * property of its FIXTURE, not of its arithmetic: `sheeted()` is an X, which
     * is its own mirror image. It is the right fixture for what this file tests —
     * that the sheet fills the paper and is centred on it — and orientation is
     * `plotOrientation.test.ts`'s job, with a fixture asymmetric in extent.
     * Stated here so the next reader does not mistake green for coverage.
     */
    const upPreview = (y: number) => (paperBR.y - y) / (paperBR.y - paperTL.y);

    expect(acrossPreview(ink.minX)).toBeCloseTo(acrossFile(file.minX), 6);
    expect(acrossPreview(ink.maxX)).toBeCloseTo(acrossFile(file.maxX), 6);
    expect(upPreview(ink.maxY)).toBeCloseTo(upFile(file.minY), 6);
    expect(upPreview(ink.minY)).toBeCloseTo(upFile(file.maxY), 6);

    // ⚠ And the margin is REAL, so the check above is not comparing two
    // full-bleed rectangles: 8 inches of sheet on 9 inches of paper leaves a
    // sixteenth of the page empty at the top and at the bottom.
    expect(upFile(file.minY)).toBeCloseTo(1 / 18, 6);
  });

  test("with no paper the sheet is the page, unmoved", () => {
    // The identity case of the same arithmetic — and the reason every other
    // preview test in this repo still reads the way it did.
    const { d, layout } = sheeted();
    const cam = fitCamera(plotPaperRect(layout), 800, 600);
    const ink = extent(painted(d, layout, cam, {}));
    const tl = paperToDevice(cam, pt(0, 24));
    const br = paperToDevice(cam, pt(36, 0));
    expect(ink.minX).toBeCloseTo(tl.x, 6);
    expect(ink.maxX).toBeCloseTo(br.x, 6);
    expect(ink.minY).toBeCloseTo(tl.y, 6);
    expect(ink.maxY).toBeCloseTo(br.y, 6);
  });
});
