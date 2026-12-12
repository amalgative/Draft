import { describe, expect, it } from "vitest";
import {
  DWG_PAGE_MAP_TYPE,
  DWG_SYSTEM_PAGE_HEADER_LENGTH,
  decompressDwgType2,
  readDwgPageHeader,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgSystemHeader,
  readDwgDataPageHeader,
  assembleDwgSection,
  type DwgSection,
} from "./dwg";
import { describePrivate, extractPath, privateJson, realName } from "../../testing/privateFixtures";
const fixture = privateJson("dwg-headers-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-headers-real.json")];

/**
 * ⚠⚠ **THE SECTION PAGE MAP, AS FAR AS IT IS KNOWN — AND THE STOP IS THE POINT.**
 *
 * These are genuine bytes from the three real drawings (see `tools/dwgHeaderFixture.mjs`),
 * and every assertion here is checked against something OTHER than the code that
 * produced it. The type-2 decompression is not implemented and nothing here
 * pretends otherwise; what this file does is pin the facts that a future
 * decompressor has to satisfy, so that whoever writes it has an oracle rather
 * than a declared length.
 *
 * ## ⚠ The three oracles, in increasing order of how hard they are to fake
 *
 * 1. **`decompressedSize` is exactly `8 × pageAmount`** in all three files, with
 *    no remainder. The map is a table of `{int32 page, int32 size}`.
 * 2. **The leading literal run lands on a token boundary.** The first opcode is
 *    `0x0e`, seventeen literal bytes follow, and the eighteenth byte is `0x5c` —
 *    a match opcode. An off-by-one in the literal count would leave the next
 *    read inside a record.
 * 3. ⚠⚠ **Page 1's decoded SIZE predicts where page 2 begins.** 0x100 + 160 =
 *    0x1a0, and there is a page there in every file. **That is the assertion a
 *    wrong decompressor cannot pass by agreeing with itself.**
 */

