/**
 * The **R2007 (`AC1021`) DWG container**, read.
 *
 * ## ⛔⛔ WHY THIS IS A MODULE OF ITS OWN
 *
 * R2004 and R2010+ share a container (`dwg.ts`: an obfuscated system header at
 * 0x80, 20-byte system page headers, type-2 compression). **R2007 shares none
 * of it.** Its 0x400-byte file header is Reed-Solomon encoded and compressed
 * with a different LZ77 variant, its page map and section map are "system
 * pages" of the same kind, and every data page is Reed-Solomon encoded too. The
 * R2004 reader's `readDwgSystemHeader` returns null on an AC1021 file before a
 * single object is looked at, which is why 2007 drawings were refused.
 *
 * ```
 * 0x000 .. 0x07F   meta data       §5.2 — version, codepage, a few addresses
 * 0x080 .. 0x47F   file header     §5.2 — RS(255,239) ×3, interleaved, then
 *                                  compressed; 0x28 bytes of check data at the end
 * 0x480 ..         pages           §5.1 — every page's stream position is
 *                                  0x480 + the running total of the page map's sizes
 * ```
 *
 * ## What reading needs, and what it does not
 *
 * - **Reed-Solomon (§5.13).** A clean file decodes by de-interleaving and
 *   dropping the parity bytes. The parity is CHECKED here anyway (every block's
 *   syndromes), because a de-interleave that is off by one still produces bytes
 *   — only the parity says they are the right ones — and a block that fails is
 *   CORRECTED (Berlekamp–Massey, up to 8 bytes per system block and 2 per data
 *   block) rather than handed on.
 * - **The R21 decompressor (§5.10)**, which is not R2004's §4.7.
 * - **Not** the CRC random encoding (§5.11) or the 64-bit CRCs (§5.12): those
 *   protect the header's own fields, and a writer needs them. The reader's
 *   oracles are the parity, the decompressed lengths, and the sections' names.
 */

import { assembleDwgSection, readDwgHeader, readDwgPageMap, readDwgSectionMap, readDwgSystemHeader } from "./dwg";

/* ------------------------------------------------------------------ *
 * Reed-Solomon — §5.13
 * ------------------------------------------------------------------ */

/**
 * One of §5.13's two RS configurations. `poly` is the primitive polynomial with
 * its x⁸ term: §5.13 gives the coefficients of x⁰..x⁷, `(1,0,1,1,1,0,0,0)` for
 * data pages and `(1,0,0,1,0,1,1,0)` for system pages.
 */
export interface DwgRsCode {
  readonly n: number;
  readonly k: number;
  readonly poly: number;
}

/** §5.13: data pages, (255, 251), x⁸+x⁴+x³+x²+1. Corrects 2 bytes a block. */
export const DWG_RS_DATA: DwgRsCode = { n: 255, k: 251, poly: 0x11d };
/** §5.13: system pages and the file header, (255, 239), x⁸+x⁶+x⁵+x³+1. Corrects 8. */
export const DWG_RS_SYSTEM: DwgRsCode = { n: 255, k: 239, poly: 0x169 };

interface Gf {
  exp: Uint8Array;
  log: Uint8Array;
}
const fields = new Map<number, Gf>();
function gf(poly: number): Gf {
  let f = fields.get(poly);
  if (f) return f;
  const exp = new Uint8Array(512);
  const log = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    exp[i] = x;
    log[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= poly;
  }
  for (let i = 255; i < 512; i++) exp[i] = exp[i - 255]!;
  f = { exp, log };
  fields.set(poly, f);
  return f;
}
const mul = (f: Gf, a: number, b: number) => (a === 0 || b === 0 ? 0 : f.exp[f.log[a]! + f.log[b]!]!);
const div = (f: Gf, a: number, b: number) => (a === 0 ? 0 : f.exp[(f.log[a]! + 255 - f.log[b]!) % 255]!);
/** α^e for any integer e. */
const pow = (f: Gf, e: number) => f.exp[((e % 255) + 255) % 255]!;

/**
 * ⚠⚠ **THE CODEWORD CONVENTION, MEASURED ON THE REAL FILE RATHER THAN CHOSEN.**
 *
 * §5.13 names Simon Rockliff's 1989 implementation as its example. In that
 * convention the stored block is the `k` data bytes followed by the `n − k`
 * parity bytes, and the codeword POLYNOMIAL puts the parity at the low degrees:
 * coefficient `i` is parity byte `i` for `i < n − k`, and data byte
 * `i − (n − k)` above that. Generator roots are α¹..α^(n−k).
 *
 * The file settles it rather than the citation: under this reading every
 * system block and every data block of `Library_sketch.dwg` has all-zero
 * syndromes (`dwgR2007.test.ts`). The obvious alternative — the stored order as
 * the polynomial's descending coefficients — leaves every block non-zero.
 */
