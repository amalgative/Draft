import { describe, expect, test } from "vitest";
import { plotLayoutToPdf } from "./plotPdf";
import { deviceInk, pageStream } from "./pdfDeviceInk";
import { fitCamera, paintPlotPreview, plotPaperRect, paperToDevice } from "./plotCanvas";
import { CENTERED, type PlotPlacement } from "../../ui/common/plotCamera";
import { Drawing } from "../scene/drawing";
import { makeLine } from "../scene/entity";
import { PAPER_SIZES } from "../scene/layout";
import { pt, type Point } from "../geometry/vec";

/**
 * PLOT OFFSET and SCALE LINEWEIGHTS — the last two conventional plot controls
 * (decided 2026-08-12, asked with the alternatives beside each; the answer was
 * to build both).
 *
 * ⚠⚠ **Both are tested against the PICTURE as well as the FILE**, because both
 * change what a preview must show and this repo has now paid twice for a
 * preview that was a correct picture of a different plot — once as a blank page
 * when the paper control shipped, and once as a mirrored sheet that no test
 * could see. An offset the PDF honours and the preview centres would be the
 * same defect in a milder form.
 *
 * ⚠ Neither is reachable at actual size by accident: `scaleLineweights`
 * multiplies by `outputScale`, so it is a no-op at 1:1, and `placement`
 * defaults to centred.
 */

/** A 36 × 24 sheet with one line along its bottom edge. ⚠ Asymmetric. */
function sheeted() {
  const d = new Drawing("d1", "D");
  const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
  d.setActiveSpace(layout.id);
  d.add(makeLine(d.nextId(), pt(1, 1), pt(35, 1), d.activeLayer));
  return { d, layout };
}

const ARCH_A = PAPER_SIZES["ARCH-A"].size;
/** 36 → 12 wide: the width fits exactly and the height does not. */
const FIT = 1 / 3;

/** Every point the preview moved or drew to, in canvas pixels. */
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

/** Every stroke width the PDF set, in points. */
const widths = (stream: string): number[] =>
  [...stream.matchAll(/^([\d.]+) w$/gm)].map((m) => Number(m[1]));

describe("Plot offset — where on the paper the plot sits", () => {
  test("centred is still what a plot with no placement does", async () => {
    // ⚠ The regression guard for every plot ever made. `sheetOriginOnPage` grew
    // a parameter and `plotPdf` stopped spelling the arithmetic out; if those
    // disagree by so much as a rounding, this is where it shows.
    const { d, layout } = sheeted();
    const bare = deviceInk(
      await pageStream((await plotLayoutToPdf(d, layout, { paper: ARCH_A, outputScale: FIT })).bytes),
    );
    const explicit = deviceInk(
      await pageStream(
        (await plotLayoutToPdf(d, layout, { paper: ARCH_A, outputScale: FIT, placement: CENTERED }))
          .bytes,
      ),
    );
    expect(bare.length).toBeGreaterThan(1);
    expect(explicit).toEqual(bare);

    // 36 × 24 at 1:3 is 12 × 8 on 12 × 9 paper, so half an inch of margin top
    // and bottom: the line at sheet y = 1 lands at (9 − 8)/2 + 1/3 in.
    const y = Math.min(...bare.map((p) => p.y));
    expect(y).toBeCloseTo((0.5 + 1 / 3) * 72, 6);
  });

  test("an offset moves the plot by exactly that much, in paper units", async () => {
    const { d, layout } = sheeted();
    const placement: PlotPlacement = { centered: false, offsetX: 0.25, offsetY: 0.75 };
    const ink = deviceInk(
      await pageStream(
        (await plotLayoutToPdf(d, layout, { paper: ARCH_A, outputScale: FIT, placement })).bytes,
      ),
    );
    // Uncentred, the sheet's own minimum corner sits at the offset — so the
    // line at sheet (1, 1) lands at offset + 1 × FIT.
    const x = Math.min(...ink.map((p) => p.x));
    const y = Math.min(...ink.map((p) => p.y));
    expect(x).toBeCloseTo((0.25 + 1 / 3) * 72, 6);
    expect(y).toBeCloseTo((0.75 + 1 / 3) * 72, 6);
  });

  test("⚠⚠ the PICTURE moves with it, not only the file", async () => {
    const { d, layout } = sheeted();
    const placement: PlotPlacement = { centered: false, offsetX: 0.25, offsetY: 0.75 };
    const options = { paper: ARCH_A, outputScale: FIT, placement };
    const page = plotPaperRect(layout, options);
    const cam = fitCamera(page, 800, 600);

    const shown = painted(d, layout, cam, options);
    expect(shown.length, "the preview drew nothing").toBeGreaterThan(1);
    const ink = deviceInk(await pageStream((await plotLayoutToPdf(d, layout, options)).bytes));

    // Both expressed as a fraction across and up the PAGE, which is the only
    // frame the two share. ⚠ The canvas's Y points down; the page's points up.
    const paperTL = paperToDevice(cam, pt(page.min.x, page.max.y));
    const paperBR = paperToDevice(cam, pt(page.max.x, page.min.y));
    const acrossPreview = (x: number) => (x - paperTL.x) / (paperBR.x - paperTL.x);
    const upPreview = (y: number) => (paperBR.y - y) / (paperBR.y - paperTL.y);
    const acrossFile = (x: number) => x / (ARCH_A.width * 72);
    const upFile = (y: number) => y / (ARCH_A.height * 72);

    expect(acrossPreview(Math.min(...shown.map((p) => p.x)))).toBeCloseTo(
      acrossFile(Math.min(...ink.map((p) => p.x))),
      6,
    );
    expect(upPreview(Math.max(...shown.map((p) => p.y)))).toBeCloseTo(
      upFile(Math.min(...ink.map((p) => p.y))),
      6,
    );

    // ⚠ The vacuity guard: an offset of zero would satisfy the agreement above
    // just as well, so the plot must actually have MOVED off centre.
    const centred = deviceInk(
      await pageStream(
        (await plotLayoutToPdf(d, layout, { paper: ARCH_A, outputScale: FIT })).bytes,
      ),
    );
    expect(Math.min(...ink.map((p) => p.y))).not.toBeCloseTo(
      Math.min(...centred.map((p) => p.y)),
      3,
    );
  });

  test("⚠ a NaN offset does not place the sheet nowhere", async () => {
    // An empty number box is `NaN` on its way to being a number, and it reaches
    // the placement. Without the guard the whole sheet goes to `NaN` and the
    // page comes out blank with no error anywhere — the failure mode this
    // dialog exists to prevent, arriving through a keystroke.
    const { d, layout } = sheeted();
    const placement = { centered: false, offsetX: Number.NaN, offsetY: Number.NaN };
    const ink = deviceInk(
      await pageStream(
        (await plotLayoutToPdf(d, layout, { paper: ARCH_A, outputScale: FIT, placement })).bytes,
      ),
    );
    expect(ink.length).toBeGreaterThan(1);
    for (const p of ink) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
    }
  });
});

