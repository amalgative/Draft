import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see net/versionDrift.test.ts
import { readFileSync } from "node:fs";

/**
 * ⛔⛔ **`.3dm` IMPORT FAILED 100% IN THE SHIPPED APP AND THE SUITE COULD NOT SEE
 * IT.** Every `.3dm` a drafter picked produced
 * `TypeError: Module name, 'ws' does not resolve to a valid URL` — a raw
 * JavaScript error naming a websocket library, before any parsing, on a format
 * the IMPORT chooser advertises. Driven on three McNeel samples of wildly
 * different size, byte-identical message each time.
 *
 * ## ⚠⚠ WHY THE SUITE WAS BLIND, and it is NOT "no test imports the loader"
 *
 * `threeDmImport.test.ts` and `threeDmPredicates.test.ts` both
 * `await import("./threeDmLoader")` and call `loadThreeDm()`. **They load the
 * failing module and pass**, because Node resolves `require("ws")` lazily, at
 * call time, inside a branch guarded by `ENVIRONMENT_IS_NODE` that a file parse
 * never enters. **Rollup has to resolve it at BUILD time and could not.**
 *
 * ⛔ So the gap is not a missing import — it is that *the failure exists only in
 * the bundle*, and **nothing in vitest builds one.**
 *
 * ## ⚠⚠ AND `optimizeDeps.exclude` WAS HALF A FIX, DECLARED WHOLE
 *
 * `vite.config.ts` met this on 2026-09-03, fixed `npm run dev`, and called the
 * exclusion *"the fix rather than a workaround"*. **`optimizeDeps` governs
 * esbuild's DEV pre-bundling only.** The production rollup build went on emitting
 * `from"ws"` into `dist/assets/threeDmLoader-*.js` for seven days.
 *
 * ⚠ That comment's own closing lesson — *"nothing in this project starts the
 * thing it ships"* — was written about the dev server **and was equally true of
 * the bundle.** The lesson was correct, recorded, and applied one layer too
 * shallow.
 *
 * ## ⚠ What this test is, and what it deliberately is NOT
 *
 * It does **not** read `dist/`. A test that did would have to SKIP when there is
 * no build, and this repository's standing rule is that `npm test` reports ZERO
 * skipped — *a skip reads as green*, which is the failure mode that produced the
 * defect above.
 *
 * **It guards the COUPLING instead**, which is checkable with no build: the 3DM
 * library still asks for `ws`, and `vite.config.ts` still answers. Either half moving
 * alone is what breaks the app, and either half moving alone fails here.
 *
 * ⛔ **It cannot see a THIRD bare specifier** appearing in some future 3DM library,
 * nor whether the alias target still exists as valid code. The build-output sweep
 * that can is one command and belongs in the release path:
 * `npm run build && grep -o 'from"ws"' dist/assets/*.js` — two hits before the
 * alias, none after.
 */
describe("⛔⛔ the `ws` specifier the 3DM library cannot resolve", () => {
  const pkg = "node_modules/rhino3dm/package.json";
  const glue = "node_modules/rhino3dm/rhino3dm.js";
  const config = readFileSync("vite.config.ts", "utf8");

  it("⚠ the 3DM library still asks for `ws`, so the alias is still needed", () => {
    // ⚠ Vacuity first: if a future 3DM library stops referencing `ws`, this whole
    // guard is about nothing and should be deleted rather than left passing.
    const src = readFileSync(glue, "utf8");
    expect(
      /require\("ws"\)/.test(src),
      "the 3DM library no longer references `ws` — this guard and vite's alias are both obsolete, delete them",
    ).toBe(true);
  });

  it("⛔⛔ `ws` is NOT a dependency the 3DM library declares, and is not installed", () => {
    // The reason the specifier cannot resolve anywhere, rather than resolving to
    // a real package that would merely be dead weight in the bundle.
    const declared = JSON.parse(readFileSync(pkg, "utf8")) as { dependencies?: Record<string, string> };
    expect(declared.dependencies?.ws, "the 3DM library now declares `ws` — re-read whether the alias is still right").toBe(
      undefined,
    );
  });

  it("⛔⛔ vite ALIASES `ws`, without which the built app throws on every .3dm", () => {
    expect(
      /alias:\s*\{\s*ws:/.test(config),
      "vite.config.ts no longer aliases `ws` — every .3dm import in the BUILT app now fails with " +
        "`Module name, 'ws' does not resolve to a valid URL`, and no test but this one will notice",
    ).toBe(true);
  });

  it("⚠ and the alias points at a stub that REFUSES rather than silently no-ops", async () => {
    // ⚠ An empty object would let a future websocket path fail somewhere else
    // with no trace. Neither `ws` branch can run in a webview, so entering this
    // at all is a bug and it says so.
    const stub = (await import("./threeDmWsStub")).default;
    expect(() => new stub()).toThrow(/webview/);
  });
});
