import { describe, expect, it } from "vitest";
import { DwgBits } from "./dwgBits";
import { DwgBitWriter } from "./dwgBitWriter";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const objects = privateJson("dwg-objects-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-objects-real.json")];

/**
 * ⛔⛔ **A WRITER CANNOT BE CHECKED BY READING ITS OWN OUTPUT.**
 *
 * Every compressed form in §2 has several legal spellings of one number. `BS 0`
 * is `10`, or `01` and a zero byte, or `00` and a zero short — **all three read
 * back as 0**, so a round trip through `DwgBits` passes for a writer that emits
 * a form no real file contains. Worse, a round trip is blind by construction to
 * an encoder and decoder that are wrong in the SAME direction: `mc()` and
 * `mc()`-inverse could agree with each other and disagree with the reference
 * application.
 *
 * So the round trips below are the weakest tests in this file and are labelled
 * as such. The two that carry weight are:
 *
 * 1. **§2's worked examples, in the writing direction.** The specification
 *    supplies byte sequences and the numbers they mean. Those bytes are not this
 *    file's and not the reader's.
 * 2. ⛔⛔ **Three real object maps from the reference application, re-encoded
 *    byte for byte.** The last
 *    describe decodes the object-map sections of `basement.dwg`, `6200-004
 *    GUEST ROOM.dwg` and `Amalagtive_template.dwt` — two generations, 38,004
 *    rows — and writes them back, asserting the bytes are IDENTICAL. Nothing in
 *    that comparison passes through Draft's judgement of what the bytes should
 *    be: the reference application wrote them.
 *
 * ⚠⚠ **AND THE STATED LIMIT, because that oracle is narrower than it reads.** An
 * object map is a pure `MC`/`MCS` stream, so those 38,004 rows exercise **two of
 * the twelve primitives here** and nothing else. Measured rather than reasoned:
 * deleting `BS`'s `0` and `256` short codes — a real defect, and one that would
 * bloat every object in a drawing — leaves the real-file tests **entirely
 * green** and is caught by a single hand-written pattern above.
 *
 * ▶ So `BS`, `BL`, `BD`, `DD`, `T`, `H`, `BT`, `BE`, `BLL` and `MS` rest on §2's
 * prose and on patterns computed by hand from it. **They are the ones to doubt**,
 * and the way to promote them is another fixture: the header and class sections
 * are `BS`/`BL`/`T`, and re-encoding one of those would do for them what the
 * object map does for `MC`.
 */

/** What a writer produced, as a bit string, so a failure reads as a pattern. */
function written(write: (w: DwgBitWriter) => void): string {
  const w = new DwgBitWriter();
  write(w);
  const bytes = w.bytes();
  let out = "";
  for (let k = 0; k < w.position; k++) {
    out += (bytes[k >> 3]! >> (7 - (k & 7))) & 1;
  }
  return out;
}

const clean = (pattern: string) => pattern.replace(/\s+/g, "");

describe("⛔⛔ §2's worked examples, in the WRITING direction", () => {
  /**
   * ⚠ These are the same three streams `dwgBits.test.ts` reads, asserted the
   * other way round. The numbers and the bytes are both the published
   * specification's.
   */
  it("⛔⛔ 4,610 is `10000010 00100100`", () => {
    expect(written((w) => w.mc(4610))).toBe(clean("10000010 00100100"));
  });

  it("⛔⛔ 112,823,273 is `11101001 10010111 11100110 00110101`", () => {
    expect(written((w) => w.mc(112823273))).toBe(
      clean("11101001 10010111 11100110 00110101"),
    );
  });

  it("⛔⛔ −1,413 is `10000101 01001011` — the 0x40 is the sign, not a value bit", () => {
    expect(written((w) => w.mcs(-1413))).toBe(clean("10000101 01001011"));
  });

  /** ⚠ The positive signed form must NOT set 0x40, and is otherwise the same. */
  it("⚠ +1,413 is the same bytes with the sign bit clear", () => {
    expect(written((w) => w.mcs(1413))).toBe(clean("10000101 00001011"));
  });
});

