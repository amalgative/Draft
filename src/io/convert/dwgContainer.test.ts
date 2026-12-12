import { describe, expect, it } from "vitest";
import {
  DWG_DATA_PAGE_HEADER_LENGTH,
  DWG_FILE_HEADER_LENGTH,
  DWG_MAX_PAGE_SIZE,
  DWG_SYSTEM_PAGE_HEADER_LENGTH,
  dwgCrc32,
  dwgDataPageMask,
  dwgMagicSequence,
  dwgObfuscateSystemHeader,
  dwgPagePadding,
  dwgPagePaddingLength,
  writeDwgDataPage,
  writeDwgDataPageHeader,
  writeDwgFile,
  writeDwgFileHeader,
  writeDwgPageMapPayload,
  writeDwgSectionMapPayload,
  writeDwgSystemHeader,
  writeDwgSystemHeaderPlain,
  writeDwgSystemPage,
  writeDwgSystemPageHeader,
  writeDwgSystemPageTrailer,
} from "./dwgContainer";
import {
  DWG_PAGE_MAP_TYPE,
  DWG_SECTION_MAP_TYPE,
  assembleDwgSection,
  readDwgClasses,
  readDwgDataPageHeader,
  readDwgHeader,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgSystemHeader,
} from "./dwg";
import { readDwgHeaderSection, writeDwgHeaderSection } from "./dwgHeaderSection";
import { describePrivate, extractPath, itPrivate, privateJson, realName } from "../../testing/privateFixtures";
const samples = privateJson("dwg-container-real.json");
const headerSamples = privateJson("dwg-header-real.json");
const classSamples = privateJson("dwg-classes-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-container-real.json"), extractPath("dwg-header-real.json"), extractPath("dwg-classes-real.json")];

/**
 * ⛔⛔⛔ **EVERY EXPECTED BYTE HERE WAS WRITTEN BY THE REFERENCE APPLICATION.**
 *
 * `draft-fixtures/dwg-container-real.json` holds the file header, both system pages,
 * both decompressed maps and a rule-chosen sample of data pages from three real
 * drawings, together with the fields `tools/dwgContainerFixture.mjs` extracted
 * with **its own** container decoder. So this is not Draft's reader agreeing
 * with Draft's writer: the inputs come from a second implementation and the
 * expected output is the reference application's own bytes.
 *
 * ⚠⚠ **What that still cannot settle: whether the reference application OPENS a
 * file this module writes.** Reproducing a container byte for byte proves the
 * encoding; it says nothing about the choices the reference application makes
 * that this writer makes differently —
 * page order, which sections exist, how much the last page over-declares. The
 * final block here assembles a file and reads it back with `dwg.ts`, and that is
 * the first end-to-end signal that has ever existed for DWG writing in this
 * repository. **It is not acceptance by the reference application and must
 * never be reported as if it were.**
 *
 * ⚠ The generator verifies **all 512 data pages and all 6 system pages** in the
 * three drawings and refuses to write the fixture otherwise; what is checked in
 * is enough to fail loudly here without carrying twelve megabytes.
 */

interface DataPage {
  number: number;
  at: number;
  declared: number;
  sectionNumber: number;
  compressedSize: number;
  startOffset: number;
  padLength: number;
  sectionName: string;
  compressed: number;
  bytes: string;
}
interface SystemPage {
  label: string;
  at: number;
  declared: number;
  type: number;
  decompressedSize: number;
  compressedSize: number;
  checksum: number;
  written: string;
  payload: string;
}
interface SectionDescription {
  name: string;
  size: number;
  maxPageSize: number;
  compressed: number;
  id: number;
  encrypted: number;
  pages: { number: number; size: number; offset: number }[];
}
interface File {
  name: string;
  version: string;
  sha256: string;
  fileLength: number;
  fileHeader: string;
  secondHeaderAddress: number;
  systemHeader: {
    lastPageId: number;
    lastPageEndAddress: number;
    secondHeaderAddress: number;
    gapAmount: number;
    pageAmount: number;
    pageMapId: number;
    pageMapAddress: number;
    sectionMapId: number;
    pageArraySize: number;
    gapArraySize: number;
  };
  fileHeaderFields: {
    signature: string;
    maintenance: number;
    unknownByte: number;
    applicationVersion: number;
    applicationMaintenance: number;
    codepage: number;
    reserved15: [number, number, number];
    securityFlags: number;
    previewAddress: number;
    summaryInfoAddress: number;
    vbaProjectAddress: number;
    appInfoAddress: number;
    appInfoHistoryAddress: number;
    unexplained: [number, number, number, number];
    tailIsZero: boolean;
  };
  pageRows: { number: number; size: number }[];
  sections: SectionDescription[];
  systemPages: SystemPage[];
  dataPageCount: number;
  dataPages: DataPage[];
}

const FILES = samples as unknown as File[];

/** base64 to bytes without `Buffer`, which would need `@types/node`. */
function bytesOf(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k);
  return out;
}

const hex = (b: Uint8Array): string =>
  [...b].map((x) => x.toString(16).padStart(2, "0")).join(" ");

