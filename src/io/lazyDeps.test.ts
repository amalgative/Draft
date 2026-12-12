import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see plotDrift.test.ts
import { readdirSync, readFileSync, statSync } from "node:fs";
// @ts-expect-error same
import { join, dirname, relative } from "node:path";
// @ts-expect-error same
import { fileURLToPath } from "node:url";

/**
 * ⚠⚠ **THE HEAVY READERS MUST STAY BEHIND A DYNAMIC `import()`, AND A COMMENT
 * CANNOT HOLD THAT.**
 *
 * Measured against real Vite builds:
 *
 * ```
 * baseline JS                  4,871,185 raw / 1,427,899 gzip
 * pdf.js main, tree-shaken       +10.0% raw / +10.4% gzip
 * plus pdf.worker.min.mjs        +37.1% raw / +37.8% gzip
 * rhino3dm.wasm alone            +54.6% raw / +71.9% gzip
 * ```
 *
 * **Neither of those is a trade anybody chose on behalf of a drafter who never
 * opens that format**, and each is a trade one static `import` makes silently.
 * Nothing else would fail: the app would build, the tests would pass, the bundle
 * would be half as big again.
 *
 * ## The rule, in two halves, per dependency
 *
 * 1. **One loader module may name the package** — any other file naming it puts
 *    the whole library wherever that file is reachable from.
 * 2. **Nothing may import that loader statically** — one static edge folds its
 *    chunk back into the main graph and the first half stops meaning anything.
 *
 * ⚠ Tests are exempt from the first half and NOT from the second: `pdfImport`'s
 * own tests load pdf.js directly because that is the reader under test, but a
 * test that imported the loader statically would be pinning the wrong shape.
 *
 * ⚠⚠ **A LIST RATHER THAN A COPY.** `rhino3dm` arrived the day after
 * `pdfjs-dist` and needed the identical rule; a second file would have been the
 * same decision written twice, and the two would have drifted the first time one
 * was tightened.
 *
 * ## ⚠⚠ WHAT THIS RULE CANNOT DO
 *
 * **It checks the import GRAPH, not the bundle.** A future `vite.config.ts` with
 * an `optimizeDeps.include` or a `manualChunks` entry naming `pdfjs-dist` could
 * pull it into the main chunk with every line below still passing. ⚠ The
 * re-ask condition is concrete: **if you are editing the build config's chunking
 * or dependency pre-bundling, this rule has stopped covering you** — take the
 * real number the way it was taken the first time, with a build.
 */

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Every `.ts`/`.tsx` under `src/`. */
function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir) as string[]) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) sources(full, out);
    else if (/\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

const FILES = sources(SRC).map((f: string) => ({
  path: relative(SRC, f) as string,
  text: readFileSync(f, "utf8") as string,
}));

/** `import … from "x"` / `export … from "x"` — the static forms, across newlines. */
const staticFrom = (text: string, spec: RegExp): boolean =>
  new RegExp(String.raw`(?:^|\n)\s*(?:import|export)\b[^;]*?\bfrom\s*["']${spec.source}["']`, "s").test(text);

/** A bare `import "x"` for side effects, which is also static. */
const bareImport = (text: string, spec: RegExp): boolean =>
  new RegExp(String.raw`(?:^|\n)\s*import\s*["']${spec.source}["']`).test(text);

/** Every dependency that must not reach the first load, and its one doorway. */
const LAZY = [
  {
    dep: "pdfjs-dist",
    loader: "io/pdfjsLoader.ts",
    module: "pdfjsLoader",
    cost: "a 1.3 MB worker and 495 kB of reader",
  },
  {
    dep: "rhino3dm",
    loader: "io/threeDmLoader.ts",
    module: "threeDmLoader",
    cost: "a 2.66 MB WebAssembly binary",
  },
  {
    // ⚠ W2: the browser's `.amdr` reader and writer. Only OPEN and SAVE of a
    // drawing FILE need it; a drafter who only imports and exports never should.
    dep: "@sqlite.org/sqlite-wasm",
    loader: "io/sqliteLoader.ts",
    module: "sqliteLoader",
    cost: "an 869 kB WebAssembly binary and 643 kB of module",
  },
] as const;

describe.each(LAZY)("⚠⚠ $dep stays out of the first load", ({ dep, loader, module, cost }) => {
  it("⚠ the rule has something to check — the loader exists and is what it claims", () => {
    // Without this, every assertion below passes vacuously the day the loader is
    // renamed, and the dependency quietly re-enters the graph.
    const found = FILES.find((f) => f.path === loader);
    expect(found, `${loader} is gone — re-aim this rule before deleting it`).toBeDefined();
    expect(staticFrom(found!.text, new RegExp(`${dep}[^"']*`)), `the loader no longer imports ${dep}`).toBe(
      true,
    );
  });

  it(`⚠⚠ only the loader names \`${dep}\` outside tests`, () => {
    const spec = new RegExp(`${dep}[^"']*`);
    const offenders = FILES.filter(
      (f) =>
        f.path !== loader &&
        !/\.test\.tsx?$/.test(f.path) &&
        (staticFrom(f.text, spec) || bareImport(f.text, spec)),
    ).map((f) => f.path);
    expect(
      offenders,
      `${dep} is reachable statically from these, which puts ${cost} in whatever chunk they land in`,
    ).toEqual([]);
  });

  it("⚠⚠ NOBODY imports the loader statically — including tests", () => {
    /**
     * This is the half that actually holds the line. The loader can be perfectly
     * isolated and still end up in the main chunk if one module reaches it with
     * a static edge, and that edge is a single word's difference from the
     * correct `await import(…)`.
     */
    const spec = new RegExp(`\\.[./\\w-]*${module}`);
    const offenders = FILES.filter(
      (f) => f.path !== loader && (staticFrom(f.text, spec) || bareImport(f.text, spec)),
    ).map((f) => f.path);
    expect(offenders, "a static edge to the loader folds its chunk back into the main graph").toEqual([]);
  });

  it("⚠ and something DOES reach it, dynamically — otherwise the reader is dead code", () => {
    // The mirror of the rule above: isolation is easy to achieve by accident if
    // nothing uses it at all, and a wiring that never runs is not a wiring.
    const dynamic = FILES.filter((f) =>
      new RegExp(`\\bimport\\(\\s*["'][.\\w/-]*${module}["']\\s*\\)`).test(f.text),
    );
    expect(dynamic.map((f) => f.path), `nothing dynamically imports ${module}`).not.toEqual([]);
  });
});

describe("the wiring that makes the pdf.js rule matter", () => {
  it("⚠ the underlay host is installed from the app entry, or none of it runs", () => {
    const main = FILES.find((f) => f.path === "main.tsx");
    expect(main, "main.tsx moved").toBeDefined();
    expect(main!.text, "the underlay host is never installed").toContain("initUnderlayHost()");
  });
});
