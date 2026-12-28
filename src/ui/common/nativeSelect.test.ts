import { describe, expect, it } from "vitest";

/**
 * ⚠⚠ **No dropdown in this app is the platform's.**
 *
 * A native `<select>`'s popup is drawn by the desktop, not by the page — so it
 * cannot be themed, and it opened as a light list over a dark dialog. That is
 * what `ui/common/Select.tsx` exists for, and the Properties bar was converted
 * for exactly this reason on 2026-08-11 ("The Properties bar's dropdowns are the
 * app's own, not the platform's").
 *
 * ⚠ **Three survived that conversion** — the plot preview's sheet picker, the
 * tool palette's palette picker and the 3D pane's visual style — because a sweep
 * that converts what it can see leaves whatever it did not look at. This is the
 * question asked the other way round, which is the shape that catches the
 * fourth: it is not "did we convert these three" but "is there a native one
 * anywhere".
 *
 * ⚠ Source-scanned for `portable.test.ts`'s reason: the property is "nowhere in
 * the app", and a test that mounted one component would prove it about that
 * component. Read with `import.meta.glob(?raw)` because `tsconfig.json` has no
 * `@types/node`, so `node:fs` fails `tsc` while passing vitest.
 */
const SOURCES = import.meta.glob(["../**/*.tsx", "../../bim/**/*.tsx"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

/** A `<select` that opens a real element, not one written inside a comment. */
function nativeSelects(): string[] {
  const out: string[] = [];
  for (const [file, text] of Object.entries(SOURCES)) {
    if (file.includes(".test.")) continue;
    // Strip block and line comments first: this file's own explanations name
    // the tag, and so do the notes left where each one was removed.
    const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    if (/<select[\s>]/.test(code)) out.push(file);
  }
  return out;
}

describe("every dropdown is Draft's own (spec.md §11)", () => {
  it("⚠ the sweep is reading something — otherwise it passes by finding nothing", () => {
    // The vacuity guard. A glob that stopped matching would make the assertion
    // below pass over an empty list, which is how every sweep in this repo has
    // failed at least once.
    expect(Object.keys(SOURCES).length, "no .tsx files scanned").toBeGreaterThan(20);
    // And the pattern itself still finds a `<select` when there is one.
    expect(/<select[\s>]/.test('<select aria-label="x">')).toBe(true);
  });

  it("⚠⚠ no component opens a native <select>", () => {
    expect(
      nativeSelects(),
      "a native <select> — its popup is drawn by the desktop and cannot be themed, " +
        "so it opens as a light list on a dark UI. Use `ui/common/Select.tsx`.",
    ).toEqual([]);
  });
});
