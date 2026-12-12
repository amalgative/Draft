/**
 * LWPOLYLINE, POINT, TEXT and INSERT, WRITTEN — the inverse of
 * `readDwgLwPolyline`, `readDwgSimpleEntity`'s POINT arm, `readDwgTextBody` and
 * `readDwgInsert` in `dwg.ts`.
 *
 * ⚠ A SEPARATE FILE FROM `dwgEntityWriter.ts` ON PURPOSE. That file is committed
 * and other sessions share this checkout; a later pass merges the two. Nothing
 * here re-implements a bit code or the common entity data — both come from
 * `dwgBitWriter.ts` and `dwgEntityWriter.ts`, because a second spelling of the
 * shortest-form rule is a second place to get it wrong.
 *
 * ## ⛔⛔ THREE OF THESE FOUR CARRY A FIELD THAT DECIDES WHAT FOLLOWS IT
 *
 * LINE had one such bit — *"Z's are zero"*. Here there are three, and each is a
 * **whole field that the reader consumes, uses, and then does not return**:
 *
 * | entity | the deciding field | what a wrong value does |
 * |---|---|---|
 * | LWPOLYLINE | group 70, the flag word | shifts every field after it |
 * | INSERT | the two-bit scale code | reads the rotation as a scale |
 * | TEXT | `DataFlags`, where a SET bit REMOVES a field | consumes up to 200 bits that are not there |
 *
 * ⛔⛔ **None of the three throws when it is wrong.** A LWPOLYLINE whose flag
 * claims a thickness it does not have still produces a point list, still passes
 * a bounds check, and still draws — as a polyline through the wrong vertices.
 * *That* is the defect class this file exists to refuse, so each deciding field
 * is carried **raw** rather than derived, and each writer **refuses** any record
 * whose deciding field would silently discard a value it was handed.
 *
 * ⚠⚠ Deriving is not a safe fallback for any of them, because several legal
 * spellings read back as one value:
 *
 * - **(1, 1, 1) has FOUR INSERT spellings.** Code `11` stores nothing; code `10`
 *   stores one raw 1.0; code `01` stores two `DD` default-codes; code `00`
 *   stores a raw 1.0 and two `DD` default-codes. 2 bits, 66, 6 and 70 — all
 *   reading back as (1, 1, 1). `readDwgInsert` returns the same object for all
 *   four, so **the code is not recoverable from its output** and is an input.
 * - **A LWPOLYLINE flag bit may be SET with a count of zero**, which is a `BL 0`
 *   where a clear bit writes nothing at all — same arrays, different length.
 * - **TEXT's alignment point defaults to its INSERTION point**, so an alignment
 *   equal to the insertion is either `DataFlags` bit 1 set (nothing stored) or
 *   bit 1 clear and two `DD` default-codes (4 bits). Same two numbers back.
 *
 * ▶ A different object LENGTH is not a cosmetic difference: every size in
 * §20.2's preamble and every offset in §23.1's object map is computed from it.
 *
 * ## ⚠⚠ WHAT THE REAL FILES CANNOT SAY — measured over 38,004 objects
 *
 * Counted by walking all three drawings' object maps (`dwgEntityWriter2.test.ts`
 * pins the same counts from the fixtures):
 *
 * | branch | real objects that take it |
 * |---|---|
 * | LWPOLYLINE flag bit 1 — extrusion | **0** of 2,662 |
 * | LWPOLYLINE flag bit 2 — thickness | **0** of 2,662 |
 * | LWPOLYLINE flag bit 8 — elevation | **0** of 2,662 |
 * | LWPOLYLINE flag bit 1024 — vertex ids | **0** of 2,662 |
 * | INSERT scale code `01` | **0** of 557 |
 * | TEXT `DataFlags` bit 0 — elevation | **0** of 795 |
 * | TEXT `DataFlags` bit 2 — oblique angle | **0** of 795 |
 * | TEXT `DataFlags` bit 4 — width factor | **0** of 795 |
 * | TEXT `DataFlags` bit 5 — generation | **0** of 795 |
 * | TEXT the entity type 0x01 itself | **0** of 38,004 |
 *
 * ⛔⛔ **THERE IS NOT ONE `TEXT` ENTITY IN THE CORPUS.** All three drawings use
 * `MTEXT` for their notes — 898 of them — and 795 `ATTRIB`/`ATTDEF`. §20.4.4 and
 * §20.4.5 build both of those on §20.4.3's TEXT body, and `dwg.ts` reads all
 * three through one `readDwgTextBody`, so {@link writeDwgTextBody} **is** checked
 * against real files' bits. What is checked against nothing is
 * {@link writeDwgText}'s framing — the claim that a TEXT's data stream holds the
 * body and stops.
 */

