import { describe, expect, test } from "vitest";
import { PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { plotLayoutToPdf as plotLayoutToPdfRaw, pageSizePoints } from "./plotPdf";
import { plotPageRect, POINTS_PER_INCH } from "./plotSheet";
import { deviceInk } from "./pdfDeviceInk";
import { paintPlotPreview, fitCamera, sheetRect, type PreviewCamera } from "./plotCanvas";
import { Drawing } from "../scene/drawing";
import { makeCircle, makeLine } from "../scene/entity";
import { PAPER_SIZES } from "../scene/layout";
import { pt } from "../geometry/vec";

/** The bytes alone — this suite is about the PAGE, not about substitutions. */
const plotLayoutToPdf = async (
  ...args: Parameters<typeof plotLayoutToPdfRaw>
): Promise<Uint8Array> => (await plotLayoutToPdfRaw(...args)).bytes;

/**
 * §13.1a's plot WINDOW — plotting a rectangle of the sheet.
 *
 * ⚠ **The claim under test is that a window is a smaller PAGE, not a fit.** The
 * geometry inside it is at exactly the scale it always was, so a scale rule
 * still measures the print. A window that fitted its contents back to the
 * original sheet size would be the un-measurable approximation §13.1a refuses
 * for model space, arriving through a different door.
 */

/**
 * The page's CONTENT STREAM, because every size assertion here can pass with
 * the drawing in the wrong place on the page. Same reader `plotPdf.test.ts` uses.
 */
async function contentStream(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const page = doc.getPage(0);
  const contents = page.node.Contents() as unknown as {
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

/** A 36 × 24 sheet with a line along its bottom edge and a circle top-right. */
function windowed() {
  const d = new Drawing("d1", "D");
  const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
  d.setActiveSpace(layout.id);
  d.add(makeLine(d.nextId(), pt(1, 1), pt(35, 1), d.activeLayer));
  d.add(makeCircle(d.nextId(), pt(28, 18), 4, d.activeLayer));
  return { d, layout };
}

describe("the page becomes the window", () => {
  test("the PDF page is the window's size in points, not the sheet's", async () => {
    const { d, layout } = windowed();
    const window = { min: pt(24, 12), max: pt(36, 24) };

    const bytes = await plotLayoutToPdf(d, layout, { window });
    const page = (await PDFDocument.load(bytes)).getPage(0);

    expect(page.getWidth()).toBeCloseTo(12 * POINTS_PER_INCH, 6);
    expect(page.getHeight()).toBeCloseTo(12 * POINTS_PER_INCH, 6);
    // The vacuity guard: the whole sheet is a different size, so this is a claim
    // about the window rather than about ARCH-D.
    expect(page.getWidth()).not.toBeCloseTo(36 * POINTS_PER_INCH, 6);
  });

  test("`pageSizePoints` reports the window too — one answer, not two", async () => {
    // ⚠ The reported size and the written size were two computations before this;
    // a caller telling the drafter one number while the file carried another is
    // the shape of defect a plot cannot afford.
    const { d, layout } = windowed();
    const window = { min: pt(0, 0), max: pt(9, 6) };
    const bytes = await plotLayoutToPdf(d, layout, { window });
    const page = (await PDFDocument.load(bytes)).getPage(0);
    const reported = pageSizePoints(layout, POINTS_PER_INCH, window);
    expect(reported.width).toBeCloseTo(page.getWidth(), 6);
    expect(reported.height).toBeCloseTo(page.getHeight(), 6);
  });

  test("two corners in ANY order give the same page", () => {
    // A drag runs whichever way the drafter's hand went, and a negative page is
    // not a page.
    const upRight = plotPageRect({ paper: { width: 36, height: 24 } } as never, {
      min: pt(4, 3),
      max: pt(10, 9),
    });
    const downLeft = plotPageRect({ paper: { width: 36, height: 24 } } as never, {
      min: pt(10, 9),
      max: pt(4, 3),
    });
    expect(downLeft).toEqual(upRight);
    expect(upRight).toEqual({ min: { x: 4, y: 3 }, max: { x: 10, y: 9 } });
  });

  test("no window at all is the whole sheet", () => {
    const { layout } = windowed();
    expect(plotPageRect(layout)).toEqual(sheetRect(layout));
  });
});

describe("what a window changes, and what it must not", () => {
  test("geometry keeps its place ON THE PAPER, shifted by the window's corner", async () => {
    // ⚠ **The claim that separates a CROP from a FIT**, and it has to be read
    // out of the content stream: every size assertion above passes with the
    // drawing in the wrong place on the page.
    //
    // The line runs from (1, 1) to (35, 1) on the sheet. Under a window whose
    // corner is (0.5, 0.5) it must start at (0.5, 0.5) of the new page — the
    // same physical distance in from the paper's edge. A FIT would stretch it to
    // the page's width, which is what this pins.
    const { d, layout } = windowed();
    const window = { min: pt(0.5, 0.5), max: pt(12.5, 8.5) };

    // ⚠⚠ Measured ON THE PAGE. Matching the stream's raw text was what let a
    // sink that mirrored every stroke satisfy this assertion — the numbers were
    // in the file, in the wrong frame. `deviceInk` applies the CTM.
    const whole = deviceInk(await contentStream(await plotLayoutToPdf(d, layout)));
    const cropped = deviceInk(await contentStream(await plotLayoutToPdf(d, layout, { window })));
    const at = (points: readonly { x: number; y: number }[], x: number, y: number) =>
      points.some((p) => Math.abs(p.x - x) < 1e-6 && Math.abs(p.y - y) < 1e-6);

    // On the whole sheet the line starts one inch in, and one inch UP: 72, 72.
    expect(at(whole, 72, 72), "whole: starts 1 in from the bottom-left").toBe(true);
    // On the window it starts half an inch in: 36 points. Same ink, moved by the
    // window's corner and by nothing else.
    expect(at(cropped, 36, 36), "window: starts 0.5 in from the bottom-left").toBe(true);
    // And NOT stretched: the far end is 34 inches along in both.
    expect(at(whole, 2520, 72), "whole: ends 35 in across").toBe(true);
    expect(at(cropped, 2484, 36), "window: ends 34.5 in across").toBe(true);
  });

  test("ink outside the window is off the PAGE, not moved onto it", async () => {
    // The other half of the same claim. The circle is at (28, 18), far outside
    // the window above — so its coordinates must land beyond the page's own
    // width, where the media box is what stops it being drawn. A plotter that
    // clamped stray geometry to the page would print a circle squashed against
    // the edge of a sheet it does not belong on.
    const { d, layout } = windowed();
    const window = { min: pt(0.5, 0.5), max: pt(12.5, 8.5) };
    const pageWidth = 12 * POINTS_PER_INCH;

    // ⚠ Through `deviceInk`, like every other position assertion here. X is the
    // one axis a Y-mirror leaves alone, so this read correctly by luck rather
    // than by construction — and a reader who copied it would not have known.
    const cropped = deviceInk(await contentStream(await plotLayoutToPdf(d, layout, { window })));
    const xs = cropped.map((p) => p.x);
    expect(xs.length).toBeGreaterThan(10);
    expect(Math.max(...xs)).toBeGreaterThan(pageWidth);
  });

  test("the preview paints the WINDOW as its paper, at the window's size", () => {
    // The preview and the writer must agree about what the page is, or the
    // picture is of a sheet nobody will hold.
    const { d, layout } = windowed();
    const window = { min: pt(24, 12), max: pt(36, 24) };
    const cam: PreviewCamera = fitCamera(plotPageRect(layout, window), 600, 600);

    const rects: { x: number; y: number; w: number; h: number }[] = [];
    const ctx = {
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      closePath: () => {},
      rect: () => {},
      stroke: () => {},
      fill: () => {},
      clip: () => {},
      setLineDash: () => {},
      fillText: () => {},
      strokeRect: () => {},
      clearRect: () => {},
      translate: () => {},
      rotate: () => {},
      measureText: () => ({ width: 0 }),
      fillRect: (x: number, y: number, w: number, h: number) => void rects.push({ x, y, w, h }),
      strokeStyle: "",
      fillStyle: "",
      lineWidth: 0,
      font: "",
    } as unknown as CanvasRenderingContext2D;

    paintPlotPreview(ctx, d, layout, cam, { window, surfaceColor: "#000000" });

    // The first fill is the surrounding void, the second is the paper.
    const paper = rects[1];
    // A 12 × 12 window is SQUARE where the sheet is 3:2 — so a preview still
    // painting the sheet would fail on the aspect ratio alone.
    expect(paper.w).toBeCloseTo(paper.h, 6);
    expect(paper.w).toBeCloseTo(12 * cam.scale, 6);
  });
});
