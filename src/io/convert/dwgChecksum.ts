/**
 * The checksums every R2004+ DWG page carries — **derived, not ported.**
 *
 * ## ⛔⛔ DRAFT HAS READ DWG FOR MONTHS AND HAS NEVER VERIFIED ONE
 *
 * `DwgPageHeader.checksum` is parsed at `dwg.ts:473` and read by **nothing** in
 * the whole tree — no consumer, no test. A reader may ignore a checksum: the
 * bytes are already there and presumed good. **A writer cannot**, because
 * other CAD programs validate them, so a file Draft writes is rejected until
 * these are right. That is the shape of the writer's real work: *a mature
 * reader is not evidence a format is understood well enough to write it*, and
 * none of the gap is visible from the reading code.
 *
 * ⚠⚠ **The data pages were worse than un-consumed — they were never DECODED.**
 * `readDwgDataPageHeader` deobfuscates eight words and returns five. Words 6 and
 * 7 are these two checksums and appear in no interface at all, so the sweep that
 * found 38 parsed-and-dropped fields could not see them. Word 5, also dropped, is
 * **zero in all 512 data pages measured** — it is the high half of a 64-bit
 * `startOffset`, which the reader silently truncates to 32 bits. Correct for
 * every file under 4 GB.
 *
 * ## The algorithm, and how it was established
 *
 * Adler-32 with §4's 5552-byte (`0x15B0`) chunking. Every constant below was
 * checked against real files rather than taken from a document:
 *
 * | | matched |
 * |---|---|
 * | system page: `adler(adler(0, header with checksum zeroed), payload)` | **6 / 6** |
 * | data page, data checksum (word 7): `adler(0, payload)` | **512 / 512** |
 * | data page, header checksum (word 6): `adler(dataChecksum, header with word 6 zeroed)` | **512 / 512** |
 *
 * across `basement.dwg` (AC1032), `6200-004 GUEST ROOM.dwg` (AC1024) and
 * `Amalagtive_template.dwt` (AC1032). ⚠ Five competing hypotheses — unseeded,
 * seeded with 1, header-then-data reversed, header alone, data alone — scored
 * **0** on every sample, which is what makes the fit a measurement rather than a
 * coincidence.
 *
 * ⚠⚠ **The two data-page checksums are CHAINED**, and that is the one rule a
 * writer gets wrong silently: the data checksum seeds the header checksum. Order
 * them the other way and both numbers are plausible 32-bit values and the file is
 * rejected with nothing to point at.
 */

/**
 * §4's Adler-32, seeded.
 *
 * ⚠⚠ **THE CHUNKING IS MATHEMATICALLY INERT HERE, and this note said the
 * opposite until its own test refuted it.** I wrote that "the chunking changes
 * the result", which is false: the modulus is homomorphic over addition, so
 * applying it per chunk and applying it once give the same answer in exact
 * arithmetic. The 5552 exists to stop a 32-bit accumulator overflowing in C.
 *
 * ▶ It is kept anyway, and the reason is a real one rather than fidelity for its
 * own sake: `sum2` grows as roughly `n²·127.5`, so an unchunked JS run loses
 * exactness past 2^53 — about **8 MB** of input. DWG pages are tens of kilobytes,
 * so it never bites on a page; it costs nothing and removes the question.
 */
export function dwgAdler32(seed: number, data: Uint8Array): number {
  let sum1 = seed & 0xffff;
  let sum2 = (seed >>> 16) & 0xffff;
  let i = 0;
  while (i < data.length) {
    const end = i + Math.min(data.length - i, 0x15b0);
    for (; i < end; i++) {
      sum1 += data[i]!;
      sum2 += sum1;
    }
    sum1 %= 0xfff1;
    sum2 %= 0xfff1;
  }
  return ((sum2 << 16) | (sum1 & 0xffff)) >>> 0;
}

/** A copy of `bytes` with the four bytes at `at` zeroed — the field being computed. */
function withoutField(bytes: Uint8Array, at: number): Uint8Array {
  const out = bytes.slice();
  out[at] = 0;
  out[at + 1] = 0;
  out[at + 2] = 0;
  out[at + 3] = 0;
  return out;
}

/** Where the checksum sits in the 20-byte system page header. */
const SYSTEM_CHECKSUM_AT = 16;
/** Where the two checksums sit in the 32-byte data page header, DEOBFUSCATED. */
const DATA_HEADER_CHECKSUM_AT = 24;

/**
 * The checksum for a system page — the section page map and the section map.
 *
 * `header` is the 20 bytes as they appear on disk (these are not obfuscated);
 * its own checksum field is zeroed here rather than by the caller, so there is
 * one place that knows which four bytes are excluded.
 */
export function dwgSystemPageChecksum(header: Uint8Array, payload: Uint8Array): number {
  return dwgAdler32(dwgAdler32(0, withoutField(header, SYSTEM_CHECKSUM_AT)), payload);
}

/** Where the DATA checksum sits in the same header, deobfuscated. */
const DATA_DATA_CHECKSUM_AT = 28;

/**
 * The two checksums for a data page.
 *
 * ⚠⚠ `header` must be the **deobfuscated** 32 bytes — the plaintext words, not
 * what is on disk. Every data page header is XORed with `0x4164536B ^ address`,
 * and checksumming the obfuscated form would make the value depend on where the
 * page happened to land.
 *
 * ⛔ The order is the contract: `data` first, then `header` seeded with it.
 *
 * ## ⛔⛔ THE DATA CHECKSUM IS INSIDE THE HEADER CHECKSUM'S INPUT, AND THIS
 * ## FUNCTION USED TO MAKE THE CALLER KNOW THAT
 *
 * Only the header checksum's own four bytes are excluded. The data checksum at
 * `0x1C` is **summed**, so it must already be sitting in the header when the
 * header checksum is taken. A reader always has it there; **a writer does not**,
 * and the obvious single call produced a header checksum that was wrong while
 * every other field was right.
 *
 * ⚠⚠ This was invisible to `dwgChecksum.test.ts` by construction: every sample
 * it has is a header **read off disk**, already carrying its data checksum. The
 * function was correct in the only direction its tests could exercise. It was
 * found by the container writer, the first caller that had to BUILD a header.
 *
 * ▶ So the value is placed here rather than demanded of the caller. The result is
 * the same for a finished header — the bytes written are the bytes already
 * there — and correct for an unfinished one.
 */
export function dwgDataPageChecksums(
  header: Uint8Array,
  payload: Uint8Array,
): { data: number; header: number } {
  const data = dwgAdler32(0, payload);
  // ⚠ A copy: a caller's header must not change under it, and `withoutField`
  // copies again for the excluded field. Cheap at 32 bytes.
  const withData = header.slice();
  new DataView(withData.buffer, withData.byteOffset, withData.byteLength).setUint32(
    DATA_DATA_CHECKSUM_AT,
    data,
    true,
  );
  return {
    data,
    header: dwgAdler32(data, withoutField(withData, DATA_HEADER_CHECKSUM_AT)),
  };
}
