/**
 * The nine small data sections of a DWG, READ and WRITTEN.
 *
 * ⚠⚠ **`docs/formats/DWG_WRITER_GAPS.md` §5 counts eleven sections the reader has never
 * parsed at all.** `AcDb:Header`, `AcDb:Classes` and `AcDb:Handles` are written
 * elsewhere. This file is nine of the remaining eleven:
 *
 * | section | files that carry one | bytes | re-encoded byte-identically |
 * |---|---:|---:|---|
 * | `AcDb:AuxHeader` | 21 | 2,595 | **21 of 21** |
 * | `AcDb:SummaryInfo` | 6 | 464 | **6 of 6** |
 * | `AcDb:AppInfo` | 21 | 9,112 | **21 of 21** |
 * | `AcDb:AppInfoHistory` | 21 | 17,818 | **21 of 21** |
 * | `AcDb:FileDepList` | 18 | 15,412 | **18 of 18** |
 * | `AcDb:ObjFreeSpace` | 21 | 1,869 | **21 of 21** |
 * | `AcDb:Template` | 21 | 164 | **21 of 21** |
 * | `AcDb:RevHistory` | 21 | 336 | **21 of 21** |
 * | `AcDb:Preview` | 21 | 60,438 | **21 of 21** |
 *
 * **171 section instances, 108,208 bytes, every one of them reproduced exactly.**
 * The corpus is the 21 `.dwg`/`.dwt` files on this machine — AC1024 ×1,
 * AC1027 ×18, AC1032 ×2 — and it is not in the repository. The committed
 * fixture carries a chosen subset; see `dwgSmallSections.test.ts` for which, and
 * why those.
 *
 * ## ⛔⛔ THE TWO THIS FILE DOES NOT WRITE, AND WHY
 *
 * **`AcDb:Security`** — **not one of the 21 files contains it.** §19 of the
 * specification gives a layout, and the section exists only in a
 * password-protected drawing, which Draft cannot produce. There is no oracle at
 * all: a writer here could only be checked against itself. Not written.
 *
 * **`AcDb:AcDsPrototype_1b`** — present in 20 of the 21, 6,400 to 33,536 bytes,
 * and it is **not a small section**. It is a nested data store with its own
 * allocator: a 0x80-byte file header, then file segments carrying a `0xd5ac`
 * signature, a six-byte name and their own index. ⚠⚠ **16 of the 20 tile
 * linearly from the file header to the end and would round-trip through a walk
 * that assumed nothing else. The other four do not** — they carry `freesp` and
 * `prvsav` segments the specification does not name, segment-index entry counts
 * up to 1,662 against 7 actual segments, and a segment index that is not the
 * first segment. A layout-only writer would score **16 of 20 and be wrong about
 * the part that decides the file**, which is the shape `docs/formats/DWG_WRITER_GAPS.md`
 * warns about in its own opening. Not written; measured and left.
 *
 * ## ⚠⚠ ORACLES OUTSIDE THE ROUND TRIP
 *
 * Reader and writer here share one description of each layout, so a field
 * decoded at the wrong offset and re-encoded at the same wrong offset cancels.
 * **Five checks do not pass through that description**, and each is a measured
 * number rather than an argument:
 *
 * | check | what it is blind to | measured |
 * |---|---|---|
 * | `AcDb:AuxHeader`'s update date equals `AcDb:ObjFreeSpace`'s | nothing else in either section | **21 of 21** |
 * | `AcDb:SummaryInfo`'s created/modified equal `AcDb:AuxHeader`'s | the eight strings before them | **6 of 6** |
 * | `AcDb:AuxHeader`'s version equals the FILE HEADER's byte at 0x11 | everything after byte 4 | **21 of 21** |
 * | `AcDb:Preview`'s image offsets are the FILE HEADER's preview offset plus the table | the image bytes | **21 of 21** |
 * | the DXF twin's `$LASTSAVEDBY`, `$TDCREATE`, `$MEASUREMENT` | everything untwinned | **3 pairs** |
 *
 * ⚠ The file-header byte at 0x11 and the preview offset are **read by nothing
 * in Draft** — `docs/formats/DWG_WRITER_GAPS.md` §2.3 lists 0x11 among the hundred unread
 * bytes of the file header. They are values the original writer put in a
 * different part of the file, so they cannot agree with a mis-walked section by
 * construction.
 *
 * ⚠⚠ **The preview oracle needed a file to have teeth.** The image offset is
 * the section's own file address plus 39, and that address is **288 in fifteen
 * files and 448 in five** — two constants a wrong formula could match. The
 * twenty-first file, `title blocks/X-TBLK-24x36.dwg`, puts it at **109,056**,
 * and that one file is what turns a coincidence into a derivation. The short and
 * odd files are the evidence; the typical ones are not.
 *
 * ## ⚠⚠ THE SPLIT, MEASURED BY MUTATION — 18 MUTANTS, THREE INSTRUMENTS
 *
 * The three were run separately so that each mutant names which instrument saw
 * it: the committed fixture test, a whole-corpus round trip over all 21 files,
 * and the external oracles alone with no round trip at all.
 *
 * | | fixture | 21-file round trip | external oracles |
 * |---|---|---|---|
 * | 14 writer-side mutants | killed **10** | killed **10** | killed **0** |
 * | 4 reader-side mutants, read and write moved together | killed **4** | killed **1** | killed **4** |
 *
 * ⚠⚠ **A round trip over the entire corpus is blind to three of the four
 * reader-side mutants**, and that is not a weakness of the corpus — it is
 * arithmetic. Swap the AuxHeader's created and updated dates in the reader and
 * the writer at once and every one of 108,208 bytes still matches. Only the
 * sections that repeat the same date say otherwise.
 *
 * ⚠ **And each external oracle has its own blind spot, with a count:**
 *
 * - the file-header version byte is blind wherever the section's first and third
 *   version fields agree — **17 of 21 files**. Four distinguish them, and all
 *   four are in the committed fixture;
 * - `$LASTSAVEDBY` places one of `AcDb:SummaryInfo`'s eight strings. The other
 *   seven are empty in every file, so **21 of the 28 pairs per file are
 *   indistinguishable by any byte comparison** and by the twin too;
 * - three writer-side mutants survive everything — the revision history's four
 *   words, the free-space value count and the template's measurement. All three
 *   are **constant in 21 files**, so no oracle that exists can tell a carried
 *   value from a hardcoded one. Named rather than counted as covered.
 *
 * ## ⚠ WHERE THE SPECIFICATION AND THE FILES DISAGREE
 *
 * Four of its statements do not survive contact with a real R2010+ file:
 *
 * | the document says | the files say |
 * |---|---|
 * | `AcDb:Template`'s length field is *"always 0"* | **1** in 20 files and **20** in the template — it counts UTF-16 code units INCLUDING the terminator |
 * | `AcDb:SummaryInfo` strings are bytes | UTF-16 from R2007, length in code units including the terminator |
 * | `AcDb:Preview` image codes are 1, 2 and 3 | **code 6 in 20 of 21** — a PNG, ending `IEND`; only the AC1024 file writes code 2 |
 * | R2018 adds *"RS 0, RS 0, RS 0"* to `AcDb:AuxHeader` | the six extra bytes are at the FRONT — see {@link DwgAuxHeader} |
 */
