/**
 * DWG's DIMENSION family and its HATCH, WRITTEN — the inverse of
 * `readDwgDimension` and `readDwgHatch` in `dwg.ts`, and of everything those
 * two readers step over.
 *
 * ⚠⚠ **`dwgBitWriter.ts` is the floor and `dwgEntityWriter.ts` the first
 * storey**; `dwgEntityWriter2.ts` and `dwgEntityWriter3.ts` are the second and
 * third. Nothing here packs a bit of its own: every primitive comes from those
 * files and the common entity data goes through `writeDwgCommon`, so a version
 * gate lives in exactly one place.
 *
 * ## ⛔⛔⛔ BOTH READERS REPORT AN UNDOCUMENTED TAIL. THERE IS NO TAIL.
 *
 * `readDwgDimension` reports *"18 further bits before the handle stream,
 * identical in all 84"* and `readDwgHatch` reports *"212 on this drawing's
 * STEEL and SOLID hatches, 228 on its ANSI37 ones"*. **Every one of those bits
 * is the STRING STREAM**, which neither reader accounts for when it measures
 * its own completeness against `dwgDataStreamEnd`.
 *
 * Measured over all 124 DIMENSIONs and all 185 HATCHes in the twenty-one
 * drawings — **309 of 309 land exactly on the first bit of their string data**:
 *
 * | record | reported tail | what it is |
 * |---|---|---|
 * | DIMENSION, empty user text | 18 | `BS 0` + the 16-bit size 2 |
 * | DIMENSION, `"EQ"` | 58 | `BS 2` + 2 characters + the size |
 * | DIMENSION, a 24-character note | 410 | `BS 24` + 24 characters + the size |
 * | HATCH `STEEL` | 212 | `"LINEAR"` + `"STEEL"` + the size |
 * | HATCH `ANSI37` | 228 | `"LINEAR"` + `"ANSI37"` + the size |
 * | HATCH `CMU_SOLIDER_STACKED_C` | 468 | `"LINEAR"` + a 21-character name + the size |
 *
 * ⚠⚠ **And the structure the DIMENSION test decomposed its eighteen bits into —
 * *"`B=1, RC=1, RC=0, B=0` — a flag, two bytes, a flag"* — is a reading of a
 * `BS` code and a raw short.** The two set bits are at index 0 (the `BS` zero
 * code `10`) and index 8 (bit 1 of the low byte of the size 2). That note says
 * plainly that *"every candidate proposed for these bits will be confirmed by
 * this drawing"*; this is the candidate that survives the other twenty
 * drawings, six string lengths and two file versions as well.
 *
 * ▶ **So this writer has no opaque tail to carry.** Its data stream stops where
 * §20.4.24 and §20.4.75 stop, and the strings go through
 * `writeDwgStringStream` exactly as MTEXT's do. **Nothing here changes either
 * reader** — they are committed and shared, and their values were never wrong;
 * only their completeness arithmetic is, and only for records with `TV` fields.
 *
 * ## ⛔⛔ HATCH'S BOUNDARY IS WHERE A WRONG FLAG DRAWS A PLAUSIBLE SHAPE
 *
 * §20.4.75's path flag decides whether a run of **typed segments** or a
 * **polyline** follows, and the two share no prefix: a polyline's *"bulges
 * present"* bit sits exactly where a segment count's `BL` code does. A path
 * written with the wrong flag does not throw anywhere — the reader takes the
 * next bits as the other kind and produces a boundary, and a boundary is very
 * hard to look at and doubt.
 *
 * ▶ **The remedy here is a representation rather than a check**:
 * {@link DwgWriteHatchPath} is a discriminated union, so a path *is* one kind or
 * the other, and {@link writeDwgHatchBody} refuses any path whose flag
 * disagrees with its own kind — **in both directions**. The same shape covers
 * the solid-fill flag and its pattern block, and the pixel-size field and the
 * path flags that summon it.
 *
 * ## ⚠ The oracle, and the exact shape of what it cannot see
 *
 * `dwgEntityWriter4.test.ts` decodes real objects, re-encodes them
 * through this file and compares the **bits** — **every** DIMENSION and
 * **every** HATCH in the corpus, 124 and 185, in three file versions. A round
 * trip through `DwgBits` would pass for a writer emitting a legal spelling no
 * file contains and is blind by construction to an encoder and a decoder wrong
 * in the same direction.
 *
 * ⛔⛔ **The corpus holds exactly ONE of the seven DIMENSION records: 124 of 124
 * are LINEAR (0x15).** Ordinate, aligned, both angular forms, radius and
 * diameter occur zero times in twenty-one drawings, so their field orders rest
 * on §20.4.23 and §20.4.25–§20.4.29 and on the hand-built cases at the end of
 * that test file — which is Draft marking its own homework. They are written
 * because §20.4.22's common block, which is the bulk of every one of them, IS
 * exercised 124 times; the per-record tails are three to five fields each.
 *
 * ⛔⛔ **And no hatch boundary in the corpus is an ELLIPSE or a SPLINE**: 1,305
 * line segments and 357 arcs, and not one of the other two path types. Those
 * are the two branches the brief names, and they have no real file behind them.
 */

