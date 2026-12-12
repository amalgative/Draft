import { describe, expect, it } from "vitest";
import { DwgBits } from "./dwgBits";
import { DwgBitWriter } from "./dwgBitWriter";
import { readDwgObjectPreamble, readDwgStringStream } from "./dwg";
import {
  dwgBitRun,
  writeDwgBitRun,
  writeDwgObject,
  writeDwgObjectType,
  writeDwgStringStream,
  writeDwgTu,
} from "./dwgStringStream";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const objects = privateJson("dwg-objects-real.json");
const streams = privateJson("dwg-string-stream-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-objects-real.json"), extractPath("dwg-string-stream-real.json")];

/**
 * ⛔⛔ **THE TWO ENCODINGS THAT CHANGED AT R2007 AND R2010, WRITTEN — AND
 * CHECKED AGAINST BYTES THE REFERENCE APPLICATION WROTE, NOT AGAINST DRAFT'S OWN
 * READER.**
 *
 * `dwgBitWriter.test.ts` states the rule and the reason: every compressed form
 * has several legal spellings, so a round trip through `DwgBits` passes for a
 * writer that emits a form no real file contains, and is blind by construction
 * to an encoder and decoder wrong in the SAME direction. The tests that carry
 * weight here take a real object apart and put it back together.
 *
 * ## What is asserted against real bytes, and how many
 *
 * | | |
 * |---|---|
 * | §2.12 type fields, re-encoded bit-identically | **10,094** — every object in `basement.dwg` |
 * | whole objects reassembled byte-identically | **349** across three drawings |
 * | string streams re-encoded bit-identically | **262** of those |
 * | `TU` strings re-encoded | **1,717** |
 * | objects whose "no string stream" bit is re-emitted | **87** |
 *
 * ⚠⚠ **AND THE WIDER WALK THOSE SAMPLES COME FROM, which is not in the
 * repository.** A probe over the three drawings themselves — `basement.dwg`,
 * `6200-004 GUEST ROOM.dwg` and `Amalagtive_template.dwt` — dissected and
 * reassembled **38,004 of 38,004 objects byte-identically**, covering **11,069**
 * string streams and **31,571** strings. `draft-fixtures/dwg-string-stream-real.json`
 * is a *sample* of that walk, chosen by form and string count, and its `census`
 * field records the whole-drawing totals the sample was drawn from. **The test
 * can only assert the sample; the census is what the sample is a sample of.**
 *
 * ⚠ The fixture's `strings` were decoded by the extractor — the SECOND
 * implementation of the container walk that `tools/dwgObjectFixture.mjs` holds,
 * not `dwg.ts`. This file decodes them a third time, from the object bytes, and
 * the two are compared: a disagreement is a broken fixture, not a passing test.
 */

/** base64 to bytes without `Buffer`, which would need `@types/node`. */
function bytesOf(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k);
  return out;
}

/** `[from, to)` of a buffer as a bit string, so a failure reads as a pattern. */
function bitsOf(data: Uint8Array, from: number, to: number): string {
  let out = "";
  for (let k = from; k < to; k++) out += (data[k >> 3]! >> (7 - (k & 7))) & 1;
  return out;
}

/** Everything a writer produced, as bits. */
const written = (write: (w: DwgBitWriter) => void): string => {
  const w = new DwgBitWriter();
  write(w);
  return bitsOf(w.bytes(), 0, w.position);
};

const clean = (pattern: string) => pattern.replace(/\s+/g, "");

/**
 * ⛔⛔⛔ **10,094 REAL TYPE FIELDS, RE-ENCODED BIT FOR BIT.**
 *
 * `draft-fixtures/dwg-objects-real.json` already carries the first 12 bytes at every
 * object in `basement.dwg`, in object-map order — enough for the `MS` size, the
 * R2010+ `MC` and §2.12's type, and nothing else. **Those bytes are the
 * reference application's**, checked in with the file's sha256.
 *
 * ⚠ The type is decoded by the shipped reader and the field's extent is measured
 * independently here, so what is compared is the reader's answer re-encoded
 * against the writer's bits — not this file's opinion of either.
 */
