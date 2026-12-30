import { describe, expect, it } from "vitest";
import { newBimModel } from "../state/bimDocumentStore";
import { generateFloorPlanLayout } from "./spacePlanner";
import { analyzeBimAcoustics } from "./roomAcoustics";

describe("roomAcoustics (RT60, STI & Flutter-Echo)", () => {
  it("computes higher RT60 for reflective gypsum/concrete than treated acoustic tile/carpet", () => {
    const model = newBimModel();
    const levelId = model.levels()[0]!.id;
    generateFloorPlanLayout(
      model,
      { minX: 0, minY: 0, maxX: 12000, maxY: 8000 },
      levelId,
      { preset: "officeSuite" },
    );

    const reflective = analyzeBimAcoustics(model, levelId, {
      use: "classroom",
      ceilingFinish: "gypsum",
      floorFinish: "concrete",
    });
    const treated = analyzeBimAcoustics(model, levelId, {
      use: "classroom",
      ceilingFinish: "acousticTile",
      floorFinish: "carpet",
    });

    expect(reflective.rt60ByBandSec).toHaveLength(6);
    expect(reflective.rt60MidSec).toBeGreaterThan(treated.rt60MidSec);
    expect(treated.sti).toBeGreaterThan(reflective.sti);
    expect(reflective.recommendedPanelM2).toBeGreaterThan(0);
    expect(reflective.flutterRays.length).toBeGreaterThanOrEqual(1);
  });
});
