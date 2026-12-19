// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../../engine/scene/drawing";
import { bus } from "../../ipc/bus";
import type { ArcEntity, HatchEntity, LineEntity, SolidEntity } from "../../engine/scene/entity";
import { ElementModel } from "./model";
import { IdMinter } from "./ids";
import { regenerate } from "./solve";
import { slabOpeningLoops, subtractRectangularHoles } from "./opening";
import { solveStairGeometry } from "./stair";
import { railingPaths } from "./railing";
import { resolveCurtainWallOpenings, solveCurtainWall } from "./curtainWall";
import { BIM_MATERIAL_IDS } from "./materials";
import { buildRoomLegendEntities, collectRoomLegendEntries } from "../views/roomScheme";
import { resolveRooms } from "./room";
import { ensureBimState } from "../state/bimDocumentStore";
import { syncEmitted } from "./sync";
import { BimSchedulesPanel } from "../ui/BimSchedulesPanel";
import { insertAssemblyPreset } from "./assemblyPresets";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
});

function makeModel(): ElementModel {
  const m = new ElementModel(new IdMinter("p1"));
  m.addLevel({ id: "lvl1", name: "Level 1", elevation: 0, story: true, generatesPlan: true });
  m.addLevel({ id: "lvl2", name: "Level 2", elevation: 3000, story: true, generatesPlan: true });
  return m;
}