import { DwgBitWriter } from "./dwgBitWriter";

/** The nine this file covers, in the order the section map lists them. */
export const DWG_SMALL_SECTION_NAMES = [
  "AcDb:AuxHeader",
  "AcDb:SummaryInfo",
  "AcDb:AppInfo",
  "AcDb:AppInfoHistory",
  "AcDb:FileDepList",
  "AcDb:ObjFreeSpace",
  "AcDb:Template",
  "AcDb:RevHistory",
  "AcDb:Preview",
] as const;

/**
 * The two §5 names this file deliberately does not write.
 *
 * ⚠ Exported so a caller can ASK rather than discover. A container that writes
 * everything it can find needs to know these are absences by decision, not by
 * oversight; the reasons are at the top of this file.
 */
export const DWG_SMALL_SECTIONS_NOT_WRITTEN = ["AcDb:Security", "AcDb:AcDsPrototype_1b"] as const;

/** 2^53 − 1. A 64-bit field wider than this is refused rather than rounded. */
const MAX_EXACT = Number.MAX_SAFE_INTEGER;

/**
 * A byte-stream cursor. ⚠ These sections are **bytes, not bits** — there is no
 * `BS`, no `BD` and no string stream anywhere in the nine, which is why
 * `dwgBits.ts` is not the reader here and `writeDwgTu` is not the writer.
 */
class ByteReader {
  private readonly view: DataView;
  at = 0;

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get remaining(): number {
    return this.bytes.length - this.at;
  }

  private need(n: number, what: string): void {
    if (this.at + n > this.bytes.length) {
      throw new Error(`${what} needs ${n} bytes at ${this.at} of ${this.bytes.length}`);
    }
  }

  rc(): number {
    this.need(1, "RC");
    return this.bytes[this.at++];
  }

  rs(): number {
    this.need(2, "RS");
    const v = this.view.getUint16(this.at, true);
    this.at += 2;
    return v;
  }

  rl(): number {
    this.need(4, "RL");
    const v = this.view.getUint32(this.at, true);
    this.at += 4;
    return v;
  }

  /** A 64-bit little-endian value. ⚠ Refuses rather than silently rounding. */
  rll(): number {
    this.need(8, "RLL");
    const v = this.view.getBigUint64(this.at, true);
    this.at += 8;
    if (v > BigInt(MAX_EXACT)) throw new Error(`64-bit value ${v} is wider than an exact integer`);
    return Number(v);
  }

  /** `TD` — a Julian day number and the milliseconds into that day. */
  td(): DwgJulianDate {
    return { day: this.rl(), milliseconds: this.rl() };
  }

  /**
   * A UTF-16 string behind a 16-bit count.
   *
   * ⚠⚠ **The count is in CODE UNITS and it INCLUDES the terminating NUL**, which
   * is why an empty string costs four bytes and not two. The specification's
   * "2+n" and "0-terminated" are both true and neither says which; the files
   * say: `01 00 00 00` is the empty string, 21 of 21.
   */
  tu(): string {
    const units = this.rs();
    if (units === 0) throw new Error("a counted string must include its terminator");
    this.need(2 * units, "TU");
    let out = "";
    for (let k = 0; k < units - 1; k++) out += String.fromCharCode(this.view.getUint16(this.at + 2 * k, true));
    const terminator = this.view.getUint16(this.at + 2 * (units - 1), true);
    if (terminator !== 0) throw new Error(`a counted string of ${units} did not end in a terminator`);
    this.at += 2 * units;
    return out;
  }

