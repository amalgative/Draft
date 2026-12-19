// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../../engine/scene/drawing";
import { ElementModel } from "./model";
import { IdMinter } from "./ids";
import {
  bimGripsForSelection,
  dragArcWallEnd,
  dragArcWallRadius,
  dragRoomTag,
  grabAt,
  ROOM_TAG_OFFSET_X_PARAMETER,
  ROOM_TAG_OFFSET_Y_PARAMETER,
  slideOpening,
} from "./gesture";
import { resolveRoof } from "./roof";
import { isConflict } from "./roof/skeleton";
import {
  addRoofTrimAllEdges,
  applyRoofPreset,
  attachWallsToRoof,
  detachWallsFromRoof,
  ROOF_PRESETS,
} from "./roofPresets";
import { regenerate } from "./solve";
import { syncEmitted } from "./sync";
import { DISTANCE_PARAMETER, FLIP_FACING_PARAMETER, FLIP_HAND_PARAMETER } from "./opening";
import { ATTACHED_ROOF_PARAMETER } from "./wallType";
import { setBimState } from "../state/bimDocumentStore";
import { BimElementInspector } from "../ui/BimElementInspector";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
});

function mountInspector(drawing: Drawing): HTMLDivElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(<BimElementInspector drawing={drawing} />);
  });
  return host;
}

function buildTestModel() {
  const model = new ElementModel(new IdMinter("t1p1"));
  model.addLevel({ id: "l1", name: "Level 1", elevation: 0, story: true, generatesPlan: true });
  model.addType({
    id: "wt",
    category: "wall",
    name: "Wall 200",
    parameters: [],
    values: { thickness: 200 },
  });
  model.addType({
    id: "dt",
    category: "door",
    name: "Door 900",
    parameters: [],
    values: { width: 900, height: 2100 },
  });
  model.addType({
    id: "rt",
    category: "roof",
    name: "Roof 250",
    parameters: [],
    values: { thickness: 250, overhang: 300, slope: Math.PI / 6 },
  });
  model.addType({
    id: "rmt",
    category: "room",
    name: "Room",
    parameters: [],
    values: {},
  });
  return model;
}