describePrivate("⛔⛔⛔ §2.12 — every object type in basement.dwg, written back", PRIVATE, () => {
  interface Row {
    name: string;
    version: string;
    rows: number;
    preambles: string | null;
    preambleBytes: number | null;
  }
  const FILE = (objects as unknown as Row[]).find((f) => f.preambles)!;
  const WIDTH = FILE.preambleBytes ?? 0;
  const DATA = FILE.preambles ? bytesOf(FILE.preambles) : new Uint8Array();

  /** The type field's own extent: from after the `MC` to after the type. */
  const extent = (one: Uint8Array): { at: number; to: number } => {
    const head = new DwgBits(one);
    head.ms();
    head.mc();
    const at = head.position;
    const pair = head.bb();
    if (pair === 2 || pair === 3) head.rs();
    else head.rc();
    return { at, to: head.position };
  };

  it("⚠ vacuity — the fixture holds a preamble for every object in the drawing", () => {
    expect(FILE.name).toBe("basement.dwg");
    expect(FILE.version).toBe("AC1032");
    expect(WIDTH).toBe(12);
    expect(DATA.length).toBe(FILE.rows * WIDTH);
    expect(FILE.rows).toBe(10094);
  });

  it("⛔⛔⛔ all 10,094 type fields re-encode to the IDENTICAL bits", () => {
    const wrong: string[] = [];
    const codes = new Map<string, number>();
    const types = new Set<number>();
    let compared = 0;
    for (let i = 0; i < FILE.rows; i++) {
      const one = DATA.subarray(i * WIDTH, (i + 1) * WIDTH);
      const pre = readDwgObjectPreamble(one, 0, true);
      if (!pre) {
        wrong.push(`object ${i}: no preamble decoded`);
        continue;
      }
      const { at, to } = extent(one);
      const theirs = bitsOf(one, at, to);
      const mine = written((w) => writeDwgObjectType(w, pre.type));
      const code = theirs.slice(0, 2);
      codes.set(code, (codes.get(code) ?? 0) + 1);
      types.add(pre.type);
      compared++;
      if (mine !== theirs && wrong.length < 5) {
        wrong.push(`object ${i}, type 0x${pre.type.toString(16)}: wrote ${mine}, the reference application wrote ${theirs}`);
      }
    }
    expect(compared, "no preamble was walked — this proved nothing").toBe(10094);
    expect(wrong).toEqual([]);

    /**
     * ⚠⚠ **All three branches are exercised, and the fourth is never used.** A
     * writer that only ever emitted `00` would pass a test that walked nothing
     * but LINEs; 903 of these objects need the `+ 0x1f0` branch and 33 need the
     * raw short.
     */
    expect(Object.fromEntries(codes)).toEqual({ "00": 9158, "01": 903, "10": 33 });
    expect(codes.get("11"), "§2.12's fourth code turned up in a real file").toBeUndefined();
    expect(types.size, "one type repeated 10,094 times would also pass the loop").toBe(298);
  });
});

/**
 * ⚠ Split from the suite above on 2026-10-10: these three build their bits by hand, so
 * they run without the private root, which that suite's extract needs.
 */
