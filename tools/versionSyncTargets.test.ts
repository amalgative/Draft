import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const TOOLS = resolve(fileURLToPath(new URL(".", import.meta.url)));
const read = (f: string): string => readFileSync(resolve(TOOLS, f), "utf8");

/**
 * ⛔⛔ **TWO LISTS THAT MUST AGREE, AND DID NOT.**
 *
 * `release.mjs` stages an explicit `RELEASE_WRITES` list and refuses at step 9 if
 * anything else changed while it ran — a guard added 2026-09-14 to stop a release
 * sweeping a peer's uncommitted work into its commit. Good guard.
 *
 * ⚠ But the list omitted `src-tauri/Cargo.toml`, which `version-sync.mjs` writes
 * and documents writing on its own line 9. So the release rewrote Cargo.toml at
 * step 8 and then refused at step 9 with *"files changed during the release that
 * it did not write"*, blaming a peer for its own output. **Every release was
 * blocked, and the message pointed away from the cause.**
 *
 * ⚠⚠ Found on the FIRST real cut after the guard landed — the guard and the bug
 * shipped in the same hour, and a dry run cannot catch it because step 8 does not
 * write on a dry run.
 *
 * This holds the two lists equal, by reading both rather than restating either.
 */
describe("⛔ every file version-sync writes is one the release expects to change", () => {
  const sync = read("version-sync.mjs");
  const release = read("release.mjs");

  /** The paths `version-sync.mjs` actually writes, read from its own source. */
  const syncTargets = (): string[] => {
    const found = new Set<string>();
    // ⛔⛔ NO EXTENSION WHITELIST. This read `\.(?:json|ts|toml)` and so could not
    // see `src-tauri/Cargo.lock` when version-sync gained it — the guard against a
    // list missing an entry, itself missing an entry, for the same reason.
    // ⛔ AND NO DIRECTORY REQUIREMENT. This read `"([^"]+\/[^"]+)"`, so a path with
    // no slash in it was invisible — and `COMMAND_REGISTER.html` (Q13, 2026-10-03)
    // lives at the root. The same blind spot as the extension whitelist, one
    // character over.
    for (const m of sync.matchAll(/const\s+\w*Path\s*=\s*"([^"]+)"/g)) found.add(m[1]);
    for (const m of sync.matchAll(/targets\.push\(\["([^"]+)"/g)) found.add(m[1]);
    // `src/version.ts` is written via a `tsPath` const in the same shape.
    for (const m of sync.matchAll(/const\s+tsPath\s*=\s*"([^"]+)"/g)) found.add(m[1]);
    return [...found];
  };

  const releaseWrites = (): string[] => {
    const block = release.slice(release.indexOf("const RELEASE_WRITES = ["));
    const end = block.indexOf("];");
    return [...block.slice(0, end).matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  };

  it("⚠ both lists were actually found — a scan of nothing agrees trivially", () => {
    expect(syncTargets().length, "no version-sync targets parsed").toBeGreaterThan(2);
    expect(releaseWrites().length, "no RELEASE_WRITES parsed").toBeGreaterThan(3);
  });

  it("⛔⛔ nothing version-sync writes is missing from RELEASE_WRITES", () => {
    const writes = releaseWrites();
    const missing = syncTargets().filter((t) => !writes.includes(t));
    expect(missing, "the release would refuse its own generated file at step 9").toEqual([]);
  });

  it("⚠ sees a target at the repository ROOT — the register's stamp", () => {
    expect(syncTargets()).toContain("COMMAND_REGISTER.html");
  });

  /** ⚠ The control: the check must be able to SEE a missing one. */
  it("⚠ detects a target that is absent from the list", () => {
    const writes = releaseWrites().filter((w) => w !== "src-tauri/Cargo.toml");
    expect(syncTargets().filter((t) => !writes.includes(t))).toContain("src-tauri/Cargo.toml");
  });
});
