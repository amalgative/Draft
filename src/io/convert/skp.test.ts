import { describe, expect, test } from "vitest";
import { describeSkp, isSkpFailure, readSkp } from "./skp";
import { buildCfb, utf16le, utf16leBom } from "./__fixtures__/cfb";

const ascii = (text: string) => new Uint8Array([...text].map((c) => c.charCodeAt(0)));

/**
 * A native `.skp` head: signature, UTF-16 terminator, then two version integers.
 *
 * ⛔⛔ **`fill` IS THE WHOLE REASON THIS FIXTURE WAS REWRITTEN.** It used to hand
 * back a ZERO-FILLED buffer, and the reader locates the version by scanning
 * forward for two zero bytes — so the scan found its terminator on the very first
 * comparison **every time, in every test**. Measured: `steps = 0` in both the
 * with-BOM and without-BOM cases. The loop body had never executed under test, and
 * the test below that exists to justify the scan was exercising none of it.
 *
 * ⚠ A zero-filled buffer is not a small simplification of a real file. It is the
 * one buffer in which "scan until you find nothing" cannot fail, which is the
 * property under test.
 */
function skp(opts: {
  major: number;
  minor: number;
  bom?: boolean;
  totalLength?: number;
  /** Bytes between the signature and the terminator — the signature as a PREFIX. */
  pad?: number;
  /** Omit the terminator entirely: the shape a length-prefixed header has. */
  terminator?: false;
  /**
   * A little-endian `u32` written immediately after the signature — a length
   * prefix, say. ⚠ Small values contain their own zero bytes; see the pinned test.
   */
  bodyU32?: number;
  /** Filler for everything not written explicitly. Never 0 by default. */
  fill?: number;
}): Uint8Array {
  const sig = opts.bom === false ? utf16le("SketchUp Model") : utf16leBom("SketchUp Model");
  const bytes = new Uint8Array(opts.totalLength ?? 256).fill(opts.fill ?? 0x41);
  bytes.set(sig, 0);
  const view = new DataView(bytes.buffer);
  if (opts.bodyU32 !== undefined) view.setUint32(sig.length, opts.bodyU32, true);
  if (opts.terminator === false) {
    /*
     * ⛔⛔ **NO INTEGERS EITHER, and this cost two failing tests to learn.** Writing
     * them "somewhere plausible" defeated the option: `setUint32(x, 9, true)` lays
     * down `09 00 00 00`, whose second and third bytes ARE a NUL pair, so the scan
     * found a terminator in a fixture built to have none. A header with no
     * terminator has no defined place for the integers — that is the point of it.
     */
    return bytes;
  }
  const pad = opts.pad ?? 0;
  const term = sig.length + pad;
  if (term + 2 <= bytes.length) {
    bytes[term] = 0;
    bytes[term + 1] = 0;
  }
  // The integers follow the terminator — written only when the buffer has room for
  // them, so a deliberately-short `totalLength` produces a genuinely truncated file
  // rather than a fixture that throws.
  const at = term + 2;
  if (at + 8 <= bytes.length) {
    view.setUint32(at, opts.major, true);
    view.setUint32(at + 4, opts.minor, true);
  }
  return bytes;
}

describe("a native SKP model", () => {
  test("the header version integers are read", () => {
    const got = readSkp(skp({ major: 30, minor: 2 }));
    if (isSkpFailure(got)) throw new Error(got.error);

    expect(got.container).toBe("native");
    expect(got.version).toEqual({ major: 30, minor: 2 });
  });

  test("the integers are found whether or not a byte-order mark precedes them", () => {
    // The reason the terminator is SCANNED for rather than assumed at a fixed
    // offset: a two-byte error here would silently report the wrong version.
    const withBom = readSkp(skp({ major: 21, minor: 1, bom: true }));
    const without = readSkp(skp({ major: 21, minor: 1, bom: false }));
    if (isSkpFailure(withBom) || isSkpFailure(without)) throw new Error("both should parse");
    expect(withBom.version).toEqual({ major: 21, minor: 1 });
    expect(without.version).toEqual(withBom.version);
  });

  /**
   * ⛔ **The scan RUNNING, which no test used to make it do.** The signature is the
   * head of a longer string here, so the terminator is 24 bytes further on and the
   * loop must actually walk to it. With the old zero-filled fixture this case was
   * indistinguishable from the one above.
   */
  test("the signature may be the HEAD of a longer string — the scan walks to the end of it", () => {
    const got = readSkp(skp({ major: 24, minor: 7, pad: 24 }));
    if (isSkpFailure(got)) throw new Error(got.error);
    expect(got.version).toEqual({ major: 24, minor: 7 });
  });

  test("the product name is null, and the report SAYS the mapping is unknown", () => {
    // ⚠ This is the module's central honesty claim, so it is asserted rather than
    // left to a comment. Asserting a year we have not verified against real files
    // would be worse than saying nothing, because it would be believed.
    const got = readSkp(skp({ major: 30, minor: 2 }));
    if (isSkpFailure(got)) throw new Error(got.error);

    expect(got.product).toBeNull();
    expect(got.notes.join(" ")).toMatch(/cannot map that to a known SKP release/);
    expect(describeSkp(got)[0]).toBe("SKP model.");
  });

  test("a truncated header reports the truncation rather than a bogus version", () => {
    const got = readSkp(skp({ major: 1, minor: 0, totalLength: 34 }));
    if (isSkpFailure(got)) throw new Error(got.error);
    expect(got.version).toBeNull();
    expect(got.notes.join(" ")).toMatch(/truncated/);
  });
});

