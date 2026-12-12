/**
 * ATTRIB, ATTDEF, SEQEND, ELLIPSE and SOLID, WRITTEN — the inverse of
 * `readDwgAttribute` and of `readDwgSimpleEntity`'s SOLID and ELLIPSE arms in
 * `dwg.ts`, plus the one record `dwg.ts` has no reader for at all.
 *
 * ⚠ A SEPARATE FILE FROM `dwgEntityWriter.ts`, `…2.ts` and `…3.ts` ON PURPOSE.
 * Those three are committed and other sessions share this checkout; a later pass
 * merges them. Nothing here re-implements a bit code, the common entity
 * data, or §20.4.3's TEXT body — they come from `dwgBitWriter.ts`,
 * `dwgEntityWriter.ts` and `dwgEntityWriter2.ts`, because a second spelling of
 * the shortest-form rule is a second place to get it wrong.
 *
 * ## ⛔⛔ THE TEXT BODY IS NOT WRITTEN HERE, AND ITS EXTENT IS THE HAZARD
 *
 * §20.4.4 opens with *"Common TEXT Entity Data"* and §20.4.5 with *"Common
 * ATTRIB Entity Data"*, so an ATTRIB is §20.4.3's body with a short collar of
 * three to five fields, depending on the version, and an ATTDEF is an ATTRIB
 * with one more byte. {@link writeDwgAttribute} calls
 * `writeDwgTextBody`, which is verified against real files' bits and stays the
 * one implementation of that body.
 *
 * ⛔⛔ **WHAT THE COLLAR PINS IS WHERE THE BODY STOPS, AND THE OBVIOUS BOUNDARY
 * IS THE WRONG ONE.** An attribute's data stream ends **at the START of its
 * string stream**, not at §20.1's end-of-data bit. Every one of the 870 real
 * attributes in this corpus carries a value and a tag, so the two are far apart:
 * measured, **44 to 740 bits**, median 182. Using the end-of-data bit as
 * the boundary fails all 870, and it fails by producing an object that still
 * parses. The collar is what makes the difference visible — if the body finished
 * in the wrong place, the version byte, the flags and the lock bit land at the
 * wrong offset and the comparison says so.
 *
 * ## ⛔⛔ SEQEND IS THE COMMON ENTITY DATA AND NOTHING ELSE
 *
 * §20.4.8 is three lines: common entity data, common entity handle data, CRC.
 * **`dwg.ts` has no SEQEND reader** — nothing in Draft has ever needed one,
 * because a SEQEND is not an entity but the full stop after one. So
 * {@link writeDwgSeqend} is the one function here whose inverse does not exist,
 * and the 103 real SEQENDs it is checked against are checked through
 * `readDwgCommonEntity` alone. They land on §20.1's data-stream end exactly,
 * 103 of 103, which is the whole of the claim that a SEQEND adds nothing.
 *
 * ## ⚠⚠ WHAT THE REAL FILES CANNOT SAY — measured over 44,920 objects
 *
 * Every ATTRIB (2), ATTDEF (3), SEQEND (6), SOLID (31) and ELLIPSE (35) in the
 * twenty-one drawings, counted by `tools/dwgAttributeFixture.mjs` and pinned by
 * `dwgEntityWriter5.test.ts`:
 *
 * | branch | real records that take it |
 * |---|---|
 * | ATTRIB/ATTDEF §20.4.4 group 70 flags ≠ 0 | **0** of 870 |
 * | ATTRIB/ATTDEF field length ≠ 0 | **0** of 870 |
 * | ATTRIB/ATTDEF version byte ≠ 0 | **0** of 870 |
 * | ATTDEF's second version byte ≠ 0 | **0** of 363 |
 * | ATTRIB/ATTDEF multi-line (§20.4.4's embedded MTEXT) | **0** of 870 |
 * | SEQEND carrying a string stream | **0** of 103 |
 * | SOLID thickness ≠ 0 | **0** of 24 |
 * | SOLID elevation ≠ 0 | **0** of 24 |
 * | SOLID extrusion other than (0, 0, 1) | **0** of 24 |
 * | ELLIPSE extrusion other than (0, 0, 1) | **0** of 8 |
 * | ELLIPSE swept a full turn | **0** of 8 |
 *
 * ▶ The lock-position bit is the one collar field the corpus exercises BOTH
 * ways — 694 set, 176 clear — and the `DataFlags` byte takes six distinct
 * values. Everything else in the collar is a constant across 870 records, so
 * what those 870 prove is the LAYOUT, not the range.
 */

