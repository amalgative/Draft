import { describe, expect, it } from "vitest";
import { parseStepFile } from "@amalgative/geometry-kernel";
import { readIfcBodies } from "../../io/ifcImport";
import { ElementModel } from "../element/model";
import { IdMinter } from "../element/ids";
import { defaultLevels } from "../element/datum/level";
import { END_A_PARAMETER, END_B_PARAMETER, OFFSET_PARAMETER, SECTION_DEPTH_PARAMETER, SECTION_WIDTH_PARAMETER, writeEnd } from "../element/beam";
import { GRID_A_PARAMETER, GRID_B_PARAMETER } from "../element/column";
import { DISTANCE_PARAMETER, HEIGHT_PARAMETER, WIDTH_PARAMETER } from "../element/opening";
import { FOUNDATION_KIND_PARAMETER } from "../element/foundation";
import { STRUCTURAL_PARAMETER } from "../element/structural";
import { ensureDefaultElementTypeFromModel } from "../commands/bimTypeUtil";
import { exportModelToIfc4 } from "./ifcExport";
import { importIfcToBim } from "./ifcToBim";

function sampleModel(): ElementModel {
  const model = new ElementModel(new IdMinter("ifc"));
  for (const l of defaultLevels(() => model.mint())) model.addLevel(l);
  const g0 = model.levels()[0]!.id;

  const gA = model.mint();
  const gB = model.mint();
  model.addGrid({
    id: gA,
    name: "A",
    sequence: "letter",
    start: { x: 0, y: -1000 },
    end: { x: 0, y: 6000 },
    bubbleStart: true,
    bubbleEnd: true,
    bottomLevelId: null,
    topLevelId: null,
  });
  model.addGrid({
    id: gB,
    name: "1",
    sequence: "number",
    start: { x: -1000, y: 0 },
    end: { x: 6000, y: 0 },
    bubbleStart: true,
    bubbleEnd: true,
    bottomLevelId: null,
    topLevelId: null,
  });

  const wallType = ensureDefaultElementTypeFromModel(model, "wall", "Ext Wall 200", [], { thickness: 200 });
  const doorType = ensureDefaultElementTypeFromModel(model, "door", "Single Flush", [], {
    [WIDTH_PARAMETER]: 900,
    [HEIGHT_PARAMETER]: 2100,
  });
  const colType = ensureDefaultElementTypeFromModel(model, "column", "Concrete 300x300", [], {
    sectionWidth: 300,
    sectionDepth: 300,
  });
  const beamType = ensureDefaultElementTypeFromModel(model, "beam", "W200", [], {
    [SECTION_WIDTH_PARAMETER]: 150,
    [SECTION_DEPTH_PARAMETER]: 300,
  });
  const floorType = ensureDefaultElementTypeFromModel(model, "floor", "Slab 200", [], {});
  const fndType = ensureDefaultElementTypeFromModel(model, "foundation", "Pad 1500", [], {
    [FOUNDATION_KIND_PARAMETER]: "pad",
  });
  const roomType = ensureDefaultElementTypeFromModel(model, "room", "Room", [], {});

  const wallId = model.mint();
  model.addElement({
    id: wallId,
    category: "wall",
    typeId: wallType,
    host: { kind: "level", id: g0 },
    level: g0,
    location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 5000, y: 0 } },
    parameters: { [STRUCTURAL_PARAMETER]: true },
  });
  model.addElement({
    id: model.mint(),
    category: "door",
    typeId: doorType,
    host: { kind: "element", id: wallId },
    level: g0,
    parameters: { [DISTANCE_PARAMETER]: 2000 },
  });
  model.addElement({
    id: model.mint(),
    category: "floor",
    typeId: floorType,
    host: { kind: "level", id: g0 },
    level: g0,
    location: {
      kind: "boundary",
      points: [
        { x: 0, y: 0 },
        { x: 5000, y: 0 },
        { x: 5000, y: 4000 },
        { x: 0, y: 4000 },
      ],
    },
    parameters: {},
  });
  const colId = model.mint();
  model.addElement({
    id: colId,
    category: "column",
    typeId: colType,
    host: { kind: "level", id: g0 },
    level: g0,
    parameters: { [GRID_A_PARAMETER]: gA, [GRID_B_PARAMETER]: gB },
  });
  model.addElement({
    id: model.mint(),
    category: "beam",
    typeId: beamType,
    host: { kind: "level", id: g0 },
    level: g0,
    location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 5000, y: 4000 } },
    parameters: {
      [END_A_PARAMETER]: writeEnd({ kind: "point", at: { x: 0, y: 0 } }),
      [END_B_PARAMETER]: writeEnd({ kind: "point", at: { x: 5000, y: 4000 } }),
      [OFFSET_PARAMETER]: 3000,
    },
  });
  model.addElement({
    id: model.mint(),
    category: "foundation",
    typeId: fndType,
    host: { kind: "level", id: g0 },
    level: g0,
    parameters: { columnId: colId },
  });
  model.addElement({
    id: model.mint(),
    category: "room",
    typeId: roomType,
    host: { kind: "level", id: g0 },
    level: g0,
    location: { kind: "line", start: { x: 2500, y: 2000 }, end: { x: 2500, y: 2000 } },
    parameters: { name: "Office 101" },
  });

  return model;
}