/**
 * ⛔⛔⛔ **THE READER USED TO REPORT A VERSION IT INVENTED, AND SAY NOTHING.**
 *
 * The version is located by scanning forward for two zero bytes. That scan was
 * unbounded — it ran to the end of the file — so on any layout WITHOUT a UTF-16
 * terminator it anchored on the first incidental pair of zeros anywhere ahead and
 * read the next eight bytes as a version. Measured over ordinary non-zero content:
 * 436 steps past the signature, reporting `4022250974.1144201745`, **with no note
 * and no refusal.**
 *
 * ⚠⚠ A length-prefixed header carries no terminator, which is what MFC's own string
 * serialisation writes — so this is not a hypothetical shape, it is the shape the
 * one thing we know about this file family predicts.
 *
 * ⚠ These tests do NOT show the number is right when one IS produced. Nothing here
 * can: no `.skp` corpus has been read. They show that a wrong guess now produces a
 * stated absence instead of a number a drafter has no way to doubt.
 */
describe("⛔ a header whose layout is not the assumed one", () => {
  test("⛔⛔ no terminator at all — no version, and the report SAYS so", () => {
    const got = readSkp(skp({ major: 9, minor: 9, terminator: false, totalLength: 512 }));
    if (isSkpFailure(got)) throw new Error(got.error);
    expect(got.version, "a version was invented from whatever followed").toBeNull();
    expect(got.notes.join(" ")).toMatch(/not laid out the way this build expects/);
  });

  test("⛔⛔ a terminator BEYOND the window is not chased — this is the 436-step case", () => {
    // The integers are really there, 200 bytes out, and they would decode cleanly.
    // Reading them would be reading an unrelated part of the file.
    const got = readSkp(skp({ major: 4022250974, minor: 1144201745, pad: 200, totalLength: 512 }));
    if (isSkpFailure(got)) throw new Error(got.error);
    expect(got.version, "the scan chased a NUL pair 200 bytes past the signature").toBeNull();
    expect(got.notes.join(" ")).toMatch(/not laid out the way this build expects/);
  });

  /**
   * ⚠⚠ **THE TEETH.** Without this the two tests above pass against a reader that
   * has simply stopped reporting versions at all — which would be a different
   * defect wearing the same green. The SAME fixture with the terminator inside the
   * window must still produce the number.
   */
  test("⚠⚠ TEETH — the identical file with the terminator in range still reports it", () => {
    const got = readSkp(skp({ major: 4022250974, minor: 1144201745, pad: 20, totalLength: 512 }));
    if (isSkpFailure(got)) throw new Error(got.error);
    expect(got.version, "the reader now refuses everything, which is not the fix").toEqual({
      major: 4022250974,
      minor: 1144201745,
    });
  });

  /**
   * ⚠ The bound is 128 bytes past the signature — 64 UTF-16 units. Pinned on BOTH
   * sides, because a limit asserted only from the failing side is satisfied by a
   * limit of zero.
   */
  test("⚠ the window's edge, from both sides", () => {
    const inside = readSkp(skp({ major: 5, minor: 5, pad: 126, totalLength: 512 }));
    const outside = readSkp(skp({ major: 5, minor: 5, pad: 128, totalLength: 512 }));
    if (isSkpFailure(inside) || isSkpFailure(outside)) throw new Error("both should parse");
    expect(inside.version, "126 bytes is inside the window").toEqual({ major: 5, minor: 5 });
    expect(outside.version, "128 bytes is past it").toBeNull();
  });

  /**
   * ⛔ Unbounded, the walk covered 2 MB in 3.3 ms — so a 400 MB model spent most of
   * a second reaching a conclusion. `SIGNATURE_SEARCH_LIMIT` was given exactly this
   * objection in a comment sixteen lines above the scan that did not have it.
   *
   * ⚠⚠ **THIS TEST DOES NOT PIN THE BOUND, and a mutation said so.** Raising
   * `HEADER_SCAN_LIMIT` to 100,000,000 left it green: with no zero byte anywhere in
   * the file an unbounded scan also finds nothing and also reports no version. What
   * it pins is that a megabyte of unrecognised header is REFUSED rather than
   * mined — the distance is pinned by the two tests above it.
   *
   * ⚠ A duration would pin the bound directly and is not worth the flake on a
   * shared machine; the edge test does it deterministically instead.
   */
  test("⚠ a megabyte with no terminator is not walked to its end", () => {
    const got = readSkp(skp({ major: 1, minor: 1, terminator: false, totalLength: 1_048_576 }));
    if (isSkpFailure(got)) throw new Error(got.error);
    expect(got.version).toBeNull();
    expect(got.notes.join(" ")).toMatch(/not laid out the way this build expects/);
  });

  /**
   * ⚠⚠⚠ **PINNED AS KNOWN-WRONG. THE BOUND LIMITS THE DISTANCE, NOT THE ERROR.**
   *
   * This was found by accident: the fixture above wrote `major: 9` as a
   * little-endian `u32` into a file built to have NO terminator, and the reader
   * found one anyway — because `09 00 00 00` carries a NUL pair in its own middle
   * two bytes. **Every small integer in a binary header does.** A length prefix of
   * 14 is `0E 00 00 00`.
   *
   * ⛔ So a real length-prefixed `.skp` header would very likely anchor two bytes
   * into its own length field and report the bytes after it, well inside the
   * 128-byte window. The bound stops the scan chasing zeros hundreds of bytes away;
   * it does nothing about zeros that are right there.
   *
   * ⚠ There is no honest fix without a corpus. A plausibility range on the integers
   * would be the invented claim `PRODUCTS` exists to refuse, and a stricter anchor
   * needs to know the real layout. **So this asserts the WRONG answer**, on purpose:
   * when someone reads a real file and the layout is known, this test fails, and
   * the failure is the notification. Delete it then — do not weaken it.
   */
  test("⚠⚠⚠ KNOWN-WRONG — a small length prefix supplies its own false terminator", () => {
    const got = readSkp(skp({ major: 0, minor: 0, terminator: false, bodyU32: 14, totalLength: 512 }));
    if (isSkpFailure(got)) throw new Error(got.error);
    expect(
      got.version,
      "if this is now null the layout became known — delete this test, do not relax it",
    ).toEqual({ major: 0x41414141, minor: 0x41414141 });
  });

  /**
   * ⚠ And it is a DIFFERENT report from a short file. "Truncated" tells a drafter
   * their file is damaged; this one tells them Draft did not understand it. Saying
   * the first when the second is true sends someone hunting for a fault in a file
   * that is fine.
   */
  test("⚠ 'not understood' is not reported as 'truncated'", () => {
    const got = readSkp(skp({ major: 1, minor: 1, terminator: false, totalLength: 512 }));
    if (isSkpFailure(got)) throw new Error(got.error);
    expect(got.notes.join(" ")).not.toMatch(/truncated/);
  });
});

