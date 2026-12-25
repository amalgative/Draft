/**
 * End-to-end verification of BIM Ergonomics & Fidelity Tracks 1–5:
 * 1. Live Placement Options Bar state & ghost geometry (wall bands, snapped door/window swings, flip cycling)
 * 2. Visual Type & Composite Assembly thermal metrics, duplication, layer editing, and Visual Family Editor
 * 3. Live Section/Elevation vertical Level & Height grips + 3D/2D BIM context hooks
 * 4. 3D architectural geometry fidelity (4-sided window frames/mullions/transoms, door casing/threshold/handles, composite wall skins)
 * 5. New BIM Project Setup Wizard + Copy Aligned to Selected Levels (including hosted opening remapping) + Underlay Level
 */

// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../../engine/scene/drawing";
import type { SolidEntity } from "../../engine/scene/entity";
import type { ElementModel } from "./model";
import { regenerate } from "./solve";
import { syncEmitted } from "./sync";
import { BIM_MATERIAL_IDS } from "./materials";
import { LAYERS_PARAMETER } from "./wallType";
import { DISTANCE_PARAMETER, HEIGHT_PARAMETER, SILL_PARAMETER, WIDTH_PARAMETER } from "./opening";
import {
  beginPlacementTool,
  computeBimPlacementGhost,
  cyclePlacementFlip,
  endPlacementTool,
  getPlacementOptions,
  updatePlacementOptions,
} from "../state/placementOptions";
import {
  computeAssemblyThermalMetrics,
  createStarterTypeForCategory,
  duplicateElementType,
  saveElementTypeAssembly,
} from "./assemblyEditor";
import {
  dragSectionHeight,
  dragSectionLevel,
  grabSectionAt,
  sectionGripsForSelection,
} from "./gesture";
import {
  applyBimProjectSetup,
  copyElementsToLevels,
  DEFAULT_BIM_PROJECT_SETUP,
  setViewUnderlayLevel,
} from "./multiStorey";
import { makeView } from "../views/view";
import { newBimModel, setBimState } from "../state/bimDocumentStore";
import { BimPlacementBar } from "../ui/BimPlacementBar";
import { BimAssemblyModal } from "../ui/BimAssemblyModal";
import { BimFamilyEditorModal } from "../ui/BimFamilyEditorModal";
import { NewBimWizardModal } from "../ui/NewBimWizardModal";

let mountedHost: HTMLDivElement | null = null;
let mountedRoot: Root | null = null;

function mountUi(node: React.ReactElement): HTMLDivElement {
  if (!mountedHost) {
    mountedHost = document.createElement("div");
    document.body.appendChild(mountedHost);
    mountedRoot = createRoot(mountedHost);
  }
  act(() => {
    mountedRoot!.render(node);
  });
  return mountedHost;
}

afterEach(() => {
  endPlacementTool();
  if (mountedRoot) {
    act(() => {
      mountedRoot!.unmount();
    });
    mountedRoot = null;
  }
  if (mountedHost) {
    mountedHost.remove();
    mountedHost = null;
  }
});

function makeTestBim(): { drawing: Drawing; model: ElementModel } {
  const drawing = new Drawing("d-test", "BIM Test");
  const model = newBimModel();
  model.addLevel({ id: "l1", name: "Level 1", elevation: 0, story: true, generatesPlan: true });
  model.addLevel({ id: "l2", name: "Level 2", elevation: 3200, story: true, generatesPlan: true });
  const v1 = makeView("v1", "Level 1 Plan", "plan", "l1");
  model.addView(v1);
  model.setActiveView(v1.id);
  setBimState(drawing, model);
  return { drawing, model };
}

