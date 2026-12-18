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
import { RISER_COUNT_PARAMETER, TREAD_DEPTH_PARAMETER, WIDTH_PARAMETER as STAIR_WIDTH_PARAMETER } from "../element/stair";
import { OVERHANG_PARAMETER, SLOPE_PARAMETER, THICKNESS_PARAMETER } from "../element/roof";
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
 * Populate a fresh `ElementModel` with a 2-story stepped L-wing Civic Pavilion:
 * - 3 levels (L0 0, L1 3600, L2 7200) and Grids A-D (4.8m bays) x 1-3 (4.8m-5.4m)
 * - Brick exterior walls, gypsum partitions, glazed curtain walls, wood doors & aluminum windows
 * - L0 ground slab + L1 mezzanine slab with protective railing + pitched overhanging roofs
 * - Two-story structural steel columns & framing beams + level-to-level timber stair
 * - Cleanly positioned rooms, linked CSI specs, 4 offset keynotes, L0/L1 plans, 3D view & Sheet A101.
 */
export function populateSampleBimModel(model: ElementModel): void {
  Object.assign(model.project, {
    name: "Civic Pavilion",
    number: "SMPL-01",
    clientName: "Amalgative Sample",
    issueDate: "2026-12-17",
    drawnBy: "Draft",
  });

  model.setSpec(createStarterSpecDocument("Civic Pavilion", "SMPL-01"));

  const baseLevels = model.levels();
  const l0 = baseLevels[0];
  let l1 = baseLevels[1];
  if (!l0) throw new Error("Sample BIM model requires at least one level");
  if (!l1) {
    l1 = { id: model.mint(), name: "L1", elevation: 3600, story: true, generatesPlan: true };
    model.addLevel(l1);
  }
  const l2Id = model.mint();
  model.addLevel({ id: l2Id, name: "L2 Roof", elevation: 6800, story: false, generatesPlan: false });

  // 1. Structural grids: A=0, B=4800, C=9600, D=14400 ; 1=0, 2=5400, 3=10200
  const gA = model.mint();
  const gB = model.mint();
  const gC = model.mint();
  const gD = model.mint();
  const g1 = model.mint();
  const g2 = model.mint();
  const g3 = model.mint();

  const grids = [
    { id: gA, name: "A", sequence: "letter" as const, start: { x: 0, y: -1400 }, end: { x: 0, y: 11600 } },
    { id: gB, name: "B", sequence: "letter" as const, start: { x: 4800, y: -1400 }, end: { x: 4800, y: 11600 } },
    { id: gC, name: "C", sequence: "letter" as const, start: { x: 9600, y: -1400 }, end: { x: 9600, y: 11600 } },
    { id: gD, name: "D", sequence: "letter" as const, start: { x: 14400, y: -1400 }, end: { x: 14400, y: 11600 } },
    { id: g1, name: "1", sequence: "number" as const, start: { x: -1400, y: 0 }, end: { x: 15800, y: 0 } },
    { id: g2, name: "2", sequence: "number" as const, start: { x: -1400, y: 5400 }, end: { x: 15800, y: 5400 } },
    { id: g3, name: "3", sequence: "number" as const, start: { x: -1400, y: 10200 }, end: { x: 15800, y: 10200 } },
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

  // 2. Types with explicit architectural material hints + CSI Spec links
  const extWallType = model.mint();
  model.addType({
    id: extWallType,
    category: "wall",
    name: "EXT-240 Masonry Brick",
    parameters: [{ name: "thickness", kind: "length", binding: "type" }],
    values: { thickness: 240, material: "brick" },
  });
  assignSpecToType(model, extWallType, "spec:04-20-00");

  const intWallType = model.mint();
  model.addType({
    id: intWallType,
    category: "wall",
    name: "INT-120 Gypsum",
    parameters: [{ name: "thickness", kind: "length", binding: "type" }],
    values: { thickness: 120, material: "gypsum" },
  });
  assignSpecToType(model, intWallType, "spec:09-29-00");

  const cwType = model.mint();
  model.addType({
    id: cwType,
    category: "curtainWall",
    name: "CW Aluminum Storefront",
    parameters: [],
    values: { material: "glass", gridU: 1600, gridV: 2, mullionU: 60, mullionV: 60 },
  });
  assignSpecToType(model, cwType, "spec:08-41-13");

  const doorType = model.mint();
  model.addType({
    id: doorType,
    category: "door",
    name: "D900 Wood",
    parameters: [
      { name: WIDTH_PARAMETER, kind: "length", binding: "type" },
      { name: HEIGHT_PARAMETER, kind: "length", binding: "type" },
    ],
    values: { [WIDTH_PARAMETER]: 900, [HEIGHT_PARAMETER]: 2100, material: "wood" },
  });
  assignSpecToType(model, doorType, "spec:08-14-00");

  const windowType = model.mint();
  model.addType({
    id: windowType,
    category: "window",
    name: "W1800 Aluminum Glass",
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
    name: "SLAB-200 Concrete",
    parameters: [{ name: "thickness", kind: "length", binding: "type" }],
    values: { thickness: 200, material: "concrete" },
  });
  assignSpecToType(model, floorType, "spec:03-30-00");

  const roofType = model.mint();
  model.addType({
    id: roofType,
    category: "roof",
    name: "ROOF-220 Timber",
    parameters: [
      { name: SLOPE_PARAMETER, kind: "number", binding: "type" },
      { name: OVERHANG_PARAMETER, kind: "length", binding: "type" },
      { name: THICKNESS_PARAMETER, kind: "length", binding: "type" },
    ],
    values: { [SLOPE_PARAMETER]: 10, [OVERHANG_PARAMETER]: 600, [THICKNESS_PARAMETER]: 220, material: "wood" },
  });
  assignSpecToType(model, roofType, "spec:07-54-00");

  const colType = model.mint();
  model.addType({
    id: colType,
    category: "column",
    name: "UC220 Steel",
    parameters: [
      { name: "sectionWidth", kind: "length", binding: "type" },
      { name: "sectionDepth", kind: "length", binding: "type" },
    ],
    values: { sectionWidth: 220, sectionDepth: 220, material: "steel" },
  });
  assignSpecToType(model, colType, "spec:05-12-00");

  const beamType = model.mint();
  model.addType({
    id: beamType,
    category: "beam",
    name: "UB220 Steel",
    parameters: [
      { name: "sectionWidth", kind: "length", binding: "type" },
      { name: "sectionDepth", kind: "length", binding: "type" },
    ],
    values: { sectionWidth: 150, sectionDepth: 240, material: "steel" },
  });
  assignSpecToType(model, beamType, "spec:05-12-00");

  const stairType = model.mint();
  model.addType({
    id: stairType,
    category: "stair",
    name: "STAIR-1100 Timber",
    parameters: [],
    values: { material: "wood" },
  });

  const railType = model.mint();
  model.addType({
    id: railType,
    category: "railing",
    name: "RAIL-950 Steel",
    parameters: [],
    values: { material: "steel" },
  });

  const roomType = model.mint();
  model.addType({
    id: roomType,
    category: "room",
    name: "Room",
    parameters: [],
    values: {},
  });

  // 3. L0 Stepped L-Wing footprint:
  //    Main wing: x = 0..14400, y = 0..5400
  //    North wing: x = 0..9600, y = 5400..10200
  const l0SouthWest = addWall(model, l0.id, extWallType, { x: 0, y: 0 }, { x: 4800, y: 0 });
  const cwSouth = model.mint();
  const cwRefusal = model.addElement({
    id: cwSouth,
    category: "curtainWall",
    typeId: cwType,
    host: { kind: "level", id: l0.id },
    level: l0.id,
    location: { kind: "line", start: { x: 4800, y: 0 }, end: { x: 14400, y: 0 } },
    parameters: {},
  });
  if (cwRefusal) throw new Error(cwRefusal);

  const l0East = addWall(model, l0.id, extWallType, { x: 14400, y: 0 }, { x: 14400, y: 5400 });
  const l0StepSouth = addWall(model, l0.id, extWallType, { x: 14400, y: 5400 }, { x: 9600, y: 5400 });
  addWall(model, l0.id, extWallType, { x: 9600, y: 5400 }, { x: 9600, y: 10200 });
  const l0North = addWall(model, l0.id, extWallType, { x: 9600, y: 10200 }, { x: 0, y: 10200 });
  addWall(model, l0.id, extWallType, { x: 0, y: 10200 }, { x: 0, y: 0 });

  // L0 Interior partitions (dividing Studio, Gallery, Archive)
  const partWest = addWall(model, l0.id, intWallType, { x: 4800, y: 0 }, { x: 4800, y: 10200 });
  const partMid = addWall(model, l0.id, intWallType, { x: 0, y: 5400 }, { x: 9600, y: 5400 });

  // 4. L0 Hosted Doors & Windows
  const addOpening = (
    category: "door" | "window",
    typeId: string,
    wallId: string,
    levelId: string,
    distance: number,
    mark: string,
    sillHeight = 0,
  ) => {
    const r = model.addElement({
      id: model.mint(),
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
  };

  const mainDoor = (() => {
    const id = model.mint();
    const r = model.addElement({
      id,
      category: "door",
      typeId: doorType,
      host: { kind: "element", id: l0SouthWest },
      level: l0.id,
      parameters: { [DISTANCE_PARAMETER]: 2400, [MARK_PARAMETER]: "D1" },
    });
    if (r) throw new Error(r);
    return id;
  })();
  addOpening("door", doorType, partWest, l0.id, 2700, "D2");
  addOpening("door", doorType, partMid, l0.id, 2400, "D3");
  addOpening("window", windowType, l0East, l0.id, 2700, "W1", 900);
  addOpening("window", windowType, l0StepSouth, l0.id, 2400, "W2", 900);
  addOpening("window", windowType, l0North, l0.id, 2400, "W3", 900);
  addOpening("window", windowType, l0North, l0.id, 7200, "W4", 900);

  // 5. L0 Concrete Floor Slab (L-shape perimeter)
  const l0FloorId = model.mint();
  const floorRefusal = model.addElement({
    id: l0FloorId,
    category: "floor",
    typeId: floorType,
    host: { kind: "level", id: l0.id },
    level: l0.id,
    location: {
      kind: "boundary",
      points: [
        { x: 0, y: 0 },
        { x: 14400, y: 0 },
        { x: 14400, y: 5400 },
        { x: 9600, y: 5400 },
        { x: 9600, y: 10200 },
        { x: 0, y: 10200 },
      ],
    },
    parameters: { [STRUCTURAL_PARAMETER]: true },
  });
  if (floorRefusal) throw new Error(floorRefusal);

  // 6. Upper Level (L1) Mezzanine Wing (0..9600 x 5400..10200) + Glazed Mezzanine Curtain Wall + Railing
  const l1FloorRef = model.addElement({
    id: model.mint(),
    category: "floor",
    typeId: floorType,
    host: { kind: "level", id: l1.id },
    level: l1.id,
    location: {
      kind: "boundary",
      points: [
        { x: 0, y: 5400 },
        { x: 9600, y: 5400 },
        { x: 9600, y: 10200 },
        { x: 0, y: 10200 },
      ],
    },
    parameters: { [STRUCTURAL_PARAMETER]: true },
  });
  if (l1FloorRef) throw new Error(l1FloorRef);

  addWall(model, l1.id, extWallType, { x: 9600, y: 5400 }, { x: 9600, y: 10200 });
  const l1North = addWall(model, l1.id, extWallType, { x: 9600, y: 10200 }, { x: 0, y: 10200 });
  addWall(model, l1.id, extWallType, { x: 0, y: 10200 }, { x: 0, y: 5400 });
  addOpening("window", windowType, l1North, l1.id, 4800, "W5", 800);

  // Mezzanine balcony railing overlooking L0 Gallery along Grid 2
  const railRef = model.addElement({
    id: model.mint(),
    category: "railing",
    typeId: railType,
    host: { kind: "level", id: l1.id },
    level: l1.id,
    location: { kind: "polyline", points: [{ x: 300, y: 5400 }, { x: 9300, y: 5400 }] },
    parameters: {},
  });
  if (railRef) throw new Error(railRef);

  // 7. Stepped Pitched Roofs (L2 high wing over L1 mezzanine + L1 low wing over gallery)
  const highRoofId = model.mint();
  const highRoofRef = model.addElement({
    id: highRoofId,
    category: "roof",
    typeId: roofType,
    host: { kind: "level", id: l2Id },
    level: l2Id,
    location: {
      kind: "boundary",
      points: [
        { x: 0, y: 5400 },
        { x: 9600, y: 5400 },
        { x: 9600, y: 10200 },
        { x: 0, y: 10200 },
      ],
    },
    parameters: {},
  });
  if (highRoofRef) throw new Error(highRoofRef);

  const lowRoofRef = model.addElement({
    id: model.mint(),
    category: "roof",
    typeId: roofType,
    host: { kind: "level", id: l1.id },
    level: l1.id,
    location: {
      kind: "boundary",
      points: [
        { x: 0, y: 0 },
        { x: 14400, y: 0 },
        { x: 14400, y: 5400 },
        { x: 0, y: 5400 },
      ],
    },
    parameters: {},
  });
  if (lowRoofRef) throw new Error(lowRoofRef);

  // 8. Structural Grid Steel Columns + Framing Beams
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

  const cA1 = colAt(gA, g1, l1.id);
  const cB1 = colAt(gB, g1, l1.id);
  const cC1 = colAt(gC, g1, l1.id);
  const cD1 = colAt(gD, g1, l1.id);
  const cA2 = colAt(gA, g2, l2Id);
  const cB2 = colAt(gB, g2, l2Id);
  const cC2 = colAt(gC, g2, l2Id);
  const cD2 = colAt(gD, g2, l1.id);
  const cA3 = colAt(gA, g3, l2Id);
  const cB3 = colAt(gB, g3, l2Id);
  const cC3 = colAt(gC, g3, l2Id);

  const beamBetween = (levelId: string, colA: string, colB: string) => {
    const r = model.addElement({
      id: model.mint(),
      category: "beam",
      typeId: beamType,
      host: { kind: "level", id: levelId },
      level: levelId,
      parameters: {
        [END_A_PARAMETER]: writeEnd({ kind: "column", columnId: colA }),
        [END_B_PARAMETER]: writeEnd({ kind: "column", columnId: colB }),
        [OFFSET_PARAMETER]: 0,
        [STRUCTURAL_PARAMETER]: true,
      },
    });
    if (r) throw new Error(r);
  };

  // L1 gallery framing
  beamBetween(l1.id, cA1, cB1);
  beamBetween(l1.id, cB1, cC1);
  beamBetween(l1.id, cC1, cD1);
  beamBetween(l1.id, cC2, cD2);
  beamBetween(l1.id, cD1, cD2);
  // L2 upper wing framing
  beamBetween(l2Id, cA2, cB2);
  beamBetween(l2Id, cB2, cC2);
  beamBetween(l2Id, cA3, cB3);
  beamBetween(l2Id, cB3, cC3);
  beamBetween(l2Id, cA2, cA3);
  beamBetween(l2Id, cC2, cC3);

  // 9. Timber Stair L0 -> L1
  const stairRefusal = model.addElement({
    id: model.mint(),
    category: "stair",
    typeId: stairType,
    host: { kind: "level", id: l0.id },
    level: l0.id,
    location: { kind: "line", start: { x: 5400, y: 2700 }, end: { x: 9600, y: 2700 } },
    parameters: {
      [RISER_COUNT_PARAMETER]: 15,
      [TREAD_DEPTH_PARAMETER]: 260,
      [STAIR_WIDTH_PARAMETER]: 1100,
    },
  });
  if (stairRefusal) throw new Error(stairRefusal);

  // 10. Enclosed Rooms placed cleanly inside clear bays (never crossing grid lines)
  const addRoom = (pt: Point, name: string, number: string) => {
    const r = model.addElement({
      id: model.mint(),
      category: "room",
      typeId: roomType,
      host: { kind: "level", id: l0.id },
      level: l0.id,
      location: { kind: "line", start: pt, end: pt },
      parameters: { name, number },
    });
    if (r) throw new Error(r);
  };
  addRoom({ x: 2400, y: 2700 }, "Lobby", "101");
  addRoom({ x: 11800, y: 2700 }, "Reading Hall", "102");
  addRoom({ x: 2400, y: 7800 }, "Studio", "103");
  addRoom({ x: 7200, y: 7800 }, "Archive", "104");

  // 11. Views (L0 Plan + L1 Mezzanine + 3D) and Sheet A101
  const planView = makeView(model.mint(), `${l0.name} Plan`, "plan", l0.id);
  planView.scale = 50;
  model.addView(planView);

  const l1View = makeView(model.mint(), `${l1.name} Mezzanine`, "plan", l1.id);
  l1View.scale = 50;
  model.addView(l1View);

  const view3d = makeView(model.mint(), "3D Isometric", "threeD");
  model.addView(view3d);
  model.setActiveView(planView.id);

  // 12. Four architectural Keynotes with clean offsets pointing outside the footprint (never over grid bubbles)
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
  addKeynote(mainDoor, { x: -34, y: -38 });
  addKeynote(cwSouth, { x: 8, y: -38 });
  addKeynote(l0North, { x: 20, y: 36 });
  addKeynote(cD1, { x: 32, y: -18 });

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
