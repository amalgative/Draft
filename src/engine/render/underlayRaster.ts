import type { UnderlayEntity } from "../scene/entity";
import type { UnderlaySource } from "../scene/underlay";

/**
 * §7.5b's raster cache — the mechanism that makes an underlay cheap.
 *
 * ⚠⚠ **"One object" is not the saving; RASTERISING is.** §7.5b says so plainly,
 * because a container would change nothing: replaying 771,350 canvas calls costs
 * 354 ms whether they sit in one entity or in 177,015. **What makes an underlay
 * cheap is that a pan costs a blit and the paint is rasterised once per scale.**
 *
 * ⚠ **Keyed on ONE scale, on `flattenCache`'s exact model** — a `WeakMap` on the
 * entity holding a single tolerance became a `WeakMap` on the entity holding a
 * single scale. That asymmetry is the feature: a zoom is the expensive operation
 * and a pan is free, which is the right trade for tracing, which is what this is
 * for. Holding every scale ever visited would turn a zoom-out-and-back into
 * unbounded memory for a benefit nobody asked for.
 *
 * ⚠⚠ **The cache is HERE and not on the entity, and that is a correctness
 * requirement rather than tidiness.** `amdr.ts` writes each entity with
 * `JSON.stringify(e)` over the whole object, so a raster held as a field would
 * be written into the drawing file: an `ImageBitmap` as `{}`, silently broken on
 * reload, or an `ImageData` as its byte array expanded to one JSON key per byte.
 * A `WeakMap` beside the renderer cannot be serialised by accident, and is
 * collected with the entity it belongs to.
 */

/** What a page of paint looks like to the renderer. Deliberately minimal. */
export type PagePaint = CanvasImageSource & { width: number; height: number };

/**
 * Draws a page of an external file at a given resolution.
 *
 * ⚠ **`scale` is in PIXELS PER PAGE UNIT, and the painter is asked once per
 * distinct scale** — not handed a display list, and not asked for a fixed
 * bitmap at attach time. Those are the two wrong shapes §7.5b rules out: a
 * bitmap fixes the resolution at import so a zoom shows a blur, and a display
 * list is the 354 ms replay this exists to avoid.
 *
 * Returns null when the page cannot be produced — an unresolved file, an
 * unreadable page, a painter that has not finished. The renderer draws §7.5b's
 * placeholder instead, which is why this signature has no throwing case.
 */
export type UnderlayPainter = (source: UnderlaySource, scale: number) => PagePaint | null;

/**
 * The registered painter, or null.
 *
 * ⚠ **A REGISTRY, because `engine/` may not import a PDF reader.** The engine is
 * exercised headlessly and holds no I/O; the painter is supplied by the layer
 * that has already been given `pdfjs-dist`. A null painter is not an error
 * state — it is what every headless test and every drawing opened before a
 * reader existed sees, and it must draw the placeholder rather than throw.
 */
let painter: UnderlayPainter | null = null;

/** Install the page painter. The I/O layer calls this once at startup. */
export function setUnderlayPainter(p: UnderlayPainter | null): void {
  painter = p;
}

export function underlayPainter(): UnderlayPainter | null {
  return painter;
}

const rasterCache = new WeakMap<UnderlayEntity, { scale: number; epoch: number; paint: PagePaint | null }>();

/**
 * ⚠⚠ **WHY A NULL PAINT NEEDS AN EXPIRY, AND A NULL SCALE DOES NOT.**
 *
 * `underlayPaint` caches null so a page that cannot be produced is not
 * re-attempted every frame. That is right for a page that cannot be produced and
 * **wrong for one that is still being produced**: a painter reading a 26 MB file
 * cannot answer synchronously, so its first answer is null, and a cached null
 * would mean the page never appeared no matter how long the read took.
 *
 * ⚠ An epoch rather than iterating the cache, because a `WeakMap` cannot be
 * iterated — which is itself the reason it is a `WeakMap` (see the header: a
 * raster held on the entity would be written into the drawing file).
 */
let epoch = 0;

/**
 * Discard every cached raster. The I/O layer calls this when a page it was
 * rendering has arrived.
 */
export function invalidateUnderlayRasters(): void {
  epoch++;
}

/**
 * How much a change in scale is worth re-rasterising for.
 *
 * §7.5b says "re-rendered when the view scale changes materially". A continuous
 * zoom would otherwise ask the painter on every animation frame, which is the
 * per-frame cost the underlay exists to remove — so the cache tolerates a band
 * and the paint is stretched inside it. 5% is below the width of a stroke at any
 * scale a drafter traces at.
 */
export const RASTER_SCALE_BAND = 0.05;

const closeEnough = (a: number, b: number): boolean =>
  a > 0 && b > 0 && Math.abs(a - b) <= RASTER_SCALE_BAND * Math.max(a, b);

/**
 * The page's paint at this scale, rasterising if the cache cannot serve it.
 *
 * ⚠ **There is no "is this source loaded" check**, because there is no stored
 * answer to check — see `UnderlaySource`. A file that cannot be read produces a
 * null paint, the null is cached against this scale so it is not re-attempted
 * every frame, and §7.5b's placeholder is drawn. **The painter is the only thing
 * that knows, and it is asked.**
 */
export function underlayPaint(e: UnderlayEntity, scale: number): PagePaint | null {
  const hit = rasterCache.get(e);
  if (hit && hit.epoch === epoch && closeEnough(hit.scale, scale)) return hit.paint;
  const p = painter;
  if (!p) return null;
  const paint = p(e.source, scale);
  // Cached even when null, so a page that cannot be produced is not re-attempted
  // on every frame at this scale. A RELOAD replaces the entity, which drops the
  // entry with it.
  rasterCache.set(e, { scale, epoch, paint });
  return paint;
}

/** Forget the cached paint — RELOAD, and the tests that install a painter. */
export function forgetUnderlayRaster(e: UnderlayEntity): void {
  rasterCache.delete(e);
}
