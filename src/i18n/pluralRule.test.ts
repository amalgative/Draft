import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";

/**
 * ⚠⚠ **NO STRING MAY PLURALISE ITSELF WITH `n === 1`.**
 *
 * The rule has been written down since the seam was built — *"`tPlural`, never
 * `n === 1`, because English and French disagree at ZERO"* — and it had never
 * been MEASURED. On 2026-08-21 there were **63 sites in 39 files**, every one of
 * them wrong in French and several wrong in English at zero.
 *
 * ⚠ `region.ts` does it to a VERB — `${n === 1 ? "was" : "were"}` — which is the
 * shape that shows why a suffix is not the problem: a plural rule reaches the
 * whole sentence, so the pair has to be two sentences, not a word with an `s`
 * glued on.
 *
 * ## ⚠ An INVENTORY, like `UNMIGRATED_PROMPT_FILES`, and for the same reason
 *
 * Listing the files that are DONE guards only the ones somebody remembered; this
 * lists the files that still offend and is held exactly equal to that set from
 * both sides, so it can only shrink and cannot rot.
 *
 * ⚠ **What it cannot see:** the four patterns below. A plural spelled some other
 * way — `n > 1 ? "objects" : "object"`, or a helper that takes a count — passes.
 * It catches the shape that is actually in the tree.
 */
/* ⚠ `commands/draw3d/sweepCommand.ts` holds NO hand-rolled plural — it is here
   because the detector matches `=== 1 ?` and that file compares a SCALE FACTOR
   to 1 twice (`scale === 1 ? "" : …`). That is the over-listing working, and the
   cost is one file that cannot leave rather than one defect that slips. */
/**
 * ✅ **2026-08-30 — FIVE DOWN TO ONE, and the one left is the false positive.**
 *
 * `alignCommands`, `meshCommands`, `saveFormats` and `PlotPreview` all held the
 * same shape — a count beside a noun with an `s` glued on by a ternary — and all
 * four are `tPlural` now, through the composable `count.*` keys the catalogue
 * already had (`count.objects`, plus new `count.solids`, `count.triangles`,
 * `count.viewports`). ⚠ `meshCommands` and `saveFormats` held the SAME SENTENCE,
 * copied; keying it once in `export.echo.meshWritten` is what stops the next fix
 * being applied to one of them.
 *
 * ⚠⚠ **The sentences became NOUN forms in French on purpose.** "Exported" and
 * "Moved" are past participles, and a French participle AGREES with the count
 * and the gender of its subject — which the catalogue cannot know. *Exportation
 * de {solids}* and *Déplacement de {objects}* carry no agreement at all. A
 * literal translation would have been grammatical for one solid and wrong for
 * two, which no i18n guard can see.
 *
 * ⚠ ALIGN also stopped interpolating a raw float: `rise` is a LENGTH and was
 * reaching the drafter unrounded. Found while keying the sentence around it.
 *
 * ⛔ This list is now ONE FILE and that file offends nothing — so the list is
 * held open by a documented false positive rather than by work. **Do not read a
 * length of one as "nearly done" and delete it**: the sweep is what keeps the
 * shape out of new code, and its floor is the test below, not this array.
 */
const PLURALISES_ITSELF = ["commands/draw3d/sweepCommand.ts"] as const;

const PATTERN =
  /===\s*1\s*\?\s*""|===\s*1\s*\?\s*"[a-z]?"\s*:\s*"s"|!==\s*1\s*\?\s*"s"|>\s*1\s*\?\s*"s"|===\s*1\s*\?\s*"was"/;

const stripComments = (src: string): string =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");

const walk = (dir: URL, base = ""): { path: string; text: string }[] =>
  (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[]).flatMap(
    (e) =>
      e.isDirectory()
        ? e.name === "i18n"
          ? []
          : walk(new URL(`${e.name}/`, dir), `${base}${e.name}/`)
        : /\.tsx?$/.test(e.name) && !e.name.includes(".test.")
          ? [{ path: `${base}${e.name}`, text: readFileSync(new URL(e.name, dir), "utf8") as string }]
          : [],
  );

describe("⚠⚠ a count in a sentence uses tPlural, never `n === 1`", () => {
  const offenders = () =>
    walk(new URL("../", import.meta.url))
      .filter((f) => PATTERN.test(stripComments(f.text)))
      .map((f) => f.path)
      .sort();

  it("covers something, so neither case below is vacuous", () => {
    expect(PATTERN.test('`${n} object${n === 1 ? "" : "s"}`')).toBe(true);

    /**
     * ⚠⚠ **`thing(s)` IS NOT CAUGHT, and the attempt to catch it was reverted.**
     *
     * On 2026-08-21 a teeth check reverted `tPlural("plot.warnings", n)` back to
     * `${n} thing(s) to look at` and this guard stayed GREEN — the census and
     * the unreferenced-key check noticed, this did not. The parenthesised `s` is
     * the same refusal to choose a form as the ternary, and it translates even
     * worse: French wants *point* / *points*, and a language with three plural
     * categories has nowhere to put them.
     *
     * ⚠ `/\w\(s\)/` was added and taken straight back out. It matches 18 places
     * in `src/`, and all but one are `basis(s)` and friends in the spline
     * math — **a function call whose argument happens to be named `s`.** There
     * is no lexical difference between that and a plural dodge inside a string;
     * telling them apart needs to know whether the match is inside a literal,
     * which this line-based sweep cannot.
     *
     * > This repo has been here before: the third prompt-detector rule was
     * > tried and reverted for the same reason. **A guard with false positives
     * > is worse than a narrow one** — it gets suppressed, and then it catches
     * > nothing at all.
     *
     * ✅⚠⚠ **RETIRED 2026-08-26 — the retreat was right about the SWEEP and the
     * class is guarded now.** `parenthesisedPlural.test.ts` walks the source
     * tracking whether it is inside a string literal, so `splineSpans(s)` is
     * code and `"${n} layer(s)"` is a dodge, and it tells them apart with zero
     * false positives. 17 instances were fixed; the one that remains is
     * byte-identical with Redline and cannot be fixed from this repo alone.
     *
     * ⚠ **The judgement above was CORRECT with the tool available at the time.**
     * The technique came from somewhere else entirely — the `validate:`
     * inventory needed the same string-skipping walk — and retired this retreat
     * as a side effect. **Re-read the reverted guards when a new technique
     * lands**; this note sat here as "impossible" for weeks while the thing that
     * made it possible was three files away.
     *
     * ⚠ One real instance is known and NOT fixed here:
     * `dimOverrideCommand.ts:320` echoes *"Cleared the overrides on {n}
     * dimension(s)"*. That file is already on `UNMIGRATED_ECHO_FILES`, so it is
     * counted and will be met by the slice that migrates it; reaching into it
     * now would be scope creep into an unmigrated file.
     */
    expect(PATTERN.test('tPlural("x", n)')).toBe(false);
  });

  it("⚠⚠ no NEW file pluralises itself", () => {
    const listed = new Set<string>(PLURALISES_ITSELF);
    expect(
      offenders().filter((f) => !listed.has(f)),
      "use tPlural — English and French disagree at ZERO",
    ).toEqual([]);
  });

  it("⚠ and a file that has been fixed is removed, so the list cannot rot", () => {
    const actual = new Set(offenders());
    expect(
      PLURALISES_ITSELF.filter((f) => !actual.has(f)),
      "these are fixed — delete them from the inventory",
    ).toEqual([]);
  });
});