function coefficient(block: Uint8Array, code: DwgRsCode, i: number): number {
  const parity = code.n - code.k;
  return i < parity ? block[code.k + i]! : block[i - parity]!;
}
function position(code: DwgRsCode, i: number): number {
  const parity = code.n - code.k;
  return i < parity ? code.k + i : i - parity;
}

/** The syndromes S₁..S₂ₜ of one stored block. All zero means a valid codeword. */
export function dwgRsSyndromes(block: Uint8Array, code: DwgRsCode): number[] {
  const f = gf(code.poly);
  const out: number[] = [];
  for (let j = 1; j <= code.n - code.k; j++) {
    const a = pow(f, j);
    let s = 0;
    // Horner from the highest degree down.
    for (let i = code.n - 1; i >= 0; i--) s = mul(f, s, a) ^ coefficient(block, code, i);
    out.push(s);
  }
  return out;
}

/**
 * Correct one stored block in place. Returns the number of bytes corrected, 0
 * for a clean block, or −1 when the damage is beyond the code.
 *
 * Berlekamp–Massey for the error locator, a Chien search for its roots, and
 * Forney for the values — the textbook decoder (Lin & Costello ch. 7, which
 * §5.13 recommends). With roots starting at α¹ Forney needs no X^(1−b) factor.
 */
export function dwgRsCorrect(block: Uint8Array, code: DwgRsCode): number {
  const f = gf(code.poly);
  const S = dwgRsSyndromes(block, code);
  if (S.every((s) => s === 0)) return 0;
  const twoT = code.n - code.k;

  let lambda = [1];
  let prev = [1];
  let L = 0;
  let m = 1;
  let b = 1;
  for (let r = 0; r < twoT; r++) {
    let d = S[r]!;
    for (let i = 1; i <= L; i++) d ^= mul(f, lambda[i] ?? 0, S[r - i]!);
    if (d === 0) {
      m++;
      continue;
    }
    const coef = div(f, d, b);
    const next = lambda.slice();
    for (let i = 0; i < prev.length; i++) {
      while (next.length <= i + m) next.push(0);
      next[i + m] ^= mul(f, coef, prev[i]!);
    }
    if (2 * L <= r) {
      prev = lambda;
      L = r + 1 - L;
      b = d;
      m = 1;
    } else {
      m++;
    }
    lambda = next;
  }
  if (L === 0 || L > twoT / 2) return -1;

  // Chien: X = α^i is an error location when Λ(α^−i) = 0.
  const evalPoly = (p: number[], x: number) => {
    let v = 0;
    for (let i = p.length - 1; i >= 0; i--) v = mul(f, v, x) ^ p[i]!;
    return v;
  };
  const found: number[] = [];
  for (let i = 0; i < code.n; i++) if (evalPoly(lambda, pow(f, -i)) === 0) found.push(i);
  if (found.length !== L) return -1;

  // Ω(x) = S(x)·Λ(x) mod x^2t, and Λ′ is the formal derivative (odd terms).
  const omega = new Array<number>(twoT).fill(0);
  for (let i = 0; i < twoT; i++) {
    for (let j = 0; j < lambda.length && i + j < twoT; j++) omega[i + j] ^= mul(f, S[i]!, lambda[j]!);
  }
  const derivative = lambda.map((c, i) => (i % 2 === 1 ? c : 0)).slice(1);
  for (const i of found) {
    const xInv = pow(f, -i);
    const denominator = evalPoly(derivative, xInv);
    if (denominator === 0) return -1;
    const value = div(f, evalPoly(omega, xInv), denominator);
    block[position(code, i)] ^= value;
  }
  return dwgRsSyndromes(block, code).every((s) => s === 0) ? found.length : -1;
}

/** What an RS decode did, alongside its data. */
export interface DwgRsResult {
  /** The data bytes of every block, in order: `blocks × k` of them. */
  data: Uint8Array;
  blocks: number;
  /** Blocks whose parity did not check and were corrected. */
  corrected: number;
  /** Blocks beyond correction. Their data is passed through as stored. */
  uncorrectable: number;
}