import { DwgBitWriter } from "./dwgBitWriter";
import { writeDwgCommon, type DwgWriteCommon } from "./dwgEntityWriter";

/** §20.4.3's TEXT. ⚠ Its one `TV` lives in the string stream on R2007+. */
export const DWG_TYPE_TEXT = 0x01;
/** §20.4.9's INSERT. */
export const DWG_TYPE_INSERT = 0x07;
/** §20.4.31's POINT. */
export const DWG_TYPE_POINT = 0x1b;
/** §20.4.85's LWPLINE — DXF's LWPOLYLINE. */
export const DWG_TYPE_LWPOLYLINE = 0x4d;

/** §20.4.85's group 70 bits, named. ⚠ The record does NOT store them in this order. */
const LW_EXTRUSION = 1;
const LW_THICKNESS = 2;
const LW_CONST_WIDTH = 4;
const LW_ELEVATION = 8;
const LW_BULGES = 16;
const LW_WIDTHS = 32;
const LW_VERTEX_IDS = 1024;

/**
 * §20.4.85's LWPOLYLINE, as a writer needs it.
 *
 * ⚠⚠ **`flag` is the record's own group 70 and is NOT derived from the arrays.**
 * It decides which of six fields are stored at all, and the two directions of
 * getting it wrong are not symmetrical:
 *
 * - A bit **clear** where a value was supplied **drops that value silently**.
 *   Every writer below refuses that, because the file it would produce parses.
 * - A bit **set** where the array is empty writes a `BL 0` count and is legal —
 *   so it is permitted, and it is why the flag is carried rather than computed.
 */
export interface DwgWriteLwPolyline {
  /** §20.4.85's group 70, whole. */
  flag: number;
  /** Stored only when bit 4 is set; 0 otherwise. */
  constWidth: number;
  /** Stored only when bit 8 is set; 0 otherwise. */
  elevation: number;
  /** Stored only when bit 2 is set; 0 otherwise. */
  thickness: number;
  /** Stored only when bit 1 is set; (0, 0, 1) otherwise. ⚠ A plain `3BD`, not a `BE`. */
  extrusion: readonly [number, number, number];
  /**
   * ⚠⚠ The first vertex is a raw `2RD`; every one after it is a pair of `DD`s
   * defaulting to the **PREVIOUS** vertex, not to the first. A polyline is a
   * chain of small steps and that encoding is what makes it small.
   */
  points: readonly (readonly [number, number])[];
  /** Stored only when bit 16 is set. */
  bulges: readonly number[];
  /**
   * §20.4.85's vertex identifiers, R2010+ and bit 1024 only.
   *
   * ⚠⚠ **`readDwgLwPolyline` READS THESE AND THROWS THEM AWAY** — `for (...)
   * bits.bl();` with no destination — so no amount of round-tripping through
   * Draft's reader can supply them and they are an input here. **0 of 2,662 real
   * polylines set bit 1024**, so nothing in the corpus says what they contain.
   */
  vertexIds: readonly number[];
  /** Start/end width per segment. Stored only when bit 32 is set. */
  widths: readonly (readonly [number, number])[];
}

/** §20.4.31's POINT. */
export interface DwgWritePoint {
  point: readonly [number, number, number];
  thickness: number;
  extrusion: readonly [number, number, number];
  /**
   * §20.4.31's group 50 — the point's **X-axis angle**, not a rotation of it.
   * `DwgSimpleEntity` surfaces it in the field it calls `start`.
   */
  xAxisAngle: number;
}

/**
 * §20.4.9's INSERT, as a writer needs it.
 *
 * ⚠ The block header handle and the owned ATTRIB handles are **not** here: they
 * live in the handle stream, which this file does not write. `ownedCount` is in
 * the data stream and is.
 */
