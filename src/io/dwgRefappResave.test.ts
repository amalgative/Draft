import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync } from "node:fs";
import {
  assembleDwgSection,
  dwgDataStreamEnd,
  readDwgCommonEntity,
  readDwgMText,
  readDwgObjectMap,
  readDwgObjectPreamble,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgStringStream,
  readDwgSystemHeader,
  readDwgText,
} from "./convert/dwg";
import { DwgBits } from "./convert/dwgBits";
import { readDwgHeaderSection } from "./convert/dwgHeaderSection";
import { exportDwg } from "./dwgExport";
import { createDrawing } from "../engine/scene/drawing";
import { extractPath, itPrivate, privateJson } from "../testing/privateFixtures";
const tableFixture = privateJson("dwg-tables-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-tables-real.json")];

/**
 * ⛔⛔⛔ **THE REFERENCE APPLICATION'S OWN BYTES FOR DRAFT'S OWN DRAWING — the
 * first oracle for the DWG writer that is not Draft.**
 *
 * `fixtures/dwg/refapp-resaved-draft-sample-AC1032.dwg` is
 * `samples/draft-written-AC1032.dwg` from `70cc1293`, opened in the
 * reference application's 2027 release and written back with `SAVEAS`,
 * `AUDIT` answered *no* first so nothing was repaired. See
 * `fixtures/dwg/PROVENANCE.md`. Every object Draft wrote keeps its handle, so
 * each record can be put beside its re-encoding by the reference application.
 *
 * ## ⚠⚠ WHAT THIS PROVES, AND THE CHAIN IT RESTS ON
 *
 * Records are compared against the COMMITTED SAMPLE, not against a drawing
 * rebuilt here. `dwgExport.test.ts` holds the sample byte-for-byte equal to
 * what `exportDwg` writes today, so the chain is *writer = sample* (that file)
 * and *sample record = the reference application's record* (this one). A
 * second copy of the sample drawing here would be the drift `dwgExport.test.ts`
 * already warns of.
 *
 * ⚠ **A re-save is the reference application re-ENCODING what it READ.** A
 * field it read wrongly and wrote back the same way looks identical here —
 * which is exactly how the linetype defect below survived the round trip
 * untouched. Identity is evidence that the reference application's writer
 * spells a value the way Draft's does; it is not by itself evidence that it
 * UNDERSTOOD the value. The LIST and STYLE readings in `docs/formats/DWG_ACCEPTANCE.md` are
 * that second half.
 *
 * ## What the comparison found, 2026-09-23
 *
 * | record | result |
 * |---|---|
 * | TEXT `DRAFT TEXT`, TEXT `CENTRED` | **byte-identical, CRC included** — the TEXT framing, never before checked against the reference application, is its |
 * | LTYPE `ByBlock`, `ByLayer`, `Continuous` | byte-identical — and AUDIT still objected, because the fault was the CONTROL's order |
 * | MTEXT | identical in every bit except the four extents doubles, which the reference application recomputed |
 * | STYLE `Standard`, `NOTES` | identical but for the font FILE name, which the reference application filled in from the xdata's typeface |
 */

const ORACLE = "fixtures/dwg/refapp-resaved-draft-sample-AC1032.dwg";
const SAMPLE = "samples/draft-written-AC1032.dwg";

interface Obj {
  type: number;
  /** The object's own bytes — preamble to the end of its handle stream. */
  data: Uint8Array;
  /** The same, with §20.2's two CRC bytes after it. */
  withCrc: Uint8Array;
}

/** Every object in a file, by handle. The walk `dwgExport.test.ts` makes. */
function objectsOf(bytes: Uint8Array): Map<number, Obj> {
  const system = readDwgSystemHeader(bytes)!;
  const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
  const sections = readDwgSectionMap(bytes, pages.find((p) => p.number === system.sectionMapId)!.address)!;
  const grab = (name: string) => assembleDwgSection(bytes, pages, sections.find((s) => s.name === name)!)!;
  const objects = grab("AcDb:AcDbObjects");
  const out = new Map<number, Obj>();
  for (const row of readDwgObjectMap(grab("AcDb:Handles"))!) {
    const p = readDwgObjectPreamble(objects.subarray(row.offset, row.offset + 32), 0, true)!;
    const size = Math.floor((p.dataAt - 10) / 8) + p.size;
    out.set(row.handle, {
      type: p.type,
      data: objects.subarray(row.offset, row.offset + size),
      withCrc: objects.subarray(row.offset, row.offset + size + 2),
    });
  }
  return out;
}