  /**
   * A UTF-16 string behind a 32-bit BYTE count, with NO terminator.
   *
   * ⚠ `AcDb:FileDepList` alone uses this form, and it is the other way round
   * from {@link tu} in both respects. A reader that shared one helper between
   * them would be off by one character and two bytes on every string.
   */
  s32(): string {
    const bytes = this.rl();
    if (bytes % 2 !== 0) throw new Error(`a 32-bit counted string of ${bytes} bytes is not whole characters`);
    this.need(bytes, "string32");
    let out = "";
    for (let k = 0; k < bytes / 2; k++) out += String.fromCharCode(this.view.getUint16(this.at + 2 * k, true));
    this.at += bytes;
    return out;
  }

  raw(n: number): Uint8Array {
    this.need(n, "raw");
    const out = this.bytes.slice(this.at, this.at + n);
    this.at += n;
    return out;
  }
}

/** ⚠ Every write here is byte-aligned, so `bytes()` is the section exactly. */
class ByteWriter {
  readonly w = new DwgBitWriter();

  rc(v: number): void {
    this.w.rc(v);
  }

  rs(v: number): void {
    this.w.rs(v);
  }

  rl(v: number): void {
    this.w.rl(v);
  }

  /** ⚠ Two longs rather than a `BigInt`, the same as `dwgContainer.ts` does. */
  rll(v: number): void {
    if (!Number.isInteger(v) || v < 0 || v > MAX_EXACT) {
      throw new Error(`a 64-bit field cannot hold ${v}`);
    }
    this.w.rl(v % 0x100000000);
    this.w.rl(Math.floor(v / 0x100000000));
  }

  td(v: DwgJulianDate): void {
    this.w.rl(v.day);
    this.w.rl(v.milliseconds);
  }

  tu(value: string): void {
    this.w.rs(value.length + 1);
    for (let k = 0; k < value.length; k++) this.w.rs(value.charCodeAt(k));
    this.w.rs(0);
  }

  s32(value: string): void {
    this.w.rl(2 * value.length);
    for (let k = 0; k < value.length; k++) this.w.rs(value.charCodeAt(k));
  }

  raw(bytes: Uint8Array): void {
    for (const byte of bytes) this.w.rc(byte);
  }

  bytes(): Uint8Array {
    return this.w.bytes();
  }
}

/**
 * A `TD` — the Julian day number and the milliseconds elapsed inside it.
 *
 * ⚠ Kept as the two integers the file stores rather than a `Date`. The
 * conversion is lossy in both directions and the two halves are separately
 * checkable: the day agrees with the DXF twin's `$TDCREATE` to the day in the
 * two twinned pairs that are the same drawing, while the fractions differ by
 * exactly 7 and 8 hours — the drawings are Pacific and one twin was exported
 * under daylight time. A `Date` would have folded that into a wrong instant.
 */
export interface DwgJulianDate {
  day: number;
  milliseconds: number;
}

// ---------------------------------------------------------------------------
// AcDb:AuxHeader — §27
// ---------------------------------------------------------------------------

/** §27's table, and it is the version field, not the file's `AC10xx` string. */
export const DWG_AUX_VERSION_CODES: Readonly<Record<string, number>> = {
  AC1015: 23,
  AC1018: 25,
  AC1021: 27,
  AC1024: 29,
  AC1027: 31,
  AC1032: 33,
};

/** The narrow form, R2010 and R2013. Measured on 19 files. */
export const DWG_AUX_HEADER_NARROW_BYTES = 123;
/** The wide form, R2018. Measured on 2 files. */
export const DWG_AUX_HEADER_WIDE_BYTES = 129;

/**
 * ⚠⚠ **The R2018 form is six bytes longer, and the six are NOT at the end.**
 *
 * §27 closes with *"R2018+: RS 0, RS 0, RS 0"*, which accounts for the six bytes
 * arithmetically and for nothing else. What the two AC1032 files actually hold
 * is a **32-bit maintenance version in each of its three places** — the one
 * after the version, and the two in the repeated version/maintenance pairs.
 *
 * Three measurements choose between the two readings, and they all choose the
 * same one:
 *
 * 1. under the trailing-zeros reading the repeated pairs decode as
 *    version 22 / maintenance 46, then version **0** / maintenance **22** — the
 *    pair contradicts itself; under this one both pairs are 22 / 46, and the
 *    leading pair agrees;
 * 2. the four version words that follow read `04 00 65 05 …` here, the same two
 *    leading values as all nineteen narrow files; under the other reading they
 *    start at the maintenance version and match nothing;
 * 3. the number of saves appears twice in the section, and under this reading
 *    the two agree (**676** in `basement.dwg`); under the other the first is
 *    44,302,336.
 *
 * ⚠ The wide form appears **exactly when the file is AC1032 — 21 of 21** — and
 * not when the *section's own* version field says 33: `AMALGATIVE DETAIL
 * layers.dwg` is an AC1027 file whose AuxHeader reports version 33 and is 123
 * bytes long. The gate is the file, not the field.
 */
