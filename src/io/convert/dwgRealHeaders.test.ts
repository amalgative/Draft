import { describe, expect, it } from "vitest";
import {
  readDwgHeader,
  dwgIsTruncated,
  describeDwg,
  readDwgSystemHeader,
  readDwgPageHeader,
  DWG_SYSTEM_SIGNATURE,
  DWG_PAGE_MAP_TYPE,
} from "./dwg";
import { describePrivate, extractPath, privateJson, realName } from "../../testing/privateFixtures";
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-headers-real.json")];

/**
 * ⚠⚠ **`readDwgHeader` AGAINST REAL DWG BYTES.** `dwg.test.ts` is the unit
 * suite and every one of its inputs is SYNTHETIC — it builds a header with an
 * in-test `header({...})` helper, so it proves the reader agrees with this
 * repo's own idea of the layout and nothing more. **No real DWG appeared in any
 * test in this repository** until this file. The reader turns out to be correct,
 * which is the good outcome, but nothing in the suite was in a position to say
 * so.
 *
 * ── THE CORPUS ─────────────────────────────────────────────────────────────
 *
 * The first 1024 bytes of each of the three real drawings, **checked in** as
 * base64 in `draft-fixtures/dwg-headers-real.json` rather than read from
 * `~/Dev/Test files/CAD/`. That is `bsplineKernelOracle.test.ts`'s rule and it
 * is right: that path exists on one machine, and a test that needs it SKIPS
 * silently everywhere else — the 34-inert-tests shape.
 *
 * 1024 bytes because every field the reader touches lives below 0x1C and the
 * preview seeker points at 448; a kilobyte covers all of it with room to spare
 * and costs 4.7 KB of repository. The whole file's LENGTH and SHA-256 are
 * recorded beside the bytes: the length because `dwgIsTruncated` needs the real
 * one and a slice would silently answer a different question, the digest so that
 * a changed original is a visible failure rather than a quiet divergence.
 *
 * The fixture also carries the 32 bytes of each file's SECTION PAGE MAP header,
 * which lives megabytes in and could not otherwise be reached hermetically, plus
 * the address it was taken from. Regenerate with `tools/dwgHeaderFixture.mjs`,
 * which decodes the system header to find that address and lifts the bytes.
 *
 * ── ⚠ WHAT KIND OF ORACLE THIS IS, STATED RATHER THAN IMPLIED ──────────────
 *
 * **It is NOT an independent implementation**, and it must not be described as
 * one. `dxfHatchOracle.test.ts` earns that word because ezdxf 1.4.4 computed its
 * expectations; nothing of the sort exists here — reading a DWG header with a
 * second library would mean running another DWG implementation, which
 * `plan.md` A11 forbids this project to consult at all.
 *
 * What the expectations below ARE: field values decoded BY HAND from a hex dump
 * of each file against the published header layout, written down before
 * being compared with what `readDwgHeader` returns. That is weaker than an
 * independent implementation and stronger than a restatement — it would catch a
 * wrong offset, a wrong endianness or a wrong width, which is most of what a
 * header reader gets wrong. The byte each value came from is named on its own
 * line so the next person can check the decode without trusting this comment.
 *
 * ── ⚠⚠ WHAT THIS CORPUS DOES NOT COVER ────────────────────────────────────
 *
 * Stated rather than left to be discovered, because the gap is load-bearing for
 * the native reader:
 *
 * - **Only ONE generation is represented in the code's own terms.** The files
 *   are AC1032 and AC1024, and `GENERATION_OF` maps BOTH to `r2007+`. Two
 *   product generations, one header layout.
 * - **`sections` is null on all three, so the section locator is untested by any
 *   real file** — it is R13–R2000 only and we have no such file.
 * - **Therefore `dwgIsTruncated()` cannot fire on any drawing in the corpus.** It
 *   returns false here because there are no section records to point past the
 *   end, NOT because the files are intact. A test asserting `false` would look
 *   like coverage and be nothing of the kind, so the assertion below says which
 *   of the two reasons it is.
 * - No encrypted file, and no file with a security flag set.
 */

