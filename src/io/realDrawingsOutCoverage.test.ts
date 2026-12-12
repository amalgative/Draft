import { describe, expect, it } from "vitest";
import {
  dwgDataStreamEnd,
  readDwgArc,
  readDwgAttribute,
  readDwgBlockHeader,
  readDwgDataPageHeader,
  readDwgDimension,
  readDwgDimStyle,
  readDwgHatch,
  readDwgInsert,
  readDwgLayer,
  readDwgLine,
  readDwgLwPolyline,
  readDwgMText,
  readDwgObjectMap,
  readDwgPageHeader,
  readDwgSimpleEntity,
  readDwgSpline,
  readDwgText,
  type DwgCommonEntity,
} from "./convert/dwg";
import { dwgDataPageChecksums, dwgSystemPageChecksum } from "./convert/dwgChecksum";
import { readDwgHeaderSection, writeDwgHeaderSection } from "./convert/dwgHeaderSection";
import { dwgObjectCrc } from "./convert/dwgObjectCrc";
import { writeDwgObjectMap } from "./convert/dwgObjectMapWriter";
import { PUBLIC_REFAPP_DWGS, openPublicDwg, publicObjectsOfType } from "../testing/publicDwg";

/**
 * ⛔⛔ **WHAT STILL WITNESSES THE DWG READERS AND WRITERS WITHOUT THE PRIVATE ROOT.**
 *
 * On 2026-10-10 the extracts cut out of real jobs' drawings left the repository
 * (`testing/privateRoot.ts`), and with them the only input written by the reference
 * application for most of the `src/io/convert/` tests. Those tests still run where the
 * root is. This file is what runs EVERYWHERE ELSE, on the six AC1032 files written by the
 * reference application that stay (`testing/publicDwg.ts`): four of its re-saves of
 * Draft's sample, and the library model — 14,380 objects in its final save alone.
 *
 * ## What it covers, behaviour by behaviour
 *
 * | behaviour | the private test it stands in for | witnessed here on |
 * |---|---|---|
 * | every system page and data page checksum, recomputed | `dwgChecksum` | 12 system and 532 data pages |
 * | every object's CRC, recomputed | `dwgObjectCrc` | all 20,546 objects |
 * | the object map, written back byte for byte | `dwgObjectMapWriter` | 5 of 6 files (the sixth is pinned below) |
 * | the header section, written back byte for byte | `dwgHeaderSection` | all 6 |
 * | LINE, ARC, CIRCLE, POINT, ELLIPSE, SOLID, LWPOLYLINE and SPLINE decode, carry the object map's handle, and end EXACTLY on the data stream's last bit | `dwgLine`, `dwgArcPolyline`, `dwgSimple`, `dwgSpline`, `dwgVertices` | 11,000+ entities |
 * | TEXT, MTEXT, INSERT, ATTRIB, ATTDEF, DIMENSION and HATCH decode and carry their handle | `dwgStrings`, `dwgBlocks`, `dwgEntityWriter5`, `dwgDimension`, `dwgImport`'s HATCH | every one present |
 * | BLOCK_HEADER reads its base point at the true bit position | `dwgBlockHeaderAlignment` | 27 blocks authored in the reference application |
 * | LAYER's lineweight window, and what `BYLWDEFAULT` really is | `dwgLayerConstantBits`, `dwgLayerPlot` | 125 layers |
 * | DIMSTYLE decodes | `dwgDimStyle` | 11 |
 * | LINE, ARC and CIRCLE re-encoded bit for bit | `dwgEntityWriter`'s corpus suites | 12,032 — in `dwgEntityWriter.test.ts` |
 * | LWPOLYLINE, INSERT and POINT re-encoded bit for bit | `dwgEntityWriter2`'s corpus suites | 1,029 — in `dwgEntityWriter2.test.ts` |
 * | the class section re-encoded byte for byte | `dwgClassesWriter` | 6 — in `dwgClassesWriter.test.ts` |
 *
 * ## ⛔ What it CANNOT stand in for — no public file holds the input
 *
 * - **The R2010 (AC1024) and R2013 (AC1027) generations** as the reference application
 *   writes them: the DS-binary-data bit, the AC1024 AuxHeader, R2010 layer and attribute
 *   layouts. Every public file it wrote is AC1032.
 * - **VIEWPORT, LEADER, MULTILEADER, IMAGE, WIPEOUT, old-style POLYLINE/VERTEX,
 *   SORTENTSTABLE and xref BLOCK_HEADERs** — none of the six holds one.
 * - **Bulk re-encoding of SPLINE, MTEXT, DIMENSION, HATCH, ATTRIB/ATTDEF and the
 *   table objects** against the reference application's records, and of ENTITY
 *   HANDLE STREAMS (`dwgHandleWriter`'s 4,150): the re-saves compare a few of each
 *   (`dwgRefappResave*.test.ts`); the hundreds run only where the root is.
 * - **The DXF twins** — every comparison of a DWG read against the reference
 *   application's own DXF export of the same drawing (vertex lists, insertion and
 *   scale, layer flags, text).
 * - **The MTEXT formatting census** (1,039 real strings) and the DXF oracles cut from
 *   real drawings (hatch regions, multileaders, draw order, wipeouts).
 *
 * ⚠ The counts are pinned, so a fixture that changes announces itself here rather
 * than quietly narrowing what this file witnesses.
 */

