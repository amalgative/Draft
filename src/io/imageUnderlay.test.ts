import { describe, expect, it } from "vitest";
import {
  detectImageMime,
  isImageUnderlayPath,
  openImageUnderlaySheet,
  readImageDimensions,
} from "./imageUnderlay";
import type { EntityId } from "../engine/scene/entity";

function pngHeader(width: number, height: number): Uint8Array {
  const b = new Uint8Array(24);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const dv = new DataView(b.buffer);
  dv.setUint32(16, width, false);
  dv.setUint32(20, height, false);
  return b;
}

function gifHeader(width: number, height: number): Uint8Array {
  const b = new Uint8Array(10);
  b.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0);
  const dv = new DataView(b.buffer);
  dv.setUint16(6, width, true);
  dv.setUint16(8, height, true);
  return b;
}

function bmpHeader(width: number, height: number): Uint8Array {
  const b = new Uint8Array(26);
  b[0] = 0x42;
  b[1] = 0x4d;
  const dv = new DataView(b.buffer);
  dv.setInt32(18, width, true);
  dv.setInt32(22, height, true);
  return b;
}

function jpegHeader(width: number, height: number): Uint8Array {
  // SOI + APP0 (length 4) + SOF0 (length 9, precision 8, height BE, width BE)
  const b = new Uint8Array(2 + 6 + 9);
  b[0] = 0xff;
  b[1] = 0xd8;
  b[2] = 0xff;
  b[3] = 0xe0;
  const dv = new DataView(b.buffer);
  dv.setUint16(4, 4, false);
  b[8] = 0xff;
  b[9] = 0xc0;
  dv.setUint16(10, 7, false);
  b[12] = 8;
  dv.setUint16(13, height, false);
  dv.setUint16(15, width, false);
  return b;
}

describe("image underlay path and format detection", () => {
  it("recognizes supported image extensions across native and browser token paths", () => {
    expect(isImageUnderlayPath("/plans/site.png")).toBe(true);
    expect(isImageUnderlayPath("C:\\Plans\\SCAN.JPG")).toBe(true);
    expect(isImageUnderlayPath("mem:abc1/photo.jpeg")).toBe(true);
    expect(isImageUnderlayPath("fsa:xyz2/diagram.webp")).toBe(true);
    expect(isImageUnderlayPath("sketch.gif")).toBe(true);
    expect(isImageUnderlayPath("scan.bmp")).toBe(true);
    expect(isImageUnderlayPath("/plans/A-101.pdf")).toBe(false);
    expect(isImageUnderlayPath("/plans/drawing.amdr")).toBe(false);
    expect(isImageUnderlayPath("noextension")).toBe(false);
  });

  it("sniffs MIME types and parses header dimensions for PNG, GIF, BMP, and JPEG", () => {
    const png = pngHeader(1920, 1080);
    expect(detectImageMime(png)).toBe("image/png");
    expect(readImageDimensions(png)).toEqual({ width: 1920, height: 1080 });

    const gif = gifHeader(640, 480);
    expect(detectImageMime(gif)).toBe("image/gif");
    expect(readImageDimensions(gif)).toEqual({ width: 640, height: 480 });

    const bmp = bmpHeader(800, -600);
    expect(detectImageMime(bmp)).toBe("image/bmp");
    expect(readImageDimensions(bmp)).toEqual({ width: 800, height: 600 });

    const jpg = jpegHeader(1200, 900);
    expect(detectImageMime(jpg)).toBe("image/jpeg");
    expect(readImageDimensions(jpg)).toEqual({ width: 1200, height: 900 });

    expect(detectImageMime(new Uint8Array([1, 2, 3, 4]))).toBeNull();
    expect(readImageDimensions(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });

  it("opens valid images as a single-page sheet and refuses corrupt bytes or page > 1", async () => {
    const opened = await openImageUnderlaySheet(pngHeader(1024, 768), 1);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.sheet.page).toBe(1);
    expect(opened.sheet.width).toBe(1024);
    expect(opened.sheet.height).toBe(768);
    expect(await opened.sheet.countIn({ minX: 0, minY: 0, maxX: 100, maxY: 100 })).toBe(0);
    const extracted = await opened.sheet.extractIn(
      { minX: 0, minY: 0, maxX: 100, maxY: 100 },
      () => "id1" as EntityId,
      "0",
    );
    expect(extracted.entities).toEqual([]);
    expect(extracted.refused).toBe(false);

    expect(await openImageUnderlaySheet(pngHeader(1024, 768), 2)).toEqual({
      ok: false,
      reason: "no-such-page",
      pages: 1,
    });
    expect(await openImageUnderlaySheet(new Uint8Array([0, 1, 2]), 1)).toEqual({
      ok: false,
      reason: "unreadable",
    });
  });
});