describe("the pre-2013 CFB-wrapped models", () => {
  test("a CFB container is reported as such rather than parsed as a native header", () => {
    const got = readSkp(buildCfb([{ name: "SketchUp", data: ascii("x") }]));
    if (isSkpFailure(got)) throw new Error(got.error);

    expect(got.container).toBe("cfb");
    expect(got.version).toBeNull();
    expect(got.notes.join(" ")).toMatch(/before 2013/);
    expect(got.entries).toHaveLength(1);
  });
});

describe("a file that is not an SKP model", () => {
  test("is refused by name", () => {
    const got = readSkp(ascii("some other file entirely"));
    expect(isSkpFailure(got)).toBe(true);
    if (isSkpFailure(got)) expect(got.error).toMatch(/no SKP header signature/);
  });

  test("ASCII text spelling the signature does not count as one", () => {
    // The signature is UTF-16; matching ASCII would make a README a model.
    expect(isSkpFailure(readSkp(ascii("SketchUp Model")))).toBe(true);
  });

  test("a signature beyond the search window is not hunted for", () => {
    // Bounded on purpose: the signature is guaranteed at the head, and scanning a
    // 400 MB file to conclude "not an SKP model" would be the slowest possible
    // route to an answer the first sixty bytes already gave.
    const bytes = new Uint8Array(256);
    bytes.set(utf16le("SketchUp Model"), 100);
    expect(isSkpFailure(readSkp(bytes))).toBe(true);
  });
});
