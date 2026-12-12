/**
 * DWG's bit-level codes, WRITTEN — the exact inverse of `dwgBits.ts`.
 *
 * ⚠⚠ **Draft has read DWG for months and has never written a byte of one.** The
 * reader is 4,690 lines across thirty-one test files and can open a drafter's
 * drawing; nothing could give it back. This is the floor of the other direction.
 *
 * ## ⛔⛔ THE ENCODING IS A CHOICE, AND THE SPEC DOES NOT MAKE IT
 *
 * Every compressed form has several legal spellings of the same number. `BS 0`
 * may be written as the two bits `10`, or as `01` and a zero byte, or as `00`
 * and a zero short — **all three read back as 0**. So a writer cannot be checked
 * by reading its own output: a round trip through `DwgBits` passes for any legal
 * spelling, including one no real file has ever used and one another program's
 * reader may be less forgiving about than Draft's.
 *
 * ▶ **So every primitive here emits the SHORTEST legal form**, which is what real
 * files contain, and `dwgBitWriter.test.ts` checks that against the real
 * drawings: read a value out of a real DWG, re-encode it, and compare the BITS.
 * That is an oracle the round trip cannot be — it catches an encoder and decoder
 * that are wrong in the same direction, which is the failure a symmetric test is
 * blind to by construction.
 *
 * ⚠ Bits are emitted MOST significant first, bytes little-endian — `dwgBits.ts`
 * consumes them that way and the format defines them so.
 */

/** ⚠ Grown geometrically; `bytes()` trims. A DWG body is megabytes of this. */
const INITIAL_CAPACITY = 1024;

export class DwgBitWriter {
  private data = new Uint8Array(INITIAL_CAPACITY);
  private bit = 0;

  /** How many bits have been written — the thing every mis-encode shows up in. */
  get position(): number {
    return this.bit;
  }

  /** The bytes written so far, zero-padded to a byte boundary. */
  bytes(): Uint8Array {
    return this.data.slice(0, Math.ceil(this.bit / 8));
  }

  private ensure(moreBits: number): void {
    const needed = Math.ceil((this.bit + moreBits) / 8);
    if (needed <= this.data.length) return;
    let size = this.data.length;
    while (size < needed) size *= 2;
    const grown = new Uint8Array(size);
    grown.set(this.data);
    this.data = grown;
  }

  /** `n` bits of `value`, MSB first. `n` ≤ 32. */
  private bits(n: number, value: number): void {
    this.ensure(n);
    for (let k = n - 1; k >= 0; k--) {
      const one = (value >>> k) & 1;
      if (one) this.data[this.bit >> 3] |= 1 << (7 - (this.bit & 7));
      this.bit++;
    }
  }

  /** `B` — one bit. */
  b(value: number): void {
    this.bits(1, value ? 1 : 0);
  }

  /** `BB` — the two-bit code every compressed form opens with. */
  bb(value: number): void {
    this.bits(2, value & 3);
  }

  /** `RC` — a raw byte. */
  rc(value: number): void {
    this.bits(8, value & 0xff);
  }

  /** `RS` — a raw 16-bit value, little-endian. ⚠ Accepts signed; masks. */
  rs(value: number): void {
    const v = value & 0xffff;
    this.bits(8, v & 0xff);
    this.bits(8, (v >> 8) & 0xff);
  }

  /** `RL` — a raw 32-bit value, little-endian. */
  rl(value: number): void {
    const v = value >>> 0;
    this.bits(8, v & 0xff);
    this.bits(8, (v >>> 8) & 0xff);
    this.bits(8, (v >>> 16) & 0xff);
    this.bits(8, (v >>> 24) & 0xff);
  }

  /** `RD` — a raw IEEE double, eight bytes, little-endian. */
  rd(value: number): void {
    const bytes = new Uint8Array(8);
    new DataView(bytes.buffer).setFloat64(0, value, true);
    for (let k = 0; k < 8; k++) this.bits(8, bytes[k]);
  }

