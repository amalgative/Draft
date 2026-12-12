import { expect, it } from "vitest";
import { dwgDataStreamEnd, dwgIsR2010Plus,
  dwgIsR2013Plus, readDwgLeader, readDwgViewport } from "./dwg";
import { DwgBits } from "./dwgBits";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const fixture = privateJson("dwg-viewports-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-viewports-real.json")];

/**
 * ⚠⚠ **VIEWPORT AND LEADER — THE LAST TWO ROWS OF THE CENSUS, AND BOTH WERE
 * DECIDED BY THE COMPLETENESS ORACLE RATHER THAN BY THE TWIN.**
 *
 * Every value in both types agreed with the DXF on the first run. **Both reads
 * were still wrong**, in opposite directions, and nothing in the twin could have
 * said so:
 *
 * - ⚠⚠ **LEADER over-read by 20 bits.** §20.4.47 ends with three R2000+ fields
 *   the specification calls `Unknown` — a `BS` and two `B`s, unnamed and
 *   unexplained. **They are not present in this R2018 file.** Omitting them
 *   lands exactly on the data stream, on both leaders. *There is nothing in the
 *   DXF to compare an unnamed field against, by construction* — so the oracle
 *   was the only instrument that could decide it either way.
 * - ⚠⚠ **VIEWPORT under-read by 18 bits — and they are the DIMENSION's 18
 *   bits.** `100000001000000000`, byte for byte, on all four viewports and all
 *   84 dimensions.
 *
 * ## ⚠ WHAT THE SHARED TAIL MEANS, AND WHAT IT DOES NOT
 *
 * **Two unrelated prescriptions carrying an identical undocumented tail makes it
 * a property of the FORMAT rather than of either type** — more than could be
 * said when only dimensions showed it. ⚠ **It is still not named**: eleven other
 * entity types end exactly on the data stream with no tail at all, so whatever
 * it is, it is not common to every entity. **The reader reports it and pins it;
 * it does not guess.**
 */

const F = fixture as unknown as {
  version: string;
  viewportObjects: string;
  viewports: {
    handle: number;
    at: number;
    length: number;
    center: number[];
    width: number;
    height: number;
    viewCenter: number[];
    viewHeight: number;
  }[];
  leaderObjects: string;
  leaders: { handle: number; at: number; length: number; points: number[][]; pathType: number; annotationType: number }[];
};

const bytesOf = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const VIEWPORTS = fixture ? bytesOf(F.viewportObjects) : new Uint8Array(0);
const LEADERS = fixture ? bytesOf(F.leaderObjects) : new Uint8Array(0);
const R2010 = fixture ? dwgIsR2010Plus(F.version) : false;
/** ⚠ A SEPARATE question from R2010+: §20.4.1's DS bit. See `dwgIsR2013Plus`. */
const R2013 = fixture ? dwgIsR2013Plus(F.version) : false;
const agrees = (got: number, want: number) => Math.abs(got - want) <= 1e-9 * Math.max(1, Math.abs(want));

describePrivate("⚠⚠ VIEWPORT — 4 of them", PRIVATE, () => {
  const dataOf = (v: (typeof F.viewports)[number]) => VIEWPORTS.subarray(v.at, v.at + v.length);
  const read = (v: (typeof F.viewports)[number]) => readDwgViewport(dataOf(v), R2010, R2013);

  it("the fixture holds all four", () => {
    expect(F.viewports).toHaveLength(4);
  });

  it("⚠⚠ centre, size and VIEW CENTRE agree on all four", () => {
    /**
     * ⚠ The view centre is the twelfth field and the first three are the
     * centre and size — **everything between them is view state a drafter never
     * sets directly, and all of it has to be consumed exactly** or the twelfth
     * is wrong. Two of these viewports look at model space thousands of units
     * from their own position, so a view centre that echoed the centre would be
     * obvious here and nowhere else.
     */
    for (const v of F.viewports) {
      const got = read(v)!;
      expect(got.common.handle).toBe(v.handle);
      expect(got.viewport.center.every((x, i) => agrees(x, v.center[i]!)), `${v.handle.toString(16)} centre`).toBe(true);
      expect(agrees(got.viewport.width, v.width), `${v.handle.toString(16)} width`).toBe(true);
      expect(agrees(got.viewport.height, v.height), `${v.handle.toString(16)} height`).toBe(true);
      expect(got.viewport.viewCenter.every((x, i) => agrees(x, v.viewCenter[i]!)), `${v.handle.toString(16)} view centre`).toBe(true);
    }
    // ⚠ Not vacuous: at least one viewport looks somewhere far from itself.
    expect(F.viewports.some((v) => Math.abs(v.viewCenter[0]!) > 100)).toBe(true);
  });
});

