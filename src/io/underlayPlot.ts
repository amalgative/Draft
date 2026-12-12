import { PLOT_RASTER_PIXELS, type PlotRaster } from "../engine/export/plotGeometry";
import type { PlotDrawable } from "../engine/export/plotCanvas";
import type { Entity, UnderlayEntity } from "../engine/scene/entity";
import { openSheetOrReason } from "./underlayHost";
import { plotSheet, POINTS_PER_INCH, type PlotSink } from "../engine/export/plotSheet";
import type { Drawing } from "../engine/scene/drawing";
import type { Layout } from "../engine/scene/layout";

/**
 * §7.5b's underlays, rasterised and encoded for a PLOT.
 *
 * ⚠⚠ **A PRE-PASS, because `plotSheet` is synchronous and must stay that way.**
 * Rasterising is async, `PlotSink.draw` is not, and threading `await` through
 * four sinks to serve one primitive is the tail wagging the dog. So every page
 * is prepared before the walk and looked up during it — the shape `plotPdf`
 * already uses for fonts.
 *
 * ⚠⚠ **AND IT IS THE ONLY PLACE THE BYTES CAN BE MADE.** `engine/` may not
 * import a PDF reader and holds no I/O — `underlayRaster.ts` says so in its own
 * words — so the engine cannot produce these and should not learn how. That is
 * why this module is in `io/` and why `PlotRaster` carries bytes rather than a
 * canvas.
 *
 * ⚠ **`vitest` cannot watch this file.** It needs a canvas and pdf.js. The
 * capability it rests on — that the shipping engine can hold and encode a page
 * at `PLOT_RASTER_PIXELS` — is gated by `tools/webkitProbe.py`, which runs in
 * `gate.mjs` and reports itself as unchecked when it cannot run.
 */

/**
 * What a plot aims for, in dots per inch.
 *
 * ⚠⚠ **NOBODY ASKS FOR THIS AND THAT IS WORTH KNOWING.** There is no plot
 * resolution setting in Draft — `PlotPdfOptions` carries `loadFont`,
 * `pointsPerPaperUnit` and `monochrome`, and nothing else; the settings store
 * has no entry and the plot dialog has no control. **So this is Draft's target,
 * not the drafter's request**, and any message about it must say so rather than
 * attribute a number to a choice nobody made.
 *
 * 300 because it is the ordinary check-print resolution, and because at 300 an
 * A1 sheet is 69.7 Mpx and ARCH D is 77.8 — both under the cap, so the common
 * cases do not clamp at all.
 */
export const PLOT_TARGET_DPI = 300;

export interface PreparedPage {
  bytes: Uint8Array;
  mime: "image/jpeg";
  /** The canvas itself, for the preview sink — it is already decoded. */
  drawable: PlotDrawable;
  /** What this page actually reached. Equal to the target unless clamped. */
  dpi: number;
}

export interface PreparedUnderlays {
  /** By file+page+scale — see `requestKey`. */
  pages: Map<string, PreparedPage>;
  /** By bytes identity, for the sinks — a `PlotRaster` carries no id. */
  byBytes: Map<Uint8Array, PreparedPage>;
  /** Pages that could not reach the target, and what they reached. */
  clamped: { id: string; dpi: number }[];
  /** Pages that could not be produced at all. */
  failed: string[];
}

/**
 * Rasterise and encode every underlay for one plot.
 *
 * `pixelsPerDrawingUnit` is the plot's own device resolution — the caller knows
 * it and this module does not guess.
 */
export async function prepareUnderlaysForPlot(
  drawing: Drawing,
  sheets: readonly Layout[],
  /**
   * How many POINTS one paper unit is — the plot's own scale, from the caller.
   *
   * ⚠ Needed because a paper unit is not always an inch: `pointsPerPaperUnit`
   * comes from the drawing's base unit, and 72 points is the inch. Without it a
   * millimetre-based drawing would rasterise at 25.4x the pixels it needs and
   * clamp for a reason that was arithmetic rather than paper.
   */
  pointsPerPaperUnit: number,
): Promise<PreparedUnderlays> {
  const out: PreparedUnderlays = {
    pages: new Map(),
    byBytes: new Map(),
    clamped: [],
    failed: [],
  };
  for (const { entity, lengthScale } of collectRequests(drawing, sheets)) {
    const key = requestKey(entity, lengthScale);
    if (out.pages.has(key)) continue;
    const made = await renderOne(entity, lengthScale, pointsPerPaperUnit);
    if (!made) {
      if (!out.failed.includes(entity.id)) out.failed.push(entity.id);
      continue;
    }
    out.pages.set(key, made);
    out.byBytes.set(made.bytes, made);
    if (made.dpi < PLOT_TARGET_DPI) out.clamped.push({ id: entity.id, dpi: made.dpi });
  }
  return out;
}

