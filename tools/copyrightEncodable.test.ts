import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * The packaged licence text has to survive WiX, and WiX speaks code page 1252.
 *
 * ⛔⛔ **`light.exe` FAILS WITH LGHT0311 ON A CHARACTER IT CANNOT ENCODE**, and
 * `bundle.licenseFile` points every platform at this one file. The beta
 * agreement contained `▸`, outside cp1252, so **every Windows build had to
 * patch the licence text by hand** — an override carried outside the repository
 * and re-applied from memory each release.
 *
 * ⚠⚠ **From 0.6.6 the file is the Apache-2.0 licence and Draft's NOTICE, not the
 * agreement** (Draft went open source, 2026-10-10). Both are plain ASCII, so the
 * substitution below has nothing to do today; this file keeps asserting the
 * OUTPUT is encodable, and `NOTICE` is hand-written, so it can bring a `▸` back.
 *
 * ⚠ The paragraphs below describe the agreement era and are kept as history.
 *
 * ⚠⚠ **The source is NOT the place to fix it.** `eula.ts` is hashed and
 * acceptance is recorded against that hash — *"a change forces re-consent"* in
 * its own words — and the agreement a drafter reads is rendered from `eula.ts`
 * directly. `tools/genPackaging.mjs` therefore substitutes on the OUTPUT, where
 * the change is packaging metadata and cannot reach anybody's consent.
 *
 * ⚠ Exactly ONE character in the agreement needed replacing — `▸`. A first
 * scan said two, having read the whole of `eula.ts`: the `⚠`s are in that
 * module's TypeScript comments and never reach `EULA.markdown`. *The file and
 * the agreement are different scopes.* **The em dash needed nothing** — it sits
 * at 0x97 in cp1252.
 *
 * ⛔⛔ **AND THE GENERATOR, NOT THIS FILE, IS WHAT CATCHES A REGRESSION.**
 * Removing the substitution does not fail these tests: `genPackaging.mjs`
 * refuses to write an unencodable file at all, exits 1 naming the character,
 * and leaves the last good copy on disk. ▶ *So a mutation here "surviving" is
 * the layered defence working, not a vacuous test* — this file asserts the
 * generated artefact is clean, and the generator asserts it can never become
 * otherwise. **Recorded because "the mutation survived" reads as a dead guard
 * to anyone who does not run the generator too.**
 */
const ROOT = resolve(__dirname, "..");

/** cp1252's 0x80–0x9F block, which Latin-1 lacks and WiX accepts. */
const CP1252_EXTRA =
  "€‚ƒ„…†‡ˆ‰Š‹ŒŽ" +
  "‘’“”•–—˜™š›œžŸ";

const encodable = (ch: string) => ch.codePointAt(0)! <= 0xff || CP1252_EXTRA.includes(ch);

/**
 * ⛔ **GENERATE, THEN READ.** `src-tauri/gen/` is gitignored, and only `tauri
 * build` (its `beforeBuildCommand`) or `npm run packaging` writes it. Reading a
 * copy left by an earlier build passed on every machine that had built, and
 * failed with ENOENT on every fresh checkout: CI's gate.yml was red on main from
 * 2026-09-30, and so was the Mac. Running the real generator here also tests
 * TODAY's output rather than a stale one.
 */
execFileSync(process.execPath, ["--import", "tsx", resolve(ROOT, "tools/genPackaging.mjs")], {
  cwd: ROOT,
  stdio: ["ignore", "ignore", "pipe"],
});

describe("⛔ the packaged licence text is encodable by WiX", () => {
  const copyright = readFileSync(resolve(ROOT, "src-tauri/gen/copyright"), "utf8");

  it("⚠ the file is really being read — it carries the licence", () => {
    // Vacuity first: an empty or missing read would pass every check below.
    expect(copyright.length).toBeGreaterThan(1000);
    expect(copyright).toContain("Apache License");
    expect(copyright).toMatch(/^License: Apache-2\.0$/m);
  });

  it("⛔⛔ every character is in code page 1252", () => {
    const bad = [...new Set([...copyright])].filter((c) => !encodable(c));
    expect(
      bad.map((c) => `${c} U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`),
      "WiX's light.exe fails with LGHT0311 on these",
    ).toEqual([]);
  });

  /**
   * ⛔⛔ **THIS ASSERTED THAT `eula.ts` STILL HELD `▸`, AND WITH AN OPEN LICENCE IT WOULD HAVE
   * PASSED FOR THE WRONG REASON.** The agreement had a `▸` in its TEXT; the open licence has
   * none, but its generated module carries one in a TypeScript COMMENT ("Help ▸ Open an Issue
   * on GitHub…") — the same file-versus-text scope slip the note above records, inverted.
   * Measured 2026-10-13: with Draft's open `eula.ts` synced in, the old assertion stayed green.
   *
   * ▶ The sources of this file are `LICENSE` and `NOTICE` now. Both are ASCII, so the honest
   * statement is that the substitution has nothing to do — asserted, so the day a `▸` lands in
   * NOTICE this fails and says to re-read the generator, rather than passing by coincidence.
   */
  it("⚠⚠ the SOURCES are plain ASCII today, so the substitution is not what keeps this clean", () => {
    const sources = ["LICENSE", "NOTICE"].map((f) => readFileSync(resolve(ROOT, f), "utf8"));
    for (const src of sources) expect(src.length, "a source read as empty").toBeGreaterThan(100);
    const exotic = sources.flatMap((src) => [...src].filter((c) => c.codePointAt(0)! > 0x7e && c !== "\u00a0"));
    expect(
      exotic,
      "LICENSE or NOTICE now holds a non-ASCII character: check genPackaging.mjs's CP1252_SAFE handles it, then update this",
    ).toEqual([]);
  });
});
