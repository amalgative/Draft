// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../../engine/scene/drawing";
import { ElementModel } from "./model";
import { IdMinter } from "./ids";
import {
  BIM_FAMILY_CATALOG,
  collectComponentSchedule,
  familiesByDiscipline,
  FAMILY_DISCIPLINES,
  FAMILY_ROTATION_PARAMETER,
  placeFamilyComponent,
  rotateComponent,
} from "./family";
import { regenerate } from "./solve";
import { syncEmitted } from "./sync";
import { DESIGN_OPTION_PARAMETER } from "./designOption";
import { PHASE_CREATED_PARAMETER, PHASE_DEMOLISHED_PARAMETER } from "./phase";
import { LAYERS_PARAMETER, writeLayers } from "./wallType";
import { makeView, viewRefusal } from "../views/view";
import { resolveView } from "../views/query";
import { CD_MARKERS_OWNER, createCalloutView, emitCdPlanMarkers, resolveSheetRef } from "../views/cdMarkers";
import {
  emitDoorWindowLegend,
  emitWallAssemblyLegend,
  OPENING_LEGEND_OWNER,
  WALL_LEGEND_OWNER,
} from "../views/legends";
import { makeSheet } from "../views/sheet";
import { fromDocument, ModelDocumentSchema, toDocument, totalDrops } from "../io/ambd";
import { exportModelToIfc4 } from "../io/ifcExport";
import { importIfcToBim } from "../io/ifcToBim";
import { setBimState } from "../state/bimDocumentStore";
import { BimFamiliesPanel } from "../ui/BimFamiliesPanel";
import { BimElementInspector } from "../ui/BimElementInspector";
import { BimViewsPanel } from "../ui/BimViewsPanel";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
});

function mount(node: React.ReactElement): HTMLDivElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(node);
  });
  return host;
}

function makeModel(prefix = "p24"): { model: ElementModel; levelId: string } {
  const model = new ElementModel(new IdMinter(prefix));
  const levelId = model.mint();
  model.addLevel({ id: levelId, name: "Level 1", elevation: 0, story: true, generatesPlan: true });
  return { model, levelId };
}

describe("Track 1 Phase 2 — Parametric Family Library", () => {
  it("provides 16 families across 5 disciplines, emits 2D+3D, rotates, and schedules", () => {
    expect(BIM_FAMILY_CATALOG.length).toBe(16);
    expect(FAMILY_DISCIPLINES.length).toBe(5);
    expect(familiesByDiscipline("plumbing").length).toBe(4);
    expect(familiesByDiscipline("casework").length).toBe(3);
    expect(familiesByDiscipline("furniture").length).toBe(4);
    expect(familiesByDiscipline("lighting").length).toBe(3);
    expect(familiesByDiscipline("equipment").length).toBe(2);

    const { model } = makeModel("fam1");
    const placed = placeFamilyComponent(model, "sofa-3seat", { x: 1000, y: 2000 });
    expect("refused" in placed).toBe(false);
    if ("refused" in placed) return;

    const placedLight = placeFamilyComponent(model, "recessed-downlight", { x: 500, y: 500 });
    expect("refused" in placedLight).toBe(false);

    const regen = regenerate(model);
    const sofaEnts = regen.entities.filter((e) => e.generatedBy === `element:${placed.element.id}`);
    expect(sofaEnts.some((e) => e.type === "line")).toBe(true);
    expect(sofaEnts.some((e) => e.type === "solid")).toBe(true);

    expect(rotateComponent(placed.element, 90)).toBe(90);
    expect(rotateComponent(placed.element, 270)).toBe(0);
    expect(placed.element.parameters[FAMILY_ROTATION_PARAMETER]).toBe(0);

    const sched = collectComponentSchedule(model);
    expect(sched.length).toBe(2);
    expect(sched.find((r) => r.familyId === "sofa-3seat")?.count).toBe(1);
    expect(sched.find((r) => r.familyId === "recessed-downlight")?.count).toBe(1);
  });

  it("mounts BimFamiliesPanel and places a component, then rotates via BimElementInspector", () => {
    const drawing = new Drawing("dfam", "Families");
    const { model } = makeModel("famui");
    setBimState(drawing, model);

    const el = mount(<BimFamiliesPanel drawing={drawing} />);
    const btn = el.querySelector<HTMLButtonElement>('[data-testid="bim-family-place-wc-floor"]');
    expect(btn).not.toBeNull();
    act(() => btn!.click());

    const comps = model.elementsOfCategory("genericModel");
    expect(comps).toHaveLength(1);
    const compId = comps[0]!.id;

    // Select one emitted entity and mount inspector
    const emitted = [...drawing.modelSpace().all()].find((e) => e.generatedBy === `element:${compId}`);
    expect(emitted).toBeDefined();
    drawing.setSelection(new Set([emitted!.id]));

    act(() => root!.unmount());
    host!.remove();
    const insp = mount(<BimElementInspector drawing={drawing} />);
    const rotBtn = insp.querySelector<HTMLButtonElement>('[data-testid="bim-component-rotate"]');
    expect(rotBtn).not.toBeNull();
    act(() => rotBtn!.click());
    expect(model.element(compId)?.parameters[FAMILY_ROTATION_PARAMETER]).toBe(90);
  });
});

