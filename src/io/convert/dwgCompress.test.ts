import { describe, expect, it } from "vitest";
import { compressDwgType2 } from "./dwgCompress";
import { decompressDwgType2 } from "./dwg";
import { extractPath, itPrivate, privateJson } from "../../testing/privateFixtures";
const objects = privateJson("dwg-objects-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-objects-real.json")];

/**
 * ⛔⛔ **THE DECOMPRESSOR IS A VALIDATED INSTRUMENT, WHICH IS WHY THIS ROUND TRIP
 * IS WORTH MORE THAN THE BIT WRITER'S.**
 *
 * `dwgBitWriter.test.ts` says a round trip through Draft's own reader proves
 * little, because both halves could be wrong together. That objection is much
 * weaker here: `decompressDwgType2` decodes the page maps and object sections of
 * three real drawings from the reference application, and its output is
 * cross-checked against fields
 * from *elsewhere in those files* — the page-map row count against `pageAmount`
 * in the system header, and the page sizes summing exactly to
 * `lastPageEndAddress`. A decompressor that were wrong would not satisfy two
 * independent counts in three files.
 *
 * ⛔ **What it still cannot settle: whether THE REFERENCE APPLICATION accepts
 * the stream.** A legal encoding no real file uses is the same hole the bit
 * writer has. Only opening a written file in the reference application closes
 * it, and nothing here can.
 */

/** base64 to bytes without `Buffer`, which would need `@types/node`. */
function bytesOf(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k);
  return out;
}

const roundTrip = (src: Uint8Array): Uint8Array | null =>
  decompressDwgType2(compressDwgType2(src), src.length);

describe("⛔ a compressed stream decodes back to what went in", () => {
  itPrivate("⛔⛔ real bytes from the reference application survive the trip, byte for byte", PRIVATE, () => {
    interface Row {
      name: string;
      handles: string;
    }
    const files = (objects as unknown as Row[]).filter((f) => f.handles);
    expect(files.length, "the fixtures are missing — this proved nothing").toBe(3);

    for (const file of files) {
      const src = bytesOf(file.handles);
      expect(src.length, `${file.name} is empty`).toBeGreaterThan(1000);
      const back = roundTrip(src);
      expect(back, `${file.name} did not decompress at all`).not.toBeNull();
      expect(back!.length, `${file.name} came back a different length`).toBe(src.length);
      // ⚠ A byte index rather than a deep-equal over megabytes: the failure
      // message has to say WHERE, or it is a wall of hex.
      let firstDiff = -1;
      for (let k = 0; k < src.length; k++) {
        if (src[k] !== back![k]) {
          firstDiff = k;
          break;
        }
      }
      expect(firstDiff, `${file.name} first differs at byte ${firstDiff}`).toBe(-1);
    }
  });

  /**
   * ⚠⚠ **THE LENGTH ENCODING'S OWN BOUNDARIES, which is where a run silently
   * becomes a different length.** The short form covers 4–18; the long form
   * opens at 19 with a 0x0F base and adds 0xFF per zero byte. Each of these sits
   * on one side of a carry.
   */
  it("⛔⛔ every length near a carry survives", () => {
    const lengths = [4, 5, 17, 18, 19, 20, 272, 273, 274, 527, 528, 529, 1000, 65535];
    for (const n of lengths) {
      // ⚠ Not zero-filled: a buffer of zeros would round-trip through almost any
      // bug, including one that emitted a run of the wrong length.
      const src = new Uint8Array(n);
      for (let k = 0; k < n; k++) src[k] = (k * 37 + 11) & 0xff;
      const back = roundTrip(src);
      expect(back, `length ${n} did not decompress`).not.toBeNull();
      expect(Array.from(back!), `length ${n} came back changed`).toEqual(Array.from(src));
    }
  });

  it("⚠ an empty payload is the terminator and nothing else", () => {
    const out = compressDwgType2(new Uint8Array(0));
    // ⛔ THREE bytes, not one: `0x11 0x00 0x00`. See dwgCompressTerminator.test.ts
    // — the reference application refused every file we ever wrote over the
    // two missing zeros.
    expect(Array.from(out)).toEqual([0x11, 0x00, 0x00]);
    expect(decompressDwgType2(out, 0)).toEqual(new Uint8Array(0));
  });

  /**
   * ⛔⛔ **1, 2 AND 3 ARE NOT EXPRESSIBLE, and that is §4.7 rather than a gap
   * here.** The short literal length is `first + 3` for `first` in 1–15, so the
   * shortest run it can spell is 4. ⚠ Refused rather than padded: padding would
   * change the section's contents, and a corrupt section that opens is worse
   * than a writer that stops.
   */
  it("⛔⛔ a 1–3 byte run is REFUSED, not quietly padded", () => {
    for (const n of [1, 2, 3]) {
      expect(() => compressDwgType2(new Uint8Array(n)), `${n} bytes`).toThrow(
        /shortest DWG literal run is 4/,
      );
    }
    expect(() => compressDwgType2(new Uint8Array(4))).not.toThrow();
  });

  /**
   * ⚠ The first byte is a LENGTH, not an opcode — §4.7's *"a compressed section
   * starts with a Literal Length"* — so its high nibble must be clear or the
   * decoder reads it as an opcode and the whole stream desynchronises.
   */
  it("⛔ the opening length byte never sets its high nibble", () => {
    for (const n of [4, 18, 19, 300]) {
      const first = compressDwgType2(new Uint8Array(n))[0]!;
      expect(first & 0xf0, `a run of ${n} opened with 0x${first.toString(16)}`).toBe(0);
    }
  });

  /**
   * ⚠ Honest, and stated as a number rather than left to be discovered: this
   * encodes, it does not compress. Real sections from the reference application
   * are smaller. The point
   * of pinning the overhead is that a matcher landing later must move it DOWN,
   * and a test asserting "no larger than the input" would be satisfied by one
   * that did nothing.
   */
  it("⚠⚠ the overhead is ONE BYTE PER 255, and that is inherent", () => {
    /*
     * ⛔ Measured, after a first version of this test asserted a constant and was
     * wrong: the long literal-length form adds 0xFF per 0x00 byte, so spelling a
     * run of n costs about n/255 bytes of length header. A 2.7 MB object section
     * pays roughly 10.6 KB for its own length.
     *
     * ⚠⚠ It cannot be chunked away. A second literal run must be preceded by a
     * back reference — `litCount` only exists as a tail on an opcode — so
     * literal-only means exactly ONE run, and its length must be spelled in full.
     * The fix is a matcher, not a better length encoding.
     */
    // ⛔ The `+ 2` is the TERMINATOR, which is `0x11 0x00 0x00` and not `0x11`
    // (2026-09-19 — the two bytes the reference application was refusing us
    // over). It was
    // predicted that this case would survive that change and it did not: the
    // terminator is part of every stream, so its own length is in every one of
    // these numbers. ⚠ The tripwire still points the same way — a matcher must
    // move these DOWN — so the constant moved and the assertion did not.
    const expected = (n: number): number => (n <= 18 ? 2 : 3 + Math.floor((n - 19) / 0xff)) + 2;
    for (const n of [4, 18, 19, 100, 10000, 100000]) {
      const grown = compressDwgType2(new Uint8Array(n)).length - n;
      expect(grown, `a run of ${n} grew by ${grown}`).toBe(expected(n));
    }
    // ⚠ A matcher landing later must move this DOWN. Asserting "no larger than
    // the input" would be satisfied by a matcher that did nothing at all.
    expect(compressDwgType2(new Uint8Array(100000)).length).toBeGreaterThan(100000);
  });
});