import { DwgBitWriter } from "./dwgBitWriter";
import { writeDwgCommon, type DwgWriteCommon } from "./dwgEntityWriter";

// ────────────────────────────────────────────────────────────────────────────
// DIMENSION — §20.4.22 through §20.4.29
// ────────────────────────────────────────────────────────────────────────────

/** §20.3's type code for DIMENSION (ORDINATE) — 20 decimal, §20.4.23. */
export const DWG_TYPE_DIMENSION_ORDINATE = 0x14;
/** §20.3's type code for DIMENSION (LINEAR) — 21 decimal, §20.4.24. */
export const DWG_TYPE_DIMENSION_LINEAR = 0x15;
/** §20.3's type code for DIMENSION (ALIGNED) — 22 decimal, §20.4.25. */
export const DWG_TYPE_DIMENSION_ALIGNED = 0x16;
/** §20.3's type code for DIMENSION (ANGULAR, 3-PT) — 23 decimal, §20.4.26. */
export const DWG_TYPE_DIMENSION_ANGULAR_3PT = 0x17;
/** §20.3's type code for DIMENSION (ANGULAR, 2-LINE) — 24 decimal, §20.4.27. */
export const DWG_TYPE_DIMENSION_ANGULAR_2LINE = 0x18;
/** §20.3's type code for DIMENSION (RADIUS) — 25 decimal, §20.4.28. */
export const DWG_TYPE_DIMENSION_RADIUS = 0x19;
/** §20.3's type code for DIMENSION (DIAMETER) — 26 decimal, §20.4.29. */
export const DWG_TYPE_DIMENSION_DIAMETER = 0x1a;

/**
 * The seven type codes §20.3 gives the DIMENSION family, in order.
 *
 * ⚠ §20.4.30's `LARGE_RADIAL_DIMENSION` is an EIGHTH dimension record and is
 * **not** in this list, because it is not in this range: it is a class-based
 * type whose code comes from the drawing's own class section and whose DXF name
 * is not `DIMENSION`. Nothing here writes it.
 */
export const DWG_DIMENSION_TYPES = [0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1a] as const;

type Point2 = readonly [number, number];
type Point3 = readonly [number, number, number];

/**
 * §20.4.22's common dimension data — shared by all seven records.
 *
 * ## ⚠⚠ THE READER DROPS FOUR OF THESE AND CONSUMES THEM ANYWAY
 *
 * | field | what `readDwgDimension` does |
 * |---|---|
 * | {@link versionByte} | consumed, dropped |
 * | {@link unknownBit}, {@link flipArrow1}, {@link flipArrow2} | consumed, dropped |
 *
 * ▶ Each is still positional and still in the file, so a writer taking its
 * input from `DwgDimension` could not reproduce one real record's bits. They
 * are carried rather than re-derived, because re-deriving one is a guess that
 * reads as a fact.
 *
 * ⚠ **Measured across all 124: the version byte is 0 in every one and all three
 * bits are clear in every one.** So a mutant that wrote a constant zero for any
 * of the four would survive the whole corpus — that is in the test's blindness
 * table, and it is the reason these are fields rather than constants.
 */
export interface DwgWriteDimensionCommon {
  /** §20.4.22's R2010 `RC 280` — *"0 = R2010"*. ⚠ Zero in all 124 real records. */
  versionByte: number;
  extrusion: Point3;
  /** Group 11 — a `2RD`, not a `2BD`. Where the text sits, in the entity's plane. */
  textMidpoint: Point2;
  elevation: number;
  /**
   * §20.4.22's `Flags 1`, an `RC`.
   *
   * ⚠ *"NOT the 70 group, but helps define it."* Carried unmodified, exactly as
   * the reader carries it — a converted value would be this writer's opinion
   * rather than the file's content. Measured: 100 records carry 11, 21 carry 9
   * and 3 carry 10, so the field genuinely varies and a constant would be seen.
   */
  flags1: number;
  /** Group 1 — a `TV`. ⚠ It goes in the STRING STREAM; see {@link dwgDimensionStrings}. */
  userText: string;
  textRotation: number;
  horizontalDirection: number;
  /** Groups 41/42/43 — the anonymous block's insertion scale. */
  insertScale: Point3;
  insertRotation: number;
  /** Group 71. R2000+. */
  attachment: number;
  /** Group 72. R2000+. */
  linespacingStyle: number;
  linespacingFactor: number;
  /** Group 42 — the value the dimension actually measured. */
  measurement: number;
  /** §20.4.22's R2007+ `Unknown B 73`. ⚠ Consumed and dropped by the reader. */
  unknownBit: boolean;
  /** §20.4.22's R2007+ `Flip arrow1 B 74`. */
  flipArrow1: boolean;
  /** §20.4.22's R2007+ `Flip arrow2 B 75`. */
  flipArrow2: boolean;
  /** Group 12 — a `2RD`, and the LAST field of the common block. */
  insertionPoint: Point2;
}

