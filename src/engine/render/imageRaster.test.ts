import { afterEach, describe, expect, it, vi } from "vitest";
import {
  imagePaint,
  imagePainter,
  invalidateImageRasters,
  setImagePainter,
  type ImagePaint,
} from "./imageRaster";
import type { ImageDefinition } from "../scene/image";

/**
 * §7.5c's raster cache.
 *
 * ⚠⚠ **THE PLACEHOLDER IS A TESTED STATE AND NOT A FALLBACK.** A working painter
 * must not delete the case it was built for: a file that has moved, a format the
 * runtime will not decode, a decode still running, and a build with no painter
 * at all are four different situations that draw the same frame — and the frame
 * is what says WHERE the picture is. An entity that draws nothing cannot be
 * found, selected or deleted.
 *
 * ⚠ **No `scale` anywhere in this file, deliberately.** `underlayRaster` caches
 * per scale because a PDF page must be re-rendered at every zoom or it blurs. A
 * raster is decoded once and the canvas draws it at any size — copying the
 * underlay's signature would promise a re-render that never happens.
 */

const def = (id: string): ImageDefinition => ({
  id,
  path: `/pictures/${id}.png`,
  size: { width: 640, height: 480 },
  loaded: true,
});

const fakePaint = (w = 640, h = 480) => ({ width: w, height: h }) as unknown as ImagePaint;

afterEach(() => {
  setImagePainter(null);
  invalidateImageRasters();
});

describe("⚠⚠ no painter is a STATE, and it is the one every headless test sees", () => {
  it("⚠ answers null rather than throwing, so the renderer draws the frame", () => {
    expect(imagePainter()).toBeNull();
    expect(imagePaint(def("a"))).toBeNull();
  });

  it("⚠⚠ and `createImageBitmap` really is absent here — measured, not assumed", () => {
    /**
     * ⚠ The fact the registry exists for. If this ever becomes a function, the
     * test runtime has changed and the placeholder path stops being what the
     * suite exercises — which would make every assertion above decorative
     * without anything failing.
     */
    expect(typeof (globalThis as { createImageBitmap?: unknown }).createImageBitmap).toBe(
      "undefined",
    );
  });
});

describe("⚠⚠ one decode per DEFINITION, because the definition is shared", () => {
  it("⚠⚠ two placements of one file cost ONE call, not two", () => {
    /**
     * ⚠ The trap the definition table exists for, at the raster layer. Keyed on
     * the ENTITY this would decode twice — which would work perfectly, draw both
     * pictures, and silently double the memory with nothing to report it.
     */
    const painter = vi.fn(() => fakePaint());
    setImagePainter(painter);
    const d = def("shared");
    expect(imagePaint(d)).not.toBeNull();
    expect(imagePaint(d)).not.toBeNull();
    expect(painter).toHaveBeenCalledTimes(1);
  });

  it("⚠ two different definitions are two decodes", () => {
    // The control: without it, "called once" would also pass a painter that
    // cached one bitmap for every image in the drawing.
    const painter = vi.fn(() => fakePaint());
    setImagePainter(painter);
    imagePaint(def("a"));
    imagePaint(def("b"));
    expect(painter).toHaveBeenCalledTimes(2);
  });
});

describe("⚠⚠ a null is cached, and the epoch is what lets a RELOAD retry", () => {
  it("⚠ a file that cannot be produced is not re-attempted every frame", () => {
    const painter = vi.fn(() => null);
    setImagePainter(painter);
    const d = def("missing");
    imagePaint(d);
    imagePaint(d);
    imagePaint(d);
    expect(painter).toHaveBeenCalledTimes(1);
  });

  it("⚠⚠ but invalidating retries it — or a picture still DECODING would never appear", () => {
    /**
     * ⚠ The distinction `underlayRaster` reasoned through and this inherits: a
     * cached null is right for *cannot be produced* and wrong for *not finished
     * yet*. A decode is asynchronous and the painter is synchronous, so the
     * first answer for a real file is null — **and without this the picture
     * would never arrive no matter how long the read took.**
     */
    let answer: ImagePaint | null = null;
    setImagePainter(() => answer);
    const d = def("slow");
    expect(imagePaint(d)).toBeNull();
    answer = fakePaint();
    // Still the cached null: the frame after the decode must not have to guess.
    expect(imagePaint(d)).toBeNull();
    invalidateImageRasters();
    expect(imagePaint(d)).not.toBeNull();
  });

  it("⚠ and a painter installed later is reached, rather than a null cached before it", () => {
    const d = def("late");
    expect(imagePaint(d)).toBeNull();
    setImagePainter(() => fakePaint());
    invalidateImageRasters();
    expect(imagePaint(d)).not.toBeNull();
  });
});