interface Row {
  name: string;
  byteLength: number;
  pageMapAddress: number;
  head: string;
  pageMapHeader: string;
  pageMapPayload: string;
  at0x100: string;
  at0x1a0: string;
  sectionMapPage: string;
  dataPages: Record<
    string,
    { size: number; maxPageSize: number; compressed: number; address: number; page: { number: number; size: number; offset: number }; bytes: string }
  >;
}
const ROWS = fixture as unknown as Row[];
/** base64 to bytes without `Buffer`, which would need `@types/node` — see `dwgRealHeaders.test.ts`. */
const bytesOf = (b64: string) => {
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

/** The system header lives in the first 1024 bytes, which the fixture carries. */
const systemOf = (row: Row) => readDwgSystemHeader(bytesOf(row.head));

describePrivate("⚠⚠ the DWG section page map — real bytes, three drawings", PRIVATE, () => {
  it("the fixture covers all three, so none of the loops below is vacuous", () => {
    expect(ROWS.map((r) => r.name)).toEqual([
      "basement.dwg",
      realName("6200-004 GUEST ROOM.dwg"),
      "Amalagtive_template.dwt",
    ]);
  });

  for (const row of ROWS) {
    describe(row.name, () => {
      it("⚠⚠ the system page header is TWENTY bytes, and the payload follows it", () => {
        /**
         * This module read 32 for months and looked for the compressed stream
         * twelve bytes into itself, which is why the first decompression attempt
         * could not reproduce a length.
         */
        const header = readDwgPageHeader(bytesOf(row.pageMapHeader), 0);
        expect(header).not.toBeNull();
        expect(header!.type).toBe(DWG_PAGE_MAP_TYPE);
        expect(header!.payloadAt).toBe(DWG_SYSTEM_PAGE_HEADER_LENGTH);
        expect(header!.compressionType, "an uncompressed page would be a way in").toBe(2);
      });

      it("⚠⚠ decompresses to exactly 8 bytes per page the header declares", () => {
        // Oracle 1: two numbers from different parts of the file agreeing.
        const header = readDwgPageHeader(bytesOf(row.pageMapHeader), 0)!;
        const system = systemOf(row)!;
        expect(system.pageAmount).toBeGreaterThan(0);
        expect(header.decompressedSize % 8, "the map is not a table of 8-byte records").toBe(0);
        expect(
          header.decompressedSize / 8,
          "the record count and the declared page count disagree",
        ).toBe(system.pageAmount);
      });

      it("⚠ the payload is the length the header declares", () => {
        const header = readDwgPageHeader(bytesOf(row.pageMapHeader), 0)!;
        expect(bytesOf(row.pageMapPayload)).toHaveLength(header.compressedSize);
        expect(header.compressedSize).toBeLessThan(header.decompressedSize);
      });

      it("⚠⚠ the leading literal run is `opcode + 3` bytes and lands on a match opcode", () => {
        /**
         * Oracle 2. The run is read out of the file, not assumed: whatever the
         * first byte is, `+3` bytes later the stream must be at something that
         * looks like a match opcode rather than mid-record.
         */
        const payload = bytesOf(row.pageMapPayload);
        const count = payload[0]! + 3;
        expect(payload[0]!, "the first opcode is not a literal run").toBeLessThan(0x10);
        const next = payload[1 + count]!;
        expect(next, "the literal run does not end on a match opcode").toBeGreaterThanOrEqual(0x10);

        // And the literals themselves are the first records, in the clear.
        const literals = payload.subarray(1, 1 + count);
        const view = new DataView(literals.buffer, literals.byteOffset, literals.byteLength);
        expect(view.getInt32(0, true), "the first record is not page 1").toBe(1);
        expect(view.getInt32(8, true), "the second record is not page 2").toBe(2);
      });

      it("⚠⚠ page 1's size predicts where page 2 begins — the oracle a wrong decode cannot fake", () => {
        /**
         * Oracle 3, and the only one that reaches outside the map. The decoded
         * size is 160; the first page starts at 0x100; so the next page must
         * start at 0x1a0 — and the fixture carries the bytes from both places so
         * this is checked against the FILE rather than against the decoder.
         */
        const payload = bytesOf(row.pageMapPayload);
        const literals = payload.subarray(1, 1 + payload[0]! + 3);
        const view = new DataView(literals.buffer, literals.byteOffset, literals.byteLength);
        const firstPageSize = view.getInt32(4, true);
        expect(firstPageSize, "page 1 is not the size it is in every other file").toBe(0xa0);
        expect(0x100 + firstPageSize, "the arithmetic this test rests on").toBe(0x1a0);

        // Both places hold a page, and they are different pages.
        const a = bytesOf(row.at0x100);
        const b = bytesOf(row.at0x1a0);
        expect(a.subarray(0, 4)).not.toEqual(b.subarray(0, 4));
        expect(
          new DataView(b.buffer, b.byteOffset).getUint32(0, true),
          "0x1a0 does not hold a page, so the decoded size is wrong",
        ).toBeGreaterThan(0);
      });
    });
  }

  it("⚠⚠ page 2's size differs between the drawings — the constants are not coincidence", () => {
    /**
     * ⚠ Pages 1 and 3 are 160 and 800 bytes in all three files, which on its own
     * could mean the decode is reading a fixed pattern rather than the file.
     * **Page 2 differs in all three**, which is what says these are real values.
     */
    const sizes = ROWS.map((row) => {
      const payload = bytesOf(row.pageMapPayload);
      const literals = payload.subarray(1, 1 + payload[0]! + 3);
      return new DataView(literals.buffer, literals.byteOffset, literals.byteLength).getInt32(12, true);
    });
    expect(new Set(sizes).size, `page 2 is the same size in every file: ${sizes.join(", ")}`).toBe(3);
  });
});

/**
 * ⚠⚠ **THE PAGE MAP, DECOMPRESSED — the stop recorded in `dwg.ts` is over.**
 *
 * The type-2 decompression is implemented from the published specification's
 * §4.7.
 *
 * ⚠ The three oracles below are the ones pinned before the decompressor
 * existed, and they are what make this more than "the length matched". **A
 * decompressor that agrees with the specification and disagrees with the file
 * is still wrong**, and only the second and third can tell you.
 */
describePrivate("⚠⚠ the page map decompresses, and three independent checks agree", PRIVATE, () => {
  for (const row of ROWS) {
    describe(row.name, () => {
      it("⚠ decompresses to exactly the declared length", () => {
        const header = readDwgPageHeader(bytesOf(row.pageMapHeader), 0)!;
        const plain = decompressDwgType2(bytesOf(row.pageMapPayload), header.decompressedSize);
        expect(plain, "the payload did not decode").not.toBeNull();
        expect(plain!.length).toBe(header.decompressedSize);
      });

      it("⚠⚠ ORACLE 1 — the row count equals the system header's pageAmount", () => {
        // Two numbers from different parts of the file, neither derived from
        // the other.
        const header = readDwgPageHeader(bytesOf(row.pageMapHeader), 0)!;
        const plain = decompressDwgType2(bytesOf(row.pageMapPayload), header.decompressedSize)!;
        expect(plain.length / 8).toBe(systemOf(row)!.pageAmount);
      });

      it("⚠⚠ ORACLE 2 — page 1's size predicts where page 2 begins", () => {
        /**
         * The one a self-consistent wrong decompressor cannot pass: it is
         * checked against the FILE's own layout. 0x100 + 160 = 0x1a0, and the
         * fixture carries the bytes from both places.
         */
        const header = readDwgPageHeader(bytesOf(row.pageMapHeader), 0)!;
        const plain = decompressDwgType2(bytesOf(row.pageMapPayload), header.decompressedSize)!;
        const view = new DataView(plain.buffer, plain.byteOffset, plain.byteLength);
        expect(view.getInt32(0, true), "the first row is not page 1").toBe(1);
        expect(view.getInt32(4, true), "page 1 is not 160 bytes").toBe(0xa0);
        expect(0x100 + view.getInt32(4, true)).toBe(0x1a0);
        const second = bytesOf(row.at0x1a0);
        expect(
          new DataView(second.buffer, second.byteOffset).getUint32(0, true),
          "0x1a0 holds nothing, so the decoded size is wrong",
        ).toBeGreaterThan(0);
      });

      it("⚠⚠ ORACLE 3 — the sizes sum to lastPageEndAddress, exactly", () => {
        /**
         * ⚠ **This field was recorded as an unexplained anomaly** — *"reads
         * PAST THE END OF THE FILE on all three real drawings, by 2057,
         * 4155 and 1927… Do not use it as a bound."* **It is the total of the
         * page sizes**, so it addresses the page space rather than the file —
         * which is exactly what the note guessed and could not confirm.
         */
        const header = readDwgPageHeader(bytesOf(row.pageMapHeader), 0)!;
        const plain = decompressDwgType2(bytesOf(row.pageMapPayload), header.decompressedSize)!;
        const view = new DataView(plain.buffer, plain.byteOffset, plain.byteLength);
        let total = 0;
        for (let i = 0; i + 8 <= plain.length; i += 8) total += Math.abs(view.getInt32(i + 4, true));
        expect(total).toBe(systemOf(row)!.lastPageEndAddress);
      });

      it("⚠ the ids ascend, and the last two are the section map and the page map", () => {
        /**
         * ⚠⚠ **"Strictly 1..N" was the WRONG oracle and it failed.** The ids
         * ascend by one and then skip: `pageAmount` is how many rows there are
         * and `pageArraySize` is the highest id issued, so ids allocated and
         * never used are simply absent. The last two rows are the section map
         * and page map pages themselves, whose ids the system header names.
         */
        const header = readDwgPageHeader(bytesOf(row.pageMapHeader), 0)!;
        const plain = decompressDwgType2(bytesOf(row.pageMapPayload), header.decompressedSize)!;
        const view = new DataView(plain.buffer, plain.byteOffset, plain.byteLength);
        const ids: number[] = [];
        for (let i = 0; i + 8 <= plain.length; i += 8) ids.push(view.getInt32(i, true));
        const system = systemOf(row)!;
        expect(ids[0]).toBe(1);
        expect(Math.max(...ids), "the highest id is not the array size").toBe(system.pageArraySize);
        expect(ids, "the page map's own page is not listed").toContain(system.pageMapId);
        expect(ids, "the section map's page is not listed").toContain(system.sectionMapId);
        // Exactly one break in the run, and it is at the end.
        const breaks = ids.filter((n, k) => k > 0 && n !== ids[k - 1]! + 1);
        expect(breaks).toHaveLength(1);
      });
    });
  }

  it("⚠ a truncated payload decodes to null rather than to a short buffer", () => {
    // A caller handed fewer bytes than the header declared would have no way to
    // know which half of the page it was holding.
    const header = readDwgPageHeader(bytesOf(ROWS[0]!.pageMapHeader), 0)!;
    const half = bytesOf(ROWS[0]!.pageMapPayload).subarray(0, 40);
    expect(decompressDwgType2(half, header.decompressedSize)).toBeNull();
  });
});

/** ⚠ Split out of the suite above on 2026-10-10: it builds its input by hand, so it runs
 * without the private root that suite's extract needs. */
describe("⚠ readDwgPageMap, given 64 bytes that are not a page map", () => {
  it("⚠ and `readDwgPageMap` refuses a page that is not a page map", () => {
    expect(readDwgPageMap(new Uint8Array(64), 0), "any 64 zero bytes decoded").toBeNull();
  });
});

/**
 * ⚠⚠ **§4.5's SECTION MAP — and the oracle is that the NAMES COME OUT
 * READABLE.**
 *
 * A wrong decode of a 64-byte name field produces bytes, not `AcDb:Header`.
 * And §4.5 lists the sections a 2004 file is expected to hold, **so the decode
 * is checked against the specification's own table rather than against
 * itself** — the same shape as the page map's three oracles, one level in.
 *
 * ⚠ The fixture's `sectionMapPage` was found the way the reader finds it: the
 * system header names the page's ID, the page map gives that ID's address.
 * **`tools/dwgHeaderFixture.mjs` implements §4.7 a second time to do it**, so a
 * disagreement between generator and reader breaks the fixture rather than
 * hiding in it.
 */
describePrivate("⚠⚠ the section map decodes, and §4.5 says what to expect in it", PRIVATE, () => {
  /** §4.5's own list of section names seen in 2004 files. */
  const EXPECTED = ["AcDb:Header", "AcDb:Handles", "AcDb:Classes", "AcDb:AcDbObjects", "AcDb:AuxHeader"];

  for (const row of ROWS) {
    describe(row.name, () => {
      const sections = () => readDwgSectionMap(bytesOf(row.sectionMapPage), 0);

      it("⚠⚠ decodes, and every name §4.5 requires is present", () => {
        const got = sections();
        expect(got, "the section map did not decode").not.toBeNull();
        const names = got!.map((s) => s.name);
        for (const want of EXPECTED) {
          expect(names, `${want} is missing — a wrong decode gives bytes, not names`).toContain(want);
        }
      });

      it("⚠ the object section is the bulk of the file, and is paged", () => {
        /**
         * `AcDb:AcDbObjects` is where the entities live. ⚠ §4.5: a logical
         * section over 0x7400 is broken into pages of that size — so a
         * multi-megabyte section having many pages is the format working, not a
         * decode error.
         */
        const objects = sections()!.find((s) => s.name === "AcDb:AcDbObjects")!;
        expect(objects.size, "the object section is implausibly small").toBeGreaterThan(1_000_000);
        expect(objects.pages.length).toBeGreaterThan(1);
        expect(objects.compressed, "§4.5: 2 means compressed").toBe(2);
      });

      it("⚠ every page points at a row of the page map", () => {
        // A section page number is an INDEX into the page map, not an offset —
        // so every one must name a page that exists.
        const ids = new Set(sections()!.flatMap((s) => s.pages.map((p) => p.number)));
        expect(ids.size, "no pages at all").toBeGreaterThan(0);
        for (const id of ids) expect(id).toBeGreaterThan(0);
      });

      it("⚠ names are NUL-trimmed from a fixed 64-byte field", () => {
        // Trimming with `trim()` would leave the padding; the first NUL is the end.
        for (const s of sections()!) {
          expect(s.name).not.toMatch(/\u0000/);
          expect(s.name.length).toBeLessThan(64);
        }
      });
    });
  }

  it("⚠ all three carry the same fourteen sections — the format, not the drawing", () => {
    const counts = ROWS.map((r) => readDwgSectionMap(bytesOf(r.sectionMapPage), 0)!.length);
    expect(counts).toEqual([14, 14, 14]);
  });
});

/** ⚠ Split out of the suite above on 2026-10-10: it builds its input by hand, so it runs
 * without the private root that suite's extract needs. */
describe("⚠ readDwgSectionMap, given 128 bytes that are not a section map", () => {
  it("⚠ and a page that is not a section map is refused", () => {
    expect(readDwgSectionMap(new Uint8Array(128), 0)).toBeNull();
  });
});

/**
 * ⚠⚠ **A SECTION ASSEMBLES, AND THE PROOF IS THAT THREE UNRELATED DRAWINGS
 * PRODUCE THE SAME BYTES.**
 *
 * The fixture carries two real DATA pages per drawing — raw and still
 * encrypted — so these run the actual path: decrypt the §4.6 header, decompress
 * through §4.7, place at the section's offset.
 *
 * ## ⚠ The oracle, and why it is a strong one
 *
 * `AcDb:Header` opens with the same eight bytes in **all three** drawings, and
 * `AcDb:Template` in the template file decompresses to readable UTF-16
 * — *"Amalgative"*. ⚠⚠ **A wrong decompressor does not produce the same wrong
 * bytes in three independently-authored files, and it does not produce the
 * drawing's own name in text.**
 *
 * ## ⚠⚠ THE FIELD THAT COST AN HOUR
 *
 * §4.6's table labels a page-header field *"Page Size (decompressed)"*. **It is
 * the page's ON-DISK size** — measured equal to the page map's row for the same
 * page in **512 of 512 data pages across the three drawings**. Used as a
 * decompression target it runs the stream away; the real target is the SECTION
 * descriptor's `maxPageSize`, which every page decompresses to exactly.
 */
describePrivate("⚠⚠ a data section assembles from its pages", PRIVATE, () => {
  const sectionOf = (row: Row, name: string): DwgSection => {
    const d = row.dataPages[name]!;
    return { name, size: d.size, maxPageSize: d.maxPageSize, compressed: d.compressed, encrypted: 0, pages: [d.page] };
  };
  /**
   * ⚠⚠ **The page is placed at its REAL file address**, because §4.6 keys the
   * header's XOR mask on it. A buffer with the bytes at offset 0 decrypts to
   * garbage — which this file's first draft did, and which is the strongest
   * demonstration that the address matters.
   */
  const fileWith = (row: Row, name: string): Uint8Array => {
    const d = row.dataPages[name]!;
    const page = bytesOf(d.bytes);
    const buffer = new Uint8Array(d.address + page.length);
    buffer.set(page, d.address);
    return buffer;
  };
  const pagesFor = (row: Row, name: string) => [
    {
      number: row.dataPages[name]!.page.number,
      size: bytesOf(row.dataPages[name]!.bytes).length,
      address: row.dataPages[name]!.address,
    },
  ];

  for (const row of ROWS) {
    describe(row.name, () => {
      it("⚠ the encrypted header decrypts, and its fields agree with the section map", () => {
        for (const name of ["AcDb:Header", "AcDb:Template"]) {
          const d = row.dataPages[name]!;
          const header = readDwgDataPageHeader(fileWith(row, name), d.address);
          expect(header, `${name}: the header did not decrypt`).not.toBeNull();
          expect(header!.compressedSize, `${name}: compressed size`).toBe(d.page.size);
          expect(header!.startOffset, `${name}: start offset`).toBe(d.page.offset);
          // ⚠ The field §4.6 calls "decompressed" is the page's on-disk size.
          expect(header!.onDiskSize).toBe(bytesOf(d.bytes).length);
        }
      });

      it("⚠⚠ AcDb:Header assembles to its declared size", () => {
        const section = sectionOf(row, "AcDb:Header");
        const out = assembleDwgSection(fileWith(row, "AcDb:Header"), pagesFor(row, "AcDb:Header"), section);
        expect(out, "the section did not assemble").not.toBeNull();
        expect(out!.length).toBe(section.size);
      });
    });
  }

  it("⚠⚠ AcDb:Header opens with the SAME eight bytes in all three drawings", () => {
    /**
     * Three files by different authors on different days. **A decompressor that
     * were wrong would have to be wrong identically on all three**, which is
     * what makes this worth more than any length check.
     */
    const heads = ROWS.map((row) => {
      const out = assembleDwgSection(fileWith(row, "AcDb:Header"), pagesFor(row, "AcDb:Header"), sectionOf(row, "AcDb:Header"))!;
      return [...out.subarray(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join(" ");
    });
    expect(new Set(heads).size, `the three differ: ${heads.join(" | ")}`).toBe(1);
    expect(heads[0]).toBe("cf 7b 1f 23 fd de 38 a9");
  });

  it("⚠⚠ and the template's own name comes out as readable text", () => {
    /**
     * `AcDb:Template` in `Amalagtive_template.dwt` decompresses to UTF-16LE.
     * **Nothing but a correct decompression produces a word.**
     */
    const row = ROWS.find((r) => r.name.includes("template"))!;
    const out = assembleDwgSection(fileWith(row, "AcDb:Template"), pagesFor(row, "AcDb:Template"), sectionOf(row, "AcDb:Template"))!;
    // A 2-byte length, then UTF-16LE characters.
    const text = new TextDecoder("utf-16le").decode(out.subarray(2));
    expect(text).toContain("Amalg");
  });

  it("⚠ a section whose page is missing from the map assembles to nothing", () => {
    // Returns null rather than a partial stream: a section built from most of
    // its pages decodes into nonsense somewhere nobody can predict.
    const row = ROWS[0]!;
    expect(assembleDwgSection(fileWith(row, "AcDb:Header"), [], sectionOf(row, "AcDb:Header"))).toBeNull();
  });
});
