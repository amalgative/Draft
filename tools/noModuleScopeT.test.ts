import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync, readdirSync } from "node:fs";

/**
 * ⚠⚠ **A translated string may not be captured at MODULE SCOPE.**
 *
 * `t()` reads the active language when it is CALLED. A `const X = t("k")` at the
 * top of a module runs once, at import, and freezes the string in whatever
 * language the application booted in — so the language toggle changes
 * everything except that one message.
 *
 * ⚠ **This guard exists because it happened.** `offset.ts` carried
 * `const COLLAPSED = t("offset.refuse.collapse")` and used it at five call
 * sites: a zero-length source, a circle offset through its own centre, and
 * three more. It was the only one in the codebase, which is exactly why nothing
 * caught it — `i18n.test.ts` proves the TRANSLATOR reads the language at call
 * time, and that is a different question from whether every CALL SITE does.
 *
 * ⚠ The same family of defect has been recorded twice before under other names:
 * `SETTINGS_TREE`'s mount-time cache, and the menu tree built once in
 * `useState`. This is the import-time member of it.
 */
function walk(dir: URL): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const next = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, dir);
    if (entry.isDirectory()) out.push(...walk(next));
    else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
      out.push({ path: next.pathname, text: readFileSync(next, "utf8") });
    }
  }
  return out;
}

/**
 * Blank out comments, preserving line count.
 *
 * ⚠ Without this the guard reads its OWN explanation as an offence — and every
 * note in the codebase that quotes the bad pattern while describing it. Five
 * instruments in this repo have been fooled by comments in one day.
 */
function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p) => p + " ".repeat(m.length - p.length));
}

/** `const NAME = t(` or `tPlural(` at column zero — module scope, by indentation. */
const MODULE_SCOPE_T = /^(?:export\s+)?const\s+\w+\s*=\s*t(?:Plural)?\s*\(/gm;

describe("⚠⚠ no translated string is captured at module scope", () => {
  const files = walk(new URL("../src/", import.meta.url));

  it("covers something, so the check below is not vacuous", () => {
    expect(files.length).toBeGreaterThan(300);
    // ⚠ The matcher really does discriminate — a guard whose regex is wrong
    // reads exactly like a clean codebase.
    expect(MODULE_SCOPE_T.test('const COLLAPSED = t("a.b");')).toBe(true);
    MODULE_SCOPE_T.lastIndex = 0;
    expect(MODULE_SCOPE_T.test('const collapsed = () => t("a.b");')).toBe(false);
    MODULE_SCOPE_T.lastIndex = 0;
    expect(MODULE_SCOPE_T.test('  const inside = t("a.b");')).toBe(false);
    MODULE_SCOPE_T.lastIndex = 0;
  });

  it("⚠ a `const X = t(...)` at module scope freezes the boot language", () => {
    const offenders: string[] = [];
    for (const f of files) {
      const src = stripComments(f.text);
      for (const m of src.matchAll(MODULE_SCOPE_T)) {
        const line = src.slice(0, m.index).split("\n").length;
        offenders.push(`${f.path.replace(/.*\/src\//, "src/")}:${line}  ${m[0].trim()}`);
      }
    }
    expect(
      offenders,
      "these resolve a translated string at IMPORT, so the language toggle cannot reach them — make each a function that calls t() when it is needed",
    ).toEqual([]);
  });
});
