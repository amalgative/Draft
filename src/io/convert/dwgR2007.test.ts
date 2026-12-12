import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { describePrivate, itPrivate, privatePath } from "../../testing/privateFixtures";
import {
  DWG_R2007_HEADER_AT,
  DWG_R2007_PAGES_AT,
  DWG_RS_DATA,
  DWG_RS_SYSTEM,
  decodeDwgRs,
  decompressDwgR21,
  dwgR21LiteralOrder,
  dwgRsCorrect,
  dwgRsSyndromes,
  readDwgR2007Container,
  readDwgR2007FileHeader,
  readDwgR2007PageMap,
  readDwgR2007SectionMap,
} from "./dwgR2007";
import {
  assembleDwgSection,
  readDwgClasses,
  readDwgObjectMap,
  readDwgObjectPreamble,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgSystemHeader,
} from "./dwg";

/**
 * ⛔⛔ THE R2007 CONTAINER, AGAINST THE REAL 2007 DRAWING AND ITS 2018 TWIN.
 *
 * `library-sketch-AC1021.dwg` and `library-sketch-solids-AC1032.dwg`
 * are the SAME model saved by the reference application in two formats
 * (`fixtures/dwg/PROVENANCE.md`). **The 2018 file is read by a different
 * container reader**
 * (`dwg.ts`, proved on 21 drawings), so where the two agree — class numbers
 * and names, the object census — the agreement is about the drawing, not this
 * module agreeing with itself.
 *
 * ⚠ The RS parity is the other independent oracle: the reference application
 * computed it, and a
 * de-interleave off by one byte, a wrong primitive polynomial, or a wrong
 * codeword order all leave it non-zero.
 *
 * ⛔⛔ **THE 2007 SAVE IS IN THE PRIVATE ROOT, NOT THE REPOSITORY (2026-10-18).**
 * It carries the saving computer account's name and cannot be patched to a fully
 * valid file (`fixtures/dwg/PROVENANCE.md`), so the owner ruled it moved to
 * `library/library-sketch-AC1021.dwg` under the private root (`privateRoot.ts`).
 * Where the root is present every test here runs as before.
 *
 * ⚠⚠ **Without the root, the public suite has NO R2007 file at all.** This was the
 * only AC1021 drawing the repository held, and no other public fixture reaches
 * this container, so a public clone runs only the hand-built R21 decompressor
 * streams below. What then goes unwitnessed, stated rather than faked:
 *
 * - the R2007 file header: its RS(255,239) de-interleave and R21 decompression;
 * - the page map and section map system pages (§5.2/§5.3), with their correction
 *   factors and the section-name length rule;
 * - every Reed-Solomon check, correction and `decodeDwgRs` layout here — all are
 *   run on the real file's codewords, none on a codeword built by hand;
 * - the data pages' assembly, encoding 4 (RS-interleaved, R21-compressed) and
 *   encoding 1 (plain);
 * - AC1021's class section (two `RL`s), object map and object census, and every
 *   comparison against the 2018 twin.
 */

const R2007 = privatePath("library/library-sketch-AC1021.dwg");
const R2018 = "fixtures/dwg/library-sketch-solids-AC1032.dwg";
let read2007: Uint8Array | undefined;
/** ⚠ The 2007 save's bytes. Call it only inside a `describePrivate` / `itPrivate` naming `R2007`. */
const r2007 = (): Uint8Array => (read2007 ??= new Uint8Array(readFileSync(R2007)));
const twin = new Uint8Array(readFileSync(R2018));