describe("Phase 1 (0.9.13) BIM Architectural Depth", () => {
  it("emits curved arc walls with concentric arcs, end caps, annular 3D solids, poché, and arc-hosted door/window openings", () => {
    const m = makeModel();
    m.addType({
      id: "wt-arc",
      category: "wall",
      name: "Arc Masonry",
      parameters: [],
      values: {
        layers: JSON.stringify([
          { material: BIM_MATERIAL_IDS.wallMasonry, thickness: 100, function: "finish" },
          { material: BIM_MATERIAL_IDS.concrete, thickness: 200, function: "structure" },
        ]),
      },
    });
    m.addElement({
      id: "aw1",
      category: "wall",
      typeId: "wt-arc",
      host: { kind: "level", id: "lvl1" },
      level: "lvl1",
      location: { kind: "arc", center: { x: 0, y: 0 }, radius: 4000, startAngle: 0, endAngle: Math.PI / 2 },
      parameters: { height: 3000 },
    });
    m.addType({
      id: "dt-arc",
      category: "door",
      name: "Arc Door",
      parameters: [],
      values: { width: 1000, height: 2100 },
    });
    m.addElement({
      id: "ad1",
      category: "door",
      typeId: "dt-arc",
      host: { kind: "element", id: "aw1" },
      level: "lvl1",
      parameters: { distance: 2200 },
    });

    const res = regenerate(m, {
      detailLevel: "medium",
      scale: 100,
      visible: new Set(["aw1", "ad1"]),
      pocheStyle: "solid",
    });
    expect(res.reports).toHaveLength(0);
    const arcs = res.entities.filter((e): e is ArcEntity => e.type === "arc");
    // Concentric wall boundary arcs split around door + door swing arc
    expect(arcs.some((a) => a.id.startsWith("aw1:b"))).toBe(true);
    expect(arcs.some((a) => a.id === "ad1:swing")).toBe(true);
    const solids = res.entities.filter((e): e is SolidEntity => e.type === "solid");
    expect(solids.length).toBeGreaterThanOrEqual(2);
    const poche = res.entities.filter((e): e is HatchEntity => e.type === "hatch" && e.id.startsWith("aw1:poche."));
    expect(poche.length).toBeGreaterThanOrEqual(2);
  });

  it("cuts hosted floor openings and cross-level shafts out of slabs in 2D and 3D", () => {
    const m = makeModel();
    m.addType({
      id: "ft1",
      category: "floor",
      name: "Slab 200",
      parameters: [],
      values: { layers: JSON.stringify([{ material: BIM_MATERIAL_IDS.concrete, thickness: 200, function: "structure" }]) },
    });
    m.addElement({
      id: "fl2",
      category: "floor",
      typeId: "ft1",
      host: { kind: "level", id: "lvl2" },
      level: "lvl2",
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
    m.addType({
      id: "op-shaft",
      category: "opening",
      name: "Shaft Opening",
      parameters: [],
      values: {},
    });
    expect(m.addElement({
      id: "shaft1",
      category: "opening",
      typeId: "op-shaft",
      host: { kind: "level", id: "lvl1" },
      level: "lvl1",
      location: { kind: "line", start: { x: 4000, y: 3000 }, end: { x: 4000, y: 3000 } },
      parameters: { shaft: true, width: 1600, depth: 1200, sillHeight: 0, height: 6000 },
    })).toBeNull();

    const loops = slabOpeningLoops(m, m.element("fl2")!, 3000);
    expect(loops).toHaveLength(1);
    const sub = subtractRectangularHoles(
      [
        { x: 0, y: 0 },
        { x: 8000, y: 0 },
        { x: 8000, y: 6000 },
        { x: 0, y: 6000 },
      ],
      [loops[0]!.loop],
    );
    expect(sub.length).toBeGreaterThanOrEqual(4);

    const res = regenerate(m);
    const floorSolids = res.entities.filter((e): e is SolidEntity => e.type === "solid" && e.id.startsWith("fl2:L0.p"));
    expect(floorSolids.length).toBeGreaterThanOrEqual(4);
    const crossLines = res.entities.filter((e): e is LineEntity => e.type === "line" && e.id.includes("fl2:op0:x"));
    expect(crossLines).toHaveLength(2);
  });

  it("replaces curtain wall panels with hosted door frames, glazed leaf, and swing arc", () => {
    const m = makeModel();
    m.addType({
      id: "cw-t",
      category: "curtainWall",
      name: "Storefront",
      parameters: [],
      values: {
        gridU: JSON.stringify({ kind: "fixedDistance", value: 1500 }),
        gridV: JSON.stringify({ kind: "fixedNumber", value: 2 }),
      },
    });
    m.addElement({
      id: "cw1",
      category: "curtainWall",
      typeId: "cw-t",
      host: { kind: "level", id: "lvl1" },
      level: "lvl1",
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4500, y: 0 } },
      parameters: { height: 3000 },
    });
    m.addType({
      id: "cw-door",
      category: "door",
      name: "CW Door",
      parameters: [],
      values: { width: 900, height: 2100 },
    });
    m.addType({
      id: "cw-win",
      category: "window",
      name: "CW Window",
      parameters: [],
      values: { width: 900, height: 1200 },
    });
    expect(m.addElement({
      id: "cwd1",
      category: "door",
      typeId: "cw-door",
      host: { kind: "element", id: "cw1" },
      level: "lvl1",
      parameters: { panelU: 1, panelV: 0 },
    })).toBeNull();
    expect(m.addElement({
      id: "cww1",
      category: "window",
      typeId: "cw-win",
      host: { kind: "element", id: "cw1" },
      level: "lvl1",
      parameters: { panelU: 2, panelV: 1 },
    })).toBeNull();

    const cwSolved = solveCurtainWall(m, m.element("cw1")!);
    expect("solution" in cwSolved).toBe(true);
    if ("solution" in cwSolved) {
      const ov = resolveCurtainWallOpenings(m, m.element("cw1")!, cwSolved.solution);
      expect(ov.get("1,0")?.kind).toBe("door");
      expect(ov.get("2,1")?.kind).toBe("window");
    }

    const res = regenerate(m);
    expect(res.entities.some((e) => e.type === "arc" && e.id.includes(":dswing"))).toBe(true);
    expect(res.entities.some((e) => e.type === "solid" && e.id.includes(":fr0") && e.material === BIM_MATERIAL_IDS.steel)).toBe(true);
    expect(res.entities.some((e) => e.type === "solid" && e.id.includes(":leaf") && e.material === BIM_MATERIAL_IDS.glass)).toBe(true);
    expect(res.entities.some((e) => e.type === "line" && e.id.includes(":wsill"))).toBe(true);
  });

  it("solves L-shaped and U-shaped stairs with landing slabs and continuous multi-run railing paths", () => {
    const m = makeModel();
    m.addType({
      id: "st-t",
      category: "stair",
      name: "MultiRun",
      parameters: [],
      values: { width: 1100, treadDepth: 260 },
    });
    m.addElement({
      id: "stL",
      category: "stair",
      typeId: "st-t",
      host: { kind: "level", id: "lvl1" },
      level: "lvl1",
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 3000, y: 0 } },
      parameters: { stairShape: "lShape", turnDirection: "left", landingDepth: 1100 },
    });
    m.addElement({
      id: "stU",
      category: "stair",
      typeId: "st-t",
      host: { kind: "level", id: "lvl1" },
      level: "lvl1",
      location: { kind: "line", start: { x: 6000, y: 0 }, end: { x: 9000, y: 0 } },
      parameters: { stairShape: "uShape", turnDirection: "right", wellGap: 200 },
    });
    m.addType({
      id: "rl-t",
      category: "railing",
      name: "Guardrail",
      parameters: [],
      values: { height: 1050 },
    });
    expect(m.addElement({
      id: "rlL",
      category: "railing",
      typeId: "rl-t",
      host: { kind: "element", id: "stL" },
      level: "lvl1",
      parameters: { railingSide: "left" },
    })).toBeNull();

    const gL = solveStairGeometry(m, m.element("stL")!);
    expect("geometry" in gL).toBe(true);
    if ("geometry" in gL) {
      expect(gL.geometry.flights).toHaveLength(2);
      expect(gL.geometry.landings).toHaveLength(1);
    }
    const gU = solveStairGeometry(m, m.element("stU")!);
    expect("geometry" in gU).toBe(true);
    if ("geometry" in gU) {
      expect(gU.geometry.flights).toHaveLength(2);
      expect(gU.geometry.landings).toHaveLength(1);
      expect(gU.geometry.flights[1]!.dir.x).toBeCloseTo(-1);
    }

    const rPaths = railingPaths(m, m.element("rlL")!);
    expect("paths" in rPaths).toBe(true);
    if ("paths" in rPaths) {
      expect(rPaths.paths[0]!.points.length).toBe(4);
    }

    const res = regenerate(m);
    expect(res.entities.some((e) => e.id === "stL:land0:slab" && e.type === "solid")).toBe(true);
    expect(res.entities.some((e) => e.id === "stU:land0:slab" && e.type === "solid")).toBe(true);
  });

  it("emits room color-fill hatches, builds legend entities, and locates schedule rows via selection + zoomWindow", () => {
    const m = makeModel();
    m.addType({
      id: "wt1",
      category: "wall",
      name: "Wall",
      parameters: [],
      values: { layers: JSON.stringify([{ material: BIM_MATERIAL_IDS.wallGypsum, thickness: 150, function: "structure" }]) },
    });
    const addW = (id: string, x1: number, y1: number, x2: number, y2: number) =>
      m.addElement({
        id,
        category: "wall",
        typeId: "wt1",
        host: { kind: "level", id: "lvl1" },
        level: "lvl1",
        location: { kind: "line", start: { x: x1, y: y1 }, end: { x: x2, y: y2 } },
        parameters: { height: 3000 },
      });
    addW("rw1", 0, 0, 5000, 0);
    addW("rw2", 5000, 0, 5000, 4000);
    addW("rw3", 5000, 4000, 0, 4000);
    addW("rw4", 0, 4000, 0, 0);
    m.addType({
      id: "rm-t",
      category: "room",
      name: "Room",
      parameters: [],
      values: {},
    });
    expect(m.addElement({
      id: "rm1",
      category: "room",
      typeId: "rm-t",
      host: { kind: "level", id: "lvl1" },
      level: "lvl1",
      location: { kind: "line", start: { x: 2500, y: 2000 }, end: { x: 2500, y: 2000 } },
      parameters: { number: "101", name: "Studio", department: "Design" },
    })).toBeNull();

    const regen = regenerate(m, {
      detailLevel: "medium",
      scale: 100,
      visible: new Set(["rw1", "rw2", "rw3", "rw4", "rm1"]),
      roomColorScheme: "byDepartment",
    });
    expect(regen.entities.some((e) => e.id === "rm1:fill" && e.type === "hatch")).toBe(true);

    const legendEntries = collectRoomLegendEntries(m, resolveRooms(m).byId, "byDepartment");
    expect(legendEntries).toHaveLength(1);
    const legendEnts = buildRoomLegendEntities(legendEntries, { x: 0, y: -1500 }, 250, "0");
    expect(legendEnts.some((e) => e.type === "hatch")).toBe(true);
    expect(legendEnts.some((e) => e.type === "text")).toBe(true);

    // Interactive schedule locate button selects emitted entities and emits view:zoomWindow.
    const drawing = new Drawing("sched-loc", "SchedLoc");
    ensureBimState(drawing, m);
    insertAssemblyPreset(m, "entry-storefront-door");
    syncEmitted(drawing, m, "Sync");

    let zoomed = false;
    const off = bus.on("view:zoomWindow", () => {
      zoomed = true;
    });

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root!.render(<BimSchedulesPanel drawing={drawing} />));

    const locateBtn = host.querySelector<HTMLButtonElement>('[data-testid="schedule-locate-0"]');
    expect(locateBtn).not.toBeNull();
    act(() => locateBtn!.click());
    off();

    expect(drawing.selected.size).toBeGreaterThan(0);
    expect(zoomed).toBe(true);
  });
});
