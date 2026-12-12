import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see stepImport.test.ts
import { readFileSync } from "node:fs";
import { parseStepFile } from "@amalgative/geometry-kernel";

/**
 * `stepUnexpectedCharacter` — the refusal Draft could translate and could not
 * prove would ever appear.
 *
 * ⛔⛔ **DRAFT SHIPPED A MAPPED, TRANSLATED REFUSAL WITH NO WITNESS.** The key
 * is mapped in `importFormats.ts`'s `STEP_REFUSAL` and has a sentence in
 * `catalog.ts` and `locales.ts` — and on 2026-09-22 the only file that produced
 * it stopped producing it. `pass_page_encoding.ifc` had been refused by a
 * kernel defect in the `\S\` page-encoding escape; the kernel fixed it, the
 * file now parses, and **nothing in any corpus Draft reads fired that key
 * again.**
 *
 * ⚠⚠ **AND I FRAMED THAT WRONG.** I wrote that the fix *"took away its only
 * witness"*, which points at a kernel regression. The kernel's own witness is
 * intact — `test/step/refusals.ts` mutates an entity id to `%` and its
 * reachability gate is green. **What went was DRAFT's corpus witness.**
 *
 * ▶ *A refusal can be reachable in the producer and unwitnessed in the
 * consumer, and only the consumer's half went.* The first framing describes a
 * defect somebody else has to fix; the second describes a file this repository
 * can add in one commit. **They are not the same claim and only one is true.**
 *
 * ## ⚠ Why `%` and not a malformed entity
 *
 * `%` cannot begin a token at all, so the tokeniser fails before the grammar is
 * consulted. **That is a different event from forming a token the grammar
 * rejects**, which is `stepUnexpectedToken` — a key with its own sentence and
 * its own witnesses. *Conflating them would produce a green test for the wrong
 * refusal*, which is the failure this file exists to prevent rather than
 * demonstrate.
 *
 * ⚠ Fixture supplied by the kernel session, verified here through Draft's own
 * `parseStepFile` rather than taken on report.
 */

/**
 * ⚠ Paths are relative to the repository root, which is vitest's cwd — `src/`
 * has no `@types/node`, so `__dirname` does not typecheck here even though it
 * runs. **vitest passed this file 4/4 with `resolve(__dirname, …)` in it and
 * `tsc` refused to build it**, which is the split `npm run gate` exists for and
 * the reason `npm test` is not the gate.
 */
const FIXTURE = "fixtures/step/refuse-bad-character.stp";

/** `STEP_REFUSAL` is private to `importFormats.ts`, so the mapping is read from source. */
const IMPORT_FORMATS = readFileSync("src/commands/file/importFormats.ts", "utf8") as string;
const CATALOG = readFileSync("src/i18n/catalog.ts", "utf8") as string;

describe("⛔ a STEP file with a character that cannot start a token", () => {
  const result = parseStepFile(readFileSync(FIXTURE, "utf8") as string) as {
    ok: boolean;
    refusal?: { key?: string; params?: Record<string, string> };
  };

  it("⛔⛔ is REFUSED, with the key Draft translates", () => {
    expect(result.ok, "the fixture parsed — it is no longer a witness").toBe(false);
    expect(result.refusal?.key).toBe("geometry.refuse.stepUnexpectedCharacter");
  });

  /**
   * ⚠ The offending character is NAMED. A refusal that says "malformed" and not
   * which byte, on which line, sends a drafter to read the whole file.
   */
  it("⚠ and it names the character and where it is", () => {
    expect(result.refusal?.params?.character).toBe("%");
    expect(Number(result.refusal?.params?.line)).toBeGreaterThan(0);
    expect(result.refusal?.params?.column).toBeDefined();
  });

  /**
   * ⛔ The half that makes this a witness rather than a kernel test. Draft maps
   * the kernel's identifiers to its own strings deliberately — *"passing one to
   * `t()` would put an untranslated string from another repository on the
   * command line"* — so the chain is key → mapping → sentence, and a break
   * anywhere in it shows a drafter `stepUnmapped` and a raw identifier.
   */
  it("⛔⛔ and the whole chain to a drafter's sentence is intact", () => {
    expect(
      IMPORT_FORMATS,
      "the kernel key is not in STEP_REFUSAL — a drafter would see stepUnmapped",
    ).toContain('"geometry.refuse.stepUnexpectedCharacter": "fileImport.refuse.stepUnexpectedCharacter"');
    expect(CATALOG, "the mapped key has no sentence").toContain(
      '"fileImport.refuse.stepUnexpectedCharacter"',
    );
  });

  /**
   * ⚠⚠ The guard on the guard. `%` is the whole trick, and a fixture edited to
   * something the grammar merely rejects would pass the first assertion above
   * while witnessing a DIFFERENT key. This pins that the file still contains
   * the character the refusal is about.
   */
  it("⚠ the fixture still carries the character the refusal is named for", () => {
    const text = readFileSync(FIXTURE, "utf8") as string;
    expect(text).toContain("%");
    // ⛔ And it is in the DATA section, where a token is expected — not in a
    // string or a comment, where it would be ordinary content.
    expect(/^%\s*=/m.test(text), "the % is no longer where a token must begin").toBe(true);
  });
});
