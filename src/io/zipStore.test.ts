import { describe, expect, it } from "vitest";
import { resetLanguageSource, setLanguageSource } from "../i18n/t";
import { crc32, sizeCheck, zipStore, type ZipEntry } from "./zipStore";

/**
 * §13.4's packager, byte level.
 *
 * ## ⚠⚠ NOT TESTED WITH A READER OF MY OWN
 *
 * The obvious test is a matching unzip and a round-trip, **and it would prove
 * almost nothing**: a writer and a reader built from one misreading of the spec
 * agree with each other perfectly and with no other tool on earth. So these
 * assert on **the bytes**, at stated offsets, against three things that exist
 * outside this repository:
 *
 * | | |
 * |---|---|
 * | the four signatures | `PK\x03\x04`, `PK\x01\x02`, `PK\x05\x06` — fixed constants of the format |
 * | ⚠⚠ CRC-32's **check value** | the standard states that `"123456789"` checksums to `0xCBF43926`. A wrong polynomial or a wrong bit order fails it |
 * | the store-only property | a stored file's bytes appear **verbatim** in the archive, so `indexOf` finds them |
 *
 * ⚠⚠ And the archives were fed to **TWO** implementations sharing no code with
 * this one or with each other — Info-ZIP's `unzip -t` and Python's `zipfile`,
 * different authors and different decades, so they cannot share a misreading:
 *
 * ```
 * unzip -t   -> "No errors detected", every payload byte-identical
 * zipfile    -> testzip() None; every entry ZIP_STORED, file_size == compress_size
 * ```
 *
 * Those runs are the real oracle. They cannot live in the suite because they
 * need a shell, so they are recorded here rather than claimed.
 */

const enc = new TextEncoder();
const bytes = (s: string): Uint8Array => enc.encode(s);
const u32At = (z: Uint8Array, at: number): number =>
  new DataView(z.buffer, z.byteOffset, z.byteLength).getUint32(at, true);
const u16At = (z: Uint8Array, at: number): number =>
  new DataView(z.buffer, z.byteOffset, z.byteLength).getUint16(at, true);
/** Where does this byte run start in the archive? -1 if it is not there. */
const find = (hay: Uint8Array, needle: Uint8Array): number => {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let k = 0; k < needle.length; k++) if (hay[i + k] !== needle[k]) continue outer;
    return i;
  }
  return -1;
};

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const EOCD = 0x06054b50;

const one = (name: string, body: string): ZipEntry[] => [{ name, bytes: bytes(body) }];

describe("⚠⚠ CRC-32, checked against a number this repository did not choose", () => {
  it('⚠⚠ the standard\'s check value: "123456789" is 0xCBF43926', () => {
    /**
     * ⚠ The one assertion here that a self-consistent mistake cannot pass. A
     * reversed polynomial, an un-reflected input, a missing final complement —
     * each produces a checksum that round-trips against my own reader perfectly
     * and fails this line.
     */
    expect(crc32(bytes("123456789"))).toBe(0xcbf43926);
  });

  it("⚠ an empty input checksums to zero", () => {
    expect(crc32(new Uint8Array(0))).toBe(0);
  });

  it("⚠ and it is UNSIGNED — the sign bit is a length field's business, not a checksum's", () => {
    // ⚠⚠ `crc32("")` of a single 0xFF byte is 0xFF000000, which is negative as a
    // signed 32-bit int. Writing that with `>>> 0` missing puts the right four
    // bytes in the file anyway — but the value a test or a caller reads back is
    // -16777216, and comparing two archives by their CRCs then depends on which.
    expect(crc32(new Uint8Array([0xff]))).toBe(0xff000000);
    expect(crc32(new Uint8Array([0xff]))).toBeGreaterThan(0);
  });
});

