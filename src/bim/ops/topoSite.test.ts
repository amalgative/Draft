import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { newBimModel } from "../state/bimDocumentStore";
import { generateFloorPlanLayout } from "./spacePlanner";
import { generateBimTopoSite, TOPO_LAYER_ID } from "./topoSite";
import { buildTerrainElevationSampler } from "../../engine/geometry/scatter3d";

describe("Parametric BIM Topography (TOPOSITE)", () => {
  it("grades a flat building pad, creates retaining walls on steep hillside, and supports terrain elevation sampling", () => {
    const model = newBimModel();
    const lvId = model.levels()[0]!.id;
    generateFloorPlanLayout(model, { minX: 0, minY: 0, maxX: 12000, maxY: 8000 }, lvId, { preset: "officeSuite" });

    const drawing = new Drawing("topo-1", "Topo Test");
    const res = generateBimTopoSite(model, drawing, { profile: "hillside", maxRiseMm: 3200 });
    expect(res.entityIds.length).toBeGreaterThanOrEqual(2);
    expect(res.cutVolumeM3).toBeGreaterThan(0);
    expect(res.retainingWallCount).toBeGreaterThan(0);
    expect(res.contourSegmentCount).toBeGreaterThan(10);
    expect(drawing.layer(TOPO_LAYER_ID)).toBeTruthy();

    const sampler = buildTerrainElevationSampler(drawing.modelSpace().all());
    expect(sampler).toBeDefined();
    // Inside building pad stays near -40mm
    expect(Math.abs(sampler!(6000, 4000) - -40)).toBeLessThan(120);
    // Uphill north slope rises significantly
    expect(sampler!(6000, 20000)).toBeGreaterThan(1000);
  });
});
