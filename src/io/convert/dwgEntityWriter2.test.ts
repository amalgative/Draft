import { describe, expect, it } from "vitest";
import { DwgBits } from "./dwgBits";
import { DwgBitWriter } from "./dwgBitWriter";
import {
  dwgDataStreamEnd,
  dwgIsR2010Plus,
  dwgIsR2013Plus,
  readDwgAttribute,
  readDwgCommonEntity,
  readDwgInsert,
  readDwgLwPolyline,
  readDwgSimpleEntity,
  readDwgStringStream,
} from "./dwg";
import { writeDwgCommon, type DwgWriteCommon } from "./dwgEntityWriter";
import {
  DWG_TYPE_INSERT,
  DWG_TYPE_LWPOLYLINE,
  DWG_TYPE_POINT,
  DWG_TYPE_TEXT,
  writeDwgInsert,
  writeDwgLwPolyline,
  writeDwgPoint,
  writeDwgText,
  writeDwgTextBody,
  type DwgWriteInsert,
  type DwgWriteLwPolyline,
  type DwgWritePoint,
  type DwgWriteText,
} from "./dwgEntityWriter2";
import { writeDwgObject, dwgBitRun } from "./dwgStringStream";
import { describePrivate, extractPath, privateJson, realName } from "../../testing/privateFixtures";
import { publicObjectsOfType } from "../../testing/publicDwg";
const polylineFixture = privateJson("dwg-polylines-real.json");
const simpleFixture = privateJson("dwg-simple-real.json");
const blockFixture = privateJson("dwg-blocks-real.json");
const r2010Fixture = privateJson("dwg-r2010-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-polylines-real.json"), extractPath("dwg-simple-real.json"), extractPath("dwg-blocks-real.json"), extractPath("dwg-r2010-real.json")];

/**
 * ⛔⛔⛔ **1,452 REAL ENTITIES FROM THE REFERENCE APPLICATION, DECODED AND WRITTEN
 * BACK BIT FOR BIT.**
 *
 * The standard is `dwgEntityWriter.test.ts`'s: take the object bytes the
 * reference application wrote, decode every field verbatim, re-encode through
 * `dwgEntityWriter2.ts`, and compare the **bits**. A round trip through
 * `DwgBits` is not that test and
 * proves much less — every compressed form in §2 has several legal spellings of
 * one number, so a round trip passes for a writer emitting a form no real file
 * contains and is blind by construction to an encoder and decoder wrong in the
 * **same** direction.
 *
 * | corpus | file | version | objects | fixture |
 * |---|---|---|---|---|
 * | LWPOLYLINE | `basement.dwg` | AC1032 (R2018) | 617 | `dwg-polylines-real` |
 * | POINT | `basement.dwg` | AC1032 | 252 | `dwg-simple-real` |
 * | INSERT | `basement.dwg` | AC1032 | 230 | `dwg-blocks-real` |
 * | TEXT body | `6200-004 GUEST ROOM.dwg` | AC1024 (R2010) | 353 | `dwg-r2010-real` |
 *
 * ## ⛔⛔ THE TEXT ROW IS NOT WHAT IT LOOKS LIKE — SAY IT FIRST
 *
 * **There is not one entity of type 0x01 in the corpus.** Measured by walking
 * all three drawings' object maps: 38,004 objects, **zero TEXT**. All three use
 * `MTEXT` for notes. So the 353 above are **ATTRIB and ATTDEF**, which §20.4.4
 * and §20.4.5 build on §20.4.3's TEXT body and which `dwg.ts` reads through one
 * `readDwgTextBody`. That makes {@link writeDwgTextBody} genuinely verified
 * against the reference application's bits; it leaves {@link writeDwgText}'s
 * **framing** — the
 * claim that a TEXT's data stream is the common data, that body, and nothing
 * else — verified against §20.4.3 and against nothing else at all.
 *
 * ▶ The body's EXTENT is not taken on trust even so: all 353 decode through the
 * body **and the ATTRIB/ATTDEF tail after it** and land exactly on the start of
 * the object's string stream. A body that consumed one field too many or too
 * few does not land there, which is the only reason to believe the boundary.
 *
 * ## ⚠⚠ THE INSTRUMENT IS AN INSTRUMENT TOO
 *
 * `decodeVerbatim` below follows the same traversal `readDwgCommonEntity`
 * follows, so agreement between the two is weak corroboration — one reads the
 * other's shape. It is anchored to three things that are not mine:
 *
 * 1. every field it shares with `dwg.ts`'s reader is asserted equal;
 * 2. every decode must finish at §20.1's data-stream end (or, for the
 *    attributes, at the string stream that precedes it);
 * 3. **the DXF twin.** `basement_v1.dxf` was produced by the reference
 *    application, and the
 *    fixtures carry its own numbers per handle — every LWPOLYLINE's vertex list,
 *    every INSERT's insertion point, scale and rotation, every POINT's group
 *    10/20/30. Those are compared here against what came out of the DWG.
 *
 * ⚠ If the decoder and the writer were wrong together the bits would still
 * match. (3) is what closes that, for the fields the twin prints.
 *
 * ## ⚠⚠ WHAT 1,452 OBJECTS CANNOT SEE — THIRTY-FIVE MUTANTS, MEASURED
 *
 * Run on 2026-09-18 against an isolated copy of the writer, each an anchored
 * substitution whose anchor was checked to appear exactly once. **Two numbers,
 * and they answer different questions:**
 *
 * | oracle | mutants | killed | blind to |
 * |---|---|---|---|
 * | the four real-file re-encodings ALONE | 35 | **16** | **19** |
 * | this whole file | 35 | **34** | 1 |
 *
 * ⛔⛔ **THE NINETEEN ARE THE POINT.** A re-encoding oracle can only see a field
 * some real object actually carries, and "1,452 objects, zero mismatched bits"
 * hides that completely. Six of the nineteen are real field-order and version
 * defects the corpus is simply blind to — the leading-field order, the vertex-id
 * gate, POINT's thickness/extrusion order, the derived INSERT scale code, TEXT's
 * extrusion/thickness order and its width factor — and eight are **refusal
 * guards, which a re-encoding oracle is blind to by construction: a refusal
 * writes no bits at all.**
 *
 * ⚠⚠ **And the thirty-fifth survived EVERYTHING, which is the most useful
 * result of the run.** Writing INSERT's code-`01` `DD`s against X rather than
 * against 1.0 is an **equivalent mutant**: the writer refuses any code-`01`
 * record whose X is not 1, so the two defaults are the same number wherever the
 * arm is legal. See that case — the refusal is what makes it equivalent, and
 * asserting the refusal is what keeps it equivalent.
 *
 * ▶ **Two mutants were caught by this run and not by the file as first written**,
 * and both were holes in the hand-built cases rather than in the writer: TEXT's
 * extrusion-before-thickness order had no case with either field off its default
 * (all 795 real attributes leave both at theirs), and the code-`01` case had been
 * built with an X of 1 in a way that could not have distinguished anything.
 *
 * ## ⚠⚠ WHICH BRANCHES NO REAL ENTITY REACHES — measured over all three drawings
 *
 * ⛔⛔ Every row below is a branch **no real entity in any of the three drawings
 * reaches**, so the hand-built cases at the end of this file are its entire
 * evidence. A hand-built case is Draft marking its own homework against the
 * specification, which is weaker than a file the reference application wrote,
 * and the honest thing is to say which claim rests on which.
 *
 * | branch | real objects taking it |
 * |---|---|
 * | LWPOLYLINE flag bit 1, an extrusion | 0 of 2,662 |
 * | LWPOLYLINE flag bit 2, a thickness | 0 of 2,662 |
 * | LWPOLYLINE flag bit 8, an elevation | 0 of 2,662 |
 * | LWPOLYLINE flag bit 1024, vertex ids | 0 of 2,662 |
 * | LWPOLYLINE with TWO of bits 1/2/4/8 set | **0 of 2,662** — so their ORDER is untested |
 * | LWPOLYLINE with bulges AND widths | **0 of 2,662** — so their count order is untested |
 * | INSERT scale code `01` | 0 of 557 |
 * | INSERT (1,1,1) written under a code other than `11` | **0 of 557** — so a DERIVED code passes |
 * | POINT with a thickness, an extrusion or an angle | **0 of 372** — all three are at their defaults |
 * | TEXT `DataFlags` bit 0, an elevation | 0 of 795 |
 * | TEXT `DataFlags` bit 2, an oblique angle | 0 of 795 |
 * | TEXT `DataFlags` bit 4, a width factor | 0 of 795 |
 * | TEXT `DataFlags` bit 5, a generation | 0 of 795 |
 * | TEXT the entity type 0x01 | **0 of 38,004** |
 */

const bytesOf = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/** A bit string, so a failure reads as a pattern rather than as a byte count. */
function bitsOf(data: Uint8Array, count: number): string {
  let out = "";
  for (let k = 0; k < count; k++) out += (data[k >> 3]! >> (7 - (k & 7))) & 1;
  return out;
}

/** What a writer produced, as a bit string. */
function written(write: (w: DwgBitWriter) => void): string {
  const w = new DwgBitWriter();
  write(w);
  return bitsOf(w.bytes(), w.position);
}

/** Bit string back to bytes, so a written pattern can be read again. */
function bytesOfBits(bits: string): Uint8Array {
  const out = new Uint8Array(Math.ceil(bits.length / 8));
  for (let k = 0; k < bits.length; k++) {
    if (bits[k] === "1") out[k >> 3]! |= 1 << (7 - (k & 7));
  }
  return out;
}

/** The first differing bit, or −1 when the two strings are the same. */
function firstDifference(a: string, b: string): number {
  const shared = Math.min(a.length, b.length);
  for (let k = 0; k < shared; k++) if (a[k] !== b[k]) return k;
  return a.length === b.length ? -1 : shared;
}

/**
 * ⚠⚠ **THE VERBATIM DECODER — every field, including the ones `dwg.ts` drops.**
 *
 * ⚠ **A second copy of `dwgEntityWriter.test.ts`'s function, and deliberately
 * so.** That file is committed, is shared with other sessions in this checkout,
 * and exports nothing; copying is the only way to reach it without editing it.
 * **The merge that folds `dwgEntityWriter2.ts` into `dwgEntityWriter.ts` has to
 * fold these two decoders together as well, or a field added to one will be
 * missing from the other and its corpus will go quietly green.**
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
    color: {
      index: color.index,
      rgb: color.rgb,
      transparency: color.transparency,
      book: color.book,
    },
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
 * decoder agrees with `dwg.ts`; the decode ends where the data stream does; the
 * re-encoding is the same LENGTH; the re-encoded bits are identical.
 *
 * ⚠⚠ `dataEnd` is a parameter rather than always `dwgDataStreamEnd`, because an
 * object carrying a `TV` has its **string stream** between the two — see the
 * attribute corpus, where the data stream ends 400-odd bits before §20.1's end.
 */