export interface DwgWriteInsert {
  insertion: readonly [number, number, number];
  /**
   * ⛔⛔ §20.4.9's two-bit scale code, carried RAW.
   *
   * `11` (1,1,1) stored in no bits; `10` one raw double for all three; `01` X is
   * 1.0 with Y and Z as `DD`s defaulting to **1.0**; `00` X raw with Y and Z as
   * `DD`s defaulting to **X**. **`readDwgInsert` returns the same `scale` for
   * all four**, so deriving the code from the scale is a guess that changes the
   * object's length — and its length is what §23.1's object map is built from.
   */
  scaleCode: number;
  scale: readonly [number, number, number];
  rotation: number;
  /** ⚠ A plain `3BD`. LINE, ARC and CIRCLE all write a `BE` here; this does not. */
  extrusion: readonly [number, number, number];
  /** §20.4.9's group 66. */
  hasAttributes: boolean;
  /** R2004+, and stored ONLY when `hasAttributes` is set. */
  ownedCount: number;
}

/**
 * §20.4.3's TEXT body — shared verbatim by §20.4.4's ATTRIB and §20.4.5's ATTDEF.
 *
 * ⚠⚠ **`dataFlags` is a byte in which every SET bit REMOVES a field.** The
 * inversion is the whole hazard: a writer that read the bits the natural way
 * round would store the eight optional doubles exactly when real files omit them.
 */
export interface DwgWriteText {
  /** §20.4.3's `DataFlags`, whole. ⚠ A set bit means the field is ABSENT. */
  dataFlags: number;
  /** Bit 0x01 clear. */
  elevation: number;
  insertion: readonly [number, number];
  /** Bit 0x02 clear. ⚠ Two `DD`s defaulting to the INSERTION point, not to the origin. */
  alignment: readonly [number, number];
  extrusion: readonly [number, number, number];
  thickness: number;
  /** Bit 0x04 clear. */
  oblique: number;
  /** Bit 0x08 clear. */
  rotation: number;
  /** ⚠ Never optional — the one double no `DataFlags` bit can remove. */
  height: number;
  /** Bit 0x10 clear. ⚠ Its default is 1, not 0. */
  widthFactor: number;
  /** Bit 0x20 clear. */
  generation: number;
  /** Bit 0x40 clear. */
  hAlign: number;
  /** Bit 0x80 clear. */
  vAlign: number;
}

/** `[0, 0, 1]`, the extrusion `BE` and §20.4.85's clear bit 1 both stand for. */
const isDefaultExtrusion = (v: readonly [number, number, number]): boolean =>
  v[0] === 0 && v[1] === 0 && v[2] === 1;

/**
 * Writes one LWPOLYLINE — §20.4.85.
 *
 * ⛔⛔ **THE STORED ORDER IS NOT THE FLAG-BIT ORDER.** The record stores bit 4
 * (constant width), then bit 8 (elevation), then bit 2 (thickness), then bit 1
 * (extrusion) — and only then the counts. Writing them in numerical bit order
 * consumes the same bits whenever at most one is set, and **at most one is set
 * in all 2,662 real polylines** — 2,659 set none of the four and 3 set the
 * constant-width bit alone. A mutant writing the four in numerical order
 * re-encoded every one of the 617 in the fixture identically; the hand-built
 * case in the test file is the whole of the evidence for this order.
 *
 * ⚠⚠ The four COUNTS come as a block before any of their values: vertices,
 * bulges, vertex ids, widths — then every vertex, then every bulge, then every
 * vertex id, then every width. **Interleaving a count with its values would
 * produce a polyline whose second vertex is read out of the bulge count.**
 */
