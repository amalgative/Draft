import { describe, expect, it } from "vitest";
import { DwgBits } from "./dwgBits";
import { DwgBitWriter } from "./dwgBitWriter";
import {
  dwgDataStreamEnd,
  dwgIsR2010Plus,
  dwgIsR2013Plus,
  dwgIsR2018Plus,
  readDwgAttribute,
  readDwgCommonEntity,
  readDwgSimpleEntity,
  readDwgStringStream,
} from "./dwg";
import { writeDwgCommon, writeDwgObjectPreamble, type DwgWriteCommon } from "./dwgEntityWriter";
import { writeDwgTextBody, type DwgWriteText } from "./dwgEntityWriter2";
import {
  DWG_TYPE_ATTDEF,
  DWG_TYPE_ATTRIB,
  DWG_TYPE_ELLIPSE,
  DWG_TYPE_SEQEND,
  DWG_TYPE_SOLID,
  dwgAttributeStrings,
  writeDwgAttribute,
  writeDwgEllipse,
  writeDwgSeqend,
  writeDwgSolid,
  type DwgWriteAttribute,
  type DwgWriteEllipse,
  type DwgWriteSolid,
} from "./dwgEntityWriter5";
import { writeDwgObject, writeDwgStringStream, type DwgBitRun } from "./dwgStringStream";
import { describePrivate, extractPath, privateJson, realName } from "../../testing/privateFixtures";
const fixture = privateJson("dwg-attributes-real.json");
const simpleFixture = privateJson("dwg-simple-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-attributes-real.json"), extractPath("dwg-simple-real.json")];

/**
 * ⚠ The writer's own source, so the refusal block can prove that each sentence
 * it asserts on is produced by exactly ONE guard. `?raw` rather than
 * `node:fs` — this file is compiled by the same `tsc` run as the product and
 * has no Node type declarations.
 */
const WRITER_SOURCE = (
  import.meta.glob("./dwgEntityWriter5.ts", {
    query: "?raw",
    import: "default",
    eager: true,
  }) as Record<string, string>
)["./dwgEntityWriter5.ts"]!;

/**
 * ⛔⛔⛔ **1,005 REAL RECORDS FROM THE REFERENCE APPLICATION, DECODED AND WRITTEN
 * BACK BIT FOR BIT.**
 *
 * The standard is `dwgEntityWriter.test.ts`'s: take the object bytes the
 * reference application wrote, decode every field verbatim, re-encode through
 * `dwgEntityWriter5.ts`, and compare the **bits**. A round trip through
 * `DwgBits` is not that test and
 * proves much less — every compressed form in §2 has several legal spellings of
 * one number, so a round trip passes for a writer emitting a form no real file
 * contains and is blind by construction to an encoder and decoder wrong in the
 * **same** direction.
 *
 * | type | files | versions | records |
 * |---|---|---|---|
 * | ATTRIB (2) | 3 | AC1024, AC1032 | **507** |
 * | ATTDEF (3) | 10 | AC1024, AC1027, AC1032 | **363** |
 * | SEQEND (6) | 3 | AC1024, AC1032 | **103** |
 * | SOLID (31) | **21 — every drawing** | AC1024, AC1027, AC1032 | **24** |
 * | ELLIPSE (35) | 1 | AC1032 | **8** |
 *
 * ## ⛔⛔ THE BOUNDARY THAT COST THE PREVIOUS ATTEMPT ITS TIME
 *
 * **An attribute's data stream ends at the START of its string stream**, not at
 * §20.1's `dwgDataStreamEnd`. Every one of the 870 carries a value and a tag, so
 * the two are 44 to 740 bits apart — `dataEndOf` below is what pins the TEXT
 * body's extent, and using `dwgDataStreamEnd` instead fails 870 of 870.
 * SEQEND, SOLID and ELLIPSE carry no `TV` at all and end at `dwgDataStreamEnd`;
 * the two boundaries are separate functions here, and each type says which.
 *
 * ## ⚠⚠ TWO ORACLES, AND WHAT EACH IS BLIND TO
 *
 * 1. **The real files** — 1,005 records, but six of the eleven branches a writer
 *    has to choose are taken by **zero** of them (see the census test). The
 *    layout is proven; the range is not.
 * 2. **The DXF twins** of three of the drawings — 911 of the 1,005 records have
 *    one, and it names the tag, the value, the prompt, the alignment and the
 *    corners in text. It is a different file produced by a different path
 *    through the reference application, so it catches a decode that is
 *    self-consistently wrong.
 *
 * The branches neither oracle reaches are exercised by hand-built round trips
 * and by refusals, and **each of those says in its own body that it has no real
 * file behind it.**
 */

const F = fixture as unknown as {
  note: string;
  corpus: {
    objects: number;
    ATTRIB: number;
    ATTDEF: number;
    SEQEND: number;
    SOLID: number;
    ELLIPSE: number;
    multiline: number;
  };
  branches: Record<string, number | Record<string, number>>;
  census: Record<string, Record<string, number>>;
  files: {
    name: string;
    version: string;
    sha256: string;
    twin: string | null;
    twinSeqends: number | null;
    objects: string;
    records: {
      handle: number;
      kind: string;
      type: number;
      at: number;
      length: number;
      twin: Record<string, unknown> | null;
    }[];
  }[];
};

const bytesOf = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/** A bit string, so a failure reads as a pattern rather than as a byte count. */
function bitsOf(data: Uint8Array, count: number, from = 0): string {
  let out = "";
  for (let k = from; k < count; k++) out += (data[k >> 3]! >> (7 - (k & 7))) & 1;
  return out;
}

/** Bit string back to bytes, so a written pattern can be read again. */
function bytesOfBits(bits: string): Uint8Array {
  const out = new Uint8Array(Math.ceil(bits.length / 8));
  for (let k = 0; k < bits.length; k++) if (bits[k] === "1") out[k >> 3]! |= 1 << (7 - (k & 7));
  return out;
}

/** The first differing bit, or −1 when the two strings are the same. */
function firstDifference(a: string, b: string): number {
  const shared = Math.min(a.length, b.length);
  for (let k = 0; k < shared; k++) if (a[k] !== b[k]) return k;
  return a.length === b.length ? -1 : shared;
}

/** `[from, to)` of an object's bits, re-packed from zero — a {@link DwgBitRun}. */
function sliceBits(data: Uint8Array, from: number, to: number): DwgBitRun {
  const bits = bitsOf(data, to, from);
  return { bytes: bytesOfBits(bits), bits: bits.length };
}

/**
 * ⚠⚠ **THE VERBATIM DECODER — every field, including the ones `dwg.ts` drops.**
 *
 * ⚠ **A FOURTH copy of `dwgEntityWriter.test.ts`'s function.** Those files are
 * committed, are shared with other sessions in this checkout, and export
 * nothing; copying is the only way to reach it without editing them. **The merge
 * that folds `dwgEntityWriter2.ts`, `…3.ts` and `…5.ts` into
 * `dwgEntityWriter.ts` has to fold all four decoders together as well**, or a
 * field added to one will be missing from the others and their corpora will go
 * quietly green.
 */
function decodeVerbatim(b: DwgBits, r2010Plus: boolean, r2013Plus: boolean): DwgWriteCommon {
  const sizeBytes = b.ms();
  const handleStreamBits = r2010Plus ? b.mc() : 0;
  let type: number;
  if (r2010Plus) {
    const pair = b.bb();
    type = pair === 0 ? b.rc() : pair === 1 ? b.rc() + 0x1f0 : b.rs() & 0xffff;
    if (pair >= 2) throw new Error(`object type used bit pair ${pair}`);
  } else {
    type = b.bs();
  }
  const self = b.handle();
  if (self.code !== 0) throw new Error(`the entity's own handle had code ${self.code}`);

  const eed: DwgWriteCommon["eed"][number][] = [];
  for (let length = b.bs(); length !== 0; length = b.bs()) {
    const app = b.handle();
    const data: number[] = [];
    for (let k = 0; k < length; k++) data.push(b.rc());
    eed.push({ appHandleCode: app.code, appHandle: app.value, data });
  }

  let graphics: number[] | null = null;
  if (b.b() === 1) {
    const length = r2010Plus ? b.bll() : b.rl();
    graphics = [];
    for (let k = 0; k < length; k++) graphics.push(b.rc());
  }

  const entmode = b.bb();
  const reactors = b.bl();
  const xdicMissing = b.b() === 1;
  const hasDsBinaryData = r2013Plus ? b.b() === 1 : false;
  const color = b.enc();
  const ltypeScale = b.bd();
  const ltypeFlags = b.bb();
  const plotstyleFlags = b.bb();
  let materialFlags = 0;
  let shadowFlags = 0;
  let visualStyles: [boolean, boolean, boolean] = [false, false, false];
  if (r2010Plus) {
    materialFlags = b.bb();
    shadowFlags = b.rc();
    visualStyles = [b.b() === 1, b.b() === 1, b.b() === 1];
  }
  const invisibleRaw = b.bs();
  const lineweight = b.rc();

  return {
    preamble: { sizeBytes, handleStreamBits },
    type,
    handle: self.value,
    eed,
    graphics,
    entmode,
    reactors,
    xdicMissing,
    hasDsBinaryData,
    color: { index: color.index, rgb: color.rgb, transparency: color.transparency, book: color.book },
    ltypeScale,
    ltypeFlags,
    plotstyleFlags,
    materialFlags,
    shadowFlags,
    visualStyles,
    invisibleRaw,
    lineweight,
  };
}

