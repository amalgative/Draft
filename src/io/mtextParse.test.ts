import { describe, expect, test } from "vitest";
import { parseMText, unmodelledCodes } from "./mtextParse";
import { describePrivate, extractPath, itPrivate, privateJson } from "../testing/privateFixtures";
const strings = privateJson("dwg-strings-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-strings-real.json")];

/**
 * ⚠⚠ **THE TEXT IS THE ORACLE'S; THE RUNS ARE NEW.**
 *
 * `plainFromMText` has been reducing MTEXT to plain text since before §8.2, and
 * it is shared with MULTILEADER. `parseMText` must produce **byte-identical**
 * content — the runs are information beside the text, never a change to it.
 *
 * ⚠ That comparison is a real oracle for now: the two are independent
 * implementations today. **When the importer switches over and
 * `plainFromMText` delegates, this comparison must be retired**, exactly as the
 * `wrapSpans` one was — a function compared to itself through a delegation
 * proves nothing and would sit green watching nothing.
 */

// ⚠ Module level runs even when the suites below skip: an absent extract reads as empty here.
const RAWS = ((strings ?? { mtexts: [] }) as { mtexts: { text: string }[] }).mtexts.map((m) => m.text ?? "");

/** Cases the real drawings do not happen to contain. The oracle covers them too. */
const SYNTHETIC = [
  "",
  "plain text",
  "line\\Pbreak",
  "escaped \\\\ backslash",
  "escaped \\{ brace \\} pair",
  "{\\fArial|b1|i0|c0|p34;bold}",
  "{\\fArial|b1|i0|c0|p34;bold} and plain",
  "before {\\H0.5x;small} after",
  "{\\H0.5x;{\\H0.5x;quarter}}",
  "\\A1;alignment only",
  "\\A1;align \\H0.5x;and height",
  "\\Q no semicolon so not a code",
  "unbalanced } close",
  "unbalanced { open",
  "{\\fCentury Gothic|b1|i0|c0|p34;AMALGATIVE\\P\\fCentury Gothic|b0|i0|c0|p34;\\P\\H0.66667x;\\Poffice}",
  "\\C1;colour is consumed and drops",
  "nested {\\fA|b1;bold {\\fB|i1;and italic} back} out",
];

/**
 * ⚠⚠ **THE ORACLE COMPARISON THAT STOOD HERE HAS BEEN RETIRED, ON PURPOSE.**
 *
 * While `parseMText` and `plainFromMText` were independent, this file compared
 * their content over **all 356 real MTEXTs plus 17 synthetic cases** the
 * real drawings do not contain — nested groups, unbalanced braces, a code with
 * no semicolon, escaped braces. They matched every one, **and that is what
 * justified merging them**: `plainFromMText` now returns `parseMText(raw).content`,
 * so there is one reducer and MULTILEADER cannot drift from MTEXT.
 *
 * ⚠ It was then deleted rather than left passing, because **a function compared
 * to itself through a delegation proves nothing**. The second time today this
 * exact trade came up — the first was `wrapSpans` against `wrapLines` — and the
 * rule is the same: *use the oracle while it is real, remove it the moment it
 * stops being one.*
 *
 * ⚠⚠ What remains below is everything the oracle never could see: the RUNS.
 */

describePrivate("⚠⚠ over every real and synthetic string, the runs are WELL FORMED", PRIVATE, () => {
  test("in range, in order, non-overlapping, and never empty", () => {
    /**
     * ⚠ A property the retired oracle could not see, because it only ever
     * compared the text. **Every consumer downstream — the renderer, the
     * bounds, the exporter — assumes exactly this shape**, and a file is
     * entitled to be strange: the synthetics carry unbalanced braces, a code
     * with no semicolon, and nesting three deep.
     */
    let checked = 0;
    for (const raw of [...RAWS, ...SYNTHETIC]) {
      const { content, runs } = parseMText(raw);
      let last = 0;
      for (const r of runs) {
        expect(r.from, JSON.stringify(raw.slice(0, 50))).toBeGreaterThanOrEqual(last);
        expect(r.to).toBeGreaterThan(r.from);
        expect(r.to).toBeLessThanOrEqual(content.length);
        last = r.to;
      }
      checked++;
    }
    // ⚠ Non-vacuity twice over: the loop ran, and it ran over strings that
    // actually produce runs — otherwise "every run is well formed" is satisfied
    // by there being none.
    expect(checked).toBe(RAWS.length + SYNTHETIC.length);
    expect([...RAWS, ...SYNTHETIC].filter((r) => parseMText(r).runs.length).length).toBeGreaterThan(
      13,
    );
  });
});

