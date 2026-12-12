/**
 * DWG's bit-level codes.
 *
 * ⚠⚠ **A DWG's objects are not byte-aligned.** *"Much of the data in the DWG
 * file format versions 13/14/2000/2004/2007/2010 must be read at the bit
 * level."* A short that fits in a byte is stored as two bits saying so and then
 * the byte; the value 0 is two bits and nothing else. **Everything after a
 * value depends on how many bits that value took**, so a reader that is one bit
 * out does not fail — it returns plausible numbers for the rest of the object.
 *
 * ## ⚠ The oracle: the specification supplies worked examples with answers
 *
 * §2.3 gives a bit stream and the four values it parses to; §2.6 gives two
 * modular-character byte sequences and their results, 4,610 and 112,823,273.
 * **`dwgBits.test.ts` reads those exact streams and asserts those exact
 * numbers** — the document's own arithmetic, not this file's.
 */

/** ⚠ Bits are consumed MOST significant first, bytes in little-endian order. */
export class DwgBits {
  private bit = 0;

  constructor(private readonly data: Uint8Array) {}

  /** How many bits have been consumed — the thing every misread shows up in. */
  get position(): number {
    return this.bit;
  }

  set position(bit: number) {
    this.bit = bit;
  }

  /** True once the stream cannot supply another bit. */
  get exhausted(): boolean {
    return this.bit >= this.data.length * 8;
  }

  /** `n` bits, MSB first, as an unsigned number. `n` ≤ 32. */
  private bits(n: number): number {
    let value = 0;
    for (let k = 0; k < n; k++) {
      const byte = this.data[this.bit >> 3] ?? 0;
      value = (value << 1) | ((byte >> (7 - (this.bit & 7))) & 1);
      this.bit++;
    }
    return value >>> 0;
  }

  /** `B` — one bit. */
  b(): number {
    return this.bits(1);
  }

  /** `BB` — the two-bit code every compressed form opens with. */
  bb(): number {
    return this.bits(2);
  }

  
  /** `RC` — a raw byte. */
  rc(): number {
    return this.bits(8);
  }

  /** `RS` — a raw 16-bit value, little-endian, SIGNED (§2.2's `-1` example). */
  rs(): number {
    const low = this.bits(8);
    const high = this.bits(8);
    return ((low | (high << 8)) << 16) >> 16;
  }

  /** `RL` — a raw 32-bit value, little-endian, signed. */
  rl(): number {
    const a = this.bits(8);
    const b = this.bits(8);
    const c = this.bits(8);
    const d = this.bits(8);
    return (a | (b << 8) | (c << 16) | (d << 24)) | 0;
  }

  /** `RD` — a raw IEEE double, eight bytes, little-endian. */
  rd(): number {
    const bytes = new Uint8Array(8);
    for (let k = 0; k < 8; k++) bytes[k] = this.bits(8);
    return new DataView(bytes.buffer).getFloat64(0, true);
  }

  /**
   * `BS` — §2.2. ⚠ `11` is **256**, not "not used": the four codes are a raw
   * short, a byte, zero, and the one other value common enough to be worth a
   * code of its own.
   */
  bs(): number {
    switch (this.bb()) {
      case 0:
        return this.rs();
      case 1:
        return this.rc();
      case 2:
        return 0;
      default:
        return 256;
    }
  }

  /** `BL` — §2.3. ⚠ Here `11` IS unused, unlike `BS`. */
  bl(): number {
    switch (this.bb()) {
      case 0:
        return this.rl();
      case 1:
        return this.rc();
      case 2:
        return 0;
      default:
        return 0; // "not used" — nothing sensible to return, and 0 is inert
    }
  }

