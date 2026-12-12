/**
 * What a gate verdict MEANS — its exit code, and whether a release may be cut
 * on it. Shared by `tools/gate.mjs`, which writes `gate-verdict.json`, and
 * `tools/release.mjs`, which refuses to cut without one.
 *
 * ⚠ Pure functions in their own file because `gate.mjs` and `release.mjs` are
 * both top-level scripts — importing either RUNS it — and these are the two
 * decisions that most need a test.
 */

/**
 * ⚠ Every step a COMPLETE gate has run. `complete` in `gate.mjs` is computed from
 * this list and `release.mjs` checks the verdict against it, so the two cannot
 * disagree about what "complete" means.
 */
export const REQUIRED_STEPS = [
  // ⚠ 2026-10-18: a verdict from a gate that never fetched the siblings judged drift
  // against whatever ref was last fetched — see `tools/siblingFetch.mjs`.
  "fetch",
  "build",
  "test",
  "audit",
  "census",
  "webkit",
  "dxf-oracle",
  "pdf-oracle",
  "rust",
  "notices",
];

/** The gate's exit codes. */
export const GATE_EXIT = { PASS: 0, FAIL: 1, INCOMPLETE: 2 };

/**
 * ⛔⛔ **AN INCOMPLETE GATE EXITS NON-ZERO.** On 2026-10-06 a gate whose rust
 * and notices steps never ran — the build container was stopped after a reboot —
 * printed `PASS (INCOMPLETE)` and exited 0, and anything reading the exit code
 * (a script, `&& git push`, a person glancing at `$?`) read it as a pass.
 *
 * ⚠ `allowIncomplete` is for a machine that genuinely has no Rust toolchain or
 * no WebKitGTK — a Windows or macOS session. It must be ASKED for, on the
 * command line, so that a missing half is a decision somebody made rather than
 * a default nobody noticed. `release.mjs` never asks for it.
 */
export function gateExitCode({ ok, complete }, { allowIncomplete = false } = {}) {
  if (!ok) return GATE_EXIT.FAIL;
  if (!complete && !allowIncomplete) return GATE_EXIT.INCOMPLETE;
  return GATE_EXIT.PASS;
}

/** The one-word headline the gate prints, from the same decision. */
export function gateHeadline(verdict, opts = {}) {
  const code = gateExitCode(verdict, opts);
  if (code === GATE_EXIT.FAIL) return "FAIL";
  if (code === GATE_EXIT.INCOMPLETE) return "INCOMPLETE — NOT A PASS (exit 2; --allow-incomplete to accept)";
  return verdict.complete ? "PASS" : "PASS (INCOMPLETE — accepted by --allow-incomplete)";
}

const short = (sha) => (typeof sha === "string" && sha ? sha.slice(0, 8) : "(none)");

/**
 * Why a release must NOT be cut on this verdict, or `null` when it may.
 *
 *   `head`       — the commit being released (`git rev-parse HEAD`).
 *   `notBefore`  — ms since the epoch: the verdict must come from a gate that
 *                  STARTED at or after this, i.e. from this release run.
 *   `allowDirty` — paths the release itself has already written before the gate
 *                  ran (step 5's `surface.json`), which a dirty verdict may list.
 *
 * ⚠⚠ **Each refusal is a way a verdict can describe a DIFFERENT TREE than the
 * one being released**, and every one of them reads as green if unchecked:
 * a verdict left from an earlier commit, from an earlier run of this commit, or
 * from a tree with somebody's uncommitted edit in it.
 */
export function verdictRefusal(verdict, { head, notBefore = 0, allowDirty = [] } = {}) {
  if (verdict === null || verdict === undefined) {
    return "the gate wrote no gate-verdict.json — it crashed, or never ran";
  }
  if (typeof verdict !== "object") return "gate-verdict.json is not a verdict";
  if (!head || verdict.commit !== head) {
    return `the verdict is for commit ${short(verdict.commit)}, not ${short(head)} — it describes another tree`;
  }
  const started = Date.parse(verdict.started ?? "");
  if (!Number.isFinite(started) || started < notBefore) {
    return `the verdict started at ${verdict.started ?? "(no time)"}, before this release run — it is an earlier gate's`;
  }
  if (verdict.ok !== true) {
    const bad = Object.entries(verdict.steps ?? {})
      .filter(([, v]) => v !== "ok")
      .map(([k, v]) => `${k} (${v})`);
    return `the gate FAILED${bad.length ? ` — ${bad.join(", ")}` : ""}`;
  }
  const missing = REQUIRED_STEPS.filter((s) => verdict.steps?.[s] !== "ok");
  if (verdict.complete !== true || missing.length) {
    return `the gate was INCOMPLETE — never ran: ${missing.join(", ") || "(complete is false)"}`;
  }
  if (verdict.dirty) {
    if (!Array.isArray(verdict.dirtyPaths)) {
      return "the gate ran on a dirty tree and did not record which paths";
    }
    const foreign = verdict.dirtyPaths.filter((p) => !allowDirty.includes(p));
    if (foreign.length) {
      return `the gate ran on a tree with changes this release did not make: ${foreign.slice(0, 8).join(", ")}`;
    }
  }
  return null;
}
