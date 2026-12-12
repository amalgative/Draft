import { describe, expect, it } from "vitest";

/**
 * ⚠⚠ **NO PRODUCTION CODE MAY REACH THE MODULE-SINGLETON `history`.**
 *
 * Undo is per drawing (`MULTIDOC_SESSION_PROMPT.md` (removed 2026-10-27; in git history)). The singleton still
 * exists, and `historyFor` hands it to the FIRST drawing that asks — scaffolding
 * that made the migration safe by keeping a half-migrated app on one stack
 * instead of two. What that scaffolding cannot survive is a NEW import: any
 * production file reaching for `history` directly would silently share drawing
 * #1's stack, and the bug it causes is the one this whole change exists to
 * prevent — Ctrl+Z in one document undoing work in another.
 *
 * ⚠ **Tests may still import it**, and eight do, only to `clear()` it in a
 * `beforeEach` left over from when the stack was shared. They are harmless and
 * are not worth the churn; this gate is about the application.
 *
 * ⚠ **Source-scanned**, for `portable.test.ts`'s reason: the property is "nowhere
 * in the app", and no runtime test can assert an absence across hundreds of source
 * files. ⚠ That said **300** and there were **427** non-test `.ts`/`.tsx` by
 * 2026-08-14; the figure only ever made the point harder to argue with, which is
 * why it is a word now rather than a number that needs maintaining. Read
 * with `import.meta.glob(?raw)` because `tsconfig.json` has no `@types/node`, so
 * `node:fs` fails `tsc` while passing vitest.
 */
const SOURCES = import.meta.glob("../../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

/** Files that import the singleton by name, `historyFor` aside. */
function singletonImporters(): string[] {
  const out: string[] = [];
  for (const [file, text] of Object.entries(SOURCES)) {
    if (file.includes(".test.")) continue;
    // `import { history }` or `import { history, … }` from the history module —
    // and never `historyFor`, which is a different specifier entirely.
    if (/import\s*\{[^}]*\bhistory\b[^}]*\}\s*from\s*"[^"]*commands\/history"/.test(text)) {
      out.push(file);
    }
  }
  return out;
}

describe("undo belongs to a drawing (multi-document)", () => {
  it("⚠ the sweep is reading something — otherwise it passes by finding nothing", () => {
    // The vacuity guard every sweep in this repo has needed at least once.
    expect(Object.keys(SOURCES).length, "no sources scanned").toBeGreaterThan(200);
    // And the pattern still recognises the thing it is looking for.
    expect(
      /import\s*\{[^}]*\bhistory\b[^}]*\}\s*from\s*"[^"]*commands\/history"/.test(
        'import { history } from "../engine/commands/history";',
      ),
    ).toBe(true);
    // ⚠ And does NOT match `historyFor`, or it would forbid the replacement too.
    expect(
      /import\s*\{[^}]*\bhistory\b[^}]*\}\s*from\s*"[^"]*commands\/history"/.test(
        'import { historyFor } from "../engine/commands/historyFor";',
      ),
    ).toBe(false);
  });

  it("⚠⚠ no application file imports the shared undo stack", () => {
    expect(
      singletonImporters(),
      "this file would share drawing #1's undo stack — take `ctx.history` inside a " +
        "command, or `historyFor(drawing)` in a helper that holds a drawing",
    ).toEqual([]);
  });
});
