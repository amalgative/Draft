import { describe, expect, it } from "vitest";
import { exportDwg } from "./dwgExport";
import {
  assembleDwgSection,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgSystemHeader,
} from "./convert/dwg";
import { readDwgHeaderSection } from "./convert/dwgHeaderSection";
import { createDrawing } from "../engine/scene/drawing";
import { DEFAULT_UNITS, displayUnitsCodes, type UnitSettings } from "../engine/units/units";

/**
 * §9's `LUNITS`, `LUPREC`, `AUNITS` and `AUPREC` — the display format a DWG
 * asks its host to spell coordinates in.
 *
 * ⛔⛔ **EVERY DWG DRAFT WROTE DEMANDED ARCHITECTURAL FEET AND INCHES**,
 * whatever the drafter had chosen, and Draft's own default `lengthType` is
 * `decimal` — so this was wrong for a default-settings drawing rather than for
 * an unusual one.
 *
 * ⚠⚠ **FOUND BY OPENING ONE IN THE REFERENCE APPLICATION'S 2027 RELEASE, not by
 * this suite.** The file loaded cleanly and the coordinate readout said
 * **`-0'-0 11/32"`** on a drawing whose own header declares `INSUNITS 0` — *no
 * unit at all*. **The file asserted it had no unit and demanded feet and inches
 * in the same breath**, and nothing in 12,000 tests could see it because every
 * one of them compared Draft against Draft.
 *
 * ⚠ These are the siblings the `INSUNITS` fix of 2026-09-19 left behind: one
 * field of the template block was derived and the three beside it were not.
 * The constants came from the corpus — 21 files, `LUNITS 4 LUPREC 5`, a single
 * imperial architectural shop — which fitted every file anyone here had and is
 * a property of that shop rather than of DWG.
 */

const headerOf = (bytes: Uint8Array) => {
  const version = new TextDecoder("latin1").decode(bytes.subarray(0, 6));
  const system = readDwgSystemHeader(bytes)!;
  const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
  const sections = readDwgSectionMap(
    bytes,
    pages.find((p) => p.number === system.sectionMapId)!.address,
  )!;
  const data = assembleDwgSection(bytes, pages, sections.find((s) => s.name === "AcDb:Header")!)!;
  const v = readDwgHeaderSection(data, version).section.values;
  const n = (name: string) => v[name] as unknown as number;
  return { LUNITS: n("LUNITS"), LUPREC: n("LUPREC"), AUNITS: n("AUNITS"), AUPREC: n("AUPREC") };
};

const write = (units: UnitSettings) =>
  headerOf(exportDwg(createDrawing(), { unit: units.baseUnit, units }).bytes!);

describe("⛔ the length format a DWG asks for", () => {
  /**
   * ⚠ Exhaustive on purpose. `displayUnitsCodes` has no `default` arm, so a
   * sixth format is a compile error — but a compile error does not say which
   * NUMBER the five existing ones map to, and the numbers are the DWG's.
   */
  it("⚠⚠ every one of Draft's five length formats maps to the DWG's code", () => {
    const code = (lengthType: UnitSettings["lengthType"]) =>
      displayUnitsCodes({ ...DEFAULT_UNITS, lengthType }).LUNITS;
    expect({
      scientific: code("scientific"),
      decimal: code("decimal"),
      engineering: code("engineering"),
      architectural: code("architectural"),
      fractional: code("fractional"),
    }).toEqual({ scientific: 1, decimal: 2, engineering: 3, architectural: 4, fractional: 5 });
  });

  it("⚠⚠ and every one of the five angle formats", () => {
    const code = (angleType: UnitSettings["angleType"]) =>
      displayUnitsCodes({ ...DEFAULT_UNITS, angleType }).AUNITS;
    expect({
      degrees: code("degrees"),
      dms: code("dms"),
      grads: code("grads"),
      radians: code("radians"),
      surveyor: code("surveyor"),
    }).toEqual({ degrees: 0, dms: 1, grads: 2, radians: 3, surveyor: 4 });
  });
});

