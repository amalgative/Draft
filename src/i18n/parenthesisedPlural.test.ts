import { describe, expect, it } from "vitest";
import { sourceLiterals } from "./sourceScan";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";

/**
 * ⚠⚠ **THE `(s)` DODGE — ruled UNGUARDABLE in 2026-08, and it was only the
 * detector that could not do it.**
 *
 * `${n} layer(s)` is the same refusal to choose a form as `${n} layer${n === 1
 * ? "" : "s"}`, and it translates worse: French wants *calque* / *calques*, and
 * a language with three plural categories has nowhere to put either.
 *
 * `pluralRule.test.ts` records the attempt and the retreat, in as many words:
 *
 * > ⚠ `/\w\(s\)/` was added and taken straight back out. It matches 18 places
 * > in `src/`, and all but one are `basis(s)` and friends in the spline
 * > math — **a function call whose argument happens to be named `s`.** There
 * > is no lexical difference between that and a plural dodge inside a string;
 * > telling them apart needs to know whether the match is inside a literal,
 * > which this line-based sweep cannot.
 *
 * **That was right about the sweep and wrong about the problem.** The
 * difference is not lexical, it is POSITIONAL — and a scanner that walks the
 * source tracking whether it is inside a string can see it. This one does, and
 * it finds **zero** spline false positives, because `splineSpans(s)` is code.
 * (The old note says `basis(s)`; the real one in `engine/geometry/spline.ts` is
 * `splineSpans(s)`, and the naive pattern still matches it 38 times.)
 *
 * ⚠ The lesson is not "the old note was wrong". It is that *"a guard with false
 * positives is worse than a narrow one"* was the correct call **with the tool
 * available at the time** — and that a capability built for something else (the
 * `validate:` inventory needed the same string-skipping walk) can retire an
 * earlier retreat. **Re-read the reverted guards when a new technique lands.**
 *
 * ## What it judges
 *
 * A `(s)` immediately after a letter, appearing INSIDE a string or template
 * literal. Not in code, not in a comment, not in a regex.
 *
 * ⚠ It cannot see the SLASH form — `entity/entities`, found in `mergeImport.ts`
 * on the same line as three `(s)` dodges. That one has no lexical shape at all;
 * it is caught by reading, and it is recorded here so the next person knows the
 * class is wider than this guard.
 */

/**
 * The floor. **Only one entry, and it is not Draft's to fix.**
 *
 * ⚠⚠ `ui/common/plotDialogModel.ts` is BYTE-IDENTICAL with Redline's copy and
 * `plotDrift.test.ts` asserts exactly that. Changing it here alone would break
 * that gate, so the fix is a two-repo change that has to be made on both sides
 * together. It is listed rather than excused: the string is a real defect, it is
 * simply not one this repository can close by itself.
 *
 * ⚠ `generated/` is skipped wholesale — it is vendored licence text, not
 * drafter-facing app strings, and "(s)" appears in several licences.
 */
/**
 * ⚠⚠ **EMPTY SINCE 2026-08-28, and the way it emptied is the lesson.**
 *
 * The one entry was `ui/common/plotDialogModel.ts`, whose `{total} sheet(s)`
 * could not become a `tPlural` pair because that file is PORTABLE and
 * byte-identity gated — it may not reach a catalogue. It was recorded here as
 * something this repo could not fix alone.
 *
 * Then the plot model's sentences moved to the host, and **the second test
 * below said so on its first run**: *"this is fixed — delete it from CROSS_REPO
 * and let the check be total."* Nothing went looking for it; the guard holding
 * the exception noticed the exception had expired.
 *
 * ⚠⚠ **A guard abandoned as impossible is a BACKLOG ITEM waiting for a
 * technique** — and the paired test below is what makes that work, because it
 * fails when an exception stops being needed. An exemption list without one
 * only ever grows.
 */
const CROSS_REPO: string[] = [];

const DODGE = /[A-Za-z]\(s\)/;

/**
 * ⚠⚠ Uses the SHARED lexer, after the local shortcut was found broken.
 *
 * This guard originally regex-stripped comments first, which only removes a
 * `//` that starts a line. A trailing `// … Draft's tag …` in
 * `engine/export/dxf.ts` leaked an apostrophe, inverted the quote parity for
 * the rest of the file, and hid `${n} layout(s) were not exported` — this guard
 * reported that file CLEAN. See `sourceScan.ts` for the whole story.
 */
const holdsDodge = (src: string): boolean =>
  sourceLiterals(src).some((l) => DODGE.test(l.text));

const walk = (dir: URL, base = ""): { path: string; text: string }[] =>
  (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[]).flatMap(
    (e) =>
      e.isDirectory()
        ? walk(new URL(`${e.name}/`, dir), `${base}${e.name}/`)
        : /\.tsx?$/.test(e.name) && !e.name.includes(".test.")
          ? [{ path: `${base}${e.name}`, text: readFileSync(new URL(e.name, dir), "utf8") as string }]
          : [],
  );

