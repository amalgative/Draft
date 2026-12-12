#!/usr/bin/env node
/**
 * version-sync - one source of truth for what build this is.
 *
 * `version.json` is authoritative. Everything else is GENERATED from it:
 *
 *   package.json          version  -> full canonical  ("0.5.0-beta.1")
 *   src-tauri/tauri.conf.json      -> numeric only    ("0.5.0")
 *   src-tauri/Cargo.toml           -> numeric only    ("0.5.0")
 *   src/version.ts                 -> the constant the app reads
 *   COMMAND_REGISTER.html          -> its title-block stamp ("0.5.0 B1")
 *
 * WHY the bundle version is numeric-only: Windows MSI ProductVersion takes
 * numeric fields only and macOS CFBundleShortVersionString is happiest that way.
 * Tauri's config schema does not reject a prerelease string - the BUNDLER is
 * where it would fail, which is the worst moment to find out. The channel and
 * counter live in version.ts instead; the app knows it is beta 1, the installer
 * does not need to.
 *
 * WHY `releasedOn` is load-bearing: entitlement is gated on a build's RELEASE
 * DATE, not its version number (`entitledToVersion`). Backdate it and you hand
 * out free upgrades; post-date it and you cut off paying customers.
 *
 * Usage:  node tools/version-sync.mjs [--check]
 * Exit:   0 in sync (or written) | 1 drifted (--check) or malformed input
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
// ⚠ ONE definition of the version strings — see tools/versionStrings.mjs for
// what having three cost.
import { canonicalOf, counterOf, displayOf } from "./versionStrings.mjs";
import { isReleasedIn, builtOnToday } from "./releaseFacts.mjs";
import { stampRegister } from "./registerStamp.mjs";
import { updaterEndpoint } from "./releaseLayout.mjs";
import { execSync } from "node:child_process";

const CHECK = process.argv.includes("--check");
const SRC = "version.json";

if (!existsSync(SRC)) {
  console.error(`version-sync: no ${SRC} in ${process.cwd()}`);
  process.exit(1);
}
const v = JSON.parse(readFileSync(SRC, "utf8"));

/* -- validate ------------------------------------------------------------- */
const CHANNELS = ["dev", "beta", "rc", "release"];
const problems = [];
if (!/^\d+\.\d+\.\d+$/.test(v.version ?? "")) problems.push(`version must be X.Y.Z, got ${JSON.stringify(v.version)}`);
if (!CHANNELS.includes(v.channel)) problems.push(`channel must be one of ${CHANNELS.join(" | ")}, got ${JSON.stringify(v.channel)}`);
if (!/^\d{4}-\d{2}-\d{2}$/.test(v.releasedOn ?? "")) problems.push(`releasedOn must be YYYY-MM-DD, got ${JSON.stringify(v.releasedOn)}`);
const releasedOnMs = Date.parse(`${v.releasedOn}T00:00:00Z`);
if (Number.isNaN(releasedOnMs)) problems.push(`releasedOn is not a real date: ${v.releasedOn}`);
// A future release date would grant update entitlement nobody has paid for.
if (releasedOnMs > Date.now() + 86_400_000) problems.push(`releasedOn ${v.releasedOn} is in the future - see versioning.md section 7`);

/**
 * ⚠⚠⚠ **EVERY FIELD THAT REACHES GENERATED CODE IS VALIDATED, and three of
 * them were not.**
 *
 * `betaWave`, `expiryDays` and `counter` are interpolated RAW into
 * `src/version.ts`. A string there does not fail here — it produces TypeScript
 * that cannot parse:
 *
 *     "expiryDays": "120 days"   ->   expiryDays: 120 days,
 *
 * Measured, in a fixture: the run reports `wrote 1 file(s)` and exits 0, and
 * the damage surfaces later as a `tsc` error inside GENERATED code, which is
 * the worst place to start reading. `npm test` runs this first, so the whole
 * suite fails at a syntax error nobody wrote.
 *
 * ⚠ `counter` is worse in one way: `Number("x")` is NaN, so a bad value makes
 * the canonical version `0.5.0-beta.NaN` — a string that flows into the tag,
 * the bundle name and the immutable publish path without ever looking wrong
 * enough to stop.
 */
const isCount = (x) => x === undefined || x === null || (typeof x === "number" && Number.isFinite(x));
if (!isCount(v.betaWave)) problems.push(`betaWave must be a number or null, got ${JSON.stringify(v.betaWave)} - it is interpolated straight into src/version.ts`);
if (!isCount(v.expiryDays)) problems.push(`expiryDays must be a number or null, got ${JSON.stringify(v.expiryDays)} - it is interpolated straight into src/version.ts`);

