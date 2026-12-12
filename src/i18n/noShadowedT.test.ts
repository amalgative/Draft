import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";

/**
 * ⚠⚠ **NOTHING MAY BIND `t` IN A FILE THAT IMPORTS THE TRANSLATOR.**
 *
 * `t` is a one-letter global and shadowing it is silent. Inside the shadow the
 * correct call is not merely forgotten — **it is impossible to write** — and the
 * wrong code compiles whenever the types happen to agree.
 *
 * ## ⚠ This guard existed and was scoped to `src/ui/`. That was not enough.
 *
 * It was written on 2026-08-21 after `Toolbars.tsx` named a map parameter `t`
 * and rendered a raw category into an `aria-label`. Hours later
 * `filletCommands.ts` — in `src/commands/`, outside its reach — bound a `Point`
 * named `t` in a destructuring loop, and `t("fillet.echo.beyondArc")` called the
 * Point.
 *
 * ⚠⚠ **TypeScript caught that one only because a `Point` is not callable.** A
 * `const t = v.trim()` shadows just as completely and IS callable-adjacent
 * enough to slip through in other shapes — and four more were found by hand the
 * same day in `layerCommands`, `filterCommands`, `gridUnitCommands` and
 * `snap.ts`. Two were `const t =`, live traps for the next edit rather than
 * present defects.
 *
 * > **A guard scoped to one directory is a guard that has decided where the next
 * > mistake will be.** It walks all of `src/` now.
 *
 * ## ⚠ What it cannot see
 *
 * - **Only the literal name `t`.** A local `tr`, or a destructured `{ t: x }`,
 *   passes. It catches the shape that has actually occurred, twice.
 * - **Only files that IMPORT the translator.** A file that binds `t` and does
 *   not translate is not a hazard until someone adds the import — at which point
 *   this fires, which is the right moment.
 * - ⚠ It cannot tell a shadow that is USED from one that merely exists. That is
 *   deliberate: the cost of renaming a local is a word, and the cost of missing
 *   one is a string that silently stops translating.
 */
const BINDS_T = [
  // `(t)` / `(t,` / `(t:` as a parameter.
  /\(\s*t\s*[),:]/,
  // `const t =`, `let t =`, `var t =`.
  /\b(?:const|let|var)\s+t\s*=/,
  // ⚠ Array destructuring — `for (const [e, t, p] of …)`, which is exactly what
  // `filletCommands` did and what the `src/ui/` version had no pattern for.
  /\[[^\]\n]*(?:^|[[,])\s*t\s*(?:,[^\]\n]*)?\]\s*(?:of|=)/,
];

const IMPORTS_T = /from ["'][^"']*i18n\/t["']/;

/**
 * ⚠ Comments removed **without moving any line.** A block comment replaced by
 * `""` shortens the file, and every line number reported after it is wrong — the
 * `aria-label` defect was named as `SettingsPanel.tsx:121` when it sat on 202,
 * eighty-one lines adrift because this file's own doc block is long. A guard
 * that names the wrong line sends its reader to unrelated code and reads like a
 * false positive. Blank the comment, keep its newlines.
 */
const stripComments = (src: string): string =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
    .replace(/^([ \t]*)\/\/.*$/gm, "$1");

const walk = (dir: URL, base = ""): { path: string; text: string }[] =>
  (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[]).flatMap(
    (e) =>
      e.isDirectory()
        ? walk(new URL(`${e.name}/`, dir), `${base}${e.name}/`)
        : /\.tsx?$/.test(e.name) && !e.name.includes(".test.")
          ? [{ path: `${base}${e.name}`, text: readFileSync(new URL(e.name, dir), "utf8") as string }]
          : [],
  );

describe("⚠⚠ nothing shadows the i18n `t` — anywhere in src/", () => {
  const offenders = () => {
    const out: string[] = [];
    for (const f of walk(new URL("../", import.meta.url))) {
      if (!IMPORTS_T.test(f.text)) continue;
      for (const [i, line] of stripComments(f.text).split("\n").entries()) {
        if (BINDS_T.some((re) => re.test(line))) out.push(`${f.path}:${i + 1} ${line.trim()}`);
      }
    }
    return out;
  };

  it("covers something, and each pattern really matches", () => {
    expect(walk(new URL("../", import.meta.url)).filter((f) => IMPORTS_T.test(f.text)).length)
      .toBeGreaterThan(20);
    expect(BINDS_T.some((re) => re.test("  const t = v.trim();"))).toBe(true);
    expect(BINDS_T.some((re) => re.test("  for (const [e, t, p] of pairs) {"))).toBe(true);
    expect(BINDS_T.some((re) => re.test("  xs.find((t) => t.id === id)"))).toBe(true);
    // ⚠ And it does NOT fire on ordinary calls, or the guard is unusable.
    expect(BINDS_T.some((re) => re.test('  ctx.echo(t("a.b"));'))).toBe(false);
    expect(BINDS_T.some((re) => re.test("  const [a, b] = xs;"))).toBe(false);
  });

  it("no file that imports the translator binds `t`", () => {
    expect(
      offenders(),
      "these shadow the translator — inside the shadow, a `t(...)` call is impossible to write",
    ).toEqual([]);
  });
});
