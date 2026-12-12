import { describe, expect, it } from "vitest";
import { dwgAdler32, dwgSystemPageChecksum, dwgDataPageChecksums } from "./dwgChecksum";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const samples = privateJson("dwg-checksums-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-checksums-real.json")];

/**
 * ⛔⛔⛔ **EVERY NUMBER HERE WAS PRODUCED BY THE REFERENCE APPLICATION.**
 *
 * This is not Draft checking its own arithmetic. `draft-fixtures/dwg-checksums-real.json`
 * holds real page headers and payloads from three drawings, together with the
 * checksums the reference application's own writer computed for them. A wrong
 * algorithm cannot pass; there is nothing to tune.
 *
 * ⚠⚠ That matters more than usual because **nothing in Draft has ever verified a
 * DWG checksum.** The field is parsed and dropped, so there was no prior art to
 * agree with — and no way for the reader's thirty-one test files to have caught a
 * wrong answer.
 */

interface DataPage {
  at: number;
  size: number;
  headerChecksum: number;
  dataChecksum: number;
  startOffsetHigh: number;
  header: string;
  payload: string;
}
interface SystemPage {
  at: number;
  type: number;
  checksum: number;
  header: string;
  payload: string;
}
interface File {
  name: string;
  sha256: string;
  system: SystemPage[];
  data: DataPage[];
}

const FILES = samples as unknown as File[];

/** base64 to bytes without `Buffer`, which would need `@types/node`. */
function bytesOf(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k);
  return out;
}

describePrivate("⚠ the fixture is real, and large enough to matter", PRIVATE, () => {
  it("⚠⚠ vacuity — three drawings, two generations, and real payloads", () => {
    expect(FILES.length).toBe(3);
    for (const f of FILES) {
      expect(f.sha256, `${f.name} has no source hash`).toMatch(/^[0-9a-f]{64}$/);
      expect(f.system.length, `${f.name} has no system pages`).toBeGreaterThan(0);
      expect(f.data.length, `${f.name} has no data pages`).toBeGreaterThan(0);
    }
  });

  /**
   * ⚠ **This does NOT test the chunking, and an earlier version of this comment
   * claimed it did.** Chunked and unchunked agree at every length — see the last
   * describe in this file, where that is asserted. So a long payload cannot pin
   * `0x15B0` and neither can the real files.
   *
   * ▶ What a long payload DOES pin is the accumulator: `sum2` grows as about
   * `n²·127.5`, and a 30 KB page drives it past 10⁹, so an implementation using
   * 32-bit integer arithmetic would wrap here and agree on the short pages. That
   * is worth keeping; it is just a different claim from the one first written.
   */
  it("⚠ at least one payload is large enough to overflow 32-bit accumulators", () => {
    const longest = Math.max(...FILES.flatMap((f) => f.data.map((d) => d.size)));
    expect(longest, "every sample is small — 32-bit wrap would go unnoticed").toBeGreaterThan(
      0x15b0 * 3,
    );
  });
});

describePrivate("⛔⛔⛔ the checksums the reference application wrote, recomputed", PRIVATE, () => {
  for (const file of FILES) {
    it(`⛔⛔ ${file.name}: every SYSTEM page`, () => {
      expect(file.system.length).toBeGreaterThan(0);
      for (const p of file.system) {
        const got = dwgSystemPageChecksum(bytesOf(p.header), bytesOf(p.payload));
        expect(
          got >>> 0,
          `page at 0x${p.at.toString(16)} (type 0x${p.type.toString(16)})`,
        ).toBe(p.checksum >>> 0);
      }
    });

    it(`⛔⛔ ${file.name}: every DATA page, both checksums`, () => {
      expect(file.data.length).toBeGreaterThan(0);
      for (const p of file.data) {
        const got = dwgDataPageChecksums(bytesOf(p.header), bytesOf(p.payload));
        expect(got.data >>> 0, `data checksum, page at 0x${p.at.toString(16)}`).toBe(
          p.dataChecksum >>> 0,
        );
        expect(got.header >>> 0, `header checksum, page at 0x${p.at.toString(16)}`).toBe(
          p.headerChecksum >>> 0,
        );
      }
    });
  }
});