/**
 * ⛔⛔ **AN OMITTED EXPIRY AND A DECIDED ONE WERE THE SAME BUILD.**
 *
 * `expiryDays: ${v.expiryDays ?? "null"}` turns BOTH an absent key and an
 * explicit `null` into `expiryDays: null`, and `EXPIRES_AT_MS` is then `null`,
 * which never elapses. Measured in a fixture: a beta with no `expiryDays` line
 * at all exits 0 and generates output byte-identical to one that says `null`.
 *
 * So a beta that never expires was one forgotten line away, and nothing
 * downstream could tell it from somebody deciding that on purpose. `null` is
 * still legal and still means never — **the difference this restores is that
 * somebody had to write it.** `Number.isFinite` above already refuses the other
 * silent route (`1e999` parses to Infinity, generates a valid literal, compiles,
 * and makes the expiry infinite).
 *
 * ⚠ A release has no expiry to state, so this asks only of the channels that
 * are supposed to run out.
 */
if (v.channel !== "release" && !("expiryDays" in v))
  problems.push(
    `expiryDays is missing and this is a ${v.channel} build - an absent key generates the same "expiryDays: null" as a deliberate one, so the build NEVER EXPIRES and nothing says so. Write a number, or write null to mean never on purpose.`,
  );

/**
 * ⛔ **THE MIRROR: A BUILD THAT IS ALREADY EXPIRED WHEN IT IS MADE.**
 *
 * `0`, a negative and a fraction are all finite, so `isCount` accepts them, and
 * `basis + days * 86_400_000` then lands at or before the build date. Every copy
 * is dead on arrival.
 *
 * ⚠⚠ This was first left open on the grounds that it fails LOUDLY — and that
 * reasoning did not survive asking *loudly to whom*. Nothing here fails: the
 * generator exits 0, tsc passes, the artefacts sign, the publish completes. The
 * noise happens at RUN time, on a tester's machine, **after the irreversible
 * step**. A failure is only self-correcting if the person who sees it is the
 * person who can still stop it.
 *
 * ⚠ Days, not hours — a fraction is refused rather than rounded, because
 * `expiryDays: 0.5` is much more likely to be a typo than a half-day policy.
 */
if (typeof v.expiryDays === "number" && !(Number.isInteger(v.expiryDays) && v.expiryDays > 0))
  problems.push(
    `expiryDays must be a whole number of days greater than zero, got ${JSON.stringify(v.expiryDays)} - 0, a negative or a fraction makes a build that is ALREADY EXPIRED the day it is made, and nothing fails until a tester runs it`,
  );
if (v.counter !== undefined && !Number.isInteger(Number(v.counter)))
  problems.push(`counter must be a whole number, got ${JSON.stringify(v.counter)} - a NaN here becomes "0.5.0-beta.NaN" in the tag and the publish path`);

if (problems.length) {
  console.error(`version-sync: ${SRC} is malformed\n  - ${problems.join("\n  - ")}`);
  process.exit(1);
}

/* -- derive --------------------------------------------------------------- */
const counter = counterOf(v);
const canonical = canonicalOf(v);
const display = displayOf(v);

