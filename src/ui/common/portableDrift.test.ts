import { describe, expect, test } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see plotDrift.test.ts
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig; see plotDrift.test.ts
import { execFileSync } from "node:child_process";
import { SIBLING_NAMES, resolveSibling, siblingPathOrCanonical } from "../../testing/siblingRepos";

/**
 * ⚠⚠⚠ **THE PORTABLE CONTROLS NOTHING WAS HOLDING.**
 *
 * `chooserDrift` pins five files and `plotDrift` pins fifteen. Measured on
 * 2026-08-28, **twenty-four** files in `ui/common` are byte-identical between
 * this repo and Redline — so four were identical, portable, and pinned by
 * nothing at all: the ones below.
 *
 * ⚠⚠ **This was found by NEEDING it, not by auditing for it.** `ColorField`'s
 * `None` and `Custom…` moved onto a host contract the same day, which meant
 * editing the component here and copying it there. Nothing would have reported
 * the copy being forgotten — and the exemption note in `jsxTextChildren` had
 * already described the blast radius as *"four Redline call sites"* when it was
 * **fourteen**. A hand-kept invariant that nobody can check is how the two
 * copies of `FileChooser.tsx` came to differ by 630 lines.
 *
 * ⚠ **An UNGATED file is not a free one; it is one nothing will TELL you about.**
 * That sentence was already written in `Select.tsx` and in the handoff, about
 * these exact two files, for a day before anything checked it.
 *
 * ## ⛔ What is deliberately NOT here — measured, not assumed
 *
 * | file | difference | why it is out |
 * |---|---|---|
 * | `FileChooser.tsx` | ~630 lines | Redline's footer layout is its owner's taste; recorded in its own `chooserDrift` |
 * | `Tooltip.tsx` | ~41 lines | Draft has `TooltipLayer.tsx` and `tooltipPlace.ts`; Redline has neither |
 * | `ContextMenu.tsx` | ~12 lines | not diffed; an honest "not checked", the only reason left standing |
 *
 * ⚠ Re-measure rather than trust that table:
 *
 *     for f in src/ui/common/*.tsx src/ui/common/*.ts; do
 *       diff -q "$f" ~/Dev/"Amalgative Redline"/"$f" >/dev/null || echo "$f"; done
 *
 * ⚠ **Test files are NOT shared.** Redline's suite is `node:test`; this one is
 * vitest. Only the sources port — its mirror of this gate is hand-written.
 */

/**
 * ## ⚠⚠⚠ THREE CHANGES ON 2026-09-10, AND ALL THREE WERE FOUND BY THE GATE BEING DARK
 *
 * Measured on the Linux host, where this file's five byte-identity checks were
 * reporting *"NOT COMPARED, no checkout at …/Amalgative Redline/…"* — a block
 * NAME that reads as absence while the sibling sat one directory away.
 *
 * **(i) The workspace is resolved through git, not from `import.meta.url`.**
 * `new URL("../../../../")` is this FILE's great-grandparent, which in the real
 * checkout is `~/Dev` and works. **In a worktree it is wherever the worktree was
 * created — typically under `/tmp` — which holds no sibling repos at all.**
 * Every check below then takes the bare-clone branch and SKIPS, and the
 * bare-clone guard passes too, because a scratch directory genuinely has no
 * `Amalgative*` entries in it. ⚠ `--git-common-dir` answers with the MAIN
 * checkout even from a linked worktree, which is the whole point.
 *
 * **(ii) The sibling is resolved under either spelling.** This hardcoded one
 * name. Redline's own mirror of this gate carries the list already and its
 * header says why: a workspace that renames a folder takes every gate in both
 * repos dark at once, and no sibling guard can catch it, because a sibling
 * guard cannot see its own repo.
 *
 * **(iii) It reads Redline's `origin/main`, not Redline's CHECKOUT.** A drift
 * gate asks *"has the other repo got what we have?"* — a question about what
 * Redline SHIPS. A checkout answers a different one: what somebody has on disk,
 * on whatever branch, at whatever age. ▶ Measured the same day: the Redline
 * checkout on this host was **93 commits behind its own `origin/main`**, and it
 * is the ref that carries the `Select.tsx` popup-placement fix this file exists
 * to notice. Reading the tree would have reported byte-identity against a file
 * nobody ships.
 *
 * ⚠⚠ **Two questions, two answers, never confused:** whether Redline is beside
 * us at all is ABSENT and SKIPS, so a bare clone stays green; whether a Redline
 * that IS there can answer for its own `origin/main` is UNHEALTHY and FAILS.
 * Skip on absent, never on unhealthy.
 */

/** Anything that looks like one of our repos. ⚠ Never this repo's own name. */
const SIBLING_RE = /^Amalgative/i;

