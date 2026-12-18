/**
 * Wall bodies — the solid a wall extrudes, and the two things it depends on.
 *
 * ⚠ **The claim being tested is not "a wall has a solid". It is that the solid is derived from
 * the SOLVED PLAN**, so the 3D pane cannot disagree with the drawing that gets issued. B6
 * refuses to solve joins as a boolean on solids because *"it looks right in 3D and is wrong in
 * every plan"* — extruding the already-mitred footprint is that refusal made structural: there
 * is no second solver to disagree with the first.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { DEFAULT_APPEARANCE, makeLine, solidFacesOf, type SolidEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { ElementModel } from "./model";
import { IdMinter } from "./ids";
import { regenerate, wallHeight } from "./solve";
import { syncEmitted } from "./sync";
import { BIM_MATERIAL_IDS } from "./materials";
import type { Element } from "./element";

const P = (x: number, y: number) => ({ x, y });

let model: ElementModel;
let minter: IdMinter;
let ground: string;
let typeId: string;

beforeEach(() => {
  minter = new IdMinter("sld");
  model = new ElementModel(minter);
  ground = "sld-L0";
  model.addLevel({ id: ground, name: "L0", elevation: 0, story: true, generatesPlan: true });
  typeId = "sld-T";
  model.addType({
    id: typeId,
    category: "wall",
    name: "200",
    parameters: [],
    values: { thickness: 200 },
  });
});

function wall(id: string, start: { x: number; y: number }, end: { x: number; y: number }, over: Partial<Element> = {}) {
  const e: Element = {
    id,
    category: "wall",
    typeId,
    host: { kind: "level", id: ground },
    level: ground,
    location: { kind: "line", start, end },
    parameters: {},
    ...over,
  };
  const refusal = model.addElement(e);
  if (refusal) throw new Error(refusal);
  return e;
}

const solids = () =>
  regenerate(model).entities.filter((e): e is SolidEntity => e.type === "solid");

describe("a wall extrudes a body", () => {
  it("emits one solid per wall, with a derived id", () => {
    wall("w1", P(0, 0), P(5000, 0));
    const found = solids();
    expect(found).toHaveLength(1);
    expect(found[0].id).toBe("w1:solid");
    expect(found[0].primitive.kind).toBe("extrusion");
  });

  it("closes a four-point loop around the wall's body", () => {
    wall("w1", P(0, 0), P(5000, 0));
    const [solid] = solids();
    if (solid.primitive.kind !== "extrusion") throw new Error("not an extrusion");
    expect(solid.primitive.loop).toHaveLength(5);
    expect(solid.primitive.loop[4]).toEqual(solid.primitive.loop[0]);
    expect(solidFacesOf(solid)).toHaveLength(6);
    // 5000 long × 200 thick, whatever the local frame's origin.
    const xs = solid.primitive.loop.map((p) => p.x);
    const ys = solid.primitive.loop.map((p) => p.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(5000);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(200);
  });
});

describe("⚠ the body is extruded from the MITRED footprint", () => {
  it("takes the corner into the solid, so 3D and the plan agree by construction", () => {
    wall("w1", P(0, 0), P(5000, 0));
    wall("w2", P(5000, 0), P(5000, 4000));

    const [first] = solids().filter((s) => s.id === "w1:solid");
    if (first.primitive.kind !== "extrusion") throw new Error("not an extrusion");
    // Local frame → world.
    const world = first.primitive.loop.map((p) => ({ x: p.x + first.at.x, y: p.y + first.at.y }));
    const xs = world.map((p) => p.x);

    // ⚠ The wall's body now reaches the OUTER mitre at x = 5100 and stops at the inner one at
    // x = 4900 — it is not a plain 0..5000 box. If someone replaced this with an unmitred
    // extrusion plus a boolean union, this is the assertion that would fail.
    expect(Math.max(...xs)).toBeCloseTo(5100);
    expect(Math.min(...xs)).toBeCloseTo(0);
    expect(xs.some((x) => Math.abs(x - 4900) < 1e-6)).toBe(true);
  });

  it("⚠ is NOT interrupted where a tee interrupts the face LINE", () => {
    // A tee splits the through wall's near face into two runs, because the bodies merge where
    // they meet. Its BODY is continuous — extruding the interrupted line would punch a hole
    // through a wall that has none.
    wall("w1", P(0, 0), P(5000, 0));
    wall("w2", P(2500, 0), P(2500, 3000));

    const through = solids().find((s) => s.id === "w1:solid")!;
    if (through.primitive.kind !== "extrusion") throw new Error("not an extrusion");
    expect(through.primitive.loop).toHaveLength(5);
    expect(through.primitive.loop[4]).toEqual(through.primitive.loop[0]);
    const xs = through.primitive.loop.map((p) => p.x + through.at.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(5000);
  });
});

describe("height (spec.md §4.1)", () => {
  it("uses an explicit instance parameter when there is one", () => {
    const w = wall("w1", P(0, 0), P(5000, 0), { parameters: { height: 2400 } });
    expect(wallHeight(model, w)).toBe(2400);
  });

  it("⚠ measures LEVEL-TO-LEVEL rather than storing a number", () => {
    model.addLevel({ id: "sld-L1", name: "L1", elevation: 3600, story: true, generatesPlan: true });
    const w = wall("w1", P(0, 0), P(5000, 0));
    expect(wallHeight(model, w)).toBe(3600);

    // ⚠ The point of not caching it: move the level, and the walls on it follow (§2.1,
    // invariant 4). A stored height is what makes a model stop being revisable.
    model.level("sld-L1")!.elevation = 4200;
    expect(wallHeight(model, w)).toBe(4200);
  });

  it("falls back to a storey when there is no level above", () => {
    expect(wallHeight(model, wall("w1", P(0, 0), P(5000, 0)))).toBe(3000);
  });

  it("sits the solid at its level's elevation, sparsely", () => {
    const upper = "sld-L1";
    model.addLevel({ id: upper, name: "L1", elevation: 3000, story: true, generatesPlan: true });
    wall("w1", P(0, 0), P(5000, 0));
    wall("w2", P(0, 1000), P(5000, 1000), { level: upper, host: { kind: "level", id: upper } });

    const byId = new Map(solids().map((s) => [s.id, s]));
    // Ground floor carries no field at all — sparse, exactly as Draft's own `elevation` is.
    expect(byId.get("w1:solid")!.elevation).toBeUndefined();
    expect(byId.get("w2:solid")!.elevation).toBe(3000);
  });
});

describe("⚠ the inherited behaviour Build's solids DEPEND on", () => {
  it("leaves an extrusion's loop alone when its profile does not resolve", () => {
    // ⚠ **This pins DRAFT's behaviour, not Build's**, and it is load-bearing: a wall solid's
    // `profileId` names the element's graph key, which is not an entity. Draft's §3.10 pass
    // re-derives an extrusion's loop from its profile and, finding nothing, *keeps the last
    // good loop* — `drawing.ts` reasons that "a solid that emptied itself would be
    // unselectable and so unfixable".
    //
    // **If that `continue` ever became "empty the loop", every wall in every Build model would
    // vanish.** This test is the tripwire, and it lives in Build because Build is what depends
    // on it — Draft has no reason to guarantee it.
    const drawing = new Drawing("d", "Plan");
    drawing.setLayers(defaultLayers());

    const loop = [pt(0, 0), pt(1000, 0), pt(1000, 200), pt(0, 200)];
    const solid: SolidEntity = {
      id: "s1",
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      at: { x: 0, y: 0 },
      rotation: 0,
      primitive: { kind: "extrusion", profileId: "element:no-such-thing", loop, height: 3000 },
    };
    drawing.addMany([solid, makeLine("unrelated", pt(0, 0), pt(1, 1), "0")]);

    // Touch the drawing so the associativity pass runs over everything.
    drawing.replace(makeLine("unrelated", pt(0, 0), pt(2, 2), "0"));

    const after = drawing.get("s1") as SolidEntity;
    expect(after.primitive.kind).toBe("extrusion");
    if (after.primitive.kind === "extrusion") {
      expect(after.primitive.loop, "Draft emptied a loop it used to keep").toHaveLength(4);
    }
  });
});

describe("BIM 3D PBR materials & door/window 3D solids", () => {
  it("attaches deterministic bim-mat:* materials to walls, doors, windows, and columns and registers them on Drawing", () => {
    const wallTypeBrick = model.mint();
    model.addType({
      id: wallTypeBrick,
      category: "wall",
      name: "Brick Cavity",
      parameters: [],
      values: { material: "Brick" },
    });
    const doorTypeId = model.mint();
    model.addType({ id: doorTypeId, category: "door", name: "900 Oak", parameters: [], values: {} });
    const winTypeId = model.mint();
    model.addType({ id: winTypeId, category: "window", name: "1200 Glazed", parameters: [], values: {} });
    const colTypeId = model.mint();
    model.addType({ id: colTypeId, category: "column", name: "W-Shape", parameters: [], values: {} });
    model.addLevel({ id: "sld-L1", name: "L1", elevation: 3000, story: true, generatesPlan: true });
    model.addGrid({
      id: "gA",
      name: "A",
      sequence: "letter",
      start: P(0, 2500),
      end: P(0, 3500),
      bubbleStart: true,
      bubbleEnd: true,
      bottomLevelId: null,
      topLevelId: null,
    });
    model.addGrid({
      id: "g1",
      name: "1",
      sequence: "number",
      start: P(-500, 3000),
      end: P(500, 3000),
      bubbleStart: true,
      bubbleEnd: true,
      bottomLevelId: null,
      topLevelId: null,
    });

    wall("w1", P(0, 0), P(6000, 0), { typeId: wallTypeBrick });
    model.addElement({
      id: "d1",
      category: "door",
      typeId: doorTypeId,
      host: { kind: "element", id: "w1" },
      level: ground,
      parameters: { distance: 1800, width: 900, height: 2100 },
    });
    model.addElement({
      id: "win1",
      category: "window",
      typeId: winTypeId,
      host: { kind: "element", id: "w1" },
      level: ground,
      parameters: { distance: 4200, width: 1200, height: 1200, sillHeight: 900 },
    });
    model.addElement({
      id: "c1",
      category: "column",
      typeId: colTypeId,
      host: { kind: "grid", id: "gA" },
      level: ground,
      parameters: { gridA: "gA", gridB: "g1" },
    });

    const drawing = new Drawing("bim-3d-mats", "BIM 3D");
    drawing.setLayers(defaultLayers());
    syncEmitted(drawing, model);

    const allSolids = [...drawing.modelSpace().all()].filter(
      (e): e is SolidEntity => e.type === "solid",
    );
    const wallSolid = allSolids.find((s) => s.id.startsWith("w1:"))!;
    const doorLeaf = allSolids.find((s) => s.id === "d1:leaf3d")!;
    const windowGlass = allSolids.find((s) => s.id === "win1:glazing3d")!;
    const columnSolid = allSolids.find((s) => s.id === "c1:S0")!;

    expect(wallSolid.material).toBe(BIM_MATERIAL_IDS.wallMasonry);
    expect(doorLeaf.material).toBe(BIM_MATERIAL_IDS.wood);
    expect(windowGlass.material).toBe(BIM_MATERIAL_IDS.glass);
    expect(columnSolid.material).toBe(BIM_MATERIAL_IDS.steel);

    expect(drawing.material(BIM_MATERIAL_IDS.wallMasonry)).toBeDefined();
    expect(drawing.material(BIM_MATERIAL_IDS.wood)).toBeDefined();
    expect(drawing.material(BIM_MATERIAL_IDS.glass)?.transparency).toBeGreaterThan(0.5);
    expect(drawing.material(BIM_MATERIAL_IDS.steel)).toBeDefined();
  });

  it("emits 3D stepped stair treads, tilted 3D ramp slab, and centered room tag", () => {
    const l1 = "sld-L1";
    model.addLevel({ id: l1, name: "L1", elevation: 3000, story: true, generatesPlan: true });
    const stairType = model.mint();
    model.addType({ id: stairType, category: "stair", name: "Timber Stair", parameters: [], values: {} });
    const rampType = model.mint();
    model.addType({ id: rampType, category: "ramp", name: "Concrete Ramp", parameters: [], values: { material: "Concrete" } });
    const roomType = model.mint();
    model.addType({ id: roomType, category: "room", name: "Room", parameters: [], values: {} });

    model.addElement({
      id: "st1",
      category: "stair",
      typeId: stairType,
      host: { kind: "level", id: ground },
      level: ground,
      location: { kind: "line", start: P(0, 0), end: P(4000, 0) },
      parameters: { riserCount: 15, width: 1000 },
    });
    model.addElement({
      id: "rm1",
      category: "ramp",
      typeId: rampType,
      host: { kind: "level", id: ground },
      level: ground,
      location: { kind: "line", start: P(0, 3000), end: P(12000, 3000) },
      parameters: { rise: 600, width: 1200 },
    });

    // Enclosing room walls (4000 x 3000) with placed room off-center inside.
    wall("rw1", P(10000, 0), P(14000, 0));
    wall("rw2", P(14000, 0), P(14000, 3000));
    wall("rw3", P(14000, 3000), P(10000, 3000));
    wall("rw4", P(10000, 3000), P(10000, 0));
    model.addElement({
      id: "room1",
      category: "room",
      typeId: roomType,
      host: { kind: "level", id: ground },
      level: ground,
      location: { kind: "line", start: P(10800, 700), end: P(10800, 700) },
      parameters: { number: "101", name: "Studio" },
    });

    const res = regenerate(model);
    const stairSolids = res.entities.filter(
      (e): e is SolidEntity => e.type === "solid" && e.id.startsWith("st1:tread3d-"),
    );
    expect(stairSolids).toHaveLength(14);
    expect(stairSolids[0].elevation ?? 0).toBeCloseTo(0);
    expect(stairSolids[1].elevation).toBeCloseTo(200);
    expect(stairSolids[0].material).toBeDefined();

    const rampSolid = res.entities.find(
      (e): e is SolidEntity => e.type === "solid" && e.id === "rm1:ramp3d",
    );
    expect(rampSolid).toBeDefined();
    expect(rampSolid?.tilt).toBeDefined();
    expect(rampSolid?.material).toBe(BIM_MATERIAL_IDS.concrete);

    const roomTag = res.entities.find((e) => e.id === "room1:tag");
    expect(roomTag?.type).toBe("text");
    if (roomTag?.type === "text") {
      expect(roomTag.content).toContain("101 Studio");
      expect(roomTag.content).toContain("m²");
      // Centered near polygon centroid (12000, 1500), not the placement click (10800, 700).
      expect(roomTag.at.x).toBeCloseTo(12000, -1);
      expect(roomTag.at.y).toBeCloseTo(1500, -1);
    }
  });
});