export function writeDwgLwPolyline(
  w: DwgBitWriter,
  common: DwgWriteCommon,
  polyline: DwgWriteLwPolyline,
  r2010Plus: boolean,
  r2013Plus: boolean,
): void {
  if (common.type !== DWG_TYPE_LWPOLYLINE) {
    throw new Error(`writeDwgLwPolyline was handed type 0x${common.type.toString(16)}`);
  }
  /**
   * ⛔⛔ **Each of these refuses a record whose flag would DISCARD a value.** The
   * file a silent drop produces opens, draws, and is wrong — a polyline at the
   * wrong elevation is not a parse error. The opposite case (a bit set with
   * nothing to store) is legal and is written as a zero count.
   */
  if ((polyline.flag & LW_CONST_WIDTH) === 0 && polyline.constWidth !== 0) {
    throw new Error(`the flag word has no constant-width bit, so ${polyline.constWidth} would be discarded`);
  }
  if ((polyline.flag & LW_ELEVATION) === 0 && polyline.elevation !== 0) {
    throw new Error(`the flag word has no elevation bit, so ${polyline.elevation} would be discarded`);
  }
  if ((polyline.flag & LW_THICKNESS) === 0 && polyline.thickness !== 0) {
    throw new Error(`the flag word has no thickness bit, so ${polyline.thickness} would be discarded`);
  }
  if ((polyline.flag & LW_EXTRUSION) === 0 && !isDefaultExtrusion(polyline.extrusion)) {
    throw new Error(`the flag word has no extrusion bit, so ${polyline.extrusion.join()} would be discarded`);
  }
  if ((polyline.flag & LW_BULGES) === 0 && polyline.bulges.length > 0) {
    throw new Error(`the flag word has no bulge bit, so ${polyline.bulges.length} bulges would be discarded`);
  }
  if ((polyline.flag & LW_WIDTHS) === 0 && polyline.widths.length > 0) {
    throw new Error(`the flag word has no width bit, so ${polyline.widths.length} widths would be discarded`);
  }
  // ⚠ The vertex-id field is gated on the VERSION as well as the bit, exactly as
  // the reader gates it — so an R2010-minus file cannot carry one at all.
  const vertexIdsStored = r2010Plus && (polyline.flag & LW_VERTEX_IDS) !== 0;
  if (!vertexIdsStored && polyline.vertexIds.length > 0) {
    throw new Error(`nothing stores vertex ids here, so ${polyline.vertexIds.length} would be discarded`);
  }

  writeDwgCommon(w, common, r2010Plus, r2013Plus);
  w.bs(polyline.flag);
  if ((polyline.flag & LW_CONST_WIDTH) !== 0) w.bd(polyline.constWidth);
  if ((polyline.flag & LW_ELEVATION) !== 0) w.bd(polyline.elevation);
  if ((polyline.flag & LW_THICKNESS) !== 0) w.bd(polyline.thickness);
  if ((polyline.flag & LW_EXTRUSION) !== 0) w.bd3(polyline.extrusion);

  w.bl(polyline.points.length);
  if ((polyline.flag & LW_BULGES) !== 0) w.bl(polyline.bulges.length);
  if (vertexIdsStored) w.bl(polyline.vertexIds.length);
  if ((polyline.flag & LW_WIDTHS) !== 0) w.bl(polyline.widths.length);

  /**
   * ⚠⚠ **The chain defaults to the PREVIOUS vertex.** §2.9 patches BYTES, so a
   * run of walls a metre apart shares an exponent and costs four bytes a vertex
   * where defaulting to the first vertex would cost eight for most of them — and
   * would put every vertex after the second in the wrong place if the reader
   * chained and the writer did not.
   */
  for (let k = 0; k < polyline.points.length; k++) {
    const point = polyline.points[k]!;
    if (k === 0) {
      w.rd2(point);
      continue;
    }
    const previous = polyline.points[k - 1]!;
    w.dd(point[0], previous[0]);
    w.dd(point[1], previous[1]);
  }
  for (const bulge of polyline.bulges) w.bd(bulge);
  for (const id of polyline.vertexIds) w.bl(id);
  for (const width of polyline.widths) w.bd2(width);
}

/**
 * Writes one POINT — §20.4.31.
 *
 * ⚠ CIRCLE's shape with an angle on the end, and that is a coincidence of two
 * prescriptions rather than a rule: §20.4.31 puts the thickness before the
 * extrusion the way §20.4.20 does, and then adds a field §20.4.20 has no slot
 * for. `writeDwgCircle` is not this function with an argument removed.
 */
export function writeDwgPoint(
  w: DwgBitWriter,
  common: DwgWriteCommon,
  point: DwgWritePoint,
  r2010Plus: boolean,
  r2013Plus: boolean,
): void {
  if (common.type !== DWG_TYPE_POINT) {
    throw new Error(`writeDwgPoint was handed type 0x${common.type.toString(16)}`);
  }
  writeDwgCommon(w, common, r2010Plus, r2013Plus);
  w.bd3(point.point);
  w.bt(point.thickness);
  w.be(point.extrusion);
  w.bd(point.xAxisAngle);
}

