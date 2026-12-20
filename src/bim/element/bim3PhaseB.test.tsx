// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Drawing } from "../../engine/scene/drawing";
import type { SolidEntity } from "../../engine/scene/entity";
import { setBimState } from "../state/bimDocumentStore";
import { fromDocument, toDocument } from "../io/ambd";
import { exportModelToIfc4 } from "../io/ifcExport";
import { BimElementInspector } from "../ui/BimElementInspector";
import { BimViewsPanel } from "../ui/BimViewsPanel";
import { createInteriorElevationSet, emitCdPlanMarkers } from "../views/cdMarkers";
import { projectBimSectionOrElevation } from "../views/sectionView";
import { makeView } from "../views/view";
import { IdMinter } from "./ids";
import { joinWalls } from "./join/joinWalls";
import { ElementModel } from "./model";
import {
  WRAPPING_PARAMETER,
  endWrapLines,
} from "./opening";
import { resolveRoom } from "./room";
import {
  SLAB_SLOPE_PARAMETER,
  evaluateSlabOffsetAt,
  readSlabSlope,
  slabSlopeGrade,
  triangulateSlopedSlab,
  writeSlabSlope,
} from "./slabSlope";
import { regenerate } from "./solve";
import { syncEmitted } from "./sync";
import {
  DEFAULT_STACKED_WAINSCOT,
  STACKED_SUBWALLS_PARAMETER,
  WALL_PROFILE_PRESETS,
  WALL_PROFILES_PARAMETER,
  resolveStackedBands,
  writeStackedSubWalls,
  writeWallProfiles,
} from "./wallProfile";
import {
  LAYERS_PARAMETER,
  DEFAULT_LAYER_PRIORITIES,
  boundaryOffsets,
  layerPriorities,
  readLayers,
  writeLayers,
  type WallLayer,
} from "./wallType";

const P = (x: number, y: number) => ({ x, y });

function mount(node: React.ReactElement): { el: HTMLElement; unmount: () => void } {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  act(() => root.render(node));
  return {
    el,
    unmount: () => {
      act(() => root.unmount());
      el.remove();
    },
  };
}

function click(el: Element | null): void {
  expect(el).not.toBeNull();
  act(() => {
    (el as HTMLElement).click();
  });
}