describe("⚠⚠ the store-only property, which is the whole argument for this writer", () => {
  it("⚠⚠ the file's own bytes are IN the archive, findable and unaltered", () => {
    /**
     * ⚠ This is what *"verifiable by eye in a hex dump"* means, asserted rather
     * than claimed. The moment anything compresses, this fails — which is the
     * point: it is a tripwire on the design decision, not only on the code.
     */
    const body = "AC1032 and then some drawing bytes";
    const z = zipStore(one("plan.dwg", body));
    expect(find(z, bytes(body))).toBeGreaterThan(0);
  });

  it("⚠ compressed size EQUALS uncompressed size, in both headers", () => {
    const z = zipStore(one("a.txt", "0123456789"));
    expect(u16At(z, 8)).toBe(0); // compression method: 0 = stored
    expect(u32At(z, 18)).toBe(10); // compressed
    expect(u32At(z, 22)).toBe(10); // uncompressed
    const central = find(z, new Uint8Array([0x50, 0x4b, 0x01, 0x02]));
    expect(u16At(z, central + 10)).toBe(0);
    expect(u32At(z, central + 20)).toBe(10);
    expect(u32At(z, central + 24)).toBe(10);
  });

  it("⚠ the local header carries the same CRC the checksum function computes", () => {
    const z = zipStore(one("a.txt", "123456789"));
    expect(u32At(z, 0)).toBe(LOCAL);
    expect(u32At(z, 14)).toBe(0xcbf43926);
  });
});

describe("⚠⚠ the central directory, which is the only part an extractor actually reads", () => {
  it("⚠⚠ every recorded offset POINTS AT a local header signature", () => {
    /**
     * ⚠⚠ The property a hand-rolled writer gets wrong, and the failure is
     * vicious: the archive opens, the listing is perfect, and extraction
     * produces garbage — because an extractor **seeks to these numbers** rather
     * than walking the file. Off by one name length and it reads a filename as
     * file data.
     */
    const z = zipStore([
      { name: "one.dwg", bytes: bytes("first") },
      { name: "much longer name.dwg", bytes: bytes("second entry, different length") },
      { name: "c.jpg", bytes: bytes("third") },
    ]);
    const eocd = z.length - 22;
    expect(u32At(z, eocd)).toBe(EOCD);
    const count = u16At(z, eocd + 10);
    expect(count).toBe(3);

    let at = u32At(z, eocd + 16); // start of the central directory
    for (let i = 0; i < count; i++) {
      expect(u32At(z, at)).toBe(CENTRAL);
      const nameLen = u16At(z, at + 28);
      const localAt = u32At(z, at + 42);
      // ⚠ The assertion: that offset is a local header, and it is THIS entry's.
      expect(u32At(z, localAt)).toBe(LOCAL);
      expect(u16At(z, localAt + 26)).toBe(nameLen);
      expect(z.slice(at + 46, at + 46 + nameLen)).toEqual(
        z.slice(localAt + 30, localAt + 30 + nameLen),
      );
      at += 46 + nameLen;
    }
    // ⚠ And the directory's stated size is the distance actually walked.
    expect(at - u32At(z, eocd + 16)).toBe(u32At(z, eocd + 12));
  });

  it("⚠ an archive of nothing is a valid archive: 22 bytes, all of it the end record", () => {
    // ⚠⚠ Not an error case. A drawing that depends on nothing still packages.
    const z = zipStore([]);
    expect(z).toHaveLength(22);
    expect(u32At(z, 0)).toBe(EOCD);
    expect(u16At(z, 8)).toBe(0);
    expect(u32At(z, 12)).toBe(0);
  });

  it("⚠ a zero-byte file is stored, rather than skipped", () => {
    const z = zipStore([{ name: "empty.txt", bytes: new Uint8Array(0) }]);
    expect(u32At(z, z.length - 22)).toBe(EOCD);
    expect(u16At(z, z.length - 22 + 10)).toBe(1);
    expect(u32At(z, 14)).toBe(0);
  });
});

