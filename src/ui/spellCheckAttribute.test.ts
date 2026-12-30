import { describe, expect, test } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; `versionDrift.test.ts`
// argues the case, and `printDrift.test.ts` carries the same line.
import { readFileSync, readdirSync } from "node:fs";

/**
 * ⚠⚠ **WHERE `spellCheck={false}` BELONGS, AND THE ONE PLACE IT DID NOT.**
 *
 * Twelve identical attributes arrived across every input in the app when
 * in-place text editing landed in July. **Nobody weighed native spell checking
 * and declined it** — a repeated attribute applied uniformly looks like a policy
 * and is usually a paste, and it is unfalsifiable from the inside: every site
 * agrees with every other site, so there is nothing for a reader to notice.
 *
 * ⚠ Eleven of them are right. A file name, a layer name, a numeric box, a search
 * field and the command line are not prose — **squiggling a layer called
 * `A-WALL-FULL` helps nobody**, and removing the attribute everywhere would be
 * the same paste error with the opposite sign.
 *
 * ⚠⚠ **The half that matters is the negative**, and it is why this is a test
 * rather than the comment it started as: a claim about how many sites were NOT
 * changed is exactly the kind nobody re-checks, and it would be quietly
 * falsified by the next input somebody adds — or by somebody putting the
 * attribute back on the editor.
 */

/**
 * Every `.tsx` under `src/`, with its comments STRIPPED.
 *
 * ⚠⚠ **The stripping is not tidiness.** This file's own subject appears inside
 * `InPlaceTextEditor`'s doc comment, explaining why the attribute is absent — so
 * a scanner reading prose would report the editor as still carrying it and the
 * regression guard below would pass for ever while watching nothing.
 */
function walk(dir: URL): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }) as {
    name: string;
    isDirectory(): boolean;
  }[]) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const next = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, dir);
    if (entry.isDirectory()) out.push(...walk(next));
    else if (entry.name.endsWith(".tsx")) {
      out.push({
        path: next.pathname.replace(/.*\/src\//, "src/"),
        text: readFileSync(next, "utf8")
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .replace(/\/\/[^\n]*/g, ""),
      });
    }
  }
  return out;
}

const FILES = walk(new URL("../", import.meta.url));

const withAttribute = (): string[] =>
  FILES.filter((f) => /spellCheck=\{false\}/.test(f.text)).map((f) => f.path);

describe("§358: the attribute is on the fields that are not prose", () => {
  test("⚠ the sweep is reading something", () => {
    // Non-vacuity: a glob that matched nothing would make every assertion below
    // pass while watching no files at all.
    expect(FILES.length).toBeGreaterThan(20);
  });

  test("⚠⚠ NOT on the in-place text editor — the one place it was wrong", () => {
    /**
     * The regression this file exists for. The request was *misspelled
     * words underlined automatically, with a right-click on one*, which is what a
     * `<textarea>` does natively — and Draft was switching it off in the only
     * field where a drafter types drawing text.
     */
    expect(
      withAttribute(),
      "spellCheck={false} is back on the in-place text editor — that switches off " +
        "the whole of §358, silently, and nothing else in the app would notice",
    ).not.toContain("src/ui/InPlaceTextEditor.tsx");
  });

  test("⚠ and still on the eleven inputs that are not prose", () => {
    /**
     * ⚠⚠ A COUNT rather than a list, deliberately: naming the eleven would make
     * this fail every time somebody adds an ordinary input, which trains people
     * to update the number without thinking. **The count moving is a question,
     * not necessarily a defect** — and the message says which question.
     */
    const n = FILES.reduce(
      (total, f) => total + (f.text.match(/spellCheck=\{false\}/g) ?? []).length,
      0,
    );
    // 2026-12-30: 11 -> 12 for ShaderGraphEditorModal.tsx's `.shader.txt` code `<textarea>`.
    expect(
      n,
      "the number of inputs that opt OUT of spell checking has changed. If you added " +
        "an input, is it prose? A file name, a layer name or a number is not, and " +
        "keeping the attribute is right. If you REMOVED one, does that field want " +
        "squiggles — and did you mean the text editor instead?",
    ).toBe(12);
  });
});
