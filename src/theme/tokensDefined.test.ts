import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; the same directive and the
// same reason as `net/versionDrift.test.ts`, which is the only other `node:` import
// in `src/`. ⚠ `node:path` is AVOIDED rather than suppressed — `new URL(".",
// import.meta.url)` is a platform global and needs no types, and paths are joined
// with a slash. ⚠⚠ The suite passing is not evidence here: an early version of
// `instructionsNameRealCommands.test.ts` imported `node:fs`, the SUITE PASSED and
// the BUILD FAILED. This file did exactly that once before this comment existed.
import { readFileSync, readdirSync } from "node:fs";
import { THEME_TOKENS } from "./themes";

/**
 * Every custom property a source file READS must be one the theme DEFINES.
 *
 * ⚠⚠ **This exists because `var(--bg)` shipped, and no gate could see it.**
 * `LayersPanel`'s rename field set `background: "var(--bg)"` inline. There is no
 * `--bg` token — the theme has `--bg-app`, `--bg-panel` and `--bg-elev` — and an
 * unresolved `var()` is **invalid at computed-value time**, so `background-color`
 * fell back to its INITIAL value, `transparent`. Worse, **the inline declaration
 * still won the cascade over `input:not([type])`**, so the themed background was
 * discarded too. Measured in the running app on 2026-08-19: `rgba(0, 0, 0, 0)`
 * where every other untyped input read `rgb(15, 16, 19)`.
 *
 * ⚠ **A typo'd token cannot fail any existing check.** `tsc` does not read CSS
 * strings, no test renders a stylesheet, and the control still had a border and
 * text so it did not look obviously broken — it looked like a control with a
 * deliberately transparent background. **The failure mode of a missing token is
 * silence**, which is why this compares names rather than appearances.
 *
 * ~~⚠ A `var()` WITH a fallback is fine and is not reported: `var(--canvas-bg,
 * #14161a)` in `SpaceTabs` resolves either way, and that is the safe idiom.~~
 * ⛔ fix/119: it is not — a fallback naming no token is drawn INSTEAD of the
 * theme, in every theme. The second `describe` below checks those too.
 */

/**
 * ⚠ Read from DISK, not through `import.meta.glob`.
 *
 * `import.meta.glob("**\/*.css", { query: "?raw" })` finds the files and hands
 * back **empty strings** — Vite's CSS pipeline processes them before `?raw` can
 * take the text. The glob looked like it was working: right keys, right count,
 * zero bytes. **The vacuity guard below is the only reason that was noticed**
 * rather than shipping a sweep over no tokens that passed everything.
 */
function walk(dir: string, test: RegExp, out: Record<string, string> = {}): Record<string, string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(p, test, out);
    else if (test.test(p)) out[p] = readFileSync(p, "utf8");
  }
  return out;
}

// ⚠ `decodeURIComponent` is NOT optional: this repository's path contains a
// space, so `.pathname` hands back `Amalgative%20Draft` and `readdirSync` fails
// with ENOENT on a directory that plainly exists.
const ROOT = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(/\/$/, "");
const CSS = walk(ROOT, /\.css$/);
const SRC = walk(ROOT, /\.tsx?$/);

/** Names the theme DEFINES, i.e. appear as `--x:` on the left of a declaration. */
function defined(): Set<string> {
  const out = new Set<string>();
  for (const text of Object.values(CSS)) {
    for (const m of text.matchAll(/(--[A-Za-z0-9_-]+)\s*:/g)) out.add(m[1]);
  }
  return out;
}

/**
 * Names a file READS with no fallback, i.e. `var(--x)` and not `var(--x, …)`.
 *
 * ⚠ The comma is what makes a reference safe, so it is what the pattern
 * excludes — matching `var(--x)` up to the first `)` or `,`.
 */
function readsWithoutFallback(text: string): string[] {
  return [...stripComments(text).matchAll(/var\(\s*(--[A-Za-z0-9_-]+)\s*\)/g)].map((m) => m[1]);
}