describe("⚠ the public witnesses are the files they claim to be", () => {
  it("⚠⚠ six AC1032 drawings the reference application wrote, and enough in them to matter", () => {
    const opened = PUBLIC_REFAPP_DWGS.map(openPublicDwg);
    expect(opened.map((d) => d.version)).toEqual(Array(6).fill("AC1032"));
    expect(opened.map((d) => d.objects.length)).toEqual([134, 142, 147, 193, 14380, 5550]);
  });
});

describe("⛔⛔ the container, recomputed — every checksum and every CRC the reference application wrote", () => {
  it("⛔⛔ every SYSTEM page's checksum: the page map and the section map of all six", () => {
    let checked = 0;
    for (const path of PUBLIC_REFAPP_DWGS) {
      const d = openPublicDwg(path);
      for (const at of d.systemPages) {
        const h = readDwgPageHeader(d.bytes, at)!;
        const got = dwgSystemPageChecksum(d.bytes.subarray(at, at + 20), d.bytes.subarray(h.payloadAt, h.payloadAt + h.compressedSize));
        expect(got >>> 0, `${path} system page at 0x${at.toString(16)}`).toBe(h.checksum >>> 0);
        checked++;
      }
    }
    expect(checked).toBe(12);
  });

  it("⛔⛔ every DATA page's two checksums — 532 pages, header and data both", () => {
    let checked = 0;
    for (const path of PUBLIC_REFAPP_DWGS) {
      const d = openPublicDwg(path);
      for (const p of d.pages) {
        if (p.number < 0) continue;
        const h = readDwgDataPageHeader(d.bytes, p.address);
        if (!h) continue; // a system page
        // §4.6's header, deobfuscated: the form both checksums are defined over.
        const mask = (0x4164536b ^ p.address) >>> 0;
        const raw = new DataView(d.bytes.buffer, d.bytes.byteOffset + p.address, 32);
        const plain = new Uint8Array(32);
        const view = new DataView(plain.buffer);
        for (let j = 0; j < 8; j++) view.setUint32(j * 4, (raw.getUint32(j * 4, true) ^ mask) >>> 0, true);
        const got = dwgDataPageChecksums(plain, d.bytes.subarray(h.payloadAt, h.payloadAt + h.compressedSize));
        const where = `${path} page at 0x${p.address.toString(16)}`;
        expect(got.data >>> 0, `${where}: data checksum`).toBe(view.getUint32(28, true));
        expect(got.header >>> 0, `${where}: header checksum`).toBe(view.getUint32(24, true));
        checked++;
      }
    }
    expect(checked).toBe(532);
  });

  it("⛔⛔ every object's CRC — all 20,546, recomputed over the bytes the map points at", () => {
    const wrong: string[] = [];
    let checked = 0;
    for (const path of PUBLIC_REFAPP_DWGS) {
      for (const o of openPublicDwg(path).objects) {
        const stored = o.withCrc[o.data.length]! | (o.withCrc[o.data.length + 1]! << 8);
        if (dwgObjectCrc(o.data) !== stored) wrong.push(`${path} 0x${o.handle.toString(16)}`);
        checked++;
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(checked).toBe(20546);
  });
});

describe("⛔⛔ two writers, against the reference application's own sections", () => {
  it("⛔⛔ the header section writes back the reference application's bytes exactly, in all six", () => {
    for (const path of PUBLIC_REFAPP_DWGS) {
      const section = openPublicDwg(path).section("AcDb:Header");
      const mine = writeDwgHeaderSection(readDwgHeaderSection(section, "AC1032").section);
      expect(mine.length, path).toBe(section.length);
      expect(mine.every((b, i) => b === section[i]), `${path}: the header section differs`).toBe(true);
    }
  });

  it("⛔⛔ the object map writes back the reference application's bytes exactly — five of the six", () => {
    for (const path of PUBLIC_REFAPP_DWGS.slice(0, 5)) {
      const section = openPublicDwg(path).section("AcDb:Handles");
      const mine = writeDwgObjectMap(readDwgObjectMap(section)!);
      expect(mine.length, path).toBe(section.length);
      expect(mine.every((b, i) => b === section[i]), `${path}: the object map differs`).toBe(true);
    }
  });

  /**
   * ⚠⚠ **PINNED, NOT EXPLAINED — found 2026-10-10 by this file's first run.** For the
   * library's sketch save, the reference application's map is 14 bytes longer than
   * Draft's and the first difference is at byte 2,034 — the end of the first ~2 KB
   * section, so the reference application split its sections at a different row than
   * `packDwgObjectMap` does. **Both read back to the same 5,550 rows**, so this is a
   * layout choice, not a lost object. Why it split there was not measured. If the writer
   * ever matches it, this fails and says so.
   */
  it("⚠⚠ the sketch save's map differs in its section split, and reads back to the same rows", () => {
    const section = openPublicDwg(PUBLIC_REFAPP_DWGS[5]).section("AcDb:Handles");
    const rows = readDwgObjectMap(section)!;
    const mine = writeDwgObjectMap(rows);
    expect([mine.length, section.length]).toEqual([17525, 17539]);
    expect(mine.findIndex((b, i) => b !== section[i])).toBe(2034);
    const back = readDwgObjectMap(mine)!;
    expect(back.map((r) => [r.handle, r.offset])).toEqual(rows.map((r) => [r.handle, r.offset]));
  });
});

type Read = { common: DwgCommonEntity; dataEnd?: number } | null;

/**
 * Each entity type the public files hold, the reader it goes through, and whether that
 * reader reports where it stopped (the completeness oracle needs it).
 */
const ENTITY_READERS: { name: string; type: number; count: number; read: (d: Uint8Array) => Read; ends: boolean }[] = [
  { name: "LINE", type: 0x13, count: 8906, read: (d) => readDwgLine(d, true, true), ends: true },
  { name: "ARC", type: 0x11, count: 1491, read: (d) => readDwgArc(d, true, true), ends: true },
  { name: "CIRCLE", type: 0x12, count: 1635, read: (d) => readDwgSimpleEntity(d, true, true), ends: true },
  { name: "POINT", type: 0x1b, count: 10, read: (d) => readDwgSimpleEntity(d, true, true), ends: true },
  { name: "SOLID", type: 0x1f, count: 4, read: (d) => readDwgSimpleEntity(d, true, true), ends: true },
  { name: "ELLIPSE", type: 0x23, count: 10, read: (d) => readDwgSimpleEntity(d, true, true), ends: true },
  { name: "LWPOLYLINE", type: 0x4d, count: 793, read: (d) => readDwgLwPolyline(d, true, true), ends: true },
  { name: "SPLINE", type: 0x24, count: 4, read: (d) => readDwgSpline(d, true, true), ends: true },
  { name: "TEXT", type: 0x01, count: 11, read: (d) => readDwgText(d, true, true), ends: false },
  { name: "MTEXT", type: 0x2c, count: 6, read: (d) => readDwgMText(d, true, true), ends: false },
  { name: "INSERT", type: 0x07, count: 226, read: (d) => readDwgInsert(d, true, true), ends: false },
  { name: "ATTRIB", type: 0x02, count: 6, read: (d) => readDwgAttribute(d, true, true, true), ends: false },
  { name: "ATTDEF", type: 0x03, count: 4, read: (d) => readDwgAttribute(d, true, true, true), ends: false },
  { name: "DIMENSION (linear)", type: 0x15, count: 2, read: (d) => readDwgDimension(d, true, true), ends: false },
  { name: "HATCH", type: 0x4e, count: 78, read: (d) => readDwgHatch(d, true, true), ends: false },
];

describe("⛔⛔ every entity the reference application wrote decodes — and the ones that can say so end on the last bit", () => {
  for (const r of ENTITY_READERS) {
    it(`⛔ ${r.name}: all ${r.count} decode and carry the handle the object map gave them${r.ends ? ", and end exactly where the data stream does" : ""}`, () => {
      const all = publicObjectsOfType(r.type);
      expect(all, `${r.name} count`).toHaveLength(r.count);
      const wrong: string[] = [];
      for (const o of all) {
        const got = r.read(o.data);
        if (!got || got.common.handle !== o.handle) wrong.push(`${o.file} 0x${o.handle.toString(16)}: did not decode`);
        /**
         * ⚠⚠ The COMPLETENESS ORACLE: the data stream runs to one bit before the handle
         * stream, so a reader that consumed every field stops exactly there. A skipped or
         * spare field moves it — which is what catches a field whose value never varies.
         */
        else if (r.ends && got.dataEnd !== dwgDataStreamEnd(o.data, true)) wrong.push(`${o.file} 0x${o.handle.toString(16)}: ends at ${got.dataEnd}`);
      }
      expect(wrong.slice(0, 5)).toEqual([]);
      expect(wrong).toHaveLength(0);
    });
  }
});

describe("⛔ the table objects", () => {
  /**
   * ⛔ **A BLOCK_HEADER read two bits late puts its base point at `5.38e-284`** — that was
   * the defect `dwgBlockHeaderAlignment.test.ts` found. The library model is drawn in the
   * reference application and every one of its 27 blocks sits at the origin, so a read
   * that is off by a bit cannot land there 27 times. ⚠ The re-saves' `MARK` block is
   * Draft's, at (1, 1).
   */
  it("⛔ BLOCK_HEADER: all 41 decode, and the library's 27 sit at the origin", () => {
    const all = publicObjectsOfType(0x31);
    expect(all).toHaveLength(41);
    const read = all.map((o) => ({ o, r: readDwgBlockHeader(o.data, true, true) }));
    expect(read.filter(({ o, r }) => r?.handle !== o.handle).map(({ o }) => o.handle)).toEqual([]);
    const library = read.filter(({ o }) => o.file.startsWith("library"));
    expect(library).toHaveLength(27);
    expect(library.filter(({ r }) => r!.header.basePoint.some((v) => v !== 0)).map(({ o }) => o.handle)).toEqual([]);
    const offOrigin = read.filter(({ r }) => r!.header.basePoint.some((v) => v !== 0)).map(({ r }) => [...r!.header.basePoint]);
    expect(offOrigin).toEqual([[1, 1, 0], [1, 1, 0], [1, 1, 0]]);
  });

  /**
   * ⚠⚠ **`BYLWDEFAULT` IS NOT A CONSTANT — IT IS THE DEFAULT.** `dwgLayerConstantBits`
   * found `0x03e0` set on every layer of its corpus and called it constant. Its corpus
   * had only default-lineweight layers. The library model has eleven lineweights, and in the
   * reference application's own encoding bits 5–9 of `Values` ARE the lineweight index:
   * `31` — all five bits, `0x03e0` — only where the layer's lineweight is the default.
   * The constant was a fact about the corpus.
   */
  it("⚠⚠ LAYER: all 125 decode; bits 5–9 are the lineweight, and 0x03e0 only the default", () => {
    const all = publicObjectsOfType(0x33);
    expect(all).toHaveLength(125);
    const layers = all.map((o) => (readDwgLayer(o.data, true, true) as { layer: { values: number; lineweight: number } } | null)!.layer);
    expect(layers.filter((l) => ((l.values >> 5) & 0x1f) !== l.lineweight)).toEqual([]);
    expect(new Set(layers.map((l) => l.lineweight)).size).toBe(11);
    const defaults = layers.filter((l) => l.lineweight === 31);
    expect(defaults).toHaveLength(24);
    expect(layers.filter((l) => (l.values & 0x03e0) === 0x03e0)).toEqual(defaults);
  });

  it("⚠ DIMSTYLE: all 11 decode and carry their handle", () => {
    const all = publicObjectsOfType(0x45);
    expect(all).toHaveLength(11);
    expect(all.filter((o) => readDwgDimStyle(o.data, true, true)?.handle !== o.handle).map((o) => o.handle)).toEqual([]);
  });
});
