#!/usr/bin/env node
/**
 * **Moves Draft's geometry-kernel pin from the private repository to the public one,
 * in one mechanical step. It never pushes and never commits.**
 *
 * The kernel goes public with Draft at 0.6.6, under Apache-2.0, at
 * github.com/amalgative/GeoK (ruled 2026-10-10). Its first public commit is ONE fresh
 * commit without history, so no SHA Draft pins today exists there: the pin has to
 * move to that commit, and three things move with it. This tool does them together,
 * so the switch is a small commit that a reader can check line by line.
 *
 *     node tools/kernelSwitch.mjs --sha <first public commit> [--url <git url>]
 *                                 [--dry-run] [--regenerate]
 *
 * ## What it does, in order
 *
 * 1. **Checks the target, writing nothing.** The commit must be a full 40-character
 *    SHA, reachable from a branch or tag of the repository at `--url` (default
 *    `git+https://github.com/amalgative/GeoK.git`), and its `package.json` must name
 *    `@amalgative/geometry-kernel` and say `"license": "Apache-2.0"`. ⛔ Anything else
 *    is REFUSED: the exemption this tool removes is only safe to remove from a kernel
 *    that is no longer under its own terms. It also lists, as warnings, any kernel
 *    source file a Draft test reads by path (`node_modules/@amalgative/geometry-kernel/
 *    src/...`, found by scanning `src/` and `tools/`) that the target does not carry.
 * 2. **Rewrites the `package.json` dependency** to `<url>#<sha>`, one line.
 * 3. **Runs `npm install --package-lock-only --ignore-scripts`** and compares the old
 *    and new lock. ⛔ Anything changed outside the kernel's own two places (its line
 *    in the root package's `dependencies` and its `node_modules/...` entry) is
 *    REFUSED, and `package.json` and the lock are put back as they were.
 * 4. **Removes the kernel's `firstParty` exemption** from `tools/notices.config.json`,
 *    and every `firstPartyOwners` entry no remaining exemption uses. With the kernel
 *    gone, both are empty: the kernel is audited like any other package. The edit is
 *    textual, so the hand formatting of the file survives, and then checked
 *    semantically: the parsed result must equal the parsed original minus exactly
 *    those keys.
 * 5. **Prints the rest** — `npm ci`, the notices regeneration inside `amdr-build`, the
 *    ownership fix, tsc and the suite. `--regenerate` runs the first three instead.
 *
 * `--dry-run` stops after step 1 and says what it would change.
 *
 * ## Exit
 *
 *   0  switched (or, with --dry-run, the target passed every check)
 *   1  refused; nothing is left changed
 *   2  switched, but `--regenerate` failed: the pin moved and notices are stale
 *
 * ⚠ The `firstParty` mechanism itself stays (`tools/noticesFirstParty.mjs`): it is
 * inert with an empty list, and removing it would be a second change in a commit
 * that should be only the switch.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const KERNEL = "@amalgative/geometry-kernel";
export const PUBLIC_URL = "git+https://github.com/amalgative/GeoK.git";
export const REQUIRED_LICENSE = "Apache-2.0";
const LOCK_KEY = `node_modules/${KERNEL}`;
const CONFIG = "tools/notices.config.json";
export const EXIT = { OK: 0, REFUSED: 1, STALE_NOTICES: 2 };

/* -- arguments --------------------------------------------------------------- */

