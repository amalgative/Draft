import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see net/versionDrift.test.ts
import { readFileSync, readdirSync } from "node:fs";
import { DEFAULT_ROOT_UNDER_HOME } from "./testing/privateRoot";

/**
 * ⛔⛔ **A SKIP IS EXIT 0.**
 *
 * Twenty-eight test files read the real drawings and skip when the corpus is
 * absent. That is right: the files are not in the repository — too large, and
 * not ours to redistribute — and a machine without them should still be able to
 * run `npm test`. ⚠ But a skipped file is indistinguishable from a passing one
 * in the exit code, so a **release** cut on such a machine runs a fraction of
 * the real-input coverage and reports green. Every cross-door oracle and every
 * reader test against a drawing this project did not author is in that fraction.
 *
 * ⚠ `tools/release.mjs` step 7 refuses while any registered root is missing —
 * the refusal must live outside the suite, because the suite's own answer is
 * "fine" and making it red would only teach people to run it somewhere else.
 *
 * ⚠⚠ **This file is what stops the registry becoming a hand list nobody
 * reconciles** — which is exactly how `src/licensing/` ended up with a
 * fourteenth vendored file on no list, in a gate whose own header prescribes
 * reconciling. The registry is compared against what the tests actually name.
 */
const REGISTRY = "tools/fixtures.json";
const SELF = "fixtureRegistry.test.ts";

/**
 * Every external path a test file declares, with its file — spelt as the registry
 * spells it, `~/…` for anything under a home directory.
 */
const declaredPaths = (): { file: string; path: string }[] => {
  const out: { file: string; path: string }[] = [];
  /**
   * ⚠⚠ **TWO prefixes since 2026-09-19, and the second one is not under `Dev`.**
   *
   * Every corpus before the IFC one was a directory made by hand. The only IFC
   * and IGES files on this machine belong to a **flatpak** — FreeCAD's install
   * tree — so a scan anchored on `Dev` could not see the test that reads them, and
   * the root would have registered as "nobody reads this" while a test read it
   * every run.
   *
   * ⚠⚠ **Any login, and both spellings of home, since the open-source pass.** The
   * scan once matched one user's `/home/<login>/Dev` literally, which tied the guard
   * to one machine and was blind to the `/var/home` spelling (see
   * `io/meshRealFiles.test.ts`). A literal under `/home/<anyone>/` or
   * `/var/home/<anyone>/` is now read as `~/…`, the registry's own spelling — and
   * a test should not write one at all: `homePath()` is the declaration.
   */
  const HOME_LITERAL = /^\/(?:var\/)?home\/[^/]+\/((?:Dev|\.local)\/.*)$/;
  /**
   * ⚠⚠ **And since 2026-10-10, a call is a declaration too.** The corpus paths moved
   * behind `testing/privateRoot.ts` — `corpusPath("x")`, `privatePath("Mesh/")`,
   * `extractPath("dwg-lines-real.json")` — so a scan of `const X = "…"` literals alone
   * found almost nothing and called every root unread. A helper call is resolved here
   * against the root's DEFAULT spelling, the one this registry uses; the variable that
   * moves the root on another machine moves it for the release check's paths as well.
   * Only the literal head of a template is kept: `${JOB}` and the like are names INSIDE
   * a registered root, so the head is the part that says which root.
   */
  const ROOT = `~/${DEFAULT_ROOT_UNDER_HOME}`;
  const HELPERS: Record<string, string> = {
    corpusPath: `${ROOT}/CAD/`,
    privatePath: `${ROOT}/`,
    extractPath: `${ROOT}/draft-fixtures/`,
    homePath: "~/",
  };
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir as never, { withFileTypes: true }) as {
      name: string;
      isDirectory: () => boolean;
    }[]) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) {
        if (e.name !== "node_modules" && !e.name.startsWith(".")) walk(p);
      } else if (/\.test\.tsx?$/.test(e.name) && e.name !== SELF) {
        const src = readFileSync(p, "utf8") as string;
        // ⚠ `const X = "…"` only. A bare literal inside an `expect(...)` is TEST
        // DATA, not a fixture — `packageCommand.test.ts` asserts a resolved xref
        // path that no file on disk ever backs, and a looser scan reads it as a
        // missing fixture and demands it be registered.
        for (const m of src.matchAll(/const\s+\w+\s*=\s*"([^"]*)"/g)) {
          const under = HOME_LITERAL.exec(m[1]!);
          if (under) out.push({ file: p, path: `~/${under[1]}` });
        }
        for (const m of src.matchAll(/\b(corpusPath|privatePath|extractPath|homePath)\(\s*(?:"([^"]*)"|`([^`$]*))?/g)) {
          // ⚠ The same exclusion as above: a call on an `expect(` line is TEST DATA.
          const line = src.slice(src.lastIndexOf("\n", m.index) + 1, src.indexOf("\n", m.index));
          if (line.includes("expect(")) continue;
          out.push({ file: p, path: `${HELPERS[m[1]!]}${m[2] ?? m[3] ?? ""}` });
        }
      }
    }
  };
  walk("src");
  walk("tools");
  return out;
};

describe("⛔ every real-drawing fixture the suite gates on is registered", () => {
  const reg = JSON.parse(readFileSync(REGISTRY, "utf8")) as {
    roots: { path: string; why: string }[];
  };
  const found = declaredPaths();

  it("⚠ the scan found the declarations it is about", () => {
    // Vacuity: an empty scan makes the comparison below pass against nothing,
    // which is the shape this whole file exists to refuse one level up.
    expect(found.length, "no external fixture paths found in any test file").toBeGreaterThan(10);
  });

  it("⛔ each declared path sits under a registered root", () => {
    const unregistered = [...new Set(found.filter((f) => !reg.roots.some((r) => f.path.startsWith(r.path.replace(/\/$/, "")))).map((f) => `${f.path}  (${f.file})`))];
    expect(
      unregistered,
      "these are read by tests and are on no list, so a release can be cut without them",
    ).toEqual([]);
  });

  it("⛔ each registered root is actually read by something", () => {
    // The other direction: a root nobody reads would block releases forever on
    // a machine that has no reason to hold it.
    const unread = reg.roots
      .map((r) => r.path)
      .filter((p) => !found.some((f) => f.path.startsWith(p.replace(/\/$/, ""))));
    expect(unread, "registered, and no test names them").toEqual([]);
  });

  it("⚠ every root says what it is for", () => {
    for (const r of reg.roots) {
      expect(r.why?.length ?? 0, `${r.path} has no reason recorded`).toBeGreaterThan(20);
    }
  });
});
