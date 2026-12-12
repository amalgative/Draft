// ⚠⚠ A DEVELOPMENT TOOL. It writes an acceptance record into the app's config
// directory so a driving session does not have to click through the EULA on
// every fresh profile.
//
// ⚠⚠ IT CHANGES NO APPLICATION CODE, AND THAT IS THE POINT. The request was
// for test builds with the gate turned off. This is deliberately NOT that:
//
//   - `src/licensing/` is VENDORED from amalgative-support and says DO NOT EDIT
//     HERE. A bypass there would drift from the shared library and break the
//     sync check, and it would land in Redline, Sequence and Record too.
//   - A Draft-side build flag would mean a build that skips a legal gate exists
//     at all, and a thing that exists can ship by accident.
//
//   ⚠ So the gate is untouched and behaves for a developer exactly as it does
//   for a user. What changes is that the profile it reads has already been
//   accepted — the same state a user's machine is in after their first launch.
//
// ⚠⚠ THE RECORD IS BUILT BY THE APP'S OWN `makeAcceptance`, NEVER BY HAND.
// A hand-written record is a second implementation of the acceptance format:
// it would agree on the day it was written and drift the first time the shape
// changed, and it would do so silently because nothing compares the two. This
// imports the same function the real gate calls, against the same vendored
// EULA, so a seeded profile is byte-shaped like a genuine one.
//
// Usage:
//   node --import tsx tools/seedLicence.mjs            # seed
//   node --import tsx tools/seedLicence.mjs --check    # report, write nothing
//   node --import tsx tools/seedLicence.mjs --clear    # remove it again
//   node --import tsx tools/seedLicence.mjs --force    # replace a real record
//   node --import tsx tools/seedLicence.mjs --browser  # the BROWSER profile
//   node --import tsx tools/seedLicence.mjs --browser --clear
//
// ⚠⚠ `--browser` EXISTS BECAUSE THE DESKTOP SEED DOES NOT COVER `npm run dev`.
// The browser build has no Tauri runtime, so `draftHost` keeps acceptance in
// `localStorage` instead of the config file this tool writes — a driving session
// that seeded the desktop profile still meets the gate in the browser, and the
// obvious workaround is to hand-copy a record between the two. That is a second
// implementation of the acceptance format by another name.
//
// ⚠ Node cannot write another process's `localStorage`, so this mode PRINTS the
// one-liner to paste into the dev tools console rather than pretending to write
// it. The record in it is built by the app's own `makeAcceptance`, exactly as the
// desktop one is — the transport is manual, the record is not hand-made.
//
// ⚠ `--clear` exists so the gate can be SEEN. A developer who has seeded and
// never un-seeded has no way to check the first-run experience still works,
// which is the thing this tool makes easy to stop testing.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, platform } from "node:os";
import { join } from "node:path";
import { EULA } from "../src/licensing/eula.ts";
import { makeAcceptance } from "../src/licensing/core/acceptance.ts";

const IDENTIFIER = "com.amalgative.draft";

/**
 * ⚠ Mirrors Tauri's `app_config_dir` for each platform. This IS a second
 * implementation of a path Tauri computes, and it is the one thing here that
 * could drift — so `--check` prints the path it chose, and a developer who
 * sees the gate anyway should compare it against Help ▸ About, which shows the
 * real one from `license_path`.
 */
function configDir() {
  const home = homedir();
  switch (platform()) {
    case "linux":
      return join(process.env.XDG_CONFIG_HOME || join(home, ".config"), IDENTIFIER);
    case "darwin":
      return join(home, "Library", "Application Support", IDENTIFIER);
    case "win32":
      return join(process.env.APPDATA || join(home, "AppData", "Roaming"), IDENTIFIER);
    default:
      throw new Error(`unsupported platform: ${platform()}`);
  }
}

const dir = configDir();
const file = join(dir, "license.json");

const mode = process.argv.includes("--clear")
  ? "clear"
  : process.argv.includes("--check")
    ? "check"
    : "seed";

// ⚠ The build info the record is stamped with. `canonical` and `platform` are
// what a real acceptance carries; they are development values here and say so,
// so a seeded record is identifiable as one rather than passing for a user's.
const build = {
  product: "Amalgative Draft",
  display: "0.5.0 B1",
  full: "0.5.0-beta.1",
  canonical: "0.5.0-beta.1",
  channel: "beta",
  releasedOnMs: Date.parse("2026-08-18T00:00:00Z"),
  releasedOn: "2026-08-18",
  platform: `${platform()} (seeded by tools/seedLicence.mjs)`,
};

/**
 * ⚠⚠ READ THE KEY OUT OF THE SOURCE, NEVER RESTATE IT. `draftHost.ts` does not
 * export `LS_KEY`, and writing "amalgative-draft-license" here would be a second
 * copy of a literal that only one side of the app would ever update — the same
 * drift `configDir()` above is exposed to, which is why that one prints its
 * answer for checking.
 *
 * ⚠ This cannot drift silently: if the declaration moves or is renamed, the match
 * fails and the tool STOPS. An absent key is the one failure that must not seed a
 * profile the app will never read.
 */