/**
 * §20.4.23–§20.4.29's per-record tails — **a discriminated union, because no two
 * of them agree on the order of the points they share.**
 *
 * ⛔⛔ **THE POINT NAMES ARE THE SAME AND THE ORDER IS NOT.** Ordinate writes
 * 10, 13, 14; linear and aligned write 13, 14, 10; the three-point angular
 * writes 10, 13, 14, 15; the two-line angular opens with a `2RD` 16-point and
 * then writes 13, 14, 15, 10; radius writes 10, 15 and diameter writes 15, 10.
 * **A record written in another one's order is a dimension that reads back as a
 * dimension** — every field is a point, every point is a `3BD`, and nothing in
 * the stream objects. That is why the type travels WITH the fields here rather
 * than beside them, and why {@link writeDwgDimensionBody} refuses a body whose
 * type disagrees with the common entity's.
 *
 * ⚠ **0 of 124 real dimensions are anything but {@link DWG_TYPE_DIMENSION_LINEAR}.**
 * The other six arms are written from the specification and exercised only by
 * hand-built round trips.
 */
export type DwgWriteDimensionBody =
  | {
      /** §20.4.23 — ORDINATE. ⚠ The only arm with a trailing `Flags 2` byte. */
      type: typeof DWG_TYPE_DIMENSION_ORDINATE;
      p10: Point3;
      p13: Point3;
      p14: Point3;
      /** §20.4.23's `Flags 2 RC 70` — *"only the lowest bit is used"*. */
      flags2: number;
    }
  | {
      /** §20.4.24 — LINEAR. ⚠ The only arm with a `Dim rot`. */
      type: typeof DWG_TYPE_DIMENSION_LINEAR;
      p13: Point3;
      p14: Point3;
      p10: Point3;
      extensionRotation: number;
      rotation: number;
    }
  | {
      /** §20.4.25 — ALIGNED. Identical to LINEAR minus the final angle. */
      type: typeof DWG_TYPE_DIMENSION_ALIGNED;
      p13: Point3;
      p14: Point3;
      p10: Point3;
      extensionRotation: number;
    }
  | {
      /** §20.4.26 — ANGULAR, 3-PT. */
      type: typeof DWG_TYPE_DIMENSION_ANGULAR_3PT;
      p10: Point3;
      p13: Point3;
      p14: Point3;
      p15: Point3;
    }
  | {
      /** §20.4.27 — ANGULAR, 2-LINE. ⚠ Opens with a `2RD`, unlike every sibling. */
      type: typeof DWG_TYPE_DIMENSION_ANGULAR_2LINE;
      p16: Point2;
      p13: Point3;
      p14: Point3;
      p15: Point3;
      p10: Point3;
    }
  | {
      /**
       * §20.4.28 — RADIUS.
       *
       * ⛔⛔ **{@link leaderLength} IS WRITTEN AS `BD`, AND §20.4.28 LETTERS IT
       * `D`.** That code appears nowhere in the specification's type legend and
       * occurs exactly twice in the whole document — here, and on SPLINE's
       * weights, where `dwgEntityWriter3.ts` records the same doubt. **§20.4.29
       * gives the SAME FIELD, on the diameter record, as `BD`**, which is the
       * strongest evidence available that `D` is a slip for `BD`; it is not
       * proof, and **the corpus holds no radial dimension of either kind**, so
       * nothing here can settle it.
       */
      type: typeof DWG_TYPE_DIMENSION_RADIUS;
      p10: Point3;
      p15: Point3;
      leaderLength: number;
    }
  | {
      /** §20.4.29 — DIAMETER. ⚠ 15 then 10 — the reverse of RADIUS's order. */
      type: typeof DWG_TYPE_DIMENSION_DIAMETER;
      p15: Point3;
      p10: Point3;
      leaderLength: number;
    };

/** §20.4.22 and one of §20.4.23–§20.4.29, as a writer needs them. */
export interface DwgWriteDimension {
  common: DwgWriteDimensionCommon;
  body: DwgWriteDimensionBody;
}

/**
 * The `TV`s a DIMENSION puts in §20.1's string stream, in PRESCRIPTION ORDER.
 *
 * ⚠⚠ **One string, always — and an empty user text is still a string.** §20.1's
 * present bit says whether the object has `TV` FIELDS, not whether it has text,
 * so a dimension showing its measured value writes the flag set and a `BS` zero
 * code. Collapsing the two would move the string-stream size field and displace
 * the handle stream. **118 of the 124 real dimensions have empty user text**,
 * so this is the common case rather than the corner one.
 */
export function dwgDimensionStrings(dimension: DwgWriteDimension): string[] {
  return [dimension.common.userText];
}

/** ⚠ `rc()` MASKS. A flags byte of 256 would silently be written as 0. */
function checkByte(what: string, value: number): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new Error(`${what} must be a byte 0..255; a wider value is silently masked, and ${value} is not`);
  }
}

/**
 * Writes §20.4.22's common dimension data.
 *
 * ⚠⚠ **The version gates were the READER's, gate for gate — and the readers
 * have since moved.** §20.4.22 lists the version byte under *"R2010:"* and the
 * three arrow bits under *"R2007+"*. This writer gates both on `r2010Plus`;
 * `readDwgDimension` gates the bits on R2007 since its first AC1021 drawing,
 * and `readDwgDimensionRecord` since 0.6.7. **The two agree on AC1032, the only
 * version this writer produces**; a writer for AC1021 would need the R2007
 * gate, which a boolean `r2010Plus` cannot express. Same shape as
 * `writeDwgCommon`'s shadow byte.
 *
 * ⚠ `Text midpt` and `12-pt` are `2RD`, not `2BD`. Writing either compressed
 * costs four bits on a zero coordinate and displaces every field after it.
 */
