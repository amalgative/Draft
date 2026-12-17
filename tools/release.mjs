#!/usr/bin/env node
/**
 * Cut a release.
 *
 *   node tools/release.mjs current     cut the version ALREADY in version.json
 *   node tools/release.mjs beta        next beta build   0.5.0-beta.1 -> beta.2
 *   node tools/release.mjs patch       0.5.0 -> 0.5.1
 *   node tools/release.mjs minor       0.5.0 -> 0.6.0
 *   node tools/release.mjs major       0.5.0 -> 1.0.0
 *   node tools/release.mjs rc          beta -> rc.1
 *   node tools/release.mjs release     rc -> the plain version
 *
 *   --dry-run    do every CHECK, mutate nothing
 *   --gate       with --dry-run: run the local gate too (it takes minutes)
 *   --no-build   skip the bundle build (checks + bump + tag only)
 *
 * ⛔⛔ **PUBLISHING RUNS THE LOCAL GATE.** Step 7 runs `npm run gate` — build,
 * suite, audit, census, WebKitGTK, both oracles, the Rust tests, notices — on the
 * commit being cut, and refuses unless `gate-verdict.json` says `ok: true,
 * complete: true` for THAT commit from THAT run. Step 8 then runs `npm test` again
 * on the bumped tree. Run it on the HOST: the gate's WebKitGTK and oracles live
 * there, and cargo is reached through `amdr-build` (started if it is stopped) —
 * see `tools/cargoRoute.mjs`.
 * ⚠ Since 2026-10-27 the PUBLIC repository's CI runs the same gate on every push
 * (`.github/workflows/gate.yml`), and its signed builds publish only a commit that
 * gate passed — a second machine after this one, not instead of it.
 *
 * ⚠⚠ **THE CHECKS ARE THE PRODUCT.** A release script that only bumps numbers
 * is a `sed` command with ceremony. Everything below step 4 exists because the
 * alternative is finding out from a tester.
 *
 * ⚠ **ALL CHECKS RUN BEFORE ANYTHING IS WRITTEN.** A script that bumps the
 * version, then fails the test suite, leaves the repository in a state nobody
 * asked for and the next run refuses because the tree is dirty. (The one check
 * that must follow the writes — the suite on the bumped tree — puts them back
 * when it fails.)
 */
import { readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { createHash } from "node:crypto";
import { canonicalOf, localDate } from "./versionStrings.mjs";
import { surfaceDiff, surfaceRemovalRefusal, surfaceReport } from "./surfaceReport.mjs";
import { findCargo, noticesCommand } from "./cargoRoute.mjs";
import { verdictRefusal } from "./gateVerdict.mjs";
import { fetchReport, fetchSiblings } from "./siblingFetch.mjs";

const BUMPS = ["current", "major", "minor", "patch", "beta", "rc", "release"];
const FLAGS = ["--dry-run", "--gate", "--no-build"];
const bump = process.argv[2];
const DRY = process.argv.includes("--dry-run");
const GATE_ON_DRY = process.argv.includes("--gate");
const NO_BUILD = process.argv.includes("--no-build");
/** ms since the epoch: a gate verdict older than this is not this run's. */
const RUN_STARTED = Date.now();

// ⚠ An unknown flag is refused: a misspelt `--dry-run` would cut a real release.
const strayFlags = process.argv.slice(3).filter((a) => !FLAGS.includes(a));
if (!BUMPS.includes(bump) || strayFlags.length) {
  console.error(`usage: node tools/release.mjs <${BUMPS.join("|")}> [${FLAGS.join("] [")}]`);
  if (strayFlags.length) console.error(`  unknown: ${strayFlags.join(" ")}`);
  process.exit(1);
}
if (GATE_ON_DRY && !DRY) {
  // ⚠ A real cut ALWAYS runs the gate; `--gate` there would read as optional.
  console.error("release: --gate is for --dry-run; a real cut always runs the gate");
  process.exit(1);
}

const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { encoding: "utf8", stdio: opts.quiet ? ["ignore", "pipe", "pipe"] : "inherit", ...opts });

const fail = (why, fix) => {
  console.error(`\nrelease: REFUSED — ${why}`);
  if (fix) console.error(`  ${fix}`);
  console.error("");
  process.exit(1);
};

const step = (n, what) => console.log(`\n[${n}] ${what}`);

/**
 * The cargo route, found once and only when a step needs it — so a fixture with
 * no `tools/notices.mjs` never goes near podman.
 */
let cargoFound;
const cargoRoute = () => (cargoFound ??= findCargo({ log: (m) => process.stdout.write(`  ${m}`) }));

/**
 * Run `tools/notices.mjs` where cargo runs, the way the gate does: on PATH if it
 * is there, otherwise INSIDE `amdr-build`, started if it was stopped. Refuses
 * when there is no route at all.
 */
const runNotices = (args) => {
  const { route, why } = cargoRoute();
  if (!route) {
    fail(
      `the notices check could not RUN here (not that it failed) — ${why}`,
      "It needs `cargo`, which lives in this app's build container, `amdr-build`.\n" +
        "  Run the release on the HOST; it reaches the container itself and starts it if it is stopped.",
    );
  }
  const [cmd, a] = noticesCommand(route, ["tools/notices.mjs", ...args]);
  return run(cmd, a, { quiet: true });
};

/** The contents of `paths` now (null = absent), to put back later. */
const snapshot = (paths) => new Map(paths.map((p) => [p, existsSync(p) ? readFileSync(p, "utf8") : null]));