const git = (cmd, fallback) => {
  try {
    return execSync(cmd, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return fallback;
  }
};
const commit = git("git rev-parse --short HEAD", "unknown");
const dirty = git("git status --porcelain", "") !== "";

const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const product = conf.productName;
/**
 * ⛔⛔ **IS THIS VERSION ACTUALLY RELEASED?** `releasedOn` is a PLACEHOLDER until
 * `release.mjs` stamps it, and a placeholder is indistinguishable from a real
 * date by looking at it. The CHANGELOG is the one artefact that knows: a release
 * writes `## <canonical> — <date>` at `release.mjs:360`, and before that the
 * version lives under `## Unreleased`.
 *
 * ⚠ The CHANGELOG rather than a git tag, because a CI clone is SHALLOW and has no
 * tags — a tag lookup would answer "unreleased" for every released build built in
 * CI, which is the wrong answer in the direction nobody would notice.
 *
 * ⚠ Ordering inside a release run: this executes at `release.mjs:357`, BEFORE the
 * heading is written at `:360`, so a release's own intermediate build sees
 * `false`. The bundle is produced afterwards by `npm run tauri build`, which runs
 * this again with the heading in place — so the ARTEFACT is right and only the
 * transient is not.
 */
const changelog = existsSync("CHANGELOG.md") ? readFileSync("CHANGELOG.md", "utf8") : "";
// ⚠ The rule lives in `releaseFacts.mjs`, shared with `publish.mjs`. Two copies
// of it is how Draft, Redline and Sequence diverged in the first place.
const isReleased = isReleasedIn(changelog, { canonical, display });

/**
 * ⚠ The date this build was MADE, not the date the version was released. With
 * `beforeBuildCommand` running this script (decided 2026-09-14) it is accurate at
 * bundle time rather than whenever someone last ran the sync by hand.
 */
const builtOn = builtOnToday();

/**
 * ⛔ **An unreleased build says "built", not its placeholder `releasedOn`.** This
 * string is what the About box labels "copy this line" for a bug report, and on
 * 2026-09-14 it read `(c1c6bfc+, 2026-08-18)` for builds made weeks after that
 * date from a commit 1,139 newer.
 */
const full = isReleased
  ? `${product} ${display} (${commit}${dirty ? "+" : ""}, ${v.releasedOn})`
  : `${product} ${display} (${commit}${dirty ? "+" : ""}, built ${builtOn})`;

/* -- render targets ------------------------------------------------------- */
const versionTs = `// GENERATED by tools/version-sync.mjs from version.json - do not edit.
// Run \`npm run version:sync\` after changing version.json.
//
// ⚠⚠ THIS FILE IS REWRITTEN BY EVERY \`npm run tauri build\`, because
// \`beforeBuildCommand\` runs version:sync first (ruled 2026-09-14).
// So \`git status\` showing src/version.ts modified after a build IS THE FEATURE
// WORKING, not something you did. Do not "fix" it by taking the sync back out.
//
// ⛔ WHY: nothing used to regenerate this on the ordinary build path -
// \`tauri build\` runs \`npm run build\` = \`tsc && vite build\`, and neither
// touches it. The committed values shipped instead. On 2026-09-14 that meant
// every AppImage carried commit c1c6bfc - 1,139 commits behind HEAD - with
// dirty: true and a releasedOn 27 days stale, inside \`full\`, which is the
// string the About box labels "copy this line" for a bug report.
//
// ⚠ \`commit\` here always names this file's PARENT commit, never the commit
// containing it: a commit cannot hold its own hash. The BUILT artefact is
// correct because the sync runs against the already-committed tree; the
// committed copy trails by one. That asymmetry is unavoidable, not a bug.

export type Channel = "dev" | "beta" | "rc" | "release";

export const VERSION = {
  product: ${JSON.stringify(product)},
  /** Numeric only - what the OS installer sees. */
  version: ${JSON.stringify(v.version)},
  channel: ${JSON.stringify(v.channel)} as Channel,
  counter: ${counter},
  /** Sorts correctly, feeds tooling: "0.5.0-beta.1". */
  canonical: ${JSON.stringify(canonical)},
  /** What a human quotes: "0.5.0 B1". */
  display: ${JSON.stringify(display)},
  /** Bug reports. A trailing + on the commit means the tree was dirty. */
  full: ${JSON.stringify(full)},
  commit: ${JSON.stringify(commit)},
  dirty: ${dirty},
  /** Release date, epoch ms. Gates update entitlement - see versioning.md. */
  releasedOnMs: ${releasedOnMs},
  releasedOn: ${JSON.stringify(v.releasedOn)},
  /** The day this build was made. Accurate because the build regenerates this. */
  builtOn: ${JSON.stringify(builtOn)},
  /**
   * Whether CHANGELOG.md carries a release heading for this exact version.
   * FALSE means \`releasedOn\` is still a placeholder and must not be shown as
   * a release date - see the About dialog.
   */
  isReleased: ${JSON.stringify(isReleased)},
  betaWave: ${v.betaWave ?? "null"},
  /**
   * Beta builds stop this many days after the date they became available.
   * null = never. ⚠ "became available", NOT \`releasedOn\` - see EXPIRES_AT_MS.
   */
  expiryDays: ${v.expiryDays ?? "null"},
} as const;

/**
 * When this build stops running, epoch ms, or null if it never does.
 *
 * ⚠⚠ **Measured from \`builtOn\` when \`isReleased\` is FALSE**, and that is the
 * whole point of this expression. \`releasedOn\` is a PLACEHOLDER until
 * \`release.mjs\` cuts, so starting a 120-day clock on it charges a build for
 * time before it existed.
 *
 * ⛔ Measured 2026-09-14: the builds published to dl.amalgative.com that day
 * carried the placeholder 2026-08-18 and expired 2026-12-16 - **93 days, not
 * 120.** \`version.json\`'s own comment predicted it; nothing enforced it.
 *
 * ⚠ The note beside \`isReleased\` said the placeholder "must not be SHOWN as a
 * release date - see the About dialog", and the About dialog was duly fixed that
 * morning. **This consumer does not show it, it does ARITHMETIC on it**, which is
 * worse and which the note did not cover. A rule written about one consumer does
 * not reach the others.
 */
export const EXPIRES_AT_MS: number | null =
  VERSION.expiryDays === null
    ? null
    : (VERSION.isReleased ? VERSION.releasedOnMs : Date.parse(VERSION.builtOn + "T00:00:00Z")) +
      VERSION.expiryDays * 86_400_000;
`;

const targets = [];

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
if (pkg.version !== canonical) {
  pkg.version = canonical;
  targets.push(["package.json", JSON.stringify(pkg, null, 2) + "\n"]);
}

/**
 * The window title carries the version on every channel EXCEPT release.
 *
 * A beta tester's screenshot is often the whole bug report, and a title bar
 * reading "Amalgative Draft 0.5.0 B1" answers "which build?" without anyone
 * having to ask. A shipped product with a version in its title bar looks
 * unfinished, so `release` gets the bare product name back.
 */
const wantTitle = v.channel === "release" ? product : `${product} ${display}`;
const win = conf.app?.windows?.[0];

/**
 * The updater endpoint, DERIVED rather than written down.
 *
 * ⚠⚠ **The channel appears in the feed's address, and it must not be a second
 * copy of `version.json`'s.** `publish.mjs` writes each channel's feed into its
 * own release, `feed-<channel>`; if the app's endpoint carried its own literal
 * `beta`, a graduation to `release` would move the file and leave every
 * installed build polling the old address — **checking for updates successfully,
 * forever, against a manifest nobody writes any more.** Nothing would look
 * wrong at either end.
 *
 * ⚠ ONE definition, `updaterEndpoint` in `releaseLayout.mjs`, which `publish.mjs`'s
 * addresses come from too. Until 2026-10-27 the endpoint was dl.amalgative.com's and
 * was spelled out here; the move to GitHub Releases made it the repository's.
 * ⚠ `{{target}}` and `{{arch}}` are Tauri's, substituted by the client, and they
 * produce exactly `publish.mjs`'s target names (`linux-x86_64`). `updaterConfig.test.ts`
 * compares the two so the pair cannot drift.
 */
const wantEndpoint = updaterEndpoint(v.channel);
const updater = conf.plugins?.updater;
/**
 * ⚠⚠⚠ **THE WHOLE LIST, NOT `endpoints[0]` — and it was `endpoints[0]`.**
 *
 * Tauri's updater tries EVERY endpoint in order. Checking only the first means
 * a second one survives untouched: `--check` reports *"in sync"* with
 * `["https://github.com/…/feed-beta/…", "http://192.0.2.7:8788/…"]` sitting in the
 * config. Measured in a fixture — one endpoint is in sync, adding a second
 * insecure one is still "in sync".
 *
 * ⚠ This is not hypothetical plumbing. `update-proof.mjs` deliberately rewrites
 * this endpoint to `http://localhost:8788/…` to run the W2 proof, and its
 * `restore` step is what puts it back. A restore that left two entries would
 * leave a build that polls an attacker-rewritable path, and every check in the
 * repository would go on passing.
 */
const endpointDrifted =
  updater && (updater.endpoints?.length !== 1 || updater.endpoints[0] !== wantEndpoint);

if (conf.version !== v.version || (win && win.title !== wantTitle) || endpointDrifted) {
  conf.version = v.version;
  if (win) win.title = wantTitle;
  if (updater) updater.endpoints = [wantEndpoint];
  targets.push(["src-tauri/tauri.conf.json", JSON.stringify(conf, null, 2) + "\n"]);
}

const cargoPath = "src-tauri/Cargo.toml";
const cargo = readFileSync(cargoPath, "utf8");
const cargoNew = cargo.replace(/^(version\s*=\s*)"[^"]*"/m, `$1"${v.version}"`);
if (cargoNew !== cargo) targets.push([cargoPath, cargoNew]);

/**
 * ⛔⛔ **THE LOCKFILE CARRIES THE VERSION TOO, and nothing updated it.** The first
 * `v0.6.0-beta.1` tag had `Cargo.toml` at 0.6.0 and `Cargo.lock` at 0.5.0 — an
 * inconsistent pair in the released tree. The next `cargo` run rewrites the lock,
 * so the mismatch surfaces as a dirty tree at some unrelated later moment.
 * ⚠ Scoped to THIS package's block: a blanket replace would rewrite every
 * dependency's version, the same edit applied to hundreds of wrong places.
 */
const cargoLockPath = "src-tauri/Cargo.lock";
if (existsSync(cargoLockPath)) {
  const lock = readFileSync(cargoLockPath, "utf8");
  const lockNew = lock.replace(
    /(\[\[package\]\]\s*\nname = "amalgative-draft"\s*\nversion = )"[^"]*"/,
    `$1"${v.version}"`,
  );
  if (lockNew !== lock) targets.push([cargoLockPath, lockNew]);
}

