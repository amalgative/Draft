import type { ElementModel } from "../element/model";
import { assignSpecToType } from "../element/specLink";
import { createStarterSpecDocument } from "./csiStarter";
import { DEFAULT_PLAN_VIEW_RANGE, DEFAULT_RCP_VIEW_RANGE, makeView } from "../views/view";
import { makeSheet, type Titleblock } from "../views/sheet";
import {
  DISTANCE_PARAMETER,
  HEIGHT_PARAMETER,
  MARK_PARAMETER,
  SILL_PARAMETER,
  WIDTH_PARAMETER,
} from "../element/opening";
import { GRID_A_PARAMETER, GRID_B_PARAMETER, TOP_LEVEL_PARAMETER } from "../element/column";
import { END_A_PARAMETER, END_B_PARAMETER, OFFSET_PARAMETER, writeEnd } from "../element/beam";
import {
  RISE_PARAMETER,
  RISER_COUNT_PARAMETER,
  TREAD_DEPTH_PARAMETER,
  WIDTH_PARAMETER as STAIR_WIDTH_PARAMETER,
} from "../element/stair";
import {
  PROFILE_PARAMETER,
  RISE_PARAMETER as ROOF_RISE_PARAMETER,
  SPAN_PARAMETER,
  THICKNESS_PARAMETER,
} from "../element/roof";
import { STRUCTURAL_PARAMETER } from "../element/structural";
import { createBimMepRun } from "../element/mepBim";
import { BIM_MATERIAL_IDS } from "../element/materials";
import type { Point } from "../../engine/geometry/vec";

function addWall(
  model: ElementModel,
  levelId: string,
  wallTypeId: string,
  start: Point,
  end: Point,
): string {
  const id = model.mint();
  const refusal = model.addElement({
    id,
    category: "wall",
    typeId: wallTypeId,
    host: { kind: "level", id: levelId },
    level: levelId,
    location: { kind: "line", start, end },
    parameters: {},
  });
  if (refusal) throw new Error(refusal);
  return id;
}

/**
 * Populate a fresh `ElementModel` with the 1:1 CAD-matched **Canal Branch Library** (`2010_Library_final_model.dxf`):
 * - Ground Level (`L0` @ 0 mm): open shaded waterfront colonnade, central concrete elevator core, bent South entry ramp (`1:25` + `1:33`),
 *   20-riser oak circulation stair up to `L1`, and the iconic SE CMU Courtyard Pavilion (`X: 49..63.5 m, Y: 2..18 m`).
 * - Elevated Main Reading Floor (`L1` @ 3600 mm): sweeping `60 m × 20 m` concrete deck (`X: 4..64 m, Y: 24..44 m`) with
 *   10 signature South vertical precast concrete facade fins, 10 North screen fins, full-height curtain walls, and corner-tucked doors.
 * - Structural System (`L0 -> L2 Roof` @ 10200 mm): 13 structural steel portal bays (`A..M` @ 5 m) with 26 columns and 13 exposed overhead N-S roof girders.
 */
