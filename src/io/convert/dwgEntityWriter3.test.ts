import { describe, expect, it } from "vitest";
import { DwgBits } from "./dwgBits";
import { DwgBitWriter } from "./dwgBitWriter";
import {
  dwgDataStreamEnd,
  dwgIsR2010Plus,
  dwgIsR2013Plus,
  dwgIsR2018Plus,
  readDwgCommonEntity,
  readDwgMText,
  readDwgSpline,
  readDwgStringStream,
} from "./dwg";
import { type DwgWriteCommon } from "./dwgEntityWriter";
import {
  DWG_TYPE_MTEXT,
  DWG_TYPE_SPLINE,
  dwgMTextStrings,
  dwgSplineScenario,
  writeDwgCmc,
  writeDwgMText,
  writeDwgMTextBody,
  writeDwgSpline,
  writeDwgSplineBody,
  type DwgWriteMText,
  type DwgWriteMTextAnnotation,
  type DwgWriteSpline,
} from "./dwgEntityWriter3";
import { dwgBitRun, writeDwgObject, writeDwgStringStream, type DwgBitRun } from "./dwgStringStream";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const fixture = privateJson("dwg-mtext-spline-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-mtext-spline-real.json")];

/**
 * ⛔⛔⛔ **11,879 SPLINES AND 1,039 MTEXTS FROM TWENTY-ONE REAL DRAWINGS,
 * DECODED AND WRITTEN BACK BIT FOR BIT** — 188 splines and all 1,039 MTEXTs
 * re-encoded here, and the whole population walked by the generator.
 *
 * The standard is `dwgEntityWriter.test.ts`'s and `dwgEntityWriter2.test.ts`'s:
 * take the object bytes the reference application wrote, decode every field
 * verbatim, re-encode through `dwgEntityWriter3.ts`, and compare the **bits**.
 * A round trip through
 * `DwgBits` is not that test and proves much less — every compressed form in §2
 * has several legal spellings of one number, so a round trip passes for a
 * writer emitting a form no real file contains and is blind by construction to
 * an encoder and a decoder wrong in the **same** direction.
 *
 * | corpus | drawings | versions | population | re-encoded here |
 * |---|---|---|---|---|
 * | SPLINE | 4 of 21 | AC1024, AC1027, AC1032 | 11,879 | 188 sampled |
 * | MTEXT | 9 of 21 | AC1024, AC1027, AC1032 | 1,039 | **all 1,039** |
 *
 * ⚠ A spline averages 910 bytes, so the whole population would be 11 MB of
 * base64. The sample is **every spline that takes a branch the corpus is nearly
 * blind to — scenario 2, closed, weighted, rational, periodic, a degree other
 * than 3 — plus every Nth of the rest**, an arithmetic rule, so nothing was
 * chosen for passing. **The generator decoded all 11,879 and all 1,039 and
 * refuses to write the fixture unless every one lands exactly on its stream
 * end**; that is a gate on the generator, not a standing test, and it is said
 * plainly so a claim about 11,879 backed by a test over 188 is not read as
 * covering all of them.
 *
 * ## ⚠⚠ THE INSTRUMENT IS AN INSTRUMENT TOO
 *
 * `decodeVerbatim` and the two body decoders below follow the traversal
 * `dwg.ts` follows, so agreement between them is weak corroboration — one reads
 * the other's shape. They are anchored to three things that are not mine:
 *
 * 1. every field they share with `dwg.ts`'s readers is asserted equal;
 * 2. every decode must finish **exactly** where the object says it must —
 *    §20.1's data-stream end for a SPLINE, and the first bit of the string data
 *    for an MTEXT, which is several hundred bits earlier;
 * 3. **the DXF twins.** Three of the drawings were exported to DXF by the
 *    reference application, and the fixture carries the twin's own numbers per
 *    handle — 898 MTEXTs'
 *    insertion point, height, rectangle, attachment, direction and text, and
 *    148 splines' degree, knot count, control count and end points. Those came
 *    out of a different file in a different format by a different path.
 *
 * ⚠ **And the generator is a fourth, weaker one.** It re-implements the
 * container walk, §23's map, §2's bit codes and both prescriptions without
 * importing a line of `dwg.ts` — but it was written by the same session from
 * the same specification, so it is a second reading, not an independent one.
 * Two instruments agreeing is not corroboration when one was written looking at
 * the other. **(2) and (3) are what carry the weight.**
 *
 * ## ⚠⚠ WHAT THE REAL FILES CANNOT SEE — THE MUTATION SPLIT, MEASURED
 *
 * Run 2026-09-18 against an **isolated copy** of `dwgEntityWriter3.ts` — one
 * that imports the real `dwgBitWriter` and `dwgEntityWriter` by path, so the
 * mutant is the only difference and **nothing in this shared checkout is ever
 * written to**, which matters because a peer running the suite here would
 * otherwise see a red file that is not theirs. Each mutant is an anchored
 * substitution whose anchor was checked to appear **exactly once**, and every
 * mutant was read back off disk before the run, so a *"survived"* cannot be a
 * failed write.
 *
 * | oracle | mutants | killed | blind to |
 * |---|---|---|---|
 * | the two real-file re-encodings ALONE | 53 | **22** | **31** |
 * | this whole file | 53 | **53** | 0 |
 *
 * ⛔⛔ **THE THIRTY-ONE ARE THE POINT.** A re-encoding oracle can only see a
 * field some real object actually carries, and *"1,227 objects, zero mismatched
 * bits"* hides that completely.
 *
 * **Fourteen of the thirty-one are refusal guards, which a re-encoding oracle is
 * blind to by construction — a refusal writes no bits at all.** The other
 * seventeen are field-order and version-gate defects that produce a file the
 * reference application opens, and each is invisible because of a count:
 *
 * | mutant the real files cannot see | the count that makes it invisible |
 * |---|---|
 * | SPLINE `Rational` and `Periodic` transposed | both false on **11,879 of 11,879** |
 * | the weights written as a BLOCK after the control points | **0 of 11,879** are weighted |
 * | the weight gated on `Rational` rather than on the weight bit | 0 weighted, 0 rational |
 * | the weight written as a raw `RD` — one reading of the table's `D` | **0 of 11,879** |
 * | the override's Custom clause reading 14 rather than 15 | the fit-data clause alone answers all 11,879 |
 * | below R2013 the scenario forced to 1 | **0 of 11,879** state 2 |
 * | MTEXT `rectHeight` written unconditionally | **0 of 1,039** are pre-R2007 |
 * | the background condition reading `0x11` rather than `0x01` | **0 of 1,039** set any background flag |
 * | the text-frame clause losing its R2018 gate | 0 of 1,039 |
 * | background scale and transparency transposed | 0 of 1,039 |
 * | the `CMC`'s colour byte before its RGB | 0 of 1,039 |
 * | the `CMC`'s RGB written as a bit short | 0 of 1,039 |
 * | column heights losing the dynamic-type condition | **0 of 594** have columns |
 * | column heights losing the auto-height condition | 0 of 594 |
 * | auto height and flow reversed transposed | 0 of 594 |
 * | an empty text collapsing to no string stream | **0 of 1,039** have empty text |
 * | the background names written before the text | 0 of 1,039 have either name |
 *
 * ⚠⚠ **And two mutants survived EVERYTHING on the first run, which is the most
 * useful result of it.** Raising the degree ceiling from 32 to 64 and lowering
 * the floor from 1 to 0 both passed — because the refusal cases asserted
 * `/degree 33/` and `/degree 0/`, and a degree-33 record ALSO breaks the knot
 * identity, whose message contains the same words. **The assertion was matching
 * a different guard's sentence.** Both now name the guard rather than the
 * number, and both mutants die. *A refusal test's regex is part of the test.*
 *
 * ## ⚠⚠ WHICH BRANCHES NO REAL ENTITY REACHES — all twenty-one drawings
 *
 * ⛔⛔ Every row below is a branch **no entity in any of the twenty-one drawings
 * takes**, so the hand-built cases at the end of this file are its entire
 * evidence. A hand-built case is Draft marking its own homework against the
 * specification, which is weaker than a file the reference application wrote.
 *
 * | branch | real entities taking it |
 * |---|---|
 * | SPLINE `Weight` bit — a weight after each control point | **0 of 11,879** |
 * | SPLINE `Rational` | 0 of 11,879 |
 * | SPLINE `Periodic` | 0 of 11,879 |
 * | SPLINE of any degree but 3 | **0 of 11,879** |
 * | SPLINE **stating** scenario 2 | **0 of 11,879** — all 16 scenario-2 records state 1 |
 * | SPLINE carrying a string stream | 0 of 11,879 |
 * | MTEXT background flags — the whole `CMC` block | **0 of 1,039** |
 * | MTEXT columns of any kind | **0 of 1,039** (0 of the 594 that could) |
 * | MTEXT linespacing style other than 1 | 0 of 1,039 |
 * | MTEXT unknown R2000 bit set | 0 of 1,039 |
 * | MTEXT `Version` other than 4, default flag clear | 0 of 594 |
 * | MTEXT §20.1's two-short string-stream form | 0 of 1,039 |
 * | MTEXT with more than one string in its stream | 0 of 1,039 |
 * | MTEXT whose text is EMPTY | **0 of 1,039** — the longest is 306 characters |
 * | `r2007Plus = false` — MTEXT without `rectHeight` | **0 of 1,039**; the corpus starts at R2010 |
 *
 * ⚠ **Two of the transpositions in §20.4.46's redundant block ARE reached, and
 * thinly.** The extents pair is distinguished by all 594 R2018 records; the
 * rectangle pair by **22**, because the other 572 carry width and height both
 * zero and cannot tell the two orders apart.
 */