/**
 * ⛔⛔ **THE SIGNED MODULAR CHARACTER'S SIXTH BIT, which is where a writer
 * silently corrupts a drawing.**
 *
 * The final byte of an `MCS` carries only SIX value bits — 0x40 is the sign. A
 * writer that packed seven in would set the negate flag on any value whose top
 * group lands in 0x40–0x7f. ⚠ The damage is not an exception: `64` comes back
 * as `-0` and `8256` as `-64`, and an object map full of those points at
 * addresses inside other objects.
 */
describe("⛔ MCS spills into another byte rather than stealing the sign bit", () => {
  for (const v of [63, 64, 65, 8255, 8256, -63, -64, -65, -8256]) {
    it(`⛔ ${v} survives its own encoding`, () => {
      const w = new DwgBitWriter();
      w.mcs(v);
      expect(new DwgBits(w.bytes()).mcs(), `${v} was corrupted by the sign bit`).toBe(v);
    });
  }

  /** ⚠ 63 fits the final byte; 64 does not, and must cost one byte more. */
  it("⛔⛔ 64 is TWO bytes and 63 is one — the boundary, asserted as a length", () => {
    const one = new DwgBitWriter();
    one.mcs(63);
    const two = new DwgBitWriter();
    two.mcs(64);
    expect(one.bytes().length).toBe(1);
    expect(two.bytes().length, "64 was packed into six bits and became negative").toBe(2);
  });
});

describe("⛔ every compressed form takes its SHORTEST legal spelling", () => {
  /** ⚠ `11` is 256 for BS and unused for BL — the one asymmetry between them. */
  it("⛔⛔ BS: 0 is `10`, 256 is `11`, a byte is `01`, anything else `00`", () => {
    expect(written((w) => w.bs(0))).toBe("10");
    expect(written((w) => w.bs(256))).toBe("11");
    expect(written((w) => w.bs(7))).toBe(clean("01 00000111"));
    expect(written((w) => w.bs(300))).toBe(clean("00 00101100 00000001"));
  });

  it("⛔⛔ BL: 256 is NOT `11` here — it is a raw long", () => {
    expect(written((w) => w.bl(0))).toBe("10");
    expect(written((w) => w.bl(7))).toBe(clean("01 00000111"));
    expect(
      written((w) => w.bl(256)).length,
      "BL borrowed BS's 256 code, which is 'not used' in BL",
    ).toBe(34);
  });

  /** ⚠ `01` is 1.0 and `10` is 0.0 — the way round that is worth checking. */
  it("⛔ BD: 1.0 is `01` and 0.0 is `10`, not the other way about", () => {
    expect(written((w) => w.bd(1))).toBe("01");
    expect(written((w) => w.bd(0))).toBe("10");
    expect(written((w) => w.bd(2.5)).length).toBe(66);
  });

  /**
   * ⚠⚠ `-0` must NOT take the zero code. A negative zero in an extrusion is a
   * different normal, and `Object.is` is the only comparison that sees it.
   */
  it("⚠⚠ BD: negative zero takes the RAW form, because it is not 0.0", () => {
    expect(written((w) => w.bd(-0)).length, "-0 was flattened to +0").toBe(66);
    const w = new DwgBitWriter();
    w.bd(-0);
    expect(Object.is(new DwgBits(w.bytes()).bd(), -0)).toBe(true);
  });

  it("⚠ BT and BE spend one bit on their common case", () => {
    expect(written((w) => w.bt(0))).toBe("1");
    expect(written((w) => w.be([0, 0, 1]))).toBe("1");
    expect(written((w) => w.bt(5)).length).toBe(67);
  });

  /** ⚠ A handle of 0 is a length of 0 and no bytes — the offset-only forms. */
  it("⚠ H: a zero value writes no bytes at all", () => {
    expect(written((w) => w.handle(6, 0))).toBe(clean("0110 0000"));
    expect(written((w) => w.handle(5, 0x2f))).toBe(clean("0101 0001 00101111"));
  });
});

/**
 * ⛔⛔ **DD PATCHES BY BYTE POSITION, NOT BY MAGNITUDE.** Code `01` replaces the
 * low four bytes and keeps the exponent; `10` replaces bytes 4 and 5 as well. So
 * the code is a question about which bytes AGREE — two values a millimetre apart
 * can need all eight bytes, and two far apart can share an exponent. A writer
 * that chose the code by closeness would produce numbers in the right region and
 * the wrong place, and a drawing full of those looks like a drawing.
 */
