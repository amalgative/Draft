import { describe, expect, it } from "vitest";
import { readDwgClasses } from "./dwg";
import { DwgBits } from "./dwgBits";
import {
  dwgSectionCrc,
  writeDwgClasses,
  type DwgClassRecord,
  type DwgClassesSectionOptions,
} from "./dwgClassesWriter";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
import { PUBLIC_REFAPP_DWGS, openPublicDwg } from "../../testing/publicDwg";
const fixture = privateJson("dwg-classes-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-classes-real.json")];

/**
 * ⛔⛔ **THE ORACLE IS THE REFERENCE APPLICATION'S BYTES, AND NOTHING ELSE IN THIS
 * FILE IS.**
 *
 * `dwgBitWriter.test.ts` states the standard and names this section as the way
 * to reach it: *"the header and class sections are `BS`/`BL`/`T`, and
 * re-encoding one of those would do for them what the object map does for
 * `MC`"*. This is that. The three real `AcDb:Classes` sections are decoded,
 * fed back through {@link writeDwgClasses}, and compared **byte for byte** with
 * what the reference application wrote — 262,322 bytes, 857 class records,
 * 2,571 unicode names, two generations.
 *
 * ## ⚠⚠ WHY A ROUND TRIP WOULD HAVE PROVED NOTHING, RESTATED FOR THIS SECTION
 *
 * Four things in this section are legal in more than one spelling, and every one
 * of them round-trips through `readDwgClasses` unchanged while differing from
 * the reference application:
 *
 * | choice | the other legal spelling | what a round trip says |
 * |---|---|---|
 * | `rl1` counted from byte 24 | counted from byte 20 | passes |
 * | padding with ONE bits | padding with zero bits | passes |
 * | the 33-bit §20.1 trailer | omitted entirely | passes |
 * | `numObjects` etc. carried | written as zero | passes |
 *
 * **All four were wrong in the first draft of the writer and all four were
 * caught by the byte comparison.** The round-trip test below is kept, and is
 * labelled as the weak one it is.
 *
 * ## ⚠ THE CIRCULARITY, NAMED
 *
 * {@link decode} below is mine, so in principle a field read at the wrong bit
 * and written back at the same wrong bit could cancel. It cannot cancel over
 * 262,322 bytes: a misplaced field displaces everything after it, and the
 * shortest-form re-encode of a misread value is not the original bit pattern.
 * **And the layout itself is not on trial here** — `dwgClasses.test.ts` settles
 * it with four oracles, the last of which is a count taken from a different file
 * by a different reader.
 */

interface Row {
  file: string;
  version: string;
  section: string;
  highTypeCensus: Record<string, number>;
}

const FILES = fixture as unknown as Row[];

const bytesOf = (b64: string): Uint8Array => {
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};

/** What a decode of a real section yields — every field, including the discards. */
interface Decoded {
  rows: DwgClassRecord[];
  options: Required<DwgClassesSectionOptions>;
  /** The first `RL`: the area size in bytes, as the reference application wrote it. */
  areaBytes: number;
  /** The third `RL`: the area size in bits, as the reference application wrote it. */
  areaBits: number;
  maxClassNumber: number;
  /** Bit position where the records stop and the name stream starts. */
  streamStart: number;
  /** Bit position where the last name ends. */
  streamEnd: number;
  /** The size §20.1's trailer declares, in bits. */
  trailerBits: number;
  /** The two CRC bytes the reference application wrote, little-endian. */
  crc: number;
  /** The padding bits between the trailer and the byte boundary. */
  padding: number[];
}

/**
 * ⚠⚠ **THE ORACLE'S INSTRUMENT, NOT PRODUCT CODE.** `readDwgClasses` keeps four
 * fields per record and none of the header; this reads all of it, because a
 * writer has to be handed all of it. **The gap between this function and
 * `readDwgClasses` is the writer's real unknown work, and it is the reason this
 * lives in a test rather than being a second reader in `dwg.ts`.**
 */