describe("⛔⛔ §2.12's type field by hand — its branches, its collision, its refusal", () => {
  /**
   * ⛔⛔ **WHAT A PRE-2010 WRITER PRODUCES, AND WHY IT DOES NOT LOOK BROKEN.**
   *
   * The reader's note measures the reading direction: `basement.dwg` read the
   * pre-2010 way yields 329 distinct type codes, of which only 250 of 10,094 are
   * below 100. This is the same collision in the writing direction, on one
   * value — and **neither number is out of range, so nothing refuses either.**
   */
  it("⛔⛔ the bit short and the R2010 form COLLIDE — 0x1f2 becomes 242, or 2", () => {
    const old = new DwgBitWriter();
    writeDwgObjectType(old, 0x1f2, false);
    // ⚠ A `BS` of 498 is the `00` code and a raw short; read as §2.12 that `00`
    // says "one byte follows", and the byte is 0xf2.
    expect(new DwgBits(old.bytes()).bs()).toBe(0x1f2);
    const asR2010 = new DwgBits(old.bytes());
    const pair = asR2010.bb();
    expect(pair).toBe(0);
    expect(asR2010.rc(), "a pre-2010 type field read as R2010 named a different object").toBe(242);

    const now = new DwgBitWriter();
    writeDwgObjectType(now, 0x1f2, true);
    expect(new DwgBits(now.bytes()).bs(), "an R2010 type field read the old way named type 2").toBe(2);
  });

  it("⚠ the three branches, as patterns", () => {
    expect(written((w) => writeDwgObjectType(w, 0x33))).toBe(clean("00 00110011"));
    expect(written((w) => writeDwgObjectType(w, 0xff))).toBe(clean("00 11111111"));
    expect(written((w) => writeDwgObjectType(w, 0x1f2))).toBe(clean("01 00000010"));
    /**
     * ⚠⚠ **0x2ef is the LAST value the offset branch reaches** — its byte is
     * 0xff — and 0x2f0 the first it cannot. 33 objects per drawing sit past it.
     * ⚠ This expectation was written the other way round first and the writer
     * was right: 0x2ef is one byte, not two.
     */
    expect(written((w) => writeDwgObjectType(w, 0x2ef))).toBe(clean("01 11111111"));
    expect(written((w) => writeDwgObjectType(w, 0x2f0))).toBe(clean("10 11110000 00000010"));
    // ⚠ And 0x100 is BELOW the offset branch, so it takes the raw short too —
    // the branch is a window, not a threshold. **No type in the corpus is here.**
    expect(written((w) => writeDwgObjectType(w, 0x100))).toBe(clean("10 00000000 00000001"));
  });

  it("⚠ a type outside 16 bits is refused rather than truncated", () => {
    expect(() => writeDwgObjectType(new DwgBitWriter(), 0x10000)).toThrow(/16-bit/);
    expect(() => writeDwgObjectType(new DwgBitWriter(), -1)).toThrow(/16-bit/);
  });
});

/**
 * The fixture's shape. ⚠ `form` is the extractor's word for which size field the
 * object uses: `none` (no string stream at all), `short` (one 16-bit field) or
 * `long` (§20.1's two-short field).
 */
interface StreamFile {
  name: string;
  version: string;
  sha256: string;
  objects: string;
  index: {
    handle: number;
    at: number;
    length: number;
    type: number;
    form: string;
    strings: string[] | null;
  }[];
}
const STREAMS = streams as unknown as {
  note: string;
  census: Record<
    string,
    {
      objects: number;
      withStream: number;
      withoutStream: number;
      strings: number;
      emptyStrings: number;
      longForm: number;
      longestString: number;
      pairCodes: Record<string, number>;
    }
  >;
  files: StreamFile[];
};

/**
 * One object taken apart into the four things a writer has to supply.
 *
 * ⚠⚠ **Written here rather than imported**, and deliberately: `dwg.ts`'s
 * `readDwgStringStream` returns a reader positioned at the first string and
 * nothing else, so a test that used it alone could not say where the stream
 * ENDS — and the end is where the size field this writer emits has to land. The
 * locator is cross-checked against `readDwgStringStream` below.
 */
function dissect(obj: Uint8Array) {
  const head = new DwgBits(obj);
  const size = head.ms();
  const handleBits = head.mc();
  const afterMc = head.position;
  const pair = head.bb();
  const type = pair === 0 ? head.rc() : pair === 1 ? head.rc() + 0x1f0 : head.rs() & 0xffff;
  const afterType = head.position;
  // ⚠⚠ From AFTER the MC. One byte earlier and every field below is 8 bits out.
  const objectEnd = afterMc + size * 8;
  const endbit = objectEnd - handleBits;

  const at = (bit: number): DwgBits => {
    const r = new DwgBits(obj);
    r.position = bit;
    return r;
  };
  const present = at(endbit - 1).b() === 1;
  let streamStart = endbit - 1;
  let strings: string[] | null = null;
  if (present) {
    let sizeAt = endbit - 17;
    let streamBits = at(sizeAt).bits16();
    if ((streamBits & 0x8000) !== 0) {
      sizeAt = endbit - 33;
      streamBits = (at(endbit - 17).bits16() & 0x7fff) | (at(sizeAt).bits16() << 15);
    }
    streamStart = sizeAt - streamBits;
    // ⚠ Read until the cursor reaches the size field. The stream carries no
    // count — the reader normally knows how many `TV`s the type has — and this
    // walk is only legitimate because the strings fill it EXACTLY: measured
    // 11,069 of 11,069 real streams, no slack in any of them.
    const r = at(streamStart);
    strings = [];
    while (r.position < sizeAt) strings.push(r.tu());
    if (r.position !== sizeAt) strings = null; // overran: not a packed TU stream
  }
  return {
    size,
    handleBits,
    type,
    objectEnd,
    endbit,
    strings,
    data: { from: afterType, to: streamStart },
    handles: { from: endbit, to: objectEnd },
  };
}

