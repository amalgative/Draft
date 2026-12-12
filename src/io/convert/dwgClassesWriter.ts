/**
 * §5.8's `AcDb:Classes` section, WRITTEN — the exact inverse of
 * `readDwgClasses` in `dwg.ts`.
 *
 * ⚠⚠ **A writer needs fields the reader throws away.** `readDwgClasses` decodes
 * nine numbers per record and keeps four; it decodes three header longs and
 * keeps none; and it never looks at the last 33 bits of the stream, the padding,
 * the CRC or the closing sentinel at all. **Every one of those is a byte
 * the reference application's reader will see**, so all of them are parameters
 * here. See
 * {@link DwgClassRecord} and {@link DwgClassesSectionOptions} — that list IS the
 * writer's extra work, and nothing in the reader named it.
 *
 * ## ⛔⛔ WHAT WAS MEASURED, AND WHAT THE MEASUREMENT WAS AGAINST
 *
 * `dwgClassesWriter.test.ts` decodes the `AcDb:Classes` section of the three real
 * drawings, feeds the decoded values straight back in here, and compares the
 * **whole section, byte for byte, with what the drawings hold** — 262,322 bytes
 * across two generations, 857 class records, 2,571 unicode names. Nothing in
 * that comparison passes through Draft's judgement of what the bytes ought to
 * be.
 *
 * ▶ That matters because a round trip through `DwgBits` proves almost nothing
 * here: `BS 0` has three legal spellings, so a writer emitting a form no real
 * file contains still round-trips, and an encoder wrong in the same direction as
 * the decoder is invisible to a symmetric test by construction.
 *
 * ## ⚠⚠ THE HEADER IS NOT WHERE §5.8 SAYS, AND `rl1` IS NOT MEASURED FROM
 * ## WHERE IT LOOKS LIKE IT IS
 *
 * The reader already records that there are THREE `RL`s and not two. This adds
 * the half the reader never needed: **the first `RL` counts bytes from offset 24
 * — from the THIRD `RL`, not from itself and not from after the sentinel.**
 *
 * ```
 *   0 .. 15   start sentinel
 *  16 .. 19   RL  size of the class data area, in BYTES, counted from byte 24
 *  20 .. 23   RL  zero in all three drawings
 *  24 .. 27   RL  size of the class data area, in BITS, counted from bit 192   ┐
 *             BL  maximum class number                                         │
 *             B   1 in all three drawings                                      │ the
 *             ..  one record per class, §5.8's order, nine fields              │ area
 *             ..  three TU names per record, in record order                   │
 *             ..  §20.1's string-stream trailer — 33 bits, see below           │
 *             ..  padding to the byte boundary, with ONE bits                  ┘
 *             RS  CRC-16 over bytes 16 .. end of the area, seed 0xC0C1
 *             ..  end sentinel — the start sentinel bitwise NOT
 *             ..  8 zero bytes
 * ```
 *
 * ⚠ **Getting `rl1`'s origin wrong is invisible in a round trip and fatal in a
 * file.** Counting from byte 20 instead of 24 also "works": the area then ends
 * four bytes earlier, the reader still parses every class, and the CRC lands
 * four bytes before the closing sentinel where no reader will look for it.
 * The only thing that settles the origin is where the CRC actually sits, and the
 * only way to see that is to compare bytes.
 *
 * ## ⛔⛔ THE 33 BITS NOTHING IN DRAFT HAD EVER READ
 *
 * Between the last name and the padding sit 33 bits that `readDwgClasses` walks
 * past because it reads the names FORWARD. They are §20.1's string-stream
 * trailer — the same `[RS hi][RS lo | 0x8000][B 1]` that `readDwgStringStream`
 * locates backwards inside an object — and the size they encode is the length of
 * the name stream in bits:
 *
 * | drawing | trailer bits | decodes to | measured name-stream length |
 * |---|---|---|---|
 * | `basement.dwg` | `0x0014`, `0xD802`, `1` | 677,890 | 677,890 |
 * | `6200-004 GUEST ROOM.dwg` | `0x0014`, `0xC94A`, `1` | 674,122 | 674,122 |
 * | `Amalagtive_template.dwt` | `0x0014`, `0xD802`, `1` | 677,890 | 677,890 |
 *
 * ⚠⚠ **The reader's own note says §20.1's backwards mechanism "does NOT apply
 * here" — and that is true of how the NAMES are found and false of what the
 * section CONTAINS.** Reading forward is right and cheaper; it also meant this
 * trailer was never decoded, and a writer that omitted it would produce a
 * section 33 bits short with a correct-looking class list in it.
 *
 * ## ⚠ The padding is ONE bits, which is the rule no reasoning would produce
 *
 * Three, seven and three bits of padding in the three drawings, every one of
 * them set. A writer that zero-padded — the obvious choice, and what
 * `DwgBitWriter.bytes()` does on its own — differs from the real files in
 * exactly one byte per section and passes every round trip.
 */

