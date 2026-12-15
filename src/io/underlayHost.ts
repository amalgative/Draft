import { setUnderlayForget, setUnderlaySheetReader } from "../commands/xref/underlayCommands";
import { isImageUnderlayPath, openImageUnderlaySheet } from "./imageUnderlay";
import {
  invalidateUnderlayRasters,
  setUnderlayPainter,
  type PagePaint,
} from "../engine/render/underlayRaster";
import type { UnderlaySource } from "../engine/scene/underlay";
import type { PdfSheetOpen, PdfjsLike } from "./pdfImport";
import { readFileBytes } from "../ipc/commands";

/**
 * §7.5b's underlay, wired to a real pdf.js — the app-shell half of the two
 * registries `underlayCommands.ts` and `underlayRaster.ts` declare.
 *
 * ## ⚠⚠ EVERY PATH TO pdf.js FROM HERE IS A DYNAMIC `import()`
 *
 * `pdfjsLoader.ts` is the only module that names `pdfjs-dist`, and it is reached
 * with `await import(…)` and never with a static one. Vite gives it and the
 * worker their own chunks, so a drafter who never opens a PDF pays **nothing**,
 * and one who does pays 10.0% raw / 10.4% gzip for the reader plus a 1.3 MB
 * worker fetched on the first raster.
 *
 * ⚠ **`lazyDeps.test.ts` is what holds that line**, not this paragraph — its
 * *"NOBODY imports the loader statically"* assertion, swept over every heavy
 * package from one list. Three comments in this repository were found today
 * describing a hazard while the code beneath them performed it, **and this
 * sentence naming a file that had been renamed was the fourth.**
 *
 * ## ⚠ A build with no reader is a STATE, not a failure
 *
 * The underlay still draws §7.5b's placeholder, still moves, clips, fades and
 * detaches. **That path is what every headless test sees**, and keeping it
 * working is what keeps those tests honest.
 *
 * ⚠⚠ **It is also a CAUSE, and `openSheetOrReason` names it.** `openSheet`
 * answers null for three different reasons and a caller cannot tell them apart,
 * which produced *"Could not read page 50 of that file"* for a twelve-page file
 * that was perfectly readable. **The reasons are worth different sentences
 * because the drafter does different things with them**, and separating them
 * costs nothing: `numPages` arrives with the document open that happens anyway.
 */

/** Loaded once. ⚠ A second `import()` is cheap; a second pdf.js is not. */
let pdfjsOnce: Promise<PdfjsLike | null> | null = null;

async function pdfjs(): Promise<PdfjsLike | null> {
  if (!pdfjsOnce) {
    pdfjsOnce = import("./pdfjsLoader")
      .then((m) => m.loadPdfjs())
      .catch(() => null);
  }
  return pdfjsOnce;
}

/**
 * Open sheets, keyed by file and page.
 *
 * ⚠ **The document is parsed ONCE per page.** Re-opening 26 MB on every zoom
 * step would make the scale cache pointless, and the scale cache is the whole
 * mechanism §7.5b describes.
 */
const sheets = new Map<string, Promise<UnderlayOpen>>();

const keyOf = (s: UnderlaySource): string => `${s.path} ${s.page}`;

/**
 * Why a page could not be opened.
 *
 * ⚠ An alias, not a widening: `PdfSheetOpen` already carries all four cases,
 * **including the one this layer produces and `pdfImport.ts` never does**. It is
 * declared there so `underlayCommands.ts` can name the same type — it cannot
 * import this file without closing a cycle, and it already imports that one.
 */
export type UnderlayOpen = PdfSheetOpen;

/**
 * Open a page and say why not, when not.
 *
 * ⚠ Cached on the RESULT, not on success: a file that is missing should not be
 * re-read from disk on every repaint just because the answer was a refusal.
 *
 * ⚠⚠ **NOT `async`, deliberately, and it was.** An `async` wrapper allocates a
 * fresh promise on every call and hands that back instead of the cached one — so
 * the caching worked and was **invisible**, and `underlayForget.test.ts` could
 * not tell a remembered source from a forgotten one. There is no top-level
 * `await` here to need it: the work is already an IIFE. **Returning the held
 * promise itself is both cheaper and the thing that makes the cache observable.**
 */
function openSheetOrReason(source: UnderlaySource): Promise<UnderlayOpen> {
  const key = keyOf(source);
  const held = sheets.get(key);
  if (held) return held;
  const opening = (async (): Promise<UnderlayOpen> => {
    if (isImageUnderlayPath(source.path)) {
      let bytes: Uint8Array;
      try {
        bytes = await readFileBytes(source.path);
      } catch {
        return { ok: false, reason: "unreadable" };
      }
      return openImageUnderlaySheet(bytes, source.page);
    }
    const lib = await pdfjs();
    if (!lib) return { ok: false, reason: "no-reader" };
    let bytes: Uint8Array;
    try {
      bytes = await readFileBytes(source.path);
    } catch {
      // ⚠ A file that will not read is a REASON, not an exception: the panel
      // shows it as its own row state and §7.5b's placeholder is what the canvas
      // draws. (This said "`status: \"unresolved\"`'s business" until that field
      // was removed as a world-fact frozen into a document — nothing wrote it.)
      return { ok: false, reason: "unreadable" };
    }
    const { openPdfSheetOrReason } = await import("./pdfImport");
    return openPdfSheetOrReason(bytes, lib, source.page);
  })();
  sheets.set(key, opening);
  return opening;
}

export { openSheetOrReason };

