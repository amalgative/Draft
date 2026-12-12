import { afterEach, describe, expect, it } from "vitest";
import {
  RASTER_SCALE_BAND,
  forgetUnderlayRaster,
  setUnderlayPainter,
  underlayPaint,
  type PagePaint,
} from "./underlayRaster";
import type { UnderlayEntity } from "../scene/entity";

/**
 * How often a zoom re-rasterises the page.
 *
 * ⚠⚠ **This was going to be checked by watching the screen, and it cannot be.**
 * The plan for §7.5b's driving pass predicted the band's behaviour and left it
 * to a zoom-and-look pass, which is the wrong instrument twice over: a cache hit
 * and a re-render at a 4% different scale are **indistinguishable in a
 * screenshot**, and the run that would have tried it blanked. A counting painter
 * answers the question directly, so the prediction stops being unmeasured.
 *
 * ⚠ **The band is the whole point of the cache.** Rasterising a page costs far
 * more than blitting one, and a continuous zoom asks for a new scale on every
 * animation frame — so `underlayPaint` tolerates a 5% difference and stretches
 * the paint it has. Without a band the cache never hits during the one gesture
 * that needs it most.
 *
 * ## ⚠⚠ The band is RELATIVE, and it is not symmetric
 *
 * `closeEnough` divides the difference by `Math.max(a, b)`, so the tolerance is
 * a proportion rather than a number of pixels — a drawing zoomed to 10000× and
 * one at 0.01× get the same treatment, which is the property an absolute epsilon
 * would silently lose. **The asymmetry falls out of the same line**: zooming OUT
 * by the band exactly reaches the boundary, while zooming IN by it stays
 * comfortably inside, because the larger scale is the divisor. Both edges are
 * derived from the constant below rather than written as literals, so changing
 * `RASTER_SCALE_BAND` moves the test with it instead of leaving it asserting a
 * width the code no longer has.
 */

const paint = (): PagePaint => ({ width: 256, height: 128 }) as unknown as PagePaint;

const entity = (): UnderlayEntity =>
  ({
    id: "u",
    layerId: "0",
    color: "#ffffff",
    lineweight: 0.25,
    linetype: "Continuous",
    type: "underlay",
    source: { path: "/plans/A-101.pdf", page: 3 },
    at: { x: 0, y: 0 },
    rotation: 0,
    scale: 1,
    size: { width: 40, height: 20 },
    fade: 0.5,
  }) as UnderlayEntity;

/** Installs a painter that counts, and returns the counter. */
function counting(): { calls: () => number; scales: number[] } {
  const scales: number[] = [];
  setUnderlayPainter((_s, scale) => {
    scales.push(scale);
    return paint();
  });
  return { calls: () => scales.length, scales };
}

afterEach(() => setUnderlayPainter(null));

/**
 * The largest zoom-IN ratio still served from cache. `|a-b| <= BAND*max(a,b)`
 * with `b = a(1+x)` gives `x <= BAND/(1-BAND)`.
 */
const IN_EDGE = RASTER_SCALE_BAND / (1 - RASTER_SCALE_BAND);

describe("⚠ the instrument can see both answers", () => {
  it("a repeat at the SAME scale does not ask again", () => {
    const c = counting();
    const e = entity();
    underlayPaint(e, 10);
    underlayPaint(e, 10);
    expect(c.calls()).toBe(1);
  });

  it("⚠⚠ a DIFFERENT entity does ask again — the counter is not stuck at one", () => {
    // Without this, every "asked once" below would pass on a painter that was
    // never called a second time for any reason at all.
    const c = counting();
    underlayPaint(entity(), 10);
    underlayPaint(entity(), 10);
    expect(c.calls()).toBe(2);
  });
});

