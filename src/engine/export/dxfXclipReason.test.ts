import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { exportDxf } from "./dxf";
import { DEFAULT_APPEARANCE, makeLine, type Entity } from "../scene/entity";
import { t, tIn } from "../../i18n/t";

/**
 * ⛔⛔ **A CLIPPED REFERENCE ON AN R2000 EXPORT WAS TOLD "R12 has no
 * SPATIAL_FILTER"** — 0.6.4 drive test, 2026-09-23. The branch in `dxf.ts` has
 * no `w.wide` arm, so it fired at every version with a reason that is true of
 * only one. R2000 can carry a clip; Draft's writer does not write one at ANY
 * version, and that is the reason the sentence now gives.
 *
 * ⚠ Read from the REPORT an export returns, at both versions — the sentence is
 * the only thing that tells a drafter the boundary did not travel.
 */
const clipped = (enabled = true): Drawing => {
  const d = new Drawing("d", "Clip");
  d.setBlock({
    id: "B",
    name: "B",
    basePoint: { x: 0, y: 0 },
    entities: [makeLine("l", { x: 0, y: 0 }, { x: 10, y: 0 }, "0")],
  });
  const loop = [{ x: 0, y: -1 }, { x: 5, y: -1 }, { x: 5, y: 1 }, { x: 0, y: 1 }];
  d.add({
    ...DEFAULT_APPEARANCE,
    id: "r",
    type: "blockref",
    layerId: "0",
    definitionId: "B",
    at: { x: 0, y: 0 },
    rotation: 0,
    scale: { x: 1, y: 1 },
    clip: { loop, enabled },
  } as Entity);
  return d;
};

describe("⛔ a clipped reference's report names the true reason at every version", () => {
  for (const version of ["R2000", "R12"] as const) {
    it(`${version}: reported, and the reason is Draft's writer, not R12`, () => {
      const out = exportDxf(clipped(), version, "millimeters");
      const said = out.report.degraded.filter((d) => /SPATIAL_FILTER/.test(d));
      expect(said).toEqual([t("dxfExport.degraded.xclip")]);
      expect(said[0], "a version the drafter may not have chosen was blamed").not.toMatch(/R12/);
      expect(said[0]).toContain("at any version");
      // ⚠ PINNED: the writer writes no clip. The day it does, this fails and
      // the sentence above must stop firing on R2000 — delete the pin then.
      expect(out.text).not.toContain("SPATIAL_FILTER");
    });
  }

  it("⚠ an unclipped reference says nothing", () => {
    const out = exportDxf(clipped(false), "R2000", "millimeters");
    expect(out.report.degraded.filter((x) => /SPATIAL_FILTER/.test(x))).toEqual([]);
  });

  it("⚠ the French names no version either, and keeps SPATIAL_FILTER canonical", () => {
    const fr = tIn("fr-FR", "dxfExport.degraded.xclip");
    expect(fr).not.toBe(t("dxfExport.degraded.xclip"));
    expect(fr).not.toMatch(/R12/);
    expect(fr).toContain("SPATIAL_FILTER");
    expect(fr).toContain("quelle que soit la version");
  });
});