export interface DwgAuxHeader {
  /** True for the 129-byte R2018 form. */
  wide: boolean;
  /** `ff 77 01` in §27. ⚠ The files hold `ff 77 01`, `ff 77 00` and `ff 88 01`. */
  signature: readonly [number, number, number];
  version: number;
  maintenance: number;
  saves: number;
  /** §27: `-1`. `0xffffffff` in 21 of 21. */
  minusOne: number;
  savesPart1: number;
  savesPart2: number;
  unknown: number;
  version2: number;
  maintenance2: number;
  version3: number;
  maintenance3: number;
  /**
   * §27's `0x0005`, `0x0893`, `0x0005`, `0x0893`.
   *
   * ⚠ Not one file holds those. Twelve hold four zeros; the rest open
   * `0x0004 0x0565`. Carried as data.
   */
  constants: readonly [number, number, number, number];
  zero: number;
  /** §27: `0x0001`. **3 in 19 files, 1 in one, 0 in one.** */
  one: number;
  /** §27: five `RL` zeros. Two of the five are not zero in any file. */
  words: readonly number[];
  created: DwgJulianDate;
  updated: DwgJulianDate;
  handseed: number;
  educationalPlotStamp: number;
  zero2: number;
  savesDelta: number;
  /** §27's eight trailing `RL`s. One of them repeats {@link saves}. */
  tail: readonly number[];
}

/** Whether a version string takes the 129-byte AuxHeader. ⚠ Refuses the unmeasured. */
export function dwgAuxHeaderIsWide(version: string): boolean {
  if (version === "AC1032") return true;
  if (version === "AC1024" || version === "AC1027") return false;
  throw new Error(`no AuxHeader width has been measured for ${version}`);
}

export function readDwgAuxHeaderSection(bytes: Uint8Array, version: string): DwgAuxHeader {
  const wide = dwgAuxHeaderIsWide(version);
  const expected = wide ? DWG_AUX_HEADER_WIDE_BYTES : DWG_AUX_HEADER_NARROW_BYTES;
  if (bytes.length !== expected) {
    // ⚠ Not a tolerance check. The width is claimed by the version string and
    // the length is stated by the container; if they disagree, one of the two
    // is wrong and continuing would decode every field past the first at the
    // wrong offset while producing entirely plausible numbers.
    throw new Error(`${version} wants an AuxHeader of ${expected} bytes, not ${bytes.length}`);
  }
  const r = new ByteReader(bytes);
  const maintenance = (): number => (wide ? r.rl() : r.rs());
  const aux: DwgAuxHeader = {
    wide,
    signature: [r.rc(), r.rc(), r.rc()],
    version: r.rs(),
    maintenance: maintenance(),
    saves: r.rl(),
    minusOne: r.rl(),
    savesPart1: r.rs(),
    savesPart2: r.rs(),
    unknown: r.rl(),
    version2: r.rs(),
    maintenance2: maintenance(),
    version3: r.rs(),
    maintenance3: maintenance(),
    constants: [r.rs(), r.rs(), r.rs(), r.rs()],
    zero: r.rs(),
    one: r.rs(),
    words: [r.rl(), r.rl(), r.rl(), r.rl(), r.rl()],
    created: r.td(),
    updated: r.td(),
    handseed: r.rl(),
    educationalPlotStamp: r.rl(),
    zero2: r.rs(),
    savesDelta: r.rs(),
    tail: [r.rl(), r.rl(), r.rl(), r.rl(), r.rl(), r.rl(), r.rl(), r.rl()],
  };
  if (r.remaining !== 0) throw new Error(`${r.remaining} bytes left after the AuxHeader`);
  return aux;
}

export function writeDwgAuxHeaderSection(aux: DwgAuxHeader): Uint8Array {
  if (aux.words.length !== 5) throw new Error(`an AuxHeader carries five words, not ${aux.words.length}`);
  if (aux.tail.length !== 8) throw new Error(`an AuxHeader carries eight trailing words, not ${aux.tail.length}`);
  const w = new ByteWriter();
  const maintenance = (v: number): void => (aux.wide ? w.rl(v) : w.rs(v));
  for (const byte of aux.signature) w.rc(byte);
  w.rs(aux.version);
  maintenance(aux.maintenance);
  w.rl(aux.saves);
  w.rl(aux.minusOne);
  w.rs(aux.savesPart1);
  w.rs(aux.savesPart2);
  w.rl(aux.unknown);
  w.rs(aux.version2);
  maintenance(aux.maintenance2);
  w.rs(aux.version3);
  maintenance(aux.maintenance3);
  for (const value of aux.constants) w.rs(value);
  w.rs(aux.zero);
  w.rs(aux.one);
  for (const value of aux.words) w.rl(value);
  w.td(aux.created);
  w.td(aux.updated);
  w.rl(aux.handseed);
  w.rl(aux.educationalPlotStamp);
  w.rs(aux.zero2);
  w.rs(aux.savesDelta);
  for (const value of aux.tail) w.rl(value);
  return w.bytes();
}

// ---------------------------------------------------------------------------
// AcDb:SummaryInfo — §13
// ---------------------------------------------------------------------------

/**
 * §13's eight strings, in order.
 *
 * ⚠ The order is checkable from outside: `basement.dwg` holds a user name in the
 * sixth, and its DXF twin's `$LASTSAVEDBY` is that name — 3 twinned pairs agree.
 * That is the one thing a byte comparison cannot establish, because two adjacent
 * empty strings swapped re-encode identically.
 */