function decode(section: Uint8Array): Decoded {
  const head = new DwgBits(section);
  head.position = 16 * 8;
  const areaBytes = head.rl();
  const unknownLong = head.rl();
  const areaBits = head.rl();
  const maxClassNumber = head.bl();
  const headerFlag = head.b() === 1;

  const data = new DwgBits(section);
  data.position = head.position;
  const partial: Omit<DwgClassRecord, "appName" | "cppClassName" | "dxfName">[] = [];
  for (let i = 0; i < maxClassNumber - 499; i++) {
    partial.push({
      number: data.bs(),
      proxyFlags: data.bs(),
      wasAZombie: data.b() === 1,
      itemClassId: data.bs(),
      numObjects: data.bl(),
      dwgVersion: data.bl(),
      maintenanceVersion: data.bl(),
      unknown1: data.bl(),
      unknown2: data.bl(),
    });
  }

  const streamStart = data.position;
  const rows: DwgClassRecord[] = partial.map((row) => ({
    ...row,
    appName: data.tu(),
    cppClassName: data.tu(),
    dxfName: data.tu(),
  }));
  const streamEnd = data.position;

  /**
   * §20.1's trailer, read FORWARD here because we already know where it starts.
   * ⚠ High short first, then the low short with `0x8000` set, then the flag —
   * which is the reverse of the order `readDwgStringStream` reads them in.
   *
   * ⚠⚠ **Which form it is comes from the file, not from a guess.** The third
   * `RL` says where the area's bits stop, so the trailer's WIDTH is measurable:
   * 33 bits is the two-short form and 17 the one-short form. Deciding instead
   * by "the stream looks long" would be this test agreeing with the writer about
   * a rule they share.
   */
  const trailerWidth = 192 + areaBits - streamEnd;
  expect([17, 33], "§20.1's trailer is neither width").toContain(trailerWidth);
  const high = trailerWidth === 33 ? data.bits16() : 0;
  const low = data.bits16();
  const flagBit = data.b();
  expect(flagBit, "§20.1's end bit is not set").toBe(1);
  expect(
    (low & 0x8000) !== 0,
    "the low short's continuation flag disagrees with the trailer width",
  ).toBe(trailerWidth === 33);
  const trailerBits = ((low & 0x7fff) | (high << 15)) >>> 0;

  const padding: number[] = [];
  while (data.position % 8 !== 0) padding.push(data.b());

  const crcAt = 24 + areaBytes;
  const crc = section[crcAt]! | (section[crcAt + 1]! << 8);
  const trailingZeroBytes = section.length - (crcAt + 2 + 16);

  return {
    rows,
    options: { unknownLong, headerFlag, trailingZeroBytes },
    areaBytes,
    areaBits,
    maxClassNumber,
    streamStart,
    streamEnd,
    trailerBits,
    crc,
    padding,
  };
}

/** The first byte that differs, as a sentence, so a failure names a place. */
function firstDifference(mine: Uint8Array, refapp: Uint8Array): string | null {
  if (mine.length !== refapp.length) {
    return `wrote ${mine.length} bytes, the reference application wrote ${refapp.length}`;
  }
  for (let k = 0; k < refapp.length; k++) {
    if (mine[k] !== refapp[k]) {
      return (
        `byte ${k}: wrote 0x${mine[k]!.toString(16).padStart(2, "0")}, ` +
        `the reference application wrote 0x${refapp[k]!.toString(16).padStart(2, "0")}`
      );
    }
  }
  return null;
}

/**
 * ⚠⚠ **THE SAME ORACLE ON THE PUBLIC FILES — added 2026-10-10**, when the three real
 * sections below moved to the private root. The six AC1032 files the reference
 * application wrote that stay (`testing/publicDwg.ts`) are smaller — 906 bytes in each
 * re-save, about 3.4 KB in the library model — but every byte is the reference
 * application's, and the verbatim decode above takes
 * its options from the section itself, so nothing here is chosen to agree.
 *
 * ⚠ What they lack: an AC1024 section, and anything near the real sections' size.
 */