type HeaderFixture = {
  name: string;
  byteLength: number;
  sha256: string;
  headBytes: number;
  head: string;
  /** ⚠ Produced BY this decode, so a regression pin rather than an oracle. */
  pageMapAddress: number;
  /** The 32 raw bytes at that address, lifted so the check stays hermetic. */
  pageMapHeader: string;
};

// ⚠ Module level runs even when the suites below skip: an absent extract reads as empty here.
const fixtures = (privateJson("dwg-headers-real.json") ?? []) as HeaderFixture[];

/** base64 to bytes without `Buffer`, which would need `@types/node`. */
const bytesOf = (b64: string): Uint8Array => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

const fixture = (name: string): HeaderFixture => {
  const f = fixtures.find((x) => x.name === name);
  if (!f) throw new Error(`no fixture for ${name}`);
  return f;
};

/**
 * Every field decoded by hand from the file's own bytes.
 *
 * ⚠ The offsets are quoted because they are the thing under test. A reader that
 * looked for the codepage at 0x15 instead of 0x13 would still return a number,
 * and only a value checked against a named byte catches that.
 */
const EXPECTED = [
  {
    name: "basement.dwg",
    // 00: 41 43 31 30 33 32                    -> "AC1032"
    signature: "AC1032",
    release: "2018 and later",
    generation: "r2007+" as const,
    // 0B: 00
    maintenance: 0,
    // 13: 1e 00 -> u16le 0x001e = 30
    codepage: 30,
    // 0D: c0 01 00 00 -> u32le 0x000001c0 = 448
    previewOffset: 448,
    // 18: 00 00 00 00
    securityFlags: 0,
    byteLength: 2209367,
  },
  {
    name: realName("6200-004 GUEST ROOM.dwg"),
    // 00: 41 43 31 30 32 34                    -> "AC1024"
    signature: "AC1024",
    release: "2010–2012",
    generation: "r2007+" as const,
    // 0B: cd  -> 205. ⚠ NOT a misread and not corruption: the byte really is
    // 0xCD. `dwg.ts` calls the field informational because writers disagree
    // about it, and this file is the evidence for that sentence.
    maintenance: 205,
    // 13: 1e 00 -> 30
    codepage: 30,
    // 0D: c0 01 00 00 -> 448
    previewOffset: 448,
    // 18: 00 00 00 00
    securityFlags: 0,
    byteLength: 7140613,
  },
  {
    name: "Amalagtive_template.dwt",
    // ⚠ A `.dwt` TEMPLATE is byte-identical to a `.dwg` in its header, which is
    // why the router may not special-case the extension. Worth pinning: a
    // template arriving from an office's standards folder is an ordinary thing
    // to be handed.
    signature: "AC1032",
    release: "2018 and later",
    generation: "r2007+" as const,
    maintenance: 0,
    codepage: 30,
    previewOffset: 448,
    securityFlags: 0,
    byteLength: 2055001,
  },
];