function headerOf(bytes: Uint8Array) {
  const system = readDwgSystemHeader(bytes)!;
  const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
  const sections = readDwgSectionMap(bytes, pages.find((p) => p.number === system.sectionMapId)!.address)!;
  return readDwgHeaderSection(
    assembleDwgSection(bytes, pages, sections.find((s) => s.name === "AcDb:Header")!)!,
    "AC1032",
  ).section;
}

/** Every reference in an object's handle stream, as `code:value`. */
function refsOf(data: Uint8Array): string[] {
  const head = new DwgBits(data);
  const size = head.ms();
  const handleStreamBits = head.mc();
  const end = head.position + size * 8;
  const bits = new DwgBits(data);
  bits.position = end - handleStreamBits;
  const out: string[] = [];
  while (end - bits.position >= 8) {
    const r = bits.handle();
    out.push(`${r.code}:${r.value}`);
  }
  return out;
}

/** A table record's name — the first string in its string stream. */
const nameOf = (o: Obj): string => readDwgStringStream(o.data, true)!.tu();

const hex = (a: Uint8Array): string => [...a].map((b) => b.toString(16).padStart(2, "0")).join("");
const bitsOf = (a: Uint8Array): string => [...a].map((b) => b.toString(2).padStart(8, "0")).join("");

const oracleBytes = new Uint8Array(readFileSync(ORACLE));
const oracle = objectsOf(oracleBytes);
const sample = objectsOf(new Uint8Array(readFileSync(SAMPLE)));

describe("⚠ the fixture is the file its provenance names", () => {
  /*
   * ⚠ Re-pinned 2026-10-18 (was `ec46b71c…` as received): the saving account's
   * name was replaced by `user` at the same length and every covering checksum
   * redone — fixtures/dwg/PROVENANCE.md, "The AC1032 saves, anonymised". The
   * objects compared here did not change; Draft imports the file identically.
   */
  it("⛔ sha256 322d9e95…, AC1032, 104,894 bytes", async () => {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", oracleBytes));
    expect(hex(digest)).toBe("322d9e950fcde701a3647236769623aa0494d5ee97dc0e705707f22fd019156e");
    expect(new TextDecoder().decode(oracleBytes.subarray(0, 6))).toBe("AC1032");
    expect(oracleBytes.length).toBe(104_894);
  });

  /**
   * ⚠ Vacuity: every handle compared below must be present in BOTH files with
   * the same type, or a comparison of `undefined` to `undefined` would pass.
   */
  it("⚠ the reference application kept every handle this file compares, with its type", () => {
    const want: [number, number][] = [
      [17, 0x35], [42, 0x35], // STYLE Standard, NOTES
      [20, 0x39], [21, 0x39], [22, 0x39], // LTYPE ByBlock, ByLayer, Continuous
      [5, 0x38], // LTYPE CONTROL
      [49, 0x01], [50, 0x01], // TEXT
      [51, 0x2c], // MTEXT
    ];
    for (const [handle, type] of want) {
      expect(sample.get(handle)?.type, `sample ${handle}`).toBe(type);
      expect(oracle.get(handle)?.type, `reference application ${handle}`).toBe(type);
    }
  });
});

describe("⛔⛔⛔ TEXT — Draft's record IS the reference application's record", () => {
  /**
   * ⛔⛔ **The check `writeDwgText` never had.** There is no TEXT in the 21-file
   * corpus, so its framing — common data, §20.4.3's body, the value in the
   * string stream, `layer, style` in the handle stream — was the
   * specification's word alone. The reference application re-encoded both of
   * Draft's TEXTs to the same bytes, the CRC included: a left TEXT with a
   * rotation, and a centred one with a width factor, an alignment point and the
   * estimated insertion point.
   */
  for (const [handle, value] of [
    [49, "DRAFT TEXT"],
    [50, "CENTRED"],
  ] as const) {
    it(`⛔⛔ ${value} (handle ${handle}) is byte-identical, CRC included`, () => {
      expect(hex(sample.get(handle)!.withCrc)).toBe(hex(oracle.get(handle)!.withCrc));
      // ⚠ Non-vacuity: the bytes compared are the text they claim to be.
      expect(readDwgText(oracle.get(handle)!.data, true, true)!.text.value).toBe(value);
    });
  }

  /**
   * ⚠ **The reference application kept Draft's ESTIMATED insertion point** —
   * 46.528, which is 50 − `estimateTextWidth("CENTRED", 2, 0.8)` / 2 — rather
   * than computing its own from the glyphs. It LISTs the text at its alignment
   * point (50, 5); the stored insertion is not recomputed by a `SAVEAS` alone.
   * So the estimate travels into every copy the reference application saves
   * until the text is edited there.
   */
  it("⚠ the centred TEXT's estimated insertion point survives the reference application's save unchanged", () => {
    const t = readDwgText(oracle.get(50)!.data, true, true)!.text;
    expect(t.alignment).toEqual([50, 5]);
    expect(t.insertion[0]).toBeCloseTo(46.528, 12);
    expect(t.hAlign).toBe(1);
    expect(t.widthFactor).toBe(0.8);
  });
});