/**
 * Writes one INSERT — §20.4.9.
 *
 * ⛔⛔ **THE EXTRUSION IS A PLAIN `3BD`, NOT A `BE`.** LINE, ARC, CIRCLE and
 * POINT all compress theirs to a single bit when it is (0, 0, 1); this one does
 * not, and (0, 0, 1) costs six bits here rather than one. Writing a `BE` shortens
 * every INSERT in the drawing by five bits and moves everything after it.
 */
export function writeDwgInsert(
  w: DwgBitWriter,
  common: DwgWriteCommon,
  insert: DwgWriteInsert,
  r2010Plus: boolean,
  r2013Plus: boolean,
): void {
  if (common.type !== DWG_TYPE_INSERT) {
    throw new Error(`writeDwgInsert was handed type 0x${common.type.toString(16)}`);
  }
  const [x, y, z] = insert.scale;
  if (insert.scaleCode < 0 || insert.scaleCode > 3 || !Number.isInteger(insert.scaleCode)) {
    throw new Error(`the scale code ${insert.scaleCode} is not one of the four two-bit codes`);
  }
  /**
   * ⛔⛔ **A code that cannot carry the scale it was given produces a block at
   * the wrong size, and a block at the wrong size is a drawing.** Code 11 stores
   * nothing at all, so a record pairing it with (2, 2, 2) would place the block
   * at 1:1 in a file that opens.
   */
  if (insert.scaleCode === 3 && !(x === 1 && y === 1 && z === 1)) {
    throw new Error(`the scale code stores nothing, so the scale ${insert.scale.join()} would be discarded`);
  }
  if (insert.scaleCode === 2 && !(x === y && y === z)) {
    throw new Error(`the scale code stores ONE number, so the scale ${insert.scale.join()} would be discarded`);
  }
  if (insert.scaleCode === 1 && x !== 1) {
    throw new Error(`the scale code fixes X at 1, so the scale ${insert.scale.join()} would be discarded`);
  }
  if (!insert.hasAttributes && insert.ownedCount !== 0) {
    throw new Error(`nothing stores an owned count here, so ${insert.ownedCount} would be discarded`);
  }

  writeDwgCommon(w, common, r2010Plus, r2013Plus);
  w.bd3(insert.insertion);
  w.bb(insert.scaleCode);
  switch (insert.scaleCode) {
    case 3:
      // ⚠ Nothing. The two code bits ARE the scale.
      break;
    case 1:
      // ⚠ X is not stored and the two `DD`s default to 1.0 — NOT to X, which is
      // what the code-00 arm does. The two arms differ by that default alone.
      w.dd(y, 1);
      w.dd(z, 1);
      break;
    case 2:
      w.rd(x);
      break;
    default:
      w.rd(x);
      w.dd(y, x);
      w.dd(z, x);
      break;
  }
  w.bd(insert.rotation);
  w.bd3(insert.extrusion);
  w.b(insert.hasAttributes ? 1 : 0);
  if (insert.hasAttributes) w.bl(insert.ownedCount);
}

/**
 * Writes §20.4.3's R2000+ TEXT body — **the shared part of TEXT, ATTRIB and
 * ATTDEF**, and the exact inverse of `dwg.ts`'s `readDwgTextBody`.
 *
 * ⛔⛔ **EVERY SET BIT OF `DataFlags` REMOVES A FIELD.** Eight optional doubles,
 * and a horizontal label at the default width factor stores almost none of them:
 * the most common byte in the corpus is 117, which removes five. A writer that
 * read the byte the natural way round would emit those five and omit the three
 * that are there.
 *
 * ⚠ Split out from {@link writeDwgText} because ATTRIB and ATTDEF embed this
 * same body — which is the ONLY reason it has a real-file oracle at all, there
 * being no TEXT entity anywhere in the corpus. **It does not check the type
 * code**, because its three legitimate callers carry three different ones.
 */
