import { describe, expect, test } from "vitest";
import { plotLayoutToPdf } from "./plotPdf";
import { deviceInk, pageStream } from "./pdfDeviceInk";
import { fitCamera, paintPlotPreview, plotPaperRect } from "./plotCanvas";
import { Drawing } from "../scene/drawing";
import { makeLine, makeText } from "../scene/entity";
import { pt, type Point } from "../geometry/vec";

/**
 * WHICH WAY UP a plotted sheet comes out.
 *
 * ⚠⚠ **The PDF sink mirrored every stroke and fill about the middle of the
 * sheet, and shipped that way.** `drawSvgPath` draws in a Y-DOWN frame anchored
 * at the top of the page; the sink handed it Y-UP page coordinates on a comment
 * claiming the top anchor "cancels" the flip. It does not — it performs it.
 *
 * Measured on a 10 × 10 in sheet carrying one line at y = 8: the content stream
 * held 576, the right number, and the ink landed 144 pt from the bottom instead
 * of 576. The PREVIEW put the same line 141.6 px from the top of a 600 px
 * canvas — the right way up. **The picture and the file disagreed about which
 * way up the drawing goes.**
 *
 * ⚠⚠ **Nothing in the suite could fail.** Three separate reasons, and each one
 * is a lesson this repo already had:
 *
 * 1. **`plotPaperPlacement.test.ts`'s fixture is an X** — two lines corner to
 *    corner, which is INVARIANT under a vertical mirror. "A test whose fixture
 *    is more convenient than the app is a test of the fixture", in the very file
 *    that records the sentence.
 * 2. **Every assertion there is on EXTENTS and CENTRES**, and a mirror moves
 *    neither.
 * 3. **Every reader in the suite took the stream's RAW numbers**, which are
 *    meaningless without the CTM in force where they appear. The file held the
 *    right number in the wrong frame, and comparing numbers cannot see that.
 *
 * So this file is deliberately the opposite of all three: an ASYMMETRIC sheet,
 * assertions about WHERE a specific mark is rather than how big the ink is, and
 * `deviceInk`, which applies the CTM the way a viewer does.
 *
 * ⚠ It also pins TEXT against GEOMETRY. Text was never mirrored — `drawText`
 * concatenates its own matrix in the page's Y-up space — so a plotted sheet came
 * out with its geometry upside down and its notes the right way up, each at the
 * other end of the paper from the thing it labelled.
 */

const SHEET = { width: 10, height: 10 };

/**
 * ⚠ A mark ONLY in the top half, and one ONLY on the left.
 *
 * Asymmetric in BOTH axes on purpose: a vertical mirror is the defect that
 * shipped, and a fixture that only breaks the Y symmetry would let its mirror
 * image in X through the same way the X fixture let this one through.
 */
function marked() {
  const d = new Drawing("d1", "D");
  const layout = d.addLayout("S", SHEET);
  d.setActiveSpace(layout.id);
  // Horizontal, high up: y = 8 of 10.
  d.add(makeLine(d.nextId(), pt(2, 8), pt(8, 8), d.activeLayer));
  // Vertical, hard left: x = 1 of 10.
  //
  // ⚠⚠ y = 5..6, NOT 2..4. With marks at y=8 and y=2..4 the sheet's EXTENT is
  // 2..8 on a 10-tall sheet — which is its own mirror image, so the
  // picture-against-file test below passed against the mirrored sink even with
  // an asymmetric fixture. Measured: reverting the fix failed three of the four
  // tests here and not that one. The extent must be asymmetric too: 5..8
  // mirrors to 2..5.
  d.add(makeLine(d.nextId(), pt(1, 5), pt(1, 6), d.activeLayer));
  return { d, layout };
}

/** Every point the preview moved or drew to, in canvas pixels (Y DOWN). */
function painted(
  drawing: Drawing,
  layout: ReturnType<Drawing["addLayout"]>,
  cam: Parameters<typeof paintPlotPreview>[3],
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
  paintPlotPreview(ctx, drawing, layout, cam, {});
  return points;
}