describe("⛔ DD chooses its code by which BYTES agree", () => {
  const roundTrip = (value: number, fallback: number): number => {
    const w = new DwgBitWriter();
    w.dd(value, fallback);
    return new DwgBits(w.bytes()).dd(fallback);
  };

  it("⚠ an unchanged value is two bits and nothing else", () => {
    expect(written((w) => w.dd(17.5, 17.5))).toBe("00");
  });

  it("⛔⛔ the value survives every code, including the four-byte patch", () => {
    // Same exponent, different mantissa — the case code 01 exists for.
    const a = 1234.5678;
    const b = new DataView(new ArrayBuffer(8));
    b.setFloat64(0, a, true);
    b.setUint32(0, 0x1234abcd, true);
    const patched = b.getFloat64(0, true);
    expect(roundTrip(patched, a)).toBe(patched);
    expect(written((w) => w.dd(patched, a)).slice(0, 2)).toBe("01");

    // Wholly unrelated — the full eight bytes.
    expect(roundTrip(-9.75e19, 3)).toBe(-9.75e19);
    expect(written((w) => w.dd(-9.75e19, 3)).slice(0, 2)).toBe("11");
  });

  it("⚠ the two-byte-and-four-byte form is reachable and exact", () => {
    const v = new DataView(new ArrayBuffer(8));
    v.setFloat64(0, 8.125, true);
    const bytes = new Uint8Array(v.buffer.slice(0));
    bytes[4] ^= 0xff;
    bytes[0] ^= 0x0f;
    const patched = new DataView(bytes.buffer).getFloat64(0, true);
    expect(written((w) => w.dd(patched, 8.125)).slice(0, 2)).toBe("10");
    expect(roundTrip(patched, 8.125)).toBe(patched);
  });
});

/**
 * ⚠ **THE WEAKEST TESTS HERE, and kept because they cover ground the others do
 * not.** A round trip through `DwgBits` cannot see a writer and reader that are
 * wrong together — but it does sweep far more values than a hand-written pattern
 * can, so it catches range and boundary mistakes that the examples above miss.
 */
describe("⚠ round trips — breadth, not authority", () => {
  it("⚠ BS and BL across their boundaries", () => {
    for (const v of [0, 1, 254, 255, 256, 257, 32767, -1, -32768]) {
      const w = new DwgBitWriter();
      w.bs(v);
      expect(new DwgBits(w.bytes()).bs(), `BS ${v}`).toBe(v);
    }
    for (const v of [0, 1, 255, 256, 65535, 1 << 20]) {
      const w = new DwgBitWriter();
      w.bl(v);
      expect(new DwgBits(w.bytes()).bl(), `BL ${v}`).toBe(v);
    }
  });

  it("⚠ MC over several group widths", () => {
    for (const v of [0, 1, 127, 128, 4610, 16383, 16384, 112823273]) {
      const w = new DwgBitWriter();
      w.mc(v);
      expect(new DwgBits(w.bytes()).mc(), `MC ${v}`).toBe(v);
    }
  });

  it("⚠ MS over its 15-bit groups", () => {
    for (const v of [0, 1, 32767, 32768, 1073741823]) {
      const w = new DwgBitWriter();
      w.ms(v);
      expect(new DwgBits(w.bytes()).ms(), `MS ${v}`).toBe(v);
    }
  });

  it("⚠ T carries its length and its bytes", () => {
    for (const s of ["", "A", "LAYER", "0123456789".repeat(30)]) {
      const w = new DwgBitWriter();
      w.t(s);
      expect(new DwgBits(w.bytes()).t(), JSON.stringify(s.slice(0, 12))).toBe(s);
    }
  });

  /** ⚠ Refused rather than truncated: writing the low byte changes the character. */
  it("⚠ T REFUSES a character it cannot carry rather than writing half of it", () => {
    expect(() => new DwgBitWriter().t("é")).not.toThrow();
    expect(() => new DwgBitWriter().t("中")).toThrow(/R2007/);
  });

  it("⚠ a value written after an unaligned one is still recoverable", () => {
    const w = new DwgBitWriter();
    w.b(1);
    w.bs(300);
    w.bd(2.5);
    w.handle(5, 0x2f);
    const r = new DwgBits(w.bytes());
    expect(r.b()).toBe(1);
    expect(r.bs()).toBe(300);
    expect(r.bd()).toBe(2.5);
    expect(r.handle()).toEqual({ code: 5, value: 0x2f });
  });
});