describe("⚠⚠ names, where a drafter's habits meet the format's rules", () => {
  it("⚠⚠ a WINDOWS path is normalised — otherwise it extracts as one long filename", () => {
    /**
     * ⚠ And the paths this will actually be handed are Windows paths: every xref
     * in `6200-004` is written `..\4000 masonry\4000-001 MASONRY.dwg`. ZIP is
     * specified with forward slashes; a backslash is an ordinary name character,
     * so the entry becomes a single file with slashes in its name.
     */
    const z = zipStore([{ name: "refs\\4000 masonry\\M.dwg", bytes: bytes("x") }]);
    expect(find(z, bytes("refs/4000 masonry/M.dwg"))).toBeGreaterThan(0);
    expect(find(z, bytes("refs\\4000 masonry\\M.dwg"))).toBe(-1);
  });

  it("⚠⚠ a leading slash is stripped — an absolute entry is what makes a zip DANGEROUS", () => {
    // ⚠ An entry named `/etc/x` asks an extractor to write outside the target
    // directory. Most refuse; the ones that do not are why the rule exists.
    const z = zipStore([{ name: "/absolute.dwg", bytes: bytes("x") }]);
    expect(u16At(z, 26)).toBe("absolute.dwg".length);
    expect(find(z, bytes("/absolute.dwg"))).toBe(-1);
  });

  it("⚠ non-ASCII survives, and the UTF-8 flag says so", () => {
    // ⚠⚠ The length field is BYTES, not characters — the classic off-by-N.
    const name = "plans/ré-façade ↗.dwg";
    const z = zipStore([{ name, bytes: bytes("x") }]);
    expect(u16At(z, 26)).toBe(enc.encode(name).length);
    expect(u16At(z, 26)).toBeGreaterThan(name.length);
    expect(u16At(z, 6) & 0x0800).toBe(0x0800);
    expect(find(z, enc.encode(name))).toBeGreaterThan(0);
  });

  it("⛔ a DUPLICATE name is refused, not silently deduplicated", () => {
    /**
     * ⚠⚠ Two entries with one name make an archive whose content depends on
     * which one the extractor reaches last — and **a packager that quietly drops
     * one of a drafter's files is the exact defect ETRANSMIT exists to prevent.**
     */
    expect(() =>
      zipStore([
        { name: "plan.dwg", bytes: bytes("a") },
        { name: "plan.dwg", bytes: bytes("b") },
      ]),
    ).toThrow(/duplicate/);
  });

  it("⛔ and two paths that NORMALISE to one name collide too", () => {
    // ⚠ The check must run after normalisation, or `a\b.dwg` and `a/b.dwg` pass
    // it and produce the ambiguous archive anyway.
    expect(() =>
      zipStore([
        { name: "a\\b.dwg", bytes: bytes("a") },
        { name: "a/b.dwg", bytes: bytes("b") },
      ]),
    ).toThrow(/duplicate/);
  });

  it("⛔ an empty name is refused", () => {
    expect(() => zipStore([{ name: "", bytes: bytes("x") }])).toThrow(/name/);
    expect(() => zipStore([{ name: "///", bytes: bytes("x") }])).toThrow(/name/);
  });
});

describe("⚠⚠ deterministic, which is why the timestamp is an argument", () => {
  it("⚠⚠ the same input twice gives IDENTICAL bytes", () => {
    /**
     * ⚠ With `Date.now()` inside, two archives of one drawing differ — and then
     * nothing above could assert on bytes, only on a re-parse. **The property is
     * what makes this file testable at all.**
     */
    const e = one("plan.dwg", "same");
    expect(zipStore(e)).toEqual(zipStore(e));
  });

  it("⚠ a supplied time reaches the DOS fields", () => {
    // 2026-09-05 13:06:22 → date ((2026-1980)<<9)|(9<<5)|5, time (13<<11)|(6<<5)|11
    const z = zipStore(one("a.txt", "x"), new Date(2026, 8, 5, 13, 6, 22));
    expect(u16At(z, 10)).toBe((13 << 11) | (6 << 5) | 11);
    expect(u16At(z, 12)).toBe((46 << 9) | (9 << 5) | 5);
  });

  it("⚠⚠ a date before 1980 CLAMPS rather than wrapping to 2107", () => {
    /**
     * ⚠ DOS's epoch is 1980 and the year field is 7 bits. A 1970 date writes a
     * negative year that readers display as some time in the next century —
     * **wrong in a way that looks deliberate**, which is worse than wrong.
     */
    const z = zipStore(one("a.txt", "x"), new Date(1970, 0, 1));
    expect(u16At(z, 12) >>> 9).toBe(0);
  });
});

