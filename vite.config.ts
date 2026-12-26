import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;
// Tauri needs a FIXED port — `tauri.conf.json` devUrl is http://localhost:1420 —
// so 1420 stays the default. An explicit PORT overrides it, which is what lets a
// second, throwaway dev server (verification, a parallel session) run alongside
// the one Tauri owns instead of colliding with it.
// @ts-expect-error process is a nodejs global
const port = Number(process.env.PORT) || 1420;

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [react()],

  /**
   * ⚠⚠ **`npm test` MUST NOT see a git worktree.**
   *
   * Vitest's default `include` is `**` under the root, and an agent or a
   * parallel session creates worktrees at `.claude/worktrees/<name>` — INSIDE
   * the repository. Each is a full checkout, so every test file exists twice
   * and `npm test` reports roughly double: 13,800 tests where there are 6,900,
   * and SKIPPED counts from a tree nobody is working in.
   *
   * ⚠ **The count is the least of it — the suite stops being honest.** A red
   * test in a stale worktree fails a run about code that is not being changed,
   * and a green one hides a failure in the tree that is. This repository's
   * standing rule is that `npm test` reports ZERO skipped; a worktree breaks
   * that rule without anybody editing a test.
   *
   * ⚠ **This has happened twice.** A locked worktree named `thickness-in-plan`
   * did it on 2026-08-31 and was diagnosed as a mystery at the time; an agent's
   * worktree did it again on 2026-09-03, which is when this exclusion was
   * written. `.claude/` is gitignored, so nothing else would ever have caught it.
   */
  test: {
    /*
     * ⚠⚠ `.tmp*` joined this list on 2026-09-18, for the SAME reason `.claude/`
     * did and before it cost anything. Seven concurrent agents wrote scratch
     * directories at the repo root that day — `.tmp-hs/`, `.tmpvitest/` — and one
     * of them was a TMPDIR for a vitest run. A scratch directory holding test
     * files is globbed into the suite exactly as a worktree was, and it is
     * gitignored, so nothing else would ever catch it.
     *
     * ⚠ They were all cleaned up by the sessions that made them. This is the
     * guard written while the hazard is understood rather than after it fires.
     */
    exclude: ["**/node_modules/**", "**/dist/**", "**/.claude/**", "**/.tmp*/**"],

    /**
     * ⛔⛔ **THE SUITE HAD NO TIMEOUT AT ALL, AND RAN ON VITEST'S 5s DEFAULT.**
     *
     * 5000 ms is a UNIT-TEST default. This suite parses the real drawings, walks
     * the whole source tree in a dozen census and scanner tests, and round-trips a
     * 6,247-entity file. **Measured across one full verbose run: 121 tests over 1s,
     * 64 over 2s, 38 over 3s, and 16 already over the 5s default**, the slowest at
     * 14,836 ms. Several of those 16 — `amdrRoundTrip`, `dwgSplineTwin` — declare no
     * timeout of their own and were passing on luck.
     *
     * ⚠⚠ **The symptom was a gate that went red at commits that could not have
     * caused it.** A one-file markdown change failed four tests across `docsAgree`,
     * `canonicalWordTables`, `amdrRoundTrip` and `noSpecRefsInUi` — **zero assertion
     * failures, four timeouts, and all four passing in isolation at the same SHA.**
     * A day earlier, adding ONE test file turned a different five red the same way.
     * Which tests trip is scheduling luck, so the failure never names its own cause
     * and reads as a real defect in whatever was just edited.
     *
     * ⚠ 60s is a HANG DETECTOR, which is what a global timeout is for — roughly 4×
     * the slowest test observed, and far above anything contention plausibly adds.
     * It is deliberately NOT tuned close to the slowest test: a ceiling set near the
     * real worst case is the thing that just failed, and `a-margin-is-a-claim`
     * territory. A test that genuinely hangs still fails, one minute later, in a
     * run that already takes ten.
     *
     * ⚠ Per-test values are KEPT rather than swept up. The `120_000` sites are above
     * this and still load-bearing; the `60_000` ones now merely agree with it, and
     * each carries the measurement that put it there, which is worth more than the
     * tidiness of deleting it.
     *
     * ⛔ **If this is ever lowered, re-measure first.** The numbers above are a
     * claim about a suite that grows, and they were true on 2026-09-17.
     */
    testTimeout: 60_000,

    /**
     * ⚠⚠ **Node's SQLite as the `.amdr` engine, and a recorder for downloads**
     * (WEB_SCOPE W2) — the browser branch runs in every vitest file, so this is
     * what makes a save or an open in the suite go through the real format.
     * See the file for why a test should read what was DELIVERED.
     */
    setupFiles: ["./src/testing/vitestSetup.ts"],
  },

  /**
   * ⚠⚠ **WITHOUT THIS, `npm run dev` EXITS 1 AND THE APP CANNOT BE SERVED.**
   *
   * ```
   * ✘ Could not resolve "ws"
   *     node_modules/rhino3dm/rhino3dm.js:1:56571
   * ```
   *
   * ⚠ **The lazy-loading design is NOT the cause and was checked before being
   * blamed.** `threeDmImport.ts` genuinely names no package; only
   * `threeDmLoader.ts` does, and it is reached solely through
   * `await import("./threeDmLoader")`. That holds and the bundle proves it —
   * the 3DM library appears zero times in the main chunk.
   *
   * ⚠⚠ **But Vite's dependency SCANNER follows dynamic imports too.** It
   * pre-bundles `rhino3dm` at dev startup however lazily the app reaches it,
   * and the 3DM library's Node build does `require("ws")` — which is not installed
   * here and is not meant to be, because that branch is for Node and Draft is
   * a browser.
   *
   * ⚠ **`exclude` is the fix rather than a workaround, and it PRESERVES the
   * laziness**: an excluded dependency is not pre-bundled at all. Nothing about
   * the dynamic import has to be weakened.
   *
   * ⚠⚠ **AND THE REASON THIS SHIPPED UNNOTICED FOR TWO HOURS IS THE PART TO
   * CARRY.** `npm test` was GREEN throughout, because vitest does not run
   * esbuild's dependency optimisation — **a green suite over an unbootable
   * app.** The only dev server running on this machine was started three days
   * before the 3DM library landed, so every session had a warm cache that would never
   * rebuild. **Nothing in this project starts the thing it ships**, and the one
   * process that would have caught this was too old to.
   */
  /**
   * ⚠ `@sqlite.org/sqlite-wasm` (W2) for the same reason and one more: the
   * package finds its `.wasm` with `new URL("sqlite3.wasm", import.meta.url)`,
   * and a pre-bundled copy moves `import.meta.url` into `.vite/deps/`, where no
   * `sqlite3.wasm` is — the package's own README asks for this exclusion. The
   * PRODUCTION build is unaffected: Rollup sees the `new URL` and emits the
   * asset (`sqlite3-<hash>.wasm`), measured in `dist/assets`.
   */
  optimizeDeps: { exclude: ["rhino3dm", "@sqlite.org/sqlite-wasm"] },

  /**
   * ⛔⛔ **AND `optimizeDeps` ALONE WAS HALF A FIX — the PRODUCTION build kept
   * emitting the bare specifier.**
   *
   * The exclusion above governs esbuild's **dev** pre-bundling. Rollup still had
   * to resolve `require("ws")` out of the 3DM library's glue, could not, and left
   * `from"ws"` in `dist/assets/threeDmLoader-*.js` — so **every `.3dm` in the
   * shipped app failed with `TypeError: Module name, 'ws' does not resolve to a
   * valid URL`**, 100% of the time, on an advertised format.
   *
   * ⚠ **Checkable in one command, no AppImage needed:**
   * `npm run build && grep -o 'from"ws"' dist/assets/*.js` — two hits before this
   * alias, none after. `threeDmWsAlias.test.ts` guards the COUPLING
   * instead — the 3DM library still asks, vite still answers — because a test reading
   * `dist/` would have to SKIP without a build, and a skip reads as green.
   *
   * ⚠⚠ The comment above ends *"nothing in this project starts the thing it
   * ships"*. **It was written about the dev server and was equally true of the
   * bundle**, which is why the same defect survived the fix for it.
   */
  resolve: {
    alias: { ws: fileURLToPath(new URL("./src/io/threeDmWsStub.ts", import.meta.url)) },
  },

  build: {
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (/[\\/]node_modules[\\/]three[\\/]/.test(id)) return "vendor-three";
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return "vendor-react";
          if (/[\\/]node_modules[\\/]dockview(-react|-core)?[\\/]/.test(id)) return "vendor-dockview";
          if (/[\\/]node_modules[\\/]pdf-lib[\\/]/.test(id)) return "vendor-pdf-lib";
          if (/[\\/]node_modules[\\/]zod[\\/]/.test(id)) return "vendor-zod";
          if (/[\\/]src[\\/]i18n[\\/]catalog\.ts$/.test(id)) return "i18n-en-catalog";
          return undefined;
        },
      },
    },
  },

  worker: {
    format: "es",
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