import { DwgBitWriter } from "./dwgBitWriter";
import { writeDwgCommon, type DwgWriteCommon } from "./dwgEntityWriter";
import { writeDwgTextBody, type DwgWriteText } from "./dwgEntityWriter2";

/** §20.4.4's ATTRIB — a labelled value inside a block reference. */
export const DWG_TYPE_ATTRIB = 0x02;
/** §20.4.5's ATTDEF — the definition the ATTRIB answers to, inside the block. */
export const DWG_TYPE_ATTDEF = 0x03;
/** §20.4.8's SEQEND — the full stop after a POLYLINE's vertices or an INSERT's attributes. */
export const DWG_TYPE_SEQEND = 0x06;
/** §20.4.35's SOLID — four corners and a fill. */
export const DWG_TYPE_SOLID = 0x1f;
/** §20.4.39's ELLIPSE. */
export const DWG_TYPE_ELLIPSE = 0x23;

/**
 * §20.4.4's *"Attribute type"*, R2018+ — 1 single line, 2 multi-line ATTRIB,
 * 4 multi-line ATTDEF.
 *
 * ⚠ Absent means SINGLE LINE: the byte arrived WITH the multi-line forms, so a
 * file too old to carry it cannot contain one. `readDwgAttribute` defaults to 1
 * for exactly that reason, and so does the refusal below.
 */
const ATTRIBUTE_SINGLE_LINE = 1;

/**
 * §20.4.4's and §20.4.5's collar — the fields AROUND §20.4.3's TEXT body.
 *
 * ⚠⚠ **`DwgAttribute` does not carry four of these**, so a writer taking its
 * input from `readDwgAttribute`'s output could not put them back:
 *
 * | field | what the reader does |
 * |---|---|
 * | `version` | `bits.rc()` with no destination |
 * | `fieldLength` | `bits.bs()` with no destination — §20.4.4 calls it unused |
 * | `lockPosition` | `bits.b()` with no destination |
 * | `definitionVersion` | `bits.rc()` with no destination |
 *
 * ▶ Three of the four are 0 in all 870 real records, which is why nobody has
 * noticed. **The lock bit is not** — 694 of 870 have it set — so a writer that
 * defaulted it to false would move 694 attributes' bits, and a writer that
 * defaulted it to true would move 176.
 */
export interface DwgWriteAttribute {
  /** §20.4.4's R2010+ `Version` byte. ⚠ 0 in all 870 real records. */
  version: number;
  /**
   * §20.4.4's R2018+ attribute type.
   *
   * ⛔ Only {@link ATTRIBUTE_SINGLE_LINE} is written. A multi-line attribute
   * *"[writes] all fields of an embedded MTEXT object … starting from the
   * Entmode"*, and neither `dwg.ts` nor this file implements that; the reader
   * returns `null` for one rather than reading the rest from the wrong place,
   * and this refuses rather than writing a collar the value contradicts.
   */
  attributeType: number;
  /** §20.4.4's group 73, which §20.4.4 itself calls unused. ⚠ A `BS`, not a byte. */
  fieldLength: number;
  /** §20.4.4's group 70. ⚠ §20.4.4: *"NOT bit-pair-coded"* — a raw byte. */
  flags: number;
  /** §20.4.4's group 280, R2007+. ⚠ The one collar field real files vary. */
  lockPosition: boolean;
  /**
   * §20.4.5's SECOND `Version` byte — **ATTDEF only**.
   *
   * ⚠ §20.4.5 is *"Common ATTRIB Entity Data"* plus an R2010+ `Version` and a
   * prompt, so an ATTDEF carries two version bytes and an ATTRIB carries one.
   * Writing it for an ATTRIB would displace the string stream by eight bits.
   */
  definitionVersion: number;
}

