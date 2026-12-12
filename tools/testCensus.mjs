#!/usr/bin/env node
/**
 * ⚠⚠ **A GREEN SUITE CANNOT SEE A TEST THAT NO LONGER EXISTS.**
 *
 * On 2026-09-04 `bsplineOracle.test.ts` — Draft's comparison against **geomdl**,
 * an independent Python NURBS library — was overwritten by a `cat >` that reused
 * its name. Fifteen tests vanished. The suite was green before and green after,
 * because the file that replaced it also passed, and `git add -A` committed it.
 *
 * It was found by chasing a total that moved 7288 -> 7278 while five tests had
 * been ADDED. Nothing else would have said so.
 *
 * ⚠ `gate.yml` forbids pinning a test COUNT, and is right about its reason:
 * `versionDrift` skips when a sibling checkout is absent, so a bare clone runs
 * fewer. **That objection does not apply to DECLARED counts, and this was
 * measured rather than argued**: a skipped test still appears in vitest's JSON
 * with status `pending`, and this workstation and a bare clone both report 7294
 * declared across 532 files — zero files differ. So the census counts what is
 * DECLARED, never what ran.
 *
 * ⚠⚠ Per FILE, and a FLOOR rather than an equality:
 *
 *   - per file, because a floor on the total passes "two added, one deleted" —
 *     the geometry-kernel session's own objection to their first version;
 *   - a floor rather than exact, because 532 files churning on every added test
 *     is friction that gets the check disabled. Losing tests is the failure;
 *     gaining them is the work.
 *
 * ⚠ What it does NOT catch, stated rather than left to be discovered: replacing
 * a file's fifteen tests with sixteen DIFFERENT ones. That is a rewrite, not an
 * accident, and no count can tell them apart.
 *
 * ⚠⚠ **THE ONE PLACE A DECLARED COUNT DOES DEPEND ON THE MACHINE (2026-10-10).**
 * The real-drawing extracts moved out of the repository to the private root
 * (`src/testing/privateRoot.ts`). Without that root, `describePrivate` declares ONE
 * skipped test in place of a suite's body, because the body cannot even be
 * COLLECTED without the files — so a clone without the root declares fewer. A
 * file is excused for that, and only that, when the run itself shows one of those
 * placeholders in it: a skipped test whose title carries `SKIPPED: private fixtures
 * absent`. **Where the root is present — the development machine, where the gate runs — no
 * placeholder exists and every file is held to its full baseline, unchanged.**
 */
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, unlinkSync } from "node:fs";
import { patternMatches } from "./snapshotPatterns.mjs";

const BASELINE = "tools/testCensus.json";
const TMP = "/tmp/testCensus.run.json";
const update = process.argv.includes("--update");

/**
 * ⚠ `--from <file>` reads a run vitest has ALREADY produced, so `npm run gate`
 * does not pay for the suite twice. Without it the census runs its own, which
 * doubles a 130-second gate — and a check that makes the gate slow is a check
 * somebody turns off.
 */
const fromArg = process.argv.indexOf("--from");
const source = fromArg > -1 ? process.argv[fromArg + 1] : null;

if (!source) execSync(`npx vitest run --reporter=json --outputFile=${TMP}`, { stdio: "ignore" });
const run = JSON.parse(readFileSync(source ?? TMP, "utf8"));
if (!source && existsSync(TMP)) unlinkSync(TMP);

/** Declared tests per file, keyed by repo-relative path. */
const now = {};
/** Files in which the run declared a private-root placeholder — see the header. */
const privateAbsent = new Set();
const PRIVATE_SKIP = "SKIPPED: private fixtures absent";
/**
 * ⚠⚠⚠ **Keyed off the REPO ROOT, not off the checkout's NAME.**
 *
 * This split on the literal `Amalgative Draft/` or `amalgative_draft/`, so in any
 * checkout with a different directory name the path stayed ABSOLUTE and matched
 * no baseline key. Measured 2026-09-16 in a worktree named `draft-kernel-pin`:
 * **all 536 baseline files reported `FILE GONE`** while the run itself was
 * 10,857 passed / 0 failed, and the gate log four lines above the verdict shows
 * `✓ src/ui/version/versionGraph.test.ts (34 tests)` — the exact file and the
 * exact count the census called missing.
 *
 * ⚠ That hits every `git worktree`, which is the isolation this family uses for
 * verification precisely so a shared checkout is not disturbed. The tool was
 * unusable in the one place it is most wanted.
 *
 * ⚠ The name-split is kept as a FALLBACK for a `--source` run recorded
 * elsewhere, where cwd is not that run's root.
 */
