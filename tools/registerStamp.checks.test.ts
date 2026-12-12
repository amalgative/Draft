import { describe, expect, it } from "vitest";
import { runUnless } from "../src/testing/privateFixtures";
// @ts-expect-error no @types/node in this app tsconfig; see net/versionDrift.test.ts
import { existsSync, readFileSync } from "node:fs";
import { registerStampOf, stampRegister } from "./registerStamp.mjs";
import { displayOf } from "./versionStrings.mjs";

/**
 * ⛔ **THE REGISTER'S STAMP SAID 0.6.3 B FOR WEEKS.** `COMMAND_REGISTER.html`'s
 * title block names the build it measured, and nothing derived it. Decided
 * 2026-10-03 (REVIEW_SWEEP_2026-10-02 Q13, option a): version-sync writes it,
 * and `release.mjs` stages it in the release commit.
 *
 * ⚠⚠ **NOT "the stamp equals version.json".** That reads as the same check and
 * is not: it would re-derive the stamp here, a second copy of the rule beside
 * version-sync's, and could agree with version.json while version-sync wrote
 * something else. This asks the question `version-sync --check` asks — **would
 * the sync change the file?** — through the same pure function the sync calls.
 * It never writes the real file; `versionSync.checks.test.ts` drives the script
 * itself in throwaway fixtures.
 *
 * ⚠ At a release commit this holds, because `release.mjs` step 8 runs the sync
 * before step 9 commits, and the register is on its RELEASE_WRITES.
 */
const V = (o: Record<string, unknown>) => o as never;

const STAMP_LINE = "        AMALGATIVE DRAFT <b>0.6.3 B</b> + main<br>\n";
const page = (stamp = STAMP_LINE): string =>
  `<div class="stamp">\n${stamp}        BRANCH <b>main</b><br>\n</div>\n`;

describe("⛔ the Command Register's stamp is a version-sync target", () => {
  /**
   * ⚠ The register is INTERNAL (decided 2026-10-18) and the public snapshot leaves it out
   * (`tools/publicSnapshot.json`), so there this one test has nothing to read and SKIPS.
   * `version-sync.mjs` skips an absent register for the same reason. Here it is present,
   * and the test runs; the stamp logic below runs everywhere.
   */
  runUnless(!existsSync("COMMAND_REGISTER.html") && "the Command Register is internal, and the public snapshot leaves it out").it("⛔⛔ the committed register is what version-sync would write", () => {
    const html = readFileSync("COMMAND_REGISTER.html", "utf8");
    const v = JSON.parse(readFileSync("version.json", "utf8"));
    expect(registerStampOf(html), "the register has no single findable stamp").not.toBeNull();
    // Whole-file equality: the sync would change NOTHING. A stamp-only compare
    // would pass a function that rewrote the stamp and damaged the rest.
    expect(
      stampRegister(html, v) === html,
      `COMMAND_REGISTER.html's stamp says ${JSON.stringify(registerStampOf(html))} and version.json says ${JSON.stringify(displayOf(v))} - run: npm run version:sync`,
    ).toBe(true);
  });

  it("⚠ writes the display form, and only inside the <b>", () => {
    const out = stampRegister(page(), V({ version: "0.6.6", channel: "beta" }));
    expect(out).toBe(page("        AMALGATIVE DRAFT <b>0.6.6 B</b> + main<br>\n"));
  });

  it("⚠ takes its string from displayOf — a legacy counter, an RC, a release", () => {
    for (const v of [
      { version: "0.6.0", channel: "beta", counter: 1 },
      { version: "0.7.0", channel: "rc", counter: 2 },
      { version: "1.0.0", channel: "release" },
    ]) {
      expect(registerStampOf(stampRegister(page(), V(v)))).toBe(displayOf(V(v)));
    }
    expect(registerStampOf(stampRegister(page(), V({ version: "1.0.0", channel: "release" })))).toBe("1.0.0 R");
  });

  it("⚠ in sync is a no-op — the same string back", () => {
    const html = page("        AMALGATIVE DRAFT <b>0.6.5 B</b> + main<br>\n");
    expect(stampRegister(html, V({ version: "0.6.5", channel: "beta" }))).toBe(html);
  });

  /**
   * ⛔ A stamp the pattern cannot see would leave the file untouched and
   * `--check` saying "in sync" forever. Refuse instead.
   */
  it("⛔ refuses a register with NO stamp, and one with TWO", () => {
    const v = V({ version: "0.6.6", channel: "beta" });
    expect(() => stampRegister(page(""), v)).toThrow(/found 0/);
    expect(() => stampRegister(page(STAMP_LINE + STAMP_LINE), v)).toThrow(/found 2/);
    expect(() => stampRegister(page("        Amalgative Draft <b>0.6.3 B</b><br>\n"), v)).toThrow(/found 0/);
    expect(registerStampOf(page(""))).toBeNull();
  });
});
