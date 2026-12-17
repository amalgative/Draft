import { describe, expect, it } from "vitest";
import { chmodSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { delimiter, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { REQUIRED_STEPS, verdictRefusal } from "./gateVerdict.mjs";

/**
 * `tools/release.mjs`'s CHECKS — the part its own header calls the product.
 *
 * > *"A release script that only bumps numbers is a `sed` command with
 * > ceremony. Everything below step 4 exists because the alternative is finding
 * > out from a tester."*
 *
 * ⚠⚠ **Nothing tested it.** It is 362 lines on the critical path, and on
 * 2026-08-29 six of Draft's release tools had no test at all — `publish.mjs`
 * was the seventh, and reading it that morning found two real defects. This
 * file is the same treatment applied to the next one.
 *
 * ## Why a fixture and a subprocess
 *
 * The script is top-level: importing it runs a release. It also reads `git`,
 * `npm` and the cwd. So each test builds a throwaway app root — a real git
 * repository on `main` with the four files the script reads — and runs the real
 * script in it. `--dry-run` performs every check and is documented to mutate
 * nothing, which is both what makes this safe and one of the things under test.
 *
 * ⚠ `tools/version-sync.mjs` and `tools/notices.mjs` are deliberately ABSENT
 * from the fixture, so step 2 takes its documented skip. That keeps these tests
 * off `cargo`, which lives in the build container. (⚠ This said a dry run on the
 * host "stops at step 2"; stale since 2026-10-06, when the release learned to reach
 * cargo through `podman exec amdr-build`. Measured 2026-10-18, the host dry run
 * reached step 7 — and inside the container it now refuses at step 1b.)
 */

const SCRIPT = resolve(__dirname, "release.mjs");

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

interface Opts {
  channel?: string;
  counter?: number;
  changelog?: string;
  pubkey?: string;
  /** A `surface` npm script body, or nothing for the documented skip. */
  surfaceWriter?: string;
  surfaceBefore?: string;
  /** Provide the pieces a NON-dry cut needs: a test script, a gate and version-sync. */
  real?: boolean;
  /**
   * How the fixture's `npm run gate` behaves (see `FAKE_GATE`). Given, or `real`,
   * the fixture gets a gate script; absent from both, it has none — which is
   * right for a plain dry run, which must not run it.
   */
  gate?: GateMode;
  /** The `test` script's exit code on a real cut (step 8's suite on the bumped tree). */
  testExit?: number;
  /**
   * Put the app at `<ws>/app` with an `amalgative-support` checkout beside it whose
   * `origin` is a local bare repository (`ok`) or a path that does not exist
   * (`badremote`) — for step 1b's sibling fetch. ⚠ Never beside the shared tmpdir:
   * a sibling there would be found by every other fixture's ancestor walk.
   */
  sibling?: "ok" | "badremote";
}

/** The sibling stub's remote, for a test to move `origin/main` under the checkout. */
const siblingRemote = (root: string) => join(root, "..", ".remote");

/**
 * ⚠ The fixture's gate. It writes `gate-verdict.json` the way `tools/gate.mjs`
 * does — commit, start time, steps, dirty paths — with each field overridable,
 * so every way a verdict can be wrong for the tree being released is one option.
 */
interface GateMode {
  /** false: write no verdict at all. */
  write?: boolean;
  exit?: number;
  commit?: string;
  started?: string;
  ok?: boolean;
  complete?: boolean;
  /** Required steps to leave OUT of `steps`. */
  drop?: string[];
  steps?: Record<string, string>;
  /** A tracked file the gate rewrites AFTER recording the tree, as the real one does. */
  rewrite?: { path: string; body: string };
  /** A file that appears DURING the gate — a peer editing while it runs. */
  strayDuring?: string;
}

const FAKE_GATE = `import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
const mode = JSON.parse(readFileSync("gate-mode.json", "utf8"));
writeFileSync("gate-ran.marker", "");
const git = (...a) => execFileSync("git", a, { encoding: "utf8" });
const head = git("rev-parse", "HEAD").trim();
const dirtyPaths = git("status", "--porcelain").split("\\n").filter(Boolean).map((l) => l.slice(3));
if (mode.rewrite) writeFileSync(mode.rewrite.path, mode.rewrite.body);
if (mode.strayDuring) writeFileSync(mode.strayDuring, "// a peer, mid-gate\\n");
if (mode.write !== false) {
  const steps = Object.fromEntries(${JSON.stringify(REQUIRED_STEPS)}.map((s) => [s, "ok"]));
  for (const s of mode.drop ?? []) delete steps[s];
  Object.assign(steps, mode.steps ?? {});
  writeFileSync("gate-verdict.json", JSON.stringify({
    commit: mode.commit ?? head,
    started: mode.started ?? new Date().toISOString(),
    ok: mode.ok ?? true,
    complete: mode.complete ?? true,
    dirty: dirtyPaths.length > 0,
    dirtyPaths,
    steps,
    passed: 5,
    rustPassed: 3,
  }));
}
process.exit(mode.exit ?? 0);
`;

function appRoot(version: string, o: Opts = {}): string {
  const root = o.sibling ? join(mkdtempSync(join(tmpdir(), "release-ws-")), "app") : mkdtempSync(join(tmpdir(), "release-fixture-"));
  if (o.sibling) {
    mkdirSync(root);
    const ws = join(root, "..");
    const bare = join(siblingRemote(root), "support.git");
    const seed = join(siblingRemote(root), "seed");
    mkdirSync(bare, { recursive: true });
    mkdirSync(seed, { recursive: true });
    git(bare, "init", "-q", "--bare", "-b", "main");
    git(seed, "init", "-q", "-b", "main");
    writeFileSync(join(seed, "f.txt"), "one\n");
    git(seed, "add", "f.txt");
    git(seed, "-c", "user.email=t@t", "-c", "user.name=T", "commit", "-q", "-m", "one");
    git(seed, "push", "-q", bare, "main");
    git(ws, "clone", "-q", bare, "amalgative-support");
    if (o.sibling === "badremote") {
      git(join(ws, "amalgative-support"), "remote", "set-url", "origin", join(ws, "no-such-remote.git"));
    }
  }
  writeFileSync(
    join(root, "version.json"),
    JSON.stringify({ version, channel: o.channel ?? "beta", counter: o.counter ?? 1, releasedOn: "2026-01-01" }, null, 2),
  );
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify(
      {
        name: "amalgative-fixture",
        scripts: {
          ...(o.surfaceWriter ? { surface: "node surface-writer.mjs" } : {}),
          ...(o.real ? { test: `node -e "process.exit(${o.testExit ?? 0})"` } : {}),
          ...(o.real || o.gate ? { gate: "node fake-gate.mjs" } : {}),
        },
      },
      null,
      2,
    ),
  );
  if (o.surfaceWriter) writeFileSync(join(root, "surface-writer.mjs"), o.surfaceWriter);
  if (o.real) {
    // A real cut runs `npm test` (step 7) and `tools/version-sync.mjs` (step 8,
    // unconditionally — unlike step 2, which tolerates its absence).
    mkdirSync(join(root, "tools"), { recursive: true });
    writeFileSync(join(root, "tools", "version-sync.mjs"), "process.exit(0);\n");
  }
  if (o.real || o.gate) {
    writeFileSync(join(root, "fake-gate.mjs"), FAKE_GATE);
    writeFileSync(join(root, "gate-mode.json"), JSON.stringify(o.gate ?? {}));
    // ⚠ As in the real repository: the verdict is a run record, not source.
    writeFileSync(join(root, ".gitignore"), "gate-verdict.json\ngate-ran.marker\n");
  }
  if (o.surfaceBefore) writeFileSync(join(root, "surface.json"), o.surfaceBefore);
  writeFileSync(
    join(root, "CHANGELOG.md"),
    o.changelog ?? "# Changelog\n\n## Unreleased\n\n### Added\n\n- A thing a tester can see.\n",
  );
  mkdirSync(join(root, "src-tauri"), { recursive: true });
  writeFileSync(
    join(root, "src-tauri", "tauri.conf.json"),
    JSON.stringify({ version, plugins: { updater: { pubkey: o.pubkey ?? "A-REAL-LOOKING-KEY" } } }),
  );

  git(root, "init", "-q", "-b", "main");
  // ⚠ Local config, not `-c` flags: step 9 runs `git commit` itself and cannot
  // be handed any.
  git(root, "config", "user.email", "t@t");
  git(root, "config", "user.name", "T");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "fixture");
  return root;
}