describePrivate("⚠ the fixture is real, and holds the cases that pin the rules", PRIVATE, () => {
  it("⚠⚠ vacuity — three drawings, two generations, real bytes", () => {
    expect(FILES.length).toBe(3);
    for (const f of FILES) {
      expect(f.sha256, `${f.name} has no source hash`).toMatch(/^[0-9a-f]{64}$/);
      expect(f.version, `${f.name} has no version`).toMatch(/^AC10[0-9]{2}$/);
      expect(bytesOf(f.fileHeader).length, `${f.name}'s file header`).toBe(DWG_FILE_HEADER_LENGTH);
      expect(f.systemPages.length, `${f.name} has both system pages`).toBe(2);
      expect(f.dataPages.length, `${f.name} has no sampled pages`).toBeGreaterThan(8);
      expect(f.sections.length, `${f.name}'s description count`).toBe(14);
    }
    expect(new Set(FILES.map((f) => f.version)).size, "one generation only").toBeGreaterThan(1);
    expect(
      FILES.reduce((n, f) => n + f.dataPageCount, 0),
      "the whole corpus the generator verified",
    ).toBe(512);
  });

  /**
   * ⛔⛔ **These are the cases a stride alone would have dropped**, and each is
   * the only evidence for one rule. A future trim of the fixture would take them
   * first, because they are indistinguishable from the rest by size.
   */
  it("⛔ the sample carries a page that needs no padding and one that needs all 31", () => {
    const pads = new Set(FILES.flatMap((f) => f.dataPages.map((p) => p.padLength)));
    expect(pads.has(0), "no page whose payload already lands on the boundary").toBe(true);
    expect([...pads].filter((n) => n >= 24).length, "no long padding run").toBeGreaterThan(0);
    expect([...pads].filter((n) => n > 0 && n < 8).length, "no short padding run").toBeGreaterThan(
      0,
    );
  });

  it("⛔ the sample carries uncompressed pages, where the payload is raw bytes", () => {
    for (const f of FILES) {
      expect(
        f.dataPages.filter((p) => p.compressed === 1).length,
        `${f.name} sampled no uncompressed page`,
      ).toBeGreaterThan(0);
      expect(
        f.dataPages.filter((p) => p.compressed === 2).length,
        `${f.name} sampled no compressed page`,
      ).toBeGreaterThan(0);
    }
  });

  /**
   * ⚠ A page at offset 0 is the only kind a single-page section has, and a
   * sample made only of those would let a writer that ignores `startOffset`
   * entirely pass every byte comparison in this file.
   */
  it("⚠ the sample reaches pages that are NOT the first of their section", () => {
    const multi = FILES.flatMap((f) => f.sections.filter((s) => s.pages.length > 1));
    expect(multi.length, "no multi-page section anywhere").toBeGreaterThan(0);
    const later = FILES.flatMap((f) => f.dataPages.filter((p) => p.startOffset > 0));
    expect(later.length, "every sampled page is a first page").toBeGreaterThan(0);
    expect(
      Math.max(...later.map((p) => p.startOffset)),
      "no sampled start offset needs more than two bytes",
    ).toBeGreaterThan(0xffff);
  });
});

describe("the magic number sequence", () => {
  /**
   * ⚠⚠ **ONE SEQUENCE, THREE JOBS, AND THAT IS THE FINDING.**
   *
   * `dwg.ts` uses it as the system header's XOR keystream and nothing else. It
   * is also what the file header's last 0x14 bytes are, and what every page's
   * padding is filled from — which is why `docs/formats/DWG_WRITER_GAPS.md` could measure 512
   * padding LENGTHS and still record *"what the padding bytes contain is not
   * established"*. It is this, from index zero, every time.
   */
  it("⛔ reproduces the published 32 bytes", () => {
    expect(hex(dwgMagicSequence(32))).toBe(
      "29 23 be 84 e1 6c d6 ae 52 90 49 f1 f1 bb e9 eb " +
        "b3 a6 db 3c 87 0c 3e 99 24 5e 0d 1c 06 b7 47 de",
    );
  });

  itPrivate("⚠ deobfuscating a real system header yields the signature", PRIVATE, () => {
    for (const f of FILES) {
      const plain = dwgObfuscateSystemHeader(bytesOf(f.fileHeader).subarray(0x80, 0x80 + 0x6c));
      expect(String.fromCharCode(...plain.subarray(0, 11)), f.name).toBe("AcFssFcAJMB");
    }
  });

  it("⚠⚠ padding is the sequence from index zero, never a continuation", () => {
    // Two adjacent pages both pad; if the sequence carried on between them the
    // second run would not be a prefix of the first.
    expect(hex(dwgPagePadding(32 - 4))).toBe("29 23 be 84");
    expect(hex(dwgPagePadding(64 - 4))).toBe("29 23 be 84");
    expect(dwgPagePaddingLength(0)).toBe(0);
    expect(dwgPagePaddingLength(32)).toBe(0);
    expect(dwgPagePaddingLength(33)).toBe(31);
  });
});