function browserKey() {
  const host = new URL("../src/licensing/draftHost.ts", import.meta.url);
  const found = readFileSync(host, "utf8").match(/const LS_KEY = "([^"]+)"/);
  if (!found) {
    throw new Error(
      "could not find `const LS_KEY` in src/licensing/draftHost.ts \u2014 the browser " +
        "storage key has moved or been renamed. Fix this tool rather than guessing it.",
    );
  }
  return found[1];
}

if (process.argv.includes("--browser")) {
  const key = browserKey();
  if (mode === "clear") {
    console.log(`localStorage.removeItem(${JSON.stringify(key)})`);
    console.log("");
    console.log("⚠ Paste that into the dev tools console and reload. The gate returns.");
    process.exit(0);
  }
  if (mode === "check") {
    console.log(`JSON.parse(localStorage.getItem(${JSON.stringify(key)}) ?? "null")?.acceptance`);
    console.log("");
    console.log("⚠ Paste that into the dev tools console. `undefined` or null means the");
    console.log("  gate will show. This tool cannot read another process's storage, so");
    console.log("  unlike the desktop --check it asks the question rather than answering it.");
    process.exit(0);
  }
  // ⚠ The SAME payload the desktop path writes. `draftHost.save` stores the json
  // string verbatim, so the two profiles hold byte-identical records and neither
  // is a reinterpretation of the other.
  const seeded = makeAcceptance(EULA, build, { name: "Development seed", email: null }, Date.now());
  const json = JSON.stringify({ schema: 1, acceptance: seeded });
  console.log(`localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(json)})`);
  console.log("");
  console.log(`key:    ${key}`);
  console.log(`eula:   ${seeded.eulaId} ${seeded.eulaVersion}`);
  console.log(`sha256: ${seeded.sha256}`);
  console.log("");
  console.log("⚠ Paste that into the dev tools console on the app's own origin and");
  console.log("  reload. The gate is UNCHANGED — this profile is simply already accepted.");
  console.log("⚠ Run with --browser --clear to see the first-run experience again.");
  process.exit(0);
}

if (mode === "check") {
  console.log(`licence file: ${file}`);
  if (!existsSync(file)) {
    console.log("state:        ABSENT — the gate will show on next launch");
    process.exit(0);
  }
  const state = JSON.parse(readFileSync(file, "utf8"));
  const a = state.acceptance;
  if (!a) {
    console.log("state:        present, but NOT accepted — the gate will show");
    process.exit(0);
  }
  // ⚠ Acceptance is recorded against the EULA's sha256, not its version. If the
  // agreement text changes, a stale record stops satisfying the gate — which is
  // the gate working, and is what a developer seeing it again should check
  // first rather than assuming this tool broke.
  const stale = a.sha256 !== EULA.sha256;
  console.log(`state:        accepted ${new Date(a.acceptedAtMs).toISOString()}`);
  console.log(`eula:         ${a.eulaId} ${a.eulaVersion}`);
  console.log(`sha256:       ${stale ? "STALE — the agreement text has changed since" : "matches the shipped EULA"}`);
  process.exit(0);
}

if (mode === "clear") {
  if (!existsSync(file)) {
    console.log(`nothing to clear at ${file}`);
    process.exit(0);
  }
  rmSync(file);
  console.log(`cleared ${file}`);
  console.log("the gate will show on the next launch, as it does for a new user");
  process.exit(0);
}

/**
 * ⚠⚠ NEVER OVERWRITE A REAL ACCEPTANCE. Added after this tool did exactly that:
 * the profile it was first run against had been accepted by hand on 2026-09-04,
 * with whatever name was typed, and the seed replaced it with "Development seed".
 *
 * Nothing broke — the gate stayed satisfied and the sha256 still matched — and
 * that is the point. A destructive write whose damage is invisible is the one
 * nobody notices, and the record it destroyed is the only evidence of who
 * agreed to the terms and when.
 *
 * ⚠ --force exists because a STALE record must be replaceable, but it is opt-in
 * so the destructive case is always chosen rather than defaulted into.
 */
if (existsSync(file) && !process.argv.includes("--force")) {
  const existing = JSON.parse(readFileSync(file, "utf8"));
  const a = existing?.acceptance;
  if (a?.sha256 === EULA.sha256) {
    console.log(`${file} already carries a valid acceptance:`);
    console.log(`  accepted ${new Date(a.acceptedAtMs).toISOString()}`);
    console.log(`  by       ${a.acceptedByName ?? "(no name given)"}`);
    console.log("");
    console.log("⚠ NOT overwriting it — the gate is already satisfied, so there is");
    console.log("  nothing to seed. Use --force only if you mean to replace a real");
    console.log("  record, or --clear to remove it and see the gate again.");
    process.exit(0);
  }
}

const record = makeAcceptance(
  EULA,
  build,
  { name: "Development seed", email: null },
  Date.now(),
);

mkdirSync(dir, { recursive: true });
writeFileSync(file, JSON.stringify({ schema: 1, acceptance: record }, null, 2) + "\n");

console.log(`seeded ${file}`);
console.log(`eula:   ${record.eulaId} ${record.eulaVersion}`);
console.log(`sha256: ${record.sha256}`);
console.log("");
console.log("⚠ The gate is UNCHANGED. This profile is now in the state a user's");
console.log("  machine is in after their first launch — nothing more.");
console.log("⚠ Run with --clear to see the first-run experience again.");
