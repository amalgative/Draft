// @ts-expect-error no @types/node in this app tsconfig; the same directive and the same
// reason as `net/versionDrift.test.ts`.
import { existsSync, readdirSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig; see above
import { spawnSync } from "node:child_process";

/**
 * **A vendor hub read at a COMMITTED REF, found from wherever this checkout is.**
 *
 * The vendor-drift gates (`licensingVendorDrift`, `updaterVendorDrift`) compare Draft's
 * vendored copies with the hub they came from. Two lessons are shared by both, so they live
 * here once rather than as two copies of one rule.
 *
 * ## ⛔⛔ Read the hub at `origin/main`, never its working tree
 *
 * The hub's checkout is shared with other sessions, and its working tree is whatever branch
 * a PEER last checked out. A gate reading that tree answers about the peer, not about Draft:
 *
 * - 2026-09-14, licensing: Draft synced to the hub's `origin/main` and the gate FAILED,
 *   because the checkout sat on a feature branch one commit behind.
 * - 2026-10-18, updater: the opposite and worse direction. Draft's updater was four files
 *   behind hub `main` (c1980ed) while the gate said "in sync", because the checkout sat on
 *   another session's branch that happened to match the stale copy. `updater/tools/sync.mjs
 *   --check` said the same, for the same reason: it reads its own working tree.
 *
 * `origin/main` is what "upstream" means. ⚠ It is the LOCAL ref: nothing in the SUITE
 * fetches (a network call in a test is slow and fails offline), so it answers for the last
 * fetch.
 *
 * ⛔ **The GATE fetches, and refuses when it cannot (2026-10-18).** Without that the last
 * fetch could be days old and every comparison here passed against it. `tools/gate.mjs` runs
 * `tools/siblingFetch.mjs` on the HOST before the suite — inside a build container git has
 * no credential helper and every fetch fails — and records each sibling's `origin/main` SHA
 * in `gate-verdict.json`. A bare `npx vitest run` still answers for whatever was last
 * fetched; only a gated run says which commit it compared against.
 *
 * ⚠ Every Redline and server drift gate reads the ref too since that day, not only the hub
 * gates: a working tree is the sibling's CHECKOUT, and fetching does not move it.
 *
 * ## ⚠⚠ Find the hub by walking up, because a fixed `../../` is wrong in every worktree
 *
 * From `src/`, `../../` is the workspace in a normal checkout and `.claude/worktrees/` in a
 * git worktree, where the hub is not. Both gates went green there comparing nothing: the
 * licensing gate until 2026-10-07, the updater gate until 2026-10-18 (all ten of its tests
 * skipped). So every ancestor is tried, nearest first, and a directory counts as the hub only
 * if it holds `.git` — the file content is read from the ref, so a branch that moved or
 * deleted a file must not make the checkout itself look absent.
 */

/** The ref the gates compare against. */
export const HUB_REF = "origin/main";

/** Every ancestor directory of `from` (a directory URL), nearest first, as decoded paths ending in `/`. */
export function ancestorDirs(from: URL): string[] {
  const out: string[] = [];
  let u = new URL("../", from);
  for (let i = 0; i < 16; i++) {
    out.push(decodeURIComponent(u.pathname));
    const up = new URL("../", u);
    if (up.pathname === u.pathname) break;
    u = up;
  }
  return out;
}

/** The nearest `<ancestor>/<repo>` that is a git checkout, or `null` when no ancestor holds one. */
export function findCheckout(from: URL, repo: string): string | null {
  if (!repo) return null;
  for (const dir of ancestorDirs(from)) {
    if (existsSync(`${dir}${repo}/.git`)) return `${dir}${repo}`;
  }
  return null;
}

/**
 * Directories beside ANY ancestor whose name matches `pattern` — the evidence that an absent
 * hub is really absent rather than renamed or mis-resolved. A gate that skips must prove the
 * absence against every place it looked, not against one guess.
 */
export function lookalikesNear(from: URL, pattern: RegExp): string[] {
  const out: string[] = [];
  for (const dir of ancestorDirs(from)) {
    try {
      for (const e of readdirSync(dir, { withFileTypes: true }) as {
        name: string;
        isDirectory(): boolean;
      }[]) {
        if (e.isDirectory() && pattern.test(e.name)) out.push(`${dir}${e.name}`);
      }
    } catch {
      /* unreadable is the same as absent for this question */
    }
  }
  return out;
}

/** True when `ref` names a commit in the checkout at `root`. */
export function refResolves(root: string, ref: string): boolean {
  const r = spawnSync("git", ["-C", root, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`], {
    encoding: "utf8",
  }) as { status: number | null };
  return r.status === 0;
}

/**
 * Why a sibling that IS checked out cannot answer for `ref`, or `null` — `null` too when
 * there is no checkout at `root` at all, because absence is the skip each gate already
 * reports in its block name.
 *
 * ⚠⚠ The defect this exists for: a gate that reads a sibling AT A REF skips when the read
 * comes back `null`, and a checkout whose ref does not resolve also reads `null`. Without
 * this a present-but-unhealthy sibling would read exactly like an absent one, and an absent
 * one reads as green. `portableDrift.test.ts` makes the same point in its own words.
 */
export function refProblem(root: string, ref: string): string | null {
  if (!existsSync(`${root}/.git`)) return null;
  if (refResolves(root, ref)) return null;
  return (
    `${root} is checked out but \`${ref}\` does not resolve there, so every comparison against it ` +
    `would read nothing and skip. Run \`git -C "${root}" fetch origin\` (on the HOST — a build ` +
    `container has no credential helper), or fix the remote.`
  );
}

/** `file` (repository-relative) as `ref` holds it, or `null` when git cannot produce it. */
export function showAtRef(root: string, ref: string, file: string): string | null {
  const r = spawnSync("git", ["-C", root, "show", `${ref}:${file}`], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  }) as { status: number | null; stdout: string };
  return r.status === 0 ? r.stdout : null;
}

/**
 * Every file under `dir` (repository-relative, ending in `/`) as `ref` holds it, relative to
 * `dir` and sorted — or `null` when git cannot list it. ⚠ Not `readdirSync`: the directory on
 * disk is the peer's branch, which is the defect this module exists to avoid.
 */
export function listAtRef(root: string, ref: string, dir: string): string[] | null {
  const r = spawnSync("git", ["-C", root, "ls-tree", "-r", "--name-only", ref, "--", dir], {
    encoding: "utf8",
  }) as { status: number | null; stdout: string };
  if (r.status !== 0) return null;
  return (r.stdout as string)
    .split("\n")
    .filter((l) => l.startsWith(dir))
    .map((l) => l.slice(dir.length))
    .sort();
}

/**
 * The directory holding this repository's MAIN checkout, from git itself (`--git-common-dir`),
 * or `null` outside a git checkout. ⚠ Deliberately a second instrument, independent of the
 * ancestor walk: a gate that skips in a worktree checks that the hub is absent beside the main
 * checkout too, and asking the walk to confirm itself would prove nothing.
 */
export function mainCheckoutParent(from: URL): string | null {
  const r = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
    cwd: decodeURIComponent(from.pathname),
    encoding: "utf8",
  }) as { status: number | null; stdout: string };
  if (r.status !== 0) return null;
  const main = (r.stdout as string).trim().replace(/\/\.git\/?$/, "");
  return main.slice(0, main.lastIndexOf("/") + 1);
}
