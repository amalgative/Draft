/**
 * DWG's common entity preamble and its three simplest records, WRITTEN — the
 * exact inverse of `readDwgObjectPreamble`, `readDwgCommonEntity`, `readDwgLine`,
 * `readDwgArc` and `readDwgSimpleEntity`'s CIRCLE arm in `dwg.ts`.
 *
 * ⚠⚠ **`dwgBitWriter.ts` is the floor; this is the first storey.** Everything
 * here is composed from that file's primitives and adds no bit packing of its
 * own — a second implementation of `DD` or `BS` would be a second place for the
 * shortest-form rule to be got wrong.
 *
 * ## ⛔⛔ THE READER DISCARDS FIELDS A WRITER MUST SUPPLY
 *
 * `readDwgCommonEntity` returns fourteen values and **consumes far more than
 * fourteen fields**. Everything it steps over is still in the file and still
 * positional, so a writer cannot be the inverse of the reader's RETURN TYPE —
 * it has to be the inverse of the reader's TRAVERSAL. Measured by re-encoding
 * real objects, the fields the reader consumes and does not surface are:
 *
 * | field | where | what the reader does |
 * |---|---|---|
 * | `MS` object size | §20.2 preamble | consumed, dropped |
 * | `MC` handle-stream size | §20.2, R2010+ | consumed, dropped |
 * | EED length / app handle / bytes | §28 | skipped in a loop |
 * | graphic image bytes | §20.2 | skipped by length |
 * | ENC transparency | §2.11 | **decoded by `enc()` and dropped by its caller** |
 * | shadow flags `RC` | §20.4.1, R2007+ | consumed, dropped |
 * | the invisible `BS`'s upper 15 bits | §20.4.1 | masked to `& 1` |
 * | LINE's "both Z are zero" bit | §20.4.21 | folded into `z = 0` |
 *
 * ▶ Each of those is a field of {@link DwgWriteCommon} or its record types. The
 * last two are the ones that cannot be recovered from the reader's output at
 * all: `invisible: false` could have been written `10` or `01 00000000`, and a
 * LINE with `z = 0` at both ends could have been written with the flag set or
 * with two explicit zero doubles. **They are carried as raw values here rather
 * than re-derived, because re-deriving one is a guess that reads as a fact.**
 *
 * ## ⚠ The oracle, and what it is not
 *
 * `dwgEntityWriter.test.ts` decodes real objects out of the existing
 * `fixtures/dwg-*-real.json`, re-encodes them through this file, and compares
 * the **bits**. A round trip through `DwgBits` would pass for a writer that
 * emits a legal spelling no real file uses, and would be blind by construction
 * to an encoder and decoder wrong in the same direction.
 */

import { DwgBitWriter } from "./dwgBitWriter";
import { writeDwgObjectType } from "./dwgStringStream";

/**
 * §20.2's object preamble — the two sizes that bracket everything else.
 *
 * ⚠⚠ **Neither number is derivable from the entity's own fields**, which is why
 * they are inputs rather than computed here. `sizeBytes` counts from the bit
 * AFTER the `MC` to the end of the object, so it includes the data stream, the
 * handle stream and the string stream; `handleStreamBits` is measured backwards
 * from that same end. A full object writer computes both once the handle stream
 * is written — **and that writer does not exist yet**, so this file takes them
 * as given and `dwgEntityWriter.test.ts` feeds it the ones the real files hold.
 */
export interface DwgWritePreamble {
  /** §20.2's `MS` — object size in bytes, counted from just after the `MC`. */
  sizeBytes: number;
  /** §20.2's `MC`, R2010+ only — the handle stream's length in BITS. */
  handleStreamBits: number;
}

/**
 * §28's extended entity data — one application's block of it.
 *
 * ⚠ The bytes are carried verbatim. §28 gives them a structure of its own (1000
 * strings, 1010 points, 1071 longs) and **nothing in Draft parses it**, so
 * imposing one here would mean inventing a round trip through a representation
 * no reader produces. `basement.dwg` has 1,767 of its 2,290 LINEs carrying EED;
 * re-encoding it as bytes is exact, and re-encoding it as parsed items would be
 * exact only for the items that had been implemented.
 */
