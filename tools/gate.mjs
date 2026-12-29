#!/usr/bin/env node
/**
 * `npm run gate` — the whole gate, one command, one machine-readable verdict.
 *
 * ⚠⚠ **THIS IS NOT AN INDEPENDENT WITNESS AND SAYS SO IN ITS OWN OUTPUT.**
 * Run here, it is the same machine that produced every test count this project
 * has ever quoted. GitHub Actions is a second machine — since 2026-10-27 the
 * public repository's `gate.yml` runs THIS program there on every push and pull
 * request — and the point of `notChecked` below is that a verdict which lists
 * its own blind spots is harder to over-read than a README nobody opens.
 *
 * ⚠ It exists because Actions is billing-blocked AND because six days of red
 * went unread while it was. A gate nobody runs is not a strict gate, it is an
 * absent one, and it costs nothing to ignore.
 *
 * ⚠⚠ **A verdict of `ok: true` from a run that EXECUTED NOTHING is the failure
 * this whole file is guarding against**, so `ok` requires a positive test count
 * rather than merely an absence of failures. `passed === 0` is not success; on
 * 2026-09-04 a CI job that never started reported as `failure` and read for six
 * days as though the code were broken, and the mirror of that — never started,
 * reported clean — is the one that would ship.
 *
 * ## ⛔⛔ PUBLISHING RUNS THIS GATE, AND SO DOES THE PUBLIC CI
 *
 * Decided 2026-10-06: ideally the gate runs when we publish. So
 * `tools/release.mjs` step 7 runs `npm run gate` on the commit it is about to
 * cut and REFUSES unless `gate-verdict.json` says `ok: true, complete: true` for
 * that commit, from that run (see `tools/gateVerdict.mjs`).
 * ⚠ GitHub Actions' `gate.yml` was `workflow_dispatch` only from that day (no
 * Actions without the owner's say-so). SUPERSEDED 2026-10-27: the public
 * repository is CI's home and its Actions cost nothing, so `gate.yml` runs this
 * program on every push to main and every pull request, with every half
 * installed, and the signed builds publish only a commit it passed.
 *
 * ## Exit codes
 *
 *   0  PASS — every step ran and passed
 *   1  FAIL — a step failed, or the run proved nothing (see `ok` below)
 *   2  INCOMPLETE — everything that ran passed, but a step could not run
 *      (no cargo route, no WebKitGTK, no ezdxf, no poppler). ⛔ Not a pass.
 *
 * `--allow-incomplete` turns 2 into 0, for a machine that genuinely lacks a half
 * — a Windows or macOS session with no Rust toolchain or no WebKitGTK. It is
 * recorded in the verdict, and `release.mjs` never passes it.
 *
 * ⛔⛔ **Until 2026-10-06 an incomplete run printed `PASS (INCOMPLETE)` and exited
 * 0**, and that day it did exactly that on a machine that HAD a toolchain: the
 * `amdr-build` container was stopped after a reboot, `podman exec` failed, and
 * the gate read a switched-off route as an absent one. It now starts a stopped
 * container and says so — `tools/cargoRoute.mjs`.
 *
 * ⚠ **The WebKitGTK step has no container dependency** — checked 2026-10-06, not
 * assumed: `python3`'s `gi` WebKit2 4.1 and `xvfb-run` are on the HOST, and
 * inside `amdr-build` there is neither (nor poppler, nor a working ezdxf). So
 * this gate is a HOST program that reaches cargo through the container, and a
 * release that runs it must run on the host too.
 */
import { execSync, spawnSync } from "node:child_process";
import {
  writeFileSync,
  readFileSync,
  existsSync,
  readdirSync,
  statSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONTAINER, findCargo, noticesCommand } from "./cargoRoute.mjs";
import { REQUIRED_STEPS, gateExitCode, gateHeadline } from "./gateVerdict.mjs";
import { fetchReport, fetchSiblings } from "./siblingFetch.mjs";

/**
 * ⚠ Unknown arguments are REFUSED. The one flag this takes changes the exit
 * code; a misspelling of it that was silently ignored would leave a person
 * believing they had accepted an incomplete run, or the reverse.
 */
const KNOWN_FLAGS = ["--allow-incomplete"];
const unknown = process.argv.slice(2).filter((a) => !KNOWN_FLAGS.includes(a));
if (unknown.length) {
  process.stderr.write(`gate: unknown argument ${unknown.join(" ")} — the only flag is ${KNOWN_FLAGS.join(", ")}\n`);
  process.exit(1);
}
const ALLOW_INCOMPLETE = process.argv.includes("--allow-incomplete");

const started = new Date().toISOString();
const t0 = Date.now();

const sh = (cmd) => {
  try {
    return execSync(cmd, { encoding: "utf8" }).trim();
  } catch {
    return "";
  }
};

/**
 * ⚠⚠ **Strip ANSI before reading a number out of a tool's output.** vitest
 * colours its summary when it thinks it has a terminal and does not otherwise,
 * so `Tests  7179 passed` on this host arrives as
 * `Tests \x1b[22m \x1b[1m\x1b[32m7179 passed` inside a container — and a regex
 * written against one is silently blind to the other. Caught only because `ok`
 * demands a positive count: the run had four green steps and would have printed
 * PASS over 0 tests.
 */
