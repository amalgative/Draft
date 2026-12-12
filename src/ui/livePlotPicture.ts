import { t } from "../i18n/t";
import { composePlot, type PlotJob } from "../commands/layout/plotJob";
import { paintPlotPreview, plotPaperRect } from "../engine/export/plotCanvas";
import type { FontLoader } from "../engine/export/plotPdf";
import { fontFor } from "../ipc/commands";
import type { Drawing } from "../engine/scene/drawing";
import type { Layout } from "../engine/scene/layout";
import type { PaperArea } from "./common/plotCamera";
import { stampPlacement, stampText } from "./common/plotStamp";
import { openPlotPdf, type OpenedPlot, type PointRect } from "./plotPdfRaster";
import type { PaperPicture } from "./PlotPaperView";

/**
 * Draft's half of the LIVE preview: the plot FILE, composed and opened for
 * drawing (`pdfPicture`), and the canvas stand-in shown while it is composed
 * (`quickPaper`). Both dialogs — a sheet's and model space's — use these two
 * and nothing else, so neither can show something the other would not.
 */

/**
 * The host's font lookup, ONCE per face per session.
 *
 * ⚠ The same bytes `fontFor` would answer — a face is a file on disk — fetched
 * once rather than on every keystroke in the dialog. The PDF and Print buttons
 * still ask afresh, as they always did.
 */
const faces = new Map<string, ReturnType<FontLoader>>();
export const cachedFontFor: FontLoader = (family, bold, italic) => {
  const key = [family, bold, italic].join("|");
  let hit = faces.get(key);
  if (!hit) {
    hit = fontFor(family, bold, italic);
    faces.set(key, hit);
  }
  return hit;
};

/** A paper region, in the PDF's own points: the paper's minimum corner is its origin. */
export function paperToPoints(area: PaperArea, page: PaperArea, pointsPerUnit: number): PointRect {
  return {
    x0: (area.min.x - page.min.x) * pointsPerUnit,
    y0: (area.min.y - page.min.y) * pointsPerUnit,
    x1: (area.max.x - page.min.x) * pointsPerUnit,
    y1: (area.max.y - page.min.y) * pointsPerUnit,
  };
}

/**
 * ⚠⚠ **THE PLOT FILE, as a picture.** `composePlot` — the very function the
 * PDF and Print buttons write through — then pdf.js.
 *
 * `job` must be the job the PRINT button would send for this sheet (the dialog
 * builds both from one function), so what is drawn is what is spooled.
 *
 * ⚠ A sheet with nothing on it is still DRAWN — a stamp, or a border clip,
 * is still on the paper — and says so as a note rather than replacing the
 * picture with a sentence.
 */
export async function pdfPicture(
  drawing: Drawing,
  layout: Layout,
  job: PlotJob,
  page: PaperArea,
  pointsPerUnit: number,
  open: (bytes: Uint8Array) => Promise<OpenedPlot> = (bytes) => openPlotPdf(bytes),
): Promise<PaperPicture> {
  const composed = await composePlot(drawing, layout, job, { loadFont: cachedFontFor });
  if (!composed.ok) return { kind: "failed", reason: composed.message };
  const opened = await open(composed.bytes);
  return {
    kind: "ready",
    draw: (area, widthPx, heightPx, signal) => opened.draw(paperToPoints(area, page, pointsPerUnit), widthPx, heightPx, signal),
    close: () => opened.close(),
    ...([...layout.space.all()].length === 0 ? { note: t("plot.msg.nothingOnIt", { name: layout.name }) } : {}),
  };
}

/**
 * The fast stand-in: the same walk, painted to a canvas, while the file is
 * composed. ⚠ It is replaced by the file the moment that is drawn, and the bar
 * says "Updating" for as long as it is on screen — it is never presented as
 * the plot.
 */
export function quickPaper(
  drawing: Drawing,
  layout: Layout,
  job: PlotJob,
  pointsPerUnit: number,
): (area: PaperArea, widthPx: number, heightPx: number) => HTMLCanvasElement | null {
  return (area, widthPx, heightPx) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(widthPx));
    canvas.height = Math.max(1, Math.round(heightPx));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const cam = {
      scale: canvas.width / Math.max(area.max.x - area.min.x, 1e-9),
      center: { x: (area.min.x + area.max.x) / 2, y: (area.min.y + area.max.y) / 2 },
      width: canvas.width,
      height: canvas.height,
    };
    paintPlotPreview(ctx, drawing, layout, cam, {
      ...job,
      pointsPerPaperUnit: pointsPerUnit,
      paperColor: "#ffffff",
    });
    // §13.1a's stamp, by the same two rules the file uses — see `PlotPreviewSurface`.
    const words = job.stamp ? stampText(job.stamp, job.stampValues ?? {}) : "";
    if (job.stamp && words) {
      // ⚠ `plotPaperRect` frames the paper — the same rectangle the walk paints.
      const paper = plotPaperRect(layout, job);
      const at = stampPlacement(job.stamp, paper.max.x - paper.min.x, paper.max.y - paper.min.y);
      const x = (paper.min.x + at.x - area.min.x) * cam.scale;
      const y = canvas.height - (paper.min.y + at.y - area.min.y) * cam.scale;
      ctx.font = `${at.height * cam.scale}px sans-serif`;
      ctx.textAlign = at.hAlign;
      ctx.textBaseline = at.vAlign === "top" ? "top" : "alphabetic";
      ctx.fillStyle = "#000000";
      ctx.fillText(words, x, y);
    }
    return canvas;
  };
}