/**
 * §20.4.35's SOLID, as a writer needs it.
 *
 * ⚠⚠ **The corners are 2D and the Z is ONE shared elevation**, so a SOLID is
 * planar by construction — unlike 3DFACE, which stores four `3BD`s. Nothing in
 * this record can express a warped quadrilateral.
 */
export interface DwgWriteSolid {
  /** ⚠ FIRST, before any geometry — the opposite of CIRCLE and of ARC. */
  thickness: number;
  /** §20.4.35: *"Z for 10 – 13"*. A plain `BD`, not a `BT`. */
  elevation: number;
  /**
   * §20.4.35's groups 10 to 13, **exactly four**, each a raw `2RD`.
   *
   * ⚠ There is no count in the record, so a list of any other length cannot be
   * written at all — it is refused rather than padded or truncated. A triangular
   * SOLID repeats its third corner as its fourth, which is what all 24 real ones
   * with a DXF twin do.
   */
  corners: readonly (readonly [number, number])[];
  /** ⚠ A `BE`, unlike ELLIPSE's — so (0, 0, 1) costs one bit here and six there. */
  extrusion: readonly [number, number, number];
}

/**
 * §20.4.39's ELLIPSE, as a writer needs it.
 *
 * ⚠ §20.4.39 warns that the centre and the semi-major axis vector are **WCS**
 * *"even though an ellipse is planar and has an extrusion vector"* — so they are
 * not in the entity's own plane the way SOLID's corners are, and a writer that
 * transformed them into it would move every ellipse in a drawing with a
 * non-default extrusion.
 */
export interface DwgWriteEllipse {
  /** Group 10, WCS. */
  center: readonly [number, number, number];
  /** Group 11, WCS — the semi-major axis as a VECTOR, so its length is the radius. */
  majorAxis: readonly [number, number, number];
  /**
   * Group 210.
   *
   * ⛔⛔ **A PLAIN `3BD`, NOT A `BE`.** §20.4.39 lists it uncompressed. LINE,
   * ARC, CIRCLE, POINT, TEXT and SOLID all compress theirs to a single bit when
   * it is (0, 0, 1); this one does not, and (0, 0, 1) costs six bits here rather
   * than one. Writing a `BE` shortens every ellipse by five bits and displaces
   * the axis ratio, both angles and the whole handle stream after them.
   */
  extrusion: readonly [number, number, number];
  /** Group 40 — minor over major. */
  axisRatio: number;
  /** Group 41 — the starting ECCENTRIC ANOMALY in radians, not a polar angle. */
  startAngle: number;
  /** Group 42 — the ending eccentric anomaly, radians. */
  endAngle: number;
}

/**
 * Writes one SEQEND — §20.4.8.
 *
 * ⚠ The common entity data and nothing else. That is the whole prescription,
 * and it is worth a named function rather than a bare `writeDwgCommon` call for
 * two reasons: the type check, and the fact that **a caller who wrote the common
 * data and stopped would be right by accident** — the next person to add a field
 * would have nowhere to put it and nothing to read.
 *
 * ⛔ `dwg.ts` has no `readDwgSeqend`, so this function has no inverse to be
 * checked against. What checks it is that 103 real SEQENDs' common entity data
 * lands exactly on §20.1's data-stream end — if a SEQEND had a field, it would
 * land short.
 */