describe("Track 1 Phase 3 — Live CD Callouts, Markers & Auto Legends", () => {
  it("creates callout views with crop-box filtering, live sheetRef markers, and auto legends", () => {
    const { model, levelId } = makeModel("cd01");
    const wt = model.mint();
    model.addType({
      id: wt,
      category: "wall",
      name: "Exterior Masonry",
      parameters: [],
      values: {
        thickness: 300,
        [LAYERS_PARAMETER]: writeLayers([
          { material: "Brick", thickness: 100, function: "finish" },
          { material: "Concrete", thickness: 200, function: "structure" },
        ]),
      },
    });
    const dt = model.mint();
    model.addType({
      id: dt,
      category: "door",
      name: "Single Door",
      parameters: [],
      values: { width: 900, height: 2100 },
    });
    const wIn = model.mint();
    model.addElement({
      id: wIn,
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: levelId },
      level: levelId,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 2500, y: 0 } },
      parameters: { height: 2800 },
    });
    const wOut = model.mint();
    model.addElement({
      id: wOut,
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: levelId },
      level: levelId,
      location: { kind: "line", start: { x: 9000, y: 9000 }, end: { x: 12000, y: 9000 } },
      parameters: { height: 2800 },
    });
    model.addElement({
      id: model.mint(),
      category: "door",
      typeId: dt,
      host: { kind: "element", id: wIn },
      level: levelId,
      parameters: { distance: 1200 },
    });

    const plan = makeView(model.mint(), "L1 Plan", "plan", levelId);
    model.addView(plan);
    const callout = createCalloutView(model, plan, "Entry Callout", {
      minX: -500,
      minY: -500,
      maxX: 3000,
      maxY: 1500,
    });
    expect(viewRefusal(callout)).toBeNull();
    expect(callout.detailLevel).toBe("fine");
    expect(callout.scale).toBe(20);

    const resolved = resolveView(model, callout, [], viewRefusal(callout));
    expect(resolved.elements.some((e) => e.id === wIn)).toBe(true);
    expect(resolved.elements.some((e) => e.id === wOut)).toBe(false);

    // Place callout on sheet A102 -> live marker bubble resolves A102
    const sheet = makeSheet(model.mint(), "A102", "Enlarged Details");
    sheet.viewports.push({ id: model.mint(), viewId: callout.id, at: { x: 200, y: 200 }, showTitle: true });
    model.addSheet(sheet);
    expect(resolveSheetRef(model, callout.id)).toEqual({ sheetNumber: "A102", viewportIndex: 1 });

    const markers = emitCdPlanMarkers(model, plan);
    expect(markers.length).toBeGreaterThan(0);
    expect(markers.every((e) => e.generatedBy === CD_MARKERS_OWNER)).toBe(true);
    expect(markers.some((e) => e.type === "text" && e.content === "A102")).toBe(true);

    // Verify syncEmitted cleans up CD markers when switching from plan to callout
    const drawing = new Drawing("dcd", "CD");
    model.setActiveView(plan.id);
    syncEmitted(drawing, model, "Plan View");
    expect([...drawing.modelSpace().all()].some((e) => e.generatedBy === CD_MARKERS_OWNER)).toBe(true);
    model.setActiveView(callout.id);
    syncEmitted(drawing, model, "Callout View");
    expect([...drawing.modelSpace().all()].some((e) => e.generatedBy === CD_MARKERS_OWNER)).toBe(false);

    // Auto legends
    const openLeg = emitDoorWindowLegend(model, { x: 0, y: -4000 });
    expect(openLeg.length).toBeGreaterThan(0);
    expect(openLeg.every((e) => e.generatedBy === OPENING_LEGEND_OWNER)).toBe(true);

    const wallLeg = emitWallAssemblyLegend(model, { x: 0, y: -8000 });
    expect(wallLeg.length).toBeGreaterThan(0);
    expect(wallLeg.every((e) => e.generatedBy === WALL_LEGEND_OWNER)).toBe(true);
  });
});