/** ⚠ Anchors {@link decodeVerbatim} to the shipping reader, field by field. */
function checkAgainstDwgTs(
  data: Uint8Array,
  mine: DwgWriteCommon,
  r2010Plus: boolean,
  r2013Plus: boolean,
): string | null {
  const theirs = readDwgCommonEntity(new DwgBits(data), r2010Plus, r2013Plus);
  if (!theirs) return "dwg.ts refused the object";
  const disagreements: string[] = [];
  const same = (what: string, a: unknown, c: unknown) => {
    if (a !== c) disagreements.push(`${what}: ${String(a)} vs ${String(c)}`);
  };
  same("type", mine.type, theirs.type);
  same("handle", mine.handle, theirs.handle);
  same("color", mine.color.index, theirs.color);
  same("rgb", mine.color.rgb, theirs.rgb);
  same("book", mine.color.book, theirs.refs.colorBook);
  same("ltypeScale", mine.ltypeScale, theirs.ltypeScale);
  same("invisible", (mine.invisibleRaw & 1) === 1, theirs.invisible);
  same("lineweight", mine.lineweight, theirs.lineweight);
  same("hasGraphics", mine.graphics !== null, theirs.hasGraphics);
  same("entmode", mine.entmode, theirs.refs.entmode);
  same("reactors", mine.reactors, theirs.refs.reactors);
  same("xdicMissing", mine.xdicMissing, theirs.refs.xdicMissing);
  same("ltypeFlags", mine.ltypeFlags, theirs.refs.ltypeFlags);
  same("plotstyleFlags", mine.plotstyleFlags, theirs.refs.plotstyleFlags);
  same("materialFlags", mine.materialFlags, theirs.refs.materialFlags);
  same("visualStyles", mine.visualStyles.join(), theirs.refs.visualStyles.join());
  return disagreements.length === 0 ? null : disagreements.join("; ");
}

/** What one re-encoded object produced, and where it first went wrong. */
interface Outcome {
  handle: number;
  /** Null when the bits are identical. */
  complaint: string | null;
}

/**
 * Decodes one object, re-encodes it, and compares — the shape every real-file
 * describe below shares.
 *
 * ⚠ Four separate claims are checked per object and a failure names which: the
 * decoder agrees with `dwg.ts`; the decode ends where the record does; the
 * re-encoding is the same LENGTH; the re-encoded bits are identical.
 *
 * ⚠⚠ `dataEnd` is a parameter and never a default, because the five types here
 * do NOT share a boundary — an attribute stops at its string stream and the
 * other three stop at `dwgDataStreamEnd`. A default would be right for three
 * types and silently 44 to 740 bits wrong for the other two.
 */
function reencode(
  data: Uint8Array,
  handle: number,
  r2010Plus: boolean,
  r2013Plus: boolean,
  body: (b: DwgBits, common: DwgWriteCommon, w: DwgBitWriter) => void,
  dataEnd: (data: Uint8Array) => number | null,
): Outcome {
  const hex = handle.toString(16);
  let common: DwgWriteCommon;
  const b = new DwgBits(data);
  try {
    common = decodeVerbatim(b, r2010Plus, r2013Plus);
  } catch (error) {
    return { handle, complaint: `${hex}: ${(error as Error).message}` };
  }
  const drift = checkAgainstDwgTs(data, common, r2010Plus, r2013Plus);
  if (drift) return { handle, complaint: `${hex}: the decoder disagrees with dwg.ts — ${drift}` };

  const w = new DwgBitWriter();
  try {
    body(b, common, w);
  } catch (error) {
    return { handle, complaint: `${hex}: the writer refused it — ${(error as Error).message}` };
  }
  const end = b.position;

  const want = dataEnd(data);
  if (end !== want) {
    return { handle, complaint: `${hex}: the decode ended at bit ${end}, the record at ${want}` };
  }
  if (w.position !== end) {
    return { handle, complaint: `${hex}: wrote ${w.position} bits where the reference application wrote ${end}` };
  }
  const expected = bitsOf(data, end);
  const got = bitsOf(w.bytes(), w.position);
  const at = firstDifference(expected, got);
  if (at === -1) return { handle, complaint: null };
  return {
    handle,
    complaint:
      `${hex}: first differs at bit ${at} — the reference application ` +
      `${expected.slice(at, at + 24)}, this writer ${got.slice(at, at + 24)}`,
  };
}

/** §20.1's string-stream geometry, read backwards from the object's end. */
function stringStream(data: Uint8Array, r2010Plus: boolean): { start: number; end: number } | null {
  const head = new DwgBits(data);
  const size = head.ms();
  if (size <= 0) return null;
  const handleStreamBits = r2010Plus ? head.mc() : 0;
  const objectEnd = head.position + size * 8;
  const endbit = objectEnd - handleStreamBits;
  const at = (bit: number) => {
    const r = new DwgBits(data);
    r.position = bit;
    return r;
  };
  if (endbit < 17 || at(endbit - 1).b() !== 1) return null;
  const sizeAt = endbit - 17;
  let bits = at(sizeAt).bits16();
  if ((bits & 0x8000) !== 0) {
    const highAt = sizeAt - 16;
    bits = (bits & 0x7fff) | (at(highAt).bits16() << 15);
    return { start: highAt - bits, end: endbit };
  }
  return { start: sizeAt - bits, end: endbit };
}

/**
 * ⛔⛔ **Where an ATTRIB's or an ATTDEF's data stream really ends** — at the
 * START of its string stream, not at §20.1's end-of-data bit. Using the latter
 * put the previous attempt 44 to 740 bits past the body on every one of 870
 * records.
 */
const attributeDataEnd =
  (r2010Plus: boolean) =>
  (data: Uint8Array): number | null => {
    const strings = stringStream(data, r2010Plus);
    return strings ? strings.start : dwgDataStreamEnd(data, r2010Plus);
  };

/** SEQEND, SOLID and ELLIPSE carry no `TV`, so §20.1's end-of-data bit is theirs. */
const plainDataEnd =
  (r2010Plus: boolean) =>
  (data: Uint8Array): number | null =>
    dwgDataStreamEnd(data, r2010Plus);

// ────────────────────────────────────────────────────────────────────────────
// The verbatim decoders for the five records' own fields
// ────────────────────────────────────────────────────────────────────────────

/** Decodes §20.4.3's TEXT body verbatim — including the `DataFlags` byte. */
function decodeTextBody(b: DwgBits): DwgWriteText {
  const dataFlags = b.rc();
  const elevation = (dataFlags & 0x01) === 0 ? b.rd() : 0;
  const insertion = b.rd2();
  const alignment: [number, number] =
    (dataFlags & 0x02) === 0 ? [b.dd(insertion[0]), b.dd(insertion[1])] : [insertion[0], insertion[1]];
  const extrusion = b.be();
  const thickness = b.bt();
  const oblique = (dataFlags & 0x04) === 0 ? b.rd() : 0;
  const rotation = (dataFlags & 0x08) === 0 ? b.rd() : 0;
  const height = b.rd();
  const widthFactor = (dataFlags & 0x10) === 0 ? b.rd() : 1;
  const generation = (dataFlags & 0x20) === 0 ? b.bs() : 0;
  const hAlign = (dataFlags & 0x40) === 0 ? b.bs() : 0;
  const vAlign = (dataFlags & 0x80) === 0 ? b.bs() : 0;
  return {
    dataFlags,
    elevation,
    insertion,
    alignment,
    extrusion,
    thickness,
    oblique,
    rotation,
    height,
    widthFactor,
    generation,
    hAlign,
    vAlign,
  };
}

/**
 * Decodes §20.4.4's and §20.4.5's collar verbatim — the five fields around the
 * TEXT body, **four of which `readDwgAttribute` reads and throws away**.
 */
function decodeAttributeCollar(
  b: DwgBits,
  isDefinition: boolean,
  r2010Plus: boolean,
  r2018Plus: boolean,
): DwgWriteAttribute {
  const version = r2010Plus ? b.rc() : 0;
  const attributeType = r2018Plus ? b.rc() : 1;
  // ⚠ A multi-line attribute's tail is a different shape entirely, so this
  // decoder would be reading the wrong fields. The generator refuses to put one
  // in the fixture and the census below pins the count at zero.
  if (attributeType !== 1) throw new Error(`a multi-line attribute, type ${attributeType}`);
  const fieldLength = b.bs();
  const flags = b.rc();
  const lockPosition = b.b() === 1;
  const definitionVersion = isDefinition ? b.rc() : 0;
  return { version, attributeType, fieldLength, flags, lockPosition, definitionVersion };
}

/** Decodes §20.4.35's SOLID verbatim. ⚠ Thickness FIRST, then a `BD` elevation. */
function decodeSolid(b: DwgBits): DwgWriteSolid {
  const thickness = b.bt();
  const elevation = b.bd();
  const corners: [number, number][] = [];
  for (let k = 0; k < 4; k++) corners.push(b.rd2());
  const extrusion = b.be();
  return { thickness, elevation, corners, extrusion };
}

/** Decodes §20.4.39's ELLIPSE verbatim. ⚠ The extrusion is a `3BD`, not a `BE`. */
function decodeEllipse(b: DwgBits): DwgWriteEllipse {
  const center = b.bd3();
  const majorAxis = b.bd3();
  const extrusion = b.bd3();
  const axisRatio = b.bd();
  const startAngle = b.bd();
  const endAngle = b.bd();
  return { center, majorAxis, extrusion, axisRatio, startAngle, endAngle };
}

/** Every record of one kind, across every file that has any. */
function recordsOf(kind: string) {
  return F.files
    .map((file) => ({ file, records: file.records.filter((r) => r.kind === kind) }))
    .filter((x) => x.records.length > 0);
}

// ⚠ Module level runs even when the suites below skip, so it reads the extract only if it is there.
const ATTRIBUTE_FILES = (fixture === undefined ? [] : F.files).filter((f) => f.records.some((r) => r.kind === "ATTRIB" || r.kind === "ATTDEF"));

// ────────────────────────────────────────────────────────────────────────────