/**
 * ⛔⛔ **THE CHAIN IS THE RULE A WRITER BREAKS SILENTLY.** The data checksum seeds
 * the header checksum. Computed the other way round, both numbers are plausible
 * 32-bit values, the file is rejected, and there is nothing to point at.
 */
describePrivate("⛔ the data page's two checksums are CHAINED, not independent", PRIVATE, () => {
  const first = FILES[0]!.data[0]!;
  const header = bytesOf(first.header);
  const payload = bytesOf(first.payload);

  it("⛔⛔ the header checksum depends on the data checksum", () => {
    const real = dwgDataPageChecksums(header, payload);
    // Seeded with 0 instead of the data checksum — the natural wrong guess.
    const zeroed = header.slice();
    zeroed[24] = zeroed[25] = zeroed[26] = zeroed[27] = 0;
    const unseeded = dwgAdler32(0, zeroed);
    expect(unseeded, "an unseeded header checksum happens to equal the real one").not.toBe(
      real.header,
    );
    expect(real.header).toBe(first.headerChecksum >>> 0);
  });

  /** ⚠ And the field being computed is excluded, which is why it can be recomputed at all. */
  it("⚠ the checksum field itself is excluded from its own input", () => {
    const withJunk = header.slice();
    withJunk[24] = 0xde;
    withJunk[25] = 0xad;
    withJunk[26] = 0xbe;
    withJunk[27] = 0xef;
    expect(dwgDataPageChecksums(withJunk, payload).header).toBe(
      dwgDataPageChecksums(header, payload).header,
    );
  });
});

/**
 * ⛔⛔⛔ **THE DIRECTION THIS FILE COULD NOT SEE, AND THE DEFECT IT HID.**
 *
 * Every sample above is a header **read off disk**, already carrying its data
 * checksum at `0x1C`. That value is summed into the header checksum — only the
 * header checksum's own four bytes are excluded — so a reader's header is always
 * complete and the function was correct in the only direction these tests could
 * exercise.
 *
 * ⚠⚠ **A writer has no finished header.** Measured before the fix, on
 * `basement.dwg`'s first data page: the reference application wrote header
 * checksum `0x72600c94`,
 * a header read off disk reproduced it, and the same header with `0x1C` blank —
 * which is all a writer has — produced `0x6f4b0bc3`. Every other field right, one
 * number silently wrong, and a rejected file.
 *
 * ▶ Found by the container writer, the first caller that had to BUILD a header
 * rather than read one. These tests could not have found it at any effort: the
 * fixture has no unfinished headers in it and never will.
 */
describePrivate("⛔⛔⛔ a header built by a WRITER, not read by a reader", PRIVATE, () => {
  const page = FILES[0]!.data[0]!;

  it("⛔⛔⛔ a header with its data-checksum field blank still checksums correctly", () => {
    const blank = bytesOf(page.header);
    blank[28] = blank[29] = blank[30] = blank[31] = 0;
    const got = dwgDataPageChecksums(blank, bytesOf(page.payload));
    expect(got.data >>> 0, "the data checksum does not depend on the header").toBe(
      page.dataChecksum >>> 0,
    );
    expect(
      got.header >>> 0,
      "the caller was made to place the data checksum first — a writer cannot know that",
    ).toBe(page.headerChecksum >>> 0);
  });

  /**
   * ⚠ The two entry states must agree, or the function has a hidden precondition
   * again in the other direction.
   */
  it("⚠ a finished header and a blank one give the SAME answer", () => {
    const finished = bytesOf(page.header);
    const blank = finished.slice();
    blank[28] = blank[29] = blank[30] = blank[31] = 0;
    const payload = bytesOf(page.payload);
    expect(dwgDataPageChecksums(blank, payload)).toEqual(
      dwgDataPageChecksums(finished, payload),
    );
  });

  /** ⚠⚠ And the caller's array must not change under it — it is borrowed, not owned. */
  it("⚠⚠ the caller's header is not mutated", () => {
    const blank = bytesOf(page.header);
    blank[28] = blank[29] = blank[30] = blank[31] = 0;
    const before = Array.from(blank);
    dwgDataPageChecksums(blank, bytesOf(page.payload));
    expect(Array.from(blank), "the header was written through").toEqual(before);
  });
});