describe("Track 1 Phase 4 — Design Options, Phasing UI & IFC4 Import Parity", () => {
  it("filters elements by design options, persists in .ambd, and accepts primary option", () => {
    const { model, levelId } = makeModel("opt1");
    const wt = model.mint();
    model.addType({ id: wt, category: "wall", name: "Wall", parameters: [], values: { thickness: 200 } });

    const setId = model.mint();
    const optA = model.mint();
    const optB = model.mint();
    model.addDesignOptionSet({
      id: setId,
      name: "Facade Study",
      primaryOptionId: optA,
      options: [
        { id: optA, name: "Option A" },
        { id: optB, name: "Option B" },
      ],
    });

    const wMain = model.mint();
    model.addElement({
      id: wMain,
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: levelId },
      level: levelId,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } },
      parameters: {},
    });
    const wA = model.mint();
    model.addElement({
      id: wA,
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: levelId },
      level: levelId,
      location: { kind: "line", start: { x: 0, y: 3000 }, end: { x: 4000, y: 3000 } },
      parameters: { [DESIGN_OPTION_PARAMETER]: optA },
    });
    const wB = model.mint();
    model.addElement({
      id: wB,
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: levelId },
      level: levelId,
      location: { kind: "line", start: { x: 0, y: 6000 }, end: { x: 4000, y: 6000 } },
      parameters: { [DESIGN_OPTION_PARAMETER]: optB },
    });

    const plan = makeView(model.mint(), "L1 Plan", "plan", levelId);
    model.addView(plan);

    const viewA = resolveView(model, plan, [], null);
    expect(viewA.elements.map((e) => e.id).sort()).toEqual([wA, wMain].sort());

    model.setActiveDesignOption(setId, optB);
    const viewB = resolveView(model, plan, [], null);
    expect(viewB.elements.map((e) => e.id).sort()).toEqual([wB, wMain].sort());

    // Round-trip through .ambd
    const doc = JSON.parse(JSON.stringify(toDocument(model, "Options")));
    const parsed = ModelDocumentSchema.safeParse(doc);
    expect(parsed.success).toBe(true);
    const reopened = fromDocument(parsed.data!);
    expect(totalDrops(reopened.drops)).toBe(0);
    expect(reopened.model.designOptionSets()).toHaveLength(1);

    // Backward compatibility when designOptionSets is missing
    delete doc.designOptionSets;
    const legacyParsed = ModelDocumentSchema.safeParse(doc);
    expect(legacyParsed.success).toBe(true);
    expect(fromDocument(legacyParsed.data!).model.designOptionSets()).toEqual([]);

    // Accept primary promotes Option A to Main Model and removes Option B
    const accepted = model.acceptPrimaryDesignOption(setId);
    expect(accepted).toEqual({ promoted: 1, removed: 1 });
    expect(model.designOptionSets()).toHaveLength(0);
    expect(model.element(wA)?.parameters[DESIGN_OPTION_PARAMETER]).toBeUndefined();
    expect(model.element(wB)).toBeUndefined();
  });

  it("renders CD, Phasing, and Design Options sections in BimViewsPanel and phasing in BimElementInspector", () => {
    const drawing = new Drawing("dph", "Phasing");
    const { model, levelId } = makeModel("phui");
    const plan = makeView(model.mint(), "L1", "plan", levelId);
    model.addView(plan);
    model.setActiveView(plan.id);
    const wt = model.mint();
    model.addType({ id: wt, category: "wall", name: "Wall", parameters: [], values: { thickness: 200 } });
    const wallId = model.mint();
    model.addElement({
      id: wallId,
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: levelId },
      level: levelId,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } },
      parameters: { [PHASE_CREATED_PARAMETER]: "p1", [PHASE_DEMOLISHED_PARAMETER]: "p2" },
    });
    setBimState(drawing, model);
    syncEmitted(drawing, model, "Init");

    const viewsEl = mount(<BimViewsPanel drawing={drawing} />);
    expect(viewsEl.querySelector('[data-testid="bim-cd-section"]')).not.toBeNull();
    expect(viewsEl.querySelector('[data-testid="bim-phasing-section"]')).not.toBeNull();
    expect(viewsEl.querySelector('[data-testid="bim-options-section"]')).not.toBeNull();

    act(() => viewsEl.querySelector<HTMLButtonElement>('[data-testid="bim-phase-add"]')!.click());
    expect(model.phases()).toHaveLength(1);

    act(() => viewsEl.querySelector<HTMLButtonElement>('[data-testid="bim-option-set-add"]')!.click());
    expect(model.designOptionSets()).toHaveLength(1);
  });

  it("round-trips hosted IFCDOOR/IFCWINDOW and Pset_*Common metadata through IFC4 export/import", async () => {
    const { model, levelId } = makeModel("ifcsrc");
    const wt = model.mint();
    model.addType({ id: wt, category: "wall", name: "Fire Wall", parameters: [], values: { thickness: 200 } });
    const dt = model.mint();
    model.addType({ id: dt, category: "door", name: "Door 900", parameters: [], values: { width: 900, height: 2100 } });
    const wint = model.mint();
    model.addType({ id: wint, category: "window", name: "Win 1200", parameters: [], values: { width: 1200, height: 1200 } });

    const wId = model.mint();
    model.addElement({
      id: wId,
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: levelId },
      level: levelId,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 6000, y: 0 } },
      parameters: { height: 3000, fireRating: "2HR", isExternal: true },
    });
    model.addElement({
      id: model.mint(),
      category: "door",
      typeId: dt,
      host: { kind: "element", id: wId },
      level: levelId,
      parameters: { distance: 1500, width: 900, height: 2100, sillHeight: 0 },
    });
    model.addElement({
      id: model.mint(),
      category: "window",
      typeId: wint,
      host: { kind: "element", id: wId },
      level: levelId,
      parameters: { distance: 4200, width: 1200, height: 1200, sillHeight: 900 },
    });

    model.project.name = "IFC Roundtrip";
    const exported = exportModelToIfc4(model);
    expect(exported.step).toContain("IFCRELVOIDSELEMENT");
    expect(exported.step).toContain("IFCRELFILLSELEMENT");

    const target = new ElementModel(new IdMinter("ifcdst"));
    const res = await importIfcToBim(target, exported.step);
    expect(res.refusal).toBeUndefined();

    const walls = target.elementsOfCategory("wall");
    expect(walls.length).toBe(1);
    expect(walls[0]!.parameters["isExternal"]).toBe(true);
    expect(walls[0]!.parameters["fireRating"]).toBe("2HR");

    const doors = target.elementsOfCategory("door");
    const windows = target.elementsOfCategory("window");
    expect(doors.length).toBe(1);
    expect(windows.length).toBe(1);
    expect(doors[0]!.host).toEqual({ kind: "element", id: walls[0]!.id });
    expect(windows[0]!.host).toEqual({ kind: "element", id: walls[0]!.id });
    expect(Number(doors[0]!.parameters["distance"])).toBeCloseTo(1500, -1);
    expect(Number(windows[0]!.parameters["distance"])).toBeCloseTo(4200, -1);
  });
});
