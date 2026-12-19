import { describe, expect, it } from "vitest";
import { parseStepFile } from "@amalgative/geometry-kernel";
import { Drawing } from "../engine/scene/drawing";
import {
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  makeLine,
  makePolyline,
  makeText,
  type SolidEntity,
} from "../engine/scene/entity";
import {
  buildTopoGrid,
  buildTopoSurfaceEntity,
  SAMPLE_TOPO_POINTS,
} from "../engine/workspaces/siteCivil";
import { deserialize, serialize } from "./amdr";
import { exportDwg } from "./dwgExport";
import { importDwg } from "./dwgImport";
import { ElementModel } from "../bim/element/model";
import { IdMinter } from "../bim/element/ids";
import { BIM_MATERIAL_IDS } from "../bim/element/materials";
import { exportModelToIfc4 } from "../bim/io/ifcExport";
import { importIfcToBim } from "../bim/io/ifcToBim";

describe("Phase 5 — AMDR, DWG, and IFC4 Interop Fuzz & Round-Trip", () => {
  it("round-trips a rich multi-entity drawing (including 3D solid and terrain SurfaceEntity) through AMDR and DWG", () => {
    const d = new Drawing("interop-fuzz", "InteropFuzz");
    d.add(makeLine("ln1", { x: 0, y: 0 }, { x: 5000, y: 0 }, "0"));
    d.add(makeArc("ac1", { center: { x: 0, y: 0 }, radius: 1200, startAngle: 0, endAngle: Math.PI / 2 }, "0"));
    d.add(makeCircle("ci1", { x: 2500, y: 1500 }, 400, "0"));
    d.add(
      makePolyline(
        "pl1",
        [
          { x: 0, y: 2000, bulge: 0 },
          { x: 1800, y: 2000, bulge: 0.4 },
          { x: 1800, y: 3200, bulge: 0 },
        ],
        true,
        "0",
      ),
    );
    d.add(makeText("tx1", { x: 500, y: 500 }, "FuzzNote", 200, "0"));
    const box: SolidEntity = {
      id: "sol1",
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      at: { x: 3000, y: 2000 },
      rotation: 0,
      primitive: {
        kind: "extrusion",
        profileId: "p-box",
        loop: [
          { x: 0, y: 0 },
          { x: 600, y: 0 },
          { x: 600, y: 600 },
          { x: 0, y: 600 },
        ],
        height: 1200,
      },
    };
    d.add(box);
    const grid = buildTopoGrid(SAMPLE_TOPO_POINTS, 8);
    d.add(buildTopoSurfaceEntity(grid, "0"));

    // 1. AMDR round-trip
    const dto = serialize(d);
    const resAmdr = deserialize(dto, "interop-fuzz-rt");
    const origAll = [...d.all()];
    const rtAll = [...resAmdr.drawing.all()];
    expect(rtAll.length).toBe(origAll.length);
    expect(rtAll.some((e) => e.type === "surface")).toBe(true);
    expect(rtAll.some((e) => e.type === "solid")).toBe(true);

    // 2. DWG export -> import round-trip
    const dwgOut = exportDwg(d);
    expect(dwgOut.bytes).not.toBeNull();
    expect(dwgOut.bytes!.byteLength).toBeGreaterThan(200);
    let nextDwgId = 0;
    const dwgIn = importDwg(dwgOut.bytes!, () => `dwg-${++nextDwgId}`);
    expect(dwgIn).not.toBeNull();
    expect(dwgIn!.entities.length).toBeGreaterThanOrEqual(5);
  });

  it("exports Phase 1 BIM features (arc walls, arc door, slab opening, cross-level shaft, L-stair, rooms) to valid IFC4 STEP and re-imports cleanly", async () => {
    const m = new ElementModel(new IdMinter("ifcf"));
    m.project = { ...m.project, name: "Phase1IFC", number: "P1-001" };
    m.addLevel({ id: "l1", name: "Level 1", elevation: 0, story: true, generatesPlan: true });
    m.addLevel({ id: "l2", name: "Level 2", elevation: 3000, story: true, generatesPlan: true });

    m.addType({
      id: "wt",
      category: "wall",
      name: "Wall200",
      parameters: [],
      values: { thickness: 200, layers: JSON.stringify([{ material: BIM_MATERIAL_IDS.concrete, thickness: 200, function: "structure" }]) },
    });
    m.addType({ id: "dt", category: "door", name: "Door900", parameters: [], values: { width: 900, height: 2100 } });
    m.addType({ id: "ft", category: "floor", name: "Slab200", parameters: [], values: { thickness: 200, layers: JSON.stringify([{ material: BIM_MATERIAL_IDS.concrete, thickness: 200, function: "structure" }]) } });
    m.addType({ id: "opt", category: "opening", name: "Opening", parameters: [], values: {} });
    m.addType({ id: "stt", category: "stair", name: "LStair", parameters: [], values: { width: 1100, treadDepth: 260 } });
    m.addType({ id: "rmt", category: "room", name: "Room", parameters: [], values: {} });

    // Straight wall + curved arc wall + arc-hosted door
    m.addElement({
      id: "w1",
      category: "wall",
      typeId: "wt",
      host: { kind: "level", id: "l1" },
      level: "l1",
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 6000, y: 0 } },
      parameters: { height: 2800 },
    });
    m.addElement({
      id: "aw1",
      category: "wall",
      typeId: "wt",
      host: { kind: "level", id: "l1" },
      level: "l1",
      location: { kind: "arc", center: { x: 0, y: 0 }, radius: 4000, startAngle: 0, endAngle: Math.PI / 2 },
      parameters: { height: 2800 },
    });
    m.addElement({
      id: "ad1",
      category: "door",
      typeId: "dt",
      host: { kind: "element", id: "aw1" },
      level: "l1",
      parameters: { distance: 2500 },
    });

    // Upper floor slab + hosted opening + cross-level shaft
    m.addElement({
      id: "fl2",
      category: "floor",
      typeId: "ft",
      host: { kind: "level", id: "l2" },
      level: "l2",
      location: {
        kind: "boundary",
        points: [
          { x: 0, y: 0 },
          { x: 8000, y: 0 },
          { x: 8000, y: 6000 },
          { x: 0, y: 6000 },
        ],
      },
      parameters: {},
    });
    m.addElement({
      id: "op-fl",
      category: "opening",
      typeId: "opt",
      host: { kind: "element", id: "fl2" },
      level: "l2",
      location: { kind: "line", start: { x: 2000, y: 2000 }, end: { x: 2000, y: 2000 } },
      parameters: { width: 1000, depth: 1000 },
    });
    m.addElement({
      id: "shaft1",
      category: "opening",
      typeId: "opt",
      host: { kind: "level", id: "l1" },
      level: "l1",
      location: { kind: "line", start: { x: 5000, y: 3000 }, end: { x: 5000, y: 3000 } },
      parameters: { shaft: true, width: 1200, depth: 1200, sillHeight: 0, height: 6000 },
    });

    // L-shaped stair
    m.addElement({
      id: "stL",
      category: "stair",
      typeId: "stt",
      host: { kind: "level", id: "l1" },
      level: "l1",
      location: { kind: "line", start: { x: 1000, y: 4000 }, end: { x: 4000, y: 4000 } },
      parameters: { stairShape: "lShape", turnDirection: "left", landingDepth: 1100 },
    });

    // Room
    m.addElement({
      id: "rm1",
      category: "room",
      typeId: "rmt",
      host: { kind: "level", id: "l1" },
      level: "l1",
      location: { kind: "line", start: { x: 3000, y: 2000 }, end: { x: 3000, y: 2000 } },
      parameters: { number: "101", name: "Atrium" },
    });

    const exported = exportModelToIfc4(m);
    expect(exported.losses).toHaveLength(0);
    expect(exported.step).toContain("IFCOPENINGELEMENT");
    expect(exported.step).toContain("IFCRELVOIDSELEMENT");
    expect(exported.step).toContain("IFCDOOR");
    expect(exported.step).toContain("IFCRELFILLSELEMENT");

    const parsed = parseStepFile(exported.step);
    expect(parsed.ok).toBe(true);

    const target = new ElementModel(new IdMinter("imp"));
    const imp = await importIfcToBim(target, exported.step);
    expect(imp.refusal).toBeUndefined();
    expect(imp.importedElements).toBeGreaterThanOrEqual(2);
  });
});
