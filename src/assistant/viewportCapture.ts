import type { AskAttachment } from "./providers";

export interface ViewportSnapshot {
  readonly mimeType: "image/jpeg";
  readonly base64: string;
  readonly width: number;
  readonly height: number;
}

/**
 * Capture the largest visible non-zero CAD/3D `<canvas>` as a JPEG snapshot.
 * Returns `null` when unavailable (e.g. headless Node tests or tainted canvas).
 */
export function captureLargestViewportSnapshot(maxDimPx = 1280): ViewportSnapshot | null {
  if (typeof document === "undefined") return null;
  let best: HTMLCanvasElement | null = null;
  let bestArea = 0;
  for (const cv of document.querySelectorAll("canvas")) {
    const rect = cv.getBoundingClientRect();
    const area = rect.width * rect.height;
    if (cv.width > 0 && cv.height > 0 && area > bestArea) {
      bestArea = area;
      best = cv;
    }
  }
  if (!best) return null;
  try {
    const scale = Math.min(1, maxDimPx / Math.max(1, best.width, best.height));
    let source: HTMLCanvasElement = best;
    if (scale < 1) {
      const off = document.createElement("canvas");
      off.width = Math.max(1, Math.round(best.width * scale));
      off.height = Math.max(1, Math.round(best.height * scale));
      const ctx = off.getContext("2d");
      if (ctx) {
        ctx.drawImage(best, 0, 0, off.width, off.height);
        source = off;
      }
    }
    const dataUrl = source.toDataURL("image/jpeg", 0.85);
    const idx = dataUrl.indexOf(",");
    if (idx < 0) return null;
    return {
      mimeType: "image/jpeg",
      base64: dataUrl.slice(idx + 1),
      width: source.width,
      height: source.height,
    };
  } catch {
    return null;
  }
}

/** Capture the largest visible viewport canvas formatted as an `AskAttachment`. */
export function captureLargestViewportAttachment(name = "viewport.jpg"): AskAttachment | null {
  const snap = captureLargestViewportSnapshot();
  if (!snap) return null;
  return {
    id: `vp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    mimeType: snap.mimeType,
    base64: snap.base64,
  };
}