/**
 * Decode `blocks` RS codewords starting at `encoded[0]`.
 *
 * §5.13.2, **interleaved**: block `b`'s byte `j` is at `j × blocks + b`.
 * §5.13.1, **not interleaved**: *"All original data blocks are followed by the
 * parity byte blocks"* — every block's `k` data bytes in order, then every
 * block's `n − k` parity bytes in the same order.
 *
 * ⚠ Returns null only when the bytes are not there. Parity failures are counted
 * rather than refused, so a caller can say which page was damaged; the
 * decompressor and the section's own structure are the next line.
 */
export function decodeDwgRs(
  encoded: Uint8Array,
  blocks: number,
  code: DwgRsCode,
  interleaved: boolean,
): DwgRsResult | null {
  if (blocks < 0 || encoded.length < blocks * code.n) return null;
  const parity = code.n - code.k;
  const data = new Uint8Array(blocks * code.k);
  const block = new Uint8Array(code.n);
  let corrected = 0;
  let uncorrectable = 0;
  for (let b = 0; b < blocks; b++) {
    if (interleaved) {
      for (let j = 0; j < code.n; j++) block[j] = encoded[j * blocks + b]!;
    } else {
      block.set(encoded.subarray(b * code.k, (b + 1) * code.k), 0);
      const p = blocks * code.k + b * parity;
      block.set(encoded.subarray(p, p + parity), code.k);
    }
    const fixed = dwgRsCorrect(block, code);
    if (fixed > 0) corrected++;
    else if (fixed < 0) uncorrectable++;
    data.set(block.subarray(0, code.k), b * code.k);
  }
  return { data, blocks, corrected, uncorrectable };
}

/* ------------------------------------------------------------------ *
 * Decompression — §5.10
 * ------------------------------------------------------------------ */

/**
 * §5.10.1's literal copy for 1–32 bytes: each row lists the blocks in TARGET
 * order as `[size, source offset]`, and a block of size 2, 3, 4, 8 or 16 is
 * itself copied by its own row — so "2 [5]" means the 2-byte copy (which
 * swaps) applied at source offset 5.
 *
 * ⚠⚠ **The literal bytes are SHUFFLED, not copied.** A straight `set()` is
 * right for no length but 1, 4 and 8, and the file header's 0x110 bytes do not
 * decode into their documented fields under it.
 */
const LITERAL_BLOCKS: readonly (readonly (readonly [number, number])[])[] = [
  [],
  [[1, 0]],
  [[1, 1], [1, 0]],
  [[1, 2], [1, 1], [1, 0]],
  [[1, 0], [1, 1], [1, 2], [1, 3]],
  [[1, 4], [4, 0]],
  [[1, 5], [4, 1], [1, 0]],
  [[2, 5], [4, 1], [1, 0]],
  [[4, 0], [4, 4]],
  [[1, 8], [8, 0]],
  [[1, 9], [8, 1], [1, 0]],
  [[2, 9], [8, 1], [1, 0]],
  [[4, 8], [8, 0]],
  [[1, 12], [4, 8], [8, 0]],
  [[1, 13], [4, 9], [8, 1], [1, 0]],
  [[2, 13], [4, 9], [8, 1], [1, 0]],
  [[8, 8], [8, 0]],
  [[8, 9], [1, 8], [8, 0]],
  [[1, 17], [16, 1], [1, 0]],
  [[3, 16], [16, 0]],
  [[4, 16], [16, 0]],
  [[1, 20], [4, 16], [16, 0]],
  [[2, 20], [4, 16], [16, 0]],
  [[3, 20], [4, 16], [16, 0]],
  [[8, 16], [16, 0]],
  [[8, 17], [1, 16], [16, 0]],
  [[1, 25], [8, 17], [1, 16], [16, 0]],
  [[2, 25], [8, 17], [1, 16], [16, 0]],
  [[4, 24], [8, 16], [16, 0]],
  [[1, 28], [4, 24], [8, 16], [16, 0]],
  [[2, 28], [4, 24], [8, 16], [16, 0]],
  [[1, 30], [4, 26], [8, 18], [16, 2], [2, 0]],
  [[16, 16], [16, 0]],
];

/** The source index each target byte of an n-byte literal copy reads, 1 ≤ n ≤ 32. */
const LITERAL_ORDER: readonly Int32Array[] = (() => {
  const orders: Int32Array[] = [new Int32Array(0)];
  const expand = (n: number, base: number, into: number[]) => {
    if (n === 1) {
      into.push(base);
      return;
    }
    for (const [size, at] of LITERAL_BLOCKS[n]!) expand(size, base + at, into);
  };
  for (let n = 1; n <= 32; n++) {
    const into: number[] = [];
    expand(n, 0, into);
    orders.push(Int32Array.from(into));
  }
  return orders;
})();

