import type { AskAttachment } from "./providers";

/**
 * Lazy PDF page rasterizer for multimodal Sketch-to-CAD prompts.
 *
 * IMPORTANT: pdf.js is loaded strictly via dynamic `import("../io/pdfjsLoader")`
 * so the worker/library stay outside Draft's cold-boot bundle (`lazyDeps.test.ts`).
 */

type PdfjsLike = {
  getDocument(src: {
    data: Uint8Array;
    isEvalSupported: boolean;
    useSystemFonts: boolean;
  }): {
    promise: Promise<{
      numPages: number;
      getPage(n: number): Promise<{
        getViewport(opts: { scale: number }): { width: number; height: number };
        render(opts: { canvas: HTMLCanvasElement; viewport: unknown; background?: string }): {
          promise: Promise<void>;
        };
      }>;
    }>;
    destroy(): Promise<void>;
  };
};

/**
 * Rasterize one PDF page to a JPEG `AskAttachment` scaled to `maxDimPx`.
 * Never throws; returns `null` when rendering is unavailable or fails.
 */
export async function rasterizePdfFileToAttachment(
  file: File,
  pageNumber = 1,
  maxDimPx = 1400,
): Promise<AskAttachment | null> {
  if (typeof document === "undefined") return null;
  let task: ReturnType<PdfjsLike["getDocument"]> | null = null;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { loadPdfjs } = await import("../io/pdfjsLoader");
    const lib = (await loadPdfjs()) as unknown as PdfjsLike;
    task = lib.getDocument({
      data: bytes.slice(),
      isEvalSupported: false,
      useSystemFonts: false,
    });
    const doc = await task.promise;
    const total = Math.max(1, doc.numPages || 1);
    const pageIdx = Math.min(total, Math.max(1, Math.floor(pageNumber)));
    const page = await doc.getPage(pageIdx);
    const baseVp = page.getViewport({ scale: 1 });
    const longest = Math.max(1, baseVp.width, baseVp.height);
    const scale = Math.min(2, maxDimPx / longest);
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    await page.render({ canvas, viewport, background: "#ffffff" }).promise;

    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    const idx = dataUrl.indexOf(",");
    if (idx < 0) return null;
    const baseName = file.name || "document.pdf";
    return {
      id: `pdf.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 6)}`,
      name: `${baseName} p.${pageIdx}.jpg`,
      mimeType: "image/jpeg",
      base64: dataUrl.slice(idx + 1),
    };
  } catch {
    return null;
  } finally {
    if (task) {
      await task.destroy().catch(() => {});
    }
  }
}
