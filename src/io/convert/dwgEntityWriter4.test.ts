import { describe, expect, it } from "vitest";
import { DwgBits } from "./dwgBits";
import { DwgBitWriter } from "./dwgBitWriter";
import {
  dwgIsR2010Plus,
  dwgIsR2013Plus,
  readDwgCommonEntity,
  readDwgDimension,
  readDwgHatch,
  readDwgStringStream,
} from "./dwg";
import { type DwgWriteCommon } from "./dwgEntityWriter";
import {
  DWG_DIMENSION_TYPES,
  DWG_HATCH_PATH_DERIVED,
  DWG_HATCH_PATH_POLYLINE,
  DWG_TYPE_DIMENSION_ALIGNED,
  DWG_TYPE_DIMENSION_ANGULAR_2LINE,
  DWG_TYPE_DIMENSION_ANGULAR_3PT,
  DWG_TYPE_DIMENSION_DIAMETER,
  DWG_TYPE_DIMENSION_LINEAR,
  DWG_TYPE_DIMENSION_ORDINATE,
  DWG_TYPE_DIMENSION_RADIUS,
  DWG_TYPE_HATCH,
  dwgDimensionStrings,
  dwgHatchBoundaryHandleCount,
  dwgHatchHasPixelSize,
  dwgHatchStrings,
  writeDwgDimension,
  writeDwgDimensionBody,
  writeDwgDimensionCommonData,
  writeDwgHatch,
  writeDwgHatchBody,
  type DwgWriteDimension,
  type DwgWriteDimensionBody,
  type DwgWriteDimensionCommon,
  type DwgWriteHatch,
  type DwgWriteHatchPath,
  type DwgWriteHatchPolyline,
  type DwgWriteHatchSegment,
} from "./dwgEntityWriter4";
import { dwgBitRun, writeDwgObject, writeDwgStringStream, type DwgBitRun } from "./dwgStringStream";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const fixture = privateJson("dwg-dim-hatch-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-dim-hatch-real.json")];

/**
 * ⛔⛔⛔ **EVERY DIMENSION AND EVERY HATCH IN TWENTY-ONE REAL DRAWINGS, DECODED
 * AND WRITTEN BACK BIT FOR BIT** — 124 and 185, no sampling.
 *
 * The standard is `dwgEntityWriter.test.ts`'s, `dwgEntityWriter2.test.ts`'s and
 * `dwgEntityWriter3.test.ts`'s: take the object bytes the reference application
 * wrote, decode every field verbatim, re-encode through `dwgEntityWriter4.ts`,
 * and compare the
 * **bits**. A round trip through `DwgBits` is not that test and proves much
 * less — every compressed form in §2 has several legal spellings of one number,
 * so a round trip passes for a writer emitting a form no real file contains and
 * is blind by construction to an encoder and a decoder wrong in the **same**
 * direction.
 *
 * | corpus | drawings | versions | population | re-encoded here |
 * |---|---|---|---|---|
 * | DIMENSION | 3 of 21 | AC1024, AC1032 | 124 | **all 124** |
 * | HATCH | 8 of 21 | AC1024, AC1027, AC1032 | 185 | **all 185** |
 *
 * ## ⛔⛔⛔ THE FIRST RESULT: NEITHER RECORD HAS AN UNDOCUMENTED TAIL
 *
 * `dwgDimension.test.ts` pins *"18 BITS AFTER THE LAST DOCUMENTED FIELD,
 * IDENTICAL IN ALL 84"* and decomposes them as *"`B=1, RC=1, RC=0, B=0` — a
 * flag, two bytes, a flag"*. `readDwgHatch` reports 212 and 228 and calls them
 * *"structure rather than a constant"*.
 *
 * ⛔ **Every one of those bits is §20.1's STRING STREAM.** Both readers measure
 * their own completeness against `dwgDataStreamEnd`, which is the last bit
 * BEFORE the handle stream — and for a record carrying `TV` fields the string
 * data sits in between. The arithmetic is exact, on all 309 objects and six
 * different string lengths:
 *
 * | record | reported tail | the strings | size field | total |
 * |---|---|---|---|---|
 * | DIMENSION, user text `""` | 18 | `BS 0` = 2 | 16 | 18 |
 * | DIMENSION, user text `"EQ"` | 58 | `BS 2` + 2×16 = 42 | 16 | 58 |
 * | DIMENSION, a 24-character note | 410 | `BS 24` + 24×16 = 394 | 16 | 410 |
 * | HATCH `STEEL` | 212 | `"LINEAR"` 106 + `"STEEL"` 90 | 16 | 212 |
 * | HATCH `ANSI37` | 228 | 106 + 106 | 16 | 228 |
 * | HATCH `CMU_SOLIDER_STACKED_C` | 468 | 106 + 346 | 16 | 468 |
 *
 * ⚠⚠ **The DIMENSION note said this would happen.** *"A constant cannot be
 * matched to a varying field, so every candidate proposed for these bits will be
 * confirmed by this drawing."* One drawing's 84 dimensions all have empty user
 * text, so their string stream is a constant 18 bits and reads as a mystery
 * tail. The twenty other drawings and the six dimensions that DO carry user text
 * are what separate the candidates — and the reading that survives them is not a
 * flag and two bytes, it is a `BS` code and a raw short.
 *
 * ⚠ **Nothing in `dwg.ts` is changed by this file.** Both readers' VALUES were
 * always right; only `stringStreamBits` is misnamed, and only for records
 * with `TV` fields. The tests below assert the relationship rather than editing
 * anything, so the claim decays loudly if either reader moves.
 *
 * ## ⚠⚠ THE INSTRUMENT IS AN INSTRUMENT TOO
 *
 * `decodeVerbatim` and the two body decoders follow the traversal `dwg.ts`
 * follows, so agreement between them is weak corroboration — one reads the
 * other's shape. They are anchored to three things that are not mine:
 *
 * 1. every field they share with `dwg.ts`'s readers is asserted equal;
 * 2. **every decode must finish exactly on the first bit of the object's string
 *    DATA**, which is a position computed backwards from §20.1's size field and
 *    has nothing to do with either prescription;
 * 3. **the DXF twins.** Three drawings were exported to DXF by the reference
 *    application and the fixture carries the twin's own numbers per handle — 124
 *    dimensions and 165
 *    hatches, including the hatch boundary read a SECOND way, since a DXF group
 *    72 means *"edge type"* inside a segment path and *"bulges present"* inside
 *    a polyline one. That is the same flag-decides-the-shape hazard, in a
 *    different file in a different format by a different path.
 *
 * ⚠ **And the generator is a fourth, weaker one.** `tools/dwgDimHatchFixture.mjs`
 * re-implements the container walk, §23's map, §2's bit codes and both
 * prescriptions without importing a line of `dwg.ts` — but it was written by the
 * same session from the same specification, so it is a second reading, not an
 * independent one. **(2) and (3) carry the weight.**
 *
 * ## ⚠⚠ WHICH DIMENSION RECORDS EXIST — AND THE ANSWER IS ONE
 *
 * ⛔⛔ **124 of 124 are LINEAR (0x15). Zero ordinate, zero aligned, zero angular
 * of either kind, zero radius, zero diameter, in twenty-one drawings.** All
 * seven are written, because §20.4.22's common block is the bulk of each and is
 * exercised 124 times; the other six per-record tails are three to five fields
 * apiece and their evidence is the hand-built round trips at the end of this
 * file, which is Draft marking its own homework against §20.4.23 and
 * §20.4.25–§20.4.29.
 *
 * ## ⚠⚠ WHAT THE REAL FILES CANNOT SEE — THE MUTATION SPLIT, MEASURED
 *
 * Run 2026-09-19 against an **isolated copy** of `dwgEntityWriter4.ts` — one
 * that imports the real `dwgBitWriter` and `dwgEntityWriter` by absolute path,
 * so the mutant is the only difference and **nothing in this shared checkout is
 * ever written to**, which matters because a peer running the suite here would
 * otherwise see a red file that is not theirs. Each mutant is an anchored
 * substitution whose anchor was checked to appear **exactly once**, and every
 * mutant was read back off disk before the run, so a *"survived"* cannot be a
 * failed write.
 *
 * | oracle | mutants | killed | blind to |
 * |---|---|---|---|
 * | the two real-file DATA-STREAM re-encodings ALONE | 65 | **27** | **38** |
 * | every real-file test — those plus the string streams, the whole-object reassembly and the DXF twins | 65 | **28** | **37** |
 * | this whole file | 65 | **65** | 0 |
 *
 * ⚠ **The second row differs from the first by exactly one mutant**, and it is
 * worth naming: writing the pattern name before the gradient name changes no
 * bit of either record's DATA stream, because both names live in the string
 * stream. A re-encoding oracle that stopped at the data stream would be blind
 * to a hatch whose pattern is called `LINEAR` in every drawing Draft writes.
 *
 * ⛔⛔ **THE THIRTY-SEVEN ARE THE POINT.** A re-encoding oracle can only see a
 * field some real object actually carries, and *"309 objects, zero mismatched
 * bits"* hides that completely.
 *
 * **Twelve of the thirty-seven are refusal guards, which a re-encoding oracle is
 * blind to by construction — a refusal writes no bits at all.** The other
 * twenty-five are field-order and version-gate defects that produce a file the
 * reference application opens, and each is invisible because of a count:
 *
 * | mutant the real files cannot see | the count that makes it invisible |
 * |---|---|
 * | the version byte written as a constant 0 | **0 in 124 of 124** |
 * | the version byte written below R2010 | 0 of 124 are below R2010 |
 * | the three arrow bits written below R2010 | 0 of 124 |
 * | `unknownBit` forced clear | **clear in 124 of 124** |
 * | `flipArrow1` and `flipArrow2` transposed | **both clear in 124 of 124** |
 * | ORDINATE's 10/13 transposed | **0 of 124 are ordinate** |
 * | ORDINATE's trailing `Flags 2` byte dropped | 0 of 124 |
 * | ALIGNED written in LINEAR's point order | **0 of 124 are aligned** |
 * | ANGULAR 3-PT's 14 and 15 transposed | 0 of 124 are angular |
 * | ANGULAR 2-LINE's `2RD` 16-point written as a `2BD` | 0 of 124 |
 * | ANGULAR 2-LINE's 10-point moved to the front | 0 of 124 |
 * | RADIUS's 10/15 transposed | **0 of 124 are radial** |
 * | RADIUS's leader length as a raw `RD` — one reading of the table's `D` | 0 of 124 |
 * | DIAMETER's 15/10 transposed | 0 of 124 are diametric |
 * | the gradient's `isGradient` and `Reserved` transposed | **both 0 in 185 of 185** |
 * | the gradient's angle and shift transposed | **both 0 in 185 of 185** |
 * | the `doublehatch` bit forced clear | **clear in 167 of 167 patterned hatches** |
 * | the ELLIPSE arm's major-axis pair dropped | **0 of 1,662 segments are ellipses** |
 * | the ELLIPSE arm's ratio written after the angles | 0 of 1,662 |
 * | the SPLINE arm's knot and control counts transposed | **0 of 1,662 are splines** |
 * | the SPLINE arm's weights written as a block after the control net | 0 of 1,662 |
 * | the SPLINE arm's control points written as `2BD` | 0 of 1,662 |
 * | the SPLINE arm's `isrational` and `isperiodic` transposed | 0 of 1,662 |
 * | the SPLINE arm's fit-point block losing its R2010 gate | 0 of 1,662 |
 * | the SPLINE arm's two tangents transposed | 0 of 1,662 |
 *
 * ⚠⚠ **And four mutants survived EVERYTHING on the first run, which is the most
 * useful result of it.**
 *
 * **Two were real gaps** — the version byte forced to 0, and the double-hatch
 * bit forced clear. Both are constants in every real record *and* in every
 * hand-built case in this file, so nothing anywhere set them. Both now have a
 * case, and both die.
 *
 * ⛔⛔ **The other two were the HARNESS.** Transposing the boundary spline's two
 * counts makes this file's own decoder read a `BL` out of the middle of a
 * control point — a number in the billions — and the unbounded loop that
 * followed allocated until the **vitest worker died**. The reporter then wrote a
 * run with no failing tests in it, and the harness read that as *"survived"*.
 * **A dead worker is not an empty failure list.** The harness now rejects any
 * run that does not report every test, and {@link bounded} turns the runaway
 * count into an assertion with a message — the same ceiling `dwg.ts`'s own
 * readers impose.
 *
 * ## ⚠⚠ WHICH BRANCHES NO REAL ENTITY REACHES — all twenty-one drawings
 *
 * ⛔⛔ Every row below is a branch **no entity in any of the twenty-one drawings
 * takes**, so the hand-built cases at the end of this file are its entire
 * evidence.
 *
 * | branch | real entities taking it |
 * |---|---|
 * | DIMENSION ordinate, aligned, angular ×2, radius, diameter | **0 of 124 each** |
 * | a dimension `Flags 2` byte, a leader length, a 15-point or a 16-point | 0 of 124 |
 * | a dimension arrow-flip or unknown bit SET | **0 of 124** |
 * | a dimension version byte other than 0 | 0 of 124 |
 * | a dimension linespacing style other than 1, attachment other than 5 | 0 of 124 |
 * | HATCH boundary segment of kind `ellipse` | **0 of 1,662 segments** |
 * | HATCH boundary segment of kind `spline` | **0 of 1,662** |
 * | HATCH polyline path that is NOT closed | **0 of 36** |
 * | HATCH with `isGradient` set — a real gradient fill | **0 of 185** |
 * | HATCH with `doubleHatch` set | 0 of 167 patterned |
 * | HATCH with a non-default extrusion or a non-zero elevation | 0 of 185 |
 * | HATCH with more than two gradient colors, or one | 0 of 185 — it is 2 or 0 |
 * | §20.1's two-short string-stream form, on either record | 0 of 309 |
 * | `r2010Plus = false` | 0 of 309; the corpus starts at R2010 |
 */

