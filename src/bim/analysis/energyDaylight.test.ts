import { describe, expect, it } from "vitest";
import { IdMinter } from "../element/ids";
import { ElementModel } from "../element/model";
import { analyzeModelDaylightAndEnergy, formatEnergyDaylightCsv } from "./energyDaylight";

function buildDaylightModel() {
  const model = new ElementModel(new IdMinter("ed"));
  model.addLevel({ id: "L0", name: "Ground", elevation: 0, story: true, generatesPlan: true });
  model.addType({ id: "WT", category: "wall", name: "Ext", parameters: [], values: { thickness: 200 } });
  model.addType({ id: "WIN", category: "window", name: "Casement", parameters: [], values: { width: 2000, height: 1500, thermalTransmittance: 1.4 } });
  model.addType({ id: "RT", category: "room", name: "Room", parameters: [], values: {} });

  // 6m x 4m room = 24 m²
  model.addElement({ id: "W1", category: "wall", typeId: "WT", host: { kind: "level", id: "L0" }, level: "L0", location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 6000, y: 0 } }, parameters: { roomBounding: true } });
  model.addElement({ id: "W2", category: "wall", typeId: "WT", host: { kind: "level", id: "L0" }, level: "L0", location: { kind: "line", start: { x: 6000, y: 0 }, end: { x: 6000, y: 4000 } }, parameters: { roomBounding: true } });
  model.addElement({ id: "W3", category: "wall", typeId: "WT", host: { kind: "level", id: "L0" }, level: "L0", location: { kind: "line", start: { x: 6000, y: 4000 }, end: { x: 0, y: 4000 } }, parameters: { roomBounding: true } });
  model.addElement({ id: "W4", category: "wall", typeId: "WT", host: { kind: "level", id: "L0" }, level: "L0", location: { kind: "line", start: { x: 0, y: 4000 }, end: { x: 0, y: 0 } }, parameters: { roomBounding: true } });

  // 3 m² window -> 3/24 = 12.5% daylight ratio -> "good"
  model.addElement({ id: "WIN1", category: "window", typeId: "WIN", host: { kind: "element", id: "W1" }, level: "L0", parameters: { distance: 2000, sillHeight: 900 } });

  model.addElement({
    id: "R1",
    category: "room",
    typeId: "RT",
    host: { kind: "level", id: "L0" },
    level: "L0",
    location: { kind: "line", start: { x: 3000, y: 2000 }, end: { x: 3000, y: 2000 } },
    parameters: { number: "101", name: "Living" },
  });
  return model;
}

describe("energyDaylight", () => {
  it("computes daylight ratio, WWR, solar gain, cooling/heating loads and CSV", () => {
    const report = analyzeModelDaylightAndEnergy(buildDaylightModel(), { latitudeDeg: 34.1 });
    expect(report.rooms).toHaveLength(1);
    const r = report.rooms[0]!;
    expect(r.areaM2).toBeGreaterThan(20);
    expect(r.glazingAreaM2).toBeCloseTo(3, 2);
    expect(r.daylightRating).toBe("good");
    expect(r.wwrPct).toBeGreaterThan(0);
    expect(r.coolingLoadW).toBeGreaterThan(0);
    expect(r.heatingLoadW).toBeGreaterThan(0);
    expect(report.totalCoolingTons).toBeGreaterThan(0);

    const csv = formatEnergyDaylightCsv(report);
    expect(csv).toContain("Number,Name,Level");
    expect(csv).toContain("Living");
  });
});