/**
 * ⛔ **THE COMMAND REGISTER'S STAMP.** `COMMAND_REGISTER.html` names the build it
 * was measured against, and it said 0.6.3 B for weeks after 0.6.5 shipped:
 * nothing derived it. Decided 2026-10-03 (REVIEW_SWEEP_2026-10-02 Q13): it is a
 * version-sync target, and `release.mjs` stages it with the rest.
 *
 * ⚠ A register with no findable stamp is REFUSED, not skipped — see
 * `registerStamp.mjs`. Absent file is skipped (fixtures, other checkouts).
 */
const registerPath = "COMMAND_REGISTER.html";
if (existsSync(registerPath)) {
  const html = readFileSync(registerPath, "utf8");
  let stamped;
  try {
    stamped = stampRegister(html, v);
  } catch (e) {
    console.error(`version-sync: ${e.message}`);
    process.exit(1);
  }
  if (stamped !== html) targets.push([registerPath, stamped]);
}

const tsPath = "src/version.ts";
if (!existsSync(tsPath) || readFileSync(tsPath, "utf8") !== versionTs) targets.push([tsPath, versionTs]);

/* -- apply or report ------------------------------------------------------ */
if (CHECK) {
  // The commit hash and dirty flag move on every commit, so version.ts is
  // compared on everything EXCEPT those - otherwise `--check` would fail on
  // every clean checkout and get switched off.
  // ⚠ `builtOn` joins this list for the reason the others are on it: it moves on
  // its own — daily — so comparing it would fail `--check` every morning and the
  // check would get switched off. `isReleased` is NOT exempt: it changes only
  // when a release happens, and a drift there is real news.
  // ⚠⚠ ANCHORED TO A WHOLE LINE, and it must stay that way. These patterns ran
  // unanchored and without /g, so the FIRST match won — and `src/version.ts`
  // carries a prose line ABOVE the fields that names one of them. The exclusion
  // was spent on the comment, the real field survived into the comparison, and
  // `--check` then passed only in a tree whose state happened to match the
  // committed stamp. A CLEAN checkout failed at step 1 — which is every
  // Dev-adjacent verification worktree, i.e. exactly the trees a push is gated
  // on. The main checkout passed throughout because `surface.json` leaves it
  // permanently modified.
  // ⛔ Do not relax the anchors to "make it simpler": prose can contain a field
  // name, a whole indented line cannot. And do not describe the failure using a
  // literal field-and-value pair anywhere in `src/version.ts` — that is the bug.
  const stable = (s) =>
    s
      .replace(/^\s*commit: "[^"]*",?\s*$/m, "")
      .replace(/^\s*dirty: (true|false),?\s*$/m, "")
      .replace(/^\s*full: "[^"]*",?\s*$/m, "")
      .replace(/^\s*builtOn: "[^"]*",?\s*$/m, "");
  const drifted = targets.filter(([p, body]) =>
    p !== tsPath ? true : !existsSync(p) || stable(readFileSync(p, "utf8")) !== stable(body),
  );
  if (!drifted.length) {
    console.log(`version-sync: in sync - ${product} ${display} (${canonical})`);
    process.exit(0);
  }
  console.error(`\nversion-sync: DRIFTED from ${SRC} (${canonical})\n`);
  for (const [p] of drifted) console.error(`  * ${p}`);
  console.error(`\nRun: npm run version:sync\n`);
  process.exit(1);
}

for (const [p, body] of targets) writeFileSync(p, body);
console.log(
  targets.length
    ? `version-sync: wrote ${targets.length} file(s) - ${product} ${display} (${canonical})`
    : `version-sync: already in sync - ${product} ${display} (${canonical})`,
);