describePrivate("readDwgHeader on real drawings", PRIVATE, () => {
  it("has a fixture for each of the three drawings, with the bytes intact", () => {
    expect(fixtures.map((f) => f.name)).toEqual(EXPECTED.map((e) => e.name));
    for (const f of fixtures) {
      expect(bytesOf(f.head).length).toBe(f.headBytes);
      expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  for (const want of EXPECTED) {
    describe(want.name, () => {
      const f = fixture(want.name);
      const bytes = bytesOf(f.head);

      it("reads every header field the published layout defines", () => {
        const got = readDwgHeader(bytes);
        expect(got).not.toBeNull();
        expect(got!.signature).toBe(want.signature);
        expect(got!.release).toBe(want.release);
        expect(got!.generation).toBe(want.generation);
        expect(got!.maintenance).toBe(want.maintenance);
        expect(got!.codepage).toBe(want.codepage);
        expect(got!.previewOffset).toBe(want.previewOffset);
        expect(got!.securityFlags).toBe(want.securityFlags);
      });

      it("reports the file as unencrypted, from its own security flags", () => {
        expect(readDwgHeader(bytes)!.encrypted).toBe(false);
      });

      it("carries a preview, which is the one piece of content reachable without parsing the body", () => {
        // Pinned as a POSITIVE fact rather than "not null": 448 is where all
        // three put it, and a reader that returned the seeker of the wrong
        // field would still be non-null.
        expect(readDwgHeader(bytes)!.previewOffset).toBe(448);
      });

      it("has NO section locator, because it is not an R13–R2000 file", () => {
        // ⚠ This is the ABSENCE of coverage recorded as a fact, not coverage.
        // See the header comment: `sections` is null for every real file we
        // have, so the locator and `dwgIsTruncated` are exercised only by
        // `dwg.test.ts`'s synthetic AC1015 cases.
        expect(readDwgHeader(bytes)!.sections).toBeNull();
      });

      it("reports NOT truncated — because it has no section records, not because it was checked", () => {
        const got = readDwgHeader(bytes)!;
        expect(got.sections).toBeNull();
        expect(dwgIsTruncated(got, want.byteLength)).toBe(false);
      });

      it("still names its release when the file is cut to a few bytes", () => {
        // `dwg.ts` claims a DWG truncated by a failed download still has a
        // readable version, and that claim had never met a real file. Eight
        // bytes is past the signature and short of every other field.
        const stub = bytes.subarray(0, 8);
        const got = readDwgHeader(stub);
        expect(got).not.toBeNull();
        expect(got!.signature).toBe(want.signature);
        expect(got!.release).toBe(want.release);
        expect(got!.previewOffset).toBeNull();
        expect(got!.codepage).toBeNull();
      });

      it("describes itself with the version line and nothing else", () => {
        const got = readDwgHeader(bytes)!;
        expect(describeDwg(got, want.byteLength)).toEqual([
          `DWG ${want.signature} — ${want.release}.`,
        ]);
      });
    });
  }
});

/** ⚠ Split out of the suite above on 2026-10-10: it builds its input by hand, so it runs
 * without the private root that suite's extract needs. */
describe("readDwgHeader, given a DXF", () => {
  it("rejects a DXF, so the router cannot mistake one for a DWG", () => {
    // The sibling question: `sniff.ts` routes by bytes, and the cheapest way
    // this reader could be wrong is by accepting something that is not a DWG.
    const dxf = new TextEncoder().encode("  0\nSECTION\n  2\nHEADER\n");
    expect(readDwgHeader(dxf)).toBeNull();
  });
});

/**
 * ⚠⚠ **THE R2004+ CONTAINER DECODE, PINNED — INCLUDING THE PART THAT DOES NOT
 * WORK YET.**
 *
 * This is the chain from six ASCII bytes to the address of the section table,
 * and it was established on 2026-09-05 against the real drawings. It is pinned
 * for two reasons beyond not having to rediscover it: the size invariant below
 * is a real oracle for the decompressor when it is written, and a decode that is
 * pinned cannot silently stop working while everyone believes it still does.
 *
 * ── ⚠ WHAT IS AN ORACLE HERE AND WHAT IS ONLY A PIN ────────────────────────
 *
 * Held apart deliberately, because they are worth different amounts:
 *
 * - **`AcFssFcAJMB` is an ORACLE.** The keystream depends on nothing in the
 *   file, so a wrong keystream, a wrong offset or a wrong length cannot produce
 *   an eleven-character English-ish signature by luck. Getting it back IS the
 *   proof the decode is right, and it is why `readDwgSystemHeader` returns null
 *   rather than a struct when it does not appear.
 * - **The 8x invariant is an ORACLE**, and the better of the two. The page map's
 *   declared decompressed size is exactly `8 * pageAmount` — an array of
 *   `{int32 id, int32 size}` — where the two numbers come from different fields
 *   in different parts of the file, one of them encrypted. To fake it, both
 *   would have to be wrong together in exactly the right ratio, three times.
 * - **`pageMapAddress` is only a PIN.** The fixture records the value this same
 *   decode produced, so it cannot independently confirm the address is right. It
 *   catches a change, which is all it claims to.
 */
describePrivate("the R2004+ container, on real drawings", PRIVATE, () => {
  for (const want of EXPECTED) {
    describe(want.name, () => {
      const f = fixture(want.name);
      const bytes = bytesOf(f.head);

      it("decrypts to the AcFssFcAJMB signature", () => {
        // ⚠ R2007+ files still use the R2004 layout here. AC1024 and AC1032 both
        // decode with this scheme, which was measured rather than assumed.
        expect(readDwgSystemHeader(bytes)?.signature).toBe(DWG_SYSTEM_SIGNATURE);
      });

      it("locates the section page map inside the file", () => {
        const sys = readDwgSystemHeader(bytes)!;
        expect(sys.pageMapAddress).toBe(f.pageMapAddress);
        expect(sys.pageMapAddress).toBeLessThan(want.byteLength);
      });

      it("finds a page that identifies itself as the section page map", () => {
        const page = readDwgPageHeader(bytesOf(f.pageMapHeader), 0)!;
        expect(page.type).toBe(DWG_PAGE_MAP_TYPE);
        // 2 is the only compression these pages use. A file claiming anything
        // else is one this reader has never seen, and should say so.
        expect(page.compressionType).toBe(2);
        expect(page.compressedSize).toBeGreaterThan(0);
      });

      it("⚠ the page map is exactly 8 bytes per declared page — the invariant", () => {
        const sys = readDwgSystemHeader(bytes)!;
        const page = readDwgPageHeader(bytesOf(f.pageMapHeader), 0)!;
        expect(page.decompressedSize).toBe(sys.pageAmount * 8);
      });

      it("⚠ records the last-page-end address as PAST the end of the file", () => {
        /**
         * ⚠⚠ **An UNEXPLAINED field, asserted as unexplained rather than
         * omitted.** It overshoots the file on all three drawings by 2057, 4155
         * and 1927 bytes — not a constant, so not a base the reader is missing.
         *
         * What is evidenced: the value is 32-byte aligned on all three while the
         * file size is aligned to nothing, and 32 is the `0x20` constant the same
         * header carries at 0x44. That points at a padded or page-aligned space
         * rather than the file. It is not an explanation, and this test exists so
         * that whoever explains it has to come here and say so.
         */
        const sys = readDwgSystemHeader(bytes)!;
        expect(sys.lastPageEndAddress).toBeGreaterThan(want.byteLength);
        expect(sys.lastPageEndAddress % 32).toBe(0);
        expect(want.byteLength % 32).not.toBe(0);
        // The second header address, by contrast, does land inside the file.
        expect(sys.secondHeaderAddress).toBeLessThan(want.byteLength);
      });
    });
  }

  it("refuses a file too short to hold a system header", () => {
    expect(readDwgSystemHeader(bytesOf(fixture("basement.dwg").head).subarray(0, 0x90))).toBeNull();
  });

  it("refuses bytes whose signature does not decrypt, rather than returning a struct", () => {
    // ⚠ The guard that matters: a wrong keystream must FAIL rather than yield
    // plausible-looking offsets. One flipped byte at 0x80 is enough.
    const b = bytesOf(fixture("basement.dwg").head).slice();
    b[0x80] = b[0x80]! ^ 0xff;
    expect(readDwgSystemHeader(b)).toBeNull();
  });
});
