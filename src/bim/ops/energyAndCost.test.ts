import { describe, expect, it } from "vitest";
import { newBimModel } from "../state/bimDocumentStore";
import { generateFloorPlanLayout } from "./spacePlanner";
import { evaluateBuildingEnergyAndCost, formatValueEngineeringCsv } from "./energyAndCost";

describe("energyAndCost (ENERGYAUDIT & COSTEST)", () => {
  it("computes WWR, EUI, peak HVAC, UNIFORMAT cost, and embodied carbon with climate sensitivity", () => {
    const model = newBimModel();
    const levelId = model.levels()[0]!.id;
    generateFloorPlanLayout(
      model,
      { minX: 0, minY: 0, maxX: 16000, maxY: 10000 },
      levelId,
      { preset: "officeSuite" },
    );

    const temp = evaluateBuildingEnergyAndCost(model, { climate: "temperate" });
    const cold = evaluateBuildingEnergyAndCost(model, { climate: "cold" });
    const hot = evaluateBuildingEnergyAndCost(model, { climate: "hotHumid" });

    expect(temp.grossFloorAreaM2).toBeCloseTo(160, 0);
    expect(temp.wwrPct).toBeGreaterThan(0);
    expect(temp.totalCostUsd).toBeGreaterThan(50000);
    expect(temp.totalEmbodiedCarbonKg).toBeGreaterThan(10000);
    expect(cold.peakHeatingKw).toBeGreaterThan(temp.peakHeatingKw);
    expect(cold.euiKwhM2Yr).toBeGreaterThan(temp.euiKwhM2Yr);
    expect(hot.peakCoolingKw).toBeGreaterThan(cold.peakCoolingKw);

    const csv = formatValueEngineeringCsv(temp);
    expect(csv).toContain("A10,");
    expect(csv).toContain("B20,");
    expect(csv).toContain("D30,");
    expect(csv).toContain("SUMMARY,");
  });
});