  /**
   * `BLL` — §2.4: a length, then that many bytes, least significant first.
   *
   * ## ⛔⛔ THE LENGTH IS THREE PLAIN BITS HERE, AND THE SPECIFICATION SAYS
   * ## OTHERWISE. THE FILE WINS, AND THIS RECORDS BOTH.
   *
   * §2.4 says *"the first 1-3 bits indicate the length l (see paragraph 2.1)"*,
   * and §2.1 defines that as **"keep reading bits until a zero bit is
   * encountered or until the 3rd bit is read"** — an early-terminating triplet.
   * `threeB()` implemented exactly that, with tests, and it was right about the
   * document.
   *
   * ⚠⚠ **It was wrong about the bytes.** The only `BLL` this reader uses is
   * §20.2's *size of graphic image*, and `6200-004 GUEST ROOM.dwg`'s two
   * WIPEOUT entities are the only entities in the corpus that carry one. Their
   * prefix is `001`. Read the spec's way the first bit is zero, so `l = 0`, so
   * a graphics image that the flag says is PRESENT is zero bytes long — and
   * **1,876 bits of the object then have no owner.**
   *
   * | reading | length | where the record starts | |
   * |---|---|---|---|
   * | §2.1, early break | 0 bytes | bit 130 — and the data is not there | ⛔ |
   * | three plain bits | 236 bytes | bit 1968, +38 bits of trailing common fields | ✅ |
   *
   * ⚠ **Decided by the free oracle, not by preference.** With the second
   * reading the two wipeouts' geometry matches the DXF importer's — a reader
   * that shares no code with this one, itself verified against ezdxf — as a
   * set, to six decimals. `dwgWipeoutOracle.test.ts` is that assertion. The
   * first reading produces no entity at all.
   *
   * ⚠⚠ **This also explains a failure recorded months ago and never closed:**
   * reading the length as §29's `RL` made the reader HANG. It reads 8,428,861
   * bytes there — a plausible-looking number that is simply the graphics blob's
   * first four bytes. It was not a loop bug; it was this field.
   *
   * ⛔ `threeB()` is GONE rather than left unused beside this. Nothing else
   * consumed it, and a spec-faithful primitive kept only to show that the spec
   * was consulted is dead code defended by prose.
   */
  bll(): number {
    const length = this.bits(3);
    let value = 0;
    for (let k = 0; k < length; k++) value += this.rc() * 2 ** (8 * k);
    return value;
  }

  /** `BD` — §2.5. ⚠ `01` is 1.0 and `10` is 0.0, which is the way round to check. */
  bd(): number {
    switch (this.bb()) {
      case 0:
        return this.rd();
      case 1:
        return 1;
      case 2:
        return 0;
      default:
        return 0; // not used
    }
  }

  /** `2RD` / `3RD` — raw double pairs and triples. */
  rd2(): [number, number] {
    return [this.rd(), this.rd()];
  }

  rd3(): [number, number, number] {
    return [this.rd(), this.rd(), this.rd()];
  }

  /** `2BD` / `3BD` — bitdouble points. */
  bd2(): [number, number] {
    return [this.bd(), this.bd()];
  }

  bd3(): [number, number, number] {
    return [this.bd(), this.bd(), this.bd()];
  }

  /**
   * `MC` — §2.6's modular character.
   *
   * *"They consist of a stream of bytes, terminating when the high bit of the
   * byte is 0. In each byte, the high bit is a flag."* The remaining seven bits
   * of each byte are a group, **least significant group first**.
   *
   * ⚠ §2.6's own two examples are the test: `10000010 00100100` is 4,610, and
   * `11101001 10010111 11100110 00110101` is 112,823,273.
   *
   * ⚠⚠ **This is the UNSIGNED form.** §2.6 notes the process *"is further
   * complicated"* where a sign is carried, and the object map's handle offsets
   * are where that matters. **Nothing here reads a signed modular char yet, and
   * this method must not be used for one without reading that paragraph.**
   */
  mc(): number {
    let value = 0;
    let shift = 0;
    for (let k = 0; k < 8; k++) {
      const byte = this.rc();
      value += (byte & 0x7f) * 2 ** shift;
      if ((byte & 0x80) === 0) return value;
      shift += 7;
    }
    return value;
  }