/** Exported for the tests: the permutation an n-byte literal applies. */
export function dwgR21LiteralOrder(n: number): number[] {
  return Array.from(LITERAL_ORDER[n] ?? []);
}

/**
 * ⚠⚠ **THE R2007 DECOMPRESSOR, §5.10 — NOT R2004's §4.7.** Another LZ77
 * variant: a run of literal bytes, then one or more back references, each
 * opcode's low three bits the length of the literal run that follows it.
 *
 * ⚠ Like §4.7 the back reference may be longer than its offset, so the copy
 * runs byte by byte and reads what it has just written.
 *
 * Returns null on any overrun, and unless exactly `size` bytes were produced.
 */
export function decompressDwgR21(src: Uint8Array, size: number): Uint8Array | null {
  const out = new Uint8Array(size);
  const end = src.length;
  let i = 0;
  let o = 0;
  let length = 0;
  if (end === 0) return size === 0 ? out : null;
  let op = src[i++]!;
  /**
   * §5.10: a first opcode with high nibble 2 — *"the source buffer pointer is
   * advanced 2 bytes, and a length is read from the next byte, bitwise and-ed
   * with 0x07; the pointer is advanced another byte (3 bytes in total)"*.
   *
   * ⚠ Three bytes AFTER the opcode, so the literal starts at 4. Read as three
   * in total from the start, the header's first literal is `02 00` rather than
   * `00 70`, and the 0x70 header size never appears. It is a zero-length
   * case-2 back reference, and its final byte's low bits are the literal
   * length exactly as for every other back reference.
   */
  if (op >> 4 === 2) {
    if (end < 4) return null;
    length = src[3]! & 7;
    i = 4;
  }

  const literal = (n: number): boolean => {
    if (i + n > end || o + n > size) return false;
    while (n >= 32) {
      const order = LITERAL_ORDER[32]!;
      for (let k = 0; k < 32; k++) out[o + k] = src[i + order[k]!]!;
      i += 32;
      o += 32;
      n -= 32;
    }
    if (n > 0) {
      const order = LITERAL_ORDER[n]!;
      for (let k = 0; k < n; k++) out[o + k] = src[i + order[k]!]!;
      i += n;
      o += n;
    }
    return true;
  };

  /** §5.10.2's ReadInstructions: returns [offset, length] and updates `op`. */
  const instruction = (): [number, number] | null => {
    let off: number;
    let len: number;
    switch (op >> 4) {
      case 0: {
        if (i + 2 > end) return null;
        len = (op & 0xf) + 0x13;
        off = src[i++]!;
        op = src[i++]!;
        len += (op >> 3) & 0x10;
        off = ((op & 0x78) << 5) + 1 + off;
        break;
      }
      case 1: {
        if (i + 2 > end) return null;
        len = (op & 0xf) + 3;
        off = src[i++]!;
        op = src[i++]!;
        off = ((op & 0xf8) << 5) + 1 + off;
        break;
      }
      case 2: {
        if (i + 2 > end) return null;
        off = src[i++]!;
        off |= (src[i++]! << 8) & 0xff00;
        len = op & 7;
        if ((op & 8) === 0) {
          if (i + 1 > end) return null;
          op = src[i++]!;
          len = (op & 0xf8) + len;
        } else {
          if (i + 2 > end) return null;
          off++;
          len = (src[i++]! << 3) + len;
          op = src[i++]!;
          len = ((op & 0xf8) << 8) + len + 0x100;
        }
        break;
      }
      default: {
        if (i + 1 > end) return null;
        len = op >> 4;
        off = op & 15;
        op = src[i++]!;
        off = ((op & 0xf8) << 1) + off + 1;
        break;
      }
    }
    return [off, len];
  };

  while (i < end) {
    if (length === 0) {
      // §5.10.1's ReadLiteralLength, on the opcode already consumed.
      length = op + 8;
      if (length === 0x17) {
        if (i >= end) return null;
        let n = src[i++]!;
        length += n;
        if (n === 0xff) {
          do {
            if (i + 2 > end) return null;
            n = src[i++]! | (src[i++]! << 8);
            length += n;
          } while (n === 0xffff);
        }
      }
    }
    if (!literal(length)) return null;
    length = 0;
    if (i >= end) break;

    // §5.10.2: one or more back references.
    op = src[i++]!;
    let ins = instruction();
    if (!ins) return null;
    for (;;) {
      const [off, len] = ins;
      if (off > o || o + len > size) return null;
      for (let k = 0; k < len; k++) out[o + k] = out[o - off + k]!;
      o += len;
      length = op & 7;
      if (length !== 0 || i >= end) break;
      op = src[i++]!;
      if (op >> 4 === 0) break;
      if (op >> 4 === 15) op &= 15;
      ins = instruction();
      if (!ins) return null;
    }
  }
  return o === size ? out : null;
}

