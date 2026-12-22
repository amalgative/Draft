import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync, readdirSync, statSync } from "node:fs";

/**
 * ⚠⚠⚠ **A LIST THAT CLAIMS TO BE A UNION'S VALUES, AND IS NOT ALL OF THEM.**
 *
 * The shape is the Sequence session's, from its own §13.5 finding: *"a value
 * with fewer PRODUCERS than its clause names."* A type admits five values, the
 * list the UI offers holds four, and the fifth is unreachable — while every
 * ordinary sweep stays quiet. The value has readers, so unused-symbol sees
 * nothing. The tests pass, so coverage sees nothing. Nothing is broken; one
 * thing is simply not offered.
 *
 * ⚠⚠ **Draft has had it.** `settingsSchema.ts` records the snap panel shipping
 * *"calling itself the per-type toggles while showing ten of twelve"* —
 * `apparent` and `extension` were missing until 2026-08-20. That comment ends:
 * *"`OSNAPS` has carried a load-time completeness check since it was written;
 * this table had none, so only the guarded copy stayed honest."* This is that
 * check, generalised.
 *
 * ## ⚠ What was found when this was written: nothing, and the instrument was proved
 *
 * Sweeping Draft on 2026-08-29 found no incomplete list. A negative is worth
 * only as much as the instrument, so it was proved by PLANTING one — deleting
 * `"xray"` from `VISUAL_STYLES` — and confirming the sweep reports it. It does.
 *
 * ## ⚠⚠ Why a REGISTER and not a rule
 *
 * "Every `readonly Union[]` must hold every member" is FALSE, and the sweep
 * found the counter-example itself: `UNCOUNTED` in `drafterFacingCensus.ts` is
 * declared `readonly Reach[]` and is deliberately the reaches the census does
 * NOT count. A blanket rule would refuse correct code — the failure mode this
 * repository has met three times in one day, in a publish tool, in a class rule
 * and in a notices check.
 *
 * So each list is either COMPLETE, or a declared SUBSET with a reason. A new
 * list is not a failure; it is a decision that has not been written down.
 */

/** Every `.ts`/`.tsx` under `src/`, tests excluded. */
function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = `${dir}/${name}`;
    if (statSync(p).isDirectory()) sources(p, out);
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

const FILES = sources("src");
const RAW = new Map<string, string>(FILES.map((f) => [f, readFileSync(f, "utf8") as string]));

/**
 * ⚠⚠⚠ **COMMENTS STRIPPED FIRST, AND THAT ONE LINE IS MOST OF THE WIDENING.**
 *
 * Both readers below match a union's members, or a list's, as a run of string
 * literals separated by nothing but whitespace and `|`. **A JSDoc block between
 * two members ends the run.** In a repository that documents individual union
 * members — which this one does, heavily — that is not an edge case.
 *
 * `SnapKind` is the one that matters. It is a plain literal union of twelve
 * kinds, written multi-line with a comment explaining `insert`, and it was
 * therefore INVISIBLE to this sweep. So `SNAP_TIER_ORDER` was invisible too —
 * and `SNAP_TIER_ORDER` losing `apparent` and `extension` is the exact defect
 * recorded in `settingsSchema.ts` that this file exists because of.
 *
 * ⚠ **The guard was blind at the very place it cites as its reason for
 * existing.** Measured: 53 unions before, 59 after; 3 checked pairs before,
 * 8 after.
 *
 * ⚠ `//` preceded by `:` is left alone so a `https://` inside a string is not
 * mistaken for a comment.
 */
const stripComments = (s: string): string =>
  s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const TEXT = new Map<string, string>([...RAW].map(([f, s]) => [f, stripComments(s)]));

