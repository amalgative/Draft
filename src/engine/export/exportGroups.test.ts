import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { exportDxf } from "./dxf";
import { exportDwg, dwgExportDegraded } from "../../io/dwgExport";
import { makeLine } from "../scene/entity";
import { t, tIn, tPlural } from "../../i18n/t";

/**
 * ⛔ **GROUPS LEFT A DXF OR A DWG WITHOUT A WORD** (review list 3.18, the write
 * half, found 2026-10-02).
 *
 * §7.7's group is a field on each member (`Entity.group`). Neither writer reads
 * it: the DXF writer emits an EMPTY `ACAD_GROUP` dictionary, and the DWG writer
 * none at all — so every group in a drawing came apart on export, its objects
 * written loose, and the save listed every other loss but that one. Writing
 * GROUP objects is future work; what this fixes is the silence.
 */
const grouped = (): Drawing => {
  const d = new Drawing("d", "Groups");
  d.add({ ...makeLine("a", { x: 0, y: 0 }, { x: 10, y: 0 }, "0"), group: "Stair" });
  d.add({ ...makeLine("b", { x: 0, y: 5 }, { x: 10, y: 5 }, "0"), group: "Stair" });
  d.add({ ...makeLine("c", { x: 0, y: 9 }, { x: 10, y: 9 }, "0"), group: "Door" });
  d.add(makeLine("d", { x: 0, y: 20 }, { x: 10, y: 20 }, "0"));
  return d;
};
const loose = (): Drawing => {
  const d = new Drawing("d", "Loose");
  d.add(makeLine("a", { x: 0, y: 0 }, { x: 10, y: 0 }, "0"));
  return d;
};

describe("⛔ a DXF export says its groups were not written", () => {
  for (const version of ["R2000", "R12"] as const) {
    it(`${version}: said when the drawing has groups, and not when it has none`, () => {
      expect(exportDxf(grouped(), version, "millimeters").report.degraded).toContain(
        t("dxfExport.degraded.groups"),
      );
      expect(exportDxf(loose(), version, "millimeters").report.degraded).not.toContain(
        t("dxfExport.degraded.groups"),
      );
    });
  }
});

describe("⛔ a DWG export counts the groups it did not write", () => {
  it("two groups, said with their number — and the objects still go out", () => {
    const result = exportDwg(grouped());
    expect(result.entities).toBe(4);
    expect(dwgExportDegraded(result)).toContain(tPlural("dwgExport.degraded.groups", 2, { count: 2 }));
  });

  it("a drawing with no groups says nothing about them", () => {
    const lines = dwgExportDegraded(exportDwg(loose()));
    expect(lines.some((l) => l === tPlural("dwgExport.degraded.groups", 1, { count: 1 }))).toBe(false);
    expect(lines.some((l) => /group/i.test(l))).toBe(false);
  });
});

describe("the French", () => {
  it("names the format and is French", () => {
    for (const key of ["dxfExport.degraded.groups", "dwgExport.degraded.groups.other"] as const) {
      expect(tIn("fr-FR", key)).not.toBe(t(key));
    }
  });
});
