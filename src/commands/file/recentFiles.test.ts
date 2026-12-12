import { beforeEach, describe, expect, it } from "vitest";
import { runUnless } from "../../testing/privateFixtures";
// @ts-expect-error no @types/node in this app tsconfig; see dwgLayerInk.test.ts
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { loadRecent, recentAfterOpening } from "./recentFiles";

/**
 * ⛔⛔ **THIS MODULE HAD NO TEST AT ALL — not a stale one, none.**
 *
 * It reads a JSON array written by an earlier build and decides what the Open
 * dialog shows. Found by asking which readers in this product have never read a
 * file it did not author; the answer for this one was *nothing has ever read
 * anything through it*.
 */
const store = new Map<string, string>();
const KEY = "amalgative-draft-recent";
(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
};

/**
 * ⚠ **Measured, not asserted from the docblock.** *"Never throws — a bad list
 * costs a convenience"* was a claim an hour ago; these are the five shapes a
 * real file can be in when it goes wrong.
 */
describe("⚠ a list that will not parse costs a convenience, never a throw", () => {
  beforeEach(() => store.clear());

  it.each([
    ["an empty array", "[]", []],
    ["a TRUNCATED file", '["/a.amdr","/b.am', []],
    ["not an array at all", '{"paths":["/a.amdr"]}', []],
    ["entries that are not strings", '["/a.amdr", 42, null, {"p":1}, "/b.amdr"]', ["/a.amdr", "/b.amdr"]],
  ])("%s", async (_label, raw, want) => {
    store.set(KEY, raw);
    await expect(loadRecent()).resolves.toEqual(want);
  });

  it("absent is an empty list, not a failure", async () => {
    await expect(loadRecent()).resolves.toEqual([]);
  });
});

/**
 * ⛔⛔ **THE SAME DRAWING HELD TWO OF TEN SLOTS ON A REAL MACHINE.**
 *
 * `/home` is a symlink to `var/home` on Fedora atomic, so
 * `/home/me/…/ruler-check.amdr` and `/var/home/me/…/ruler-check.amdr` are
 * one inode. The dedupe compared strings, so the list carried both — breaking
 * its own promise that opening one drawing five times must not fill the list,
 * for every Silverblue install, every bind mount and every symlinked home.
 */
describe("⛔ the recent list deduplicates on the FILE, not the string", () => {
  const A = "/home/me/x.amdr";
  const B = "/var/home/me/x.amdr";
  const RESOLVED = "/var/home/me/x.amdr";

  it("⛔⛔ collapses two spellings of one file, newest spelling first", () => {
    expect(recentAfterOpening(A, RESOLVED, [B, "/other.amdr"], [RESOLVED, "/other.amdr"])).toEqual([
      A,
      "/other.amdr",
    ]);
  });

  /**
   * ⛔⛔ **THE DIRECTION THAT IS NOT THE FIX.** A dedupe that collapsed
   * everything would pass the case above. Two files that genuinely differ must
   * stay two entries — and they resolve to different canonicals, which is
   * exactly what `sameFile` is asked.
   */
  it("⛔⛔ keeps two genuinely different files as two entries", () => {
    const kept = recentAfterOpening(
      "/var/home/me/alpha.amdr",
      "/var/home/me/alpha.amdr",
      ["/var/home/me/bravo.amdr"],
      ["/var/home/me/bravo.amdr"],
    );
    expect(kept).toHaveLength(2);
  });

  /**
   * ⚠⚠ **`null` is "I could not tell", NEVER "different".** A broken symlink, a
   * permission error, a deleted file — or simply no Tauri, which is `vitest` and
   * the dev browser. The lexical answer has to keep working there, because it is
   * the behaviour that shipped.
   */
  it("⚠⚠ falls back to the lexical answer when nothing resolves", () => {
    expect(recentAfterOpening(A, null, [A, "/other.amdr"], [null, null]), "identical strings still dedupe").toEqual([
      A,
      "/other.amdr",
    ]);
    expect(
      recentAfterOpening(A, null, [B], [null]),
      "and two spellings stay two — which is the OLD behaviour, not a regression",
    ).toEqual([A, B]);
  });

  it("⚠ one side resolving is not enough — both must, or it stays lexical", () => {
    expect(recentAfterOpening(A, RESOLVED, [B], [null])).toEqual([A, B]);
  });

  /**
   * ⚠ `canonicalize` resolves links and does NOT fold case, so two names
   * differing only in case are two files on Linux. A dedupe that lower-cased
   * would silently drop one of them.
   */
  it("⚠ does not fold case", () => {
    expect(
      recentAfterOpening("/var/home/me/Plan.amdr", "/var/home/me/Plan.amdr", ["/var/home/me/plan.amdr"], ["/var/home/me/plan.amdr"]),
    ).toHaveLength(2);
  });

  it("⚠ keeps the list to ten, newest first", () => {
    const old = Array.from({ length: 10 }, (_, i) => `/var/home/me/f${i}.amdr`);
    const next = recentAfterOpening("/var/home/me/new.amdr", null, old, old.map(() => null));
    expect(next).toHaveLength(10);
    expect(next[0]).toBe("/var/home/me/new.amdr");
    expect(next).not.toContain("/var/home/me/f9.amdr");
  });
});

