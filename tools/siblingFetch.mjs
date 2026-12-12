#!/usr/bin/env node
/**
 * **Fetch every sibling repository the suite compares against, and REFUSE when one
 * cannot be fetched.** Run by `tools/gate.mjs` before the suite and by
 * `tools/release.mjs` before its checks; runnable alone as `node tools/siblingFetch.mjs`.
 *
 * ## ⛔⛔ The defect (found by the Redline and Sequence sessions, 2026-10-18)
 *
 * Every cross-repo drift gate here reads a sibling at its LOCAL `origin/main`
 * (`src/testing/hubAtRef.ts`). Nothing fetched it — `grep fetch tools/gate.mjs
 * tools/release.mjs` found nothing — so the ref answered for whenever somebody last
 * happened to fetch, possibly days ago, and every comparison passed against it.
 * The two sibling projects found the same hole in their own gates, under warnings
 * that read as benign.
 *
 * ## ⛔ It runs on the HOST, never in the build container
 *
 * Inside `amdr-build` (and every distrobox here) `git fetch` FAILS: there is no
 * credential helper — `gh: No such file or directory`, `cannot exec …ksshaskpass`,
 * `could not read Username`, exit 128. On the host it works. So this refuses outright
 * inside a container rather than trying: a fetch that cannot work there is a gate
 * that cannot be trusted there. The gate already runs on the host and reaches cargo
 * through `podman exec` (`tools/cargoRoute.mjs`); only cargo goes into the box.
 *
 * ## What it fetches
 *
 * Every repository named in `src/testing/siblingNames.json` — the ONE list the suite's
 * gates resolve their siblings from — so a sibling added there is fetched by
 * construction. Each is found the way `hubAtRef.findCheckout` finds the hub: the
 * nearest ancestor of the app root that holds `<name>/.git`, which is the same
 * checkout from the main tree and from a worktree under `.claude/worktrees/`.
 *
 * Which gate reads which sibling is `READERS` below — data, so a test holds it to the
 * source rather than leaving it a table nobody re-checks.
 *
 * ⚠ A sibling that is not checked out is NOT a refusal: every gate that reads it
 * already SKIPS and names the path in its block, and the gate's `notChecked` says
 * so. What is refused is a sibling that IS here and could not be brought up to
 * date, because that is the one that compares against a stale ref while green.
 *
 * Everything that touches the outside world is injectable (`spawn`, `exists`), so
 * both refusals are tested without a network: `tools/siblingFetch.test.ts`, and the
 * wiring in `tools/gate.checks.test.ts`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The ref every drift gate compares against — `HUB_REF` in `src/testing/hubAtRef.ts`. */
export const SIBLING_REF = "origin/main";

/** The one list of siblings and their spellings, shared with `src/testing/siblingRepos.ts`. */
export const NAMES_FILE = fileURLToPath(new URL("../src/testing/siblingNames.json", import.meta.url));

/**
 * Every file (repository-relative) that compares Draft against a sibling, by sibling —
 * ALL of them at `origin/main` since 2026-10-18. Until then `plotDrift`, `chooserDrift`,
 * `printDrift` and `versionDrift` read the sibling's WORKING TREE, which a fetch does
 * not move: the tree is a peer's branch and whatever it has not pushed, and Redline's
 * landing rule is about what Redline has PUSHED, so the ref is the correct reading as
 * well as the fetchable one. `tools/siblingFetch.test.ts` holds this list to the source
 * in both directions: each file here reads at the ref, and every file that resolves a
 * sibling is here.
 */
export const READERS = {
  support: ["src/licensingVendorDrift.test.ts", "src/updaterVendorDrift.test.ts", "tools/markListsAgree.test.ts"],
  redline: [
    "src/ui/common/portableDrift.test.ts",
    "src/ui/common/plotDrift.test.ts",
    "src/ui/common/chooserDrift.test.ts",
    "src/ipc/printDrift.test.ts",
  ],
  servers: ["src/net/versionDrift.test.ts"],
};

/** `{ key: [spelling, …] }`, read fresh so a test can hand in its own. */
export const siblingNames = (file = NAMES_FILE) => JSON.parse(readFileSync(file, "utf8"));

/**
 * Why this process is inside a container, or `null` on the host.
 *
 * ⚠ Files, not environment variables: podman writes `/run/.containerenv` into every
 * container it runs (measured inside `amdr-build`, 2026-10-18 — and absent on the
 * host), docker writes `/.dockerenv`. `$container` is set by flatpak on some hosts
 * too, so it cannot tell a build box from a sandboxed terminal.
 */
export function inContainer({ exists = existsSync } = {}) {
  for (const marker of ["/run/.containerenv", "/.dockerenv"]) {
    if (exists(marker)) return `${marker} exists`;
  }
  return null;
}

/**
 * Every checkout of one sibling: in the nearest ancestor of `root` (exclusive) that
 * holds `<name>/.git` for ANY of `names`, each spelling that is there. `[]` when none is.
 *
 * ⚠ Every spelling, not the first: the gates do not agree on an order
 * (`net/versionDrift` tries the servers' three names in its own), so fetching only
 * the first one found could leave the one a gate actually reads unfetched.
 */
