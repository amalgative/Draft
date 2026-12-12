import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync, existsSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig; the same directive as licensingVendorDrift.test.ts
import { spawnSync } from "node:child_process";

/**
 * ⚠⚠⚠ **TWO FILES SAY THIS LIST MUST MATCH, AND NOTHING CHECKED IT.**
 *
 * `tools/bundle-audit.mjs`:
 * > *"THIS LIST MUST MATCH `site/check.mjs`'s `MARKS` IN `amalgative-support`.
 * > … A mark added here that the site does not carry (or vice versa) re-opens
 * > the gap silently, because both guards go on passing."*
 *
 * `amalgative-support/site/check.mjs` carries the mirror sentence. **Neither
 * enforced it**, and the history says exactly what that costs: until 2026-08-19
 * the two lists had diverged in BOTH directions, and **`Rhino 3DM` was shipping
 * in Draft's bundle, twice, with a clean audit** — not allowed by anybody, just
 * unwatched.
 *
 * ⚠ Both tools already audit their own EXEMPTIONS thoroughly — Draft's has five
 * separate rules for them. Neither audited the list of marks itself. That is
 * the same hole one level up, which is `bundle-audit.mjs`'s own phrase for it.
 *
 * ## ⚠⚠ Why this REFUSES rather than skips when the sibling is missing
 *
 * A gate that resolves an external checkout by path has one failure mode that
 * matters: **the skip.** `versionDrift.test.ts` pointed at a directory name
 * that had been renamed, reported *"no checkout"*, skipped four tests, and read
 * as green for weeks while the sibling sat there unread.
 *
 * So the absence is proved, not assumed: if `amalgative-support` is not where it
 * should be, this looks for anything *like* it in the workspace and FAILS with
 * what it found. A cross-repo agreement nobody is checking is the thing being
 * guarded against; silently stopping checking is the same outcome.
 */

const AUDIT = new URL("bundle-audit.mjs", new URL("./", import.meta.url));

const path = (u: URL): string => decodeURIComponent(u.pathname);

/**
 * ⚠⚠⚠ **THE SIBLING IS FOUND BY WALKING UP, BECAUSE A FIXED `../../` IS WRONG
 * IN EVERY WORKTREE — AND ALL FOUR OF THESE TESTS WENT GREEN WITHOUT COMPARING
 * ANYTHING.**
 *
 * `WORKSPACE` used to be `new URL("../../", import.meta.url)` — two levels up
 * from `tools/`, which is `~/Dev/` from a normal checkout and
 * `…/.claude/worktrees/` from an agent's. The sibling is not there, the
 * absence-proof below found nothing matching `/support/i` there either, and so
 * the guard reported four passing tests while reading one list and comparing it
 * to none.
 *
 * ⚠ Measured 2026-09-19 from `.claude/worktrees/agent-…`: `existsSync` false,
 * `near` empty, **4 passed**. That is the precise failure this file's own header
 * is about — *"the skip that follows reads exactly like a pass"* — reproduced
 * inside the prevention, and it matters because agents do their work in
 * worktrees, which is where a mark gets added.
 *
 * So the workspace is not assumed. Every ancestor is tried, nearest first, and
 * the absence is proved against ALL of them rather than against one guess.
 */
function ancestors(): URL[] {
  const out: URL[] = [];
  let u = new URL("../", new URL("./", import.meta.url));
  for (let i = 0; i < 12; i++) {
    out.push(u);
    const up = new URL("../", u);
    if (up.pathname === u.pathname) break;
    u = up;
  }
  return out;
}

/**
 * ⛔⛔ **THE SITE'S LIST IS READ FROM `origin/main`, NOT FROM THE CHECKOUT.**
 *
 * This used to read `amalgative-support/site/check.mjs` out of the WORKING TREE,
 * and on this host that tree is another session's feature branch. So the answer
 * depended on which branch a PEER had checked out: a branch carrying a widened
 * `MARKS` would fail Draft for being in step with the hub's `main`, and a stale
 * branch could pass Draft over a real divergence. Neither verdict is about Draft.
 * `licensingVendorDrift.test.ts` hit the same thing on 2026-09-14 and moved to a
 * committed ref for the same reason.
 *
 * `origin/main` is what the site publishes from, so it is the list Draft must
 * agree with. ⚠ It is the LOCAL ref: this test does not fetch (a network call in
 * the suite is slow and fails offline), so a ref that has fallen behind the hub
 * answers for the last fetch. `git -C ~/Dev/amalgative-support fetch origin main`
 * refreshes it.
 *
 * ⚠ The REPOSITORY is found by walking up, as before; its `.git` is the marker,
 * because the file itself is no longer read from the tree, so a branch that has
 * moved or deleted `site/check.mjs` must not make the sibling look absent.
 */
const SUPPORT_REPO = "amalgative-support/";
const SUPPORT_FILE = "site/check.mjs";
const SUPPORT_REF = "origin/main";
const SUPPORT: URL | undefined = ancestors()
  .map((w) => new URL(SUPPORT_REPO, w))
  .find((u) => existsSync(path(new URL(".git", u))));

