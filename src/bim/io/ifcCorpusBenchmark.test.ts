import { describe, expect, it } from "vitest";
import { IdMinter } from "../element/ids";
import { ElementModel } from "../element/model";
import { writeEnd } from "../element/beam";
import { extractStructuralAnalyticalModel } from "../analysis/structuralAnalytical";
import { analyzeModelDaylightAndEnergy } from "../analysis/energyDaylight";
import { exportModelToIfc4 } from "./ifcExport";
import { importIfcToBim } from "./ifcToBim";

function buildMultiStoreyBenchmarkModel(): ElementModel {
  const model = new ElementModel(new IdMinter("bench"));
  model.project.name = "Civic Pavilion Benchmark";
  model.project.number = "2026-BM-01";
  model.project.sharedCoordinates = {
    projectBasePoint: { x: 0, y: 0, z: 0 },
    surveyPoint: { easting: 500000, northing: 4200000, elevation: 12000 },
    trueNorthDeg: 18,
    crsName: "EPSG:32610",
  };

  model.addLevel({ id: "L0", name: "Level 0", elevation: 0, story: true, generatesPlan: true });
  model.addLevel({ id: "L1", name: "Level 1", elevation: 3600, story: true, generatesPlan: true });
  model.addGrid({ id: "GA", name: "A", sequence: "letter", start: { x: 0, y: -1000 }, end: { x: 0, y: 9000 }, bubbleStart: true, bubbleEnd: true, bottomLevelId: null, topLevelId: null });
  model.addGrid({ id: "GB", name: "B", sequence: "letter", start: { x: 8000, y: -1000 }, end: { x: 8000, y: 9000 }, bubbleStart: true, bubbleEnd: true, bottomLevelId: null, topLevelId: null });
  model.addGrid({ id: "G1", name: "1", sequence: "number", start: { x: -1000, y: 0 }, end: { x: 9000, y: 0 }, bubbleStart: true, bubbleEnd: true, bottomLevelId: null, topLevelId: null });

  model.addType({ id: "WT", category: "wall", name: "Ext Masonry", parameters: [], values: { thickness: 250, fireRating: "2 hr", thermalTransmittance: 0.28, acousticRating: "54 dB" } });
  model.addType({ id: "DT", category: "door", name: "Entry Door", parameters: [], values: { width: 1000, height: 2100, fireRating: "1 hr" } });
  model.addType({ id: "WIN", category: "window", name: "Curtain Win", parameters: [], values: { width: 1800, height: 1500, thermalTransmittance: 1.3 } });
  model.addType({ id: "FT", category: "floor", name: "Slab 200", parameters: [], values: { thickness: 200 } });
  model.addType({ id: "CT", category: "column", name: "Col 300", parameters: [], values: { sectionWidth: 300, sectionDepth: 300 } });
  model.addType({ id: "BT", category: "beam", name: "Beam 250x450", parameters: [], values: { sectionWidth: 250, sectionDepth: 450 } });
  model.addType({ id: "RMT", category: "room", name: "Room", parameters: [], values: {} });

  // Ground enclosure (straight walls)
  model.addElement({ id: "W1", category: "wall", typeId: "WT", host: { kind: "level", id: "L0" }, level: "L0", location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 8000, y: 0 } }, parameters: { roomBounding: true, structural: true } });
  model.addElement({ id: "W2", category: "wall", typeId: "WT", host: { kind: "level", id: "L0" }, level: "L0", location: { kind: "line", start: { x: 8000, y: 0 }, end: { x: 8000, y: 6000 } }, parameters: { roomBounding: true } });
  model.addElement({ id: "W3", category: "wall", typeId: "WT", host: { kind: "level", id: "L0" }, level: "L0", location: { kind: "line", start: { x: 8000, y: 6000 }, end: { x: 0, y: 6000 } }, parameters: { roomBounding: true } });
  model.addElement({ id: "W4", category: "wall", typeId: "WT", host: { kind: "level", id: "L0" }, level: "L0", location: { kind: "line", start: { x: 0, y: 6000 }, end: { x: 0, y: 0 } }, parameters: { roomBounding: true } });

  // Hosted door & window
  model.addElement({ id: "D1", category: "door", typeId: "DT", host: { kind: "element", id: "W1" }, level: "L0", parameters: { distance: 1500 } });
  model.addElement({ id: "WIN1", category: "window", typeId: "WIN", host: { kind: "element", id: "W1" }, level: "L0", parameters: { distance: 4500, sillHeight: 900 } });

  // Floor slab + structural frame
  model.addElement({
    id: "FL1",
    category: "floor",
    typeId: "FT",
    host: { kind: "level", id: "L1" },
    level: "L1",
    location: { kind: "boundary", points: [{ x: 0, y: 0 }, { x: 8000, y: 0 }, { x: 8000, y: 6000 }, { x: 0, y: 6000 }] },
    parameters: { structural: true },
  });
  model.addElement({ id: "C1", category: "column", typeId: "CT", host: { kind: "level", id: "L0" }, level: "L0", parameters: { gridA: "GA", gridB: "G1" } });
  model.addElement({ id: "C2", category: "column", typeId: "CT", host: { kind: "level", id: "L0" }, level: "L0", parameters: { gridA: "GB", gridB: "G1" } });
  model.addElement({
    id: "BM1",
    category: "beam",
    typeId: "BT",
    host: { kind: "level", id: "L1" },
    level: "L1",
    parameters: { endA: writeEnd({ kind: "column", columnId: "C1" }), endB: writeEnd({ kind: "column", columnId: "C2" }), offset: 0 },
  });

  // Space / Room
  model.addElement({
    id: "RM1",
    category: "room",
    typeId: "RMT",
    host: { kind: "level", id: "L0" },
    level: "L0",
    location: { kind: "line", start: { x: 4000, y: 3000 }, end: { x: 4000, y: 3000 } },
    parameters: { number: "101", name: "Main Hall" },
  });

  // Second storey wall
  model.addElement({ id: "W5", category: "wall", typeId: "WT", host: { kind: "level", id: "L1" }, level: "L1", location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 8000, y: 0 } }, parameters: {} });
  return model;
}

