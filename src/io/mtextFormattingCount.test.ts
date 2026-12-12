import { describe, expect, test } from "vitest";
import { losesInlineFormatting } from "./dxfImport";
import { parseMText } from "./mtextParse";
import { describePrivate, extractPath, privateJson } from "../testing/privateFixtures";
const strings = privateJson("dwg-strings-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-strings-real.json")];

/**
 * ⚠⚠ **WHAT `fileImport.echo.mtextFormatting` COUNTS — NARROWED TWICE.**
 *
 * The figure was 97 of 356, corroborated by an independent parse, and it was
 * right about the question it was asked — *how many MTEXTs carry an inline
 * code* — and wrong for the sentence it feeds, which tells a drafter their text
 * lost its formatting.
 *
 * ```
 * 259  no formatting at all
 *  84  ONLY \A -- every one `\A1;` at index 0, exactly once
 *  13  \f and \H -- now PARSED INTO RUNS and carried (§8.2)
 *   1  \p -- paragraph properties, which Draft has nowhere to put
 * ```
 *
 * ⚠ The two narrowings have different characters and the file says which is
 * which. **The first was a misclassification**: `\A` aligns content within a
 * line and is a no-op when nothing on that line differs in vertical extent, so
 * those 84 never lost anything. **The second is a FIX**: twelve of the thirteen
 * stopped being lost in the same commit that made them arrive.
 *
 * ⚠⚠ A loss report that outlives its loss is worse than one never written,
 * because it teaches drafters to distrust the channel — which is why the second
 * narrowing was not allowed to lag behind the runs by even one commit.
 */

// ⚠ Module level runs even when the suites below skip: an absent extract reads as empty here.
const raws = ((strings ?? { mtexts: [] }) as { mtexts: { text: string }[] }).mtexts.map((m) => m.text ?? "");

/** The detector as it originally stood: any inline code at all, `\A` included. */
const anyInlineCode = (raw: string): boolean => {
  const bare = raw.replace(/\\\\/g, "").replace(/\\\{/g, "").replace(/\\\}/g, "");
  return /[{}]/.test(bare) || /\\[A-Za-z][^;]*;/.test(bare.replace(/\\P/g, ""));
};

describePrivate("the MTEXT formatting census over a real drawing", PRIVATE, () => {
  test("⚠ the fixture is the one the figure was taken from", () => {
    // Vacuity first: a fixture that shrank would make every count below agree
    // with a much smaller drawing and prove nothing.
    expect(raws).toHaveLength(356);
  });

  test("⚠⚠ the ORIGINAL detector counted 97, and that number is not disputed", () => {
    // Reproduced so this reads as a re-classification rather than a claim that
    // the earlier measurement was wrong. It answered a different question.
    expect(raws.filter(anyInlineCode)).toHaveLength(97);
  });

  test("⚠⚠ ONE is still lost, and it is the `\\p`", () => {
    const lost = raws.filter(losesInlineFormatting);
    expect(lost).toHaveLength(1);
    expect(/\\p[^;]*;/.test(lost[0]), "the survivor is not the \\p string").toBe(true);
  });

  test("⚠⚠ 13 are CARRIED, not merely uncounted", () => {
    /**
     * ⚠ The half that stops this from being a detector that counts less. A
     * string may only leave the lost bucket by ARRIVING — so this asks the
     * PARSER, which is a different question from asking the counter, and the two
     * would disagree if a code were dropped from the report without being read.
     */
    expect(raws.filter((r) => parseMText(r).runs.length > 0)).toHaveLength(13);
  });

  test("⚠⚠ the buckets OVERLAP, and saying so beats a tidy 12 + 1", () => {
    /**
     * ⚠ 13 gain runs and 1 still loses something — because the `\p` string also
     * carries a font. **A partition that summed neatly would be describing a
     * simpler drawing than the real one**, and "carried" and "lost" are
     * properties of different codes in the same string, not of the string.
     */
    const carried = raws.filter((r) => parseMText(r).runs.length > 0);
    expect(carried.filter(losesInlineFormatting)).toHaveLength(1);
    // ⚠ And every string that still loses something DOES also carry something,
    // in this drawing — so nothing arrives wholly unformatted-and-reported.
    expect(raws.filter(losesInlineFormatting).every((r) => parseMText(r).runs.length > 0)).toBe(
      true,
    );
  });

  test("⚠⚠ the 84 \\A-only strings are excluded, none with a height or a stack", () => {
    /**
     * The half that says the exclusion is right for the right reason. Without
     * it, a detector that simply counted fewer things would pass the tests above.
     */
    const aOnly = raws.filter((r) => anyInlineCode(r) && !/\\[fFHS][^;]*;|[{}]/.test(r));
    expect(aOnly).toHaveLength(84);
    for (const raw of aOnly) {
      expect(raw.startsWith("\\A1;"), `not an \\A1; prefix: ${JSON.stringify(raw)}`).toBe(true);
      expect(losesInlineFormatting(raw), `counted as a loss: ${JSON.stringify(raw)}`).toBe(false);
      // Exactly one, so it cannot be a formatting switch used mid-string.
      expect(raw.match(/\\A[^;]*;/g)).toHaveLength(1);
    }
  });
});

describe("⚠⚠ the teeth: what counts as a loss, one code at a time", () => {
  test("a RELATIVE height is no longer a loss — it becomes a run", () => {
    // ⚠ This assertion is INVERTED from what it said an hour ago, and the
    // inversion is the feature landing. `\H0.5x;` used to be counted as lost.
    expect(losesInlineFormatting("\\A1;small \\H0.5x;text")).toBe(false);
    expect(parseMText("\\A1;small \\H0.5x;text").runs).toHaveLength(1);
  });

  test("⚠⚠ but an ABSOLUTE height still IS one", () => {
    // Draft has no per-run absolute height. Modelling the relative form and not
    // this one is a real distinction, so the report has to keep it.
    expect(losesInlineFormatting("a\\H2.5;b")).toBe(true);
    expect(parseMText("a\\H2.5;b").runs).toHaveLength(0);
  });

  test("⚠ a stack, a colour and paragraph properties are all still losses", () => {
    expect(losesInlineFormatting("a \\S1/2; half")).toBe(true);
    expect(losesInlineFormatting("\\C1;red")).toBe(true);
    expect(losesInlineFormatting("\\pi-2;indented")).toBe(true);
  });

  test("⚠⚠ a brace GROUP is no longer a loss, because the parser now SCOPES it", () => {
    /**
     * ⚠ This too is inverted, and deliberately. The old detector counted a brace
     * because a group implied formatting it could not keep; `parseMText` reads
     * the group as scope and restores the outer format when it closes, so a
     * group carrying nothing loses nothing — and a group carrying a code is
     * judged on that code.
     */
    expect(losesInlineFormatting("{grouped}")).toBe(false);
    expect(losesInlineFormatting("{\\fArial|b1|i0|c0|p34;kept}")).toBe(false);
    expect(losesInlineFormatting("{\\C1;dropped}")).toBe(true);
  });

  test("⚠ plain text and explicit line breaks still count as nothing", () => {
    // §13.2 was already measured on this: Draft carries \P as a real newline, so
    // a paragraph break is not a loss and must not be reported as one.
    expect(losesInlineFormatting("ROOM 204")).toBe(false);
    expect(losesInlineFormatting("line one\\Pline two")).toBe(false);
  });
});