/**
 * ⚠⚠ **COMMENTS ARE STRIPPED FIRST, and leaving them in was not a nuisance — it
 * was the guard reporting its own documentation as a defect.** The comment in
 * `LayersPanel` that explains why `var(--bg)` was removed CONTAINS the string
 * `var(--bg)`, so the first run flagged the very line recording the fix. **A
 * sweep that fires on prose about the bug teaches everyone to skim its output**,
 * which is the failure `promptKeywordSweep.ts` is already named for.
 */
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1 ");
}

describe("a custom property that is read is a custom property that is defined", () => {
  /**
   * ⚠⚠ **A POSITIVE CONTROL, not a count.** `d.size > 20` protects against zero
   * and goes stale in the direction that HIDES a shortfall, because the token
   * list only grows. This asserts the walk found the stylesheet that declares
   * the theme, and read its text — the failure this cannot survive is the one
   * that actually happened on 2026-08-19, when `import.meta.glob(..., "?raw")`
   * returned the right CSS keys with EMPTY contents and the sweep passed.
   *
   * ⚠ **`THEME_TOKENS` was tried as the invariant first and is deliberately NOT
   * used.** "Every variable the theme engine sets must be declared in CSS" reads
   * like the right relationship and is false: `--grip` is set on `:root`, has a
   * label in the theme editor, and **no stylesheet reads it** — grips are drawn
   * on the CANVAS from `colors.grip`, so the CSS variable is a by-product of the
   * engine setting every token uniformly. The check found it immediately, which
   * is how the exception was discovered rather than assumed. A guard needing a
   * standing exception list is the shape this repo has been bitten by; a
   * positive control needs none.
   */
  it("has actually read the theme stylesheet, not merely listed it", () => {
    const tokens = Object.entries(CSS).find(([p]) => p.endsWith("theme/tokens.css"));
    expect(tokens, "the walk cannot see tokens.css — its filter has narrowed").toBeDefined();
    expect(tokens?.[1] ?? "", "tokens.css read as EMPTY — the walk listed a file it did not read").toContain(
      "--bg-app:",
    );
    expect(defined().has("--bg-app")).toBe(true);
  });

  it("every var() without a fallback names a token the theme defines", () => {
    const d = defined();
    const missing: string[] = [];
    for (const [path, text] of Object.entries({ ...CSS, ...SRC })) {
      if (/\.test\.tsx?$/.test(path)) continue;
      for (const name of readsWithoutFallback(text)) {
        if (!d.has(name)) missing.push(`${path.replace(`${ROOT}/`, "")}: var(${name})`);
      }
    }
    expect(missing, "a var() naming no token computes to the property's INITIAL value, silently").toEqual([]);
  });
});

/**
 * ⛔⛔ **fix/119 (2026-10-31): a var() WITH a fallback must name a token too.**
 *
 * The header above called `var(--x, fallback)` "the safe idiom", and for the
 * failure it was written about — a property computing to its INITIAL value — it
 * is. **It is not safe from the other failure: the fallback is drawn INSTEAD of
 * the theme, in every theme, silently.** Every floating window read
 * `var(--panel-bg, #1b1d21)` and `var(--panel-header-bg, #23262c)`; neither is a
 * token, so the node-graph and Publish windows were dark in the LIGHT theme with
 * the theme's dark title text on them — measured 1.09:1 in WebKitGTK. Nothing
 * could see it: the read resolves, the window paints, and it looks deliberate.
 *
 * So here a read resolves only to a name something DEFINES: a stylesheet
 * declaration (`--x:` in any `.css` under `src/`), or a component that WRITES it
 * as an inline custom property (`"--toolbar-btn": …` in a style object, or
 * `setProperty("--x", …)`) — a component's own parameter, defined by its writer.
 * Reads are `var(--x…)` in `src/ui` and `src/theme`, and the canvas readers'
 * `cssVar("--x", …)` / `getPropertyValue("--x")`, which have the same failure.
 */
const UI_THEME = Object.fromEntries(
  Object.entries({ ...CSS, ...SRC }).filter(
    ([p]) => (p.startsWith(`${ROOT}/ui/`) || p.startsWith(`${ROOT}/theme/`)) && !/\.test\.tsx?$/.test(p),
  ),
);

