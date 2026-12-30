import { describe, expect, it } from "vitest";
import { newBimModel } from "../state/bimDocumentStore";
import { auditCodeAndEgress, generateFloorPlanLayout } from "./spacePlanner";

describe("spacePlanner (FLOORPLAN & CODECHECK)", () => {
  it("generates a native BIM apartment layout with corridor, ADA doors, windows, and rooms", () => {
    const model = newBimModel();
    const levelId = model.levels()[0]!.id;

    const res = generateFloorPlanLayout(
      model,
      { minX: 0, minY: 0, maxX: 16000, maxY: 10000 },
      levelId,
      { preset: "apartment2br" },
    );

    expect(res.wallsAdded).toBeGreaterThanOrEqual(8);
    expect(res.doorsAdded).toBeGreaterThanOrEqual(6);
    expect(res.windowsAdded).toBeGreaterThanOrEqual(2);
    expect(res.roomsAdded).toBe(7); // 6 program rooms + 1 corridor
    expect(res.grossAreaM2).toBeCloseTo(160, 1);
    expect(res.efficiencyPct).toBeGreaterThan(75);

    const audit = auditCodeAndEgress(model, levelId);
    expect(audit.passed).toBe(true);
    expect(audit.exitCount).toBe(2);
    expect(audit.maxTravelM).toBeGreaterThan(0);
    expect(audit.maxTravelM).toBeLessThan(61);
  });

  it("flags ADA door clear-width violations and excessive IBC egress travel distances", () => {
    const model = newBimModel();
    const levelId = model.levels()[0]!.id;

    generateFloorPlanLayout(
      model,
      { minX: 0, minY: 0, maxX: 12000, maxY: 8000 },
      levelId,
      { preset: "officeSuite" },
    );

    // Narrow one door below ADA 815mm minimum
    const door = model.elementsOfCategory("door")[0]!;
    door.parameters.width = 700;

    const audit = auditCodeAndEgress(model, levelId, {
      minDoorClearWidthMm: 815,
      maxTravelDistanceM: 5, // intentionally strict limit to trigger travel finding
    });

    expect(audit.passed).toBe(false);
    expect(audit.findings.some((f) => f.code === "ADA_DOOR_WIDTH")).toBe(true);
    expect(audit.findings.some((f) => f.code === "IBC_EGRESS_TRAVEL")).toBe(true);
  });
});