/**
 * ⚠⚠ **THE PIXEL CEILING, AND IT IS NOT A PERFORMANCE TUNING.**
 *
 * A 2592x1728 sheet at 8 pixels per unit is 286 million pixels — over a gigabyte
 * of RGBA, and past every browser's maximum canvas dimension. The request is
 * clamped rather than refused: `drawUnderlay` draws the paint into the page's
 * own extent, so a clamped raster is **softer and never wrongly placed**.
 */
const MAX_RASTER_PIXELS = 32_000_000;

/** Rasters already produced, keyed by file, page and the scale asked for. */
const rasters = new Map<string, PagePaint | null>();
/** Keys whose render is in flight, so a repaint does not start a second one. */
const rendering = new Set<string>();

const listeners = new Set<() => void>();

/**
 * Called when a page that was being rasterised has arrived.
 *
 * ⚠ The painter is SYNCHRONOUS and pdf.js is not, so the first ask for any scale
 * necessarily answers null and the placeholder is drawn. Without this the paint
 * would appear only on the next unrelated repaint — a drafter who attaches an
 * underlay and does not move the mouse would watch a placeholder indefinitely.
 */
export function onUnderlayPaintReady(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function announce(): void {
  // ⚠ Both, in this order. The raster cache holds the null this render replaces,
  // so a repaint without the invalidation would draw the placeholder again.
  invalidateUnderlayRasters();
  for (const fn of listeners) fn();
}

function paint(source: UnderlaySource, scale: number): PagePaint | null {
  const key = `${keyOf(source)} ${scale.toFixed(4)}`;
  if (rasters.has(key)) return rasters.get(key) ?? null;
  if (rendering.has(key)) return null;
  rendering.add(key);
  void (async () => {
    let made: PagePaint | null = null;
    try {
      const opened = await openSheetOrReason(source);
      if (opened.ok) {
        const sheet = opened.sheet;
        const room = Math.sqrt(MAX_RASTER_PIXELS / Math.max(1, sheet.width * sheet.height));
        const used = Math.min(scale, room);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(sheet.width * used));
        canvas.height = Math.max(1, Math.round(sheet.height * used));
        const ctx = canvas.getContext("2d");
        if (ctx) {
          await sheet.render(ctx, used);
          made = canvas as unknown as PagePaint;
        }
      }
    } catch {
      // A page that will not rasterise is the placeholder's case, not a throw.
    }
    rasters.set(key, made);
    rendering.delete(key);
    announce();
  })();
  return null;
}

/**
 * Install the reader and the painter. ⚠ Called once, from `main.tsx`: nothing
 * rendered depends on it, and the first underlay cannot be attached before the
 * app has started.
 */
export function initUnderlayHost(): void {
  setUnderlayForget(forgetUnderlaySource);
  // ⚠ `openSheetOrReason` STRAIGHT THROUGH. This used to install an adapter that
  // flattened the result to `PdfSheet | null`, because that was the shape
  // `ReadSheet` had — so the reason this module had gone to the trouble of
  // producing was discarded one call from the drafter who needed it, and a
  // build with no pdf.js reported that their file might be broken.
  // `ReadSheet` now carries the reason and the adapter is gone.
  setUnderlaySheetReader(openSheetOrReason);
  setUnderlayPainter(paint);
}

/**
 * Is this raster key one of `sourceKey`'s?
 *
 * ⚠⚠ **A named function rather than an inline `startsWith`, because the TRAILING
 * SPACE is the whole of it and it cannot be tested where it is used.** Raster
 * keys are `${path} ${page} ${scale}`; without the space, forgetting page 1
 * would also drop pages 11, 12 and 100 of the same document — **every sheet in a
 * set whose number begins with the one being rechecked.**
 *
 * ⚠ It is a unit because the cache it guards is unreachable from a test: rasters
 * are only created by `paint`, which needs a canvas and a pdf.js, so a headless
 * run has none and **a mutant that removed this space survived every test of
 * `forgetUnderlaySource`.** Extracting the predicate is what turns the one line
 * that can be wrong into the one line a test can reach.
 */
export const isRasterKeyFor = (rasterKey: string, sourceKey: string): boolean =>
  rasterKey.startsWith(`${sourceKey} `);

/**
 * Forget ONE source — §7.5b's RELOAD, as the panel's Recheck.
 *
 * ⚠⚠ **It must drop the RASTER as well as the open sheet, and that is what
 * decides the shape.** A recheck that dropped only the sheet would answer "reads
 * normally" on the row while the canvas went on showing the placeholder, because
 * `paint` caches its answer — including the null — per scale. **A drafter who
 * restores a file and is told it is fine, next to a frame that is still empty,
 * has been told something worse than nothing.**
 *
 * ⚠ Per-source rather than the blunt clear below: rechecking one row must not
 * make twenty unrelated underlays re-read, which on a slow or missing network
 * path is a visible stall caused by an action that had nothing to do with them.
 * **A command acts on the space its drafter is in; a recheck acts on the row
 * they clicked.**
 *
 * ⚠ `announce()` at the end, so the canvas repaints rather than waiting for the
 * next unrelated frame — the same reason `paint` calls it when a page arrives.
 */
export function forgetUnderlaySource(source: UnderlaySource): void {
  const key = keyOf(source);
  sheets.delete(key);
  // ⚠ The raster keys are `${key} ${scale}`, so every scale this source has been
  // drawn at has to go — a page held at three zoom levels is three entries, and
  // leaving any of them means the old paint comes back on the next zoom.
  for (const k of [...rasters.keys()]) if (isRasterKeyFor(k, key)) rasters.delete(k);
  for (const k of [...rendering]) if (isRasterKeyFor(k, key)) rendering.delete(k);
  announce();
}

/** ⚠ For tests, and for anything that needs the lot: drop every sheet and raster. */
export function forgetUnderlayHostCaches(): void {
  sheets.clear();
  rasters.clear();
  rendering.clear();
}