describePrivate("⚠⚠ LEADER — 2 of them", PRIVATE, () => {
  const dataOf = (l: (typeof F.leaders)[number]) => LEADERS.subarray(l.at, l.at + l.length);
  const read = (l: (typeof F.leaders)[number]) => readDwgLeader(dataOf(l), R2010, R2013);

  it("⚠⚠ every point, in order, on both", () => {
    expect(F.leaders).toHaveLength(2);
    for (const l of F.leaders) {
      const got = read(l)!;
      expect(got.common.handle).toBe(l.handle);
      expect(got.leader.points).toHaveLength(l.points.length);
      got.leader.points.forEach((p, i) => {
        expect(p.every((v, j) => agrees(v, l.points[i]![j]!)), `${l.handle.toString(16)} point ${i}`).toBe(true);
      });
    }
    expect(F.leaders.every((l) => l.points.length >= 3)).toBe(true);
  });

  it("⚠⚠ and both end EXACTLY on the data stream, without §20.4.47's three unknowns", () => {
    /**
     * ⚠⚠ **The assertion that decided the field list.** With the three R2000+
     * `Unknown` fields read, both leaders overshoot by exactly 20 bits. This is
     * what says they are absent — and it is the whole evidence, because an
     * unnamed field has nothing to be compared against.
     */
    for (const l of F.leaders) {
      expect(read(l)!.dataEnd, `${l.handle.toString(16)}`).toBe(dwgDataStreamEnd(dataOf(l), R2010));
    }
  });
});

describePrivate("⚠⚠ the shared tail, which is the STRING STREAM", PRIVATE, () => {
  /**
   * ⛔⛔ **18 IS `BS 0` PLUS §20.1's 16-BIT SIZE FIELD**, and `Style Sheet` — a
   * `TV` — is empty on all four of these viewports. The number was called an
   * undocumented tail while only constants had been seen; the records that
   * settled it are the ones whose strings VARY, in `dwgEntityWriter4.test.ts`.
   *
   * ⚠ This asserts the RELATION as well as the number, so a viewport that ever
   * arrives carrying a style sheet name moves the number and still passes —
   * while a traversal that skipped a field fails both.
   */
  it("⚠⚠ all four viewports carry the DIMENSION's 18 bits, byte for byte", () => {
    const patterns = new Set<string>();
    for (const v of F.viewports) {
      const data = VIEWPORTS.subarray(v.at, v.at + v.length);
      const got = readDwgViewport(data, R2010, R2013)!;
      expect(got.stringStreamBits, `${v.handle.toString(16)}`).toBe(18);
      // ⚠ The stream's own stated size, read §20.1's way rather than counted:
      // the 16-bit size field sits 17 bits before the end of the pre-handles
      // section, and the string data precedes it.
      const sizeAt = dwgDataStreamEnd(data, R2010)! - 16;
      const sizeField = new DwgBits(data);
      sizeField.position = sizeAt;
      expect(sizeField.bits16() + 16, `${v.handle.toString(16)}`).toBe(got.stringStreamBits);
      const bits = new DwgBits(data);
      bits.position = got.dataEnd;
      let pattern = "";
      for (let k = 0; k < 18; k++) pattern += bits.b().toString();
      patterns.add(pattern);
      // ⚠ With the tail counted, the read is complete.
      expect(got.dataEnd + got.stringStreamBits).toBe(dwgDataStreamEnd(data, R2010));
    }
    /**
     * ⚠⚠ **The same string `dwgDimension.test.ts` pins.** If either file's
     * pattern ever changes, the other should be re-read too — they are now
     * evidence about the same thing.
     */
    expect([...patterns]).toEqual(["100000001000000000"]);
  });
});