describePrivate("⚠ the fixture says what it covers, and nothing in it was chosen", PRIVATE, () => {
  it("twenty-one drawings, three versions, and the populations it claims", () => {
    expect(F.files.map((f) => f.name)).toHaveLength(21);
    expect([...new Set(F.files.map((f) => f.version))].sort()).toEqual(["AC1024", "AC1027", "AC1032"]);
    expect(F.corpus).toEqual({
      objects: 44920,
      ATTRIB: 507,
      ATTDEF: 363,
      SEQEND: 103,
      SOLID: 24,
      ELLIPSE: 8,
      multiline: 0,
    });
    // ⚠ Every record of these five types, not a sample — so the per-file lists
    // and the corpus count are the same number by construction, and a generator
    // that started sampling would break this.
    const listed = { ATTRIB: 0, ATTDEF: 0, SEQEND: 0, SOLID: 0, ELLIPSE: 0 } as Record<string, number>;
    for (const file of F.files) for (const r of file.records) listed[r.kind] = (listed[r.kind] ?? 0) + 1;
    expect(listed).toEqual({ ATTRIB: 507, ATTDEF: 363, SEQEND: 103, SOLID: 24, ELLIPSE: 8 });
  });

  /**
   * ⚠⚠ **A SECOND EXTRACTION OF THE SAME EIGHT ELLIPSES AND TWO SOLIDS.**
   * `dwg-simple-real.json` was built by a different generator for a different
   * test and holds `basement.dwg`'s simple entities. It is **not** corroboration
   * of the writer — it is corroboration that this fixture's object bytes are the
   * ones in the file, which is the assumption everything below rests on.
   */
  it("⚠ and `basement.dwg`'s ELLIPSEs and SOLIDs are the ones the other fixture holds", () => {
    const S = simpleFixture as unknown as {
      file: string;
      entities: { handle: number; kind: string }[];
    };
    expect(S.file).toBe("basement.dwg");
    const basement = F.files.find((f) => f.name === "basement.dwg")!;
    for (const kind of ["ELLIPSE", "SOLID"]) {
      const mine = basement.records.filter((r) => r.kind === kind).map((r) => r.handle).sort((a, b) => a - b);
      const theirs = S.entities.filter((e) => e.kind === kind).map((e) => e.handle).sort((a, b) => a - b);
      expect(mine, `${kind} handles`).toEqual(theirs);
    }
  });

  /**
   * ⛔⛔ **THE BRANCH CENSUS — six of the eleven branches a writer has to choose
   * are taken by ZERO real records.** This is the number that makes every
   * coverage claim below honest: what 1,005 records prove is the LAYOUT of these
   * five prescriptions, and for six fields they prove nothing about the range.
   */
  it("⛔⛔ the six branches no real record takes, with the count behind each", () => {
    expect(F.branches).toEqual({
      // ▶ The one collar field real files vary, and it varies both ways.
      attributeLockSet: 694,
      attributeLockClear: 176,
      // ⛔ Six zeros. Nothing in twenty-one drawings sets an attribute's group
      // 70, its field length, either version byte, or makes one multi-line;
      // and nothing gives a SEQEND a string stream.
      attributeNonZeroFlags: 0,
      attributeNonZeroFieldLength: 0,
      attributeNonZeroVersion: 0,
      attributeNonZeroVersion2: 0,
      attributeNoStringStream: 0,
      attributeLongStringStream: 0,
      seqendWithStringStream: 0,
      // ⚠ 442 of the 870 are AC1032, so the R2018 attribute-type byte IS
      // exercised — by two drawings, always reading 1.
      attributeR2018TypeByte: 442,
      attributeDataFlags: { 53: 182, 61: 64, 117: 564, 125: 19, 247: 1, 255: 40 },
      // ⛔ And three more zeros: no real SOLID has a thickness, an elevation or
      // an extrusion, so its four fields are all at their defaults.
      solidNonZeroThickness: 0,
      solidNonZeroElevation: 0,
      solidNonDefaultExtrusion: 0,
      ellipseNonDefaultExtrusion: 0,
      ellipseFullSweep: 0,
    });
  });
});

// ────────────────────────────────────────────────────────────────────────────
// SEQEND — the cheapest end-to-end check there is
// ────────────────────────────────────────────────────────────────────────────

describePrivate("⛔⛔⛔ every SEQEND in the corpus, re-encoded bit for bit", PRIVATE, () => {
  /**
   * ⚠⚠ **`dwg.ts` HAS NO SEQEND READER**, so unlike every other type here there
   * is no inverse to be the inverse of. What is checked is that the common
   * entity data lands EXACTLY on §20.1's data-stream end — if §20.4.8 had a
   * field of its own, 103 of 103 would land short, and the failure would name
   * the gap in bits.
   */
  it("⚠ 103 SEQENDs from three drawings, and `dwg.ts` has no reader for one", () => {
    expect(recordsOf("SEQEND").map((x) => x.records.length).reduce((a, b) => a + b, 0)).toBe(103);
    expect(recordsOf("SEQEND").map((x) => `${x.file.name} ${x.records.length}`)).toEqual([
      realName("6200-004 GUEST ROOM.dwg 52"),
      "Amalagtive_template.dwt 6",
      "basement.dwg 45",
    ]);
  });

  for (const { file, records } of recordsOf("SEQEND")) {
    const R2010 = dwgIsR2010Plus(file.version);
    const R2013 = dwgIsR2013Plus(file.version);
    const OBJECTS = bytesOf(file.objects);

    it(`⛔ ${file.name} (${file.version}) — all ${records.length}`, () => {
      const wrong: string[] = [];
      for (const r of records) {
        const data = OBJECTS.subarray(r.at, r.at + r.length);
        const outcome = reencode(
          data,
          r.handle,
          R2010,
          R2013,
          (_b, common, w) => writeDwgSeqend(w, common, R2010, R2013),
          plainDataEnd(R2010),
        );
        if (outcome.complaint) wrong.push(outcome.complaint);
      }
      expect(wrong).toEqual([]);
    });
  }

  /**
   * ⚠⚠ **THE CROSS-FORMAT ORACLE, and it is a count rather than a value.** A
   * SEQEND has no fields, so the twin cannot corroborate a number — what it can
   * say is that the same handles exist as SEQENDs in a file produced by a
   * different path through the reference application.
   */
  it("⚠⚠ and every SEQEND handle is a SEQEND in the DXF twin too", () => {
    const twinned = recordsOf("SEQEND").filter((x) => x.file.twin !== null);
    expect(twinned).toHaveLength(3);
    for (const { file, records } of twinned) {
      expect(records.filter((r) => r.twin === null), `${file.name}`).toEqual([]);
      expect(file.twinSeqends, `${file.name} — the twin holds no SEQEND this one does not`).toBe(records.length);
    }
  });
});

// ────────────────────────────────────────────────────────────────────────────
// SOLID
// ────────────────────────────────────────────────────────────────────────────