/** Names a component WRITES as an inline custom property — its own parameter. */
function writtenBySource(): Set<string> {
  // ⚠ The THEME ENGINE writes every `THEME_TOKENS` entry on `:root` (`applyTheme`),
  //   by a variable name the pattern below cannot see — `--grip` is one no
  //   stylesheet declares, read by the canvas through `cssVar`.
  const out = new Set<string>(THEME_TOKENS.map((x) => x.cssVar));
  for (const [p, text] of Object.entries(SRC)) {
    if (/\.test\.tsx?$/.test(p)) continue;
    const code = stripComments(text);
    for (const m of code.matchAll(/["'](--[A-Za-z0-9_-]+)["']\s*:/g)) out.add(m[1]);
    for (const m of code.matchAll(/setProperty\(\s*["'](--[A-Za-z0-9_-]+)["']/g)) out.add(m[1]);
  }
  return out;
}

/**
 * Every custom property `text` READS — with a fallback or without, and through
 * the canvas readers. ⚠ A TEMPLATED name (`var(--lane-${n}, …)`) is read as its
 * prefix with a `*`: it resolves when some defined token carries that prefix.
 */
function everyRead(text: string): string[] {
  const code = stripComments(text);
  return [
    ...[...code.matchAll(/var\(\s*(--[A-Za-z0-9_-]+)(\$\{)?/g)].map((m) => (m[2] ? `${m[1]}*` : m[1])),
    ...[...code.matchAll(/(?:cssVar|getPropertyValue)\(\s*["'](--[A-Za-z0-9_-]+)["']/g)].map((m) => m[1]),
  ];
}

/**
 * ⚠ The ONE standing exception, and it is not a defect being excused: the shared
 * plot files in `ui/common` (`plotDrift.test.ts`'s `SHARED`) are owned jointly
 * with Redline and change only by a two-commit landing there. Their
 * `var(--error, #d67a8c)` draws its fallback in both products today; the fix is
 * theirs to land, and this entry names the files so it cannot spread past them.
 */
const ALLOWED: Record<string, RegExp> = {
  "--error": /\/ui\/common\/Plot[A-Za-z]+\.tsx$/,
};

function unresolved(files: Record<string, string>, known: Set<string>): string[] {
  const out: string[] = [];
  for (const [path, text] of Object.entries(files)) {
    for (const name of everyRead(text)) {
      if (known.has(name)) continue;
      if (name.endsWith("*") && [...known].some((k) => k.startsWith(name.slice(0, -1)))) continue;
      if (ALLOWED[name]?.test(path)) continue;
      out.push(`${path.replace(`${ROOT}/`, "")}: ${name}`);
    }
  }
  return [...new Set(out)].sort();
}

describe("⛔⛔ fix/119: a var() with a FALLBACK still names a token something defines", () => {
  it("⛔ POSITIVE CONTROL: the check reports the exact reads that drew the dark windows, and passes a real token", () => {
    const known = new Set([...defined(), ...writtenBySource()]);
    expect(
      unresolved(
        {
          [`${ROOT}/ui/Probe.tsx`]:
            'const a = { background: "var(--panel-bg, #1b1d21)", color: "var(--text, #e4e9ee)" };\n' +
            'const b = cssVar("--panel-header-bg", "#23262c");',
        },
        known,
      ),
    ).toEqual(["ui/Probe.tsx: --panel-bg", "ui/Probe.tsx: --panel-header-bg"]);
    // …and it is reading the real tree: the floating window's frame is in scope.
    const frame = Object.entries(UI_THEME).find(([p]) => p.endsWith("/ui/FloatingWindow.tsx"));
    expect(frame, "the sweep cannot see FloatingWindow.tsx").toBeDefined();
    expect(everyRead(frame![1]).length, "FloatingWindow.tsx read as having no var() at all").toBeGreaterThan(0);
  });

  it("⛔ every var(--x…) and canvas read in src/ui and src/theme resolves to a defined token", () => {
    const known = new Set([...defined(), ...writtenBySource()]);
    expect(
      unresolved(UI_THEME, known),
      "a token no stylesheet defines: its fallback is drawn in EVERY theme, or the property is dropped",
    ).toEqual([]);
  });

  it("⚠ the one allowance is still needed — a stale exception is a hole", () => {
    const files = Object.entries(UI_THEME).filter(([p]) => ALLOWED["--error"]!.test(p));
    expect(files.some(([, text]) => everyRead(text).includes("--error"))).toBe(true);
  });
});