  /**
   * `MC` in its SIGNED form — §2.6's *"further complicated"* paragraph.
   *
   * *"if the final byte (high bit 0) also has the 64 bit (0x40) set, this means
   * to negate the number."* The 0x40 is cleared before the group is used.
   *
   * ⚠⚠ **The object map's LOCATION offsets are signed and its HANDLE offsets are
   * not** — §2.6: *"handles in the object map are always in increasing order"*,
   * while §23.1 says *"location offsets can be negative"*. Reading a location
   * with {@link mc} would turn every backward jump into a number about 64 times
   * too large and put the object at an address in the middle of another one.
   *
   * ⚠ §2.6's own third example is the test: `10000101 01001011` is −1,413.
   */
  mcs(): number {
    let value = 0;
    let shift = 0;
    for (let k = 0; k < 8; k++) {
      const byte = this.rc();
      if ((byte & 0x80) !== 0) {
        value += (byte & 0x7f) * 2 ** shift;
        shift += 7;
        continue;
      }
      const negative = (byte & 0x40) !== 0;
      value += (byte & 0x3f) * 2 ** shift;
      return negative ? -value : value;
    }
    return value;
  }

  /** `MS` — the modular short: 16-bit groups, high bit of the group the flag. */
  ms(): number {
    let value = 0;
    let shift = 0;
    for (let k = 0; k < 4; k++) {
      const short = this.bits(8) | (this.bits(8) << 8);
      value += (short & 0x7fff) * 2 ** shift;
      if ((short & 0x8000) === 0) return value;
      shift += 15;
    }
    return value;
  }

  /**
   * `T` — text: a `BS` character count, then that many bytes.
   *
   * ⚠ **2004 and earlier only.** §2's table: `TV` is `T` for 2004 and earlier
   * and `TU` — two bytes per character, from a separate "string stream" — for
   * 2007+. **A reader that used this on an R2007 file would read half a string
   * and then be lost**, which is why the version belongs at the call site.
   */
  t(): string {
    const length = this.bs();
    const out = new Uint8Array(Math.max(0, length));
    for (let k = 0; k < out.length; k++) out[k] = this.rc();
    /**
     * ⚠⚠ **The count INCLUDES a terminating NUL** — measured on the real 2004
     * drawing: `"LAYOUT\0"` is 7 bytes, and every one of its 32 class names,
     * 61 layer names and 13 block names ends in one. Kept, it rode into layer
     * and block names and no name matched its 2018 save. Dropped here, once.
     */
    const end = out.length > 0 && out[out.length - 1] === 0 ? out.length - 1 : out.length;
    return new TextDecoder("latin1").decode(out.subarray(0, end));
  }

  /**
   * `DD` — §2.9's bit double with default: a two-bit opcode that PATCHES the
   * default's bytes rather than replacing the value.
   *
   * ⚠⚠ **The patch is by byte position, not by magnitude.** `01` replaces the
   * default's first four bytes — its low mantissa — leaving the exponent alone,
   * which is why a line's end point can be stored in four bytes when it is near
   * its start point. **Recomputing the value any other way gives a number in
   * the right region and the wrong place**, and a drawing full of those looks
   * like a drawing.
   */
  dd(fallback: number): number {
    const code = this.bb();
    if (code === 0) return fallback;
    if (code === 3) return this.rd();
    const bytes = new Uint8Array(8);
    const view = new DataView(bytes.buffer);
    view.setFloat64(0, fallback, true);
    if (code === 1) {
      for (let k = 0; k < 4; k++) bytes[k] = this.rc();
    } else {
      // ⚠ §2.9: the first two bytes go to positions 5 and 6 — 4 and 5 counting
      // from zero — and the last four to the front. The order they are READ in
      // is not the order they are placed in.
      bytes[4] = this.rc();
      bytes[5] = this.rc();
      for (let k = 0; k < 4; k++) bytes[k] = this.rc();
    }
    return view.getFloat64(0, true);
  }