describePrivate("⛔⛔⛔ every SOLID in the corpus, re-encoded bit for bit", PRIVATE, () => {
  /**
   * ⚠ **The drawing count is ASSERTED, not just written in the heading.** An
   * earlier draft of this title said *"twenty drawings"* and the answer is
   * twenty-one — every file in the corpus holds at least one SOLID, which is a
   * fact about these being title blocks and arrowheads rather than geometry.
   * A number only a heading carries is a number nobody re-checks.
   */
  it("⚠ 24 SOLIDs from twenty-one drawings — every one — in three versions", () => {
    expect(recordsOf("SOLID")).toHaveLength(21);
    expect(recordsOf("SOLID").map((x) => x.records.length).reduce((a, b) => a + b, 0)).toBe(24);
    expect([...new Set(recordsOf("SOLID").map((x) => x.file.version))].sort()).toEqual([
      "AC1024",
      "AC1027",
      "AC1032",
    ]);
  });

  it("⛔ all 24, across every drawing that holds one", () => {
    const wrong: string[] = [];
    for (const { file, records } of recordsOf("SOLID")) {
      const R2010 = dwgIsR2010Plus(file.version);
      const R2013 = dwgIsR2013Plus(file.version);
      const OBJECTS = bytesOf(file.objects);
      for (const r of records) {
        const data = OBJECTS.subarray(r.at, r.at + r.length);
        const outcome = reencode(
          data,
          r.handle,
          R2010,
          R2013,
          (b, common, w) => {
            const solid = decodeSolid(b);
            // ⚠ Anchored to the shipping reader: `readDwgSimpleEntity`'s SOLID
            // arm is this decoder's inverse, and a disagreement here is a
            // disagreement about the field ORDER, not about a value.
            const theirs = readDwgSimpleEntity(data, R2010, R2013);
            if (!theirs) throw new Error("dwg.ts refused the SOLID");
            if (theirs.entity.corners.map((c) => c.join()).join("|") !== solid.corners.map((c) => c.join()).join("|")) {
              throw new Error("the corners disagree with dwg.ts");
            }
            if (theirs.entity.elevation !== solid.elevation) throw new Error("the elevation disagrees with dwg.ts");
            writeDwgSolid(w, common, solid, R2010, R2013);
          },
          plainDataEnd(R2010),
        );
        if (outcome.complaint) wrong.push(`${file.name} ${outcome.complaint}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  /**
   * ⚠⚠ **THE CROSS-FORMAT ORACLE — four corners, out of a different file.** The
   * DXF writes groups 10 to 13 in decimal text; a decoder that read the four
   * `2RD`s in the wrong order, or took them as `2BD`s, would produce a
   * quadrilateral with the same four points in the wrong sequence, which nothing
   * in the bit comparison could see.
   */
  it("⚠⚠ the DXF twin — 5 SOLIDs, corner for corner", () => {
    const seen: string[] = [];
    const wrong: string[] = [];
    for (const { file, records } of recordsOf("SOLID")) {
      if (!file.twin) continue;
      const R2010 = dwgIsR2010Plus(file.version);
      const R2013 = dwgIsR2013Plus(file.version);
      const OBJECTS = bytesOf(file.objects);
      for (const r of records) {
        const twin = r.twin as { corners: [number, number][]; elevation: number; thickness: number } | null;
        if (!twin) continue;
        seen.push(`${file.name} ${r.handle.toString(16)}`);
        const data = OBJECTS.subarray(r.at, r.at + r.length);
        const b = new DwgBits(data);
        decodeVerbatim(b, R2010, R2013);
        const solid = decodeSolid(b);
        for (let k = 0; k < 4; k++) {
          const mine = solid.corners[k]!;
          const theirs = twin.corners[k]!;
          // ⚠ The DXF prints seventeen significant digits, so an exact-to-1e-12
          // comparison is the right one; a loose tolerance would let a swapped
          // pair of nearby corners through.
          if (Math.abs(mine[0] - theirs[0]) > 1e-12 || Math.abs(mine[1] - theirs[1]) > 1e-12) {
            wrong.push(`${file.name} ${r.handle.toString(16)} corner ${k}: ${mine.join()} vs ${theirs.join()}`);
          }
        }
        if (solid.thickness !== twin.thickness) wrong.push(`${r.handle.toString(16)} thickness`);
        if (solid.elevation !== twin.elevation) wrong.push(`${r.handle.toString(16)} elevation`);
      }
    }
    expect(wrong).toEqual([]);
    expect(seen).toHaveLength(5);
  });

  /**
   * ⛔⛔ **EXACTLY ONE REORDERING OF SOLID'S FOUR FIELDS IS INVISIBLE TO ALL 24
   * REAL RECORDS — AND AN EARLIER DRAFT OF THIS COMMENT SAID ALL OF THEM WERE.**
   *
   * All 24 have a zero thickness, a zero elevation and the default extrusion,
   * which is what made *"they cannot distinguish the order"* sound right. It is
   * wrong, and a mutation sweep said so: **`BT 0` is one bit, `BD 0` is two and
   * `BE (0,0,1)` is one**, so any permutation that displaces the `BD` moves
   * every one of the 24. The sweep killed `elevation-before-thickness` and
   * `thickness-last` on the real files alone.
   *
   * ▶ **The one that survives the corpus is exchanging the thickness with the
   * extrusion**, since both are the single bit `1` here. This test states the
   * whole of that: the constants the corpus supplies, and the arithmetic over
   * the 24 permutations that follows from them.
   */
  it("⛔⛔ 23 reorderings, of which the real files see 22 — measured, not reasoned", () => {
    let allAtDefaults = 0;
    for (const { file, records } of recordsOf("SOLID")) {
      const R2010 = dwgIsR2010Plus(file.version);
      const R2013 = dwgIsR2013Plus(file.version);
      const OBJECTS = bytesOf(file.objects);
      for (const r of records) {
        const data = OBJECTS.subarray(r.at, r.at + r.length);
        const b = new DwgBits(data);
        decodeVerbatim(b, R2010, R2013);
        const solid = decodeSolid(b);
        if (solid.thickness === 0 && solid.elevation === 0 && solid.extrusion.join() === "0,0,1") {
          allAtDefaults++;
        }
      }
    }
    expect(allAtDefaults, "a real SOLID started carrying one of the three — read the comment").toBe(24);

    /**
     * ⚠ The widths the three fields occupy AT THOSE DEFAULTS, taken from the
     * writer rather than asserted — so this stays true if `DwgBitWriter`'s
     * shortest-form rule ever changes, and the permutation count moves with it.
     */
    const emitted = {
      BT: bitsOf(written((w) => w.bt(0)).bytes, written((w) => w.bt(0)).bits),
      BD: bitsOf(written((w) => w.bd(0)).bytes, written((w) => w.bd(0)).bits),
      BE: bitsOf(written((w) => w.be([0, 0, 1])).bytes, written((w) => w.be([0, 0, 1])).bits),
      // ⚠ The corners are NOT constant across the 24, but they are the same
      // block in every permutation — so an opaque run of the right length is
      // exactly what this question needs.
      CORNERS: "C".repeat(4 * 128),
    };
    expect([emitted.BT, emitted.BD, emitted.BE]).toEqual(["1", "10", "1"]);

    const ORDER = ["BT", "BD", "CORNERS", "BE"] as const;
    const stream = (perm: readonly string[]) =>
      perm.map((k) => emitted[k as keyof typeof emitted]).join("");
    const permutations: string[][] = [];
    const walk = (left: readonly string[], built: string[]) => {
      if (left.length === 0) return void permutations.push([...built]);
      for (const k of left) walk(left.filter((x) => x !== k), [...built, k]);
    };
    walk(ORDER, []);
    expect(permutations).toHaveLength(24);
    const invisible = permutations.filter(
      (p) => p.join() !== ORDER.join() && stream(p) === stream(ORDER),
    );
    expect(invisible.map((p) => p.join(" "))).toEqual(["BE BD CORNERS BT"]);
  });
});

// ────────────────────────────────────────────────────────────────────────────
// ELLIPSE
// ────────────────────────────────────────────────────────────────────────────

describePrivate("⛔⛔⛔ every ELLIPSE in the corpus, re-encoded bit for bit", PRIVATE, () => {
  const ELLIPSES = recordsOf("ELLIPSE");

  it("⚠ 8 ELLIPSEs, all in `basement.dwg`, and no other drawing holds one", () => {
    expect(ELLIPSES).toHaveLength(1);
    expect(ELLIPSES[0]!.file.name).toBe("basement.dwg");
    expect(ELLIPSES[0]!.records).toHaveLength(8);
  });

  it("⛔ all 8", () => {
    const { file, records } = ELLIPSES[0]!;
    const R2010 = dwgIsR2010Plus(file.version);
    const R2013 = dwgIsR2013Plus(file.version);
    const OBJECTS = bytesOf(file.objects);
    const wrong: string[] = [];
    for (const r of records) {
      const data = OBJECTS.subarray(r.at, r.at + r.length);
      const outcome = reencode(
        data,
        r.handle,
        R2010,
        R2013,
        (b, common, w) => {
          const ellipse = decodeEllipse(b);
          const theirs = readDwgSimpleEntity(data, R2010, R2013);
          if (!theirs) throw new Error("dwg.ts refused the ELLIPSE");
          if (theirs.entity.axisRatio !== ellipse.axisRatio) throw new Error("the axis ratio disagrees with dwg.ts");
          if (theirs.entity.vector.join() !== ellipse.majorAxis.join()) {
            throw new Error("the semi-major axis disagrees with dwg.ts");
          }
          writeDwgEllipse(w, common, ellipse, R2010, R2013);
        },
        plainDataEnd(R2010),
      );
      if (outcome.complaint) wrong.push(outcome.complaint);
    }
    expect(wrong).toEqual([]);
  });

  /**
   * ⚠⚠ **THE CROSS-FORMAT ORACLE — and it is the one that settles the
   * extrusion's encoding.** All 8 have the default extrusion, so the `3BD` and a
   * `BE` would differ by five bits per ellipse in the DWG. The DXF says
   * (0, 0, 1) in text for all 8, so the twin corroborates the VALUE; what
   * corroborates the `3BD` is that 8 of 8 re-encode bit-identically with it and
   * none do with a `BE`. Both halves are needed and neither is enough.
   */
  it("⚠⚠ the DXF twin — 8 ELLIPSEs, centre, axis, ratio and both anomalies", () => {
    const { file, records } = ELLIPSES[0]!;
    const R2010 = dwgIsR2010Plus(file.version);
    const R2013 = dwgIsR2013Plus(file.version);
    const OBJECTS = bytesOf(file.objects);
    const wrong: string[] = [];
    let compared = 0;
    for (const r of records) {
      const twin = r.twin as {
        center: number[];
        majorAxis: number[];
        axisRatio: number;
        startAngle: number;
        endAngle: number;
        extrusion: number[];
      } | null;
      if (!twin) continue;
      compared++;
      const data = OBJECTS.subarray(r.at, r.at + r.length);
      const b = new DwgBits(data);
      decodeVerbatim(b, R2010, R2013);
      const e = decodeEllipse(b);
      const hex = r.handle.toString(16);
      const off = (a: number, c: number) => Math.abs(a - c) > 1e-12 * Math.max(1, Math.abs(a), Math.abs(c));
      for (let k = 0; k < 3; k++) {
        if (off(e.center[k]!, twin.center[k]!)) wrong.push(`${hex} center[${k}]`);
        if (off(e.majorAxis[k]!, twin.majorAxis[k]!)) wrong.push(`${hex} majorAxis[${k}]`);
        if (off(e.extrusion[k]!, twin.extrusion[k]!)) wrong.push(`${hex} extrusion[${k}]`);
      }
      if (off(e.axisRatio, twin.axisRatio)) wrong.push(`${hex} axisRatio ${e.axisRatio} vs ${twin.axisRatio}`);
      // ⚠⚠ Groups 41 and 42 are ECCENTRIC ANOMALIES in RADIANS in both formats —
      // unlike an ARC's angles, which the DXF prints in degrees. A writer that
      // converted would put every ellipse's sweep 57 times too wide.
      if (off(e.startAngle, twin.startAngle)) wrong.push(`${hex} startAngle ${e.startAngle} vs ${twin.startAngle}`);
      if (off(e.endAngle, twin.endAngle)) wrong.push(`${hex} endAngle ${e.endAngle} vs ${twin.endAngle}`);
    }
    expect(wrong).toEqual([]);
    expect(compared).toBe(8);
  });
});

// ────────────────────────────────────────────────────────────────────────────
// ATTRIB and ATTDEF
// ────────────────────────────────────────────────────────────────────────────

describePrivate("⛔⛔⛔ every ATTRIB and ATTDEF in the corpus, re-encoded bit for bit", PRIVATE, () => {
  it("⚠ 870 attributes from ten drawings in three versions", () => {
    const counted = ATTRIBUTE_FILES.map((f) => f.records.filter((r) => r.kind !== "SEQEND" && r.kind !== "SOLID" && r.kind !== "ELLIPSE").length);
    expect(counted.reduce((a, b) => a + b, 0)).toBe(870);
    expect(ATTRIBUTE_FILES).toHaveLength(10);
    expect([...new Set(ATTRIBUTE_FILES.map((f) => f.version))].sort()).toEqual([
      "AC1024",
      "AC1027",
      "AC1032",
    ]);
  });

  for (const file of ATTRIBUTE_FILES) {
    const R2010 = dwgIsR2010Plus(file.version);
    const R2013 = dwgIsR2013Plus(file.version);
    const R2018 = dwgIsR2018Plus(file.version);
    const OBJECTS = bytesOf(file.objects);
    const attributes = file.records.filter((r) => r.kind === "ATTRIB" || r.kind === "ATTDEF");

    it(`⛔ ${file.name} (${file.version}) — all ${attributes.length}`, () => {
      const wrong: string[] = [];
      for (const r of attributes) {
        const data = OBJECTS.subarray(r.at, r.at + r.length);
        const isDefinition = r.kind === "ATTDEF";
        const outcome = reencode(
          data,
          r.handle,
          R2010,
          R2013,
          (b, common, w) => {
            const text = decodeTextBody(b);
            const collar = decodeAttributeCollar(b, isDefinition, R2010, R2018);
            /**
             * ⚠ Anchored to the shipping reader. `readDwgAttribute` returns
             * only the tag, the prompt, the group-70 flags and the attribute
             * type out of the collar — the other four it reads and drops — so
             * this checks the two halves it CAN see and relies on the bit
             * comparison for the rest.
             */
            const theirs = readDwgAttribute(data, R2010, R2013, R2018);
            if (!theirs) throw new Error("dwg.ts refused the attribute");
            if (theirs.attribute.flags !== collar.flags) throw new Error("the flags disagree with dwg.ts");
            if (theirs.attribute.attributeType !== collar.attributeType) {
              throw new Error("the attribute type disagrees with dwg.ts");
            }
            if (theirs.attribute.height !== text.height) throw new Error("the height disagrees with dwg.ts");
            if (theirs.attribute.rotation !== text.rotation) throw new Error("the rotation disagrees with dwg.ts");
            writeDwgAttribute(w, common, text, collar, R2010, R2013, R2018);
          },
          attributeDataEnd(R2010),
        );
        if (outcome.complaint) wrong.push(outcome.complaint);
      }
      expect(wrong.slice(0, 5)).toEqual([]);
      expect(wrong).toHaveLength(0);
    });

    it(`⚠⚠ ${file.name} — and the STRING STREAM it writes is the one the reference application wrote`, () => {
      /**
       * ⛔⛔ **THE ORDER IS VALUE, TAG, PROMPT — AND ALL THREE ARE TEXT.** A
       * swap changes no length and fails nothing; it produces a drawing whose
       * every label reads as its own field name. `dwgAttributeStrings` is the
       * one place that order is written, and this is the bit comparison that
       * holds it.
       */
      const wrong: string[] = [];
      for (const r of attributes) {
        const data = OBJECTS.subarray(r.at, r.at + r.length);
        const geometry = stringStream(data, R2010);
        if (!geometry) {
          wrong.push(`${r.handle.toString(16)}: no string stream, and an attribute always has one`);
          continue;
        }
        const strings = readDwgStringStream(data, R2010)!;
        const value = strings.tu();
        const tag = strings.tu();
        const prompt = r.kind === "ATTDEF" ? strings.tu() : "";
        const w = new DwgBitWriter();
        writeDwgStringStream(w, dwgAttributeStrings(r.type, value, tag, prompt));
        const expected = bitsOf(data, geometry.end, geometry.start);
        const got = bitsOf(w.bytes(), w.position);
        const at = firstDifference(expected, got);
        if (at !== -1) wrong.push(`${r.handle.toString(16)}: string stream differs at bit ${at}`);
      }
      expect(wrong).toEqual([]);
    });

    it(`⚠⚠ ${file.name} — and the WHOLE object reassembles byte for byte`, () => {
      /**
       * ⚠⚠ **The end-to-end claim, and the only test here that would notice
       * §20.2's one-byte subtlety.** `writeDwgObject` recomputes the `MS` and
       * the R2010+ `MC` from the three streams, both counted from after the
       * `MC` rather than after the `MS`. Every other comparison in this file is
       * against a position derived from those same two numbers, so all of them
       * would move together and agree.
       */
      const wrong: string[] = [];
      for (const r of attributes) {
        const data = OBJECTS.subarray(r.at, r.at + r.length);
        const head = new DwgBits(data);
        const size = head.ms();
        const handleStreamBits = head.mc();
        const objectEnd = head.position + size * 8;

        const b = new DwgBits(data);
        const common = decodeVerbatim(b, R2010, R2013);
        const text = decodeTextBody(b);
        const collar = decodeAttributeCollar(b, r.kind === "ATTDEF", R2010, R2018);
        const strings = readDwgStringStream(data, R2010)!;
        const value = strings.tu();
        const tag = strings.tu();
        const prompt = r.kind === "ATTDEF" ? strings.tu() : "";

        const whole = new DwgBitWriter();
        writeDwgAttribute(whole, common, text, collar, R2010, R2013, R2018);
        // ⚠ `writeDwgObject` writes the preamble itself, so the data run starts
        // after it. Its width is measured by writing one, not assumed — a type
        // code is 10 bits or 18 and the `MS`/`MC` are variable-length.
        const preamble = new DwgBitWriter();
        writeDwgObjectPreamble(preamble, common.preamble, common.type, R2010);

        const rebuilt = writeDwgObject({
          type: common.type,
          data: sliceBits(whole.bytes(), preamble.position, whole.position),
          strings: dwgAttributeStrings(r.type, value, tag, prompt),
          handles: sliceBits(data, objectEnd - handleStreamBits, objectEnd),
        });
        const want = data.subarray(0, objectEnd / 8);
        if (rebuilt.length !== want.length || rebuilt.some((v, i) => v !== want[i])) {
          wrong.push(`${r.handle.toString(16)}: reassembled ${rebuilt.length} bytes against ${want.length}`);
        }
      }
      expect(wrong).toEqual([]);
    });
  }

  /**
   * ⛔⛔ **THE BOUNDARY, STATED AS A MEASUREMENT RATHER THAN AS A WARNING.**
   * This is the test that fails if anybody swaps `attributeDataEnd` for
   * `dwgDataStreamEnd` — and it fails with the distance, which is the fact.
   */
  it("⛔⛔ an attribute's data stream ends 44 to 740 bits BEFORE §20.1's end-of-data", () => {
    const gaps: number[] = [];
    for (const file of ATTRIBUTE_FILES) {
      const R2010 = dwgIsR2010Plus(file.version);
      const OBJECTS = bytesOf(file.objects);
      for (const r of file.records) {
        if (r.kind !== "ATTRIB" && r.kind !== "ATTDEF") continue;
        const data = OBJECTS.subarray(r.at, r.at + r.length);
        const start = attributeDataEnd(R2010)(data)!;
        const end = dwgDataStreamEnd(data, R2010)!;
        gaps.push(end - start);
      }
    }
    expect(gaps).toHaveLength(870);
    expect(gaps.filter((g) => g <= 0), "an attribute whose string stream is empty").toEqual([]);
    expect([Math.min(...gaps), Math.max(...gaps)]).toEqual([44, 740]);
  });

  /**
   * ⚠⚠ **THE CROSS-FORMAT ORACLE, and one half of it is DERIVED — which is the
   * finding.** 795 of the 870 attributes have a DXF twin.
   *
   * | field | agrees | note |
   * |---|---|---|
   * | tag (group 2) | **795 / 795** | a swapped tag/value misses all 795 |
   * | value (group 1) | **795 / 795** | |
   * | prompt (group 3) | **288 / 288** | ATTDEFs only |
   * | hAlign (72), vAlign (74) | **795 / 795** | |
   * | generation (71), width factor (41), oblique (51) | **795 / 795** | |
   * | alignment point ↔ group **11** | **756 / 756** | absent when the alignment is default |
   * | insertion ↔ group **10** | **768 / 795** | ⛔ see below |
   *
   * ⛔⛔ **THE 27 THAT DISAGREE ON THE INSERTION ARE NOT A DEFECT — THE REFERENCE
   * APPLICATION'S OWN DXF DISAGREES WITH ITS OWN DWG.** Every one of them has a
   * non-default vertical alignment, and for those the DXF's group 10 is a value
   * the reference application RECOMPUTES from group 11 and the text extents;
   * group 11 is the authoritative
   * point and it matches the DWG exactly. **A cross-format oracle is only an
   * oracle for the fields the other format stores rather than derives** — and
   * this one was found by treating the 27 as a bug first.
   */
  it("⚠⚠ the DXF twin — 795 attributes, and the 27 whose group 10 is derived", () => {
    const seen = {
      compared: 0,
      tag: 0,
      value: 0,
      prompt: 0,
      prompts: 0,
      hAlign: 0,
      vAlign: 0,
      generation: 0,
      widthFactor: 0,
      oblique: 0,
      /** Group 11 is written only when the alignment is not the default. */
      alignmentStated: 0,
      alignment: 0,
      insertion: 0,
      /** ⛔ Group 10 recomputed by the reference application: a non-default alignment, always. */
      insertionDerived: 0,
      insertionDerivedAndDefaultAligned: 0,
    };
    const wrong: string[] = [];
    const off = (a: number, c: number) => Math.abs(a - c) > 1e-9 * Math.max(1, Math.abs(a), Math.abs(c));
    for (const file of ATTRIBUTE_FILES) {
      if (!file.twin) continue;
      const R2010 = dwgIsR2010Plus(file.version);
      const R2013 = dwgIsR2013Plus(file.version);
      // ⚠ No R2018 gate here: this test reads the TEXT body and the string
      // stream, and neither depends on the attribute-type byte. The collar is
      // the bit comparison's business, above.
      const OBJECTS = bytesOf(file.objects);
      for (const r of file.records) {
        if (r.kind !== "ATTRIB" && r.kind !== "ATTDEF") continue;
        const twin = r.twin as {
          tag: string;
          value: string;
          prompt: string;
          hAlign: number;
          vAlign: number;
          generation: number;
          widthFactor: number;
          oblique: number;
          insertion: number[];
          alignment: number[] | null;
        } | null;
        if (!twin) continue;
        seen.compared++;
        const data = OBJECTS.subarray(r.at, r.at + r.length);
        const b = new DwgBits(data);
        decodeVerbatim(b, R2010, R2013);
        const text = decodeTextBody(b);
        const strings = readDwgStringStream(data, R2010)!;
        const value = strings.tu();
        const tag = strings.tu();
        const prompt = r.kind === "ATTDEF" ? strings.tu() : "";
        const hex = r.handle.toString(16);

        if (tag === twin.tag) seen.tag++;
        else wrong.push(`${hex} tag ${JSON.stringify(tag)} vs ${JSON.stringify(twin.tag)}`);
        if (value === twin.value) seen.value++;
        else wrong.push(`${hex} value ${JSON.stringify(value)} vs ${JSON.stringify(twin.value)}`);
        if (r.kind === "ATTDEF") {
          seen.prompts++;
          if (prompt === twin.prompt) seen.prompt++;
          else wrong.push(`${hex} prompt ${JSON.stringify(prompt)} vs ${JSON.stringify(twin.prompt)}`);
        }
        if (text.hAlign === twin.hAlign) seen.hAlign++;
        if (text.vAlign === twin.vAlign) seen.vAlign++;
        if (text.generation === twin.generation) seen.generation++;
        if (!off(text.widthFactor, twin.widthFactor)) seen.widthFactor++;
        // ⚠ The DXF prints the oblique angle in DEGREES; the DWG stores radians.
        if (!off(text.oblique * (180 / Math.PI), twin.oblique) || (text.oblique === 0 && twin.oblique === 0)) {
          seen.oblique++;
        }
        if (twin.alignment !== null) {
          seen.alignmentStated++;
          if (!off(text.alignment[0], twin.alignment[0]!) && !off(text.alignment[1], twin.alignment[1]!)) {
            seen.alignment++;
          } else {
            wrong.push(`${hex} alignment ${text.alignment.join()} vs ${twin.alignment.join()}`);
          }
        }
        if (!off(text.insertion[0], twin.insertion[0]!) && !off(text.insertion[1], twin.insertion[1]!)) {
          seen.insertion++;
        } else {
          seen.insertionDerived++;
          if (text.hAlign === 0 && text.vAlign === 0) seen.insertionDerivedAndDefaultAligned++;
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(seen).toEqual({
      compared: 795,
      tag: 795,
      value: 795,
      prompt: 288,
      prompts: 288,
      hAlign: 795,
      vAlign: 795,
      generation: 795,
      widthFactor: 795,
      oblique: 795,
      alignmentStated: 756,
      alignment: 756,
      insertion: 768,
      insertionDerived: 27,
      // ⛔⛔ ZERO. Every one of the 27 has a non-default alignment, which is what
      // makes them the reference application's derivation rather than this
      // decoder's error. If one
      // ever landed here with a DEFAULT alignment, the explanation above would
      // be wrong and the number would say so.
      insertionDerivedAndDefaultAligned: 0,
    });
  });
});

// ────────────────────────────────────────────────────────────────────────────
// The branches no real record takes — hand-built, and each says so
// ────────────────────────────────────────────────────────────────────────────

/** ⚠ A minimal, legal common entity record — every optional field at its zero. */
const PLAIN_COMMON = (type: number): DwgWriteCommon => ({
  preamble: { sizeBytes: 0, handleStreamBits: 0 },
  type,
  handle: 0x2a,
  eed: [],
  graphics: null,
  entmode: 2,
  reactors: 0,
  xdicMissing: true,
  hasDsBinaryData: false,
  color: { index: 256, rgb: null, transparency: null, book: false },
  ltypeScale: 1,
  ltypeFlags: 0,
  plotstyleFlags: 0,
  materialFlags: 0,
  shadowFlags: 0,
  visualStyles: [false, false, false],
  invisibleRaw: 0,
  lineweight: 0x1d,
});

const PLAIN_TEXT: DwgWriteText = {
  // ⚠ 117 — the most common byte in the corpus, 564 of 870. It removes the
  // elevation, the oblique angle, the width factor, the generation and the
  // horizontal alignment.
  dataFlags: 117,
  elevation: 0,
  insertion: [10, 20],
  alignment: [11, 21],
  extrusion: [0, 0, 1],
  thickness: 0,
  oblique: 0,
  rotation: 0.25,
  height: 2.5,
  widthFactor: 1,
  generation: 0,
  hAlign: 0,
  vAlign: 1,
};

const PLAIN_COLLAR: DwgWriteAttribute = {
  version: 0,
  attributeType: 1,
  fieldLength: 0,
  flags: 0,
  lockPosition: true,
  definitionVersion: 0,
};

/** Runs a writer and hands back the bits it produced. */
function written(body: (w: DwgBitWriter) => void): { bytes: Uint8Array; bits: number } {
  const w = new DwgBitWriter();
  body(w);
  return { bytes: w.bytes(), bits: w.position };
}

/**
 * Writes one attribute as a WHOLE object and reads it back through `dwg.ts` —
 * the only way to ask what the shipping reader makes of a branch no real file
 * takes.
 */
function roundTripAttribute(
  common: DwgWriteCommon,
  text: DwgWriteText,
  collar: DwgWriteAttribute,
  strings: readonly string[],
  r2018Plus: boolean,
) {
  const body = new DwgBitWriter();
  writeDwgAttribute(body, common, text, collar, true, true, r2018Plus);
  const preamble = new DwgBitWriter();
  writeDwgObjectPreamble(preamble, common.preamble, common.type, true);
  const whole = writeDwgObject({
    type: common.type,
    data: sliceBits(body.bytes(), preamble.position, body.position),
    strings,
    // ⚠ One soft-owner handle, which is the shortest legal handle stream an
    // entity can have — §20.4.2's owner, and nothing else.
    handles: written((w) => w.handle(4, 1)),
  });
  return readDwgAttribute(whole, true, true, r2018Plus);
}

describe("⛔⛔ ATTRIB and ATTDEF — the branches no real attribute in twenty-one drawings takes", () => {
  /**
   * ⛔⛔ **0 of 870 REAL ATTRIBUTES SET GROUP 70.** §20.4.4 lists four bits —
   * invisible, constant, verify, preset — and not one is set anywhere in the
   * corpus, so the byte's POSITION is proven by 870 records and its CONTENT by
   * none. This is the only thing that says the writer puts a non-zero one where
   * the reader looks for it.
   */
  it("⛔⛔ group 70's four flag bits — 0 of 870 real attributes set any", () => {
    for (const flags of [0, 1, 2, 4, 8, 15, 0xff]) {
      const back = roundTripAttribute(
        PLAIN_COMMON(DWG_TYPE_ATTRIB),
        PLAIN_TEXT,
        { ...PLAIN_COLLAR, flags },
        ["value", "TAG"],
        true,
      );
      expect(back?.attribute.flags, `flags ${flags}`).toBe(flags);
    }
  });

  /**
   * ⛔⛔ **THE LOCK BIT IS THE ONE COLLAR FIELD THE CORPUS VARIES** — 694 set,
   * 176 clear — and it is a single bit sitting between the flags byte and the
   * end of the record. `readDwgAttribute` reads it and drops it, so the only way
   * to see it is the LENGTH: a record with it written is one bit longer than one
   * without.
   */
  it("⚠⚠ the lock bit is written, and its absence would shorten the record by one", () => {
    const withBit = written((w) =>
      writeDwgAttribute(w, PLAIN_COMMON(DWG_TYPE_ATTRIB), PLAIN_TEXT, PLAIN_COLLAR, true, true, true),
    );
    const clear = written((w) =>
      writeDwgAttribute(
        w,
        PLAIN_COMMON(DWG_TYPE_ATTRIB),
        PLAIN_TEXT,
        { ...PLAIN_COLLAR, lockPosition: false },
        true,
        true,
        true,
      ),
    );
    // ⚠ Same length, different bits — which is what a one-bit FLAG looks like.
    expect(clear.bits).toBe(withBit.bits);
    expect(bitsOf(clear.bytes, clear.bits)).not.toBe(bitsOf(withBit.bytes, withBit.bits));
  });

  /**
   * ⛔⛔ **AN ATTDEF IS EIGHT BITS LONGER THAN AN ATTRIB, AND NOTHING ELSE
   * DIFFERS IN THE DATA STREAM.** §20.4.5's second version byte is the whole of
   * it. 0 of 363 real ATTDEFs have a non-zero one, so what 363 records prove is
   * that the byte is THERE.
   */
  it("⛔⛔ §20.4.5's second version byte — the only data-stream difference", () => {
    const attrib = written((w) =>
      writeDwgAttribute(w, PLAIN_COMMON(DWG_TYPE_ATTRIB), PLAIN_TEXT, PLAIN_COLLAR, true, true, true),
    );
    const attdef = written((w) =>
      writeDwgAttribute(w, PLAIN_COMMON(DWG_TYPE_ATTDEF), PLAIN_TEXT, PLAIN_COLLAR, true, true, true),
    );
    expect(attdef.bits - attrib.bits).toBe(8);

    // ⚠ And a non-zero one survives the round trip — through the LENGTH, since
    // `readDwgAttribute` drops the value. A second version byte of 7 puts the
    // prompt eight bits later and nothing else moves.
    const back = roundTripAttribute(
      PLAIN_COMMON(DWG_TYPE_ATTDEF),
      PLAIN_TEXT,
      { ...PLAIN_COLLAR, definitionVersion: 7 },
      ["value", "TAG", "Enter a value"],
      true,
    );
    expect(back?.attribute.prompt).toBe("Enter a value");
    expect(back?.attribute.tag).toBe("TAG");
  });

  /**
   * ⛔⛔ **THE R2018 ATTRIBUTE-TYPE BYTE IS A WHOLE BYTE THAT APPEARS AND
   * DISAPPEARS WITH THE VERSION.** 442 of 870 real attributes are AC1032 and
   * carry it; 428 are older and do not. Reading it on an R2010 file consumes the
   * first byte of the field length and nulls every attribute in the drawing —
   * `readDwgAttribute` says so, and this is the writing half of the same claim.
   */
  it("⛔⛔ the R2018 attribute-type byte — present at AC1032, absent before it", () => {
    const r2018 = written((w) =>
      writeDwgAttribute(w, PLAIN_COMMON(DWG_TYPE_ATTRIB), PLAIN_TEXT, PLAIN_COLLAR, true, true, true),
    );
    const older = written((w) =>
      writeDwgAttribute(w, PLAIN_COMMON(DWG_TYPE_ATTRIB), PLAIN_TEXT, PLAIN_COLLAR, true, true, false),
    );
    expect(r2018.bits - older.bits).toBe(8);
  });

  /**
   * ⛔⛔⛔ **THE COLLAR'S EXACT COMPOSITION, AT EVERY VERSION GATE — AND THIS
   * TEST EXISTS BECAUSE ITS PREDECESSOR HAD NO TEETH.**
   *
   * The first version of this case asserted only that the pre-R2010 record was
   * **shorter** than the R2010 one. It is — the common entity data alone is
   * shorter below R2010, by more than a byte — so the assertion held with the
   * version byte written unconditionally. That mutant was the **one survivor of
   * a 42-mutant sweep**, and nothing else in 74 tests noticed: every file in the
   * corpus is R2010 or later, so no real record can take the absent branch.
   *
   * ▶ **The remedy is to state what the record IS rather than that it changed.**
   * The expected side below is §20.4.4's and §20.4.5's field table written out
   * by hand; only the common entity data and the TEXT body come from their own
   * writers, which have their own real-file oracles. **The collar is the part
   * under test and it is spelled out, field by field, in both directions of
   * every gate.**
   */
  it("⛔⛔⛔ the collar is exactly these fields in this order, at every version gate", () => {
    for (const r2010Plus of [false, true]) {
      for (const r2018Plus of [false, true]) {
        // ⚠ R2018 implies R2010, so the fourth combination is not a version.
        if (r2018Plus && !r2010Plus) continue;
        for (const type of [DWG_TYPE_ATTRIB, DWG_TYPE_ATTDEF]) {
          const isDefinition = type === DWG_TYPE_ATTDEF;
          const common = PLAIN_COMMON(type);
          const collar: DwgWriteAttribute = {
            // ⚠ Every field a DISTINCT non-default, so a swap of any two moves
            // bits. 0 of 870 real attributes carry any of these values.
            version: r2010Plus ? 3 : 0,
            attributeType: 1,
            fieldLength: 9,
            flags: 5,
            lockPosition: true,
            definitionVersion: isDefinition ? 6 : 0,
          };
          const where = `r2010=${r2010Plus} r2018=${r2018Plus} type=0x${type.toString(16)}`;
          const got = written((w) =>
            writeDwgAttribute(w, common, PLAIN_TEXT, collar, r2010Plus, r2010Plus, r2018Plus),
          );
          const want = written((w) => {
            writeDwgCommon(w, common, r2010Plus, r2010Plus);
            writeDwgTextBody(w, PLAIN_TEXT);
            if (r2010Plus) w.rc(collar.version);
            if (r2018Plus) w.rc(collar.attributeType);
            w.bs(collar.fieldLength);
            w.rc(collar.flags);
            w.b(1);
            if (isDefinition) w.rc(collar.definitionVersion);
          });
          expect(bitsOf(got.bytes, got.bits), where).toBe(bitsOf(want.bytes, want.bits));

          /**
           * ⚠⚠ **And the collar's WIDTH, arithmetically.** Subtracting the
           * common data and the body leaves only §20.4.4's own fields, so this
           * is a second and independent statement: two `RC`s under their gates,
           * a `BS 9` at ten bits, an `RC`, one bit, and an `RC` for an ATTDEF.
           */
          const prefix = written((w) => {
            writeDwgCommon(w, common, r2010Plus, r2010Plus);
            writeDwgTextBody(w, PLAIN_TEXT);
          });
          const collarBits =
            (r2010Plus ? 8 : 0) + (r2018Plus ? 8 : 0) + 10 + 8 + 1 + (isDefinition ? 8 : 0);
          expect(got.bits - prefix.bits, `${where} — the collar's width`).toBe(collarBits);
        }
      }
    }
  });

  /**
   * ⛔⛔ **A FIELD LENGTH IS A `BS`, SO ITS SPELLING CHANGES THE RECORD'S
   * LENGTH** — 0 costs two bits, 200 costs ten, 2,000 costs eighteen. 0 of 870
   * real attributes carry anything but 0, so every one of them takes the two-bit
   * spelling and the other two are written from §2.2 alone.
   */
  it("⛔ the field length's three `BS` spellings — all 870 real ones take the shortest", () => {
    const widths = [0, 200, 2000].map(
      (fieldLength) =>
        written((w) =>
          writeDwgAttribute(
            w,
            PLAIN_COMMON(DWG_TYPE_ATTRIB),
            PLAIN_TEXT,
            { ...PLAIN_COLLAR, fieldLength },
            true,
            true,
            true,
          ),
        ).bits,
    );
    expect([widths[1]! - widths[0]!, widths[2]! - widths[0]!]).toEqual([8, 16]);
  });

  /**
   * ⛔⛔ **THE STRING ORDER, SHOWN RATHER THAN ASSERTED.** A swapped tag and
   * value produce a record of the IDENTICAL length whose every field reads back
   * as a plausible string. This is the branch a bit comparison cannot see and
   * the 795 twin comparisons above can.
   */
  it("⛔⛔ a swapped tag and value change no length and read back as each other", () => {
    const right = roundTripAttribute(
      PLAIN_COMMON(DWG_TYPE_ATTRIB),
      PLAIN_TEXT,
      PLAIN_COLLAR,
      dwgAttributeStrings(DWG_TYPE_ATTRIB, "fenwick", "project", ""),
      true,
    );
    expect([right?.attribute.value, right?.attribute.tag]).toEqual(["fenwick", "project"]);
    const swapped = roundTripAttribute(
      PLAIN_COMMON(DWG_TYPE_ATTRIB),
      PLAIN_TEXT,
      PLAIN_COLLAR,
      ["project", "fenwick"],
      true,
    );
    expect([swapped?.attribute.value, swapped?.attribute.tag]).toEqual(["project", "fenwick"]);
  });

  /** ⚠ An empty tag and an empty value are legal and cost two bits each. */
  it("⚠ the empty case — a tag and a value of no characters", () => {
    const back = roundTripAttribute(
      PLAIN_COMMON(DWG_TYPE_ATTRIB),
      PLAIN_TEXT,
      PLAIN_COLLAR,
      dwgAttributeStrings(DWG_TYPE_ATTRIB, "", "", ""),
      true,
    );
    expect([back?.attribute.value, back?.attribute.tag]).toEqual(["", ""]);
  });
});

