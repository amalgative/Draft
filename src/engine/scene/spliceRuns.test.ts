import { describe, expect, it } from "vitest";
import { spliceRuns, type TextField, type TextRun } from "./textRuns";

/**
 * ⚠⚠ **THE SPLICE A FIELD RE-EVALUATION USES, AND THE REASON IT IS NOT
 * `editText`.**
 *
 * `editText` maps runs by common prefix and suffix, because a human edit arrives
 * with no record of what changed. **A field re-evaluation knows exactly which
 * span changed and what it became** — routing it through that heuristic throws
 * the knowledge away and lets incidental character overlap decide the answer.
 *
 * ⚠ The consequence is worse than imprecision: `editText`'s `dropped` flag
 * exists so a drafter who loses formatting *finds out from Draft rather than
 * from a plot*. **A sheet number going `9` to `10` shares no useful prefix or
 * suffix**, so it would fire on a change the drafter did not make and cannot
 * see — and a warning that fires on nothing they did is one they learn to
 * dismiss, which is how it stops being there for the edit that really did lose
 * their bold.
 */
describe("⚠⚠ splicing text moves its runs and its fields together", () => {
  const bold = (from: number, to: number): TextRun => ({ from, to, bold: true });
  const field = (from: number, to: number): TextField => ({ from, to, kind: "sheetNumber" });

  it("a run entirely BEFORE the splice does not move", () => {
    // "Sheet 9 of 12" -> "Sheet 10 of 12": splice at 6, remove 1, insert 2.
    const r = spliceRuns([bold(0, 5)], [], 6, 1, 2, 14);
    expect(r.runs).toEqual([{ from: 0, to: 5, bold: true }]);
  });

  it("a run entirely AFTER the splice moves by the delta", () => {
    const r = spliceRuns([bold(8, 13)], [], 6, 1, 2, 14);
    expect(r.runs).toEqual([{ from: 9, to: 14, bold: true }]);
  });

  /**
   * ⚠ The boundary rule is `editText`'s on purpose. **Two different answers to
   * "does this run cover the new characters" is a bug a drafter will see and
   * never be able to describe** — the same text, formatted differently
   * depending on whether a human or a field changed it.
   */
  it("⚠ a run spanning the splice EXTENDS over the new text", () => {
    const r = spliceRuns([bold(0, 13)], [], 6, 1, 2, 14);
    expect(r.runs).toEqual([{ from: 0, to: 14, bold: true }]);
  });

  /**
   * ⚠⚠ **The field being replaced gets an EXACT range, not a rule-governed
   * one.** It was replaced wholesale, so none of the boundary reasoning applies
   * to it — and passing it is what says so.
   */
  /**
   * ⚠⚠ **THIS PINS AN EQUIVALENCE THAT COST A SURVIVING MUTANT TO FIND.**
   *
   * `ea` asked for the replaced field's new range to be EXACT rather than
   * rule-governed, and it was written that way — then a mutant replacing the
   * exact branch with the ordinary rule **survived every test in this file**.
   * Not a fixture gap: *the two are provably identical.* The replaced field's
   * `from` IS the splice point, so it does not move; its `to` IS the end of the
   * removed span, so it moves by the delta to `at + inserted`.
   *
   * ⚠ So the branch is gone and this is what guards its absence: if the
   * boundary rule ever stops producing the exact range, this fails.
   */
  it("⚠⚠ the replaced field lands exactly, from the general rule alone", () => {
    const r = spliceRuns([bold(6, 7)], [field(6, 7)], 6, 1, 2, 14);
    expect(r.fields).toEqual([{ from: 6, to: 8, kind: "sheetNumber" }]);
    // ⚠ And the bold on it still covers it — this is the case `editText` would
    // have decided by string overlap.
    expect(r.runs).toEqual([{ from: 6, to: 8, bold: true }]);
  });

  /**
   * ⚠⚠ **A RUN STARTING EXACTLY AT THE SPLICE — the boundary the other cases
   * miss.** `i <= at` and `i < at` differ at one index only, and every other
   * fixture here starts at 0 or 8 against a splice at 6, so a mutant flipping
   * that comparison survived. **A rule with a boundary needs a case ON it.**
   */
  it("⚠⚠ a run beginning ON the splice point does not move, and extends", () => {
    const r = spliceRuns([bold(6, 13)], [], 6, 1, 2, 14);
    expect(r.runs).toEqual([{ from: 6, to: 14, bold: true }]);
  });

  it("⚠ another field after the splice moves with the text", () => {
    const r = spliceRuns([], [field(6, 7), field(11, 13)], 6, 1, 2, 14);
    expect(r.fields.map((f) => [f.from, f.to])).toEqual([
      [6, 8],
      [12, 14],
    ]);
  });

  /**
   * ⚠⚠ **A field wholly inside the removed span is GONE, not collapsed to an
   * empty range.** An empty field renders nothing and cannot be re-evaluated
   * back into existence, so keeping it would be a silent deletion wearing a
   * field's clothes.
   */
  it("⚠⚠ a field swallowed by the splice is removed, not left empty", () => {
    const r = spliceRuns([], [field(6, 9)], 5, 6, 1, 6);
    expect(r.fields).toEqual([]);
  });

  /**
   * ⛔⛔ **THE ONE THAT WOULD HAVE SURVIVED EVERY OTHER CHECK.** `isNormalised`
   * REJECTS a run with `to > content.length` and `segmentsIn` CLIPS it
   * silently — so a splice that produced one would fail no test and vanish at
   * the renderer. **No test failing and the drawing quietly wrong is the worst
   * combination available.**
   */
  it("⛔⛔ nothing survives past the new length — runs OR fields", () => {
    // ⚠⚠ **A DELIBERATELY INCONSISTENT CALL, and that is the only way to reach
    // this guard.** When `newLength` agrees with the splice arithmetic the
    // clamp can never fire — the first version of this test passed a consistent
    // one, so a mutant deleting the clamp survived. This passes a `newLength`
    // SHORTER than the arithmetic implies, which is a caller error, and the
    // point of the guard is that it refuses to propagate one.
    const r = spliceRuns([bold(0, 20)], [field(15, 20)], 0, 2, 8, 3);
    for (const x of [...r.runs, ...r.fields]) {
      expect(x.to, `${JSON.stringify(x)} extends past the content`).toBeLessThanOrEqual(3);
      expect(x.from).toBeGreaterThanOrEqual(0);
    }
  });

  /** ⚠ Absent arrays are today's behaviour and must stay a no-op. */
  it("⚠ undefined runs and fields splice to empty rather than throwing", () => {
    expect(spliceRuns(undefined, undefined, 3, 1, 5, 12)).toEqual({ runs: [], fields: [] });
  });

  /**
   * ⚠ A pure INSERTION and a pure DELETION are the two degenerate splices, and
   * both are what a field does when its value gets longer or shorter.
   */
  it("⚠ insertion and deletion are the same operation with removed or inserted zero", () => {
    expect(spliceRuns([bold(4, 8)], [], 2, 0, 3, 14).runs).toEqual([{ from: 7, to: 11, bold: true }]);
    expect(spliceRuns([bold(4, 8)], [], 2, 2, 0, 9).runs).toEqual([{ from: 2, to: 6, bold: true }]);
  });
});