describe("BIM 3.0 Phase B — Architectural Geometry & Envelope Realism", () => {
  it("resolves composite layer priority cleanup at multi-layer T and X junctions order-independently", () => {
    const extStack: WallLayer[] = [
      { material: "FinishExt", thickness: 20, function: "finish", priority: 5 },
      { material: "Concrete", thickness: 180, function: "structure", priority: 1 },
      { material: "FinishInt", thickness: 20, function: "finish", priority: 5 },
    ];
    expect(layerPriorities(extStack)).toEqual([5, 1, 5]);
    expect(DEFAULT_LAYER_PRIORITIES.structure).toBeLessThan(DEFAULT_LAYER_PRIORITIES.finish);

    const decoded = readLayers(writeLayers(extStack));
    expect(decoded.dropped).toBe(0);
    expect(decoded.layers[0]?.priority).toBe(5);
    expect(decoded.layers[1]?.priority).toBe(1);

    const { offsets } = boundaryOffsets(extStack, "wallCentre");
    // Through wall running east-west at y=0; incoming wall arrives from south (+y) hitting y=-110 (boundary 3, interior finish).
    const thr = {
      id: "w-thr",
      start: P(0, 0),
      end: P(6000, 0),
      boundaries: offsets,
      functions: extStack.map((l) => l.function),
      priorities: layerPriorities(extStack),
    };
    const inc = {
      id: "w-inc",
      start: P(3000, -3000),
      end: P(3000, 0),
      boundaries: offsets,
      functions: extStack.map((l) => l.function),
      priorities: layerPriorities(extStack),
    };
    const resAB = joinWalls([thr, inc]);
    const resBA = joinWalls([inc, thr]);
    expect(resAB.walls).toEqual(resBA.walls);

    // Incoming core boundaries (indices 1 & 2) must penetrate past the through-wall's 20 mm finish
    // and stop at the through-wall core face (y = -90), NOT at the outer finish (y = -110).
    const solvedInc = resAB.walls.find((w) => w.id === "w-inc")!;
    const coreEndY = solvedInc.boundaries[1]![0]!.end.y;
    expect(coreEndY).toBeCloseTo(-90, 2);

    // Through-wall's interior finish face (boundary 3) is clipped across incoming wall body;
    // its exterior finish face (boundary 0) stays completely uncut (1 run).
    const solvedThr = resAB.walls.find((w) => w.id === "w-thr")!;
    expect(solvedThr.boundaries[0]).toHaveLength(1);
    expect(solvedThr.boundaries[3]!.length).toBeGreaterThanOrEqual(2);

    // X-crossing: order independent, outer finish interrupted while core runs cleanly across finish.
    const crossV = {
      id: "w-v",
      start: P(3000, -3000),
      end: P(3000, 3000),
      boundaries: offsets,
      functions: extStack.map((l) => l.function),
      priorities: layerPriorities(extStack),
    };
    const crossAB = joinWalls([thr, crossV]);
    const crossBA = joinWalls([crossV, thr]);
    expect(crossAB.walls).toEqual(crossBA.walls);
  });

  it("emits wall end wrapping cap/return lines only on free ends when wrapping is ends or both", () => {
    const stack: WallLayer[] = [
      { material: "Brick", thickness: 20, function: "finish" },
      { material: "Block", thickness: 180, function: "structure" },
      { material: "Gypsum", thickness: 15, function: "finish" },
    ];
    const { offsets } = boundaryOffsets(stack, "wallCentre");
    expect(endWrapLines(4000, offsets, stack, "none", true, true)).toHaveLength(0);
    expect(endWrapLines(4000, offsets, stack, "inserts", true, true)).toHaveLength(0);
    expect(endWrapLines(4000, offsets, stack, "ends", false, false)).toHaveLength(0);

    const oneEnd = endWrapLines(4000, offsets, stack, "ends", true, false);
    const bothEnds = endWrapLines(4000, offsets, stack, "both", true, true);
    expect(oneEnd.length).toBeGreaterThan(0);
    expect(bothEnds.length).toBe(oneEnd.length * 2);

    // In regenerate(), a joined corner end should NOT receive wrap lines while the free end does.
    const model = new ElementModel(new IdMinter("ew"));
    const l1 = model.mint();
    model.addLevel({ id: l1, name: "L1", elevation: 0, story: true, generatesPlan: true });
    const wt = model.mint();
    model.addType({
      id: wt,
      category: "wall",
      name: "WrapWall",
      parameters: [],
      values: { [LAYERS_PARAMETER]: writeLayers(stack), [WRAPPING_PARAMETER]: "ends" },
    });
    const w1 = model.mint();
    const w2 = model.mint();
    model.addElement({
      id: w1,
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: P(0, 0), end: P(4000, 0) },
      parameters: { height: 3000 },
    });
    model.addElement({
      id: w2,
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: P(4000, 0), end: P(4000, 3000) },
      parameters: { height: 3000 },
    });
    const regen = regenerate(model, {
      detailLevel: "fine",
      scale: 20,
      visible: new Set(model.elements().map((e) => e.id)),
    });
    const w1Wraps = regen.entities.filter((e) => e.id.startsWith(`${w1}:ew.`));
    expect(w1Wraps.length).toBe(oneEnd.length);
  });

  it("emits sloped slab solids & plan symbols for arrow slopes and center drain shape points", () => {
    const model = new ElementModel(new IdMinter("sl"));
    const l1 = model.mint();
    model.addLevel({ id: l1, name: "L1", elevation: 0, story: true, generatesPlan: true });
    const ft = model.mint();
    model.addType({ id: ft, category: "floor", name: "Slab", parameters: [], values: {} });
    const boundary = [P(0, 0), P(5000, 0), P(5000, 4000), P(0, 4000)];

    // 2% slope arrow
    const arrowSpec = {
      kind: "arrow" as const,
      tail: P(0, 2000),
      head: P(5000, 2000),
      tailOffset: 0,
      headOffset: 100,
    };
    expect(slabSlopeGrade(arrowSpec).percent).toBeCloseTo(2.0, 4);
    expect(evaluateSlabOffsetAt(arrowSpec, P(2500, 2000), boundary)).toBeCloseTo(50, 3);
    expect(readSlabSlope(writeSlabSlope(arrowSpec) ?? "")).toEqual(arrowSpec);

    const fArrow = model.mint();
    model.addElement({
      id: fArrow,
      category: "floor",
      typeId: ft,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "boundary", points: boundary },
      parameters: { [SLAB_SLOPE_PARAMETER]: writeSlabSlope(arrowSpec) },
    });
    const regenArrow = regenerate(model);
    const arrowSolids = regenArrow.entities.filter(
      (e): e is SolidEntity => e.type === "solid" && e.id.startsWith(`${fArrow}:`),
    );
    expect(arrowSolids.length).toBe(1);
    expect(arrowSolids[0]!.tilt).toBeDefined();
    expect(regenArrow.entities.some((e) => e.id === `${fArrow}:slope:shaft`)).toBe(true);
    expect(regenArrow.entities.some((e) => e.id === `${fArrow}:slope:txt`)).toBe(true);

    // IFC4 export includes Pset_AmalgativeSlabSlope PitchAngle
    const ifc = exportModelToIfc4(model);
    expect(ifc.step).toContain("Pset_AmalgativeSlabSlope");
    expect(ifc.step).toContain("PitchAngle");

    // Center drain shape point (-50 mm)
    const drainSpec = {
      kind: "points" as const,
      points: [{ id: "d1", x: 2500, y: 2000, elevationOffset: -50 }],
    };
    const facets = triangulateSlopedSlab(boundary, drainSpec);
    expect(facets.length).toBe(4);
    expect(facets.every((f) => f.tiltAngle > 0)).toBe(true);
    expect(evaluateSlabOffsetAt(drainSpec, P(2500, 2000), boundary)).toBeCloseTo(-50, 3);
    expect(evaluateSlabOffsetAt(drainSpec, P(1250, 1000), boundary)).toBeCloseTo(-25, 1);

    const fDrain = model.mint();
    model.addElement({
      id: fDrain,
      category: "floor",
      typeId: ft,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "boundary", points: boundary },
      parameters: { [SLAB_SLOPE_PARAMETER]: writeSlabSlope(drainSpec) },
    });
    const regenDrain = regenerate(model);
    const drainSolids = regenDrain.entities.filter(
      (e): e is SolidEntity => e.type === "solid" && e.id.startsWith(`${fDrain}:`),
    );
    expect(drainSolids.length).toBe(4);
    expect(regenDrain.entities.filter((e) => e.id.startsWith(`${fDrain}:drain:v`)).length).toBe(4);
  });

  it("emits stacked wall tiers, horizontal sweeps split around openings, reveal grooves, and IFC envelope Pset", () => {
    const bands = resolveStackedBands(DEFAULT_STACKED_WAINSCOT, 3000);
    expect(bands).toHaveLength(2);
    expect(bands[0]).toMatchObject({ baseZ: 0, height: 1200, thickness: 250 });
    expect(bands[1]).toMatchObject({ baseZ: 1200, height: 1800, thickness: 150 });

    const model = new ElementModel(new IdMinter("st"));
    const l1 = model.mint();
    model.addLevel({ id: l1, name: "L1", elevation: 0, story: true, generatesPlan: true });
    const wt = model.mint();
    model.addType({
      id: wt,
      category: "wall",
      name: "Stacked",
      parameters: [],
      values: { thickness: 200, [WRAPPING_PARAMETER]: "both" },
    });
    const dt = model.mint();
    model.addType({ id: dt, category: "door", name: "D1", parameters: [], values: { width: 1000, height: 2100 } });

    const w1 = model.mint();
    model.addElement({
      id: w1,
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: P(0, 0), end: P(6000, 0) },
      parameters: {
        height: 3000,
        [STACKED_SUBWALLS_PARAMETER]: writeStackedSubWalls(DEFAULT_STACKED_WAINSCOT),
        [WALL_PROFILES_PARAMETER]: writeWallProfiles([
          { id: "p1", ...WALL_PROFILE_PRESETS.baseboard },
          { id: "p2", ...WALL_PROFILE_PRESETS.revealGroove },
        ]),
      },
    });
    model.addElement({
      id: model.mint(),
      category: "door",
      typeId: dt,
      host: { kind: "element", id: w1 },
      level: l1,
      parameters: { distance: 3000, sillHeight: 0 },
    });

    const regen = regenerate(model);
    const stackedSolids = regen.entities.filter((e) => e.id.startsWith(`${w1}:stk`));
    expect(stackedSolids.length).toBeGreaterThanOrEqual(4);
    const sweepSolids = regen.entities.filter(
      (e) => e.type === "solid" && e.id.startsWith(`${w1}:prof:p1:interior:`),
    );
    // Baseboard split into 2 spans by the door at x=3000.
    expect(sweepSolids.length).toBe(2);
    const revealLines = regen.entities.filter(
      (e) => e.type === "line" && e.id.startsWith(`${w1}:prof:p2:exterior:`),
    );
    expect(revealLines.length).toBe(4); // 2 spans × (bot + top)

    const ifc = exportModelToIfc4(model);
    expect(ifc.step).toContain("Pset_AmalgativeWallEnvelope");
    expect(ifc.step).toContain("'StackedTierCount'");
    expect(ifc.step).toContain("'SweepCount'");
    expect(ifc.step).toContain("'RevealCount'");
  });

  it("encloses rooms bounded by curved arc walls", () => {
    const model = new ElementModel(new IdMinter("ar"));
    const l1 = model.mint();
    model.addLevel({ id: l1, name: "L1", elevation: 0, story: true, generatesPlan: true });
    const wt = model.mint();
    model.addType({ id: wt, category: "wall", name: "W", parameters: [], values: { thickness: 200 } });
    const rt = model.mint();
    model.addType({ id: rt, category: "room", name: "R", parameters: [], values: {} });

    // Three straight walls + one semicircular arc closing the north end (radius 2000 centered at 2000,3000).
    for (const [a, b] of [
      [P(0, 3000), P(0, 0)],
      [P(0, 0), P(4000, 0)],
      [P(4000, 0), P(4000, 3000)],
    ] as const) {
      model.addElement({
        id: model.mint(),
        category: "wall",
        typeId: wt,
        host: { kind: "level", id: l1 },
        level: l1,
        location: { kind: "line", start: a, end: b },
        parameters: { height: 3000 },
      });
    }
    model.addElement({
      id: model.mint(),
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l1 },
      level: l1,
      location: {
        kind: "arc",
        center: P(2000, 3000),
        radius: 2000,
        startAngle: 0,
        endAngle: Math.PI,
      },
      parameters: { height: 3000 },
    });

    const roomId = model.mint();
    model.addElement({
      id: roomId,
      category: "room",
      typeId: rt,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: P(2000, 2000), end: P(2000, 2000) },
      parameters: { name: "Apse", number: "101" },
    });
    const resolved = resolveRoom(model, model.element(roomId)!);
    expect(resolved.issue).toBeNull();
    expect(resolved.area).not.toBeNull();
    expect(resolved.area!).toBeGreaterThan(10_000_000);
  });

  it("creates 4-way interior elevations, round-trips via .ambd, crops projection, and renders Phase B UI", () => {
    const model = new ElementModel(new IdMinter("ie"));
    const l1 = model.mint();
    model.addLevel({ id: l1, name: "L1", elevation: 0, story: true, generatesPlan: true });
    const plan = makeView(model.mint(), "L1 Plan", "plan", l1);
    model.addView(plan);
    model.setActiveView(plan.id);

    const wt = model.mint();
    model.addType({ id: wt, category: "wall", name: "Wall", parameters: [], values: { thickness: 200 } });
    const wtIds: string[] = [];
    for (const [a, b] of [
      [P(0, 0), P(4000, 0)],
      [P(4000, 0), P(4000, 4000)],
      [P(4000, 4000), P(0, 4000)],
      [P(0, 4000), P(0, 0)],
    ] as const) {
      const id = model.mint();
      wtIds.push(id);
      model.addElement({
        id,
        category: "wall",
        typeId: wt,
        host: { kind: "level", id: l1 },
        level: l1,
        location: { kind: "line", start: a, end: b },
        parameters: { height: 3000 },
      });
    }
    // Far wall outside the room crop box
    const farWall = model.mint();
    model.addElement({
      id: farWall,
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: P(20000, 0), end: P(24000, 0) },
      parameters: { height: 3000 },
    });

    const rt = model.mint();
    model.addType({ id: rt, category: "room", name: "Room", parameters: [], values: {} });
    const roomId = model.mint();
    model.addElement({
      id: roomId,
      category: "room",
      typeId: rt,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: P(2000, 2000), end: P(2000, 2000) },
      parameters: { name: "Kitchen", number: "102" },
    });

    const elevs = createInteriorElevationSet(model, model.element(roomId)!, plan);
    expect(elevs).toHaveLength(4);
    expect(elevs.map((v) => v.elevationDirection).sort()).toEqual(["east", "north", "south", "west"]);

    // Calling again refreshes rather than duplicating.
    expect(createInteriorElevationSet(model, model.element(roomId)!, plan)).toHaveLength(4);
    expect(model.views().filter((v) => v.roomId === roomId)).toHaveLength(4);

    // .ambd round-trip preserves roomId & interiorOrigin.
    const restored = fromDocument(toDocument(model, "PhaseB"));
    expect(restored.model).not.toBeNull();
    const reopened = restored.model.views().filter((v) => v.roomId === roomId);
    expect(reopened).toHaveLength(4);
    expect(reopened[0]!.interiorOrigin).toBeDefined();

    // 4-way marker hub emits 1 circle + 4 directional polylines + 4 labels.
    const markers = emitCdPlanMarkers(model, plan);
    expect(markers.filter((e) => e.id.startsWith(`cd:ielev:${roomId}:hub`))).toHaveLength(1);
    expect(markers.filter((e) => e.id.startsWith(`cd:ielev:${roomId}:ptr:`))).toHaveLength(4);

    // Cropped interior elevation excludes the far wall.
    const projected = projectBimSectionOrElevation(model, elevs[0]!);
    expect(projected.some((e) => e.generatedBy === `element:${farWall}`)).toBe(false);
    expect(projected.some((e) => e.generatedBy === `element:${wtIds[0]}`)).toBe(true);

    // Inspector UI: Wall Envelope & Slab Slope & Views panel interior elevations button.
    const drawing = new Drawing("d-pb", "PhaseB");
    setBimState(drawing, model);
    syncEmitted(drawing, model, "Init");

    const wallEnt = [...drawing.modelSpace().all()].find(
      (e) => e.type === "line" && e.generatedBy === `element:${wtIds[0]}`,
    )!;
    drawing.setSelection([wallEnt.id]);
    const m1 = mount(<BimElementInspector drawing={drawing} />);
    expect(m1.el.querySelector('[data-testid="bim-wall-envelope-section"]')).not.toBeNull();
    click(m1.el.querySelector('[data-testid="bim-wall-stack-toggle"]'));
    expect(model.element(wtIds[0]!)?.parameters[STACKED_SUBWALLS_PARAMETER]).toBeTruthy();
    click(m1.el.querySelector('[data-testid="bim-wall-profile-add"]'));
    expect(model.element(wtIds[0]!)?.parameters[WALL_PROFILES_PARAMETER]).toBeTruthy();
    m1.unmount();

    const ft = model.mint();
    model.addType({ id: ft, category: "floor", name: "Floor", parameters: [], values: {} });
    const fl = model.mint();
    model.addElement({
      id: fl,
      category: "floor",
      typeId: ft,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "boundary", points: [P(0, 0), P(4000, 0), P(4000, 4000), P(0, 4000)] },
      parameters: {},
    });
    syncEmitted(drawing, model, "AddFloor");
    const floorEnt = [...drawing.modelSpace().all()].find(
      (e) => e.type === "line" && e.generatedBy === `element:${fl}`,
    )!;
    drawing.setSelection([floorEnt.id]);
    const m2 = mount(<BimElementInspector drawing={drawing} />);
    expect(m2.el.querySelector('[data-testid="bim-slab-slope-section"]')).not.toBeNull();
    click(m2.el.querySelector('[data-testid="bim-slab-slope-drain"]'));
    expect(readSlabSlope(model.element(fl)?.parameters[SLAB_SLOPE_PARAMETER] ?? null)?.kind).toBe("points");
    click(m2.el.querySelector('[data-testid="bim-slab-slope-clear"]'));
    expect(model.element(fl)?.parameters[SLAB_SLOPE_PARAMETER]).toBeUndefined();
    m2.unmount();

    const m3 = mount(<BimViewsPanel drawing={drawing} />);
    expect(m3.el.querySelector('[data-testid="bim-views-interior-elevs"]')).not.toBeNull();
    m3.unmount();
  });
});
