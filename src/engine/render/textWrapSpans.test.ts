import { describe, expect, test } from "vitest";
import { wrapSpans } from "./textRenderer";

/**
 * ⚠⚠ **WHERE EACH DISPLAYED LINE SITS INSIDE `content`.**
 *
 * §8.2's runs are ranges into `content`, so a renderer handed only the TEXT of a
 * line cannot tell which formatting covers it. `wrapSpans` answers in offsets,
 * and `wrapLines` now delegates to it — one algorithm, not two.
 */

/** A measure with no canvas: proportional to length, which is all wrapping needs. */
const CHAR = 7;
const CASES: string[] = [
  "",
  "one",
  "one two three four five six seven eight",
  "line one\nline two",
  "\n\nleading and trailing blanks\n\n",
  "  leading spaces kept when unwrapped",
  "trailing spaces   ",
  "a  double  spaced  sentence  that  has  to  wrap  somewhere",
  "supercalifragilisticexpialidocious is one unbreakable word",
  "NOT FOR CONSTRUCTION",
  "THIS DRAWING IS AN INSTRUMENT OF SERVICE AND PROPERTY OF AMALGATIVE",
  "tabs\tand\tspaces mixed in a line that wraps",
  "one\n\ntwo",
  "   ",
];

/**
 * ⚠⚠ **THE ORACLE COMPARISON THAT USED TO BE HERE HAS BEEN RETIRED, ON PURPOSE.**
 *
 * `wrapSpans` began as a second implementation of `wrapLines`, and this file
 * compared them over **448 combinations** — 14 texts, 8 widths, 4 width factors,
 * trimming included. They agreed on every one, **and that is what justified
 * merging them**: `wrapLines` now delegates here, so there is one algorithm.
 *
 * ⚠ The comparison was then deleted rather than left passing, because **a
 * function compared to itself through a delegation proves nothing** — it would
 * have stayed green for ever while watching nothing, which is the exact shape
 * this repo keeps cataloguing. What remains below is what the oracle could never
 * see: that the offsets point at the RIGHT characters.
 */

describe("⚠⚠ the offsets are REAL positions, not just a way to rebuild the strings", () => {
  test("every span lies inside the content, in order, and never overlaps", () => {
    /**
     * ⚠ The property the renderer depends on that the oracle comparison cannot
     * see: two spans could reproduce the right STRINGS from wrong places if the
     * content repeats itself, and then a run would be looked up against the
     * wrong characters.
     */
    for (const content of CASES) {
      for (const width of [undefined, 20, 50]) {
        const spans = wrapSpans(content, width, 1, (a, b) => (b - a) * CHAR);
        let last = -1;
        for (const s of spans) {
          expect(s.from, JSON.stringify(content)).toBeGreaterThanOrEqual(0);
          expect(s.to).toBeLessThanOrEqual(content.length);
          expect(s.to).toBeGreaterThanOrEqual(s.from);
          expect(s.from, "spans went backwards").toBeGreaterThanOrEqual(last);
          last = s.to;
        }
      }
    }
  });

  test("⚠⚠ a repeated word is located at the RIGHT occurrence", () => {
    /**
     * The case the string comparison is blind to by construction. "ab ab ab"
     * wrapped to one word per line gives three identical strings; only the
     * offsets say which is which, and a run on the SECOND one must not paint
     * the first.
     */
    const content = "ab ab ab";
    const spans = wrapSpans(content, 2 * CHAR, 1, (a, b) => (b - a) * CHAR);
    expect(spans.map((s) => content.slice(s.from, s.to))).toEqual(["ab", "ab", "ab"]);
    expect(spans.map((s) => s.from)).toEqual([0, 3, 6]);
  });

  test("⚠ an unwrapped multi-line text maps each line to its own place", () => {
    const content = "one\ntwo\nthree";
    expect(wrapSpans(content, undefined, 1, (a, b) => (b - a) * CHAR)).toEqual([
      { from: 0, to: 3 },
      { from: 4, to: 7 },
      { from: 8, to: 13 },
    ]);
  });
});