describe("Pure-TS IFC4 STEP exporter & GeoK IFC4 importer", () => {
  it("exports a multi-element BIM model to valid IFC4 STEP readable by GeoK", () => {
    const model = sampleModel();
    const res = exportModelToIfc4(model, { author: "L. Rose" });

    expect(res.exportedCount).toBe(7);
    expect(res.skippedCount).toBe(0);
    expect(res.losses).toEqual([]);
    expect(res.step).toContain("FILE_SCHEMA(('IFC4'))");
    expect(res.step).toContain("IFCWALL(");
    expect(res.step).toContain("IFCRELVOIDSELEMENT(");
    expect(res.step).toContain("IFCOPENINGELEMENT(");
    expect(res.step).toContain("IFCRELFILLSELEMENT(");
    expect(res.step).toContain("IFCDOOR(");
    expect(res.step).toContain("IFCSLAB(");
    expect(res.step).toContain("IFCCOLUMN(");
    expect(res.step).toContain("IFCBEAM(");
    expect(res.step).toContain("IFCFOOTING(");
    expect(res.step).toContain("IFCSPACE(");
    expect(res.step).toContain("IFCGRID(");
    expect(res.step).toContain("LoadBearing");

    const parsed = parseStepFile(res.step);
    expect(parsed.ok).toBe(true);

    let nid = 0;
    const bodies = readIfcBodies(res.step, () => `r-${++nid}`, "0", 1, { include3D: true });
    expect(bodies.ok).toBe(true);
    if (bodies.ok) {
      expect(bodies.value.report.schema).toBe("IFC4");
      expect(bodies.value.report.solidsPlaced).toBeGreaterThanOrEqual(6);
      expect(bodies.value.metadata.totalPropertySets).toBeGreaterThanOrEqual(6);
      expect(bodies.value.report.propertySets).toBeGreaterThanOrEqual(6);
    }
  });

  it("round-trips an exported IFC4 file into a fresh ElementModel", async () => {
    const source = sampleModel();
    const exported = exportModelToIfc4(source);

    const target = new ElementModel(new IdMinter("imp"));
    const imp = await importIfcToBim(target, exported.step);
    expect(imp.refusal).toBeUndefined();
    expect(imp.schema).toBe("IFC4");
    expect(imp.importedElements).toBeGreaterThanOrEqual(5);
    expect(target.levels().length).toBeGreaterThanOrEqual(source.levels().length);

    const importedWall = target.elementsOfCategory("wall")[0];
    expect(importedWall).toBeDefined();
    expect(importedWall?.parameters[STRUCTURAL_PARAMETER]).toBe(true);
    expect(target.elementsOfCategory("column").length).toBe(1);
    expect(target.elementsOfCategory("beam").length).toBe(1);
    expect(target.elementsOfCategory("floor").length).toBe(1);
  });
});
