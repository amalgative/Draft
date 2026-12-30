import { describe, expect, it } from "vitest";
import { newBimModel } from "../state/bimDocumentStore";
import { formatSolarPvCsv, layoutAndSizeBimSolarPv } from "./solarPv";

describe("Solar PV Array Layout & Net-Zero Yield Analyzer", () => {
  it("packs rooftop PV modules with self-shading spacing and computes annual MWh & Net-Zero %", () => {
    const model = newBimModel();
    const lv = model.levels()[0]!;
    const roofTypeId = model.mint();
    model.addType({ id: roofTypeId, category: "roof", name: "FlatRoof-250", parameters: [], values: { thickness: 250 } });

    model.addElement({
      id: model.mint(),
      category: "roof",
      typeId: roofTypeId,
      host: { kind: "level", id: lv.id },
      level: lv.id,
      location: {
        kind: "boundary",
        points: [
          { x: 0, y: 0 },
          { x: 16000, y: 0 },
          { x: 16000, y: 12000 },
          { x: 0, y: 12000 },
        ],
      },
      parameters: { thickness: 250 },
    });

    let seq = 1;
    const report = layoutAndSizeBimSolarPv(model, () => "pv-" + String(seq++), {
      mode: "rooftop_tilted",
      latitudeDeg: 35,
    });

    expect(report.moduleCount).toBeGreaterThan(10);
    expect(report.capacityKw).toBeGreaterThan(4);
    expect(report.annualYieldKwh).toBeGreaterThan(5000);
    expect(report.stringCount).toBeGreaterThanOrEqual(1);
    expect(report.previewEntities.length).toBe(report.moduleCount);
    expect(formatSolarPvCsv(report)).toContain("annualYieldKwh");
  });
});
