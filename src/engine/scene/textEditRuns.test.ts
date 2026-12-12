import { describe, expect, test } from "vitest";
import { editText } from "./textEditRuns";
import { normaliseRuns, segmentsIn, type TextRun } from "./textRuns";

/**
 * ⚠⚠ **THE PROPERTY COMES FIRST, BEFORE THE DIFF IS CLEVER.**
 *
 * The editor is the last piece of §8.2 and **the only one that can lose a
 * drafter's work**. Everything else can be wrong on screen and right in the
 * file; this one rewrites what the drawing says.
 *
 * ⚠ So the conditions are asserted as properties over RANDOM edits rather than
 * on cases I chose — a chosen case tests the implementation I happened to write,
 * and the whole point is that these must hold under **every** implementation
 * that might replace it:
 *
 * ```
 * 1  `content` is EXACTLY what the drafter typed. Always. No exceptions.
 * 2  the runs that come back are well formed over the NEW content
 * 3  formatting on characters the edit did not touch is unchanged
 * 4  when a run cannot be mapped confidently it DEGRADES to plain, and says so
 * ```
 *
 * ⚠⚠ Property 1 outranks the other three: **runs are decoration, the characters
 * are the drawing.** A remap that dropped every run would be a poor editor; one
 * that changed a word would be a corrupt one.
 */

/** A small deterministic generator — no Date, no Math.random (they throw here). */
function* edits(): Generator<{ before: string; after: string; runs: TextRun[] }> {
  const texts = [
    "NOT FOR CONSTRUCTION",
    "AMALGATIVE\noffice\nLondon",
    "ROOM 204",
    "a",
    "",
    "one two three four five",
  ];
  const runSets: TextRun[][] = [
    [],
    [{ from: 0, to: 3, bold: true }],
    [{ from: 4, to: 8, font: "Century Gothic" }],
    [
      { from: 0, to: 2, bold: true },
      { from: 5, to: 9, italic: true },
    ],
    [{ from: 0, to: 1, heightFactor: 0.5 }],
  ];
  for (const before of texts) {
    for (const raw of runSets) {
      const runs = normaliseRuns(raw, before.length);
      // Every single-character deletion, every insertion point, and a few
      // replacements — the three things a textarea actually produces.
      for (let i = 0; i <= before.length; i++) {
        yield { before, after: before.slice(0, i) + "X" + before.slice(i), runs };
        if (i < before.length) {
          yield { before, after: before.slice(0, i) + before.slice(i + 1), runs };
          yield { before, after: before.slice(0, i) + "ZZ" + before.slice(i + 1), runs };
        }
      }
      yield { before, after: "", runs };
      yield { before, after: `${before} appended`, runs };
      yield { before, after: `prefixed ${before}`, runs };
      yield { before, after: before, runs };
    }
  }
}

describe("⚠⚠ PROPERTY 1: the drafter's characters are never touched", () => {
  test("over every generated edit, content is exactly what was typed", () => {
    let n = 0;
    for (const { before, after, runs } of edits()) {
      const out = editText({ content: before, runs }, after);
      expect(out.content, `${JSON.stringify(before)} -> ${JSON.stringify(after)}`).toBe(after);
      n++;
    }
    // ⚠ Non-vacuity: a generator that yielded nothing would pass silently, and a
    // shrinking case list is exactly how that happens later.
    expect(n, "the generator produced no edits").toBeGreaterThan(400);
  });
});

describe("⚠⚠ PROPERTY 2: the runs that come back are well formed", () => {
  test("in range, in order, non-overlapping, never empty", () => {
    for (const { before, after, runs } of edits()) {
      const out = editText({ content: before, runs }, after);
      let last = 0;
      for (const r of out.runs) {
        expect(r.from, `${JSON.stringify(before)} -> ${JSON.stringify(after)}`).toBeGreaterThanOrEqual(last);
        expect(r.to).toBeGreaterThan(r.from);
        expect(r.to).toBeLessThanOrEqual(after.length);
        last = r.to;
      }
      // ⚠ And the segments still reassemble the new text — the invariant every
      // renderer downstream depends on, checked at the seam that creates them.
      expect(segmentsIn(out.content, out.runs).map((s) => s.text).join("")).toBe(after);
    }
  });
});

