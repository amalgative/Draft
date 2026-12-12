import { describe, expect, it } from "vitest";

/**
 * No string a USER can see names one of OUR OWN documents.
 *
 * ⚠⚠ **This is the 2026-08-18 defect, and it survived that session's fix.** A
 * tester opening a `.3dm` was told the format was "[OPEN] in spec.md §13.2"; a
 * `.rvt` cited "(Build plan.md B10)". Those four refusals were rewritten and
 * gated — **and the gate iterated `NO_CONVERTER`, so the two leaks OUTSIDE that
 * table went on shipping for another day**: `convert.ts`'s fallback refusal,
 * which fires for every format the switch does not name and is therefore the one
 * a drafter is most likely to meet, and `merge.ts`'s conflict refusal.
 *
 * **A guard scoped to the place the bug was found is a guard scoped to the wrong
 * thing.** This one is scoped to the repository.
 *
 * ⚠ A section number on its own (`§8.8`) is NOT matched, deliberately. Around a
 * hundred settings hints and tooltips carry one, it is a house convention rather
 * than an accident, and folding that into this gate would turn a precise check
 * into a hundred-line argument. **What is banned here is naming a FILE the
 * reader does not have.** If the bare `§` convention is ever ruled against, that
 * is a separate decision and a separate sweep.
 */

const SRC = import.meta.glob("./**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

/** ⚠ Comments are stripped: this file's own prose names every banned string. */
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1 ");
}

const OUR_DOCS = /(plan\.md|spec\.md|ROADMAP|STATUS\.md|\[OPEN\])/;

/**
 * What `OUR_DOCS` is SUPPOSED to watch, written out separately from the pattern.
 *
 * ⚠⚠ **DELIBERATELY NOT USED TO BUILD THE REGEX.** `bundle-audit`'s rule 5d
 * learned this the hard way: a scanner built FROM its own term list can only
 * ever prove the list is consistent with itself, because every literal matches
 * itself. Declaring the terms apart from the pattern is what gives the self-test
 * below teeth — **drop an alternate from `OUR_DOCS` and this list still expects
 * it**, so the guard reports its own hole instead of quietly narrowing.
 */
const WATCHED = ["plan.md", "spec.md", "ROADMAP", "STATUS.md", "[OPEN]"];

describe("our own documents stay ours", () => {
  /**
   * ⚠⚠ **"SOMETHING MATCHED" IS NOT "THIS TERM MATCHED".** The family met this
   * twice on 2026-08-19: `check.mjs` asserted only that its regex FIRED against
   * a probe, and a planted product-name prefix passed because a SHORTER
   * alternative matched elsewhere in the probe — a guard written to stop guards
   * checking nothing, checking nothing. The match has to BE the term.
   */
  it("every term this guard claims to watch is matched, and matched as itself", () => {
    for (const term of WATCHED) {
      const m = OUR_DOCS.exec(term);
      expect(m, `"${term}" is UNWATCHED — the pattern matches nothing in it`).not.toBeNull();
      expect(m?.[0], `"${term}" is SHADOWED by "${m?.[0]}" — the longer term is dead`).toBe(term);
    }
  });

  /**
   * ⚠⚠ **A COUNT OF KEYS IS NOT EVIDENCE THE SCAN READ ANYTHING**, and this file
   * shipped with one. `import.meta.glob(..., { query: "?raw" })` over CSS returns
   * the right keys, the right count, and **empty strings** — that is exactly how
   * `tokensDefined.test.ts` was caught reading nothing on 2026-08-19, with its
   * key count passing. The same query is used here over `.ts`/`.tsx`; nothing
   * guarantees it keeps returning text.
   *
   * ⚠ A hand-picked minimum is the weaker half of the same mistake. `> 300`
   * protects against zero and says nothing if the sweep quietly narrows from 340
   * files to 310 — and it goes stale in the direction that HIDES a shortfall,
   * because the project only grows. The hub session met this in
   * `amalgative-support`, where a checker printed `ok — 47 pages … 18 marks`
   * having scanned no markdown at all.
   *
   * So this is a POSITIVE CONTROL instead: the sweep must find a string it is
   * SUPPOSED to find, in the file this guard was written about.
   */
  it("has actually read the source, not merely listed it", () => {
    const anchor = Object.entries(SRC).find(([p]) => p.endsWith("io/convert/refusals.ts"));
    expect(anchor, "the sweep cannot see refusals.ts — the glob has narrowed").toBeDefined();
    expect(anchor?.[1] ?? "", "refusals.ts read as EMPTY — the ?raw query stopped returning text").toContain(
      "NO_CONVERTER",
    );
    // Breadth, so a sweep narrowed to one lucky file is still caught.
    const nonEmpty = Object.values(SRC).filter((t) => t.length > 0).length;
    expect(nonEmpty).toBeGreaterThan(300);
  });

  it("no shipped source file names one of our documents in a string", () => {
    const found: string[] = [];
    for (const [path, text] of Object.entries(SRC)) {
      if (/\.test\.tsx?$/.test(path)) continue;
      for (const line of stripComments(text).split("\n")) {
        const m = OUR_DOCS.exec(line);
        if (m) found.push(`${path.replace("./", "")}: ${line.trim().slice(0, 90)}`);
      }
    }
    expect(found, "a user cannot open our documents; a refusal must say what happened instead").toEqual([]);
  });
});