  /**
   * `BS` — §2.2, shortest form.
   *
   * ⚠ `11` is **256**, not "not used". A writer that treated it as unused would
   * spend eighteen bits on the single most common non-zero short in a DWG —
   * legal, larger than every real file, and a signal to anything comparing.
   */
  bs(value: number): void {
    if (value === 0) return this.bb(2);
    if (value === 256) return this.bb(3);
    if (value >= 0 && value <= 255) {
      this.bb(1);
      return this.rc(value);
    }
    this.bb(0);
    this.rs(value);
  }

  /**
   * `BL` — §2.3, shortest form.
   *
   * ⚠ Here `11` IS unused, unlike `BS`, so a zero costs the `10` code and a 256
   * costs a full raw long. The two differ by exactly that and nothing else, which
   * is precisely the kind of near-miss that reads as a working writer.
   */
  bl(value: number): void {
    if (value === 0) return this.bb(2);
    if (value >= 0 && value <= 255) {
      this.bb(1);
      return this.rc(value);
    }
    this.bb(0);
    this.rl(value);
  }

  /** `BLL` — §2.4: a three-bit length, then that many bytes, least significant first. */
  bll(value: number): void {
    const out: number[] = [];
    let v = value;
    while (v > 0) {
      out.push(v % 256);
      v = Math.floor(v / 256);
    }
    // ⚠ Three bits, so seven bytes is the ceiling. Draft writes handles and
    // sizes through this and none approach it; a throw beats a silent truncation.
    if (out.length > 7) throw new Error(`BLL value ${value} needs more than 7 bytes`);
    this.bits(3, out.length);
    for (const byte of out) this.rc(byte);
  }

  /** `BD` — §2.5. ⚠ `01` is 1.0 and `10` is 0.0, which is the way round to check. */
  bd(value: number): void {
    // ⚠ Object.is, not ===, so that -0 takes the raw form rather than being
    // written as +0. A negative zero in an extrusion is not the same normal.
    if (Object.is(value, 0)) return this.bb(2);
    if (value === 1) return this.bb(1);
    this.bb(0);
    this.rd(value);
  }

  /** `2RD` / `3RD` — raw double pairs and triples. */
  rd2(v: readonly [number, number]): void {
    this.rd(v[0]);
    this.rd(v[1]);
  }

  rd3(v: readonly [number, number, number]): void {
    this.rd(v[0]);
    this.rd(v[1]);
    this.rd(v[2]);
  }

  /** `2BD` / `3BD` — bitdouble points. */
  bd2(v: readonly [number, number]): void {
    this.bd(v[0]);
    this.bd(v[1]);
  }

  bd3(v: readonly [number, number, number]): void {
    this.bd(v[0]);
    this.bd(v[1]);
    this.bd(v[2]);
  }

  /**
   * `MC` — §2.6's modular character, UNSIGNED.
   *
   * Seven-bit groups, least significant first, the high bit set on every byte
   * but the last.
   */
  mc(value: number): void {
    if (value < 0) throw new Error(`MC is unsigned; ${value} needs mcs()`);
    let v = value;
    for (;;) {
      const group = v % 128;
      v = Math.floor(v / 128);
      if (v === 0) return this.rc(group);
      this.rc(group | 0x80);
    }
  }

  /**
   * `MC` in its SIGNED form — §2.6's *"further complicated"* paragraph.
   *
   * ⛔⛔ **THE FINAL GROUP CARRIES ONLY SIX BITS, BECAUSE 0x40 IS THE SIGN.** A
   * writer that packed seven bits into the last byte would set the negate flag on
   * any value whose top group lands in 0x40–0x7f — so `64` would be written and
   * read back as `-0`, and `8256` as `-64`. **The remedy is an extra
   * continuation byte**, which is what a real file contains.
   *
   * ⚠ The object map's LOCATION offsets are signed and its HANDLE offsets are
   * not; §23.1 says location offsets can be negative. Writing a location through
   * `mc()` would make every backward jump enormous and positive.
   */
  mcs(value: number): void {
    const negative = value < 0;
    let v = Math.abs(value);
    for (;;) {
      const group = v % 128;
      v = Math.floor(v / 128);
      if (v === 0 && group < 0x40) {
        return this.rc(negative ? group | 0x40 : group);
      }
      if (v === 0) {
        // ⚠ The group needs its 0x40 bit, which the sign owns. Spill into one
        // more byte rather than corrupting the sign.
        this.rc(group | 0x80);
        return this.rc(negative ? 0x40 : 0);
      }
      this.rc(group | 0x80);
    }
  }