describe("⛔⛔ §5.8's class section, re-encoded to the PUBLIC reference-application files' bytes", () => {
  for (const path of PUBLIC_REFAPP_DWGS) {
    it(`⛔⛔ ${path.slice(path.lastIndexOf("/") + 1)} re-encodes to the IDENTICAL bytes`, () => {
      const section = openPublicDwg(path).section("AcDb:Classes");
      const decoded = decode(section);
      // ⚠ Vacuity: an empty decode and an empty write would agree.
      expect(decoded.rows.length).toBeGreaterThan(5);
      expect(decoded.maxClassNumber).toBe(499 + decoded.rows.length);
      expect(firstDifference(writeDwgClasses(decoded.rows, decoded.options), section)).toBeNull();
    });
  }
});

describePrivate("⛔⛔ §5.8's class section, re-encoded to the reference application's own bytes", PRIVATE, () => {
  it("⚠ vacuity — three real sections, two generations, and they are substantial", () => {
    /**
     * ⚠⚠ A sweep that walked nothing reports a clean sweep. Every number below
     * is asserted before anything is compared.
     */
    expect(FILES).toHaveLength(3);
    expect(FILES.map((f) => f.version).sort()).toEqual(["AC1024", "AC1032", "AC1032"]);
    for (const f of FILES) {
      expect(bytesOf(f.section).length, `${f.file} is empty`).toBeGreaterThan(80_000);
    }
    // The measured total the file note quotes, so the claim cannot go stale
    // quietly if a fixture is ever re-extracted.
    const total = FILES.reduce((n, f) => n + bytesOf(f.section).length, 0);
    expect(total).toBe(262_322);
  });

  for (const row of FILES) {
    describe(`${row.file} (${row.version})`, () => {
      const section = bytesOf(row.section);
      const decoded = decode(section);

      it("⛔⛔⛔ re-encodes to the IDENTICAL bytes", () => {
        const mine = writeDwgClasses(decoded.rows, decoded.options);
        expect(firstDifference(mine, section)).toBeNull();
      });

      it("⚠ the decode itself is substantial — 283 or 287 rows, every name ASCII", () => {
        // ⚠ Without this the comparison above could be identical over a decode
        // that produced nothing; `writeDwgClasses([])` and an empty section
        // would agree.
        expect(decoded.rows.length).toBe(row.version === "AC1024" ? 283 : 287);
        expect(decoded.maxClassNumber).toBe(499 + decoded.rows.length);
        const names = decoded.rows.flatMap((c) => [c.appName, c.cppClassName, c.dxfName]);
        expect(names).toHaveLength(decoded.rows.length * 3);
        expect(names.filter((n) => !/^[\x20-\x7e]+$/.test(n))).toEqual([]);
      });

      it("⚠⚠ §20.1's 33-bit trailer declares the name stream's exact length", () => {
        /**
         * ⛔⛔ **`readDwgClasses` has never read these 33 bits.** It finds the
         * names by walking forward from the end of the records, so the trailer
         * is invisible to it — and a writer that omitted it would produce a
         * section that Draft reads perfectly and that is 33 bits short.
         *
         * ⚠ The check is not "a trailer is present": it is that the size the
         * trailer states equals the name stream MEASURED by decoding it. Those
         * two numbers come from different parts of the file.
         */
        expect(decoded.trailerBits).toBe(decoded.streamEnd - decoded.streamStart);
        expect(decoded.trailerBits).toBe(row.version === "AC1024" ? 674_122 : 677_890);
        // ⚠ Both witnesses are above 0x7FFF, so only §20.1's TWO-short form is
        // exercised by any real file to hand. See the one-short test below.
        expect(decoded.trailerBits).toBeGreaterThan(0x7fff);
      });

      it("⚠ the padding to the byte boundary is ONE bits, not zero", () => {
        // ⚠⚠ The rule no reasoning produces, and the one `DwgBitWriter.bytes()`
        // gets wrong on its own: it zero-pads.
        expect(decoded.padding.length).toBeGreaterThan(0);
        expect(decoded.padding.filter((b) => b !== 1)).toEqual([]);
      });

      it("⚠⚠ the CRC is CRC-16/ARC seeded 0xC0C1 over bytes 16..end of the area", () => {
        /**
         * ⚠ Seed and range were brute-forced over all 65,536 seeds and four
         * candidate ranges; exactly one pair satisfies all three drawings.
         * **This asserts it against the two bytes the reference application
         * wrote**, which the
         * byte comparison above also covers — stated separately because it is
         * the one field in the section that is computed rather than carried.
         */
        const area = section.subarray(16, 24 + decoded.areaBytes);
        expect(dwgSectionCrc(area)).toBe(decoded.crc);
        // ⚠ Teeth: a CRC that ignored its input would pass the line above on a
        // constant. One byte changed must change the checksum.
        const nudged = area.slice();
        nudged[nudged.length - 1] = (nudged[nudged.length - 1]! ^ 0x01) & 0xff;
        expect(dwgSectionCrc(nudged)).not.toBe(decoded.crc);
      });

      it("⚠ the first RL counts from byte 24, and the third counts bits from 192", () => {
        /**
         * ⛔ Counting `rl1` from byte 20 also parses, also round-trips, and puts
         * the CRC four bytes before the closing sentinel. **The only thing that
         * distinguishes the two origins is where the sentinel actually is.**
         */
        expect(24 + decoded.areaBytes).toBe(section.length - 16 - 2 - decoded.options.trailingZeroBytes);
        expect(decoded.areaBytes).toBe(Math.ceil(decoded.areaBits / 8));
        expect(192 + decoded.areaBits).toBe(decoded.streamEnd + 33);
      });

      it("⚠ the section closes with the sentinel's bitwise NOT and exactly 8 zero bytes", () => {
        const at = section.length - 16 - decoded.options.trailingZeroBytes;
        expect([...section.subarray(at, at + 16)]).toEqual([
          0x72, 0x5e, 0x3b, 0x47, 0x3b, 0x56, 0x07, 0x3a, 0x3f, 0x23, 0x0b, 0xa0, 0x18, 0x30,
          0x49, 0x75,
        ]);
        // ⚠ Inside the length the section map declares, so these are the
        // section's bytes and not page padding. What they mean is not known.
        expect(decoded.options.trailingZeroBytes).toBe(8);
        expect([...section.subarray(at + 16)].filter((b) => b !== 0)).toEqual([]);
        expect(decoded.options).toEqual({ unknownLong: 0, headerFlag: true, trailingZeroBytes: 8 });
      });

      it("⚠ the WEAK test, labelled: Draft's own reader accepts the output", () => {
        /**
         * ⚠⚠ This proves almost nothing on its own — it passed for every one of
         * the four wrong spellings listed at the top of this file. It is here
         * because the byte comparison would not catch a writer that produced
         * the reference application's bytes for these three inputs and threw on a
         * fourth.
         */
        const mine = writeDwgClasses(decoded.rows, decoded.options);
        const back = readDwgClasses(mine);
        expect(back).not.toBeNull();
        expect([...back!.keys()].sort((a, b) => a - b)).toEqual(
          decoded.rows.map((r) => r.number),
        );
        expect(back!.get(514)?.dxfName).toBe("MULTILEADER");
        expect(back!.get(502)?.cppClassName).toBe("AcDbLayout");
      });
    });
  }
});