describe("⚠⚠ what a zoom costs", () => {
  it("a small zoom IN is served from the cache", () => {
    const c = counting();
    const e = entity();
    underlayPaint(e, 10);
    underlayPaint(e, 10 * (1 + IN_EDGE * 0.9));
    expect(c.calls()).toBe(1);
  });

  it("a small zoom OUT is served from the cache", () => {
    const c = counting();
    const e = entity();
    underlayPaint(e, 10);
    underlayPaint(e, 10 * (1 - RASTER_SCALE_BAND * 0.9));
    expect(c.calls()).toBe(1);
  });

  it("⚠⚠ a zoom beyond the band re-rasterises, at the NEW scale", () => {
    // The half that matters for sharpness: past the band the page must be asked
    // for again at the scale actually being drawn, or §7.5b's trade inverts and
    // a zoomed-in page is a stretched blur.
    const c = counting();
    const e = entity();
    underlayPaint(e, 10);
    underlayPaint(e, 10 * (1 + IN_EDGE * 1.1));
    expect(c.calls()).toBe(2);
    expect(c.scales[1]).toBeCloseTo(10 * (1 + IN_EDGE * 1.1), 9);
  });

  it("⚠ the far edge of the band is INCLUSIVE, on both sides", () => {
    // Stated because it is the one place a `<` for a `<=` would change nothing
    // a screenshot could show and nothing a rounder test would catch.
    for (const ratio of [1 - RASTER_SCALE_BAND, 1 + IN_EDGE]) {
      const c = counting();
      const e = entity();
      underlayPaint(e, 10);
      underlayPaint(e, 10 * ratio);
      expect(c.calls(), `ratio ${ratio} fell outside the band`).toBe(1);
      setUnderlayPainter(null);
    }
  });
});

describe("⚠⚠ and it costs the same at every zoom, because the band is a PROPORTION", () => {
  // plan.md §3.1's rule applied to the cache: a drawing in millimetres and the
  // same drawing in metres must behave alike. An absolute epsilon here would
  // make a large-scale drawing re-rasterise on every frame and a small-scale one
  // never re-rasterise at all — and both failures are invisible on screen.
  //
  // ⚠⚠ **SCALE 1 IS A COINCIDENCE POINT AND MUST NOT BE THE ONLY CASE.**
  // Dropping `* Math.max(a, b)` — making the band absolute — was mutated in, and
  // it killed the 0.01, 100 and 10000 cases while **scale 1 passed happily**:
  // there, an absolute 0.05 and a relative 5% are the same number, so the two
  // implementations are indistinguishable. A test written at the one scale
  // anybody would reach for first would have proved nothing at all. The list
  // below spans six orders of magnitude for that reason, and shortening it to a
  // "representative" case puts the blindness straight back.
  //
  // ⚠ The two ends fail for OPPOSITE reasons, which is why both are needed: at
  // 0.01 an absolute band never misses, so the re-rasterise half never fires; at
  // 10000 it never hits, so the cache half never fires.
  for (const base of [0.01, 1, 100, 10000]) {
    it(`at scale ${base}: inside the band hits, outside it misses`, () => {
      const hit = counting();
      const a = entity();
      underlayPaint(a, base);
      underlayPaint(a, base * (1 + IN_EDGE * 0.9));
      expect(hit.calls(), `scale ${base} re-rasterised inside the band`).toBe(1);

      setUnderlayPainter(null);
      const miss = counting();
      const b = entity();
      underlayPaint(b, base);
      underlayPaint(b, base * (1 + IN_EDGE * 1.1));
      expect(miss.calls(), `scale ${base} did not re-rasterise outside it`).toBe(2);
    });
  }
});

describe("⚠ a page that cannot be produced is not re-attempted every frame", () => {
  it("a null paint is CACHED, not asked for again at the same scale", () => {
    // Stated in `underlayPaint`'s comment and untested until now. A file that
    // will not read is asked for on every animation frame if this is wrong,
    // which is a stall rather than a wrong pixel — nothing on screen says so.
    let calls = 0;
    setUnderlayPainter(() => {
      calls++;
      return null;
    });
    const e = entity();
    expect(underlayPaint(e, 10)).toBeNull();
    expect(underlayPaint(e, 10)).toBeNull();
    expect(calls).toBe(1);
  });

  it("⚠ and forgetting the raster does ask again — the null is not permanent", () => {
    // The other direction, and the one a RELOAD depends on. A cached null that
    // survived `forgetUnderlayRaster` would make a restored file stay blank.
    let calls = 0;
    setUnderlayPainter(() => {
      calls++;
      return null;
    });
    const e = entity();
    underlayPaint(e, 10);
    forgetUnderlayRaster(e);
    underlayPaint(e, 10);
    expect(calls).toBe(2);
  });
});