export const DWG_SUMMARY_INFO_FIELDS = [
  "title",
  "subject",
  "author",
  "keywords",
  "comments",
  "lastSavedBy",
  "revisionNumber",
  "hyperlinkBase",
] as const;

export type DwgSummaryInfoField = (typeof DWG_SUMMARY_INFO_FIELDS)[number];

export interface DwgSummaryInfo extends Record<DwgSummaryInfoField, string> {
  /**
   * §13: the total editing time, which the specification says is written as
   * two zero `Int32`s.
   *
   * ⚠ Not zero in any of the six. It carries the same day-and-milliseconds
   * shape as the two dates below — `basement.dwg` holds 1 day and 35,970,880 ms
   * — so it is a DURATION in the `TD` encoding, not two unknown longs.
   */
  editingTime: DwgJulianDate;
  created: DwgJulianDate;
  updated: DwgJulianDate;
  /** Key/value pairs. ⚠ Empty in all six; the count field is still written. */
  properties: readonly (readonly [string, string])[];
  unknown1: number;
  unknown2: number;
}

export function readDwgSummaryInfoSection(bytes: Uint8Array): DwgSummaryInfo {
  const r = new ByteReader(bytes);
  const strings: Record<string, string> = {};
  for (const field of DWG_SUMMARY_INFO_FIELDS) strings[field] = r.tu();
  const editingTime = r.td();
  const created = r.td();
  const updated = r.td();
  const count = r.rs();
  const properties: [string, string][] = [];
  for (let k = 0; k < count; k++) properties.push([r.tu(), r.tu()]);
  const summary = {
    ...(strings as Record<DwgSummaryInfoField, string>),
    editingTime,
    created,
    updated,
    properties,
    unknown1: r.rl(),
    unknown2: r.rl(),
  };
  if (r.remaining !== 0) throw new Error(`${r.remaining} bytes left after the summary`);
  return summary;
}

export function writeDwgSummaryInfoSection(summary: DwgSummaryInfo): Uint8Array {
  const w = new ByteWriter();
  for (const field of DWG_SUMMARY_INFO_FIELDS) w.tu(summary[field]);
  w.td(summary.editingTime);
  w.td(summary.created);
  w.td(summary.updated);
  w.rs(summary.properties.length);
  for (const [key, value] of summary.properties) {
    w.tu(key);
    w.tu(value);
  }
  w.rl(summary.unknown1);
  w.rl(summary.unknown2);
  return w.bytes();
}

// ---------------------------------------------------------------------------
// AcDb:AppInfo and AcDb:AppInfoHistory — §16, and one the document does not name
// ---------------------------------------------------------------------------

/**
 * The 32 bytes `AcDb:AppInfoHistory` opens with, and `AcDb:AppInfo` does not.
 *
 * ⚠⚠ **Identical in 21 of 21 files** — say "constant in 21 files", not
 * "always". It is two 16-byte values of the same shape as the per-entry
 * checksums below, and nothing here knows what either hashes.
 */
export const DWG_APP_INFO_HISTORY_PREFIX: Uint8Array = new Uint8Array([
  0x53, 0xde, 0x38, 0x1d, 0xec, 0x43, 0x21, 0xca, 0x96, 0x19, 0xe1, 0xe2, 0x17, 0x1a, 0x2a, 0x67, 0x3b, 0xd9, 0x7f,
  0xf7, 0x3c, 0xbb, 0xce, 0x08, 0xa0, 0x53, 0xd8, 0xed, 0xd2, 0x8d, 0xc5, 0xc7,
]);

/** One entry: sixteen bytes §16 calls a checksum, then the string it covers. */
export interface DwgAppInfoEntry {
  checksum: Uint8Array;
  value: string;
}

/**
 * §16.2's R21–R27 layout — and `AcDb:AppInfoHistory`, which §16 does not mention
 * at all and which turns out to be the same layout behind a 32-byte prefix.
 *
 * ⚠⚠ **§16.2 writes out a fixed sequence — version, comment, product — and the
 * entries are NOT fixed.** The count says how many follow, and it is **2 in
 * fifteen files and 3 in six**, while the strings behind it differ: the 330-byte
 * files carry a version and a comment, `basement.dwg` carries a comment and a
 * product. Folding the count into a constant would reproduce fifteen files and
 * corrupt six.
 */
export interface DwgAppInfo {
  /** §16.2: unknown, and said to be written as 2. **3 in every AppInfo, 0 in every history.** */
  unknown: number;
  /** `AppInfoDataList` in 42 of 42 sections across the corpus. Carried, not assumed. */
  name: string;
  entries: readonly DwgAppInfoEntry[];
}

function readAppInfoBody(r: ByteReader): DwgAppInfo {
  const unknown = r.rl();
  const name = r.tu();
  const count = r.rl();
  const entries: DwgAppInfoEntry[] = [];
  for (let k = 0; k < count; k++) entries.push({ checksum: r.raw(16), value: r.tu() });
  return { unknown, name, entries };
}

