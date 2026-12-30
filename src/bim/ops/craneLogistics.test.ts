import { describe, expect, it } from "vitest";
import { newBimModel } from "../state/bimDocumentStore";
import {
  formatCraneLiftCsv,
  formatCraneLiftGrid,
  planCraneLogistics,
} from "./craneLogistics";

describe("4D Crane Reach & Site Logistics Planner", () => {
  it("places 3D tower crane mast/jib, audits lifts against load-radius chart, and flags out-of-reach picks", () => {
    const model = newBimModel();
    const lv = model.levels()[0]!;
    const colTy = model.mint();
    const bmTy = model.mint();
    model.addType({ id: colTy, category: "column", name: "RC Col", parameters: [], values: {} });
    model.addType({ id: bmTy, category: "beam", name: "Steel Beam", parameters: [], values: {} });

    model.addElement({
      id: model.mint(),
      category: "column",
      typeId: colTy,
      host: { kind: "level", id: lv.id },
      level: lv.id,
      location: { kind: "line", start: { x: 4000, y: 4000 }, end: { x: 4000, y: 4000 } },
      parameters: {},
    });
    model.addElement({
      id: model.mint(),
      category: "beam",
      typeId: bmTy,
      host: { kind: "level", id: lv.id },
      level: lv.id,
      location: { kind: "line", start: { x: 48000, y: 4000 }, end: { x: 54000, y: 4000 } },
      parameters: {},
    });

    let seq = 1;
    const tower = planCraneLogistics(model, () => "cr-" + String(seq++), "Tower45m");
    expect(tower.totalPicks).toBe(2);
    expect(tower.okCount).toBe(1);
    expect(tower.outOfReachCount).toBe(1);
    expect(tower.overlayEntities.filter((e) => e.type === "solid").length).toBeGreaterThanOrEqual(2);

    const mobile = planCraneLogistics(model, () => "cm-" + String(seq++), "Mobile60m");
    expect(mobile.outOfReachCount).toBe(0);
    expect(formatCraneLiftGrid(mobile).length).toBe(3);
    expect(formatCraneLiftCsv(mobile)).toContain("elementId,category,radiusM");
  });
});