/**
 * ⚠⚠ **THE KEY IS THE TRIPLE — file, page and SCALE — not the entity.**
 *
 * The common case is unchanged: one underlay seen at one scale is one image, and
 * a forty-sheet issue sharing a title-block scan still embeds it once, because
 * all forty resolve to the same triple.
 *
 * ⚠ The rare case — the same survey in a key plan AND a detail — produces two
 * images, **and that is correct**: they are genuinely two different rasters and
 * neither can serve the other without being wrong in it. **The cost is
 * proportional to actual use rather than to the worst view on the sheet.**
 *
 * ⚠⚠ The alternative — one raster at the largest scale on the sheet — was
 * refused because of what it does to the MESSAGE, not to the file. A drafter
 * would get *"your underlay was rendered at 180 dpi"* on a key plan **because of
 * a detail view somewhere else**: a true sentence about a cause they cannot see
 * and cannot act on. The cap turns "larger than needed" into "actually softer",
 * so the near view would degrade the far one.
 *
 * ⚠ Exported for its test rather than for a caller. The keying IS the ruling —
 * it decides how many images a file carries and whether a detail view is sharp —
 * and pinning it through a Drawing, two viewports and a canvas is not something
 * the headless suite can build.
 */
export function requestKey(e: UnderlayEntity, lengthScale: number): string {
  // ⚠ Rounded, or two viewports differing in the fifteenth decimal would
  // rasterise the same page twice for no visible difference.
  return `${e.source.path}\u0000${e.source.page}\u0000${lengthScale.toPrecision(6)}`;
}

/**
 * Every (underlay, scale) pair a plot of these sheets will ask for.
 *
 * ⚠⚠ **BY RUNNING THE REAL WALK, not by re-implementing it.** Which entities
 * reach paper, through which viewports, at which scales, under which frozen
 * layers, is `plotSheet`'s knowledge and it is intricate — §9's per-viewport
 * layer overrides alone. A second enumeration here would be a second answer to
 * the same question, and the two would drift silently: the plot would ask for a
 * page this pass never prepared, and the underlay would be missing from the
 * sheet with nothing to say so.
 *
 * The sink draws nothing and the lookup answers null, so the walk emits no
 * raster — it only records what it WOULD have asked for.
 *
 * ⚠ Exported for its test. Running the real walk removes the DRIFT between two
 * enumerations; it is not by itself evidence that the recording sink sees what
 * the drawing sink sees, and that failure is silent — a page the pre-pass never
 * prepared is an underlay absent from one sheet of an issue, which reads as the
 * drawing being wrong rather than the plot.
 */
export function collectRequests(
  drawing: Drawing,
  sheets: readonly Layout[],
): { entity: UnderlayEntity; lengthScale: number }[] {
  const seen = new Set<string>();
  const found: { entity: UnderlayEntity; lengthScale: number }[] = [];
  const sink: PlotSink = { draw: () => {}, pushClip: () => {}, popClip: () => {} };
  for (const layout of sheets) {
    plotSheet(drawing, layout, sink, {
      underlayImage: (e, lengthScale) => {
        if (e.type !== "underlay") return null;
        const key = requestKey(e, lengthScale);
        if (!seen.has(key)) {
          seen.add(key);
          found.push({ entity: e, lengthScale });
        }
        return null;
      },
    });
  }
  return found;
}