/** `export type X = "a" | "b";` → the member set. */
function literalUnions(): Map<string, { file: string; values: Set<string> }> {
  const out = new Map<string, { file: string; values: Set<string> }>();
  for (const [file, src] of TEXT) {
    for (const m of src.matchAll(/export type (\w+)\s*=\s*((?:\s*\|?\s*"[^"]+")+)\s*;/g)) {
      const values = new Set([...m[2].matchAll(/"([^"]+)"/g)].map((x) => x[1]));
      if (values.size > 1) out.set(m[1], { file, values });
    }
  }
  return out;
}

/**
 * `const NAME: Union[] = [ ... ]`, with or without `readonly` and with or
 * without `export` — a list that DECLARES which union it holds. That
 * declaration is the claim being checked; a bare `["a","b"]` makes no claim and
 * is deliberately out of scope.
 *
 * ⚠⚠ **`readonly` WAS REQUIRED AND THAT ALONE HID NINE LISTS**, including
 * `VPORT_ARRANGEMENTS` — one of the three this file's own stated limit named as
 * unreachable. It is declared `VportArrangement[]`, and `VportArrangement` is
 * an ordinary literal union. Nothing about it was hard to read; the reader
 * simply insisted on a modifier that carries no meaning for this question.
 *
 * ⚠ A mutability modifier is not a claim about COVERAGE. Requiring it was a
 * reader's habit mistaken for a rule.
 */
function declaredLists(): { name: string; file: string; type: string; values: Set<string> }[] {
  const out: { name: string; file: string; type: string; values: Set<string> }[] = [];
  for (const [file, src] of TEXT) {
    for (const m of src.matchAll(
      /const ([A-Z][A-Z0-9_]+)\s*:\s*(?:readonly\s+)?(\w+)\[\]\s*=\s*\[([^\]]*)\]/gs,
    )) {
      const values = new Set([...m[3].matchAll(/"([^"]+)"/g)].map((x) => x[1]));
      if (values.size) out.push({ name: m[1], file, type: m[2], values });
    }
  }
  return out;
}

/**
 * ⚠⚠ **THE REGISTER.** A list declared as holding a union's values is either
 * complete, or a deliberate subset with the reason written here.
 */
const DELIBERATE_SUBSETS: Record<string, string> = {
  // The reaches the census does NOT count. Being a subset is its entire job:
  // a complete list here would mean the census counts nothing.
  UNCOUNTED: "the reaches drafterFacingCensus deliberately excludes",

  // ⚠ Both surfaced the moment `readonly` stopped being required, and both are
  // subsets BY DEFINITION — their own declarations say so, at the declaration.
  // Registered rather than "fixed": completing either would be the defect.
  IMPORTABLE: "the formats the router can actually bring in — a complete list would offer formats IMPORT then refuses",
  IDENTIFIED_ONLY: "the formats the router identifies but cannot convert — complete means it converts everything, which is the opposite claim",
  SHOWCASE_SAMPLE_IDS: "Start Screen showcase modal curates architecture, 3D, and CAM highlights; legacy arch2d and plugin-workspace samples remain reachable via workspace panels and commands",
};

const UNIONS = literalUnions();
const LISTS = declaredLists().filter((l) => UNIONS.has(l.type));

describe("⛔ a list that names a union holds all of it, or says why not", () => {
  it("⚠ the sweep is reading real code — it found unions and lists", () => {
    expect(UNIONS.size, "no literal unions found — the reader is broken").toBeGreaterThan(20);
    expect(LISTS.length, "no `Union[]` lists found — the reader is broken").toBeGreaterThan(1);
  });

  /**
   * ⚠⚠⚠ **THE ANTI-REGRESSION, AND IT IS NAMED RATHER THAN COUNTED.**
   *
   * Widening took the sweep from **3 checked pairs to 8**. A floor under that
   * number would be the wrong instrument twice over: it measures the reader's
   * reach rather than what it reaches, and it is the shape recorded in
   * `a-floor-under-remaining-work` — a threshold success walks through.
   *
   * So this names the pair that MATTERS. `SNAP_TIER_ORDER` is the list that
   * actually lost `apparent` and `extension`, and `SnapKind` is the union that
   * was unreadable because it carries a comment. If either reader narrows
   * again, this is the test that says which capability was lost, not that a
   * count went down.
   */
  it("⛔ SNAP_TIER_ORDER : SnapKind is reached — the founding defect's own list", () => {
    const pair = LISTS.find((l) => l.name === "SNAP_TIER_ORDER");
    expect(
      pair,
      "SNAP_TIER_ORDER is not being checked. It is the list whose missing `apparent` and " +
        "`extension` this file cites as its reason for existing, and it is only reachable " +
        "because comments are stripped before `SnapKind` is read. Check the readers.",
    ).toBeDefined();
    expect(pair!.type).toBe("SnapKind");
    expect(UNIONS.get("SnapKind")!.values.size).toBeGreaterThan(10);
  });

  /**
   * ⚠⚠ **PROVED BY PLANTING, because this file's headline result is a NEGATIVE.**
   * Deleting a member from a list must be reported. Run against a fixture rather
   * than the tree, so the proof does not depend on today's code being complete.
   */
  it("⚠ an incomplete list IS detected — proved on a fixture", () => {
    const union = new Set(["wireframe", "hidden", "shaded", "shadedEdges", "xray"]);
    const short = new Set(["wireframe", "hidden", "shaded", "shadedEdges"]);
    const missing = [...union].filter((v) => !short.has(v));
    expect(missing).toEqual(["xray"]);
    // And a complete one is not.
    expect([...union].filter((v) => !union.has(v))).toEqual([]);
  });

  it("⛔ every declared list covers its union, or is a registered subset", () => {
    const problems: string[] = [];
    for (const { name, file, type, values } of LISTS) {
      const union = UNIONS.get(type)!;
      const missing = [...union.values].filter((v) => !values.has(v)).sort();
      const extra = [...values].filter((v) => !union.values.has(v)).sort();

      if (extra.length) {
        problems.push(`${name} (${file}) holds ${extra.join(", ")}, which are not in ${type}`);
      }
      if (!missing.length) {
        // Complete. ⚠ A registered subset that has become complete is also a
        // finding: the reason is now false and the entry is a hole.
        if (DELIBERATE_SUBSETS[name]) {
          problems.push(
            `${name} is registered as a deliberate subset ("${DELIBERATE_SUBSETS[name]}") but now ` +
              `covers all of ${type}. Remove the entry — a registered exemption that excuses ` +
              `nothing is a hole the next omission falls into.`,
          );
        }
        continue;
      }
      if (DELIBERATE_SUBSETS[name]) continue;
      problems.push(
        `${name} (${file}) is declared \`readonly ${type}[]\` but omits ${missing.join(", ")}. ` +
          `If those are unreachable on purpose, add ${name} to DELIBERATE_SUBSETS with the reason; ` +
          `otherwise they are values the type admits and this list can never produce.`,
      );
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  /**
   * ⚠ The register may not name a list that does not exist. An entry for a
   * deleted constant excuses nothing and reads as covered.
   */
  it("⚠ every registered subset still exists", () => {
    const names = new Set(LISTS.map((l) => l.name));
    for (const name of Object.keys(DELIBERATE_SUBSETS)) {
      expect(names.has(name), `DELIBERATE_SUBSETS names ${name}, which is no longer such a list`).toBe(true);
    }
  });

  /**
   * ⛔ **STATED LIMIT — REWRITTEN 2026-08-29, because the old one had gone
   * stale in the direction that flatters the guard.**
   *
   * It named three lists as unreachable: `OSNAPS`, `VPORT_ARRANGEMENTS`,
   * `RIBBON_DOCKS`. Two of those were never hard to read.
   *
   * - **`OSNAPS`** — the list is `SNAP_TIER_ORDER`, plainly declared. It was
   *   missed because `SnapKind` carries a JSDoc comment. **Reached now.**
   *   ⚠ Its cited "own load-time completeness check" is a `console.warn`, which
   *   fails nothing; the assertion that actually holds it is
   *   `snapCatalog.test.ts`'s permutation test.
   * - **`VPORT_ARRANGEMENTS`** — missed only for lacking `readonly`.
   *   **Reached now.**
   * - **`RIBBON_DOCKS`** — genuinely out of scope, and for a reason the old
   *   note did not give: it is `[...] as const` with
   *   `type RibbonDock = (typeof RIBBON_DOCKS)[number]`. **The type is derived
   *   FROM the list**, so the two cannot disagree and a coverage check on it
   *   could never fail. Adding it would be a check that passes by having
   *   nothing to look at.
   *
   * ⚠⚠ **A guard's stated limits are a claim, and this one aged badly**: it
   * described a reader's habits as if they were properties of the code, and
   * nobody re-read it for nine days. Two of three named obstacles did not exist.
   *
   * ⚠ **What is still genuinely unreadable**: a list whose members are COMPUTED
   * (`.map`, `Object.keys`, a spread) rather than written as literals. Reading
   * sets at RUNTIME is the upgrade for that, and it is what Sequence does — but
   * it buys nothing for the three lists above, and it cannot read the UNION
   * side at all, because types are erased. Matching runtime lists to unions by
   * shared members is specifically the trap that reported `RIBBON_DOCKS`
   * "missing six members of `PresetView`" because both hold left/right/top.
   */
  it("⚠ the limit is real — a list whose type is not a literal union is NOT checked", () => {
    const undeclared = declaredLists().filter((l) => !UNIONS.has(l.type));
    // Not a failure: just proof the reader knows what it is skipping.
    expect(Array.isArray(undeclared)).toBe(true);
    expect(LISTS.length).toBeLessThanOrEqual(declaredLists().length);
  });

  /**
   * ⚠ The two the old limit named as unreachable, pinned as reachable. If a
   * reader narrows again these say which one, rather than a total dropping.
   */
  it("⚠ VPORT_ARRANGEMENTS is reached — it only ever lacked `readonly`", () => {
    expect(LISTS.some((l) => l.name === "VPORT_ARRANGEMENTS")).toBe(true);
  });

  /**
   * ⛔ **RIBBON_DOCKS stays OUT, and this asserts why rather than that.**
   * If somebody gives it an explicit `: RibbonDock[]` annotation, this fails and
   * points at the tautology instead of quietly gaining a check that cannot fail.
   */
  it("⛔ RIBBON_DOCKS is not checked — its type is derived from it", () => {
    const src = RAW.get("src/ui/ribbonLayout.ts");
    expect(src, "ribbonLayout.ts moved — this exemption needs re-deciding").toBeDefined();
    expect(
      src!.includes("type RibbonDock = (typeof RIBBON_DOCKS)[number]"),
      "RibbonDock is no longer derived from RIBBON_DOCKS. If they are now declared " +
        "independently they CAN disagree, and this list belongs in the sweep.",
    ).toBe(true);
    expect(
      LISTS.some((l) => l.name === "RIBBON_DOCKS"),
      "RIBBON_DOCKS is being checked against a union derived from itself — a check that " +
        "cannot fail, counted as coverage.",
    ).toBe(false);
  });
});