export interface DwgWriteEed {
  /** §2.13's four-bit reference code for the application's handle. */
  appHandleCode: number;
  appHandle: number;
  /** ⚠ The block's own bytes, NOT including the length or the app handle. */
  data: readonly number[];
}

/**
 * §2.11's `ENC` split the way `DwgBits.enc()` splits it.
 *
 * ⚠⚠ **`transparency` is the field `readDwgCommonEntity` throws away.** `enc()`
 * decodes it and the caller's object literal has no slot for it — so every DWG
 * Draft has ever read has lost per-entity transparency silently, and a writer
 * that took its input from `DwgCommonEntity` could not put it back. It is here
 * because the format has it, not because anything upstream supplies it yet.
 */
export interface DwgWriteColor {
  /** ⚠ 13 bits. §2.11 keeps the three flags in the short's high byte. */
  index: number;
  rgb: number | null;
  transparency: number | null;
  /** §2.11's 0x4000 — an `AcDbColor` handle follows in the HANDLE stream. */
  book: boolean;
}

/** §20.4.1's common entity data, as a writer needs it — see this file's header. */
export interface DwgWriteCommon {
  preamble: DwgWritePreamble;
  /** §20.3's type code. 0x11 ARC, 0x12 CIRCLE, 0x13 LINE. */
  type: number;
  /** ⚠ The entity's own handle, §2.13 code 0. Must match the object map's. */
  handle: number;
  /** §28's blocks, in file order. Empty is the common case and costs two bits. */
  eed: readonly DwgWriteEed[];
  /**
   * §20.2's proxy entity graphics, or `null` when the flag is clear.
   *
   * ⚠ Verbatim bytes for the same reason EED's are. `DwgCommonEntity` surfaces
   * only `hasGraphics: boolean`, which is enough to ask whether the bit is ever
   * set and not enough to write the blob back.
   */
  graphics: readonly number[] | null;
  /** §20.4.1's entmode. 0 means an owner handle is in the handle stream. */
  entmode: number;
  reactors: number;
  /** 1 means NO xdictionary handle is stored. */
  xdicMissing: boolean;
  /**
   * §20.4.1's R2013+ *"Has DS binary data"* bit.
   *
   * ⚠⚠ **Present in `AC1032` and `AC1027`, absent in `AC1024`** — and `Nolinks`
   * is absent in all three. `readDwgCommonEntity` consumes this bit and drops
   * it; getting the version gate wrong here displaces every field after it,
   * which for a LINE is both endpoints. See `dwgIsR2013Plus`.
   */
  hasDsBinaryData: boolean;
  color: DwgWriteColor;
  ltypeScale: number;
  ltypeFlags: number;
  plotstyleFlags: number;
  /** R2007+. ⚠ Gated on `r2010Plus` here because the READER gates it there. */
  materialFlags: number;
  /** R2007+'s shadow flags byte — consumed and dropped by the reader. */
  shadowFlags: number;
  /** R2010+'s three visual-style bits. §20.2 has them; §20.4.1 omits them. */
  visualStyles: readonly [boolean, boolean, boolean];
  /**
   * §20.4.1's invisibility `BS`, **whole**.
   *
   * ⚠ The reader takes `& 1`. The remaining fifteen bits decide the `BS`'s
   * spelling — `0` is two bits and `1` is ten — so a writer handed a boolean
   * would have to guess, and a guess here changes the object's length.
   */
  invisibleRaw: number;
  /** §20.4.1's lineweight INDEX, raw. `dwgLineweightMm` is the reading of it. */
  lineweight: number;
}