function writeAppInfoBody(w: ByteWriter, info: DwgAppInfo): void {
  w.rl(info.unknown);
  w.tu(info.name);
  w.rl(info.entries.length);
  for (const entry of info.entries) {
    if (entry.checksum.length !== 16) {
      throw new Error(`an app-info checksum is sixteen bytes, not ${entry.checksum.length}`);
    }
    w.raw(entry.checksum);
    w.tu(entry.value);
  }
}

export function readDwgAppInfoSection(bytes: Uint8Array): DwgAppInfo {
  const r = new ByteReader(bytes);
  const info = readAppInfoBody(r);
  if (r.remaining !== 0) throw new Error(`${r.remaining} bytes left after the app info`);
  return info;
}

export function writeDwgAppInfoSection(info: DwgAppInfo): Uint8Array {
  const w = new ByteWriter();
  writeAppInfoBody(w, info);
  return w.bytes();
}

export interface DwgAppInfoHistory extends DwgAppInfo {
  /** ⚠ Carried rather than taken from {@link DWG_APP_INFO_HISTORY_PREFIX}. */
  prefix: Uint8Array;
}

export function readDwgAppInfoHistorySection(bytes: Uint8Array): DwgAppInfoHistory {
  const r = new ByteReader(bytes);
  const prefix = r.raw(DWG_APP_INFO_HISTORY_PREFIX.length);
  const info = readAppInfoBody(r);
  if (r.remaining !== 0) throw new Error(`${r.remaining} bytes left after the app-info history`);
  return { prefix, ...info };
}

export function writeDwgAppInfoHistorySection(history: DwgAppInfoHistory): Uint8Array {
  if (history.prefix.length !== DWG_APP_INFO_HISTORY_PREFIX.length) {
    throw new Error(`the app-info history prefix is 32 bytes, not ${history.prefix.length}`);
  }
  const w = new ByteWriter();
  w.raw(history.prefix);
  writeAppInfoBody(w, history);
  return w.bytes();
}

// ---------------------------------------------------------------------------
// AcDb:FileDepList — §17
// ---------------------------------------------------------------------------

/** §17's four feature names. ⚠ The files add a fifth, `Acad:PlotStyle`. */
export const DWG_FILE_DEP_FEATURES = [
  "Acad:XRef",
  "Acad:Image",
  "Acad:PlotConfig",
  "Acad:Text",
  "Acad:PlotStyle",
] as const;

export interface DwgFileDependency {
  name: string;
  foundPath: string;
  /** §17: *"applies to xref's only"*. Empty in every entry in the corpus. */
  fingerprint: string;
  version: string;
  /** An index into the section's own feature list. */
  feature: number;
  /** Seconds since 1980-01-01. */
  timestamp: number;
  size: number;
  affectsGraphics: number;
  references: number;
}

export interface DwgFileDepList {
  features: readonly string[];
  files: readonly DwgFileDependency[];
}

export function readDwgFileDepListSection(bytes: Uint8Array): DwgFileDepList {
  const r = new ByteReader(bytes);
  const featureCount = r.rl();
  const features: string[] = [];
  for (let k = 0; k < featureCount; k++) features.push(r.s32());
  const fileCount = r.rl();
  const files: DwgFileDependency[] = [];
  for (let k = 0; k < fileCount; k++) {
    files.push({
      name: r.s32(),
      foundPath: r.s32(),
      fingerprint: r.s32(),
      version: r.s32(),
      feature: r.rl(),
      timestamp: r.rl(),
      size: r.rl(),
      affectsGraphics: r.rs(),
      references: r.rl(),
    });
  }
  if (r.remaining !== 0) throw new Error(`${r.remaining} bytes left after the dependency list`);
  return { features, files };
}

export function writeDwgFileDepListSection(list: DwgFileDepList): Uint8Array {
  for (const file of list.files) {
    if (file.feature >= list.features.length) {
      // ⚠ The one cross-reference inside this section, and the only thing here a
      // round trip could not have noticed: an index past the end reads back as
      // an undefined feature without failing anything.
      throw new Error(`a dependency names feature ${file.feature} of ${list.features.length}`);
    }
  }
  const w = new ByteWriter();
  w.rl(list.features.length);
  for (const feature of list.features) w.s32(feature);
  w.rl(list.files.length);
  for (const file of list.files) {
    w.s32(file.name);
    w.s32(file.foundPath);
    w.s32(file.fingerprint);
    w.s32(file.version);
    w.rl(file.feature);
    w.rl(file.timestamp);
    w.rl(file.size);
    w.rs(file.affectsGraphics);
    w.rl(file.references);
  }
  return w.bytes();
}

// ---------------------------------------------------------------------------
// AcDb:ObjFreeSpace — §21
// ---------------------------------------------------------------------------

/**
 * §21.1's eight trailing values, **64 bits wide each from R2010**.
 *
 * ⚠⚠ §21.1 lists them as eight `UInt32`s behind a byte that says *"number of
 * 64-bit values that follow"*, said to be written as 4. Both are true at once:
 * there are eight fields, they pair into four 64-bit values, and from R2010
 * each of the eight is itself 64 bits. Eight × 8 plus the 25 bytes before them
 * is **89, the length of this section in 21 of 21 files** — and the 32-bit
 * reading gives 57, which is not the length of anything.
 */
export const DWG_OBJ_FREE_SPACE_VALUES = 8;
/** 89 in 21 of 21 files. */
export const DWG_OBJ_FREE_SPACE_BYTES = 89;