/* ------------------------------------------------------------------ *
 * The file header — §5.2
 * ------------------------------------------------------------------ */

/** §5.2: the file header follows 0x80 bytes of meta data and is 0x400 long. */
export const DWG_R2007_HEADER_AT = 0x80;
/** §5.2: every page's stream position is 0x480 + its page-map offset. */
export const DWG_R2007_PAGES_AT = 0x480;
/** §5.2: the file header decompresses to a fixed 0x110 bytes. */
export const DWG_R2007_HEADER_SIZE = 0x110;

/** The decoded file header — §5.2's table, every field this reader uses. */
export interface DwgR2007FileHeader {
  headerSize: number;
  fileSize: number;
  pagesMapCorrectionFactor: number;
  pagesMapOffset: number;
  pagesMapId: number;
  pagesMap2Offset: number;
  pagesMapSizeCompressed: number;
  pagesMapSizeUncompressed: number;
  pagesAmount: number;
  pagesMaxId: number;
  sectionsAmount: number;
  sectionsMapSizeCompressed: number;
  sectionsMapId: number;
  sectionsMap2Id: number;
  sectionsMapSizeUncompressed: number;
  sectionsMapCorrectionFactor: number;
  streamVersion: number;
  /** RS blocks in the header that did not check and were corrected. */
  rsCorrected: number;
}

const u64 = (v: DataView, at: number) => Number(v.getBigUint64(at, true));

/**
 * Decode §5.2's file header, or null when the bytes do not hold one.
 *
 * ⚠⚠ **The oracle is §5.2's own "normally" column**, not the decoder agreeing
 * with itself: a header size of 0x70, a stream version of 0x60100, and a file
 * size equal to the file's length. A wrong literal order or a wrong
 * de-interleave produces 0x110 bytes that satisfy none of them.
 */
export function readDwgR2007FileHeader(bytes: Uint8Array): DwgR2007FileHeader | null {
  const blocks = 3;
  if (bytes.length < DWG_R2007_HEADER_AT + 0x400) return null;
  const rs = decodeDwgRs(bytes.subarray(DWG_R2007_HEADER_AT), blocks, DWG_RS_SYSTEM, true);
  if (!rs || rs.uncorrectable > 0) return null;
  const pre = new DataView(rs.data.buffer, rs.data.byteOffset, rs.data.byteLength);
  const comprLen = pre.getInt32(0x18, true);
  let plain: Uint8Array | null;
  if (comprLen < 0) {
    const n = -comprLen;
    if (0x20 + n > rs.data.length) return null;
    plain = rs.data.subarray(0x20, 0x20 + n);
  } else {
    if (0x20 + comprLen > rs.data.length) return null;
    plain = decompressDwgR21(rs.data.subarray(0x20, 0x20 + comprLen), DWG_R2007_HEADER_SIZE);
  }
  if (!plain || plain.length < DWG_R2007_HEADER_SIZE) return null;
  const v = new DataView(plain.buffer, plain.byteOffset, plain.byteLength);
  return {
    headerSize: u64(v, 0x00),
    fileSize: u64(v, 0x08),
    pagesMapCorrectionFactor: u64(v, 0x18),
    pagesMap2Offset: u64(v, 0x28),
    pagesMapOffset: u64(v, 0x38),
    pagesMapId: u64(v, 0x40),
    pagesMapSizeCompressed: u64(v, 0x50),
    pagesMapSizeUncompressed: u64(v, 0x58),
    pagesAmount: u64(v, 0x60),
    pagesMaxId: u64(v, 0x68),
    sectionsAmount: u64(v, 0xa0),
    sectionsMapSizeCompressed: u64(v, 0xb0),
    sectionsMap2Id: u64(v, 0xb8),
    sectionsMapId: u64(v, 0xc0),
    sectionsMapSizeUncompressed: u64(v, 0xc8),
    sectionsMapCorrectionFactor: u64(v, 0xd8),
    streamVersion: u64(v, 0xe8),
    rsCorrected: rs.corrected,
  };
}

/* ------------------------------------------------------------------ *
 * System pages — §5.3
 * ------------------------------------------------------------------ */

const align8 = (n: number) => (n + 7) & ~7;