/** §20.4.21's LINE, as a writer needs it. */
export interface DwgWriteLine {
  start: readonly [number, number, number];
  end: readonly [number, number, number];
  /**
   * §20.4.21's R2000+ *"Z's are zero"* bit.
   *
   * ⚠⚠ **NOT derivable from the coordinates.** A flat line can legally be
   * written either way: flag set and no Z stored, or flag clear and two explicit
   * zero doubles — 130 bits apart, both reading back as `z = 0`. `readDwgLine`
   * returns the same object for both, so the bit is carried.
   *
   * ⛔ When it is `true` and either Z is non-zero this throws rather than
   * dropping the Z, because a silently flattened line is a drawing defect that
   * looks like a drawing.
   */
  zerosZ: boolean;
  thickness: number;
  extrusion: readonly [number, number, number];
}

/** §20.4.18's ARC. ⚠ Angles are RADIANS; the DXF twin prints degrees. */
export interface DwgWriteArc {
  center: readonly [number, number, number];
  radius: number;
  thickness: number;
  extrusion: readonly [number, number, number];
  startAngle: number;
  endAngle: number;
}

/** §20.4.20's CIRCLE. */
export interface DwgWriteCircle {
  center: readonly [number, number, number];
  radius: number;
  thickness: number;
  extrusion: readonly [number, number, number];
}

export const DWG_TYPE_ARC = 0x11;
export const DWG_TYPE_CIRCLE = 0x12;
export const DWG_TYPE_LINE = 0x13;

/**
 * §2.12's object type, shortest form.
 *
 * ⚠ The bit pair is **not a length**: `01` means *"read the following byte and
 * add 0x1f0"*, which is how the two proxy types (0x1f2, 0x1f3) reach a one-byte
 * encoding. The reader accepts `10` and `11` alike for the raw-short form; `10`
 * is written, because a writer has to pick one and §2.12 names that one.
 */

/**
 * §20.2's preamble: the size, the handle-stream size, and the type.
 *
 * ⚠ This is the `readDwgObjectPreamble` half of the header. `writeDwgCommon`
 * calls it, exactly as `readDwgCommonEntity` inlines the same three reads —
 * **the two must not drift apart**, so there is one implementation and the
 * entity path goes through it.
 */
export function writeDwgObjectPreamble(
  w: DwgBitWriter,
  preamble: DwgWritePreamble,
  type: number,
  r2010Plus: boolean,
): void {
  w.ms(preamble.sizeBytes);
  // ⚠ UNSIGNED. §2.6's 0x40 is a sign only in `MCS`, and a handle stream is
  // never negative; `mcs` here would set the negate flag on any size whose top
  // group lands in 0x40–0x7f and cost a byte on the rest.
  if (r2010Plus) w.mc(preamble.handleStreamBits);
  writeDwgObjectType(w, type, r2010Plus);
}

/**
 * §2.11's `ENC`, recomposed from the four parts `DwgBits.enc()` splits it into.
 *
 * ⚠⚠ **The flags live in the short's HIGH byte and the index in the low 13
 * bits**, so this is where a writer either reproduces the real short or emits
 * a number 32,768 larger. The recomposition is asserted rather than assumed:
 * `dwgEntityWriter.test.ts` re-encodes 2,792 real entities' colours and compares
 * the bits, which is the only thing that can show the split was lossless.
 *
 * ⚠ **Measured: 348 of those carry a transparency and 0 carry an RGB or a
 * colour book.** Deleting the 0x2000 term moves 348 objects' bits; deleting
 * either of the other two moves none, so those two rest on hand-built cases.
 */
function writeEntityColor(w: DwgBitWriter, color: DwgWriteColor): void {
  if (color.index < 0 || color.index > 0x1fff) {
    throw new Error(`ENC color index ${color.index} does not fit the 13 bits the format allows`);
  }
  const raw =
    color.index |
    (color.rgb !== null ? 0x8000 : 0) |
    (color.book ? 0x4000 : 0) |
    (color.transparency !== null ? 0x2000 : 0);
  w.bs(raw);
  if (color.rgb !== null) w.bl(color.rgb);
  // ⚠ Nothing is written for `book`: §2.11 puts the AcDbColor handle in the
  // HANDLE stream. The flag costs a bit here and a handle there.
  if (color.transparency !== null) w.bl(color.transparency);
}

