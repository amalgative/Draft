import { describe, expect, it } from "vitest";
import { DwgBits } from "./dwgBits";

/**
 * ⚠⚠ **THE SPECIFICATION'S OWN WORKED EXAMPLES, WITH THE SPECIFICATION'S OWN
 * ANSWERS.**
 *
 * §2.3 supplies a bit stream and states the four values it parses to. §2.6
 * supplies two modular-character byte sequences and states their results —
 * **4,610 and 112,823,273**. Those numbers are not this reader's; they are
 * printed in the document.
 *
 * ⚠ That makes these tests an oracle rather than a snapshot: **a wrong bit
 * reader cannot arrive at a number somebody else wrote down**, and the failure
 * of a bit-level reader is not a crash — it is plausible values for everything
 * after the mistake.
 */

/** A bit string from the specification, as bytes. */
const bitsOf = (text: string): Uint8Array => {
  const clean = text.replace(/[^01]/g, "");
  const out = new Uint8Array(Math.ceil(clean.length / 8));
  for (let i = 0; i < clean.length; i++) {
    if (clean[i] === "1") out[i >> 3]! |= 0x80 >> (i & 7);
  }
  return out;
};

describe("⚠⚠ §2.3's BITLONG example, parsed to the values §2.3 states", () => {
  /**
   * *"if we were known to be reading longs from the following stream of bits:"*
   *
   *     00 00000001 00000001 00000000 00000000   (long 257)
   *     10                                       (0)
   *     01 00001111                              (15)
   *     10                                       (0)
   */
  const STREAM = "000000000100000001000000000000000010010000111110";

  it("reads 257, 0, 15, 0 — and the document says so", () => {
    const bits = new DwgBits(bitsOf(STREAM));
    expect([bits.bl(), bits.bl(), bits.bl(), bits.bl()]).toEqual([257, 0, 15, 0]);
  });

  it("⚠ and consumes exactly 48 bits doing it", () => {
    /**
     * ⚠⚠ **The position is the assertion that matters.** A reader can return
     * the right four numbers and leave the cursor in the wrong place, and then
     * every object after this one in a real file is read from the wrong bit.
     * 34 + 2 + 10 + 2 = 48.
     */
    const bits = new DwgBits(bitsOf(STREAM));
    for (let k = 0; k < 4; k++) bits.bl();
    expect(bits.position).toBe(48);
  });

  it("⚠ the codes cost what they claim: 34, 2, 10, 2 bits", () => {
    const bits = new DwgBits(bitsOf(STREAM));
    const costs: number[] = [];
    let last = 0;
    for (let k = 0; k < 4; k++) {
      bits.bl();
      costs.push(bits.position - last);
      last = bits.position;
    }
    expect(costs).toEqual([34, 2, 10, 2]);
  });
});

describe("⚠⚠ §2.6's MODULAR CHAR examples, with the document's own results", () => {
  it("`10000010 00100100` is 4,610", () => {
    expect(new DwgBits(bitsOf("10000010 00100100")).mc()).toBe(4610);
  });

  it("⚠⚠ `11101001 10010111 11100110 00110101` is 112,823,273", () => {
    // §2.6 prints the arithmetic: 233 + 139*256 + 185*256^2 + 6*256^3.
    expect(new DwgBits(bitsOf("11101001 10010111 11100110 00110101")).mc()).toBe(112823273);
  });

  it("⚠⚠ `10000101 01001011` is −1,413 — the signed form, and the 0x40 is the sign", () => {
    /**
     * §2.6: *"if the final byte (high bit 0) also has the 64 bit (0x40) set,
     * this means to negate the number"* — and the bit is CLEARED before the
     * group counts, so the magnitude is 1,413 and not 1,413 + 64·128.
     *
     * ⚠⚠ **The object map needs both forms in the same row**: §23.1's handle
     * offsets are unsigned and its location offsets are signed. Reading a
     * location with the unsigned {@link DwgBits.mc} turns every backward jump
     * into a large forward one.
     */
    expect(new DwgBits(bitsOf("10000101 01001011")).mcs()).toBe(-1413);
  });

  it("⚠ and the same bytes read UNSIGNED are 9,605 — which is the trap", () => {
    // 5 + 75*128 = 9,605. A reader that used the unsigned form for a location would get
    // a number about seven times too large and an object address inside another object.
    expect(new DwgBits(bitsOf("10000101 01001011")).mc()).toBe(9605);
  });

  it("⚠ a positive value survives the signed reader unchanged", () => {
    // The control: `mcs` must not negate anything whose 0x40 is clear.
    expect(new DwgBits(bitsOf("10000010 00100100")).mcs()).toBe(4610);
  });

  it("⚠ a single byte with the high bit clear is itself", () => {
    // The terminating case, which both examples above only reach at the end.
    expect(new DwgBits(bitsOf("00100100")).mc()).toBe(36);
  });

  it("⚠ and it stops at the terminator rather than reading on", () => {
    const bits = new DwgBits(bitsOf("10000010 00100100 11111111"));
    expect(bits.mc()).toBe(4610);
    expect(bits.position, "it ran past the byte whose high bit was clear").toBe(16);
  });
});