describePrivate("Reed-Solomon — §5.13", [R2007], () => {
  const bytes = r2007();
  /** Block `b` of `blocks` interleaved blocks starting at `at`. */
  const interleaved = (at: number, blocks: number, b: number) => {
    const block = new Uint8Array(255);
    for (let j = 0; j < 255; j++) block[j] = bytes[at + j * blocks + b]!;
    return block;
  };

  it("⚠⚠ every block the reference application wrote checks — header, both system pages, every encoding-4 data page", () => {
    const header = readDwgR2007FileHeader(bytes)!;
    const pages = readDwgR2007PageMap(bytes, header)!;
    const sections = readDwgR2007SectionMap(bytes, header, pages)!;
    const byId = new Map(pages.map((p) => [p.id, p]));
    let system = 0;
    let data = 0;
    let dirty = 0;
    const check = (block: Uint8Array, code: typeof DWG_RS_DATA) => {
      if (dwgRsSyndromes(block, code).some((s) => s !== 0)) dirty++;
    };
    for (let b = 0; b < 3; b++, system++) check(interleaved(DWG_R2007_HEADER_AT, 3, b), DWG_RS_SYSTEM);
    const sys = (at: number, size: number, factor: number) => {
      const blocks = Math.ceil((((size + 7) & ~7) * factor) / 239);
      for (let b = 0; b < blocks; b++, system++) check(interleaved(at, blocks, b), DWG_RS_SYSTEM);
    };
    sys(DWG_R2007_PAGES_AT + header.pagesMapOffset, header.pagesMapSizeCompressed, header.pagesMapCorrectionFactor);
    sys(byId.get(header.sectionsMapId)!.address, header.sectionsMapSizeCompressed, header.sectionsMapCorrectionFactor);
    for (const s of sections.filter((x) => x.encoding === 4)) {
      for (const row of s.pages) {
        const at = byId.get(row.id)!.address;
        const blocks = Math.ceil(((row.compressedSize + 7) & ~7) / 251);
        for (let b = 0; b < blocks; b++, data++) check(interleaved(at, blocks, b), DWG_RS_DATA);
      }
    }
    // 3 header blocks; the page map's 776 bytes ×6 over 239 = 20; the section map's 58.
    // ⚠ The data count is measured — 126 encoding-4 pages — and pinned so a
    // change in the walk shows rather than passing on fewer blocks.
    expect({ system, data, dirty }).toEqual({ system: 3 + 20 + 58, data: 5651, dirty: 0 });
  });

  it("⚠ one flipped byte makes the syndromes non-zero — the check is watching", () => {
    const block = interleaved(DWG_R2007_HEADER_AT, 3, 0);
    block[100] ^= 0x01;
    expect(dwgRsSyndromes(block, DWG_RS_SYSTEM).some((s) => s !== 0)).toBe(true);
  });

  it("⚠⚠ corrects up to 8 damaged bytes in a system block, in data AND in parity", () => {
    const clean = interleaved(DWG_R2007_HEADER_AT, 3, 1);
    for (const count of [1, 2, 5, 8]) {
      const block = clean.slice();
      // Spread across the data bytes and into the parity (≥ 239).
      for (let e = 0; e < count; e++) block[(e * 31 + 7) % 255] ^= 0x5a + e;
      expect(dwgRsCorrect(block, DWG_RS_SYSTEM), `${count} errors`).toBe(count);
      expect(Array.from(block)).toEqual(Array.from(clean));
    }
  });

  it("⚠ corrects up to 2 in a data block, and refuses what it cannot", () => {
    const header = readDwgR2007FileHeader(bytes)!;
    const pages = readDwgR2007PageMap(bytes, header)!;
    const objects = readDwgR2007SectionMap(bytes, header, pages)!.find((s) => s.name === "AcDb:AcDbObjects")!;
    const row = objects.pages[0]!;
    const at = pages.find((p) => p.id === row.id)!.address;
    const blocks = Math.ceil(((row.compressedSize + 7) & ~7) / 251);
    const clean = interleaved(at, blocks, 3);
    const two = clean.slice();
    two[0] ^= 0xff;
    two[253] ^= 0x10; // a parity byte
    expect(dwgRsCorrect(two, DWG_RS_DATA)).toBe(2);
    expect(Array.from(two)).toEqual(Array.from(clean));
    const three = clean.slice();
    three[10] ^= 1;
    three[20] ^= 2;
    three[30] ^= 4;
    /**
     * ⚠⚠ Three errors exceed t = 2, and RS does NOT promise to notice: the
     * radius-2 spheres around the codewords cover about half of all words
     * (C(255,2)·255² / 256⁴ ≈ 0.49), so half of all 3-error patterns land in
     * one and are "corrected" to the WRONG codeword. This one does. What is
     * promised — and asserted — is that it is not passed off as the original.
     */
    const outcome = dwgRsCorrect(three, DWG_RS_DATA);
    expect(outcome === -1 || Array.from(three).join() !== Array.from(clean).join()).toBe(true);
  });

  it("⚠ decodeDwgRs counts what it corrected, and non-interleaved puts the parity after ALL the data", () => {
    const k = DWG_RS_SYSTEM.k;
    const a = interleaved(DWG_R2007_HEADER_AT, 3, 0);
    const b = interleaved(DWG_R2007_HEADER_AT, 3, 1);
    // §5.13.1's layout, built by hand from two real codewords.
    const flat = new Uint8Array(510);
    flat.set(a.subarray(0, k), 0);
    flat.set(b.subarray(0, k), k);
    flat.set(a.subarray(k), 2 * k);
    flat.set(b.subarray(k), 2 * k + 16);
    flat[5] ^= 0x33;
    const r = decodeDwgRs(flat, 2, DWG_RS_SYSTEM, false)!;
    expect(r.corrected).toBe(1);
    expect(r.uncorrectable).toBe(0);
    expect(Array.from(r.data.subarray(0, k))).toEqual(Array.from(a.subarray(0, k)));
    expect(Array.from(r.data.subarray(k))).toEqual(Array.from(b.subarray(0, k)));
  });
});