  /** `MS` — the modular short: 15-bit groups in little-endian shorts. */
  ms(value: number): void {
    let v = value;
    for (;;) {
      const group = v % 0x8000;
      v = Math.floor(v / 0x8000);
      if (v === 0) {
        this.bits(8, group & 0xff);
        return this.bits(8, (group >> 8) & 0xff);
      }
      const flagged = group | 0x8000;
      this.bits(8, flagged & 0xff);
      this.bits(8, (flagged >> 8) & 0xff);
    }
  }

  /**
   * `T` — text: a `BS` character count, then that many bytes.
   *
   * ⚠ **2004 and earlier only.** 2007+ uses `TU`, two bytes per character from a
   * separate string stream — the version belongs at the call site, exactly as it
   * does on the reading side.
   */
  t(value: string): void {
    // ⚠ latin1: one byte per code unit, and anything above 0xff is NOT
    // representable. Silently writing its low byte would put a different
    // character in a drafter's drawing, so it is refused.
    for (const ch of value) {
      if (ch.charCodeAt(0) > 0xff) {
        throw new Error(`T cannot carry ${JSON.stringify(ch)}; R2007+ TU is needed`);
      }
    }
    this.bs(value.length);
    for (let k = 0; k < value.length; k++) this.rc(value.charCodeAt(k));
  }

  /**
   * `DD` — §2.9's bit double with default, shortest form.
   *
   * ⚠⚠ **The patch is by BYTE POSITION, not by magnitude.** Code `01` replaces
   * the default's low four bytes and leaves its exponent; code `10` replaces
   * bytes 4 and 5 and then 0–3, keeping 6 and 7. So the choice of code is a
   * question about which bytes AGREE, never about how close the numbers are —
   * two values a millimetre apart can need the full eight bytes and two values
   * far apart can share an exponent.
   */
  dd(value: number, fallback: number): void {
    if (Object.is(value, fallback)) return this.bb(0);
    const v = new Uint8Array(8);
    const f = new Uint8Array(8);
    new DataView(v.buffer).setFloat64(0, value, true);
    new DataView(f.buffer).setFloat64(0, fallback, true);

    const sameFrom = (start: number): boolean => {
      for (let k = start; k < 8; k++) if (v[k] !== f[k]) return false;
      return true;
    };

    if (sameFrom(4)) {
      this.bb(1);
      for (let k = 0; k < 4; k++) this.rc(v[k]);
      return;
    }
    if (sameFrom(6)) {
      this.bb(2);
      // ⚠ Bytes 4 and 5 first, then 0–3. The order written is not the order
      // they occupy, which is the reader's own note in reverse.
      this.rc(v[4]);
      this.rc(v[5]);
      for (let k = 0; k < 4; k++) this.rc(v[k]);
      return;
    }
    this.bb(3);
    this.rd(value);
  }

  /** `BT` — §2.10: a bit, and only if it is 0 does a thickness follow. */
  bt(value: number): void {
    if (value === 0) return this.b(1);
    this.b(0);
    this.bd(value);
  }

  /** `BE` — §2.8: a bit, and only if it is 0 does an explicit extrusion follow. */
  be(v: readonly [number, number, number]): void {
    if (v[0] === 0 && v[1] === 0 && v[2] === 1) return this.b(1);
    this.b(0);
    this.bd3(v);
  }

  /**
   * `H` — §2.13's handle reference: four bits of code, four of length, then that
   * many bytes, **most significant first**.
   *
   * ⚠ A value of 0 writes a length of 0 and no bytes — which is what the
   * offset-only codes such as `0x6` ("reference handle + 1") contain.
   */
  handle(code: number, value: number): void {
    const out: number[] = [];
    let v = value;
    while (v > 0) {
      out.unshift(v % 256);
      v = Math.floor(v / 256);
    }
    if (out.length > 15) throw new Error(`handle ${value} needs more than 15 bytes`);
    this.bits(4, code & 0xf);
    this.bits(4, out.length);
    for (const byte of out) this.rc(byte);
  }

  /** Pad with zero bits to the next byte boundary. */
  align(): void {
    while ((this.bit & 7) !== 0) this.b(0);
  }
}