async function renderOne(
  e: UnderlayEntity,
  lengthScale: number,
  pointsPerPaperUnit: number,
): Promise<PreparedPage | null> {
  const opened = await openSheetOrReason(e.source);
  if (!opened.ok) return null;
  const sheet = opened.sheet;

  /**
   * ⚠⚠ **NEITHER RASTER CACHE IS TOUCHED, and they fail differently.**
   *
   * `underlayHost`'s `rasters` is a plain `Map` that NEVER evicts — only a
   * wholesale `clear()` on RELOAD — so a one-time 280 MB plot page would be
   * retained for the rest of the session. Not eviction: **retention**.
   *
   * `underlayRaster`'s `rasterCache` holds ONE scale per entity, so a plot at
   * plot resolution would **displace the drafter's warm screen raster** and the
   * next repaint would rebuild it — a stall nobody would trace back to plotting.
   *
   * The DOCUMENT cache is deliberately reused: `openSheetOrReason` holds open
   * pdf.js documents, and re-parsing a PDF per plot would be waste with no
   * corresponding hazard.
   */
  /**
   * Page units to PIXELS, in three hops, and each is somebody else's fact.
   *
   * `e.scale` is page units to drawing units, `lengthScale` is drawing units to
   * PAPER units (a viewport's scale, or 1 in paper space), and a paper unit is
   * `pointsPerPaperUnit / 72` inches — so the last hop is that times the target
   * dpi. ⚠ Doing it in one constant would be the arithmetic nobody could check.
   */
  const pixelsPerPaperUnit = (pointsPerPaperUnit / POINTS_PER_INCH) * PLOT_TARGET_DPI;
  const fit = fitToPlotCap(sheet.width, sheet.height, e.scale * lengthScale * pixelsPerPaperUnit);
  const used = fit.used;

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(sheet.width * used));
  canvas.height = Math.max(1, Math.round(sheet.height * used));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  // ⚠ WHITE FIRST. JPEG carries no alpha, and an unpainted canvas is
  // transparent black — a page with any transparency would encode as black
  // rather than as paper. A PDF page is paper, so white is the honest ground.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await sheet.render(ctx, used);

  /**
   * ⚠ **JPEG, not PNG, and it was measured in the engine that ships.** On one
   * 69.7 Mpx page in WebKitGTK: JPEG 592 ms and 7.8 MB, PNG 2547 ms and 19.5 MB
   * — 4.3x slower and 2.5x larger. ⚠⚠ In Chromium the two cost the SAME, so the
   * preview pane would have said PNG was free. A scan is photographic and loses
   * nothing that matters to a tracing background.
   */
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
  if (!blob) return null;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return {
    bytes,
    mime: "image/jpeg",
    drawable: canvas as unknown as PlotDrawable,
    // ⚠ Reported from the factor actually used, never from the request. A dpi
    // computed from what was asked for would say 300 on a page that clamped.
    dpi: fit.dpi,
  };
}

/**
 * The scale a page may actually be rendered at, and what dpi that reaches.
 *
 * ⚠⚠ **Pulled out as a pure function ON PURPOSE: it is the only part of this
 * module `vitest` can watch, and it is the part most likely to be wrong.** The
 * rest needs a canvas and pdf.js. A clamp is arithmetic and arithmetic can be
 * tested; leaving it inline would have put the square root in the half nothing
 * reaches.
 *
 * ⚠ The factor is a SQUARE ROOT because the cap is an AREA. Clamping each side
 * by the ratio would cut the pixel count by its square and land far under the
 * cap — a page rendered at half the resolution it could have had, silently.
 */
export function fitToPlotCap(
  pageWidth: number,
  pageHeight: number,
  wanted: number,
): { used: number; dpi: number; clamped: boolean } {
  const full = pageWidth * wanted * (pageHeight * wanted);
  if (!(full > PLOT_RASTER_PIXELS)) return { used: wanted, dpi: PLOT_TARGET_DPI, clamped: false };
  const factor = Math.sqrt(PLOT_RASTER_PIXELS / full);
  return { used: wanted * factor, dpi: Math.round(PLOT_TARGET_DPI * factor), clamped: true };
}

/**
 * The clamp facts a plot needs, in the shape `plotPdf` takes.
 *
 * ⚠⚠ **The SENTENCE is built in `engine/export/plotPdf.ts`, not here.**
 * `printPlot` and `writePlot` are two doors onto the same plot, and a note built
 * per caller is correct on the day both are written and wrong the first time
 * somebody adds a third — with nothing to say so, because a missing line looks
 * exactly like a plot that had nothing to report. This module supplies the
 * facts; the engine writes them down once.
 */
export function clampedUnderlaysFrom(
  prepared: PreparedUnderlays,
): { targetDpi: number; reached: number[] } | undefined {
  if (!prepared.clamped.length) return undefined;
  return { targetDpi: PLOT_TARGET_DPI, reached: prepared.clamped.map((c) => c.dpi) };
}

/** The lookup `PlotContext.underlayImage` wants. */
export const underlayImageFrom =
  (prepared: PreparedUnderlays) =>
  (e: Entity, lengthScale: number): { bytes: Uint8Array; mime: "image/png" | "image/jpeg" } | null => {
    if (e.type !== "underlay") return null;
    // ⚠ The SAME key the collecting pass built, from the same function. Two
    // spellings of one key is the seam a page goes missing through.
    const page = prepared.pages.get(requestKey(e, lengthScale));
    return page ? { bytes: page.bytes, mime: page.mime } : null;
  };

/** The lookup the CANVAS sink wants — already decoded, so it needs no work. */
export const drawableFrom =
  (prepared: PreparedUnderlays) =>
  (r: PlotRaster): PlotDrawable | null =>
    prepared.byBytes.get(r.bytes)?.drawable ?? null;
