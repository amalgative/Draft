/**
 * A byte cursor for the binary probes in this directory (spec.md §13.2).
 *
 * Every format here is someone else's binary, arriving from a machine we know
 * nothing about, and the rule this module exists to enforce is that a read past
 * the end is a QUESTION rather than a crash. `DataView` throws on an
 * out-of-range offset; a truncated DWG is a completely ordinary thing to be
 * handed, and a probe whose job is to describe a file must not itself be the
 * reason the file cannot be described.
 *
 * So every accessor returns `null` when the bytes are not there, and the callers
 * upstream treat `null` as "the file does not say" — which is the truthful
 * answer for a file that stops early.
 */
export class Reader {
  private readonly view: DataView;

  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get length(): number {
    return this.bytes.length;
  }

  /** True when `count` bytes starting at `at` are all present. */
  has(at: number, count: number): boolean {
    return at >= 0 && count >= 0 && at + count <= this.bytes.length;
  }

  u8(at: number): number | null {
    return this.has(at, 1) ? this.view.getUint8(at) : null;
  }

  u16(at: number): number | null {
    return this.has(at, 2) ? this.view.getUint16(at, true) : null;
  }

  u32(at: number): number | null {
    return this.has(at, 4) ? this.view.getUint32(at, true) : null;
  }

  /**
   * A 32-bit little-endian IEEE float.
   *
   * ⚠ Added for binary STL, which is twelve of these per facet and nothing else.
   * It returns `null` off the end like every accessor here, but a `NaN` that was
   * genuinely IN the file comes back as `NaN` — the two are different findings
   * and only the caller knows which of them matters.
   */
  f32(at: number): number | null {
    return this.has(at, 4) ? this.view.getFloat32(at, true) : null;
  }

  /**
   * A 64-bit little-endian value as a `number`.
   *
   * Returned as a number rather than a `bigint` because every 64-bit field these
   * formats use is a LENGTH or an OFFSET into a file, and a file above 2^53
   * bytes does not exist. `bigint` would push its own arithmetic rules into
   * every caller for a range none of them can reach.
   */
  u64(at: number): number | null {
    if (!this.has(at, 8)) return null;
    const lo = this.view.getUint32(at, true);
    const hi = this.view.getUint32(at + 4, true);
    return hi * 0x1_0000_0000 + lo;
  }

  /** Raw bytes, or null if the range runs off the end. */
  slice(at: number, count: number): Uint8Array | null {
    return this.has(at, count) ? this.bytes.subarray(at, at + count) : null;
  }

  /**
   * A fixed-width ASCII field, as used by every magic number here.
   *
   * Bytes above 0x7f are kept as their code points rather than being decoded as
   * UTF-8: these fields are compared against literals like `AC1032`, and a
   * lenient decode would turn a corrupt byte into a replacement character that
   * silently matches nothing.
   */
  ascii(at: number, count: number): string | null {
    const raw = this.slice(at, count);
    if (!raw) return null;
    let out = "";
    for (const b of raw) out += String.fromCharCode(b);
    return out;
  }

  /**
   * A UTF-16LE string of `count` BYTES, truncated at the first NUL.
   *
   * Both of the container formats here — CFB directory names and the SKP
   * header signature — store text this way, in a fixed-width field padded with
   * NULs rather than terminated by length. Stopping at the first NUL is what
   * makes the field's declared width and its content the same question.
   */
  utf16(at: number, count: number): string | null {
    const raw = this.slice(at, count);
    if (!raw) return null;
    let out = "";
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const code = raw[i] | (raw[i + 1] << 8);
      if (code === 0) break;
      out += String.fromCharCode(code);
    }
    return out;
  }
}

/** True when `bytes` begins with the given ASCII signature. */
export function startsWithAscii(bytes: Uint8Array, signature: string): boolean {
  if (bytes.length < signature.length) return false;
  for (let i = 0; i < signature.length; i++) {
    if (bytes[i] !== signature.charCodeAt(i)) return false;
  }
  return true;
}

/** True when `bytes` begins with the given byte sequence. */
export function startsWithBytes(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.length < signature.length) return false;
  for (let i = 0; i < signature.length; i++) {
    if (bytes[i] !== signature[i]) return false;
  }
  return true;
}

/**
 * Find a byte sequence within the first `limit` bytes, or -1.
 *
 * Bounded deliberately. Every use here is looking for a signature that a format
 * guarantees near the START of the file, and an unbounded scan over a 400 MB DWG
 * to conclude "not an SKP file" would be the slowest possible way to reach
 * an answer the first sixty bytes already gave.
 */
export function indexOfBytes(bytes: Uint8Array, signature: readonly number[], limit: number): number {
  const end = Math.min(bytes.length, limit) - signature.length;
  outer: for (let i = 0; i <= end; i++) {
    for (let j = 0; j < signature.length; j++) {
      if (bytes[i + j] !== signature[j]) continue outer;
    }
    return i;
  }
  return -1;
}

/** The UTF-16LE encoding of an ASCII string, as a byte sequence to search for. */
export function utf16Signature(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    out.push(ch.charCodeAt(0) & 0xff, ch.charCodeAt(0) >> 8);
  }
  return out;
}
