import { describe, expect, it } from "vitest";
import {
  clearCustomPathTraceHdrCache,
  downsampleEnvMap,
  getCustomPathTraceHdr,
  parseRadianceHdr,
  setCustomPathTraceHdr,
} from "./hdrDecode";

function makeHeader(w: number, h: number): Uint8Array {
  const txt = `#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${h} +X ${w}\n`;
  return new Uint8Array([...txt].map((c) => c.charCodeAt(0)));
}

describe("parseRadianceHdr", () => {
  it("decodes uncompressed RGBE scanlines into linear RGBA floats", () => {
    const hdr = makeHeader(2, 1);
    // Pixel 0: (128, 64, 32, 128) -> (0.5, 0.25, 0.125); Pixel 1: (0, 0, 0, 0) -> black
    const body = new Uint8Array([128, 64, 32, 128, 0, 0, 0, 0]);
    const buf = new Uint8Array(hdr.length + body.length);
    buf.set(hdr, 0);
    buf.set(body, hdr.length);

    const env = parseRadianceHdr(buf);
    expect(env).not.toBeNull();
    expect(env!.width).toBe(2);
    expect(env!.height).toBe(1);
    expect(env!.data[0]).toBeCloseTo(0.5, 4);
    expect(env!.data[1]).toBeCloseTo(0.25, 4);
    expect(env!.data[2]).toBeCloseTo(0.125, 4);
    expect(env!.data[3]).toBe(1);
    expect(env!.data[4]).toBe(0);
    expect(env!.data[5]).toBe(0);
    expect(env!.data[6]).toBe(0);
  });

  it("decodes new-style RLE scanlines (2, 2, wHi, wLo)", () => {
    const w = 8;
    const hdr = makeHeader(w, 1);
    // 4 channels R,G,B,E each run-length encoded for 8 pixels (128+8 = 136)
    const rle = new Uint8Array([
      2, 2, 0, w,
      136, 128, // R = 128
      136, 128, // G = 128
      136, 128, // B = 128
      136, 129, // E = 129 -> scale = 2^(129-136) = 1/128 -> value = 1.0
    ]);
    const buf = new Uint8Array(hdr.length + rle.length);
    buf.set(hdr, 0);
    buf.set(rle, hdr.length);

    const env = parseRadianceHdr(buf);
    expect(env).not.toBeNull();
    expect(env!.width).toBe(w);
    expect(env!.height).toBe(1);
    for (let x = 0; x < w; x++) {
      expect(env!.data[x * 4]).toBeCloseTo(1.0, 4);
      expect(env!.data[x * 4 + 1]).toBeCloseTo(1.0, 4);
      expect(env!.data[x * 4 + 2]).toBeCloseTo(1.0, 4);
    }
  });

  it("rejects malformed headers cleanly", () => {
    expect(parseRadianceHdr(new Uint8Array([1, 2, 3]))).toBeNull();
    const bad = new Uint8Array([..."NOT_HDR\n\n-Y 1 +X 1\n"].map((c) => c.charCodeAt(0)));
    expect(parseRadianceHdr(bad)).toBeNull();
  });

  it("downsamples large env maps and manages cache", () => {
    const data = new Float32Array(16 * 8 * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 2;
      data[i + 1] = 1;
      data[i + 2] = 0.5;
      data[i + 3] = 1;
    }
    const down = downsampleEnvMap({ width: 16, height: 8, data }, 4, 2);
    expect(down.width).toBe(4);
    expect(down.height).toBe(2);
    expect(down.data[0]).toBeCloseTo(2);
    expect(down.data[1]).toBeCloseTo(1);
    expect(down.data[2]).toBeCloseTo(0.5);

    clearCustomPathTraceHdrCache();
    setCustomPathTraceHdr("blob:test", down);
    expect(getCustomPathTraceHdr("blob:test")).toBe(down);
    setCustomPathTraceHdr("blob:test", null);
    expect(getCustomPathTraceHdr("blob:test")).toBeNull();
  });
});
