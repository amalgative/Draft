import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync } from "node:fs";
import { openDwgSections } from "./dwgR2007";
import { readDwgHeaderLeadingBefore2007, readDwgHeaderSection } from "./dwgHeaderSection";

/**
 * ⛔ **R2000 and R2004 headers, read through `PDMODE`** (fix/092) —
 * `readDwgHeaderLeadingBefore2007`, which walks `DWG_HEADER_FIELDS` with the
 * two older forms (strings and handles in the data stream, R2000's extra
 * handle, R2004's undocumented bit).
 *
 * ## The oracle
 *
 * **The same drawing saved three times**: `fixtures/dwg/library-final-model`
 * at AC1015, AC1018 and AC1032. The R2018 save is read by
 * `readDwgHeaderSection`, whose walk the twins hold to their DXF headers
 * (`dwgHeaderSection.test.ts`); the older two must read every field the walk
 * passes EQUAL to it — 40-odd booleans and shorts in a row, so a walk one bit
 * out lands on nonsense well before `LUNITS`. The four unknown doubles too:
 * LibreDWG's encoder writes other unit ratios there for R13–R2004, and these
 * saves carry the R2018 save's own.
 */

const LIBRARY = (version: string) => `fixtures/dwg/library-final-model-${version}.dwg`;
const header = (version: string) => openDwgSections(new Uint8Array(readFileSync(LIBRARY(version))))!.section("AcDb:Header")!;

describe("⛔ an R2000 and an R2004 header read as the same drawing's R2018 save, through PDMODE", () => {
  const now = readDwgHeaderSection(header("AC1032"), "AC1032").section.values;

  for (const version of ["AC1015", "AC1018"]) {
    it(`⛔ ${version}: every field the walk passes equals the R2018 save's — the number format among them`, () => {
      const old = readDwgHeaderLeadingBefore2007(header(version), version);
      const names = Object.keys(old);
      // ⚠ Counted, so a walk that stopped early cannot pass by comparing less: R2004 has one more bit.
      expect(names).toHaveLength(version === "AC1015" ? 34 : 35);
      for (const k of names) expect(old[k], `${version} ${k}`).toEqual(now[k]);
      // ⚠ The library is architectural (LUNITS 4) — not the defaults a header never read would give.
      expect([old.LUNITS, old.LUPREC, old.AUNITS, old.AUPREC]).toEqual([now.LUNITS, now.LUPREC, now.AUNITS, now.AUPREC]);
      expect(old.LUNITS).toBe(4);
      expect(old.unknownBd1).toBe(412148564080);
    });
  }

  it("⚠ any other version is refused, not walked", () => {
    expect(() => readDwgHeaderLeadingBefore2007(header("AC1032"), "AC1032")).toThrow(/AC1015 and AC1018/);
  });
});