/**
 * §5.3's system page, read: the (possibly compressed) data, padded to 8,
 * repeated `factor` times, RS(255,239)-encoded interleaved.
 *
 * ⚠ The repeats are the "correction factor": a second, third … copy of the
 * same bytes. Only the first is used; the parity already protects it.
 */
export function readDwgR2007SystemPage(
  bytes: Uint8Array,
  at: number,
  compressedSize: number,
  uncompressedSize: number,
  factor: number,
): { data: Uint8Array; rs: DwgRsResult } | null {
  const pre = align8(compressedSize) * Math.max(1, factor);
  const blocks = Math.ceil(pre / DWG_RS_SYSTEM.k);
  if (at < 0 || at + blocks * DWG_RS_SYSTEM.n > bytes.length) return null;
  const rs = decodeDwgRs(bytes.subarray(at), blocks, DWG_RS_SYSTEM, true);
  if (!rs) return null;
  const stored = rs.data.subarray(0, compressedSize);
  const data = compressedSize < uncompressedSize ? decompressDwgR21(stored, uncompressedSize) : stored;
  return data ? { data, rs } : null;
}

/** One row of §5.2's page map: a page's id, its size in the file, and where. */
export interface DwgR2007Page {
  id: number;
  size: number;
  /** Absolute stream position: 0x480 + the running total. */
  address: number;
}

/** §5.2's page map: `(size, id)` Int64 pairs, positions a running total. */
export function readDwgR2007PageMap(bytes: Uint8Array, header: DwgR2007FileHeader): DwgR2007Page[] | null {
  const page = readDwgR2007SystemPage(
    bytes,
    DWG_R2007_PAGES_AT + header.pagesMapOffset,
    header.pagesMapSizeCompressed,
    header.pagesMapSizeUncompressed,
    header.pagesMapCorrectionFactor,
  );
  if (!page || page.rs.uncorrectable > 0) return null;
  const v = new DataView(page.data.buffer, page.data.byteOffset, page.data.byteLength);
  const out: DwgR2007Page[] = [];
  let offset = 0;
  for (let i = 0; i + 16 <= page.data.length; i += 16) {
    const size = Number(v.getBigInt64(i, true));
    const id = Number(v.getBigInt64(i + 8, true));
    out.push({ id, size, address: DWG_R2007_PAGES_AT + offset });
    offset += size;
  }
  return out;
}

/** One page of one section — §5.2's section map rows. */
export interface DwgR2007SectionPage {
  /** Where this page's bytes go in the assembled section. */
  offset: number;
  size: number;
  id: number;
  uncompressedSize: number;
  compressedSize: number;
  checksum: bigint;
  crc: bigint;
}

/** One section — §5.2's section map. */
export interface DwgR2007Section {
  name: string;
  dataSize: number;
  maxSize: number;
  encryption: number;
  hashCode: number;
  /** 4 = interleaved RS, 1 = not (§5.4). */
  encoding: number;
  pages: DwgR2007SectionPage[];
}

/** §5.2's section map, decoded. The names are the oracle: §5.2 lists them. */
export function readDwgR2007SectionMap(
  bytes: Uint8Array,
  header: DwgR2007FileHeader,
  pages: readonly DwgR2007Page[],
): DwgR2007Section[] | null {
  const where = pages.find((p) => p.id === header.sectionsMapId);
  if (!where) return null;
  const page = readDwgR2007SystemPage(
    bytes,
    where.address,
    header.sectionsMapSizeCompressed,
    header.sectionsMapSizeUncompressed,
    header.sectionsMapCorrectionFactor,
  );
  if (!page || page.rs.uncorrectable > 0) return null;
  const d = page.data;
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const out: DwgR2007Section[] = [];
  let i = 0;
  while (i + 0x40 <= d.length) {
    const dataSize = u64(v, i);
    const maxSize = u64(v, i + 0x08);
    const encryption = u64(v, i + 0x10);
    const hashCode = u64(v, i + 0x18);
    const nameLength = u64(v, i + 0x20);
    const encoding = u64(v, i + 0x30);
    const numPages = u64(v, i + 0x38);
    i += 0x40;
    /**
     * ⚠⚠ **`SectionNameLength` COUNTS BYTES, TERMINATOR INCLUDED — not
     * characters.** §5.2 reads *"SectionNameLength × 2 [+ 2]"*; the real file
     * says 0x18 for `AcDb:Header`, which is 11 characters: 22 bytes and a
     * two-byte NUL. Read as characters, the second row runs 26 bytes into the
     * next and the map overruns its own length. Read as bytes, the thirteen
     * named rows end at exactly the decompressed size, 8,628 of 8,628.
     */
    if (i + nameLength > d.length) return null;
    let name = "";
    for (let c = 0; c + 1 < nameLength; c += 2) {
      const ch = v.getUint16(i + c, true);
      if (ch === 0) break;
      name += String.fromCharCode(ch);
    }
    i += nameLength;
    const rows: DwgR2007SectionPage[] = [];
    for (let p = 0; p < numPages; p++) {
      if (i + 56 > d.length) return null;
      rows.push({
        offset: u64(v, i),
        size: u64(v, i + 8),
        id: u64(v, i + 16),
        uncompressedSize: u64(v, i + 24),
        compressedSize: u64(v, i + 32),
        checksum: v.getBigUint64(i + 40, true),
        crc: v.getBigUint64(i + 48, true),
      });
      i += 56;
    }
    out.push({ name, dataSize, maxSize, encryption, hashCode, encoding, pages: rows });
  }
  return out;
}