type Point2 = readonly [number, number];
type Point3 = readonly [number, number, number];

const F = fixture as unknown as {
  note: string;
  corpus: Record<string, number | Record<string, number>>;
  census: Record<string, Record<string, number | Record<string, number>>>;
  files: {
    name: string;
    version: string;
    sha256: string;
    twin: string | null;
    dimensionObjects: string;
    dimensions: {
      handle: number;
      at: number;
      length: number;
      type: number;
      userText: string;
      twin: {
        versionByte: number | null;
        block: string | null;
        dimstyle: string | null;
        p10: [number, number, number] | null;
        p13: [number, number, number] | null;
        p14: [number, number, number] | null;
        textMidpoint: [number, number];
        attachment: number | null;
        measurement: number | null;
        userText: string;
        rotationDegrees: number | null;
        extRotationDegrees: number | null;
        flags70: number | null;
        bits: [number | null, number | null, number | null];
      } | null;
    }[];
    hatchObjects: string;
    hatches: {
      handle: number;
      at: number;
      length: number;
      name: string;
      gradientName: string;
      paths: number;
      twin: {
        name: string | null;
        solid: number | null;
        associative: number | null;
        style: number | null;
        patternType: number | null;
        angleDegrees: number | null;
        scale: number | null;
        double: number | null;
        numDefLines: number | null;
        numSeeds: number | null;
        pixelSize: number | null;
        isGradient: number | null;
        gradientName: string | null;
        boundary: {
          numPaths: number;
          paths: {
            flag: number;
            polyline: boolean;
            count: number;
            edgeTypes: number[];
            boundaryHandles: number | null;
          }[];
        } | null;
      } | null;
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

/** How many bits §2.12's type field occupies at `at` — 10 or 18. */
function typeBits(data: Uint8Array, at: number): number {
  const r = new DwgBits(data);
  r.position = at;
  const pair = r.bb();
  return pair === 0 || pair === 1 ? 10 : 18;
}

/** Two runs, end to end. */
function joinRuns(first: DwgBitRun, second: DwgBitRun): DwgBitRun {
  const w = new DwgBitWriter();
  for (let k = 0; k < first.bits; k++) w.b((first.bytes[k >> 3]! >> (7 - (k & 7))) & 1);
  for (let k = 0; k < second.bits; k++) w.b((second.bytes[k >> 3]! >> (7 - (k & 7))) & 1);
  return dwgBitRun(w);
}

/**
 * ⚠⚠ **THE VERBATIM DECODER — every field, including the ones `dwg.ts` drops.**
 *
 * ⚠ **A FOURTH copy of `dwgEntityWriter.test.ts`'s function.** Those files are
 * committed, are shared with other sessions in this checkout, and export
 * nothing; copying is the only way to reach it without editing them. **The merge
 * that folds writers 2, 3 and 4 into `dwgEntityWriter.ts` has to fold all four
 * decoders together as well**, or a field added to one will be missing from the
 * others and their corpora will go quietly green.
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

/**
 * §20.1's string-stream geometry, read backwards from the object's end.
 *
 * ⛔⛔ **`start` is where a DIMENSION's and a HATCH's DATA stream must stop** —
 * not `dwgDataStreamEnd`, which is `end` minus one. The whole of both readers'
 * *"undocumented tail"* lives between the two.
 */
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

// ────────────────────────────────────────────────────────────────────────────
// DIMENSION
// ────────────────────────────────────────────────────────────────────────────

/**
 * Decodes §20.4.22's common dimension data verbatim.
 *
 * ⚠⚠ **Including the version byte and the three arrow bits `readDwgDimension`
 * consumes and drops.** A writer taking its input from that reader's output
 * could not reproduce one real record's bits.
 */
function decodeDimensionCommon(b: DwgBits, userText: string, r2010Plus: boolean): DwgWriteDimensionCommon {
  const versionByte = r2010Plus ? b.rc() : 0;
  const extrusion = b.bd3();
  const textMidpoint = b.rd2();
  const elevation = b.bd();
  const flags1 = b.rc();
  const textRotation = b.bd();
  const horizontalDirection = b.bd();
  const insertScale = b.bd3();
  const insertRotation = b.bd();
  const attachment = b.bs();
  const linespacingStyle = b.bs();
  const linespacingFactor = b.bd();
  const measurement = b.bd();
  const unknownBit = r2010Plus ? b.b() === 1 : false;
  const flipArrow1 = r2010Plus ? b.b() === 1 : false;
  const flipArrow2 = r2010Plus ? b.b() === 1 : false;
  const insertionPoint = b.rd2();
  return {
    versionByte,
    extrusion,
    textMidpoint,
    elevation,
    flags1,
    userText,
    textRotation,
    horizontalDirection,
    insertScale,
    insertRotation,
    attachment,
    linespacingStyle,
    linespacingFactor,
    measurement,
    unknownBit,
    flipArrow1,
    flipArrow2,
    insertionPoint,
  };
}

/** Decodes one of §20.4.23–§20.4.29's per-record tails. */
function decodeDimensionBody(b: DwgBits, type: number): DwgWriteDimensionBody {
  switch (type) {
    case DWG_TYPE_DIMENSION_ORDINATE:
      return { type, p10: b.bd3(), p13: b.bd3(), p14: b.bd3(), flags2: b.rc() };
    case DWG_TYPE_DIMENSION_LINEAR:
      return {
        type,
        p13: b.bd3(),
        p14: b.bd3(),
        p10: b.bd3(),
        extensionRotation: b.bd(),
        rotation: b.bd(),
      };
    case DWG_TYPE_DIMENSION_ALIGNED:
      return { type, p13: b.bd3(), p14: b.bd3(), p10: b.bd3(), extensionRotation: b.bd() };
    case DWG_TYPE_DIMENSION_ANGULAR_3PT:
      return { type, p10: b.bd3(), p13: b.bd3(), p14: b.bd3(), p15: b.bd3() };
    case DWG_TYPE_DIMENSION_ANGULAR_2LINE:
      return { type, p16: b.rd2(), p13: b.bd3(), p14: b.bd3(), p15: b.bd3(), p10: b.bd3() };
    case DWG_TYPE_DIMENSION_RADIUS:
      return { type, p10: b.bd3(), p15: b.bd3(), leaderLength: b.bd() };
    case DWG_TYPE_DIMENSION_DIAMETER:
      return { type, p15: b.bd3(), p10: b.bd3(), leaderLength: b.bd() };
    default:
      throw new Error(`0x${type.toString(16)} is not a DIMENSION type code`);
  }
}

// ────────────────────────────────────────────────────────────────────────────
// HATCH
// ────────────────────────────────────────────────────────────────────────────

/**
 * ⛔⛔ **A COUNT READ OUT OF THE WRONG BITS, BOUNDED.**
 *
 * `dwg.ts`'s own readers refuse any count above 2²⁰ and return `null`; this
 * decoder needs the same ceiling for a reason that only shows up under
 * mutation. A transposed pair of counts in the writer makes this decoder read a
 * `BL` out of the middle of a control point — **a number in the billions** —
 * and an unbounded loop then allocates until the vitest worker dies.
 *
 * ⚠⚠ **A dead worker is not a failing test.** The mutation harness read that
 * crash as an empty failure list and reported the mutant as SURVIVED. Two of
 * them did, and both are real defects. The ceiling turns the crash into an
 * assertion with a message.
 */
const COUNT_CEILING = 1 << 20;

function bounded(what: string, count: number): number {
  if (count < 0 || count > COUNT_CEILING) {
    throw new Error(`${what} decoded as ${count}, which is past this decoder's ceiling`);
  }
  return count;
}

/** Decodes one §20.4.75 boundary segment. ⚠ The `RC` chooses everything after it. */
function decodeHatchSegment(b: DwgBits, r2010Plus: boolean): DwgWriteHatchSegment {
  const type = b.rc();
  switch (type) {
    case 1:
      return { kind: "line", a: b.rd2(), b: b.rd2() };
    case 2:
      return {
        kind: "arc",
        center: b.rd2(),
        radius: b.bd(),
        start: b.bd(),
        end: b.bd(),
        ccw: b.b() === 1,
      };
    case 3:
      return {
        kind: "ellipse",
        center: b.rd2(),
        majorEnd: b.rd2(),
        ratio: b.bd(),
        start: b.bd(),
        end: b.bd(),
        ccw: b.b() === 1,
      };
    case 4: {
      const degree = b.bl();
      const rational = b.b() === 1;
      const periodic = b.b() === 1;
      const numKnots = bounded("a boundary spline's knot count", b.bl());
      const numControl = bounded("a boundary spline's control point count", b.bl());
      const knots: number[] = [];
      for (let k = 0; k < numKnots; k++) knots.push(b.bd());
      const controlPoints: Point2[] = [];
      const weights: number[] = [];
      for (let k = 0; k < numControl; k++) {
        controlPoints.push(b.rd2());
        if (rational) weights.push(b.bd());
      }
      const fitPoints: Point2[] = [];
      let startTangent: Point2 = [0, 0];
      let endTangent: Point2 = [0, 0];
      if (r2010Plus) {
        const numFit = bounded("a boundary spline's fit point count", b.bl());
        for (let k = 0; k < numFit; k++) fitPoints.push(b.rd2());
        startTangent = b.rd2();
        endTangent = b.rd2();
      }
      return {
        kind: "spline",
        degree,
        rational,
        periodic,
        knots,
        controlPoints,
        weights,
        fitPoints,
        startTangent,
        endTangent,
      };
    }
    default:
      throw new Error(`hatch boundary segment type ${type}`);
  }
}

/** Decodes one §20.4.75 boundary path. */
function decodeHatchPath(b: DwgBits, r2010Plus: boolean): DwgWriteHatchPath {
  const flag = b.bl();
  if ((flag & DWG_HATCH_PATH_POLYLINE) === 0) {
    const count = bounded("a boundary path's segment count", b.bl());
    const segments: DwgWriteHatchSegment[] = [];
    for (let k = 0; k < count; k++) segments.push(decodeHatchSegment(b, r2010Plus));
    return { flag, kind: "segments", segments, boundaryHandles: b.bl() };
  }
  const bulgesPresent = b.b() === 1;
  const closed = b.b() === 1;
  const count = bounded("a polyline boundary path's vertex count", b.bl());
  const vertices: { x: number; y: number; bulge: number }[] = [];
  for (let k = 0; k < count; k++) {
    const x = b.rd();
    const y = b.rd();
    vertices.push({ x, y, bulge: bulgesPresent ? b.bd() : 0 });
  }
  return { flag, kind: "polyline", polyline: { bulgesPresent, closed, vertices }, boundaryHandles: b.bl() };
}

/**
 * Decodes one HATCH's own fields verbatim — §20.4.75.
 *
 * ⚠⚠ **Including the whole gradient block, the extrusion, the per-path boundary
 * handle counts, the double-hatch bit, the pixel size and the seed points**, all
 * of which `readDwgHatch` consumes and drops.
 */
function decodeHatchBody(b: DwgBits, names: readonly string[], r2010Plus: boolean): DwgWriteHatch {
  const isGradient = b.bl();
  const reserved = b.bl();
  const angle = b.bd();
  const shift = b.bd();
  const singleColor = b.bl();
  const tint = b.bd();
  const numColors = bounded("a hatch's gradient color count", b.bl());
  const colors: DwgWriteHatch["gradient"]["colors"][number][] = [];
  for (let k = 0; k < numColors; k++) {
    colors.push({ value: b.bd(), unknownShort: b.bs(), rgb: b.bl(), ignoredByte: b.rc() });
  }
  const elevation = b.bd();
  const extrusion = b.bd3();
  const solidFill = b.b() === 1;
  const associative = b.b() === 1;
  const numPaths = bounded("a hatch's path count", b.bl());
  const paths: DwgWriteHatchPath[] = [];
  for (let k = 0; k < numPaths; k++) paths.push(decodeHatchPath(b, r2010Plus));
  const style = b.bs();
  const patternType = b.bs();
  let pattern: DwgWriteHatch["pattern"] = null;
  if (!solidFill) {
    const patternAngle = b.bd();
    const scale = b.bd();
    const doubleHatch = b.b() === 1;
    const numLines = bounded("a hatch's definition line count", b.bs());
    const lines: { angle: number; origin: Point2; offset: Point2; dashes: number[] }[] = [];
    for (let k = 0; k < numLines; k++) {
      const lineAngle = b.bd();
      const origin = b.bd2();
      const offset = b.bd2();
      const numDashes = bounded("a definition line's dash count", b.bs());
      const dashes: number[] = [];
      for (let d = 0; d < numDashes; d++) dashes.push(b.bd());
      lines.push({ angle: lineAngle, origin, offset, dashes });
    }
    pattern = { angle: patternAngle, scale, doubleHatch, definition: lines };
  }
  const anyPixel = paths.some((path) => (path.flag & DWG_HATCH_PATH_DERIVED) !== 0);
  const pixelSize = anyPixel ? b.bd() : 0;
  const numSeeds = bounded("a hatch's seed point count", b.bl());
  const seeds: Point2[] = [];
  for (let k = 0; k < numSeeds; k++) seeds.push(b.rd2());
  return {
    gradient: { isGradient, reserved, angle, shift, singleColor, tint, colors, name: names[0] ?? "" },
    elevation,
    extrusion,
    name: names[1] ?? "",
    solidFill,
    associative,
    paths,
    style,
    patternType,
    pattern,
    pixelSize,
    seeds,
  };
}

/**
 * ⚠ Narrows a path to one arm, and **throws rather than casting**. A cast would
 * let a test that builds the wrong arm read the other one's fields as
 * `undefined` and still pass its `toEqual`.
 */
function segmentsOf(path: DwgWriteHatchPath): readonly DwgWriteHatchSegment[] {
  if (path.kind !== "segments") throw new Error("this boundary path is a polyline, not segments");
  return path.segments;
}

function polylineOf(path: DwgWriteHatchPath): DwgWriteHatchPolyline {
  if (path.kind !== "polyline") throw new Error("this boundary path is segments, not a polyline");
  return path.polyline;
}

function splineOf(segment: DwgWriteHatchSegment): Extract<DwgWriteHatchSegment, { kind: "spline" }> {
  if (segment.kind !== "spline") throw new Error(`this boundary segment is a ${segment.kind}, not a spline`);
  return segment;
}

// ────────────────────────────────────────────────────────────────────────────

interface Outcome {
  handle: number;
  complaint: string | null;
}

/**
 * Decodes one object, re-encodes it, and compares.
 *
 * ⚠ Four separate claims are checked per object and a failure names which: the
 * decoder agrees with `dwg.ts`; the decode ends where the object says it must;
 * the re-encoding is the same LENGTH; the re-encoded bits are identical.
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

// ⚠ Module level runs even when the suites below skip, so it reads the extract only if it is there.
const FILES_WITH_DIMENSIONS = (fixture === undefined ? [] : F.files).filter((f) => f.dimensions.length > 0);
const FILES_WITH_HATCHES = (fixture === undefined ? [] : F.files).filter((f) => f.hatches.length > 0);

// ────────────────────────────────────────────────────────────────────────────

describePrivate("⚠ the fixture says what it covers, and what the corpus never reaches", PRIVATE, () => {
  it("twenty-one drawings, three versions, and the populations it claims", () => {
    expect(F.files).toHaveLength(21);
    expect([...new Set(F.files.map((f) => f.version))].sort()).toEqual(["AC1024", "AC1027", "AC1032"]);
    expect(F.corpus.dimension).toBe(124);
    expect(F.corpus.hatch).toBe(185);
    expect(F.corpus.objects).toBe(44920);
    // ⚠ Not a sample. Every one of both populations is in the fixture.
    expect(F.files.reduce((s, f) => s + f.dimensions.length, 0)).toBe(124);
    expect(F.files.reduce((s, f) => s + f.hatches.length, 0)).toBe(185);
  });

  it("⛔⛔ ONE of the seven DIMENSION records exists in twenty-one drawings", () => {
    /**
     * ⚠⚠ **This is the answer to *which subtypes are there*, asserted rather
     * than remembered.** `dwgObjectMap.test.ts`'s `TYPES` table gives DIMENSION
     * seven codes; the corpus populates exactly one of them. The other six arms
     * of {@link writeDwgDimensionBody} have no file behind them.
     */
    expect(F.corpus.dimensionTypes).toEqual({ "0x15": 124 });
    expect(DWG_DIMENSION_TYPES).toEqual([0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1a]);
  });

  it("⚠⚠ the generator walked the WHOLE population and every one landed on its STRING data", () => {
    /**
     * ⛔⛔ **The sentence that retires both readers' *"undocumented tail"*.**
     * `dimensionComplete` and `hatchComplete` are counted by the generator's own
     * second decoder over all 124 and all 185 — and the mark they land on is the
     * first bit of the string data, not `dwgDataStreamEnd`.
     */
    expect(F.corpus.dimensionComplete).toBe(124);
    expect(F.corpus.hatchComplete).toBe(185);
  });

  it("⚠⚠ and it says which branches the corpus never takes", () => {
    // ⚠ Absent keys are zero counts — the generator only counts what it sees.
    expect(F.corpus.dimensionUnknownBit ?? 0).toBe(0);
    expect(F.corpus.dimensionFlipArrow ?? 0).toBe(0);
    expect(F.corpus.dimensionLongStringForm ?? 0).toBe(0);
    expect(F.corpus.dimensionAttachment).toEqual({ 5: 124 });
    expect(F.corpus.dimensionLinespacingStyle).toEqual({ 1: 124 });
    expect(F.corpus.hatchGradientFill ?? 0).toBe(0);
    expect(F.corpus.hatchDoubleHatch ?? 0).toBe(0);
    expect(F.corpus.hatchPolylineOpen ?? 0).toBe(0);
    expect(F.corpus.hatchExtrusion ?? 0).toBe(0);
    expect(F.corpus.hatchElevation ?? 0).toBe(0);
    expect(F.corpus.hatchLongStringForm ?? 0).toBe(0);
    expect(F.corpus.hatchSplineRational ?? 0).toBe(0);
    // ⛔⛔ The two boundary shapes the brief names, and neither exists.
    expect(F.corpus.hatchSegmentKinds).toEqual({ line: 1305, arc: 357 });

    // ⚠ The branches that ARE taken, and their sizes — so none of the loops
    // below is quietly vacuous.
    expect(F.corpus.dimensionUserText).toBe(6);
    expect(F.corpus.dimensionFlags1).toEqual({ 9: 21, 10: 3, 11: 100 });
    expect(F.corpus.hatchSolid).toBe(18);
    expect(F.corpus.hatchAssociative).toBe(71);
    expect(F.corpus.hatchPixelSize).toBe(22);
    expect(F.corpus.hatchSingleColorGradient).toBe(8);
    expect(F.corpus.hatchEmptyGradientName).toBe(7);
    expect(F.corpus.hatchPolylinePaths).toBe(36);
    expect(F.corpus.hatchPolylineWithBulges).toBe(15);
    expect(F.corpus.hatchNonZeroBulges).toBe(48);
    expect(F.corpus.hatchPathFlags).toEqual({ 1: 184, 7: 32, 16: 39, 23: 4 });
    expect(F.corpus.hatchBoundaryHandles).toBe(83);
    expect(F.corpus.hatchDashes).toBe(16);
    expect(F.corpus.hatchSeeds).toBe(209);
  });
});