  /** `BT` — §2.10: a bit, and only if it is 0 does a thickness follow. */
  bt(): number {
    return this.b() === 1 ? 0 : this.bd();
  }

  /** `BE` — §2.8: a bit, and only if it is 0 does an explicit extrusion follow. */
  be(): [number, number, number] {
    return this.b() === 1 ? [0, 0, 1] : this.bd3();
  }

  /**
   * `H` — §2.13's handle reference: four bits of code, four of length, then
   * that many bytes of handle, **most significant first**.
   *
   * ⚠ The code says what the reference MEANS, and for the offset forms it also
   * says how to combine it with a reference handle — `0x6` is *"reference
   * handle + 1"* with no bytes at all. This returns both halves and leaves that
   * arithmetic to the caller, which is the only place that knows the reference.
   */
  handle(): { code: number; value: number } {
    const code = this.bits(4);
    const length = this.bits(4);
    let value = 0;
    for (let k = 0; k < length; k++) value = value * 256 + this.rc();
    return { code, value };
  }

  /**
   * `ENC` — §2.11's entity colour, R2004+.
   *
   * ⚠ The flags live in the HIGH byte of the bit short and the colour index in
   * the low one, so a reader that took the short at face value would read
   * `0x8000 | 5` as colour 32,773. The optional RGB and transparency that
   * follow are what make this variable-width — **get it wrong and every field
   * after it in the entity is displaced**, which for a LINE is both endpoints.
   */
  enc(): { index: number; rgb: number | null; transparency: number | null; book: boolean } {
    const raw = this.bs() & 0xffff;
    const rgb = (raw & 0x8000) !== 0 ? this.bl() : null;
    // ⚠ 0x4000 puts the AcDbColor handle in the HANDLE stream, not here — so it
    // costs nothing to read now and everything to forget later.
    const book = (raw & 0x4000) !== 0;
    const transparency = (raw & 0x2000) !== 0 ? this.bl() : null;
    return { index: raw & 0x1fff, rgb, transparency, book };
  }

  /**
   * `TU` — a unicode string: a `BS` character count, then two bytes per
   * character, little-endian.
   *
   * ⚠⚠ **R2007+ stores these in the object's STRING STREAM, at the far end of
   * the object**, not where the field appears in the prescription. Reading one
   * from the field's own position produces text — **and text that looks like
   * text is the hardest wrong answer to notice.** See `readDwgStringStream`.
   */
  tu(): string {
    const length = this.bs();
    if (length <= 0) return "";
    let out = "";
    for (let k = 0; k < length; k++) out += String.fromCharCode(this.rc() | (this.rc() << 8));
    return out;
  }

  /**
   * `CMC` — §2.11's colour, R2004+ form: a `BS` index, a `BL` RGB, and a byte
   * whose bits say whether a colour name and a book name follow as `TV`s.
   *
   * ⚠ Distinct from {@link enc}: that is the ENTITY colour, whose flags live in
   * the high byte of the short. **This one always carries the RGB long**, so
   * treating them alike costs 32 bits either way.
   */
  cmc(): { index: number; rgb: number; flags: number } {
    const index = this.bs();
    const rgb = this.bl();
    return { index, rgb, flags: this.rc() };
  }

  /** Seven bits, MSB first — for a field that has to be stepped over unnamed. */
  bits7(): number {
    return this.bits(7);
  }

  /** A raw unsigned 16-bit little-endian value — the string stream's sizes. */
  bits16(): number {
    return this.bits(8) | (this.bits(8) << 8);
  }

  /** Advance to the next byte boundary, discarding the part-used byte. */
  align(): void {
    this.bit = (this.bit + 7) & ~7;
  }
}
