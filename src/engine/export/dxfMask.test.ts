import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { exportDxf } from "./dxf";
import { DEFAULT_APPEARANCE, makeLine, type Entity } from "../scene/entity";
import { makeHatchFields } from "../scene/hatch";
import { t, tIn } from "../../i18n/t";

/**
 * ⛔⛔ **A MASK WENT OUT OF A DXF AS INK** (review list 3.14, confirmed 2026-10-02).
 *
 * §7.6a's mask paints in PAPER: it hides what is under it. `writeHatch` and the
 * R12 branch never read `e.mask`, so a mask made with MASK (pattern ANSI31 by
 * default) went out as an ANSI31 hatch, and one read from a file's WIPEOUT
 * (pattern SOLID) as a solid fill in the hatch's colour — a black bar across
 * the sheet in the program that opens it, and a solid fill when Draft reads its
 * own DXF back. Nothing said so. The DWG writer already refuses to write a mask
 * as a HATCH for exactly this reason (`hatchMask`); the DXF writer now does the
 * same and says so.
 *
 * ⚠ PINNED: the writer writes no WIPEOUT. The day it does, the "nothing is
 * written" half of this fails and the sentence must stop firing.
 */
const SQUARE = [
  { x: 0, y: 0 },
  { x: 20, y: 0 },
  { x: 20, y: 20 },
  { x: 0, y: 20 },
];

const maskOf = (id: string, patternName: string): Entity =>
  ({
    id,
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeHatchFields([], [SQUARE], { patternName, mask: true }),
  }) as Entity;

/** Entity type names in the ENTITIES section (block contents are not there). */
const entityTypes = (text: string): string[] => {
  const lines = text.split(/\r?\n/).map((s) => s.trim());
  const start = lines.findIndex((v, i) => v === "ENTITIES" && lines[i - 1] === "2");
  const out: string[] = [];
  for (let i = start + 1; i + 1 < lines.length; i += 2) {
    if (lines[i] !== "0") continue;
    if (lines[i + 1] === "ENDSEC") break;
    out.push(lines[i + 1]);
  }
  return out;
};

const withMasks = (): Drawing => {
  const d = new Drawing("d", "Masks");
  d.add(makeLine("l", { x: -5, y: 10 }, { x: 25, y: 10 }, "0"));
  d.add(maskOf("m1", "ANSI31")); // as MASK makes one
  d.add(maskOf("m2", "SOLID")); // as a WIPEOUT read from a file arrives
  return d;
};

describe("⛔⛔ a mask is not written to a DXF as ink, and is named", () => {
  for (const version of ["R2000", "R12"] as const) {
    it(`${version}: no HATCH, SOLID or pattern LINE for a mask; the line under it still goes`, () => {
      const out = exportDxf(withMasks(), version, "millimeters");
      expect(entityTypes(out.text), "a mask was written as ink").toEqual(["LINE"]);
      expect(out.report.degraded).toContain(t("dxfExport.degraded.hatchMask"));
    });
  }

  it("⚠ a hatch that is not a mask is still written, and says nothing about masks", () => {
    const d = new Drawing("d", "Hatch");
    d.add({
      id: "h",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields([], [SQUARE], { patternName: "SOLID" }),
    } as Entity);
    const out = exportDxf(d, "R2000", "millimeters");
    expect(entityTypes(out.text)).toEqual(["HATCH"]);
    expect(out.report.degraded).not.toContain(t("dxfExport.degraded.hatchMask"));
  });

  it("⚠ the French names the format, not a product", () => {
    const fr = tIn("fr-FR", "dxfExport.degraded.hatchMask");
    expect(fr).not.toBe(t("dxfExport.degraded.hatchMask"));
    expect(fr).toContain("DXF");
  });
});