/** A bit range of a buffer as a run this writer will take back. */
const runOf = (obj: Uint8Array, from: number, to: number) => {
  const w = new DwgBitWriter();
  for (let k = from; k < to; k++) w.b((obj[k >> 3]! >> (7 - (k & 7))) & 1);
  return dwgBitRun(w);
};

describePrivate("⛔⛔⛔ §20.1 — real objects taken apart and put back together", PRIVATE, () => {
  it("⚠ vacuity — three drawings, two generations, and the census they sample", () => {
    expect(STREAMS.files).toHaveLength(3);
    expect(new Set(STREAMS.files.map((f) => f.version))).toEqual(new Set(["AC1024", "AC1032"]));
    expect(STREAMS.files.reduce((n, f) => n + f.index.length, 0)).toBe(349);
    /**
     * ⚠⚠ **The census is the extractor's count of the WHOLE drawing** — 38,004
     * objects, 11,069 of them carrying a string stream — and the fixture holds a
     * sample. Asserted so that a fixture rebuilt against different drawings
     * announces itself rather than quietly shrinking the claim.
     */
    const total = Object.values(STREAMS.census).reduce(
      (acc, c) => ({
        objects: acc.objects + c.objects,
        withStream: acc.withStream + c.withStream,
        strings: acc.strings + c.strings,
        empty: acc.empty + c.emptyStrings,
        long: acc.long + c.longForm,
      }),
      { objects: 0, withStream: 0, strings: 0, empty: 0, long: 0 },
    );
    expect(total).toEqual({
      objects: 38004,
      withStream: 11069,
      strings: 31571,
      empty: 14508,
      long: 3,
    });
    // ⚠ §20.1's two-short form is ONE object per drawing. If the sample ever
    // loses it, the long branch is being tested by nothing but a round trip.
    expect(STREAMS.files.every((f) => f.index.some((o) => o.form === "long"))).toBe(true);
    expect(STREAMS.files.every((f) => f.index.some((o) => o.form === "none"))).toBe(true);
  });

  for (const file of STREAMS.files) {
    const DATA = bytesOf(file.objects);
    const objectOf = (o: StreamFile["index"][number]) => DATA.subarray(o.at, o.at + o.length);

    it(`⚠ ${file.name}: the fixture's own decode and this file's agree, object for object`, () => {
      /**
       * ⚠⚠ **Two independent decoders, compared before anything is written.**
       * The fixture's strings came out of the extractor's container walk; these
       * come out of the object bytes through `DwgBits`. A disagreement here
       * means the fixture is wrong, and every re-encoding claim below it would
       * be a claim about a fiction.
       */
      const wrong: string[] = [];
      for (const o of file.index) {
        const got = dissect(objectOf(o));
        if (got.type !== o.type) wrong.push(`${o.handle.toString(16)}: type ${got.type} not ${o.type}`);
        else if (JSON.stringify(got.strings) !== JSON.stringify(o.strings)) {
          wrong.push(
            `${o.handle.toString(16)}: ${JSON.stringify(got.strings)?.slice(0, 60)} not ${JSON.stringify(o.strings)?.slice(0, 60)}`,
          );
        }
      }
      expect(wrong.slice(0, 5)).toEqual([]);
      expect(wrong).toHaveLength(0);
    });

    it(`⚠ ${file.name}: and the SHIPPED locator lands on the same first string`, () => {
      /**
       * ⚠ `readDwgStringStream` is what every reader in `dwg.ts` uses. This ties
       * the writer's idea of where the stream begins to the reader's, on real
       * objects — including the 29 that have no stream, where it must return
       * `null` rather than a plausible position.
       */
      const wrong: string[] = [];
      for (const o of file.index) {
        const obj = objectOf(o);
        const got = dissect(obj);
        const shipped = readDwgStringStream(obj, true);
        if (got.strings === null) {
          if (shipped !== null) wrong.push(`${o.handle.toString(16)}: a stream was found where there is none`);
        } else if (!shipped) {
          wrong.push(`${o.handle.toString(16)}: no stream found, ${got.strings.length} strings are there`);
        } else if (shipped.position !== got.data.to) {
          wrong.push(`${o.handle.toString(16)}: shipped ${shipped.position}, measured ${got.data.to}`);
        } else if (got.strings.length > 0 && shipped.tu() !== got.strings[0]) {
          wrong.push(`${o.handle.toString(16)}: the first string differs`);
        }
      }
      expect(wrong.slice(0, 5)).toEqual([]);
      expect(wrong).toHaveLength(0);
    });

    it(`⛔⛔⛔ ${file.name}: every string stream re-encodes to the IDENTICAL bits`, () => {
      /**
       * ⛔ The compared range is the whole string stream — the packed `TU`s, the
       * size field, and the present flag — which is exactly what
       * {@link writeDwgStringStream} emits. Nothing in the comparison passes
       * through Draft's opinion of what the bits should be.
       */
      const wrong: string[] = [];
      let withStream = 0;
      let none = 0;
      let strings = 0;
      for (const o of file.index) {
        const obj = objectOf(o);
        const got = dissect(obj);
        const theirs = bitsOf(obj, got.data.to, got.endbit);
        const mine = written((w) => writeDwgStringStream(w, got.strings ?? []));
        if (got.strings === null) none++;
        else {
          withStream++;
          strings += got.strings.length;
        }
        if (mine !== theirs && wrong.length < 5) {
          wrong.push(
            `${o.handle.toString(16)} (${o.form}): wrote ${mine.length} bits, the reference application wrote ${theirs.length}` +
              (mine.length === theirs.length ? ` — same length, different bits` : ""),
          );
        }
      }
      expect(wrong).toEqual([]);
      // ⚠ Vacuity per branch: a sample that lost its no-stream objects would
      // report a clean sweep over a case it never tried.
      expect(none, "no object without a string stream was walked").toBe(29);
      expect(withStream).toBeGreaterThan(80);
      expect(strings, "the strings walked").toBeGreaterThan(500);
    });

    it(`⛔⛔⛔ ${file.name}: and every whole object reassembles to the IDENTICAL bytes`, () => {
      /**
       * ⛔⛔ **This is the one that pins the one-byte subtlety.** The type, the
       * string stream and both size fields are rewritten; only the data stream
       * and the handle stream are carried across as opaque bits, because their
       * contents are other readers' business. **If the `MS` size or the `MC`
       * handle-stream size were counted from the wrong origin, the two fields
       * would disagree with the string stream's position and this fails.**
       */
      const wrong: string[] = [];
      let compared = 0;
      for (const o of file.index) {
        const obj = objectOf(o);
        const got = dissect(obj);
        const mine = writeDwgObject({
          type: got.type,
          data: runOf(obj, got.data.from, got.data.to),
          strings: got.strings ?? [],
          handles: runOf(obj, got.handles.from, got.handles.to),
        });
        compared++;
        if (mine.length !== obj.length) {
          wrong.push(`${o.handle.toString(16)}: wrote ${mine.length} bytes, the reference application wrote ${obj.length}`);
          continue;
        }
        for (let k = 0; k < obj.length; k++) {
          if (obj[k] !== mine[k]) {
            wrong.push(
              `${o.handle.toString(16)} byte ${k}: wrote 0x${mine[k]!.toString(16)}, the reference application wrote 0x${obj[k]!.toString(16)}`,
            );
            break;
          }
        }
      }
      expect(compared, "no object was walked — this proved nothing").toBe(file.index.length);
      expect(wrong.slice(0, 5)).toEqual([]);
      expect(wrong).toHaveLength(0);
    });
  }

  it("⛔⛔ §20.1's TWO-SHORT form is real, and it is the same object in all three", () => {
    /**
     * ⚠⚠ **Three objects in 38,004 take this branch**, one per drawing, and they
     * are the only evidence anywhere that the high short is written FIRST. A
     * writer that put the shorts the other way round would produce a stream
     * 62,738 bits long declared as something near 4 bits — and the object would
     * still be a whole number of bytes.
     */
    const longOnes = STREAMS.files.flatMap((f) =>
      f.index.filter((o) => o.form === "long").map((o) => ({ file: f, o })),
    );
    expect(longOnes).toHaveLength(3);
    for (const { file, o } of longOnes) {
      const obj = bytesOf(file.objects).subarray(o.at, o.at + o.length);
      const got = dissect(obj);
      expect(got.strings, `${file.name}: the long stream did not decode`).not.toBeNull();
      const bits = got.endbit - got.data.to;
      // ⚠ 62,738 bits of strings, a 32-bit size field, and the flag.
      expect(bits).toBe(62738 + 32 + 1);
      expect(bitsOf(obj, got.data.to, got.endbit)).toBe(
        written((w) => writeDwgStringStream(w, got.strings ?? [])),
      );
    }
  });

  it("⚠ the corpus holds exactly ONE string over 255 characters, and it is here", () => {
    /**
     * ⚠ A `BS` count above 255 takes the raw-short code, which no other string
     * in three drawings needs. **306 characters, in `6200-004 GUEST ROOM.dwg`.**
     */
    const long = STREAMS.files.flatMap((f) =>
      f.index.flatMap((o) => (o.strings ?? []).filter((s) => s.length > 255)),
    );
    expect(long).toHaveLength(1);
    expect(long[0]!.length).toBe(306);
    expect(written((w) => writeDwgTu(w, long[0]!)).slice(0, 2), "a 306-character count needs BS's raw short").toBe("00");
  });

  it("⚠ 'all the strings are empty' is NOT 'no string stream' — both occur, here", () => {
    /**
     * ⛔⛔ The flag says whether the object has `TV` FIELDS. Objects whose every
     * string is empty still write it SET and one `BS` zero code per field;
     * collapsing the two cases would drop fields out of every object whose names
     * happen to be blank, and the object would still parse.
     */
    const all = STREAMS.files.flatMap((f) => f.index);
    const allEmpty = all.filter((o) => o.strings && o.strings.length > 0 && o.strings.every((s) => s === ""));
    const noStream = all.filter((o) => o.strings === null);
    expect(allEmpty.length, "no all-empty stream in the sample — the distinction is untested").toBeGreaterThan(0);
    expect(noStream).toHaveLength(87);
    // ⚠ And they are different objects with different bits: one bit against one
    // bit plus a size field plus a zero code per field.
    expect(written((w) => writeDwgStringStream(w, []))).toBe("0");
    expect(written((w) => writeDwgStringStream(w, ["", ""]))).toBe(clean("10 10 0000010000000000 1"));
  });
});