/** base64 to bytes without `Buffer`, which would need `@types/node`. */
function bytesOf(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k);
  return out;
}

/**
 * ⛔⛔⛔ **THE ONE TEST IN THIS FILE THAT IS NOT DRAFT MARKING ITS OWN WORK.**
 *
 * `draft-fixtures/dwg-objects-real.json` carries the raw object-map section of
 * `basement.dwg` — **bytes the reference application wrote**, checked in with
 * their sha256. The
 * section is a pure `MC`/`MCS` stream: §23.1's alternating handle delta and
 * location delta, restarting at every section.
 *
 * So it can be decoded and written back, and the result compared **byte for
 * byte** with what the reference application produced. Nothing in that
 * comparison passes through Draft's opinion of what the bytes should be.
 *
 * ⚠⚠ It also settles the encoding question the round trips cannot: if this
 * writer's "shortest legal form" were not the form real files use, this fails
 * with a length difference rather than a value difference — which is exactly the
 * defect a round trip is designed not to notice.
 */
describePrivate("⛔⛔⛔ three real object maps from the reference application, decoded and written back", PRIVATE, () => {
  interface Row {
    name: string;
    version: string;
    rows: number;
    handles: string;
  }
  const FILES = (objects as unknown as Row[]).filter((f) => f.handles);

  it("⚠ vacuity — three real drawings, two generations, and they are substantial", () => {
    expect(FILES.length, "the object-map fixtures are missing").toBe(3);
    expect(new Set(FILES.map((f) => f.version))).toEqual(new Set(["AC1024", "AC1032"]));
    for (const f of FILES) {
      expect(bytesOf(f.handles).length, `${f.name} is empty`).toBeGreaterThan(1000);
    }
  });

  for (const file of FILES) {
    it(`⛔⛔⛔ ${file.name} (${file.version}) re-encodes to the IDENTICAL bytes`, () => {
      const data = bytesOf(file.handles);
      let at = 0;
      let sections = 0;
      let rows = 0;
      const mismatches: string[] = [];

      while (at + 2 <= data.length) {
        // ⚠ BIG-endian, the one such number in the container.
        const size = (data[at]! << 8) | data[at + 1]!;
        if (size < 2 || at + size + 2 > data.length) break;
        if (size === 2) break; // §23.1's terminating empty section

        const end = at + size;
        const bits = new DwgBits(data);
        bits.position = (at + 2) * 8;
        const w = new DwgBitWriter();
        while (bits.position < end * 8) {
          // ⚠ handle unsigned, offset SIGNED — §23.1. Swapping them still
          // decodes and still re-encodes; the bytes are what catches it.
          const handle = bits.mc();
          const offset = bits.mcs();
          w.mc(handle);
          w.mcs(offset);
          rows++;
        }

        const original = data.slice(at + 2, end);
        const rewritten = w.bytes();
        if (rewritten.length !== original.length) {
          mismatches.push(
            `section ${sections}: wrote ${rewritten.length} bytes, the reference application wrote ${original.length}`,
          );
        } else {
          for (let k = 0; k < original.length; k++) {
            if (original[k] !== rewritten[k]) {
              mismatches.push(
                `section ${sections} byte ${k}: wrote 0x${rewritten[k]!.toString(16)}, ` +
                  `the reference application wrote 0x${original[k]!.toString(16)}`,
              );
              break;
            }
          }
        }
        sections++;
        at = end + 2;
      }

      // ⚠⚠ Vacuity, and it matters more here than anywhere else in the file: a
      // walk that found nothing would report a clean sweep over no bytes.
      expect(sections, "no sections were walked — this proved nothing").toBeGreaterThan(0);
      expect(rows, `no rows decoded from ${file.name}`).toBeGreaterThan(100);
      expect(rows, "the row count disagrees with the fixture's own census").toBe(file.rows);
      expect(mismatches.slice(0, 5), `${mismatches.length} sections differ`).toEqual([]);
    });
  }
});