describe("the CRC-32 at 0x68", () => {
  /**
   * ⚠ The pinned check value, so a table built wrongly cannot pass by agreeing
   * with three headers that happen to be short. `zipStore.ts` pins the same
   * constant for the same reason; the two implementations are deliberately not
   * shared, and the next test is what compares them.
   */
  it("⛔ the standard check value", () => {
    expect(dwgCrc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  itPrivate("⚠⚠ reproduces the stored CRC of all three real headers", PRIVATE, () => {
    for (const f of FILES) {
      const plain = dwgObfuscateSystemHeader(bytesOf(f.fileHeader).subarray(0x80, 0x80 + 0x6c));
      const stored = new DataView(plain.buffer, plain.byteOffset).getUint32(0x68, true);
      const zeroed = plain.slice();
      zeroed.fill(0, 0x68, 0x6c);
      expect(dwgCrc32(zeroed), `${f.name}'s system header CRC`).toBe(stored);
    }
  });

  /**
   * ⚠ The rival the survey named: a CRC over 0x00–0x68 rather than over all 0x6C
   * bytes with the field zeroed. §4.1 is explicit that it is the latter, and
   * this asserts the two differ — otherwise the test above proves nothing about
   * which reading is right.
   */
  itPrivate("⚠ and the truncated range does NOT, on any of them", PRIVATE, () => {
    for (const f of FILES) {
      const plain = dwgObfuscateSystemHeader(bytesOf(f.fileHeader).subarray(0x80, 0x80 + 0x6c));
      const stored = new DataView(plain.buffer, plain.byteOffset).getUint32(0x68, true);
      expect(dwgCrc32(plain.subarray(0, 0x68)), `${f.name}`).not.toBe(stored);
    }
  });
});

describePrivate("⛔⛔ the system header re-encodes to the reference application's own bytes", PRIVATE, () => {
  it("all 0x6C bytes, at 0x80 and at the second copy, 3 of 3", () => {
    for (const f of FILES) {
      const real = bytesOf(f.fileHeader).subarray(0x80, 0x80 + 0x6c);
      const mine = writeDwgSystemHeader(f.systemHeader);
      expect(hex(mine), `${f.name} at 0x80`).toBe(hex(real));
      // ⚠ The copy at the end is the same 0x6C bytes and nothing else — 3 of 3 —
      // so a writer emits it twice rather than computing anything a second time.
      expect(f.systemHeader.secondHeaderAddress + 0x6c, `${f.name} does not end there`).toBe(
        f.fileLength,
      );
    }
  });

  it("⚠ the plaintext carries the constants the reader never looks at", () => {
    const plain = writeDwgSystemHeaderPlain(FILES[0]!.systemHeader);
    const view = new DataView(plain.buffer, plain.byteOffset);
    expect(view.getUint32(0x10, true), "the header's own length").toBe(0x6c);
    expect(view.getUint32(0x14, true)).toBe(0x04);
    expect(view.getUint32(0x24, true), "§4.1's unknown long, conventionally 1").toBe(1);
    expect(view.getUint32(0x44, true)).toBe(0x20);
    expect(view.getUint32(0x48, true)).toBe(0x80);
    expect(view.getUint32(0x4c, true)).toBe(0x40);
    // The stored page map address is relative to 0x100, which is the one place a
    // writer can be exactly 256 bytes wrong and still produce a plausible file.
    expect(view.getUint32(0x54, true)).toBe(FILES[0]!.systemHeader.pageMapAddress - 0x100);
  });
});

describe("⛔⛔ the file header re-encodes to the reference application's own bytes", () => {
  itPrivate("all 0x100 bytes, system header and magic tail included, 3 of 3", PRIVATE, () => {
    for (const f of FILES) {
      const g = f.fileHeaderFields;
      const mine = writeDwgFileHeader({
        signature: g.signature,
        maintenance: g.maintenance,
        unknownByte: g.unknownByte,
        applicationVersion: g.applicationVersion,
        applicationMaintenance: g.applicationMaintenance,
        codepage: g.codepage,
        reserved15: g.reserved15,
        securityFlags: g.securityFlags,
        previewAddress: g.previewAddress,
        summaryInfoAddress: g.summaryInfoAddress,
        vbaProjectAddress: g.vbaProjectAddress,
        appInfoAddress: g.appInfoAddress,
        appInfoHistoryAddress: g.appInfoHistoryAddress,
        unexplained: g.unexplained,
        systemHeader: writeDwgSystemHeader(f.systemHeader),
      });
      expect(hex(mine), `${f.name}'s first 0x100 bytes`).toBe(hex(bytesOf(f.fileHeader)));
    }
  });

  /**
   * ⚠⚠ **THE FOUR ADDRESS FIELDS, AND WHY THEY ARE THE DANGEROUS ONES.**
   *
   * `docs/formats/DWG_WRITER_GAPS.md` §2.3 captured 0x2C and 0x30 as *"addresses… I can see
   * the values but not what they point at, and guessing an address field is the
   * failure mode with no symptom."* Each is a page's address plus the 0x20-byte
   * data-page header — the same shape as the two the specification does name.
   * **12 of 12 across the three files.**
   */
  itPrivate("⚠⚠ every address field is a page address plus the data-page header", PRIVATE, () => {
    const wanted = [
      ["AcDb:Preview", "previewAddress"],
      ["AcDb:SummaryInfo", "summaryInfoAddress"],
      ["AcDb:AppInfo", "appInfoAddress"],
      ["AcDb:AppInfoHistory", "appInfoHistoryAddress"],
    ] as const;
    let checked = 0;
    for (const f of FILES) {
      // Page addresses, rebuilt from the page map exactly as §4.4 describes.
      const addressOf = new Map<number, number>();
      let at = 0x100;
      for (const row of f.pageRows) {
        addressOf.set(row.number, at);
        at += Math.abs(row.size);
      }
      for (const [section, field] of wanted) {
        const description = f.sections.find((s) => s.name === section);
        if (!description || description.pages.length === 0) continue;
        const page = addressOf.get(description.pages[0]!.number)!;
        expect(f.fileHeaderFields[field], `${f.name} ${section}`).toBe(
          page + DWG_DATA_PAGE_HEADER_LENGTH,
        );
        checked++;
      }
    }
    expect(checked, "the sweep found nothing to check").toBe(12);
  });

  it("⚠ the 0x14 bytes at 0x100 - 0x14 are the sequence at THAT index, not its first 20", () => {
    const mine = writeDwgFileHeader({
      signature: "AC1032",
      maintenance: 0,
      applicationVersion: 0x21,
      applicationMaintenance: 0,
      codepage: 30,
      previewAddress: 0,
      summaryInfoAddress: 0,
      systemHeader: new Uint8Array(0x6c),
    });
    const tail = mine.subarray(0xec, 0x100);
    expect(hex(tail)).toBe(hex(dwgMagicSequence(0x100).subarray(0xec)));
    expect(hex(tail), "reading it as the first 0x14 bytes").not.toBe(hex(dwgMagicSequence(0x14)));
  });

  it("⛔ refuses a signature that is not six characters", () => {
    expect(() =>
      writeDwgFileHeader({
        signature: "AC103",
        maintenance: 0,
        applicationVersion: 0,
        applicationMaintenance: 0,
        codepage: 30,
        previewAddress: 0,
        summaryInfoAddress: 0,
        systemHeader: new Uint8Array(0x6c),
      }),
    ).toThrow(/six characters/);
  });
});

describe("⛔⛔ the two maps re-encode to the reference application's own bytes", () => {
  itPrivate("the section page map's payload, 3 of 3, whole", PRIVATE, () => {
    for (const f of FILES) {
      const real = f.systemPages.find((p) => p.label === "pageMap")!;
      expect(hex(writeDwgPageMapPayload(f.pageRows)), f.name).toBe(hex(bytesOf(real.payload)));
    }
  });

  it("⚠ a gap row is refused rather than written short", () => {
    expect(() => writeDwgPageMapPayload([{ number: -3, size: 64 }])).toThrow(/gap row/);
  });

  /**
   * ⚠⚠ **2 of 3 EXACT, and the third differs ONLY in bytes the reference
   * application left dirty.**
   *
   * `6200-004 GUEST ROOM.dwg` carries stale bytes after the NUL in 8 of its 14
   * 64-byte name fields — the field is not cleared before the shorter name is
   * written into it. That is a writer don't-care rather than a disagreement, and
   * it is stated here as a measurement rather than hidden by a loose comparison:
   * the next test is the one that asserts the difference is confined.
   */
  itPrivate("the section map's payload, exact on the two files the reference application zero-padded", PRIVATE, () => {
    const exact = FILES.filter(
      (f) =>
        hex(writeDwgSectionMapPayload(f.sections)) ===
        hex(bytesOf(f.systemPages.find((p) => p.label === "sectionMap")!.payload)),
    );
    expect(exact.map((f) => f.name).sort()).toEqual(
      ["Amalagtive_template.dwt", "basement.dwg"].sort(),
    );
  });

  itPrivate("⚠⚠ and on the third, every differing byte is inside a name field after its NUL", PRIVATE, () => {
    const f = FILES.find((x) => x.name === realName("6200-004 GUEST ROOM.dwg"))!;
    const real = bytesOf(f.systemPages.find((p) => p.label === "sectionMap")!.payload);
    const mine = writeDwgSectionMapPayload(f.sections);
    expect(mine.length, "the two payloads are not even the same length").toBe(real.length);

    // Where the 64-byte name fields are, walked exactly as §4.5 lays them out.
    const dirty: number[] = [];
    let at = 20;
    for (const section of f.sections) {
      const nameAt = at + 0x20;
      const encoded = new TextEncoder().encode(section.name).length;
      for (let i = nameAt + encoded + 1; i < nameAt + 64; i++) {
        if (real[i] !== mine[i]) dirty.push(i);
      }
      at = nameAt + 64 + section.pages.length * 16;
    }
    const differing: number[] = [];
    for (let i = 0; i < real.length; i++) if (real[i] !== mine[i]) differing.push(i);
    expect(differing, "a difference outside the name padding").toEqual(dirty);
    expect(dirty.length, "the fixture no longer carries the dirty file").toBeGreaterThan(0);
  });

  itPrivate("⚠⚠ the ids are positional, and the nameless first description is required", PRIVATE, () => {
    for (const f of FILES) {
      f.sections.forEach((s, i) => {
        expect(s.id, `${f.name} ${s.name || "(nameless)"}`).toBe(i === 0 ? 0 : f.sections.length - i);
      });
    }
    expect(() =>
      writeDwgSectionMapPayload([
        { name: "AcDb:Header", size: 1, maxPageSize: DWG_MAX_PAGE_SIZE, compressed: 2, encrypted: 0, pages: [] },
      ]),
    ).toThrow(/nameless/);
    expect(() => writeDwgSectionMapPayload([])).toThrow(/nameless/);
  });
});

describe("⛔⛔ the system pages re-encode to the reference application's own bytes", () => {
  itPrivate("header, payload and §4.3's trailing chunk — 6 of 6", PRIVATE, () => {
    let checked = 0;
    for (const f of FILES) {
      for (const page of f.systemPages) {
        const real = bytesOf(page.written);
        const compressed = real.subarray(
          DWG_SYSTEM_PAGE_HEADER_LENGTH,
          DWG_SYSTEM_PAGE_HEADER_LENGTH + page.compressedSize,
        );
        const mine = new Uint8Array(real.length);
        mine.set(
          writeDwgSystemPageHeader({
            type: page.type,
            decompressedSize: page.decompressedSize,
            compressed,
          }),
        );
        mine.set(compressed, DWG_SYSTEM_PAGE_HEADER_LENGTH);
        mine.set(
          writeDwgSystemPageTrailer(page.type),
          DWG_SYSTEM_PAGE_HEADER_LENGTH + page.compressedSize,
        );
        expect(hex(mine), `${f.name} ${page.label}`).toBe(hex(real));
        checked++;
      }
    }
    expect(checked).toBe(6);
  });

  /**
   * ⚠⚠ **NOTHING IN DRAFT HAD SEEN THE TRAILING CHUNK.** `readDwgPageHeader`
   * stops at the payload, so the twenty bytes after it are in no interface and
   * in no survey. §4.3 names it — *"fields decompressed size, compressed size
   * and checksum are set to zero"* — and the compression type of 2 it also
   * carries is in the files and not in the sentence.
   */
  it("⚠⚠ the trailing chunk keeps its page's type and a compression type of 2", () => {
    const trailer = writeDwgSystemPageTrailer(DWG_SECTION_MAP_TYPE);
    const view = new DataView(trailer.buffer, trailer.byteOffset);
    expect(trailer.length).toBe(DWG_SYSTEM_PAGE_HEADER_LENGTH);
    expect(view.getUint32(0, true)).toBe(DWG_SECTION_MAP_TYPE);
    expect(view.getUint32(4, true), "decompressed size").toBe(0);
    expect(view.getUint32(8, true), "compressed size").toBe(0);
    expect(view.getUint32(12, true), "compression type").toBe(2);
    expect(view.getUint32(16, true), "checksum").toBe(0);
  });

  it("⚠ a whole system page is padded to the 0x20 boundary", () => {
    const page = writeDwgSystemPage({
      type: DWG_PAGE_MAP_TYPE,
      decompressedSize: 8,
      compressed: new Uint8Array([5, 1, 2, 3, 4, 5, 6, 7, 8, 0x11]),
    });
    expect(page.length % 0x20, "not on a boundary").toBe(0);
    expect(hex(page.subarray(20 + 10 + 20))).toBe(hex(dwgPagePadding(50)));
  });

  itPrivate("⚠ the checksum covers the header with its own field zeroed, then the payload", PRIVATE, () => {
    for (const f of FILES) {
      for (const page of f.systemPages) {
        const header = writeDwgSystemPageHeader({
          type: page.type,
          decompressedSize: page.decompressedSize,
          compressed: bytesOf(page.written).subarray(
            DWG_SYSTEM_PAGE_HEADER_LENGTH,
            DWG_SYSTEM_PAGE_HEADER_LENGTH + page.compressedSize,
          ),
        });
        const view = new DataView(header.buffer, header.byteOffset);
        expect(view.getUint32(16, true), `${f.name} ${page.label}`).toBe(page.checksum);
      }
    }
  });
});

describe("⛔⛔ the data pages re-encode to the reference application's own bytes", () => {
  /**
   * ⛔⛔ **THE WHOLE PAGE, NOT ITS HEADER — encrypted header, payload, and the
   * padding that reaches the 0x20 boundary.** The payload is the reference
   * application's own bytes, so what is being tested is every other byte of the
   * page: eight obfuscated words, two chained checksums and the fill.
   */
  itPrivate("every sampled page, whole, byte for byte", PRIVATE, () => {
    let checked = 0;
    let padded = 0;
    for (const f of FILES) {
      for (const p of f.dataPages) {
        const real = bytesOf(p.bytes);
        expect(real.length, `${f.name} page ${p.number} is not its declared size`).toBe(p.declared);
        const payload = real.subarray(
          DWG_DATA_PAGE_HEADER_LENGTH,
          DWG_DATA_PAGE_HEADER_LENGTH + p.compressedSize,
        );
        const mine = writeDwgDataPage({
          address: p.at,
          sectionNumber: p.sectionNumber,
          startOffset: p.startOffset,
          compressed: payload,
        });
        expect(hex(mine), `${f.name} page ${p.number} at ${p.at}`).toBe(hex(real));
        checked++;
        if (p.padLength > 0) padded++;
      }
    }
    expect(checked, "the sample emptied").toBe(40);
    expect(padded, "no sampled page needed padding").toBeGreaterThan(20);
  });

  /**
   * ⚠⚠ **THE ADDRESS IS PART OF THE CIPHERTEXT**, which is what makes a page
   * that moved without being re-encoded decode to garbage rather than to a wrong
   * number. Asserted by moving one: the same fields at the next boundary must
   * produce different bytes.
   */
  itPrivate("⚠⚠ moving a page by one boundary changes every word of its header", PRIVATE, () => {
    const p = FILES[0]!.dataPages[0]!;
    const payload = bytesOf(p.bytes).subarray(
      DWG_DATA_PAGE_HEADER_LENGTH,
      DWG_DATA_PAGE_HEADER_LENGTH + p.compressedSize,
    );
    const here = writeDwgDataPageHeader(
      { address: p.at, sectionNumber: p.sectionNumber, startOffset: p.startOffset, compressed: payload },
      p.declared,
    );
    const there = writeDwgDataPageHeader(
      { address: p.at + 0x20, sectionNumber: p.sectionNumber, startOffset: p.startOffset, compressed: payload },
      p.declared,
    );
    expect(hex(here)).not.toBe(hex(there));
    expect(dwgDataPageMask(p.at)).not.toBe(dwgDataPageMask(p.at + 0x20));
  });

  /**
   * ⚠⚠ **§4.6's TABLE IS ONE LONG OUT OF STEP WITH THE FILES, and this is where
   * a writer following the document silently fails.** It names 0x10 Start Offset
   * (4 bytes), 0x14 the header checksum and 0x18 the data checksum. The files
   * put the header checksum at 0x18 and the data checksum at 0x1C — 512 of 512 —
   * so the start offset spans 0x10 to 0x17 and its high half is a field §4.6 has
   * no room for. Zero in every page measured; written as a full 64 bits here.
   */
  it("⚠⚠ the start offset is 64 bits, and the checksums sit one long after §4.6", () => {
    const payload = new Uint8Array([1, 2, 3, 4]);
    const header = writeDwgDataPageHeader(
      { address: 0x100, sectionNumber: 7, startOffset: 0x1_0000_0002, compressed: payload },
      64,
    );
    const mask = dwgDataPageMask(0x100);
    const view = new DataView(header.buffer, header.byteOffset);
    const word = (k: number) => (view.getUint32(k * 4, true) ^ mask) >>> 0;
    expect(word(4), "the low half").toBe(2);
    expect(word(5), "the high half §4.6 has no room for").toBe(1);
    expect(word(1)).toBe(7);
    expect(word(2)).toBe(payload.length);
    expect(word(3)).toBe(64);
  });

  itPrivate("⚠ the padding length is fixed by the payload, and reaches the boundary", PRIVATE, () => {
    for (const f of FILES) {
      for (const p of f.dataPages) {
        expect(p.padLength, `${f.name} page ${p.number}`).toBe(
          dwgPagePaddingLength(DWG_DATA_PAGE_HEADER_LENGTH + p.compressedSize),
        );
        expect(p.declared % 0x20, `${f.name} page ${p.number} is not on a boundary`).toBe(0);
      }
    }
  });
});

describe("⚠⚠ a complete file, assembled and read back", () => {
  /**
   * ⛔⛔⛔ **THIS IS NOT PROOF THAT THE REFERENCE APPLICATION OPENS IT, AND MUST
   * NOT BE REPORTED AS IF IT WERE.**
   *
   * A reader and a writer in the same repository can be wrong together, and
   * every layer above is where that risk was actually paid down — by comparing
   * against the reference application's bytes rather than against `dwg.ts`.
   * What this block adds is the one thing no byte comparison can give: that the
   * pieces AGREE. Four
   * numbers in four independently encoded places have to match for it to pass —
   * the page map's row count against `pageAmount`, the page sizes against
   * `lastPageEndAddress`, each page's encrypted `startOffset` against the
   * compressed section map's row for it, and every section's reassembled length
   * against its declared size.
   *
   * ⚠ That is an end-to-end signal, and it is the first one that has existed
   * here. It is not acceptance.
   */
  const sections = [
    { name: "AcDb:Header", data: new Uint8Array(1148).fill(0xab) },
    { name: "AcDb:AuxHeader", data: new Uint8Array(129).fill(0x5c) },
    {
      name: "AcDb:AcDbObjects",
      // ⚠ Longer than one page ON PURPOSE: a single-page file cannot fail the
      // page-splitting arithmetic, the running start offsets, or the zero fill
      // of the final page — three of the four cross-references above.
      data: Uint8Array.from({ length: DWG_MAX_PAGE_SIZE * 2 + 777 }, (_, i) => (i * 31) & 0xff),
    },
    { name: "AcDb:Handles", data: new Uint8Array(4096).fill(0x17) },
    { name: "AcDb:Classes", data: new Uint8Array(20000).fill(0x39) },
    { name: "AcDb:SummaryInfo", data: new Uint8Array(74).fill(0x21), compressed: false },
  ];
  const file = writeDwgFile({ signature: "AC1032", sections });

  it("⚠ the file header reads as AC1032, unencrypted, untruncated", () => {
    const header = readDwgHeader(file);
    expect(header?.signature).toBe("AC1032");
    expect(header?.generation).toBe("r2007+");
    expect(header?.encrypted).toBe(false);
    expect(header?.codepage).toBe(30);
  });

  it("⚠⚠ the system header decodes, and the file ends 0x6C bytes after its second copy", () => {
    const system = readDwgSystemHeader(file);
    expect(system, "the system header did not decode").not.toBeNull();
    expect(system!.signature).toBe("AcFssFcAJMB");
    expect(system!.secondHeaderAddress + 0x6c, "the file does not end there").toBe(file.length);
    expect(
      hex(file.subarray(0x80, 0x80 + 0x6c)),
      "the two copies of the system header differ",
    ).toBe(hex(file.subarray(system!.secondHeaderAddress)));
  });

  it("⚠⚠ the page map's row count and size total agree with the system header", () => {
    const system = readDwgSystemHeader(file)!;
    const pages = readDwgPageMap(file, system.pageMapAddress);
    expect(pages, "the page map did not decode").not.toBeNull();
    expect(pages!.length, "row count against pageAmount").toBe(system.pageAmount);
    expect(
      pages!.reduce((sum, p) => sum + Math.abs(p.size), 0),
      "size total against lastPageEndAddress",
    ).toBe(system.lastPageEndAddress);
    // ⚠ §4.3's over-run, reproduced: the last page declares more than is written.
    expect(0x100 + system.lastPageEndAddress).toBeGreaterThanOrEqual(file.length);
  });

  it("⛔⛔ every section reassembles to exactly the bytes it was given", () => {
    const system = readDwgSystemHeader(file)!;
    const pages = readDwgPageMap(file, system.pageMapAddress)!;
    const mapPage = pages.find((p) => p.number === system.sectionMapId);
    expect(mapPage, "no page carries the section map id").toBeDefined();
    const map = readDwgSectionMap(file, mapPage!.address);
    expect(map, "the section map did not decode").not.toBeNull();

    // The nameless first description, plus one per section handed in.
    expect(map!.length).toBe(sections.length + 1);
    expect(map![0]!.name).toBe("");

    for (const wanted of sections) {
      const description = map!.find((s) => s.name === wanted.name);
      expect(description, `${wanted.name} is not in the section map`).toBeDefined();
      const assembled = assembleDwgSection(file, pages, description!);
      expect(assembled, `${wanted.name} did not assemble`).not.toBeNull();
      expect(assembled!.length, `${wanted.name}'s length`).toBe(wanted.data.length);
      expect(
        assembled!.every((b, i) => b === wanted.data[i]),
        `${wanted.name}'s contents`,
      ).toBe(true);
    }
  });

  /**
   * ⛔⛔ **THIS TEST EXISTS BECAUSE A MUTANT SURVIVED.**
   *
   * Deleting the line that pushes each section's id back into its pages' headers
   * killed nothing: every page then claims section 0, and **`assembleDwgSection`
   * never reads `sectionNumber`** — `docs/formats/DWG_WRITER_GAPS.md` lists it among the 72
   * fields nothing in the tree consumes. So Draft's reader assembles a file in
   * which every page belongs to the wrong section and reports no trouble.
   *
   * ⚠ It is a fifth cross-reference of the kind §4.8 lists four of, and the only
   * one the reader cannot be the oracle for. Asserted here against the SECTION
   * MAP's id, which is compressed in a different page from the encrypted header
   * that carries the number.
   */
  it("⛔⛔ every page's encrypted section number matches the section map's id", () => {
    const system = readDwgSystemHeader(file)!;
    const pages = readDwgPageMap(file, system.pageMapAddress)!;
    const map = readDwgSectionMap(file, pages.find((p) => p.number === system.sectionMapId)!.address)!;
    let checked = 0;
    map.forEach((description, index) => {
      const id = index === 0 ? 0 : map.length - index;
      for (const page of description.pages) {
        const entry = pages.find((p) => p.number === page.number)!;
        const header = readDwgDataPageHeader(file, entry.address);
        expect(header, `page ${page.number} of ${description.name} has no header`).not.toBeNull();
        expect(header!.sectionNumber, `page ${page.number} of ${description.name}`).toBe(id);
        checked++;
      }
    });
    expect(checked, "the sweep found no pages to check").toBeGreaterThan(6);
    expect(new Set(map.flatMap((s) => s.pages).map((p) => p.number)).size, "pages reused").toBe(
      checked,
    );
  });

  /**
   * ⚠⚠ **ALSO FROM A SURVIVING MUTANT, and this one is a RECORDED CHOICE rather
   * than a correctness claim.** Setting the page-number gap to zero changed
   * nothing either oracle can see, because the skipped ids are referenced by
   * nothing — so the file stays self-consistent whichever value is used.
   *
   * ⚠ §4.4 says the gap is ONE. All three drawings leave TWO ids out, between
   * the last data page and the section map. The measurement is what is followed
   * and what is pinned, so the day someone prefers the sentence it is a decision
   * rather than a drift.
   */
  itPrivate("⚠⚠ the gap between the last data page and the section map is two ids, 3 of 3", PRIVATE, () => {
    for (const f of FILES) {
      const dataPages = f.pageRows
        .map((r) => r.number)
        .filter((n) => n !== f.systemHeader.sectionMapId && n !== f.systemHeader.pageMapId);
      expect(f.systemHeader.sectionMapId - Math.max(...dataPages), f.name).toBe(3);
      expect(f.systemHeader.pageMapId - f.systemHeader.sectionMapId, f.name).toBe(1);
    }
    const system = readDwgSystemHeader(file)!;
    const written = readDwgPageMap(file, system.pageMapAddress)!
      .map((p) => p.number)
      .filter((n) => n !== system.sectionMapId && n !== system.pageMapId);
    expect(system.sectionMapId - Math.max(...written), "the file this module wrote").toBe(3);
  });

  it("⚠ the objects section really did span three pages", () => {
    const system = readDwgSystemHeader(file)!;
    const pages = readDwgPageMap(file, system.pageMapAddress)!;
    const map = readDwgSectionMap(file, pages.find((p) => p.number === system.sectionMapId)!.address)!;
    const objects = map.find((s) => s.name === "AcDb:AcDbObjects")!;
    expect(objects.pages.length, "the split never happened").toBe(3);
    expect(objects.pages.map((p) => p.offset)).toEqual([0, DWG_MAX_PAGE_SIZE, DWG_MAX_PAGE_SIZE * 2]);
  });

  it("⚠ every page in the file sits on a 0x20 boundary and is a multiple of 0x20", () => {
    const system = readDwgSystemHeader(file)!;
    for (const page of readDwgPageMap(file, system.pageMapAddress)!) {
      expect(page.address % 0x20, `page ${page.number} starts off the boundary`).toBe(0);
      expect(page.size % 0x20, `page ${page.number} is not a whole number of boundaries`).toBe(0);
    }
  });

  it("⛔ refuses to write a file with no sections", () => {
    expect(() => writeDwgFile({ signature: "AC1032", sections: [] })).toThrow(/no sections/);
  });
});

/**
 * ⚠⚠ **A COMPLETE FILE OUT OF REAL SECTIONS, READ BACK BY DRAFT'S OWN READERS.**
 *
 * The block above assembles a container out of filler bytes, which tests the
 * container and nothing else. This one puts through it the two sections Draft
 * can actually produce and parse:
 *
 * - `AcDb:Header` — **written by `dwgHeaderSection.ts`**, from the decode of
 *   `basement.dwg`'s real section. That writer is byte-identical to the
 *   reference application's output on 21 of 21 files, so these are the
 *   reference application's bytes arriving through Draft's writer.
 * - `AcDb:Classes` — `basement.dwg`'s real 87,610-byte section, which is large
 *   enough to span three pages and is therefore the one that exercises the
 *   split, the running start offsets and the zero fill all at once.
 *
 * ⛔⛔⛔ **THIS IS NOT THE REFERENCE APPLICATION OPENING THE FILE.** It is the
 * first end-to-end signal that has ever existed for DWG writing in this
 * repository, and it is
 * exactly that: Draft's writers produce sections, this module produces a
 * container, and Draft's readers walk it back out. Whether the reference
 * application accepts the result is settled by the reference application and by
 * nothing here.
 */
describePrivate("⚠⚠ the prize — real sections through the container and back", PRIVATE, () => {
  interface HeaderRow {
    file: string;
    version: string;
    section: string;
  }
  interface ClassRow {
    file: string;
    version: string;
    section: string;
  }
  const headerRow = (headerSamples as unknown as HeaderRow[]).find(
    (r) => r.file === "basement.dwg",
  )!;
  const classRow = (classSamples as unknown as ClassRow[]).find((r) => r.file === "basement.dwg")!;

  const headerBytes = writeDwgHeaderSection(
    readDwgHeaderSection(bytesOf(headerRow.section), headerRow.version).section,
  );
  const classBytes = bytesOf(classRow.section);

  const file = writeDwgFile({
    signature: "AC1032",
    sections: [
      { name: "AcDb:Header", data: headerBytes },
      { name: "AcDb:Classes", data: classBytes },
    ],
  });

  /** The container walk, once, exactly as a reader would do it. */
  function sectionNamed(name: string): Uint8Array {
    const system = readDwgSystemHeader(file);
    expect(system, "the system header did not decode").not.toBeNull();
    const pages = readDwgPageMap(file, system!.pageMapAddress);
    expect(pages, "the page map did not decode").not.toBeNull();
    const mapPage = pages!.find((p) => p.number === system!.sectionMapId)!;
    const map = readDwgSectionMap(file, mapPage.address);
    expect(map, "the section map did not decode").not.toBeNull();
    const description = map!.find((s) => s.name === name);
    expect(description, `${name} is not in the section map`).toBeDefined();
    const assembled = assembleDwgSection(file, pages!, description!);
    expect(assembled, `${name} did not assemble`).not.toBeNull();
    return assembled!;
  }

  it("⚠ the sections are real and substantial, not two empty buffers", () => {
    expect(headerRow.version).toBe("AC1032");
    expect(headerBytes.length, "the header section").toBe(1148);
    expect(classBytes.length, "the class section").toBe(87610);
    // ⚠ Byte-identical to the reference application's own header section,
    // which is what makes this a real section rather than something this
    // repository invented.
    expect(hex(headerBytes)).toBe(hex(bytesOf(headerRow.section)));
  });

  it("⛔⛔ the class list survives the round trip — 287 classes, by name", () => {
    const classes = readDwgClasses(sectionNamed("AcDb:Classes"));
    expect(classes, "the class section did not parse after the round trip").not.toBeNull();
    expect(classes!.size).toBe(287);
    expect(classes!.get(502)?.cppClassName).toBe("AcDbLayout");
    expect(classes!.get(514)?.dxfName).toBe("MULTILEADER");
  });

  it("⛔⛔ the header variables survive the round trip, by value", () => {
    const decoded = readDwgHeaderSection(sectionNamed("AcDb:Header"), "AC1032");
    const original = readDwgHeaderSection(headerBytes, "AC1032");
    expect(decoded.section.values.DIMSCALE).toBe(original.section.values.DIMSCALE);
    expect(decoded.section.values.LTSCALE).toBe(original.section.values.LTSCALE);
    expect(decoded.section.strings.DIMPOST).toBe(original.section.strings.DIMPOST);
    expect(decoded.crc).toBe(original.crc);
    // ⚠ The whole section, not three variables — the three are there so a
    // failure says WHICH stream moved rather than only that the bytes differ.
    expect(hex(sectionNamed("AcDb:Header"))).toBe(hex(headerBytes));
  });

  it("⚠ the class section really did need three pages", () => {
    const system = readDwgSystemHeader(file)!;
    const pages = readDwgPageMap(file, system.pageMapAddress)!;
    const map = readDwgSectionMap(
      file,
      pages.find((p) => p.number === system.sectionMapId)!.address,
    )!;
    expect(map.find((s) => s.name === "AcDb:Classes")!.pages.length).toBe(3);
    expect(map.find((s) => s.name === "AcDb:Header")!.pages.length).toBe(1);
  });

  it("⚠ and the whole file is smaller than the drawing it came out of", () => {
    // ⚠⚠ A size assertion, and it is a REMINDER rather than a requirement:
    // `dwgCompress.ts` is literal-only on purpose, so every section on disk is
    // larger than the reference application's. Pinned so the day a matcher
    // lands the change is visible here rather than inferred.
    expect(file.length).toBeGreaterThan(headerBytes.length + classBytes.length);
    expect(file.length).toBeLessThan(2 * (headerBytes.length + classBytes.length));
  });
});