/**
 * §28's EED, written until a length of zero terminates it.
 *
 * ⚠ The terminator is a `BS 0`, which is the two bits `10` — not a zero byte
 * and not a zero short. It is the same `bs()` the lengths go through, so the
 * shortest-form rule covers it without a special case.
 */
function writeEed(w: DwgBitWriter, eed: readonly DwgWriteEed[]): void {
  for (const block of eed) {
    if (block.data.length === 0) {
      // ⛔ A zero-length block IS the terminator, so writing one would truncate
      // every block after it while producing a file that parses.
      throw new Error("an EED block with no data would terminate the EED list");
    }
    w.bs(block.data.length);
    w.handle(block.appHandleCode, block.appHandle);
    for (const byte of block.data) w.rc(byte);
  }
  w.bs(0);
}

/**
 * Writes §20.2's preamble and §20.4.1's common entity data — everything before
 * an entity's own fields.
 *
 * ⚠⚠ **The version gates here are copied from the READER, gate for gate**,
 * including the two places where the reader's gate does not match the
 * specification's wording:
 *
 * 1. §20.2 lists `RL : Size of object data in bits` under *"R2000+ Only"* and
 *    §20.1 gets it right — it is R2000–R2007. **Nothing is written here**, and
 *    on the reading side that was what made 10,094 of 10,094 handles match.
 * 2. The shadow byte and material flags are §20.4.1's R2007+ fields and are
 *    gated on `r2010Plus`. That WAS the reader's gate. It is wrong for an R2007
 *    file and right for everything in the corpus.
 *
 * ⚠⚠ **Since 2026-09-24 the reader splits these gates** (`dwgFormat` in
 * `dwg.ts`: R2007+ fields, R2010+ preamble) and reads the R2000–R2007 `RL`,
 * measured on the real 2007 drawing. **This writer's `false` branch is therefore
 * no longer the reader's inverse.** Draft writes R2010+ only, so the branch is
 * dead rather than wrong in use — `dwgEntityWriter.test.ts` pins the refusal.
 */
export function writeDwgCommon(
  w: DwgBitWriter,
  common: DwgWriteCommon,
  r2010Plus: boolean,
  r2013Plus: boolean,
): void {
  writeDwgObjectPreamble(w, common.preamble, common.type, r2010Plus);
  // ⚠ Code 0 — §2.13's *"soft owner"*-free form an entity uses for its own
  // handle. The reader REFUSES anything else, so writing anything else would
  // produce an object Draft cannot read back.
  w.handle(0, common.handle);
  writeEed(w, common.eed);

  // §20.2's graphic image, sized `BLL` on R2010+ and `RL` before it.
  w.b(common.graphics !== null ? 1 : 0);
  if (common.graphics !== null) {
    if (r2010Plus) w.bll(common.graphics.length);
    else w.rl(common.graphics.length);
    for (const byte of common.graphics) w.rc(byte);
  }

  w.bb(common.entmode);
  w.bl(common.reactors);
  w.b(common.xdicMissing ? 1 : 0);
  // ⚠ §20.4.1's `Nolinks` is NOT written: measured across three drawings, an
  // AC1032 file needs the xdic bit plus this one and an AC1024 file needs the
  // xdic bit alone. Same asymmetry the reader records.
  if (r2013Plus) w.b(common.hasDsBinaryData ? 1 : 0);
  writeEntityColor(w, common.color);
  w.bd(common.ltypeScale);
  w.bb(common.ltypeFlags);
  w.bb(common.plotstyleFlags);
  if (r2010Plus) {
    w.bb(common.materialFlags); // R2007+
    w.rc(common.shadowFlags); // R2007+
    for (const on of common.visualStyles) w.b(on ? 1 : 0); // R2010+
  }
  w.bs(common.invisibleRaw);
  w.rc(common.lineweight);
}

