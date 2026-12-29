/**
 * Pure TypeScript streaming RGBA8 → PNG encoder.
 *
 * Uses PNG Sub filtering (filter type 1) and streams 64-row strips through
 * `CompressionStream("deflate")` (reading compressed chunks concurrently with
 * writes) so even 16K (`15360×8640`) captures keep peak scratch memory small.
 * Falls back to RFC 1950 stored deflate blocks when `CompressionStream` is
 * unavailable.
 */

import { crc32 } from "../../io/zipStore";

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const STRIP_ROWS = 64;
const STORED_BLOCK_MAX = 65535;

function writeUint32Be(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  writeUint32Be(out, 0, data.length);
  out[4] = type.charCodeAt(0);
  out[5] = type.charCodeAt(1);
  out[6] = type.charCodeAt(2);
  out[7] = type.charCodeAt(3);
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  writeUint32Be(out, 8 + data.length, crc);
  return out;
}

function adler32Update(state: number, data: Uint8Array): number {
  let s1 = state & 0xffff;
  let s2 = (state >>> 16) & 0xffff;
  for (let i = 0; i < data.length; i++) {
    s1 += data[i]!;
    if (s1 >= 65521) s1 -= 65521;
    s2 += s1;
    if (s2 >= 65521) s2 -= 65521;
  }
  return ((s2 << 16) | s1) >>> 0;
}

function encodeSubFilteredStrip(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  yStart: number,
  rowCount: number,
  out: Uint8Array,
): Uint8Array {
  const rowBytes = width * 4;
  const stride = rowBytes + 1;
  const used = rowCount * stride;
  for (let r = 0; r < rowCount; r++) {
    const srcRow = (yStart + r) * rowBytes;
    const dstRow = r * stride;
    out[dstRow] = 1; // Sub filter
    for (let x = 0; x < 4; x++) {
      out[dstRow + 1 + x] = rgba[srcRow + x]!;
    }
    for (let x = 4; x < rowBytes; x++) {
      out[dstRow + 1 + x] = (rgba[srcRow + x]! - rgba[srcRow + x - 4]!) & 0xff;
    }
  }
  return out.subarray(0, used);
}

function concatUint8(chunks: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  return out;
}

async function compressWithStream(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): Promise<Uint8Array> {
  const cs = new CompressionStream("deflate");
  const writer = cs.writable.getWriter();
  const reader = cs.readable.getReader();
  const chunks: Uint8Array[] = [];

  const readLoop = (async () => {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) chunks.push(value);
    }
  })();

  const stride = width * 4 + 1;
  const stripBuf = new Uint8Array(Math.min(STRIP_ROWS, height) * stride);
  for (let y = 0; y < height; y += STRIP_ROWS) {
    const rows = Math.min(STRIP_ROWS, height - y);
    const slice = encodeSubFilteredStrip(rgba, width, y, rows, stripBuf);
    // Copy slice because CompressionStream may retain the chunk asynchronously.
    const chunk = new Uint8Array(slice.byteLength);
    chunk.set(slice);
    await writer.write(chunk);
  }
  await writer.close();
  await readLoop;

  return concatUint8(chunks);
}

function compressStoredZlib(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): Uint8Array {
  const stride = width * 4 + 1;
  const totalRaw = height * stride;
  const blockCount = Math.max(1, Math.ceil(totalRaw / STORED_BLOCK_MAX));
  const out = new Uint8Array(2 + blockCount * 5 + totalRaw + 4);
  out[0] = 0x78; // CMF: deflate, 32K window
  out[1] = 0x01; // FLG: no dict, fastest, check bits

  let outPos = 2;
  let adler = 1;
  const rowBuf = new Uint8Array(stride);
  let pending = new Uint8Array(0);
  let pendingPos = 0;
  let y = 0;
  let remaining = totalRaw;

  const nextBytes = (maxLen: number): Uint8Array => {
    const block = new Uint8Array(Math.min(maxLen, remaining));
    let filled = 0;
    while (filled < block.length) {
      if (pendingPos >= pending.length) {
        pending = encodeSubFilteredStrip(rgba, width, y, 1, rowBuf);
        pendingPos = 0;
        y += 1;
      }
      const avail = pending.length - pendingPos;
      const take = Math.min(avail, block.length - filled);
      block.set(pending.subarray(pendingPos, pendingPos + take), filled);
      pendingPos += take;
      filled += take;
    }
    remaining -= filled;
    return block;
  };

  for (let b = 0; b < blockCount; b++) {
    const isLast = b === blockCount - 1;
    const payload = nextBytes(STORED_BLOCK_MAX);
    adler = adler32Update(adler, payload);
    const len = payload.length;
    const nlen = (~len) & 0xffff;
    out[outPos++] = isLast ? 0x01 : 0x00;
    out[outPos++] = len & 0xff;
    out[outPos++] = (len >>> 8) & 0xff;
    out[outPos++] = nlen & 0xff;
    out[outPos++] = (nlen >>> 8) & 0xff;
    out.set(payload, outPos);
    outPos += len;
  }

  writeUint32Be(out, outPos, adler);
  return out;
}

/**
 * Encode a top-down RGBA8 pixel buffer into a valid PNG byte array.
 */
export async function encodeRgbaToPng(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): Promise<Uint8Array> {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  if (rgba.byteLength !== w * h * 4) {
    throw new Error(`encodeRgbaToPng: expected ${w * h * 4} bytes for ${w}x${h}, got ${rgba.byteLength}`);
  }

  const ihdr = new Uint8Array(13);
  writeUint32Be(ihdr, 0, w);
  writeUint32Be(ihdr, 4, h);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression method
  ihdr[11] = 0; // filter method
  ihdr[12] = 0; // interlace method

  const idatPayload =
    typeof CompressionStream !== "undefined"
      ? await compressWithStream(rgba, w, h)
      : compressStoredZlib(rgba, w, h);

  const cIhdr = pngChunk("IHDR", ihdr);
  const cIdat = pngChunk("IDAT", idatPayload);
  const cIend = pngChunk("IEND", new Uint8Array(0));

  const out = new Uint8Array(PNG_SIGNATURE.length + cIhdr.length + cIdat.length + cIend.length);
  let pos = 0;
  out.set(PNG_SIGNATURE, pos);
  pos += PNG_SIGNATURE.length;
  out.set(cIhdr, pos);
  pos += cIhdr.length;
  out.set(cIdat, pos);
  pos += cIdat.length;
  out.set(cIend, pos);
  return out;
}