describe("Track 1 Phase 1 — Direct Canvas BIM Grips, Roof Presets & Wall-Attach", () => {
  it("supports arc wall endpoint/radius grips and sliding an arc-hosted door", () => {
    const model = buildTestModel();
    model.addElement({
      id: "aw1",
      category: "wall",
      typeId: "wt",
      host: { kind: "level", id: "l1" },
      level: "l1",
      location: { kind: "arc", center: { x: 0, y: 0 }, radius: 4000, startAngle: 0, endAngle: Math.PI / 2 },
      parameters: { height: 2800 },
    });
    model.addElement({
      id: "ad1",
      category: "door",
      typeId: "dt",
      host: { kind: "element", id: "aw1" },
      level: "l1",
      parameters: { [DISTANCE_PARAMETER]: 2000 },
    });

    const grips = bimGripsForSelection(model, new Set(["aw1", "ad1"]));
    expect(grips.some((g) => g.kind === "arcEnd" && g.elementId === "aw1")).toBe(true);
    expect(grips.some((g) => g.kind === "arcRadius" && g.elementId === "aw1")).toBe(true);
    expect(grips.some((g) => g.kind === "openingSlide" && g.elementId === "ad1")).toBe(true);

    // Hit-test mid-arc radius grip
    const midPt = { x: Math.cos(Math.PI / 4) * 4000, y: Math.sin(Math.PI / 4) * 4000 };
    const grabR = grabAt(model, midPt, 120);
    expect(grabR).toEqual({ kind: "arcRadius", elementId: "aw1" });
    if (grabR?.kind === "arcRadius") {
      const resR = dragArcWallRadius(model, grabR, { x: Math.cos(Math.PI / 4) * 5000, y: Math.sin(Math.PI / 4) * 5000 });
      expect("refused" in resR).toBe(false);
      const loc = model.element("aw1")?.location;
      expect(loc?.kind === "arc" ? loc.radius : 0).toBeCloseTo(5000, 0);
    }

    // Drag arc end angle
    const resEnd = dragArcWallEnd(
      model,
      { kind: "arcEnd", elementId: "aw1", at: "end" },
      { x: -1000, y: 4000 },
    );
    expect("refused" in resEnd).toBe(false);
    // Refuses collapsed sweep
    const badEnd = dragArcWallEnd(
      model,
      { kind: "arcEnd", elementId: "aw1", at: "end" },
      { x: 5000, y: 0 },
    );
    expect("refused" in badEnd).toBe(true);

    // Slide arc-hosted door
    const slideRes = slideOpening(
      model,
      { kind: "openingSlide", elementId: "ad1", hostWallId: "aw1" },
      { x: Math.cos(Math.PI / 3) * 5000, y: Math.sin(Math.PI / 3) * 5000 },
    );
    expect("refused" in slideRes).toBe(false);
    expect(Number(model.element("ad1")?.parameters[DISTANCE_PARAMETER])).toBeGreaterThan(3000);
  });

  it("drags a room tag and emits a leader line when offset > 50 mm", () => {
    const model = buildTestModel();
    model.addElement({
      id: "rm1",
      category: "room",
      typeId: "rmt",
      host: { kind: "level", id: "l1" },
      level: "l1",
      location: { kind: "line", start: { x: 2000, y: 2000 }, end: { x: 2000, y: 2000 } },
      parameters: { number: "101", name: "Lobby" },
    });

    const grab = grabAt(model, { x: 2000, y: 2000 }, 100);
    expect(grab).toEqual({ kind: "roomTag", elementId: "rm1" });
    const dragRes = dragRoomTag(model, { kind: "roomTag", elementId: "rm1" }, { x: 3200, y: 2500 });
    expect("refused" in dragRes).toBe(false);
    expect(model.element("rm1")?.parameters[ROOM_TAG_OFFSET_X_PARAMETER]).toBe(1200);
    expect(model.element("rm1")?.parameters[ROOM_TAG_OFFSET_Y_PARAMETER]).toBe(500);

    const solved = regenerate(model);
    expect(solved.entities.some((e) => e.id === "rm1:tagLeader" && e.type === "line")).toBe(true);
    const tag = solved.entities.find((e) => e.id === "rm1:tag" && e.type === "text");
    expect(tag && tag.type === "text" ? tag.at : null).toEqual({ x: 3200, y: 2500 });
  });

  it("applies hip, gable, shed, and flat roof presets without skeleton conflicts", () => {
    const model = buildTestModel();
    model.addElement({
      id: "rf1",
      category: "roof",
      typeId: "rt",
      host: { kind: "level", id: "l1" },
      level: "l1",
      location: {
        kind: "boundary",
        points: [
          { x: 0, y: 0 },
          { x: 10000, y: 0 },
          { x: 10000, y: 6000 },
          { x: 0, y: 6000 },
        ],
      },
      parameters: {},
    });
    const roof = model.element("rf1")!;
    for (const preset of ROOF_PRESETS) {
      expect(applyRoofPreset(model, roof, preset)).toBe(true);
      const solved = resolveRoof(model, roof);
      expect("refusal" in solved).toBe(false);
      if (!("refusal" in solved)) {
        expect(isConflict(solved.skeleton)).toBe(false);
      }
    }
  });

  it("attaches/detaches walls to a gable roof and adds roof trim on every eave edge", () => {
    const model = buildTestModel();
    model.addElement({
      id: "w1",
      category: "wall",
      typeId: "wt",
      host: { kind: "level", id: "l1" },
      level: "l1",
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 0, y: 6000 } },
      parameters: { height: 2400 },
    });
    model.addElement({
      id: "rf1",
      category: "roof",
      typeId: "rt",
      host: { kind: "level", id: "l1" },
      level: "l1",
      location: {
        kind: "boundary",
        points: [
          { x: 0, y: 0 },
          { x: 10000, y: 0 },
          { x: 10000, y: 6000 },
          { x: 0, y: 6000 },
        ],
      },
      parameters: {},
    });
    const roof = model.element("rf1")!;
    applyRoofPreset(model, roof, "gable", 30);

    expect(attachWallsToRoof(model, ["w1"], "rf1")).toBe(1);
    expect(model.element("w1")?.parameters[ATTACHED_ROOF_PARAMETER]).toBe("rf1");

    const fasciaAdded = addRoofTrimAllEdges(model, roof, "fascia");
    expect(fasciaAdded).toBe(4);
    // Idempotent second call
    expect(addRoofTrimAllEdges(model, roof, "fascia")).toBe(0);
    expect(addRoofTrimAllEdges(model, roof, "gutter")).toBe(4);

    expect(detachWallsFromRoof(model, ["w1"])).toBe(1);
    expect(model.element("w1")?.parameters[ATTACHED_ROOF_PARAMETER]).toBeUndefined();
  });

  it("renders and triggers flip hand/swing, roof presets, add fascia, and room tag reset in BimElementInspector", () => {
    const model = buildTestModel();
    model.addElement({
      id: "w1",
      category: "wall",
      typeId: "wt",
      host: { kind: "level", id: "l1" },
      level: "l1",
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 6000, y: 0 } },
      parameters: { height: 2800 },
    });
    model.addElement({
      id: "d1",
      category: "door",
      typeId: "dt",
      host: { kind: "element", id: "w1" },
      level: "l1",
      parameters: { [DISTANCE_PARAMETER]: 3000 },
    });
    model.addElement({
      id: "rf1",
      category: "roof",
      typeId: "rt",
      host: { kind: "level", id: "l1" },
      level: "l1",
      location: {
        kind: "boundary",
        points: [
          { x: 0, y: 0 },
          { x: 8000, y: 0 },
          { x: 8000, y: 5000 },
          { x: 0, y: 5000 },
        ],
      },
      parameters: {},
    });
    model.addElement({
      id: "rm1",
      category: "room",
      typeId: "rmt",
      host: { kind: "level", id: "l1" },
      level: "l1",
      location: { kind: "line", start: { x: 3000, y: 2000 }, end: { x: 3000, y: 2000 } },
      parameters: { number: "101", name: "Studio", [ROOM_TAG_OFFSET_X_PARAMETER]: 600, [ROOM_TAG_OFFSET_Y_PARAMETER]: 400 },
    });

    const drawing = new Drawing("d-insp", "Insp");
    setBimState(drawing, model);
    syncEmitted(drawing, model, "Init");

    // Select door -> flip hand & swing
    const doorEnt = [...drawing.modelSpace().all()].find((e) => e.generatedBy === "element:d1")!;
    drawing.setSelection([doorEnt.id]);
    let el = mountInspector(drawing);
    act(() => {
      (el.querySelector('[data-testid="bim-flip-hand"]') as HTMLButtonElement).click();
      (el.querySelector('[data-testid="bim-flip-swing"]') as HTMLButtonElement).click();
    });
    expect(model.element("d1")?.parameters[FLIP_HAND_PARAMETER]).toBe(true);
    expect(model.element("d1")?.parameters[FLIP_FACING_PARAMETER]).toBe(true);
    act(() => root?.unmount());
    host?.remove();

    // Select roof -> apply gable preset & add fascia
    const roofEnt = [...drawing.modelSpace().all()].find((e) => e.generatedBy === "element:rf1")!;
    drawing.setSelection([roofEnt.id]);
    el = mountInspector(drawing);
    act(() => {
      (el.querySelector('[data-testid="bim-roof-preset-gable"]') as HTMLButtonElement).click();
      (el.querySelector('[data-testid="bim-roof-add-fascia"]') as HTMLButtonElement).click();
    });
    expect(model.elementsOfCategory("roofTrim").length).toBe(4);
    act(() => root?.unmount());
    host?.remove();

    // Select room -> reset tag offset
    const roomEnt = [...drawing.modelSpace().all()].find((e) => e.generatedBy === "element:rm1")!;
    drawing.setSelection([roomEnt.id]);
    el = mountInspector(drawing);
    act(() => {
      (el.querySelector('[data-testid="bim-room-reset-tag"]') as HTMLButtonElement).click();
    });
    expect(model.element("rm1")?.parameters[ROOM_TAG_OFFSET_X_PARAMETER]).toBeUndefined();
    expect(model.element("rm1")?.parameters[ROOM_TAG_OFFSET_Y_PARAMETER]).toBeUndefined();
  });
});