export function parseArgs(argv) {
  const o = {
    sha: null,
    url: PUBLIC_URL,
    repo: resolve(dirname(fileURLToPath(import.meta.url)), ".."),
    dryRun: false,
    regenerate: false,
    problems: [],
  };
  const value = (i, flag) => {
    const v = argv[i + 1];
    if (v === undefined || v.startsWith("--")) o.problems.push(`${flag} needs a value`);
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--sha") o.sha = value(i++, a);
    else if (a === "--url") o.url = value(i++, a);
    else if (a === "--repo") o.repo = resolve(value(i++, a) ?? ".");
    else if (a === "--dry-run") o.dryRun = true;
    else if (a === "--regenerate") o.regenerate = true;
    else o.problems.push(`unknown argument ${a}`);
  }
  if (!o.sha) o.problems.push("name the first public commit: --sha <40-character sha>");
  else if (!/^[0-9a-f]{40}$/.test(o.sha))
    o.problems.push(`--sha must be a full 40-character lower-case sha, not "${o.sha}" — a prefix resolves and then drifts`);
  if (o.url && !/^git\+(https|ssh|file):\/\//.test(o.url))
    o.problems.push(`--url must be a git+https://, git+ssh:// or git+file:// URL, not "${o.url}"`);
  if (o.dryRun && o.regenerate) o.problems.push("--dry-run and --regenerate contradict each other");
  return o;
}

/** `git+https://host/x.git` → `https://host/x.git`: what git itself is given. */
export const gitUrlOf = (url) => url.replace(/^git\+/, "");

/* -- the target ---------------------------------------------------------------- */

/**
 * Why the kernel package.json read at the target commit may NOT be switched to, or
 * null. Pure, so the refusals are testable without a repository.
 */
export function targetPackageRefusal(pkg) {
  if (!pkg || typeof pkg !== "object") return "the target commit has no readable package.json";
  if (pkg.name !== KERNEL) return `the target's package.json names "${pkg.name}", not ${KERNEL}`;
  if (pkg.license !== REQUIRED_LICENSE)
    return (
      `the target's package.json says "license": ${JSON.stringify(pkg.license ?? null)}, not "${REQUIRED_LICENSE}". ` +
      `The firstParty exemption may only be removed from a kernel under public terms`
    );
  return null;
}

/**
 * Fetch `url` into a throwaway bare clone and answer for `sha` there: is it a commit,
 * is it reachable from a published ref, and what does its package.json say.
 * `run` is injected for the tests.
 */
export function inspectTarget(url, sha, { run = git, scratch = tmpdir() } = {}) {
  const dir = mkdtempSync(join(scratch, "kernelSwitch-"));
  try {
    const clone = run(["clone", "--bare", "--quiet", "--filter=blob:none", gitUrlOf(url), dir]);
    if (clone.status !== 0) return { refusal: `cannot fetch ${url}: ${said(clone)}` };
    const isCommit = run(["-C", dir, "cat-file", "-e", `${sha}^{commit}`]);
    if (isCommit.status !== 0) return { refusal: `${sha} is not a commit in ${url}` };
    const refs = run(["-C", dir, "for-each-ref", "--contains", sha, "--format=%(refname)", "refs/heads", "refs/tags"]);
    const containing = String(refs.stdout ?? "").split("\n").filter(Boolean);
    if (refs.status !== 0 || !containing.length)
      return { refusal: `${sha} is in ${url} but no branch or tag reaches it — an unreachable commit can be collected` };
    const show = run(["-C", dir, "show", `${sha}:package.json`]);
    let pkg = null;
    try {
      pkg = show.status === 0 ? JSON.parse(String(show.stdout)) : null;
    } catch {
      pkg = null;
    }
    const refusal = targetPackageRefusal(pkg);
    if (refusal) return { refusal };
    const tree = run(["-C", dir, "ls-tree", "-r", "--name-only", sha]);
    const files = new Set(String(tree.stdout ?? "").split("\n").filter(Boolean));
    return { refusal: null, pkg, refs: containing, files };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Kernel source files a Draft test reads BY PATH, found by scanning rather than
 * listed: a list here would go stale the day a test reads one more.
 */
export function kernelFilesDraftReads(repo) {
  const found = new Set();
  const re = /node_modules\/@amalgative\/geometry-kernel\/((?:src|i18n)\/[A-Za-z0-9_./-]+\.[a-z]+)/g;
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      const p = join(d, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (/\.(ts|tsx|mjs|js)$/.test(name)) for (const m of readFileSync(p, "utf8").matchAll(re)) found.add(m[1]);
    }
  };
  for (const top of ["src", "tools"]) if (existsSync(join(repo, top))) walk(join(repo, top));
  return [...found].sort();
}

/* -- package.json -------------------------------------------------------------- */

/**
 * The package.json text with the kernel dependency pointed at `url#sha`, touching
 * that one line. Throws if the dependency is not there exactly once.
 */
export function rewritePin(text, url, sha) {
  const pkg = JSON.parse(text);
  const old = pkg.dependencies?.[KERNEL];
  if (typeof old !== "string") throw new Error(`package.json has no ${KERNEL} dependency`);
  const line = `${JSON.stringify(KERNEL)}: ${JSON.stringify(old)}`;
  const at = text.indexOf(line);
  if (at < 0 || text.indexOf(line, at + 1) >= 0) throw new Error(`the ${KERNEL} line is not in package.json exactly once`);
  const next = `${text.slice(0, at)}${JSON.stringify(KERNEL)}: ${JSON.stringify(`${url}#${sha}`)}${text.slice(at + line.length)}`;
  const want = { ...pkg, dependencies: { ...pkg.dependencies, [KERNEL]: `${url}#${sha}` } };
  if (JSON.stringify(JSON.parse(next)) !== JSON.stringify(want)) throw new Error("the package.json rewrite changed more than the pin");
  return { text: next, old };
}

/* -- package-lock.json ---------------------------------------------------------- */

/**
 * Everything that differs between two parsed locks OUTSIDE the kernel's own two
 * places, as readable paths. Empty means the lock diff is only the kernel.
 */
export function lockChangesBeyondKernel(before, after) {
  const strip = (lock) => {
    const c = JSON.parse(JSON.stringify(lock));
    if (c.packages) {
      delete c.packages[LOCK_KEY];
      if (c.packages[""]?.dependencies) delete c.packages[""].dependencies[KERNEL];
    }
    if (c.dependencies) delete c.dependencies[KERNEL]; // lockfileVersion 1 shape, never expected
    return c;
  };
  const out = [];
  const diff = (a, b, path) => {
    if (JSON.stringify(a) === JSON.stringify(b)) return;
    if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], [...path, k]);
      return;
    }
    out.push(`${path.join(" › ") || "(root)"}: ${a === undefined ? "added" : b === undefined ? "removed" : "changed"}`);
  };
  diff(strip(before), strip(after), []);
  return out;
}

