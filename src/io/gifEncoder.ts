/**
 * Pure zero-dependency animated GIF89a encoder.
 *
 * Uses a fixed 256-entry global color table (6x6x6 RGB cube + 40 neutral grays)
 * for fast, deterministic encoding of Turntable & 2.5D Parallax loops directly
 * in the browser without adding third-party dependencies.
 */

export interface GifFrame {
  readonly rgba: Uint8Array | Uint8ClampedArray;
  readonly delayCs?: number;
}

const LEVELS = [0, 51, 102, 153, 204, 255] as const;

function buildGlobalPalette(): Uint8Array {
  const pal = new Uint8Array(256 * 3);
  let idx = 0;
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 6; g++) {
      for (let b = 0; b < 6; b++) {
        pal[idx * 3] = LEVELS[r]!;
        pal[idx * 3 + 1] = LEVELS[g]!;
        pal[idx * 3 + 2] = LEVELS[b]!;
        idx += 1;
      }
    }
  }
  for (let i = 0; i < 40; i++) {
    const v = Math.round((i / 39) * 255);
    pal[idx * 3] = v;
    pal[idx * 3 + 1] = v;
    pal[idx * 3 + 2] = v;
    idx += 1;
  }
  return pal;
}

function nearestIndex(r: number, g: number, b: number): number {
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  if (maxC - minC <= 12) {
    const lum = Math.round(r * 0.299 + g * 0.587 + b * 0.114);
    return 216 + Math.max(0, Math.min(39, Math.round((lum / 255) * 39)));
  }
  const ri = Math.max(0, Math.min(5, Math.round(r / 51)));
  const gi = Math.max(0, Math.min(5, Math.round(g / 51)));
  const bi = Math.max(0, Math.min(5, Math.round(b / 51)));
  return ri * 36 + gi * 6 + bi;
}

function quantizeFrame(rgba: Uint8Array | Uint8ClampedArray, pixelCount: number): Uint8Array {
  const out = new Uint8Array(pixelCount);
  for (let i = 0; i < pixelCount; i++) {
    const p = i * 4;
    out[i] = nearestIndex(rgba[p] ?? 0, rgba[p + 1] ?? 0, rgba[p + 2] ?? 0);
  }
  return out;
}

function lzwEncode(indices: Uint8Array, minCodeSize = 8): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  const maxTable = 4096;

  let codeSize = minCodeSize + 1;
  let nextCode = endCode + 1;
  let table = new Map<number, number>();

  const out: number[] = [];
  let bitBuf = 0;
  let bitCount = 0;
  const writeBits = (code: number, size: number) => {
    bitBuf |= code << bitCount;
    bitCount += size;
    while (bitCount >= 8) {
      out.push(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  writeBits(clearCode, codeSize);
  if (indices.length > 0) {
    let prefix = indices[0]!;
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i]!;
      const key = (prefix << 8) | k;
      const existing = table.get(key);
      if (existing !== undefined) {
        prefix = existing;
      } else {
        writeBits(prefix, codeSize);
        if (nextCode < maxTable) {
          table.set(key, nextCode);
          nextCode += 1;
          if (nextCode > (1 << codeSize) && codeSize < 12) {
            codeSize += 1;
          }
        } else {
          writeBits(clearCode, codeSize);
          table = new Map<number, number>();
          codeSize = minCodeSize + 1;
          nextCode = endCode + 1;
        }
        prefix = k;
      }
    }
    writeBits(prefix, codeSize);
  }
  writeBits(endCode, codeSize);
  if (bitCount > 0) {
    out.push(bitBuf & 0xff);
  }
  return Uint8Array.from(out);
}

function pushU16(buf: number[], v: number): void {
  buf.push(v & 0xff, (v >> 8) & 0xff);
}

function pushSubBlocks(buf: number[], data: Uint8Array): void {
  for (let i = 0; i < data.length; i += 255) {
    const end = Math.min(data.length, i + 255);
    buf.push(end - i);
    for (let j = i; j < end; j++) {
      buf.push(data[j]!);
    }
  }
  buf.push(0);
}

/**
 * Encode RGBA8 frames into a looping animated GIF89a binary buffer.
 */
export function encodeAnimatedGif(
  width: number,
  height: number,
  frames: readonly GifFrame[],
  options?: { readonly defaultDelayCs?: number; readonly loop?: number },
): Uint8Array {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const defaultDelay = Math.max(2, Math.round(options?.defaultDelayCs ?? 8));
  const loopCount = Math.max(0, Math.floor(options?.loop ?? 0));
  const palette = buildGlobalPalette();
  const out: number[] = [];

  // Header: GIF89a
  out.push(0x47, 0x49, 0x46, 0x38, 0x39, 0x61);

  // Logical Screen Descriptor
  pushU16(out, w);
  pushU16(out, h);
  out.push(0xf7, 0x00, 0x00); // Global color table flag=1, color res=7, sort=0, size=7 (256 colors)

  // Global Color Table
  for (let i = 0; i < palette.length; i++) {
    out.push(palette[i]!);
  }

  // NETSCAPE2.0 looping application extension
  out.push(0x21, 0xff, 0x0b);
  out.push(0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30);
  out.push(0x03, 0x01);
  pushU16(out, loopCount);
  out.push(0x00);

  const pixelCount = w * h;
  for (const frame of frames) {
    const delayCs = Math.max(2, Math.round(frame.delayCs ?? defaultDelay));
    // Graphic Control Extension
    out.push(0x21, 0xf9, 0x04, 0x04);
    pushU16(out, delayCs);
    out.push(0x00, 0x00);

    // Image Descriptor
    out.push(0x2c);
    pushU16(out, 0);
    pushU16(out, 0);
    pushU16(out, w);
    pushU16(out, h);
    out.push(0x00);

    // Image Data (LZW min code size = 8)
    const indexed = quantizeFrame(frame.rgba, pixelCount);
    const lzw = lzwEncode(indexed, 8);
    out.push(0x08);
    pushSubBlocks(out, lzw);
  }

  // Trailer
  out.push(0x3b);
  return Uint8Array.from(out);
}
