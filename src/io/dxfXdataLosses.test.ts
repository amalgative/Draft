import { expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { existsSync, readFileSync } from "node:fs";
import { importDxf } from "./dxfImport";
import { corpusPath, withPrivate } from "../testing/privateFixtures";

/**
 * Two losses a BYTE AUDIT found, neither of which anything reported.
 *
 * ⚠⚠ **These tests were written BEFORE the counters existed and watched failing
 * for the right reason** — `expected undefined to be 460`, with the fixture
 * guard passing first so it was known to be a missing field rather than a
 * missing file. **A test written after a counter is written FROM the counter and
 * agrees with it.**
 *
 * ⚠ They lived in the scratchpad until then, with their own vitest config: a red
 * test in a shared checkout fails every other session's `npm test`, which is the
 * same tax as a broken `tsc` and for the same reason.
 */
const CORPUS = corpusPath();

/**
 * ⚠⚠ **A SKIP CONFLATES TWO THINGS AND ONE OF THEM IS A DEFECT** — the seal
 * `dxfInsertScale.test.ts` and `amdrRoundTrip.test.ts` already carry. "The
 * corpus is not on this machine" is legitimate; "the corpus is here and the file
 * is gone" retires the block below in silence.
 */
it("⚠ the corpus is wholly absent, or it holds the file this reads — never half", () => {
  if (!existsSync(CORPUS)) return;
  expect(
    existsSync(CORPUS + "basement_v1.dxf"),
    `${CORPUS} exists but basement_v1.dxf does not — renamed or deleted?`,
  ).toBe(true);
});

const read = (file: string) => {
  let n = 0;
  return importDxf(readFileSync(CORPUS + file, "utf8") as string, () => `e${++n}`);
};

withPrivate([CORPUS + "basement_v1.dxf"]).describe(
  "⚠⚠ two losses the export audit found, on the drawing it found them in",
  () => {
    it("⚠ the fixture is the drawing the audit measured", () => {
      // ⚠⚠ A vacuity guard FIRST: if the file changed, every count below is a
      // measurement of something else and would still look like a result.
      expect(read("basement_v1.dxf").entities.length).toBe(367);
    });

    /**
     * ⚠⚠ Ten `BLOCKVISIBILITYPARAMETER` records — 119,897 bytes, inside the
     * OBJECTS section the audit twice called inert. A recipient can tell: the
     * block arrives with the geometry it currently shows and no way to switch.
     */
    it("dynamic block visibility states are counted", () => {
      expect(read("basement_v1.dxf").blockVisibilityStates).toBe(10);
    });

    /**
     * ⚠⚠ **460, NOT 488, AND THE DIFFERENCE IS THE POINT.** 488 is the number of
     * `1001 AcadAnnotative` groups; 460 is the number of ENTITIES that lose
     * annotativity — 261 MTEXT, 105 ATTDEF, 84 DIMENSION, 8 MTEXT and 2 LEADER.
     * **A count answers a question and only one of those two is the drafter's**,
     * so an implementation reporting 488 has counted the wrong thing and this
     * says so.
     */
    it("annotative objects are counted per OBJECT, not per xdata tag", () => {
      expect(read("basement_v1.dxf").annotative).toBe(460);
    });

    /**
     * ⚠ The distribution that decides WHERE the counter goes: 435 of the 460 are
     * inside block definitions. A counter at a branch rather than at the one
     * place that sees every record would have reported a twentieth of them —
     * which is the defect `noteInk` was moved to fix.
     */
    it("⚠⚠ most of them are inside BLOCK DEFINITIONS, which is why the site matters", () => {
      const r = read("basement_v1.dxf");
      const top = r.entities.length;
      const inBlocks = r.blocks.reduce((n, b) => n + b.entities.length, 0);
      expect(inBlocks / top).toBeGreaterThan(10);
      expect(r.annotative).toBeGreaterThan(top / 10);
    });
  },
);