/** What the new lock must say about the kernel itself, or a reason it does not. */
export function lockKernelRefusal(lock, url, sha) {
  const e = lock.packages?.[LOCK_KEY];
  if (!e) return `the new lock has no ${LOCK_KEY} entry`;
  if (typeof e.resolved !== "string" || !e.resolved.endsWith(`#${sha}`)) return `the new lock resolves the kernel to ${e.resolved}, not #${sha}`;
  if (e.license !== REQUIRED_LICENSE) return `the new lock records the kernel's licence as ${JSON.stringify(e.license ?? null)}`;
  const declared = lock.packages?.[""]?.dependencies?.[KERNEL];
  if (declared !== `${url}#${sha}`) return `the new lock's root dependency reads ${declared}`;
  return null;
}

/* -- tools/notices.config.json -------------------------------------------------- */

/** The index just past the JSON value that starts at `i` (an object or array), honouring strings. */
function endOfValue(text, i) {
  let depth = 0;
  let inString = false;
  for (let j = i; j < text.length; j++) {
    const ch = text[j];
    if (inString) {
      if (ch === "\\") j++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[") depth++;
    else if (ch === "}" || ch === "]") {
      depth--;
      if (depth === 0) return j + 1;
    }
  }
  throw new Error("unbalanced JSON");
}

/** Replace the value of top-level `"key": …` in `text` by `replacement`, textually. */
function replaceValue(text, key, replacement) {
  const m = new RegExp(`\\n(\\s*)${JSON.stringify(key).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*:\\s*`).exec(text);
  if (!m) throw new Error(`${CONFIG} has no "${key}"`);
  const start = m.index + m[0].length;
  return `${text.slice(0, start)}${replacement}${text.slice(endOfValue(text, start))}`;
}

/**
 * The config text with every `firstParty` entry for the kernel removed, and every
 * `firstPartyOwners` entry no remaining exemption uses. Returns the removed keys
 * and owners. The result is checked against the parsed expectation, so a textual
 * slip cannot change anything else.
 */
export function dropKernelExemption(text) {
  const cfg = JSON.parse(text);
  const removed = Object.keys(cfg.firstParty ?? {}).filter((k) => k.startsWith(`${KERNEL}@`));
  const keep = Object.fromEntries(Object.entries(cfg.firstParty ?? {}).filter(([k]) => !removed.includes(k)));
  const owners = cfg.firstPartyOwners ?? [];
  const used = (o) =>
    Object.values(keep).some((row) => String(row?.repository ?? "").toLowerCase().startsWith(`${o.toLowerCase()}/`));
  const keptOwners = owners.filter(used);
  const droppedOwners = owners.filter((o) => !used(o));
  if (!removed.length && !droppedOwners.length) return { text, removed, droppedOwners };

  let next = text;
  if (cfg.firstParty !== undefined) {
    next = replaceValue(
      next,
      "firstParty",
      Object.keys(keep).length ? JSON.stringify(keep, null, 2).replace(/\n/g, "\n  ") : "{}",
    );
  }
  if (cfg.firstPartyOwners !== undefined) next = replaceValue(next, "firstPartyOwners", JSON.stringify(keptOwners));

  const want = { ...cfg };
  if (cfg.firstParty !== undefined) want.firstParty = keep;
  if (cfg.firstPartyOwners !== undefined) want.firstPartyOwners = keptOwners;
  if (JSON.stringify(JSON.parse(next)) !== JSON.stringify(want))
    throw new Error(`the ${CONFIG} edit changed more than the kernel's exemption`);
  return { text: next, removed, droppedOwners };
}

/* -- running things ---------------------------------------------------------------- */

function git(args, opts = {}) {
  return spawnSync("git", args, { encoding: "utf8", ...opts });
}
const said = (r) => `${r.stderr ?? ""}${r.stdout ?? ""}`.trim().split("\n").slice(-3).join(" ") || `exit ${r.status}`;

/** The regeneration commands for this machine, as text: what `--regenerate` runs. */
export function nextSteps(repo, container = "amdr-build") {
  const node = process.execPath;
  return [
    `TMPDIR=$HOME/.cache/amdr-tmp npm ci`,
    `podman exec -w ${JSON.stringify(repo)} -e PATH=${dirname(node)}:/usr/local/bin:/usr/bin:/bin ${container} ${node} tools/notices.mjs`,
    `podman unshare chown 0:0 ${JSON.stringify(join(repo, "src/generated/notices.ts"))}`,
    `grep NOTICE_COUNT src/generated/notices.ts`,
    `npx tsc --noEmit -p . && TMPDIR=$HOME/.cache/amdr-tmp npx vitest run`,
  ];
}

async function regenerate(repo, log) {
  const env = { ...process.env, TMPDIR: process.env.TMPDIR ?? join(process.env.HOME ?? "", ".cache/amdr-tmp") };
  log("\n▶ npm ci\n");
  const ci = spawnSync("npm", ["ci"], { cwd: repo, env, stdio: "inherit" });
  if (ci.status !== 0) return `npm ci failed (exit ${ci.status})`;

  const { findCargo, noticesCommand } = await import("./cargoRoute.mjs");
  const { route, why } = findCargo({ cwd: repo, log: (m) => log(`  ${m}`) });
  if (!route) return `no route to cargo for the notices: ${why}`;
  const [cmd, args] = noticesCommand(route, ["tools/notices.mjs"], { cwd: repo });
  log(`\n▶ ${cmd} ${args.join(" ")}\n`);
  const n = spawnSync(cmd, args, { cwd: repo, env, stdio: "inherit" });
  if (n.status !== 0) return `tools/notices.mjs failed (exit ${n.status})`;
  if (route.how !== "PATH") {
    // ⚠ What the container wrote; `0:0` inside the user namespace is the host user.
    const own = spawnSync("podman", ["unshare", "chown", "0:0", join(repo, "src/generated/notices.ts")], { encoding: "utf8" });
    if (own.status !== 0) return `podman unshare chown failed: ${said(own)}`;
  }
  const count = /export const NOTICE_COUNT = (\d+);/.exec(readFileSync(join(repo, "src/generated/notices.ts"), "utf8"))?.[1];
  log(`\nnotices regenerated: NOTICE_COUNT = ${count}\n`);
  return null;
}

/* -- main ----------------------------------------------------------------------- */

export async function main(argv, { log = (m) => process.stdout.write(m), err = (m) => process.stderr.write(m) } = {}) {
  const o = parseArgs(argv);
  const refuse = (why) => {
    err(`\n⛔ kernelSwitch REFUSED: ${why}\n`);
    return EXIT.REFUSED;
  };
  if (o.problems.length) return refuse(o.problems.join("; "));
  const at = (p) => join(o.repo, p);

  /* the three files this writes must be as committed, so the diff is the switch's alone */
  const owned = ["package.json", "package-lock.json", CONFIG, "src/generated/notices.ts"];
  const dirty = git(["-C", o.repo, "status", "--porcelain", "--", ...owned]);
  if (dirty.status !== 0) return refuse(`cannot read the working tree's state: ${said(dirty)}`);
  if (String(dirty.stdout).trim()) return refuse(`uncommitted changes in ${owned.join(", ")}:\n${dirty.stdout}`);

  const pkgText = readFileSync(at("package.json"), "utf8");
  const current = JSON.parse(pkgText).dependencies?.[KERNEL];
  if (current === `${o.url}#${o.sha}`) return refuse(`package.json already pins ${current}`);

  /* 1. the target, writing nothing */
  log(`▶ checking ${o.url}#${o.sha}\n`);
  const target = inspectTarget(o.url, o.sha);
  if (target.refusal) return refuse(target.refusal);
  log(`  reachable from ${target.refs.join(", ")}; ${target.pkg.name}@${target.pkg.version}, "license": "${target.pkg.license}"\n`);
  const missing = kernelFilesDraftReads(o.repo).filter((f) => !target.files.has(f));
  for (const f of missing) log(`  ⚠ a Draft test reads ${f} from the kernel, and the target does not carry it\n`);

  let pin, cfg;
  try {
    pin = rewritePin(pkgText, o.url, o.sha);
    cfg = dropKernelExemption(readFileSync(at(CONFIG), "utf8"));
  } catch (e) {
    return refuse(e.message);
  }
  log(`  package.json: ${pin.old}\n             → ${o.url}#${o.sha}\n`);
  log(`  ${CONFIG}: firstParty −${cfg.removed.length} (${cfg.removed.join(", ") || "none"}), firstPartyOwners −${cfg.droppedOwners.length}\n`);
  if (o.dryRun) {
    log("\n--dry-run: the target passes; nothing written.\n");
    return EXIT.OK;
  }

  /* 2 + 3. package.json and the lock, put back together on any refusal */
  const lockText = readFileSync(at("package-lock.json"), "utf8");
  const restore = () => {
    writeFileSync(at("package.json"), pkgText);
    writeFileSync(at("package-lock.json"), lockText);
  };
  writeFileSync(at("package.json"), pin.text);
  log("\n▶ npm install --package-lock-only --ignore-scripts\n");
  const npm = spawnSync("npm", ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"], {
    cwd: o.repo,
    encoding: "utf8",
  });
  if (npm.status !== 0) {
    restore();
    return refuse(`npm install --package-lock-only failed: ${said(npm)}`);
  }
  const newLock = JSON.parse(readFileSync(at("package-lock.json"), "utf8"));
  const beyond = lockChangesBeyondKernel(JSON.parse(lockText), newLock);
  const kernelRow = lockKernelRefusal(newLock, o.url, o.sha);
  if (beyond.length || kernelRow) {
    restore();
    return refuse(
      [kernelRow, beyond.length && `the lock changed beyond the kernel's entry:\n  ${beyond.join("\n  ")}`]
        .filter(Boolean)
        .join("\n"),
    );
  }
  log(`  the lock's diff is the kernel's entry only: ${newLock.packages[LOCK_KEY].resolved}\n`);

  /* 4. the exemption */
  writeFileSync(at(CONFIG), cfg.text);
  log(`  ${CONFIG}: the kernel's firstParty exemption removed\n`);

  /* 5. the rest */
  if (o.regenerate) {
    const why = await regenerate(o.repo, log);
    if (why) {
      err(`\n⚠ the pin moved, but ${why}. Notices are STALE until regenerated.\n`);
      return EXIT.STALE_NOTICES;
    }
  } else {
    log("\nNext, on this machine:\n");
    for (const s of nextSteps(o.repo)) log(`  ${s}\n`);
  }
  log(`\nThen read the diff: ${owned.join(", ")}. Nothing has been committed.\n`);
  return EXIT.OK;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}

