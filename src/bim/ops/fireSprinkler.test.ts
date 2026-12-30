import { describe, expect, it } from "vitest";
import { newBimModel } from "../state/bimDocumentStore";
import { formatSprinklerCsv, hazenWilliamsLossBarPerM, layoutAndCalcFireSprinklers } from "./fireSprinkler";

describe("NFPA 13 Fire-Sprinkler Grid & Hazen-Williams Hydraulics", () => {
  it("lays out compliant sprinkler grid with zero dry spots and valid riser margin", () => {
    const model = newBimModel();
    const lv = model.levels()[0]!;
    const roomTy = model.mint();
    model.addType({ id: roomTy, category: "room", name: "OfficeRoom", parameters: [], values: {} });

    model.addElement({
      id: model.mint(),
      category: "room",
      typeId: roomTy,
      host: { kind: "level", id: lv.id },
      level: lv.id,
      location: {
        kind: "boundary",
        points: [
          { x: 0, y: 0 },
          { x: 12000, y: 0 },
          { x: 12000, y: 8000 },
          { x: 0, y: 8000 },
        ],
      },
      parameters: { number: "101", name: "OpenOffice" },
    });

    let seq = 1;
    const report = layoutAndCalcFireSprinklers(model, () => "sp-" + String(seq++), {
      hazard: "ordinary_1",
      supplyPressureBar: 4.5,
    });

    expect(report.headCount).toBeGreaterThanOrEqual(8);
    expect(report.drySpotCount).toBe(0);
    expect(report.hydraulicsPass).toBe(true);
    expect(report.totalFlowLpm).toBeGreaterThan(200);
    expect(hazenWilliamsLossBarPerM(250, 50, 120)).toBeGreaterThan(0);
    expect(formatSprinklerCsv(report)).toContain("headId,hostElementId,xMm,yMm");
  });
});
