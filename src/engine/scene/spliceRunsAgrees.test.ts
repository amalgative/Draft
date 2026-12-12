import { describe, expect, test } from "vitest";
import { spliceRuns, type TextRun } from "./textRuns";
import { editText } from "./textEditRuns";

/**
 * ⚠⚠ **`spliceRuns` AND `editText` MUST AGREE, AND NOTHING WAS COMPARING THEM.**
 *
 * `spliceRuns.test.ts` argues the agreement at length — *"the boundary rule is
 * `editText`'s on purpose"*, *"the same text formatted differently depending on
 * whether a human typed or a field re-evaluated"* — and **never calls
 * `editText` once.** Three cases were written by hand to match what it was
 * believed to do.
 *
 * ⚠ That is a citation rather than a check. The rules were derived correctly —
 * I read the algebra and they match — **but a hand-copied expectation cannot
 * notice either side changing**, and the asymmetry it encodes was itself found
 * by a surviving mutant, so it is exactly the kind of detail that gets
 * "simplified" back.
 *
 * ## ⚠⚠ Where they may legitimately DIFFER, and why this generates only the
 * cases where they may not
 *
 * The two take different inputs on purpose: `editText` RECOVERS the changed span
 * from a common prefix and suffix, because a human edit arrives with no record
 * of what changed; `spliceRuns` is TOLD it, because a field re-evaluation knows.
 * **When the recovery is ambiguous they can differ, and should** — inserting
 * `"ab"` before an existing `"ab"` gives a diff no algorithm can place.
 *
 * ⚠ So every generated edit here inserts and removes text made of a character
 * **that appears nowhere else in the content**, which makes the prefix/suffix
 * recovery exact. Under that condition the two must agree to the character.
 */

const MARK = "Q"; // absent from every fixture below, deliberately

const CONTENTS = [
  "NOT FOR CONSTRUCTION",
  "AMALGATIVE\noffice",
  "abcdef",
  "one two three",
];

const RUNSETS: TextRun[][] = [
  [],
  [{ from: 0, to: 3, bold: true }],
  [{ from: 2, to: 6, italic: true }],
  [
    { from: 0, to: 2, bold: true },
    { from: 4, to: 8, font: "Century Gothic" },
  ],
];

describe("⚠⚠ they agree on every pure INSERTION", () => {
  test("over every content, run set and position", () => {
    let compared = 0;
    for (const content of CONTENTS) {
      expect(content, "the mark must be absent or the diff is ambiguous").not.toContain(MARK);
      for (const runs of RUNSETS) {
        for (let at = 0; at <= content.length; at++) {
          for (const insertedText of [MARK, MARK + MARK]) {
            const after = content.slice(0, at) + insertedText + content.slice(at);
            const told = spliceRuns(runs, [], at, 0, insertedText.length, after.length);
            const recovered = editText({ content, runs }, after);
            expect(
              told.runs,
              `${JSON.stringify(content)} @${at} +${JSON.stringify(insertedText)}`,
            ).toEqual(recovered.runs);
            compared++;
          }
        }
      }
    }
    // ⚠⚠ Non-vacuity twice: the loops ran, AND some case carried a run —
    // "they agree" is satisfied by both returning [].
    expect(compared, "the generator produced nothing").toBeGreaterThan(300);
    expect(spliceRuns([{ from: 0, to: 3, bold: true }], [], 5, 0, 1, 7).runs.length).toBeGreaterThan(0);
  });
});

describe("⚠⚠ and on every pure DELETION — of text that cannot be re-read", () => {
  /**
   * ⚠⚠ **The fixture has to make the DELETION unambiguous too, and my first
   * version did not.** Deleting `ALG` from `AMALGATIVE` leaves `AMGATIVE`, which
   * a diff can equally read as removing `ALG` at 2 or `LGA` at 3 — **incidental
   * overlap between the deleted text and its neighbours.** The two functions then
   * differ legitimately, and the test was accusing them.
   *
   * ⚠ So the deleted span is made of the mark, which appears nowhere else.
   */
  test("over every position in a marked string", () => {
    let compared = 0;
    for (const base of CONTENTS) {
      for (const runs of RUNSETS) {
        for (let at = 0; at <= base.length; at++) {
          for (const width of [1, 2]) {
            const content = base.slice(0, at) + MARK.repeat(width) + base.slice(at);
            const after = base;
            const told = spliceRuns(runs, [], at, width, 0, after.length);
            const recovered = editText({ content, runs }, after);
            expect(told.runs, `${JSON.stringify(content)} @${at} -${width}`).toEqual(
              recovered.runs,
            );
            compared++;
          }
        }
      }
    }
    expect(compared).toBeGreaterThan(300);
  });
});