const plain = (t) => t.replace(/\x1b\[[0-9;]*m/g, "");

/**
 * ⚠ `-c safe.directory=*` because this gate is expected to run inside a
 * container against a bind-mounted checkout, where git refuses on ownership and
 * returns nothing — leaving a verdict with no commit on it, which is a run
 * record that cannot say what it ran. Scoped to these calls; the user's own git
 * config is not touched.
 */
const git = (args) => sh(`git -c safe.directory='*' ${args}`);

const commit = git("rev-parse HEAD");
const branch = git("rev-parse --abbrev-ref HEAD");
/**
 * ⚠ The PATHS, not only the flag. `release.mjs` runs this gate after its own
 * step 5 may have rewritten `surface.json`, so "the tree was dirty" cannot tell
 * the release's own generated file from a peer's uncommitted edit — and only
 * one of those is a tree the release may be cut on. `-z` so a path with a
 * newline or a quote in it is one record, not two.
 */
const dirtyPaths = (() => {
  // ⚠ NOT through `sh()`: it trims, and a record's status column can start with
  // a SPACE (" M path"), so a trimmed first record loses a character of its path.
  const r = spawnSync("git", ["-c", "safe.directory=*", "status", "--porcelain", "-z"], { encoding: "utf8" });
  const recs = (r.status === 0 ? r.stdout : "").split("\0").filter(Boolean);
  const paths = [];
  for (let i = 0; i < recs.length; i++) {
    paths.push(recs[i].slice(3));
    // A rename/copy record is followed by its source path as its own record.
    if (recs[i][0] === "R" || recs[i][0] === "C") {
      i += 1;
      if (recs[i] !== undefined) paths.push(recs[i]);
    }
  }
  return paths;
})();
const dirty = dirtyPaths.length > 0;

/** Run one step, streaming it, and keep its output for the counts. */
function step(name, cmd, args) {
  process.stdout.write(`\n=== ${name} ===\n`);
  const r = spawnSync(cmd, args, { encoding: "utf8", shell: false, maxBuffer: 64 * 1024 * 1024 });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  process.stdout.write(out);
  return { name, code: r.status ?? 1, out };
}

/**
 * ⚠⚠ Is there a Rust toolchain? `src-tauri` is half this application and
 * `rust.yml` is a SECOND workflow, so a gate that runs only the TypeScript side
 * and says "PASS" is describing half the build with a word that sounds like all
 * of it. On this machine cargo lives in the `amdr-build` container, not on the
 * host, so its absence is normal and must not read as failure -- but it must not
 * read as success either. See `complete` below.
 */
/**
 * ⚠⚠ **PATH FIRST, THEN THE CONTAINER — and the second route is the one that
 * actually runs on this machine.** The comment above has said since it was
 * written that cargo lives in `amdr-build`, and this check once looked only at
 * `PATH` — **so every agent shell here took the skip, every run, and the loud
 * "WAS NOT CHECKED" line below was the only thing standing between that and a
 * green tick describing half the build.**
 *
 * ⛔⛔ **And a STOPPED container is started, not skipped** (2026-10-06): after a
 * reboot `amdr-build` is stopped, and this read it as "no toolchain" and passed
 * INCOMPLETE. `findCargo` lives in `tools/cargoRoute.mjs` so `release.mjs` uses
 * the same route; it prints the start, so a run that needed one says so.
 */
const cargoFound = findCargo();
const cargo = cargoFound.route;
const haveCargo = cargo !== null;

/**
 * ⚠⚠ Can this machine drive WEBKITGTK? The plot pre-pass rasterises and encodes
 * a page, which needs a canvas and a PDF reader, so it lives in `io/` and
 * **`vitest` cannot reach it at all**. §7.5b's entity has twice come close to
 * shipping invisible and both times the unwatched half was the one that renders.
 *
 * ⚠ And the preview pane is the WRONG instrument for it: that is Chromium and
 * Draft ships WebKitGTK. On one 69.7 Mpx canvas PNG encoding measured 843 ms in
 * Chromium and 2547 ms in WebKitGTK — a correct property of the wrong runtime.
 *
 * Absent, this is `notChecked` and `complete` is false, exactly as a missing
 * cargo is. **A skip that reports as green is the thing this file exists to
 * refuse.**
 *
 * ⚠ Unlike cargo, this has NO container route to start: the harness is the
 * host's (measured 2026-10-06 — `amdr-build` has no `xvfb-run` and its `gi` has
 * no `require_version`). Absent here means absent, and the run is INCOMPLETE.
 */
const haveWebkit =
  spawnSync("python3", ["-c", "import gi; gi.require_version('WebKit2','4.1')"], {
    encoding: "utf8",
  }).status === 0 && spawnSync("xvfb-run", ["--help"], { encoding: "utf8" }).status === 0;

/**
 * ⛔⛔ **THE TWO GENUINELY INDEPENDENT READERS THIS PROJECT OWNS WERE THE TWO
 * THINGS THIS GATE DID NOT RUN.**
 *
 * `tools/dxfOracle.mjs` opens Draft's DXF with `ezdxf`; `tools/pdfOracle.mjs`
 * renders Draft's plot with poppler. Both are written by other people, both
 * were built precisely because round-tripping through Draft's own reader proves
 * only that Draft agrees with Draft — and both sat behind `npm run dxf:oracle`
 * and `npm run pdf:oracle`, which nothing automatic ever invoked. **Every count
 * this gate has ever printed came from code marking its own homework.**
 *
 * ⚠⚠ **That inference is not hypothetical here, it is the most expensive
 * defect this codebase has had.** `compressDwgType2` wrote a DWG stream ending
 * `0x11` where every stream the reference application writes ends
 * `0x11 0x00 0x00`. Draft's decoder
 * stops at `0x11` and never looks further, so the absent bytes were written
 * down as *"strictly optional"* — a sentence that was TRUE OF US and false of
 * the format. Every file the writer ever produced was refused by the reference
 * application, for months, past ~9,000 lines verified byte-for-byte against 21
 * real drawings.
 *
 * ⚠ Each oracle already refuses to pass over an empty directory and already
 * counts a REPAIR as a failure. What they could not do was run.
 *
 * ⚠ Both are absent-tool-aware exactly as `haveCargo` and `haveWebkit` are: a
 * missing `ezdxf` or a missing poppler grows `notChecked` and drops `complete`.
 * **A skip that reports as green is the thing this file exists to refuse.**
 */
const haveEzdxf = spawnSync("python3", ["-c", "import ezdxf"], { encoding: "utf8" }).status === 0;
const POPPLER = ["pdfinfo", "pdftoppm", "pdffonts"];
const havePoppler = POPPLER.every(
  (exe) => spawnSync(exe, ["-v"], { encoding: "utf8" }).status === 0,
);

/**
 * ⛔⛔ **DID THIS RUN PRODUCE THE FILES THE ORACLE IS ABOUT TO AUDIT?**
 *
 * Both oracles read a FIXED path under `/tmp` that the suite writes —
 * `/tmp/amdr-dxf-samples`, `/tmp/amdr-pdf-samples`. That is right for a tool a
 * human runs after `npm test`, and it is a trap for a gate, because **`/tmp` is
 * shared by every checkout on this machine.** This repository is worked in
 * through `.claude/worktrees/`, several sessions at once; the samples sitting
 * there when this file was written had been left twelve minutes earlier by a
 * PEER SESSION'S test run, from a different commit.
 *
 * ⚠⚠ So an oracle step could audit somebody else's build, pass, and report a
 * clean independent reading of code that was never exported. **Absent and
 * broken read identically unless provenance is checked**, and the whole worth
 * of these two steps is that they speak about THIS commit.
 *
 * ⚠ Freshness rather than content: mtime at or after this run started. The
 * suite rewrites every sample unconditionally, so anything older than `t0`
 * means the writing test did not run — which is itself the finding.
 */
function stale(dir) {
  if (!existsSync(dir)) return `${dir} does not exist — the suite did not write it`;
  const files = readdirSync(dir);
  if (files.length === 0) return `${dir} is empty`;
  const old = files.filter((f) => statSync(join(dir, f)).mtimeMs < t0);
  if (old.length === files.length) {
    return `every file in ${dir} predates this run — these samples are another checkout's`;
  }
  // ⚠ SOME stale is reported too: a sample the suite stopped writing is a test
  // that vanished, which is the class the census exists for.
  if (old.length) return `${old.length} of ${files.length} files in ${dir} predate this run: ${old.join(", ")}`;
  return null;
}

/** Run one oracle, refusing first if the samples did not come from this run. */
function oracle(name, dir, script) {
  const why = stale(dir);
  if (why) {
    process.stdout.write(`\n=== ${name} ===\nSTALE SAMPLES — ${why}\n`);
    return { name, code: 1, out: `stale samples: ${why}` };
  }
  return step(name, "npm", ["run", script]);
}

const steps = [];
// ⚠ Order matters and is not taste. `build` is `tsc --noEmit && vite build`, and
// vitest does NOT typecheck — so build is the only thing here that can report a
// type error AS a type error. `audit` reads `dist/`, so on a tree with no build
// it audits nothing and reports clean: the shape of a checker passing because it
// found no work to do.
/**
 * ⚠ The suite writes a JSON run so the CENSUS can read it without running
 * everything a second time. `npm test` forwards these to `vitest run`.
 *
 * ⚠⚠ BOTH reporters. Passing only `--reporter=json` REPLACES the human one, so
 * the counts this file parses vanished and it reported "0 passed across 0 files"
 * -- caught by its own rule that `ok` needs a positive count rather than an
 * absence of failures. A change made to support a coverage check nearly disabled
 * the coverage check.
 */
/**
 * ⛔⛔ **A `node_modules` DIRECTORY IS NOT AN INSTALL, AND THE DIFFERENCE COSTS
 * A DAY.** A fresh git worktree has no `node_modules`; running the suite there
 * still passes most of it, because Node resolves imports UPWARD into the parent
 * checkout's copy — while anything reading a path relative to the worktree
 * fails. The result is a handful of files failing in a way that reads exactly
 * like a real defect, and it was diagnosed as one three times.
 *
 * ⚠⚠ **Testing for the DIRECTORY is what fails.** One worktree's
 * `node_modules` existed and held a single `.vite` cache directory, so every
 * `existsSync("node_modules")` check passed on an install that was not there.
 * **Test for FILES only a real install creates.**
 *
 * ⚠ Refused rather than warned: every count below would be a measurement of the
 * wrong tree, and a verdict is worse than no verdict when it is confidently
 * about something else.
 */
const INSTALL_MARKERS = ["node_modules/.package-lock.json", "node_modules/.bin/vitest"];
const missingMarkers = INSTALL_MARKERS.filter((f) => !existsSync(f));
if (missingMarkers.length) {
  process.stderr.write(
    `\n=== gate: REFUSED ===\nthis tree has no usable node_modules — missing ${missingMarkers.join(", ")}\n` +
      `Node would resolve imports up into a parent checkout and most of the suite would pass,\n` +
      `so any verdict from here would be about a different tree. Run \`npm ci\` first.\n`,
  );
  process.exit(1);
}

/**
 * ⛔⛔ **A FIXED PATH IN `/tmp` IS SHARED BY EVERY SESSION ON THIS MACHINE.**
 * This was `/tmp/gate.run.json`. On 2026-09-20 two gates overlapped and a
 * verdict was read out of the other one's file: 4 failures and 17 skips that
 * belonged to a different tree, 39 seconds apart and indistinguishable.
 *
 * ⚠⚠ **A wrong-suite result is worse than a garbled one.** A parse failure is
 * visibly broken; a clean set of counts from somebody else's run reads as
 * success and is quoted onward. That is why this had to land BEFORE the counts
 * below started reading this file rather than the human summary.
 */
const RUN_DIR = mkdtempSync(join(tmpdir(), "amdr-gate-"));
const RUN_JSON = join(RUN_DIR, "run.json");

/**
 * ⛔⛔ **THE ORACLES' SAMPLES LIVE INSIDE THIS RUN, NOT IN A SHARED `/tmp` PATH.**
 * The suite used to write `/tmp/amdr-dxf-samples` and `/tmp/amdr-pdf-samples`,
 * which every worktree on this machine shares. On 2026-09-23 a main gate
 * FAILED because a peer agent's branch had left `profile-*.dxf` there twelve
 * minutes earlier: `stale()` below did its job and refused to audit files this
 * run had not written — correctly, and uselessly, because nothing was wrong
 * with the tree being gated. The freshness check proves a sample is THIS run's
 * only after the fact; giving the run its own directory makes a peer's file
 * unable to arrive at all. Every child inherits `process.env`, so setting these
 * once reaches the test step's writers and both oracles. A human running
 * `npm test` then `npm run dxf:oracle` by hand still gets the old shared path,
 * which is right for that workflow.
 */
const DXF_SAMPLES = join(RUN_DIR, "dxf-samples");
const PDF_SAMPLES = join(RUN_DIR, "pdf-samples");
process.env.AMDR_DXF_SAMPLES = DXF_SAMPLES;
process.env.AMDR_PDF_SAMPLES = PDF_SAMPLES;

/**
 * ⛔⛔ **FETCH THE SIBLINGS FIRST, OR EVERY DRIFT GATE IS JUDGED AGAINST A STALE REF.**
 * (2026-10-18.) The suite's cross-repo gates read Redline, the servers and the support
 * hub at their LOCAL `origin/main`, and nothing here fetched — so a ref days old passed
 * as "in sync". The Redline and Sequence sessions found the same hole in their gates.
 *
 * ⚠ It REFUSES on a failed fetch, and refuses outright inside a container, where git
 * has no credential helper and every fetch fails: this gate runs on the HOST and
 * reaches only cargo through `amdr-build`. A sibling that is not checked out at all is
 * not refused — its gates skip and `notChecked` says so — but one that is here and
 * could not be updated is. Each sibling's `origin/main` SHA goes into the verdict as
 * `siblings`, so a verdict says WHICH commit of each it compared against.
 */
process.stdout.write("\n=== fetch ===\n");
const fetched = fetchSiblings();
const fetchOut = fetchReport(fetched);
process.stdout.write(fetchOut);
steps.push({ name: "fetch", code: fetched.ok ? 0 : 1, out: fetchOut });

if (fetched.ok) {
  for (const [name, args] of [
    ["build", ["run", "build"]],
    ["test", ["test", "--", "--reporter=default", "--reporter=json", `--outputFile=${RUN_JSON}`]],
    ["audit", ["run", "audit"]],
  ]) {
    const s = step(name, "npm", args);
    steps.push(s);
    if (s.code !== 0) break; // a broken build makes every later verdict noise
  }
}

/**
 * ⚠⚠ **Tests that VANISHED, which a green suite cannot see.** A `cat >` reusing
 * an existing filename destroyed fifteen tests on 2026-09-04 and every gate
 * stayed green, because the file that replaced it also passed.
 */
if (!steps.some((s) => s.code !== 0)) {
  const c = spawnSync("node", ["tools/testCensus.mjs", "--from", RUN_JSON], {
    encoding: "utf8",
    shell: false,
  });
  process.stdout.write(`\n=== census ===\n${c.stdout ?? ""}${c.stderr ?? ""}`);
  steps.push({ name: "census", code: c.status ?? 1, out: c.stdout ?? "" });
}

// ⚠ The half `vitest` cannot see — see `haveWebkit`. Cheap, and it guards the
// assumption the whole raster design rests on: that the shipping engine can hold
// and encode a page at `PLOT_RASTER_PIXELS`, which it reads from the source
// rather than restating.
if (haveWebkit && !steps.some((s) => s.code !== 0)) {
  const w = spawnSync("python3", ["tools/webkitProbe.py"], { encoding: "utf8", shell: false });
  const out = `${w.stdout ?? ""}${w.stderr ?? ""}`;
  process.stdout.write(`\n=== webkit ===\n${out}`);
  // ⚠ Exit 2 is "could not run", which is NOT a pass. It lands as a failed step
  // rather than being folded into success — the probe says so in its own words.
  steps.push({ name: "webkit", code: w.status ?? 1, out });
}

/**
 * ⚠⚠ **THE INDEPENDENT READERS — see `haveEzdxf` / `havePoppler` above.**
 *
 * These are the only two steps in this file whose verdict does not come from
 * Draft's own code. They are cheap — both audit artefacts `npm test` has
 * already written — and they are the only answer this gate has to *"would
 * anybody else accept it?"*
 *
 * ⚠ Guarded on nothing having failed yet, exactly as `rust` and `webkit` are,
 * and for the same reason: a broken build makes every later verdict noise. The
 * cost is the second way to go unchecked, which `notChecked` names below rather
 * than letting it pass in silence.
 */
if (haveEzdxf && !steps.some((s) => s.code !== 0)) {
  steps.push(oracle("dxf-oracle", DXF_SAMPLES, "dxf:oracle"));
}
if (havePoppler && !steps.some((s) => s.code !== 0)) {
  steps.push(oracle("pdf-oracle", PDF_SAMPLES, "pdf:oracle"));
}

// ⚠ The Rust half, when a toolchain is reachable. `cargo test --lib` is exactly
// what `.github/workflows/rust.yml` runs.
if (haveCargo && !steps.some((s) => s.code !== 0)) {
  const r = spawnSync(cargo.cmd, [...cargo.pre, "test", "--lib"], {
    encoding: "utf8",
    cwd: cargo.cwd,
    shell: false,
  });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  /**
   * ⚠⚠ **A PASSING RUST RUN NEEDS SIX LINES; A FAILING ONE NEEDS THE FAILURES
   * BLOCK, AND THIS PRINTED SIX EITHER WAY.**
   *
   * On 2026-09-19 the rust step came back `93 passed; 1 failed` inside a
   * full gate and passed 94/94 on six consecutive runs afterwards. **Which test
   * failed is not recoverable**: cargo names it in a `failures:` block and in
   * `---- <name> stdout ----` sections that sit ABOVE the summary, and the tail
   * of six lines threw all of them away. A transient that cannot be named cannot
   * be chased, and the next one would have been discarded the same way.
   *
   * ▶ So: the tail when it passed, and everything from the first failure marker
   * when it did not. ⚠ The step's `out` was always complete — it is only what
   * reaches the OPERATOR that was truncated, which is the half a person reads.
   */
  const rustLines = plain(out).split("\n");
  const firstFailure = rustLines.findIndex((l) => /^(failures:|---- .* stdout ----)/.test(l));
  process.stdout.write(
    `\n=== rust ===\n${(firstFailure >= 0 ? rustLines.slice(firstFailure) : rustLines.slice(-6)).join("\n")}\n`,
  );
  steps.push({ name: "rust", code: r.status ?? 1, out });
}

/**
 * ⛔⛔ **THE NOTICES CHECK WAS RELEASE-ONLY, AND A RELEASE-ONLY CHECK IS
 * INVISIBLE TO EVERY PUSH.** On 2026-09-20 a kernel pin move landed on a
 * commit whose `package.json` declared no licence. `notices.mjs` refuses a
 * first-party exemption for a package that says nothing, so every release cut
 * of Draft was blocked — and **every gate for two days was green**, because the
 * gate never asked. It was found by dry-running a release.
 *
 * ⚠⚠ **It must run ENTIRELY on the cargo side, not split across it** — see
 * `noticesCommand` in `tools/cargoRoute.mjs`, which `release.mjs` shares.
 *
 * ⚠ `--check` compares and writes nothing, so a gate cannot regenerate the file
 * it is judging. It needs a FRESH `dist/` for its exclusion audit, which the
 * build step above has just produced.
 *
 * ▶ Where there is no cargo route it does not run — and `complete` then says
 * so, exactly as for the rust step. *An absent check must not read as a passed
 * one.*
 */
if (haveCargo && !steps.some((s) => s.code !== 0)) {
  const [cmd, args] = noticesCommand(cargo, ["tools/notices.mjs", "--check"]);
  const r = spawnSync(cmd, args, { encoding: "utf8", shell: false });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  process.stdout.write(`\n=== notices ===\n${plain(out).split("\n").slice(-8).join("\n")}\n`);
  steps.push({ name: "notices", code: r.status ?? 1, out });
}

// ⚠ Kept for the RUST count below, which is the one number in this file that is
// not a vitest count. ⛔ Do NOT add a vitest count against `all` — read a summary
// line, as directly below; a whole-log regex is what this block is a fix for.
const all = plain(steps.map((s) => s.out).join("\n"));

/**
 * ⚠⚠ **EVERY VITEST COUNT HERE USED TO BE A REGEX OVER THE WHOLE LOG, AND THREE
 * OF THE FOUR READ THE WRONG LINE.** Measured, not reasoned about:
 *
 *   Tests  1 failed | 4 passed | 6 skipped | 1 todo (12)
 *   ↓ t/c.test.mjs (2 tests | 2 skipped)        ← a PER-FILE line, printed ABOVE
 *
 *   `/(\d+) skipped/`              → 2, not 6   — unanchored, hit the per-file line
 *   `/Tests\s+(\d+) passed/`       → 0, not 4   — anchored, but not PAST `1 failed |`
 *   `/Test Files\s+(\d+) passed/`  → 0, not 2   — same, on the other line
 *
 * ▶ The `skipped` one is the worst of the three. **This repo's standing rule is
 * that the suite skips NOTHING**, and this file exists so its numbers are trusted
 * over a README — so on 2026-09-19 at 8820d0a1 the verdict said `1 skipped` where
 * vitest said `35`, which reads as a rounding error rather than as 34 tests that
 * were never run.
 *
 * ⚠ The other two are only wrong on a FAILING run — which is exactly when a
 * person is reading this verdict to find out what broke. Measured here on
 * 2026-09-20: a gate whose own vitest line said
 * `60 failed | 12270 passed | 35 skipped` printed, in the verdict,
 * **`0 passed, 60 failed, 35 skipped across 0 files`**. An instrument reading
 * zero in the one state it exists for.
 *
 * ⚠⚠ **Fixed by construction rather than by patching three regexes**, because the
 * first fix here patched only `skipped` and left its two siblings carrying the
 * same defect. Find the ONE summary line, then read fields out of THAT — a new
 * count cannot re-open the hole, because there is no whole-log search to get
 * wrong. (See `getStateString` in vitest: the line is ordered
 * `failed | passed | expected fail | skipped | todo (total)`, so no count is ever
 * first and anchoring to the title alone is never enough.)
 */
const testOut = plain(steps.find((s) => s.name === "test")?.out ?? "");
/**
 * ⚠ `findLast`, not `find`: attached to a TTY the default reporter REDRAWS a
 * progress line of this exact shape — `Test Files 0 passed (4)` — before the real
 * summary. `spawnSync` gives vitest a pipe, so the gate does not see those today;
 * taking the last is right either way, and does not depend on that staying true.
 * ⚠ And it reads the TEST STEP, not `all`, so no later step's output can be
 * mistaken for a vitest summary.
 */
const summaryLine = (title) =>
  testOut.split("\n").findLast((l) => new RegExp(`^\\s*${title}\\s+\\d`).test(l)) ?? "";
const count = (line, word) => Number(new RegExp(`(\\d+) ${word}`).exec(line)?.[1] ?? 0);

const testsLine = summaryLine("Tests");
const filesLine = summaryLine("Test Files");

const proseP = count(testsLine, "passed");
const proseF = count(testsLine, "failed");
const proseS = count(testsLine, "skipped");

/**
 * ⛔⛔ **THE COUNTS COME FROM THE JSON REPORTER NOW, NOT FROM PROSE.** The
 * human summary is a DISPLAY format with no compatibility promise: vitest may
 * reorder or restyle that line in any minor release, and the anchors above —
 * which are already the second attempt — would go with it. `numPassedTests`
 * and its siblings are the reporter's contract.
 *
 * ⚠⚠ **This could only land AFTER the per-run `RUN_JSON` path above.** While
 * that path was `/tmp/gate.run.json`, shared by every session on the machine,
 * moving the headline counts onto it would have made `passed`, `failed` and
 * `skipped` readable out of somebody ELSE's run — trading a defect that fails
 * loudly for one that fails plausibly, which is strictly worse. The order of
 * these two changes is the whole point of them.
 *
 * ⚠ `numPendingTests` and `numTodoTests` are SEPARATE fields. A straight port
 * that reads only `pending` silently drops `todo`, which is the third category
 * the prose parser was fixed to see in the first place.
 *
 * ⛔ **`filesSkipped` stays on the prose line, because the JSON has no
 * equivalent.** There is no per-module "was this file skipped entirely" flag;
 * it has to be derived, and it is the field that reports the biggest hiding
 * place — a whole file going dark takes every test in it and the test-level
 * counts cannot say so.
 */
const runJson = existsSync(RUN_JSON) ? JSON.parse(readFileSync(RUN_JSON, "utf8")) : null;
const passed = runJson ? runJson.numPassedTests : proseP;
const failed = runJson ? runJson.numFailedTests : proseF;
const skipped = runJson ? runJson.numPendingTests : proseS;

/**
 * ⚠⚠ **THE TWO READINGS ARE INDEPENDENT AND MUST AGREE.** They come from two
 * reporters of the SAME run — not from one reading the other — so a
 * disagreement is real news rather than noise: a reporter whose meaning
 * changed, a JSON file that is not this run's, or a summary line that moved.
 * Whatever the cause, the verdict cannot be trusted, so it is not `ok`.
 *
 * ▶ This is the check that would have caught the shared-path defect
 * immediately. On 2026-09-20 the prose said `12388 passed, 0 failed` and the
 * JSON at the shared path said `12374 passed, 4 failed`; they were different
 * runs and nothing compared them.
 */
const countsDisagree =
  runJson !== null && (passed !== proseP || failed !== proseF);
/**
 * ⚠ `todo` is a THIRD category, counted by neither `passed` nor `skipped`: a
 * `test.todo` is declared and never run, and without this it is a test that
 * exists in the census and appears in no count the verdict carries.
 */
const todo = runJson ? runJson.numTodoTests : count(testsLine, "todo");
const files = count(filesLine, "passed");
/**
 * ⚠ A skipped FILE is the bigger hiding place — it takes every test in it with it,
 * and the `Tests` line cannot tell you a whole file went dark rather than a handful
 * of cases did. Reported on its own so "35 skipped" is not read as 35 loose
 * `it.skip`s when it was two files.
 */
const filesSkipped = count(filesLine, "skipped");

const ran = steps.map((s) => s.name);
const firstBad = steps.find((s) => s.code !== 0);
/**
 * ⛔ **`test result:` APPEARS ONCE PER TARGET, and this took the first one.**
 * With a single `--lib` target that is right by accident; the day a second
 * target appears — a `--bins`, an integration test — the verdict would report
 * one target's count as the whole Rust suite and a failure in the other would
 * not reduce it.
 *
 * ⚠⚠ It also read `all`, every step's output concatenated, so any other step
 * printing that phrase would have been counted as Rust. It now reads the RUST
 * step only, sums every target, and **refuses to report a number at all if any
 * target says FAILED** — a partial sum is the shape that looks like success.
 */
const rustOut = plain(steps.find((s) => s.name === "rust")?.out ?? "");
const rustResults = [...rustOut.matchAll(/test result: (ok|FAILED)\. (\d+) passed/g)];
const rustAllOk = rustResults.length > 0 && rustResults.every((m) => m[1] === "ok");
const rustPassed = rustAllOk
  ? String(rustResults.reduce((n, m) => n + Number(m[2]), 0))
  : undefined;

const verdict = {
  repo: "amalgative_draft",
  commit,
  branch,
  dirty,
  dirtyPaths,
  started,
  duration: (Date.now() - t0) / 1000,
  steps: Object.fromEntries(steps.map((s) => [s.name, s.code === 0 ? "ok" : `exit ${s.code}`])),
  skippedSteps: ["build", "test", "audit"].filter((n) => !ran.includes(n)),
  passed,
  failed,
  skipped,
  todo,
  files,
  filesSkipped,
  rustPassed: rustPassed ? Number(rustPassed) : null,
  /**
   * ⚠ Which commit of each sibling the drift gates compared against: its `origin/main`
   * just after the fetch step, with `before` (the ref as this run found it) so a
   * verdict shows whether the fetch moved anything. Paths are relative to this repo.
   */
  siblings: fetched.siblings,
  // ⚠ Positive evidence required, not merely absent failure. See the header.
  // ⚠ A verdict with no commit on it cannot say WHAT it ran, so it is not ok.
  // ⚠ `countsDisagree` — two reporters of one run contradicting each other.
  ok: !firstBad && ran.length >= 3 && passed > 0 && commit !== "" && !countsDisagree,
  /**
   * ⚠⚠ **`ok` AND `complete` ARE DIFFERENT QUESTIONS, and collapsing them is the
   * abstention trap.** `ok` means everything attempted passed; `complete` means
   * everything was attempted. A run with no cargo can be `ok: true` and
   * `complete: false`, and only the pair is honest -- "PASS" alone would be a
   * green verdict over an unchecked half of the build.
   */
  //
  // ⚠ Every step in `REQUIRED_STEPS` (tools/gateVerdict.mjs), which `release.mjs`
  // checks the verdict against — one list, so "complete" means one thing. It
  // names `notices` because a run that never asked whether the release path is
  // unblocked hid a blocked release for two days, and both ORACLES because a run
  // that checked only what Draft thinks of its own output is the run that
  // shipped the DWG writer — see `haveEzdxf` above.
  complete: !firstBad && REQUIRED_STEPS.every((s) => ran.includes(s)),
  // ⚠ Recorded so a reader of this file can tell an accepted INCOMPLETE from an
  // unexamined one; the exit code is gone by the time anybody opens it.
  allowIncomplete: ALLOW_INCOMPLETE,
  // ⚠ True when this run had to START the build container to reach cargo.
  cargoStarted: cargoFound.started,
  witness: `${sh("hostname")} (NOT an independent machine)`,
  notChecked: [
    "a second machine — this is the one that produced every count we quote",
    "a second OS or Node version",
    // ⚠ Named per sibling now: the fetch step knows which are here and which are not.
    ...Object.entries(fetched.siblings)
      .filter(([, s]) => !s.present)
      .map(([key, s]) => `drift against ${key} — not checked out beside this repo (looked for ${s.looked.join(", ")}), so its gates skipped`),
    /**
     * ⚠⚠ **TWO WAYS FOR THE RUST HALF TO GO UNCHECKED, and only one of them
     * used to be reported.** No toolchain is the obvious one. The other is an
     * EARLIER STEP FAILING: the rust step is guarded on nothing having failed
     * yet, so a broken `audit` silently means `src-tauri` was never compiled —
     * **and the field that exists to say what was not checked said nothing.**
     * Observed on 2026-09-06, on the first run after this file learned to reach
     * the container at all.
     */
    ...(haveCargo
      ? ran.includes("rust")
        ? []
        : ["src-tauri — an earlier step failed, so the rust step was never reached"]
      : [`src-tauri — ${cargoFound.why}`]),
    ...(ran.includes("notices")
      ? []
      : [
          "third-party notices — not checked, so this run cannot say whether a release could be cut;" +
            " a dependency change that blocks `release.mjs` at step 2 would read green here",
        ]),
    ...(haveWebkit
      ? [
          "whether a rendered underlay page is CORRECT — the probe checks that a page at" +
            " the cap allocates and encodes, not what is in it",
        ]
      : ["the plot raster path in WebKitGTK — no python-gi WebKit2 or no xvfb-run"]),
    /**
     * ⛔⛔ **THE SENTENCE THAT COST THE DWG WRITER MONTHS, WRITTEN DOWN WHERE
     * THE VERDICT CARRIES IT.**
     *
     * Until the two oracle steps above existed this read, in full: *whether any
     * independent application ACCEPTS a file this build produced*. Nothing in
     * this gate asked anybody else. `compressDwgType2`'s two missing bytes were
     * documented as "strictly optional" on the strength of **Draft's own
     * decoder** accepting them, and every file the writer ever produced was
     * refused by the reference application.
     *
     * ⚠⚠ **NARROWED, NOT DELETED.** `ezdxf` and poppler are two independent
     * implementations; they are not the recipient. The reference application,
     * the RVT authoring application, a plotter's RIP and common PDF viewers have
     * said nothing, and the format that actually failed —
     * **DWG — still has no independent reader at all**, which is why it is
     * named separately below.
     *
     * ⚠ And an oracle that did not run is not an oracle that passed: the two
     * unchecked routes (no tool, and an earlier step failing) are reported
     * apart, because "we have an ezdxf step" is the reassuring half of a
     * sentence whose other half is "it has never executed".
     */
    "whether any application OUTSIDE this project accepts a file THIS build produced —" +
      " ezdxf and poppler are independent implementations, not the recipient." +
      " ⚠ the reference application's 2027 release opened samples/draft-written-AC1032.dwg on 2026-09-20 at 514667be" +
      " and confirmed geometry, layer colour, FREEZE, lineweight, plot style and" +
      " decimal units — see docs/formats/DWG_ACCEPTANCE.md. That is one artefact at one commit, by hand;" +
      " it does not travel to the next commit and no RVT authoring application, PDF reader or plotter RIP has seen" +
      " anything from here at all",
    // ⚠ Named on its own because it is the format the inference actually cost.
    // §13.2's DXF has ezdxf and the plot has poppler; DWG has Draft's decoder
    // and nothing else, which is exactly the condition that hid the two bytes.
    "DWG — the writer this gate has no second opinion on at all; its only reader is ours",
    ...(haveEzdxf
      ? ran.includes("dxf-oracle")
        ? []
        : ["DXF through ezdxf — an earlier step failed, so the oracle was never reached"]
      : ["DXF through ezdxf — python3 cannot `import ezdxf`; `pip install ezdxf`"]),
    ...(havePoppler
      ? ran.includes("pdf-oracle")
        ? [
            // ⚠ MEASURED, not assumed — `pdfOracle.mjs` carries the table.
            // Poppler read a sample with `%%EOF` deleted at exit 0, silent, to a
            // byte-identical raster. "It rendered" is evidence about the content
            // stream and about nothing else.
            "whether a plotted PDF's CONTAINER is sound — poppler repairs, and measurably" +
              " does so in silence; the oracle measures what was drawn, not the file around it",
          ]
        : ["the plotted PDF through poppler — an earlier step failed, so the oracle was never reached"]
      : [`the plotted PDF through poppler — missing one of ${POPPLER.join(", ")}`]),
  ],
};

writeFileSync("gate-verdict.json", `${JSON.stringify(verdict, null, 2)}\n`);

process.stdout.write(
  `\n=== gate: ${gateHeadline(verdict, { allowIncomplete: ALLOW_INCOMPLETE })} ===\n` +
    `${verdict.ok && !haveCargo ? `⚠ src-tauri WAS NOT CHECKED — ${cargoFound.why}.\n` : ""}` +
    `${cargoFound.started ? `⚠ ${CONTAINER} was stopped and this run STARTED it to reach cargo.\n` : ""}` +
    `${verdict.ok && !haveWebkit ? "⚠ THE PLOT RASTER PATH WAS NOT CHECKED — no WebKitGTK harness here.\n" : ""}` +
    // ⚠ Loud on the console, not only in the JSON. `notChecked` is read by
    // whoever opens the file; this line is read by whoever ran the command, and
    // the DWG defect survived because the reassuring half was the visible half.
    `${verdict.ok && !ran.includes("dxf-oracle") ? "⚠ NO INDEPENDENT READER SAW THE DXF — the ezdxf oracle did not run.\n" : ""}` +
    `${verdict.ok && !ran.includes("pdf-oracle") ? "⚠ NO INDEPENDENT READER SAW THE PLOT — the poppler oracle did not run.\n" : ""}` +
    `${countsDisagree ? `⛔⛔ THE TWO REPORTERS OF THIS RUN DISAGREE — JSON says ${passed} passed / ${failed} failed, the summary line says ${proseP} / ${proseF}. The verdict is NOT ok.\n` : ""}` +
    `${fetched.ok ? "" : "⛔⛔ THE SIBLING FETCH WAS REFUSED — nothing else ran; see `=== fetch ===` above.\n"}` +
    `${
      Object.values(fetched.siblings).some((s) => s.fetched)
        ? `siblings compared at origin/main: ${Object.entries(fetched.siblings)
            .filter(([, s]) => s.fetched)
            .map(([k, s]) => `${k} ${s.sha.slice(0, 8)}`)
            .join(", ")}\n`
        : ""
    }` +
    `${rustPassed ? `rust: ${rustPassed} passed\n` : ""}` +
    `${!rustPassed && haveCargo ? "⚠ RUST REPORTED NO CLEAN TARGET — a target said FAILED, or none ran.\n" : ""}` +
    `${passed} passed, ${failed} failed, ${skipped} skipped across ${files} files ` +
    // ⚠ Loud, because a suite that is meant to skip NOTHING saying otherwise is
    // news, and it spent a day reading as `1 skipped` — small enough to scroll past.
    `${filesSkipped ? `(${filesSkipped} of those files skipped ENTIRELY) ` : ""}` +
    `${todo ? `⚠ + ${todo} todo, declared and never run ` : ""}` +
    `in ${verdict.duration.toFixed(0)}s\n` +
    `commit ${commit.slice(0, 7)}${dirty ? " (WORKING TREE DIRTY)" : ""} on ${branch}\n` +
    `${verdict.skippedSteps.length ? `steps NOT run: ${verdict.skippedSteps.join(", ")}\n` : ""}` +
    `witness: ${verdict.witness}\n` +
    "verdict written to gate-verdict.json\n",
);

/**
 * ⚠ The per-run directory is removed here and not earlier: the census reads it
 * mid-run. ⛔ A `mkdtemp` per run with no cleanup is a slow leak that nobody
 * notices until a disk does — the fix for a shared path should not become a
 * different kind of litter in `/tmp`.
 *
 * ⚠ `force` so a gate that never got as far as writing the JSON still exits
 * cleanly: cleanup must not be able to fail the run it is tidying after.
 */
rmSync(RUN_DIR, { recursive: true, force: true });

// ⛔⛔ 0 only for PASS — or for INCOMPLETE when `--allow-incomplete` asked for
// it. An incomplete run used to exit 0 here; see the header.
process.exitCode = gateExitCode(verdict, { allowIncomplete: ALLOW_INCOMPLETE });
