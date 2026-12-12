/**
 * A STORE-ONLY ZIP writer — §13.4's ETRANSMIT needs an archive and Draft has no
 * way to make one.
 *
 * ## ⚠⚠ NO COMPRESSION, AND THAT IS THE RIGHT ANSWER RATHER THAN THE EASY ONE
 *
 * | | |
 * |---|---|
 * | **a DWG is already compressed** | §4.7's sections are deflated inside the file. Deflating them again buys almost nothing and costs a compressor |
 * | **no dependency** | a store-only archive is ~150 lines of header writing; a real one is a library, and a library is a deliberate decision per instance |
 * | ⚠⚠ **verifiable by eye** | every byte of a stored entry is the file's own byte, so a hex dump shows the drawing. **A deflate stream shows nothing and can only be checked by decompressing it with the thing that wrote it** |
 *
 * ⚠ The last is why this is not a compromise. **A packager whose output can only
 * be verified by its own inverse is a packager nobody can audit** — and the
 * recipient of an ETRANSMIT is by definition someone who cannot ask us.
 *
 * ## ⚠ DETERMINISTIC BY CONSTRUCTION
 *
 * The timestamp is a PARAMETER with a fixed default, not `Date.now()`. **The same
 * inputs give the same bytes**, so a test can assert on the archive rather than
 * on a re-parse of it, and two runs a second apart do not differ.
 */

/**
 * ⚠ The catalogue, in a low-level writer — because its refusal reaches a
 * DRAFTER. `session.ts` renders a thrown message through
 * `session.echo.commandFailed` as `{command} failed: {error}`, so an English
 * literal here would be English in every language, which is the shape that put
 * SQLite's *"file is not a database"* in front of a French drafter.
 *
 * ⚠⚠ The coupling to `package.*` is real and is honest: **`transmittal.ts` is
 * this module's only caller**, measured, so this writer exists for the
 * transmittal and its one refusal is the transmittal's.
 */
import { t } from "../i18n/t";

/** One file to store. `name` is the path inside the archive. */
export interface ZipEntry {
  /**
   * ⚠ ZIP names use FORWARD slashes and no leading slash, whatever the host.
   * A caller passing a Windows path produces an archive that most tools extract
   * as one long filename — so it is normalised here rather than trusted.
   */
  name: string;
  bytes: Uint8Array;
}

/**
 * ⚠ `table`, not `t` — this module now imports the TRANSLATOR as `t`, and a
 * one-letter local shadows it for the whole IIFE. It was `t` here for as long
 * as nothing in the file needed the other one, which is exactly how a shadow
 * arrives: *the import is the change, and the offending line is untouched.*
 * `src/i18n/noShadowedT.test.ts` caught it.
 */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

/** CRC-32, the checksum every ZIP entry carries and every reader verifies. */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * ⚠ MS-DOS date and time, which is what ZIP stores — two-second resolution and
 * an epoch of 1980. **A date before 1980 cannot be represented**, so it clamps
 * rather than writing a negative year that readers show as 2107.
 */
function dosDateTime(at: Date): { time: number; date: number } {
  const year = Math.max(1980, at.getFullYear());
  return {
    time: (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate(),
  };
}

/** ZIP names are UTF-8 on the wire; the flag below says so. */
const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);