/**
 * ⚠⚠ **THE ASYMMETRY, PINNED AGAINST `editText` — found by a survivor that
 * looked equivalent.**
 *
 * `editText` moves a run with `from >= p` and `to > p`: **`>=` for the start and
 * `>` for the end.** Text inserted at a boundary therefore belongs to neither
 * the run that ends there nor the run that starts there.
 *
 * ⛔ `spliceRuns` used ONE symmetric rule until a mutant flipping `<=` to `<`
 * survived every case. It was not an equivalent mutant — for a pure INSERTION at
 * a run's first character the two forms differ, and the symmetric one made the
 * run **swallow the inserted text here while `editText` left it plain.** The
 * same drawing, formatted differently depending on whether a human typed or a
 * field re-evaluated.
 */
describe("⚠⚠ the boundary rules match editText exactly, both of them", () => {
  const bold = (from: number, to: number): TextRun => ({ from, to, bold: true });

  it("⚠⚠ text inserted AT a run's start is NOT swallowed by it", () => {
    // Pure insertion of 3 characters at index 4, where a run begins.
    const r = spliceRuns([bold(4, 8)], [], 4, 0, 3, 11);
    expect(r.runs, "the run must begin AFTER the inserted text").toEqual([
      { from: 7, to: 11, bold: true },
    ]);
  });

  it("⚠ text inserted AT a run's end is NOT swallowed by it either", () => {
    const r = spliceRuns([bold(0, 4)], [], 4, 0, 3, 11);
    expect(r.runs, "the run must end BEFORE the inserted text").toEqual([
      { from: 0, to: 4, bold: true },
    ]);
  });

  /** ⚠ Together: an insertion between two runs joins neither. */
  it("⚠⚠ an insertion between two runs belongs to neither", () => {
    const r = spliceRuns([bold(0, 4), { from: 4, to: 8, italic: true }], [], 4, 0, 3, 11);
    expect(r.runs).toEqual([
      { from: 0, to: 4, bold: true },
      { from: 7, to: 11, italic: true },
    ]);
  });
});
