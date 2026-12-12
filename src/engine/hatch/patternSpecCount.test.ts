import { expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see portableDrift.test.ts
import { existsSync, readFileSync } from "node:fs";
import { runUnless } from "../../testing/privateFixtures";
import { STANDARD_PATTERNS } from "./pattern";

/**
 * ⛔⛔ **§11.6's pattern sentence has been wrong twice, and the second time was
 * an hour after the first was fixed.** It read *"SIX are built in"* against a
 * table of eight until 2026-09-11, was corrected by a session that happened to
 * be counting patterns for another reason — and that same session then added
 * `CMU_SOLIDER_STACKED_C` and left the sentence saying EIGHT.
 *
 * ⚠⚠ **Correcting a rotted sentence is not the same as guarding it.** The
 * correction note itself said the figure was *"found by a session sizing a hatch
 * swatch rather than by anything that checks"*, which named the real defect and
 * then did nothing about it. This is the something that checks.
 *
 * ⚠ It asserts the NAME LIST and not only the counts: a count survives a rename,
 * and the names in that sentence are what a reader takes away from it. Order is
 * included because the sentence is read as the table.
 *
 * ⛔⛔ **IT LIVED IN `tools/` AND THE REASON I GAVE WAS WRONG.** I wrote that it
 * belonged there because `node:fs` is not in the `src/` tsconfig, so
 * `readFileSync` fails `tsc` while vitest runs green. The first half is true.
 * The second half — that `tools/` is where such a guard belongs — is not:
 * `tsconfig.json` is `"include": ["src"]`, so **nothing in `tools/` is
 * typechecked at all.** Moving a file there does not give it node types, it
 * removes its typechecking.
 *
 * ⚠⚠ **Measured, not deduced:** after `HatchPattern.description` became a
 * union, this file still read `p.descriptionKey`, `tsc --noEmit` passed, and the
 * assertion failed at RUN time comparing against `undefined`. tsc named five
 * files to fix and this was a sixth it could not see.
 *
 * ⚠ It is in `src/` now with the `@ts-expect-error` that
 * `portableDrift.test.ts` established for exactly this — the repo already had
 * the answer and I had invented a worse one.
 */
const SPEC = "spec.md";

/** The sentence's own words for its two figures. Small on purpose — a spec that
 *  needs "THIRTY-ONE" spelled out has outgrown being listed in prose at all. */
const WORDS: Record<string, number> = {
  ONE: 1,
  TWO: 2,
  THREE: 3,
  FOUR: 4,
  FIVE: 5,
  SIX: 6,
  SEVEN: 7,
  EIGHT: 8,
  NINE: 9,
  TEN: 10,
  ELEVEN: 11,
  TWELVE: 12,
};

runUnless(!existsSync(SPEC) && "the design documents (spec.md, plan.md) are internal and not in this copy").describe("⛔⛔ §11.6's built-in pattern sentence matches the table", () => {
  // ⚠ A skipped describe still runs this body to collect its tests, so the read must not throw without the file.
  const spec = existsSync(SPEC) ? readFileSync(SPEC, "utf8") : "";
  const m =
    /\*\*([A-Z]+) are built in — `([^`]+)` — ([a-z]+) of them line patterns\*\*/.exec(spec);

  it("⚠ the sentence still parses — without this the checks below are blind", () => {
    expect(
      m,
      "§11.6's pattern sentence no longer matches the shape this guard reads. It " +
        "was NOT necessarily broken by rewording — but an unparseable sentence " +
        "makes every assertion below pass on undefined, which is how the figure " +
        "went stale twice. Re-point this regex, do not delete the test",
    ).not.toBeNull();
  });

  it("⛔ the total is the table's length", () => {
    expect(
      WORDS[m![1]!],
      `§11.6 says ${m![1]} built-in patterns; the table has ${STANDARD_PATTERNS.length}. ` +
        "Adding a pattern means editing that sentence in the same commit",
    ).toBe(STANDARD_PATTERNS.length);
  });

  it("⛔ the LINE-pattern figure excludes SOLID, which is why there are two figures", () => {
    const lines = STANDARD_PATTERNS.filter((p) => p.lines.length).length;
    expect(
      WORDS[m![3]!.toUpperCase()],
      `§11.6 says ${m![3]} line patterns; ${lines} entries have families. ⚠ SOLID is ` +
        "in the table with `lines: []` on purpose, so the two figures differ by " +
        "exactly one and BOTH are true — of different questions",
    ).toBe(lines);
  });

  it("⛔ and the NAMES are the table's, in order — a count survives a rename", () => {
    expect(
      m![2]!.split(",").map((s) => s.trim()),
      "§11.6's list of pattern names disagrees with the table. ⚠ Note the " +
        "canonical misspelling: `CMU_SOLIDER_STACKED_C` is SOLIDER, because the " +
        "importer matches by name and that is what the file says",
    ).toEqual(STANDARD_PATTERNS.map((p) => p.name));
  });
});