/**
 * Writes one LINE — §20.4.21, R2000+ form.
 *
 * ⛔⛔ **THE END POINT IS THREE `DD`s DEFAULTING TO THE START POINT'S
 * COMPONENTS, AND §2.9 PATCHES BYTES RATHER THAN MAGNITUDES.** That is why a
 * wall's second endpoint costs four bytes and not eight, and it is `dd()`'s
 * rule, not this function's: the code is chosen by which of the default's eight
 * bytes AGREE with the value's. **Two endpoints a millimetre apart can need all
 * eight bytes and two far apart can share an exponent** — a writer that picked
 * the code by closeness would put coordinates in the right region and the wrong
 * place, and a drawing full of those looks like a drawing.
 *
 * ⚠ The order is X, X', Y, Y', Z, Z' — each default IMMEDIATELY precedes the
 * value that defaults to it. Writing the start point as a `3RD` and then the
 * end as three `DD`s consumes the same bits in the same order only by accident
 * of there being three of each; it is not what §20.4.21 prescribes.
 */
export function writeDwgLine(
  w: DwgBitWriter,
  common: DwgWriteCommon,
  line: DwgWriteLine,
  r2010Plus: boolean,
  r2013Plus: boolean,
): void {
  if (common.type !== DWG_TYPE_LINE) {
    throw new Error(`writeDwgLine was handed type 0x${common.type.toString(16)}`);
  }
  if (line.zerosZ && (line.start[2] !== 0 || line.end[2] !== 0)) {
    throw new Error(
      `the "Z's are zero" flag would discard z=${line.start[2]}/${line.end[2]}`,
    );
  }
  writeDwgCommon(w, common, r2010Plus, r2013Plus);
  w.b(line.zerosZ ? 1 : 0);
  w.rd(line.start[0]);
  w.dd(line.end[0], line.start[0]);
  w.rd(line.start[1]);
  w.dd(line.end[1], line.start[1]);
  if (!line.zerosZ) {
    w.rd(line.start[2]);
    w.dd(line.end[2], line.start[2]);
  }
  w.bt(line.thickness);
  w.be(line.extrusion);
}

/**
 * Writes one ARC — §20.4.18.
 *
 * ⚠⚠ **The thickness and extrusion sit in the MIDDLE of the geometry**: centre,
 * radius, thickness, extrusion, and only then the two angles. LINE puts both
 * after its geometry and CIRCLE puts both at the end, so the habit does not
 * transfer. Writing the angles straight after the radius produces an arc whose
 * sweep is read out of the extrusion's bits.
 */
export function writeDwgArc(
  w: DwgBitWriter,
  common: DwgWriteCommon,
  arc: DwgWriteArc,
  r2010Plus: boolean,
  r2013Plus: boolean,
): void {
  if (common.type !== DWG_TYPE_ARC) {
    throw new Error(`writeDwgArc was handed type 0x${common.type.toString(16)}`);
  }
  writeDwgCommon(w, common, r2010Plus, r2013Plus);
  w.bd3(arc.center);
  w.bd(arc.radius);
  w.bt(arc.thickness);
  w.be(arc.extrusion);
  w.bd(arc.startAngle);
  w.bd(arc.endAngle);
}

/**
 * Writes one CIRCLE — §20.4.20.
 *
 * ⚠ Identical to {@link writeDwgArc} minus the two angles, and that is a fact
 * about these two prescriptions rather than a family rule: POINT puts its
 * thickness before its extrusion and then an angle, SOLID puts its thickness
 * FIRST, before any geometry, and ELLIPSE writes a plain `3BD` extrusion where
 * this writes a `BE`. **Nothing about one of these predicts the next**, which is
 * why they are separate functions rather than one parameterised by type.
 */
export function writeDwgCircle(
  w: DwgBitWriter,
  common: DwgWriteCommon,
  circle: DwgWriteCircle,
  r2010Plus: boolean,
  r2013Plus: boolean,
): void {
  if (common.type !== DWG_TYPE_CIRCLE) {
    throw new Error(`writeDwgCircle was handed type 0x${common.type.toString(16)}`);
  }
  writeDwgCommon(w, common, r2010Plus, r2013Plus);
  w.bd3(circle.center);
  w.bd(circle.radius);
  w.bt(circle.thickness);
  w.be(circle.extrusion);
}