describe("⛔ the forms, as patterns computed from §20.1 by hand", () => {
  it("⛔ TU: the count is a BS and each character is two bytes, low byte first", () => {
    expect(written((w) => writeDwgTu(w, ""))).toBe("10");
    expect(written((w) => writeDwgTu(w, "A"))).toBe(clean("01 00000001 01000001 00000000"));
    // ⚠ 0x00e9 is é: the high byte is not zero and it is the SECOND byte.
    expect(written((w) => writeDwgTu(w, "é"))).toBe(clean("01 00000001 11101001 00000000"));
    expect(written((w) => writeDwgTu(w, "中"))).toBe(clean("01 00000001 00101101 01001110"));
  });

  /**
   * ⚠⚠ **The count is in UTF-16 CODE UNITS.** `"𝄞".length` is 2 — a surrogate
   * pair — and the stream holds two `TU` characters. Counting code points would
   * declare one too few, and the reader would stand in the middle of the pair
   * with every string after it displaced.
   *
   * ⚠ **Unexercised by the corpus and said so**: all 31,571 real strings are
   * below U+0100. This is the encoding agreeing with the reader, not with a file.
   */
  it("⚠⚠ TU counts code UNITS, so an astral character costs two", () => {
    expect(written((w) => writeDwgTu(w, "𝄞")).slice(0, 10)).toBe(clean("01 00000010"));
    const w = new DwgBitWriter();
    writeDwgTu(w, "a𝄞b");
    expect(new DwgBits(w.bytes()).tu()).toBe("a𝄞b");
  });

  it("⚠ a string longer than BS's signed range is refused rather than written", () => {
    expect(() => writeDwgTu(new DwgBitWriter(), "x".repeat(32767))).not.toThrow();
    expect(() => writeDwgTu(new DwgBitWriter(), "x".repeat(32768))).toThrow(/signed range/);
  });

  it("⛔ the size field crosses to two shorts at 0x8000 bits, high short first", () => {
    /**
     * ⚠⚠ **The boundary itself is NOT in the corpus** — the only long stream is
     * 62,738 bits and every other one is under 400. So this pins which side each
     * form claims from §20.1, and the three real objects pin the layout.
     */
    // ⚠ 18 bits of count — 2,046 needs `BS`'s raw short — and 2,046 × 16 of
    // characters is 32,754 bits, the largest body one short can still declare.
    const under = written((w) => writeDwgStringStream(w, ["x".repeat(2046)]));
    expect(under.length).toBe(32754 + 16 + 1);
    expect(under.slice(32754)).toBe(clean("11110010 01111111 1"));

    // ⚠ One character more is 32,770 bits, which is over 0x8000: the size field
    // becomes high = 1 then low = 2 | 0x8000, **in that order**.
    const over = written((w) => writeDwgStringStream(w, ["x".repeat(2047)]));
    expect(over.length).toBe(32770 + 32 + 1);
    expect(over.slice(32770)).toBe(clean("00000001 00000000 00000010 10000000 1"));
  });
});

