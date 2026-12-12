import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see portableDrift.test.ts
import { readFileSync } from "node:fs";
import { STANDARD_PATTERNS } from "./pattern";
import { patternDescription } from "../../i18n/patternDescription";
import { PATTERN_NAME_COLUMN, echoPatternTable } from "../../commands/annotate/patternTable";

/**
 * The hatch pattern table both `HATCH` and `HATCHEDIT` echo (spec.md §7.6).
 *
 * ⛔⛔ **TWO DEFECTS THIS PINS, BOTH INTRODUCED BY ADDING ONE PATTERN.**
 *
 * `padEnd(8)` aligned every description while the longest name was six
 * characters. `CMU_SOLIDER_STACKED_C` is **21**, so its `padEnd(8)` did nothing
 * and one row's description began 13 characters right of the rest — in a log
 * that is monospace specifically so columns line up. The literal had no
 * relationship to the data it was measuring, so nothing could have caught it.
 *
 * And the two commands had drifted: `HATCHEDIT` echoed a described row per
 * pattern, `HATCH` echoed the bare name list. The command that CREATES a hatch
 * gave less help than the one that edits an existing one.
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
const lines = (): string[] => {
  const out: string[] = [];
  echoPatternTable({ echo: (text) => out.push(text) });
  return out;
};

/** Source with comments removed, so a mention in prose is not a call site. */
const codeOf = (path: string): string =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");

describe("⛔ the pattern table's name column is derived, not guessed", () => {
  it("⛔ is exactly as wide as the longest pattern name", () => {
    const longest = Math.max(...STANDARD_PATTERNS.map((p) => p.name.length));
    expect(
      PATTERN_NAME_COLUMN,
      `the column is ${PATTERN_NAME_COLUMN} and the longest name is ${longest}. A ` +
        "literal here is what broke when a 21-character name arrived",
    ).toBe(longest);
  });

  /**
   * ⛔ **THE PROPERTY, rather than the number.** The width is a means; a
   * drafter's complaint would be that the descriptions do not line up. This
   * fails for a short column, a long name, or a `padEnd` removed entirely.
   */
  it("⛔ every description starts at the SAME column", () => {
    const rows = lines().slice(1);
    expect(rows, "no rows were echoed at all").toHaveLength(STANDARD_PATTERNS.length);
    const starts = rows.map((r, i) => {
      const name = STANDARD_PATTERNS[i]!.name;
      const at = r.indexOf(name);
      return at + name.length + (r.slice(at + name.length).match(/^ */)?.[0].length ?? 0);
    });
    expect(
      new Set(starts).size,
      `descriptions begin at columns ${[...new Set(starts)].sort((a, b) => a - b).join(", ")} — ` +
        "the table is ragged, which is the whole reason the log is monospace",
    ).toBe(1);
  });

  /**
   * ⛔⛔ **THIS ASSERTION WAS WRITTEN WITH `includes` AND IT FAILED, CORRECTLY.**
   * `SOLID` appears on two rows by substring, because **`CMU_SOLIDER_STACKED_C`
   * contains the letters S-O-L-I-D** (`CMU_`**`SOLID`**`ER_…`). My matcher was
   * looking for a name and found a coincidence inside a different name.
   *
   * ⚠⚠ **And it is not only a test bug — it is a live fact about the filter box
   * in §11.6a**, which matches by `includes` on purpose. A drafter typing
   * "solid" gets `SOLID` *and* the concrete block. That is acceptable for a
   * substring filter and it is worth knowing rather than discovering: the two
   * most confusable entries in the table are now one keystroke apart, and the
   * one a drafter almost certainly wants is the shorter.
   *
   * ⚠ `patternByName` is unaffected — it compares whole strings, lowercased.
   * The hazard is confined to matchers that look for a name INSIDE a haystack.
   */
  it("⚠ and every pattern gets exactly one row, matched as a FIELD not a substring", () => {
    const rows = lines().slice(1);
    for (const [i, p] of STANDARD_PATTERNS.entries()) {
      expect(
        rows[i],
        `row ${i} does not begin with ${p.name} padded to the column`,
      ).toBe(`  ${p.name.padEnd(PATTERN_NAME_COLUMN)} ${patternDescription(p.description)}`);
    }
  });

  /** ⚠ The coincidence above, pinned — so nobody "fixes" a matcher back. */
  it("⛔ pinned: SOLID is a SUBSTRING of another pattern's name", () => {
    const containers = STANDARD_PATTERNS.filter(
      (p) => p.name !== "SOLID" && p.name.includes("SOLID"),
    ).map((p) => p.name);
    expect(
      containers,
      "no pattern name contains another any more, so a substring matcher over " +
        "names is safe again — which is news about the table, not about this test",
    ).toEqual(["CMU_SOLIDER_STACKED_C"]);
  });

  /** ⚠ Vacuity: a table of one row cannot be ragged, so the check above would pass. */
  it("⚠ the fixture has enough rows AND enough spread to be ragged", () => {
    const lens = STANDARD_PATTERNS.map((p) => p.name.length);
    expect(STANDARD_PATTERNS.length, "too few patterns to align anything").toBeGreaterThan(2);
    expect(
      Math.max(...lens) - Math.min(...lens),
      "every name is the same length, so padding is untested by construction",
    ).toBeGreaterThan(0);
  });
});

describe("⛔ neither command echoes its own copy of the table", () => {
  const SITES = [
    "src/commands/annotate/hatchCommand.ts",
    "src/commands/annotate/hatchEditCommand.ts",
  ];

  it("⛔ both go through echoPatternTable rather than building rows themselves", () => {
    for (const f of SITES) {
      const code = codeOf(f);
      expect(code, `${f} does not call echoPatternTable`).toContain("echoPatternTable");
      expect(
        code,
        `${f} echoes "hatch.echo.patterns" itself. Two sites for one table is how ` +
          "these two drifted: HATCHEDIT described every pattern and HATCH listed bare names",
      ).not.toContain("hatch.echo.patterns");
      expect(code, `${f} still formats its own rows`).not.toContain("hatch.echo.patternRow");
    }
  });

  /** ⚠ Proves the scan can SEE those strings — otherwise it passes on any file. */
  it("⚠ the scanner does find them where they legitimately live", () => {
    const code = codeOf("src/commands/annotate/patternTable.ts");
    expect(code).toContain("hatch.echo.patterns");
    expect(code).toContain("hatch.echo.patternRow");
  });
});
