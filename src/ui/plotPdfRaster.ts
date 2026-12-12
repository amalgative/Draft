/**
 * The plot dialog's picture, RASTERISED FROM THE PLOT FILE (decided 2026-10-07:
 * the preview must be *EXACTLY what will print: the real output, not an
 * approximation*).
 *
 * ⚠⚠ **This draws the PDF bytes `composePlot` produced — the same bytes the
 * PDF button saves and the Print button spools** — through pdf.js, at exactly
 * the pixels the preview is about to show. So the picture is exact by
 * construction: ink, grey and mono, lineweights off, the margin clip, the pen
 * table, the stamp, the underlays and the placement are all whatever the file
 * says, because they ARE the file. There is no second renderer to keep in step.
 *
 * ⚠ A REGION, at screen resolution: zooming in re-draws the visible part at
 * the new resolution, so a hairline stays a hairline however close a drafter
 * looks — the same promise `PageRenderRequest` makes, kept for free.
 *
 * ⚠ pdf.js arrives through `io/pdfjsLoader.ts`, dynamically, like every other
 * door to it (`lazyDeps.test.ts`): a drafter who never plots never pays for it.
 */

/** A rectangle of the PAGE, in PDF points with Y UP — the file's own space. */
export interface PointRect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** One opened plot page, ready to be drawn at any resolution. */
export interface OpenedPlot {
  /** The page's size in points. */
  readonly widthPt: number;
  readonly heightPt: number;
  /**
   * Draw `region` into a canvas of exactly `widthPx × heightPx`.
   *
   * ⚠ Rejects with an `AbortError` when `signal` fires — a superseded draw is
   * the caller's business, and it ignores whatever comes back.
   */
  draw(region: PointRect, widthPx: number, heightPx: number, signal?: AbortSignal): Promise<HTMLCanvasElement>;
  /** Let pdf.js release the document. Safe to call twice. */
  close(): void;
}

/** The slice of pdf.js this module uses — injected by tests, loaded lazily otherwise. */
export interface PdfjsForPlot {
  getDocument(src: { data: Uint8Array; isEvalSupported: boolean; useSystemFonts: boolean; worker?: unknown }): {
    promise: Promise<{ getPage(n: number): Promise<PdfPageForPlot> }>;
    /** ⚠ On the LOADING TASK in pdf.js 6 — the document proxy no longer has one. */
    destroy(): Promise<void>;
  };
  /** pdf.js's worker handle, when the library offers one — see `sharedWorker`. */
  PDFWorker?: new (opts?: { name?: string }) => unknown;
}

export interface PdfPageForPlot {
  /** MediaBox, `[x0, y0, x1, y1]`. */
  readonly view: readonly number[];
  getViewport(opts: { scale: number; offsetX?: number; offsetY?: number }): unknown;
  render(opts: { canvas: HTMLCanvasElement; viewport: unknown; background?: string }): {
    promise: Promise<void>;
    cancel(): void;
  };
}

/** How a canvas is made — the page's own, or a test's. */
export type MakeCanvas = (width: number, height: number) => HTMLCanvasElement;

const pageCanvas: MakeCanvas = (width, height) => {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return c;
};

/** Loaded once per session. ⚠ A second `import()` is cheap; a second pdf.js is not. */
let pdfjsOnce: Promise<PdfjsForPlot> | null = null;
function lazyPdfjs(): Promise<PdfjsForPlot> {
  if (!pdfjsOnce) {
    pdfjsOnce = import("../io/pdfjsLoader")
      .then((m) => m.loadPdfjs() as unknown as PdfjsForPlot)
      .catch((err: unknown) => {
        // ⚠ Not cached as a failure: a chunk that failed to load once (offline,
        // a reload mid-update) should be asked for again on the next plot.
        pdfjsOnce = null;
        throw err;
      });
  }
  return pdfjsOnce;
}

/**
 * ⚠⚠ **ONE pdf.js worker for every page the preview opens, kept for the
 * session.** Without it each `getDocument` starts a worker of its own and tears
 * it down on `close` — measured in WebKitGTK at **~220 ms a document**, more
 * than the compose itself, paid on every change of every setting. A shared
 * worker is what pdf.js offers for exactly this; a document destroyed through
 * its loading task leaves a worker it was LENT running.
 */
const workers = new WeakMap<PdfjsForPlot, unknown>();
function sharedWorker(lib: PdfjsForPlot): unknown {
  if (!lib.PDFWorker) return undefined;
  let worker = workers.get(lib);
  if (!worker) {
    worker = new lib.PDFWorker({ name: "plot-preview" });
    workers.set(lib, worker);
  }
  return worker;
}

const abortError = (): Error => {
  const e = new Error("superseded");
  e.name = "AbortError";
  return e;
};

/**
 * Open the plot's bytes for drawing.
 *
 * ⚠ The bytes are COPIED in: pdf.js DETACHES the buffer it is given (measured
 * on `pdfImport`: 26,256,838 bytes in, 0 after, with nothing thrown), and the
 * caller may still want them.
 *
 * ⚠ `useSystemFonts`: a face the file EMBEDS is drawn from the file. The base
 * fourteen (the stamp's Helvetica, a style's fallback) are not embedded — a PDF
 * never carries them — and every reader, a printer's included, draws them in
 * its own metric-compatible face. This is the same substitution the printer
 * makes, not a second one.
 */
export async function openPlotPdf(
  bytes: Uint8Array,
  inject: { pdfjs?: PdfjsForPlot; makeCanvas?: MakeCanvas } = {},
): Promise<OpenedPlot> {
  const lib = inject.pdfjs ?? (await lazyPdfjs());
  const makeCanvas = inject.makeCanvas ?? pageCanvas;
  const worker = sharedWorker(lib);
  const task = lib.getDocument({
    data: bytes.slice(),
    isEvalSupported: false,
    useSystemFonts: true,
    ...(worker ? { worker } : {}),
  });
  const doc = await task.promise;
  const page = await doc.getPage(1);
  const [vx0 = 0, vy0 = 0, vx1 = 0, vy1 = 0] = page.view;
  let closed = false;
  return {
    widthPt: vx1 - vx0,
    heightPt: vy1 - vy0,
    async draw(region, widthPx, heightPx, signal) {
      if (signal?.aborted) throw abortError();
      const w = Math.max(1, Math.round(widthPx));
      const h = Math.max(1, Math.round(heightPx));
      const canvas = makeCanvas(w, h);
      /**
       * The viewport that puts exactly `region` in exactly this canvas.
       *
       * pdf.js maps a page point to `(s·x + offsetX − s·vx0, −s·y + offsetY +
       * s·vy1)`; solving for the region's top-left corner landing on (0, 0)
       * gives the two offsets below. ⚠ The scale is from the WIDTH and the
       * height agrees with it, because the caller asked for a canvas of the
       * region's own aspect — the same contract `renderPlotSheet` kept.
       */
      const s = w / Math.max(region.x1 - region.x0, 1e-9);
      const viewport = page.getViewport({ scale: s, offsetX: s * (vx0 - region.x0), offsetY: s * (region.y1 - vy1) });
      const rendering = page.render({ canvas, viewport, background: "#ffffff" });
      const stop = () => rendering.cancel();
      signal?.addEventListener("abort", stop, { once: true });
      try {
        await rendering.promise;
      } catch (err) {
        if (signal?.aborted) throw abortError();
        throw err;
      } finally {
        signal?.removeEventListener("abort", stop);
      }
      if (signal?.aborted) throw abortError();
      return canvas;
    },
    close() {
      if (closed) return;
      closed = true;
      void task.destroy().catch(() => {});
    },
  };
}