export function writeDwgSeqend(
  w: DwgBitWriter,
  common: DwgWriteCommon,
  r2010Plus: boolean,
  r2013Plus: boolean,
): void {
  if (common.type !== DWG_TYPE_SEQEND) {
    throw new Error(`writeDwgSeqend was handed type 0x${common.type.toString(16)}`);
  }
  writeDwgCommon(w, common, r2010Plus, r2013Plus);
}

/**
 * Writes one SOLID — §20.4.35.
 *
 * ⛔⛔ **THE THICKNESS COMES FIRST, BEFORE ANY GEOMETRY.** CIRCLE puts it after
 * the radius, LINE and ARC put it after the coordinates, TEXT puts it after the
 * extrusion. Here it is the very first field of the record.
 *
 * ⚠⚠ **All 24 real SOLIDs have a zero thickness, a zero elevation and the
 * default extrusion**, so the three fields around the corners are one bit, two
 * bits and one bit of constants. **That is not enough to make the order
 * invisible, and an earlier draft of this comment claimed it was.** Measured
 * rather than reasoned: of the 23 reorderings of the four fields, **22 move the
 * real files' bits** — `BD 0` is two bits where the other two are one, so any
 * permutation that displaces it is caught by all 24 records. **Exactly one is
 * invisible: exchanging the `BT` thickness with the `BE` extrusion**, since both
 * are the single bit `1` at their defaults. The hand-built case in the test file
 * is the whole of the evidence against that one.
 */
export function writeDwgSolid(
  w: DwgBitWriter,
  common: DwgWriteCommon,
  solid: DwgWriteSolid,
  r2010Plus: boolean,
  r2013Plus: boolean,
): void {
  if (common.type !== DWG_TYPE_SOLID) {
    throw new Error(`writeDwgSolid was handed type 0x${common.type.toString(16)}`);
  }
  /**
   * ⛔ §20.4.35 stores four `2RD`s and no count, so any other number of corners
   * cannot be represented. Padding to four would invent a corner and truncating
   * would drop one — both produce a SOLID that draws, at the wrong shape.
   */
  if (solid.corners.length !== 4) {
    throw new Error(
      `a SOLID stores exactly four corners and no count, so ${solid.corners.length} cannot be written`,
    );
  }
  writeDwgCommon(w, common, r2010Plus, r2013Plus);
  w.bt(solid.thickness);
  w.bd(solid.elevation);
  for (const corner of solid.corners) w.rd2(corner);
  w.be(solid.extrusion);
}

/**
 * Writes one ELLIPSE — §20.4.39.
 *
 * ⚠⚠ **The only refusal here is the type code, and that is a measured statement
 * rather than an omission.** Every other record in these five has a field that
 * decides whether another is stored — `DataFlags` in the TEXT body, the
 * attribute type in the collar, the corner count in SOLID. **ELLIPSE has none:**
 * six fields, all unconditional, no flag word, and an extrusion written
 * uncompressed so that even (0, 0, 1) occupies its six bits. There is nothing
 * a wrong value here could silently discard, so there is nothing to refuse.
 */
export function writeDwgEllipse(
  w: DwgBitWriter,
  common: DwgWriteCommon,
  ellipse: DwgWriteEllipse,
  r2010Plus: boolean,
  r2013Plus: boolean,
): void {
  if (common.type !== DWG_TYPE_ELLIPSE) {
    throw new Error(`writeDwgEllipse was handed type 0x${common.type.toString(16)}`);
  }
  writeDwgCommon(w, common, r2010Plus, r2013Plus);
  w.bd3(ellipse.center);
  w.bd3(ellipse.majorAxis);
  // ⚠⚠ `bd3`, NOT `be`. See the field's own note — this is the line.
  w.bd3(ellipse.extrusion);
  w.bd(ellipse.axisRatio);
  w.bd(ellipse.startAngle);
  w.bd(ellipse.endAngle);
}

