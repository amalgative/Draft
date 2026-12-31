import { describe, expect, it } from "vitest";
import { newBimModel } from "../state/bimDocumentStore";
import { regenerate } from "../element/solve";
import { generateFloorPlanLayout } from "./spacePlanner";
import { generateSmartRoof } from "./roofGenerator";
import { generateRoofOpening, isBimSkylight } from "./roofOpenings";
import { generateRoomFitouts, isBimFitoutElement } from "./roomFitout";
import { generateBalconyOrCanopy, isBimBalconyAccessory } from "./balconyGenerator";
import { generateArchitecturalDetails } from "./autoDetail";
import { applyBuildoutPackToModel, BUILTIN_BUILDOUT_PACKS } from "../element/buildoutPack";
import { BIM_MATERIAL_IDS } from "../element/materials";
import type { SolidEntity } from "../../engine/scene/entity";

const RECT = { minX: 0, minY: 0, maxX: 12000, maxY: 9000 };

describe("Wave v16: Wall Veneers, Skylights/Dormers, Room Fit-Out, Balconies & 1:10 Details", () => {
  it("emits flush exterior/interior veneers on sills and roof-clipped gable peaks without diagonal extrusion", () => {
    const model = newBimModel();
    const lvl1 = model.levels()[0]!;
    const brickPack =
      BUILTIN_BUILDOUT_PACKS.find((p) => p.id === "traditional-colonial-masonry") ?? BUILTIN_BUILDOUT_PACKS[0]!;
    applyBuildoutPackToModel(model, brickPack);
    generateFloorPlanLayout(model, RECT, lvl1.id, { preset: "officeSuite", stories: 2 });
    generateSmartRoof(model, lvl1.id, { preset: "gable", pitchDeg: 28, overhangMm: 500 });

    const solved = regenerate(model);
    const solids = solved.entities.filter((e): e is SolidEntity => e.type === "solid");
    const extSkins = solids.filter((s) => s.id.includes(":extSkin."));
    const intSkins = solids.filter((s) => s.id.includes(":intSkin."));

    // Every composite exterior wall piece (including roof-clipped gable peaks) gets both skins
    expect(extSkins.length).toBeGreaterThan(8);
    expect(intSkins.length).toBe(extSkins.length);
    expect(extSkins.every((s) => s.material === BIM_MATERIAL_IDS.wallMasonry)).toBe(true);
    expect(intSkins.every((s) => s.material === BIM_MATERIAL_IDS.wallGypsum)).toBe(true);

    // Every veneer (both rectangular and roof-clipped profiled) must be a thin 4 mm skin
    let profiledVeneerCount = 0;
    for (const skin of [...extSkins, ...intSkins]) {
      if (skin.primitive.kind === "extrusion") {
        if (skin.tilt) {
          profiledVeneerCount++;
          expect(skin.primitive.height).toBeLessThanOrEqual(6);
        } else {
          const xs = skin.primitive.loop.map((p) => p.x);
          const ys = skin.primitive.loop.map((p) => p.y);
          const dx = Math.max(...xs) - Math.min(...xs);
          const dy = Math.max(...ys) - Math.min(...ys);
          expect(Math.min(dx, dy)).toBeLessThanOrEqual(6);
        }
      }
    }
    expect(profiledVeneerCount).toBeGreaterThan(0);
  });

  it("generates skylights (flatCurb, ridgeLight, pyramidDome, sunTunnel) and dormers (gableDormer, shedDormer)", () => {
    const model = newBimModel();
    const lvl1 = model.levels()[0]!;
    generateFloorPlanLayout(model, RECT, lvl1.id, { preset: "officeSuite", stories: 2 });
    generateSmartRoof(model, lvl1.id, { preset: "gable", pitchDeg: 28 });

    const sky = generateRoofOpening(model, lvl1.id, { preset: "ridgeLight" });
    expect(sky.elementCount).toBe(1);
    expect(model.elements().some((e) => isBimSkylight(e))).toBe(true);

    const dormer = generateRoofOpening(model, lvl1.id, { preset: "gableDormer" });
    expect(dormer.elementCount).toBe(5); // 3 walls + 1 window + 1 dormer roof

    const solved = regenerate(model);
    const glassSolids = solved.entities.filter(
      (e): e is SolidEntity => e.type === "solid" && e.material === BIM_MATERIAL_IDS.glass,
    );
    expect(glassSolids.length).toBeGreaterThan(2);
  });

  it("generates per-room ceilings, recessed LED luminaires, and interior fixtures with ROOMFITOUT", () => {
    const model = newBimModel();
    const lvl1 = model.levels()[0]!;
    generateFloorPlanLayout(model, RECT, lvl1.id, { preset: "officeSuite", stories: 2 });

    const fit = generateRoomFitouts(model, lvl1.id, { mode: "fullFitout" });
    expect(fit.roomsProcessed).toBeGreaterThan(0);
    expect(fit.ceilingsCreated).toBeGreaterThan(0);
    expect(fit.luminairesCreated).toBeGreaterThan(0);
    expect(fit.fixturesCreated).toBeGreaterThan(0);
    expect(model.elements().some((e) => isBimFitoutElement(e))).toBe(true);

    const solved = regenerate(model);
    expect(solved.entities.length).toBeGreaterThan(100);
  });

  it("generates glass balcony with cantilevered slab, soffit, glass guardrail, and balcony door + entry canopy", () => {
    const model = newBimModel();
    const lvl1 = model.levels()[0]!;
    generateFloorPlanLayout(model, RECT, lvl1.id, { preset: "officeSuite", stories: 2 });

    const balc = generateBalconyOrCanopy(model, lvl1.id, { preset: "glassBalcony" });
    expect(balc.elementCount).toBeGreaterThanOrEqual(3);
    expect(model.elements().some((e) => isBimBalconyAccessory(e))).toBe(true);

    const canopy = generateBalconyOrCanopy(model, lvl1.id, { preset: "entryCanopy" });
    expect(canopy.elementCount).toBe(1);

    const solved = regenerate(model);
    expect(solved.entities.some((e) => e.type === "solid" && e.id.includes(":glzS"))).toBe(true);
    expect(solved.entities.some((e) => e.type === "solid" && e.id.includes(":beamS"))).toBe(true);
  });

  it("generates 4 native 1:10 architectural construction detail views on sheet A501 with hatched overlays", () => {
    const model = newBimModel();
    const lvl1 = model.levels()[0]!;
    const brickPack =
      BUILTIN_BUILDOUT_PACKS.find((p) => p.id === "traditional-colonial-masonry") ?? BUILTIN_BUILDOUT_PACKS[0]!;
    applyBuildoutPackToModel(model, brickPack);
    generateFloorPlanLayout(model, RECT, lvl1.id, { preset: "officeSuite", stories: 2 });
    generateSmartRoof(model, lvl1.id, { preset: "gable", pitchDeg: 28, overhangMm: 500 });

    const det = generateArchitecturalDetails(model, { preset: "allDetails" });
    expect(det.sheetNumber).toBe("A501");
    expect(det.viewsCreated).toBe(4);
    expect(det.annotationsCreated).toBeGreaterThanOrEqual(24);

    const sheet = model.sheets().find((s) => s.number === "A501");
    expect(sheet).toBeDefined();
    expect(sheet!.viewports.length).toBe(4);

    for (const vid of det.viewIds) {
      const v = model.view(vid);
      expect(v?.scale).toBe(10);
      expect(model.annotations(vid).length).toBeGreaterThanOrEqual(6);
    }
  });
});