import type { DwgClass } from "./dwg";
import { DwgBitWriter } from "./dwgBitWriter";
import { writeDwgTu } from "./dwgStringStream";
import { dwgCrc16 } from "./dwgObjectCrc";

/**
 * One class row, with the five per-record fields `readDwgClasses` decodes and
 * discards.
 *
 * ⚠⚠ **All five are REQUIRED, and four of them are not derivable.** `unknown1`
 * and `unknown2` are zero in all 857 records to hand, but `numObjects`,
 * `dwgVersion` and `maintenanceVersion` vary per record and per drawing —
 * `numObjects` runs 0..272 and `maintenanceVersion` takes thirteen distinct
 * values in `basement.dwg` alone. **Defaulting them to zero produces a section
 * that reads back identically through `readDwgClasses` and differs from the
 * real files' bytes in most of its records**, which is why there is no default.
 */
export interface DwgClassRecord extends DwgClass {
  /** §5.8: *"number of objects created of this type"*. 0..272 in the corpus. */
  numObjects: number;
  /** §5.8's DWG version. 0, and 20..33, in the corpus. */
  dwgVersion: number;
  /** §5.8's maintenance release version. 0..377 in the corpus. */
  maintenanceVersion: number;
  /** §5.8: unknown. ⚠ Zero in all 857 records measured — not known to be fixed. */
  unknown1: number;
  /** §5.8: unknown, *"normally 0"*. ⚠ Zero in all 857 records measured. */
  unknown2: number;
}

/**
 * The header and trailer values `readDwgClasses` steps over.
 *
 * ⚠ The defaults are what all three drawings contain. They are defaults because
 * they were measured to be constant across the corpus, **not** because anything
 * says they must be — unlike {@link DwgClassRecord}'s five, which vary and so
 * cannot have one.
 */
export interface DwgClassesSectionOptions {
  /**
   * The second `RL`, which §5.8 does not list. ⚠ Zero in all three drawings.
   */
  unknownLong?: number;
  /**
   * The `B` that follows the maximum class number. ⚠ 1 in all three drawings.
   */
  headerFlag?: boolean;
  /**
   * Zero bytes after the closing sentinel. ⚠ **Exactly 8 in all three drawings**,
   * and inside the length the section map declares — so they are the section's,
   * not the page's padding. What they mean is not known.
   */
  trailingZeroBytes?: number;
}

/** §5.8's opening sentinel. ⚠ Byte-for-byte the reader's `DWG_CLASSES_SENTINEL`. */
const START_SENTINEL = Uint8Array.of(
  0x8d, 0xa1, 0xc4, 0xb8, 0xc4, 0xa9, 0xf8, 0xc5, 0xc0, 0xdc, 0xf4, 0x5f, 0xe7, 0xcf, 0xb6, 0x8a,
);

/**
 * The closing sentinel — the opening one bitwise NOT.
 *
 * ⚠ Derived rather than transcribed, because a transcription is a second place
 * for a typo to live and the relationship is the thing that is actually true.
 * The test asserts the literal bytes against the real files anyway.
 */
const END_SENTINEL = START_SENTINEL.map((b) => ~b & 0xff);

