#!/usr/bin/env node
/**
 * Two questions the public repository's workflows ask before they spend time or publish,
 * as a tool so the answers are testable rather than shell in a YAML file.
 *
 *     node tools/ciChecks.mjs kernel-public       the lockfile pins the PUBLIC kernel
 *     node tools/ciChecks.mjs kernel-installed    npm installed exactly the pinned commit
 *     node tools/ciChecks.mjs gate-passed <sha>   the gate workflow passed on that commit
 *
 * Exit 0 yes, 1 no (and why), 2 cannot tell.
 *
 * ## kernel-public
 *
 * ⚠ Since 2026-10-27 the workflows hold no key to the private kernel: the kernel goes public
 * with Draft, and `tools/kernelSwitch.mjs` moves the pin to its public address. A pin still on
 * any other address makes `npm ci` fail with a git clone error that reads like a broken
 * dependency, so this asks first, without installing anything, and names the remedy. The
 * public address is `kernelSwitch.mjs`'s own `PUBLIC_URL`, never a second copy.
 *
 * ## kernel-installed
 *
 * ⚠⚠ That the kernel tested against is the one PINNED. The lockfile carries a commit, and this
 * asserts the tree on disk is that commit. It reads npm's INSTALL-TIME record
 * (`node_modules/.package-lock.json`), not `package-lock.json` twice: the installed package
 * carries no `gitHead`, so comparing the lock with the tree's own field compares a value with
 * nothing and passes. Both absences are failures — a check that cannot read its subject has
 * abstained, and abstaining looks identical to green.
 *
 * ## gate-passed
 *
 * ⛔ The signed builds publish, and the web build deploys, only a commit the GATE passed
 * (`gate.yml`, on a push to main or by hand — never a pull request's run, which tested a
 * merge). A tag is usually pushed right after its commit, so a gate still running is WAITED
 * for (up to 90 minutes), and only a finished, successful one says yes.
 */
import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { PUBLIC_URL } from "./kernelSwitch.mjs";

export const KERNEL_KEY = "node_modules/@amalgative/geometry-kernel";
export const EXIT = { YES: 0, NO: 1, UNKNOWN: 2 };

/** `git+https://github.com/x/y.git` and `git+ssh://git@github.com/x/y.git` → `github.com/x/y` */
export const repoOf = (url) =>
  String(url ?? "")
    .replace(/#.*$/, "")
    .replace(/^git\+/, "")
    .replace(/^[a-z]+:\/\/(?:[^@/]+@)?/, "")
    .replace(/\.git$/, "")
    .toLowerCase();

/** Why the lock does NOT pin the public kernel, or null. */
export function kernelPublicRefusal(lock, publicUrl = PUBLIC_URL) {
  const resolved = lock?.packages?.[KERNEL_KEY]?.resolved;
  if (!resolved) return "package-lock.json pins no commit for @amalgative/geometry-kernel";
  if (!/#[0-9a-f]{40}$/.test(resolved)) return `the kernel's pin is not a full commit: ${resolved.replace(/^.*#/, "#")}`;
  if (repoOf(resolved) !== repoOf(publicUrl)) {
    return (
      `the kernel is pinned to a repository that is not its public one (${repoOf(publicUrl)}). ` +
      "A public runner cannot fetch it. Move the pin: node tools/kernelSwitch.mjs --sha <public commit>"
    );
  }
  return null;
}

/** Why the installed kernel is NOT the pinned one, or null. */
export function kernelInstalledRefusal(lock, installed) {
  const want = String(lock?.packages?.[KERNEL_KEY]?.resolved ?? "").split("#")[1] ?? "";
  const got = String(installed?.packages?.[KERNEL_KEY]?.resolved ?? "").split("#")[1] ?? "";
  if (!want) return "package-lock.json does not pin a commit for the kernel";
  if (!got) return "npm recorded no resolved commit for the kernel";
  if (want !== got) return `kernel mismatch — pinned ${want} but installed ${got}`;
  return null;
}

/**
 * The gate's verdict on a commit, from the workflow runs GitHub lists for it:
 * "passed" | "failed" | "pending" | "none". A pull request's run is not counted.
 * ⚠ The NEWEST counted run decides: a red run after a green one says "failed", and a green
 * one after a red one says "passed" — the latest word on that commit, not the kindest.
 */
export function gateVerdictOf(runs) {
  const counted = (runs ?? [])
    .filter((r) => r && (r.event === "push" || r.event === "workflow_dispatch"))
    .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));
  if (!counted.length) return "none";
  const newest = counted[0];
  if (newest.status !== "completed") return "pending";
  return newest.conclusion === "success" ? "passed" : "failed";
}

const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

function gatePassed(sha, { attempts = 90, intervalMs = 60_000 } = {}) {
  const repo = process.env.GITHUB_REPOSITORY;
  if (!/^[0-9a-f]{40}$/.test(sha ?? "")) return [EXIT.UNKNOWN, `gate-passed needs a full commit sha, not "${sha}"`];
  if (!repo) return [EXIT.UNKNOWN, "GITHUB_REPOSITORY is not set — this asks about a run on GitHub"];
  for (let i = 0; i < attempts; i++) {
    const r = spawnSync(
      "gh",
      ["api", `repos/${repo}/actions/workflows/gate.yml/runs?head_sha=${sha}&per_page=50`, "--jq", ".workflow_runs"],
      { encoding: "utf8" },
    );
    if (r.status !== 0) return [EXIT.UNKNOWN, `cannot list the gate's runs: ${(r.stderr || r.stdout || "").trim()}`];
    const verdict = gateVerdictOf(JSON.parse(r.stdout || "[]"));
    if (verdict === "passed") return [EXIT.YES, `the gate passed on ${sha}`];
    if (verdict === "failed") return [EXIT.NO, `the gate FAILED on ${sha} — nothing is published from a commit it refused`];
    if (verdict === "none") return [EXIT.NO, `the gate never ran on ${sha} — push the commit to main and let it pass first`];
    process.stdout.write(`the gate is still running on ${sha}; waiting (${i + 1}/${attempts})\n`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, intervalMs);
  }
  return [EXIT.NO, `the gate did not finish on ${sha} in time`];
}

export function main(argv) {
  const [what, arg] = argv;
  if (what === "kernel-public") {
    const why = kernelPublicRefusal(readJson("package-lock.json"));
    return why ? [EXIT.NO, why] : [EXIT.YES, `the kernel is pinned to its public repository, ${repoOf(PUBLIC_URL)}`];
  }
  if (what === "kernel-installed") {
    if (!existsSync("node_modules/.package-lock.json")) return [EXIT.NO, "node_modules/.package-lock.json is missing — run npm ci first"];
    const why = kernelInstalledRefusal(readJson("package-lock.json"), readJson("node_modules/.package-lock.json"));
    return why ? [EXIT.NO, why] : [EXIT.YES, "the installed kernel is the pinned commit"];
  }
  if (what === "gate-passed") return gatePassed(arg);
  return [EXIT.UNKNOWN, "usage: node tools/ciChecks.mjs kernel-public | kernel-installed | gate-passed <sha>"];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [code, message] = main(process.argv.slice(2));
  // ⚠ As a workflow annotation when it fails, so the reason is on the run's summary page.
  if (code === EXIT.YES) process.stdout.write(`${message}\n`);
  else process.stdout.write(`${process.env.GITHUB_ACTIONS ? "::error::" : ""}${message}\n`);
  process.exitCode = code;
}