export interface DwgObjFreeSpace {
  /** §21.1: *"0"*. Zero in 20 files and **8,023 in one**, so it is carried. */
  unknown: number;
  /** §21.1: *"Approximate number of objects in the drawing"*. */
  objects: number;
  /** ⚠ Equal to the AuxHeader's update date in 21 of 21. */
  updated: DwgJulianDate;
  /** §21.1: *"Number of 64-bit values that follow"*, said to be written as 4. 4 in all 21. */
  valueCount: number;
  /** §21.1's `0x32, 0, 0x64, 0, 0x200, 0, 0xffffffff, 0` — those exact eight, 21 of 21. */
  values: readonly number[];
}

export function readDwgObjFreeSpaceSection(bytes: Uint8Array): DwgObjFreeSpace {
  const r = new ByteReader(bytes);
  const space: DwgObjFreeSpace = {
    unknown: r.rll(),
    objects: r.rll(),
    updated: r.td(),
    valueCount: r.rc(),
    values: Array.from({ length: DWG_OBJ_FREE_SPACE_VALUES }, () => r.rll()),
  };
  if (r.remaining !== 0) throw new Error(`${r.remaining} bytes left after the free-space record`);
  return space;
}

export function writeDwgObjFreeSpaceSection(space: DwgObjFreeSpace): Uint8Array {
  if (space.values.length !== DWG_OBJ_FREE_SPACE_VALUES) {
    throw new Error(`the free-space record carries eight values, not ${space.values.length}`);
  }
  const w = new ByteWriter();
  w.rll(space.unknown);
  w.rll(space.objects);
  w.td(space.updated);
  w.rc(space.valueCount);
  for (const value of space.values) w.rll(value);
  return w.bytes();
}

// ---------------------------------------------------------------------------
// AcDb:Template — §22
// ---------------------------------------------------------------------------

/** §22's `MEASUREMENT`: 0 is imperial, 1 is metric. 0 in 21 of 21. */
export interface DwgTemplate {
  /**
   * §22: the length, which the specification says is always written as 0.
   *
   * ⚠ It is not 0 in a single file. Twenty write the empty string, which in this
   * encoding is a length of **1** and a lone terminator; `Amalagtive_template.dwt`
   * writes a nineteen-character description behind a length of **20**. So the
   * field counts code units including the terminator, exactly as §13's strings
   * do, and the length the specification gives is the one value the encoding
   * cannot mean.
   */
  description: string;
  measurement: number;
}

export function readDwgTemplateSection(bytes: Uint8Array): DwgTemplate {
  const r = new ByteReader(bytes);
  const template = { description: r.tu(), measurement: r.rs() };
  if (r.remaining !== 0) throw new Error(`${r.remaining} bytes left after the template`);
  return template;
}

export function writeDwgTemplateSection(template: DwgTemplate): Uint8Array {
  const w = new ByteWriter();
  w.tu(template.description);
  w.rs(template.measurement);
  return w.bytes();
}

// ---------------------------------------------------------------------------
// AcDb:RevHistory — §18
// ---------------------------------------------------------------------------

/**
 * §18.2's R21 contents — `0, 0, 1, 0`.
 *
 * ⚠⚠ **The same sixteen bytes in 21 of 21 files**, across AC1024, AC1027 and
 * AC1032, and §18.2 predicts them exactly. This is the one section here that is
 * fixed content — and it is still written through {@link writeDwgRevHistorySection}
 * from a value, because §18 says *"More unknown bytes may follow"* and a reader
 * that assumed four words would throw on the first file that has five.
 */
export const DWG_REV_HISTORY_WORDS: readonly number[] = [0, 0, 1, 0];

export interface DwgRevHistory {
  words: readonly number[];
}

export function readDwgRevHistorySection(bytes: Uint8Array): DwgRevHistory {
  if (bytes.length % 4 !== 0) throw new Error(`a revision history of ${bytes.length} bytes is not whole words`);
  const r = new ByteReader(bytes);
  const words: number[] = [];
  while (r.remaining > 0) words.push(r.rl());
  return { words };
}

export function writeDwgRevHistorySection(history: DwgRevHistory): Uint8Array {
  const w = new ByteWriter();
  for (const word of history.words) w.rl(word);
  return w.bytes();
}

// ---------------------------------------------------------------------------
// AcDb:Preview — §14.2
// ---------------------------------------------------------------------------

/** §14.2's opening sentinel. */
export const DWG_PREVIEW_START_SENTINEL: Uint8Array = new Uint8Array([
  0x1f, 0x25, 0x6d, 0x07, 0xd4, 0x36, 0x28, 0x28, 0x9d, 0x57, 0xca, 0x3f, 0x9d, 0x44, 0x10, 0x2b,
]);

/**
 * §14.2's closing sentinel.
 *
 * ⚠ Unlike `AcDb:Header`'s and `AcDb:Classes`', this one is **not** the opening
 * sentinel inverted — `0x1f` would invert to `0xe0`, which it does, but `0x25`
 * would invert to `0xda` and the second byte is `0xda` only by coincidence of
 * the first two. Byte 3 is `0x92`, and `~0x6d` is `0x92`. It IS the inverse.
 * Written out anyway rather than derived, because §14.2 states both and a
 * derived sentinel would silently track a typo in the other one.
 */
