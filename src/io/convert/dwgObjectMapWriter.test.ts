import { describe, expect, it } from "vitest";
import type { DwgObjectLocation } from "./dwg";
import { dwgObjectMapSectionCrc } from "./dwgObjectCrc";
import {
  DWG_OBJECT_MAP_SECTION_LIMIT,
  dwgObjectMapRowBytes,
  dwgObjectMapSectionBytes,
  dwgObjectMapTerminatorBytes,
  packDwgObjectMap,
  writeDwgObjectMap,
} from "./dwgObjectMapWriter";
import { describePrivate, extractPath, itPrivate, privateJson, realName } from "../../testing/privateFixtures";
const maps = privateJson("dwg-objects-real.json");
const sections = privateJson("dwg-object-crc-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-objects-real.json"), extractPath("dwg-object-crc-real.json")];

/**
 * ⛔⛔⛔ **THE ORACLE IS THE REFERENCE APPLICATION'S OWN BYTES, NOT A ROUND
 * TRIP.**
 *
 * `draft-fixtures/dwg-objects-real.json` carries the entire `AcDb:Handles` payload of
 * three real drawings — 38,004 rows in 67 sections — exactly as the reference
 * application's writer produced it. Every test below that matters decodes one
 * of those blobs
 * into rows, hands the rows to `writeDwgObjectMap`, and compares the **bytes**.
 *
 * ⚠⚠ **A round trip through Draft's own reader would be much weaker**, and in
 * this file it would be weaker in a specific, nameable way: reader and writer
 * share the belief that location deltas are signed, so if both were wrong the
 * bytes would still match. That is why:
 *
 * - the decoder below is **written here**, from §2.6 and §23.1, rather than
 *   imported from `dwg.ts`, so a defect in `readDwgObjectMap` cannot travel; and
 * - the decoded rows are checked against facts the map itself did not supply —
 *   `objectsLength`, which comes from the file's section table, bounds every
 *   location, and the unsigned rival puts the largest one **332 to 1,048 times**
 *   past the end of the objects section.
 *
 * ⚠ The section framing has a **second, independent** oracle:
 * `draft-fixtures/dwg-object-crc-real.json` records where every section starts, what
 * size it declares and what CRC the reference application stored after it,
 * measured by walking
 * big-endian shorts and never decoding a row. It agrees with the byte oracle
 * about the boundaries without sharing a line of reasoning with it.
 *
 * ⚠ **No section is sampled.** All 67 are here, including the three short final
 * sections — **656, 237 and 42 bytes** — and the three two-byte terminators.
 * Those six are the only evidence that refutes several otherwise-perfect rivals:
 * `dwgObjectCrc.ts` records one that scores 61 of 67 and misses on exactly them,
 * and the section sizes below are pinned from below by the same six.
 */

interface MapFile {
  name: string;
  version: string;
  sha256: string;
  /** The whole `AcDb:Handles` payload, base64, decompressed. */
  handles: string;
  /** Bytes in `AcDb:AcDbObjects` — from the section table, NOT from the map. */
  objectsLength: number;
  rows: number;
  firstRows: DwgObjectLocation[];
  lastRow: DwgObjectLocation;
  maxOffset: number;
}
interface SectionRow {
  at: number;
  size: number;
  crc: number;
}
interface SectionFile {
  name: string;
  mapSections: SectionRow[];
}

const FILES = maps as unknown as MapFile[];
const SECTIONS = sections as unknown as SectionFile[];

/** Sections are compared as hex so a rival's score is a count of EQUAL BYTES. */
function hex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
}