describe("the runs, which the oracle knows nothing about", () => {
  test("⚠⚠ a font group becomes ONE run over exactly its own characters", () => {
    const p = parseMText("{\\fHaettenschweiler|b0|i0|c0|p34;NOT FOR CONSTRUCTION}");
    expect(p.content).toBe("NOT FOR CONSTRUCTION");
    expect(p.runs).toEqual([
      { from: 0, to: 20, font: "Haettenschweiler", bold: false, italic: false },
    ]);
  });

  test("⚠ a font NAME containing a space survives", () => {
    // "Metrostyle Extended" and "Century Gothic" are both real in the corpus's title
    // blocks; splitting the spec on whitespace would have cut them in half.
    expect(parseMText("{\\fMetrostyle Extended|b0|i0|c0|p34;X}").runs[0].font).toBe(
      "Metrostyle Extended",
    );
  });

  test("⚠⚠ bold and italic come from the FLAGS, not from the family", () => {
    const p = parseMText("{\\fCentury Gothic|b1|i1|c0|p34;AB}");
    expect(p.runs[0]).toMatchObject({ bold: true, italic: true });
    expect(parseMText("{\\fCentury Gothic|b0|i0|c0|p34;AB}").runs[0]).toMatchObject({
      bold: false,
      italic: false,
    });
  });

  test("⚠ a relative height becomes a factor; an ABSOLUTE one is dropped", () => {
    /**
     * ⚠⚠ `x` means relative. Draft stores a factor and has no per-run absolute
     * height, so the absolute form is consumed exactly as it was before §8.2
     * rather than being invented into a factor that would mean something else.
     * All five in the real drawings are the `x` form.
     */
    expect(parseMText("a\\H0.5x;b").runs).toEqual([{ from: 1, to: 2, heightFactor: 0.5 }]);
    expect(parseMText("a\\H2.5;b").runs).toEqual([]);
  });

  test("⚠⚠ nested height factors MULTIPLY", () => {
    // Each is relative to the height in force where it appears.
    expect(parseMText("{\\H0.5x;{\\H0.5x;q}}").runs[0].heightFactor).toBeCloseTo(0.25, 12);
  });

  test("⚠⚠ a GROUP scopes its formatting — the text after it is plain again", () => {
    const p = parseMText("{\\fArial|b1|i0|c0|p34;bold} plain");
    expect(p.content).toBe("bold plain");
    expect(p.runs).toHaveLength(1);
    expect(p.runs[0]).toMatchObject({ from: 0, to: 4 });
  });

  test("⚠ nesting restores the OUTER format, not no format", () => {
    const p = parseMText("{\\fA|b1;one {\\fB|i1;two} three}");
    expect(p.content).toBe("one two three");
    /**
     * "three" must still be font A and bold — popping the inner group returns to
     * the OUTER one, and returning to nothing would silently unformat the tail.
     *
     * ⚠ Found by the test failing: the tail run starts at 7, not 8. The SPACE
     * before "three" belongs to the outer group too, so `normaliseRuns` merges
     * it with the tail. **My first expectation looked for a run starting at the
     * word** and would have failed on correct output — the test was wrong, not
     * the parser. Asked as "which run COVERS the tail" instead.
     */
    const tail = p.runs.find((r) => r.from <= 8 && r.to >= 13);
    expect(tail, "the tail lost its formatting when the inner group closed").toBeDefined();
    expect(tail).toMatchObject({ font: "A", bold: true });
  });
});

describe("⛔⛔ `\\A` must NOT become a run", () => {
  itPrivate("the 84 stay unformatted, which is the whole census finding", PRIVATE, () => {
    /**
     * ⚠⚠ 84 of the 97 MTEXTs once counted as losing their formatting carry only
     * `\A1;`, which aligns content within a line and is a no-op when nothing on
     * the line differs in vertical extent. **If `\A` became a run they would
     * acquire formatting they never had**, and `mtextFormattingCount.test.ts`
     * would be describing a different drawing.
     */
    const only = RAWS.filter((r) => /^\\A1;/.test(r) && !/\\[fFHS][^;]*;|[{}]/.test(r));
    expect(only.length, "the \\A-only population vanished from the fixture").toBe(84);
    for (const raw of only) {
      expect(parseMText(raw).runs, JSON.stringify(raw)).toEqual([]);
    }
  });

  test("⚠ but a code beside it still produces its own run", () => {
    // `\A` is inert, not poisonous: it must not suppress the run next to it.
    expect(parseMText("\\A1;a\\H0.5x;b").runs).toEqual([{ from: 1, to: 2, heightFactor: 0.5 }]);
  });
});

