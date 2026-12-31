import { describe, expect, it } from "vitest";
import { newBimModel } from "../state/bimDocumentStore";
import { regenerate } from "../element/solve";
import { generateFloorPlanLayout } from "./spacePlanner";
import { generateSmartRoof } from "./roofGenerator";

describe("Smart Roof Generator (ROOFGEN)", () => {
  it("generates elevated gable roof on top of 3m walls with fascia trim, butterfly V-wings, and flatParapet coping walls", () => {
    const model = newBimModel();
    const lvId = model.levels()[0]!.id;
    generateFloorPlanLayout(model, { minX: 0, minY: 0, maxX: 12000, maxY: 8000 }, lvId, {
      preset: "officeSuite",
      includeFloorSlab: true,
    });

    const gable = generateSmartRoof(model, lvId, { preset: "gable", pitchDeg: 30, attachWalls: true });
    expect(gable.roofId).toBeTruthy();
    expect(gable.attachedWallCount).toBeGreaterThan(0);
    expect(gable.fasciaCount).toBe(12);
    expect(gable.areaM2).toBeGreaterThan(96);

    // Verify roof solids emit at Z = 3000 mm (top of walls), NOT Z = 0 in the ground!
    const regen = regenerate(model);
    const roofSolids = regen.entities.filter(
      (e) => e.type === "solid" && e.id.startsWith(`${gable.roofId}:F`),
    );
    expect(roofSolids.length).toBeGreaterThanOrEqual(2);
    for (const rs of roofSolids) {
      expect(rs.elevation).toBe(3000);
    }

    // Butterfly V-roof creates two inward-meeting mono-pitch wings
    const bModel = newBimModel();
    const bLv = bModel.levels()[0]!.id;
    generateFloorPlanLayout(bModel, { minX: 0, minY: 0, maxX: 12000, maxY: 8000 }, bLv, { preset: "officeSuite" });
    const bfly = generateSmartRoof(bModel, bLv, { preset: "butterfly", pitchDeg: 14 });
    expect(bfly.secondRoofId).toBeTruthy();
    const bRegen = regenerate(bModel);
    const bSolids = bRegen.entities.filter(
      (e) => e.type === "solid" && (e.id.startsWith(`${bfly.roofId}:F`) || e.id.startsWith(`${bfly.secondRoofId}:F`)),
    );
    expect(bSolids.length).toBe(2);

    const flat = generateSmartRoof(model, lvId, { preset: "flatParapet", parapetHeightMm: 900 });
    expect(flat.parapetWallIds).toHaveLength(4);
  });
});