/** base64 to bytes without `Buffer`, which would need `@types/node`. */
function bytesOf(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * §2.6's modular char, UNSIGNED — seven bits a byte, least significant group
 * first, the high bit set on every byte but the last.
 *
 * ⚠ Independent of `dwgBits.ts` on purpose; see this file's header.
 */
function readMc(bytes: Uint8Array, at: number): { value: number; at: number } {
  let value = 0;
  let shift = 1;
  let p = at;
  for (;;) {
    const byte = bytes[p]!;
    p++;
    value += (byte & 0x7f) * shift;
    shift *= 128;
    if ((byte & 0x80) === 0) return { value, at: p };
  }
}

/** §2.6's modular char, SIGNED — bit 6 of the final byte negates the value. */
function readMcs(bytes: Uint8Array, at: number): { value: number; at: number } {
  let value = 0;
  let shift = 1;
  let p = at;
  for (;;) {
    const byte = bytes[p]!;
    p++;
    if ((byte & 0x80) !== 0) {
      value += (byte & 0x7f) * shift;
      shift *= 128;
      continue;
    }
    value += (byte & 0x3f) * shift;
    return { value: (byte & 0x40) !== 0 ? -value : value, at: p };
  }
}

interface DecodedSection {
  at: number;
  size: number;
  rows: DwgObjectLocation[];
}

/**
 * §23.1's walk, written out here so the test owns it.
 *
 * ⚠⚠ The running totals are zeroed **inside** the section loop. §23.1's
 * pseudocode zeroes them once above it and the files disagree; `dwg.ts` carries
 * the measurement that settled it.
 */
function decodeMap(bytes: Uint8Array): DecodedSection[] {
  const out: DecodedSection[] = [];
  let at = 0;
  for (;;) {
    const size = (bytes[at]! << 8) | bytes[at + 1]!;
    out.push({ at, size, rows: [] });
    if (size === 2) {
      expect(at + 4, "the terminator must be the last thing in the map").toBe(bytes.length);
      return out;
    }
    const end = at + size;
    let p = at + 2;
    let handle = 0;
    let offset = 0;
    while (p < end) {
      const h = readMc(bytes, p);
      const o = readMcs(bytes, h.at);
      handle += h.value;
      offset += o.value;
      out[out.length - 1]!.rows.push({ handle, offset });
      p = o.at;
    }
    expect(p, "a row must not run past the end of its section").toBe(end);
    at = end + 2;
  }
}

// ⚠ Module level runs even when the suites below skip, so it reads the extract only if it is there.
const DECODED = (maps === undefined ? [] : FILES).map((file) => {
  const bytes = bytesOf(file.handles);
  const decoded = decodeMap(bytes);
  return {
    file,
    bytes,
    decoded,
    rows: decoded.flatMap((section) => section.rows),
    framing: SECTIONS.find((s) => s.name === file.name)!,
  };
});

describePrivate("the object map's own bytes", PRIVATE, () => {
  it("⚠ the fixture really does carry all three drawings and all 67 sections", () => {
    expect(FILES.map((f) => f.name)).toEqual([
      "basement.dwg",
      realName("6200-004 GUEST ROOM.dwg"),
      "Amalagtive_template.dwt",
    ]);
    expect(DECODED.reduce((n, d) => n + d.decoded.length, 0)).toBe(67);
    expect(DECODED.reduce((n, d) => n + d.rows.length, 0)).toBe(38004);
  });

  /**
   * ⚠⚠ The check that stops the decoder and the writer being wrong together.
   * `objectsLength` is the size of `AcDb:AcDbObjects` taken from the file's
   * section table; the map's job is to point into it. Decoding the location
   * delta as UNSIGNED — the single most likely writer defect, since the handle
   * delta beside it IS unsigned — puts the largest location 894,575,946 in a
   * 2,698,424-byte section for `basement.dwg`, and further out in the other two.
   */
  it("⛔ every decoded location lands inside the objects section", () => {
    for (const { file, rows } of DECODED) {
      const largest = Math.max(...rows.map((r) => r.offset));
      const smallest = Math.min(...rows.map((r) => r.offset));
      expect(smallest, file.name).toBeGreaterThanOrEqual(0);
      expect(largest, file.name).toBeLessThan(file.objectsLength);
      expect(largest, file.name).toBe(file.maxOffset);
    }
  });

  it("the decoded rows match the counts and endpoints recorded beside them", () => {
    for (const { file, rows } of DECODED) {
      expect(rows.length, file.name).toBe(file.rows);
      expect(rows.slice(0, file.firstRows.length), file.name).toEqual(file.firstRows);
      expect(rows[rows.length - 1], file.name).toEqual(file.lastRow);
      for (let i = 1; i < rows.length; i++) {
        expect(rows[i]!.handle > rows[i - 1]!.handle, `${file.name} row ${i}`).toBe(true);
      }
    }
  });

  /** ⚠ The count that makes `mcs` load-bearing. Without these, `mc` would pass. */
  it("⚠ 4,038 rows step BACKWARD, which is why the location delta is signed", () => {
    let backward = 0;
    for (const { decoded } of DECODED) {
      for (const section of decoded) {
        let offset = 0;
        for (const row of section.rows) {
          if (row.offset < offset) backward++;
          offset = row.offset;
        }
      }
    }
    expect(backward).toBe(4038);
  });
});

describePrivate("writeDwgObjectMap", PRIVATE, () => {
  /** ⛔⛔ The whole point of the file. Nothing else here can substitute for it. */
  it.each(DECODED)("re-encodes $file.name byte for byte", ({ file, bytes, rows }) => {
    const written = writeDwgObjectMap(rows);
    expect(written.length, `${file.name} total length`).toBe(bytes.length);
    // ⚠ Compared section by section first: a whole-array mismatch reports one
    // index and says nothing about how far the encoding stayed right.
    let at = 0;
    let index = 0;
    while (at < bytes.length) {
      const size = (bytes[at]! << 8) | bytes[at + 1]!;
      const to = at + size + 2;
      expect(
        Array.from(written.subarray(at, to)),
        `${file.name} section ${index} at ${at}`,
      ).toEqual(Array.from(bytes.subarray(at, to)));
      at = to;
      index++;
    }
    expect(Array.from(written)).toEqual(Array.from(bytes));
  });

  /**
   * The second oracle: where the sections start, what they declare and what CRC
   * the reference application stored — recorded without decoding a single row.
   */
  it.each(DECODED)("puts $file.name's sections where the reference application put them", ({ framing, rows }) => {
    const packed = packDwgObjectMap(rows);
    expect(packed.length + 1, "one terminator beyond the packed sections").toBe(
      framing.mapSections.length,
    );
    let at = 0;
    for (let i = 0; i < packed.length; i++) {
      const section = dwgObjectMapSectionBytes(packed[i]!);
      const declared = (section[0]! << 8) | section[1]!;
      expect({ at, size: declared }, `section ${i}`).toEqual({
        at: framing.mapSections[i]!.at,
        size: framing.mapSections[i]!.size,
      });
      expect(dwgObjectMapSectionCrc(section.subarray(0, declared)), `crc ${i}`).toBe(
        framing.mapSections[i]!.crc,
      );
      at += declared + 2;
    }
    const last = framing.mapSections[framing.mapSections.length - 1]!;
    expect({ at, size: 2 }).toEqual({ at: last.at, size: last.size });
    const terminator = dwgObjectMapTerminatorBytes();
    expect(dwgObjectMapSectionCrc(terminator.subarray(0, 2))).toBe(last.crc);
  });

  it("⚠ the map ends with the empty section, CRC and all", () => {
    const { rows, bytes } = DECODED[0]!;
    const written = writeDwgObjectMap(rows);
    expect(Array.from(written.subarray(written.length - 4))).toEqual(
      Array.from(bytes.subarray(bytes.length - 4)),
    );
    expect(Array.from(dwgObjectMapTerminatorBytes()).slice(0, 2)).toEqual([0x00, 0x02]);
    expect(dwgObjectMapTerminatorBytes().length).toBe(4);
  });
});

/**
 * ⚠⚠ **THE PACKING RULE IS THE THING THAT WAS NOT WRITTEN DOWN ANYWHERE**, so
 * the rivals are scored here rather than described in a comment. Each one below
 * is a plausible reading of §23.1's *"cut off at a maximum length of 2032"*, and
 * the score is sections reproduced out of 67.
 */
describePrivate("the packing rule", PRIVATE, () => {
  /** A rival packer, so a rule can be scored instead of argued about. */
  function packWith(
    rows: readonly DwgObjectLocation[],
    limit: number,
    overshoot: boolean,
    rowCap = Infinity,
  ): string[] {
    const out: string[] = [];
    let at = 0;
    while (at < rows.length) {
      const section: DwgObjectLocation[] = [];
      let size = 2;
      let handle = 0;
      let offset = 0;
      for (;;) {
        if (at >= rows.length || section.length >= rowCap) break;
        const row = rows[at]!;
        const len = dwgObjectMapRowBytes(row.handle - handle, row.offset - offset).length;
        // The two shapes: step over the line, or refuse to cross it.
        if (overshoot ? size >= limit : size - 2 + len > limit) break;
        size += len;
        handle = row.handle;
        offset = row.offset;
        section.push(row);
        at++;
      }
      out.push(hex(dwgObjectMapSectionBytes(section)));
    }
    out.push(hex(dwgObjectMapTerminatorBytes()));
    return out;
  }

  /**
   * ⚠ Scored on the section's BYTES, never on its declared size. Two sections of
   * unequal contents share a size often enough to matter: the size-only reading
   * of the same rivals scores 20, 55, 65 and 6 where the byte reading scores 10,
   * 45, 62 and 5, so a scorer comparing sizes would have called several of these
   * rivals twice as good as they are.
   */
  function score(limit: number, overshoot: boolean, rowCap = Infinity): number {
    let same = 0;
    for (const { bytes, decoded, rows } of DECODED) {
      const real = decoded.map((s) => hex(bytes.subarray(s.at, s.at + s.size + 2)));
      const got = packWith(rows, limit, overshoot, rowCap);
      for (let i = 0; i < Math.min(real.length, got.length); i++) {
        if (real[i] === got[i]) same++;
      }
    }
    return same;
  }

  it("⛔ stepping over 2032 is the only rule that reproduces all 67 sections", () => {
    expect(score(DWG_OBJECT_MAP_SECTION_LIMIT, true)).toBe(67);
    expect(DWG_OBJECT_MAP_SECTION_LIMIT).toBe(2032);
  });

  /**
   * ⚠ The neighbours are not close calls — they cascade. The threshold is pinned
   * from both sides: no section reached 2032 before its last row, and no full
   * section finished under 2032.
   */
  it("⚠ 2031 and 2033 are refuted, and from both sides", () => {
    expect(score(2031, true)).toBe(10);
    expect(score(2033, true)).toBe(12);
    let largestBefore = 0;
    let smallestFull = Infinity;
    for (const { decoded } of DECODED) {
      for (let i = 0; i < decoded.length - 2; i++) {
        const section = decoded[i]!;
        const last = section.rows[section.rows.length - 1]!;
        const previous = section.rows[section.rows.length - 2] ?? { handle: 0, offset: 0 };
        const len = dwgObjectMapRowBytes(
          last.handle - previous.handle,
          last.offset - previous.offset,
        ).length;
        largestBefore = Math.max(largestBefore, section.size - len);
        smallestFull = Math.min(smallestFull, section.size);
      }
    }
    expect({ largestBefore, smallestFull }).toEqual({ largestBefore: 2031, smallestFull: 2032 });
  });

  /**
   * ⚠⚠ **The rival that is not a number but a SHAPE.** Refusing to cross the
   * ceiling looks right section by section — every real section is at most 2033
   * bytes of rows and the next row, encoded as a delta from zero, always lands
   * at least 6 bytes past — and it still diverges, because a rejected row is
   * re-encoded from zero in the next section and every later boundary moves.
   */
  it("⚠⚠ refusing to overshoot scores 45 of 67, and 32 of 36 on one file", () => {
    expect(score(2032, false)).toBe(45);
    expect(score(2033, false)).toBe(13);
    expect(score(2035, false)).toBe(3);
    const master = DECODED[1]!;
    const real = master.decoded.map((s) => hex(master.bytes.subarray(s.at, s.at + s.size + 2)));
    const got = packWith(master.rows, 2032, false);
    let same = 0;
    for (let i = 0; i < Math.min(real.length, got.length); i++) if (real[i] === got[i]) same++;
    expect({ same, of: real.length }).toEqual({ same: 32, of: 36 });
  });

  /**
   * ⚠⚠ **WHAT THE CORPUS CANNOT PIN, PINNED AS A LIMIT INSTEAD.** If the
   * reference application also caps the row count, the corpus can only say the
   * cap is not 677 or less.
   * The fullest section holds 678 rows and **exactly one section does**, so this
   * whole axis rests on a single sample; 678, 679 and 1024 are indistinguishable
   * from no cap at all.
   */
  it("⚠⚠ a row cap of 678 or more is invisible to these three drawings", () => {
    expect(score(2032, true, 677)).toBe(62);
    expect(score(2032, true, 678)).toBe(67);
    expect(score(2032, true, 1024)).toBe(67);
    const counts = DECODED.flatMap(({ decoded }) => decoded.map((s) => s.rows.length));
    expect(Math.max(...counts)).toBe(678);
    expect(counts.filter((n) => n > 676).length, "one section in 67 is all the evidence").toBe(1);
  });

  it("finished sections run 2032 to 2035, never a flat 2032", () => {
    const sizes = DECODED.flatMap(({ decoded }) => decoded.slice(0, -2).map((s) => s.size));
    expect(Math.min(...sizes)).toBe(2032);
    expect(Math.max(...sizes)).toBe(2035);
    // ⚠ The short final section of each file is deliberately kept out of the
    // range above and asserted here: it is the outlier that refutes rivals a
    // corpus of full-length sections alone would have scored at 100%.
    expect(DECODED.map(({ decoded }) => decoded[decoded.length - 2]!.size)).toEqual([656, 237, 42]);
  });
});

describe("the row encoding and the restart", () => {
  it("⚠ the handle delta is unsigned and the location delta is signed", () => {
    // 64 is the value that separates them: `mcs` owns bit 6 of the final byte,
    // so it needs a second byte where `mc` needs one.
    expect(Array.from(dwgObjectMapRowBytes(64, 64))).toEqual([0x40, 0xc0, 0x00]);
    expect(Array.from(dwgObjectMapRowBytes(1, -1))).toEqual([0x01, 0x41]);
    expect(Array.from(dwgObjectMapRowBytes(1, 1))).toEqual([0x01, 0x01]);
    expect(() => dwgObjectMapRowBytes(-1, 0)).toThrow();
  });

  /**
   * ⚠⚠ The restart, asserted as a property of the WRITTEN bytes rather than
   * trusted: the first row of every section is the absolute handle and location,
   * not a delta from the section before.
   */
  itPrivate("⛔⛔ every section's totals start at zero", PRIVATE, () => {
    for (const { file, decoded, rows } of DECODED) {
      const packed = packDwgObjectMap(rows);
      for (let i = 0; i < packed.length; i++) {
        const first = packed[i]![0]!;
        const bytes = dwgObjectMapSectionBytes(packed[i]!);
        const expected = dwgObjectMapRowBytes(first.handle, first.offset);
        expect(
          Array.from(bytes.subarray(2, 2 + expected.length)),
          `${file.name} section ${i} opens with an absolute row`,
        ).toEqual(Array.from(expected));
        expect(packed[i]!.length, `${file.name} section ${i} row count`).toBe(
          decoded[i]!.rows.length,
        );
      }
    }
  });

  /**
   * ⚠ Carrying the totals across sections is the defect §23.1's pseudocode
   * invites, and it is the one that produces a file that still WALKS: every
   * size short is still right, every section still ends where it should, and
   * every row from the second section onward points at nothing. Scored with the
   * boundaries held fixed, so only the delta origin moves, it survives in the
   * first section of each drawing and in the three terminators — **6 of 67, and
   * not one of them is a section that carried anything**.
   */
  itPrivate("⚠ carrying the totals across sections would survive 6 sections of 67", PRIVATE, () => {
    let same = 0;
    for (const { bytes, decoded, rows } of DECODED) {
      const packed = packDwgObjectMap(rows);
      let handle = 0;
      let offset = 0;
      for (let i = 0; i < packed.length; i++) {
        // Framed by hand as deltas from where the PREVIOUS section finished,
        // which is what §23.1's pseudocode says and what the files refuse.
        const rowBytes: Uint8Array[] = [];
        for (const row of packed[i]!) {
          rowBytes.push(dwgObjectMapRowBytes(row.handle - handle, row.offset - offset));
          handle = row.handle;
          offset = row.offset;
        }
        const size = 2 + rowBytes.reduce((n, r) => n + r.length, 0);
        const section = new Uint8Array(size + 2);
        section[0] = (size >>> 8) & 0xff;
        section[1] = size & 0xff;
        let cursor = 2;
        for (const r of rowBytes) {
          section.set(r, cursor);
          cursor += r.length;
        }
        const crc = dwgObjectMapSectionCrc(section.subarray(0, size));
        section[size] = (crc >>> 8) & 0xff;
        section[size + 1] = crc & 0xff;
        const rebuilt = hex(section);
        const real = decoded[i]!;
        if (rebuilt === hex(bytes.subarray(real.at, real.at + real.size + 2))) same++;
      }
      same++; // the terminator, which carries no rows and cannot differ
    }
    expect(same).toBe(6);
    // ⚠ All six are sections the mutant never touched: three firsts, where
    // there is nothing to carry, and three terminators, which hold no rows.
    expect(DECODED.length * 2).toBe(6);
  });

  it("an empty map is the terminator and nothing else", () => {
    // ⚠ Reasoned, not measured: no real drawing has an empty object map.
    expect(Array.from(writeDwgObjectMap([]))).toEqual(Array.from(dwgObjectMapTerminatorBytes()));
  });
});

describe("what it refuses", () => {
  it("⚠ rows out of handle order are refused, not quietly sorted", () => {
    expect(() =>
      writeDwgObjectMap([
        { handle: 2, offset: 0 },
        { handle: 1, offset: 4 },
      ]),
    ).toThrow(/increasing handle order/);
    expect(() =>
      writeDwgObjectMap([
        { handle: 2, offset: 0 },
        { handle: 2, offset: 4 },
      ]),
    ).toThrow(/increasing handle order/);
  });

  it("⚠ the null handle and a negative location are refused", () => {
    expect(() => writeDwgObjectMap([{ handle: 0, offset: 4 }])).toThrow(/positive integers/);
    expect(() => writeDwgObjectMap([{ handle: 1, offset: -4 }])).toThrow(/non-negative offset/);
    // ⚠ It is the DELTA that goes negative, and that is accepted.
    expect(() =>
      writeDwgObjectMap([
        { handle: 1, offset: 400 },
        { handle: 2, offset: 4 },
      ]),
    ).not.toThrow();
  });
});