const ROOT = process.cwd().replace(/\/+$/, "") + "/";
for (const f of run.testResults ?? []) {
  const rel = f.name.startsWith(ROOT)
    ? f.name.slice(ROOT.length)
    : f.name.split(/Amalgative Draft\/|amalgative_draft\//).pop();
  now[rel] = (f.assertionResults ?? []).length;
  if ((f.assertionResults ?? []).some((a) => a.status !== "passed" && a.status !== "failed" && (a.title ?? "").includes(PRIVATE_SKIP))) {
    privateAbsent.add(rel);
  }
}

// ⚠ The vacuity control. An empty run would agree with any baseline by having
// nothing to disagree about, and would report success.
const total = Object.values(now).reduce((a, b) => a + b, 0);
if (Object.keys(now).length < 400 || total < 5000) {
  console.error(`test-census: only ${Object.keys(now).length} files / ${total} tests — the run did not happen`);
  process.exit(1);
}

if (update) {
  writeFileSync(BASELINE, `${JSON.stringify(now, null, 1)}\n`);
  console.log(`test-census: baseline written — ${Object.keys(now).length} files, ${total} declared`);
  process.exit(0);
}

const base = JSON.parse(readFileSync(BASELINE, "utf8"));

/**
 * ⚠⚠⚠ **EVERY file missing is an INSTRUMENT failure, not 536 deletions.**
 *
 * The bug above produced exactly that and reported it as a list of losses, which
 * reads as catastrophe and sends the reader looking at the repository instead of
 * at this file. A census that cannot match ANY key has not measured anything, and
 * saying so is the difference between a diagnosis and 536 red herrings.
 *
 * ⚠ Threshold deliberately at "not one match" rather than a percentage: a real
 * mass deletion is conceivable, and a real change that renames every path is
 * not something this should quietly tolerate either — but zero overlap can only
 * be a keying failure.
 */
const matched = Object.keys(base).filter((f) => now[f] !== undefined).length;
if (Object.keys(base).length > 0 && matched === 0) {
  console.error(
    `test-census: NOT ONE of ${Object.keys(base).length} baseline files was found in the run.\n` +
      `This is a KEYING failure in this tool, not a mass deletion — the run reported ` +
      `${Object.keys(now).length} files.\n` +
      `  a baseline key : ${Object.keys(base)[0]}\n` +
      `  a run key      : ${Object.keys(now)[0] ?? "(none)"}\n` +
      `Compare the two: if the run key is an absolute path, the relative-path ` +
      `derivation above did not match this checkout's location.`,
  );
  process.exit(1);
}

/**
 * ⚠⚠ **THE PUBLIC COPY DOES NOT HOLD EVERY TEST FILE, BY DESIGN (2026-10-27).** Since the
 * public repository's CI runs this gate, the census runs in the snapshot `publicSnapshot.mjs`
 * builds, and that copy leaves out what `tools/publicSnapshot.json` excludes — the command
 * register's own test among them. A baseline file is excused for that, and only that, when it
 * is ABSENT FROM DISK and an `excluded` pattern names it. Where the file exists (every private
 * checkout) it is held to its count as before, so a deletion here is still a loss.
 */
const MANIFEST = "tools/publicSnapshot.json";
const leftOut = (file) => {
  if (existsSync(file) || !existsSync(MANIFEST)) return false;
  const excluded = JSON.parse(readFileSync(MANIFEST, "utf8")).excluded ?? [];
  return excluded.some((e) => typeof e?.path === "string" && patternMatches(e.path, file));
};

const lost = [];
const excused = [];
const notInCopy = [];
for (const [file, n] of Object.entries(base)) {
  const got = now[file];
  if (got === undefined && leftOut(file)) notInCopy.push(file);
  else if (got === undefined) lost.push(`${file}: FILE GONE (had ${n})`);
  else if (got < n && privateAbsent.has(file)) excused.push(`${file}: ${n} -> ${got}`);
  else if (got < n) lost.push(`${file}: ${n} -> ${got}`);
}
if (excused.length) {
  console.log(
    `test-census: ${excused.length} file(s) declared fewer because the PRIVATE ROOT is absent ` +
      `(see src/testing/privateRoot.ts) — not counted as losses here, and held in full where the root is present.`,
  );
}

if (notInCopy.length) {
  console.log(
    `test-census: ${notInCopy.length} file(s) are not in this copy because tools/publicSnapshot.json excludes them ` +
      `(${notInCopy.join(", ")}) — held in full wherever they exist.`,
  );
}

if (lost.length) {
  console.error("test-census: tests were LOST. A green suite cannot see a test that no longer exists.\n");
  for (const l of lost) console.error(`  ${l}`);
  console.error(
    "\nIf the removal is deliberate, re-run with --update and say why in the commit.\n" +
      "If it is not, something overwrote or deleted a test file.",
  );
  process.exit(1);
}

const added = Object.keys(now).filter((f) => !(f in base)).length;
console.log(
  `test-census: clean — ${Object.keys(now).length} files, ${total} declared` +
    (added ? `, ${added} new file(s)` : ""),
);