/** What assembling a section cost, beyond its bytes. */
export interface DwgR2007SectionRead {
  data: Uint8Array;
  /** Data RS blocks corrected across the section's pages. */
  rsCorrected: number;
}

/**
 * §5.4's data pages, assembled into one section.
 *
 * Each page: `compressedSize` bytes, padded to 8, RS(255,251)-encoded —
 * interleaved when the section's encoding is 4, not when it is 1. Decompressed
 * when its compressed size is below its uncompressed size.
 *
 * ⚠ §5.2's zero pages fall out as in R2004: the buffer is the section's size
 * and a page never written leaves zeros.
 *
 * ⚠ Null on any page that is missing, overruns, fails to decompress, or has
 * parity beyond correction — a section assembled from most of its pages is a
 * stream that decodes into nonsense somewhere nobody can predict.
 */
export function assembleDwgR2007Section(
  bytes: Uint8Array,
  pages: readonly DwgR2007Page[],
  section: DwgR2007Section,
): DwgR2007SectionRead | null {
  // §5.2: 1 is "data is encrypted", which this reader cannot undo. 2, which
  // `AcDb:FileDepList` carries in the real file, is §5.2's own value for that
  // section and its bytes read plainly.
  if (section.encryption === 1) return null;
  const out = new Uint8Array(section.dataSize);
  const byId = new Map(pages.map((p) => [p.id, p]));
  let rsCorrected = 0;
  for (const row of section.pages) {
    const page = byId.get(row.id);
    if (!page) return null;
    let stored: Uint8Array;
    if (section.encoding === 4) {
      const blocks = Math.ceil(align8(row.compressedSize) / DWG_RS_DATA.k);
      if (blocks * DWG_RS_DATA.n > page.size) return null;
      const rs = decodeDwgRs(bytes.subarray(page.address, page.address + page.size), blocks, DWG_RS_DATA, true);
      if (!rs || rs.uncorrectable > 0) return null;
      rsCorrected += rs.corrected;
      stored = rs.data.subarray(0, row.compressedSize);
    } else {
      /**
       * ⚠⚠ **ENCODING 1 CARRIES NO PARITY AT ALL, whatever §5.4 implies.**
       * §5.4 reads as if every data page is RS-encoded, *"interleaved (value
       * 4) or not (value 1)"*. The file refutes it: `AcDb:SummaryInfo` is a
       * 0x80-byte page holding 74 bytes, and one RS(255,251) block is 255 —
       * it cannot fit. Its five encoding-1 sections are stored plain, and they
       * read as §5.2 says they should: the preview opens with its sentinel,
       * `AcDb:AppInfo` with its UTF-16 strings (`dwgR2007.test.ts`).
       */
      if (row.compressedSize > page.size || page.address + row.compressedSize > bytes.length) return null;
      stored = bytes.subarray(page.address, page.address + row.compressedSize);
    }
    const plain =
      row.compressedSize < row.uncompressedSize ? decompressDwgR21(stored, row.uncompressedSize) : stored;
    if (!plain) return null;
    if (row.offset > out.length) return null;
    out.set(plain.subarray(0, Math.min(plain.length, out.length - row.offset)), row.offset);
  }
  return { data: out, rsCorrected };
}

/** Everything a reader needs from an R2007 file: its sections, by name. */
export interface DwgR2007Container {
  header: DwgR2007FileHeader;
  pages: DwgR2007Page[];
  sections: DwgR2007Section[];
  /** The assembled section, or null when absent or unreadable. Cached. */
  section(name: string): Uint8Array | null;
}

