import { DEFAULT_EXTRACT_CAP } from "./pdfExtractCap";
import type { PdfExtraction, PdfSheet, PdfSheetOpen } from "./pdfImport";
import type { Bounds } from "../engine/viewport/camera";
import type { EntityId } from "../engine/scene/entity";

/** Supported raster image formats that can be attached as an underlay. */
export const IMAGE_UNDERLAY_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif", "bmp"] as const;

/** All file extensions offered by UNDERLAY (PDF + raster images). */
export const UNDERLAY_EXTENSIONS = ["pdf", ...IMAGE_UNDERLAY_EXTENSIONS] as const;

const IMAGE_EXT_SET = new Set<string>(IMAGE_UNDERLAY_EXTENSIONS);

/** True if the last path segment ends in a supported image underlay extension. */
export function isImageUnderlayPath(path: string): boolean {
  const leaf = path.trim().split(/[\\/]/).pop() ?? "";
  const dot = leaf.lastIndexOf(".");
  if (dot < 0) return false;
  return IMAGE_EXT_SET.has(leaf.slice(dot + 1).toLowerCase());
}

/** Sniff the raster image MIME type from file header magic bytes. */
export function detectImageMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 8) {
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    ) {
      return "image/png";
    }
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return "image/gif";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return "image/bmp";
  }
  return null;
}

function u16BE(b: Uint8Array, i: number): number {
  return (b[i]! << 8) | b[i + 1]!;
}

function u16LE(b: Uint8Array, i: number): number {
  return b[i]! | (b[i + 1]! << 8);
}

function u32BE(b: Uint8Array, i: number): number {
  return (
    ((b[i]! << 24) >>> 0) +
    ((b[i + 1]! << 16) >>> 0) +
    ((b[i + 2]! << 8) >>> 0) +
    (b[i + 3]! >>> 0)
  );
}

function u24LE(b: Uint8Array, i: number): number {
  return b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16);
}

function i32LE(b: Uint8Array, i: number): number {
  return b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16) | (b[i + 3]! << 24);
}

/**
 * Pure header dimension parser for PNG, JPEG, GIF, BMP, and WebP so image
 * extents can be read cleanly without a DOM image decoder in headless builds.
 */
export function readImageDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  const mime = detectImageMime(bytes);
  if (!mime) return null;

  if (mime === "image/png" && bytes.length >= 24) {
    const w = u32BE(bytes, 16);
    const h = u32BE(bytes, 20);
    return w > 0 && h > 0 ? { width: w, height: h } : null;
  }

  if (mime === "image/gif" && bytes.length >= 10) {
    const w = u16LE(bytes, 6);
    const h = u16LE(bytes, 8);
    return w > 0 && h > 0 ? { width: w, height: h } : null;
  }

  if (mime === "image/bmp" && bytes.length >= 26) {
    const w = i32LE(bytes, 18);
    const h = Math.abs(i32LE(bytes, 22));
    return w > 0 && h > 0 ? { width: w, height: h } : null;
  }

  if (mime === "image/jpeg") {
    let i = 2;
    while (i + 3 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i++;
        continue;
      }
      while (i < bytes.length && bytes[i] === 0xff) i++;
      if (i >= bytes.length) break;
      const marker = bytes[i++]!;
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        continue;
      }
      if (i + 1 >= bytes.length) break;
      const segLen = u16BE(bytes, i);
      if (segLen < 2 || i + segLen > bytes.length) break;
      if (
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc &&
        i + 6 < bytes.length
      ) {
        const h = u16BE(bytes, i + 3);
        const w = u16BE(bytes, i + 5);
        return w > 0 && h > 0 ? { width: w, height: h } : null;
      }
      i += segLen;
    }
    return null;
  }

  if (mime === "image/webp" && bytes.length >= 30) {
    const fourcc = String.fromCharCode(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!);
    if (fourcc === "VP8X" && bytes.length >= 30) {
      const w = u24LE(bytes, 24) + 1;
      const h = u24LE(bytes, 27) + 1;
      return w > 0 && h > 0 ? { width: w, height: h } : null;
    }
    if (fourcc === "VP8L" && bytes.length >= 25 && bytes[20] === 0x2f) {
      const bits = i32LE(bytes, 21) >>> 0;
      const w = (bits & 0x3fff) + 1;
      const h = ((bits >> 14) & 0x3fff) + 1;
      return w > 0 && h > 0 ? { width: w, height: h } : null;
    }
    if (fourcc === "VP8 " && bytes.length >= 30 && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      const w = u16LE(bytes, 26) & 0x3fff;
      const h = u16LE(bytes, 28) & 0x3fff;
      return w > 0 && h > 0 ? { width: w, height: h } : null;
    }
  }

  return null;
}

type DecodedDrawable = (CanvasImageSource & { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number });

async function decodeBrowserImage(bytes: Uint8Array, mime: string): Promise<DecodedDrawable | null> {
  if (typeof Blob !== "function") return null;
  const copy = new Uint8Array(bytes);
  const blob = new Blob([copy], { type: mime });

  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(blob);
    } catch {
      // Fall through to HTMLImageElement if createImageBitmap declines this format.
    }
  }

  if (typeof Image === "function" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement | null>((resolve) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => resolve(null);
        el.src = url;
      });
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  return null;
}

/**
 * Open a raster image as a single-page `PdfSheetOpen` so the existing underlay
 * pipeline (render cache, fade, clip, mirror, transforms, plot, UnderlaysPanel)
 * handles images uniformly alongside PDFs.
 */
export async function openImageUnderlaySheet(
  bytes: Uint8Array,
  page: number,
): Promise<PdfSheetOpen> {
  const mime = detectImageMime(bytes);
  if (!mime) return { ok: false, reason: "unreadable" };
  if (page !== 1) return { ok: false, reason: "no-such-page", pages: 1 };

  const headerDims = readImageDimensions(bytes);
  const drawable = await decodeBrowserImage(bytes, mime);

  const width = (drawable?.naturalWidth ?? drawable?.width ?? headerDims?.width ?? 0) | 0;
  const height = (drawable?.naturalHeight ?? drawable?.height ?? headerDims?.height ?? 0) | 0;
  if (!(width > 0 && height > 0)) return { ok: false, reason: "unreadable" };

  const sheet: PdfSheet = {
    page: 1,
    width,
    height,
    async render(canvasContext: unknown, scale: number): Promise<void> {
      if (!drawable || !canvasContext || typeof canvasContext !== "object") return;
      const ctx = canvasContext as {
        drawImage?: (img: CanvasImageSource, dx: number, dy: number, dw: number, dh: number) => void;
        imageSmoothingEnabled?: boolean;
      };
      if (typeof ctx.drawImage !== "function") return;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(
        drawable,
        0,
        0,
        Math.max(1, Math.round(width * scale)),
        Math.max(1, Math.round(height * scale)),
      );
    },
    async countIn(_rect: Bounds): Promise<number> {
      return 0;
    },
    async extractIn(
      _rect: Bounds,
      _nextId: () => EntityId,
      _layer: string,
      options?: { cap?: number },
    ): Promise<PdfExtraction> {
      return {
        entities: [],
        textEntities: 0,
        approximated: 0,
        refused: false,
        count: 0,
        cap: options?.cap ?? DEFAULT_EXTRACT_CAP,
      };
    },
  };

  return { ok: true, sheet };
}