describePrivate("⚠ how many of the real MTEXTs actually gain runs", PRIVATE, () => {
  test("13 — the same 13 the census counts, arrived at independently", () => {
    /**
     * ⚠⚠ **Two instruments, and this one is not reading the other.** The census
     * counts strings whose CODES are not all `\A`; this counts strings the
     * parser gives at least one run to. They are different questions that must
     * land on the same number, and a disagreement would mean a code is being
     * counted as a loss and then not parsed, or the reverse.
     */
    expect(RAWS.filter((r) => parseMText(r).runs.length)).toHaveLength(13);
  });
});

describe("⚠⚠⚠ the TOGGLE codes, which had no terminator and ate text", () => {
  /**
   * **The defect this family was found by, pinned as itself.**
   *
   * `\L`, `\O` and `\K` carry no terminating `;`. The general escape regex is
   * `\\[A-Za-z][^;]*;`, so before 2026-09-11 it matched the code AND everything
   * up to the next semicolon anywhere later in the string, and threw it away:
   *
   *     "\LNOTE\l: see drawing 12; revision B"   ->   " revision B"
   *
   * ⚠ **Two thirds of that line is a drafter's text, not formatting.** `\P` is
   * handled above the general regex for exactly this reason and says so in a
   * comment; the same argument was never applied to the toggles.
   *
   * ⚠ Zero of the 356 real MTEXTs carry any of the six, so this fixes nothing
   * visible and prevents something no census would have caught — `unmodelledCodes`
   * could not report it either, because its regex needs the semicolon these
   * codes do not have.
   */
  test("⛔ content survives a toggle with a semicolon later in the string", () => {
    const r = parseMText("\\LNOTE\\l: see drawing 12; revision B");
    expect(r.content, "the drafter's text, all of it").toBe("NOTE: see drawing 12; revision B");
  });

  test("⛔ and the same for overline and strikethrough, which Draft cannot represent", () => {
    // Consumed SAFELY is the point: no run, but no swallowed text either.
    expect(parseMText("\\OTOP\\o rail; see note").content).toBe("TOP rail; see note");
    expect(parseMText("\\Kold\\k value; superseded").content).toBe("old value; superseded");
    expect(parseMText("\\OTOP\\o rail; see note").runs).toHaveLength(0);
  });

  test("\\L and \\l become underline runs over the right characters", () => {
    const r = parseMText("SECTION \\LA-A\\l detail");
    expect(r.content).toBe("SECTION A-A detail");
    const on = r.runs.find((x) => x.underline === true);
    expect(on, "the underlined stretch").toBeDefined();
    expect(r.content.slice(on!.from, on!.to), "exactly the characters between the toggles")
      .toBe("A-A");
  });

  test("⚠ a run carrying ONLY underline is not dropped as empty", () => {
    /**
     * The second half of the same defect. `FORMAT_KEYS` in `textRuns.ts` is a
     * hand-kept list, so when `underline` was added to the type `isEmptyFormat`
     * still called such a run EMPTY and `normaliseRuns` discarded it. The parser
     * produced correct runs and the store threw them away, with nothing failing.
     */
    expect(parseMText("a\\Lb\\lc").runs.some((x) => x.underline === true)).toBe(true);
  });

  test("⚠ `\\O` and `\\K` are still REPORTED as losses; `\\L` no longer is", () => {
    // A loss report that cannot express a loss is worse than one out of date.
    expect(unmodelledCodes("\\OTOP\\o rail")).toContain("O");
    expect(unmodelledCodes("\\Kold\\k value")).toContain("K");
    expect(unmodelledCodes("\\LNOTE\\l"), "underline is modelled now").toEqual([]);
  });

  itPrivate("⚠ none of the 356 real ones carry any of the six — so this is prevention", PRIVATE, () => {
    const bare = (r: string) => r.replace(/\\\\/g, "");
    expect(RAWS.filter((r) => /\\[LlOoKk]/.test(bare(r)))).toHaveLength(0);
  });
});