export function writeDwgTextBody(w: DwgBitWriter, text: DwgWriteText): void {
  const flags = text.dataFlags;
  if (!Number.isInteger(flags) || flags < 0 || flags > 0xff) {
    throw new Error(`the data flags ${flags} are not a byte`);
  }
  /**
   * ⛔ Each refusal is a value the flags would drop. ⚠ The DEFAULTS are not all
   * zero — an absent width factor is 1 — so a record built by spreading zeros
   * over this type and setting bit 0x10 asks for a text of zero width to be
   * written as a text of full width, and that one is refused too.
   */
  if ((flags & 0x01) !== 0 && text.elevation !== 0) {
    throw new Error(`the data flags omit the elevation, so ${text.elevation} would be discarded`);
  }
  if (
    (flags & 0x02) !== 0 &&
    (text.alignment[0] !== text.insertion[0] || text.alignment[1] !== text.insertion[1])
  ) {
    throw new Error(
      `the data flags omit the alignment point, so ${text.alignment.join()} would be discarded`,
    );
  }
  if ((flags & 0x04) !== 0 && text.oblique !== 0) {
    throw new Error(`the data flags omit the oblique angle, so ${text.oblique} would be discarded`);
  }
  if ((flags & 0x08) !== 0 && text.rotation !== 0) {
    throw new Error(`the data flags omit the rotation, so ${text.rotation} would be discarded`);
  }
  if ((flags & 0x10) !== 0 && text.widthFactor !== 1) {
    throw new Error(`the data flags omit the width factor, so ${text.widthFactor} would be discarded`);
  }
  if ((flags & 0x20) !== 0 && text.generation !== 0) {
    throw new Error(`the data flags omit the generation, so ${text.generation} would be discarded`);
  }
  if ((flags & 0x40) !== 0 && text.hAlign !== 0) {
    throw new Error(`the data flags omit the horizontal alignment, so ${text.hAlign} would be discarded`);
  }
  if ((flags & 0x80) !== 0 && text.vAlign !== 0) {
    throw new Error(`the data flags omit the vertical alignment, so ${text.vAlign} would be discarded`);
  }

  w.rc(flags);
  if ((flags & 0x01) === 0) w.rd(text.elevation);
  w.rd2(text.insertion);
  if ((flags & 0x02) === 0) {
    // ⚠⚠ Defaulting to the INSERTION point, so a label whose alignment point is
    // its insertion point costs four bits rather than a hundred and thirty.
    w.dd(text.alignment[0], text.insertion[0]);
    w.dd(text.alignment[1], text.insertion[1]);
  }
  // ⚠ A `BE` and a `BT`, in that order — the opposite of LINE, which writes its
  // thickness first. Swapping them re-encodes a default-extrusion, zero-thickness
  // text identically and every other one wrongly.
  w.be(text.extrusion);
  w.bt(text.thickness);
  if ((flags & 0x04) === 0) w.rd(text.oblique);
  if ((flags & 0x08) === 0) w.rd(text.rotation);
  // ⚠ Not optional under any bit.
  w.rd(text.height);
  if ((flags & 0x10) === 0) w.rd(text.widthFactor);
  // ⚠ The text VALUE sits here in §20.4.3's field list and nothing is written
  // for it: on R2007+ it is in the string stream. See `writeDwgStringStream`.
  if ((flags & 0x20) === 0) w.bs(text.generation);
  if ((flags & 0x40) === 0) w.bs(text.hAlign);
  if ((flags & 0x80) === 0) w.bs(text.vAlign);
}

/**
 * Writes one TEXT — §20.4.3.
 *
 * ⛔⛔ **THE VALUE IS NOT WRITTEN HERE.** On R2007+ a `TV` lives in the object's
 * string stream, which sits after the whole data stream; §20.1 says so in as
 * many words. So a caller assembles a TEXT as
 * `writeDwgObject({ type, data, strings: [value], handles })` — and a caller
 * that forgets produces an object whose string stream flag is clear and whose
 * text is empty. That is why `value` is **not a field of {@link DwgWriteText}**:
 * a field this function ignored would read as one it wrote.
 *
 * ⛔⛔ **UNVERIFIED AGAINST ANY REAL FILE, and it is the only function in either
 * writer file of which that is true.** 38,004 objects across three drawings hold
 * **zero** entities of type 0x01. {@link writeDwgTextBody} is checked against 353
 * real ATTRIB and ATTDEF bodies; what this adds on top is the claim that a TEXT
 * is the common data, that body, and nothing else — read from §20.4.3 and
 * corroborated by nobody.
 */
export function writeDwgText(
  w: DwgBitWriter,
  common: DwgWriteCommon,
  text: DwgWriteText,
  r2010Plus: boolean,
  r2013Plus: boolean,
): void {
  if (common.type !== DWG_TYPE_TEXT) {
    throw new Error(`writeDwgText was handed type 0x${common.type.toString(16)}`);
  }
  writeDwgCommon(w, common, r2010Plus, r2013Plus);
  writeDwgTextBody(w, text);
}