export const DWG_PREVIEW_END_SENTINEL: Uint8Array = new Uint8Array([
  0xe0, 0xda, 0x92, 0xf8, 0x2b, 0xc9, 0xd7, 0xd7, 0x62, 0xa8, 0x35, 0xc0, 0x62, 0xbb, 0xef, 0xd4,
]);

/** §14.2's codes — and 6, which it does not list. */
export const DWG_PREVIEW_HEADER = 1;
export const DWG_PREVIEW_BMP = 2;
export const DWG_PREVIEW_WMF = 3;
/**
 * ⚠⚠ **Not in §14.2, and it is what 20 of the 21 files hold.** The blocks end
 * with the four bytes `IEND` and the PNG trailer; only the AC1024 drawing writes
 * a code 2. A writer that supported §14.2's three codes would be unable to
 * reproduce twenty of twenty-one previews.
 */
export const DWG_PREVIEW_PNG = 6;

/** The 80-byte block behind code 1. ⚠ Eighty zeros in 21 of 21; carried anyway. */
export const DWG_PREVIEW_HEADER_BYTES = 80;

export interface DwgPreviewBlock {
  code: number;
  data: Uint8Array;
}

/**
 * ⚠⚠ **The offsets in this section are FILE addresses, not section offsets**,
 * and that is the whole difficulty of writing it.
 *
 * Each block's recorded start is `at + 16 + 4 + 1 + 9 × blocks`, where `at` is
 * where the section's first byte lands in the finished file. So the section
 * cannot be written until the container has placed it — {@link at} is an input,
 * not something this module can derive.
 *
 * ⚠ It equals the file header's preview offset in **21 of 21** files, which is
 * both the check and the source: a container that has chosen `at` writes the
 * same number into the file header.
 */
export interface DwgPreview {
  /** The file offset the section's first byte will occupy. */
  at: number;
  blocks: readonly DwgPreviewBlock[];
}

/** Where the block table ends, measured from the section's first byte. */
function previewTableEnd(blocks: number): number {
  return DWG_PREVIEW_START_SENTINEL.length + 4 + 1 + 9 * blocks;
}

export function readDwgPreviewSection(bytes: Uint8Array): DwgPreview {
  const r = new ByteReader(bytes);
  const start = r.raw(DWG_PREVIEW_START_SENTINEL.length);
  for (let k = 0; k < start.length; k++) {
    if (start[k] !== DWG_PREVIEW_START_SENTINEL[k]) throw new Error("the preview start sentinel did not match");
  }
  const overall = r.rl();
  const count = r.rc();
  const table: { code: number; at: number; size: number }[] = [];
  for (let k = 0; k < count; k++) table.push({ code: r.rc(), at: r.rl(), size: r.rl() });
  const tableEnd = previewTableEnd(count);
  if (r.at !== tableEnd) throw new Error(`the preview table ended at ${r.at}, not ${tableEnd}`);
  if (count === 0) throw new Error("a preview with no blocks has no file address to recover");
  const at = table[0].at - tableEnd;
  const blocks: DwgPreviewBlock[] = [];
  for (const entry of table) {
    // ⚠ The blocks are read through the TABLE rather than in sequence, so a
    // table whose second entry does not follow its first is a failure here
    // rather than a silently reshuffled preview.
    if (entry.at - at !== r.at) throw new Error(`a preview block starts at ${entry.at - at}, not ${r.at}`);
    blocks.push({ code: entry.code, data: r.raw(entry.size) });
  }
  const declared = r.at - DWG_PREVIEW_START_SENTINEL.length - 4;
  if (declared !== overall) throw new Error(`the preview declares ${overall} bytes and holds ${declared}`);
  const end = r.raw(DWG_PREVIEW_END_SENTINEL.length);
  for (let k = 0; k < end.length; k++) {
    if (end[k] !== DWG_PREVIEW_END_SENTINEL[k]) throw new Error("the preview end sentinel did not match");
  }
  if (r.remaining !== 0) throw new Error(`${r.remaining} bytes left after the preview`);
  return { at, blocks };
}

export function writeDwgPreviewSection(preview: DwgPreview): Uint8Array {
  if (preview.blocks.length === 0) throw new Error("a preview needs at least one block");
  if (!Number.isInteger(preview.at) || preview.at < 0) {
    throw new Error(`a preview needs the file offset it will sit at, not ${preview.at}`);
  }
  const tableEnd = previewTableEnd(preview.blocks.length);
  const total = preview.blocks.reduce((sum, block) => sum + block.data.length, 0);
  const w = new ByteWriter();
  w.raw(DWG_PREVIEW_START_SENTINEL);
  // ⚠ The declared size counts from the byte after itself to the byte before the
  // end sentinel — neither sentinel and not the field itself. Counting either
  // sentinel in is a 16-byte error that leaves the section's length correct, so
  // nothing but a byte comparison against a real file catches it.
  w.rl(tableEnd - DWG_PREVIEW_START_SENTINEL.length - 4 + total);
  w.rc(preview.blocks.length);
  let at = preview.at + tableEnd;
  for (const block of preview.blocks) {
    w.rc(block.code);
    w.rl(at);
    w.rl(block.data.length);
    at += block.data.length;
  }
  for (const block of preview.blocks) w.raw(block.data);
  w.raw(DWG_PREVIEW_END_SENTINEL);
  return w.bytes();
}
