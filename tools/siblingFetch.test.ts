import { afterAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  NAMES_FILE,
  READERS,
  SIBLING_REF,
  fetchReport,
  fetchSiblings,
  findSiblings,
  inContainer,
  siblingNames,
} from "./siblingFetch.mjs";
import { SIBLING_NAMES } from "../src/testing/siblingRepos";
import { HUB_REF } from "../src/testing/hubAtRef";

/**
 * `tools/siblingFetch.mjs` against REAL git repositories with LOCAL remotes — a bare
 * repository in a temp directory stands in for GitHub, so every case runs offline
 * and touches no real sibling.
 *
 * ⚠ The names are invented (`sib-a`, `sib-b`) so the ancestor walk cannot wander up
 * out of the temp directory and find a real checkout. The wiring into `gate.mjs`,
 * with the real names, is `tools/gate.checks.test.ts`.
 */

const base = mkdtempSync(join(tmpdir(), "sibling-fetch-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));

let n = 0;
const git = (cwd: string, ...a: string[]) =>
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=T", ...a], { cwd, encoding: "utf8" }).trim();

/**
 * A workspace: `<ws>/app` (where the fetch runs from) and, for each name, a clone at
 * `<ws>/<name>` whose `origin` is a bare repository. `push()` lands a new commit on
 * that bare repository — the sibling's `origin/main` is then STALE until fetched.
 */
function workspace(names: string[], { badRemote = [] as string[] } = {}) {
  const ws = join(base, `ws${n++}`);
  const app = join(ws, "app");
  mkdirSync(app, { recursive: true });
  const remotes: Record<string, { bare: string; seed: string }> = {};
  for (const name of names) {
    const bare = join(ws, ".remotes", `${name}.git`);
    const seed = join(ws, ".remotes", `${name}-seed`);
    mkdirSync(bare, { recursive: true });
    mkdirSync(seed, { recursive: true });
    git(bare, "init", "-q", "--bare", "-b", "main");
    git(seed, "init", "-q", "-b", "main");
    writeFileSync(join(seed, "f.txt"), "one\n");
    git(seed, "add", "f.txt");
    git(seed, "commit", "-q", "-m", "one");
    git(seed, "push", "-q", bare, "main");
    git(ws, "clone", "-q", bare, name);
    if (badRemote.includes(name)) git(join(ws, name), "remote", "set-url", "origin", join(ws, "no-such-remote.git"));
    remotes[name] = { bare, seed };
  }
  const push = (name: string) => {
    const { bare, seed } = remotes[name];
    writeFileSync(join(seed, "f.txt"), `moved ${Date.now()}\n`);
    git(seed, "commit", "-q", "-am", "moved");
    git(seed, "push", "-q", bare, "main");
    return git(bare, "rev-parse", "main");
  };
  const ref = (name: string) => git(join(ws, name), "rev-parse", SIBLING_REF);
  return { ws, app, push, ref };
}

describe("fetchSiblings — the fetch and its refusals", () => {
  it("⛔⛔ a stale origin/main is brought up to date, and the SHA it compared at is recorded", () => {
    const w = workspace(["sib-a"]);
    const stale = w.ref("sib-a");
    const pushed = w.push("sib-a");
    expect(w.ref("sib-a"), "the fixture is not stale — the test proves nothing").toBe(stale);

    const r = fetchSiblings({ root: w.app, names: { a: ["sib-a"] } });
    expect(r.ok, fetchReport(r)).toBe(true);
    expect(r.siblings.a).toEqual({
      present: true,
      path: "../sib-a",
      ref: SIBLING_REF,
      before: stale,
      sha: pushed,
      fetched: true,
    });
    expect(w.ref("sib-a")).toBe(pushed);
    expect(fetchReport(r)).toContain(`a: ../sib-a origin/main = ${pushed.slice(0, 8)} (was ${stale.slice(0, 8)})`);
  });

  it("⛔⛔ a sibling whose fetch FAILS is refused, named, and its stale SHA kept as not-fetched", () => {
    const w = workspace(["sib-a", "sib-b"], { badRemote: ["sib-b"] });
    const staleB = w.ref("sib-b");
    const r = fetchSiblings({ root: w.app, names: { a: ["sib-a"], b: ["sib-b"] } });
    expect(r.ok).toBe(false);
    expect(r.refusal).toBeNull();
    expect(r.failures).toHaveLength(1);
    expect(r.failures[0]).toMatch(/^b \(\.\.\/sib-b\): `git fetch origin` failed — /);
    // ⚠ The healthy sibling is still fetched and reported: one bad remote does not hide the rest.
    expect(r.siblings.a.fetched).toBe(true);
    expect(r.siblings.b).toMatchObject({ present: true, fetched: false, sha: staleB });
    const report = fetchReport(r);
    expect(report).toContain("b: ../sib-b — NOT FETCHED");
    expect(report).toContain("REFUSED — 1 sibling fetch(es) failed");
  });

  it("⛔ a remote that does not answer in time is a refusal, not a hang", () => {
    const w = workspace(["sib-a"]);
    const spawn = (cmd: string, args: string[], opts: object) =>
      args.includes("fetch")
        ? { status: null, error: Object.assign(new Error("spawnSync git ETIMEDOUT"), { code: "ETIMEDOUT" }) }
        : execFileSyncLike(cmd, args, opts);
    const r = fetchSiblings({ root: w.app, names: { a: ["sib-a"] }, spawn });
    expect(r.ok).toBe(false);
    expect(r.failures[0]).toContain("timed out");
  });

  it("⛔⛔ INSIDE A CONTAINER it refuses outright, and never runs git", () => {
    const calls: string[][] = [];
    const spawn = (_: string, args: string[]) => {
      calls.push(args);
      return { status: 0, stdout: "" };
    };
    const exists = (p: string) => p === "/run/.containerenv";
    const r = fetchSiblings({ root: "/nowhere/app", names: { a: ["sib-a"] }, spawn, exists });
    expect(r.ok).toBe(false);
    expect(r.refusal).toContain("INSIDE A CONTAINER (/run/.containerenv exists)");
    expect(r.refusal).toContain("HOST");
    expect(calls).toEqual([]);
    expect(fetchReport(r)).toMatch(/^REFUSED — this is running INSIDE A CONTAINER/);
  });

  it("detects podman's and docker's markers, and nothing on a host without them", () => {
    expect(inContainer({ exists: (p: string) => p === "/.dockerenv" })).toBe("/.dockerenv exists");
    expect(inContainer({ exists: () => false })).toBeNull();
  });

  it("⚠ a sibling that is NOT checked out is reported, not refused — its gates skip and say so", () => {
    const w = workspace([]);
    const r = fetchSiblings({ root: w.app, names: { gone: ["sib-gone-zzz"] } });
    expect(r.ok).toBe(true);
    expect(r.siblings.gone).toEqual({ present: false, looked: ["sib-gone-zzz"], ref: SIBLING_REF, fetched: false });
    expect(fetchReport(r)).toContain("gone: not checked out (looked for sib-gone-zzz)");
  });

  it("⚠ every spelling that is present is fetched, not only the first", () => {
    const w = workspace(["sib-a", "sib-a2"]);
    const pushed = w.push("sib-a2");
    const r = fetchSiblings({ root: w.app, names: { a: ["sib-a", "sib-a2"] } });
    expect(r.ok).toBe(true);
    expect(Object.keys(r.siblings)).toEqual(["a", "a:sib-a2"]);
    expect(r.siblings["a:sib-a2"].sha).toBe(pushed);
  });

  it("finds the NEAREST ancestor that holds the sibling, as hubAtRef.findCheckout does", () => {
    const w = workspace(["sib-a"]);
    const deep = join(w.app, ".claude", "worktrees", "agent-x");
    mkdirSync(deep, { recursive: true });
    expect(findSiblings(deep, ["sib-a"])).toEqual([join(w.ws, "sib-a")]);
    expect(findSiblings(deep, ["sib-none-zzz"])).toEqual([]);
  });
});

/** `spawnSync`'s shape from a real git call, for the one fake above that passes most calls through. */
function execFileSyncLike(cmd: string, args: string[], opts: object) {
  try {
    return { status: 0, stdout: execFileSync(cmd, args, { encoding: "utf8", ...opts }) };
  } catch (e) {
    const err = e as { status?: number; stderr?: string };
    return { status: err.status ?? 1, stdout: "", stderr: err.stderr ?? "" };
  }
}

/* ═══ the list, held to the source ═══════════════════════════════════════════ */

const ROOT = resolve(__dirname, "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
/** ⚠ Comments stripped first: a file that only MENTIONS `origin/main` in prose does not read it. */
const code = (rel: string) => read(rel).replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1 ");

describe("the sibling list and its readers", () => {
  it("⛔ the fetch and the suite read ONE list of siblings", () => {
    expect(siblingNames()).toEqual(SIBLING_NAMES);
    expect(NAMES_FILE.endsWith("src/testing/siblingNames.json")).toBe(true);
  });

  it("⛔ the ref the fetch updates is the ref the gates read", () => {
    expect(SIBLING_REF).toBe(HUB_REF);
  });

  it("every sibling has readers, and every reader names a real sibling", () => {
    expect(Object.keys(READERS).sort()).toEqual(Object.keys(SIBLING_NAMES).sort());
  });

  /**
   * ⛔⛔ The point of the 2026-10-18 conversion: a fetch moves the REF and never the
   * working tree, so a gate still reading the tree would be exactly as stale as before.
   */
  it.each(Object.entries(READERS).flatMap(([k, files]) => files.map((f) => [k, f])))(
    "⛔ %s: %s reads the sibling at origin/main",
    (_, file) => {
      expect(code(file), `${file} does not read a sibling at its ref`).toMatch(/HUB_REF|SUPPORT_REF|["'`]origin\/main/);
    },
  );

  /**
   * ⚠⚠ The other direction — the gate nobody listed. Every test that RESOLVES a
   * sibling checkout, through the shared helpers or by spelling one of its names in
   * code, must be in `READERS`, or it is comparing against a ref the fetch may not
   * have been told about.
   */
  it("⚠⚠ every test that resolves a sibling checkout is in READERS", () => {
    const listed = new Set(Object.values(READERS).flat());
    /** Files that resolve a sibling and are NOT readers of one, each with its reason. */
    const NOT_READERS: Record<string, string> = {
      "src/siblingRepoNames.test.ts": "checks that each SPELLING resolves to a directory; reads no content",
      "tools/siblingFetch.test.ts": "this file",
      "tools/gate.checks.test.ts":
        "builds a STUB `amalgative-support` beside a fixture app, to prove the gate fetches it; reads no real sibling",
      "tools/release.checks.test.ts":
        "builds a STUB `amalgative-support` beside a fixture app, to prove step 1b fetches it; reads no real sibling",
      "src/i18n/licenseTextDrift.test.ts":
        "names `amalgative-support/licence` in a failure MESSAGE, as where a fix belongs; reads only Draft's vendored copy",
      "src/i18n/testRefsResolve.test.ts":
        "lists sibling test PATHS as citations a comment may make; opens none of them",
    };
    const spellings = Object.values(SIBLING_NAMES).flat();
    const walk = (dir: string): string[] =>
      readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
        const rel = `${dir}/${e.name}`;
        if (e.isDirectory()) return e.name === "node_modules" ? [] : walk(rel);
        return /\.test\.tsx?$/.test(e.name) ? [rel] : [];
      });
    const found = [...walk("src"), ...walk("tools")].filter((f) => {
      const c = code(f);
      return (
        /\b(resolveSibling|siblingPathOrCanonical|findCheckout)\(/.test(c) ||
        spellings.some((s) => c.includes(`"${s}/`) || c.includes(`\`${s}/`) || c.includes(`"${s}"`))
      );
    });
    const unlisted = found.filter((f) => !listed.has(f) && !(f in NOT_READERS));
    expect(unlisted, "these tests resolve a sibling and are not in READERS (tools/siblingFetch.mjs)").toEqual([]);
    // ⚠ The vacuity guard: the scan must find the listed readers themselves.
    expect(found.filter((f) => listed.has(f)).sort()).toEqual([...listed].sort());
    // ⚠ And an exclusion the scan no longer finds is stale — delete it rather than carry it.
    expect(Object.keys(NOT_READERS).filter((f) => !found.includes(f)), "stale NOT_READERS entries").toEqual([]);
  });
});