describe("the R21 decompressor — §5.10", () => {
  it("⚠⚠ the literal shuffle is §5.10.1's table, expanded", () => {
    expect(dwgR21LiteralOrder(1)).toEqual([0]);
    expect(dwgR21LiteralOrder(2)).toEqual([1, 0]);
    expect(dwgR21LiteralOrder(3)).toEqual([2, 1, 0]);
    expect(dwgR21LiteralOrder(4)).toEqual([0, 1, 2, 3]);
    expect(dwgR21LiteralOrder(5)).toEqual([4, 0, 1, 2, 3]);
    expect(dwgR21LiteralOrder(6)).toEqual([5, 1, 2, 3, 4, 0]);
    expect(dwgR21LiteralOrder(7)).toEqual([6, 5, 1, 2, 3, 4, 0]);
    expect(dwgR21LiteralOrder(8)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(dwgR21LiteralOrder(16)).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 0, 1, 2, 3, 4, 5, 6, 7]);
    const lo = [0, 1, 2, 3, 4, 5, 6, 7];
    expect(dwgR21LiteralOrder(32)).toEqual([...lo.map((x) => x + 24), ...lo.map((x) => x + 16), ...lo.map((x) => x + 8), ...lo]);
    for (let n = 1; n <= 32; n++) {
      expect([...dwgR21LiteralOrder(n)].sort((x, y) => x - y), `n=${n} is a permutation`).toEqual([...Array(n).keys()]);
    }
  });

  it("⚠ the file header's first eleven compressed bytes, decoded by hand", () => {
    // 20 00 00 02: a zero-length case-2 reference; literal of 2 follows at 4.
    // 00 70 → 70 00. 60 03: 6 bytes from 1 back (overlapping). 19 35 40 → 40 35 19.
    const src = Uint8Array.from([0x20, 0, 0, 0x02, 0x00, 0x70, 0x60, 0x03, 0x19, 0x35, 0x40]);
    expect(Array.from(decompressDwgR21(src, 11)!)).toEqual([0x70, 0, 0, 0, 0, 0, 0, 0, 0x40, 0x35, 0x19]);
    expect(decompressDwgR21(src, 12), "one byte short of the declared size").toBeNull();
    expect(decompressDwgR21(src.subarray(0, 9), 11), "truncated mid-literal").toBeNull();
  });

  it("⚠ a plain literal run: opcode + 8 bytes, and 0x0F's extension", () => {
    const eight = Uint8Array.from([0x00, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(Array.from(decompressDwgR21(eight, 8)!)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    // 0x0F: 0x17 plus the next byte (2) = 25 literal bytes.
    const src = new Uint8Array(2 + 25);
    src[0] = 0x0f;
    src[1] = 2;
    for (let k = 0; k < 25; k++) src[2 + k] = k;
    const order = dwgR21LiteralOrder(25);
    expect(Array.from(decompressDwgR21(src, 25)!)).toEqual(order);
  });

  /**
   * ⚠⚠ **Three rules the real file cannot see, found by mutation.** Removing
   * the long case-2 `off++`, the `0xffff` literal extension, or the
   * byte-by-byte overlap all left every whole-file test green: the real drawing
   * has no literal run of 65,813 bytes, and its long references and overlaps
   * run through zeros, where an offset one out copies the same zero. Each gets
   * a stream built by hand from §5.10's pseudocode, whose output a wrong rule
   * changes.
   */
  const eight = [1, 2, 3, 4, 5, 6, 7, 8];
  it("⚠ an overlapping reference repeats its period — byte by byte, not memmove", () => {
    // Literal of 8 (order identity), then default-case 0x61 0x00: 6 bytes from 2 back.
    const src = Uint8Array.from([0x00, ...eight, 0x61, 0x00]);
    expect(Array.from(decompressDwgR21(src, 14)!)).toEqual([...eight, 7, 8, 7, 8, 7, 8]);
  });

  it("⚠ case 2, short form: a two-byte offset and the next opcode's high bits added to the length", () => {
    // 0x23: length 3, offset 02 00 = 2; next byte 0x08 adds 8 → 11.
    const src = Uint8Array.from([0x00, ...eight, 0x23, 0x02, 0x00, 0x08]);
    expect(Array.from(decompressDwgR21(src, 19)!)).toEqual([...eight, 7, 8, 7, 8, 7, 8, 7, 8, 7, 8, 7]);
  });

  it("⚠⚠ case 2, long form: the offset is one MORE than stored, and the length at least 0x100", () => {
    // 0x28: long; offset 01 00 → 1, +1 = 2; length (0 << 3) + 0, then 0x00 → +0x100.
    const src = Uint8Array.from([0x00, ...eight, 0x28, 0x01, 0x00, 0x00, 0x00]);
    const out = decompressDwgR21(src, 8 + 256)!;
    expect(out).not.toBeNull();
    expect(Array.from(out.subarray(8, 14))).toEqual([7, 8, 7, 8, 7, 8]);
    expect(out[263]).toBe(8);
  });

  it("⚠ a literal run long enough for the 0xFFFF extension, shuffled in 32-byte chunks", () => {
    // 0x0F → 0x17; + 0xFF → read shorts; + 0xFFFF → read again; + 5. Total 65,818.
    const n = 0x17 + 0xff + 0xffff + 5;
    const head = [0x0f, 0xff, 0xff, 0xff, 0x05, 0x00];
    const src = new Uint8Array(head.length + n);
    src.set(head, 0);
    for (let k = 0; k < n; k++) src[head.length + k] = (k * 7) & 0xff;
    const out = decompressDwgR21(src, n)!;
    expect(out).not.toBeNull();
    const o32 = dwgR21LiteralOrder(32);
    const tail = n % 32;
    const oTail = dwgR21LiteralOrder(tail);
    const expected = new Uint8Array(n);
    for (let c = 0; c + 32 <= n; c += 32) for (let k = 0; k < 32; k++) expected[c + k] = src[head.length + c + o32[k]!]!;
    for (let k = 0; k < tail; k++) expected[n - tail + k] = src[head.length + n - tail + oTail[k]!]!;
    let first = -1;
    for (let k = 0; k < n && first < 0; k++) if (out[k] !== expected[k]) first = k;
    expect(first, "first differing byte").toBe(-1);
  });

  itPrivate("⚠⚠ the file header: 0x110 bytes that satisfy §5.2's own 'normally' column", [R2007], () => {
    const bytes = r2007();
    const h = readDwgR2007FileHeader(bytes)!;
    expect(h.headerSize).toBe(0x70);
    expect(h.fileSize).toBe(bytes.length);
    expect(h.streamVersion).toBe(0x60100);
    expect(h.rsCorrected).toBe(0);
  });
});

describePrivate("⛔⛔ the container, and the 2018 twin that says it is right", [R2007], () => {
  const bytes = r2007();
  const c = readDwgR2007Container(bytes)!;

  it("the page map: pagesAmount rows, and the sizes tile the file to the trailing header copy", () => {
    expect(c.pages.length).toBe(c.header.pagesAmount);
    const total = c.pages.reduce((a, p) => a + Math.abs(p.size), 0);
    // §5.2.1.8: the file header is written at 0x80 AND at the end.
    expect(DWG_R2007_PAGES_AT + total + 0x400).toBe(bytes.length);
  });

  it("⚠ the section map names §5.2's sections, and each assembles to its declared size", () => {
    expect(c.sections.length).toBe(c.header.sectionsAmount);
    expect(c.sections.map((s) => s.name).sort()).toEqual(
      [
        "",
        "AcDb:AcDbObjects",
        "AcDb:AppInfo",
        "AcDb:AppInfoHistory",
        "AcDb:AuxHeader",
        "AcDb:Classes",
        "AcDb:FileDepList",
        "AcDb:Handles",
        "AcDb:Header",
        "AcDb:ObjFreeSpace",
        "AcDb:Preview",
        "AcDb:RevHistory",
        "AcDb:SummaryInfo",
        "AcDb:Template",
      ].sort(),
    );
    for (const s of c.sections.filter((x) => x.name)) {
      expect(c.section(s.name)?.length, s.name).toBe(s.dataSize);
    }
  });

  it("⚠ the sections open with their sentinels — Header, Classes, Preview — and AppInfo with UTF-16", () => {
    const starts = (name: string, sentinel: number[]) =>
      expect(Array.from(c.section(name)!.subarray(0, sentinel.length)), name).toEqual(sentinel);
    starts("AcDb:Header", [0xcf, 0x7b, 0x1f, 0x23, 0xfd, 0xde, 0x38, 0xa9, 0x5f, 0x7c, 0x68, 0xb8, 0x4e, 0x6d, 0x33, 0x5f]);
    starts("AcDb:Classes", [0x8d, 0xa1, 0xc4, 0xb8, 0xc4, 0xa9, 0xf8, 0xc5, 0xc0, 0xdc, 0xf4, 0x5f, 0xe7, 0xcf, 0xb6, 0x8a]);
    starts("AcDb:Preview", [0x1f, 0x25, 0x6d, 0x07, 0xd4, 0x36, 0x28, 0x28, 0x9d, 0x57, 0xca, 0x3f, 0x9d, 0x44, 0x10, 0x2b]);
    const app = c.section("AcDb:AppInfo")!;
    const text = String.fromCharCode(...Array.from({ length: 11 }, (_, k) => app[6 + k * 2]!));
    expect(text).toBe("AppInfoData");
  });

  // ── the twin ──
  const sys = readDwgSystemHeader(twin)!;
  const tPages = readDwgPageMap(twin, sys.pageMapAddress)!;
  const tSections = readDwgSectionMap(twin, tPages.find((p) => p.number === sys.sectionMapId)!.address)!;
  const tSection = (name: string) => assembleDwgSection(twin, tPages, tSections.find((s) => s.name === name)!)!;

  it("⚠⚠ the class list: 29 classes, and every one has the 2018 file's number AND name", () => {
    const mine = readDwgClasses(c.section("AcDb:Classes")!, "AC1021")!;
    const theirs = readDwgClasses(tSection("AcDb:Classes"))!;
    expect(mine.size).toBe(29);
    for (const [number, cls] of mine) expect(theirs.get(number)?.dxfName, `class ${number}`).toBe(cls.dxfName);
    // The 2018 save adds three classes after them — its own, not the model's.
    expect(theirs.size).toBe(32);
  });

  it("⚠⚠ the object map: 5,571 objects, 5,529 of them the same handle in the 2018 save", () => {
    const map = readDwgObjectMap(c.section("AcDb:Handles")!)!;
    const tMap = readDwgObjectMap(tSection("AcDb:Handles"))!;
    expect(map.length).toBe(5571);
    expect(tMap.length).toBe(5550);
    const theirs = new Set(tMap.map((r) => r.handle));
    expect(map.filter((r) => theirs.has(r.handle)).length).toBe(5529);
  });

  it("⚠⚠ the ENTITY census matches the 2018 save type for type; only dictionaries and records differ", () => {
    const census = (map: { offset: number }[], objects: Uint8Array, r2010: boolean) => {
      const out = new Map<number, number>();
      for (const row of map) {
        const p = readDwgObjectPreamble(objects, row.offset, r2010);
        if (p) out.set(p.type, (out.get(p.type) ?? 0) + 1);
      }
      return out;
    };
    const mine = census(readDwgObjectMap(c.section("AcDb:Handles")!)!, c.section("AcDb:AcDbObjects")!, false);
    const theirs = census(readDwgObjectMap(tSection("AcDb:Handles"))!, tSection("AcDb:AcDbObjects"), true);
    // §20.3's fixed entity codes: ARC, CIRCLE, LINE, INSERT, 3DSOLID, LWPOLYLINE (77), TEXT, MTEXT…
    for (const type of [1, 7, 17, 18, 19, 35, 38, 44, 77]) {
      expect(mine.get(type) ?? 0, `type ${type}`).toBe(theirs.get(type) ?? 0);
    }
    expect(mine.get(38)).toBe(731);
    expect(mine.get(19)).toBe(1372);
    // The differences, pinned so they stay explained: DICTIONARY and XRECORD.
    const differ = [...new Set([...mine.keys(), ...theirs.keys()])]
      .filter((t) => (mine.get(t) ?? 0) !== (theirs.get(t) ?? 0))
      .sort((a, b) => a - b);
    expect(differ).toEqual([42, 67, 79, 503, 506, 509, 529, 530, 531]);
  });
});