export function writeDwgDimensionCommonData(
  w: DwgBitWriter,
  common: DwgWriteDimensionCommon,
  r2010Plus: boolean,
): void {
  checkByte("a dimension's Flags 1", common.flags1);
  if (r2010Plus) {
    checkByte("a dimension's version byte", common.versionByte);
    w.rc(common.versionByte);
  }
  w.bd3(common.extrusion);
  w.rd2(common.textMidpoint);
  w.bd(common.elevation);
  w.rc(common.flags1);
  // ⚠ Nothing is written for `User text`: it is a TV, and on R2007+ every TV
  // lives in the string stream. See `dwgDimensionStrings`.
  w.bd(common.textRotation);
  w.bd(common.horizontalDirection);
  w.bd3(common.insertScale);
  w.bd(common.insertRotation);
  w.bs(common.attachment);
  w.bs(common.linespacingStyle);
  w.bd(common.linespacingFactor);
  w.bd(common.measurement);
  if (r2010Plus) {
    w.b(common.unknownBit ? 1 : 0);
    w.b(common.flipArrow1 ? 1 : 0);
    w.b(common.flipArrow2 ? 1 : 0);
  }
  w.rd2(common.insertionPoint);
}

/**
 * Writes one of §20.4.23–§20.4.29's per-record tails.
 *
 * ⛔ Every arm is a different ORDER over the same `3BD` points. See
 * {@link DwgWriteDimensionBody} for why that is the whole hazard.
 */
export function writeDwgDimensionBody(w: DwgBitWriter, body: DwgWriteDimensionBody): void {
  switch (body.type) {
    case DWG_TYPE_DIMENSION_ORDINATE:
      checkByte("an ordinate dimension's Flags 2", body.flags2);
      w.bd3(body.p10);
      w.bd3(body.p13);
      w.bd3(body.p14);
      w.rc(body.flags2);
      return;
    case DWG_TYPE_DIMENSION_LINEAR:
      w.bd3(body.p13);
      w.bd3(body.p14);
      w.bd3(body.p10);
      w.bd(body.extensionRotation);
      w.bd(body.rotation);
      return;
    case DWG_TYPE_DIMENSION_ALIGNED:
      w.bd3(body.p13);
      w.bd3(body.p14);
      w.bd3(body.p10);
      w.bd(body.extensionRotation);
      return;
    case DWG_TYPE_DIMENSION_ANGULAR_3PT:
      w.bd3(body.p10);
      w.bd3(body.p13);
      w.bd3(body.p14);
      w.bd3(body.p15);
      return;
    case DWG_TYPE_DIMENSION_ANGULAR_2LINE:
      // ⚠ A `2RD`. The other six arms open with a `3BD`.
      w.rd2(body.p16);
      w.bd3(body.p13);
      w.bd3(body.p14);
      w.bd3(body.p15);
      w.bd3(body.p10);
      return;
    case DWG_TYPE_DIMENSION_RADIUS:
      w.bd3(body.p10);
      w.bd3(body.p15);
      // ⚠⚠ The specification's `D`. See the interface note; this is the
      // least-evidenced line in this file and the corpus cannot settle it.
      w.bd(body.leaderLength);
      return;
    case DWG_TYPE_DIMENSION_DIAMETER:
      w.bd3(body.p15);
      w.bd3(body.p10);
      w.bd(body.leaderLength);
      return;
  }
}

/**
 * Writes one whole DIMENSION's data stream — common entity data, §20.4.22's
 * common dimension data, and the record's own tail.
 *
 * ⛔⛔ **The type refusal is the one that matters.** A linear body under an
 * aligned type code, or an ordinate body under a linear one, produces a record
 * every reader accepts and draws — the points land in each other's slots and
 * the stream simply ends in the wrong place. Nothing downstream can notice.
 */
export function writeDwgDimension(
  w: DwgBitWriter,
  common: DwgWriteCommon,
  dimension: DwgWriteDimension,
  r2010Plus: boolean,
  r2013Plus: boolean,
): void {
  if (common.type !== dimension.body.type) {
    throw new Error(
      `the dimension body is type 0x${dimension.body.type.toString(16)} and the entity header says ` +
        `0x${common.type.toString(16)} — a dimension written under another record's type code still draws`,
    );
  }
  if (!(DWG_DIMENSION_TYPES as readonly number[]).includes(common.type)) {
    throw new Error(`0x${common.type.toString(16)} is not one of the seven DIMENSION type codes`);
  }
  writeDwgCommon(w, common, r2010Plus, r2013Plus);
  writeDwgDimensionCommonData(w, dimension.common, r2010Plus);
  writeDwgDimensionBody(w, dimension.body);
}