describe("⛔⛔ MTEXT — identical but for the extents the reference application recomputes", () => {
  /**
   * The bit ranges of the four extents doubles — the leading pair (height,
   * width) and the R2018 block's transposed pair (width, height) — found by
   * walking §20.4.46 exactly as `writeDwgMTextBody` writes it.
   */
  function extentsRanges(data: Uint8Array): { ranges: [number, number][]; values: number[] } {
    const b = new DwgBits(data);
    readDwgCommonEntity(b, true, true);
    b.bd3(); // insertion
    b.bd3(); // extrusion
    b.bd3(); // x axis
    b.bd(); // rect width
    b.bd(); // rect height
    b.bd(); // text height
    b.bs(); // attachment
    b.bs(); // drawing direction
    const ranges: [number, number][] = [];
    const values: number[] = [];
    const take = () => {
      const from = b.position;
      values.push(b.bd());
      ranges.push([from, b.position]);
    };
    take(); // extents height
    take(); // extents width
    b.bs(); // line spacing style
    b.bd(); // line spacing factor
    b.b(); // unknown bit
    expect(b.bl(), "background flags").toBe(0);
    expect(b.b(), "not annotative").toBe(1);
    b.bs(); // version
    b.b(); // default flag
    b.bl(); // attachment
    b.bd3(); // x axis
    b.bd3(); // insertion
    b.bd(); // rect width
    b.bd(); // rect height
    take(); // extents WIDTH — transposed here
    take(); // extents height
    return { ranges, values };
  }

  const strip = (bits: string, ranges: [number, number][]): string => {
    let out = "";
    let at = 0;
    for (const [from, to] of ranges) {
      out += bits.slice(at, from);
      at = to;
    }
    return out + bits.slice(at);
  };

  it("⛔⛔ every bit outside the four extents doubles is the reference application's", () => {
    const mine = sample.get(51)!.data;
    const theirs = oracle.get(51)!.data;
    const a = extentsRanges(mine);
    const b = extentsRanges(theirs);
    // ⚠ Same positions in both: every field before them is the same width.
    expect(a.ranges).toEqual(b.ranges);
    expect(strip(bitsOf(mine), a.ranges)).toBe(strip(bitsOf(theirs), b.ranges));
    // ⚠ Non-vacuity: the object is the two-line note, and its string is the
    // reference application's.
    expect(readDwgMText(theirs, true, true)!.mtext.text).toBe("FIRST LINE\\PSECOND LINE");
  });

  /**
   * ⛔ **PINNED AS KNOWN-DIFFERENT.** Draft's extents are estimates made without
   * font metrics (`emitText`, item 1). The reference application's are
   * Helvetica Neue's at 3 units, for two lines 0.84 × apart:
   *
   * | | Draft | reference application |
   * |---|---|---|
   * | height | 7.2 = 3 + 4.2 | 7.3987 |
   * | width | 20.46 = 11 × 3 × 0.62 | 27.3908 |
   *
   * ⚠ The WIDTH estimate is 25% SHORT, where `estimateTextWidth` describes
   * itself as a deliberate OVER-estimate — true of mixed-case prose, false of
   * capitals in Helvetica Neue. One record in one font is not a basis for a new
   * ratio, so it is recorded rather than tuned. **The height pitch is right**:
   * the extra 4.2 is exactly one line at factor 0.84, the value the reference
   * application's own LIST reported as "Multiple (0.84x = 4.2000)".
   *
   * ▶ If either Draft number changes, this fails and asks to be re-measured.
   */
  it("⛔ the extents: Draft's estimates, the reference application's recomputation", () => {
    const [draftHeight, draftWidth] = extentsRanges(sample.get(51)!.data).values;
    const [acadHeight, acadWidth] = extentsRanges(oracle.get(51)!.data).values;
    expect(draftHeight).toBeCloseTo(7.2, 12);
    expect(draftWidth).toBeCloseTo(20.46, 12);
    expect(acadHeight).toBeCloseTo(7.398655462184873, 12);
    expect(acadWidth).toBeCloseTo(27.390756302521005, 12);
    // The pitch: the reference application's two-line height less its
    // one-line ink is 4.2.
    expect(acadHeight - draftHeight).toBeLessThan(0.2);
  });
});