/**
 * ⛔⛔ **PAST 4 GB, `Out.u32` MASKED SILENTLY and the archive was corrupt** —
 * `v & 0xff`, `v >>> 8` — with no throw, no cap, and nothing said. *Refusing to
 * write a file is recoverable; writing a broken one that opens is not.*
 *
 * ⚠⚠ **TESTED AT THE BOUNDARY, NOT BY BUILDING ONE.** No 4 GB fixture goes near
 * this suite: a `Uint8Array` is faked with the `length` the writer reads, so the
 * check is exercised at exactly `0xFFFFFFFF` and one above and the run stays
 * instant. **A guard proved by allocating what it guards against is a guard
 * nobody runs twice.**
 */
describe("⛔⛔ a bundle that cannot fit a plain ZIP is REFUSED, not corrupted", () => {
  /** ⚠ `length` is every field the check reads; the bytes are never touched. */
  const ofLength = (n: number): Uint8Array => ({ length: n }) as unknown as Uint8Array;
  const entry = (name: string, n: number): ZipEntry => ({ name, bytes: ofLength(n) });
  const MAX = 0xffffffff;
  // ⚠ 30 bytes of local header + a 5-byte name, so the archive's local section
  // lands exactly on the ceiling.
  const AT_CEILING = MAX - 35;

  /**
   * ⛔⛔ **THE BOUNDARY, BOTH SIDES, ONE BYTE APART — asserted on the CHECK
   * rather than through `zipStore`.**
   *
   * ⚠⚠ The permissive side cannot be reached through the public function: an
   * entry that is ALLOWED goes on to `crc32`, which walks every byte, so
   * *"exactly at the ceiling is written"* would mean allocating 4 GB. **This
   * suite has no 4 GB fixture in it and will not grow one.** A boundary pinned
   * only on the throwing side is an off-by-one waiting to happen.
   */
  const named = (nameLen: number, n: number) => [
    { name: ofLength(nameLen), bytes: ofLength(n) },
  ];

  it("⛔⛔ exactly at the 32-bit ceiling is allowed", () => {
    expect(() => sizeCheck(named(5, AT_CEILING))).not.toThrow();
  });

  it("⛔⛔ one byte past it is refused", () => {
    expect(() => sizeCheck(named(5, AT_CEILING + 1))).toThrow(/4 GB/);
  });

  it("⛔ and the refusal reaches the public function too", () => {
    expect(() => zipStore([entry("a.dwg", AT_CEILING + 1)])).toThrow(/4 GB/);
  });

  /**
   * ⚠ The archive-level case: two entries each far under the ceiling that
   * overflow only together. It is the same check — `centralAt` is the running
   * total — and it is here because *"each file is fine"* is the intuition a
   * reader brings.
   */
  it("⛔ two entries under the ceiling that overflow only together", () => {
    expect(() => zipStore([entry("a.dwg", 0x90000000), entry("b.dwg", 0x90000000)])).toThrow(
      /4 GB/,
    );
  });

  /**
   * ⛔⛔ **THE CONTROL, without which every case above passes on a `zipStore`
   * that refuses everything.**
   */
  it("⚠⚠ and an ordinary bundle is still packed", () => {
    const zip = zipStore([{ name: "a.dwg", bytes: bytes("hello") }]);
    expect(zip.length).toBeGreaterThan(0);
    expect(u32At(zip, 0)).toBe(LOCAL);
  });

  /**
   * ⚠ The refusal is TRANSLATED. An English literal here would be English in
   * every language — `session.ts` renders a thrown message straight into
   * `{command} failed: {error}`, which is how SQLite's *"file is not a
   * database"* reached a French drafter.
   *
   * ⛔⛔ **AND THE ENGLISH CASE ALONE CANNOT TELL THE TWO APART.** It was the
   * only one here until 2026-09-10, under the title *"not an English literal"*
   * — **a hardcoded English literal copied from the catalogue passes it word
   * for word**, so the one thing it named was the one thing it could not see.
   * *A fixture that cannot distinguish wears a pass.* The French case below is
   * the one with teeth: a literal cannot follow the language.
   */
  it("⚠ the refusal is the catalogue sentence, in English", () => {
    expect(() => zipStore([entry("a.dwg", AT_CEILING + 1)])).toThrow(/Nothing was saved/);
  });

  /**
   * ⛔⛔ **THE CASE THAT DISTINGUISHES.** Same refusal, French active — a literal
   * cannot follow the language, so this fails the moment the throw stops going
   * through `t`.
   *
   * ⚠ The negative control is not decoration: without it a French run that has
   * silently fallen back to English still passes anything asserted loosely.
   */
  it("⛔⛔ and in French — which is what a literal cannot do", () => {
    setLanguageSource(() => "fr-FR");
    try {
      expect(() => zipStore([entry("a.dwg", AT_CEILING + 1)])).toThrow(/Rien n'a été enregistré/);
      expect(() => zipStore([entry("a.dwg", AT_CEILING + 1)])).not.toThrow(/Nothing was saved/);
    } finally {
      resetLanguageSource();
    }
  });

  /**
   * ⛔⛔ **THE CHECK RUNS BEFORE `crc32`, and this case is why.** Hashing walks
   * every byte, so a bundle that was going to be refused still read 4 GB first —
   * *a guard that was correct and ran too late to be worth having.* **This test
   * HUNG when it was written**, which is what found the ordering. A fake entry
   * has no bytes to hash, so reaching `crc32` at all is an infinite read.
   */
  it("⛔ and it refuses without hashing — this returns instantly or not at all", () => {
    const started = Date.now();
    expect(() => zipStore([entry("a.dwg", 0x90000000), entry("b.dwg", 0x90000000)])).toThrow();
    expect(Date.now() - started, "the size check is running after crc32 again").toBeLessThan(1000);
  });
});

/**
 * ⛔⛔ **THE ENTRY COUNT IS THE SIBLING TRUNCATION** — `u16(files.length)` masks
 * past 65,535, so a 65,536-file bundle states a count of 0 and the archive is
 * corrupt while looking valid. Same defect as the 4 GB ceiling, same function,
 * different field.
 *
 * ⚠⚠ **NO 65,536-ENTRY FIXTURE, and none is needed.** The count is read before
 * anything is walked, so an array-like carrying only a `length` and an EMPTY
 * iterator exercises the boundary exactly: over the line it throws before
 * iterating, under it the loop yields nothing and the size ceiling is untouched.
 * **The suite stays instant and builds nothing.**
 */
describe("⛔⛔ more files than a ZIP can list is REFUSED, not truncated", () => {
  const ofCount = (n: number) =>
    ({ length: n, [Symbol.iterator]: function* () {} }) as unknown as readonly {
      name: Uint8Array;
      bytes: Uint8Array;
    }[];

  it("⛔⛔ exactly 65,535 entries is allowed", () => {
    expect(() => sizeCheck(ofCount(0xffff))).not.toThrow();
  });

  it("⛔⛔ one more is refused", () => {
    expect(() => sizeCheck(ofCount(0xffff + 1))).toThrow(/65,535 files/);
  });

  /**
   * ⛔⛔ **THE CASE A SHARED KEY WOULD FAIL.** The two ceilings are different
   * facts with different remedies — *"a smaller underlay" is useless advice for
   * a count limit* — so they must not render the same sentence. **A single key
   * covering both dies here.**
   */
  it("⛔ and it is NOT the same sentence as the size refusal", () => {
    const count = (() => {
      try {
        sizeCheck(ofCount(0xffff + 1));
      } catch (e) {
        return String(e);
      }
      return "";
    })();
    expect(count).toContain("cannot list that many");
    expect(count).not.toContain("cannot hold that much");
  });

  /**
   * ⚠ Translated, for the reason its sibling is: `session.ts` renders a thrown
   * message straight into `{command} failed: {error}`, so an English literal
   * would be English in every language.
   */
  it("⛔ and in French — which is what a literal cannot do", () => {
    setLanguageSource(() => "fr-FR");
    try {
      expect(() => sizeCheck(ofCount(0xffff + 1))).toThrow(/Rien n'a/);
    } finally {
      resetLanguageSource();
    }
  });
});