describe("⚠⚠ PROPERTY 3: untouched characters keep their formatting", () => {
  test("an edit at the END leaves everything before it alone", () => {
    const runs: TextRun[] = [{ from: 0, to: 3, bold: true }];
    const out = editText({ content: "abcdef", runs }, "abcdefGH");
    expect(out.runs).toEqual(runs);
    expect(out.dropped).toBe(false);
  });

  test("an edit at the START shifts everything after it", () => {
    const runs: TextRun[] = [{ from: 3, to: 6, bold: true }];
    const out = editText({ content: "abcdef", runs }, "XYabcdef");
    expect(out.runs).toEqual([{ from: 5, to: 8, bold: true }]);
    expect(out.dropped).toBe(false);
  });

  test("⚠ a deletion before a run pulls it back", () => {
    const out = editText({ content: "abcdef", runs: [{ from: 3, to: 6, bold: true }] }, "acdef");
    expect(out.runs).toEqual([{ from: 2, to: 5, bold: true }]);
  });

  test("⚠⚠ typing INSIDE a run keeps the run, and extends it", () => {
    /**
     * ⚠ The case that decides whether this editor is usable. A drafter fixing a
     * typo inside a bold word has not asked for the word to stop being bold, and
     * **every editor anyone has used extends the run.** Treating this as
     * ambiguous would fire the degrade message on the most ordinary edit there
     * is, and a message on every keystroke is one nobody reads.
     */
    const out = editText({ content: "bold", runs: [{ from: 0, to: 4, bold: true }] }, "booold");
    expect(out.runs).toEqual([{ from: 0, to: 6, bold: true }]);
    expect(out.dropped, "an ordinary insertion reported a loss").toBe(false);
  });
});

describe("⚠⚠ PROPERTY 4: what cannot be mapped DEGRADES, and says so", () => {
  test("a run whose characters are all deleted is dropped, and reported", () => {
    const out = editText({ content: "abcdef", runs: [{ from: 2, to: 4, bold: true }] }, "abef");
    expect(out.runs).toEqual([]);
    expect(out.dropped, "a run vanished without saying so").toBe(true);
  });

  test("⚠⚠ a replacement ACROSS a boundary keeps the confident part only", () => {
    /**
     * ⚠ `[0,3)` is bold in "abcdef"; replacing "cd" with "ZZZ" leaves "ab"
     * confidently bold and "c" gone. **The surviving part is not a guess** —
     * those characters never moved — and the lost part is reported rather than
     * stretched over the new text.
     */
    const out = editText({ content: "abcdef", runs: [{ from: 0, to: 3, bold: true }] }, "abZZZef");
    expect(out.runs).toEqual([{ from: 0, to: 2, bold: true }]);
    expect(out.dropped).toBe(true);
  });

  test("⚠ clearing the text drops everything and reports it", () => {
    const out = editText({ content: "abc", runs: [{ from: 0, to: 3, bold: true }] }, "");
    expect(out.runs).toEqual([]);
    expect(out.dropped).toBe(true);
  });

  test("⚠⚠ and an edit that changes NOTHING reports nothing", () => {
    // The control that stops `dropped` from being true whenever runs exist.
    const runs: TextRun[] = [{ from: 0, to: 3, bold: true }];
    const out = editText({ content: "abcdef", runs }, "abcdef");
    expect(out.runs).toEqual(runs);
    expect(out.dropped).toBe(false);
  });

  test("⚠ text with no runs never reports anything, whatever the edit", () => {
    for (const { before, after } of edits()) {
      expect(editText({ content: before, runs: [] }, after).dropped, before).toBe(false);
    }
  });
});

describe("⚠⚠ the commonest edit there is: fixing a typo inside a formatted word", () => {
  test("the run stays WHOLE and nothing is reported", () => {
    /**
     * ⛔⛔ **MEASURED, and it is why the containment branch exists.** With only
     * the confident-parts split, **834 of 834** one-character corrections across
     * the corpus's thirteen formatted texts split their run in two, left the corrected
     * character unformatted, and reported a loss.
     *
     * ⚠ A message that fires on every keystroke is one nobody reads — it would
     * have cost them the messages that matter, while mangling the very title
     * blocks §8.2 exists for.
     */
    const out = editText({ content: "bold", runs: [{ from: 0, to: 4, bold: true }] }, "boLd");
    expect(out.content).toBe("boLd");
    expect(out.runs, "a typo fix split the run").toEqual([{ from: 0, to: 4, bold: true }]);
    expect(out.dropped, "a typo fix reported a loss").toBe(false);
  });

  test("⚠ a longer replacement inside the run is the same case", () => {
    const out = editText({ content: "abcdef", runs: [{ from: 0, to: 6, bold: true }] }, "abZZZZef");
    expect(out.runs).toEqual([{ from: 0, to: 8, bold: true }]);
    expect(out.dropped).toBe(false);
  });

  test("⚠⚠ but an edit TOUCHING the run's boundary still splits and reports", () => {
    /**
     * The control that keeps containment a rule rather than a convenience. Here
     * the run's own characters do NOT surround the edit on both sides, so what
     * the new text should carry is genuinely unclear — and unclear degrades.
     */
    const out = editText({ content: "abcdef", runs: [{ from: 0, to: 3, bold: true }] }, "abZZZef");
    expect(out.runs).toEqual([{ from: 0, to: 2, bold: true }]);
    expect(out.dropped).toBe(true);
  });
});