/** Does this directory hold sibling repos? */
function holdsSiblings(dir: string): boolean {
  try {
    return existsSync(dir) && (readdirSync(dir) as string[]).some((d) => SIBLING_RE.test(d));
  } catch {
    return false;
  }
}

/**
 * The directory holding the REAL checkout, via git, or `undefined`.
 *
 * ⚠ `--path-format=absolute` matters: without it `--git-common-dir` answers
 * `.git` RELATIVE when run from the checkout root, and the parent of that
 * resolves against the process's cwd rather than the repo.
 * ⚠⚠ Run from THIS FILE's directory, never from a fallback that may sit outside
 * the repository — `git` there exits non-zero and the fix silently does nothing.
 */
function gitParent(): string | undefined {
  try {
    const out = String(
      execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
        cwd: decodeURIComponent(new URL(".", import.meta.url).pathname),
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }),
    ).trim();
    if (!out) return undefined;
    /* `<checkout>/.git` → `<checkout>` → the directory holding it. */
    return out.replace(/\/\.git\/?$/, "").replace(/\/[^/]+\/?$/, "") + "/";
  } catch {
    return undefined;
  }
}

/**
 * ⚠ The git answer is used only if it actually holds siblings; otherwise the
 * `HERE`-relative answer stands. So this can only ever find MORE, never less.
 */
const hereWorkspace = decodeURIComponent(new URL("../../../../", import.meta.url).pathname);
const viaGit = gitParent();
const workspace = viaGit && viaGit !== hereWorkspace && holdsSiblings(viaGit) ? viaGit : hereWorkspace;

/**
 * This repo's own directory name — `Amalgative Draft` at a desk, `amalgative_draft`
 * on a runner. Needed because it must not count as a sibling of itself; see the
 * scan below.
 */
const repoDir = decodeURIComponent(
  new URL("../../../", import.meta.url).pathname.replace(/\/$/, "").split("/").pop() ?? "",
);

/**
 * Redline's root, trying each spelling in turn — or `null` if none is there.
 * ⚠ The FIRST entry stays the canonical spelling: it is what a failure names.
 */
/**
 * ⚠ **This list and loop USED TO LIVE HERE, and were the only correct copy.** They moved
 * to `testing/siblingRepos.ts` on 2026-09-19 when three other gates were found dark for
 * want of them — four copies of one rule was the alternative. `CLAUDE.md`: *when a rule is
 * duplicated, count the copies before fixing one.*
 */
const REDLINE_REPO: string | null = resolveSibling(workspace, "redline");

/** Named for the failure messages, which must say WHERE they looked. */
const REDLINE = `${siblingPathOrCanonical(workspace, "redline")}/src/ui/common/`;

function read(path: string): string | null {
  try {
    return readFileSync(path, "utf8") as string;
  } catch {
    return null;
  }
}

/**
 * Redline's copy **as it SHIPS** — `git show origin/main:…`, never the tree.
 * `null` = the repo is there and could not answer, which is UNHEALTHY.
 *
 * ⚠ It reads the remote-tracking ref rather than fetching. A clone that has not
 * fetched in months answers with a stale ref — better than a stale tree, since a
 * ref is a shared named thing rather than someone's scratch state, but not proof
 * of freshness, and that limit is stated rather than papered over.
 */
function redlineAtOriginMain(leaf: string): string | null {
  if (!REDLINE_REPO) return null;
  try {
    return String(
      execFileSync("git", ["-C", REDLINE_REPO, "show", `origin/main:src/ui/common/${leaf}`], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        maxBuffer: 32 * 1024 * 1024,
      }),
    );
  } catch {
    return null;
  }
}

/**
 * The portable controls that must stay byte-identical in both repos.
 *
 * ⚠ All four are HOST-AGNOSTIC by construction — every word they render arrives
 * as a prop, so there is no reason for the two copies to differ and any
 * difference is a fix one side has and the other does not.
 */
const SHARED = [
  // Took a required `ColorFieldText` on 2026-08-28; 14 call sites in Redline.
  "ColorField.tsx",
  // Its `placeholder` default became `—` the same day — the last English string
  // in `ui/common`, and 116 call sites is why it is a default and not a prop.
  "Select.tsx",
  // No strings at all; pinned because identical and portable is the whole test.
  "SizeSelect.tsx",
  "Toggle.tsx",
] as const;

/** ⚠⚠ ABSENT is "no Redline beside us" — the ONLY thing that may skip. */
const ABSENT = REDLINE_REPO === null;
const theirs = redlineAtOriginMain("Select.tsx");
const describeIf = ABSENT ? describe.skip : describe;
const BLOCK = ABSENT
  ? `Redline's copy of the portable controls — NOT COMPARED, no checkout at ${REDLINE}`
  : "Redline's copy of the portable controls (at its origin/main)";