/**
 * ⛔⛔ **THE DWG'S `LUPREC` MEANS TWO DIFFERENT THINGS AND THIS IS WHERE THAT
 * BITES.** `UnitSettings` keeps `decimalPlaces` and `fractionDenominator` apart
 * precisely because the DWG's single field *"silently means places in one
 * format and a denominator in another"*. The exporter has to choose.
 *
 * ⚠⚠ **THE OBVIOUS FIXTURE CANNOT TELL THE TWO BRANCHES APART.** Draft's
 * defaults are `decimalPlaces: 4` and `fractionDenominator: 16`, and
 * `log₂(16)` is **4** — so a test written on the defaults reads `LUPREC 4`
 * from either branch and passes with the wrong one wired. Every case below
 * uses values whose two readings differ.
 */
describe("⛔⛔ LUPREC, the field the DWG overloads", () => {
  it("⚠ decimal formats write the number of PLACES", () => {
    const u = { ...DEFAULT_UNITS, lengthType: "decimal" as const, decimalPlaces: 3, fractionDenominator: 16 };
    // ⚠ 3, not 4: taking the denominator would give log₂(16) = 4.
    expect(displayUnitsCodes(u).LUPREC).toBe(3);
  });

  it("⚠⚠ architectural writes log₂ of the DENOMINATOR, not the places", () => {
    const u = { ...DEFAULT_UNITS, lengthType: "architectural" as const, decimalPlaces: 3, fractionDenominator: 64 };
    // ⚠ 6, not 3 and not 64: the DWG counts halvings.
    expect(displayUnitsCodes(u).LUPREC).toBe(6);
  });

  it("⚠ fractional does the same as architectural", () => {
    const u = { ...DEFAULT_UNITS, lengthType: "fractional" as const, decimalPlaces: 3, fractionDenominator: 8 };
    expect(displayUnitsCodes(u).LUPREC).toBe(3);
    // ⚠ And that 3 is log₂(8), which happens to equal decimalPlaces here — so
    // the case above, where they differ, is the one carrying the evidence.
    expect(displayUnitsCodes({ ...u, fractionDenominator: 256 }).LUPREC).toBe(8);
  });

  it("⛔ a denominator the DWG cannot express is clamped, not written raw", () => {
    const u = { ...DEFAULT_UNITS, lengthType: "architectural" as const, fractionDenominator: 4096 };
    expect(displayUnitsCodes(u).LUPREC).toBe(8);
  });
});

describe("⛔⛔ and it reaches the file", () => {
  it("⚠⚠ a DECIMAL drawing no longer asks the reference application for feet and inches", () => {
    const h = write({ ...DEFAULT_UNITS, lengthType: "decimal", baseUnit: "millimeters", decimalPlaces: 3 });
    expect(h.LUNITS, "2 is Decimal; 4 was the architectural constant").toBe(2);
    expect(h.LUPREC).toBe(3);
  });

  it("⚠ an ARCHITECTURAL drawing still gets them, because that is what it asked for", () => {
    const h = write({ ...DEFAULT_UNITS, lengthType: "architectural", baseUnit: "inches", fractionDenominator: 64 });
    expect(h.LUNITS).toBe(4);
    expect(h.LUPREC).toBe(6);
  });

  /**
   * ⚠ Draft's DEFAULTS, which is the case the defect actually shipped in: a
   * drafter who changed nothing got architectural. This is the regression
   * anyone would hit first and the one no test covered.
   */
  it("⛔⛔ a drafter who changed NOTHING gets decimal", () => {
    expect(write(DEFAULT_UNITS).LUNITS).toBe(2);
  });

  it("⚠ the angle format reaches it too", () => {
    const h = write({ ...DEFAULT_UNITS, angleType: "radians", angleDecimalPlaces: 5 });
    expect([h.AUNITS, h.AUPREC]).toEqual([3, 5]);
  });
});