// ────────────────────────────────────────────────────────────────────────────
// HATCH — §20.4.75
// ────────────────────────────────────────────────────────────────────────────

/** §20.3's fixed type code for HATCH — 78 decimal. */
export const DWG_TYPE_HATCH = 0x4e;

/** §20.4.75's `Pathflag` bit 1 — the path is a POLYLINE. */
export const DWG_HATCH_PATH_POLYLINE = 2;
/** §20.4.75's `Pathflag` bit 2 — the record carries a pixel size. */
export const DWG_HATCH_PATH_DERIVED = 4;

/** One of §20.4.75's gradient colors. ⚠ Four fields, and two are unnamed. */
export interface DwgWriteHatchGradientColor {
  /** `Unknown double BD 463`. */
  value: number;
  /** `Unknown short BS`. */
  unknownShort: number;
  /** `RGB Color BL 63/421`. */
  rgb: number;
  /** `Ignored color byte RC`. */
  ignoredByte: number;
}

/**
 * §20.4.75's R2004+ gradient block — **seven fields, four per color, and a name
 * in the string stream.**
 *
 * ⚠⚠ **`readDwgHatch` keeps ONE bit of this: whether `isGradient` is non-zero.**
 * Everything else is consumed and dropped, *"since Draft has no gradient fill"*
 * — which is fine for reading and fatal for writing, because every boundary in
 * the record sits after it. All seven fields and all four per color are carried
 * here.
 *
 * ⚠ **The block is NOT version-gated in this writer, because it is not gated in
 * the reader either.** §20.4.75 marks it *"R2004+"*; every drawing in the
 * corpus is R2010 or later, so no file here exercises its absence and neither
 * side has a gate to be wrong about.
 *
 * ⚠ Measured: **0 of 185** real hatches set {@link isGradient}, 8 set
 * {@link singleColor}, 178 carry two colors and 7 carry none.
 */
export interface DwgWriteHatchGradient {
  /** `Is Gradient Fill BL 450`. ⚠ 0 in all 185. */
  isGradient: number;
  /** `Reserved BL 451`. */
  reserved: number;
  angle: number;
  shift: number;
  /** `Single Color Grad. BL 452`. */
  singleColor: number;
  tint: number;
  colors: readonly DwgWriteHatchGradientColor[];
  /**
   * `Gradient Name TV 470`.
   *
   * ⛔⛔ **THIS IS THE FIRST STRING IN THE OBJECT, NOT THE PATTERN NAME.** 178 of
   * the 185 real hatches call it `"LINEAR"` — the usual default gradient, and a
   * name that reads exactly like a plausible hatch pattern. The reader's own
   * note records that taking the first string gave *"19 hatches all called
   * LINEAR"*. See {@link dwgHatchStrings}.
   */
  name: string;
}

/**
 * One segment of a §20.4.75 boundary path.
 *
 * ## ⛔⛔ THE TYPE BYTE, AND WHY THIS IS A UNION
 *
 * §20.4.75 writes an `RC` path type and then one of four completely different
 * field lists. `2RD` pairs, a `BD` radius, a `B` orientation flag and a whole
 * B-spline all begin at the same bit, and **a segment decoded as the wrong type
 * yields a shape rather than an error**.
 *
 * ⚠ **Measured across all 185 hatches: 1,305 lines, 357 arcs, 0 ellipses, 0
 * splines.** The last two arms have no real file behind them at all.
 */
export type DwgWriteHatchSegment =
  | { kind: "line"; a: Point2; b: Point2 }
  | {
      kind: "arc";
      center: Point2;
      radius: number;
      start: number;
      end: number;
      /** `isccw B 73`. ⚠ Both values occur in the corpus. */
      ccw: boolean;
    }
  | {
      kind: "ellipse";
      center: Point2;
      /** `endpoint 2RD 11` — the END of the major axis, not its direction. */
      majorEnd: Point2;
      ratio: number;
      start: number;
      end: number;
      ccw: boolean;
    }
  | {
      kind: "spline";
      degree: number;
      /**
       * `isrational B 73` — *"1 if rational (has weights)"*.
       *
       * ⚠ Unlike §20.4.40's SPLINE, this record has **no separate weight bit**:
       * the weights are gated on this one field. So the ambiguity that forced
       * `DwgWriteSpline.weighted` to exist does not arise here.
       */
      rational: boolean;
      periodic: boolean;
      knots: readonly number[];
      /** ⚠ `2RD` — raw. §20.4.40's control points are `3BD`. Neither predicts the other. */
      controlPoints: readonly Point2[];
      /** One per control point when {@link rational}, empty otherwise. */
      weights: readonly number[];
      /** §20.4.75's `R24:` block — R2010+ only. */
      fitPoints: readonly Point2[];
      startTangent: Point2;
      endTangent: Point2;
    };

/** §20.4.75's polyline boundary path. */
export interface DwgWriteHatchPolyline {
  /**
   * `bulgespresent B 72`.
   *
   * ⛔ **NOT derivable from the bulges.** A path whose every bulge is zero can
   * legally be written either way — the bit set and a `BD` zero per vertex, or
   * the bit clear and nothing — and both read back as a straight boundary.
   * `readDwgHatch` returns `bulge: 0` for both, so the bit is carried.
   *
   * ⚠ Measured: 15 of the 36 real polyline paths set it, and 48 of those
   * paths' 232 vertices carry a non-zero bulge.
   */
  bulgesPresent: boolean;
  /** `closed B 73`. ⚠ 36 of 36 real polyline paths are closed. */
  closed: boolean;
  vertices: readonly { x: number; y: number; bulge: number }[];
}