export function findSiblings(root, names, { exists = existsSync } = {}) {
  let dir = dirname(resolve(root));
  for (let i = 0; i < 32; i++) {
    const here = names.filter((name) => exists(join(dir, name, ".git"))).map((name) => join(dir, name));
    if (here.length) return here;
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return [];
}

/** The last two lines a failed git said, or its exit — the operator's first clue. */
const said = (r) => {
  if (r.error) return r.error.code === "ETIMEDOUT" ? "timed out" : String(r.error.message ?? r.error);
  const text = `${r.stderr ?? ""}${r.stdout ?? ""}`.trim().split("\n").slice(-2).join(" / ");
  return text || `exit ${r.status}`;
};

/**
 * Fetch every sibling that is checked out, and say what each ref now is.
 *
 * Returns `{ ok, refusal, failures, siblings }`:
 *   - `ok` — false when this refused or any fetch failed;
 *   - `refusal` — the whole-run reason (inside a container), or null;
 *   - `failures` — one line per sibling that could not be fetched;
 *   - `siblings` — `{ key: { present, path?, ref, before?, sha?, fetched } }`,
 *     `path` RELATIVE to `root` so the verdict carries no home directory.
 */
export function fetchSiblings({
  root = process.cwd(),
  names = siblingNames(),
  spawn = spawnSync,
  exists = existsSync,
  timeoutMs = 120_000,
} = {}) {
  const box = inContainer({ exists });
  if (box) {
    return {
      ok: false,
      refusal:
        `this is running INSIDE A CONTAINER (${box}). git there has no credential helper, so every ` +
        `sibling fetch fails and drift would be judged against stale refs. Run it on the HOST — the ` +
        `gate reaches cargo through \`podman exec\` itself.`,
      failures: [],
      siblings: {},
    };
  }
  const git = (path, args, opts = {}) =>
    spawn("git", ["-c", "safe.directory=*", "-C", path, ...args], {
      encoding: "utf8",
      // ⚠ Never PROMPT: an unattended gate waiting on a password is a hang, not a refusal.
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      ...opts,
    });
  const revParse = (path) => {
    const r = git(path, ["rev-parse", "--verify", "--quiet", `${SIBLING_REF}^{commit}`]);
    return r.status === 0 ? String(r.stdout).trim() : null;
  };

  const failures = [];
  const siblings = {};
  for (const [key, spellings] of Object.entries(names)) {
    const paths = findSiblings(root, spellings, { exists });
    if (paths.length === 0) {
      siblings[key] = { present: false, looked: spellings, ref: SIBLING_REF, fetched: false };
      continue;
    }
    paths.forEach((path, i) => {
      // ⚠ A second spelling of the same sibling gets its own entry, named after its folder.
      const id = i === 0 ? key : `${key}:${path.slice(path.lastIndexOf("/") + 1)}`;
      const rel = relative(resolve(root), path);
      const before = revParse(path);
      const f = git(path, ["fetch", "--quiet", "origin"], { timeout: timeoutMs });
      if (f.error || f.status !== 0) {
        failures.push(`${id} (${rel}): \`git fetch origin\` failed — ${said(f)}`);
        siblings[id] = { present: true, path: rel, ref: SIBLING_REF, before, sha: before, fetched: false };
        return;
      }
      const sha = revParse(path);
      if (sha === null) {
        failures.push(`${id} (${rel}): fetched, but \`${SIBLING_REF}\` does not resolve there`);
      }
      siblings[id] = { present: true, path: rel, ref: SIBLING_REF, before, sha, fetched: sha !== null };
    });
  }
  return { ok: failures.length === 0, refusal: null, failures, siblings };
}

/** The lines a person reads, for the gate's step output and the release's. */
export function fetchReport(result) {
  if (result.refusal) return `REFUSED — ${result.refusal}\n`;
  const lines = Object.entries(result.siblings).map(([key, s]) => {
    if (!s.present) return `  ${key}: not checked out (looked for ${s.looked.join(", ")}) — its gates skip`;
    if (!s.fetched) return `  ${key}: ${s.path} — NOT FETCHED`;
    const moved = s.before && s.before !== s.sha ? ` (was ${s.before.slice(0, 8)})` : "";
    return `  ${key}: ${s.path} ${s.ref} = ${s.sha.slice(0, 8)}${moved}`;
  });
  const tail = result.failures.length
    ? `REFUSED — ${result.failures.length} sibling fetch(es) failed, so drift would be judged against ` +
      `stale refs:\n${result.failures.map((f) => `  ${f}`).join("\n")}\n` +
      `  Fix the remote or the network and run again. ⚠ Inside a build container this ALWAYS fails: run on the host.\n`
    : "all siblings fetched\n";
  return `${lines.join("\n")}\n${tail}`;
}

/** Run alone: fetch, print, exit 1 on refusal. */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = fetchSiblings();
  process.stdout.write(fetchReport(result));
  process.exit(result.ok ? 0 : 1);
}