/**
 * ⚠ **THE WEAKEST TESTS HERE, and labelled.** A round trip cannot see a writer
 * and a reader that are wrong together — every claim above is against the
 * reference application's bytes for that reason. These cover the one path the
 * real objects cannot: a
 * handle stream that does not end on a byte boundary. **Every real object
 * arrives already whole-byte**, so the padding rule is exercised by nothing but
 * this, and it rests on §20.2's layout rather than on a measurement.
 */
describe("⚠ round trips — the padding path, which no real object reaches", () => {
  const run = (bits: number): ReturnType<typeof dwgBitRun> => {
    const w = new DwgBitWriter();
    for (let k = 0; k < bits; k++) w.b(k % 3 === 0 ? 1 : 0);
    return dwgBitRun(w);
  };

  for (const [dataBits, handleBits] of [
    [0, 0],
    [1, 0],
    [13, 5],
    [7, 7],
    [64, 23],
    [255, 1],
  ]) {
    it(`⚠ an object with ${dataBits} data bits and ${handleBits} handle bits reads back`, () => {
      const strings = ["LAYER", "", "a name with spaces"];
      const bytes = writeDwgObject({
        type: 0x33,
        data: run(dataBits),
        strings,
        handles: run(handleBits),
      });
      const pre = readDwgObjectPreamble(bytes, 0, true);
      expect(pre, "the object did not decode as an object at all").not.toBeNull();
      expect(pre!.type).toBe(0x33);
      const stream = readDwgStringStream(bytes, true);
      expect(stream, "the string stream was not found in a writer's own object").not.toBeNull();
      expect([stream!.tu(), stream!.tu(), stream!.tu()]).toEqual(strings);
      /**
       * ⚠ The `MS` size counts whole BYTES, so the object has to be whole bytes
       * and the pad has to be accounted for in the `MC` — this is the arithmetic
       * the real objects cannot check, because they never need a pad.
       */
      const streamBits = written((w) => writeDwgStringStream(w, strings)).length;
      expect(bytes.length).toBe(Math.ceil((pre!.dataAt + dataBits + streamBits + handleBits) / 8));
    });
  }

  it("⚠ an object with no strings reads back as no string stream", () => {
    const bytes = writeDwgObject({ type: 0x11, data: run(20), strings: [], handles: run(12) });
    expect(readDwgStringStream(bytes, true)).toBeNull();
    expect(readDwgObjectPreamble(bytes, 0, true)!.type).toBe(0x11);
  });

  it("⚠ a stream past the two-short boundary reads back through the shipped reader", () => {
    const strings = ["y".repeat(3000), "z".repeat(1000)];
    const bytes = writeDwgObject({ type: 0x2f0, data: run(3), strings, handles: run(0) });
    const stream = readDwgStringStream(bytes, true);
    expect(stream, "the long-form size field was not located").not.toBeNull();
    expect([stream!.tu(), stream!.tu()]).toEqual(strings);
  });

  it("⚠ a bit run is appended bit for bit, aligned or not", () => {
    const source = new DwgBitWriter();
    source.b(1);
    source.bs(300);
    source.b(0);
    const copy = new DwgBitWriter();
    copy.b(1); // ⚠ pushes the run off the byte boundary
    writeDwgBitRun(copy, dwgBitRun(source));
    expect(bitsOf(copy.bytes(), 1, copy.position)).toBe(bitsOf(source.bytes(), 0, source.position));
  });
});
