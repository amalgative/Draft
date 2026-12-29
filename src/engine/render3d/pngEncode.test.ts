import { describe, expect, it } from "vitest";
import { readImageDimensions } from "../../io/imageUnderlay";
import { crc32 } from "../../io/zipStore";
import { encodeRgbaToPng } from "./pngEncode";

function readUint32Be(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! << 24) |
      (bytes[offset + 1]! << 16) |
      (bytes[offset + 2]! << 8) |
      bytes[offset + 3]!) >>>
    0
  );
}

interface ParsedChunk {
  type: string;
  data: Uint8Array;
  crcOk: boolean;
}

function parsePngChunks(png: Uint8Array): ParsedChunk[] {
  const chunks: ParsedChunk[] = [];
  let pos = 8;
  while (pos + 12 <= png.length) {
    const len = readUint32Be(png, pos);
    const type = String.fromCharCode(
      png[pos + 4]!,
      png[pos + 5]!,
      png[pos + 6]!,
      png[pos + 7]!,
    );
    const data = png.subarray(pos + 8, pos + 8 + len);
    const storedCrc = readUint32Be(png, pos + 8 + len);
    const computedCrc = crc32(png.subarray(pos + 4, pos + 8 + len));
    chunks.push({ type, data, crcOk: storedCrc === computedCrc });
    pos += 12 + len;
    if (type === "IEND") break;
  }
  return chunks;
}

async function decodeZlib(idat: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate");
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();
  const parts: Uint8Array[] = [];
  const copy = new Uint8Array(idat.byteLength);
  copy.set(idat);
  const reading = (async () => {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) parts.push(value);
    }
  })();
  await writer.write(copy);
  await writer.close();
  await reading;
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.byteLength;
  }
  return out;
}

function unfilterSubRows(raw: Uint8Array, width: number, height: number): Uint8Array {
  const rowBytes = width * 4;
  const stride = rowBytes + 1;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * stride]!;
    expect(filter).toBe(1);
    for (let x = 0; x < rowBytes; x++) {
      const left = x >= 4 ? rgba[y * rowBytes + x - 4]! : 0;
      rgba[y * rowBytes + x] = (raw[y * stride + 1 + x]! + left) & 0xff;
    }
  }
  return rgba;
}

describe("encodeRgbaToPng", () => {
  it("encodes valid PNG signature, IHDR dimensions, CRCs, and round-trips pixels", async () => {
    const width = 37;
    const height = 73; // crosses STRIP_ROWS = 64 boundary
    const rgba = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        rgba[i] = (x * 7 + y * 3) & 0xff;
        rgba[i + 1] = (x * 2 + y * 11) & 0xff;
        rgba[i + 2] = (x * 13 ^ y * 5) & 0xff;
        rgba[i + 3] = 255 - ((x + y) & 0x3f);
      }
    }

    const png = await encodeRgbaToPng(rgba, width, height);
    expect(Array.from(png.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(readImageDimensions(png)).toEqual({ width, height });

    const chunks = parsePngChunks(png);
    expect(chunks.map((c) => c.type)).toEqual(["IHDR", "IDAT", "IEND"]);
    for (const c of chunks) {
      expect(c.crcOk).toBe(true);
    }

    const raw = await decodeZlib(chunks[1]!.data);
    const decoded = unfilterSubRows(raw, width, height);
    expect(decoded).toEqual(rgba);
  });

  it("rejects mismatched buffer sizes", async () => {
    await expect(encodeRgbaToPng(new Uint8Array(12), 4, 4)).rejects.toThrow(/expected 64 bytes/);
  });

  it("round-trips via stored deflate fallback when CompressionStream is absent", async () => {
    const prev = globalThis.CompressionStream;
    try {
      // @ts-expect-error testing runtime fallback when CompressionStream is absent
      globalThis.CompressionStream = undefined;
      const width = 8;
      const height = 5;
      const rgba = new Uint8Array(width * height * 4);
      for (let i = 0; i < rgba.length; i++) rgba[i] = (i * 29) & 0xff;

      const png = await encodeRgbaToPng(rgba, width, height);
      const chunks = parsePngChunks(png);
      expect(chunks.map((c) => c.type)).toEqual(["IHDR", "IDAT", "IEND"]);
      for (const c of chunks) expect(c.crcOk).toBe(true);
      const raw = await decodeZlib(chunks[1]!.data);
      const decoded = unfilterSubRows(raw, width, height);
      expect(decoded).toEqual(rgba);
    } finally {
      globalThis.CompressionStream = prev;
    }
  });
});