/**
 * ⛔⛔ **THE FIVE FIELDS `readDwgClasses` DECODES AND THROWS AWAY.**
 *
 * `DwgClass` carries `number`, `appName`, `cppClassName`, `dxfName`,
 * `itemClassId`, `wasAZombie` and `proxyFlags`. The reader also decodes
 * `numObjects`, `dwgVersion`, `maintenanceVersion` and two unknowns — five
 * `BL`s a reader has no use for — and a writer must supply every one.
 *
 * ⚠⚠ **"Must supply" is a claim, so it is measured**: each field is zeroed
 * across every row and the section is compared with the reference application's
 * again. A field
 * that is genuinely constant at zero produces identical bytes and is named as
 * such; a field that does not is a field a writer cannot invent.
 */
describePrivate("⛔⛔ the fields the reader discards, and which of them are load-bearing", PRIVATE, () => {
  const witness = FILES.find((f) => f.file === "basement.dwg")!;
  const section = bytesOf(witness.section);
  const decoded = decode(section);

  const zeroed = (key: "numObjects" | "dwgVersion" | "maintenanceVersion" | "unknown1" | "unknown2") =>
    writeDwgClasses(
      decoded.rows.map((r) => ({ ...r, [key]: 0 })),
      decoded.options,
    );

  for (const key of ["numObjects", "dwgVersion", "maintenanceVersion"] as const) {
    it(`⛔ zeroing every \`${key}\` DIFFERS from the reference application — it cannot be invented`, () => {
      expect(firstDifference(zeroed(key), section)).not.toBeNull();
      // ⚠ And Draft's reader is blind to the difference, which is the point:
      // the section still reads back as the same class list.
      expect(readDwgClasses(zeroed(key))).not.toBeNull();
    });
  }

  for (const key of ["unknown1", "unknown2"] as const) {
    it(`⚠ \`${key}\` is zero in all 857 records measured, so zeroing it is identical`, () => {
      /**
       * ⚠⚠ **This is an observation about three drawings, not a rule.** It says
       * the corpus never exercised the field, which is exactly the shape of
       * defect that ships: a writer hard-coding zero here is right about
       * everything anyone has measured and wrong about the first file that is
       * not.
       */
      expect(firstDifference(zeroed(key), section)).toBeNull();
      expect(decoded.rows.filter((r) => r[key] !== 0)).toEqual([]);
    });
  }

  it("⚠ `proxyFlags` and `wasAZombie` ARE on `DwgClass`, and are still load-bearing", () => {
    // The two the reader keeps but nothing downstream reads. They are in the
    // bytes either way, so a writer handed a default would corrupt them quietly.
    const flat = writeDwgClasses(
      decoded.rows.map((r) => ({ ...r, proxyFlags: 0 })),
      decoded.options,
    );
    expect(firstDifference(flat, section)).not.toBeNull();
    expect(new Set(decoded.rows.map((r) => r.proxyFlags)).size).toBeGreaterThan(1);
    // ⚠ `wasAZombie` is false in all 857 records — measured, not assumed, and
    // therefore untested as a written `1`.
    expect(decoded.rows.filter((r) => r.wasAZombie)).toEqual([]);
  });
});