/**
 * ⛔ **THE REAL FILE, WHICH ALREADY CONTAINS THE DEFECT.**
 *
 * Not a constructed pair — the `recent.json` a real build wrote on this machine
 * holds both spellings of `ruler-check.amdr`. ⚠ `realpathSync` stands in for
 * Rust's `canonicalize`; both resolve symlinks and neither folds case, and the
 * comparison this drives is the same pure function the app uses.
 */
const REAL = "/home/me/.config/com.amalgative.draft/recent.json";

const resolvePath = (p: string): string | null => {
  try {
    return realpathSync(p) as string;
  } catch {
    return null;
  }
};

/** The entries in the real list whose files still exist. */
function liveEntries(): string[] {
  if (!existsSync(REAL)) return [];
  const entries = (JSON.parse(readFileSync(REAL, "utf8") as string) as unknown[]).filter(
    (p): p is string => typeof p === "string",
  );
  return entries.filter((p) => resolvePath(p) !== null);
};

/**
 * ⛔⛔ **THIS TEST USED TO ASSERT THAT THE DEFECT WAS STILL PRESENT, and it went
 * red on 2026-09-11 exactly as designed — by the product working.**
 *
 * It ended with `expect(seen.length).toBeLessThan(live.length)`: *the real list
 * held one more entry than it had files.* **That is an assertion that the bug's
 * evidence survives in the user's data**, and `recent.json` is a file the
 * product REWRITES. A build was run, the list was rebuilt, the scratch paths
 * from dead sessions stopped resolving, and the case lost its subject.
 *
 * ⚠⚠ **A test whose own fix destroys it is self-defeating by construction**, and
 * this one had the additional property that it could be broken by *anyone
 * opening a file* — a shared, mutable, user-owned fixture.
 *
 * ⛔ What survives is the half worth having: **the pure function meets real data
 * that the product actually wrote**, with its encodings and its stale paths. So
 * the conditional assertion is now *"if this list contains a duplicate, it
 * collapses"* — true forever, and strong exactly when it matters. The
 * deterministic cases above own the "does it collapse" question outright.
 *
 * ⚠ And the run is gated on the data being able to answer, in the `skipIf`
 * rather than in an assertion, so a list too short to measure SKIPS visibly
 * instead of failing for everyone.
 */
runUnless(liveEntries().length < 2 && "fewer than two entries of the recent-files list a real build wrote on this machine (~/.config/com.amalgative.draft/recent.json) still resolve").describe("⛔ against the recent.json a real build wrote", () => {
  it("survives real data, and collapses any duplicate it finds", () => {
    const live = liveEntries();
    const resolve = resolvePath;
    const seen: string[] = [];
    for (const p of live) {
      const kept = recentAfterOpening(p, resolve(p), seen, seen.map(resolve));
      seen.splice(0, seen.length, ...kept);
    }

    const inodes = new Set(seen.map((p) => resolve(p)));
    expect(seen.length, "one entry per FILE once the list is rebuilt").toBe(inodes.size);
    expect(seen.length, "rebuilding must never ADD an entry").toBeLessThanOrEqual(live.length);

    // ⛔ Conditional on the data, not asserted of it: a duplicate is collapsed
    //   when one is there, and its absence is not a failure.
    const duplicated = live.length - new Set(live.map(resolve)).size;
    if (duplicated > 0)
      expect(
        seen.length,
        `the real list held ${duplicated} path(s) that resolve to a file already in it`,
      ).toBe(live.length - duplicated);
  });
  },
);