const F = fixture as unknown as {
  note: string;
  corpus: Record<string, number | Record<string, number>>;
  census: Record<string, Record<string, number>>;
  files: {
    name: string;
    version: string;
    sha256: string;
    twin: string | null;
    mtextPopulation: number;
    mtextObjects: string;
    mtext: {
      handle: number;
      at: number;
      length: number;
      twin: {
        insertion: [number, number, number];
        height: number;
        rectWidth: number;
        rectHeight: number;
        attachment: number;
        drawingDirection: number;
        linespacingStyle: number;
        linespacingFactor: number;
        text: string;
      } | null;
    }[];
    splinePopulation: number;
    splineObjects: string;
    splines: {
      handle: number;
      at: number;
      length: number;
      scenario: number;
      stated: number;
      degree: number;
      numKnots: number;
      numControl: number;
      numFit: number;
      closed: boolean;
      weighted: boolean;
      twin: {
        flags: number;
        degree: number;
        numKnots: number;
        numControl: number;
        numFit: number;
        knotFirst: number;
        knotLast: number;
        controlFirst: [number, number, number] | null;
        controlLast: [number, number, number] | null;
        fitFirst: [number, number, number] | null;
        fitLast: [number, number, number] | null;
        weights: number;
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

/**
 * ⚠⚠ **THE VERBATIM DECODER — every field, including the ones `dwg.ts` drops.**
 *
 * ⚠ **A third copy of `dwgEntityWriter.test.ts`'s function.** Those files are
 * committed, are shared with other sessions in this checkout, and export
 * nothing; copying is the only way to reach it without editing them. **The
 * merge that folds `dwgEntityWriter2.ts` and `dwgEntityWriter3.ts` into
 * `dwgEntityWriter.ts` has to fold all three decoders together as well, or a
 * field added to one will be missing from the others and their corpora will go
 * quietly green.**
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

// ────────────────────────────────────────────────────────────────────────────
// SPLINE
// ────────────────────────────────────────────────────────────────────────────

/** ⚠ Every field at its zero, so a partially decoded record can be asked a question. */
const EMPTY_SPLINE: DwgWriteSpline = {
  scenario: 1,
  splineFlags: 0,
  knotParameter: 0,
  degree: 1,
  fitTolerance: 0,
  startTangent: [0, 0, 0],
  endTangent: [0, 0, 0],
  fitPoints: [],
  rational: false,
  closed: false,
  periodic: false,
  knotTolerance: 0,
  controlTolerance: 0,
  weighted: false,
  knots: [],
  controlPoints: [],
  weights: [],
};

/**
 * Decodes one SPLINE's own fields verbatim — §20.4.40.
 *
 * ⚠⚠ **Including the STATED scenario and the two R2013 flags `readDwgSpline`
 * consumes and drops.** It returns the overridden scenario, so a writer taking
 * its input from that reader's output could not reproduce one R2013+ spline's
 * bits: 5,139 of the 11,879 carry those flags.
 */
function decodeSpline(b: DwgBits, r2013Plus: boolean): DwgWriteSpline {
  const stated = b.bl();
  let splineFlags = 0;
  let knotParameter = 0;
  if (r2013Plus) {
    splineFlags = b.bl();
    knotParameter = b.bl();
  }
  const degree = b.bl();
  // ⚠ The override needs the three fields already read and nothing after them,
  // so it is asked here — with placeholders for the arms not yet decoded.
  const scenario = dwgSplineScenario(
    { ...EMPTY_SPLINE, scenario: stated, splineFlags, knotParameter, degree },
    r2013Plus,
  );

  let fitTolerance = 0;
  let startTangent: [number, number, number] = [0, 0, 0];
  let endTangent: [number, number, number] = [0, 0, 0];
  let rational = false;
  let closed = false;
  let periodic = false;
  let knotTolerance = 0;
  let controlTolerance = 0;
  let weighted = false;
  let numKnots = 0;
  let numControl = 0;
  let numFit = 0;
  if (scenario === 2) {
    fitTolerance = b.bd();
    startTangent = b.bd3();
    endTangent = b.bd3();
    numFit = b.bl();
  } else {
    rational = b.b() === 1;
    closed = b.b() === 1;
    periodic = b.b() === 1;
    knotTolerance = b.bd();
    controlTolerance = b.bd();
    numKnots = b.bl();
    numControl = b.bl();
    weighted = b.b() === 1;
  }

  const knots: number[] = [];
  for (let i = 0; i < numKnots; i++) knots.push(b.bd());
  const controlPoints: [number, number, number][] = [];
  const weights: number[] = [];
  for (let i = 0; i < numControl; i++) {
    controlPoints.push(b.bd3());
    if (weighted) weights.push(b.bd());
  }
  const fitPoints: [number, number, number][] = [];
  for (let i = 0; i < numFit; i++) fitPoints.push(b.bd3());

  return {
    scenario: stated,
    splineFlags,
    knotParameter,
    degree,
    fitTolerance,
    startTangent,
    endTangent,
    fitPoints,
    rational,
    closed,
    periodic,
    knotTolerance,
    controlTolerance,
    weighted,
    knots,
    controlPoints,
    weights,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// MTEXT
// ────────────────────────────────────────────────────────────────────────────

/**
 * Decodes one MTEXT's own fields verbatim — §20.4.46, **all of them**.
 *
 * ⚠⚠ `readDwgMText` stops at the text and returns nine fields. This reads
 * twenty-four more, and the only reason to believe any one of them is in the
 * right place is that the decode lands exactly on the first bit of the string
 * data, which it does on 1,039 of 1,039.
 *
 * ⚠ The text is a parameter rather than a read: on R2007+ there is nothing in
 * the data stream to read it from.
 */
function decodeMText(b: DwgBits, text: string, r2007Plus: boolean, r2018Plus: boolean): DwgWriteMText {
  const insertion = b.bd3();
  const extrusion = b.bd3();
  const xAxis = b.bd3();
  const rectWidth = b.bd();
  const rectHeight = r2007Plus ? b.bd() : 0;
  const height = b.bd();
  const attachment = b.bs();
  const drawingDirection = b.bs();
  const extentsHeight = b.bd();
  const extentsWidth = b.bd();
  const linespacingStyle = b.bs();
  const linespacingFactor = b.bd();
  const unknownBit = b.b() === 1;
  const backgroundFlags = b.bl();
  let background: DwgWriteMText["background"] = null;
  let backgroundColorName: string | null = null;
  let backgroundBookName: string | null = null;
  if ((backgroundFlags & 0x01) !== 0 || (r2018Plus && (backgroundFlags & 0x10) !== 0)) {
    const scaleFactor = b.bl();
    const color = b.cmc();
    const transparency = b.bl();
    background = { scaleFactor, color, transparency };
    // ⚠ The two names live in the string stream, so a decoder that met one here
    // would be reading the next field's bits. They are supplied by the caller.
    if ((color.flags & 1) !== 0) backgroundColorName = "";
    if ((color.flags & 2) !== 0) backgroundBookName = "";
  }
  let notAnnotative: DwgWriteMTextAnnotation | null = null;
  if (r2018Plus && b.b() === 1) {
    const version = b.bs();
    const defaultFlag = b.b() === 1;
    const attachmentPoint = b.bl();
    const rXAxis = b.bd3();
    const rInsertion = b.bd3();
    const rRectWidth = b.bd();
    const rRectHeight = b.bd();
    const rExtentsWidth = b.bd();
    const rExtentsHeight = b.bd();
    const columnType = b.bs();
    let columns: DwgWriteMTextAnnotation["columns"] = null;
    if (columnType !== 0) {
      const heightCount = b.bl();
      const width = b.bd();
      const gutter = b.bd();
      const autoHeight = b.b() === 1;
      const flowReversed = b.b() === 1;
      const heights: number[] = [];
      if (!autoHeight && columnType === 2) for (let i = 0; i < heightCount; i++) heights.push(b.bd());
      columns = { heightCount, width, gutter, autoHeight, flowReversed, heights };
    }
    notAnnotative = {
      version,
      defaultFlag,
      attachmentPoint,
      xAxis: rXAxis,
      insertion: rInsertion,
      rectWidth: rRectWidth,
      rectHeight: rRectHeight,
      extentsWidth: rExtentsWidth,
      extentsHeight: rExtentsHeight,
      columnType,
      columns,
    };
  }
  return {
    insertion,
    extrusion,
    xAxis,
    rectWidth,
    rectHeight,
    height,
    attachment,
    drawingDirection,
    extentsHeight,
    extentsWidth,
    text,
    linespacingStyle,
    linespacingFactor,
    unknownBit,
    backgroundFlags,
    background,
    notAnnotative,
    backgroundColorName,
    backgroundBookName,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// the shared re-encode
// ────────────────────────────────────────────────────────────────────────────

/** What one re-encoded object produced, and where it first went wrong. */
interface Outcome {
  handle: number;
  /** Null when the bits are identical. */
  complaint: string | null;
}

/**
 * Decodes one object, re-encodes it, and compares.
 *
 * ⚠ Four separate claims are checked per object and a failure names which: the
 * decoder agrees with `dwg.ts`; the decode ends where the object says it must;
 * the re-encoding is the same LENGTH; the re-encoded bits are identical.
 *
 * ⚠⚠ `dataEnd` is a parameter because **an MTEXT's data stream does NOT reach
 * `dwgDataStreamEnd`** — its string stream sits between the two, several
 * hundred bits of it.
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

// ⚠ Module level runs even when the suites below skip, so it reads the extract only if it is there.
const FILES_WITH_SPLINES = (fixture === undefined ? [] : F.files).filter((f) => f.splines.length > 0);
const FILES_WITH_MTEXT = (fixture === undefined ? [] : F.files).filter((f) => f.mtext.length > 0);

// ────────────────────────────────────────────────────────────────────────────

describePrivate("⚠ the fixture says what it covers, and what it samples", PRIVATE, () => {
  it("twenty-one drawings, three versions, and the populations it claims", () => {
    expect(F.files).toHaveLength(21);
    expect([...new Set(F.files.map((f) => f.version))].sort()).toEqual(["AC1024", "AC1027", "AC1032"]);
    expect(F.corpus.spline).toBe(11879);
    expect(F.corpus.mtext).toBe(1039);
    expect(F.corpus.objects).toBe(44920);
  });

  it("⚠⚠ the generator walked the WHOLE population and every one landed on its stream end", () => {
    /**
     * ⚠ This is the sentence the sample cannot say. `splineComplete` and
     * `mtextComplete` are counted by the generator's own second decoder over
     * all 11,879 and all 1,039 — **asserted here so the claim decays loudly if
     * the fixture is ever rebuilt against a corpus that disagrees.**
     */
    expect(F.corpus.splineComplete).toBe(11879);
    expect(F.corpus.mtextComplete).toBe(1039);
    expect(F.corpus.splineKnotIdentityFail).toBe(0);
    expect(F.corpus.splineKnotIdentity).toBe(11863);
  });

  it("⚠⚠ and it says which branches the corpus never takes", () => {
    expect(F.corpus.splineWeighted).toBe(0);
    expect(F.corpus.splineRational).toBe(0);
    expect(F.corpus.splinePeriodic).toBe(0);
    expect(F.corpus.splineWithStream).toBe(0);
    expect(F.corpus.splineDegrees).toEqual({ 3: 11879 });
    expect(F.corpus.mtextBackground).toBe(0);
    expect(F.corpus.mtextColumns).toBe(0);
    expect(F.corpus.mtextLongForm).toBe(0);
    expect(F.corpus.mtextLinespacing).toEqual({ 1: 1039 });
    // ⚠ The two that ARE taken, and their sizes — 16 scenario-2 splines, all of
    // which STATE 1, and 35 MTEXTs with a rectangle height the reader drops.
    expect(F.corpus.splineScenario2).toBe(16);
    expect(F.corpus.splineOverride).toBe(16);
    expect(F.corpus.mtextRectHeight).toBe(35);
    expect([F.corpus.mtextAnnotative, F.corpus.mtextNotAnnotative]).toEqual([36, 594]);
  });
});

describePrivate("⛔⛔⛔ every sampled SPLINE, re-encoded bit for bit", PRIVATE, () => {
  it("188 splines from four drawings in three versions", () => {
    expect(FILES_WITH_SPLINES.map((f) => f.splines.length).reduce((a, b) => a + b, 0)).toBe(188);
    expect([...new Set(FILES_WITH_SPLINES.map((f) => f.version))].sort()).toEqual([
      "AC1024",
      "AC1027",
      "AC1032",
    ]);
  });

  for (const file of FILES_WITH_SPLINES) {
    const R2010 = dwgIsR2010Plus(file.version);
    const R2013 = dwgIsR2013Plus(file.version);
    const OBJECTS = bytesOf(file.splineObjects);

    it(`⛔ ${file.name} (${file.version}) — ${file.splines.length} of ${file.splinePopulation}`, () => {
      const wrong: string[] = [];
      for (const s of file.splines) {
        const data = OBJECTS.subarray(s.at, s.at + s.length);
        const outcome = reencode(
          data,
          s.handle,
          R2010,
          R2013,
          (b, common, w) => {
            const spline = decodeSpline(b, R2013);
            // ⚠ The decode is anchored to the shipping reader before it is used.
            const theirs = readDwgSpline(data, R2010, R2013);
            if (!theirs) throw new Error("dwg.ts refused the spline");
            if (theirs.spline.degree !== spline.degree) throw new Error("degree disagrees with dwg.ts");
            if (theirs.spline.knots.length !== spline.knots.length) throw new Error("knot count disagrees");
            if (theirs.spline.controlPoints.length !== spline.controlPoints.length) {
              throw new Error("control count disagrees");
            }
            if (theirs.spline.fitPoints.length !== spline.fitPoints.length) throw new Error("fit count disagrees");
            if (theirs.spline.scenario !== dwgSplineScenario(spline, R2013)) throw new Error("scenario disagrees");
            if (theirs.spline.rational !== spline.rational) throw new Error("rational disagrees");
            if (theirs.spline.periodic !== spline.periodic) throw new Error("periodic disagrees");
            if (theirs.dataEnd !== b.position) throw new Error("dwg.ts stopped somewhere else");
            writeDwgSpline(w, common, spline, R2010, R2013);
          },
          (d) => dwgDataStreamEnd(d, R2010),
        );
        if (outcome.complaint) wrong.push(outcome.complaint);
      }
      expect(wrong).toEqual([]);
    });

    it(`⚠ ${file.name} — the fixture's own counts, and the knot identity`, () => {
      const wrong: string[] = [];
      for (const s of file.splines) {
        const data = OBJECTS.subarray(s.at, s.at + s.length);
        const b = new DwgBits(data);
        decodeVerbatim(b, R2010, R2013);
        const spline = decodeSpline(b, R2013);
        const hex = s.handle.toString(16);
        if (spline.degree !== s.degree) wrong.push(`${hex}: degree ${spline.degree} vs ${s.degree}`);
        if (spline.knots.length !== s.numKnots) wrong.push(`${hex}: ${spline.knots.length} knots vs ${s.numKnots}`);
        if (spline.controlPoints.length !== s.numControl) {
          wrong.push(`${hex}: ${spline.controlPoints.length} control vs ${s.numControl}`);
        }
        if (spline.fitPoints.length !== s.numFit) wrong.push(`${hex}: ${spline.fitPoints.length} fit vs ${s.numFit}`);
        if (spline.scenario !== s.stated) wrong.push(`${hex}: stated ${spline.scenario} vs ${s.stated}`);
        if (dwgSplineScenario(spline, R2013) !== s.scenario) wrong.push(`${hex}: scenario`);
        if (s.scenario === 1 && spline.knots.length !== spline.controlPoints.length + spline.degree + 1) {
          wrong.push(`${hex}: the knot identity fails`);
        }
      }
      expect(wrong).toEqual([]);
    });
  }

  it("⚠⚠ the 16 splines that STATE scenario 1 and MEAN 2, and the flags that decide it", () => {
    /**
     * ⚠ The writer must put the STATED value on the wire, not the derived one.
     * **Not one real spline states 2**, so a writer that wrote the derived value
     * would be bit-identical on 11,863 of 11,879 and wrong on 16 — which is
     * precisely the shape of defect a corpus average hides.
     */
    const overrides: { flags: number; parameter: number }[] = [];
    for (const file of FILES_WITH_SPLINES) {
      const R2010 = dwgIsR2010Plus(file.version);
      const R2013 = dwgIsR2013Plus(file.version);
      const OBJECTS = bytesOf(file.splineObjects);
      for (const s of file.splines) {
        const b = new DwgBits(OBJECTS.subarray(s.at, s.at + s.length));
        decodeVerbatim(b, R2010, R2013);
        const spline = decodeSpline(b, R2013);
        if (spline.scenario === dwgSplineScenario(spline, R2013)) continue;
        overrides.push({ flags: spline.splineFlags, parameter: spline.knotParameter });
        expect(spline.scenario).toBe(1);
        expect(dwgSplineScenario(spline, R2013)).toBe(2);
      }
    }
    // ⚠ All 16 are in the sample by construction — the sample takes every one.
    expect(overrides).toHaveLength(16);
    // ⚠⚠ flags 9 is "method fit points" + "use knot parameter", parameter 0 is
    // Chord. Every OTHER real spline has flags 0 and parameter 15 (Custom), so
    // **either clause of the override alone gives the right answer on all
    // 11,879** and the corpus cannot say which one is load-bearing.
    expect([...new Set(overrides.map((o) => `${o.flags}/${o.parameter}`))]).toEqual(["9/0"]);
  });
});

describePrivate("⚠⚠ the DXF twin — 148 splines, out of a different file by a different path", PRIVATE, () => {
  it("degree, counts and end points agree with what the reference application exported", () => {
    const wrong: string[] = [];
    let checked = 0;
    for (const file of FILES_WITH_SPLINES) {
      if (!file.twin) continue;
      const R2010 = dwgIsR2010Plus(file.version);
      const R2013 = dwgIsR2013Plus(file.version);
      const OBJECTS = bytesOf(file.splineObjects);
      for (const s of file.splines) {
        if (!s.twin) continue;
        checked++;
        const b = new DwgBits(OBJECTS.subarray(s.at, s.at + s.length));
        decodeVerbatim(b, R2010, R2013);
        const spline = decodeSpline(b, R2013);
        const hex = s.handle.toString(16);
        if (spline.degree !== s.twin.degree) wrong.push(`${hex}: degree ${spline.degree} vs DXF ${s.twin.degree}`);
        // ⚠⚠ The DXF twin of a scenario-2 spline carries the DERIVED curve —
        // 15 knots and 11 control points where the DWG stores only 9 fit
        // points. **That is two formats holding different things, not a reader
        // losing something**, so those are compared on their fit points.
        if (dwgSplineScenario(spline, R2013) === 2) {
          if (spline.fitPoints.length !== s.twin.numFit) wrong.push(`${hex}: fit count`);
          if (s.twin.fitFirst) {
            const [x, y, z] = spline.fitPoints[0]!;
            if (!near(x, s.twin.fitFirst[0]) || !near(y, s.twin.fitFirst[1]) || !near(z, s.twin.fitFirst[2])) {
              wrong.push(`${hex}: first fit point ${x},${y},${z} vs DXF ${s.twin.fitFirst.join(",")}`);
            }
          }
          continue;
        }
        if (spline.knots.length !== s.twin.numKnots) wrong.push(`${hex}: knot count`);
        if (spline.controlPoints.length !== s.twin.numControl) wrong.push(`${hex}: control count`);
        if (spline.weights.length !== s.twin.weights) wrong.push(`${hex}: weight count`);
        if (!near(spline.knots[0]!, s.twin.knotFirst)) wrong.push(`${hex}: first knot`);
        if (!near(spline.knots[spline.knots.length - 1]!, s.twin.knotLast)) wrong.push(`${hex}: last knot`);
        for (const [label, mine, theirs] of [
          ["first control point", spline.controlPoints[0]!, s.twin.controlFirst],
          ["last control point", spline.controlPoints[spline.controlPoints.length - 1]!, s.twin.controlLast],
        ] as const) {
          if (!theirs) continue;
          if (!near(mine[0], theirs[0]) || !near(mine[1], theirs[1]) || !near(mine[2], theirs[2])) {
            wrong.push(`${hex}: ${label} ${mine.join(",")} vs DXF ${theirs.join(",")}`);
          }
        }
      }
    }
    expect(checked).toBe(148);
    expect(wrong).toEqual([]);
  });
});

/** ⚠ The DXF prints sixteen significant figures; the tolerance is the PRINTING's. */
function near(got: number, want: number): boolean {
  return Math.abs(got - want) <= 1e-9 * Math.max(1, Math.abs(want));
}

/** ⚠ A DXF spells a real U+0009 as the two characters `^I`. */
function tabsAsDxfWrites(text: string): string {
  return text.replace(/\^I/g, "\t");
}
/**
 * ⚠ `\p…;` is MTEXT's paragraph-properties run — lowercase `p`, terminated by
 * a semicolon, and **not** `\P`, which is the paragraph BREAK and must survive.
 */
function withoutParagraphRuns(text: string): string {
  return text.replace(/\\p[^;]*;/g, "");
}

describePrivate("⛔⛔⛔ every MTEXT in twenty-one drawings, re-encoded bit for bit", PRIVATE, () => {
  it("1,039 MTEXTs from nine drawings in three versions", () => {
    expect(FILES_WITH_MTEXT.map((f) => f.mtext.length).reduce((a, b) => a + b, 0)).toBe(1039);
    expect([...new Set(FILES_WITH_MTEXT.map((f) => f.version))].sort()).toEqual([
      "AC1024",
      "AC1027",
      "AC1032",
    ]);
  });

  for (const file of FILES_WITH_MTEXT) {
    const R2010 = dwgIsR2010Plus(file.version);
    const R2013 = dwgIsR2013Plus(file.version);
    const R2018 = dwgIsR2018Plus(file.version);
    const OBJECTS = bytesOf(file.mtextObjects);

    it(`⛔ ${file.name} (${file.version}) — all ${file.mtext.length}`, () => {
      const wrong: string[] = [];
      for (const m of file.mtext) {
        const data = OBJECTS.subarray(m.at, m.at + m.length);
        const geometry = stringStream(data, R2010);
        if (!geometry) {
          wrong.push(`${m.handle.toString(16)}: no string stream, and an MTEXT always has one`);
          continue;
        }
        const outcome = reencode(
          data,
          m.handle,
          R2010,
          R2013,
          (b, common, w) => {
            const text = readDwgStringStream(data, R2010)!.tu();
            const mtext = decodeMText(b, text, true, R2018);
            const theirs = readDwgMText(data, R2010, R2013);
            if (!theirs) throw new Error("dwg.ts refused the MTEXT");
            if (theirs.mtext.text !== mtext.text) throw new Error("the text disagrees with dwg.ts");
            if (theirs.mtext.rectHeight !== mtext.rectHeight) throw new Error("rectHeight disagrees with dwg.ts");
            if (theirs.mtext.attachment !== mtext.attachment) throw new Error("attachment disagrees with dwg.ts");
            writeDwgMText(w, common, mtext, R2010, R2013, R2018);
          },
          () => geometry.start,
        );
        if (outcome.complaint) wrong.push(outcome.complaint);
      }
      expect(wrong).toEqual([]);
    });

    it(`⚠⚠ ${file.name} — and the STRING STREAM it writes is the one the reference application wrote`, () => {
      /**
       * ⛔⛔ *"All strings empty"* is not *"no string stream"*. An MTEXT always
       * has the text FIELD, so {@link dwgMTextStrings} never returns an empty
       * array and `writeDwgStringStream` always sets the flag — even for an
       * MTEXT whose text is `""`. Collapsing the two would write one clear bit
       * where the reference application wrote a set bit, a size and a `BS` zero
       * code.
       */
      const wrong: string[] = [];
      for (const m of file.mtext) {
        const data = OBJECTS.subarray(m.at, m.at + m.length);
        const geometry = stringStream(data, R2010)!;
        const b = new DwgBits(data);
        decodeVerbatim(b, R2010, R2013);
        const text = readDwgStringStream(data, R2010)!.tu();
        const mtext = decodeMText(b, text, true, R2018);
        const w = new DwgBitWriter();
        writeDwgStringStream(w, dwgMTextStrings(mtext));
        const expected = bitsOf(data, geometry.end, geometry.start);
        const got = bitsOf(w.bytes(), w.position);
        const at = firstDifference(expected, got);
        if (at !== -1) wrong.push(`${m.handle.toString(16)}: string stream differs at bit ${at}`);
      }
      expect(wrong).toEqual([]);
    });

    it(`⚠⚠ ${file.name} — and the WHOLE object reassembles byte for byte`, () => {
      /**
       * ⚠⚠ **The end-to-end claim.** `writeDwgObject` recomputes §20.2's `MS`
       * and the R2010+ `MC` from the three streams, and both are counted from
       * after the `MC` rather than after the `MS` — an error of exactly one
       * byte that puts the string stream 8 bits out. Nothing else in this file
       * would notice it, because the data stream and the string stream are each
       * compared against a position derived from those same two numbers.
       */
      const wrong: string[] = [];
      for (const m of file.mtext) {
        const data = OBJECTS.subarray(m.at, m.at + m.length);
        const head = new DwgBits(data);
        const size = head.ms();
        const handleStreamBits = head.mc();
        const objectEnd = head.position + size * 8;
        const typeAt = head.position;
        const b = new DwgBits(data);
        const common = decodeVerbatim(b, R2010, R2013);
        const text = readDwgStringStream(data, R2010)!.tu();
        const mtext = decodeMText(b, text, true, R2018);

        const body = new DwgBitWriter();
        writeDwgMTextBody(body, mtext, true, R2018);
        const rebuilt = writeDwgObject({
          type: common.type,
          // ⚠ The data stream starts after the TYPE, and the common entity data
          // is part of it — so it is sliced from the file rather than rewritten,
          // exactly as `dwgStringStream.test.ts` slices its 349 objects.
          data: joinRuns(sliceBits(data, typeAt + typeBits(data, typeAt), b.position - bodyBits(body)), dwgBitRun(body)),
          strings: dwgMTextStrings(mtext),
          handles: sliceBits(data, objectEnd - handleStreamBits, objectEnd),
        });
        const want = data.subarray(0, objectEnd / 8);
        if (rebuilt.length !== want.length || rebuilt.some((v, i) => v !== want[i])) {
          wrong.push(`${m.handle.toString(16)}: reassembled ${rebuilt.length} bytes against ${want.length}`);
        }
      }
      expect(wrong).toEqual([]);
    });
  }
});

/** How many bits §2.12's type field occupies at `at` — 10 or 18. */
function typeBits(data: Uint8Array, at: number): number {
  const r = new DwgBits(data);
  r.position = at;
  const pair = r.bb();
  return pair === 0 || pair === 1 ? 10 : 18;
}
/** The bits a writer has produced, as a count. */
function bodyBits(w: DwgBitWriter): number {
  return w.position;
}
/** Two runs, end to end. */
function joinRuns(first: DwgBitRun, second: DwgBitRun): DwgBitRun {
  const w = new DwgBitWriter();
  for (let k = 0; k < first.bits; k++) w.b((first.bytes[k >> 3]! >> (7 - (k & 7))) & 1);
  for (let k = 0; k < second.bits; k++) w.b((second.bytes[k >> 3]! >> (7 - (k & 7))) & 1);
  return dwgBitRun(w);
}

describePrivate("⚠⚠ the DXF twin — 898 MTEXTs, including the field the reader drops", PRIVATE, () => {
  it("insertion, height, rectangle, attachment, direction, linespacing and text agree", () => {
    const wrong: string[] = [];
    let checked = 0;
    let withRectHeight = 0;
    const textAgreement = { exact: 0, tab: 0, paragraph: 0, both: 0 };
    for (const file of FILES_WITH_MTEXT) {
      if (!file.twin) continue;
      const R2010 = dwgIsR2010Plus(file.version);
      const R2013 = dwgIsR2013Plus(file.version);
      const R2018 = dwgIsR2018Plus(file.version);
      const OBJECTS = bytesOf(file.mtextObjects);
      for (const m of file.mtext) {
        if (!m.twin) continue;
        checked++;
        const data = OBJECTS.subarray(m.at, m.at + m.length);
        const b = new DwgBits(data);
        decodeVerbatim(b, R2010, R2013);
        const text = readDwgStringStream(data, R2010)!.tu();
        const mtext = decodeMText(b, text, true, R2018);
        const hex = m.handle.toString(16);
        const say = (what: string, got: number, want: number) => {
          if (!near(got, want)) wrong.push(`${hex}: ${what} ${got} vs DXF ${want}`);
        };
        say("insertion x", mtext.insertion[0], m.twin.insertion[0]);
        say("insertion y", mtext.insertion[1], m.twin.insertion[1]);
        say("insertion z", mtext.insertion[2], m.twin.insertion[2]);
        say("height", mtext.height, m.twin.height);
        say("rect width", mtext.rectWidth, m.twin.rectWidth);
        /**
         * ⛔⛔ **`rectHeight` is the field `readDwgMText` reads and nothing
         * uses.** It is on `DwgMText`, it is correct, and no importer has ever
         * asked for it — so a writer taking its input from the DRAWING rather
         * than from the file would have nothing to put here. The DXF's group 46
         * is the only outside confirmation this repository has ever had of it.
         */
        say("rect height", mtext.rectHeight, m.twin.rectHeight);
        if (mtext.rectHeight !== 0) withRectHeight++;
        say("attachment", mtext.attachment, m.twin.attachment);
        say("drawing direction", mtext.drawingDirection, m.twin.drawingDirection);
        say("linespacing style", mtext.linespacingStyle, m.twin.linespacingStyle);
        say("linespacing factor", mtext.linespacingFactor, m.twin.linespacingFactor);
        /**
         * ## ⛔⛔ THE TWIN'S TEXT IS NOT ALWAYS THE DWG'S TEXT, AND THAT IS THE TWIN
         *
         * **880 of 898 agree character for character.** The other 18 differ in
         * two ways, and **neither is a loss in either direction** — the
         * reference application's DXF export rewrites them:
         *
         * 1. **A tab is spelled `^I` in DXF** and is a real U+0009 in the DWG.
         *    1 record needs only this. (3 of the 898 contain a tab at all.)
         * 2. **`\p…;` paragraph-property runs are rewritten on export** —
         *    `\pi-4.5,l4.5,t4.5;` in the DWG against `\pxi-3,l3,t3;` in the DXF,
         *    the same paragraph expressed in different units, and sometimes the
         *    run is present on one side and absent on the other. 15 records need
         *    only this and 2 need both. (24 of the 898 carry such a run, so 9 of
         *    the 24 survive the export unchanged and the rewrite is **not** a
         *    blanket rule that could be hiding a systematic difference.)
         *
         * ⚠⚠ **The counts are asserted, not the normalization.** A test that
         * simply normalized both sides and compared would pass just as well if
         * 898 of 898 needed it, which would mean the twin had stopped being an
         * oracle for the text at all.
         */
        if (mtext.text === m.twin.text) textAgreement.exact++;
        else if (tabsAsDxfWrites(mtext.text) === tabsAsDxfWrites(m.twin.text)) textAgreement.tab++;
        else if (withoutParagraphRuns(mtext.text) === withoutParagraphRuns(m.twin.text)) textAgreement.paragraph++;
        else if (
          withoutParagraphRuns(tabsAsDxfWrites(mtext.text)) ===
          withoutParagraphRuns(tabsAsDxfWrites(m.twin.text))
        ) {
          textAgreement.both++;
        } else {
          wrong.push(`${hex}: text ${JSON.stringify(mtext.text)} vs DXF ${JSON.stringify(m.twin.text)}`);
        }
      }
    }
    expect(checked).toBe(898);
    // ⚠ 27 of the 898 twinned MTEXTs carry a non-zero rectangle height, so the
    // field is confirmed against the reference application's own export rather
    // than against zero.
    expect(withRectHeight).toBe(27);
    expect(textAgreement).toEqual({ exact: 880, tab: 1, paragraph: 15, both: 2 });
    expect(wrong).toEqual([]);
  });

  it("⚠⚠ the REDUNDANT fields repeat the first block — and two pairs are transposed", () => {
    /**
     * ⛔⛔ §20.4.46's R2018 block repeats seven earlier fields, and **the order
     * within two of the pairs is reversed**: x-axis before insertion, and
     * extents WIDTH before extents HEIGHT where the first block wrote height
     * before width. Both orders are measured here rather than read off the
     * table — and the two measurements are very different sizes.
     */
    let withDistinctExtents = 0;
    let withDistinctRectangle = 0;
    let blocks = 0;
    const wrong: string[] = [];
    for (const file of FILES_WITH_MTEXT) {
      if (!dwgIsR2018Plus(file.version)) continue;
      const R2010 = dwgIsR2010Plus(file.version);
      const R2013 = dwgIsR2013Plus(file.version);
      const OBJECTS = bytesOf(file.mtextObjects);
      for (const m of file.mtext) {
        const data = OBJECTS.subarray(m.at, m.at + m.length);
        const b = new DwgBits(data);
        decodeVerbatim(b, R2010, R2013);
        const text = readDwgStringStream(data, R2010)!.tu();
        const mtext = decodeMText(b, text, true, true);
        if (!mtext.notAnnotative) continue;
        blocks++;
        const r = mtext.notAnnotative;
        const hex = m.handle.toString(16);
        if (r.xAxis.join() !== mtext.xAxis.join()) wrong.push(`${hex}: redundant x-axis`);
        if (r.insertion.join() !== mtext.insertion.join()) wrong.push(`${hex}: redundant insertion`);
        if (r.attachmentPoint !== mtext.attachment) wrong.push(`${hex}: redundant attachment`);
        if (r.rectWidth !== mtext.rectWidth) wrong.push(`${hex}: redundant rect width`);
        if (r.rectHeight !== mtext.rectHeight) wrong.push(`${hex}: redundant rect height`);
        if (r.extentsWidth !== mtext.extentsWidth) wrong.push(`${hex}: redundant extents width`);
        if (r.extentsHeight !== mtext.extentsHeight) wrong.push(`${hex}: redundant extents height`);
        if (mtext.extentsWidth !== mtext.extentsHeight) withDistinctExtents++;
        if (mtext.rectWidth !== mtext.rectHeight) withDistinctRectangle++;
      }
    }
    expect(blocks).toBe(594);
    expect(wrong).toEqual([]);
    // ⚠⚠ The evidence for each transposition, stated as a number. The extents
    // pair is settled by every record; the rectangle pair by 22 of 594, because
    // the other 572 carry both at zero and cannot distinguish the two orders.
    expect(withDistinctExtents).toBe(594);
    expect(withDistinctRectangle).toBe(22);
  });
});

// ────────────────────────────────────────────────────────────────────────────
// hand-built cases — the branches no real entity reaches
// ────────────────────────────────────────────────────────────────────────────

/**
 * ⚠ A common block that costs the fewest possible bits, so a hand-built case's
 * bits are the entity's own. Values chosen to be legal, not to be typical.
 */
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

const PLAIN_SPLINE: DwgWriteSpline = {
  scenario: 1,
  splineFlags: 0,
  knotParameter: 15,
  degree: 3,
  fitTolerance: 0,
  startTangent: [0, 0, 0],
  endTangent: [0, 0, 0],
  fitPoints: [],
  rational: false,
  closed: false,
  periodic: false,
  knotTolerance: 1e-9,
  controlTolerance: 1e-10,
  weighted: false,
  knots: [0, 0, 0, 0, 1, 1, 1, 1],
  controlPoints: [
    [0, 0, 0],
    [1, 2, 0],
    [3, 2, 0],
    [4, 0, 0],
  ],
  weights: [],
};

/** Writes a body and reads it straight back through the verbatim decoder. */
function roundTripSpline(spline: DwgWriteSpline, r2013Plus: boolean): DwgWriteSpline {
  const w = new DwgBitWriter();
  writeDwgSplineBody(w, spline, r2013Plus);
  const b = new DwgBits(w.bytes());
  const got = decodeSpline(b, r2013Plus);
  expect(b.position, "the decode consumed a different number of bits than the write produced").toBe(w.position);
  return got;
}

describe("⛔⛔ SPLINE — the branches no real spline in twenty-one drawings takes", () => {
  it("⚠⚠ a RATIONAL spline's weights are INTERLEAVED with its control points", () => {
    /**
     * ⛔⛔ **0 of 11,879 real splines set the weight bit**, so this case is the
     * entire evidence for the interleaving — and for the weight being a `BD`
     * rather than §20.4.40's unexplained `D`. A writer that emitted the weights
     * as a block after the control points produces the same bit COUNT, so only
     * a decode that puts them back in the right places can tell.
     */
    const weighted: DwgWriteSpline = {
      ...PLAIN_SPLINE,
      rational: true,
      weighted: true,
      weights: [1, 0.5, 2, 1],
    };
    const got = roundTripSpline(weighted, true);
    expect(got.weighted).toBe(true);
    expect(got.rational).toBe(true);
    expect(got.weights).toEqual([1, 0.5, 2, 1]);
    expect(got.controlPoints).toEqual(PLAIN_SPLINE.controlPoints);

    // ⚠ And the interleaving is asserted POSITIONALLY: the second control point
    // must sit after the first weight, which a block layout would not do.
    const w = new DwgBitWriter();
    writeDwgSplineBody(w, weighted, true);
    const b = new DwgBits(w.bytes());
    b.bl(); // scenario
    b.bl(); // spline flags
    b.bl(); // knot parameter
    b.bl(); // degree
    b.b();
    b.b();
    b.b();
    b.bd();
    b.bd();
    b.bl();
    b.bl();
    b.b();
    for (let k = 0; k < weighted.knots.length; k++) b.bd();
    expect(b.bd3()).toEqual([0, 0, 0]);
    expect(b.bd()).toBe(1);
    expect(b.bd3(), "the second control point does not follow the first weight").toEqual([1, 2, 0]);
  });

  it("⚠ RATIONAL and the weight bit are different fields, and can disagree", () => {
    // ⚠ §20.4.40 calls the weight bit *"an echo"* of the flag — an echo, not the
    // flag. A record may be rational with no stored weights.
    const got = roundTripSpline({ ...PLAIN_SPLINE, rational: true }, true);
    expect([got.rational, got.weighted]).toEqual([true, false]);
    expect(got.weights).toEqual([]);
  });

  it("⚠ PERIODIC and CLOSED survive the round trip — 0 and 12 of 11,879", () => {
    const got = roundTripSpline({ ...PLAIN_SPLINE, periodic: true, closed: true }, true);
    expect([got.periodic, got.closed]).toEqual([true, true]);
  });

  it("⚠ degree 1 and degree 32 — the reader's whole accepted range", () => {
    for (const degree of [1, 32]) {
      const knots = Array.from({ length: PLAIN_SPLINE.controlPoints.length + degree + 1 }, (_, i) => i);
      const got = roundTripSpline({ ...PLAIN_SPLINE, degree, knots }, true);
      expect(got.degree).toBe(degree);
      expect(got.knots).toEqual(knots);
    }
  });

  it("⚠⚠ a spline that STATES scenario 2 — 0 of 11,879 do", () => {
    /**
     * ⚠ Below R2013 the stated value is the only value, so this is also the
     * AC1024 arm of the override. Both are exercised: the same record written
     * with and without the R2013 fields.
     */
    const fit: DwgWriteSpline = {
      ...PLAIN_SPLINE,
      scenario: 2,
      splineFlags: 9,
      knotParameter: 0,
      knots: [],
      controlPoints: [],
      fitTolerance: 1e-7,
      startTangent: [1, 0, 0],
      endTangent: [0, 1, 0],
      fitPoints: [
        [0, 0, 0],
        [5, 5, 0],
        [10, 0, 0],
      ],
    };
    for (const r2013 of [true, false]) {
      const got = roundTripSpline(fit, r2013);
      expect(dwgSplineScenario(got, r2013)).toBe(2);
      expect(got.fitPoints).toEqual(fit.fitPoints);
      expect(got.startTangent).toEqual([1, 0, 0]);
      expect(got.endTangent).toEqual([0, 1, 0]);
      expect(got.fitTolerance).toBe(1e-7);
    }
  });

  it("⚠⚠ the override's TWO clauses, separated — the corpus cannot separate them", () => {
    // ⚠ Real splines are only ever flags 0 / parameter 15, or flags 9 /
    // parameter 0, so each clause alone answers every one of the 11,879
    // correctly. These four cases are the only place the two come apart.
    const of = (splineFlags: number, knotParameter: number) =>
      dwgSplineScenario({ ...PLAIN_SPLINE, scenario: 1, splineFlags, knotParameter }, true);
    expect(of(0, 15)).toBe(1); // both clauses say 1
    expect(of(9, 0)).toBe(2); // both clauses say 2
    expect(of(1, 15)).toBe(1); // has fit data, but Custom wins
    expect(of(0, 0)).toBe(1); // not Custom, but no fit data
    // ⚠ And below R2013 there is no override at all.
    expect(dwgSplineScenario({ ...PLAIN_SPLINE, scenario: 2, splineFlags: 0, knotParameter: 15 }, false)).toBe(2);
  });

  it("⛔ and it REFUSES the six records that would draw the wrong curve", () => {
    /**
     * ⛔⛔ **A refusal writes no bits, so the re-encoding oracle is blind to
     * every one of these by construction** — they are the reason this describe
     * exists. Each names a record that the reference application would open.
     */
    const refuses = (spline: Partial<DwgWriteSpline>, what: RegExp) =>
      expect(() => writeDwgSplineBody(new DwgBitWriter(), { ...PLAIN_SPLINE, ...spline }, true)).toThrow(what);

    /**
     * ⚠⚠ **The regex matters as much as the case, and the mutation run proved
     * it.** Written as `/degree 33/` these two passed against a writer whose
     * degree ceiling had been raised to 64 — because a degree-33 record also
     * breaks the knot identity, whose message ALSO contains *"degree 33"*.
     * **Two mutants survived everything until the assertion named the guard
     * rather than the number.**
     */
    refuses({ degree: 0 }, /degree 0 is one the reader refuses/);
    refuses({ degree: 33 }, /degree 33 is one the reader refuses/);
    refuses({ weights: [1, 1, 1, 1] }, /weights would be dropped/);
    refuses({ weighted: true, weights: [1, 1] }, /displace every coordinate/);
    refuses({ fitPoints: [[0, 0, 0]] }, /fit points would be dropped/);
    refuses({ knots: [0, 0, 0, 1, 1, 1] }, /is not a B-spline knot vector/);
    refuses(
      { scenario: 2, splineFlags: 9, knotParameter: 0, fitPoints: [[0, 0, 0]] },
      /this spline stores fit points/,
    );
    // ⚠ Weights on a fit-point record have nowhere to go either — the same
    // guard, extended, because a weight without a control point is not a field
    // the scenario-1 checks can ever see.
    refuses(
      { scenario: 2, splineFlags: 9, knotParameter: 0, knots: [], controlPoints: [], weights: [1] },
      /and 1 weights would be dropped/,
    );
    // ⚠ And the framing guard — a SPLINE writer handed another type.
    expect(() =>
      writeDwgSpline(new DwgBitWriter(), PLAIN_COMMON(DWG_TYPE_MTEXT), PLAIN_SPLINE, true, true),
    ).toThrow(/writeDwgSpline was handed type 0x2c/);
  });

  it("⚠ the knot identity is a rule this writer imposes, and it is stated as one", () => {
    // ⚠ 11,863 of 11,863 real scenario-1 splines satisfy it and 0 are periodic,
    // so a periodic spline that needs a shorter vector meets a refusal rather
    // than producing a curve nobody can look at and doubt.
    expect(() =>
      writeDwgSplineBody(new DwgBitWriter(), { ...PLAIN_SPLINE, periodic: true, knots: [0, 1, 2, 3, 4] }, true),
    ).toThrow(/is not a B-spline knot vector/);
  });
});

/**
 * ⚠⚠ **A `CMC`'s RGB reads back SIGNED.** §2.11 puts a method byte in the top
 * eight bits — `0xc2` *"by RGB"*, `0xc3` *"by block"* — so every real colour
 * long has its sign bit set, and `DwgBits.bl()` returns `rl()`, which is `| 0`.
 * The values below are therefore written the way they come back: a writer whose
 * caller handed it `0xc2ff0000` unsigned would emit the same 32 bits, but a test
 * comparing the decoded value against the unsigned literal fails, and the
 * failure looks like an encoding defect rather than a JavaScript one.
 */
const CMC_RED = 0xc2ff0000 | 0;
const CMC_GREEN = 0xc2ff8000 | 0;
const CMC_BYBLOCK = 0xc3000000 | 0;

const PLAIN_MTEXT: DwgWriteMText = {
  insertion: [1, 2, 3],
  extrusion: [0, 0, 1],
  xAxis: [1, 0, 0],
  rectWidth: 100,
  rectHeight: 0,
  height: 2.5,
  attachment: 1,
  drawingDirection: 5,
  extentsHeight: 3,
  extentsWidth: 40,
  text: "NOTE",
  linespacingStyle: 1,
  linespacingFactor: 1,
  unknownBit: false,
  backgroundFlags: 0,
  background: null,
  notAnnotative: null,
  backgroundColorName: null,
  backgroundBookName: null,
};

const PLAIN_ANNOTATION: DwgWriteMTextAnnotation = {
  version: 4,
  defaultFlag: true,
  attachmentPoint: 1,
  xAxis: [1, 0, 0],
  insertion: [1, 2, 3],
  rectWidth: 100,
  rectHeight: 0,
  extentsWidth: 40,
  extentsHeight: 3,
  columnType: 0,
  columns: null,
};

function roundTripMText(mtext: DwgWriteMText, r2007Plus: boolean, r2018Plus: boolean): DwgWriteMText {
  const w = new DwgBitWriter();
  writeDwgMTextBody(w, mtext, r2007Plus, r2018Plus);
  const b = new DwgBits(w.bytes());
  const got = decodeMText(b, mtext.text, r2007Plus, r2018Plus);
  expect(b.position, "the decode consumed a different number of bits than the write produced").toBe(w.position);
  return {
    ...got,
    backgroundColorName: mtext.backgroundColorName,
    backgroundBookName: mtext.backgroundBookName,
  };
}

describe("⛔⛔ MTEXT — the branches no real MTEXT in twenty-one drawings takes", () => {
  it("⚠⚠ a BACKGROUND, with its CMC and the two strings the CMC announces", () => {
    /**
     * ⛔⛔ **0 of 1,039 real MTEXTs have a background.** This case is the whole
     * evidence for the block's field order, for §2.11's `CMC` being three
     * fields rather than `ENC`'s four, and for the colour and book names going
     * into the STRING STREAM rather than into the data stream where the
     * prescription lists them.
     */
    const withBackground: DwgWriteMText = {
      ...PLAIN_MTEXT,
      backgroundFlags: 1,
      background: { scaleFactor: 2, color: { index: 0, rgb: CMC_RED, flags: 3 }, transparency: 0x02000000 },
      backgroundColorName: "amber",
      backgroundBookName: "RAL",
    };
    const got = roundTripMText(withBackground, true, true);
    expect(got.backgroundFlags).toBe(1);
    expect(got.background).toEqual(withBackground.background);
    // ⚠⚠ Three strings in prescription order, the text FIRST.
    expect(dwgMTextStrings(withBackground)).toEqual(["NOTE", "amber", "RAL"]);

    // ⚠ And the scale factor and the transparency are not interchangeable: the
    // CMC sits between them, so a transposition moves the colour too.
    const w = new DwgBitWriter();
    writeDwgMTextBody(w, withBackground, true, true);
    const b = new DwgBits(w.bytes());
    for (let k = 0; k < 3; k++) b.bd3();
    b.bd();
    b.bd();
    b.bd();
    b.bs();
    b.bs();
    b.bd();
    b.bd();
    b.bs();
    b.bd();
    b.b();
    expect(b.bl()).toBe(1); // background flags
    expect(b.bl()).toBe(2); // scale factor, BEFORE the CMC
    expect(b.cmc()).toEqual({ index: 0, rgb: CMC_RED, flags: 3 });
    expect(b.bl() >>> 0).toBe(0x02000000); // transparency, AFTER it
  });

  it("⚠⚠ R2018's 0x10 TEXT FRAME flag opens the same block, and only on R2018", () => {
    /**
     * ⛔⛔ **A version gate on a CONDITION rather than on a field** — the same
     * flag word means different things to an R2013 reader and an R2018 one, and
     * nothing else in §20.4.46 has that shape. 0 of 1,039 real MTEXTs set any
     * background flag, so this is the only place it is exercised.
     */
    const frame: DwgWriteMText = {
      ...PLAIN_MTEXT,
      backgroundFlags: 0x10,
      background: { scaleFactor: 1, color: { index: 0, rgb: CMC_BYBLOCK, flags: 0 }, transparency: 0 },
    };
    expect(roundTripMText(frame, true, true).background).toEqual(frame.background);
    // ⚠ On a pre-R2018 reader the same flags open nothing, and a block supplied
    // anyway is refused rather than written where nothing will look for it.
    expect(() => writeDwgMTextBody(new DwgBitWriter(), frame, true, false)).toThrow(/disagree/);
    expect(roundTripMText({ ...frame, background: null }, true, false).background).toBe(null);
  });

  it("⚠⚠ STATIC columns carry a count and NO heights; DYNAMIC ones carry both", () => {
    /**
     * ⛔⛔ **0 of 594 records that could have columns have any.** §20.4.46 gates
     * the height loop on TWO conditions — *"if not auto height AND column type
     * is dynamic"* — so a writer keyed on the count alone appends the heights to
     * a static record and leaves the reader inside the handle stream.
     */
    const withColumns = (columnType: number, autoHeight: boolean, heights: number[]): DwgWriteMText => ({
      ...PLAIN_MTEXT,
      notAnnotative: {
        ...PLAIN_ANNOTATION,
        columnType,
        columns: { heightCount: 3, width: 20, gutter: 2, autoHeight, flowReversed: true, heights },
      },
    });

    const dynamic = roundTripMText(withColumns(2, false, [10, 20, 30]), true, true);
    expect(dynamic.notAnnotative!.columns!.heights).toEqual([10, 20, 30]);
    expect(dynamic.notAnnotative!.columns!.flowReversed).toBe(true);

    const staticColumns = roundTripMText(withColumns(1, false, []), true, true);
    expect(staticColumns.notAnnotative!.columns!.heightCount).toBe(3);
    expect(staticColumns.notAnnotative!.columns!.heights).toEqual([]);

    const auto = roundTripMText(withColumns(2, true, []), true, true);
    expect(auto.notAnnotative!.columns!.autoHeight).toBe(true);
    expect(auto.notAnnotative!.columns!.heights).toEqual([]);

    // ⛔ And heights that have no place in the record are refused, not dropped.
    expect(() => writeDwgMTextBody(new DwgBitWriter(), withColumns(1, false, [1, 2, 3]), true, true)).toThrow(
      /no place in a static column record/,
    );
    expect(() => writeDwgMTextBody(new DwgBitWriter(), withColumns(2, true, [1, 2, 3]), true, true)).toThrow(
      /no place in a auto-height column record/,
    );
    expect(() => writeDwgMTextBody(new DwgBitWriter(), withColumns(2, false, [1, 2]), true, true)).toThrow(
      /declared count of 3/,
    );
  });

  it("⚠⚠ r2007Plus = false drops rectHeight, and everything after it moves", () => {
    /**
     * ⚠ **0 of 1,039 real MTEXTs are pre-R2007** — the corpus starts at R2010 —
     * so this gate has no file behind it in either direction. The measurable
     * claim is that the two forms differ by exactly the bits a `BD` costs.
     */
    const tall = { ...PLAIN_MTEXT, rectHeight: 7 };
    const withField = new DwgBitWriter();
    writeDwgMTextBody(withField, tall, true, false);
    const without = new DwgBitWriter();
    writeDwgMTextBody(without, tall, false, false);
    // ⚠ A non-default BD is its two-bit code and eight bytes.
    expect(withField.position - without.position).toBe(2 + 64);
    expect(roundTripMText(tall, false, false).rectHeight).toBe(0);
    expect(roundTripMText(tall, true, false).rectHeight).toBe(7);
  });

  it("⚠ the ANNOTATIVE arm ends the record, and the bit's polarity is the corpus's", () => {
    // ⚠ 36 of 630 real R2018 MTEXTs are annotative; both arms are in the corpus,
    // which is what settles that a CLEAR bit means annotative.
    const annotative = new DwgBitWriter();
    writeDwgMTextBody(annotative, PLAIN_MTEXT, true, true);
    const notAnnotative = new DwgBitWriter();
    writeDwgMTextBody(notAnnotative, { ...PLAIN_MTEXT, notAnnotative: PLAIN_ANNOTATION }, true, true);
    expect(notAnnotative.position).toBeGreaterThan(annotative.position);
    expect(roundTripMText(PLAIN_MTEXT, true, true).notAnnotative).toBe(null);
    expect(roundTripMText({ ...PLAIN_MTEXT, notAnnotative: PLAIN_ANNOTATION }, true, true).notAnnotative).toEqual(
      PLAIN_ANNOTATION,
    );
    // ⚠ And below R2018 the bit is not on the wire at all.
    const pre2018 = new DwgBitWriter();
    writeDwgMTextBody(pre2018, PLAIN_MTEXT, true, false);
    expect(annotative.position - pre2018.position).toBe(1);
  });

  it("⚠⚠ the REDUNDANT block's two transpositions, on values that can tell them apart", () => {
    /**
     * ⚠ The corpus settles the extents order on 594 records and the rectangle
     * order on 22. This case distinguishes both with four values no two of which
     * are equal, so a transposition changes the bits rather than nothing.
     */
    const distinct: DwgWriteMText = {
      ...PLAIN_MTEXT,
      rectWidth: 11,
      rectHeight: 22,
      extentsWidth: 33,
      extentsHeight: 44,
      insertion: [1, 2, 3],
      xAxis: [4, 5, 6],
      notAnnotative: {
        ...PLAIN_ANNOTATION,
        rectWidth: 11,
        rectHeight: 22,
        extentsWidth: 33,
        extentsHeight: 44,
        insertion: [1, 2, 3],
        xAxis: [4, 5, 6],
      },
    };
    const w = new DwgBitWriter();
    writeDwgMTextBody(w, distinct, true, true);
    const b = new DwgBits(w.bytes());
    expect(b.bd3()).toEqual([1, 2, 3]); // insertion FIRST in the leading block
    expect(b.bd3()).toEqual([0, 0, 1]); // extrusion
    expect(b.bd3()).toEqual([4, 5, 6]); // x-axis THIRD
    expect(b.bd()).toBe(11);
    expect(b.bd()).toBe(22);
    b.bd();
    b.bs();
    b.bs();
    expect(b.bd(), "the leading block writes extents HEIGHT first").toBe(44);
    expect(b.bd()).toBe(33);
    b.bs();
    b.bd();
    b.b();
    b.bl();
    expect(b.b()).toBe(1); // is NOT annotative
    b.bs();
    b.b();
    expect(b.bl()).toBe(1); // attachment point, as a BL
    expect(b.bd3(), "the redundant block writes the X-AXIS first").toEqual([4, 5, 6]);
    expect(b.bd3()).toEqual([1, 2, 3]);
    expect(b.bd()).toBe(11);
    expect(b.bd()).toBe(22);
    expect(b.bd(), "the redundant block writes extents WIDTH first").toBe(33);
    expect(b.bd()).toBe(44);
  });

  it("⛔ and it REFUSES the records whose flags and blocks disagree", () => {
    const refuses = (mtext: Partial<DwgWriteMText>, what: RegExp) =>
      expect(() => writeDwgMTextBody(new DwgBitWriter(), { ...PLAIN_MTEXT, ...mtext }, true, true)).toThrow(what);

    refuses({ backgroundFlags: 1 }, /disagree/);
    refuses(
      { background: { scaleFactor: 1, color: { index: 0, rgb: 0, flags: 0 }, transparency: 0 } },
      /disagree/,
    );
    refuses({ backgroundColorName: "amber" }, /nowhere in the record to live/);
    /**
     * ⛔⛔ **445 of the 1,039 real MTEXTs are pre-R2018**, so a caller holding
     * an annotation block and an AC1024 or AC1027 drawing is a case that exists
     * — and below R2018 the bit and the block are simply not on the wire. A
     * writer that returned early would drop the whole block silently.
     */
    expect(() =>
      writeDwgMTextBody(new DwgBitWriter(), { ...PLAIN_MTEXT, notAnnotative: PLAIN_ANNOTATION }, true, false),
    ).toThrow(/nowhere to live in a pre-2018 MTEXT/);
    refuses(
      {
        backgroundFlags: 1,
        background: { scaleFactor: 1, color: { index: 0, rgb: 0, flags: 1 }, transparency: 0 },
      },
      /the string stream would be the wrong length/,
    );
    refuses(
      { notAnnotative: { ...PLAIN_ANNOTATION, columnType: 2, columns: null } },
      /column type 2 and a missing column block disagree/,
    );
    refuses(
      {
        notAnnotative: {
          ...PLAIN_ANNOTATION,
          columns: { heightCount: 0, width: 0, gutter: 0, autoHeight: false, flowReversed: false, heights: [] },
        },
      },
      /column type 0 and a supplied column block disagree/,
    );
    expect(() =>
      writeDwgMText(new DwgBitWriter(), PLAIN_COMMON(DWG_TYPE_SPLINE), PLAIN_MTEXT, true, true, true),
    ).toThrow(/writeDwgMText was handed type 0x24/);
  });

  it("⚠⚠ an MTEXT whose text is empty STILL has a string stream", () => {
    /**
     * ⛔⛔ *"All strings empty"* is not *"no string stream"*. The flag says
     * whether the object has `TV` FIELDS. An MTEXT always has the text field,
     * so this must be one set bit, a size and a `BS` zero code — not one clear
     * bit — and the difference is a field silently dropped from a file that
     * parses.
     */
    expect(dwgMTextStrings({ ...PLAIN_MTEXT, text: "" })).toEqual([""]);
    const w = new DwgBitWriter();
    writeDwgStringStream(w, dwgMTextStrings({ ...PLAIN_MTEXT, text: "" }));
    // ⚠ BS zero is two bits, the size is sixteen, the present flag one.
    expect(w.position).toBe(2 + 16 + 1);
    const b = new DwgBits(w.bytes());
    expect(b.tu()).toBe("");
    expect(b.bits16()).toBe(2);
    expect(b.b()).toBe(1);

    // ⚠ Against the empty LIST, which is the case the flag is clear for.
    const empty = new DwgBitWriter();
    writeDwgStringStream(empty, []);
    expect(empty.position).toBe(1);
  });

  it("⚠ writeDwgCmc is three fields, and is not ENC", () => {
    // ⚠ §2.11's CMC always carries the RGB long; ENC carries one only behind a
    // flag, and keeps its flags in the short's high byte. 32 bits either way.
    const w = new DwgBitWriter();
    writeDwgCmc(w, { index: 0, rgb: CMC_GREEN, flags: 2 });
    const b = new DwgBits(w.bytes());
    expect(b.cmc()).toEqual({ index: 0, rgb: CMC_GREEN, flags: 2 });
    expect(b.position).toBe(w.position);
  });
});