describe("IFC4 / IFC4x3 multi-storey corpus benchmark", () => {
  it("round-trips multi-storey IFC4 & IFC4X3_ADD2 models with openings, CRS, Psets, and analyses", async () => {
    const src = buildMultiStoreyBenchmarkModel();
    const exported = exportModelToIfc4(src);
    expect(exported.step).toContain("FILE_SCHEMA(('IFC4'))");
    expect(exported.step).toContain("IFCPROJECTEDCRS");
    expect(exported.step).toContain("IFCMAPCONVERSION");
    expect(exported.step).toContain("IFCRELVOIDSELEMENT");
    expect(exported.step).toContain("IFCRELFILLSELEMENT");
    expect(exported.step).toContain("IFCSPACE");
    expect(exported.step).toContain("Pset_WallCommon");

    // Verify IFC4 import round-trip
    const target4 = new ElementModel(new IdMinter("imp4"));
    const res4 = await importIfcToBim(target4, exported.step);
    expect(res4.importedElements).toBeGreaterThanOrEqual(8);
    expect(target4.levels().length).toBeGreaterThanOrEqual(2);
    expect(target4.elements().filter((e) => e.category === "door").length).toBeGreaterThanOrEqual(1);
    expect(target4.elements().filter((e) => e.category === "window").length).toBeGreaterThanOrEqual(1);
    expect(target4.project.sharedCoordinates?.crsName).toBe("EPSG:32610");

    // Verify IFC4X3_ADD2 schema tag compatibility
    const step4x3 = exported.step.replace("FILE_SCHEMA(('IFC4'))", "FILE_SCHEMA(('IFC4X3_ADD2'))");
    const target4x3 = new ElementModel(new IdMinter("imp43"));
    const res4x3 = await importIfcToBim(target4x3, step4x3);
    expect(res4x3.importedElements).toBeGreaterThanOrEqual(8);

    // Analytical & energy checks on source benchmark model
    const analytical = extractStructuralAnalyticalModel(src);
    expect(analytical.members.length).toBeGreaterThanOrEqual(3);
    expect(analytical.panels.length).toBeGreaterThanOrEqual(2);
    const energy = analyzeModelDaylightAndEnergy(src, { latitudeDeg: 37.77 });
    expect(energy.rooms.length).toBe(1);
    expect(energy.totalCoolingW).toBeGreaterThan(0);
  });
});