describe("Scale lineweights — off unless asked, and a no-op at 1:1", () => {
  test("OFF by default: a half-size plot keeps its true widths", async () => {
    const { d, layout } = sheeted();
    const full = widths(await pageStream((await plotLayoutToPdf(d, layout)).bytes));
    const half = widths(
      await pageStream((await plotLayoutToPdf(d, layout, { outputScale: 0.5 })).bytes),
    );
    expect(full.length).toBeGreaterThan(0);
    expect(half).toEqual(full);
  });

  test("ON: every width is multiplied by the output scale", async () => {
    const { d, layout } = sheeted();
    const full = widths(await pageStream((await plotLayoutToPdf(d, layout)).bytes));
    const scaled = widths(
      await pageStream(
        (await plotLayoutToPdf(d, layout, { outputScale: 0.5, scaleLineweights: true })).bytes,
      ),
    );
    expect(scaled.length).toBe(full.length);
    scaled.forEach((w, i) => expect(w).toBeCloseTo(full[i] * 0.5, 9));
    // ⚠ And it genuinely changed — a lineweight of zero would satisfy the above.
    expect(scaled[0]).toBeGreaterThan(0);
    expect(scaled[0]).not.toBeCloseTo(full[0], 6);
  });

  test("⚠⚠ at ACTUAL SIZE it is a no-op whichever way it is set", async () => {
    // The safety property. A drafter who leaves this on cannot thereby change a
    // 1:1 issue plot — the one plot whose weights somebody measures.
    const { d, layout } = sheeted();
    const off = widths(await pageStream((await plotLayoutToPdf(d, layout)).bytes));
    const on = widths(
      await pageStream((await plotLayoutToPdf(d, layout, { scaleLineweights: true })).bytes),
    );
    expect(on).toEqual(off);
  });

  test("⚠ the PREVIEW scales them too, so the picture is of this plot", () => {
    // Not a fraction-of-the-page comparison like the offset above: a lineweight
    // is a WIDTH, and the preview floors ink at one pixel. So this asserts the
    // relationship rather than an absolute, at a zoom where the floor is not
    // reached.
    const { d, layout } = sheeted();
    // ⚠⚠ A HEAVY layer, and the vacuity guard below is what demanded it. At the
    // default 0.25 mm every stroke in this preview lands under one pixel and is
    // floored, so "halved" and "unchanged" are the same number — the test
    // passed while measuring nothing, and said so.
    d.updateLayer("0", { lineweight: 2 });
    const cam = fitCamera(plotPaperRect(layout), 4000, 3000);
    const seen: number[] = [];
    const record = (options: Parameters<typeof paintPlotPreview>[4]) => {
      const ctx = {
        save: () => {},
        restore: () => {},
        beginPath: () => {},
        moveTo: () => {},
        lineTo: () => {},
        closePath: () => {},
        rect: () => {},
        stroke() {
          seen.push((this as unknown as { lineWidth: number }).lineWidth);
        },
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
      paintPlotPreview(ctx, d, layout, cam, options);
      const mine = [...seen];
      seen.length = 0;
      return mine;
    };

    const off = record({ outputScale: 0.5 });
    const on = record({ outputScale: 0.5, scaleLineweights: true });
    expect(off.length).toBeGreaterThan(0);
    expect(on.length).toBe(off.length);
    // Every width that was above the one-pixel floor halves.
    const above = off.filter((w) => w > 2.5);
    expect(above.length, "no stroke was above the hairline floor").toBeGreaterThan(0);
    off.forEach((w, i) => {
      if (w > 2.5) expect(on[i]).toBeCloseTo(w * 0.5, 6);
    });
  });
});