describe("⛔⛔ STYLE — the same record, and the reference application names the font file", () => {
  /** Everything a STYLE carries, as `writeDwgStyle` writes it. */
  function styleOf(o: Obj) {
    const b = new DwgBits(o.data);
    b.ms();
    b.mc();
    b.bb();
    b.rc();
    b.handle();
    const eed: string[] = [];
    for (let length = b.bs(); length !== 0; length = b.bs()) {
      const app = b.handle();
      const bytes: number[] = [];
      for (let k = 0; k < length; k++) bytes.push(b.rc());
      eed.push(`${app.code}:${app.value}:${hex(new Uint8Array(bytes))}`);
    }
    const head = { reactors: b.bl(), xdicMissing: b.b(), r2013Bit: b.b() };
    const fields = {
      xrefIndexRaw: b.bs(),
      vertical: b.b(),
      shapeFile: b.b(),
      fixedHeight: b.bd(),
      widthFactor: b.bd(),
      obliqueAngle: b.bd(),
      generation: b.rc(),
      lastHeight: b.bd(),
    };
    const strings = readDwgStringStream(o.data, true)!;
    return {
      eed,
      head,
      fields,
      name: strings.tu(),
      fontName: strings.tu(),
      bigFontName: strings.tu(),
      refs: refsOf(o.data),
    };
  }

  /**
   * ⚠⚠ **The one difference is the reference application resolving the
   * typeface Draft put in the `ACAD` xdata to a FILE, and it is normalisation,
   * not a defect.** Draft writes group 3 empty, which is what the reference
   * application's own `CZ TXT 11x17 H` carries in two corpus drawings (`dxf.ts`'s
   * 2026-09-19 note); the reference application, having found the face, writes
   * its file beside it — the corpus's `swissel.ttf` beside
   * `Swis721 LtEx BT`. **The xdata came back byte-for-byte**, so the typeface
   * and the bold flag were read as written.
   */
  for (const [handle, name, fontFile] of [
    [17, "Standard", "Helvetica Neue.ttf"],
    [42, "NOTES", "Arial Bold.ttf"],
  ] as const) {
    it(`⛔ ${name}: xdata, numbers and references identical; only the font file filled in`, () => {
      const mine = styleOf(sample.get(handle)!);
      const theirs = styleOf(oracle.get(handle)!);
      expect(theirs.eed).toEqual(mine.eed);
      expect(theirs.eed.length, "the typeface xdata is there at all").toBe(1);
      expect(theirs.head).toEqual(mine.head);
      expect(theirs.fields).toEqual(mine.fields);
      expect(theirs.refs).toEqual(mine.refs);
      expect(theirs.name).toBe(name);
      expect(mine.name).toBe(name);
      expect(theirs.bigFontName).toBe(mine.bigFontName);
      expect(mine.fontName).toBe("");
      expect(theirs.fontName).toBe(fontFile);
    });
  }
});

/**
 * ⛔⛔⛔ **THE AUDIT ERRORS: "ByBlock" and "ByLayer" — Special Name Incorrect.**
 *
 * The two LTYPE records were ALREADY byte-identical to the reference
 * application's re-encoding. What was wrong is the LTYPE CONTROL's trailing
 * pair, which is how the reference application decides which record IS the
 * BYBLOCK linetype and which the BYLAYER one: **every real drawing ends it
 * `ByBlock, ByLayer`**, and Draft wrote §20.4.57's sentence — *"ending with
 * BYLAYER and BYBLOCK"* — literally.
 */