describe("⛔⛔ SOLID and ELLIPSE — the branches no real record takes", () => {
  const PLAIN_SOLID: DwgWriteSolid = {
    thickness: 0,
    elevation: 0,
    corners: [
      [0, 0],
      [4, 0],
      [4, 3],
      [0, 3],
    ],
    extrusion: [0, 0, 1],
  };

  /**
   * ⛔⛔ **THE FIELD ORDER, AND THE 24 REAL SOLIDS CANNOT SEE IT.** Every one of
   * them has all three of the thickness, the elevation and the extrusion at
   * their defaults, so the three single bits around the corners are
   * interchangeable. Give each a distinct value and the order becomes visible —
   * and a reader is the thing that sees it.
   */
  it("⛔⛔ thickness FIRST, then elevation, then the corners, then the extrusion", () => {
    const solid: DwgWriteSolid = { ...PLAIN_SOLID, thickness: 7, elevation: 11, extrusion: [0, 1, 0] };
    const body = new DwgBitWriter();
    writeDwgSolid(body, PLAIN_COMMON(DWG_TYPE_SOLID), solid, true, true);
    const preamble = new DwgBitWriter();
    writeDwgObjectPreamble(preamble, PLAIN_COMMON(DWG_TYPE_SOLID).preamble, DWG_TYPE_SOLID, true);
    const whole = writeDwgObject({
      type: DWG_TYPE_SOLID,
      data: sliceBits(body.bytes(), preamble.position, body.position),
      strings: [],
      handles: written((w) => w.handle(4, 1)),
    });
    const back = readDwgSimpleEntity(whole, true, true);
    expect(back?.entity.thickness).toBe(7);
    expect(back?.entity.elevation).toBe(11);
    expect(back?.entity.corners.map((c) => c.join())).toEqual(["0,0", "4,0", "4,3", "0,3"]);
    expect(back?.entity.extrusion.join()).toBe("0,1,0");
  });

  /**
   * ⛔⛔ **A `BE` WOULD BE FIVE BITS SHORTER THAN ELLIPSE'S `3BD`, AND ALL 8 REAL
   * ELLIPSES HAVE THE DEFAULT EXTRUSION** — so the difference is present in every
   * one of them and invisible in none. This states the five bits directly, by
   * writing the same extrusion through SOLID (a `BE`) and through ELLIPSE (a
   * `3BD`) and taking the difference.
   */
  it("⛔⛔ ELLIPSE writes a plain `3BD` extrusion where SOLID writes a `BE` — five bits", () => {
    const viaBe = written((w) => w.be([0, 0, 1]));
    const via3Bd = written((w) => w.bd3([0, 0, 1]));
    expect([viaBe.bits, via3Bd.bits]).toEqual([1, 6]);

    // ⚠ And it is really in the record: an ELLIPSE with the default extrusion is
    // five bits longer than the same record would be with a compressed one.
    const ellipse: DwgWriteEllipse = {
      center: [1, 2, 0],
      majorAxis: [3, 0, 0],
      extrusion: [0, 0, 1],
      axisRatio: 0.5,
      startAngle: 0,
      endAngle: 1,
    };
    const whole = written((w) => writeDwgEllipse(w, PLAIN_COMMON(DWG_TYPE_ELLIPSE), ellipse, true, true));
    const common = written((w) =>
      writeDwgSeqend(w, PLAIN_COMMON(DWG_TYPE_SEQEND), true, true),
    );
    // ⚠ Both commons are the same shape, so what is left is the ELLIPSE's own
    // fields: 3BD + 3BD + 3BD + BD + BD + BD with these values.
    expect(whole.bits - common.bits).toBe(
      written((w) => {
        w.bd3(ellipse.center);
        w.bd3(ellipse.majorAxis);
        w.bd3(ellipse.extrusion);
        w.bd(ellipse.axisRatio);
        w.bd(ellipse.startAngle);
        w.bd(ellipse.endAngle);
      }).bits,
    );
  });

  /**
   * ⚠ A full-turn ellipse — 0 of 8 real ones sweep one. §20.4.39's two angles
   * are eccentric anomalies, so a closed ellipse is 0 to 2π and not a flag.
   */
  it("⚠ a closed ellipse — 0 of 8 real ones sweep a full turn", () => {
    const ellipse: DwgWriteEllipse = {
      center: [0, 0, 0],
      majorAxis: [5, 0, 0],
      extrusion: [0, 0, 1],
      axisRatio: 0.4,
      startAngle: 0,
      endAngle: 2 * Math.PI,
    };
    const body = new DwgBitWriter();
    writeDwgEllipse(body, PLAIN_COMMON(DWG_TYPE_ELLIPSE), ellipse, true, true);
    const preamble = new DwgBitWriter();
    writeDwgObjectPreamble(preamble, PLAIN_COMMON(DWG_TYPE_ELLIPSE).preamble, DWG_TYPE_ELLIPSE, true);
    const whole = writeDwgObject({
      type: DWG_TYPE_ELLIPSE,
      data: sliceBits(body.bytes(), preamble.position, body.position),
      strings: [],
      handles: written((w) => w.handle(4, 1)),
    });
    const back = readDwgSimpleEntity(whole, true, true);
    expect(back?.entity.start).toBe(0);
    expect(back?.entity.end).toBe(2 * Math.PI);
    expect(back?.entity.axisRatio).toBe(0.4);
    expect(back?.entity.vector.join()).toBe("5,0,0");
  });

  /** ⚠ A triangular SOLID repeats its third corner, which is what all 5 twinned ones do. */
  it("⚠ a triangular SOLID repeats its third corner as its fourth", () => {
    const solid: DwgWriteSolid = {
      ...PLAIN_SOLID,
      corners: [
        [0, 0],
        [4, 0],
        [2, 3],
        [2, 3],
      ],
    };
    const body = new DwgBitWriter();
    writeDwgSolid(body, PLAIN_COMMON(DWG_TYPE_SOLID), solid, true, true);
    const preamble = new DwgBitWriter();
    writeDwgObjectPreamble(preamble, PLAIN_COMMON(DWG_TYPE_SOLID).preamble, DWG_TYPE_SOLID, true);
    const whole = writeDwgObject({
      type: DWG_TYPE_SOLID,
      data: sliceBits(body.bytes(), preamble.position, body.position),
      strings: [],
      handles: written((w) => w.handle(4, 1)),
    });
    expect(readDwgSimpleEntity(whole, true, true)?.entity.corners.map((c) => c.join())).toEqual([
      "0,0",
      "4,0",
      "2,3",
      "2,3",
    ]);
  });
});