/** A little-endian writer, because every field in a ZIP is little-endian. */
class Out {
  private readonly parts: Uint8Array[] = [];
  private length = 0;
  get position(): number {
    return this.length;
  }
  u16(v: number): this {
    return this.push(new Uint8Array([v & 0xff, (v >>> 8) & 0xff]));
  }
  u32(v: number): this {
    return this.push(new Uint8Array([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]));
  }
  push(b: Uint8Array): this {
    this.parts.push(b);
    this.length += b.length;
    return this;
  }
  done(): Uint8Array {
    const out = new Uint8Array(this.length);
    let at = 0;
    for (const p of this.parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }
}

/** Bit 11 of the general-purpose flags: *the name is UTF-8*. */
const FLAG_UTF8 = 0x0800;
/** Version 2.0 — the minimum that ZIP64-less readers expect. */
const VERSION = 20;

/**
 * The largest value a ZIP's 32-bit size and offset fields can hold.
 *
 * ⛔⛔ **Past this, `Out.u32` MASKS SILENTLY** — `v & 0xff`, `v >>> 8` — so a
 * 4 GB bundle produced an archive that **looked valid and was corrupt**, with
 * no throw, no cap and nothing said. *Refusing to write a file is recoverable;
 * writing a broken one that opens is not.*
 *
 * ⚠ Refused rather than fixed with ZIP64: the remedy for a bundle this size is
 * fewer references, and a format Draft cannot read back is not much of an
 * answer to a packaging problem.
 */
const ZIP32_MAX = 0xffffffff;

/**
 * The largest entry COUNT a ZIP's end record can state — `u16`, twice.
 *
 * ⛔⛔ **The same silent truncation as `ZIP32_MAX`, in the same function, on a
 * different field.** `u16(files.length)` masks past 65,535, so a 65,536-file
 * bundle states a count of 0 and the archive is corrupt while looking valid.
 *
 * ⚠ **Remoter than the 4 GB case and fixed anyway** — a transmittal of 65,536
 * files means a drawing with tens of thousands of distinct references.
 * *The argument is the silent corruption, not the odds.* Recorded as remote so
 * the next reader does not treat it as a live risk.
 */
const ZIP16_MAX = 0xffff;

/**
 * ⛔⛔ **CHECKED BEFORE A SINGLE BYTE IS BUILT — AND BEFORE ANYTHING IS HASHED.**
 *
 * Past `ZIP32_MAX`, `Out.u32` MASKS SILENTLY and the archive is corrupt while
 * looking valid. This is the one thing standing between a 4 GB bundle and a file
 * that opens and is wrong.
 *
 * ## ⚠⚠ ONE CHECK, AND THE OTHERS WERE UNFIREABLE
 *
 * The writer emits five `u32`s that carry a size or an offset: each entry's
 * size (twice), each entry's local-header offset, `centralSize` and
 * `centralAt`. **A guard on each looked right and three mutants SURVIVED**,
 * which is what said they could not fire independently:
 *
 * - `centralAt` **is** the running total of the local records, so it is at
 *   least every entry's size and at least every offset. **Guarding it guards
 *   all three**, and a per-entry check can never be the one that trips.
 * - `centralSize` is `Σ (46 + name)`, and the entry count is written as a
 *   `u16` — so at most 65,535 entries, worst case **19.7 MB**. It cannot reach
 *   the ceiling by arithmetic.
 *
 * *A branch that cannot fire is not defence in depth; it is a line that makes a
 * guard look better tested than it is.* The redundant ones are gone and the
 * boundary is pinned at exactly `ZIP32_MAX` and one above.
 *
 * ⚠ **Exported for its boundary test and for nothing else.** The permissive
 * side of the ceiling cannot be reached through `zipStore`: an entry that is
 * ALLOWED goes on to `crc32`, which walks every byte, so proving "exactly at
 * the ceiling is written" through the public function means allocating 4 GB.
 * *Asserting the check itself is the only way to pin the side that does not
 * throw* — and a boundary pinned on one side only is an off-by-one waiting.
 *
 * ⚠⚠ **TWO LIMITS, ONE FUNCTION, AND THAT IS DELIBERATE.** The entry COUNT is
 * its own silent truncation — `u16(files.length)` masks past 65,535 — and it is
 * checked here rather than beside its own write **so that one wiring proof
 * covers both**: a case showing `zipStore` calls this function shows it for the
 * size ceiling and the count ceiling at once. *Two guards in two places need two
 * proofs that they are reached, and the second one never gets written.*
 */
export function sizeCheck(files: readonly { name: Uint8Array; bytes: Uint8Array }[]): void {
  /**
   * ⚠ **Counted FIRST, and cheaply** — before the loop below walks every entry,
   * so the commonest way to be far over the line is also the fastest to refuse.
   */
  if (files.length > ZIP16_MAX) throw new Error(t("package.refuse.tooManyFiles"));
  // ⚠ 30 bytes of local header per entry, plus its name, plus its bytes — the
  // exact projection, because a guard that estimates is a guard that fires late.
  let localAt = 0;
  for (const f of files) localAt += 30 + f.name.length + f.bytes.length;
  if (localAt > ZIP32_MAX) throw new Error(t("package.refuse.tooLarge"));
}

/**
 * Pack entries into a store-only ZIP.
 *
 * ⚠⚠ **Duplicate names are REFUSED rather than deduplicated.** Two entries with
 * one name make an archive whose contents depend on which the extractor reaches
 * last — and a packager that silently drops one of a drafter's files is the
 * defect this whole feature exists to prevent.
 */
export function zipStore(entries: readonly ZipEntry[], at = new Date(1980, 0, 1)): Uint8Array {
  const names = new Set<string>();
  const named = entries.map((e) => {
    const name = e.name.replace(/\\/g, "/").replace(/^\/+/, "");
    if (!name) throw new Error("a zip entry needs a name");
    if (names.has(name)) throw new Error(`duplicate zip entry: ${name}`);
    names.add(name);
    return { name: utf8(name), bytes: e.bytes };
  });

  sizeCheck(named);

  /**
   * ⚠⚠ **CRC AFTER THE SIZE CHECK, and the order is not cosmetic.** `crc32`
   * walks every byte of every entry, so hashing first meant a bundle that was
   * going to be REFUSED still read 4 GB before anything looked at its size —
   * *the guard was correct and ran too late to be worth having.* **Found by the
   * boundary test, which hung**: a guard proved only by allocating what it
   * guards against would never have shown it.
   */
  const files = named.map((f) => ({ ...f, crc: crc32(f.bytes) }));

  const { time, date } = dosDateTime(at);
  const out = new Out();
  const offsets: number[] = [];

  for (const f of files) {
    offsets.push(out.position);
    out.u32(0x04034b50).u16(VERSION).u16(FLAG_UTF8).u16(0).u16(time).u16(date);
    // ⚠ Stored: the compressed and uncompressed sizes are the same number, and
    // writing them from one variable is what keeps them so.
    out.u32(f.crc).u32(f.bytes.length).u32(f.bytes.length);
    out.u16(f.name.length).u16(0).push(f.name).push(f.bytes);
  }

  const centralAt = out.position;
  for (const [i, f] of files.entries()) {
    out.u32(0x02014b50).u16(VERSION).u16(VERSION).u16(FLAG_UTF8).u16(0).u16(time).u16(date);
    out.u32(f.crc).u32(f.bytes.length).u32(f.bytes.length);
    out.u16(f.name.length).u16(0).u16(0).u16(0).u16(0).u32(0).u32(offsets[i]).push(f.name);
  }
  const centralSize = out.position - centralAt;

  out.u32(0x06054b50).u16(0).u16(0).u16(files.length).u16(files.length);
  out.u32(centralSize).u32(centralAt).u16(0);
  return out.done();
}
