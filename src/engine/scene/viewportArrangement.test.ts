import { describe, expect, it } from "vitest";
import {
  arrangeFour,
  arrangeThree,
  arrangeTwo,
  NO_MARGINS,
  printableArea,
  THREE_ARRANGEMENTS,
  type PaperRect,
} from "./viewportArrangement";
import { Layout } from "./layout";

/**
 * MVIEW's presets as pictures (added 2026-10-06). Each arrangement is checked
 * for the two things a drafter would notice: it TILES the area — no gap, no
 * overlap, nothing off the edge — and the LARGE window is where the word says.
 *
 * ⚠ The area is deliberately NOT square and NOT at the origin: a square at
 * (0,0) cannot tell a width from a height or a min from an offset, and every
 * transposition bug in a grid survives it (`a-fixture-that-cannot-distinguish`).
 */
const AREA: PaperRect = { minX: 10, minY: 5, maxX: 46, maxY: 29 }; // 36 × 24
const area = (r: PaperRect) => (r.maxX - r.minX) * (r.maxY - r.minY);

/** No two windows share any interior. */
function overlap(a: PaperRect, b: PaperRect): number {
  const w = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const h = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  return w > 0 && h > 0 ? w * h : 0;
}

function tiles(rects: readonly PaperRect[]): void {
  expect(rects.reduce((n, r) => n + area(r), 0)).toBeCloseTo(area(AREA), 9);
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i]!;
    expect(r.minX).toBeGreaterThanOrEqual(AREA.minX);
    expect(r.minY).toBeGreaterThanOrEqual(AREA.minY);
    expect(r.maxX).toBeLessThanOrEqual(AREA.maxX);
    expect(r.maxY).toBeLessThanOrEqual(AREA.maxY);
    for (let j = i + 1; j < rects.length; j++) expect(overlap(r, rects[j]!)).toBe(0);
  }
}

describe("⛔ every preset TILES the area — no gap, no overlap, nothing outside", () => {
  it.each(["Horizontal", "Vertical"] as const)("2 %s", (how) => tiles(arrangeTwo(AREA, how)));
  it.each(THREE_ARRANGEMENTS)("3 %s", (how) => tiles(arrangeThree(AREA, how)));
  it("4", () => tiles(arrangeFour(AREA)));
});

describe("⛔ each window is where the conventional word puts it", () => {
  it("2 Vertical is side by side (a vertical divide); 2 Horizontal is one above the other", () => {
    expect(arrangeTwo(AREA, "Vertical")).toEqual([
      { minX: 10, maxX: 28, minY: 5, maxY: 29 },
      { minX: 28, maxX: 46, minY: 5, maxY: 29 },
    ]);
    // ⚠ Top FIRST — reading order — and paper Y runs UP.
    expect(arrangeTwo(AREA, "Horizontal")).toEqual([
      { minX: 10, maxX: 46, minY: 17, maxY: 29 },
      { minX: 10, maxX: 46, minY: 5, maxY: 17 },
    ]);
  });

  it("3 Right: the LARGE window is the right half, two stacked on the left, in reading order", () => {
    const [topLeft, large, bottomLeft] = arrangeThree(AREA, "Right");
    expect(large).toEqual({ minX: 28, maxX: 46, minY: 5, maxY: 29 });
    expect(topLeft).toEqual({ minX: 10, maxX: 28, minY: 17, maxY: 29 });
    expect(bottomLeft).toEqual({ minX: 10, maxX: 28, minY: 5, maxY: 17 });
  });

  it("3 Left: the large window is the LEFT half", () => {
    expect(arrangeThree(AREA, "Left")[0]).toEqual({ minX: 10, maxX: 28, minY: 5, maxY: 29 });
  });

  it("3 Above and Below: the large window spans the width, on top or underneath", () => {
    expect(arrangeThree(AREA, "Above")[0]).toEqual({ minX: 10, maxX: 46, minY: 17, maxY: 29 });
    expect(arrangeThree(AREA, "Below")[2]).toEqual({ minX: 10, maxX: 46, minY: 5, maxY: 17 });
  });

  it("3 Horizontal is three rows; 3 Vertical three columns", () => {
    expect(arrangeThree(AREA, "Horizontal").map((r) => r.maxX - r.minX)).toEqual([36, 36, 36]);
    expect(arrangeThree(AREA, "Vertical").map((r) => r.maxY - r.minY)).toEqual([24, 24, 24]);
  });

  it("4 is two by two, top row first", () => {
    const [a, b, c, d] = arrangeFour(AREA);
    expect([a!.minX, a!.minY]).toEqual([10, 17]);
    expect([b!.minX, b!.minY]).toEqual([28, 17]);
    expect([c!.minX, c!.minY]).toEqual([10, 5]);
    expect([d!.minX, d!.minY]).toEqual([28, 5]);
  });
});

describe("the printable area is inside the sheet's dashed line", () => {
  const sheet = new Layout("L", "Sheet", { width: 36, height: 24 });

  // ⚠⚠ 2026-10-19 ("Inside the dashed line") overturned 2026-10-06's "no
  // margins is the whole paper": a sheet with no margins is now the paper less
  // the hardware quarter inch. `sheetPrintableRect.test.ts` holds the rule.
  it("no margins is the paper less the hardware quarter inch — not the whole paper", () => {
    expect(printableArea(sheet, undefined, "inches")).toEqual({ minX: 0.25, minY: 0.25, maxX: 35.75, maxY: 23.75 });
    expect(printableArea(sheet, NO_MARGINS, "inches")).toEqual({ minX: 0.25, minY: 0.25, maxX: 35.75, maxY: 23.75 });
  });

  it("insets each side by its own margin, where every margin is wider than the hardware border", () => {
    expect(printableArea(sheet, { top: 1, right: 2, bottom: 3, left: 4 }, "inches")).toEqual({
      minX: 4,
      minY: 3,
      maxX: 34,
      maxY: 23,
    });
  });

  it("⛔ margins that leave nothing are NULL, never an inside-out rectangle", () => {
    expect(printableArea(sheet, { ...NO_MARGINS, left: 20, right: 16 }, "inches")).toBeNull();
    expect(printableArea(sheet, { ...NO_MARGINS, top: 30 }, "inches")).toBeNull();
  });
});
