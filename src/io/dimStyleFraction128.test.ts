import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { unlinkSync, writeFileSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
import { importDxf } from "./dxfImport";
import { importDwg } from "./dwgImport";
import { exportDwg } from "./dwgExport";
import { dwgDimStyleValues } from "./dwgExportDimensions";
import { exportDxf } from "../engine/export/dxf";
import { createDrawing } from "../engine/scene/drawing";
import { defaultDimStyles, type DimStyle } from "../engine/scene/dimStyle";
import { DEFAULT_UNITS, displayUnitsCodes, formatLength, INCH_FRACTIONS, type UnitSettings } from "../engine/units/units";

/**
 * ⛔ **1/128" — the finest fraction a drafter may now choose** (fix/106, the
 * owner's addition of 2026-10-30). The formatter prints it, and the format's
 * precision for a fractional unit is `log2` of the denominator: 1/128 is
 * `DIMDEC` (and `LUPREC`) 7, which ezdxf reads back.
 */
const ARCH128: UnitSettings = { ...DEFAULT_UNITS, lengthType: "architectural", fractionDenominator: 128 };
const [STD] = defaultDimStyles() as [DimStyle];
const EZDXF_PRESENT = spawnSync("python3", ["-c", "import ezdxf"], { encoding: "utf8" }).status === 0;

describe("⛔ 1/128", () => {
  it("⛔ the formatter prints 128ths, and reduces them", () => {
    expect(formatLength(66.5078125, ARCH128)).toBe(`5'-6 65/128"`);
    expect(formatLength(66.53125, ARCH128)).toBe(`5'-6 17/32"`);
    expect(formatLength(0.0078125, ARCH128)).toBe(`0'-0 1/128"`);
  });

  it("⛔ every offered fraction is its precision code, 1 to 7", () => {
    expect(INCH_FRACTIONS.map((d) => displayUnitsCodes({ ...ARCH128, fractionDenominator: d }).LUPREC)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(dwgDimStyleValues(STD, ARCH128).values.DIMDEC).toBe(7);
    expect(dwgDimStyleValues(STD, ARCH128).values.DIMTDEC).toBe(7);
  });

  it("⛔ ezdxf reads DIMDEC 7 on the DXF's Standard", () => {
    if (!EZDXF_PRESENT) return;
    const path = `${tmpdir()}/draft-fraction128-${Date.now()}.dxf`;
    writeFileSync(path, exportDxf(createDrawing(), "R2000", "inches", ARCH128).text);
    try {
      const r = spawnSync("python3", ["tools/ezdxfDimStyleRead.py", path], { encoding: "utf8" });
      expect(r.status, r.stderr).toBe(0);
      const ez = JSON.parse(r.stdout) as { audit: number; dimstyles: Record<string, { dimdec: number; dimlunit: number }> };
      expect(ez.audit).toBe(0);
      expect([ez.dimstyles.Standard!.dimdec, ez.dimstyles.Standard!.dimlunit]).toEqual([7, 4]);
    } finally {
      unlinkSync(path);
    }
  });

  it("⛔ Draft's own readers take it back with nothing lost, DXF and DWG", () => {
    let n = 0;
    const nextId = () => `f${++n}`;
    const d = createDrawing();
    expect([...importDxf(exportDxf(d, "R2000", "inches", ARCH128).text, nextId).dimStyleLosses]).toEqual([]);
    const back = importDwg(exportDwg(d, { now: new Date(Date.UTC(2026, 9, 30)), units: ARCH128 }).bytes!, nextId)!;
    expect([...back.dimStyleLosses]).toEqual([]);
  });
});