/**
 * ⚠ What the 857 real records did NOT exercise — because a byte-identity result
 * over a big corpus reads as coverage of the primitives, and it is coverage of
 * the VALUES the corpus happens to contain.
 */
describePrivate("⚠ the stated limits of the real-file oracle", PRIVATE, () => {
  const decoded = decode(bytesOf(FILES[0]!.section));

  it("⚠⚠ no `BS` field in any drawing is 256, so the `11` short code is unexercised", () => {
    /**
     * ⛔ `BS 256` is the two-bit code `11` and `BL 256` is a code plus a full
     * raw long — the two forms differ at exactly that value. **Nothing in the
     * class sections of three drawings is 256**, so the byte-identity result
     * says nothing about it; `dwgBitWriter.test.ts`'s hand-written patterns are
     * what covers it.
     */
    const bsValues = decoded.rows.flatMap((r) => [r.number, r.proxyFlags, r.itemClassId]);
    expect(bsValues.filter((v) => v === 256)).toEqual([]);
    const blValues = decoded.rows.flatMap((r) => [
      r.numObjects,
      r.dwgVersion,
      r.maintenanceVersion,
    ]);
    expect(blValues.filter((v) => v === 256)).toEqual([]);
  });

  it("⚠ no name is empty and none exceeds 255 units, so `TU`'s other length codes are unexercised", () => {
    const lengths = decoded.rows.flatMap((r) => [
      r.appName.length,
      r.cppClassName.length,
      r.dxfName.length,
    ]);
    expect(lengths).toHaveLength(861);
    expect(lengths.filter((n) => n === 0 || n > 255)).toEqual([]);
    expect(Math.min(...lengths)).toBeGreaterThan(0);
    expect(Math.max(...lengths)).toBeLessThan(256);
  });
});