/** Put each path back as `snapshot` found it, touching only what differs. Returns the paths restored. */
const restore = (snap) => {
  const put = [];
  for (const [p, body] of snap) {
    const now = existsSync(p) ? readFileSync(p, "utf8") : null;
    if (now === body) continue;
    if (body === null) rmSync(p);
    else writeFileSync(p, body);
    put.push(p);
  }
  return put;
};

/* ═══ checks ═══════════════════════════════════════════════════════════════ */

step(1, "working tree");
const dirty = run("git", ["status", "--porcelain"], { quiet: true }).trim();
if (dirty) {
  fail(
    `the working tree has uncommitted changes:\n${dirty.split("\n").slice(0, 8).map((l) => "    " + l).join("\n")}`,
    "A release must be reproducible from a commit. Commit or stash first.",
  );
}
const branch = run("git", ["rev-parse", "--abbrev-ref", "HEAD"], { quiet: true }).trim();
if (branch !== "main") {
  // ⚠ Not a warning. A tag on a branch that later gets rebased away points at a
  // commit nobody can find, and the artifacts are already published by then.
  fail(`on branch "${branch}", not main`, "Releases are cut from main so the tag cannot be orphaned.");
}
console.log("  clean, on main");

/**
 * ⛔⛔ **THE SIBLINGS ARE FETCHED HERE, AND A FAILED FETCH REFUSES** (2026-10-18).
 * The suite's drift gates read Redline, the servers and the support hub at their
 * local `origin/main`, and until this day nothing in the release or the gate fetched
 * them — a ref days old passed as "in sync". Step 7's gate fetches again before its
 * suite; this one is here so a plain `--dry-run`, which skips the gate, still proves
 * the route the real cut will take, and so a cut refuses in seconds rather than after
 * minutes of checks.
 *
 * ⚠ Run inside a build container this REFUSES: git there has no credential helper and
 * every fetch fails. The release runs on the HOST — see `tools/siblingFetch.mjs`.
 *
 * ⚠ A dry run fetches too. It moves only the SIBLINGS' remote-tracking refs, never a
 * branch or a working tree, and it is the precondition of the checks it rehearses.
 */
step("1b", "siblings fetched — the drift gates compare against their origin/main");
{
  const fetched = fetchSiblings();
  // ⚠ A whole-run refusal is said once, by `fail` below; the report would only repeat it.
  if (!fetched.refusal) {
    for (const line of fetchReport(fetched).trimEnd().split("\n")) {
      console.log(line.startsWith("  ") ? line : `  ${line}`);
    }
  }
  if (!fetched.ok) {
    fail(
      fetched.refusal ?? `${fetched.failures.length} sibling fetch(es) failed: ${fetched.failures.join("; ")}`,
      "Run the release on the HOST, where git can reach the siblings' remotes; fix the remote or\n" +
        "  the network if it already is. A drift gate judged against a stale ref reads as green.",
    );
  }
}