export function populateSampleBimModel(model: ElementModel): void {
  Object.assign(model.project, {
    name: "Canal Library",
    number: "CBL-01",
    clientName: "Amalgative Sample",
    issueDate: "2026-12-18",
    drawnBy: "Draft",
  });

  model.setSpec(createStarterSpecDocument("Canal Library", "CBL-01"));

  const baseLevels = model.levels();
  const l0 = baseLevels[0];
  let l1 = baseLevels[1];
  if (!l0) throw new Error("Sample BIM model requires at least one level");
  if (!l1) {
    l1 = { id: model.mint(), name: "L1", elevation: 3600, story: true, generatesPlan: true };
    model.addLevel(l1);
  }
  const l2Id = model.mint();
  model.addLevel({ id: l2Id, name: "L2 Roof", elevation: 10200, story: false, generatesPlan: false });

  // 1. Structural Grids (18 grids matching DXF 5 m portal bay rhythm A..M x 1..5)
  const letterX = [4000, 9000, 14000, 19000, 24000, 29000, 34000, 39000, 44000, 49000, 54000, 59000, 64000];
  const letterNames = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M"];
  const letterIds = letterX.map(() => model.mint());

  const g1 = model.mint();
  const g2 = model.mint();
  const g3 = model.mint();
  const g4 = model.mint();
  const g5 = model.mint();

  const grids = [
    ...letterX.map((x, idx) => ({
      id: letterIds[idx]!,
      name: letterNames[idx]!,
      sequence: "letter" as const,
      start: { x, y: idx >= 9 ? 400 : 22200 },
      end: { x, y: 46200 },
    })),
    { id: g1, name: "1", sequence: "number" as const, start: { x: 47200, y: 2000 }, end: { x: 65800, y: 2000 } },
    { id: g2, name: "2", sequence: "number" as const, start: { x: 47200, y: 18000 }, end: { x: 65800, y: 18000 } },
    { id: g3, name: "3", sequence: "number" as const, start: { x: 2000, y: 24000 }, end: { x: 65800, y: 24000 } },
    { id: g4, name: "4", sequence: "number" as const, start: { x: 57000, y: 35000 }, end: { x: 65800, y: 35000 } },
    { id: g5, name: "5", sequence: "number" as const, start: { x: 2000, y: 44000 }, end: { x: 65800, y: 44000 } },
  ];
  for (const g of grids) {
    model.addGrid({
      ...g,
      bubbleStart: true,
      bubbleEnd: true,
      bottomLevelId: null,
      topLevelId: null,
    });
  }

  // 2. Architectural Types & CSI Specs (100% Concrete / CMU / Steel / Glass — zero brick)
  const finWallType = model.mint();
  model.addType({
    id: finWallType,
    category: "wall",
    name: "FIN-300 Concrete",
    parameters: [{ name: "thickness", kind: "length", binding: "type" }],
    values: { thickness: 300, material: "concrete" },
  });
  assignSpecToType(model, finWallType, "spec:03-30-00");

  const extWallType = model.mint();
  model.addType({
    id: extWallType,
    category: "wall",
    name: "EXT-260 Concrete",
    parameters: [{ name: "thickness", kind: "length", binding: "type" }],
    values: {
      thickness: 260,
      material: "concrete",
      layers: JSON.stringify([
        { material: BIM_MATERIAL_IDS.concrete, thickness: 80, function: "finish" },
        { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 60, function: "thermal" },
        { material: BIM_MATERIAL_IDS.concrete, thickness: 120, function: "structure" },
      ]),
    },
  });
  assignSpecToType(model, extWallType, "spec:03-30-00");

  const coreWallType = model.mint();
  model.addType({
    id: coreWallType,
    category: "wall",
    name: "CMU-260 Core",
    parameters: [{ name: "thickness", kind: "length", binding: "type" }],
    values: { thickness: 260, material: "concrete" },
  });
  assignSpecToType(model, coreWallType, "spec:04-20-00");

  const intWallType = model.mint();
  model.addType({
    id: intWallType,
    category: "wall",
    name: "INT-150 Partition",
    parameters: [{ name: "thickness", kind: "length", binding: "type" }],
    values: { thickness: 150, material: "gypsum" },
  });
  assignSpecToType(model, intWallType, "spec:09-29-00");

  const cwType = model.mint();
  model.addType({
    id: cwType,
    category: "curtainWall",
    name: "CW-1500 Glass",
    parameters: [],
    values: { material: "glass", gridU: 1500, gridV: 2, mullionU: 60, mullionV: 60 },
  });
  assignSpecToType(model, cwType, "spec:08-41-13");

  const doorType = model.mint();
  model.addType({
    id: doorType,
    category: "door",
    name: "D950 Oak",
    parameters: [
      { name: WIDTH_PARAMETER, kind: "length", binding: "type" },
      { name: HEIGHT_PARAMETER, kind: "length", binding: "type" },
    ],
    values: { [WIDTH_PARAMETER]: 950, [HEIGHT_PARAMETER]: 2200, material: "wood" },
  });
  assignSpecToType(model, doorType, "spec:08-14-00");

  const windowType = model.mint();
  model.addType({
    id: windowType,
    category: "window",
    name: "W1800 Glass",
    parameters: [
      { name: WIDTH_PARAMETER, kind: "length", binding: "type" },
      { name: HEIGHT_PARAMETER, kind: "length", binding: "type" },
    ],
    values: { [WIDTH_PARAMETER]: 1800, [HEIGHT_PARAMETER]: 1800, material: "glass" },
  });
  assignSpecToType(model, windowType, "spec:08-51-13");

  const floorType = model.mint();
  model.addType({
    id: floorType,
    category: "floor",
    name: "SLAB-260 Concrete",
    parameters: [{ name: "thickness", kind: "length", binding: "type" }],
    values: { thickness: 260, material: "concrete" },
  });
  assignSpecToType(model, floorType, "spec:03-30-00");

  const roofType = model.mint();
  model.addType({
    id: roofType,
    category: "roof",
    name: "ROOF-260 Deck",
    parameters: [{ name: THICKNESS_PARAMETER, kind: "length", binding: "type" }],
    values: { [THICKNESS_PARAMETER]: 260, material: "concrete" },
  });
  assignSpecToType(model, roofType, "spec:07-54-00");

  const colType = model.mint();
  model.addType({
    id: colType,
    category: "column",
    name: "UC240 Steel",
    parameters: [
      { name: "sectionWidth", kind: "length", binding: "type" },
      { name: "sectionDepth", kind: "length", binding: "type" },
    ],
    values: { sectionWidth: 240, sectionDepth: 240, material: "steel" },
  });
  assignSpecToType(model, colType, "spec:05-12-00");

  const beamType = model.mint();
  model.addType({
    id: beamType,
    category: "beam",
    name: "UB360 Steel",
    parameters: [
      { name: "sectionWidth", kind: "length", binding: "type" },
      { name: "sectionDepth", kind: "length", binding: "type" },
    ],
    values: { sectionWidth: 180, sectionDepth: 360, material: "steel" },
  });
  assignSpecToType(model, beamType, "spec:05-12-00");

  const stairType = model.mint();
  model.addType({
    id: stairType,
    category: "stair",
    name: "STAIR-1400 Oak",
    parameters: [],
    values: { material: "wood" },
  });
  assignSpecToType(model, stairType, "spec:06-40-00");

  const rampType = model.mint();
  model.addType({
    id: rampType,
    category: "ramp",
    name: "RAMP-2000 Concrete",
    parameters: [],
    values: { material: "concrete" },
  });
  assignSpecToType(model, rampType, "spec:03-30-00");

  const railType = model.mint();
  model.addType({
    id: railType,
    category: "railing",
    name: "RAIL-1000 Steel",
    parameters: [],
    values: { material: "steel" },
  });
  assignSpecToType(model, railType, "spec:05-12-00");

  const roomType = model.mint();
  model.addType({
    id: roomType,
    category: "room",
    name: "Room",
    parameters: [],
    values: {},
  });

  const addOpening = (
    category: "door" | "window",
    typeId: string,
    wallId: string,
    levelId: string,
    distance: number,
    mark: string,
    sillHeight = 0,
  ) => {
    const id = model.mint();
    const r = model.addElement({
      id,
      category,
      typeId,
      host: { kind: "element", id: wallId },
      level: levelId,
      parameters: {
        [DISTANCE_PARAMETER]: distance,
        [MARK_PARAMETER]: mark,
        ...(category === "window" ? { [SILL_PARAMETER]: sillHeight } : {}),
      },
    });
    if (r) throw new Error(r);
    return id;
  };

  // 3. Ground Level (L0): Site Plinth, Central Elevator Core, SE CMU Courtyard Pavilion & Bent Ramp
  const l0FloorRef = model.addElement({
    id: model.mint(),
    category: "floor",
    typeId: floorType,
    host: { kind: "level", id: l0.id },
    level: l0.id,
    location: {
      kind: "boundary",
      points: [
        { x: 0, y: 19600 },
        { x: 48200, y: 19600 },
        { x: 48200, y: 1200 },
        { x: 64600, y: 1200 },
        { x: 64600, y: 44800 },
        { x: 0, y: 44800 },
      ],
    },
    parameters: { [STRUCTURAL_PARAMETER]: true },
  });
  if (l0FloorRef) throw new Error(l0FloorRef);

  // Central L0 Concrete Elevator / Core Box (X: 50500..56500, Y: 28000..32000)
  const l0ElevS = addWall(model, l0.id, coreWallType, { x: 50500, y: 28000 }, { x: 56500, y: 28000 });
  addWall(model, l0.id, coreWallType, { x: 56500, y: 28000 }, { x: 56500, y: 32000 });
  addWall(model, l0.id, coreWallType, { x: 56500, y: 32000 }, { x: 50500, y: 32000 });
  addWall(model, l0.id, coreWallType, { x: 50500, y: 32000 }, { x: 50500, y: 28000 });
  addOpening("door", doorType, l0ElevS, l0.id, 1600, "D1");

  // SE CMU Foreground Pavilion & Sculptural Courtyard Enclosure (X: 49000..63500, Y: 2000..18000)
  addWall(model, l0.id, coreWallType, { x: 49000, y: 2000 }, { x: 49000, y: 18000 });
  addWall(model, l0.id, coreWallType, { x: 49000, y: 18000 }, { x: 58500, y: 18000 });
  addWall(model, l0.id, coreWallType, { x: 49000, y: 10000 }, { x: 55000, y: 10000 });
  const l0AlcoveE = addWall(model, l0.id, coreWallType, { x: 55000, y: 10000 }, { x: 55000, y: 18000 });
  addOpening("door", doorType, l0AlcoveE, l0.id, 1400, "D2");
  addWall(model, l0.id, extWallType, { x: 49000, y: 2000 }, { x: 63500, y: 2000 });
  addWall(model, l0.id, extWallType, { x: 63500, y: 2000 }, { x: 63500, y: 16200 });

  // Bent Waterfront Concrete Entry Ramp (West diagonal spur + main Eastward run along South colonnade)
  const rampSpurRef = model.addElement({
    id: model.mint(),
    category: "ramp",
    typeId: rampType,
    host: { kind: "level", id: l0.id },
    level: l0.id,
    location: { kind: "line", start: { x: 4000, y: 17000 }, end: { x: 14500, y: 21000 } },
    parameters: { [RISE_PARAMETER]: 450, [STAIR_WIDTH_PARAMETER]: 2000 },
  });
  if (rampSpurRef) throw new Error(rampSpurRef);

  const rampMainRef = model.addElement({
    id: model.mint(),
    category: "ramp",
    typeId: rampType,
    host: { kind: "level", id: l0.id },
    level: l0.id,
    location: { kind: "line", start: { x: 15500, y: 21000 }, end: { x: 30500, y: 21000 } },
    parameters: { [RISE_PARAMETER]: 450, [STAIR_WIDTH_PARAMETER]: 2000 },
  });
  if (rampMainRef) throw new Error(rampMainRef);

  // 20-riser Oak Circulation Stair (L0 -> L1 @ North Atrium edge: 20 x 180 mm rise, 270 mm tread)
  const stairRefusal = model.addElement({
    id: model.mint(),
    category: "stair",
    typeId: stairType,
    host: { kind: "level", id: l0.id },
    level: l0.id,
    location: { kind: "line", start: { x: 50000, y: 42600 }, end: { x: 55130, y: 42600 } },
    parameters: {
      [RISER_COUNT_PARAMETER]: 20,
      [TREAD_DEPTH_PARAMETER]: 270,
      [STAIR_WIDTH_PARAMETER]: 1400,
    },
  });
  if (stairRefusal) throw new Error(stairRefusal);

  // 4. Elevated Main Library Floor (L1 @ 3600 mm): Slab, 10 South + 10 North Concrete Fins, Curtain Walls, Cores
  const l1FloorRef = model.addElement({
    id: model.mint(),
    category: "floor",
    typeId: floorType,
    host: { kind: "level", id: l1.id },
    level: l1.id,
    location: {
      kind: "boundary",
      points: [
        { x: 600, y: 23200 },
        { x: 64600, y: 23200 },
        { x: 64600, y: 44600 },
        { x: 600, y: 44600 },
      ],
    },
    parameters: { [STRUCTURAL_PARAMETER]: true },
  });
  if (l1FloorRef) throw new Error(l1FloorRef);

  // 10 Signature South Vertical Precast Concrete Facade Fins (Y = 23200, bays A-J)
  let firstFinId = "";
  for (let i = 0; i < 10; i++) {
    const x0 = 1600 + i * 5000;
    const x1 = x0 + 2400;
    const fId = addWall(model, l1.id, finWallType, { x: x0, y: 23200 }, { x: x1, y: 23200 });
    if (!firstFinId) firstFinId = fId;
  }
  // 10 North Facade Precast Concrete Screen Fins (Y = 44800, bays C-L matching DXF North screen)
  for (let i = 0; i < 10; i++) {
    const x0 = 11600 + i * 5000;
    const x1 = x0 + 2200;
    addWall(model, l1.id, finWallType, { x: x0, y: 44800 }, { x: x1, y: 44800 });
  }

  // L1 Double-Height Curtain Walls & Concrete Envelope
  const cwSouthL1 = model.mint();
  const cwSRef = model.addElement({
    id: cwSouthL1,
    category: "curtainWall",
    typeId: cwType,
    host: { kind: "level", id: l1.id },
    level: l1.id,
    location: { kind: "line", start: { x: 4000, y: 24000 }, end: { x: 49000, y: 24000 } },
    parameters: {},
  });
  if (cwSRef) throw new Error(cwSRef);

  const cwNorthL1 = model.mint();
  const cwNRef = model.addElement({
    id: cwNorthL1,
    category: "curtainWall",
    typeId: cwType,
    host: { kind: "level", id: l1.id },
    level: l1.id,
    location: { kind: "line", start: { x: 4000, y: 44000 }, end: { x: 58500, y: 44000 } },
    parameters: {},
  });
  if (cwNRef) throw new Error(cwNRef);

  const l1WestWall = addWall(model, l1.id, extWallType, { x: 4000, y: 24000 }, { x: 4000, y: 44000 });
  const l1CoreSouth = addWall(model, l1.id, coreWallType, { x: 49000, y: 24000 }, { x: 64000, y: 24000 });
  const l1CoreNorth = addWall(model, l1.id, coreWallType, { x: 58500, y: 44000 }, { x: 64000, y: 44000 });
  const l1EastWall = addWall(model, l1.id, coreWallType, { x: 64000, y: 44000 }, { x: 64000, y: 24000 });

  // L1 Interior Partitions & Corner-Tucked Doors (zero doors in the middle of rooms!)
  const l1DivAtrium = addWall(model, l1.id, intWallType, { x: 49000, y: 24000 }, { x: 49000, y: 44000 });
  const l1DivEast = addWall(model, l1.id, intWallType, { x: 58500, y: 24000 }, { x: 58500, y: 44000 });
  const l1CoreMid = addWall(model, l1.id, intWallType, { x: 58500, y: 35000 }, { x: 64000, y: 35000 });

  // L1 Concrete Elevator Core Continuing to Roof
  addWall(model, l1.id, coreWallType, { x: 50500, y: 28000 }, { x: 56500, y: 28000 });
  addWall(model, l1.id, coreWallType, { x: 56500, y: 28000 }, { x: 56500, y: 32000 });
  addWall(model, l1.id, coreWallType, { x: 56500, y: 32000 }, { x: 50500, y: 32000 });
  addWall(model, l1.id, coreWallType, { x: 50500, y: 32000 }, { x: 50500, y: 28000 });

  const railRef = model.addElement({
    id: model.mint(),
    category: "railing",
    typeId: railType,
    host: { kind: "level", id: l1.id },
    level: l1.id,
    location: {
      kind: "polyline",
      points: [
        { x: 50000, y: 41600 },
        { x: 55200, y: 41600 },
        { x: 55200, y: 43600 },
      ],
    },
    parameters: {},
  });
  if (railRef) throw new Error(railRef);

  const mainDoor = addOpening("door", doorType, l1DivAtrium, l1.id, 2200, "D3");
  addOpening("door", doorType, l1DivAtrium, l1.id, 16500, "D4");
  addOpening("door", doorType, l1DivEast, l1.id, 2000, "D5");
  addOpening("door", doorType, l1DivEast, l1.id, 16500, "D6");
  addOpening("door", doorType, l1CoreMid, l1.id, 1500, "D7");

  addOpening("window", windowType, l1WestWall, l1.id, 6000, "W1", 1000);
  addOpening("window", windowType, l1WestWall, l1.id, 14000, "W2", 1000);
  addOpening("window", windowType, l1CoreSouth, l1.id, 4000, "W3", 1000);
  addOpening("window", windowType, l1CoreSouth, l1.id, 11000, "W4", 1000);
  addOpening("window", windowType, l1CoreNorth, l1.id, 2750, "W5", 1000);
  addOpening("window", windowType, l1EastWall, l1.id, 4500, "W6", 1000);
  addOpening("window", windowType, l1EastWall, l1.id, 14500, "W7", 1000);

  // 5. Single Unified Flat Architectural Concrete Roof Deck (L2 Roof @ 10200)
  const mainRoofRef = model.addElement({
    id: model.mint(),
    category: "roof",
    typeId: roofType,
    host: { kind: "level", id: l2Id },
    level: l2Id,
    location: { kind: "line", start: { x: 600, y: 34000 }, end: { x: 64600, y: 34000 } },
    parameters: {
      [PROFILE_PARAMETER]: "mono",
      [SPAN_PARAMETER]: 21600,
      [ROOF_RISE_PARAMETER]: 0,
    },
  });
  if (mainRoofRef) throw new Error(mainRoofRef);

  // 6. 26 Structural Steel Portal Columns & 13 Exposed Overhead N-S Roof Girders (A..M @ 5 m)
  const colAt = (gridA: string, gridB: string, topLevelId: string): string => {
    const id = model.mint();
    const r = model.addElement({
      id,
      category: "column",
      typeId: colType,
      host: { kind: "grid", id: gridA },
      level: l0.id,
      parameters: {
        [GRID_A_PARAMETER]: gridA,
        [GRID_B_PARAMETER]: gridB,
        [TOP_LEVEL_PARAMETER]: topLevelId,
        [STRUCTURAL_PARAMETER]: true,
      },
    });
    if (r) throw new Error(r);
    return id;
  };

  const cGrid3 = letterIds.map((gx) => colAt(gx, g3, l2Id));
  const cGrid5 = letterIds.map((gx) => colAt(gx, g5, l2Id));

  const beamBetween = (levelId: string, colA: string, colB: string, offset = 0) => {
    const r = model.addElement({
      id: model.mint(),
      category: "beam",
      typeId: beamType,
      host: { kind: "level", id: levelId },
      level: levelId,
      parameters: {
        [END_A_PARAMETER]: writeEnd({ kind: "column", columnId: colA }),
        [END_B_PARAMETER]: writeEnd({ kind: "column", columnId: colB }),
        [OFFSET_PARAMETER]: offset,
        [STRUCTURAL_PARAMETER]: true,
      },
    });
    if (r) throw new Error(r);
  };

  // L1 Edge Spandrel Beams Supporting Elevated Concrete Deck
  for (let i = 0; i < letterIds.length - 1; i++) {
    beamBetween(l1.id, cGrid3[i]!, cGrid3[i + 1]!, -260);
    beamBetween(l1.id, cGrid5[i]!, cGrid5[i + 1]!, -260);
  }
  // L2 Exposed Overhead N-S Steel Girders (offset +360 above L2 Roof Deck) + E-W Edge Spandrels
  for (let i = 0; i < letterIds.length; i++) {
    beamBetween(l2Id, cGrid3[i]!, cGrid5[i]!, 360);
  }
  for (let i = 0; i < letterIds.length - 1; i++) {
    beamBetween(l2Id, cGrid3[i]!, cGrid3[i + 1]!, -260);
    beamBetween(l2Id, cGrid5[i]!, cGrid5[i + 1]!, -260);
  }

  // 7. Four Enclosed Architectural Rooms on Main Reading Floor (L1)
  const addRoom = (pt: Point, name: string, number: string, levelId = l1.id) => {
    const r = model.addElement({
      id: model.mint(),
      category: "room",
      typeId: roomType,
      host: { kind: "level", id: levelId },
      level: levelId,
      location: { kind: "line", start: pt, end: pt },
      parameters: { name, number },
    });
    if (r) throw new Error(r);
  };
  addRoom({ x: 26500, y: 34000 }, "Reading Hall", "201");
  addRoom({ x: 53500, y: 37500 }, "Entry Atrium", "202");
  addRoom({ x: 61250, y: 29500 }, "Periodicals & Media", "203");
  addRoom({ x: 61250, y: 39500 }, "Archive & Staff", "204");

  // 8. Views (L1 Plan, L0 Plan, L1 RCP, 3D Isometric) & Sheet A101
  model.project.cutPocheDefault = "solid";

  const mainPlanView = makeView(model.mint(), `${l1.name} Plan`, "plan", l1.id);
  mainPlanView.scale = 100;
  mainPlanView.viewRange = { ...DEFAULT_PLAN_VIEW_RANGE };
  mainPlanView.pocheStyle = "solid";
  model.addView(mainPlanView);

  const groundPlanView = makeView(model.mint(), `${l0.name} Plan`, "plan", l0.id);
  groundPlanView.scale = 100;
  groundPlanView.viewRange = { ...DEFAULT_PLAN_VIEW_RANGE };
  groundPlanView.pocheStyle = "solid";
  model.addView(groundPlanView);

  const l1RcpView = makeView(model.mint(), `${l1.name} RCP`, "reflectedCeilingPlan", l1.id);
  l1RcpView.scale = 100;
  l1RcpView.viewRange = { ...DEFAULT_RCP_VIEW_RANGE };
  l1RcpView.pocheStyle = "solid";
  model.addView(l1RcpView);

  const view3d = makeView(model.mint(), "3D Isometric", "threeD");
  model.addView(view3d);
  model.setActiveView(view3d.id);

  const addKeynote = (elementId: string, offsetMm: Point) => {
    model.addAnnotation({
      kind: "tag",
      id: model.mint(),
      viewId: mainPlanView.id,
      elementId,
      parameter: "keynote",
      offsetMm,
    });
  };
  addKeynote(firstFinId, { x: -34, y: -38 });
  addKeynote(mainDoor, { x: -18, y: -30 });
  addKeynote(cwSouthL1, { x: 20, y: -38 });
  addKeynote(l1EastWall, { x: 36, y: 28 });

  // Showcase native MEP-in-BIM runs on Main Reading Floor (L1)
  createBimMepRun(model, {
    start: { x: 8000, y: 31000 },
    end: { x: 56000, y: 31000 },
    levelId: l1.id,
    system: "supply_air",
    shape: "rect",
    widthMm: 450,
    heightMm: 280,
    elevationMm: 2900,
  });
  createBimMepRun(model, {
    start: { x: 50000, y: 26000 },
    end: { x: 50000, y: 42000 },
    levelId: l1.id,
    system: "cold_water",
    shape: "round",
    diameterMm: 100,
    elevationMm: 2600,
  });

  // Sample 2D detail overlays on Ground Plan view
  model.addAnnotation({
    kind: "detail",
    id: model.mint(),
    viewId: groundPlanView.id,
    detailKind: "insulation",
    points: [
      { x: 49500, y: 17500 },
      { x: 56500, y: 17500 },
    ],
    widthMm: 140,
  });
  model.addAnnotation({
    kind: "detail",
    id: model.mint(),
    viewId: groundPlanView.id,
    detailKind: "breakLine",
    points: [
      { x: 46000, y: 10000 },
      { x: 48200, y: 10000 },
    ],
  });

  const tb: Titleblock = {
    id: model.mint(),
    name: "ARCH A1",
    size: "A1",
    fields: ["sheetNumber", "sheetName", "projectName", "projectNumber", "scale"],
  };
  model.addTitleblock(tb);
  const sheet = makeSheet(model.mint(), "A101", "Main Plan");
  sheet.titleblockId = tb.id;
  sheet.viewports = [
    { id: model.mint(), viewId: mainPlanView.id, at: { x: 420, y: 320 }, showTitle: true },
  ];
  model.addSheet(sheet);
}