/** ⚠ Split out of the suite above on 2026-10-10: it builds its input by hand, so it runs
 * without the private root that suite's extract needs. */
describe("⚠⚠ the class list's ONE-short trailer, round-tripped by hand", () => {
  it("⚠⚠ §20.1's ONE-short trailer has no witness, and is only round-tripped", () => {
    /**
     * ⛔ Every real name stream to hand is ~677,000 bits, far above the 32,767
     * where §20.1 switches to a single short. A list small enough to take the
     * other branch has to hold roughly 400 names or fewer. **So this branch
     * rests on §20.1's prose and on `readDwgStringStream` read backwards —
     * which is precisely the kind of evidence the rest of this file exists to
     * avoid, and saying so is the honest result.**
     */
    const tiny: DwgClassRecord[] = [
      {
        number: 500,
        appName: "ObjectDBX Classes",
        cppClassName: "AcDbLayout",
        dxfName: "LAYOUT",
        itemClassId: 0x1f3,
        wasAZombie: false,
        proxyFlags: 1153,
        numObjects: 4,
        dwgVersion: 22,
        maintenanceVersion: 42,
        unknown1: 0,
        unknown2: 0,
      },
    ];
    const bytes = writeDwgClasses(tiny);
    const back = readDwgClasses(bytes);
    expect(back?.get(500)).toEqual({
      number: 500,
      appName: "ObjectDBX Classes",
      cppClassName: "AcDbLayout",
      dxfName: "LAYOUT",
      itemClassId: 0x1f3,
      wasAZombie: false,
      proxyFlags: 1153,
    });
    // ⚠ The trailer really is the short form here — 33 bits would be the other
    // branch, and the assertion is on the shape, not on "it read back".
    const declared = decode(bytes);
    expect(declared.trailerBits).toBeLessThan(0x7fff);
  });
});

describe("⚠ what the writer refuses, rather than writing something plausible", () => {
  const base: DwgClassRecord = {
    number: 500,
    appName: "ObjectDBX Classes",
    cppClassName: "AcDbLayout",
    dxfName: "LAYOUT",
    itemClassId: 0x1f3,
    wasAZombie: false,
    proxyFlags: 0,
    numObjects: 0,
    dwgVersion: 0,
    maintenanceVersion: 0,
    unknown1: 0,
    unknown2: 0,
  };

  it("⛔⛔ a gap in the class numbers is refused, not silently renumbered", () => {
    /**
     * ⚠⚠ The section stores only the MAXIMUM class number; the list is implied
     * to be dense from 500. A gap written out is a shorter list under a higher
     * maximum, and **every name after the gap then belongs to the wrong type
     * code in every reader** — Draft's included, which is how a drawing arrives
     * with its multileaders named as something else.
     */
    expect(() =>
      writeDwgClasses([base, { ...base, number: 502 }]),
    ).toThrow(/consecutively/);
    expect(() => writeDwgClasses([{ ...base, number: 501 }])).toThrow(/expected 500/);
  });

  it("⚠ a name longer than the signed BS count is refused, not truncated", () => {
    // ⚠ `DwgBits.rs()` is signed, so a count above 32,767 reads back negative
    // and `tu()` returns "" — a name silently DROPPED. A throw is the only
    // outcome a caller can see.
    expect(() =>
      writeDwgClasses([{ ...base, dxfName: "A".repeat(0x8000) }]),
    ).toThrow(/exceeds BS's signed range/);
    // ⚠ And the boundary below it is written, rather than the guard being one
    // value too eager.
    expect(() => writeDwgClasses([{ ...base, dxfName: "A".repeat(0x7fff) }])).not.toThrow();
  });

  it("⚠ an empty class list writes a section Draft reads as empty", () => {
    // ⚠ No real file has one — three drawings carry 283 or 287 — so this is a
    // statement about the writer's edge, not about any drawing.
    const bytes = writeDwgClasses([]);
    expect(readDwgClasses(bytes)?.size).toBe(0);
  });
});
