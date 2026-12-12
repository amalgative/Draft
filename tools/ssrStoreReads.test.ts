import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * ⛔⛔ **A TEST THAT RENDERS A COMPONENT AND SETS A ZUSTAND STORE IS TESTING THE
 * DEFAULT, AND IT PASSES EITHER WAY.**
 *
 * Measured 2026-09-11:
 *
 * ```
 * setDrafting({ collapsedPropBar: ["hatch"] });
 * renderToStaticMarkup(hook)  →  []          ← zustand v5 serves getInitialState()
 * getState()                  →  ["hatch"]
 * ```
 *
 * **zustand v5 uses `getInitialState()` as the server snapshot**, so under
 * `renderToStaticMarkup` a component reads the state the store was CREATED with,
 * whatever it now holds. §11.6c's collapse shipped with two assertions in
 * exactly that state — green, and watching nothing.
 *
 * ⚠⚠ **The sweep that produced this guard found a population of ONE**, and it
 * was the file that had already been fixed. I had reported the hazard as "wider
 * than my file" and asked for it to be routed; **it was one instance, and the
 * count is the finding.** What is worth keeping is not the cleanup but the
 * shape: nothing stopped it happening, and nothing would stop the next one.
 *
 * ⛔ A file that needs both must declare the jsdom environment on its first line
 * and render through `createRoot`, as `propertiesBarCollapse.test.tsx` does —
 * then the hook reads live state and a click is a click.
 *
 * ⚠⚠ **The pragma is NOT spelled out in this file's prose, deliberately.** Vitest
 * scans the whole file for the directive, so a comment mentioning it puts the
 * file into a DOM environment it does not need — which happened to this very
 * file, and to `propertiesBarText.test.tsx`, and made both fail to start on a
 * checkout where `jsdom` was not installed. **The guard below detects the
 * directive with a regex whose `\s+` keeps it from matching itself.**
 */

/**
 * Does this file DECLARE the jsdom environment — as opposed to mentioning it?
 *
 * ⛔⛔ **A bare `includes` of the directive text was this guard's first
 * version, and it exempted a file whose COMMENT discussed the pragma.** The
 * comment in question was one I had just written, explaining that the collapse
 * assertions had moved to a file which declares it. **So the guard read prose
 * about itself as compliance, and the mutation that should have killed it
 * passed.**
 *
 * ⚠ Same shape as `jsxChildExpressions.test.ts` two days earlier, which read a
 * docblock's example as code. **Twice in one week a scanner has been fooled by
 * writing that describes it** — the cost of a repository that explains itself in
 * the files being scanned.
 *
 * ⚠ Vitest requires the pragma in a comment near the top, so this looks at the
 * first ten lines and requires a whole `//` line, which prose cannot be.
 */
const declaresJsdom = (src: string): boolean =>
  src
    .split("\n")
    .slice(0, 10)
    .some((l) => /^\s*\/\/\s*@vitest-environment\s+jsdom\s*$/.test(l));

/**
 * ⛔⛔ **STRIP COMMENTS FIRST — the third time in one week a scanner here has
 * been fooled by writing that describes it.** The first version flagged two
 * files and both were prose: `propertiesBarText.test.tsx`, whose docblock
 * QUOTES the measurement `useSettingsStore.getState()...`, and **this file,
 * which flagged itself for listing the store names below.**
 *
 * ⚠ `jsxChildExpressions.test.ts` had the same fault two days earlier, reading a
 * docblock's example as code, and this repo already carries two copies of a
 * `stripComments` helper for the same reason. **A codebase that explains itself
 * inside the files being scanned will keep doing this to every new scanner.**
 */
const stripComments = (src: string): string =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

/**
 * ⚠ And this file is skipped by name. Comment-stripping cannot save it: the
 * store names are in `STORES` as CODE, which is exactly right for a scanner and
 * indistinguishable from a store read by any textual test.
 */
const SELF = "ssrStoreReads.test.ts";

const STORES = ["useSettingsStore", "useAppStore", "useUpdaterStore"];
const SSR = ["renderToStaticMarkup", "renderToString"];

function offenders(dirs = ["src", "tools"]): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) {
        if (name === "node_modules") continue;
        walk(p);
        continue;
      }
      if (!/\.test\.tsx?$/.test(p) || p.endsWith(SELF)) continue;
      const raw = readFileSync(p, "utf8");
      if (declaresJsdom(raw)) continue;
      const src = stripComments(raw);
      if (!SSR.some((r) => src.includes(r))) continue;
      const used = STORES.filter((s) => src.includes(s));
      if (used.length) out.push(`${p} — renders via SSR and reads ${used.join(", ")}`);
    }
  };
  for (const d of dirs) walk(d);
  return out;
}

describe("⛔ no SSR-rendered test believes it is exercising a store", () => {
  it("⛔ a test that renders and reads a zustand store must declare jsdom", () => {
    expect(
      offenders(),
      "under renderToStaticMarkup zustand v5 serves getInitialState(), so this " +
        "file renders the SHIPPED DEFAULTS whatever it sets. Either declare " +
        "the jsdom environment on line 1 and render through createRoot, or stop " +
        "touching the store — a green assertion over an input that never arrived " +
        "is worse than no assertion",
    ).toEqual([]);
  });

  /**
   * ⛔ Both directions, because an exemption is only as good as what it refuses:
   * a store named in PROSE is not a read, and the same name as CODE is.
   */
  it("⛔ a comment mentioning a store is not a store read", () => {
    const commented = '/** useSettingsStore.getState() returns x */\nrenderToStaticMarkup(<A/>);';
    const real = 'import { useSettingsStore } from "./s";\nrenderToStaticMarkup(<A/>);';
    expect(stripComments(commented)).not.toContain("useSettingsStore");
    expect(
      stripComments(real),
      "stripping must not eat the code — that would empty the guard rather than " +
        "its false positive",
    ).toContain("useSettingsStore");
  });

  /** ⚠ Vacuity: a walker that found no test files would pass everything. */
  it("⚠ the walker actually reaches the test files", () => {
    let seen = 0;
    const walk = (d: string) => {
      for (const name of readdirSync(d)) {
        const p = join(d, name);
        if (statSync(p).isDirectory()) {
          if (name !== "node_modules") walk(p);
        } else if (/\.test\.tsx?$/.test(p)) seen++;
      }
    };
    walk("src");
    expect(seen, "the sweep is looking at nothing").toBeGreaterThan(500);
  });
});

/** ⚠ Tripwire: a scanner needs no DOM, and must not silently acquire one. */
it("⚠ runs in the node environment, not jsdom", () => {
  expect(typeof document, "the directive has crept back into this file's prose").toBe("undefined");
});