step(2, "generated files are current");
for (const [what, cmd] of [
  ["version", ["tools/version-sync.mjs", "--check"]],
  ["notices", ["tools/notices.mjs", "--check"]],
]) {
  if (!existsSync(cmd[0])) {
    console.log(`  ${what}: no ${cmd[0]} — skipped`);
    continue;
  }
  try {
    // ⚠ notices runs where CARGO runs (the container, from the host); see `runNotices`.
    if (what === "notices") runNotices(cmd.slice(1));
    else run("node", cmd, { quiet: true });
    console.log(`  ${what}: in sync`);
  } catch (e) {
    const out = (e.stdout || e.stderr || "").toString();
    /**
     * ⚠ "Stale" and "the checker could not run" are different failures and must
     * not share a message. The notices census shells out to `cargo metadata`,
     * which does not exist on the host — only in the app's build container — so
     * running this outside it reported perfectly current files as stale, which
     * is the kind of wrong diagnosis that costs an hour.
     *
     * ⚠ This used to say "cut releases from inside the container". Since the
     * release runs the full gate (step 7), whose WebKitGTK and oracles exist only
     * on the HOST, it runs on the host and reaches cargo through `runNotices`.
     */
    if (/cargo metadata` failed|command not found|ENOENT/.test(out)) {
      fail(
        `the ${what} check could not RUN here (not that it failed)`,
        "It needs `cargo`, which lives in this app's build container, `amdr-build`.\n" +
          "  Run the release on the HOST: it reaches cargo through the container, and the gate at\n" +
          "  step 7 needs the host's WebKitGTK, ezdxf and poppler, which the container lacks.",
      );
    }
    fail(`${what} generated files are stale`, out.trim().split("\n").slice(-3).join("\n  "));
  }
}

step(3, "changelog");
if (!existsSync("CHANGELOG.md")) fail("no CHANGELOG.md", "Every release must say what changed. Create one.");
const changelog = readFileSync("CHANGELOG.md", "utf8");
const unreleased = changelog.split(/^## Unreleased\s*$/m)[1]?.split(/^## /m)[0] ?? "";
/**
 * What counts as a note.
 *
 * ⚠⚠ **The first version of this counted the `---` separator as a note, so an
 * entirely empty Unreleased section reported "1 line(s) of notes" and the gate
 * passed.** A guard that cannot fail is not a guard — and this one would have
 * waved through the first release of every app, which is exactly the release
 * whose changelog matters most.
 *
 * So: drop the `### Added` style headings, drop horizontal rules, and drop any
 * line with no word characters in it at all.
 */
const notes = unreleased
  .split("\n")
  .map((l) => l.trim())
  .filter((l) => l && !/^#{1,4}\s/.test(l) && !/^-{3,}$/.test(l) && /\w/.test(l))
  .join("\n")
  .trim();
if (!notes) {
  fail(
    "CHANGELOG.md's ## Unreleased section is empty",
    "⚠ Write it for a TESTER — what changed for them, not which module moved.\n  `Removed` is the one never to skip: step 5 refuses a surface removal it does not mention.",
  );
}
/**
 * ⛔⛔ **A DRAFTED CHANGELOG IS NOT A REVIEWED ONE, AND THE EMPTINESS CHECK
 * CANNOT TELL THEM APART.**
 *
 * The check above asks whether anything is written. It cannot ask whether what
 * is written has been READ by a person — and a first release's notes are the
 * ones a tester actually reads, drafted by whoever happened to be in the file.
 * Draft's `## Unreleased` was written and unreviewed for weeks while this gate
 * reported *"N line(s) of notes"* and passed.
 *
 * ⚠ So the draft says so, out loud, and the release refuses while it does. The
 * marker is removed by the person who reviewed it — which is the act being
 * gated, and the only one a script cannot perform.
 */
const DRAFT_MARKER = "DRAFT — NOT REVIEWED";
if (unreleased.includes(DRAFT_MARKER)) {
  fail(
    `CHANGELOG.md's ## Unreleased section is still marked ${DRAFT_MARKER}`,
    "⚠ Read it as a TESTER would, fix what is wrong, then delete the marker line.\n" +
      "  The marker is the review, and removing it is the only part of this a person must do.",
  );
}

console.log(`  ${notes.split("\n").length} line(s) of notes`);

/* -- the version ---------------------------------------------------------- */

step(4, "version");
const v = JSON.parse(readFileSync("version.json", "utf8"));
const [maj, min, pat] = v.version.split(".").map(Number);
const next = { ...v };

/**
 * Has any tag already been cut carrying this plain version number?
 *
 * ⚠ Tags, not the changelog: a tag is what a published build is reachable by, and
 * it is the thing an updater's version comparison collides with.
 */
const releaseTags = run("git", ["tag", "-l"], { quiet: true }).split("\n").filter(Boolean);
const shipped = (version) => releaseTags.some((t) => t.replace(/^v/, "").split("-")[0] === version);
const nextPatch = (version) => {
  const [a, b, c] = version.split(".").map(Number);
  return `${a}.${b}.${c + 1}`;
};

switch (bump) {
  /**
   * ⚠⚠ **The FIRST cut of a version, which every other option makes
   * impossible.** Each bump below moves to a NEW version, so before this
   * existed there was no way to release the number already in `version.json` —
   * `beta` on `0.5.0 B1` reports `-> 0.5.0-beta.2`. That is the wrong shape for
   * the one release where the number was chosen deliberately BEFORE anything
   * was cut, and it silently burns a build number nobody ever saw.
   *
   * ⚠ It is safe for exactly one reason, and it is the reason not to reach for
   * it casually: the tag guard below refuses when `v<to>` already exists — *"a
   * published version is never re-cut"*. So `current` can only ever cut a
   * version that has never been tagged. Re-running it after a release fails
   * there, not here.
   *
   * ⚠ `releasedOn` is still stamped with TODAY by the line after this switch,
   * which is the whole point on a first cut: `version.json` ships a documented
   * PLACEHOLDER date until a real release replaces it, and that date starts the
   * beta expiry clock.
   */
  case "current":
    break;
  /**
   * ⚠⚠ **THE COUNTER IS DELETED ON EVERY NEW CUT.** Decided 2026-09-14,
   * family-wide: a beta that must reach installed copies is a PATCH bump, so
   * `0.7.0 B1` → `0.7.0 B2` was never offered to anyone — the updater compares
   * the numeric version and they are EQUAL. The counter distinguished builds for
   * humans while hiding them from the mechanism that mattered.
   *
   * ⚠ `delete` rather than `counter: 1`: an ABSENT counter is what tells
   * `canonicalOf`/`displayOf` to use the new form. Setting it to 1 would keep
   * producing `0.7.1-beta.1` forever.
   */
  case "major":
    Object.assign(next, { version: `${maj + 1}.0.0` });
    delete next.counter;
    break;
  case "minor":
    Object.assign(next, { version: `${maj}.${min + 1}.0` });
    delete next.counter;
    break;
  case "patch":
    Object.assign(next, { version: `${maj}.${min}.${pat + 1}` });
    delete next.counter;
    break;
  /**
   * ⛔⛔ **`beta` ON A BETA IS REFUSED, and that is the point of the change.** It
   * used to bump the counter, producing a build the updater considers EQUAL to
   * the one before it — so installed copies were never offered it, silently.
   * ⚠ Still allowed to ENTER beta from another channel, which is a real move.
   */
  /**
   * ⛔⛔ **A CHANNEL MOVE ON A SHIPPED NUMBER TAKES THE NEXT PATCH.**
   *
   * The updater compares the PLAIN version, so `1.0.0 B`, `1.0.0 RC` and `1.0.0`
   * are ONE version to it. A tester on `1.0.0 B` was never offered the RC and
   * never offered the release — the check succeeded and found its own version.
   * Silent, and indistinguishable from "no update available".
   *
   * ⚠ Only when the number has actually SHIPPED — an unshipped number keeps its
   * digits, so a first `1.0.0 B` is still `1.0.0`. The test is whether any TAG
   * carries it, because a tag is what a published build is reachable by.
   *
   * ⚠ Accepted cost, by decision: 1.0 ships as 1.0.N rather than 1.0.0.
   */
  case "beta":
    if (v.channel === "beta") {
      fail(
        "every beta is a new patch now",
        'Use `patch`. A second beta of one version is EQUAL to the first for the\n' +
          "  updater, so nobody running the first would ever be offered it.",
      );
    }
    Object.assign(next, { channel: "beta", version: shipped(v.version) ? nextPatch(v.version) : v.version });
    delete next.counter;
    break;
  case "rc":
    if (v.channel === "rc") {
      fail("every rc is a new patch now", "Use `patch`, for the same reason `beta` refuses on a beta.");
    }
    Object.assign(next, { channel: "rc", version: shipped(v.version) ? nextPatch(v.version) : v.version });
    delete next.counter;
    break;
  case "release":
    Object.assign(next, { channel: "release", version: shipped(v.version) ? nextPatch(v.version) : v.version });
    delete next.counter;
    break;
}
// ⚠ TODAY, always. This starts the beta expiry clock and gates update
// entitlement; a carried-over date silently shortens the window testers get.
// ⚠ LOCAL date, not UTC — an evening cut was stamped with tomorrow. See versionStrings.localDate.
next.releasedOn = localDate();

// ⛔ This file's own copy read `x.counter` RAW where the other two defaulted it,
// so an absent counter gave `…-beta.undefined` here and `…-beta.1` there. It now
// shares the definition — see tools/versionStrings.mjs.

const from = canonicalOf(v);
const to = canonicalOf(next);
console.log(`  ${from}  ->  ${to}   (released ${next.releasedOn})`);

if (run("git", ["tag", "-l", `v${to}`], { quiet: true }).trim()) {
  fail(`tag v${to} already exists`, "A published version is never re-cut. Bump again.");
}

/* -- the public surface --------------------------------------------------- */

step(5, "public surface");
/**
 * ⚠ Each app exposes `npm run surface`, which WRITES `surface.json`. It is a
 * script rather than a shared importer because the three apps cannot all load
 * their own code the same way: Editor and Manage run it under `tsx`, and Draft
 * cannot — its registry transitively imports `manifold-3d`, whose `.wasm` Node
 * refuses to resolve — so it runs the census under vitest, which already has
 * Vite's resolution. The release script should not know or care which.
 */
const hasSurface = JSON.parse(readFileSync("package.json", "utf8")).scripts?.surface;
if (!hasSurface) {
  console.log("  no `npm run surface` script — skipped (see versioning.md §4.1)");
} else {
  const before = existsSync("surface.json") ? readFileSync("surface.json", "utf8") : null;
  run("npm", ["run", "surface"], { quiet: true });
  const now = readFileSync("surface.json", "utf8");

  /**
   * ⚠⚠⚠ **`--dry-run` PROMISES TO MUTATE NOTHING, AND THIS STEP BROKE THAT IN
   * TWO BRANCHES.**
   *
   * Generating the surface means WRITING `surface.json` — there is no way to
   * compare it without producing it — so a dry run has to put the file back.
   * It used to do that with two lines that between them missed two cases:
   *
   *     if (bump === "patch") {
   *       if (!DRY) writeFileSync("surface.json", before);   // inverted
   *       fail(...)                                          // exits here
   *     }
   *     if (DRY) writeFileSync("surface.json", before);      // never reached
   *
   * On a PATCH whose surface changed, the restore was skipped **precisely when
   * it was a dry run**, and `fail()` exited before the second one. And on a
   * FIRST run there was nothing to restore, so a dry run left an untracked
   * `surface.json` behind.
   *
   * ⚠⚠ Both compound the same way: **step 1 of the next run refuses on a dirty
   * working tree.** The safe, exploratory command a person reaches for first is
   * the one that blocks the real release, silently, with no message saying it
   * touched anything.
   *
   * ⚠ A REAL run keeps what it generated — that is the point, and `git add -A`
   * at step 9 commits it. Only a dry run undoes itself.
   */
  const undoSurface = () => {
    if (!DRY) return;
    if (before === null) rmSync("surface.json");
    else if (before !== now) writeFileSync("surface.json", before);
  };

  /*
   * ⚠⚠ The dry-run restore runs FIRST, before any branch can refuse — the lesson
   * of the inversion described above, kept structural rather than remembered.
   */
  undoSurface();
  const since = (() => {
    try {
      return run("git", ["describe", "--tags", "--abbrev=0", "--match", "v*"], { quiet: true }).trim() || "the last release";
    } catch {
      return "the last release";
    }
  })();

  if (before === null) {
    console.log("  first run — census recorded");
  } else {
    /*
     * ⚠⚠⚠ A REPORT, NOT A GATE — owner, 2026-09-21: whatever the work, fixes or new
     * scope, it is simply released with the next version. Every
     * release is a `patch`, so the old refusal — a patch may not move the surface —
     * would have refused every release carrying a feature. It now prints what
     * changed for users and goes on. The one refusal left is a REMOVAL (an alias, a
     * command, a settings key, a prompt keyword) that CHANGELOG.md's `### Removed`
     * is silent about: see tools/surfaceReport.mjs for why.
     * ⚠ A REBOUND alias is reported as `~ aliases.<name>: "<old>" → "<new>"`. The
     * old summary compared KEYS only and could not see one at all.
     */
    const diff = surfaceDiff(JSON.parse(before), JSON.parse(now));
    console.log(surfaceReport(diff, since));
    const why = surfaceRemovalRefusal(diff, changelog);
    if (why) {
      // ⚠ The restore is UNCONDITIONAL: a refused release must not leave behind the file it generated.
      writeFileSync("surface.json", before);
      fail(
        why,
        "A removal breaks something a drafter already has: an alias in their fingers, a keyword in a macro, a saved setting.\n" +
          "  Say so under ### Removed in CHANGELOG.md's ## Unreleased, in words a tester understands, then re-run.\n" +
          "  The bump stays `patch` — every release is (PUBLISHING.md in amalgative_redline).",
      );
    }
  }
}

/* -- the signing key ------------------------------------------------------ */

step(6, "updater signing key");
/**
 * ⚠⚠ **A RELEASE MUST NOT CARRY THE DEVELOPMENT KEYPAIR.** Phase 2 of
 * `updates.md` was wired with a THROWAWAY key so the client half could be proved
 * without waiting on C1, and a throwaway key that reaches a release is the worst
 * of both worlds: the private half lives in a scratch directory nobody backed
 * up, so **no future build can ever be signed for those users**, and if it did
 * leak anyone could sign an update for them.
 *
 * ⚠ Compared by FINGERPRINT rather than by the key, so this file does not carry
 * a second copy of a key that is meant to disappear.
 *
 * The failure is silent in the direction that matters: an installed build with
 * an unusable pubkey checks for updates successfully forever and installs none.
 */
const DEV_PUBKEY_SHA256 = "a9844c6847878b4a";
{
  const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
  const pubkey = conf.plugins?.updater?.pubkey ?? "";
  if (!pubkey) {
    fail("no updater public key", "`plugins.updater.pubkey` is empty — a release cannot self-update.");
  }
  const fp = createHash("sha256").update(pubkey).digest("hex").slice(0, 16);
  if (fp === DEV_PUBKEY_SHA256) {
    fail(
      "the updater is still using the DEVELOPMENT key",
      "Generate the real keypair (updates.md phase 0, C1), back it up OFFLINE, put the public\n" +
        "  half in tauri.conf.json and the private half in TAURI_SIGNING_PRIVATE_KEY. The dev key\n" +
        "  was only ever there to prove the client half works.",
    );
  }
  console.log("  not the development key");
}

/* -- the tests ------------------------------------------------------------ */

/**
 * ⛔⛔ **A SKIP IS EXIT 0, WHICH IS WHY THIS CANNOT BE A TEST.**
 *
 * Twenty-eight test files read the real drawings and SKIP when the corpus is
 * absent — correctly, because the files are not in the repository and a machine
 * without them should still be able to run `npm test`. ⚠ But a skipped file is
 * indistinguishable from a passing one in the exit code, so a release cut on
 * such a machine runs a fraction of the real-input coverage, reports green, and
 * says nothing. **Every cross-door oracle and every reader test against a
 * drawing this project did not author is in that fraction.**
 *
 * ⚠ So the suite keeps skipping and the RELEASE refuses. The two answers differ
 * because the questions do: *can this machine run the tests it has?* and *is
 * this machine fit to cut a release?* are not the same question, and making the
 * suite red would only teach people to run it somewhere else.
 *
 * ⚠ `tools/fixtures.json` is held equal to what the suite actually gates on by
 * `src/fixtureRegistry.test.ts` — a hand list nobody reconciles is how the
 * vendored module ended up with a fourteenth file on no list.
 */
step(7, "the local gate, on the commit being cut");
{
  /**
   * ⚠ A missing registry takes a documented SKIP, like step 2 does for a missing
   * `version-sync.mjs`: an app with no real-drawing fixtures legitimately has no
   * list, and every test fixture in `release.checks.test.ts` is such an app.
   *
   * ⚠ It does not weaken the guard, because the division of labour is deliberate:
   * `src/fixtureRegistry.test.ts` fails if the registry is missing or has drifted
   * from what the suite gates on, and that test runs in the suite below. **The
   * registry's existence is the SUITE's business; the presence of what it lists
   * is the RELEASE's**, because only one of those two questions is answerable
   * from inside a machine that does not have the files.
   */
  const reg = existsSync("tools/fixtures.json")
    ? JSON.parse(readFileSync("tools/fixtures.json", "utf8"))
    : null;
  if (!reg) console.log("  no tools/fixtures.json — no real-drawing fixtures registered");
  /**
   * ⚠ A root spelt `~/…` is under `$HOME`, so the registry names no login and holds
   * on any machine whose home has the same layout. Expanded here, and only here: the
   * registry is the one file that spells it, and `fixtureRegistry.test.ts` compares
   * the tests' declarations against it in that same spelling.
   */
  const expand = (p) => (p.startsWith("~/") ? `${homedir()}/${p.slice(2)}` : p);
  const absent = (reg?.roots ?? []).filter((r) => !existsSync(expand(r.path)));
  if (absent.length) {
    fail(
      `real-drawing fixtures are missing:\n${absent.map((r) => `    ${r.path}\n      ${r.why}`).join("\n")}`,
      "⚠ The suite SKIPS these rather than failing, so `npm test` is green without\n" +
        "  them and tells you nothing. A release must be cut where they are present.",
    );
  }
  if (reg) console.log(`  ${reg.roots.length} real-drawing fixture roots present`);
}

/**
 * ⛔⛔ **THE WHOLE LOCAL GATE, NOT `npm test`.** Decided 2026-10-06: ideally the
 * gate runs when we publish. This step ran `npm test` alone, which is
 * `version-sync --check && tsc && vitest` — no bundle audit, no census, no
 * WebKitGTK, no ezdxf or poppler, and **none of the 94 Rust tests**. A release
 * was the one moment the half of the app vitest cannot see was certain to go
 * unchecked.
 *
 * ⚠⚠ **BEFORE THE BUMP, ON HEAD — and `npm test` again AFTER it (step 8).**
 * Measured 2026-10-06 by simulating step 8 on a clean tree: the bump writes only
 * `version.json` and its generated targets (`package.json`, `tauri.conf.json`,
 * `Cargo.toml`, `Cargo.lock`, `version.ts`, the Command Register's stamp) and the
 * CHANGELOG heading. None of them is code the build, the census, WebKitGTK, the
 * oracles or the Rust tests read differently — but the SUITE does read them
 * (`version-sync --check`, the updater config, beta expiry), and on 2026-09-14
 * the release commit failed its own `npm test` through exactly that. So the
 * slow, broad gate runs once on the code, before anything is written, and the
 * fast suite runs once on the tree the tag will point at.
 *
 * ⚠ The gate verdict is trusted only if it is about THIS tree, from THIS run:
 * `tools/gateVerdict.mjs` refuses a missing verdict, another commit's, an
 * earlier run's, a failed one, an incomplete one, and one taken over an
 * uncommitted change this release did not make. The old verdict is deleted
 * first so a gate that dies before writing cannot be read through a stale file.
 *
 * ⚠ No `--allow-incomplete`, and no `--force`. A release script with an override
 * is a release script that gets overridden at 6pm on a Friday.
 */
const VERDICT = "gate-verdict.json";
let gateVerdict = null;
/**
 * ⚠ Tracked files the gate itself rewrites — measured on a clean tree, 2026-10-06:
 * the build's `version-sync` stamps `src/version.ts` with the commit and date,
 * and the suite's census test writes `surface.json`. A dry run puts them back;
 * a real run commits both anyway at step 9, regenerated.
 */
const GATE_REWRITES = ["src/version.ts", "surface.json"];
const head = run("git", ["rev-parse", "HEAD"], { quiet: true }).trim();
if (DRY && !GATE_ON_DRY) {
  console.log(`  would run \`npm run gate\` on ${head.slice(0, 8)} and require ok + complete for that commit`);
  console.log("  skipped (--dry-run; add --gate to run it — it takes minutes)");
} else {
  if (existsSync(VERDICT)) rmSync(VERDICT);
  const before = DRY ? snapshot(GATE_REWRITES) : null;
  let code = 0;
  try {
    run("npm", ["run", "gate"], { stdio: "inherit" });
  } catch (e) {
    code = e.status ?? 1;
  }
  if (before) {
    const put = restore(before);
    if (put.length) console.log(`  (dry run) put back what the gate rewrote: ${put.join(", ")}`);
  }
  let verdict = null;
  try {
    verdict = existsSync(VERDICT) ? JSON.parse(readFileSync(VERDICT, "utf8")) : null;
  } catch {
    verdict = null;
  }
  // ⚠ In a real cut, step 5 may already have rewritten `surface.json` — the
  // release's own census, which it commits. Nothing else may be uncommitted.
  const why = verdictRefusal(verdict, { head, notBefore: RUN_STARTED, allowDirty: DRY ? [] : ["surface.json"] });
  if (why) {
    fail(
      `the local gate did not pass on ${head.slice(0, 8)}: ${why}`,
      "Nothing is written. Read the gate's own output above. If a step could not run, fix the\n" +
        "  machine rather than the release: run on the host, where WebKitGTK, ezdxf and poppler\n" +
        "  are; `amdr-build` is started automatically if it is merely stopped.",
    );
  }
  if (code !== 0) {
    fail(`the gate exited ${code} although its verdict reads clean`, "Two readings of one run disagree; trust neither.");
  }
  console.log(
    `  gate: ok and COMPLETE at ${head.slice(0, 8)} — ${verdict.passed} passed` +
      `${verdict.rustPassed ? `, rust ${verdict.rustPassed}` : ""}`,
  );
  gateVerdict = verdict;
}

if (DRY) {
  /**
   * ⚠ **"every check passed" was an overclaim** — the gate is skipped under a
   * plain `--dry-run`, so the one check that takes minutes and fails most often
   * is exactly the one a dry run does not do. Saying so here costs a line and
   * stops a green dry run reading as "ready to release".
   */
  console.log(`\nrelease: DRY RUN — every check ABOVE passed. ${from} -> ${to} would be cut.`);
  if (!GATE_ON_DRY) {
    console.log("  ⚠ The local gate was NOT run. Step 7 runs it on a real cut; add --gate to run it here.");
  }
  console.log("  ⚠ The suite on the BUMPED tree (step 8) only runs on a real cut — a dry run writes nothing to test.\n");
  process.exit(0);
}

/* ═══ mutate ═══════════════════════════════════════════════════════════════ */

/**
 * ⛔⛔ **THE RELEASE STAGES AN EXPLICIT LIST AND REFUSES ANYTHING ELSE.**
 *
 * This was `git add -A`, and it was guarded — step 1 refuses on any dirty tree,
 * so by here the only changes should be the release's own. ⚠ **But step 1 is
 * minutes and a full build away from step 9.** In a checkout several sessions
 * write to, a peer committing or editing during steps 2-8 would have their work
 * swept into the release commit AND THE TAG — published, immutable, and not
 * theirs to have shipped. This repository has already swept a peer's uncommitted
 * edit into a commit once.
 *
 * ⚠ It can only ever refuse MORE often than `-A` did: it cannot produce a bad
 * release, only a failed run. That trade is the whole argument — a failed
 * release run costs minutes, a tag containing somebody's half-finished work
 * costs a withdrawal.
 *
 * ⚠ `--porcelain -z` rather than line-splitting: a path with a newline or a
 * quote in it is legal, and the line form quotes and escapes such paths, so a
 * parser that splits on newlines reads one file as two and matches neither
 * against the list. NUL-separated records cannot be misread that way.
 */
const RELEASE_WRITES = [
  "version.json",
  "package.json",
  "src-tauri/tauri.conf.json",
  "src/version.ts",
  // ⛔⛔ `version-sync.mjs` writes this too — its own header line 9 says so —
  // and it was MISSING here. The step-9 guard then refused every release with
  // "files changed during the release that it did not write: src-tauri/Cargo.toml",
  // blaming a peer session for the release's own generated file. Found on the
  // first real cut after the guard landed, 2026-09-14.
  // ⚠ `versionSyncTargets.test.ts` now holds this list equal to what version-sync
  // actually writes, so the two cannot drift apart again.
  "src-tauri/Cargo.toml",
  // ⚠ The LOCKFILE carries the version too. v0.6.0-beta.1 was first tagged with
  // Cargo.toml at 0.6.0 and Cargo.lock at 0.5.0 — silent until a later cargo run.
  "src-tauri/Cargo.lock",
  // ⚠ The Command Register's version stamp — a version-sync target since the
  // Q13 ruling, 2026-10-03, so the release commit carries the new stamp.
  "COMMAND_REGISTER.html",
  "CHANGELOG.md",
  // ⚠ May be UNTRACKED on a first release — the census has never been recorded.
  "surface.json",
];

step(8, "writing");
// ⚠ Taken before the first write, so a bumped tree that fails its own suite can
// be put back exactly — see the end of this step.
const beforeWrites = snapshot(RELEASE_WRITES);
writeFileSync("version.json", JSON.stringify(next, null, 2) + "\n");

/**
 * ⛔⛔ **THE CHANGELOG HEADING IS WRITTEN BEFORE `version-sync` RUNS, AND THE
 * ORDER IS THE WHOLE POINT.** `isReleased` is derived from whether CHANGELOG.md
 * carries a release heading for this version. With the sync running first, the
 * release committed a `version.ts` saying `isReleased: false` beside a changelog
 * saying the opposite — in the SAME COMMIT.
 *
 * ⚠ Three consequences, found on the first real cut, 2026-09-14:
 *   - `npm test` FAILS at the release commit: `version-sync --check` drifts, so
 *     the released tree does not pass its own gate.
 *   - The About box says "Built" rather than "Released" — the exact defect fixed
 *     that morning, re-introduced by ordering rather than by code.
 *   - The beta expiry measures from `builtOn` instead of `releasedOn`.
 *
 * ⚠ A dry run cannot catch this: step 8 does not write, so the changelog never
 * gains its heading and the sync never sees the difference.
 */
const heading = `## ${to} — ${next.releasedOn}`;
writeFileSync(
  "CHANGELOG.md",
  changelog.replace(
    /^## Unreleased\s*$/m,
    `## Unreleased\n\n### Added\n\n### Changed\n\n### Fixed\n\n### Removed\n\n---\n\n${heading}`,
  ),
);
console.log(`  CHANGELOG.md — ${heading}`);

run("node", ["tools/version-sync.mjs"], { quiet: true });
console.log("  version.json + generated targets");

/**
 * ⛔⛔ **THE SUITE ON THE BUMPED TREE — the tree the tag will point at.** The gate
 * at step 7 ran on HEAD; this is the commit after it. On 2026-09-14 the release
 * commit failed its own `npm test` (`version-sync --check` drifted) and nothing
 * ran it. `npm test` rather than the gate: the bump changes version strings and
 * a changelog heading, which the suite reads and the build, oracles and Rust
 * tests do not — see step 7.
 *
 * ⚠ It fails AFTER the writes, so it puts them back: a refused release must not
 * leave a half-released tree for the next run's step 1 to trip over.
 */
step(8, "the suite on the bumped tree");
try {
  run("npm", ["test"], { stdio: "inherit" });
  console.log("  green");
} catch {
  const put = restore(beforeWrites);
  fail(
    "the test suite FAILS on the bumped tree — the release commit would not pass its own gate",
    `Nothing is committed or tagged; put back: ${put.join(", ") || "(nothing had changed)"}.\n` +
      "  Fix it. There is deliberately no way to skip this.",
  );
}

step(9, "commit + tag");

const changedNow = () => {
  const raw = run("git", ["status", "--porcelain", "-z"], { quiet: true });
  const recs = raw.split("\0").filter(Boolean);
  const paths = [];
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    const status = r.slice(0, 2);
    paths.push(r.slice(3));
    // ⚠ A rename/copy record is FOLLOWED by its source path as its own record.
    // Consuming it deliberately: both halves are paths and both must be judged.
    if (status[0] === "R" || status[0] === "C") {
      i += 1;
      if (recs[i] !== undefined) paths.push(recs[i]);
    }
  }
  return paths;
};

const unexpected = changedNow().filter((f) => !RELEASE_WRITES.includes(f));
if (unexpected.length) {
  fail(
    `files changed during the release that it did not write:\n${unexpected
      .slice(0, 8)
      .map((f) => "    " + f)
      .join("\n")}`,
    "⚠ The tree was clean at step 1, so something changed while this ran — most\n" +
      "  likely another session working in the same checkout. Nothing is committed\n" +
      "  and nothing is tagged. Settle the tree and run again.",
  );
}

// ⚠ Only the files this release wrote, named one by one. `--` so a path that
// looks like a flag cannot be read as one.
run("git", ["add", "--", ...RELEASE_WRITES.filter((f) => changedNow().includes(f))], { quiet: true });
run("git", ["commit", "-q", "-m", `release: ${to}`], { quiet: true });
run("git", ["tag", "-a", `v${to}`, "-m", `${to} — ${next.releasedOn}`], { quiet: true });
console.log(`  release: ${to}   tag v${to}`);

/* -- build + audit -------------------------------------------------------- */

if (NO_BUILD) {
  console.log("\n  --no-build: stopping before the bundle.\n");
} else {
  step(10, "build");
  run("npm", ["run", "build"], { stdio: "inherit" });

  /**
   * ⚠⚠ **THE EXCLUSION AUDIT RUNS HERE, NOT AT STEP 2, BECAUSE HERE THERE IS A
   * BUNDLE.**
   *
   * Step 2 asks whether the GENERATED files are current, which needs no build.
   * `notices.config.json` also excludes packages from the notices screen on the
   * grounds that they never reach `dist/` — `sharp` and its LGPL-3.0 libvips
   * binaries among them — and that claim can only be tested against a bundle.
   *
   * Checking it at step 2 meant checking it against whatever `dist/` happened
   * to be lying around, or against none at all, in which case it passed by
   * having nothing to look at. Both halves are now run where each can answer.
   */
  step(10, "notices exclusions, against the bundle just built");
  try {
    // ⚠ Where cargo runs — see `runNotices`, which step 2 uses too.
    runNotices(["--check", "--require-bundle"]);
    console.log("  every exclusion still holds");
  } catch (e) {
    console.error((e.stdout || e.stderr || "").toString());
    fail(
      "an exclusion from the third-party notices no longer holds",
      "A package excluded from the notices screen is in the bundle, or the claim could not\n" +
        "  be tested. Shipping it means shipping software with no notice for it.",
    );
  }

  step(10, "bundle audit");
  try {
    run("node", ["tools/bundle-audit.mjs"], { quiet: true });
    console.log("  clean");
  } catch (e) {
    // ⚠ AFTER the build and BEFORE anything is published: this is the last point
    // at which a bundle carrying something it should not can still be stopped.
    console.error((e.stdout || e.stderr || "").toString());
    fail("the bundle audit failed", "The tag is cut but nothing is published. Fix, then `git tag -d` and re-run.");
  }
  if (!DRY && gateVerdict) {
    // Step 10's `npm run build` runs `version-sync.mjs`, which rewrites `src/version.ts`
    // with the newly-created release commit hash. Restore that generated file so
    // `gate-verdict.json` carries forward cleanly to the tagged commit.
    const residual = changedNow();
    if (residual.length === 1 && residual[0] === "src/version.ts") {
      run("git", ["checkout", "--", "src/version.ts"], { quiet: true });
    }
  }
  if (!DRY && gateVerdict && changedNow().length === 0) {
    const releaseHead = run("git", ["rev-parse", "HEAD"], { quiet: true }).trim();
    writeFileSync(
      VERDICT,
      `${JSON.stringify(
        {
          ...gateVerdict,
          commit: releaseHead,
          dirty: false,
          dirtyPaths: [],
          carriedFrom: head,
          carriedAt: new Date().toISOString(),
        },
        null,
        2,
      )}\n`,
    );
    console.log(`  ${VERDICT}: carried to ${releaseHead.slice(0, 8)} (built, notices clean, bundle clean)`);
  }
}

/* ═══ done ═════════════════════════════════════════════════════════════════ */

/**
 * ⚠⚠ **Since 2026-10-27 a release is PUBLISHED FROM THE PUBLIC REPOSITORY.** The tag cut here
 * is the private repository's; the public one has no history, so the release is the snapshot
 * of this commit, pushed there and tagged there, and the tag push is what builds and
 * publishes Linux, macOS (unsigned `aarch64` + `x64` with updater signature) and Windows
 * (`linux.yml`, `macos.yml`, `windows.yml`). Signed macOS builds go to the Mac App Store
 * separately. The order and the commands are in `docs/internal/RELEASE.md`; this prints the
 * outline so the last line of a cut says it.
 */
console.log(`\nrelease: ${to} is tagged and built, and NOTHING IS PUBLISHED YET.\n`);
console.log("  next (docs/internal/RELEASE.md has the commands):");
console.log(`    git push && git push origin v${to}           the private repository`);
console.log(`    node tools/publicSnapshot.mjs <this commit>   the clean copy, built and checked`);
console.log("    push the copy to github.com/amalgative/Draft main, and wait for its gate to go green");
console.log(`    tag that commit v${to} there and push the tag  CI builds and publishes Linux, macOS and Windows`);
console.log("    Mac App Store: signed macOS builds are submitted separately");
console.log("");
console.log("  ⚠ Publishing is deliberately a separate step. A tag can be deleted;");
console.log("    an artifact somebody has already downloaded cannot.\n");
