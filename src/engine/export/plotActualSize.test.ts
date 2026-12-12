import { describe, expect, test } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see dxfR2000.test.ts
import { mkdirSync, writeFileSync } from "node:fs";
import { PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { plotLayoutToPdf, pageSizePoints } from "./plotPdf";
import { Drawing } from "../scene/drawing";
import { makeLine, makeText } from "../scene/entity";
import { PAPER_SIZES } from "../scene/layout";
import { pt } from "../geometry/vec";

/**
 * ⚠⚠ **A PLOT IS DIMENSIONALLY EXACT, MEASURED IN THE FILE.**
 *
 * This is the gate `PLOT_SESSION_PROMPT.md` (removed 2026-10-27; in git history) asks for, and the reason it exists
 * is that nothing else in either repo had ever measured a plotted sheet — the
 * claim "Draft never rescales" was read off source code, which is not the same
 * as being true.
 *
 * An AEC drawing is measured off the paper. A print that has been silently
 * rescaled **still looks right**: the geometry is in proportion, the title block
 * is in the corner, and a takeoff done off it is wrong by a percentage nobody
 * can see. So the assertions here are on POINTS — 72 to the inch, PDF's own
 * unit — rather than on ratios, because a ratio is preserved by exactly the
 * rescaling this is meant to catch.
 *
 * ⚠ **What this does NOT cover: the printer driver.** A driver set to "fit to
 * printable area" rescales a perfectly exact PDF, and that is where a silent
 * rescale most often actually happens. This pins the software chain up to the
 * file; a ruler on paper is still owed.
 */

/** The page's content stream, decoded. */
async function streamOf(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const contents = doc.getPage(0).node.Contents() as unknown as {
    size(): number;
    get(i: number): unknown;
  };
  let text = "";
  for (let i = 0; i < contents.size(); i++) {
    const s = doc.context.lookup(contents.get(i) as never);
    const raw =
      s instanceof PDFRawStream
        ? decodePDFRawStream(s).decode()
        : (s as unknown as { getContents(): Uint8Array }).getContents();
    text += new TextDecoder().decode(raw);
  }
  return text;
}

/**
 * The length in POINTS of the one straight line on the sheet.
 *
 * ⚠ Read out of `x y m  x y l`, which is the path the stroke sink emits. Measur-
 * ing the drawn coordinates rather than trusting the inputs is the whole point:
 * every intermediate step — paper units, the page transform, the Y flip — is
 * between the drawing and these two numbers.
 */
function drawnLengthPoints(stream: string): number {
  const m = /([\d.-]+)\s+([\d.-]+)\s+m\s+([\d.-]+)\s+([\d.-]+)\s+l/.exec(stream);
  if (!m) throw new Error("no line was drawn — the fixture proves nothing");
  const [x1, y1, x2, y2] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  return Math.hypot(x2 - x1, y2 - y1);
}

const POINTS_PER_INCH = 72;
const POINTS_PER_MM = 72 / 25.4;

/**
 * ⚠⚠ **WRITTEN FOR `npm run pdf:oracle`, WHICH READS IT WITH SOMEBODY ELSE'S
 * CODE.** Everything in this file measures the plot with `pdf-lib` — the same
 * library that WROTE it — so it can only ever prove that Draft's writer agrees
 * with Draft's reader. That is the mistake `dxf:oracle` exists to avoid, and
 * the PDF was the last export with no independent reader at all.
 *
 * The sample is a sheet carrying ONE line of a known length. Poppler renders it
 * at a stated DPI and the oracle counts pixels, which exercises the content
 * stream through a completely separate implementation — a page that declares
 * the right size and draws the wrong length fails there and nowhere here.
 *
 * ⚠ Written by the SUITE and audited by a separate command, on `dxf:oracle`'s
 * reasoning: the oracle needs poppler, and a suite that fails without it is one
 * somebody disables.
 */
// ⚠ The gate sets this to a directory of its own run; see `tools/gate.mjs`.
// @ts-expect-error no @types/node in this app tsconfig — vitest runs it, tsc cannot see `process`
const PDF_SAMPLE_DIR = (process.env.AMDR_PDF_SAMPLES as string | undefined) || "/tmp/amdr-pdf-samples";

describe("the sample the independent reader audits", () => {
  test("leaves a plotted sheet on disk for `npm run pdf:oracle`", async () => {
    const d = new Drawing("d", "D");
    const layout = d.addLayout("Sheet 1", PAPER_SIZES["ANSI-A"].size);
    d.setActiveSpace(layout.id);
    // ⚠ Axis-aligned and a whole number of inches, so the oracle can measure it
    // from a raster without trigonometry or sub-pixel argument.
    d.add(makeLine(d.nextId(), pt(1, 1), pt(9, 1), d.activeLayer));
    const { bytes } = await plotLayoutToPdf(d, layout);

    mkdirSync(PDF_SAMPLE_DIR, { recursive: true });
    writeFileSync(`${PDF_SAMPLE_DIR}/actual-size.pdf`, bytes);
    // ⚠ The manifest is what lets the oracle check the LENGTH rather than only
    // the page: the expectation travels with the sample instead of being
    // duplicated in the tool, where the two could drift apart.
    writeFileSync(
      `${PDF_SAMPLE_DIR}/actual-size.json`,
      JSON.stringify({ pageInches: [11, 8.5], lineInches: 8, orientation: "horizontal" }, null, 1),
    );
    expect(bytes.length).toBeGreaterThan(500);
  });

  /**
   * §8.2's per-run formatting, for `npm run pdf:oracle` to audit as INK.
   *
   * ⚠⚠ **A PAIR, because "this word came out bold" is not a property of one
   * sheet.** The oracle renders both and requires the run sheet to lay down
   * measurably more ink than its control; a plot that dropped the run entirely
   * -- which is what Draft did until 2026-09-09, silently -- makes the two
   * identical and the ratio 1.00.
   *
   * ⚠ This exists because the suite's own PDF assertions read the content
   * stream with `pdf-lib`, **the library that wrote it**. They can prove Draft
   * selected a bold font resource; only a renderer that owes Draft nothing can
   * say the glyphs came out heavier.
   *
   * ⚠⚠ And it widens a sample set that was ONE sheet carrying ONE line. That is
   * the shape `dxf:oracle` was corrected for on 2026-09-08 -- *"a sample that
   * had never contained the construct"* -- where eight entities with no
   * attributes, no MTEXT and no non-CONTINUOUS linetype hid a defect per
   * construct once added. **An oracle is only as good as what it is pointed
   * at.**
   */
  test("leaves a BOLD-RUN sheet and its control for the oracle to compare", async () => {
    const sheet = async (runs?: { from: number; to: number; bold: boolean }[]) => {
      const d = new Drawing("d", "D");
      const layout = d.addLayout("Sheet 1", PAPER_SIZES["ANSI-A"].size);
      d.setActiveSpace(layout.id);
      // ⚠ Large, and most of the sheet's ink, so the ratio is dominated by the
      // formatted text rather than by whatever else is on the page.
      const t = makeText(d.nextId(), pt(1, 4), "NOT FOR CONSTRUCTION", 0.6, d.activeLayer);
      d.add(runs ? { ...t, runs } : t);
      return (await plotLayoutToPdf(d, layout)).bytes;
    };

    mkdirSync(PDF_SAMPLE_DIR, { recursive: true });
    writeFileSync(`${PDF_SAMPLE_DIR}/runs-control.pdf`, await sheet());
    writeFileSync(
      `${PDF_SAMPLE_DIR}/runs-control.json`,
      JSON.stringify({ pageInches: [11, 8.5] }, null, 1),
    );

    const bold = await sheet([{ from: 0, to: 20, bold: true }]);
    writeFileSync(`${PDF_SAMPLE_DIR}/runs-bold.pdf`, bold);
    writeFileSync(
      `${PDF_SAMPLE_DIR}/runs-bold.json`,
      JSON.stringify(
        {
          pageInches: [11, 8.5],
          // ⚠ Measured at 1.49x on 2026-09-09. The floor is well under it so
          // anti-aliasing cannot trip it, and well over 1.0 so two sheets in the
          // same face cannot pass it.
          inkMoreThan: { sample: "runs-control.pdf", ratio: 1.15 },
        },
        null,
        1,
      ),
    );
    expect(bold.length).toBeGreaterThan(500);
  });
});

describe("an imperial sheet", () => {
  /** An ARCH-D sheet carrying one line of a known length, in paper inches. */
  async function plotted(lengthInches: number) {
    const d = new Drawing("d", "D");
    const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    d.setActiveSpace(layout.id);
    d.add(makeLine(d.nextId(), pt(2, 2), pt(2 + lengthInches, 2), d.activeLayer));
    const { bytes } = await plotLayoutToPdf(d, layout);
    return { bytes, layout };
  }

  test("⚠⚠ the PAGE is the sheet, to the point", async () => {
    // 36 × 24 inches at 72 points to the inch. Not "about" — a page half a
    // percent out is a page that measures wrong with a scale rule and looks
    // perfect on screen.
    const { bytes, layout } = await plotted(10);
    const doc = await PDFDocument.load(bytes);
    const page = doc.getPage(0);
    expect(page.getWidth()).toBe(36 * POINTS_PER_INCH);
    expect(page.getHeight()).toBe(24 * POINTS_PER_INCH);
    // ⚠ And the size a caller is TOLD agrees with the size written, or a plot
    // dialog would report one page while writing another.
    expect(pageSizePoints(layout)).toEqual({ width: page.getWidth(), height: page.getHeight() });
  });

  test("⚠⚠ a ten-inch line measures ten inches", async () => {
    const { bytes } = await plotted(10);
    expect(drawnLengthPoints(await streamOf(bytes))).toBeCloseTo(10 * POINTS_PER_INCH, 9);
  });

  test("⚠ and a one-inch line measures one inch — the scale is not merely consistent", async () => {
    /**
     * The guard that matters most here. A pipeline scaled by a constant passes
     * any single-length check: ten inches coming out as 720 points is also what
     * a 2× error on a five-inch line looks like. Two different lengths through
     * the same pipeline can only both be right if the factor is exactly 1.
     */
    const { bytes } = await plotted(1);
    expect(drawnLengthPoints(await streamOf(bytes))).toBeCloseTo(POINTS_PER_INCH, 9);
  });
});

describe("a metric sheet", () => {
  test("⚠⚠ a hundred millimetres measures a hundred millimetres", async () => {
    // The unit chain is the thing most likely to be wrong in only one place, and
    // an imperial-only gate would never touch it.
    const d = new Drawing("d", "D");
    const layout = d.addLayout("Sheet 1", PAPER_SIZES.ISO_A3.size);
    d.setActiveSpace(layout.id);
    d.add(makeLine(d.nextId(), pt(20, 20), pt(120, 20), d.activeLayer));
    const { bytes } = await plotLayoutToPdf(d, layout, { pointsPerPaperUnit: POINTS_PER_MM });

    const doc = await PDFDocument.load(bytes);
    expect(doc.getPage(0).getWidth()).toBeCloseTo(420 * POINTS_PER_MM, 9);
    expect(doc.getPage(0).getHeight()).toBeCloseTo(297 * POINTS_PER_MM, 9);
    expect(drawnLengthPoints(await streamOf(bytes))).toBeCloseTo(100 * POINTS_PER_MM, 9);
  });
});

describe("a WINDOWED plot", () => {
  test("⚠⚠ crops rather than rescaling — the page shrinks and the line does not", async () => {
    /**
     * §13.1a says a window makes the PAGE the window, at the same scale. That is
     * the one place a plot could quietly become a fit: cropping to a smaller
     * page and scaling the contents up to fill it would look entirely reasonable
     * and would put every dimension out.
     */
    const d = new Drawing("d", "D");
    const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    d.setActiveSpace(layout.id);
    d.add(makeLine(d.nextId(), pt(2, 2), pt(12, 2), d.activeLayer));
    const { bytes } = await plotLayoutToPdf(d, layout, {
      window: { min: pt(0, 0), max: pt(18, 12) },
    });

    const doc = await PDFDocument.load(bytes);
    expect(doc.getPage(0).getWidth(), "the window did not become the page").toBe(
      18 * POINTS_PER_INCH,
    );
    // ⚠ The LINE is untouched: same ten inches, on half the paper.
    expect(drawnLengthPoints(await streamOf(bytes))).toBeCloseTo(10 * POINTS_PER_INCH, 9);
  });
});

/**
 * ⚠⚠ **The PAPER selector — the option that lets a plot be dimensionally wrong
 * for the first time** (added 2026-08-12).
 *
 * Until it existed the page WAS the sheet, so Draft could not rescale at all.
 * Everything above measures that property; these measure that the new option
 * does not quietly take it away.
 */
describe("plotting onto paper that is not the sheet", () => {
  const ARCH_D_IN = { width: 36, height: 24 };
  const A4_IN = { width: 11.69, height: 8.27 };

  /** An ARCH-D sheet with a ten-inch line, plotted with the given options. */
  async function plotted(options: Parameters<typeof plotLayoutToPdf>[2]) {
    const d = new Drawing("d", "D");
    const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    d.setActiveSpace(layout.id);
    d.add(makeLine(d.nextId(), pt(2, 2), pt(12, 2), d.activeLayer));
    return plotLayoutToPdf(d, layout, options);
  }

  test("⚠⚠ paper THE SAME as the sheet at 1:1 changes nothing at all", async () => {
    // The guard that makes the whole option safe: the default path and the
    // explicit path must produce the same page and the same geometry, or every
    // measurement above stops describing what a drafter actually gets.
    const plain = await plotted({});
    const explicit = await plotted({ paper: ARCH_D_IN, outputScale: 1 });
    const doc = await PDFDocument.load(explicit.bytes);
    expect(doc.getPage(0).getWidth()).toBe(36 * POINTS_PER_INCH);
    expect(drawnLengthPoints(await streamOf(explicit.bytes))).toBeCloseTo(
      drawnLengthPoints(await streamOf(plain.bytes)),
      9,
    );
  });

  test("⚠⚠ a bigger sheet FITTED onto A4 is honestly smaller — not secretly", async () => {
    // Fit is allowed and is never the default. What matters is that the output
    // is genuinely at the reduced size: a "fit" that wrote a full-size page
    // would be the lie in the other direction.
    const factor = Math.min(A4_IN.width / 36, A4_IN.height / 24);
    const { bytes } = await plotted({ paper: A4_IN, outputScale: factor });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPage(0).getWidth()).toBeCloseTo(A4_IN.width * POINTS_PER_INCH, 6);
    // The ten-inch line is now ten inches × the factor, and nothing else.
    expect(drawnLengthPoints(await streamOf(bytes))).toBeCloseTo(
      10 * POINTS_PER_INCH * factor,
      6,
    );
  });

  test("⚠⚠ at ACTUAL size on bigger paper the geometry does not grow — it centres", async () => {
    /**
     * The case a careless implementation gets wrong by scaling to fill. A sheet
     * plotted at actual size onto larger paper must measure the same as it did
     * on its own paper; only its POSITION changes.
     */
    const big = { width: 48, height: 36 };
    const { bytes } = await plotted({ paper: big, outputScale: 1 });
    const stream = await streamOf(bytes);
    expect(drawnLengthPoints(stream), "the drawing grew to fill the paper").toBeCloseTo(
      10 * POINTS_PER_INCH,
      9,
    );

    // ⚠ Centred: half the surplus on each side. A corner placement reads as a
    // plot that went wrong rather than as a decision.
    const m = /([\d.-]+)\s+([\d.-]+)\s+m/.exec(stream)!;
    const expectedX = (2 + (48 - 36) / 2) * POINTS_PER_INCH;
    expect(Number(m[1]), "the sheet was not centred on the paper").toBeCloseTo(expectedX, 6);
  });
});