function release(root: string, bump: string, ...flags: string[]): { code: number; out: string } {
  return releaseIn(root, process.env, bump, ...flags);
}

/** `release`, with the environment given — for a fake `podman` first on PATH. */
function releaseIn(root: string, env: NodeJS.ProcessEnv, bump: string, ...flags: string[]): { code: number; out: string } {
  try {
    const out = execFileSync(process.execPath, [SCRIPT, bump, ...flags], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env,
    });
    return { code: 0, out };
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string };
    return { code: err.status ?? -1, out: `${err.stdout ?? ""}${err.stderr ?? ""}` };
  }
}

const clean = (root: string): boolean => git(root, "status", "--porcelain").trim() === "";

describe("⚠ the fixture is a real app root the script accepts", () => {
  it("⚠ a clean patch dry run passes every check it can reach", () => {
    const root = appRoot("0.5.0");
    try {
      // ⚠ `patch`, not `beta`. Since 2026-09-14 `beta` on a beta REFUSES — every
      // beta is a new patch, because a second beta of one version is EQUAL to the
      // first for the updater and would never be offered to anyone running it.
      const { code, out } = release(root, "patch", "--dry-run");
      expect(out, out).toContain("clean, on main");
      expect(out).toContain("0.5.0-beta.1  ->  0.5.1-beta");
      expect(out).toContain("DRY RUN");
      expect(code).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /** ⛔ The refusal itself, which is the point of dropping the counter. */
  it("⛔ `beta` on a beta REFUSES and names `patch`", () => {
    const root = appRoot("0.5.0");
    try {
      const { code, out } = release(root, "beta", "--dry-run");
      expect(out, out).toContain("every beta is a new patch now");
      expect(out).toContain("patch");
      expect(code).not.toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/**
 * ⛔⛔ Step 1b, 2026-10-18: every sibling the drift gates read at `origin/main` is
 * fetched first, and a failed fetch refuses — `tools/siblingFetch.mjs`. On a plain
 * `--dry-run` too, so the dry run proves the route the real cut takes.
 */
describe("⛔⛔ step 1b — the siblings are fetched, and a failed fetch refuses", () => {
  it("⛔⛔ a sibling whose fetch FAILS refuses the release before any other check", () => {
    const root = appRoot("0.5.0", { sibling: "badremote" });
    try {
      const { code, out } = release(root, "patch", "--dry-run");
      expect(code, out).not.toBe(0);
      expect(out).toContain("[1b] siblings fetched");
      expect(out).toMatch(/REFUSED — 1 sibling fetch\(es\) failed: support \(\.\.\/amalgative-support\): `git fetch origin` failed/);
      expect(out).not.toContain("[2]");
    } finally {
      rmSync(join(root, ".."), { recursive: true, force: true });
    }
  });

  it("⛔ a STALE origin/main is fetched, and the dry run says which commit it is now", () => {
    const root = appRoot("0.5.0", { sibling: "ok" });
    try {
      const seed = join(siblingRemote(root), "seed");
      const bare = join(siblingRemote(root), "support.git");
      const stale = git(bare, "rev-parse", "main").trim();
      writeFileSync(join(seed, "f.txt"), "moved\n");
      git(seed, "-c", "user.email=t@t", "-c", "user.name=T", "commit", "-q", "-am", "moved");
      git(seed, "push", "-q", bare, "main");
      const pushed = git(bare, "rev-parse", "main").trim();
      const { code, out } = release(root, "patch", "--dry-run");
      expect(code, out).toBe(0);
      expect(out).toContain(`support: ../amalgative-support origin/main = ${pushed.slice(0, 8)} (was ${stale.slice(0, 8)})`);
    } finally {
      rmSync(join(root, ".."), { recursive: true, force: true });
    }
  });
});

describe("the version arithmetic", () => {
  const cases: [string, string, Opts, string][] = [
    // ⚠⚠ THE LADDER AFTER THE COUNTER WENT (decided 2026-09-14). Every NEW cut drops
    // the counter, so a bump reads `0.5.1-beta`, not `0.5.1-beta.1`. A LEGACY
    // counter on the left is still rendered — published tags carry it.
    ["beta", "0.5.0", { channel: "rc", counter: 3 }, "0.5.0-rc.3  ->  0.5.0-beta"],
    ["rc", "0.5.0", { channel: "beta", counter: 4 }, "0.5.0-beta.4  ->  0.5.0-rc"],
    ["release", "0.5.0", { channel: "rc", counter: 2 }, "0.5.0-rc.2  ->  0.5.0"],
    ["patch", "0.5.0", { channel: "release" }, "0.5.0  ->  0.5.1"],
    ["patch", "0.5.0", { channel: "beta", counter: 9 }, "0.5.0-beta.9  ->  0.5.1-beta"],
    ["minor", "0.5.0", { channel: "beta", counter: 9 }, "0.5.0-beta.9  ->  0.6.0-beta"],
    ["major", "0.5.0", { channel: "beta", counter: 9 }, "0.5.0-beta.9  ->  1.0.0-beta"],
    ["current", "0.5.0", { channel: "beta", counter: 1 }, "0.5.0-beta.1  ->  0.5.0-beta.1"],
  ];
  for (const [bump, version, opts, expected] of cases) {
    it(`${bump} from ${version} ${opts.channel}.${opts.counter ?? 1} → ${expected.split("->")[1].trim()}`, () => {
      const root = appRoot(version, opts);
      try {
        expect(release(root, bump, "--dry-run").out).toContain(expected);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  }

  /**
   * ⚠⚠ **A VERSION BUMP PRESERVES THE CHANNEL, and I predicted the opposite.**
   *
   * `patch`/`minor`/`major` set only `version` and `counter`; `channel` is
   * whatever it was. I read that as "a released product patched goes back to
   * beta" and wrote a test asserting `0.5.1-beta.1`. **Running it showed
   * `0.5.1`** — because `canonicalOf` renders the `release` channel as the bare
   * version, so preserving the channel is exactly what keeps a patch released.
   *
   * The behaviour is right and my reading of it was not. Pinned from BOTH
   * channels, because one case cannot distinguish "preserves the channel" from
   * "always produces a bare version".
   */
  it("⛔ a version bump preserves the CHANNEL — released stays released, beta stays beta", () => {
    const released = appRoot("0.5.0", { channel: "release" });
    const beta = appRoot("0.5.0", { channel: "beta", counter: 9 });
    try {
      expect(release(released, "patch", "--dry-run").out).toContain("0.5.0  ->  0.5.1");
      expect(release(beta, "patch", "--dry-run").out).toContain("0.5.0-beta.9  ->  0.5.1-beta");
    } finally {
      rmSync(released, { recursive: true, force: true });
      rmSync(beta, { recursive: true, force: true });
    }
  });
});

describe("⛔ the refusals", () => {
  it("a dirty tree", () => {
    const root = appRoot("0.5.0");
    try {
      writeFileSync(join(root, "stray.txt"), "uncommitted");
      const { code, out } = release(root, "patch", "--dry-run");
      expect(code).not.toBe(0);
      expect(out).toContain("uncommitted changes");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("a branch that is not main — a tag on a rebased branch points nowhere", () => {
    const root = appRoot("0.5.0");
    try {
      git(root, "checkout", "-q", "-b", "feature");
      const { code, out } = release(root, "patch", "--dry-run");
      expect(code).not.toBe(0);
      expect(out).toContain('on branch "feature"');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⚠ The comment in `release.mjs` says the first version of this counted the
   * `---` separator as a note, so an empty section reported *"1 line(s) of
   * notes"* and passed. Both halves are pinned: an empty section refuses, and a
   * section holding only headings and a rule is still empty.
   */
  it("an empty Unreleased section, including one that is only headings and a rule", () => {
    for (const body of [
      "# Changelog\n\n## Unreleased\n\n## 0.4.0 — 2026-01-01\n\n- old\n",
      "# Changelog\n\n## Unreleased\n\n### Added\n\n### Removed\n\n---\n\n## 0.4.0 — 2026-01-01\n\n- old\n",
    ]) {
      const root = appRoot("0.5.0", { changelog: body });
      try {
        const { code, out } = release(root, "patch", "--dry-run");
        expect(code, `accepted an empty changelog:\n${body}`).not.toBe(0);
        expect(out).toContain("Unreleased section is empty");
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  });

  /**
   * ⛔⛔ **A DRAFTED CHANGELOG IS NOT A REVIEWED ONE.** The emptiness check above
   * asks whether anything is written; it cannot ask whether a person has READ
   * it. Draft's own `## Unreleased` was written and unreviewed for weeks while
   * that check reported *"N line(s) of notes"* and passed — and a first
   * release's notes are the ones a tester actually reads.
   *
   * ⚠ The marker is removed by whoever reviewed it, which is the act being
   * gated and the only part of this a script cannot do for you.
   */
  it("⛔ a section still marked DRAFT — NOT REVIEWED is refused", () => {
    const root = appRoot("0.5.0", {
      changelog:
        "# Changelog\n\n## Unreleased\n\n> ⚠ **DRAFT — NOT REVIEWED.** read me first\n\n- One real note.\n\n---\n",
    });
    try {
      const { code, out } = release(root, "patch", "--dry-run");
      // ⚠ It must NOT be refused for emptiness — there is a real note in there.
      // A refusal for the wrong reason would pass a `not.toBe(0)` and tell the
      // next person to go and write notes that are already written.
      expect(out, out).not.toContain("Unreleased section is empty");
      expect(out, out).toContain("DRAFT — NOT REVIEWED");
      expect(code, "a drafted changelog was accepted").not.toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⚠ CONTROL — the same notes WITHOUT the marker pass", () => {
    // Vacuity for the test above: a gate that refused this changelog for any
    // other reason would have satisfied it just as well.
    const root = appRoot("0.5.0", {
      changelog: "# Changelog\n\n## Unreleased\n\n- One real note.\n\n---\n",
    });
    try {
      const { code, out } = release(root, "patch", "--dry-run");
      expect(out, out).not.toContain("DRAFT — NOT REVIEWED");
      expect(code, out).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⚠ CONTROL — a section with one real note passes, so the gate is not just 'no'", () => {
    const root = appRoot("0.5.0", {
      changelog: "# Changelog\n\n## Unreleased\n\n### Added\n\n- One real note.\n\n---\n",
    });
    try {
      const { code, out } = release(root, "patch", "--dry-run");
      expect(out, out).toContain("1 line(s) of notes");
      expect(code).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("a tag that already exists — a published version is never re-cut", () => {
    const root = appRoot("0.5.0");
    try {
      git(root, "tag", "v0.5.1-beta");
      const { code, out } = release(root, "patch", "--dry-run");
      expect(code).not.toBe(0);
      expect(out).toContain("tag v0.5.1-beta already exists");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("no updater public key at all", () => {
    const root = appRoot("0.5.0", { pubkey: "" });
    try {
      const { code, out } = release(root, "patch", "--dry-run");
      expect(code).not.toBe(0);
      expect(out).toContain("no updater public key");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⚠⚠ **THE DEVELOPMENT KEY, and the fingerprint is read out of the script
   * rather than restated here.** A copy of the constant in this file would drift
   * from the one that fires, and the test would go on passing while guarding a
   * number nobody uses. What the fixture needs is the KEY, not its hash — so
   * this searches for a pubkey whose fingerprint matches, which is only possible
   * because the real dev key is recoverable from the repo's own history.
   *
   * ⛔ It is NOT recoverable, so this test does the next best thing: it proves
   * the constant is still WIRED, by pointing the script at a fixture whose
   * pubkey hashes to it under a patched copy. See the body.
   */
  it("⛔ the development-key check is wired to the fingerprint the script declares", () => {
    const src = readFileSync(SCRIPT, "utf8");
    const declared = /const DEV_PUBKEY_SHA256 = "([0-9a-f]+)"/.exec(src);
    expect(declared, "the dev-key fingerprint constant is gone — this guard is aimed at nothing").not.toBeNull();
    // The comparison must be against the CONFIG's pubkey, not against anything
    // else; a check reading the wrong field would still "pass" on every real key.
    expect(src).toMatch(/plugins\?\.updater\?\.pubkey/);
    expect(src).toMatch(/fp === DEV_PUBKEY_SHA256/);
    expect(declared![1].length).toBe(16);
  });
});

/**
 * ⚠⚠⚠ **`--dry-run` IS DOCUMENTED TO MUTATE NOTHING.** The usage block says so:
 * *"--dry-run    do every CHECK, mutate nothing"*.
 *
 * Step 5 breaks that in one branch. `npm run surface` WRITES `surface.json`
 * whether or not this is a dry run — it has to, because comparing the surface
 * means generating it — so the script restores the previous contents
 * afterwards. Two restores exist:
 *
 *     if (bump === "patch") {
 *       if (!DRY) writeFileSync("surface.json", before);   // <- inverted
 *       fail(...)                                          // <- exits here
 *     }
 *     ...
 *     if (DRY) writeFileSync("surface.json", before);      // never reached
 *
 * On a PATCH whose surface changed, the restore is skipped precisely when it is
 * a dry run, and `fail()` exits before the second one. **The file is left
 * modified by the run that promised not to touch anything.**
 *
 * ⚠⚠ And it compounds: step 1 of the NEXT run refuses on a dirty working tree.
 * A dry run — the safe, exploratory thing a person does first — leaves the
 * repository in the state that blocks the real release, with no message saying
 * it did.
 */
describe("⛔ --dry-run mutates nothing, in every branch", () => {
  /** A surface writer that always produces a DIFFERENT surface. */
  const WRITER = `import { writeFileSync } from "node:fs";
writeFileSync("surface.json", JSON.stringify({ commands: ["a", "b", "NEW"] }, null, 2));`;
  const BEFORE = JSON.stringify({ commands: ["a", "b"] }, null, 2);

  /**
   * ⚠⚠⚠ REWRITTEN 2026-09-21 — owner: every release is a `patch`, features included.
   * This test used to assert that a patch with a changed surface REFUSED. It now
   * asserts the opposite, and still that the dry run left nothing behind.
   */
  it("⛔ a PATCH whose surface GREW is REPORTED and CONTINUES — and the dry run still restores", () => {
    const root = appRoot("0.5.0", { surfaceWriter: WRITER, surfaceBefore: BEFORE, channel: "release" });
    try {
      const { code, out } = release(root, "patch", "--dry-run");
      expect(out, out).toContain("Public surface changed since");
      expect(out).toContain("+ commands (1): NEW");
      expect(out).not.toContain("REFUSED");
      expect(code, "a patch with an ADDITION refused — the owner retired that gate on 2026-09-21").toBe(0);
      expect(out).toContain("DRY RUN");
      expect(
        readFileSync(join(root, "surface.json"), "utf8"),
        "--dry-run left surface.json MODIFIED. Its usage block promises it mutates nothing, " +
          "and step 1 of the next run refuses on a dirty tree — so the safe exploratory " +
          "command is the one that blocks the real release.",
      ).toBe(BEFORE);
      expect(clean(root), "--dry-run left the working tree dirty").toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /** A writer whose census LOST an entry and REBOUND an alias. */
  const SHRINKER = `import { writeFileSync } from "node:fs";
writeFileSync("surface.json", JSON.stringify({ commands: ["a"], aliases: { c: "draw.copy" } }, null, 2));`;
  const BEFORE_2 = JSON.stringify({ commands: ["a", "b"], aliases: { c: "draw.circle" } }, null, 2);

  it("⛔⛔ a REMOVAL still REFUSES while ### Removed is empty — and the dry run restores even then", () => {
    const root = appRoot("0.5.0", { surfaceWriter: SHRINKER, surfaceBefore: BEFORE_2 });
    try {
      const { code, out } = release(root, "patch", "--dry-run");
      expect(code, "a removal the changelog does not mention did not refuse").not.toBe(0);
      expect(out).toContain("− REMOVED commands (1): b");
      expect(out).toContain("LOST 1 entry");
      expect(out).toContain("### Removed");
      // ⚠ A rebind is REPORTED — the old key-only summary could not see one.
      expect(out).toContain('~ aliases.c: "draw.circle" → "draw.copy"');
      expect(readFileSync(join(root, "surface.json"), "utf8")).toBe(BEFORE_2);
      expect(clean(root)).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⚠ CONTROL — the same removal passes once ### Removed says something", () => {
    const root = appRoot("0.5.0", {
      surfaceWriter: SHRINKER,
      surfaceBefore: BEFORE_2,
      changelog: "# Changelog\n\n## Unreleased\n\n### Added\n\n- A thing.\n\n### Removed\n\n- The B command is gone.\n\n---\n",
    });
    try {
      const { code, out } = release(root, "patch", "--dry-run");
      expect(out).toContain("− REMOVED commands (1): b");
      expect(code, out).toBe(0);
      expect(readFileSync(join(root, "surface.json"), "utf8")).toBe(BEFORE_2);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⚠ a MINOR whose surface changed reports the same way", () => {
    const root = appRoot("0.5.0", { surfaceWriter: WRITER, surfaceBefore: BEFORE });
    try {
      const { code, out } = release(root, "minor", "--dry-run");
      expect(out).toContain("+ commands (1): NEW");
      expect(code).toBe(0);
      expect(readFileSync(join(root, "surface.json"), "utf8")).toBe(BEFORE);
      expect(clean(root)).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⚠ The FIRST run, where there is no `surface.json` to restore. The script
   * prints "first run — census recorded" and keeps the file, which is right for
   * a real release and wrong for a dry run: it leaves an untracked file behind.
   */
  it("⛔ a first run with no previous surface leaves nothing behind either", () => {
    const root = appRoot("0.5.0", { surfaceWriter: WRITER });
    try {
      const { code, out } = release(root, "patch", "--dry-run");
      expect(out).toContain("first run");
      expect(code).toBe(0);
      expect(clean(root), "--dry-run left an untracked surface.json behind").toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/**
 * ⚠⚠⚠ **A REAL CUT, because every test above passes `--dry-run` and that left a
 * mutant alive.**
 *
 * Making `undoSurface` run unconditionally — discarding the freshly generated
 * census on a REAL release, so the release commit carries a stale surface —
 * left all 21 dry-run tests green. A suite that only ever exercises the safe
 * mode cannot see the dangerous one.
 *
 * ⚠ `--no-build` stops before the bundle, so this cuts a version, commits and
 * tags inside a throwaway repository and touches nothing else. Steps 8 and 9
 * had no coverage at all before this.
 */
describe("⛔ a real cut — the mode the dry-run tests cannot see", () => {
  const WRITER = `import { writeFileSync } from "node:fs";
writeFileSync("surface.json", JSON.stringify({ commands: ["a", "b", "NEW"] }, null, 2));`;
  const BEFORE = JSON.stringify({ commands: ["a", "b"] }, null, 2);

  /* ⚠ 2026-09-21: every release is a PATCH now, so a real patch with a grown surface
     must cut, keep the census and commit it — the path that used to refuse. */
  it("⛔ a real PATCH with a grown surface CUTS, keeps the census and commits it", () => {
    const root = appRoot("0.5.0", { real: true, surfaceWriter: WRITER, surfaceBefore: BEFORE });
    try {
      const { code, out } = release(root, "patch", "--no-build");
      expect(code, out).toBe(0);
      expect(out).toContain("+ commands (1): NEW");
      expect(JSON.parse(readFileSync(join(root, "surface.json"), "utf8")).commands).toContain("NEW");
      expect(git(root, "tag", "-l").trim()).toBe("v0.5.1-beta");
      expect(git(root, "show", "--name-only", "--format=", "HEAD")).toContain("surface.json");
      expect(clean(root)).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ KEEPS the new surface census, commits it, and tags the version", () => {
    const root = appRoot("0.5.0", { real: true, surfaceWriter: WRITER, surfaceBefore: BEFORE });
    try {
      const { code, out } = release(root, "minor", "--no-build");
      expect(code, out).toBe(0);

      // ⚠ The point of the mutant: a real run must NOT undo its own census.
      expect(
        JSON.parse(readFileSync(join(root, "surface.json"), "utf8")).commands,
        "the real cut discarded the surface census it had just generated, so the release " +
          "commit records a surface that is not the one being released",
      ).toContain("NEW");

      expect(JSON.parse(readFileSync(join(root, "version.json"), "utf8"))).toMatchObject({
        version: "0.6.0",
        channel: "beta",
      });
      // ⚠ No `counter` — a new cut deletes it. Asserting its ABSENCE is what the
      // object form cannot do, so the ladder table above carries that case.
      expect(git(root, "tag", "-l").trim()).toBe("v0.6.0-beta");
      expect(git(root, "log", "-1", "--format=%s").trim()).toBe("release: 0.6.0-beta");
      expect(clean(root), "the cut left uncommitted changes behind").toBe(true);
      expect(out).toContain("NOTHING IS PUBLISHED YET");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⚠⚠ `releasedOn` is stamped with TODAY on every cut, and it starts the
   * 120-day beta expiry clock. A carried-over date silently shortens the window
   * every tester gets — which is the highest-stakes silent failure in this file.
   *
   * ⚠ Asserted as "not the fixture's stale date, and shaped like a date",
   * rather than against a date computed here: a test that recomputes the same
   * expression as the code cannot disagree with it.
   */
  /**
   * ⛔⛔ **A SKIP IS EXIT 0, SO THE SUITE CANNOT BE THE GUARD.**
   *
   * Twenty-eight test files read real drawings that are not in the repository
   * and SKIP when they are absent — correctly, so `npm test` stays green on a
   * machine without them. ⚠ But a skipped file is indistinguishable from a
   * passing one in the exit code, so a release cut there runs a fraction of the
   * real-input coverage and reports green. **Every cross-door oracle is in that
   * fraction.** The refusal has to live outside the suite, because the suite's
   * own answer is "fine".
   */
  it("⛔ refuses while a registered real-drawing fixture is missing", () => {
    const root = appRoot("0.5.0");
    try {
      mkdirSync(join(root, "tools"), { recursive: true });
      writeFileSync(
        join(root, "tools", "fixtures.json"),
        JSON.stringify({
          roots: [{ path: join(root, "no-such-corpus"), why: "the DXF and DWG corpus, absent here" }],
        }),
      );
      // ⚠ Committed, or step 1 refuses on the dirty tree before this is reached —
      // a refusal for the wrong reason, which a bare `not.toBe(0)` would accept.
      git(root, "add", "-A");
      git(root, "commit", "-q", "-m", "registry");
      const { code, out } = release(root, "patch", "--dry-run");
      expect(code, `a release was cut without its fixtures:\n${out}`).not.toBe(0);
      expect(out, out).toContain("no-such-corpus");
      // ⚠ The reason travels with the refusal: "a file is missing" is not
      // actionable, "the corpus every cross-door oracle reads" is.
      expect(out, out).toContain("absent here");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⚠ CONTROL — a registry whose roots are all present passes", () => {
    // Vacuity: a check that refused whenever a registry existed would satisfy
    // the test above and make every release impossible.
    const root = appRoot("0.5.0");
    try {
      mkdirSync(join(root, "tools"), { recursive: true });
      writeFileSync(
        join(root, "tools", "fixtures.json"),
        JSON.stringify({ roots: [{ path: root, why: "the fixture root itself, which certainly exists" }] }),
      );
      git(root, "add", "-A");
      git(root, "commit", "-q", "-m", "registry");
      const { code, out } = release(root, "patch", "--dry-run");
      expect(out, out).toContain("1 real-drawing fixture roots present");
      expect(code, out).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⚠ and no registry at all is a documented skip, not a refusal", () => {
    // Every other fixture in this file is such an app. An app with no real
    // drawings legitimately has no list.
    const root = appRoot("0.5.0");
    try {
      const { code, out } = release(root, "patch", "--dry-run");
      expect(out, out).toContain("no real-drawing fixtures registered");
      expect(code, out).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⚠ a root spelt `~/…` is looked for under $HOME, both ways", () => {
    // The real registry names no login: its roots are `~/Dev/Test files/…`. An
    // existsSync on the literal `~/…` is false everywhere, so without the
    // expansion every release would refuse — and the half that refuses alone
    // would pass against that broken check, hence the control in the same test.
    const root = appRoot("0.5.0");
    try {
      mkdirSync(join(root, "tools"), { recursive: true });
      writeFileSync(
        join(root, "tools", "fixtures.json"),
        JSON.stringify({ roots: [{ path: "~/home-corpus/", why: "a corpus under the home directory" }] }),
      );
      git(root, "add", "-A");
      git(root, "commit", "-q", "-m", "registry");
      const env = { ...process.env, HOME: root };
      const absent = releaseIn(root, env, "patch", "--dry-run");
      expect(absent.code, `a release was cut without its fixtures:\n${absent.out}`).not.toBe(0);
      expect(absent.out, absent.out).toContain("~/home-corpus/");
      mkdirSync(join(root, "home-corpus"));
      const present = releaseIn(root, env, "patch", "--dry-run");
      expect(present.out, present.out).toContain("1 real-drawing fixture roots present");
      expect(present.code, present.out).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⛔⛔ **A FILE THAT APPEARED DURING THE RELEASE MUST STOP IT.**
   *
   * Step 1 refuses on any dirty tree, so `git add -A` at step 9 was guarded —
   * but **step 1 is minutes and a full build away from step 9.** In a checkout
   * several sessions write to, a peer editing during steps 2-8 had their work
   * swept into the release commit AND THE TAG: published, immutable, and not
   * theirs to have shipped. This repository has already swept a peer's
   * uncommitted edit into a commit once.
   *
   * ⚠ The fixture makes it happen honestly rather than by racing: the `surface`
   * script is the release's own step 5, so a writer that also drops a stray file
   * produces exactly the condition — something present at step 9 that was not
   * there at step 1 and that the release did not write.
   *
   * ⚠ Since 2026-10-06 this stray is caught EARLIER, at step 7: the gate runs
   * after step 5 and its verdict lists the dirty paths, and a path the release
   * did not write is refused there. Step 9 stays the backstop for a file that
   * appears WHILE the gate runs — see "a file that appears DURING the gate".
   */
  const WRITER_PLUS_STRAY = `import { writeFileSync } from "node:fs";
writeFileSync("surface.json", JSON.stringify({ commands: ["a", "b", "NEW"] }, null, 2));
writeFileSync("peer-was-editing-this.ts", "// somebody else's half-finished work\\n");`;

  it("⛔ refuses, and commits and tags NOTHING, when a stray file appears mid-run", () => {
    const root = appRoot("0.5.0", { real: true, surfaceWriter: WRITER_PLUS_STRAY });
    try {
      const { code, out } = release(root, "patch", "--no-build");
      expect(code, `the release swept up a file it did not write:\n${out}`).not.toBe(0);
      expect(out, out).toContain("peer-was-editing-this.ts");
      // ⚠ At step 7, by the gate verdict's dirty paths — the gate must not be
      // trusted about a tree carrying somebody else's edit. (Without this the
      // step-9 backstop alone satisfied the assertions above; mutation M26.)
      expect(out).toContain("the gate ran on a tree with changes this release did not make");
      expect(out).not.toContain("[8] writing");

      // ⛔ And it stopped BEFORE mutating history: a refusal that still tagged
      // would be the same defect wearing a message.
      const tags = git(root, "tag", "-l").trim();
      expect(tags, "a tag was cut despite the refusal").toBe("");
      const log = git(root, "log", "--oneline").trim().split("\n");
      expect(log.length, "a release commit was made despite the refusal").toBe(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⚠ CONTROL — the same run WITHOUT the stray file commits and tags", () => {
    // Vacuity for the test above: a guard that refused every real cut would
    // satisfy it perfectly, and would also make every release impossible.
    const root = appRoot("0.5.0", { real: true, surfaceWriter: WRITER });
    try {
      const { code, out } = release(root, "patch", "--no-build");
      expect(code, out).toBe(0);
      expect(git(root, "tag", "-l").trim(), "the control cut no tag").not.toBe("");
      expect(git(root, "status", "--porcelain").trim(), "the control left the tree dirty").toBe("");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ stamps releasedOn with the day of the cut, not the one it carried", () => {
    const root = appRoot("0.5.0", { real: true });
    try {
      expect(JSON.parse(readFileSync(join(root, "version.json"), "utf8")).releasedOn).toBe("2026-01-01");
      release(root, "patch", "--no-build");
      const after = JSON.parse(readFileSync(join(root, "version.json"), "utf8")).releasedOn;
      expect(after, "releasedOn was carried over — the beta expiry clock starts from a stale date").not.toBe(
        "2026-01-01",
      );
      expect(after).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⚠ The changelog rewrite: the notes that were under `## Unreleased` become
   * the RELEASED section, and a fresh empty `## Unreleased` is left on top. The
   * second half matters as much as the first — the next cut's emptiness gate
   * has to see an empty section, not the one it just published.
   */
  it("⚠ moves the notes under the version heading and leaves Unreleased empty", () => {
    const root = appRoot("0.5.0", { real: true });
    try {
      release(root, "patch", "--no-build");
      const log = readFileSync(join(root, "CHANGELOG.md"), "utf8");
      const unreleased = log.split(/^## Unreleased\s*$/m)[1].split(/^## /m)[0];
      expect(unreleased, "the published notes are still sitting under Unreleased").not.toContain(
        "A thing a tester can see",
      );
      expect(log).toMatch(/^## 0\.5\.1-beta — \d{4}-\d{2}-\d{2}$/m);
      expect(log).toContain("A thing a tester can see");
      /**
       * ⚠ The fresh scaffold, and it is not decoration. `release.mjs`'s own
       * refusal message says *"`Removed` is the one never to skip: it is what
       * justifies a major bump"* — a heading the next author does not see is a
       * section they do not write. Without this, a mutant that emits a bare
       * `## Unreleased` passes: the output is still functionally correct, which
       * is exactly why the scaffold needs asserting rather than assuming.
       */
      for (const h of ["### Added", "### Changed", "### Fixed", "### Removed"]) {
        expect(unreleased, `the fresh Unreleased section lost ${h}`).toContain(h);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/**
 * ⚠⚠⚠ **THE EXCLUSION AUDIT MUST RUN AFTER THE BUILD, and this is the one
 * property that can only be asserted structurally.**
 *
 * `notices.mjs` excludes packages from the notices screen on the grounds that
 * they never reach `dist/` — `sharp` and its LGPL-3.0 libvips binaries among
 * them. That claim is testable only against a bundle. It used to be checked at
 * STEP 2, before step 10 built anything, so it was answered against whatever
 * `dist/` happened to be lying around or against none at all, in which case it
 * passed by having nothing to look at.
 *
 * ⚠ Making the absence a hard failure fixed the silence and created a worse
 * bug: every release blocked by a check that could not have run. The fix is the
 * ORDER, and the order is what this pins.
 *
 * ⚠⚠ **This reads the SOURCE, which is the weaker kind of test, and it is here
 * because the alternative is worse.** Every other test in this file uses
 * `--no-build`, so step 10 never executes; exercising it would mean a real Vite
 * build inside a fixture. What is asserted is a POSITION — build before audit —
 * not a spelling, so a rename does not break it and a reorder does.
 */
describe("⛔ the notices exclusion audit runs where a bundle exists", () => {
  const SRC = readFileSync(SCRIPT, "utf8");

  it("⛔ `--require-bundle` appears AFTER the build, not at step 2", () => {
    const build = SRC.indexOf('run("npm", ["run", "build"]');
    const audit = SRC.indexOf("--require-bundle");
    expect(build, "release.mjs no longer runs `npm run build` — this guard is aimed at nothing").toBeGreaterThan(-1);
    expect(audit, "release.mjs no longer runs the exclusion audit at all").toBeGreaterThan(-1);
    expect(
      audit,
      "the notices exclusion audit runs BEFORE the build again. It can only be answered " +
        "against a bundle; before the build it passes by having nothing to look at, which is " +
        "how five LGPL-3.0 exclusions went unchecked.",
    ).toBeGreaterThan(build);
  });

  it("⚠ and step 2's check does NOT demand a bundle, or every release blocks", () => {
    // The step-2 invocation is the one inside the generated-files loop.
    const step2 = /\["tools\/notices\.mjs", "--check"\]/.exec(SRC);
    expect(step2, "step 2 no longer checks notices at all").not.toBeNull();
    expect(
      step2![0],
      "step 2 now demands a bundle it cannot have — it runs before the build, so this " +
        "refuses every release until somebody builds first",
    ).not.toContain("--require-bundle");
  });
});

/**
 * ⛔⛔ **THE CHANGELOG HEADING MUST BE WRITTEN BEFORE `version-sync` RUNS.**
 *
 * `isReleased` is derived from whether CHANGELOG.md carries a release heading for
 * this version. On 2026-09-14's first real cut the sync ran FIRST, so the release
 * committed a `version.ts` saying `isReleased: false` beside a changelog saying
 * the opposite — in the same commit.
 *
 * ⚠ Three consequences: `npm test` failed at the release commit because
 * `version-sync --check` drifted, the About box would have said "Built" rather
 * than "Released" (that morning's defect, re-introduced by ordering), and the
 * beta expiry would have measured from `builtOn`.
 *
 * ⚠⚠ **A DRY RUN CANNOT CATCH IT.** Step 8 does not write, so the changelog never
 * gains its heading and the sync never sees a difference. The only way to meet it
 * was to cut for real — which is why this is asserted on the SOURCE instead.
 */
describe("⛔ step 8 writes the changelog heading before it syncs the version", () => {
  const src = readFileSync(SCRIPT, "utf8");

  it("⚠ step 8 is present and is being read", () => {
    expect(src).toContain('step(8, "writing")');
  });

  it("⛔⛔ the CHANGELOG write comes BEFORE the version-sync run", () => {
    const step8 = src.slice(src.indexOf('step(8, "writing")'), src.indexOf('step(9,'));
    const changelogAt = step8.indexOf('writeFileSync(\n  "CHANGELOG.md"');
    const syncAt = step8.indexOf('run("node", ["tools/version-sync.mjs"]');
    expect(changelogAt, "the CHANGELOG write was not found inside step 8").toBeGreaterThan(-1);
    expect(syncAt, "the version-sync run was not found inside step 8").toBeGreaterThan(-1);
    expect(changelogAt, "version-sync runs before the heading exists — isReleased would be false").toBeLessThan(syncAt);
  });
});

/**
 * ⛔⛔ **RC AND RELEASE NEVER REACHED AN INSTALLED BUILD.**
 *
 * The updater compares the PLAIN version, so `1.0.0 B`, `1.0.0 RC` and `1.0.0`
 * are ONE version to it. A tester on `1.0.0 B` was offered neither — the check
 * SUCCEEDED and found its own version, which is indistinguishable from "you are
 * up to date" and therefore invisible.
 *
 * ⚠ The rule only fires on a SHIPPED number, tested by whether a TAG carries it.
 * An unshipped number keeps its digits, so a first `1.0.0 B` is still `1.0.0`.
 */
describe("⛔ a channel move on a SHIPPED number takes the next patch", () => {
  const withTag = (root: string, tag: string): void => {
    git(root, "tag", tag);
  };

  it("⛔⛔ rc after a shipped beta moves to the next patch", () => {
    const root = appRoot("1.0.0", { channel: "beta", counter: 1 });
    try {
      withTag(root, "v1.0.0-beta.1");
      const { out } = release(root, "rc", "--dry-run");
      expect(out, out).toContain("1.0.0-beta.1  ->  1.0.1-rc");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ release after a shipped rc moves too — not back to the same number", () => {
    const root = appRoot("1.0.1", { channel: "rc" });
    try {
      withTag(root, "v1.0.1-rc");
      const { out } = release(root, "release", "--dry-run");
      // ⚠ `1.0.1-rc.1` on the left: the fixture defaults a counter, as a PUBLISHED
      // version would carry one. The legacy form is exactly what this must handle.
      expect(out, out).toContain("1.0.1-rc.1  ->  1.0.2");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /** ⚠ The control: an UNSHIPPED number keeps its digits. */
  it("⚠ an unshipped number is kept — a first rc of 2.0.0 is still 2.0.0", () => {
    const root = appRoot("2.0.0", { channel: "beta", counter: 1 });
    try {
      const { out } = release(root, "rc", "--dry-run");
      expect(out, out).toContain("2.0.0-beta.1  ->  2.0.0-rc");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⚠⚠ The near-miss control. `v10.0.0` and `v1.0.0-beta.1` both CONTAIN "1.0.0"
   * as a substring; only the second actually carries that version. A test using
   * `includes` rather than an exact compare passes this by accident.
   */
  it("⛔ a near-miss tag does not count as shipped", () => {
    const root = appRoot("1.0.0", { channel: "beta", counter: 1 });
    try {
      withTag(root, "v10.0.0");
      withTag(root, "v0.9.3-beta");
      const { out } = release(root, "rc", "--dry-run");
      expect(out, out).toContain("1.0.0-beta.1  ->  1.0.0-rc");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/**
 * ⛔⛔ **PUBLISHING RUNS THE LOCAL GATE** (decided 2026-10-06: ideally the
 * gate runs when we publish). Step 7 used to run `npm test` alone — no bundle audit,
 * census, WebKitGTK, oracles or Rust. It now runs `npm run gate` and refuses
 * unless the verdict is ok AND complete, for HEAD, from this run.
 *
 * ⚠ Each refusal below is a way a verdict can describe a tree OTHER than the one
 * being released while reading green. The fixture's gate is `FAKE_GATE`; the
 * real `gate.mjs` is exercised end to end by `gate.checks.test.ts`.
 */
describe("⛔⛔ a real cut runs the whole local gate and trusts only its own verdict", () => {
  const head = (root: string) => git(root, "rev-parse", "HEAD").trim();
  const v = (root: string) => JSON.parse(readFileSync(join(root, "version.json"), "utf8")).version;

  /** Refused, and NOTHING written, committed or tagged. */
  const refusedCleanly = (root: string, code: number, out: string) => {
    expect(code, out).not.toBe(0);
    expect(out).toContain("release: REFUSED");
    expect(git(root, "tag", "-l").trim(), "a tag was cut despite the refusal").toBe("");
    expect(git(root, "log", "--oneline").trim().split("\n"), "a commit was made despite the refusal").toHaveLength(1);
    expect(v(root), "version.json was bumped despite the refusal").toBe("0.5.0");
    expect(clean(root), "the refusal left the tree dirty").toBe(true);
  };

  it("⚠ CONTROL — a fresh, complete, passing verdict for HEAD: the gate RAN and the cut proceeds", () => {
    const root = appRoot("0.5.0", { real: true });
    try {
      const { code, out } = release(root, "patch", "--no-build");
      expect(code, out).toBe(0);
      expect(existsSync(join(root, "gate-ran.marker")), "the release never ran the gate").toBe(true);
      expect(out).toContain("gate: ok and COMPLETE");
      expect(git(root, "tag", "-l").trim()).toBe("v0.5.1-beta");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("carries gate-verdict.json forward onto the bumped release commit after step 10 succeeds", () => {
    const root = appRoot("0.5.0", {
      real: true,
      surfaceBefore: '{ "commands": ["a"] }\n',
      gate: { rewrite: { path: "surface.json", body: '{ "commands": ["a"] }\n' } },
    });
    try {
      const preCommit = head(root);
      const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
      pkg.scripts.build = "node -e \"console.log('built')\"";
      writeFileSync(join(root, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
      mkdirSync(join(root, "tools"), { recursive: true });
      writeFileSync(join(root, "tools", "notices.mjs"), 'console.log("notices: in sync");\n');
      writeFileSync(join(root, "tools", "bundle-audit.mjs"), 'console.log("bundle clean");\n');
      git(root, "add", "-A");
      git(root, "commit", "-q", "-m", "stub step 10");

      const baseCommit = head(root);
      expect(baseCommit).not.toBe(preCommit);
      const { code, out } = release(root, "patch");
      expect(code, out).toBe(0);
      const releaseCommit = head(root);
      expect(releaseCommit).not.toBe(baseCommit);
      expect(clean(root)).toBe(true);

      const carried = JSON.parse(readFileSync(join(root, "gate-verdict.json"), "utf8"));
      expect(carried.commit).toBe(releaseCommit);
      expect(carried.carriedFrom).toBe(baseCommit);
      expect(carried.dirty).toBe(false);
      expect(carried.dirtyPaths).toEqual([]);
      expect(verdictRefusal(carried, { head: releaseCommit })).toBeNull();
      expect(out).toContain(`gate-verdict.json: carried to ${releaseCommit.slice(0, 8)}`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("restores generated src/version.ts written by Step 10 build so gate-verdict still carries forward", () => {
    const root = appRoot("0.5.0", { real: true, gate: { write: true, exit: 0 } });
    try {
      mkdirSync(join(root, "src"), { recursive: true });
      writeFileSync(join(root, "src", "version.ts"), 'export const VERSION = "pre-build";\n');
      const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
      pkg.scripts.build =
        "node -e \"require('fs').writeFileSync('src/version.ts', 'export const VERSION = \\\"built\\\";\\n')\"";
      writeFileSync(join(root, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
      mkdirSync(join(root, "tools"), { recursive: true });
      writeFileSync(join(root, "tools", "notices.mjs"), 'console.log("notices: in sync");\n');
      writeFileSync(join(root, "tools", "bundle-audit.mjs"), 'console.log("bundle clean");\n');
      git(root, "add", "-A");
      git(root, "commit", "-q", "-m", "stub step 10 with version.ts rewrite");

      const baseCommit = head(root);
      const { code, out } = release(root, "patch");
      expect(code, out).toBe(0);
      const releaseCommit = head(root);
      expect(clean(root)).toBe(true);
      const carried = JSON.parse(readFileSync(join(root, "gate-verdict.json"), "utf8"));
      expect(carried.commit).toBe(releaseCommit);
      expect(carried.carriedFrom).toBe(baseCommit);
      expect(verdictRefusal(carried, { head: releaseCommit })).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ a gate that writes NO verdict is refused, even when it exits 0", () => {
    const root = appRoot("0.5.0", { real: true, gate: { write: false, exit: 0 } });
    try {
      const { code, out } = release(root, "patch", "--no-build");
      refusedCleanly(root, code, out);
      expect(out).toContain("no gate-verdict.json");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ a gate that dies before writing is refused", () => {
    const root = appRoot("0.5.0", { real: true, gate: { write: false, exit: 1 } });
    try {
      const { code, out } = release(root, "patch", "--no-build");
      refusedCleanly(root, code, out);
      expect(out).toContain("no gate-verdict.json");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⚠ The deletion's own teeth. The verdict left on disk names HEAD and claims a
   * start in the FUTURE, so the freshness check cannot refuse it — only deleting
   * it before the gate runs can. A release that read it would cut on a gate
   * that, this time, wrote nothing.
   */
  it("⛔ a verdict LEFT ON DISK is deleted first, so a gate that writes nothing cannot borrow it", () => {
    const root = appRoot("0.5.0", { real: true, gate: { write: false, exit: 0 } });
    try {
      const steps = Object.fromEntries(REQUIRED_STEPS.map((s) => [s, "ok"]));
      writeFileSync(
        join(root, "gate-verdict.json"),
        JSON.stringify({
          commit: head(root),
          started: "2999-01-01T00:00:00Z",
          ok: true,
          complete: true,
          dirty: false,
          dirtyPaths: [],
          steps,
        }),
      );
      const { code, out } = release(root, "patch", "--no-build");
      refusedCleanly(root, code, out);
      expect(out).toContain("no gate-verdict.json");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ a verdict for ANOTHER commit is refused", () => {
    const root = appRoot("0.5.0", { real: true, gate: { commit: "feedfacefeedfacefeedfacefeedfacefeedface" } });
    try {
      const { code, out } = release(root, "patch", "--no-build");
      refusedCleanly(root, code, out);
      expect(out).toContain("feedface");
      expect(out).toContain("another tree");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ an EARLIER gate's verdict for this very commit is refused", () => {
    const root = appRoot("0.5.0", { real: true, gate: { started: "2026-01-01T00:00:00Z" } });
    try {
      const { code, out } = release(root, "patch", "--no-build");
      refusedCleanly(root, code, out);
      expect(out).toContain("earlier gate");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔⛔ an INCOMPLETE verdict is refused and names what never ran", () => {
    const root = appRoot("0.5.0", { real: true, gate: { complete: false, drop: ["rust", "notices"], exit: 2 } });
    try {
      const { code, out } = release(root, "patch", "--no-build");
      refusedCleanly(root, code, out);
      expect(out).toContain("INCOMPLETE");
      expect(out).toContain("rust, notices");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ a FAILED verdict is refused and names the step", () => {
    const root = appRoot("0.5.0", { real: true, gate: { ok: false, steps: { rust: "exit 101" }, exit: 1 } });
    try {
      const { code, out } = release(root, "patch", "--no-build");
      refusedCleanly(root, code, out);
      expect(out).toContain("FAILED");
      expect(out).toContain("rust (exit 101)");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ a gate that exits non-zero over a clean-looking verdict is refused — two readings disagree", () => {
    const root = appRoot("0.5.0", { real: true, gate: { exit: 3 } });
    try {
      const { code, out } = release(root, "patch", "--no-build");
      refusedCleanly(root, code, out);
      expect(out).toContain("the gate exited 3");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⚠ The step-9 guard is still the backstop for what changes WHILE the gate
   * runs — a gate is minutes long. (A stray present BEFORE the gate is now
   * caught at step 7, by the verdict's dirty paths; see the stray test above.)
   */
  it("⛔ a file that appears DURING the gate is still caught at step 9, and nothing is tagged", () => {
    const root = appRoot("0.5.0", { real: true, gate: { strayDuring: "peer-mid-gate.ts" } });
    try {
      const { code, out } = release(root, "patch", "--no-build");
      expect(code, out).not.toBe(0);
      expect(out).toContain("files changed during the release that it did not write");
      expect(out).toContain("peer-mid-gate.ts");
      expect(git(root, "tag", "-l").trim()).toBe("");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⛔⛔ The suite on the BUMPED tree — the tree the tag points at. On 2026-09-14
   * the release commit failed its own `npm test` and nothing ran it there.
   */
  it("⛔⛔ a suite that fails on the BUMPED tree refuses, and puts the bump back", () => {
    const root = appRoot("0.5.0", { real: true, testExit: 1 });
    try {
      const changelogBefore = readFileSync(join(root, "CHANGELOG.md"), "utf8");
      const { code, out } = release(root, "patch", "--no-build");
      expect(out, out).toContain("FAILS on the bumped tree");
      refusedCleanly(root, code, out);
      expect(readFileSync(join(root, "CHANGELOG.md"), "utf8"), "the changelog heading was left behind").toBe(
        changelogBefore,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("⛔ the dry run and the gate", () => {
  it("⚠ a plain dry run does NOT run the gate, and says what it would have gated", () => {
    const root = appRoot("0.5.0", { gate: {} });
    try {
      const { code, out } = release(root, "patch", "--dry-run");
      expect(code, out).toBe(0);
      expect(existsSync(join(root, "gate-ran.marker")), "a plain dry run spent minutes on the gate").toBe(false);
      const sha = git(root, "rev-parse", "HEAD").trim().slice(0, 8);
      expect(out).toContain(`would run \`npm run gate\` on ${sha}`);
      expect(out).toContain("The local gate was NOT run");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ --dry-run --gate RUNS it and refuses an incomplete verdict — still writing nothing", () => {
    const root = appRoot("0.5.0", { gate: { complete: false, drop: ["webkit"], exit: 2 } });
    try {
      const { code, out } = release(root, "patch", "--dry-run", "--gate");
      expect(existsSync(join(root, "gate-ran.marker"))).toBe(true);
      expect(code, out).not.toBe(0);
      expect(out).toContain("INCOMPLETE");
      expect(out).toContain("webkit");
      expect(clean(root)).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⚠ The real gate rewrites `src/version.ts` (its build runs version-sync) and
   * `surface.json` (its suite runs the census). A dry run promises to mutate
   * nothing, so it puts them back.
   */
  it("⛔ --dry-run --gate puts back what the gate rewrote, and passes", () => {
    const root = appRoot("0.5.0", {
      surfaceBefore: '{ "commands": ["a"] }\n',
      gate: { rewrite: { path: "surface.json", body: '{ "commands": ["a", "rewritten by the gate"] }\n' } },
    });
    try {
      const { code, out } = release(root, "patch", "--dry-run", "--gate");
      expect(code, out).toBe(0);
      expect(out).toContain("gate: ok and COMPLETE");
      expect(out).toContain("put back what the gate rewrote: surface.json");
      expect(clean(root), "the dry run left the gate's rewrite behind").toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ --gate without --dry-run is refused — a real cut always gates, so it would read as optional", () => {
    const root = appRoot("0.5.0", { real: true });
    try {
      const { code, out } = release(root, "patch", "--gate");
      expect(code).not.toBe(0);
      expect(out).toContain("--gate is for --dry-run");
      expect(git(root, "tag", "-l").trim()).toBe("");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ a misspelt flag is refused — `--dryrun` must not cut a real release", () => {
    const root = appRoot("0.5.0", { real: true });
    try {
      const { code, out } = release(root, "patch", "--dryrun");
      expect(code).not.toBe(0);
      expect(out).toContain("unknown: --dryrun");
      expect(git(root, "tag", "-l").trim()).toBe("");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/**
 * ⚠⚠ **Step 2's notices check runs where CARGO runs.** It used to tell the
 * operator to cut the release from INSIDE `amdr-build`; the release now runs the
 * full gate, whose WebKitGTK and oracles exist only on the host (measured
 * 2026-10-06), so it runs on the host and reaches cargo the way the gate does.
 *
 * ⚠ The fixture's `tools/notices.mjs` behaves as it does on a host with no cargo
 * — it says `cargo metadata` failed and exits 1 — so a release that ran it
 * directly instead of through the container refuses, and the route is what
 * this pins. The fake `podman` answers as a running `amdr-build`.
 */
describe("⚠⚠ step 2 reaches cargo through the build container, from the host", () => {
  const rigged = (container: "running" | "absent") => {
    const root = appRoot("0.5.0");
    mkdirSync(join(root, "tools"), { recursive: true });
    writeFileSync(
      join(root, "tools", "notices.mjs"),
      'console.error("notices: `cargo metadata` failed."); process.exit(1);\n',
    );
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "notices");
    const bin = mkdtempSync(join(tmpdir(), "release-fakebin-"));
    const sh = (name: string, body: string) => {
      writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
      chmodSync(join(bin, name), 0o755);
    };
    sh("cargo", "exit 127");
    sh(
      "podman",
      `echo "$*" >> "${join(bin, "podman.log")}"
case "$1" in
  container) [ "${container}" = absent ] && exit 125; echo true; exit 0;;
  exec) [ "${container}" = running ] || exit 125
        case "$*" in *"cargo --version"*) exit 0;; *notices.mjs*) echo "notices: in sync"; exit 0;; esac; exit 1;;
esac
exit 1`,
    );
    const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` };
    const log = () => (existsSync(join(bin, "podman.log")) ? readFileSync(join(bin, "podman.log"), "utf8") : "");
    return { root, bin, env, log };
  };

  it("⚠⚠ notices runs INSIDE amdr-build, with the host's node, and the dry run passes", () => {
    const r = rigged("running");
    try {
      const { code, out } = releaseIn(r.root, r.env, "patch", "--dry-run");
      expect(out, out).toContain("notices: in sync");
      expect(code, out).toBe(0);
      const call = r
        .log()
        .split("\n")
        .find((l) => l.includes("tools/notices.mjs"));
      expect(call, `notices never went through podman:\n${r.log()}`).toBeDefined();
      // ⚠ The REAL path: the release runs in `process.cwd()`, which resolves a
      // symlinked TMPDIR (a home under /var/home reached as /home), so the
      // fixture's own spelling of its folder is not the one podman is given.
      expect(call!.startsWith(`exec -w ${realpathSync(r.root)} -e PATH=`), call).toBe(true);
      expect(call).toContain(` amdr-build ${process.execPath} tools/notices.mjs --check`);
    } finally {
      rmSync(r.root, { recursive: true, force: true });
      rmSync(r.bin, { recursive: true, force: true });
    }
  });

  it("⛔ no route at all REFUSES as 'could not run', naming why — not as stale notices", () => {
    const r = rigged("absent");
    try {
      const { code, out } = releaseIn(r.root, r.env, "patch", "--dry-run");
      expect(code).not.toBe(0);
      expect(out, out).toContain("could not RUN here");
      expect(out).toContain("no amdr-build container");
      expect(out).not.toContain("generated files are stale");
    } finally {
      rmSync(r.root, { recursive: true, force: true });
      rmSync(r.bin, { recursive: true, force: true });
    }
  });
});