describe("⚠⚠ a plotted sheet comes out the right way up", () => {
  test("a line in the TOP half of the sheet is in the TOP half of the page", async () => {
    const { d, layout } = marked();
    const ink = deviceInk(await pageStream((await plotLayoutToPdf(d, layout)).bytes));
    // The vacuity guard. Every assertion below is satisfied by an empty page.
    expect(ink.length, "nothing was drawn at all").toBeGreaterThan(3);

    const pageH = SHEET.height * 72;
    // Sheet y = 8 of 10 → 576 pt UP from the page's bottom edge.
    const horizontals = ink.filter((p) => Math.abs(p.x - 144) < 1 || Math.abs(p.x - 576) < 1);
    expect(horizontals.length, "the horizontal mark is missing").toBeGreaterThan(0);
    for (const p of horizontals) {
      expect(p.y, "the mark at sheet y=8 must plot 576 pt up, not 144").toBeCloseTo(576, 6);
    }
    // Stated the blunt way as well, because the arithmetic above is easy to
    // mis-read and "it is above the middle" is the whole claim.
    expect(Math.max(...ink.map((p) => p.y))).toBeGreaterThan(pageH / 2);
  });

  test("a line on the LEFT of the sheet is on the LEFT of the page", async () => {
    // The X axis was never wrong — which is exactly why it belongs here. A
    // "fix" that flipped the whole page would satisfy the test above.
    const { d, layout } = marked();
    const ink = deviceInk(await pageStream((await plotLayoutToPdf(d, layout)).bytes));
    const verticals = ink.filter((p) => Math.abs(p.y - 360) < 1 || Math.abs(p.y - 432) < 1);
    expect(verticals.length, "the vertical mark is missing").toBeGreaterThan(0);
    for (const p of verticals) {
      expect(p.x, "the mark at sheet x=1 must plot 72 pt across").toBeCloseTo(72, 6);
    }
  });

  test("⚠⚠ the PICTURE and the FILE agree about which way up it goes", async () => {
    /**
     * The seam itself. Both are downstream of one walk, so the walk cannot be
     * the thing that differs — only the two sinks' idea of where the paper's
     * top is, which is decided twice and was decided differently.
     */
    const { d, layout } = marked();
    const ink = deviceInk(await pageStream((await plotLayoutToPdf(d, layout)).bytes));

    const cam = fitCamera(plotPaperRect(layout), 800, 600);
    const shown = painted(d, layout, cam);
    expect(shown.length, "the preview drew nothing").toBeGreaterThan(3);

    const pageH = SHEET.height * 72;
    /** How far UP the page a point is, 0 at the bottom edge and 1 at the top. */
    const upFile = (y: number) => y / pageH;
    // ⚠ The canvas's Y points DOWN, so "up the page" is measured from its
    // maximum. Comparing the two raw numbers compares a page with its mirror —
    // which is precisely the confusion under test, so it is spelled out.
    const top = Math.min(...shown.map((p) => p.y));
    const bottom = Math.max(...shown.map((p) => p.y));
    const upPreview = (y: number) => (bottom - y) / (bottom - top);

    const fileTop = upFile(Math.max(...ink.map((p) => p.y)));
    const fileBottom = upFile(Math.min(...ink.map((p) => p.y)));
    expect(upPreview(top)).toBeCloseTo(1, 6);
    expect(upPreview(bottom)).toBeCloseTo(0, 6);

    // The topmost ink in the picture is the topmost ink in the file, and the
    // sheet is asymmetric so those are genuinely different marks.
    expect(fileTop).toBeCloseTo(0.8, 6);
    expect(fileBottom).toBeCloseTo(0.5, 6);
  });

  test("⚠ TEXT and GEOMETRY are the right way up as EACH OTHER", async () => {
    /**
     * The half that made the defect look like a rendering quirk rather than a
     * mirror: text was never flipped, so a plotted sheet had its notes at one
     * end of the paper and the geometry they labelled at the other.
     */
    const d = new Drawing("d1", "D");
    const layout = d.addLayout("S", SHEET);
    d.setActiveSpace(layout.id);
    d.add(makeLine(d.nextId(), pt(2, 8), pt(8, 8), d.activeLayer));
    d.add(makeText(d.nextId(), pt(2, 8.3), "LABEL", 0.2, d.activeLayer, {}));

    const stream = await pageStream((await plotLayoutToPdf(d, layout)).bytes);
    const ink = deviceInk(stream);
    expect(ink.length, "the line is missing").toBeGreaterThan(1);
    const lineY = Math.max(...ink.map((p) => p.y));

    /**
     * The text's frame is concatenated as a matrix; its translation is where the
     * string starts on the page.
     *
     * ⚠ Taken as the matrix immediately preceding a `BT`, not by matching
     * `1 0 0 1 x y cm` anywhere — `drawSvgPath` emits its own anchor in exactly
     * that form, so a bare match picks up every stroke on the sheet and reports
     * the page's top edge as the label's position.
     */
    const lines = stream.split("\n").map((l) => l.trim());
    const texts: { x: number; y: number }[] = [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i] !== "BT") continue;
      for (let j = i - 1; j >= 0 && i - j < 6; j--) {
        const m = /^1 0 0 1 ([\d.]+) ([\d.]+) cm$/.exec(lines[j]);
        if (m) {
          texts.push({ x: Number(m[1]), y: Number(m[2]) });
          break;
        }
      }
    }
    expect(texts.length, "the label is missing").toBeGreaterThan(0);
    const labelY = Math.max(...texts.map((p) => p.y));

    // The label sits 0.3 in ABOVE its line on the sheet, so it must sit above it
    // on the page too — and within an inch of it, not eight inches away.
    expect(labelY).toBeGreaterThan(lineY);
    expect(labelY - lineY).toBeLessThan(72);
  });
});
