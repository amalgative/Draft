import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see pluralRule.test.ts
import { readdirSync, readFileSync } from "node:fs";
import { CATALOG, type StringKey } from "./catalog";
import { LANGUAGES, languageDef } from "./locales";

/**
 * ⚠⚠ **Every plural category a language's rule can RETURN must have a key.**
 *
 * Found 2026-08-26 by adding a Polish-like language with CLDR one/few/many and
 * asking what it rendered:
 *
 * ```
 * pl-PL  count= 1  →  "1 found."
 * pl-PL  count= 3  →  TypeError: Cannot read properties of undefined
 * ```
 *
 * Not a fallback to English — a **crash, at the moment a drafter reads a
 * count**. The catalogue holds only `.one` and `.other`, so `${base}.few`
 * resolved to nothing and `fill` called `.replace` on `undefined`.
 *
 * ⚠⚠ **`tsc` was clean and all 5,786 tests passed while that was true.** Nothing
 * exercised a category no current language returns, and `t.ts`'s own header said
 * adding CLDR categories was *"a change to `locales.ts` and nothing else"* —
 * which the experiment disproved. Both are corrected.
 *
 * `tPlural` now degrades to `other` then `one` rather than throwing. **This file
 * is the other half**: degradation is a safety net, not a plan, and a language
 * silently rendering the wrong grammatical form for every count is not
 * "supported". This makes adding Polish a CHECKED job — it names the exact keys
 * that would need a `.few`.
 *
 * ## ⚠ What it does NOT do
 *
 * It cannot tell you a translation is *good*, only that a slot exists. And it
 * reads `tPlural("literal"` — a base built by concatenation is invisible to it,
 * the same limit every source-scanning guard in this repo has.
 */

const stripComments = (src: string): string =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");

const walk = (dir: URL, base = ""): string[] =>
  (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[]).flatMap(
    (e) =>
      e.isDirectory()
        ? e.name === "node_modules"
          ? []
          : walk(new URL(`${e.name}/`, dir), `${base}${e.name}/`)
        : /\.tsx?$/.test(e.name) && !e.name.includes(".test.")
          ? [readFileSync(new URL(e.name, dir), "utf8") as string]
          : [],
  );

/** Every `tPlural("base"` in the app, as written. */
const bases = (): string[] => {
  const src = stripComments(walk(new URL("../", import.meta.url)).join("\n"));
  return [...new Set([...src.matchAll(/\btPlural\(\s*"([^"]+)"/g)].map((m) => m[1]))].sort();
};

/**
 * Which categories a rule can actually produce.
 *
 * ⚠ Sampled rather than declared, because the rule is a FUNCTION and only it
 * knows. 0–220 covers every CLDR boundary any real rule uses (Polish turns on
 * n % 10 and n % 100; Arabic on 0, 1, 2, 3–10, 11–99).
 */
const categoriesOf = (tag: (typeof LANGUAGES)[number]["tag"]): string[] => {
  const rule = languageDef(tag).plural;
  const out = new Set<string>();
  for (let n = 0; n <= 220; n++) out.add(rule ? rule(n) : n === 1 ? "one" : "other");
  return [...out].sort();
};

describe("⚠⚠ a plural category with no key is a CRASH, not a missing translation", () => {
  it("⚠ the scan finds real tPlural bases — not a vacuous pass", () => {
    const found = bases();
    expect(found.length, "found no tPlural calls at all — the scan has gone blind").toBeGreaterThan(
      20,
    );
    expect(found, "expected a known base").toContain("select.echo.found");
  });

  it("⚠ and every base really has a canonical `.one`/`.other` pair", () => {
    const broken = bases().filter(
      (b) =>
        CATALOG[`${b}.one` as StringKey] === undefined ||
        CATALOG[`${b}.other` as StringKey] === undefined,
    );
    expect(broken, "these tPlural bases are missing a canonical form").toEqual([]);
  });

  it.each(LANGUAGES.map((l) => l.tag))("%s has a key for every category it can return", (tag) => {
    const cats = categoriesOf(tag);
    // ⚠ Vacuity: a rule that returned nothing would pass everything below.
    expect(cats.length, `${tag}'s rule produced no categories`).toBeGreaterThan(0);
    const missing: string[] = [];
    for (const b of bases()) {
      for (const c of cats) {
        if (CATALOG[`${b}.${c}` as StringKey] === undefined) missing.push(`${b}.${c}`);
      }
    }
    expect(
      missing,
      `${tag}'s plural rule can return ${cats.join("/")}, and these keys do not exist. ` +
        "Before the fallback in `tPlural` this THREW in front of a drafter; it now renders the " +
        "wrong grammatical form instead, which is not the same as being supported. Add the " +
        "canonical keys and the overlay entries for each.",
    ).toEqual([]);
  });
});