/** Where the class data area begins — after the sentinel and the first two `RL`s. */
const AREA_AT = 24;

/**
 * ⚠⚠ §5.8's class numbers are CONSECUTIVE FROM 500, and the section stores only
 * the maximum. A gap would be written out as a shorter list with a higher
 * maximum, and the reader — Draft's and any other alike — would silently assign
 * every name after the gap to the wrong type code.
 */
const FIRST_CLASS_NUMBER = 500;

/**
 * CRC-16/ARC over `bytes`, seeded — §5's section checksum.
 *
 * ⚠⚠ **The seed and the range were both brute-forced against the real files,
 * not assumed.** Searching all 65,536 seeds over four candidate ranges leaves
 * exactly one that satisfies all three drawings: **seed `0xC0C1`, over bytes 16
 * through the last byte of the class data area** — the three `RL`s and the area,
 * and neither sentinel. Stored little-endian.
 *
 * ⚠ A second solution exists — seed `0x1A95` over bytes 0 onward — and it is the
 * same function with the fixed sentinel folded into the seed. `0xC0C1` is the
 * seed §5 states, so that is the reading kept.
 */
/**
 * ⚠⚠ **Consolidated 2026-09-18.** This file had its own private copy, written
 * concurrently by a different session against the same specification paragraph.
 * The two were behaviourally IDENTICAL — verified before merging, not assumed —
 * and a duplicate is a place where a fix lands in one copy and not the other.
 */
export function dwgSectionCrc(bytes: Uint8Array, seed = 0xc0c1): number {
  return dwgCrc16(seed, bytes);
}

/**
 * `TU` — a unicode string: a `BS` code-unit count, then two bytes per unit,
 * little-endian. The inverse of `DwgBits.tu()`.
 *
 * ⚠⚠ **This is not on `DwgBitWriter` on purpose.** `TU` is not a primitive a
 * caller can use where the field appears: R2007+ puts every one of them in a
 * separate string stream whose position only the section knows. Putting it
 * beside `bs()` would invite exactly the mistake §5.8's reader made first — nine
 * records of drift, because the names were written where the field is listed.
 *
 * ⚠ **Code UNITS, not code points.** `String.prototype.length` and
 * `charCodeAt` both count UTF-16 units, which is what `TU` stores, so an
 * astral character occupies two units and its surrogates are written unchanged.
 * Counting code points would write a length one short of the bytes that follow.
 */

/**
 * §20.1's string-stream trailer, written forwards.
 *
 * `readDwgStringStream` finds it backwards from the end: one bit, then the low
 * short 17 bits back, then — only if `0x8000` is set — a high short 16 bits
 * before that, with the stream starting `size` bits before the HIGH short. So
 * the order on the wire is high short, low short, flag bit, and a writer that
 * emitted them in reading order would place the stream 16 bits out.
 *
 * ⚠⚠ **Only the two-short form is witnessed.** All three drawings carry name
 * streams of 674,122 and 677,890 bits, both far above `0x7FFF`. The one-short
 * branch below is §20.1's prose and Draft's own reader read backwards; **no real
 * file to hand exercises it**, and a class list small enough to would have to
 * hold under about 400 names.
 */
function writeStringStreamTrailer(w: DwgBitWriter, streamBits: number): void {
  if (streamBits > 0x7fff) {
    // ⚠ `DwgBitWriter.rs()` MASKS to 16 bits, so a high short above 0xFFFF
    // would be written truncated and read back as a stream a gigabit short —
    // a plausible number in a section that still parses. Refused instead.
    if (streamBits >>> 15 > 0xffff) {
      throw new Error(`name stream of ${streamBits} bits exceeds the size field's range`);
    }
    w.rs(streamBits >>> 15);
    w.rs((streamBits & 0x7fff) | 0x8000);
  } else {
    w.rs(streamBits);
  }
  w.b(1);
}