// ────────────────────────────────────────────────────────────────────────────

describePrivate("⛔⛔⛔ every DIMENSION in twenty-one drawings, re-encoded bit for bit", PRIVATE, () => {
  it("124 dimensions from three drawings in two versions", () => {
    expect(FILES_WITH_DIMENSIONS.map((f) => f.dimensions.length).reduce((a, b) => a + b, 0)).toBe(124);
    expect([...new Set(FILES_WITH_DIMENSIONS.map((f) => f.version))].sort()).toEqual(["AC1024", "AC1032"]);
  });

  for (const file of FILES_WITH_DIMENSIONS) {
    const R2010 = dwgIsR2010Plus(file.version);
    const R2013 = dwgIsR2013Plus(file.version);
    const OBJECTS = bytesOf(file.dimensionObjects);

    it(`⛔ ${file.name} (${file.version}) — all ${file.dimensions.length}`, () => {
      const wrong: string[] = [];
      for (const d of file.dimensions) {
        const data = OBJECTS.subarray(d.at, d.at + d.length);
        const geometry = stringStream(data, R2010);
        const outcome = reencode(
          data,
          d.handle,
          R2010,
          R2013,
          (b, common, w) => {
            const strings = readDwgStringStream(data, R2010);
            if (!strings) throw new Error("the dimension has no string stream");
            const userText = strings.tu();
            const dimension: DwgWriteDimension = {
              common: decodeDimensionCommon(b, userText, R2010),
              body: decodeDimensionBody(b, common.type),
            };
            // ⚠ The decode is anchored to the shipping reader before it is used.
            const theirs = readDwgDimension(data, R2010, R2013);
            if (!theirs) throw new Error("dwg.ts refused the dimension");
            if (theirs.dimension.userText !== userText) throw new Error("user text disagrees with dwg.ts");
            if (theirs.dimension.measurement !== dimension.common.measurement) {
              throw new Error("measurement disagrees with dwg.ts");
            }
            if (theirs.dimension.flags !== dimension.common.flags1) throw new Error("flags disagree with dwg.ts");
            if (theirs.dimension.attachment !== dimension.common.attachment) {
              throw new Error("attachment disagrees with dwg.ts");
            }
            if (theirs.dataEnd !== b.position) throw new Error("dwg.ts stopped somewhere else");
            writeDwgDimension(w, common, dimension, R2010, R2013);
          },
          () => geometry?.start ?? null,
        );
        if (outcome.complaint) wrong.push(outcome.complaint);
      }
      expect(wrong.slice(0, 5)).toEqual([]);
      expect(wrong).toEqual([]);
    });

    it(`⚠⚠ ${file.name} — the string stream IS the "undocumented tail"`, () => {
      /**
       * ⛔⛔ **The arithmetic, per record.** `readDwgDimension` reports a tail of
       * `stringStreamBits`; this asserts that number equals the string
       * stream's own size — the `TU` bits plus the 16-bit size field — for every
       * dimension, across two file versions and three different user texts.
       * **A reading of those bits as a flag and two bytes cannot survive this.**
       */
      const wrong: string[] = [];
      for (const d of file.dimensions) {
        const data = OBJECTS.subarray(d.at, d.at + d.length);
        const theirs = readDwgDimension(data, R2010, R2013)!;
        const geometry = stringStream(data, R2010)!;
        const stringBits = geometry.end - geometry.start;
        const hex = d.handle.toString(16);
        if (theirs.stringStreamBits !== stringBits - 1) {
          wrong.push(`${hex}: tail ${theirs.stringStreamBits}, string stream ${stringBits - 1}`);
        }
        // ⚠ And the size arithmetic, from the text itself: a `BS` count, two
        // bytes per character, and the 16-bit size field.
        const expected = (d.userText.length === 0 ? 2 : d.userText.length <= 255 ? 10 : 18) +
          d.userText.length * 16 + 16;
        if (theirs.stringStreamBits !== expected) {
          wrong.push(`${hex}: ${JSON.stringify(d.userText)} predicts ${expected}, tail is ${theirs.stringStreamBits}`);
        }
      }
      expect(wrong).toEqual([]);
    });

    it(`⚠ ${file.name} — the string stream re-encodes bit for bit`, () => {
      const wrong: string[] = [];
      for (const d of file.dimensions) {
        const data = OBJECTS.subarray(d.at, d.at + d.length);
        const geometry = stringStream(data, R2010)!;
        const b = new DwgBits(data);
        decodeVerbatim(b, R2010, R2013);
        const dimension: DwgWriteDimension = {
          common: decodeDimensionCommon(b, d.userText, R2010),
          body: decodeDimensionBody(b, d.type),
        };
        const w = new DwgBitWriter();
        writeDwgStringStream(w, dwgDimensionStrings(dimension));
        const expected = bitsOf(data, geometry.end, geometry.start);
        const got = bitsOf(w.bytes(), w.position);
        const at = firstDifference(expected, got);
        if (at !== -1) wrong.push(`${d.handle.toString(16)}: string stream differs at bit ${at}`);
      }
      expect(wrong).toEqual([]);
    });

    it(`⚠⚠ ${file.name} — and the WHOLE object reassembles byte for byte`, () => {
      /**
       * ⚠⚠ **The end-to-end claim.** `writeDwgObject` recomputes §20.2's `MS`
       * and the R2010+ `MC` from the three streams, both counted from after the
       * `MC` rather than after the `MS`. Nothing else here would notice that one
       * byte, because every other position is derived from those same numbers.
       */
      const wrong: string[] = [];
      for (const d of file.dimensions) {
        const data = OBJECTS.subarray(d.at, d.at + d.length);
        const head = new DwgBits(data);
        const size = head.ms();
        const handleStreamBits = head.mc();
        const objectEnd = head.position + size * 8;
        const typeAt = head.position;
        const b = new DwgBits(data);
        const common = decodeVerbatim(b, R2010, R2013);
        const dimension: DwgWriteDimension = {
          common: decodeDimensionCommon(b, d.userText, R2010),
          body: decodeDimensionBody(b, d.type),
        };
        const body = new DwgBitWriter();
        writeDwgDimensionCommonData(body, dimension.common, R2010);
        writeDwgDimensionBody(body, dimension.body);
        const rebuilt = writeDwgObject({
          type: common.type,
          data: joinRuns(
            sliceBits(data, typeAt + typeBits(data, typeAt), b.position - body.position),
            dwgBitRun(body),
          ),
          strings: dwgDimensionStrings(dimension),
          handles: sliceBits(data, objectEnd - handleStreamBits, objectEnd),
        });
        const want = data.subarray(0, objectEnd / 8);
        if (rebuilt.length !== want.length || rebuilt.some((v, i) => v !== want[i])) {
          wrong.push(`${d.handle.toString(16)}: reassembled ${rebuilt.length} bytes against ${want.length}`);
        }
      }
      expect(wrong).toEqual([]);
    });
  }
});

