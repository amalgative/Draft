import { describe, expect, it } from "vitest";
import { createDrawing, type Drawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { exportDwg } from "./dwgExport";
import {
  assembleDwgSection,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgSystemHeader,
} from "./convert/dwg";
import { readDwgHeaderSection } from "./convert/dwgHeaderSection";
import { insUnitsCode, type BaseUnit } from "../engine/units/units";

/**
 * ⛔⛔ **EVERY DWG DRAFT WROTE DECLARED INCHES.**
 *
 * `dwgExportHeader.ts`'s table is `Amalagtive_template.dwt`'s, decoded, and it
 * carried `INSUNITS: 1`. Nothing overrode it — `dwgExportHeaderSection` set
 * `HANDSEED`, `EXTMIN` and `EXTMAX` and nothing else — so a millimetre drawing
 * arrived in the reference application **claiming inches**, and every
 * insertion-scale decision downstream is off by 25.4.
 *
 * ⚠⚠ **Worse than the sibling defect in `dxf.ts`, which wrote `0`.** Unitless
 * is an ABSENCE: wrong, but a reader treats it as "no opinion". `1` is a wrong
 * ASSERTION, and nothing downstream has any reason to doubt it.
 *
 * ## ⚠ THE CODE IS READ BACK OUT OF THE FILE
 *
 * Not out of the options, and not out of the header table. This exports, walks
 * the container, assembles `AcDb:Header` and decodes it — so it fails if the
 * unit reaches the table but not the bytes.
 *
 * ⚠ For DWG **one of the six codes is independently confirmed**, not six: all
 * 21 drawings on this machine read `INSUNITS = 1`, so the corpus is a single
 * data point and cannot falsify any other code. What IS measured is the
 * identity — `dwgHeaderSection.test.ts` proves DWG's `INSUNITS` and DXF's
 * `$INSUNITS` are the same variable with the same value across three twinned
 * pairs. See `insUnitsCode` for the provenance of the table itself.
 */
describe("⛔ the drawing's unit reaches the DWG", () => {
  const WHEN = new Date(Date.UTC(2026, 8, 18, 12, 0, 0));

  /** One line, so `hasDwgContent` is satisfied and the writer has work. */
  function drawingWithContent(): Drawing {
    const d = createDrawing();
    d.add(makeLine("a", pt(0, 0), pt(100, 50), d.activeLayer));
    return d;
  }

  function insUnitsOf(unit?: BaseUnit): number {
    const out = exportDwg(drawingWithContent(), { now: WHEN, ...(unit ? { unit } : {}) });
    expect(out.bytes, "the writer produced no file").not.toBeNull();
    const bytes = out.bytes!;
    const system = readDwgSystemHeader(bytes)!;
    const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
    const sections = readDwgSectionMap(
      bytes,
      pages.find((p) => p.number === system.sectionMapId)!.address,
    )!;
    const decoded = readDwgHeaderSection(
      assembleDwgSection(bytes, pages, sections.find((s) => s.name === "AcDb:Header")!)!,
      "AC1032",
    );
    return decoded.section.values.INSUNITS as number;
  }

  const UNITS = ["unitless", "inches", "feet", "millimeters", "centimeters", "meters"] as const;

  for (const unit of UNITS)
    it(`⚠ ${unit} is declared as INSUNITS ${insUnitsCode(unit)}`, () => {
      expect(insUnitsOf(unit)).toBe(insUnitsCode(unit));
    });

  /**
   * ⛔ **The one that would have caught the defect.** Every per-unit case above
   * passes against a writer that ignores the unit *for whichever unit happens
   * to match the constant* — and the constant was `1`, so the `inches` case
   * would have been green throughout. This requires the codes to DIFFER.
   */
  it("⛔⛔ six units give six different codes, not one constant", () => {
    const seen = UNITS.map((u) => insUnitsOf(u));
    expect(new Set(seen).size, `codes were ${seen.join(", ")}`).toBe(6);
  });

  /**
   * ⚠ A caller that names no unit gets the honest ABSENCE, not the template's
   * guess. `0` is "this file declares no unit"; `1` was "this file is in
   * inches", asserted about drawings nobody had measured.
   */
  it("⛔ a caller that names no unit declares NO unit, rather than inches", () => {
    expect(insUnitsOf()).toBe(0);
  });
});