/**
 * The `TV`s an ATTRIB or an ATTDEF puts in its string stream, **in §20's
 * prescription order** — ready for `writeDwgObject`'s `strings`.
 *
 * ⛔⛔ **THE ORDER IS VALUE, TAG, PROMPT — AND ALL THREE ARE TEXT.** §20.4.3
 * lists the text value inside the TEXT body, §20.4.4 lists the tag after the
 * attribute type, §20.4.5 lists the prompt last; §20.1 moves all three into the
 * string stream in that order, without a count or a delimiter. Swapping two of
 * them puts a tag where a value belongs and produces a drawing in which every
 * label reads as its own field name — **no length changes, nothing fails, and
 * both halves are strings.** This function exists so the order is written once.
 *
 * ⚠⚠ Measured against the DXF twins of three drawings: **795 of 795 tags, 795
 * of 795 values and 288 of 288 prompts** decode to what the twin records for the
 * same handle. A swapped pair would miss 795 of 795.
 *
 * ⛔ An ATTRIB has no prompt slot, so a non-empty prompt on one is refused
 * rather than dropped — the object it would produce is a valid ATTRIB whose
 * prompt has quietly ceased to exist.
 */
export function dwgAttributeStrings(
  type: number,
  value: string,
  tag: string,
  prompt: string,
): readonly string[] {
  if (type === DWG_TYPE_ATTDEF) return [value, tag, prompt];
  if (type !== DWG_TYPE_ATTRIB) {
    throw new Error(`dwgAttributeStrings was handed type 0x${type.toString(16)}`);
  }
  if (prompt !== "") {
    throw new Error(`an ATTRIB has no prompt field, so ${JSON.stringify(prompt)} would be discarded`);
  }
  return [value, tag];
}

/** ⚠ §20.4.4's collar is three `RC`s and a `BS`; a value outside a byte is refused. */
function checkByte(what: string, value: number): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new Error(`the ${what} ${value} is not a byte`);
  }
}

/**
 * Writes one ATTRIB (§20.4.4) or ATTDEF (§20.4.5) — **the common data, §20.4.3's
 * TEXT body, and the collar around it.**
 *
 * ⛔⛔ **THE VALUE, THE TAG AND THE PROMPT ARE NOT WRITTEN HERE.** All three are
 * `TV`s and on R2007+ every `TV` lives in the object's string stream, which sits
 * after the whole data stream. A caller assembles an attribute as
 * `writeDwgObject({ type, data, strings: dwgAttributeStrings(…), handles })`.
 * They are **not fields of {@link DwgWriteAttribute}** for the reason
 * `DwgWriteText` has no `value`: a field this function ignored would read as one
 * it wrote.
 *
 * ⚠⚠ **So the data stream this produces ends where the string stream begins**,
 * which is 44 to 740 bits before §20.1's end-of-data bit in the 870 real
 * records. A harness comparing against the end-of-data bit fails all 870.
 *
 * ## ⚠ The version gates, and the one that is the reader's rather than §20.4.4's
 *
 * | field | §20.4.4 says | written when |
 * |---|---|---|
 * | `version` | R2010+ | `r2010Plus` |
 * | `attributeType` | R2018+ | `r2018Plus` |
 * | `fieldLength`, `flags` | always | always |
 * | `lockPosition` | **R2007+** | **always** |
 * | `definitionVersion` | R2010+, ATTDEF only | ATTDEF only |
 *
 * ⛔ **The lock bit is written unconditionally because `readDwgAttribute` reads
 * it unconditionally**, and this file's one tested property is being that
 * reader's inverse — the same choice `dwgEntityWriter.ts` records for the shadow
 * byte. It is invisible in the corpus: R2007 is the only version where the two
 * spellings differ and **nothing here is older than R2010**. ⚠ And an R2004
 * attribute cannot be read by `dwg.ts` at all — it has no string stream, so
 * `readDwgAttribute` returns `null` before the bit is reached.
 *
 * ⛔ **`definitionVersion` is gated on the TYPE, not on the version.** §20.4.5
 * puts it under *"R2010+"*, and the corpus cannot separate the two gates
 * because every file in it is R2010 or later. This follows the reader, which
 * gates on `isDefinition` alone.
 */
