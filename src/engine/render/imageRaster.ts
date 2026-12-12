import type { ImageDefinition } from "../scene/image";

/**
 * §7.5c's raster cache — the mechanism that turns an image's placeholder into a
 * picture.
 *
 * ## ⚠⚠ IT IS KEYED ON THE DEFINITION AND NOT ON A SCALE, UNLIKE THE UNDERLAY
 *
 * `underlayRaster` caches per ENTITY per SCALE, and its comment explains why: a
 * PDF page must be re-rendered at every zoom or it blurs, so "a pan costs a blit
 * and the paint is rasterised once per scale" is the whole trade.
 *
 * ⚠ **A raster has no such problem.** A PNG is already pixels; it is decoded
 * ONCE and the canvas draws it at whatever size the camera asks for. A painter
 * signature with a `scale` on it would be an interface promising a re-render
 * that never happens — **the underlay's shape copied without the underlay's
 * reason**, which is the mistake this file is deliberately not making.
 *
 * ⚠⚠ **And keying on the DEFINITION is what makes sharing pay.** Two placements
 * of one file are one `IMAGEDEF`, so they are one decode and one bitmap. Keyed
 * on the entity they would be two, which would work perfectly and silently
 * double the memory — the same defect-with-no-symptom the definition table
 * exists to prevent.
 *
 * ⚠ **A `WeakMap`, and that is a correctness requirement rather than tidiness** —
 * `underlayRaster`'s reason, unchanged: `amdr.ts` writes each record with
 * `JSON.stringify`, so a bitmap held as a FIELD would be written into the
 * drawing file as `{}` and silently broken on reload. A map beside the renderer
 * cannot be serialised by accident and is collected with what it belongs to.
 */

/** What a decoded picture looks like to the renderer. Deliberately minimal. */
export type ImagePaint = CanvasImageSource & { width: number; height: number };

/**
 * Decodes one image definition's file.
 *
 * ⚠ **No `scale`** — see the header. Returns null when the picture cannot be
 * produced: a file that has moved, a format the runtime cannot decode, or a
 * decode that has not finished. **The renderer draws the placeholder instead,
 * which is why this signature has no throwing case.**
 */
export type ImagePainter = (def: ImageDefinition) => ImagePaint | null;

/**
 * The registered painter, or null.
 *
 * ## ⚠⚠ A REGISTRY FOR ONE OF THE UNDERLAY'S TWO REASONS, AND NOT THE OTHER
 *
 * `underlayHost.ts` gives two arguments for keeping its reader behind a
 * boundary, and they are separable:
 *
 * | | |
 * |---|---|
 * | bundle cost — pdf.js is 10.0% raw plus a 1.3 MB worker | ⛔ **does not apply**: a raster decodes through `createImageBitmap`, a platform API. There is no image package in `package.json` at all, so "costs nothing to a drawing with no images" is true by construction rather than by arrangement — and there is nothing for `lazyDeps.test.ts` to sweep, since its list is of heavy PACKAGES. |
 * | *"a build with no reader is a STATE, not a failure… that path is what every headless test sees"* | ✅ **this one binds.** `createImageBitmap` is `undefined` in the test runtime — measured, not assumed — so a painter reaching for it directly would make every headless test either fail or take a path no drafter takes. |
 *
 * ⚠ **The comment says WHICH reason on purpose.** Writing *"dynamic import, like
 * pdf.js"* would be a true-sounding sentence about a hazard this module does not
 * have, and three comments in this repository were found in one day describing a
 * hazard while the code beneath them performed it. **One describing a hazard
 * that was never there is the same defect from the other side.**
 */
let painter: ImagePainter | null = null;

/** Install the image painter. The I/O layer calls this once at startup. */
export function setImagePainter(p: ImagePainter | null): void {
  painter = p;
}

export function imagePainter(): ImagePainter | null {
  return painter;
}

const cache = new WeakMap<ImageDefinition, { epoch: number; paint: ImagePaint | null }>();
let epoch = 0;

/**
 * Drop every cached picture — after a RELOAD, or when a painter is installed.
 *
 * ⚠⚠ **An epoch rather than clearing, because a `WeakMap` cannot be iterated** —
 * which is itself the reason it is a `WeakMap`. `underlayRaster` reached the
 * same place for the same reason.
 */
export function invalidateImageRasters(): void {
  epoch++;
}

/**
 * The decoded picture for one definition, or null.
 *
 * ⚠ **A null is cached**, so a file that cannot be produced is not re-attempted
 * on every frame — and the epoch is what lets a RELOAD retry it. Without the
 * epoch a picture that was merely still decoding would be null forever, which is
 * the defect `underlayRaster`'s own comment records having reasoned through.
 */
export function imagePaint(def: ImageDefinition): ImagePaint | null {
  const hit = cache.get(def);
  if (hit && hit.epoch === epoch) return hit.paint;
  const p = painter;
  if (!p) return null;
  const paint = p(def);
  cache.set(def, { epoch, paint });
  return paint;
}