describe("⛔⛔⛔ the linetype CONTROL's trailing pair is BYBLOCK then BYLAYER", () => {
  it("⛔ the three LTYPE records were never the fault — the reference application re-encoded them identically", () => {
    for (const handle of [20, 21, 22]) {
      expect(hex(sample.get(handle)!.withCrc), `LTYPE ${handle}`).toBe(hex(oracle.get(handle)!.withCrc));
    }
    expect([20, 21, 22].map((h) => nameOf(oracle.get(h)!))).toEqual(["ByBlock", "ByLayer", "Continuous"]);
  });

  /**
   * ⛔⛔ **The reference application's own SAVEAS records how it read the old
   * order.** It kept the control as Draft wrote it — `ByLayer, ByBlock` — and
   * rewrote §9's header to match its reading of that list: `LTYPE_BYLAYER` now
   * names the record called `ByBlock`, and `LTYPE_BYBLOCK` the one called
   * `ByLayer`. **Draft's
   * header had them right**; the reference application overwrote the header
   * from the control. That is the whole diagnosis, in its own bytes.
   */
  it("⛔⛔ the fixture pins how the reference application read Draft's old order", () => {
    const trailing = refsOf(oracle.get(5)!.data)
      .filter((r) => r.startsWith("3:"))
      .map((r) => nameOf(oracle.get(Number(r.slice(2)))!));
    expect(trailing).toEqual(["ByLayer", "ByBlock"]);
    const header = headerOf(oracleBytes);
    expect(nameOf(oracle.get(header.handles.LTYPE_BYLAYER!.value)!)).toBe("ByBlock");
    expect(nameOf(oracle.get(header.handles.LTYPE_BYBLOCK!.value)!)).toBe("ByLayer");
  });

  /**
   * ⚠ The rule, from the reference application's own drawings: the five LTYPE CONTROLs in
   * `draft-fixtures/dwg-tables-real.json` — AC1024, AC1027 and AC1032 — each resolve
   * their trailing pair to `ByBlock, ByLayer`. (All 21 corpus drawings do,
   * measured 2026-09-23 against the files themselves; five are in the extract, which
   * is private since 2026-10-10 — see `src/testing/privateRoot.ts`.)
   */
  itPrivate("⛔ every real LTYPE CONTROL in the private extract ends ByBlock, ByLayer", PRIVATE, () => {
    interface FixtureFile {
      file: string;
      blob: string;
      items: { handle: number; kind: string; at: number; length: number }[];
    }
    const files = tableFixture as unknown as FixtureFile[];
    const seen: string[] = [];
    for (const f of files) {
      const blob = Uint8Array.from(atob(f.blob), (c) => c.charCodeAt(0));
      const byHandle = new Map(f.items.map((i) => [i.handle, i]));
      const control = f.items.find((i) => i.kind === "LTYPE_CONTROL")!;
      const data = blob.subarray(control.at, control.at + control.length);
      // ⚠ Walked from the data stream's end, as the table tests do: this
      // fixture's items are the object without its CRC.
      const end = dwgDataStreamEnd(data, true)!;
      const head = new DwgBits(data);
      head.ms();
      const handleStreamBits = head.mc();
      const bits = new DwgBits(data);
      bits.position = end + 1;
      const names: string[] = [];
      while (end + 1 + handleStreamBits - bits.position >= 8) {
        const r = bits.handle();
        if (r.code !== 3) continue;
        const item = byHandle.get(r.value)!;
        names.push(readDwgStringStream(blob.subarray(item.at, item.at + item.length), true)!.tu());
      }
      seen.push(`${f.file}: ${names.join(", ")}`);
    }
    expect(seen.length).toBe(5);
    for (const line of seen) expect(line).toMatch(/: ByBlock, ByLayer$/);
  });

  it("⛔⛔ and Draft now writes it that way, with a header that agrees", () => {
    const bytes = exportDwg(createDrawing(), { now: new Date(Date.UTC(2026, 8, 23)) }).bytes!;
    const objects = objectsOf(bytes);
    const control = [...objects.values()].find((o) => o.type === 0x38)!;
    const trailing = refsOf(control.data)
      .filter((r) => r.startsWith("3:"))
      .map((r) => nameOf(objects.get(Number(r.slice(2)))!));
    expect(trailing).toEqual(["ByBlock", "ByLayer"]);
    const header = headerOf(bytes);
    expect(nameOf(objects.get(header.handles.LTYPE_BYBLOCK!.value)!)).toBe("ByBlock");
    expect(nameOf(objects.get(header.handles.LTYPE_BYLAYER!.value)!)).toBe("ByLayer");
    expect(nameOf(objects.get(header.handles.CELTYPE!.value)!)).toBe("ByLayer");
  });
});