/** Open an AC1021 file's container, or null when any layer of it fails. */
export function readDwgR2007Container(bytes: Uint8Array): DwgR2007Container | null {
  const header = readDwgR2007FileHeader(bytes);
  if (!header || header.headerSize !== 0x70) return null;
  const pages = readDwgR2007PageMap(bytes, header);
  if (!pages) return null;
  const sections = readDwgR2007SectionMap(bytes, header, pages);
  if (!sections) return null;
  const cache = new Map<string, Uint8Array | null>();
  return {
    header,
    pages,
    sections,
    section(name) {
      if (cache.has(name)) return cache.get(name)!;
      const s = sections.find((x) => x.name === name);
      const data = s ? (assembleDwgR2007Section(bytes, pages, s)?.data ?? null) : null;
      cache.set(name, data);
      return data;
    },
  };
}

/* ------------------------------------------------------------------ *
 * One door for both containers
 * ------------------------------------------------------------------ */

/** A DWG's logical sections, by name, whichever container holds them. */
export interface DwgSections {
  /** The six-byte version string, `AC1018` … `AC1032`. */
  version: string;
  names: string[];
  /** The assembled section, or null when absent or unreadable. Cached. */
  section(name: string): Uint8Array | null;
}

/**
 * ⚠⚠ **Open a DWG's sections — R2007's container or the R2004 one R2010+
 * shares — behind ONE interface**, so a reader of sections never asks which.
 * Before this, `importDwg` and `dwgHoldsAcisModels` each walked the R2004
 * system header → page map → section map chain themselves, and an AC1021 file
 * failed at the first step.
 *
 * Null when the file's container does not open. ⚠ R2000 (AC1015) has no
 * section map at all — see {@link openDwgR2000Sections}; R13/R14 are not read.
 */
export function openDwgSections(bytes: Uint8Array): DwgSections | null {
  const version = new TextDecoder("latin1").decode(bytes.subarray(0, 6));
  if (version === "AC1015") return openDwgR2000Sections(bytes, version);
  if (version === "AC1021") {
    const c = readDwgR2007Container(bytes);
    if (!c) return null;
    return { version, names: c.sections.map((s) => s.name), section: (name) => c.section(name) };
  }
  const system = readDwgSystemHeader(bytes);
  if (!system) return null;
  const pages = readDwgPageMap(bytes, system.pageMapAddress);
  if (!pages) return null;
  const page = pages.find((p) => p.number === system.sectionMapId);
  const sections = page ? readDwgSectionMap(bytes, page.address) : null;
  if (!sections) return null;
  const cache = new Map<string, Uint8Array | null>();
  return {
    version,
    names: sections.map((s) => s.name),
    section(name) {
      if (cache.has(name)) return cache.get(name)!;
      const s = sections.find((x) => x.name === name);
      const data = s ? assembleDwgSection(bytes, pages, s) : null;
      cache.set(name, data);
      return data;
    },
  };
}

/**
 * ⛔⛔ **The R13–R15 container — §3 — for R2000 (`AC1015`).** Not a container
 * in the R2004 sense at all: no pages, no compression, no map of sections. The
 * file header's §3.2.6 section-locator records name the header variables (0),
 * the class section (1) and the object map (2) by absolute seeker and size, and
 * **the object map's locations are absolute FILE offsets** (§23.1; §23.2 is
 * where R2004 changed them to offsets into a logical section).
 *
 * So the whole file IS the objects "section": `AcDb:AcDbObjects` is the file's
 * own bytes, and every map offset lands where it did in R2000 without
 * translation. The other three names are slices at their locators.
 *
 * ⚠ R2000 only. §3.1 says the layout changed between R13 C2 and C3; R13 and R14
 * files are refused by name upstream and never reach here.
 */
export function openDwgR2000Sections(bytes: Uint8Array, version: string): DwgSections | null {
  const header = readDwgHeader(bytes);
  const records = header?.sections;
  if (!records) return null;
  const slice = (id: number): Uint8Array | null => {
    const r = records.find((x) => x.id === id);
    if (!r || r.size <= 0 || r.offset + r.size > bytes.length) return null;
    return bytes.subarray(r.offset, r.offset + r.size);
  };
  const byName: Record<string, () => Uint8Array | null> = {
    "AcDb:Header": () => slice(0),
    "AcDb:Classes": () => slice(1),
    "AcDb:Handles": () => slice(2),
    "AcDb:AcDbObjects": () => bytes,
  };
  if (!slice(1) || !slice(2)) return null;
  return {
    version,
    names: Object.keys(byName),
    section: (name) => byName[name]?.() ?? null,
  };
}