/**
 * One §20.4.75 boundary path — **a discriminated union, which is the whole
 * point of this file.**
 *
 * ⛔⛔ The flag word and the shape that follows are ONE decision, and a writer
 * that let them be two would be the exact defect the brief names. Here the kind
 * is the discriminant and {@link writeDwgHatchBody} refuses any path whose
 * {@link DWG_HATCH_PATH_POLYLINE} bit disagrees with it, in both directions.
 *
 * ⚠ {@link flag} still carries its other bits verbatim — 1 (external), 4
 * (derived), 16 (outermost). Measured path flags: 1 (×184), 7 (×32), 16 (×39),
 * 23 (×4).
 */
export type DwgWriteHatchPath = {
  flag: number;
  /**
   * `numboundaryobjhandles BL 97` — how many handles THIS path contributes to
   * the object's handle stream.
   *
   * ⚠ `readDwgHatch` sums these and then discards the sum (`void
   * boundaryHandles`). It is per-path here because that is where the format
   * puts it, and because the handle stream's length depends on the total —
   * see {@link dwgHatchBoundaryHandleCount}.
   */
  boundaryHandles: number;
} & (
  | { kind: "segments"; segments: readonly DwgWriteHatchSegment[] }
  | { kind: "polyline"; polyline: DwgWriteHatchPolyline }
);

/** One of §20.4.75's pattern definition lines. */
export interface DwgWriteHatchDefinitionLine {
  angle: number;
  /** Groups 43/44 — a `2BD`. */
  origin: Point2;
  /** Groups 45/56 — a `2BD`. */
  offset: Point2;
  dashes: readonly number[];
}

/**
 * §20.4.75's pattern block — **present exactly when the fill is NOT solid.**
 *
 * ⚠⚠ Modelled as a nullable object rather than four fields, so *"a solid hatch
 * carrying a pattern"* cannot be written down. A writer that wrote the block
 * anyway would have the reader take the seed count out of the angle's bits.
 */
export interface DwgWriteHatchPattern {
  angle: number;
  /** `scaleorspacing BD 41`. */
  scale: number;
  /** `doublehatch B 77`. ⚠ 0 in all 167 real patterned hatches. */
  doubleHatch: boolean;
  definition: readonly DwgWriteHatchDefinitionLine[];
}

/** §20.4.75's HATCH, as a writer needs it. */
export interface DwgWriteHatch {
  gradient: DwgWriteHatchGradient;
  /** `Z coord BD 30`. ⚠ *"X, Y always 0.0"* — this is the whole elevation. */
  elevation: number;
  extrusion: Point3;
  /** `Name TV 2` — the pattern name, and the SECOND string in the stream. */
  name: string;
  solidFill: boolean;
  associative: boolean;
  paths: readonly DwgWriteHatchPath[];
  style: number;
  patternType: number;
  /** ⚠ Null exactly when {@link solidFill}. See {@link DwgWriteHatchPattern}. */
  pattern: DwgWriteHatchPattern | null;
  /**
   * `pixelsize BD 47` — written **only** when some path sets
   * {@link DWG_HATCH_PATH_DERIVED}.
   *
   * ⚠⚠ The condition is *"ANY of the pathflags & 4"*, so this field's presence
   * is decided by the boundary list and not by anything near it. Derived here
   * by {@link dwgHatchHasPixelSize} rather than carried as a flag, so the two
   * cannot disagree; a non-zero value with no such path is refused rather than
   * dropped.
   */
  pixelSize: number;
  /** `pt0 2RD 10` per seed. ⚠ 163 hatches carry one, 2 carry none, 2 carry four. */
  seeds: readonly Point2[];
}

/**
 * The `TV`s a HATCH puts in §20.1's string stream, in PRESCRIPTION ORDER.
 *
 * ⛔⛔ **THE GRADIENT NAME COMES FIRST.** §20.4.75 puts `Gradient Name` in the
 * R2004+ block, hundreds of bits before `Name`, and §20.1 keeps `TV`s in the
 * order the prescription names them. Writing them the other way round gives
 * every hatch the default gradient name as its pattern — which is a pattern name
 * that does not exist, on a hatch that still fills.
 */
export function dwgHatchStrings(hatch: DwgWriteHatch): string[] {
  return [hatch.gradient.name, hatch.name];
}

/**
 * §20.4.75's *"if (ANY of the pathflags & 4)"*, asked once.
 *
 * ⚠ The reader sets its own `anyPixel` while walking the paths and then reads
 * the field far below; this is the same question in one place, so the writer
 * and a caller checking the record cannot answer it differently.
 */
export function dwgHatchHasPixelSize(hatch: DwgWriteHatch): boolean {
  return hatch.paths.some((path) => (path.flag & DWG_HATCH_PATH_DERIVED) !== 0);
}