describe("§2.2's BITSHORT — the four codes, including the one that is 256", () => {
  it("⚠⚠ `11` is 256, not unused — BITSHORT and BITLONG differ there", () => {
    /**
     * §2.2 gives `11 : 256`; §2.3 gives `11 : not used`. **The two forms open
     * with the same two bits and disagree about what the fourth means**, which
     * is exactly the kind of near-identical rule that gets copied from one to
     * the other.
     */
    expect(new DwgBits(bitsOf("11")).bs()).toBe(256);
    expect(new DwgBits(bitsOf("10")).bs()).toBe(0);
    expect(new DwgBits(bitsOf("01 00001111")).bs()).toBe(15);
    expect(new DwgBits(bitsOf("00 00000001 00000001")).bs()).toBe(257);
  });

  it("⚠ negative shorts use the RAW form, and come back negative", () => {
    // §2.2: "-1 is 00.11111111.11111111, not 01.11111111."
    expect(new DwgBits(bitsOf("00 11111111 11111111")).bs()).toBe(-1);
    // ⚠ The control: the same eight ones as a CHAR are 255, not -1.
    expect(new DwgBits(bitsOf("01 11111111")).bs()).toBe(255);
  });

  it("⚠ and a negative LONG likewise", () => {
    expect(new DwgBits(bitsOf("00 11111111 11111111 11111111 11111111")).bl()).toBe(-1);
  });
});

describe("⛔⛔ §2.4's BLL — where the FILE overruled the specification", () => {
  /**
   * §2.4 says the length is *"the first 1-3 bits"* per §2.1, which terminates
   * at the first zero. This reader implemented that, with tests, and it was
   * right about the document and wrong about the bytes.
   *
   * ⚠⚠ The only BLL here is §20.2's *size of graphic image*, and the corpus's
   * only two entities carrying one — `6200-004 GUEST ROOM.dwg`'s wipeouts —
   * have the prefix `001`. Read the spec's way that is a length of ZERO, for
   * an image the flag says is PRESENT, leaving 1,876 bits of the object with
   * no owner. Read as three plain bits it is 236 bytes, and the record starts
   * exactly where the geometry is.
   *
   * ⚠ `dwgWipeoutOracle.test.ts` is what decided it: with this reading the two
   * masks match the DXF importer's to six decimals, and with the other they do
   * not exist. **A spec is evidence; a second implementation agreeing on real
   * bytes is better evidence.**
   */
  it("⚠⚠ THREE PLAIN BITS, so `001` is 1 and not 0", () => {
    // ⚠ The exact case that cost the wipeouts: a leading zero must NOT stop it.
    expect(new DwgBits(bitsOf("001" + "11101100")).bll()).toBe(236);
    expect(new DwgBits(bitsOf("000")).bll()).toBe(0);
  });

  it("⚠ the length counts BYTES, least significant first", () => {
    expect(new DwgBits(bitsOf("010" + "00000001" + "00000001")).bll()).toBe(257);
    expect(new DwgBits(bitsOf("001" + "11111111")).bll()).toBe(255);
  });

  it("⚠ and it always costs three bits of prefix — never one or two", () => {
    /**
     * ⚠⚠ The mutation that matters. An early-terminating prefix costs ONE bit
     * on `0xx`, and every field after it in the object then shifts by two —
     * which is how a graphics image of 236 bytes became one of zero.
     */
    const b = new DwgBits(bitsOf("000" + "1111"));
    b.bll();
    expect(b.position, "a leading zero must not end the prefix").toBe(3);
  });
});

describe("§2.5's BITDOUBLE and the raw forms", () => {
  it("⚠ `01` is 1.0 and `10` is 0.0 — the way round worth checking", () => {
    expect(new DwgBits(bitsOf("01")).bd()).toBe(1);
    expect(new DwgBits(bitsOf("10")).bd()).toBe(0);
  });

  it("⚠⚠ a raw double survives the bit stream unaligned", () => {
    /**
     * The case that separates a bit reader from a byte reader: the double is
     * preceded by two bits, so **not one of its bytes is byte-aligned**. A
     * reader that fell back to a `DataView` at a byte offset would return
     * something else entirely.
     */
    const value = -1234.5678;
    const raw = new Uint8Array(8);
    new DataView(raw.buffer).setFloat64(0, value, true);
    let text = "00";
    for (const byte of raw) text += byte.toString(2).padStart(8, "0");
    expect(new DwgBits(bitsOf(text)).bd()).toBeCloseTo(value, 12);
  });

  it("⚠ 2BD and 3BD read their components in order", () => {
    expect(new DwgBits(bitsOf("01 10")).bd2()).toEqual([1, 0]);
    expect(new DwgBits(bitsOf("10 01 01")).bd3()).toEqual([0, 1, 1]);
  });
});

describe("the reader knows where it is", () => {
  it("⚠ `align` moves to the next byte boundary and no further", () => {
    const bits = new DwgBits(bitsOf("1".repeat(32)));
    bits.b();
    bits.align();
    expect(bits.position).toBe(8);
    bits.align();
    expect(bits.position, "align moved an already-aligned cursor").toBe(8);
  });

  it("⚠ and reports exhaustion rather than reading past the end", () => {
    const bits = new DwgBits(bitsOf("10101010"));
    expect(bits.exhausted).toBe(false);
    bits.rc();
    expect(bits.exhausted).toBe(true);
    // ⚠ Past the end reads as zeroes rather than throwing: a truncated object
    // should be caught by the reader that knows what it expected, not here.
    expect(bits.rc()).toBe(0);
  });
});
