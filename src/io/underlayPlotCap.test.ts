import { describe, expect, test } from "vitest";
import { fitToPlotCap, PLOT_TARGET_DPI, requestKey } from "./underlayPlot";
import { PLOT_RASTER_PIXELS } from "../engine/export/plotGeometry";

/**
 * The plot raster's clamp arithmetic.
 *
 * ⚠⚠ **This is the ONLY part of `underlayPlot.ts` this suite can reach** — the
 * rest needs a canvas and pdf.js, and is gated by `tools/webkitProbe.py`
 * instead. The clamp was pulled out as a pure function precisely so the square
 * root would be watchable, because it is the part most likely to be wrong.
 */
const px = (mm: number, dpi: number) => (mm / 25.4) * dpi;

describe("a page is clamped by AREA, and says what it reached", () => {
  test("⚠ A1 at 300 dpi does not clamp — 69.7 Mpx, under the cap", () => {
    const fit = fitToPlotCap(841, 594, px(1, 300));
    expect(fit.clamped).toBe(false);
    expect(fit.dpi).toBe(PLOT_TARGET_DPI);
  });

  test("⚠ ARCH D at 300 dpi does not clamp — 77.8 Mpx", () => {
    expect(fitToPlotCap(914, 610, px(1, 300)).clamped).toBe(false);
  });

  test("⚠⚠ A1 at 600 dpi clamps, and the reported dpi is what was REACHED", () => {
    // 278.7 Mpx, which is past the measured 268 Mpx canvas ceiling as well as
    // the cap — the case that is genuinely impossible rather than merely large.
    const fit = fitToPlotCap(841, 594, px(1, 600));
    expect(fit.clamped).toBe(true);
    expect(fit.dpi).toBeLessThan(600);
    // Reported from the factor used, never from the request.
    expect(fit.dpi).toBeGreaterThan(0);
  });

  test("⚠⚠ the clamped result lands ON the cap, not far under it", () => {
    // The square-root guard. Clamping each SIDE by the area ratio would land at
    // the cap squared — a page rendered far softer than it could have been, with
    // nothing to show that it happened.
    const fit = fitToPlotCap(841, 594, px(1, 600));
    const pixels = 841 * fit.used * (594 * fit.used);
    expect(pixels).toBeGreaterThan(PLOT_RASTER_PIXELS * 0.98);
    expect(pixels).toBeLessThanOrEqual(PLOT_RASTER_PIXELS * 1.001);
  });

  test("a page exactly at the cap is not clamped", () => {
    const side = Math.sqrt(PLOT_RASTER_PIXELS);
    const fit = fitToPlotCap(side, side, 1);
    expect(fit.clamped).toBe(false);
  });

  test("⚠ the dpi is proportional to the linear factor, not the area one", () => {
    // Four times the area is half the dpi. Reporting the area ratio would tell a
    // drafter 75 where the page reached 150.
    const one = fitToPlotCap(841, 594, px(1, 300));
    const four = fitToPlotCap(841 * 2, 594 * 2, px(1, 300));
    expect(one.clamped).toBe(false);
    expect(four.clamped).toBe(true);
    expect(four.dpi).toBeCloseTo(Math.round(300 * Math.sqrt(PLOT_RASTER_PIXELS / (69.7e6 * 4))), -1);
  });
});

describe("a page is keyed by file, page AND scale", () => {
  const at = (path: string, page: number) =>
    ({ source: { path, page } }) as unknown as Parameters<typeof requestKey>[0];

  test("⚠⚠ the SCALE is part of the key — the ruling, in one assertion", () => {
    // The same survey in a key plan and a detail is two rasters, and neither can
    // serve the other without being wrong in it. A key on file and page alone
    // would silently reuse one and the detail view would be soft.
    expect(requestKey(at("s.pdf", 1), 1)).not.toBe(requestKey(at("s.pdf", 1), 0.01));
  });

  test("the common case is unchanged — one page at one scale is one key", () => {
    // A forty-sheet issue sharing a title-block scan still embeds it once,
    // because all forty resolve to the same triple.
    expect(requestKey(at("t.pdf", 2), 0.5)).toBe(requestKey(at("t.pdf", 2), 0.5));
  });

  test("different files and different pages are different keys", () => {
    expect(requestKey(at("a.pdf", 1), 1)).not.toBe(requestKey(at("b.pdf", 1), 1));
    expect(requestKey(at("a.pdf", 1), 1)).not.toBe(requestKey(at("a.pdf", 2), 1));
  });

  test("⚠ scales equal to six figures share a key — no raster twice for nothing", () => {
    expect(requestKey(at("s.pdf", 1), 0.5)).toBe(requestKey(at("s.pdf", 1), 0.5 + 1e-15));
  });

  test("⚠ and a difference that MATTERS still separates them", () => {
    // The teeth for the rounding above: too coarse and a real scale change would
    // collapse into a reused raster, which is what the key exists to stop.
    expect(requestKey(at("s.pdf", 1), 0.5)).not.toBe(requestKey(at("s.pdf", 1), 0.5001));
  });

  test("⚠ a path that looks like a joined key cannot forge another", () => {
    // The fields are joined, so the separator must not be forgeable from a path
    // — the delimiter hazard `src/bridge`'s consent store already met.
    expect(requestKey(at("s.pdf 1", 1), 1)).not.toBe(requestKey(at("s.pdf", 1), 1));
  });
});