/**
 * How many handles the boundary list promises the object's HANDLE stream.
 *
 * ⚠ Nothing in this file writes those handles — §20.4.75 puts them after the
 * common entity handle data, which is a different stream and a different
 * writer. This is here so that writer can be checked against the boundary list
 * rather than against its own count. **Measured: 83 of the 259 real paths
 * contribute one handle and 176 contribute none.**
 */
export function dwgHatchBoundaryHandleCount(hatch: DwgWriteHatch): number {
  return hatch.paths.reduce((sum, path) => sum + path.boundaryHandles, 0);
}

/** §20.4.75's `pathtypestatus RC 72` — the byte that chooses the field list. */
const SEGMENT_TYPE: Record<DwgWriteHatchSegment["kind"], number> = {
  line: 1,
  arc: 2,
  ellipse: 3,
  spline: 4,
};

function writeHatchSegment(w: DwgBitWriter, segment: DwgWriteHatchSegment, r2010Plus: boolean): void {
  w.rc(SEGMENT_TYPE[segment.kind]);
  switch (segment.kind) {
    case "line":
      w.rd2(segment.a);
      w.rd2(segment.b);
      return;
    case "arc":
      w.rd2(segment.center);
      w.bd(segment.radius);
      w.bd(segment.start);
      w.bd(segment.end);
      w.b(segment.ccw ? 1 : 0);
      return;
    case "ellipse":
      // ⚠ Two `2RD` pairs before the ratio — an arc has ONE. A wrong guess here
      // reads the ratio out of the major axis's Y and the boundary still closes.
      w.rd2(segment.center);
      w.rd2(segment.majorEnd);
      w.bd(segment.ratio);
      w.bd(segment.start);
      w.bd(segment.end);
      w.b(segment.ccw ? 1 : 0);
      return;
    case "spline": {
      if (segment.rational && segment.weights.length !== segment.controlPoints.length) {
        throw new Error(
          `a rational hatch boundary spline needs one weight per control point; ` +
            `it has ${segment.weights.length} weights for ${segment.controlPoints.length} control points, ` +
            `and the reader would take a control point's X as a weight`,
        );
      }
      if (!segment.rational && segment.weights.length !== 0) {
        throw new Error(
          `a hatch boundary spline that is not rational has nowhere to put ` +
            `${segment.weights.length} weights, and they would be silently dropped`,
        );
      }
      if (!r2010Plus && (segment.fitPoints.length !== 0)) {
        throw new Error(
          `a hatch boundary spline's fit points are the R2010 block of section 20.4.75; ` +
            `${segment.fitPoints.length} of them would be silently dropped below R2010`,
        );
      }
      w.bl(segment.degree);
      w.b(segment.rational ? 1 : 0);
      w.b(segment.periodic ? 1 : 0);
      w.bl(segment.knots.length);
      w.bl(segment.controlPoints.length);
      for (const knot of segment.knots) w.bd(knot);
      for (let k = 0; k < segment.controlPoints.length; k++) {
        // ⚠⚠ INTERLEAVED, exactly as §20.4.40's weights are. A block of weights
        // after the control net reads back as a spline with the wrong net.
        w.rd2(segment.controlPoints[k]!);
        if (segment.rational) w.bd(segment.weights[k]!);
      }
      if (r2010Plus) {
        w.bl(segment.fitPoints.length);
        for (const point of segment.fitPoints) w.rd2(point);
        w.rd2(segment.startTangent);
        w.rd2(segment.endTangent);
      }
      return;
    }
  }
}

/**
 * Writes one boundary path — §20.4.75's `Repeat numpaths times` body.
 *
 * ⛔⛔ **The flag and the kind are checked against each other in BOTH
 * directions.** A segments path whose flag sets bit 1 has the reader take its
 * first segment count as a bulge flag and a closed flag and then a vertex
 * count; a polyline path whose flag clears it has the reader take the bulge and
 * closed bits as the top of a `BL`. Neither throws. Both draw.
 */
function writeHatchPath(w: DwgBitWriter, path: DwgWriteHatchPath, r2010Plus: boolean): void {
  const flagSaysPolyline = (path.flag & DWG_HATCH_PATH_POLYLINE) !== 0;
  if (flagSaysPolyline !== (path.kind === "polyline")) {
    throw new Error(
      `this boundary path is a ${path.kind} path and its path flag ${path.flag} says ` +
        `${flagSaysPolyline ? "polyline" : "segments"} — the flag decides which shape the reader takes next, ` +
        `and a disagreement produces a boundary rather than an error`,
    );
  }
  w.bl(path.flag);
  if (path.kind === "polyline") {
    const polyline = path.polyline;
    const lost = polyline.vertices.find((vertex) => vertex.bulge !== 0);
    if (!polyline.bulgesPresent && lost !== undefined) {
      throw new Error(
        `this polyline boundary path does not declare bulges, so the bulge ${lost.bulge} would be ` +
          `dropped and the curved boundary written as a straight one`,
      );
    }
    w.b(polyline.bulgesPresent ? 1 : 0);
    w.b(polyline.closed ? 1 : 0);
    w.bl(polyline.vertices.length);
    for (const vertex of polyline.vertices) {
      w.rd(vertex.x);
      w.rd(vertex.y);
      if (polyline.bulgesPresent) w.bd(vertex.bulge);
    }
  } else {
    w.bl(path.segments.length);
    for (const segment of path.segments) writeHatchSegment(w, segment, r2010Plus);
  }
  w.bl(path.boundaryHandles);
}