const DEG = Math.PI / 180;
const near = (got: number, want: number) => Math.abs(got - want) <= 1e-9 * Math.max(1, Math.abs(want));

describePrivate("⚠⚠ the DXF twin — 124 dimensions, out of a different file by a different path", PRIVATE, () => {
  it("the points, the measurement, the attachment, the rotations and the text agree", () => {
    /**
     * ⚠ `dwgDimension.test.ts` makes this comparison for basement's 84. This
     * makes it for all 124 **and adds the two fields that reader drops from its
     * own output**: the version byte (DXF group 280) and the three arrow bits
     * (73/74/75), which the twin carries explicitly.
     */
    const wrong: string[] = [];
    const noGroup42: string[] = [];
    let compared = 0;
    for (const file of FILES_WITH_DIMENSIONS) {
      const R2010 = dwgIsR2010Plus(file.version);
      const R2013 = dwgIsR2013Plus(file.version);
      const OBJECTS = bytesOf(file.dimensionObjects);
      for (const d of file.dimensions) {
        if (!d.twin) continue;
        compared++;
        const data = OBJECTS.subarray(d.at, d.at + d.length);
        const b = new DwgBits(data);
        decodeVerbatim(b, R2010, R2013);
        const common = decodeDimensionCommon(b, d.userText, R2010);
        const body = decodeDimensionBody(b, d.type);
        const hex = `${file.name} ${d.handle.toString(16)}`;
        const t = d.twin;
        if (body.type !== DWG_TYPE_DIMENSION_LINEAR) {
          wrong.push(`${hex}: not linear`);
          continue;
        }
        if (t.p10 && !body.p10.every((v, i) => near(v, t.p10![i]!))) wrong.push(`${hex}: 10-pt`);
        else if (t.p13 && !body.p13.every((v, i) => near(v, t.p13![i]!))) wrong.push(`${hex}: 13-pt`);
        else if (t.p14 && !body.p14.every((v, i) => near(v, t.p14![i]!))) wrong.push(`${hex}: 14-pt`);
        else if (!common.textMidpoint.every((v, i) => near(v, t.textMidpoint[i]!))) wrong.push(`${hex}: 11-pt`);
        else if (t.measurement === null) {
          /**
           * ⚠⚠ **Four of the 124 have no group 42 in the twin, and the DWG says
           * their measurement is exactly 1.** Group 42 is read-only in DXF and
           * the reference application omitted it for these four alone. Recorded
           * with its value
           * rather than skipped — a skip here would be a hole a wrong
           * measurement could walk through, and this pins what the four say.
           */
          noGroup42.push(`${d.handle.toString(16)}=${common.measurement}`);
        } else if (!near(common.measurement, t.measurement)) {
          wrong.push(`${hex}: measurement`);
        }
        else if (common.attachment !== t.attachment) wrong.push(`${hex}: attachment`);
        else if (common.userText !== t.userText) wrong.push(`${hex}: user text`);
        else if (!near(body.rotation, (t.rotationDegrees ?? 0) * DEG)) wrong.push(`${hex}: rotation`);
        else if (!near(body.extensionRotation, (t.extRotationDegrees ?? 0) * DEG)) wrong.push(`${hex}: ext rot`);
        // ⚠⚠ The two the reader drops — the twin prints both explicitly.
        else if (common.versionByte !== t.versionByte) wrong.push(`${hex}: version byte`);
        else if (common.unknownBit !== (t.bits[0] === 1)) wrong.push(`${hex}: the unknown R2007 bit`);
        else if (common.flipArrow1 !== (t.bits[1] === 1)) wrong.push(`${hex}: flip arrow 1`);
        else if (common.flipArrow2 !== (t.bits[2] === 1)) wrong.push(`${hex}: flip arrow 2`);
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toEqual([]);
    expect(compared, "no dimension had a twin — the comparison was vacuous").toBe(124);
    expect(noGroup42.sort()).toEqual(["5acb5=1", "5acef=1", "5b06a=1", "5b076=1"]);
  });

  it("⛔⛔ Flags 1 and the twin's group 70 — the relation section 20.4.22 states, on all 124", () => {
    /**
     * ⛔⛔ **`Flags 1` is not group 70, and §20.4.22 says exactly how the two are
     * related**: *"Bit 0: The OPPOSITE of bit 7 (128) of 70. Bit 1: Same as bit
     * 5 (32) of the 70."* `readDwgDimension` carries the byte unconverted and
     * says so, and nothing in this repository has ever checked the sentence.
     *
     * ⚠⚠ **It holds on all 124, and the three values partition the corpus
     * exactly** — 100 records with `flags1 = 11` and group 70 = 32, 21 with
     * `flags1 = 9` and group 70 absent (the DXF default 0), 3 with
     * `flags1 = 10` and group 70 = 160. Two bits of an eight-bit field now have
     * a cross-format meaning rather than a measured constant.
     *
     * ⚠ The other six bits of `Flags 1` remain unexplained — and `11 = 8|2|1`
     * and `9 = 8|1` both set bit 3, which §20.4.22 does not mention at all.
     */
    const wrong: string[] = [];
    const seen = new Map<string, number>();
    for (const file of FILES_WITH_DIMENSIONS) {
      const R2010 = dwgIsR2010Plus(file.version);
      const R2013 = dwgIsR2013Plus(file.version);
      const OBJECTS = bytesOf(file.dimensionObjects);
      for (const d of file.dimensions) {
        if (!d.twin) continue;
        const data = OBJECTS.subarray(d.at, d.at + d.length);
        const b = new DwgBits(data);
        decodeVerbatim(b, R2010, R2013);
        const common = decodeDimensionCommon(b, d.userText, R2010);
        // ⚠ The twin omits group 70 when it is 0 — a DXF default, not a gap.
        const seventy = d.twin.flags70 ?? 0;
        const key = `${common.flags1}/${seventy}`;
        seen.set(key, (seen.get(key) ?? 0) + 1);
        const bit0 = common.flags1 & 1;
        const bit1 = (common.flags1 >> 1) & 1;
        if (bit0 === ((seventy >> 7) & 1)) {
          wrong.push(`${d.handle.toString(16)}: Flags 1 bit 0 is not the OPPOSITE of bit 128 of ${seventy}`);
        }
        if (bit1 !== ((seventy >> 5) & 1)) {
          wrong.push(`${d.handle.toString(16)}: Flags 1 bit 1 does not match bit 32 of ${seventy}`);
        }
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toEqual([]);
    expect(Object.fromEntries(seen)).toEqual({ "11/32": 100, "9/0": 21, "10/160": 3 });
  });

  it("⚠ what the twin genuinely cannot see — group 52, stated rather than assumed", () => {
    /**
     * ⚠⚠ **The extension rotation is absent from all 124 DXF records**, so the
     * comparison above proves nothing about it beyond its being zero. Its only
     * evidence is the bit-identical re-encoding — the same shape of blindness
     * `dwgDimension.test.ts` records for groups 72, 41, 51, 53 and 54.
     */
    const twins = FILES_WITH_DIMENSIONS.flatMap((f) => f.dimensions).filter((d) => d.twin);
    expect(twins).toHaveLength(124);
    expect(twins.every((d) => d.twin!.extRotationDegrees === null)).toBe(true);
    expect(new Set(twins.map((d) => d.twin!.versionByte))).toEqual(new Set([0]));
  });
});

describePrivate("⛔⛔⛔ every HATCH in twenty-one drawings, re-encoded bit for bit", PRIVATE, () => {
  it("185 hatches from eight drawings in three versions", () => {
    expect(FILES_WITH_HATCHES.map((f) => f.hatches.length).reduce((a, b) => a + b, 0)).toBe(185);
    expect(FILES_WITH_HATCHES).toHaveLength(8);
    expect([...new Set(FILES_WITH_HATCHES.map((f) => f.version))].sort()).toEqual([
      "AC1024",
      "AC1027",
      "AC1032",
    ]);
  });

  for (const file of FILES_WITH_HATCHES) {
    const R2010 = dwgIsR2010Plus(file.version);
    const R2013 = dwgIsR2013Plus(file.version);
    const OBJECTS = bytesOf(file.hatchObjects);

    it(`⛔ ${file.name} (${file.version}) — all ${file.hatches.length}`, () => {
      const wrong: string[] = [];
      for (const h of file.hatches) {
        const data = OBJECTS.subarray(h.at, h.at + h.length);
        const geometry = stringStream(data, R2010);
        const outcome = reencode(
          data,
          h.handle,
          R2010,
          R2013,
          (b, common, w) => {
            const hatch = decodeHatchBody(b, [h.gradientName, h.name], R2010);
            // ⚠ The decode is anchored to the shipping reader before it is used.
            const theirs = readDwgHatch(data, R2010, R2013);
            if (!theirs) throw new Error("dwg.ts refused the hatch");
            if (theirs.hatch.name !== hatch.name) throw new Error("the pattern name disagrees with dwg.ts");
            if (theirs.hatch.solidFill !== hatch.solidFill) throw new Error("solid fill disagrees with dwg.ts");
            if (theirs.hatch.paths.length !== hatch.paths.length) throw new Error("path count disagrees");
            if (theirs.hatch.definition.length !== (hatch.pattern?.definition.length ?? 0)) {
              throw new Error("definition line count disagrees");
            }
            if (theirs.hatch.style !== hatch.style) throw new Error("style disagrees with dwg.ts");
            if (theirs.dataEnd !== b.position) throw new Error("dwg.ts stopped somewhere else");
            writeDwgHatch(w, common, hatch, R2010, R2013);
          },
          () => geometry?.start ?? null,
        );
        if (outcome.complaint) wrong.push(outcome.complaint);
      }
      expect(wrong.slice(0, 5)).toEqual([]);
      expect(wrong).toEqual([]);
    });

    it(`⚠⚠ ${file.name} — the string stream IS the "undocumented tail", and the ORDER is gradient first`, () => {
      const wrong: string[] = [];
      for (const h of file.hatches) {
        const data = OBJECTS.subarray(h.at, h.at + h.length);
        const theirs = readDwgHatch(data, R2010, R2013)!;
        const geometry = stringStream(data, R2010)!;
        const hex = `${h.handle.toString(16)} ${h.name}`;
        if (theirs.stringStreamBits !== geometry.end - geometry.start - 1) {
          wrong.push(`${hex}: tail ${theirs.stringStreamBits}, string stream ${geometry.end - geometry.start - 1}`);
        }
        const cost = (s: string) => (s.length === 0 ? 2 : s.length <= 255 ? 10 : 18) + s.length * 16;
        const expected = cost(h.gradientName) + cost(h.name) + 16;
        if (theirs.stringStreamBits !== expected) {
          wrong.push(`${hex}: ${JSON.stringify([h.gradientName, h.name])} predicts ${expected}, tail is ${theirs.stringStreamBits}`);
        }
        // ⚠ And the two strings are in the writer's order, gradient first.
        const b = new DwgBits(data);
        decodeVerbatim(b, R2010, R2013);
        const hatch = decodeHatchBody(b, [h.gradientName, h.name], R2010);
        const w = new DwgBitWriter();
        writeDwgStringStream(w, dwgHatchStrings(hatch));
        const at = firstDifference(bitsOf(data, geometry.end, geometry.start), bitsOf(w.bytes(), w.position));
        if (at !== -1) wrong.push(`${hex}: string stream differs at bit ${at}`);
      }
      expect(wrong.slice(0, 5)).toEqual([]);
      expect(wrong).toEqual([]);
    });

    it(`⚠⚠ ${file.name} — and the WHOLE object reassembles byte for byte`, () => {
      const wrong: string[] = [];
      for (const h of file.hatches) {
        const data = OBJECTS.subarray(h.at, h.at + h.length);
        const head = new DwgBits(data);
        const size = head.ms();
        const handleStreamBits = head.mc();
        const objectEnd = head.position + size * 8;
        const typeAt = head.position;
        const b = new DwgBits(data);
        const common = decodeVerbatim(b, R2010, R2013);
        const hatch = decodeHatchBody(b, [h.gradientName, h.name], R2010);
        const body = new DwgBitWriter();
        writeDwgHatchBody(body, hatch, R2010);
        const rebuilt = writeDwgObject({
          type: common.type,
          data: joinRuns(
            sliceBits(data, typeAt + typeBits(data, typeAt), b.position - body.position),
            dwgBitRun(body),
          ),
          strings: dwgHatchStrings(hatch),
          handles: sliceBits(data, objectEnd - handleStreamBits, objectEnd),
        });
        const want = data.subarray(0, objectEnd / 8);
        if (rebuilt.length !== want.length || rebuilt.some((v, i) => v !== want[i])) {
          wrong.push(`${h.handle.toString(16)}: reassembled ${rebuilt.length} bytes against ${want.length}`);
        }
      }
      expect(wrong).toEqual([]);
    });

    it(`⚠ ${file.name} — the boundary handle count the handle stream has to match`, () => {
      /**
       * ⚠ `readDwgHatch` sums the per-path counts and discards the sum.
       * `dwgHatchBoundaryHandleCount` is what a handle-stream writer has to
       * agree with, so it is asserted against the decode rather than assumed.
       */
      for (const h of file.hatches) {
        const data = OBJECTS.subarray(h.at, h.at + h.length);
        const b = new DwgBits(data);
        decodeVerbatim(b, R2010, R2013);
        const hatch = decodeHatchBody(b, [h.gradientName, h.name], R2010);
        expect(dwgHatchBoundaryHandleCount(hatch)).toBe(
          hatch.paths.reduce((s, p) => s + p.boundaryHandles, 0),
        );
        expect(dwgHatchHasPixelSize(hatch)).toBe(hatch.paths.some((p) => (p.flag & 4) !== 0));
      }
    });
  }
});

describePrivate("⚠⚠ the DXF twin — 165 hatches, with the boundary read a SECOND way", PRIVATE, () => {
  it("⛔⛔ the path flag decides the shape in BOTH formats, and they agree path for path", () => {
    /**
     * ⛔⛔ **This is the defect class, checked across the seam.** In DXF, group
     * 72 means *"edge type"* inside a segment path and *"bulges present"* inside
     * a polyline one — the same flag-decides-the-shape ambiguity the DWG's path
     * flag carries. A writer that got the DWG flag wrong would disagree with the
     * twin here even though both files parse.
     */
    const wrong: string[] = [];
    let comparedPaths = 0;
    let comparedHatches = 0;
    for (const file of FILES_WITH_HATCHES) {
      const R2010 = dwgIsR2010Plus(file.version);
      const R2013 = dwgIsR2013Plus(file.version);
      const OBJECTS = bytesOf(file.hatchObjects);
      for (const h of file.hatches) {
        if (!h.twin?.boundary) continue;
        comparedHatches++;
        const data = OBJECTS.subarray(h.at, h.at + h.length);
        const b = new DwgBits(data);
        decodeVerbatim(b, R2010, R2013);
        const hatch = decodeHatchBody(b, [h.gradientName, h.name], R2010);
        const hex = `${file.name} ${h.handle.toString(16)}`;
        const t = h.twin;
        if (hatch.name !== t.name) wrong.push(`${hex}: name ${hatch.name} vs ${t.name}`);
        if (hatch.solidFill !== (t.solid === 1)) wrong.push(`${hex}: solid`);
        if (hatch.associative !== (t.associative === 1)) wrong.push(`${hex}: associative`);
        if (hatch.style !== t.style) wrong.push(`${hex}: style`);
        if (hatch.patternType !== t.patternType) wrong.push(`${hex}: pattern type`);
        if (hatch.seeds.length !== (t.numSeeds ?? 0)) wrong.push(`${hex}: seed count`);
        if ((hatch.pattern?.definition.length ?? 0) !== (t.numDefLines ?? 0)) wrong.push(`${hex}: definition lines`);
        if (hatch.pattern && !near(hatch.pattern.angle, (t.angleDegrees ?? 0) * DEG)) wrong.push(`${hex}: angle`);
        if (hatch.paths.length !== t.boundary!.numPaths) {
          wrong.push(`${hex}: ${hatch.paths.length} paths vs ${t.boundary!.numPaths}`);
          continue;
        }
        for (let p = 0; p < hatch.paths.length; p++) {
          comparedPaths++;
          const mine = hatch.paths[p]!;
          const twin = t.boundary!.paths[p]!;
          if (mine.flag !== twin.flag) wrong.push(`${hex}: path ${p} flag ${mine.flag} vs ${twin.flag}`);
          else if ((mine.kind === "polyline") !== twin.polyline) wrong.push(`${hex}: path ${p} kind`);
          else if (mine.kind === "polyline") {
            if (mine.polyline.vertices.length !== twin.count) wrong.push(`${hex}: path ${p} vertex count`);
          } else {
            if (mine.segments.length !== twin.count) wrong.push(`${hex}: path ${p} segment count`);
            else {
              const kinds = mine.segments.map((s) => ({ line: 1, arc: 2, ellipse: 3, spline: 4 })[s.kind]);
              if (kinds.join() !== twin.edgeTypes.join()) wrong.push(`${hex}: path ${p} edge types`);
            }
          }
          if (mine.boundaryHandles !== twin.boundaryHandles) wrong.push(`${hex}: path ${p} handle count`);
        }
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toEqual([]);
    expect(comparedHatches, "no hatch had a twin — the comparison was vacuous").toBe(165);
    expect(comparedPaths).toBeGreaterThan(200);
  });

  it("⛔⛔ the PIXEL SIZE and the gradient block — the twin carries both, on exactly the records that have them", () => {
    /**
     * ⛔⛔ **This is the field whose PRESENCE is decided hundreds of bits away.**
     * §20.4.75 writes `pixelsize` only when some boundary path sets flag bit 4,
     * and `readDwgHatch` consumes it and drops it — so nothing in this
     * repository has ever compared its VALUE against anything.
     *
     * ⚠⚠ **The reference application's DXF prints group 47 on exactly 22 of the
     * 165 twinned hatches, and they are exactly the 22 whose path flags set bit
     * 4.** So the
     * twin confirms the CONDITION as well as the value: a writer that summoned
     * the field on the wrong records would disagree here even though both files
     * parse.
     *
     * ⚠ The gradient block is thinner: 14 of the 165 twins print groups 450 and
     * 470, and all 14 say `0` and `"LINEAR"`. The other seven gradient fields
     * and both colors appear in no DXF record at all, so their only evidence is
     * the bit-identical re-encoding of 185 objects.
     */
    const wrong: string[] = [];
    let withPixel = 0;
    let withGradientGroups = 0;
    for (const file of FILES_WITH_HATCHES) {
      const R2010 = dwgIsR2010Plus(file.version);
      const R2013 = dwgIsR2013Plus(file.version);
      const OBJECTS = bytesOf(file.hatchObjects);
      for (const h of file.hatches) {
        if (!h.twin) continue;
        const data = OBJECTS.subarray(h.at, h.at + h.length);
        const b = new DwgBits(data);
        decodeVerbatim(b, R2010, R2013);
        const hatch = decodeHatchBody(b, [h.gradientName, h.name], R2010);
        const hex = `${file.name} ${h.handle.toString(16)}`;
        const twinHasPixel = h.twin.pixelSize !== null;
        if (twinHasPixel !== dwgHatchHasPixelSize(hatch)) {
          wrong.push(`${hex}: the twin ${twinHasPixel ? "has" : "has no"} group 47 and the path flags disagree`);
        } else if (twinHasPixel) {
          withPixel++;
          if (!near(hatch.pixelSize, h.twin.pixelSize!)) {
            wrong.push(`${hex}: pixel size ${hatch.pixelSize} vs ${h.twin.pixelSize}`);
          }
        }
        if (h.twin.isGradient !== null) {
          withGradientGroups++;
          if (hatch.gradient.isGradient !== h.twin.isGradient) wrong.push(`${hex}: group 450`);
          if (hatch.gradient.name !== h.twin.gradientName) wrong.push(`${hex}: group 470`);
        }
        if (h.twin.double !== null && hatch.pattern && hatch.pattern.doubleHatch !== (h.twin.double === 1)) {
          wrong.push(`${hex}: group 77`);
        }
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toEqual([]);
    expect(withPixel, "the pixel-size comparison was vacuous").toBe(22);
    expect(withGradientGroups, "the gradient comparison was vacuous").toBe(14);
  });

  it("⚠ what the twin genuinely cannot see — seven gradient fields and both colors", () => {
    /**
     * ⚠⚠ **Stated rather than discovered later.** No DXF record in the corpus
     * prints groups 451, 452, 453, 460, 461, 462 or 463, so the reserved word,
     * the single-color flag, the tint, both angles and all 356 gradient colors
     * are evidenced only by the bit-identical re-encoding.
     */
    const twins = FILES_WITH_HATCHES.flatMap((f) => f.hatches).filter((h) => h.twin);
    expect(twins).toHaveLength(165);
    expect(F.corpus.hatchGradientColors).toBe(356);
  });
});

// ────────────────────────────────────────────────────────────────────────────
// The branches no real entity reaches — hand-built, and said to be hand-built.
// ────────────────────────────────────────────────────────────────────────────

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

/**
 * ⚠⚠ **Every value DISTINCT, so a transposition cannot pass.** A fixture whose
 * points share a coordinate cannot tell two orders apart — the same failure a
 * square fixture had for an edge swap.
 */
const PLAIN_DIMENSION_COMMON: DwgWriteDimensionCommon = {
  versionByte: 0,
  extrusion: [0, 0, 1],
  textMidpoint: [11.1, 11.2],
  elevation: 2.5,
  flags1: 11,
  userText: "",
  textRotation: 0.25,
  horizontalDirection: 0.5,
  insertScale: [1.25, 1.5, 1.75],
  insertRotation: 0.75,
  attachment: 5,
  linespacingStyle: 1,
  linespacingFactor: 1,
  measurement: 70.5,
  unknownBit: false,
  flipArrow1: false,
  flipArrow2: false,
  insertionPoint: [12.1, 12.2],
};

const P10: Point3 = [10.1, 10.2, 10.3];
const P13: Point3 = [13.1, 13.2, 13.3];
const P14: Point3 = [14.1, 14.2, 14.3];
const P15: Point3 = [15.1, 15.2, 15.3];
const P16: Point2 = [16.1, 16.2];

/** Writes a dimension body and reads it straight back through the decoder. */
function roundTripDimension(
  common: DwgWriteDimensionCommon,
  body: DwgWriteDimensionBody,
  r2010Plus = true,
): { common: DwgWriteDimensionCommon; body: DwgWriteDimensionBody } {
  const w = new DwgBitWriter();
  writeDwgDimensionCommonData(w, common, r2010Plus);
  writeDwgDimensionBody(w, body);
  const b = new DwgBits(w.bytes());
  const got = {
    common: decodeDimensionCommon(b, common.userText, r2010Plus),
    body: decodeDimensionBody(b, body.type),
  };
  expect(b.position, "the decode consumed a different number of bits than the write produced").toBe(w.position);
  return got;
}

describe("⛔⛔ DIMENSION — the six records no drawing in the corpus contains", () => {
  it("⚠⚠ all seven round trip, and every one ends at a DIFFERENT bit", () => {
    /**
     * ⛔⛔ **The lengths are the evidence that the seven arms are seven arms.**
     * If two of them wrote the same fields in the same order they would be the
     * same length — so the distinct-count below is what a copy-paste defect
     * between two arms fails.
     *
     * ⚠ **This is Draft marking its own homework.** 124 of 124 real dimensions
     * are LINEAR; the other six exist only here and in §20.4.23 and
     * §20.4.25–§20.4.29.
     */
    const bodies: DwgWriteDimensionBody[] = [
      { type: DWG_TYPE_DIMENSION_ORDINATE, p10: P10, p13: P13, p14: P14, flags2: 64 },
      { type: DWG_TYPE_DIMENSION_LINEAR, p13: P13, p14: P14, p10: P10, extensionRotation: 0.3, rotation: 0.7 },
      { type: DWG_TYPE_DIMENSION_ALIGNED, p13: P13, p14: P14, p10: P10, extensionRotation: 0.3 },
      { type: DWG_TYPE_DIMENSION_ANGULAR_3PT, p10: P10, p13: P13, p14: P14, p15: P15 },
      { type: DWG_TYPE_DIMENSION_ANGULAR_2LINE, p16: P16, p13: P13, p14: P14, p15: P15, p10: P10 },
      { type: DWG_TYPE_DIMENSION_RADIUS, p10: P10, p15: P15, leaderLength: 4.5 },
      { type: DWG_TYPE_DIMENSION_DIAMETER, p15: P15, p10: P10, leaderLength: 4.5 },
    ];
    expect(bodies.map((x) => x.type)).toEqual([...DWG_DIMENSION_TYPES]);

    const lengths: number[] = [];
    for (const body of bodies) {
      const got = roundTripDimension(PLAIN_DIMENSION_COMMON, body);
      expect(got.body, `0x${body.type.toString(16)} did not survive its own round trip`).toEqual(body);
      expect(got.common).toEqual(PLAIN_DIMENSION_COMMON);
      const w = new DwgBitWriter();
      writeDwgDimensionBody(w, body);
      lengths.push(w.position);
    }
    // ⚠ Aligned (3 points + 1 angle) and angular-3pt (4 points) are the pair
    // most likely to collide; they do not.
    expect(new Set(lengths).size, `two of the seven bodies are the same length: ${lengths.join()}`).toBe(6);
    // ⚠ The one genuine tie, named rather than hidden: RADIUS and DIAMETER hold
    // the same three fields in the opposite order.
    expect(lengths[5]).toBe(lengths[6]);
  });

  it("⛔⛔ RADIUS and DIAMETER hold the same fields and the OPPOSITE order", () => {
    /**
     * ⛔ **The one pair a length check cannot separate**, so it is separated by
     * value. A radius body decoded as a diameter comes back with 10 and 15
     * swapped — and both are points, and the dimension still draws.
     */
    const radius: DwgWriteDimensionBody = { type: DWG_TYPE_DIMENSION_RADIUS, p10: P10, p15: P15, leaderLength: 4.5 };
    const w = new DwgBitWriter();
    writeDwgDimensionBody(w, radius);
    const asDiameter = decodeDimensionBody(new DwgBits(w.bytes()), DWG_TYPE_DIMENSION_DIAMETER);
    expect(asDiameter.type).toBe(DWG_TYPE_DIMENSION_DIAMETER);
    if (asDiameter.type !== DWG_TYPE_DIMENSION_DIAMETER) throw new Error("unreachable");
    expect(asDiameter.p15).toEqual(P10);
    expect(asDiameter.p10).toEqual(P15);
    expect(asDiameter.leaderLength).toBe(4.5);
  });

  it("⚠⚠ ANGULAR 2-LINE opens with a 2RD, and that is 4 bits more than a 3BD would be", () => {
    /**
     * ⚠ §20.4.27's 16-point is a `2RD` — two RAW doubles. Every other arm opens
     * with a `3BD`. Written compressed, a 16-point of (0, 0) would cost 4 bits
     * instead of 128 and displace the whole record.
     */
    const w = new DwgBitWriter();
    writeDwgDimensionBody(w, {
      type: DWG_TYPE_DIMENSION_ANGULAR_2LINE,
      p16: [0, 0],
      p13: P13,
      p14: P14,
      p15: P15,
      p10: P10,
    });
    const zeros = new DwgBitWriter();
    zeros.rd2([0, 0]);
    expect(zeros.position).toBe(128);
    expect(bitsOf(w.bytes(), 128)).toBe("0".repeat(128));
  });

  it("⚠⚠ the three R2007 bits and the version byte vanish below R2010 — and NOTHING else moves", () => {
    /**
     * ⚠ 0 of 124 real dimensions are below R2010, so this gate has no file
     * behind it in either direction. The difference is exactly 8 + 3 bits.
     */
    const body: DwgWriteDimensionBody = {
      type: DWG_TYPE_DIMENSION_LINEAR,
      p13: P13,
      p14: P14,
      p10: P10,
      extensionRotation: 0.3,
      rotation: 0.7,
    };
    const modern = new DwgBitWriter();
    writeDwgDimensionCommonData(modern, PLAIN_DIMENSION_COMMON, true);
    const old = new DwgBitWriter();
    writeDwgDimensionCommonData(old, PLAIN_DIMENSION_COMMON, false);
    expect(modern.position - old.position).toBe(11);
    const got = roundTripDimension({ ...PLAIN_DIMENSION_COMMON, versionByte: 7 }, body, false);
    // ⚠ Below R2010 the version byte is not on the wire, so it reads back as 0.
    expect(got.common.versionByte).toBe(0);
    expect(got.body).toEqual(body);
  });

  it("⚠⚠ the VERSION BYTE is a field, and 124 of 124 real records hold it at 0", () => {
    /**
     * ⛔ **A mutant that wrote a constant `0` here survived every real file and
     * every other case in this file.** §20.4.22 calls the byte *"0 = R2010"*, so
     * a later version would write something else — and a writer that had
     * hard-coded the zero would be discovered by the file it could not
     * reproduce, which is the worst place to discover it.
     */
    const got = roundTripDimension({ ...PLAIN_DIMENSION_COMMON, versionByte: 3 }, {
      type: DWG_TYPE_DIMENSION_ALIGNED,
      p13: P13,
      p14: P14,
      p10: P10,
      extensionRotation: 0.3,
    });
    expect(got.common.versionByte).toBe(3);
    expect(roundTripDimension(PLAIN_DIMENSION_COMMON, {
      type: DWG_TYPE_DIMENSION_ALIGNED,
      p13: P13,
      p14: P14,
      p10: P10,
      extensionRotation: 0.3,
    }).common.versionByte).toBe(0);
  });

  it("⚠⚠ the three arrow bits are three DIFFERENT fields — all clear in 124 of 124", () => {
    /**
     * ⛔ A transposition of `flipArrow1` and `flipArrow2` is invisible to the
     * whole corpus, because both are clear in every real record. Set one at a
     * time.
     */
    for (const which of ["unknownBit", "flipArrow1", "flipArrow2"] as const) {
      const got = roundTripDimension({ ...PLAIN_DIMENSION_COMMON, [which]: true }, {
        type: DWG_TYPE_DIMENSION_ALIGNED,
        p13: P13,
        p14: P14,
        p10: P10,
        extensionRotation: 0.3,
      });
      expect(got.common.unknownBit, which).toBe(which === "unknownBit");
      expect(got.common.flipArrow1, which).toBe(which === "flipArrow1");
      expect(got.common.flipArrow2, which).toBe(which === "flipArrow2");
    }
  });

  it("⛔ and it REFUSES the records that would draw as another kind of dimension", () => {
    /**
     * ⚠⚠ **Each assertion names the GUARD, not a number.** A refusal test whose
     * regex matches a different guard's sentence passes against a missing guard
     * — that happened twice in this repository on one day, and the fix was to
     * assert on wording only the intended guard produces.
     */
    const w = () => new DwgBitWriter();
    const linear: DwgWriteDimension = {
      common: PLAIN_DIMENSION_COMMON,
      body: { type: DWG_TYPE_DIMENSION_LINEAR, p13: P13, p14: P14, p10: P10, extensionRotation: 0, rotation: 0 },
    };
    expect(() =>
      writeDwgDimension(w(), PLAIN_COMMON(DWG_TYPE_DIMENSION_ALIGNED), linear, true, true),
    ).toThrow(/under another record's type code still draws/);
    expect(() => writeDwgDimension(w(), PLAIN_COMMON(0x13), linear, true, true)).toThrow(
      /the entity header says 0x13/,
    );
    // ⚠ A LINE's type code is not in the family at all — and the type-agreement
    // guard fires first, so the family guard needs a body that agrees with it.
    expect(() =>
      writeDwgDimension(
        w(),
        PLAIN_COMMON(0x13),
        { ...linear, body: { ...linear.body, type: 0x13 } } as unknown as DwgWriteDimension,
        true,
        true,
      ),
    ).toThrow(/is not one of the seven DIMENSION type codes/);
    expect(() =>
      writeDwgDimensionCommonData(w(), { ...PLAIN_DIMENSION_COMMON, flags1: 256 }, true),
    ).toThrow(/Flags 1 must be a byte/);
    expect(() =>
      writeDwgDimensionCommonData(w(), { ...PLAIN_DIMENSION_COMMON, versionByte: -1 }, true),
    ).toThrow(/version byte must be a byte/);
    expect(() =>
      writeDwgDimensionBody(w(), { type: DWG_TYPE_DIMENSION_ORDINATE, p10: P10, p13: P13, p14: P14, flags2: 300 }),
    ).toThrow(/Flags 2 must be a byte/);
  });
});

// ────────────────────────────────────────────────────────────────────────────

const PLAIN_HATCH: DwgWriteHatch = {
  gradient: {
    isGradient: 0,
    reserved: 0,
    angle: 0,
    shift: 0,
    singleColor: 0,
    tint: 1,
    colors: [
      // ⚠ `bl()` reads a `BL` through `rl()`, which is SIGNED — every real
      // gradient RGB in the corpus comes back negative. A value written as an
      // unsigned 0xC2……… round trips to its signed reading, so the fixtures
      // here carry the signed form the file actually holds.
      { value: 0, unknownShort: 0, rgb: 0xc2410000 | 0, ignoredByte: 0 },
      { value: 1, unknownShort: 0, rgb: 0xc2ff00ff | 0, ignoredByte: 0 },
    ],
    name: "LINEAR",
  },
  elevation: 0,
  extrusion: [0, 0, 1],
  name: "STEEL",
  solidFill: false,
  associative: true,
  paths: [
    {
      flag: 1,
      kind: "segments",
      segments: [
        { kind: "line", a: [0, 0], b: [4, 0] },
        { kind: "line", a: [4, 0], b: [0, 0] },
      ],
      boundaryHandles: 1,
    },
  ],
  style: 1,
  patternType: 1,
  pattern: { angle: 0, scale: 2, doubleHatch: false, definition: [{ angle: 0.5, origin: [1, 2], offset: [3, 4], dashes: [0.25, -0.25] }] },
  pixelSize: 0,
  seeds: [[1, 1]],
};

/** Writes a hatch body and reads it straight back through the decoder. */
function roundTripHatch(hatch: DwgWriteHatch, r2010Plus = true): DwgWriteHatch {
  const w = new DwgBitWriter();
  writeDwgHatchBody(w, hatch, r2010Plus);
  const b = new DwgBits(w.bytes());
  const got = decodeHatchBody(b, dwgHatchStrings(hatch), r2010Plus);
  expect(b.position, "the decode consumed a different number of bits than the write produced").toBe(w.position);
  return got;
}

describe("⛔⛔ HATCH — the boundary branches no hatch in twenty-one drawings takes", () => {
  it("⚠ the plain case round trips, so the cases below differ in ONE thing", () => {
    expect(roundTripHatch(PLAIN_HATCH)).toEqual(PLAIN_HATCH);
  });

  it("⛔⛔ an ELLIPSE boundary segment — 0 of 1,662 real segments", () => {
    /**
     * ⛔⛔ **The ellipse arm carries TWO `2RD` pairs where the arc arm carries
     * one**, so an ellipse decoded as an arc reads the major axis's X as a
     * radius and its Y as a start angle, and every segment after it shifts by
     * 128 bits. Nothing throws; the boundary closes on different points.
     *
     * ⚠ Every value distinct, so the six fields cannot be transposed silently.
     */
    const ellipse: DwgWriteHatchSegment = {
      kind: "ellipse",
      center: [1.5, 2.5],
      majorEnd: [3.5, 4.5],
      ratio: 0.375,
      start: 0.125,
      end: 2.625,
      ccw: true,
    };
    const hatch: DwgWriteHatch = {
      ...PLAIN_HATCH,
      paths: [{ flag: 1, kind: "segments", segments: [ellipse], boundaryHandles: 0 }],
    };
    const got = roundTripHatch(hatch);
    expect(got).toEqual(hatch);

    /**
     * ⚠⚠ **And the arc reading of the same bits is a DIFFERENT SHAPE, not an
     * error.** The type byte is changed from 3 to 2 in the written bits and the
     * decode is asked again: it comes back with the major axis's X as the
     * radius and its Y as the start angle, and the whole record after it moves.
     * That is what makes the byte load-bearing, and it is asserted rather than
     * described.
     */
    const w = new DwgBitWriter();
    writeDwgHatchBody(w, hatch, true);
    const bits = bitsOf(w.bytes(), w.position);

    // ⚠ The ARC arm's type byte is 2 and the ellipse's is 3, so the two records
    // are ONE BIT apart — located by writing both and diffing, rather than by
    // searching for a byte pattern that also occurs in the coordinates.
    const asArcSource: DwgWriteHatch = {
      ...hatch,
      paths: [
        {
          flag: 1,
          kind: "segments",
          segments: [{ kind: "arc", center: ellipse.center, radius: 1, start: 0, end: 1, ccw: true }],
          boundaryHandles: 0,
        },
      ],
    };
    const arcWriter = new DwgBitWriter();
    writeDwgHatchBody(arcWriter, asArcSource, true);
    const typeBit = firstDifference(bits, bitsOf(arcWriter.bytes(), arcWriter.position));
    expect(bits[typeBit], "the ellipse and the arc differ somewhere other than the type byte").toBe("1");

    const asArcBits = bits.slice(0, typeBit) + "0" + bits.slice(typeBit + 1);
    const asArc = decodeHatchBody(new DwgBits(bytesOfBits(asArcBits)), dwgHatchStrings(hatch), true);
    const arc = segmentsOf(asArc.paths[0]!)[0]!;
    expect(arc.kind).toBe("arc");
    if (arc.kind !== "arc") throw new Error("unreachable");
    // ⚠ The first `2RD` survives — the two arms agree that far, which is what
    // makes the rest of the divergence silent.
    expect(arc.center).toEqual(ellipse.center);
    // ⚠⚠ And nothing after it does. The radius is a DENORMAL read out of the
    // major axis shifted by the `BD` code's two bits, the style comes back
    // 24576 instead of 1, the single seed point is gone, and **the decode does
    // not throw at any point**. One bit.
    expect(arc.radius).not.toBe(ellipse.majorEnd[0]);
    expect(arc.radius).not.toBe(ellipse.ratio);
    expect(arc.radius).toBeLessThan(1e-300);
    expect(asArc.style).not.toBe(hatch.style);
    expect(asArc.seeds).toHaveLength(0);
    expect(hatch.seeds).toHaveLength(1);
  });

  it("⛔⛔ a SPLINE boundary segment, rational and not — 0 of 1,662 real segments", () => {
    /**
     * ⛔⛔ **The weights are INTERLEAVED with the control points**, exactly as
     * §20.4.40's are. A block of weights after the control net reads back as a
     * spline whose net is the first half of the numbers.
     *
     * ⚠ And this record's weights are gated on `isrational` alone — there is no
     * separate weight bit, unlike §20.4.40's.
     */
    const plain: DwgWriteHatchSegment = {
      kind: "spline",
      degree: 3,
      rational: false,
      periodic: false,
      knots: [0, 0, 0, 0, 1, 1, 1, 1],
      controlPoints: [
        [0, 0],
        [1, 2],
        [3, 2],
        [4, 0],
      ],
      weights: [],
      fitPoints: [
        [0, 0],
        [4, 0],
      ],
      startTangent: [1, 0.5],
      endTangent: [-1, 0.25],
    };
    const rational: DwgWriteHatchSegment = {
      ...plain,
      kind: "spline",
      rational: true,
      weights: [1, 0.5, 0.25, 2],
    };
    for (const segment of [plain, rational]) {
      const hatch: DwgWriteHatch = {
        ...PLAIN_HATCH,
        paths: [{ flag: 1, kind: "segments", segments: [segment], boundaryHandles: 0 }],
      };
      expect(roundTripHatch(hatch)).toEqual(hatch);
    }

    // ⚠⚠ The rational spline is 4 `BD`s longer than the plain one, and the four
    // weights are distinct, so an interleave written as a block moves bits.
    const size = (segment: DwgWriteHatchSegment) => {
      const w = new DwgBitWriter();
      writeDwgHatchBody(w, { ...PLAIN_HATCH, paths: [{ flag: 1, kind: "segments", segments: [segment], boundaryHandles: 0 }] }, true);
      return w.position;
    };
    expect(size(rational)).toBeGreaterThan(size(plain));
  });

  it("⚠⚠ a boundary spline's fit points are the R2010 block, and below it they are refused", () => {
    /**
     * ⚠ §20.4.75 marks the fit points, the start tangent and the end tangent
     * `R24:`. Below R2010 there is nowhere to put them — so a segment carrying
     * them meets a refusal rather than losing them.
     */
    const withFit: DwgWriteHatchSegment = {
      kind: "spline",
      degree: 2,
      rational: false,
      periodic: false,
      knots: [0, 0, 0, 1, 1, 1],
      controlPoints: [
        [0, 0],
        [1, 1],
        [2, 0],
      ],
      weights: [],
      fitPoints: [[0, 0]],
      startTangent: [1, 0],
      endTangent: [0, 1],
    };
    const hatch: DwgWriteHatch = {
      ...PLAIN_HATCH,
      paths: [{ flag: 1, kind: "segments", segments: [withFit], boundaryHandles: 0 }],
    };
    expect(() => writeDwgHatchBody(new DwgBitWriter(), hatch, false)).toThrow(
      /fit points are the R2010 block/,
    );
    // ⚠ With no fit points the same segment is legal below R2010 — and the
    // tangents go with them, so the round trip returns the zero pair.
    const without: DwgWriteHatch = {
      ...hatch,
      paths: [
        {
          flag: 1,
          kind: "segments",
          segments: [{ ...withFit, kind: "spline", fitPoints: [] }],
          boundaryHandles: 0,
        },
      ],
    };
    const got = roundTripHatch(without, false);
    const segment = splineOf(segmentsOf(got.paths[0]!)[0]!);
    // ⚠ The tangents go with the fit points, so they read back as the zero pair
    // rather than as what was handed in — which is why they are not carried.
    expect(segment.startTangent).toEqual([0, 0]);
    expect(segment.fitPoints).toEqual([]);
    expect(segment.controlPoints).toEqual(splineOf(segmentsOf(without.paths[0]!)[0]!).controlPoints);
  });

  it("⚠⚠ an OPEN polyline boundary — 0 of 36 real polyline paths", () => {
    const open: DwgWriteHatch = {
      ...PLAIN_HATCH,
      paths: [
        {
          flag: 1 | DWG_HATCH_PATH_POLYLINE,
          kind: "polyline",
          polyline: {
            bulgesPresent: true,
            closed: false,
            vertices: [
              { x: 0, y: 0, bulge: 0.25 },
              { x: 4, y: 0, bulge: -0.5 },
              { x: 4, y: 4, bulge: 0 },
            ],
          },
          boundaryHandles: 0,
        },
      ],
    };
    expect(roundTripHatch(open)).toEqual(open);
    // ⚠ And the closed reading of the same path is one bit apart, so the two
    // cannot be told apart by anything but that bit.
    const closed: DwgWriteHatch = {
      ...open,
      paths: [
        {
          flag: open.paths[0]!.flag,
          kind: "polyline",
          polyline: { ...polylineOf(open.paths[0]!), closed: true },
          boundaryHandles: open.paths[0]!.boundaryHandles,
        },
      ],
    };
    const a = new DwgBitWriter();
    const c = new DwgBitWriter();
    writeDwgHatchBody(a, open, true);
    writeDwgHatchBody(c, closed, true);
    expect(a.position).toBe(c.position);
    expect(firstDifference(bitsOf(a.bytes(), a.position), bitsOf(c.bytes(), c.position))).toBeGreaterThan(0);
  });

  it("⚠⚠ a polyline WITHOUT bulges is shorter, and the two cannot be derived from each other", () => {
    /**
     * ⛔ Every bulge zero is writable both ways — the bit set with a `BD` zero
     * per vertex, or the bit clear and nothing. `readDwgHatch` returns
     * `bulge: 0` for both.
     */
    const vertices = [
      { x: 0, y: 0, bulge: 0 },
      { x: 4, y: 0, bulge: 0 },
      { x: 4, y: 4, bulge: 0 },
    ];
    const make = (bulgesPresent: boolean): DwgWriteHatch => ({
      ...PLAIN_HATCH,
      paths: [
        {
          flag: 1 | DWG_HATCH_PATH_POLYLINE,
          kind: "polyline",
          polyline: { bulgesPresent, closed: true, vertices },
          boundaryHandles: 0,
        },
      ],
    });
    const on = new DwgBitWriter();
    const off = new DwgBitWriter();
    writeDwgHatchBody(on, make(true), true);
    writeDwgHatchBody(off, make(false), true);
    // ⚠ Three `BD` zero codes — two bits each.
    expect(on.position - off.position).toBe(6);
    expect(roundTripHatch(make(true))).toEqual(make(true));
    expect(roundTripHatch(make(false))).toEqual(make(false));
  });

  it("⚠⚠ a real GRADIENT fill, its seven fields and its colors — 0 of 185 set the flag", () => {
    const gradient: DwgWriteHatch = {
      ...PLAIN_HATCH,
      gradient: {
        isGradient: 1,
        reserved: 2,
        angle: 0.75,
        shift: 0.125,
        singleColor: 1,
        tint: 0.5,
        colors: [
          { value: 0, unknownShort: 3, rgb: 0xc2ff0000 | 0, ignoredByte: 1 },
          { value: 1, unknownShort: 4, rgb: 0xc200ff00 | 0, ignoredByte: 2 },
          { value: 0.5, unknownShort: 5, rgb: 0xc20000ff | 0, ignoredByte: 3 },
        ],
        name: "CYLINDER",
      },
    };
    expect(roundTripHatch(gradient)).toEqual(gradient);
    expect(dwgHatchStrings(gradient)).toEqual(["CYLINDER", "STEEL"]);
  });

  it("⛔⛔ the gradient name is the FIRST string, and swapping them is silent", () => {
    /**
     * ⛔ `readDwgHatch`'s own note: taking the first string gave *"19 hatches
     * all called LINEAR"*. Both strings are `TU`s, so a swap is not a length
     * error, it is a different drawing.
     */
    expect(dwgHatchStrings(PLAIN_HATCH)).toEqual(["LINEAR", "STEEL"]);
    const a = new DwgBitWriter();
    const b = new DwgBitWriter();
    writeDwgStringStream(a, ["LINEAR", "STEEL"]);
    writeDwgStringStream(b, ["STEEL", "LINEAR"]);
    expect(a.position).toBe(b.position);
    expect(firstDifference(bitsOf(a.bytes(), a.position), bitsOf(b.bytes(), b.position))).toBeGreaterThan(0);
  });

  it("⚠⚠ the pixel size appears only when a path flag summons it — and BEFORE the seeds", () => {
    /**
     * ⛔ The condition is *"ANY of the pathflags & 4"*, decided by the boundary
     * list and read hundreds of bits later. Written after the seed count it
     * would make the seed count a coordinate.
     */
    const derived: DwgWriteHatch = {
      ...PLAIN_HATCH,
      paths: [
        {
          flag: 1 | DWG_HATCH_PATH_DERIVED,
          kind: "segments",
          segments: segmentsOf(PLAIN_HATCH.paths[0]!),
          boundaryHandles: PLAIN_HATCH.paths[0]!.boundaryHandles,
        },
      ],
      pixelSize: 0.125,
    };
    expect(dwgHatchHasPixelSize(derived)).toBe(true);
    expect(dwgHatchHasPixelSize(PLAIN_HATCH)).toBe(false);
    expect(roundTripHatch(derived)).toEqual(derived);
    const with_ = new DwgBitWriter();
    const without = new DwgBitWriter();
    writeDwgHatchBody(with_, derived, true);
    writeDwgHatchBody(without, PLAIN_HATCH, true);
    // ⚠ A `BD` 0.125 is 2 + 64 bits; the flag itself costs nothing extra.
    expect(with_.position - without.position).toBe(66);
  });

  it("⚠⚠ the DOUBLE HATCH bit — 0 of the 167 patterned hatches set it", () => {
    /**
     * ⛔ **A mutant that wrote a constant `0` for this bit survived every real
     * file and every other case in this file**, because `PLAIN_HATCH` and all
     * 167 real patterned hatches leave it clear. One bit, and the definition
     * lines after it all move by one.
     */
    const doubled: DwgWriteHatch = {
      ...PLAIN_HATCH,
      pattern: { ...PLAIN_HATCH.pattern!, doubleHatch: true },
    };
    const got = roundTripHatch(doubled);
    expect(got.pattern?.doubleHatch).toBe(true);
    expect(roundTripHatch(PLAIN_HATCH).pattern?.doubleHatch).toBe(false);
    const on = new DwgBitWriter();
    const off = new DwgBitWriter();
    writeDwgHatchBody(on, doubled, true);
    writeDwgHatchBody(off, PLAIN_HATCH, true);
    expect(on.position).toBe(off.position);
    expect(firstDifference(bitsOf(on.bytes(), on.position), bitsOf(off.bytes(), off.position))).toBeGreaterThan(0);
  });

  it("⚠ a SOLID fill writes no pattern block at all", () => {
    const solid: DwgWriteHatch = { ...PLAIN_HATCH, name: "SOLID", solidFill: true, pattern: null };
    expect(roundTripHatch(solid)).toEqual(solid);
    const w = new DwgBitWriter();
    writeDwgHatchBody(w, solid, true);
    const p = new DwgBitWriter();
    writeDwgHatchBody(p, PLAIN_HATCH, true);
    expect(w.position).toBeLessThan(p.position);
  });

  it("⛔ and it REFUSES every boundary that would read back as a different shape", () => {
    /**
     * ⚠⚠ **Each assertion names the GUARD.** A regex that matches some other
     * guard's sentence passes against a missing guard — measured twice in this
     * repository in one day.
     */
    const w = () => new DwgBitWriter();
    const segments = segmentsOf(PLAIN_HATCH.paths[0]!);

    // ⛔⛔ The flag word against the path's own kind, in BOTH directions.
    expect(() =>
      writeDwgHatchBody(w(), {
        ...PLAIN_HATCH,
        paths: [{ flag: 1 | DWG_HATCH_PATH_POLYLINE, kind: "segments", segments, boundaryHandles: 0 }],
      }, true),
    ).toThrow(/the flag decides which shape the reader takes next/);
    expect(() =>
      writeDwgHatchBody(w(), {
        ...PLAIN_HATCH,
        paths: [
          {
            flag: 1,
            kind: "polyline",
            polyline: { bulgesPresent: false, closed: true, vertices: [{ x: 0, y: 0, bulge: 0 }] },
            boundaryHandles: 0,
          },
        ],
      }, true),
    ).toThrow(/the flag decides which shape the reader takes next/);

    // ⛔ The solid-fill flag against the pattern block, in both directions.
    expect(() => writeDwgHatchBody(w(), { ...PLAIN_HATCH, solidFill: true }, true)).toThrow(
      /a solid-fill hatch has no pattern block/,
    );
    expect(() => writeDwgHatchBody(w(), { ...PLAIN_HATCH, pattern: null }, true)).toThrow(
      /must carry a pattern block/,
    );

    // ⛔ A bulge on a path that does not declare them.
    expect(() =>
      writeDwgHatchBody(w(), {
        ...PLAIN_HATCH,
        paths: [
          {
            flag: 1 | DWG_HATCH_PATH_POLYLINE,
            kind: "polyline",
            polyline: { bulgesPresent: false, closed: true, vertices: [{ x: 0, y: 0, bulge: 0.5 }] },
            boundaryHandles: 0,
          },
        ],
      }, true),
    ).toThrow(/the curved boundary written as a straight one/);

    // ⛔ A rational boundary spline whose weights do not match its net.
    const spline = (over: Partial<Extract<DwgWriteHatchSegment, { kind: "spline" }>>): DwgWriteHatch => ({
      ...PLAIN_HATCH,
      paths: [
        {
          flag: 1,
          kind: "segments",
          segments: [
            {
              kind: "spline",
              degree: 1,
              rational: false,
              periodic: false,
              knots: [0, 1],
              controlPoints: [
                [0, 0],
                [1, 1],
              ],
              weights: [],
              fitPoints: [],
              startTangent: [0, 0],
              endTangent: [0, 0],
              ...over,
            },
          ],
          boundaryHandles: 0,
        },
      ],
    });
    expect(() => writeDwgHatchBody(w(), spline({ rational: true, weights: [1] }), true)).toThrow(
      /needs one weight per control point/,
    );
    expect(() => writeDwgHatchBody(w(), spline({ weights: [1, 1] }), true)).toThrow(
      /has nowhere to put 2 weights/,
    );

    // ⛔ A pixel size no path flag summons.
    expect(() => writeDwgHatchBody(w(), { ...PLAIN_HATCH, pixelSize: 0.5 }, true)).toThrow(
      /some boundary path sets flag bit 4, and none of these/,
    );

    // ⛔ A gradient color byte that `rc()` would mask.
    expect(() =>
      writeDwgHatchBody(w(), {
        ...PLAIN_HATCH,
        gradient: { ...PLAIN_HATCH.gradient, colors: [{ value: 0, unknownShort: 0, rgb: 0, ignoredByte: 999 }] },
      }, true),
    ).toThrow(/gradient color's ignored byte must be a byte/);

    // ⛔ And the entity type.
    expect(() => writeDwgHatch(w(), PLAIN_COMMON(0x13), PLAIN_HATCH, true, true)).toThrow(
      /writeDwgHatch was handed type 0x13/,
    );
    expect(() => writeDwgHatch(w(), PLAIN_COMMON(DWG_TYPE_HATCH), PLAIN_HATCH, true, true)).not.toThrow();
  });
});