/**
 * Writes §5.8's `AcDb:Classes` section for `rows`.
 *
 * `rows` must be the whole list, in class-number order, numbered consecutively
 * from 500 — see {@link FIRST_CLASS_NUMBER}. The returned bytes are the complete
 * section, sentinel to trailing padding, ready to be the payload of an
 * `AcDb:Classes` section page.
 *
 * ⚠ **It does not compress.** §4.7 compression is a property of the page the
 * section is written into, not of the section, and `compressDwgType2` is the
 * tool for that at the point where pages are built.
 */
export function writeDwgClasses(
  rows: readonly DwgClassRecord[],
  options: DwgClassesSectionOptions = {},
): Uint8Array {
  const { unknownLong = 0, headerFlag = true, trailingZeroBytes = 8 } = options;

  for (let i = 0; i < rows.length; i++) {
    const expected = FIRST_CLASS_NUMBER + i;
    if (rows[i]!.number !== expected) {
      throw new Error(
        `class numbers must run consecutively from ${FIRST_CLASS_NUMBER}: ` +
          `row ${i} is ${rows[i]!.number}, expected ${expected}`,
      );
    }
  }
  if (trailingZeroBytes < 0) throw new Error("trailingZeroBytes cannot be negative");

  /**
   * ⚠ The body begins at bit 32 of the area — a whole number of BYTES in — so
   * building it from bit 0 and prepending the `RL` afterwards packs identically.
   * That is only true because 32 is a multiple of 8; it would be a silent
   * one-off bit shift for any other offset.
   */
  const body = new DwgBitWriter();
  body.bl(rows.length === 0 ? FIRST_CLASS_NUMBER - 1 : rows[rows.length - 1]!.number);
  body.b(headerFlag ? 1 : 0);

  for (const row of rows) {
    // ⚠ §5.8's order, and the reader's. Swapping `proxyFlags` and `itemClassId`
    // — both `BS`, both small — re-reads perfectly and names every entity an
    // object.
    body.bs(row.number);
    body.bs(row.proxyFlags);
    body.b(row.wasAZombie ? 1 : 0);
    body.bs(row.itemClassId);
    body.bl(row.numObjects);
    body.bl(row.dwgVersion);
    body.bl(row.maintenanceVersion);
    body.bl(row.unknown1);
    body.bl(row.unknown2);
  }

  /** ⚠ The name stream starts exactly where the records stop — no alignment. */
  const streamStart = body.position;
  for (const row of rows) {
    // ⚠⚠ Application, C++ class, DXF name — three strings per row, all three
    // plausible in any order. `AcDbLayout` and `LAYOUT` swapped is a class list
    // that passes every structural check and resolves nothing.
    writeDwgTu(body, row.appName);
    writeDwgTu(body, row.cppClassName);
    writeDwgTu(body, row.dxfName);
  }
  writeStringStreamTrailer(body, body.position - streamStart);

  /** ⚠ 32 for the `RL` the body is written after. This is the third `RL`. */
  const areaBits = 32 + body.position;
  // ⚠⚠ ONE bits, not zero. Measured in all three drawings; see the file note.
  while (body.position % 8 !== 0) body.b(1);
  const bodyBytes = body.bytes();
  const areaBytes = 4 + bodyBytes.length;

  const out = new Uint8Array(
    AREA_AT + areaBytes + 2 + END_SENTINEL.length + trailingZeroBytes,
  );
  out.set(START_SENTINEL, 0);
  const head = new DwgBitWriter();
  head.rl(areaBytes);
  head.rl(unknownLong);
  head.rl(areaBits);
  out.set(head.bytes(), START_SENTINEL.length);
  out.set(bodyBytes, AREA_AT + 4);

  // ⚠ From byte 16 — the three `RL`s and the area, and NEITHER sentinel.
  const crc = dwgSectionCrc(out.subarray(START_SENTINEL.length, AREA_AT + areaBytes));
  const tail = new DwgBitWriter();
  tail.rs(crc);
  out.set(tail.bytes(), AREA_AT + areaBytes);
  out.set(END_SENTINEL, AREA_AT + areaBytes + 2);
  // ⚠ The trailing zeros are already zero; the array was allocated zeroed.
  return out;
}