describe("⚠⚠ no count is written `(s)` — a form nothing can translate", () => {
  const offenders = () =>
    walk(new URL("../", import.meta.url))
      .filter((f) => !f.path.startsWith("generated/"))
      // ⚠ The compiled-in LICENCE text, vendored and verbatim — not a drafter-facing app string,
      // exactly as `generated/` is skipped above. Draft's became the Apache-2.0 text on 2026-10-13,
      // whose "claim(s)" and "notice(s)" this guard read as a count; a licence is never re-worded.
      .filter((f) => f.path !== "licensing/eula.ts")
      .filter((f) => holdsDodge(f.text))
      .map((f) => f.path)
      .sort();

  it("reads real literals, so the check below cannot pass vacuously", () => {
    const seen = walk(new URL("../", import.meta.url)).flatMap((f) => sourceLiterals(f.text));
    expect(seen.length).toBeGreaterThan(2000);
  });

  it("⚠⚠ tells a dodge from the spline maths, which is why this guard exists", () => {
    // ⚠⚠ THE CASE THAT DEFEATED THE LINE-BASED VERSION. `splineSpans(s)` is a
    // CALL — a function whose argument is named `s` — and it must not match.
    expect(holdsDodge("const spans = splineSpans(s);")).toBe(false);
    expect(holdsDodge("return deBoor(splineSpans(s), knots(s));")).toBe(false);
    // ⚠ And the real thing, which must.
    expect(holdsDodge('ctx.echo(`${n} layer(s) imported.`);')).toBe(true);
    expect(holdsDodge('ctx.echo("1 sheet(s)");')).toBe(true);
    // ⚠ A comment mentioning the dodge is not the dodge — this very file, and
    // `pluralRule.test.ts`, both discuss it in prose.
    expect(holdsDodge("// the old form said layer(s) and could not translate")).toBe(false);
    expect(holdsDodge("/* layer(s) */ const x = 1;")).toBe(false);
    // ⚠ A regex must not desynchronise the walk and swallow the code after it.
    expect(holdsDodge('const m = /^"(.*)$/.exec(s);\nconst ok = basis(s);')).toBe(false);
    // ⚠⚠ THE CASE THE FIRST VERSION FAILED. A trailing comment holding an
    // apostrophe must not open a string — if it does, every quote after it is
    // read with inverted parity and the dodge below becomes invisible.
    expect(
      holdsDodge("w.push(3, e.tag) // Draft's tag IS its prompt.\nconst m = `${n} layout(s) dropped`;"),
    ).toBe(true);
    // ⚠ And a block comment holding one, for the same reason.
    expect(
      holdsDodge("/* Draft's own note */\nconst m = `${n} layout(s) dropped`;"),
    ).toBe(true);
    // ⚠ The keyed form is what the fix looks like, and must read as clean.
    expect(holdsDodge('ctx.echo(`${tPlural("count.layers", n)} imported.`);')).toBe(false);
  });

  /**
   * ⚠⚠ **The discrimination proved over the REAL tree, not over invented
   * strings** — because the invented ones are only a claim about what I think
   * the code looks like.
   *
   * The naive line-based pattern the earlier attempt used still matches dozens
   * of places, almost all of them `splineSpans(s)` in `engine/geometry`. If this
   * ever collapses toward the literal-aware count, the two have stopped
   * disagreeing and this guard has stopped discriminating — which would mean it
   * is about to start accusing the spline maths.
   */
  it("⚠⚠ still disagrees with the naive pattern over the real codebase", () => {
    const files = walk(new URL("../", import.meta.url)).filter(
      (f) => !f.path.startsWith("generated/"),
    );
    const naive = files.filter((f) => /\w\(s\)/.test(f.text)).length;
    const careful = files.filter((f) => holdsDodge(f.text)).length;
    expect(naive, "the naive pattern stopped matching — check the spline code").toBeGreaterThan(5);
    expect(careful).toBeLessThan(naive);
  });

  it("⚠⚠ every `(s)` left is one this repo cannot fix alone", () => {
    expect(
      offenders(),
      "a count written `(s)` — use a tPlural pair; see count.* in the catalogue",
    ).toEqual(CROSS_REPO);
  });

  it("⚠ and the cross-repo exception has not been quietly fixed elsewhere", () => {
    // A stale exception is an exception that has stopped being checked.
    const actual = new Set(offenders());
    expect(
      CROSS_REPO.filter((f) => !actual.has(f)),
      "this is fixed — delete it from CROSS_REPO and let the check be total",
    ).toEqual([]);
  });
});