function reencode(
  data: Uint8Array,
  handle: number,
  r2010Plus: boolean,
  r2013Plus: boolean,
  body: (b: DwgBits, common: DwgWriteCommon, w: DwgBitWriter) => void,
  dataEnd: (data: Uint8Array) => number | null = (d) => dwgDataStreamEnd(d, r2010Plus),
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
    return { handle, complaint: `${hex}: the decode ended at bit ${end}, the data stream at ${want}` };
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

// ────────────────────────────────────────────────────────────────────────────
// LWPOLYLINE
// ────────────────────────────────────────────────────────────────────────────

/**
 * Decodes one LWPOLYLINE's own fields verbatim — §20.4.85.
 *
 * ⚠⚠ **Including the vertex ids `readDwgLwPolyline` READS AND DISCARDS.** Its
 * loop is `for (...) bits.bl();` with no destination, so a writer taking its
 * input from that reader's output cannot put them back. 0 of 2,662 real
 * polylines carry any, which is why nobody has noticed.
 */
function decodeLwPolyline(b: DwgBits, r2010Plus: boolean): DwgWriteLwPolyline {
  const flag = b.bs();
  // ⚠⚠ The STORED order is 4, 8, 2, 1 — not the numerical bit order. See the
  // hand-built case: 0 of 2,662 real polylines set more than one of them, so
  // this ordering has no oracle in any of the three drawings.
  const constWidth = (flag & 4) !== 0 ? b.bd() : 0;
  const elevation = (flag & 8) !== 0 ? b.bd() : 0;
  const thickness = (flag & 2) !== 0 ? b.bd() : 0;
  const extrusion: [number, number, number] = (flag & 1) !== 0 ? b.bd3() : [0, 0, 1];
  const pointCount = b.bl();
  const bulgeCount = (flag & 16) !== 0 ? b.bl() : 0;
  const vertexIdCount = r2010Plus && (flag & 1024) !== 0 ? b.bl() : 0;
  const widthCount = (flag & 32) !== 0 ? b.bl() : 0;

  const points: [number, number][] = [];
  if (pointCount > 0) {
    let [x, y] = b.rd2();
    points.push([x, y]);
    for (let i = 1; i < pointCount; i++) {
      x = b.dd(x);
      y = b.dd(y);
      points.push([x, y]);
    }
  }
  const bulges: number[] = [];
  for (let i = 0; i < bulgeCount; i++) bulges.push(b.bd());
  const vertexIds: number[] = [];
  for (let i = 0; i < vertexIdCount; i++) vertexIds.push(b.bl());
  const widths: [number, number][] = [];
  for (let i = 0; i < widthCount; i++) widths.push(b.bd2());

  return { flag, constWidth, elevation, thickness, extrusion, points, bulges, vertexIds, widths };
}

describePrivate("⛔⛔⛔ every LWPOLYLINE in `basement.dwg` (AC1032), re-encoded bit for bit", PRIVATE, () => {
  const F = polylineFixture as unknown as {
    file: string;
    twin: string;
    version: string;
    objects: string;
    polylines: {
      handle: number;
      at: number;
      length: number;
      flag: number;
      count: number;
      elevation: number;
      points: [number, number][];
    }[];
  };
  const OBJECTS = bytesOf(F.objects);
  const R2010 = dwgIsR2010Plus(F.version);
  const R2013 = dwgIsR2013Plus(F.version);
  const dataOf = (p: { at: number; length: number }) => OBJECTS.subarray(p.at, p.at + p.length);

  it("⚠ vacuity — the fixture is the drawing and the twin it claims to be", () => {
    expect([F.file, F.twin, F.version]).toEqual([
      "basement.dwg",
      "basement_v1.dxf",
      "AC1032",
    ]);
    expect(F.polylines).toHaveLength(617);
    expect([R2010, R2013]).toEqual([true, true]);
  });

  it("⛔⛔⛔ all 617 produce the IDENTICAL bits the reference application wrote", () => {
    const wrong = F.polylines
      .map((p) =>
        reencode(dataOf(p), p.handle, R2010, R2013, (b, common, w) => {
          writeDwgLwPolyline(w, common, decodeLwPolyline(b, R2010), R2010, R2013);
        }),
      )
      .filter((o) => o.complaint !== null);
    expect(wrong.slice(0, 5).map((o) => o.complaint)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  /**
   * ⚠⚠ **THE ANCHOR THAT IS NOT MINE.** The vertex lists below came out of
   * `basement_v1.dxf` — a file the reference application wrote, in a different
   * format, read by a
   * plain text scan in `tools/dwgObjectFixture.mjs` with no DWG code anywhere
   * near it. Without this, "617 objects re-encode identically" would say only
   * that {@link decodeLwPolyline} and `writeDwgLwPolyline` invert each other,
   * which they would do for a traversal that named every field wrongly.
   *
   * ⚠ Compared to 1e-9 absolute. The DXF prints decimal and the DWG stores
   * binary doubles, so exact equality is not the claim available here — and the
   * coordinates run to 64 units, where 1e-9 is a thousandth of a micron.
   */
  it("⛔⛔ the vertices agree with the DXF TWIN, vertex for vertex, on all 617", () => {
    const wrong: string[] = [];
    for (const p of F.polylines) {
      const b = new DwgBits(dataOf(p));
      decodeVerbatim(b, R2010, R2013);
      const mine = decodeLwPolyline(b, R2010);
      if (mine.points.length !== p.points.length) {
        wrong.push(`${p.handle.toString(16)}: ${mine.points.length} vertices, the twin has ${p.points.length}`);
        continue;
      }
      for (let k = 0; k < mine.points.length; k++) {
        const dx = Math.abs(mine.points[k]![0] - p.points[k]![0]);
        const dy = Math.abs(mine.points[k]![1] - p.points[k]![1]);
        if (dx > 1e-9 || dy > 1e-9) {
          wrong.push(`${p.handle.toString(16)}: vertex ${k} is ${mine.points[k]!.join()}, the twin says ${p.points[k]!.join()}`);
          break;
        }
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
    /**
     * ⚠⚠ **15,531 vertices, and the two formats agree on the COUNT as well as
     * on the values.** The corpus is not one short polyline repeated: the
     * longest carries 315 and only 85 of the 617 are the two-vertex case that
     * cannot exercise §20.4.85's chaining at all.
     */
    const total = F.polylines.reduce((n, p) => n + p.points.length, 0);
    expect(total).toBe(15531);
    expect(F.polylines.filter((p) => p.points.length === 2)).toHaveLength(85);
  });

  /**
   * ⚠⚠ **A CENSUS OF WHAT THOSE 617 ACTUALLY EXERCISE**, measured 2026-09-18.
   * Without it, "617 objects re-encode" is a number and not a claim. The zeros
   * are the STATED LIMITS of this oracle and are pinned so that they cannot
   * quietly become non-zero and be mistaken for coverage that was always there.
   */
  it("⚠⚠ the census — what the 617 exercise, and the five things they do not", () => {
    const seen = {
      flags: {} as Record<number, number>,
      withConstWidth: 0,
      withElevation: 0,
      withThickness: 0,
      withExtrusion: 0,
      withVertexIds: 0,
      withBulges: 0,
      withWidths: 0,
      bothBulgesAndWidths: 0,
      twoOrMoreLeadingFields: 0,
      nonZeroBulges: 0,
      maxPoints: 0,
      minPoints: Number.POSITIVE_INFINITY,
    };
    for (const p of F.polylines) {
      const b = new DwgBits(dataOf(p));
      decodeVerbatim(b, R2010, R2013);
      const lw = decodeLwPolyline(b, R2010);
      seen.flags[lw.flag] = (seen.flags[lw.flag] ?? 0) + 1;
      if ((lw.flag & 4) !== 0) seen.withConstWidth++;
      if ((lw.flag & 8) !== 0) seen.withElevation++;
      if ((lw.flag & 2) !== 0) seen.withThickness++;
      if ((lw.flag & 1) !== 0) seen.withExtrusion++;
      if (lw.vertexIds.length > 0) seen.withVertexIds++;
      if (lw.bulges.length > 0) seen.withBulges++;
      if (lw.widths.length > 0) seen.withWidths++;
      if (lw.bulges.length > 0 && lw.widths.length > 0) seen.bothBulgesAndWidths++;
      if ([1, 2, 4, 8].filter((bit) => (lw.flag & bit) !== 0).length > 1) {
        seen.twoOrMoreLeadingFields++;
      }
      seen.nonZeroBulges += lw.bulges.filter((v) => v !== 0).length;
      seen.maxPoints = Math.max(seen.maxPoints, lw.points.length);
      seen.minPoints = Math.min(seen.minPoints, lw.points.length);
    }
    expect(seen).toEqual({
      // ⚠ 512 is §20.4.85's closed bit and 256 is its plinegen bit. Neither
      // changes the field layout, which is why they can be this common and
      // still leave the conditional arms untouched.
      flags: { 0: 148, 4: 1, 16: 81, 32: 1, 256: 235, 512: 140, 528: 10, 768: 1 },
      withConstWidth: 1,
      // ⛔ The four zeros are the stated limits. A drawing with a thickened or
      // elevated polyline would flip one, and this is where that gets noticed.
      withElevation: 0,
      withThickness: 0,
      withExtrusion: 0,
      withVertexIds: 0,
      withBulges: 91,
      withWidths: 1,
      // ⛔⛔ Both zeros are ORDERING limits rather than field limits: with never
      // more than one leading conditional field set, and never a bulge list and
      // a width list together, **no real polyline can tell the prescribed order
      // from any other.** The hand-built cases below are the whole evidence.
      bothBulgesAndWidths: 0,
      twoOrMoreLeadingFields: 0,
      nonZeroBulges: 257,
      maxPoints: 315,
      minPoints: 2,
    });
  });

  /**
   * ⛔⛔ **A LIVE CONTROL, because a passing oracle proves nothing about its own
   * sensitivity.** §20.4.85's vertices are a CHAIN: the first is raw and every
   * one after it is a pair of `DD`s defaulting to the PREVIOUS vertex. A writer
   * defaulting to the FIRST vertex produces the same vertex count and the same
   * field order, and §2.9's codes are chosen by which BYTES agree — so it
   * produces coordinates, in the right region, in the wrong places.
   */
  /**
   * ⚠ How many of the 617 a given alternative writer moves. **Each `variant`
   * below is a deliberate defect**, written against the same decoded record, so
   * the number it returns is a measurement of what this corpus can SEE.
   */
  const movedBy = (variant: (w: DwgBitWriter, lw: DwgWriteLwPolyline) => void): number => {
    let moved = 0;
    for (const p of F.polylines) {
      const data = dataOf(p);
      const b = new DwgBits(data);
      decodeVerbatim(b, R2010, R2013);
      const start = b.position;
      const lw = decodeLwPolyline(b, R2010);
      const w = new DwgBitWriter();
      variant(w, lw);
      if (bitsOf(w.bytes(), w.position) !== bitsOf(data, b.position).slice(start)) moved++;
    }
    return moved;
  };

  /** The prescribed order, so a variant is one line away from it. */
  const asPrescribed = (
    w: DwgBitWriter,
    lw: DwgWriteLwPolyline,
    change: { chainToFirst?: boolean; bulgeCountLate?: boolean; leadingInBitOrder?: boolean } = {},
  ): void => {
    w.bs(lw.flag);
    if (change.leadingInBitOrder) {
      if ((lw.flag & 1) !== 0) w.bd3(lw.extrusion);
      if ((lw.flag & 2) !== 0) w.bd(lw.thickness);
      if ((lw.flag & 4) !== 0) w.bd(lw.constWidth);
      if ((lw.flag & 8) !== 0) w.bd(lw.elevation);
    } else {
      if ((lw.flag & 4) !== 0) w.bd(lw.constWidth);
      if ((lw.flag & 8) !== 0) w.bd(lw.elevation);
      if ((lw.flag & 2) !== 0) w.bd(lw.thickness);
      if ((lw.flag & 1) !== 0) w.bd3(lw.extrusion);
    }
    w.bl(lw.points.length);
    if ((lw.flag & 16) !== 0 && !change.bulgeCountLate) w.bl(lw.bulges.length);
    if ((lw.flag & 1024) !== 0) w.bl(lw.vertexIds.length);
    if ((lw.flag & 32) !== 0) w.bl(lw.widths.length);
    for (let k = 0; k < lw.points.length; k++) {
      if (k === 0) {
        w.rd2(lw.points[0]!);
        continue;
      }
      const against = change.chainToFirst ? lw.points[0]! : lw.points[k - 1]!;
      w.dd(lw.points[k]![0], against[0]);
      w.dd(lw.points[k]![1], against[1]);
    }
    if ((lw.flag & 16) !== 0 && change.bulgeCountLate) w.bl(lw.bulges.length);
    for (const bulge of lw.bulges) w.bd(bulge);
    for (const id of lw.vertexIds) w.bl(id);
    for (const width of lw.widths) w.bd2(width);
  };

  it("⚠ vacuity — the prescribed variant reproduces all 617, so the controls mean something", () => {
    expect(movedBy((w, lw) => asPrescribed(w, lw))).toBe(0);
  });

  /**
   * ⛔⛔ **A LIVE CONTROL, because a passing oracle proves nothing about its own
   * sensitivity.** §20.4.85's vertices are a CHAIN: the first is raw and every
   * one after it is a pair of `DD`s defaulting to the PREVIOUS vertex. A writer
   * defaulting to the FIRST vertex produces the same vertex count and the same
   * field order, and §2.9's codes are chosen by which BYTES agree — so it
   * produces coordinates, in the right region, in the wrong places.
   */
  it("⛔⛔ defaulting each vertex to the FIRST rather than the previous moves 523 of 617", () => {
    /**
     * ⚠ Not all 617, and the 94 are worth naming: 85 polylines have exactly two
     * vertices, where the previous vertex IS the first and the two writers agree
     * by construction. **A corpus of two-vertex polylines would have been blind
     * to the whole chain**, which is the shape of hazard a bare pass count hides.
     */
    expect(movedBy((w, lw) => asPrescribed(w, lw, { chainToFirst: true }))).toBe(523);
  });

  /** ⛔ The counts are a BLOCK before any values — moving one down ruins the 91 with bulges. */
  it("⛔ interleaving the bulge count with its values moves exactly the 91 with bulges", () => {
    expect(movedBy((w, lw) => asPrescribed(w, lw, { bulgeCountLate: true }))).toBe(91);
  });

  /**
   * ⛔⛔⛔ **AND THE CONTROL THAT COMES BACK ZERO — THE MOST USEFUL NUMBER IN
   * THIS FILE.** Writing the four leading conditional fields in numerical bit
   * order (1, 2, 4, 8) instead of the prescribed 4, 8, 2, 1 re-encodes **every
   * one of the 617 identically**, because no real polyline in any of the three
   * drawings sets more than one of them. **This corpus cannot tell the right
   * order from that wrong one**, and the hand-built case at the end of the file
   * is the whole of the evidence.
   */
  it("⛔⛔⛔ the leading fields in NUMERICAL bit order move NONE of the 617", () => {
    expect(
      movedBy((w, lw) => asPrescribed(w, lw, { leadingInBitOrder: true })),
      "the corpus started distinguishing the leading order — widen this claim",
    ).toBe(0);
  });
});

// ────────────────────────────────────────────────────────────────────────────
// POINT
// ────────────────────────────────────────────────────────────────────────────

describePrivate("⛔⛔⛔ every POINT in `basement.dwg`, re-encoded bit for bit", PRIVATE, () => {
  const F = simpleFixture as unknown as {
    file: string;
    twin: string;
    version: string;
    objects: string;
    entities: {
      handle: number;
      kind: string;
      groups: Record<string, string>;
      at: number;
      length: number;
    }[];
  };
  const OBJECTS = bytesOf(F.objects);
  const R2010 = dwgIsR2010Plus(F.version);
  const R2013 = dwgIsR2013Plus(F.version);
  const POINTS = F.entities.filter((e) => e.kind === "POINT");
  const dataOf = (e: { at: number; length: number }) => OBJECTS.subarray(e.at, e.at + e.length);

  it("⚠ vacuity — 252 points, and dwg.ts agrees they are type 0x1b", () => {
    expect(POINTS).toHaveLength(252);
    const types = new Set(
      POINTS.map((e) => readDwgSimpleEntity(dataOf(e), R2010, R2013)?.common.type),
    );
    expect([...types]).toEqual([DWG_TYPE_POINT]);
  });

  it("⛔⛔⛔ all 252 produce the IDENTICAL bits the reference application wrote", () => {
    const wrong = POINTS.map((e) =>
      reencode(dataOf(e), e.handle, R2010, R2013, (b, common, w) => {
        const point: DwgWritePoint = {
          point: b.bd3(),
          // ⚠ A `BT` then a `BE` then a `BD`. §20.4.31 puts the angle LAST,
          // after the extrusion — CIRCLE has no slot for it at all.
          thickness: b.bt(),
          extrusion: b.be(),
          xAxisAngle: b.bd(),
        };
        writeDwgPoint(w, common, point, R2010, R2013);
      }),
    ).filter((o) => o.complaint !== null);
    expect(wrong.slice(0, 5).map((o) => o.complaint)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  /**
   * ⚠⚠ **THE ANCHOR THAT IS NOT MINE** — group 10/20/30 out of
   * `basement_v1.dxf`, per handle.
   */
  it("⛔⛔ every point's coordinates agree with the DXF TWIN", () => {
    const wrong: string[] = [];
    for (const e of POINTS) {
      const read = readDwgSimpleEntity(dataOf(e), R2010, R2013);
      if (!read) {
        wrong.push(`${e.handle.toString(16)}: dwg.ts refused it`);
        continue;
      }
      const twin = [Number(e.groups["10"]), Number(e.groups["20"]), Number(e.groups["30"] ?? "0")];
      for (let k = 0; k < 3; k++) {
        if (Math.abs(read.entity.point[k]! - twin[k]!) > 1e-9) {
          wrong.push(`${e.handle.toString(16)}: ${read.entity.point.join()} against the twin's ${twin.join()}`);
          break;
        }
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  /**
   * ⛔⛔ **THE WEAKEST CORPUS IN THIS FILE, AND THE CENSUS IS THE REASON TO SAY
   * SO.** All 252 carry a zero thickness, a default extrusion and a zero X-axis
   * angle — so of §20.4.31's four fields, **only the coordinate triple has its
   * VALUE checked against anything**. The other three are verified by their
   * POSITION alone: each costs one or two bits, and dropping any of them fails
   * the data-stream-end check in {@link reencode} rather than the comparison.
   *
   * ⚠ And their ORDER is not checked at all. A zero `BT` and a default `BE` are
   * both the single bit `1`, so swapping them re-encodes all 252 identically.
   * See the hand-built case.
   */
  it("⛔⛔ the census — 252 points and THREE of the four fields at their defaults", () => {
    const seen = { withThickness: 0, nonDefaultExtrusion: 0, nonZeroAngle: 0, nonZeroZ: 0, withEed: 0 };
    for (const e of POINTS) {
      const b = new DwgBits(dataOf(e));
      const common = decodeVerbatim(b, R2010, R2013);
      if (common.eed.length > 0) seen.withEed++;
      const point = b.bd3();
      if (point[2] !== 0) seen.nonZeroZ++;
      if (b.bt() !== 0) seen.withThickness++;
      if (b.be().join() !== "0,0,1") seen.nonDefaultExtrusion++;
      if (b.bd() !== 0) seen.nonZeroAngle++;
    }
    expect(seen).toEqual({
      withThickness: 0,
      nonDefaultExtrusion: 0,
      nonZeroAngle: 0,
      nonZeroZ: 0,
      // ⚠ And not one of the 252 carries EED either, where 1,767 of the 2,290
      // LINEs in the same drawing do. Nothing about this corpus is broad.
      withEed: 0,
    });
  });
});

// ────────────────────────────────────────────────────────────────────────────
// INSERT
// ────────────────────────────────────────────────────────────────────────────

/** Decodes one INSERT's own fields verbatim — §20.4.9, including the scale CODE. */
function decodeInsert(b: DwgBits): DwgWriteInsert {
  const insertion = b.bd3();
  const scaleCode = b.bb();
  let scale: [number, number, number];
  switch (scaleCode) {
    case 3:
      scale = [1, 1, 1];
      break;
    case 1: {
      const y = b.dd(1);
      scale = [1, y, b.dd(1)];
      break;
    }
    case 2: {
      const x = b.rd();
      scale = [x, x, x];
      break;
    }
    default: {
      const x = b.rd();
      const y = b.dd(x);
      scale = [x, y, b.dd(x)];
      break;
    }
  }
  const rotation = b.bd();
  // ⚠ A plain `3BD`. Every other entity in either writer file compresses its
  // extrusion to a `BE`; this one does not, and all 230 say so.
  const extrusion = b.bd3();
  const hasAttributes = b.b() === 1;
  const ownedCount = hasAttributes ? b.bl() : 0;
  return { insertion, scaleCode, scale, rotation, extrusion, hasAttributes, ownedCount };
}

describePrivate("⛔⛔⛔ every INSERT in `basement.dwg`, re-encoded bit for bit", PRIVATE, () => {
  const F = blockFixture as unknown as {
    file: string;
    twin: string;
    version: string;
    insertObjects: string;
    inserts: {
      handle: number;
      blockName: string;
      insertion: [number, number, number];
      scale: [number, number, number];
      rotationDegrees: number;
      hasAttributes: boolean;
      at: number;
      length: number;
    }[];
  };
  const OBJECTS = bytesOf(F.insertObjects);
  const R2010 = dwgIsR2010Plus(F.version);
  const R2013 = dwgIsR2013Plus(F.version);
  const dataOf = (i: { at: number; length: number }) => OBJECTS.subarray(i.at, i.at + i.length);

  it("⚠ vacuity — 230 inserts from the drawing and twin the fixture names", () => {
    expect([F.file, F.twin, F.version]).toEqual(["basement.dwg", "basement_v1.dxf", "AC1032"]);
    expect(F.inserts).toHaveLength(230);
  });

  it("⛔⛔⛔ all 230 produce the IDENTICAL bits the reference application wrote", () => {
    const wrong = F.inserts
      .map((i) =>
        reencode(dataOf(i), i.handle, R2010, R2013, (b, common, w) => {
          writeDwgInsert(w, common, decodeInsert(b), R2010, R2013);
        }),
      )
      .filter((o) => o.complaint !== null);
    expect(wrong.slice(0, 5).map((o) => o.complaint)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  /**
   * ⚠⚠ **THE ANCHOR THAT IS NOT MINE** — the twin's groups 10/20/30, 41/42/43
   * and 50, per handle. ⚠ The DXF prints the rotation in DEGREES and the DWG
   * stores RADIANS, so the conversion is done here where it is visible.
   */
  it("⛔⛔ insertion, scale and rotation agree with the DXF TWIN on all 230", () => {
    const wrong: string[] = [];
    for (const i of F.inserts) {
      const read = readDwgInsert(dataOf(i), R2010, R2013);
      if (!read) {
        wrong.push(`${i.handle.toString(16)}: dwg.ts refused it`);
        continue;
      }
      const near = (a: number, c: number, tolerance: number) => Math.abs(a - c) <= tolerance;
      if (!read.insert.insertion.every((v, k) => near(v, i.insertion[k]!, 1e-9))) {
        wrong.push(`${i.handle.toString(16)}: insertion ${read.insert.insertion.join()} against ${i.insertion.join()}`);
        continue;
      }
      if (!read.insert.scale.every((v, k) => near(v, i.scale[k]!, 1e-9))) {
        wrong.push(`${i.handle.toString(16)}: scale ${read.insert.scale.join()} against ${i.scale.join()}`);
        continue;
      }
      const degrees = (read.insert.rotation * 180) / Math.PI;
      // ⚠ 1e-6 degrees. The twin prints the angle to a fixed number of decimal
      // places and the DWG holds a binary radian, so the round trip through
      // degrees is where the slack is — not in either reader.
      if (!near(degrees, i.rotationDegrees, 1e-6)) {
        wrong.push(`${i.handle.toString(16)}: ${degrees} degrees against the twin's ${i.rotationDegrees}`);
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  /**
   * ⛔⛔ **THE CENSUS THAT SAYS A DERIVED SCALE CODE WOULD PASS.** Three of the
   * four codes appear, which reads as coverage — and it is not. Every (1,1,1)
   * in the corpus is written under code `11`, every uniform non-unit scale under
   * `10`, and every mixed scale under `00`. **That is exactly what a writer
   * deriving the code from the scale would produce**, so all 230 re-encode
   * identically under a derivation, and the hand-built cases are the whole
   * evidence that the code is carried.
   */
  it("⛔⛔ the census — three scale codes, and none of them distinguishable from a guess", () => {
    const seen = {
      codes: {} as Record<number, number>,
      unitScaleNotUnderCode3: 0,
      uniformNotUnderCode2: 0,
      nonDefaultExtrusion: 0,
      withAttributes: 0,
      nonZeroRotation: 0,
      ownedCounts: {} as Record<number, number>,
    };
    for (const i of F.inserts) {
      const b = new DwgBits(dataOf(i));
      decodeVerbatim(b, R2010, R2013);
      const ins = decodeInsert(b);
      seen.codes[ins.scaleCode] = (seen.codes[ins.scaleCode] ?? 0) + 1;
      const [x, y, z] = ins.scale;
      if (x === 1 && y === 1 && z === 1 && ins.scaleCode !== 3) seen.unitScaleNotUnderCode3++;
      if (x === y && y === z && !(x === 1 && y === 1 && z === 1) && ins.scaleCode !== 2) {
        seen.uniformNotUnderCode2++;
      }
      if (ins.extrusion.join() !== "0,0,1") seen.nonDefaultExtrusion++;
      if (ins.hasAttributes) {
        seen.withAttributes++;
        seen.ownedCounts[ins.ownedCount] = (seen.ownedCounts[ins.ownedCount] ?? 0) + 1;
      }
      if (ins.rotation !== 0) seen.nonZeroRotation++;
    }
    expect(seen).toEqual({
      // ⛔ Code 1 is absent from all three drawings — 0 of 557 — so its `DD`s
      // defaulting to 1.0 rather than to X rest on a hand-built case.
      codes: { 0: 7, 2: 172, 3: 51 },
      // ⛔⛔ The two zeros ARE the blindness: no real INSERT spells a scale any
      // way but the shortest, so nothing here can tell a carried code from a
      // derived one.
      unitScaleNotUnderCode3: 0,
      uniformNotUnderCode2: 0,
      // ⛔ And every extrusion is (0, 0, 1), so what the 230 prove about the
      // `3BD` is its LENGTH — six bits where a `BE` writes one.
      nonDefaultExtrusion: 0,
      withAttributes: 7,
      nonZeroRotation: 143,
      ownedCounts: { 2: 2, 3: 1, 23: 3, 43: 1 },
    });
  });

  /**
   * ⛔⛔ **A LIVE CONTROL.** Writing the extrusion as a `BE` is the single most
   * plausible mistake here, because LINE, ARC, CIRCLE and POINT all take one and
   * this is the entity that does not. Every real extrusion is (0, 0, 1), so the
   * `BE` shortens each object by 65 bits.
   */
  it("⛔⛔ a `BE` extrusion instead of the `3BD` moves all 230", () => {
    let identical = 0;
    for (const i of F.inserts) {
      const data = dataOf(i);
      const b = new DwgBits(data);
      const common = decodeVerbatim(b, R2010, R2013);
      const ins = decodeInsert(b);
      const end = b.position;
      const w = new DwgBitWriter();
      writeDwgCommon(w, common, R2010, R2013);
      w.bd3(ins.insertion);
      w.bb(ins.scaleCode);
      if (ins.scaleCode === 2) w.rd(ins.scale[0]);
      else if (ins.scaleCode === 0) {
        w.rd(ins.scale[0]);
        w.dd(ins.scale[1], ins.scale[0]);
        w.dd(ins.scale[2], ins.scale[0]);
      }
      w.bd(ins.rotation);
      w.be(ins.extrusion); // ⚠ the mutation
      w.b(ins.hasAttributes ? 1 : 0);
      if (ins.hasAttributes) w.bl(ins.ownedCount);
      if (bitsOf(w.bytes(), w.position) === bitsOf(data, end)) identical++;
    }
    expect(identical, "a compressed extrusion stopped mattering — read the comment").toBe(0);
  });
});

// ────────────────────────────────────────────────────────────────────────────
// TEXT — through 353 real ATTRIB and ATTDEF bodies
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

describePrivate("⛔⛔⛔ §20.4.3's TEXT body, through 353 real ATTRIBs and ATTDEFs (AC1024)", PRIVATE, () => {
  /**
   * ⛔⛔ **THERE IS NO TEXT ENTITY TO TEST AGAINST.** Measured by walking all
   * three drawings' object maps: **38,004 objects and zero of type 0x01.** These
   * 353 are §20.4.4's ATTRIB and §20.4.5's ATTDEF, which embed §20.4.3's body
   * verbatim — `dwg.ts` reads all three through one `readDwgTextBody`, and so
   * this is a real-file oracle for `writeDwgTextBody` and for nothing else.
   *
   * ⚠⚠ **And the corpus is AC1024**, so it is also the only place in this file
   * where the R2013 DS-bit gate is exercised in its ABSENT position. The other
   * three corpora are all AC1032.
   */
  const F = r2010Fixture as unknown as {
    file: string;
    version: string;
    attributeObjects: string;
    attributes: { handle: number; at: number; length: number; type: number }[];
  };
  const OBJECTS = bytesOf(F.attributeObjects);
  const R2010 = dwgIsR2010Plus(F.version);
  const R2013 = dwgIsR2013Plus(F.version);
  const dataOf = (a: { at: number; length: number }) => OBJECTS.subarray(a.at, a.at + a.length);

  /**
   * ⚠⚠ Where an attribute's DATA stream really ends: at the START of its string
   * stream, not at §20.1's end-of-pre-handles bit. Every one of these carries a
   * value and a tag, so the two are hundreds of bits apart — using the wrong one
   * was the first thing that went wrong here.
   */
  const dataEndOf = (data: Uint8Array): number | null => {
    const strings = readDwgStringStream(data, R2010);
    return strings ? strings.position : dwgDataStreamEnd(data, R2010);
  };

  it("⚠ vacuity — an AC1024 file, 272 ATTRIBs and 81 ATTDEFs", () => {
    expect([F.file, F.version]).toEqual([realName("6200-004 GUEST ROOM.dwg"), "AC1024"]);
    expect([R2010, R2013], "AC1024 is R2010 and is NOT R2013").toEqual([true, false]);
    expect(F.attributes).toHaveLength(353);
    const kinds = { 2: 0, 3: 0 } as Record<number, number>;
    for (const a of F.attributes) kinds[a.type] = (kinds[a.type] ?? 0) + 1;
    expect(kinds).toEqual({ 2: 272, 3: 81 });
    // ⚠ And dwg.ts reads them as attributes, which is what makes their bodies
    // §20.4.3's body rather than something that merely decodes.
    const first = F.attributes[0]!;
    expect(readDwgAttribute(dataOf(first), R2010, R2013, false)?.attribute.tag).toBeTypeOf("string");
  });

  /**
   * ⚠⚠ **The whole span is compared, not the body alone**, and the ATTRIB tail
   * after the body is copied bit for bit out of the object it came from. That
   * costs nothing and buys the thing a body-only comparison cannot have: if the
   * body finished in the wrong PLACE, the copied tail lands at the wrong offset
   * and the comparison fails. **The body's extent is the claim; its content is
   * the measurement.**
   */
  it("⛔⛔⛔ all 353 bodies produce the IDENTICAL bits the reference application wrote", () => {
    const wrong = F.attributes
      .map((a) => {
        const data = dataOf(a);
        return reencode(
          data,
          a.handle,
          R2010,
          R2013,
          (b, common, w) => {
            const text = decodeTextBody(b);
            const tailStart = b.position;
            // §20.4.4's tail, so the decode reaches the string stream.
            b.rc(); // version
            b.bs(); // field length, which §20.4.4 calls unused
            b.rc(); // flags
            b.b(); // lock position (R2007+)
            if (a.type === 3) b.rc(); // §20.4.5's second version byte

            writeDwgCommon(w, common, R2010, R2013);
            writeDwgTextBody(w, text);
            const tail = new DwgBits(data);
            tail.position = tailStart;
            w.rc(tail.rc());
            w.bs(tail.bs());
            w.rc(tail.rc());
            w.b(tail.b());
            if (a.type === 3) w.rc(tail.rc());
          },
          dataEndOf,
        );
      })
      .filter((o) => o.complaint !== null);
    expect(wrong.slice(0, 5).map((o) => o.complaint)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  /**
   * ⚠⚠ **THE CENSUS OF `DataFlags`, and it is the field that decides the
   * layout.** Six distinct bytes across the 353, and between them they leave
   * **four of the eight optional fields never present at all**.
   */
  it("⚠⚠ the census — six flag bytes, and four optional fields never stored", () => {
    const seen = {
      flags: {} as Record<number, number>,
      present: { elevation: 0, alignment: 0, oblique: 0, rotation: 0, widthFactor: 0, generation: 0, hAlign: 0, vAlign: 0 },
      alignmentDiffersFromInsertion: 0,
      nonZeroThickness: 0,
      nonDefaultExtrusion: 0,
    };
    for (const a of F.attributes) {
      const b = new DwgBits(dataOf(a));
      decodeVerbatim(b, R2010, R2013);
      const text = decodeTextBody(b);
      seen.flags[text.dataFlags] = (seen.flags[text.dataFlags] ?? 0) + 1;
      const f = text.dataFlags;
      if ((f & 0x01) === 0) seen.present.elevation++;
      if ((f & 0x02) === 0) {
        seen.present.alignment++;
        if (text.alignment[0] !== text.insertion[0] || text.alignment[1] !== text.insertion[1]) {
          seen.alignmentDiffersFromInsertion++;
        }
      }
      if ((f & 0x04) === 0) seen.present.oblique++;
      if ((f & 0x08) === 0) seen.present.rotation++;
      if ((f & 0x10) === 0) seen.present.widthFactor++;
      if ((f & 0x20) === 0) seen.present.generation++;
      if ((f & 0x40) === 0) seen.present.hAlign++;
      if ((f & 0x80) === 0) seen.present.vAlign++;
      if (text.thickness !== 0) seen.nonZeroThickness++;
      if (text.extrusion.join() !== "0,0,1") seen.nonDefaultExtrusion++;
    }
    expect(seen).toEqual({
      // ⚠ 247 appears ONCE in 353 and is the only byte with bit 1 set alongside
      // bit 3 clear. One object is the whole evidence that a rotation can be
      // stored while an alignment point is not.
      flags: { 53: 86, 61: 49, 117: 174, 125: 17, 247: 1, 255: 26 },
      present: {
        // ⛔ Four zeros. §20.4.3's elevation, oblique angle, width factor and
        // generation are written by this file and checked by nothing the
        // reference application produced — see the hand-built cases.
        elevation: 0,
        oblique: 0,
        widthFactor: 0,
        generation: 0,
        alignment: 326,
        rotation: 261,
        hAlign: 135,
        vAlign: 326,
      },
      // ⚠ All 326 stored alignment points genuinely differ from their insertion
      // point, so §2.9's non-default `DD` arms are exercised and the default
      // arm — an alignment equal to the insertion, written the LONG way — is
      // not. That is the pair the hand-built case separates.
      alignmentDiffersFromInsertion: 326,
      nonZeroThickness: 0,
      nonDefaultExtrusion: 0,
    });
  });

  /**
   * ⛔⛔ **A LIVE CONTROL ON THE INVERSION.** Every SET bit of `DataFlags`
   * REMOVES a field. A writer that read the byte the natural way round stores
   * the fields the reference application omits and omits the ones it stores,
   * and 255 — every bit
   * set — is 26 of these 353, so a corpus of only those would see nothing.
   */
  it("⛔⛔ reading `DataFlags` the natural way round moves all 353", () => {
    let identical = 0;
    for (const a of F.attributes) {
      const data = dataOf(a);
      const b = new DwgBits(data);
      decodeVerbatim(b, R2010, R2013);
      const start = b.position;
      const text = decodeTextBody(b);
      const end = b.position;
      const w = new DwgBitWriter();
      const f = text.dataFlags;
      w.rc(f);
      if ((f & 0x01) !== 0) w.rd(text.elevation); // ⚠ the inversion
      w.rd2(text.insertion);
      if ((f & 0x02) !== 0) {
        w.dd(text.alignment[0], text.insertion[0]);
        w.dd(text.alignment[1], text.insertion[1]);
      }
      w.be(text.extrusion);
      w.bt(text.thickness);
      if ((f & 0x04) !== 0) w.rd(text.oblique);
      if ((f & 0x08) !== 0) w.rd(text.rotation);
      w.rd(text.height);
      if ((f & 0x10) !== 0) w.rd(text.widthFactor);
      if ((f & 0x20) !== 0) w.bs(text.generation);
      if ((f & 0x40) !== 0) w.bs(text.hAlign);
      if ((f & 0x80) !== 0) w.bs(text.vAlign);
      if (bitsOf(w.bytes(), w.position) === bitsOf(data, end).slice(start)) identical++;
    }
    expect(identical, "the flag inversion stopped mattering — read the comment").toBe(0);
  });
});

// ────────────────────────────────────────────────────────────────────────────
// The branches no real object reaches
// ────────────────────────────────────────────────────────────────────────────

/** A common entity minimal enough that a hand-computed length is readable. */
const MINIMAL = (type: number): DwgWriteCommon => ({
  preamble: { sizeBytes: 48, handleStreamBits: 64 },
  type,
  handle: 0x2f,
  eed: [],
  graphics: null,
  entmode: 0,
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
  lineweight: 30,
});

/** ⚠ The common entity data is 90 bits under {@link MINIMAL}. Its own file says so. */
const COMMON_BITS = 90;

/**
 * A whole INSERT object, assembled the way a real writer would.
 *
 * ⛔⛔ **`readDwgInsert` NEEDS A REAL HANDLE STREAM AND REFUSES WITHOUT ONE.**
 * The block header it places is in the handle stream, so a hand-built INSERT
 * whose preamble does not describe its own bytes returns `null` from the reader
 * — which is what happened here first, and is a fact about the entity rather
 * than about this test: **an INSERT is a transform with no referent until its
 * handles are written.**
 *
 * ⚠ Under {@link MINIMAL} the common handles are exactly two — entmode 0 puts
 * an owner handle there and every entity has a layer — and then the INSERT's
 * own block header.
 */
function wholeInsert(insert: DwgWriteInsert): Uint8Array {
  const body = new DwgBitWriter();
  writeDwgInsert(body, MINIMAL(DWG_TYPE_INSERT), insert, true, true);
  const handles = new DwgBitWriter();
  handles.handle(4, 0x10); // owner
  handles.handle(5, 0x11); // LAYER
  handles.handle(5, 0x12); // the BLOCK HEADER this places
  return writeDwgObject({
    type: DWG_TYPE_INSERT,
    data: dwgBitRun(bodyOnly(body)),
    strings: [],
    handles: dwgBitRun(handles),
  });
}

/**
 * ⚠⚠ **THE CASES 1,452 REAL OBJECTS CANNOT SEE**, each labelled with the count
 * that makes it the only evidence for what it claims. **A hand-built case is
 * Draft marking its own homework against the specification**, which is weaker
 * than a file the reference application wrote.
 */
/**
 * ⚠⚠ **THE SAME RE-ENCODING ON THE PUBLIC FILES — added 2026-10-10**, when the extracts
 * the corpus suites above read moved to the private root. The library model and the
 * reference application's re-saves (`testing/publicDwg.ts`) hold 793 LWPOLYLINEs, 226
 * INSERTs and 10 POINTs that the reference application wrote; the decoders and
 * `reencode` are the corpus suites' own.
 *
 * ⚠ What it lacks: the DXF TWIN anchors above (vertex lists, insertion, scale and
 * rotation read out of the reference application's DXF export of the same drawing) —
 * no public file has a
 * twin — and every one is AC1032.
 */
describe("⛔⛔⛔ every LWPOLYLINE, INSERT and POINT the reference application wrote in the public files, re-encoded bit for bit", () => {
  const CASES: { name: string; type: number; count: number; body: (b: DwgBits, c: DwgWriteCommon, w: DwgBitWriter) => void }[] = [
    {
      name: "LWPOLYLINE",
      type: DWG_TYPE_LWPOLYLINE,
      count: 793,
      body: (b, c, w) => writeDwgLwPolyline(w, c, decodeLwPolyline(b, true), true, true),
    },
    { name: "INSERT", type: DWG_TYPE_INSERT, count: 226, body: (b, c, w) => writeDwgInsert(w, c, decodeInsert(b), true, true) },
    {
      name: "POINT",
      type: DWG_TYPE_POINT,
      count: 10,
      body: (b, c, w) => {
        const point: DwgWritePoint = { point: b.bd3(), thickness: b.bt(), extrusion: b.be(), xAxisAngle: b.bd() };
        writeDwgPoint(w, c, point, true, true);
      },
    },
  ];
  for (const k of CASES) {
    it(`⛔⛔⛔ all ${k.count} ${k.name}s produce the IDENTICAL bits the reference application wrote`, () => {
      const all = publicObjectsOfType(k.type);
      expect(all).toHaveLength(k.count);
      const wrong = all.map((o) => reencode(o.data, o.handle, true, true, k.body)).filter((o) => o.complaint !== null);
      expect(wrong.slice(0, 5).map((o) => o.complaint)).toEqual([]);
      expect(wrong).toHaveLength(0);
    });
  }
});

describe("⚠⚠ the branches no real entity in three drawings reaches", () => {
  it("⚠ vacuity — the common entity data really is 90 bits here", () => {
    expect(written((w) => writeDwgCommon(w, MINIMAL(DWG_TYPE_POINT), true, true))).toHaveLength(
      COMMON_BITS,
    );
  });

  /**
   * ⛔⛔⛔ **THE STORED ORDER OF THE FOUR LEADING FIELDS IS 4, 8, 2, 1 — AND NO
   * REAL POLYLINE CAN SAY SO.** 0 of 2,662 set more than one of them, and with
   * one set the order is unobservable. This is the entire evidence.
   *
   * ⚠ Asserted by SLICING the written bits at known offsets rather than by
   * reading the values back: a reader following the same wrong order would
   * return the same four numbers.
   */
  it("⛔⛔⛔ constant width, elevation, thickness, extrusion — in THAT order", () => {
    const all: DwgWriteLwPolyline = {
      flag: 4 | 8 | 2 | 1,
      constWidth: 7.5,
      elevation: 11.25,
      thickness: 0.5,
      // ⚠ Not a unit normal, deliberately: every component has to be a value no
      // §2.5 short code can swallow, or the offsets below stop being arithmetic.
      extrusion: [0.25, -0.75, 0.125],
      points: [[1, 2]],
      bulges: [],
      vertexIds: [],
      widths: [],
    };
    const bits = written((w) =>
      writeDwgLwPolyline(w, MINIMAL(DWG_TYPE_LWPOLYLINE), all, true, true),
    );
    // §2.2: a flag of 15 is a byte, so `01` and eight bits.
    let at = COMMON_BITS + 10;
    const doubleAt = (start: number): number => {
      const b = new DwgBits(bytesOfBits(bits));
      b.position = start;
      return b.bd();
    };
    /**
     * ⚠ Each `BD` here is `00` plus a raw double: 66 bits. None of the five
     * values is 0 or 1, which is what keeps every field the same width and makes
     * these offsets arithmetic rather than a second copy of the layout.
     */
    expect(doubleAt(at), "the constant width is not first").toBe(7.5);
    at += 66;
    expect(doubleAt(at), "the elevation is not second").toBe(11.25);
    at += 66;
    expect(doubleAt(at), "the thickness is not third").toBe(0.5);
    at += 66;
    expect(doubleAt(at), "the extrusion is not fourth").toBe(0.25);
    // And dwg.ts agrees, which it would also do for a consistently wrong pair.
    const back = readDwgLwPolyline(bytesOfBits(bits), true, true)!;
    expect([back.polyline.constWidth, back.polyline.elevation, back.polyline.thickness]).toEqual([
      7.5, 11.25, 0.5,
    ]);
    expect(back.polyline.extrusion).toEqual([0.25, -0.75, 0.125]);
  });

  /**
   * ⛔⛔ **BULGES AND WIDTHS TOGETHER — 0 of 2,662 real polylines have both**, so
   * nothing in any drawing says the two counts are adjacent or which comes
   * first. Read back through `dwg.ts`, which is a weaker oracle than a real file
   * and the only one available.
   */
  it("⛔⛔ a polyline with bulges AND widths keeps both, and in the right order", () => {
    const both: DwgWriteLwPolyline = {
      flag: 16 | 32,
      constWidth: 0,
      elevation: 0,
      thickness: 0,
      extrusion: [0, 0, 1],
      points: [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
      bulges: [0.25, -0.75, 0],
      vertexIds: [],
      widths: [
        [1, 2],
        [2, 3],
        [3, 4],
      ],
    };
    const bytes = bytesOfBits(written((w) => writeDwgLwPolyline(w, MINIMAL(DWG_TYPE_LWPOLYLINE), both, true, true)));
    const back = readDwgLwPolyline(bytes, true, true)!;
    expect(back.polyline.bulges).toEqual([0.25, -0.75, 0]);
    expect(back.polyline.widths).toEqual([
      [1, 2],
      [2, 3],
      [3, 4],
    ]);
    // ⛔ The consequence of getting the order wrong, not the cause: the vertices
    // are read out of whichever list came first.
    expect(back.polyline.points).toEqual([
      [0, 0],
      [10, 0],
      [10, 10],
    ]);
  });

  /**
   * ⛔⛔⛔ **`readDwgLwPolyline` READS VERTEX IDS AND THROWS THEM AWAY**, and 0 of
   * 2,662 real polylines carry any — so this is the only place in Draft that
   * says what they cost or where they sit.
   *
   * ⚠ The reader cannot be the oracle for their VALUES, because it keeps none.
   * What it can say is that everything AFTER them is still in the right place,
   * which is the failure a dropped list actually causes.
   */
  it("⛔⛔⛔ vertex ids are written between the bulges and the widths", () => {
    const withIds: DwgWriteLwPolyline = {
      flag: 16 | 32 | 1024,
      constWidth: 0,
      elevation: 0,
      thickness: 0,
      extrusion: [0, 0, 1],
      points: [
        [0, 0],
        [4, 4],
      ],
      bulges: [0.5, 0.5],
      vertexIds: [7, 8],
      widths: [[1, 2]],
    };
    const bits = written((w) => writeDwgLwPolyline(w, MINIMAL(DWG_TYPE_LWPOLYLINE), withIds, true, true));
    const back = readDwgLwPolyline(bytesOfBits(bits), true, true)!;
    expect(back.polyline.bulges).toEqual([0.5, 0.5]);
    expect(back.polyline.widths, "the vertex ids displaced the widths").toEqual([[1, 2]]);
    expect(back.polyline.points).toEqual([
      [0, 0],
      [4, 4],
    ]);

    /**
     * ⚠ And they cost something measurable. Against the same polyline without
     * bit 1024: `BL 2`, `BL 7` and `BL 8` are each `01` plus a byte — thirty
     * bits — and the flag word itself grows, because 1,072 is neither 0 nor 256
     * nor a byte and takes §2.2's raw-short form where 48 takes the byte form.
     */
    const without = written((w) =>
      writeDwgLwPolyline(
        w,
        MINIMAL(DWG_TYPE_LWPOLYLINE),
        { ...withIds, flag: 16 | 32, vertexIds: [] },
        true,
        true,
      ),
    );
    expect(bits.length - without.length).toBe(30 + 8);

    // ⛔⛔ And the version gate: R2010-minus stores no vertex ids at all, so the
    // same record must be REFUSED there rather than silently shortened.
    expect(() =>
      writeDwgLwPolyline(new DwgBitWriter(), MINIMAL(DWG_TYPE_LWPOLYLINE), withIds, false, false),
    ).toThrow(/vertex ids/);
  });

  /**
   * ⛔⛔ **A FLAG BIT SET WITH AN EMPTY LIST IS LEGAL AND IS NOT THE SAME OBJECT
   * as the bit clear.** `readDwgLwPolyline` returns an empty `bulges` for both,
   * which is why the flag is carried rather than derived from the array.
   */
  it("⛔⛔ bit 16 set with no bulges writes a `BL 0` — two bits the clear bit does not", () => {
    const base: DwgWriteLwPolyline = {
      flag: 0,
      constWidth: 0,
      elevation: 0,
      thickness: 0,
      extrusion: [0, 0, 1],
      points: [
        [0, 0],
        [1, 1],
      ],
      bulges: [],
      vertexIds: [],
      widths: [],
    };
    const clear = written((w) => writeDwgLwPolyline(w, MINIMAL(DWG_TYPE_LWPOLYLINE), base, true, true));
    const set = written((w) =>
      writeDwgLwPolyline(w, MINIMAL(DWG_TYPE_LWPOLYLINE), { ...base, flag: 16 }, true, true),
    );
    // §2.3: `BL 0` is the two bits `10`, and §2.2 spends eight more on a flag of
    // 16 than on a flag of 0 — 0 has its own two-bit code.
    expect(set.length - clear.length).toBe(2 + 8);
    expect(readDwgLwPolyline(bytesOfBits(set), true, true)!.polyline.bulges).toEqual([]);
    expect(readDwgLwPolyline(bytesOfBits(clear), true, true)!.polyline.bulges).toEqual([]);
  });

  /**
   * ⛔⛔ **INSERT'S SCALE CODE `01` — 0 of 557 real inserts use it.**
   *
   * ⚠⚠ **AND AN EQUIVALENT MUTANT LIVES HERE, WHICH IS WORTH MORE THAN A KILL.**
   * §20.4.9 says this arm's `DD`s default to **1.0**, where the code-`00` arm's
   * default to **X** — so the obvious defect is to copy the other arm. A mutant
   * doing exactly that (`w.dd(y, 1)` → `w.dd(y, x)`) **survives every test in
   * this file, and cannot be killed by any test that could be written**: code
   * `01` does not store X, so `writeDwgInsert` refuses any record under it whose
   * X is not 1 — and with X pinned at 1 the two defaults are the same number.
   *
   * ▶ **The refusal is what makes the two indistinguishable.** That is not a
   * hole in the oracle; it is the guard doing its job, and it is recorded here
   * so the next reader does not spend an afternoon writing the case that would
   * separate them. The test below therefore asserts the REFUSAL as well.
   */
  it("⛔⛔ scale code 01 stores no X, so it refuses any scale whose X is not 1", () => {
    const insert: DwgWriteInsert = {
      insertion: [1, 2, 3],
      scaleCode: 1,
      scale: [1, 2.5, 1],
      rotation: 0,
      extrusion: [0, 0, 1],
      hasAttributes: false,
      ownedCount: 0,
    };
    const read = readDwgInsert(wholeInsert(insert), true, true)!;
    expect(read.insert.scale).toEqual([1, 2.5, 1]);
    expect(read.insert.blockHeader, "the handle stream moved").toBe(0x12);

    /**
     * ⚠⚠ **The Z is 1.0 and is the DEFAULT, so it costs the two bits of §2.9's
     * code `00`.** Under the code-`00` arm it would default to X, which is also
     * 1 here — so the two arms agree on this record and disagree on the next.
     */
    const differentX: DwgWriteInsert = { ...insert, scaleCode: 0, scale: [4, 2.5, 1] };
    expect(readDwgInsert(wholeInsert(differentX), true, true)!.insert.scale).toEqual([4, 2.5, 1]);

    /**
     * ⛔⛔ **And this is the assertion that makes the equivalence above safe.**
     * If code `01` ever accepted an X other than 1, the choice of default would
     * stop being cosmetic and would start putting a Y scale in the wrong place.
     */
    expect(() =>
      writeDwgInsert(
        new DwgBitWriter(),
        MINIMAL(DWG_TYPE_INSERT),
        { ...insert, scale: [4, 2.5, 1] },
        true,
        true,
      ),
    ).toThrow(/fixes X at 1/);
  });

  /**
   * ⛔⛔⛔ **(1, 1, 1) HAS FOUR SPELLINGS AND THE CORPUS ONLY EVER WRITES THE
   * SHORTEST.** A writer deriving the code from the scale re-encodes all 230
   * real inserts identically — measured — so this is the entire evidence that
   * the code is carried. The four lengths below are the point: a derived code
   * would make all four the same object.
   */
  it("⛔⛔⛔ the same (1,1,1) scale under all four codes, at four different lengths", () => {
    const unit = (scaleCode: number): DwgWriteInsert => ({
      insertion: [0, 0, 0],
      scaleCode,
      scale: [1, 1, 1],
      rotation: 0,
      extrusion: [0, 0, 1],
      hasAttributes: false,
      ownedCount: 0,
    });
    const lengthOf = (scaleCode: number) =>
      written((w) => writeDwgInsert(w, MINIMAL(DWG_TYPE_INSERT), unit(scaleCode), true, true)).length;
    const three = lengthOf(3);
    // `11` stores nothing; `01` adds two `DD` default codes; `10` adds a raw
    // double; `00` adds a raw double and two `DD` default codes.
    expect(lengthOf(1) - three).toBe(4);
    expect(lengthOf(2) - three).toBe(64);
    expect(lengthOf(0) - three).toBe(68);
    // ⚠ And all four read back as the same scale, which is exactly why a
    // comparison of VALUES cannot see the difference.
    for (const code of [0, 1, 2, 3]) {
      const read = readDwgInsert(wholeInsert(unit(code)), true, true)!;
      expect(read.insert.scale, `code ${code}`).toEqual([1, 1, 1]);
      // ⛔ And the handle stream still lands where the preamble says, which is
      // the consequence a wrong scale length actually has.
      expect(read.insert.blockHeader, `code ${code} displaced the handles`).toBe(0x12);
    }
  });

  /**
   * ⛔⛔ **POINT'S THICKNESS AND EXTRUSION ARE BOTH ONE BIT WHEN THEY ARE AT
   * THEIR DEFAULTS, so all 252 real points re-encode identically under a writer
   * that swaps them.** Giving each a non-default value is the only way to say
   * which is which.
   */
  it("⛔⛔ a POINT with a thickness, an extrusion and an angle — 0 of 372 real ones have any", () => {
    const point: DwgWritePoint = {
      point: [1.5, -2.25, 3.125],
      thickness: 2.5,
      extrusion: [0, 1, 0],
      xAxisAngle: 0.75,
    };
    const bytes = bytesOfBits(written((w) => writeDwgPoint(w, MINIMAL(DWG_TYPE_POINT), point, true, true)));
    const back = readDwgSimpleEntity(bytes, true, true)!;
    expect(back.entity.point).toEqual([1.5, -2.25, 3.125]);
    expect(back.entity.thickness, "the thickness and the extrusion were swapped").toBe(2.5);
    expect(back.entity.extrusion).toEqual([0, 1, 0]);
    // ⚠ §20.4.31's group 50 lands in `DwgSimpleEntity.start`, which is what the
    // reader calls it — not a rotation, and not the same field as an ARC's.
    expect(back.entity.start).toBe(0.75);
  });

  /**
   * ⛔⛔ **THE FOUR `DataFlags` FIELDS NO REAL ATTRIBUTE STORES.** Elevation,
   * oblique angle, width factor and generation are present in 0 of 795, so this
   * is the whole evidence that they are written, in that order, at all.
   *
   * ⚠ The width factor's default is **1**, which is the one default here that is
   * not zero — a record spread from zeros would ask for a zero-width text and is
   * refused rather than silently widened.
   */
  it("⛔⛔ the four optional fields no attribute in three drawings carries", () => {
    const text: DwgWriteText = {
      dataFlags: 0, // ⚠ every bit CLEAR, so every optional field is stored
      elevation: 12.5,
      insertion: [3, 4],
      alignment: [5, 6],
      extrusion: [0, 0, 1],
      thickness: 0,
      oblique: 0.125,
      rotation: 1.25,
      height: 2.5,
      widthFactor: 0.8,
      generation: 2,
      hAlign: 1,
      vAlign: 3,
    };
    const bits = written((w) => writeDwgText(w, MINIMAL(DWG_TYPE_TEXT), text, true, true));
    /**
     * ⚠ The arithmetic, rather than a slice: a slice index is a second copy of
     * the layout and goes stale where a length does not. Against `dataFlags`
     * 255 — every field removed — the difference is the elevation (64), the two
     * alignment `DD`s (66 each, since neither equals its insertion), the oblique
     * (64), the rotation (64), the width factor (64), and three `BS`s of 2, 1
     * and 3 (10 bits each).
     */
    const none = written((w) =>
      writeDwgText(
        w,
        MINIMAL(DWG_TYPE_TEXT),
        {
          ...text,
          dataFlags: 0xff,
          elevation: 0,
          alignment: [3, 4],
          oblique: 0,
          rotation: 0,
          widthFactor: 1,
          generation: 0,
          hAlign: 0,
          vAlign: 0,
        },
        true,
        true,
      ),
    );
    expect(bits.length - none.length).toBe(64 + 66 + 66 + 64 + 64 + 64 + 10 + 10 + 10);

    // ⚠ Read back through the ATTRIB reader, the only consumer of this body in
    // `dwg.ts` — so the type on the record is an ATTRIB's, not a TEXT's.
    const asAttribute = new DwgBitWriter();
    writeDwgCommon(asAttribute, MINIMAL(0x02), true, true);
    writeDwgTextBody(asAttribute, text);
    asAttribute.rc(0); // §20.4.4's version byte
    asAttribute.bs(0); // field length, unused
    asAttribute.rc(0); // flags
    asAttribute.b(0); // lock position
    const whole = writeDwgObject({
      type: 0x02,
      data: dwgBitRun(bodyOnly(asAttribute)),
      strings: ["VALUE", "TAG"],
      handles: dwgBitRun(new DwgBitWriter()),
    });
    const back = readDwgAttribute(whole, true, true, false)!;
    expect([back.attribute.elevation, back.attribute.oblique]).toEqual([12.5, 0.125]);
    expect([back.attribute.widthFactor, back.attribute.generation]).toEqual([0.8, 2]);
    expect([back.attribute.hAlign, back.attribute.vAlign]).toEqual([1, 3]);
    expect(back.attribute.alignment).toEqual([5, 6]);
    expect([back.attribute.value, back.attribute.tag]).toEqual(["VALUE", "TAG"]);
  });

  /**
   * ⛔⛔⛔ **§20.4.3 WRITES THE EXTRUSION AND THEN THE THICKNESS — THE OPPOSITE
   * OF LINE — AND 0 of 795 REAL ATTRIBUTES CAN SAY SO.** Every one of them has a
   * default extrusion and a zero thickness, so both fields are the single bit
   * `1` and swapping them re-encodes all 353 identically.
   *
   * ⚠⚠ **Found by a surviving mutant, not by reading.** The swap lived through
   * every other case in this file, including the one above that stores all eight
   * optional fields — because that one leaves these two at their defaults too.
   * *A record that exercises eight fields is not a record that exercises ten.*
   */
  it("⛔⛔⛔ the extrusion comes BEFORE the thickness — 0 of 795 attributes say so", () => {
    const text: DwgWriteText = {
      dataFlags: 0xff,
      elevation: 0,
      insertion: [1, 2],
      alignment: [1, 2],
      // ⚠ Both off their defaults, which is the whole point: a `BE` of (0,1,0)
      // is 7 bits and a `BT` of 3.5 is 67, where the defaults are one bit each
      // — so their order is finally observable.
      extrusion: [0, 1, 0],
      thickness: 3.5,
      oblique: 0,
      rotation: 0,
      height: 2.5,
      widthFactor: 1,
      generation: 0,
      hAlign: 0,
      vAlign: 0,
    };
    const body = new DwgBitWriter();
    writeDwgCommon(body, MINIMAL(0x02), true, true);
    writeDwgTextBody(body, text);
    body.rc(0); // §20.4.4's version byte
    body.bs(0); // field length, unused
    body.rc(0); // flags
    body.b(0); // lock position
    const whole = writeDwgObject({
      type: 0x02,
      data: dwgBitRun(bodyOnly(body)),
      strings: ["", ""],
      handles: dwgBitRun(new DwgBitWriter()),
    });
    const back = readDwgAttribute(whole, true, true, false)!;
    expect(back.attribute.extrusion, "the extrusion and the thickness were swapped").toEqual([
      0, 1, 0,
    ]);
    expect(back.attribute.thickness).toBe(3.5);
    // ⛔ And the consequence rather than the cause: a swap displaces everything
    // after the pair, so the height comes out of the extrusion's bits.
    expect(back.attribute.height).toBe(2.5);
  });

  /**
   * ⛔⛔ **AN ALIGNMENT POINT EQUAL TO THE INSERTION POINT HAS TWO SPELLINGS**,
   * and all 326 real attributes that store one store a DIFFERENT one — so the
   * pair is separated here and nowhere else.
   */
  it("⛔⛔ an alignment equal to the insertion: four bits stored, or none at all", () => {
    const base: DwgWriteText = {
      dataFlags: 0x01 | 0x04 | 0x10 | 0x20 | 0x40 | 0x80,
      elevation: 0,
      insertion: [3, 4],
      alignment: [3, 4],
      extrusion: [0, 0, 1],
      thickness: 0,
      oblique: 0,
      rotation: 1.25,
      height: 2.5,
      widthFactor: 1,
      generation: 0,
      hAlign: 0,
      vAlign: 0,
    };
    const stored = written((w) => writeDwgTextBody(w, base));
    const omitted = written((w) => writeDwgTextBody(w, { ...base, dataFlags: base.dataFlags | 0x02 }));
    // ⚠ Two `DD` code-`00`s, which is what a value equal to its default costs.
    expect(stored.length - omitted.length).toBe(4);
  });

  /**
   * ⛔⛔⛔ **THE ONLY TEST ANYWHERE OF A `TEXT` ENTITY.** 0 of 38,004 real
   * objects are type 0x01. This says what §20.4.3 says and is corroborated by
   * no file: the data stream is the common data, the body, and nothing else,
   * and the value is in the string stream.
   */
  it("⛔⛔⛔ a whole TEXT object — data stream, string stream, and the value in it", () => {
    const text: DwgWriteText = {
      dataFlags: 0x01 | 0x02 | 0x04 | 0x10 | 0x20,
      elevation: 0,
      insertion: [100, 200],
      alignment: [100, 200],
      extrusion: [0, 0, 1],
      thickness: 0,
      oblique: 0,
      rotation: Math.PI / 4,
      height: 2.5,
      widthFactor: 1,
      generation: 0,
      hAlign: 1,
      vAlign: 2,
    };
    const body = new DwgBitWriter();
    writeDwgText(body, MINIMAL(DWG_TYPE_TEXT), text, true, true);

    /**
     * ⚠⚠ **The preamble `writeDwgText` emitted is the MINIMAL one's, and
     * `writeDwgObject` computes its own.** So the data run handed over here is
     * the body only — everything after the type field — which is the seam the
     * merge will have to tidy and is why this assembles by hand.
     */
    const dataOnly = bodyOnly(body);
    const whole = writeDwgObject({
      type: DWG_TYPE_TEXT,
      data: dwgBitRun(dataOnly),
      strings: ["ROOM 101"],
      handles: dwgBitRun(new DwgBitWriter()),
    });
    // ⚠ There is no `readDwgText` in `dwg.ts` — TEXT has never been read, which
    // is the other half of there being none in the corpus. So the value is read
    // straight out of §20.1's string stream.
    expect(readDwgStringStream(whole, true)!.tu()).toBe("ROOM 101");
    // And the common entity data still parses, at the right place.
    const back = readDwgCommonEntity(new DwgBits(whole), true, true)!;
    expect([back.type, back.handle, back.lineweight]).toEqual([DWG_TYPE_TEXT, 0x2f, 30]);
  });
});

/**
 * Everything a writer produced EXCEPT the preamble and type field.
 *
 * ⚠ `writeDwgCommon` writes §20.2's preamble and `writeDwgObject` writes its
 * own, so handing the whole run to the latter would nest one inside the other.
 * This re-reads the run and drops the `MS`, the `MC` and the type.
 */
function bodyOnly(w: DwgBitWriter): DwgBitWriter {
  const b = new DwgBits(w.bytes());
  b.ms();
  b.mc();
  const pair = b.bb();
  if (pair === 0 || pair === 1) b.rc();
  else b.rs();
  const out = new DwgBitWriter();
  for (let k = b.position; k < w.position; k++) {
    out.b((w.bytes()[k >> 3]! >> (7 - (k & 7))) & 1);
  }
  return out;
}

// ────────────────────────────────────────────────────────────────────────────
// Refusals
// ────────────────────────────────────────────────────────────────────────────

/**
 * ⛔ **WHAT THE WRITER REFUSES.** Every one of these produces a file that parses
 * and is wrong, which is the only kind of defect that reaches a drafter: a
 * polyline at the wrong elevation, a block at the wrong size, a label at the
 * wrong angle. **None of them throws anywhere else in the pipeline.**
 */
describe("⛔ refusals — each is a readable file with the wrong drawing in it", () => {
  const LW: DwgWriteLwPolyline = {
    flag: 0,
    constWidth: 0,
    elevation: 0,
    thickness: 0,
    extrusion: [0, 0, 1],
    points: [
      [0, 0],
      [1, 1],
    ],
    bulges: [],
    vertexIds: [],
    widths: [],
  };

  it("⛔⛔ a LWPOLYLINE whose flag word would DISCARD a leading field", () => {
    const cases: [Partial<DwgWriteLwPolyline>, RegExp][] = [
      [{ constWidth: 2 }, /constant-width/],
      [{ elevation: 3 }, /elevation/],
      [{ thickness: 4 }, /thickness/],
      [{ extrusion: [0, 1, 0] }, /extrusion/],
    ];
    for (const [patch, message] of cases) {
      expect(() =>
        writeDwgLwPolyline(new DwgBitWriter(), MINIMAL(DWG_TYPE_LWPOLYLINE), { ...LW, ...patch }, true, true),
      ).toThrow(message);
    }
  });

  it("⛔⛔ a LWPOLYLINE whose flag word would DISCARD a whole list", () => {
    expect(() =>
      writeDwgLwPolyline(
        new DwgBitWriter(),
        MINIMAL(DWG_TYPE_LWPOLYLINE),
        { ...LW, bulges: [0.5] },
        true,
        true,
      ),
    ).toThrow(/bulge/);
    expect(() =>
      writeDwgLwPolyline(
        new DwgBitWriter(),
        MINIMAL(DWG_TYPE_LWPOLYLINE),
        { ...LW, widths: [[1, 2]] },
        true,
        true,
      ),
    ).toThrow(/width/);
    expect(() =>
      writeDwgLwPolyline(
        new DwgBitWriter(),
        MINIMAL(DWG_TYPE_LWPOLYLINE),
        { ...LW, vertexIds: [1] },
        true,
        true,
      ),
    ).toThrow(/vertex ids/);
  });

  it("⛔⛔ an INSERT whose scale code cannot carry the scale it was given", () => {
    const base: DwgWriteInsert = {
      insertion: [0, 0, 0],
      scaleCode: 3,
      scale: [1, 1, 1],
      rotation: 0,
      extrusion: [0, 0, 1],
      hasAttributes: false,
      ownedCount: 0,
    };
    expect(() =>
      writeDwgInsert(new DwgBitWriter(), MINIMAL(DWG_TYPE_INSERT), { ...base, scale: [2, 2, 2] }, true, true),
    ).toThrow(/stores nothing/);
    expect(() =>
      writeDwgInsert(
        new DwgBitWriter(),
        MINIMAL(DWG_TYPE_INSERT),
        { ...base, scaleCode: 2, scale: [2, 3, 2] },
        true,
        true,
      ),
    ).toThrow(/stores ONE number/);
    expect(() =>
      writeDwgInsert(
        new DwgBitWriter(),
        MINIMAL(DWG_TYPE_INSERT),
        { ...base, scaleCode: 1, scale: [2, 1, 1] },
        true,
        true,
      ),
    ).toThrow(/fixes X at 1/);
    expect(() =>
      writeDwgInsert(new DwgBitWriter(), MINIMAL(DWG_TYPE_INSERT), { ...base, scaleCode: 4 }, true, true),
    ).toThrow(/two-bit codes/);
  });

  /** ⛔ The owned count has nowhere to go when the ATTRIBs-follow bit is clear. */
  it("⛔ an INSERT with an owned count and no ATTRIBs-follow bit", () => {
    expect(() =>
      writeDwgInsert(
        new DwgBitWriter(),
        MINIMAL(DWG_TYPE_INSERT),
        {
          insertion: [0, 0, 0],
          scaleCode: 3,
          scale: [1, 1, 1],
          rotation: 0,
          extrusion: [0, 0, 1],
          hasAttributes: false,
          ownedCount: 4,
        },
        true,
        true,
      ),
    ).toThrow(/owned count/);
  });

  it("⛔⛔ a TEXT whose DataFlags would DISCARD each of the eight optional fields", () => {
    const base: DwgWriteText = {
      dataFlags: 0xff,
      elevation: 0,
      insertion: [1, 2],
      alignment: [1, 2],
      extrusion: [0, 0, 1],
      thickness: 0,
      oblique: 0,
      rotation: 0,
      height: 1,
      widthFactor: 1,
      generation: 0,
      hAlign: 0,
      vAlign: 0,
    };
    const cases: [Partial<DwgWriteText>, RegExp][] = [
      [{ elevation: 5 }, /elevation/],
      [{ alignment: [9, 9] }, /alignment point/],
      [{ oblique: 0.2 }, /oblique/],
      [{ rotation: 0.2 }, /rotation/],
      // ⚠ The one non-zero default: a width factor of 0 is a value, not an
      // absence, and omitting it would silently widen the text to 1.
      [{ widthFactor: 0 }, /width factor/],
      [{ generation: 2 }, /generation/],
      [{ hAlign: 1 }, /horizontal alignment/],
      [{ vAlign: 1 }, /vertical alignment/],
    ];
    for (const [patch, message] of cases) {
      expect(() => writeDwgTextBody(new DwgBitWriter(), { ...base, ...patch }), message.source).toThrow(
        message,
      );
    }
  });

  it("⛔ a record written under the wrong type code", () => {
    expect(() =>
      writeDwgLwPolyline(new DwgBitWriter(), MINIMAL(DWG_TYPE_POINT), LW, true, true),
    ).toThrow(/0x1b/);
    expect(() =>
      writeDwgPoint(
        new DwgBitWriter(),
        MINIMAL(DWG_TYPE_INSERT),
        { point: [0, 0, 0], thickness: 0, extrusion: [0, 0, 1], xAxisAngle: 0 },
        true,
        true,
      ),
    ).toThrow(/0x7/);
    expect(() =>
      writeDwgInsert(
        new DwgBitWriter(),
        MINIMAL(DWG_TYPE_LWPOLYLINE),
        {
          insertion: [0, 0, 0],
          scaleCode: 3,
          scale: [1, 1, 1],
          rotation: 0,
          extrusion: [0, 0, 1],
          hasAttributes: false,
          ownedCount: 0,
        },
        true,
        true,
      ),
    ).toThrow(/0x4d/);
    expect(() =>
      writeDwgText(
        new DwgBitWriter(),
        MINIMAL(DWG_TYPE_POINT),
        {
          dataFlags: 0xff,
          elevation: 0,
          insertion: [0, 0],
          alignment: [0, 0],
          extrusion: [0, 0, 1],
          thickness: 0,
          oblique: 0,
          rotation: 0,
          height: 1,
          widthFactor: 1,
          generation: 0,
          hAlign: 0,
          vAlign: 0,
        },
        true,
        true,
      ),
    ).toThrow(/0x1b/);
  });

  /** ⛔ A `DataFlags` outside a byte would be masked by `rc()` and change the layout. */
  it("⛔ a DataFlags value that is not a byte", () => {
    expect(() =>
      writeDwgTextBody(new DwgBitWriter(), {
        dataFlags: 0x100,
        elevation: 0,
        insertion: [0, 0],
        alignment: [0, 0],
        extrusion: [0, 0, 1],
        thickness: 0,
        oblique: 0,
        rotation: 0,
        height: 1,
        widthFactor: 1,
        generation: 0,
        hAlign: 0,
        vAlign: 0,
      }),
    ).toThrow(/not a byte/);
  });
});