/**
 * ⚠⚠ **WORD 5 IS NOT A CHECKSUM — it is the high half of a 64-bit `startOffset`,
 * and it is ZERO in all 512 data pages measured.** It was on the list of
 * candidate checksum words until the values were printed, and reading it as one
 * would have produced an algorithm that "matched" on every file under 4 GB.
 *
 * ⚠ `readDwgDataPageHeader` returns `startOffset: words[4]` — the low half only.
 * Correct for every file anyone here has, and silently wrong above 4 GB. Recorded
 * rather than fixed: that is the reader's business and this file does not own it.
 */
describePrivate("⚠ the word that looked like a checksum and is not", PRIVATE, () => {
  it("⚠⚠ word 5 is zero in every sampled page", () => {
    const nonZero = FILES.flatMap((f) => f.data).filter((d) => d.startOffsetHigh !== 0);
    expect(
      nonZero.map((d) => `0x${d.at.toString(16)}: ${d.startOffsetHigh}`),
      "a non-zero high word means a file above 4 GB and a truncating reader",
    ).toEqual([]);
  });
});

/**
 * ⚠ Properties of the primitive itself, which the real files exercise but do not
 * isolate. These would not catch a wrong seeding order — the samples above do
 * that — but they pin the arithmetic a refactor would break.
 */
describe("⚠ dwgAdler32's own behaviour", () => {
  it("⚠ the empty input returns the seed unchanged", () => {
    expect(dwgAdler32(0, new Uint8Array(0))).toBe(0);
    expect(dwgAdler32(0x12345678, new Uint8Array(0))).toBe(0x12345678);
  });

  /**
   * ⛔ Order matters — `sum2` accumulates `sum1`, so a permutation of the same
   * bytes gives a different answer. A checksum that did not would be a sum.
   */
  it("⛔ it is order-dependent, so it is not a sum", () => {
    const a = new Uint8Array([1, 2, 3, 4]);
    const b = new Uint8Array([4, 3, 2, 1]);
    expect(dwgAdler32(0, a)).not.toBe(dwgAdler32(0, b));
  });

  it("⚠ the result is unsigned — the top bit is a value, not a sign", () => {
    const heavy = new Uint8Array(4096).fill(0xff);
    expect(dwgAdler32(0, heavy)).toBeGreaterThanOrEqual(0);
  });

  /**
   * ⚠⚠ **PINNED THE OTHER WAY ROUND, because this test asserted the opposite and
   * failed.** I claimed the chunking changes the answer and that therefore 5552
   * was load-bearing. It is not: the modulus is homomorphic over addition, so
   * chunked and unchunked agree exactly. The 5552 bounds a 32-bit accumulator in
   * C, and JS doubles stay exact until `sum2` passes 2^53 — about 8 MB.
   *
   * ⛔ So what this pins is the real property: **the chunk size cannot be read off
   * the real files**, because every page is far too small for it to matter. Any
   * value would pass the reference application's samples above. That is a
   * limit on what those
   * samples prove, and it is worth stating rather than leaving as a number that
   * looks verified.
   */
  it("⚠⚠ chunked and unchunked AGREE — so the real files cannot pin 0x15B0", () => {
    const long = new Uint8Array(0x15b0 * 2 + 17);
    for (let k = 0; k < long.length; k++) long[k] = (k * 31 + 7) & 0xff;
    let s1 = 0;
    let s2 = 0;
    for (const byte of long) {
      s1 += byte;
      s2 += s1;
    }
    const unchunked = (((s2 % 0xfff1) << 16) | (s1 % 0xfff1)) >>> 0;
    expect(dwgAdler32(0, long)).toBe(unchunked);
  });
});
