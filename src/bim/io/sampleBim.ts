import type { ElementModel } from "../element/model";
import { assignSpecToType } from "../element/specLink";
import { createStarterSpecDocument } from "./csiStarter";
import { makeView } from "../views/view";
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
 * Populate a fresh `ElementModel` with the flagship **Canal Branch Library** BIM model:
 * - L-shaped Canal Library geometry (Main Reading Bar X: 0..30 m, Y: 16..24 m + SE Canal Gallery X: 20..30 m, Y: 4..16 m)
 * - ZERO brick anywhere: architectural precast concrete fins, board-formed concrete walls, CMU service core & glass curtain walls
 * - Signature floating-rhythm precast concrete facade fins parallel to the South Canal facade (Y = 15100)
 * - Flat architectural extrusion roofs (`mono`, rise 0) crowned by exposed N-S structural steel roof girders (`offset +320`)
 * - Concrete site plinth with 45-degree diagonal canal edge + code-compliant concrete south entry ramp (`1:22.2`)
 * - Code-compliant 20-riser oak stair (L0 -> L1), mezzanine overlook railing, 4 enclosed rooms, CSI specs, keynotes & Sheet A101.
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
  model.addLevel({ id: l2Id, name: "L2 Roof", elevation: 7200, story: false, generatesPlan: false });

  // 1. Structural Grids: A..G (0..30000 @ 5000) x 1..4 (4000, 10000, 16000, 24000)
  const gA = model.mint();
  const gB = model.mint();
  const gC = model.mint();
  const gD = model.mint();
  const gE = model.mint();
  const gF = model.mint();
  const gG = model.mint();
  const g1 = model.mint();
  const g2 = model.mint();
  const g3 = model.mint();
  const g4 = model.mint();

  const grids = [
    { id: gA, name: "A", sequence: "letter" as const, start: { x: 0, y: 14200 }, end: { x: 0, y: 25600 } },
    { id: gB, name: "B", sequence: "letter" as const, start: { x: 5000, y: 14200 }, end: { x: 5000, y: 25600 } },
    { id: gC, name: "C", sequence: "letter" as const, start: { x: 10000, y: 14200 }, end: { x: 10000, y: 25600 } },
    { id: gD, name: "D", sequence: "letter" as const, start: { x: 15000, y: 14200 }, end: { x: 15000, y: 25600 } },
    { id: gE, name: "E", sequence: "letter" as const, start: { x: 20000, y: 2400 }, end: { x: 20000, y: 25600 } },
    { id: gF, name: "F", sequence: "letter" as const, start: { x: 25000, y: 2400 }, end: { x: 25000, y: 25600 } },
    { id: gG, name: "G", sequence: "letter" as const, start: { x: 30000, y: 2400 }, end: { x: 30000, y: 25600 } },
    { id: g1, name: "1", sequence: "number" as const, start: { x: 18400, y: 4000 }, end: { x: 31600, y: 4000 } },
    { id: g2, name: "2", sequence: "number" as const, start: { x: 18400, y: 10000 }, end: { x: 31600, y: 10000 } },
    { id: g3, name: "3", sequence: "number" as const, start: { x: -1600, y: 16000 }, end: { x: 31600, y: 16000 } },
    { id: g4, name: "4", sequence: "number" as const, start: { x: -1600, y: 24000 }, end: { x: 31600, y: 24000 } },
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

  // 2. Architectural Types & CSI Specs (100% Concrete / Steel / Glass — zero brick)
  const finWallType = model.mint();
  model.addType({
    id: finWallType,
    category: "wall",
    name: "FIN-320 Concrete",
    parameters: [{ name: "thickness", kind: "length", binding: "type" }],
    values: { thickness: 320, material: "concrete" },
  });
  assignSpecToType(model, finWallType, "spec:03-30-00");

  const extWallType = model.mint();
  model.addType({
    id: extWallType,
    category: "wall",
    name: "EXT-260 Concrete",
    parameters: [{ name: "thickness", kind: "length", binding: "type" }],
    values: { thickness: 260, material: "concrete" },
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
    name: "INT-130 Gypsum",
    parameters: [{ name: "thickness", kind: "length", binding: "type" }],
    values: { thickness: 130, material: "gypsum" },
  });
  assignSpecToType(model, intWallType, "spec:09-29-00");

  const cwType = model.mint();
  model.addType({
    id: cwType,
    category: "curtainWall",
    name: "CW-1600 Glass",
    parameters: [],
    values: { material: "glass", gridU: 1600, gridV: 2, mullionU: 60, mullionV: 60 },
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
    values: { [WIDTH_PARAMETER]: 1800, [HEIGHT_PARAMETER]: 1500, material: "glass" },
  });
  assignSpecToType(model, windowType, "spec:08-51-13");

  const floorType = model.mint();
  model.addType({
    id: floorType,
    category: "floor",
    name: "SLAB-240 Concrete",
    parameters: [{ name: "thickness", kind: "length", binding: "type" }],
    values: { thickness: 240, material: "concrete" },
  });
  assignSpecToType(model, floorType, "spec:03-30-00");

  const roofType = model.mint();
  model.addType({
    id: roofType,
    category: "roof",
    name: "ROOF-240 Deck",
    parameters: [{ name: THICKNESS_PARAMETER, kind: "length", binding: "type" }],
    values: { [THICKNESS_PARAMETER]: 240, material: "concrete" },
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
    name: "UB320 Steel",
    parameters: [
      { name: "sectionWidth", kind: "length", binding: "type" },
      { name: "sectionDepth", kind: "length", binding: "type" },
    ],
    values: { sectionWidth: 180, sectionDepth: 320, material: "steel" },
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
    name: "RAMP-1800 Concrete",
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

  // 3. Signature Parallel Precast Concrete Facade Baffles along South Reading Facade (Y = 15100)
  const baffleSpans: [number, number][] = [
    [1400, 3600],
    [6400, 8600],
    [11400, 13600],
    [16400, 18600],
  ];
  let firstFinId = "";
  for (const [x0, x1] of baffleSpans) {
    // Upper baffles define the signature upper concrete screen wall rhythm; lower piers anchor the colonnade
    const f0 = addWall(model, l0.id, finWallType, { x: x0, y: 15100 }, { x: x1, y: 15100 });
    addWall(model, l1.id, finWallType, { x: x0, y: 15100 }, { x: x1, y: 15100 });
    if (!firstFinId) firstFinId = f0;
  }

  // 4. Main Reading Bar & L-Shaped South Gallery Envelope (L0)
  const cwMainSouthL0 = model.mint();
  const cwMainRef = model.addElement({
    id: cwMainSouthL0,
    category: "curtainWall",
    typeId: cwType,
    host: { kind: "level", id: l0.id },
    level: l0.id,
    location: { kind: "line", start: { x: 0, y: 16000 }, end: { x: 20000, y: 16000 } },
    parameters: {},
  });
  if (cwMainRef) throw new Error(cwMainRef);

  const cwGalleryWest = model.mint();
  const cwGalRef = model.addElement({
    id: cwGalleryWest,
    category: "curtainWall",
    typeId: cwType,
    host: { kind: "level", id: l0.id },
    level: l0.id,
    location: { kind: "line", start: { x: 20000, y: 4000 }, end: { x: 20000, y: 16000 } },
    parameters: {},
  });
  if (cwGalRef) throw new Error(cwGalRef);

  const l0WestWall = addWall(model, l0.id, extWallType, { x: 0, y: 16000 }, { x: 0, y: 24000 });
  const l0NorthWall = addWall(model, l0.id, extWallType, { x: 0, y: 24000 }, { x: 30000, y: 24000 });
  const l0EastWall = addWall(model, l0.id, coreWallType, { x: 30000, y: 24000 }, { x: 30000, y: 4000 });
  addWall(model, l0.id, extWallType, { x: 30000, y: 4000 }, { x: 20000, y: 4000 });

  // L0 Interior Partitions separating Reading Hall, Archive Core, Periodicals & Canal Gallery cleanly
  const l0CoreWest = addWall(model, l0.id, intWallType, { x: 20000, y: 16000 }, { x: 20000, y: 24000 });
  const l0CoreSouth = addWall(model, l0.id, intWallType, { x: 20000, y: 16000 }, { x: 30000, y: 16000 });
  const l0CoreMid = addWall(model, l0.id, intWallType, { x: 20000, y: 20000 }, { x: 30000, y: 20000 });

  // 5. Hosted Oak Doors & Glass Windows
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

  const mainDoor = addOpening("door", doorType, l0CoreWest, l0.id, 2000, "D1");
  addOpening("door", doorType, l0CoreWest, l0.id, 6000, "D2");
  addOpening("door", doorType, l0CoreSouth, l0.id, 5000, "D3");
  addOpening("door", doorType, l0CoreMid, l0.id, 5000, "D4");

  addOpening("window", windowType, l0WestWall, l0.id, 4000, "W1", 900);
  addOpening("window", windowType, l0NorthWall, l0.id, 5000, "W2", 900);
  addOpening("window", windowType, l0NorthWall, l0.id, 15000, "W3", 900);
  addOpening("window", windowType, l0NorthWall, l0.id, 25000, "W4", 900);
  addOpening("window", windowType, l0EastWall, l0.id, 5000, "W5", 900);
  addOpening("window", windowType, l0EastWall, l0.id, 15000, "W6", 900);

  // 6. L0 Concrete Plinth with 45-degree Diagonal Canal Waterfront Edge
  const l0FloorRef = model.addElement({
    id: model.mint(),
    category: "floor",
    typeId: floorType,
    host: { kind: "level", id: l0.id },
    level: l0.id,
    location: {
      kind: "boundary",
      points: [
        { x: -600, y: 12600 },
        { x: 14200, y: 12600 },
        { x: 19400, y: 3400 },
        { x: 30600, y: 3400 },
        { x: 30600, y: 24600 },
        { x: -600, y: 24600 },
      ],
    },
    parameters: { [STRUCTURAL_PARAMETER]: true },
  });
  if (l0FloorRef) throw new Error(l0FloorRef);

  // 7. Native BIM South Forecourt Access Ramp (1:22.2 gradient <= 1:20 AD M)
  const rampRef = model.addElement({
    id: model.mint(),
    category: "ramp",
    typeId: rampType,
    host: { kind: "level", id: l0.id },
    level: l0.id,
    location: { kind: "line", start: { x: 2000, y: 13600 }, end: { x: 12000, y: 13600 } },
    parameters: { [RISE_PARAMETER]: 450, [STAIR_WIDTH_PARAMETER]: 1800 },
  });
  if (rampRef) throw new Error(rampRef);

  // 8. L1 Mezzanine Concrete Slab, L1 Envelope & Overlook Railing (Main Reading Bar)
  const l1FloorRef = model.addElement({
    id: model.mint(),
    category: "floor",
    typeId: floorType,
    host: { kind: "level", id: l1.id },
    level: l1.id,
    location: {
      kind: "boundary",
      points: [
        { x: 20000, y: 16000 },
        { x: 30000, y: 16000 },
        { x: 30000, y: 24000 },
        { x: 20000, y: 24000 },
      ],
    },
    parameters: { [STRUCTURAL_PARAMETER]: true },
  });
  if (l1FloorRef) throw new Error(l1FloorRef);

  const l1CwRef = model.addElement({
    id: model.mint(),
    category: "curtainWall",
    typeId: cwType,
    host: { kind: "level", id: l1.id },
    level: l1.id,
    location: { kind: "line", start: { x: 0, y: 16000 }, end: { x: 30000, y: 16000 } },
    parameters: {},
  });
  if (l1CwRef) throw new Error(l1CwRef);

  const l1West = addWall(model, l1.id, extWallType, { x: 0, y: 16000 }, { x: 0, y: 24000 });
  const l1North = addWall(model, l1.id, extWallType, { x: 0, y: 24000 }, { x: 30000, y: 24000 });
  addWall(model, l1.id, coreWallType, { x: 30000, y: 24000 }, { x: 30000, y: 16000 });
  addOpening("window", windowType, l1West, l1.id, 4000, "W7", 850);
  addOpening("window", windowType, l1North, l1.id, 10000, "W8", 850);

  const railRef = model.addElement({
    id: model.mint(),
    category: "railing",
    typeId: railType,
    host: { kind: "level", id: l1.id },
    level: l1.id,
    location: { kind: "polyline", points: [{ x: 20000, y: 16400 }, { x: 20000, y: 23600 }] },
    parameters: {},
  });
  if (railRef) throw new Error(railRef);

  // 9. Two Architectural Flat Extrusion Roofs (Main Bar @ L2 7200 + SE Gallery Wing @ L1 3600)
  const mainRoofRef = model.addElement({
    id: model.mint(),
    category: "roof",
    typeId: roofType,
    host: { kind: "level", id: l2Id },
    level: l2Id,
    location: { kind: "line", start: { x: -400, y: 20000 }, end: { x: 30400, y: 20000 } },
    parameters: {
      [PROFILE_PARAMETER]: "mono",
      [SPAN_PARAMETER]: 8800,
      [ROOF_RISE_PARAMETER]: 0,
    },
  });
  if (mainRoofRef) throw new Error(mainRoofRef);

  const galRoofRef = model.addElement({
    id: model.mint(),
    category: "roof",
    typeId: roofType,
    host: { kind: "level", id: l1.id },
    level: l1.id,
    location: { kind: "line", start: { x: 25000, y: 3600 }, end: { x: 25000, y: 16000 } },
    parameters: {
      [PROFILE_PARAMETER]: "mono",
      [SPAN_PARAMETER]: 10800,
      [ROOF_RISE_PARAMETER]: 0,
    },
  });
  if (galRoofRef) throw new Error(galRoofRef);

  // 10. Structural Steel Columns & Exposed Overhead N-S Roof Girders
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

  const mainColsX = [gA, gB, gC, gD, gE, gF, gG];
  const cGrid3 = mainColsX.map((gx) => colAt(gx, g3, l2Id));
  const cGrid4 = mainColsX.map((gx) => colAt(gx, g4, l2Id));

  const galColsX = [gE, gF, gG];
  const cGal1 = galColsX.map((gx) => colAt(gx, g1, l1.id));
  const cGal2 = galColsX.map((gx) => colAt(gx, g2, l1.id));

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

  // L1 Mezzanine beams tucked cleanly beneath the 240 mm concrete mezzanine slab
  for (let i = 4; i < 6; i++) {
    beamBetween(l1.id, cGrid3[i]!, cGrid3[i + 1]!, -240);
    beamBetween(l1.id, cGrid4[i]!, cGrid4[i + 1]!, -240);
    beamBetween(l1.id, cGrid3[i]!, cGrid4[i]!, -240);
  }
  beamBetween(l1.id, cGrid3[6]!, cGrid4[6]!, -240);

  // L1 South Gallery Pavilion steel girders & perimeter beams
  for (let i = 0; i < 2; i++) {
    beamBetween(l1.id, cGal1[i]!, cGal1[i + 1]!, 320);
    beamBetween(l1.id, cGal2[i]!, cGal2[i + 1]!, 320);
  }
  for (let i = 0; i < 3; i++) {
    beamBetween(l1.id, cGal1[i]!, cGal2[i]!, -240);
    beamBetween(l1.id, cGal2[i]!, cGrid3[4 + i]!, -240);
  }

  // L2 Exposed Overhead N-S Steel Girders riding prominently across the flat concrete roof deck (offset +320 -> soffit @ 7200)
  for (let i = 0; i < 7; i++) {
    beamBetween(l2Id, cGrid3[i]!, cGrid4[i]!, 320);
  }
  for (let i = 0; i < 6; i++) {
    beamBetween(l2Id, cGrid3[i]!, cGrid3[i + 1]!, -240);
    beamBetween(l2Id, cGrid4[i]!, cGrid4[i + 1]!, -240);
  }

  // 11. Reading Hall Oak Stair L0 -> L1 (20 risers @ 180 mm rise, 270 mm tread => AD K compliant)
  const stairRefusal = model.addElement({
    id: model.mint(),
    category: "stair",
    typeId: stairType,
    host: { kind: "level", id: l0.id },
    level: l0.id,
    location: { kind: "line", start: { x: 14200, y: 18400 }, end: { x: 19330, y: 18400 } },
    parameters: {
      [RISER_COUNT_PARAMETER]: 20,
      [TREAD_DEPTH_PARAMETER]: 270,
      [STAIR_WIDTH_PARAMETER]: 1400,
    },
  });
  if (stairRefusal) throw new Error(stairRefusal);

  // 12. Four Enclosed Architectural Rooms
  const addRoom = (pt: Point, name: string, number: string, levelId = l0.id) => {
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
  addRoom({ x: 9000, y: 20000 }, "Reading Hall", "101");
  addRoom({ x: 25000, y: 18000 }, "Periodicals", "102");
  addRoom({ x: 25000, y: 22000 }, "Archive Core", "103");
  addRoom({ x: 25000, y: 10000 }, "Canal Gallery", "104");

  // 13. Views (L0 Plan, L1 Plan, 3D Isometric) & Sheet A101
  const planView = makeView(model.mint(), `${l0.name} Plan`, "plan", l0.id);
  planView.scale = 50;
  model.addView(planView);

  const l1View = makeView(model.mint(), `${l1.name} Plan`, "plan", l1.id);
  l1View.scale = 50;
  model.addView(l1View);

  const view3d = makeView(model.mint(), "3D Isometric", "threeD");
  model.addView(view3d);
  model.setActiveView(view3d.id);

  const addKeynote = (elementId: string, offsetMm: Point) => {
    model.addAnnotation({
      kind: "tag",
      id: model.mint(),
      viewId: planView.id,
      elementId,
      parameter: "keynote",
      offsetMm,
    });
  };
  addKeynote(firstFinId, { x: -38, y: -40 });
  addKeynote(mainDoor, { x: -16, y: -32 });
  addKeynote(cwMainSouthL0, { x: 18, y: -38 });
  addKeynote(l0NorthWall, { x: 24, y: 40 });

  const tb: Titleblock = {
    id: model.mint(),
    name: "ARCH A1",
    size: "A1",
    fields: ["sheetNumber", "sheetName", "projectName", "projectNumber", "scale"],
  };
  model.addTitleblock(tb);
  const sheet = makeSheet(model.mint(), "A101", "Ground Plan");
  sheet.titleblockId = tb.id;
  sheet.viewports = [
    { id: model.mint(), viewId: planView.id, at: { x: 420, y: 320 }, showTitle: true },
  ];
  model.addSheet(sheet);
}
