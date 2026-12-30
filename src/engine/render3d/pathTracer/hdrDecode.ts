/**
 * Pure TypeScript Radiance `.hdr` (RGBE) decoder + downsampler for path tracing.
 *
 * Supports both uncompressed and new-style RLE (`2, 2, wHi, wLo`) scanlines
 * with zero external dependencies, producing a linear `Float32Array` RGBA
 * equirectangular map safe to upload directly to WebGL2 or Rust `wgpu`.
 */

import type { PathTraceEnvMap } from "./sceneSnapshot";

const MAX_RADIANCE = 64.0;

function readLine(bytes: Uint8Array, pos: { i: number }): string | null {
  const start = pos.i;
  while (pos.i < bytes.length && bytes[pos.i] !== 0x0a) {
    pos.i += 1;
  }
  if (pos.i >= bytes.length) return null;
  let end = pos.i;
  if (end > start && bytes[end - 1] === 0x0d) end -= 1;
  pos.i += 1;
  let s = "";
  for (let k = start; k < end; k++) {
    s += String.fromCharCode(bytes[k]!);
  }
  return s;
}

function rgbeToRgb(r: number, g: number, b: number, e: number): [number, number, number] {
  if (e === 0) return [0, 0, 0];
  const scale = Math.ldexp ? Math.ldexp(1.0, e - 136) : Math.pow(2.0, e - 136);
  const rv = Math.min(MAX_RADIANCE, Math.max(0, Number.isFinite(r * scale) ? r * scale : 0));
  const gv = Math.min(MAX_RADIANCE, Math.max(0, Number.isFinite(g * scale) ? g * scale : 0));
  const bv = Math.min(MAX_RADIANCE, Math.max(0, Number.isFinite(b * scale) ? b * scale : 0));
  return [rv, gv, bv];
}

declare global {
  interface Math {
    ldexp?: (x: number, exp: number) => number;
  }
}

/**
 * Decode a Radiance `.hdr` (RGBE) file into a linear `Float32Array` RGBA map.
 * Returns `null` if the header or scanline payload is invalid/truncated.
 */
export function parseRadianceHdr(bytes: Uint8Array): PathTraceEnvMap | null {
  if (bytes.byteLength < 16) return null;
  const pos = { i: 0 };
  const sig = readLine(bytes, pos);
  if (!sig || (!sig.startsWith("#?RADIANCE") && !sig.startsWith("#?RGBE"))) {
    return null;
  }

  let isRgbe = true;
  while (true) {
    const line = readLine(bytes, pos);
    if (line === null) return null;
    if (line === "") break;
    if (line.startsWith("FORMAT=")) {
      isRgbe = line.includes("32-bit_rle_rgbe");
    }
  }
  if (!isRgbe) return null;

  const resLine = readLine(bytes, pos);
  if (!resLine) return null;
  const match = /^([+-]Y)\s+(\d+)\s+([+-]X)\s+(\d+)$/.exec(resLine.trim());
  if (!match) return null;

  const height = Number(match[2]);
  const width = Number(match[4]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  if (width > 8192 || height > 4096) return null;

  const out = new Float32Array(width * height * 4);
  const scan = new Uint8Array(width * 4);

  for (let y = 0; y < height; y++) {
    const dstY = match[1] === "+Y" ? height - 1 - y : y;
    const rowOff = dstY * width * 4;

    const useRle =
      width >= 8 &&
      width <= 0x7fff &&
      pos.i + 4 <= bytes.length &&
      bytes[pos.i] === 2 &&
      bytes[pos.i + 1] === 2 &&
      (bytes[pos.i + 2]! & 0x80) === 0;

    if (useRle) {
      const scanW = (bytes[pos.i + 2]! << 8) | bytes[pos.i + 3]!;
      if (scanW !== width) return null;
      pos.i += 4;
      for (let c = 0; c < 4; c++) {
        let x = 0;
        while (x < width) {
          if (pos.i >= bytes.length) return null;
          const code = bytes[pos.i++]!;
          if (code > 128) {
            const count = code - 128;
            if (count === 0 || x + count > width || pos.i >= bytes.length) return null;
            const val = bytes[pos.i++]!;
            for (let k = 0; k < count; k++) {
              scan[(x + k) * 4 + c] = val;
            }
            x += count;
          } else {
            const count = code;
            if (count === 0 || x + count > width || pos.i + count > bytes.length) return null;
            for (let k = 0; k < count; k++) {
              scan[(x + k) * 4 + c] = bytes[pos.i++]!;
            }
            x += count;
          }
        }
      }
    } else {
      const needed = width * 4;
      if (pos.i + needed > bytes.length) return null;
      scan.set(bytes.subarray(pos.i, pos.i + needed));
      pos.i += needed;
    }

    for (let x = 0; x < width; x++) {
      const dstX = match[3] === "-X" ? width - 1 - x : x;
      const [r, g, b] = rgbeToRgb(
        scan[x * 4]!,
        scan[x * 4 + 1]!,
        scan[x * 4 + 2]!,
        scan[x * 4 + 3]!,
      );
      const o = rowOff + dstX * 4;
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = 1.0;
    }
  }

  return { width, height, data: out };
}

/**
 * Downsample an equirectangular RGBA float map to at most `maxW x maxH` using box averaging.
 */
export function downsampleEnvMap(
  env: PathTraceEnvMap,
  maxW = 512,
  maxH = 256,
): PathTraceEnvMap {
  if (env.width <= maxW && env.height <= maxH) return env;
  const scale = Math.min(maxW / env.width, maxH / env.height);
  const w = Math.max(1, Math.round(env.width * scale));
  const h = Math.max(1, Math.round(env.height * scale));
  const out = new Float32Array(w * h * 4);
  const sx = env.width / w;
  const sy = env.height / h;

  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sy);
    const y1 = Math.min(env.height, Math.max(y0 + 1, Math.floor((y + 1) * sy)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sx);
      const x1 = Math.min(env.width, Math.max(x0 + 1, Math.floor((x + 1) * sx)));
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let cnt = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * env.width + xx) * 4;
          sr += env.data[i]!;
          sg += env.data[i + 1]!;
          sb += env.data[i + 2]!;
          cnt += 1;
        }
      }
      const inv = cnt > 0 ? 1 / cnt : 0;
      const o = (y * w + x) * 4;
      out[o] = sr * inv;
      out[o + 1] = sg * inv;
      out[o + 2] = sb * inv;
      out[o + 3] = 1.0;
    }
  }
  return { width: w, height: h, data: out };
}

const customHdrCache = new Map<string, PathTraceEnvMap>();

export function setCustomPathTraceHdr(url: string, env: PathTraceEnvMap | null): void {
  if (!url) return;
  if (!env) customHdrCache.delete(url);
  else customHdrCache.set(url, env);
}

export function getCustomPathTraceHdr(url: string | null | undefined): PathTraceEnvMap | null {
  if (!url) return null;
  return customHdrCache.get(url) ?? null;
}

export function clearCustomPathTraceHdrCache(): void {
  customHdrCache.clear();
}