/** `site/check.mjs` as `origin/main` holds it, or `null` when git cannot produce it. */
function supportAtRef(): string | null {
  const r = spawnSync("git", ["-C", path(SUPPORT!), "show", `${SUPPORT_REF}:${SUPPORT_FILE}`], {
    encoding: "utf8",
  }) as { status: number | null; stdout: string };
  return r.status === 0 ? r.stdout : null;
}

/**
 * Draft's list, read out of the tool rather than restated.
 *
 * ⚠ Anchored on the closing `\n  ],` so it takes the whole array and not the
 * first line of it. A partial read would compare a prefix and agree with
 * anything, which is the failure this whole file is about.
 */
function draftMarks(): string[] {
  const src = readFileSync(path(AUDIT), "utf8") as string;
  const block = /trademarks:\s*\[([\s\S]*?)\n  \],/.exec(src);
  expect(block, "`trademarks:` is no longer an array literal in bundle-audit.mjs — this reader is broken").not.toBeNull();
  return [...block![1].matchAll(/"([^"]+)"/g)].map((m) => m[1].toLowerCase()).sort();
}

/** The site's list, read out of its `\b(a|b|c)\b` alternation. */
function supportMarks(): string[] {
  const src = supportAtRef();
  expect(src, `\`git show ${SUPPORT_REF}:${SUPPORT_FILE}\` read nothing in ${path(SUPPORT!)}`).not.toBeNull();
  const alt = /const MARKS = \/\\b\(([^)]*)\)\\b\/gi;/.exec(src!);
  expect(alt, "MARKS is no longer a `\\b(a|b|c)\\b` alternation — this reader is broken").not.toBeNull();
  return alt![1]
    .split("|")
    .map((t) => t.trim().toLowerCase())
    .sort();
}

describe("⛔ the watched-trademark lists agree across the repositories", () => {
  /**
   * ⚠⚠ **PROVES THE ABSENCE before allowing one.** A missing sibling is only
   * acceptable as "not checked out here", never as "renamed and now unread".
   */
  it("⛔ amalgative-support is present, or its absence is real", () => {
    /**
     * ⛔ **A repository that EXISTS but whose ref cannot be read FAILS.** Reading a
     * ref made a second way to read nothing — the checkout is right there and
     * `origin/main` lacks the file, or the ref is missing — and the comparisons
     * below would otherwise fail on a null read with no word about why.
     */
    if (SUPPORT) {
      expect(
        supportAtRef(),
        `${path(SUPPORT)} is a git checkout, but \`git show ${SUPPORT_REF}:${SUPPORT_FILE}\` read ` +
          "nothing. The site's list is NOT being compared. Fetch the repo, or fix SUPPORT_REF / SUPPORT_FILE.",
      ).not.toBeNull();
      return;
    }
    const near: string[] = [];
    for (const w of ancestors()) {
      // @ts-expect-error node:fs is untyped in this tsconfig
      for (const d of require("node:fs").readdirSync(path(w)) as string[]) {
        if (/support/i.test(d)) near.push(`${path(w)}${d}`);
      }
    }
    expect(
      near,
      `A git checkout ${SUPPORT_REPO} is under NONE of the ancestors of tools/, but they hold ` +
        `${near.join(", ")}. A RENAMED sibling reads exactly like an absent one, and the skip ` +
        "that follows reads exactly like a pass. Point this at the real path.",
    ).toEqual([]);
  });

  it("⚠ both readers actually read something — neither is comparing nothing to nothing", () => {
    if (!SUPPORT) return;
    expect(draftMarks().length, "Draft's list read as empty").toBeGreaterThan(5);
    expect(supportMarks().length, "the site's list read as empty").toBeGreaterThan(5);
  });

  it("⛔ the two lists are the SAME SET", () => {
    if (!SUPPORT) return;
    const draft = draftMarks();
    const site = supportMarks();
    const onlyDraft = draft.filter((m) => !site.includes(m));
    const onlySite = site.filter((m) => !draft.includes(m));
    expect(
      { onlyDraft, onlySite },
      "The watched-mark lists have diverged. Both files say they must match and neither " +
        "could tell. ⚠ A mark on one side only is UNWATCHED on the other, and both guards " +
        "go on reporting clean — which is how `Rhino 3DM` shipped in Draft's bundle twice " +
        "with a clean audit. Add the missing terms to whichever side lacks them.",
    ).toEqual({ onlyDraft: [], onlySite: [] });
  });

  /**
   * ⚠ The sets can agree while one side spells a term in a way its own scanner
   * cannot match — `bundle-audit`'s rule 5d and `check.mjs`'s self-test each
   * catch that on their own side. This asserts only that neither list has
   * silently emptied, which is the failure a set comparison cannot see: two
   * empty lists are equal.
   */
  it("⚠ an empty list on BOTH sides would compare equal — so neither may be empty", () => {
    if (!SUPPORT) return;
    expect(draftMarks()).not.toEqual([]);
    expect(supportMarks()).not.toEqual([]);
    expect(draftMarks()).toEqual(supportMarks());
  });
});