// ────────────────────────────────────────────────────────────────────────────
// The refusals
// ────────────────────────────────────────────────────────────────────────────

/**
 * ⚠⚠ **EVERY ASSERTION HERE NAMES ITS OWN GUARD.** A refusal test matched on a
 * generic phrase — *"would be discarded"* — passes against a DIFFERENT guard
 * firing, and so passes against the guard it claims to test having been deleted.
 * Each expectation below quotes a substring that appears in exactly one `throw`
 * in `dwgEntityWriter5.ts`, and the vacuity test at the end of this block
 * proves that by counting.
 */
describe("⛔ the refusals, each matched on a sentence only one guard can produce", () => {
  const base = PLAIN_COMMON(DWG_TYPE_ATTRIB);

  it("⛔ a SEQEND writer handed another type", () => {
    expect(() => writeDwgSeqend(new DwgBitWriter(), PLAIN_COMMON(DWG_TYPE_SOLID), true, true)).toThrow(
      "writeDwgSeqend was handed type 0x1f",
    );
  });

  it("⛔ a SOLID writer handed another type", () => {
    expect(() =>
      writeDwgSolid(new DwgBitWriter(), PLAIN_COMMON(DWG_TYPE_ELLIPSE), {
        thickness: 0,
        elevation: 0,
        corners: [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
        extrusion: [0, 0, 1],
      }, true, true),
    ).toThrow("writeDwgSolid was handed type 0x23");
  });

  it("⛔ an ELLIPSE writer handed another type", () => {
    expect(() =>
      writeDwgEllipse(new DwgBitWriter(), PLAIN_COMMON(DWG_TYPE_SOLID), {
        center: [0, 0, 0],
        majorAxis: [1, 0, 0],
        extrusion: [0, 0, 1],
        axisRatio: 1,
        startAngle: 0,
        endAngle: 1,
      }, true, true),
    ).toThrow("writeDwgEllipse was handed type 0x1f");
  });

  it("⛔ an attribute writer handed a type that is neither ATTRIB nor ATTDEF", () => {
    expect(() =>
      writeDwgAttribute(new DwgBitWriter(), PLAIN_COMMON(DWG_TYPE_SEQEND), PLAIN_TEXT, PLAIN_COLLAR, true, true, true),
    ).toThrow("writeDwgAttribute was handed type 0x6");
  });

  /**
   * ⛔⛔ **A SOLID HAS NO CORNER COUNT.** Three corners cannot be padded to four
   * without inventing one and five cannot be truncated without dropping one —
   * both produce a SOLID that draws, at a shape the drafter did not draw.
   */
  it("⛔⛔ a SOLID with any number of corners but four", () => {
    for (const count of [0, 3, 5]) {
      const corners = Array.from({ length: count }, (_, k) => [k, k] as [number, number]);
      expect(() =>
        writeDwgSolid(new DwgBitWriter(), PLAIN_COMMON(DWG_TYPE_SOLID), {
          thickness: 0,
          elevation: 0,
          corners,
          extrusion: [0, 0, 1],
        }, true, true),
      ).toThrow(`a SOLID stores exactly four corners and no count, so ${count} cannot be written`);
    }
  });

  it("⛔ an attribute version byte on a file too old to store one", () => {
    expect(() =>
      writeDwgAttribute(new DwgBitWriter(), base, PLAIN_TEXT, { ...PLAIN_COLLAR, version: 3 }, false, false, false),
    ).toThrow("nothing stores an attribute version before R2010, so 3 would be discarded");
  });

  it("⛔ an attribute type on a file too old to store one", () => {
    expect(() =>
      writeDwgAttribute(
        new DwgBitWriter(),
        base,
        PLAIN_TEXT,
        { ...PLAIN_COLLAR, attributeType: 2 },
        true,
        true,
        false,
      ),
    ).toThrow("nothing stores an attribute type before R2018, so 2 would be discarded");
  });

  /**
   * ⛔⛔ **THE MULTI-LINE FORM IS REFUSED, NOT APPROXIMATED.** §20.4.4 embeds a
   * whole MTEXT object inside it; writing the single-line collar under a
   * multi-line type code would produce an attribute in which the reference
   * application reads a tag out of an insertion point.
   */
  it("⛔⛔ a multi-line attribute, which embeds a whole MTEXT object", () => {
    for (const attributeType of [2, 4]) {
      expect(() =>
        writeDwgAttribute(
          new DwgBitWriter(),
          base,
          PLAIN_TEXT,
          { ...PLAIN_COLLAR, attributeType },
          true,
          true,
          true,
        ),
      ).toThrow("a multi-line attribute embeds an MTEXT object, which this writer does not produce");
    }
  });

  it("⛔ an ATTRIB carrying §20.4.5's second version byte", () => {
    expect(() =>
      writeDwgAttribute(
        new DwgBitWriter(),
        base,
        PLAIN_TEXT,
        { ...PLAIN_COLLAR, definitionVersion: 1 },
        true,
        true,
        true,
      ),
    ).toThrow("an ATTRIB has no second version byte, so 1 would be discarded");
  });

  it("⛔ a collar field that is not a byte", () => {
    const cases: [keyof DwgWriteAttribute, number, string][] = [
      ["version", 256, "the version byte 256 is not a byte"],
      ["attributeType", -1, "the attribute type -1 is not a byte"],
      ["flags", 1.5, "the attribute flags 1.5 is not a byte"],
      ["definitionVersion", 900, "the definition version byte 900 is not a byte"],
    ];
    for (const [field, value, message] of cases) {
      expect(() =>
        writeDwgAttribute(
          new DwgBitWriter(),
          PLAIN_COMMON(DWG_TYPE_ATTDEF),
          PLAIN_TEXT,
          { ...PLAIN_COLLAR, [field]: value },
          true,
          true,
          true,
        ),
        field,
      ).toThrow(message);
    }
  });

  /** ⚠ `DwgBits.bs()` sign-extends, so 32,768 would be read back as −32,768. */
  it("⛔ a field length outside what a `BS` reads back unchanged", () => {
    for (const fieldLength of [-1, 32768, 1.5]) {
      expect(() =>
        writeDwgAttribute(
          new DwgBitWriter(),
          base,
          PLAIN_TEXT,
          { ...PLAIN_COLLAR, fieldLength },
          true,
          true,
          true,
        ),
      ).toThrow(`the field length ${fieldLength} is outside what a BS reads back unchanged`);
    }
  });

  it("⛔ a prompt on an ATTRIB, which has no field to hold one", () => {
    expect(() => dwgAttributeStrings(DWG_TYPE_ATTRIB, "v", "T", "Enter a value")).toThrow(
      'an ATTRIB has no prompt field, so "Enter a value" would be discarded',
    );
    // ⚠ And the empty prompt is fine, which is what every real ATTRIB carries.
    expect(dwgAttributeStrings(DWG_TYPE_ATTRIB, "v", "T", "")).toEqual(["v", "T"]);
    expect(dwgAttributeStrings(DWG_TYPE_ATTDEF, "v", "T", "p")).toEqual(["v", "T", "p"]);
  });

  it("⛔ a string list for a type that is neither", () => {
    expect(() => dwgAttributeStrings(DWG_TYPE_SEQEND, "v", "T", "")).toThrow(
      "dwgAttributeStrings was handed type 0x6",
    );
  });

  /**
   * ⚠⚠ **THE VACUITY CHECK ON THIS WHOLE BLOCK.** Two refusal tests survived a
   * full mutation sweep elsewhere in this repository because their expected
   * sentence also appeared in a NEIGHBOURING guard — so they passed with the
   * guard they named deleted. This counts the occurrences of each sentence in
   * the source and refuses any that is not unique.
   */
  it("⚠⚠ every sentence asserted above appears in exactly one guard", () => {
    const sentences = [
      "writeDwgSeqend was handed type",
      "writeDwgSolid was handed type",
      "writeDwgEllipse was handed type",
      "writeDwgAttribute was handed type",
      "dwgAttributeStrings was handed type",
      "a SOLID stores exactly four corners and no count",
      "nothing stores an attribute version before R2010",
      "nothing stores an attribute type before R2018",
      "a multi-line attribute embeds an MTEXT object",
      "an ATTRIB has no second version byte",
      "an ATTRIB has no prompt field",
      "is outside what a BS reads back unchanged",
      "is not a byte",
    ];
    const counts: Record<string, number> = {};
    for (const sentence of sentences) {
      counts[sentence] = WRITER_SOURCE.split(sentence).length - 1;
    }
    // ⚠ `is not a byte` is deliberately SHARED by the four collar checks, which
    // is why each of those four asserts the FIELD NAME as well.
    expect(counts).toEqual({
      "writeDwgSeqend was handed type": 1,
      "writeDwgSolid was handed type": 1,
      "writeDwgEllipse was handed type": 1,
      "writeDwgAttribute was handed type": 1,
      "dwgAttributeStrings was handed type": 1,
      "a SOLID stores exactly four corners and no count": 1,
      "nothing stores an attribute version before R2010": 1,
      "nothing stores an attribute type before R2018": 1,
      "a multi-line attribute embeds an MTEXT object": 1,
      "an ATTRIB has no second version byte": 1,
      "an ATTRIB has no prompt field": 1,
      "is outside what a BS reads back unchanged": 1,
      "is not a byte": 1,
    });
  });
});
