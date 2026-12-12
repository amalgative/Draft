import { afterEach, describe, expect, it } from "vitest";
import type { UnderlaySource } from "../engine/scene/underlay";
import {
  forgetUnderlayHostCaches,
  isRasterKeyFor,
  forgetUnderlaySource,
  onUnderlayPaintReady,
  openSheetOrReason,
} from "./underlayHost";

/**
 * §7.5b's RELOAD, which is the Underlays panel's Recheck.
 *
 * ⚠⚠ **The panel's Recheck was a lie before this existed.** `openSheetOrReason`
 * caches on the RESULT — deliberately, so a file that is missing is not re-read
 * from disk on every repaint — so a recheck that only cleared the panel's own
 * row would ask again and be handed the same remembered refusal about a file the
 * drafter had just put back.
 *
 * ⚠ **PROMISE IDENTITY is the instrument.** The host holds one promise per
 * `path page` and hands the same object back on a second ask, so "did it forget"
 * is observable without reaching into a private Map: a forgotten source produces
 * a NEW promise and a remembered one does not. Nothing here needs pdf.js —
 * headless, the loader answers null and every ask resolves to
 * `{ok: false, reason: "no-reader"}`, which is a real state and exactly the one
 * a build without a reader shows.
 */

const source = (path: string, page: number): UnderlaySource => ({ path, page });

afterEach(() => forgetUnderlayHostCaches());

describe("forgetting one underlay source", () => {
  it("hands back the SAME promise until it is forgotten", () => {
    // The property the forget exists to break. Without this holding, the test
    // below proves nothing — a host that never cached would pass it by accident.
    const a = source("/plans/A-101.pdf", 1);
    expect(openSheetOrReason(a)).toBe(openSheetOrReason(a));
  });

  it("⚠⚠ forgets the one it is given, and re-asks produce a NEW answer", () => {
    const a = source("/plans/A-101.pdf", 1);
    const first = openSheetOrReason(a);
    forgetUnderlaySource(a);
    expect(openSheetOrReason(a)).not.toBe(first);
  });

  it("⚠⚠ and leaves every OTHER source remembered", () => {
    // The half that makes it per-source. The blunt clear would pass the test
    // above and fail this one — and on a drawing with a slow or missing network
    // path, dropping twenty unrelated underlays is a visible stall caused by an
    // action that had nothing to do with them.
    const a = source("/plans/A-101.pdf", 1);
    const b = source("/plans/A-102.pdf", 1);
    const held = openSheetOrReason(b);
    openSheetOrReason(a);
    forgetUnderlaySource(a);
    expect(openSheetOrReason(b), "an unrelated source was dropped too").toBe(held);
  });

  it("⚠ page 1 and page 11 of one file are different SHEET entries", () => {
    // ⚠⚠ This gates the sheet map only, and its first version claimed to gate
    // the RASTER prefix as well. It did not: rasters are created by `paint`,
    // which needs a canvas and a pdf.js, so a headless run holds none — and a
    // mutant that removed the trailing space from that prefix SURVIVED this
    // test. The prefix is gated by `isRasterKeyFor` below, as a unit, because
    // that is where it can actually be reached.
    const one = source("/plans/set.pdf", 1);
    const eleven = source("/plans/set.pdf", 11);
    const held = openSheetOrReason(eleven);
    openSheetOrReason(one);
    forgetUnderlaySource(one);
    expect(openSheetOrReason(eleven), "page 11 was dropped by forgetting page 1").toBe(held);
    expect(openSheetOrReason(one)).not.toBe(held);
  });

  it("⚠ announces, so the canvas repaints rather than waiting for a stray frame", () => {
    // A drafter who restores a file and rechecks must see the paint arrive. The
    // renderer only asks the painter when something repaints it, so a forget
    // that stayed silent would leave the placeholder up until an unrelated
    // change happened to trigger a frame.
    let told = 0;
    const stop = onUnderlayPaintReady(() => told++);
    forgetUnderlaySource(source("/plans/A-101.pdf", 1));
    stop();
    expect(told).toBe(1);
  });

  it("the blunt clear still drops everything, and keeps its own reason", () => {
    // ⚠ Left as it was rather than narrowed: it has its own callers, and
    // changing it would have been a second change hiding inside this one.
    const a = source("/plans/A-101.pdf", 1);
    const b = source("/plans/A-102.pdf", 1);
    const firstA = openSheetOrReason(a);
    const firstB = openSheetOrReason(b);
    forgetUnderlayHostCaches();
    expect(openSheetOrReason(a)).not.toBe(firstA);
    expect(openSheetOrReason(b)).not.toBe(firstB);
  });
});

describe("⚠⚠ which raster keys belong to a source", () => {
  const key = "/plans/set.pdf 1";

  it("matches this source's rasters, at every scale it has been drawn at", () => {
    expect(isRasterKeyFor("/plans/set.pdf 1 2.0000", key)).toBe(true);
    expect(isRasterKeyFor("/plans/set.pdf 1 17.5000", key)).toBe(true);
  });

  it("⚠⚠ does NOT match page 11 — the trailing space is the whole guard", () => {
    // Without it, rechecking page 1 of a forty-sheet set would silently drop the
    // cached paint for pages 11 through 19 and 100 upward, and each would
    // re-rasterise on its next frame for no reason a drafter could see.
    expect(isRasterKeyFor("/plans/set.pdf 11 2.0000", key)).toBe(false);
    expect(isRasterKeyFor("/plans/set.pdf 100 2.0000", key)).toBe(false);
  });

  it("does not match another file, or the bare key with no scale", () => {
    expect(isRasterKeyFor("/plans/other.pdf 1 2.0000", key)).toBe(false);
    // ⚠ The bare key is not a raster key — every real one carries a scale — so
    // this asserts the predicate is about rasters rather than about prefixes.
    expect(isRasterKeyFor(key, key)).toBe(false);
  });
});