export function writeDwgAttribute(
  w: DwgBitWriter,
  common: DwgWriteCommon,
  text: DwgWriteText,
  attribute: DwgWriteAttribute,
  r2010Plus: boolean,
  r2013Plus: boolean,
  r2018Plus: boolean,
): void {
  const isDefinition = common.type === DWG_TYPE_ATTDEF;
  if (common.type !== DWG_TYPE_ATTRIB && !isDefinition) {
    throw new Error(`writeDwgAttribute was handed type 0x${common.type.toString(16)}`);
  }
  checkByte("version byte", attribute.version);
  checkByte("attribute type", attribute.attributeType);
  checkByte("attribute flags", attribute.flags);
  checkByte("definition version byte", attribute.definitionVersion);
  /**
   * ⚠ `DwgBits.bs()` sign-extends, so a field length above 32,767 would be read
   * back negative — refused for the same reason `writeDwgTu` refuses a long
   * string, and on the same boundary.
   */
  if (!Number.isInteger(attribute.fieldLength) || attribute.fieldLength < 0 || attribute.fieldLength > 32767) {
    throw new Error(`the field length ${attribute.fieldLength} is outside what a BS reads back unchanged`);
  }

  /**
   * ⛔⛔ Each of these refuses a value the layout would DISCARD. The object a
   * silent drop produces opens and draws; it is simply a different attribute.
   */
  if (!r2010Plus && attribute.version !== 0) {
    throw new Error(`nothing stores an attribute version before R2010, so ${attribute.version} would be discarded`);
  }
  if (!r2018Plus && attribute.attributeType !== ATTRIBUTE_SINGLE_LINE) {
    throw new Error(
      `nothing stores an attribute type before R2018, so ${attribute.attributeType} would be discarded`,
    );
  }
  /**
   * ⛔⛔ **THE MULTI-LINE FORM EMBEDS A WHOLE MTEXT OBJECT** — §20.4.4: *"Here
   * all fields of an embedded MTEXT object are written, starting from the
   * Entmode"* — and then an annotative-data block, a registered-application
   * handle and a differently ordered tail. **That is not implemented.** Writing
   * the single-line collar under a multi-line type code would produce an
   * attribute a reader reads fifteen fields into and then reads a tag out of an
   * insertion point. `readDwgAttribute` refuses the same value on the way in.
   *
   * ⚠ 0 of 870 real attributes are multi-line, so this is a wall in front of a
   * door nobody in this corpus has opened.
   */
  if (attribute.attributeType !== ATTRIBUTE_SINGLE_LINE) {
    throw new Error(
      `a multi-line attribute embeds an MTEXT object, which this writer does not produce`,
    );
  }
  if (!isDefinition && attribute.definitionVersion !== 0) {
    throw new Error(
      `an ATTRIB has no second version byte, so ${attribute.definitionVersion} would be discarded`,
    );
  }

  writeDwgCommon(w, common, r2010Plus, r2013Plus);
  writeDwgTextBody(w, text);
  if (r2010Plus) w.rc(attribute.version);
  if (r2018Plus) w.rc(attribute.attributeType);
  // ⚠ The TAG sits here in §20.4.4's field list and nothing is written for it:
  // on R2007+ it is in the string stream. See `dwgAttributeStrings`.
  w.bs(attribute.fieldLength);
  w.rc(attribute.flags);
  // ⚠ §20.4.4 gates this on R2007+; `readDwgAttribute` does not gate it. See above.
  w.b(attribute.lockPosition ? 1 : 0);
  // ⚠ §20.4.5's second version byte, and then its PROMPT — which is a `TV` and
  // so is in the string stream, not here.
  if (isDefinition) w.rc(attribute.definitionVersion);
}
