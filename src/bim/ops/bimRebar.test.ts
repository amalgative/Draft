import { describe, expect, it } from "vitest";
import { newBimModel } from "../state/bimDocumentStore";
import { detailBimRebar, formatRebarBbsCsv } from "./bimRebar";

describe("3D Concrete Rebar Detailing & BBS", () => {
  it("details columns, beams, and slabs with shape codes 00/11/51 and BBS mass", () => {
    const model = newBimModel();
    const lv = model.levels()[0]!;
    const colTy = model.mint();
    model.addType({ id: colTy, category: "column", name: "RC-Col-400", parameters: [], values: { width: 400, depth: 400, height: 3200 } });
    const bmTy = model.mint();
    model.addType({ id: bmTy, category: "beam", name: "RC-Beam-300x500", parameters: [], values: { width: 300, depth: 500 } });
    const flTy = model.mint();
    model.addType({ id: flTy, category: "floor", name: "RC-Slab-200", parameters: [], values: { thickness: 200 } });

    model.addElement({
      id: model.mint(),
      category: "column",
      typeId: colTy,
      host: { kind: "level", id: lv.id },
      level: lv.id,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 0, y: 0 } },
      parameters: {},
    });
    model.addElement({
      id: model.mint(),
      category: "beam",
      typeId: bmTy,
      host: { kind: "level", id: lv.id },
      level: lv.id,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 6000, y: 0 } },
      parameters: {},
    });
    model.addElement({
      id: model.mint(),
      category: "floor",
      typeId: flTy,
      host: { kind: "level", id: lv.id },
      level: lv.id,
      location: {
        kind: "boundary",
        points: [
          { x: 0, y: 0 },
          { x: 6000, y: 0 },
          { x: 6000, y: 5000 },
          { x: 0, y: 5000 },
        ],
      },
      parameters: {},
    });

    let seq = 1;
    const report = detailBimRebar(model, () => "rb-" + String(seq++));
    expect(report.elementsDetailed).toBe(3);
    expect(report.totalBars).toBeGreaterThan(40);
    expect(report.totalMassKg).toBeGreaterThan(200);
    expect(report.rows.some((r) => r.shapeCode === "51")).toBe(true);
    expect(report.rows.some((r) => r.shapeCode === "11")).toBe(true);
    expect(formatRebarBbsCsv(report)).toContain("barMark,hostElementId,hostCategory,shapeCode");
  });
});