describe("⛔ they DIFFER on a replacement, and that is the design", () => {
  /**
   * ⚠⚠ **Measured rather than assumed, and it is not a defect in either.**
   *
   * ```
   * content "abcdefgh", run [2,6) bold
   * at=3 del=1 ins=1   BOTH [2,6)     replacement strictly INSIDE the run
   * at=2 del=1 ins=1   splice [2,6)   edit [3,6)      at the run's START
   * at=5 del=1 ins=1   splice [2,6)   edit [2,5)      at the run's END
   * ```
   *
   * **`editText` drops the formatting over a span it cannot map and REPORTS it;
   * `spliceRuns` keeps it.** ⚠ That is right for each: a human replacing the
   * first character of a bold word has changed something the editor cannot
   * attribute, and is told — **a field re-evaluating its own text has not lost
   * any formatting at all**, and telling them so would fire the drop message on
   * a change the drafter never made and cannot see.
   *
   * ⚠ Asserted so the difference cannot drift into an accident.
   */
  const content = "abcdefgh";
  const runs: TextRun[] = [{ from: 2, to: 6, bold: true }];
  const both = (at: number) => {
    const after = content.slice(0, at) + MARK + content.slice(at + 1);
    return {
      splice: spliceRuns(runs, [], at, 1, 1, after.length).runs,
      edit: editText({ content, runs }, after),
    };
  };

  test("strictly inside the run, they AGREE", () => {
    const r = both(3);
    expect(r.splice).toEqual(r.edit.runs);
    expect(r.edit.dropped, "an edit inside a run reported a loss").toBe(false);
  });

  test("⚠⚠ at the run's START they differ, and only `editText` reports a loss", () => {
    const r = both(2);
    expect(r.splice).toEqual([{ from: 2, to: 6, bold: true }]);
    expect(r.edit.runs).toEqual([{ from: 3, to: 6, bold: true }]);
    expect(r.edit.dropped).toBe(true);
  });

  test("⚠ and at its END, the same way round", () => {
    const r = both(5);
    expect(r.splice).toEqual([{ from: 2, to: 6, bold: true }]);
    expect(r.edit.runs).toEqual([{ from: 2, to: 5, bold: true }]);
    expect(r.edit.dropped).toBe(true);
  });
});

/**
 * ⚠⚠ **MUTATION RECORD, because one survivor is EQUIVALENT and should not be
 * mistaken for a hole.**
 *
 * ```
 * moveFrom  i >= end  ->  i > end     KILLED
 * moveTo    i >= end  ->  i > end     KILLED
 * moveFrom  i <= at   ->  i < at      SURVIVES -- provably equivalent
 * ```
 *
 * The last differs only at `i === at`, where the original returns `i` and the
 * mutant returns `at` — **the same number.** ⚠ Recorded rather than chased:
 * a survivor that cannot be killed because nothing distinguishes the two
 * programs is a fact about the code, not a gap in the suite.
 *
 * ⚠ It also cost me a wrong conclusion first: I labelled that mutation *"the
 * `>=` boundary"* and it was the `<=` in the else-branch. **The label did not
 * match the edit**, so I read "survived" as a hole in the boundary coverage
 * that was not there.
 */
describe("⚠ the boundary rule itself", () => {
  test("⚠⚠ and the comparison CAN fail — the instrument, checked", () => {
    /**
     * ⚠ The asymmetry the mutant found: text inserted at a run's FIRST character
     * belongs to neither side. If the two ever disagree about that, this suite
     * must notice — so here is the shape it would take, asserted against a
     * deliberately wrong expectation rather than against the other function.
     */
    const runs: TextRun[] = [{ from: 2, to: 5, bold: true }];
    const told = spliceRuns(runs, [], 2, 0, 2, 8).runs;
    // The run MOVES; it does not swallow. `from` was at the insertion point.
    expect(told).toEqual([{ from: 4, to: 7, bold: true }]);
    expect(told).not.toEqual([{ from: 2, to: 7, bold: true }]);
  });
});