/**
 * Writes one HATCH's own fields — §20.4.75, everything after the common entity
 * data.
 *
 * ## ⛔⛔ THE REFUSALS, AND WHAT EACH ONE WOULD OTHERWISE PRODUCE
 *
 * | guard | what writing it anyway produces |
 * |---|---|
 * | a path flag that disagrees with the path's kind | the next path read as the wrong shape — a plausible boundary |
 * | a solid fill carrying a pattern block | the pattern silently dropped, or the seed count read out of the hatch angle |
 * | a non-solid fill with no pattern block | the same, in reverse |
 * | a bulge on a path that declares none | a curved boundary written straight |
 * | a rational boundary spline without one weight per control point | a control point's X read as a weight |
 * | weights on a boundary spline that is not rational | the weights vanish |
 * | a pixel size no path flag summons | the field silently dropped |
 *
 * ⚠ **None of these is a range check.** Every one names a way of producing a
 * file that opens, fills and is wrong — which is the only kind of defect a
 * bit-identity oracle over real files cannot see, because no real file contains
 * one.
 */
export function writeDwgHatchBody(w: DwgBitWriter, hatch: DwgWriteHatch, r2010Plus: boolean): void {
  if (hatch.solidFill !== (hatch.pattern === null)) {
    throw new Error(
      hatch.solidFill
        ? `a solid-fill hatch has no pattern block in section 20.4.75, so its angle, scale and ` +
          `${hatch.pattern?.definition.length ?? 0} definition lines would be silently dropped`
        : `a hatch that is not a solid fill must carry a pattern block; without one the reader takes ` +
          `the seed count out of the hatch angle's bits`,
    );
  }
  for (const color of hatch.gradient.colors) {
    checkByte("a gradient color's ignored byte", color.ignoredByte);
  }

  w.bl(hatch.gradient.isGradient);
  w.bl(hatch.gradient.reserved);
  w.bd(hatch.gradient.angle);
  w.bd(hatch.gradient.shift);
  w.bl(hatch.gradient.singleColor);
  w.bd(hatch.gradient.tint);
  w.bl(hatch.gradient.colors.length);
  for (const color of hatch.gradient.colors) {
    w.bd(color.value);
    w.bs(color.unknownShort);
    w.bl(color.rgb);
    w.rc(color.ignoredByte);
  }
  // ⚠ Nothing for `Gradient Name` — it is a TV. See `dwgHatchStrings`.

  w.bd(hatch.elevation);
  w.bd3(hatch.extrusion);
  // ⚠ Nothing for `Name` either, and it is the SECOND string, not the first.
  w.b(hatch.solidFill ? 1 : 0);
  w.b(hatch.associative ? 1 : 0);
  w.bl(hatch.paths.length);
  for (const path of hatch.paths) writeHatchPath(w, path, r2010Plus);

  w.bs(hatch.style);
  w.bs(hatch.patternType);
  if (hatch.pattern !== null) {
    w.bd(hatch.pattern.angle);
    w.bd(hatch.pattern.scale);
    w.b(hatch.pattern.doubleHatch ? 1 : 0);
    w.bs(hatch.pattern.definition.length);
    for (const line of hatch.pattern.definition) {
      w.bd(line.angle);
      // ⚠ `2BD`, not `2RD` — the boundary's points are raw and these are not.
      w.bd2(line.origin);
      w.bd2(line.offset);
      w.bs(line.dashes.length);
      for (const dash of line.dashes) w.bd(dash);
    }
  }

  if (dwgHatchHasPixelSize(hatch)) {
    w.bd(hatch.pixelSize);
  } else if (hatch.pixelSize !== 0) {
    throw new Error(
      `a pixel size of ${hatch.pixelSize} has nowhere to go: section 20.4.75 writes that field only when ` +
        `some boundary path sets flag bit 4, and none of these ${hatch.paths.length} does`,
    );
  }
  w.bl(hatch.seeds.length);
  for (const seed of hatch.seeds) w.rd2(seed);
}

/**
 * Writes one whole HATCH's data stream.
 *
 * ⚠ The strings are NOT written here — `dwgHatchStrings` supplies them to
 * `writeDwgStringStream`, which belongs after the data stream and before the
 * handles. The same split as MTEXT's.
 */
export function writeDwgHatch(
  w: DwgBitWriter,
  common: DwgWriteCommon,
  hatch: DwgWriteHatch,
  r2010Plus: boolean,
  r2013Plus: boolean,
): void {
  if (common.type !== DWG_TYPE_HATCH) {
    throw new Error(`writeDwgHatch was handed type 0x${common.type.toString(16)}`);
  }
  writeDwgCommon(w, common, r2010Plus, r2013Plus);
  writeDwgHatchBody(w, hatch, r2010Plus);
}