describe("BIM Ergonomics & Fidelity (Tracks 1–5)", () => {
  it("Track 1: computes live wall band & snapped door/window ghost previews with flip cycling", () => {
    const { drawing, model } = makeTestBim();
    const wallType = createStarterTypeForCategory(model, "wall", "Ext 250");
    saveElementTypeAssembly(model, wallType.id, {
      name: "Ext 250",
      layers: [
        { material: BIM_MATERIAL_IDS.wallMasonry, thickness: 100, function: "finish", priority: 5 },
        { material: BIM_MATERIAL_IDS.concrete, thickness: 150, function: "structure", priority: 1 },
      ],
    });
    model.addElement({
      id: "w1",
      category: "wall",
      typeId: wallType.id,
      host: { kind: "level", id: "l1" },
      level: "l1",
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 6000, y: 0 } },
      parameters: {},
    });

    beginPlacementTool("wall", model);
    const wallGhost = computeBimPlacementGhost(
      model,
      getPlacementOptions(),
      { x: 4000, y: 0 },
      { x: 0, y: 0 },
    );
    expect(wallGhost).not.toBeNull();
    expect(wallGhost!.polygons).toHaveLength(1);
    expect(wallGhost!.labels[0]!.text).toContain("4000 mm");

    const host = mountUi(<BimPlacementBar drawing={drawing} />);
    expect(host.querySelector('[data-testid="bim-placement-bar"]')).not.toBeNull();

    act(() => {
      beginPlacementTool("door", model, { widthMm: 900, openingHeightMm: 2100 });
    });
    const doorGhost = computeBimPlacementGhost(model, getPlacementOptions(), { x: 2500, y: 50 }, null);
    expect(doorGhost).not.toBeNull();
    expect(doorGhost!.arcs).toHaveLength(1);
    expect(doorGhost!.labels.length).toBeGreaterThanOrEqual(2);

    const beforeFlip = { hand: getPlacementOptions().flipHand, facing: getPlacementOptions().flipFacing };
    let flipped = false;
    act(() => {
      flipped = cyclePlacementFlip();
    });
    expect(flipped).toBe(true);
    const afterFlip = { hand: getPlacementOptions().flipHand, facing: getPlacementOptions().flipFacing };
    expect(afterFlip.hand !== beforeFlip.hand || afterFlip.facing !== beforeFlip.facing).toBe(true);
    act(() => {
      updatePlacementOptions({ chain: false });
    });
    expect(getPlacementOptions().chain).toBe(false);
  });

  it("Track 2: calculates composite thermal R/U values, duplicates types, and renders Assembly & Family modals", () => {
    const { drawing, model } = makeTestBim();
    const wallType = createStarterTypeForCategory(model, "wall", "Insulated Wall");
    const layers = [
      { material: BIM_MATERIAL_IDS.wallMasonry, thickness: 100, function: "finish" as const, priority: 5 },
      { material: "insulation", thickness: 100, function: "thermal" as const, priority: 3 },
      { material: BIM_MATERIAL_IDS.concrete, thickness: 150, function: "structure" as const, priority: 1 },
      { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 15, function: "finish" as const, priority: 5 },
    ];
    const metrics = computeAssemblyThermalMetrics(layers);
    expect(metrics.totalThicknessMm).toBe(365);
    expect(metrics.coreThicknessMm).toBe(150);
    expect(metrics.rValue).toBeGreaterThan(2.5);
    expect(metrics.uValue).toBeLessThan(0.4);

    saveElementTypeAssembly(model, wallType.id, { name: "Brick Cavity 365", layers, fireRatingHours: 2 });
    const dup = duplicateElementType(model, wallType.id, "Brick Cavity 365 (2)");
    expect(dup).not.toBeNull();
    expect(model.type(dup!.id)?.values.thickness).toBe(365);

    mountUi(
      <BimAssemblyModal open drawing={drawing} initialCategory="wall" initialTypeId={wallType.id} onClose={() => {}} />,
    );
    expect(document.body.querySelector('[data-testid="bim-assembly-modal"]')).not.toBeNull();
    expect(document.body.querySelector('[data-testid="bim-assembly-metrics"]')?.textContent).toContain("365");

    mountUi(<BimFamilyEditorModal open drawing={drawing} onClose={() => {}} />);
    expect(document.body.querySelector('[data-testid="bim-family-editor-modal"]')).not.toBeNull();
    const addCylBtn = document.body.querySelector('[data-testid="bim-family-add-cyl"]') as HTMLButtonElement;
    const saveBtn = document.body.querySelector('[data-testid="bim-family-save-btn"]') as HTMLButtonElement;
    act(() => {
      addCylBtn.click();
    });
    act(() => {
      saveBtn.click();
    });
    expect(model.customFamilies().length).toBeGreaterThanOrEqual(1);
  });

  it("Track 3: supports live vertical Level & Element Height grips inside section/elevation views", () => {
    const { drawing, model } = makeTestBim();
    const wType = createStarterTypeForCategory(model, "wall", "Wall 200");
    const winType = createStarterTypeForCategory(model, "window", "Window 1500x1400");
    model.addElement({
      id: "w1",
      category: "wall",
      typeId: wType.id,
      host: { kind: "level", id: "l1" },
      level: "l1",
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 5000, y: 0 } },
      parameters: { height: 3000 },
    });
    model.addElement({
      id: "win1",
      category: "window",
      typeId: winType.id,
      host: { kind: "element", id: "w1" },
      level: "l1",
      parameters: { [DISTANCE_PARAMETER]: 2500, [WIDTH_PARAMETER]: 1500, [SILL_PARAMETER]: 900, [HEIGHT_PARAMETER]: 1400 },
    });
    const sec = makeView("sec1", "South Elev", "elevation");
    sec.elevationDirection = "south";
    model.addView(sec);
    model.setActiveView(sec.id);
    syncEmitted(drawing, model, "Sync Section");

    const ents = [...drawing.modelSpace().all()];
    const grips = sectionGripsForSelection(model, ents, new Set(["w1", "win1"]));
    const l2Grip = grips.find((g) => g.kind === "sectionLevel" && g.elementId === "l2");
    expect(l2Grip).toBeDefined();

    const lvlGrab = grabSectionAt(model, ents, new Set(["w1"]), l2Grip!.point, 200);
    expect(lvlGrab?.kind).toBe("sectionLevel");
    const lvlRes = dragSectionLevel(model, { kind: "sectionLevel", elementId: "l2" }, { x: 0, y: 3600 });
    expect("feedback" in lvlRes).toBe(true);
    expect(model.level("l2")?.elevation).toBe(3600);

    const wallRes = dragSectionHeight(model, { kind: "sectionHeight", elementId: "w1", edge: "top" }, { x: 0, y: 3400 });
    expect("feedback" in wallRes).toBe(true);
    expect(model.element("w1")?.parameters.height).toBe(3400);

    const sillRes = dragSectionHeight(model, { kind: "sectionHeight", elementId: "win1", edge: "sill" }, { x: 0, y: 1100 });
    expect("feedback" in sillRes).toBe(true);
    expect(model.element("win1")?.parameters[SILL_PARAMETER]).toBe(1100);
  });

  it("Track 4: emits detailed 3D window frames/mullions/transoms, door casing/handles, and composite wall finish skins", () => {
    const { model } = makeTestBim();
    model.addType({
      id: "wt-comp",
      category: "wall",
      name: "Exterior Brick + Gypsum",
      parameters: [{ name: LAYERS_PARAMETER, kind: "text", binding: "type" }],
      values: {
        [LAYERS_PARAMETER]: JSON.stringify([
          { material: BIM_MATERIAL_IDS.wallMasonry, thickness: 100, function: "finish", priority: 5 },
          { material: BIM_MATERIAL_IDS.concrete, thickness: 150, function: "structure", priority: 1 },
          { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 20, function: "finish", priority: 5 },
        ]),
        thickness: 270,
      },
    });
    const dType = createStarterTypeForCategory(model, "door", "Entry Door");
    const winType = createStarterTypeForCategory(model, "window", "Tall Wide Window");
    model.addElement({
      id: "wComp",
      category: "wall",
      typeId: "wt-comp",
      host: { kind: "level", id: "l1" },
      level: "l1",
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 8000, y: 0 } },
      parameters: {},
    });
    model.addElement({
      id: "d1",
      category: "door",
      typeId: dType.id,
      host: { kind: "element", id: "wComp" },
      level: "l1",
      parameters: { [DISTANCE_PARAMETER]: 1500, [WIDTH_PARAMETER]: 950, [HEIGHT_PARAMETER]: 2150 },
    });
    model.addElement({
      id: "winBig",
      category: "window",
      typeId: winType.id,
      host: { kind: "element", id: "wComp" },
      level: "l1",
      parameters: { [DISTANCE_PARAMETER]: 5000, [WIDTH_PARAMETER]: 1600, [HEIGHT_PARAMETER]: 1600, [SILL_PARAMETER]: 800 },
    });

    const regen = regenerate(model);
    const solids = regen.entities.filter((e): e is SolidEntity => e.type === "solid");
    const ids = new Set(solids.map((s) => s.id));

    expect(ids.has("d1:frameLeft")).toBe(true);
    expect(ids.has("d1:frameRight")).toBe(true);
    expect(ids.has("d1:frameHead")).toBe(true);
    expect(ids.has("d1:threshold")).toBe(true);
    expect(ids.has("d1:leaf3d")).toBe(true);
    expect(ids.has("d1:handleExt")).toBe(true);
    expect(ids.has("d1:handleInt")).toBe(true);

    expect(ids.has("winBig:glazing3d")).toBe(true);
    expect(ids.has("winBig:frameSill")).toBe(true);
    expect(ids.has("winBig:frameHead")).toBe(true);
    expect(ids.has("winBig:frameLeft")).toBe(true);
    expect(ids.has("winBig:frameRight")).toBe(true);
    expect(ids.has("winBig:mullionCenter")).toBe(true);
    expect(ids.has("winBig:transomMid")).toBe(true);

    const extSkin = solids.find((s) => s.id.startsWith("wComp:extSkin."));
    const intSkin = solids.find((s) => s.id.startsWith("wComp:intSkin."));
    expect(extSkin?.material).toBe(BIM_MATERIAL_IDS.wallMasonry);
    expect(intSkin?.material).toBe(BIM_MATERIAL_IDS.wallGypsum);
  });

  it("Track 5: runs New BIM Project Setup Wizard, copies walls+openings aligned to multiple levels, and sets underlay", () => {
    const { drawing, model } = makeTestBim();
    const setup = applyBimProjectSetup(model, {
      ...DEFAULT_BIM_PROJECT_SETUP,
      stories: 3,
      basementEnabled: true,
      gridXCount: 3,
      gridYCount: 2,
    });
    expect(setup.levelIds.length).toBe(5);
    expect(setup.gridIds.length).toBe(5);
    expect(model.views().some((v) => v.type === "elevation")).toBe(true);
    expect(model.views().some((v) => v.type === "section")).toBe(true);

    const l1 = model.levels().find((l) => l.name === "Level 1")!;
    const l2 = model.levels().find((l) => l.name === "Level 2")!;
    const l3 = model.levels().find((l) => l.name === "Level 3")!;
    const wallType = model.types().find((t) => t.category === "wall")!;
    const doorType = model.types().find((t) => t.category === "door")!;

    model.addElement({
      id: "wBase",
      category: "wall",
      typeId: wallType.id,
      host: { kind: "level", id: l1.id },
      level: l1.id,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 6000, y: 0 } },
      parameters: {},
    });
    model.addElement({
      id: "dBase",
      category: "door",
      typeId: doorType.id,
      host: { kind: "element", id: "wBase" },
      level: l1.id,
      parameters: { [DISTANCE_PARAMETER]: 2000, [WIDTH_PARAMETER]: 900 },
    });

    const copied = copyElementsToLevels(model, ["wBase"], [l2.id, l3.id]);
    expect(copied.copiedCount).toBe(4);
    const l2Door = model.elements().find((e) => e.category === "door" && e.level === l2.id);
    expect(l2Door).toBeDefined();
    expect(l2Door!.host.kind).toBe("element");
    if (l2Door!.host.kind === "element") {
      expect(l2Door!.host.id).not.toBe("wBase");
      expect(model.element(l2Door!.host.id)?.level).toBe(l2.id);
    }

    const l2Plan = model.views().find((v) => v.type === "plan" && v.level === l2.id)!;
    setViewUnderlayLevel(model, l2Plan.id, l1.id);
    expect(model.view(l2Plan.id)?.underlayLevelId).toBe(l1.id);

    mountUi(<NewBimWizardModal open drawing={drawing} onClose={() => {}} />);
    expect(document.body.querySelector('[data-testid="bim-project-wizard-modal"]')).not.toBeNull();
  });
});