/**
 * ⚠⚠ **A SKIP MUST MEAN "BARE CLONE", NEVER "THE SIBLING GOT RENAMED".**
 *
 * Redline resolves this repo by hardcoded directory name and says the same
 * thing pointing the other way; its folder really was renamed on 2026-08-26 and
 * three gates went quiet. The tell: a bare clone has NO Amalgative siblings at
 * all, a renamed one has siblings under a name we do not look for.
 */
test("⚠⚠ the skip means a bare clone — NOT a sibling that was renamed", () => {
  if (!ABSENT) return; // Redline is where we expect; nothing to prove.
  // ⚠⚠ **Excluding THIS repo, which is not a sibling of itself.** A runner checks
  // the repo out as `amalgative_draft`, which matches — so a bare clone read as a
  // renamed sibling and this gate failed on every CI run rather than skipping.
  // The sibling repo's copy of this file has the same shape and the same hole.
  const siblings = (existsSync(workspace) ? (readdirSync(workspace) as string[]) : []).filter(
    (d) => /^Amalgative/i.test(d) && d !== repoDir,
  );
  expect(
    siblings,
    `Redline is at none of [${SIBLING_NAMES.redline.map((n) => `"${n}"`).join(", ")}] (looked in ${workspace}) ` +
      "but these Amalgative siblings exist — this file's byte-identity gates are SKIPPING, not " +
      "passing. Add the new spelling to SIBLING_NAMES.redline in testing/siblingRepos.ts.",
  ).toEqual([]);
});

describeIf(BLOCK, () => {
  /**
   * ⚠ The control the whole gate rests on: a comparison that reads two empty
   * strings passes vacuously. Prove the path resolves to a real component.
   */
  /**
   * ⚠⚠ **A REPO THAT CANNOT ANSWER FOR ITS OWN `origin/main` IS A GATE THAT
   * CANNOT RUN, AND THAT IS A FAILURE RATHER THAN A SKIP.** Never fetched, a
   * different default branch, a shallow clone — each leaves every comparison
   * below reading `null`, and skipping on it would be a skip condition that
   * overlaps the failure condition.
   */
  test("⚠⚠ Redline is present AND can answer for its origin/main", () => {
    expect(
      theirs,
      `${REDLINE_REPO} is there but \`git show origin/main:src/ui/common/Select.tsx\` gave nothing — ` +
        "fetch it, or check its default branch. Every check below is comparing against nothing.",
    ).not.toBeNull();
  });

  /**
   * ⚠ The control the whole gate rests on: a comparison that reads two empty
   * strings passes vacuously. Prove the ref resolves to a real component.
   */
  test("⚠ when Redline IS present, the gate is actually reading it", () => {
    expect(
      (theirs ?? "").length,
      `Redline's Select.tsx read as ${(theirs ?? "").length} chars — the ref resolves but the content is not a component`,
    ).toBeGreaterThan(1000);
  });

  test.each(SHARED)("⚠ %s is byte-identical to Redline's origin/main", (leaf) => {
    const ours = read(decodeURIComponent(new URL(`./${leaf}`, import.meta.url).pathname));
    const other = redlineAtOriginMain(leaf);
    expect(ours, `our own copy of ${leaf} is missing`).not.toBeNull();
    expect(other, `Redline's origin/main has no src/ui/common/${leaf}`).not.toBeNull();
    // ⚠ A skip is not a pass — the block NAME says which happened.
    expect(
      ours,
      `${leaf} differs from Redline's origin/main.\n\n` +
        "⛔⛔ THIS IS EXPECTED, BRIEFLY, DURING A DELIBERATE CHANGE. Redline's " +
        "landing rule was adopted on 2026-09-11 and it is the procedure now, not a " +
        "proposal:\n\n" +
        "    Two commits naming each other. The SECOND repo's gate is EXPECTED " +
        "red between them.\n\n" +
        "So a red here means one of two things and they are not the same:\n" +
        "  · a landing is in flight — find the commit in the OTHER repo that " +
        "names this one, and land the matching half. The window is meant to be " +
        "short and is meant to be red.\n" +
        "  · nobody is landing anything — then a change was made to a PORTABLE " +
        "control in one repo and forgotten in the other, which is how the two " +
        "copies of FileChooser.tsx came to differ by 630 lines.\n\n" +
        "⚠ Do NOT 'fix' this by copying bytes across without the paired commit: " +
        "the rule exists so that the two halves can be found from either side " +
        "afterwards. And do not delete the gate — an UNGATED file is not a free " +
        "one, it is one nothing will tell you about.",
    ).toBe(other);
  });
});
