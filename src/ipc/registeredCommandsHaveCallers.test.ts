import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see ipcSeam.test.ts
import { readFileSync, readdirSync } from "node:fs";

/**
 * ⚠⚠ **THE OTHER DIRECTION OF THE SEAM, WHICH NOTHING WAS ASKING ABOUT.**
 *
 * `ipcSeam.test.ts` checks that every `invoke("x")` names a command Rust
 * registers. **It never asks whether a REGISTERED command has a caller** — so a
 * complete, correct, compiled Rust command that nothing in the app ever calls
 * passes both compilers and that guard.
 *
 * Measured 2026-09-06: **three of them**, and one pair is Phase 7.3's own
 * API-key store, built and never wired. **That is the `startBridge` shape —
 * complete, correct, tested, dialled by nothing — sitting inside the blind side
 * of the guard built for this very seam.**
 *
 * ⚠ **A separate file rather than a fix to `ipcSeam.test.ts`**, whose header
 * says the scanner is shared verbatim with `amalgative_manage` and Redline and
 * that a fix belongs in all three. **This is a new question, not a repair to
 * that scanner**, and it is Draft-only until somebody decides otherwise.
 *
 * ⚠ It is a RATCHET, not a pass/fail: the inventory below may only shrink, and
 * the second case fails when it shrinks so the list cannot quietly go stale.
 *
 * ⚠⚠ **AND THIS FILE IS NOW A FALSE HIT FOR ANYONE SWEEPING BY HAND.** It has
 * to NAME what it watches, so `grep -rn secrets_load src/` finds it here and
 * reports the orphan as called. **A re-sweep run after this landed reported ZERO
 * orphans.** Exclude test files — every sweep in this repo already should, and
 * this is the reason it stops being optional.
 */

/**
 * Registered, and called by nothing in `src/`.
 *
 * ⚠ Each needs a decision — wire it, or delete it — and neither is made by
 * leaving it here. **Listing it is what stops it passing for shipped.**
 */
const UNCALLED_TAURI_COMMANDS = [
  /**
   * ⚠ "Open (or create) an `.amdr` drawing; returns its schema version."
   * Whether this is dead or waiting for something is not a judgement this file
   * can make — flagged to the PM 2026-09-06.
   */
  "amdr_open",
  /*
   * ⚠⚠ **`secrets_load` and `secrets_save` CAME OFF THIS LIST on 2026-09-06**,
   * wired by `AIKEY` — §7.3's key store, written long before anything called it.
   * **The downward case is what forced the removal**: it fails when a declared
   * entry gains a caller, so the list could not quietly keep claiming them.
   */
  /*
   * ⚠⚠ **`read_file_head_base64` CAME OFF THIS LIST on 2026-10-19 — deleted,
   * not wired.** It was the fourth orphan, registered as `convert::` where two
   * sweeps scoped to `commands::` could not see it. It belonged to the external
   * converter's Rust seam, which was removed by ruling (Draft never runs an
   * outside program to open a file); the sniffer reads whole files through
   * `read_file_base64`.
   */
];

const ROOT = decodeURIComponent(new URL("../../", import.meta.url).pathname);

/** Every non-test `.ts`/`.tsx` under `src/`, with its text. */
function sources(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = `${dir}${e.name}`;
    if (e.isDirectory()) sources(`${full}/`, out);
    else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
      out.push(readFileSync(full, "utf8"));
    }
  }
  return out;
}

/**
 * The names inside `generate_handler!`.
 *
 * ⚠ Read from `lib.rs` rather than from `pub fn`: several commands live in
 * `licensing.rs`, `updater.rs` and `print/`, and a command that is defined but
 * NOT registered is a different defect that `ipcSeam.test.ts` already covers.
 */
function registered(): string[] {
  const lib = readFileSync(`${ROOT}src-tauri/src/lib.rs`, "utf8");
  const start = lib.indexOf("generate_handler!");
  const block = lib.slice(start, lib.indexOf("])", start));
  return [...new Set([...block.matchAll(/::([a-z_0-9]+)/g)].map((m) => m[1]!))].sort();
}

/**
 * The names some `invoke` in `src/` actually asks for.
 *
 * ⚠⚠ **The GENERIC is why this pattern is not `invoke\("`.** Most calls are
 * written `invoke<string | null>("settings_load")`, which contains no `invoke("`
 * at all — **a first sweep with the naive pattern reported twenty orphans,
 * including one wired an hour earlier.**
 */
function called(): Set<string> {
  const out = new Set<string>();
  for (const text of sources(ROOT + "src/")) {
    for (const m of text.matchAll(/invoke(?:<[^>]*>)?\(\s*"([a-z_0-9]+)"/g)) out.add(m[1]!);
  }
  return out;
}

describe("⚠⚠ every registered Tauri command has a caller, or is declared", () => {
  /**
   * ⚠⚠ **The vacuity guard, and it is the important one.** A broken handler
   * regex yields NO registered commands, therefore no orphans, therefore a
   * green ratchet — **the failure direction that reads as success.**
   */
  it("the scan can read both sides", () => {
    const reg = registered();
    expect(reg.length, "generate_handler! read as empty — the scanner is broken").toBeGreaterThan(
      40,
    );
    expect(reg).toContain("settings_save");
    const calls = called();
    expect(calls.size, "no invoke() found in src/ — the scanner is broken").toBeGreaterThan(30);
    // ⚠ A command known to be wired must read as CALLED, or the pattern is wrong
    // in the direction that invents orphans.
    expect(calls).toContain("settings_load");
  });

  it("nothing new is registered and left uncalled", () => {
    const calls = called();
    const orphans = registered().filter((n) => !calls.has(n));
    const unexpected = orphans.filter((n) => !UNCALLED_TAURI_COMMANDS.includes(n));
    expect(
      unexpected,
      "registered in lib.rs and called by nothing — wire it, delete it, or declare it above",
    ).toEqual([]);
  });

  /**
   * ⚠⚠ **The other side of the ratchet.** A list that only ever grows is a
   * backlog; one that is never checked downwards becomes folk knowledge. This
   * fails when an entry gets wired, which is the good failure.
   */
  it("the declared inventory is still accurate — remove what has been wired", () => {
    const calls = called();
    const stale = UNCALLED_TAURI_COMMANDS.filter((n) => calls.has(n));
    expect(stale, "these now HAVE callers — take them off the list above").toEqual([]);
  });
});
