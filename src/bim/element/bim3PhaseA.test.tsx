// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Drawing } from "../../engine/scene/drawing";
import { ElementModel } from "./model";
import { IdMinter } from "./ids";
import {
  mergeProjectParameters,
  parseProjectParameters,
  resolveProjectParamValue,
  serializeProjectParameters,
  setProjectParamValue,
  type ProjectParameterDef,
} from "./projectParam";
import {
  alignBimElement,
  matchBimProperties,
  splitWallAtPoint,
  trimWallsToCorner,
  updateLevelElevation,
} from "./directEdit";
import { fromDocument, toDocument } from "../io/ambd";
import { exportModelToIfc4 } from "../io/ifcExport";
import { makeView } from "../views/view";
import { projectBimSectionOrElevation } from "../views/sectionView";
import { editScheduleCell, makeSchedule, scheduleRows } from "../views/schedule";
import { syncEmitted } from "./sync";
import { elementOfEmitted } from "./solve";
import { setBimState } from "../state/bimDocumentStore";
import { BimElementInspector } from "../ui/BimElementInspector";
import { BimSchedulesPanel } from "../ui/BimSchedulesPanel";
import { BimViewsPanel } from "../ui/BimViewsPanel";
import { CommandSession } from "../../commands/session";

function mount(node: React.ReactElement): HTMLElement {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  act(() => root.render(node));
  return el;
}

describe("BIM 3.0 Phase A — Project Parameters (.amparam, .ambd, IFC4, Inspector & Schedules)", () => {
  it("serializes, parses, merges, resolves, persists in .ambd, schedules, and exports Pset_AmalgativeProject", () => {
    const defInst: ProjectParameterDef = {
      id: "pp-1",
      name: "AcousticZone",
      kind: "text",
      binding: "instance",
      categories: ["wall", "door"],
      defaultValue: "Standard",
    };
    const defType: ProjectParameterDef = {
      id: "pp-2",
      name: "STC_Rating",
      kind: "number",
      binding: "type",
      categories: ["wall"],
      defaultValue: 45,
    };

    const json = serializeProjectParameters([defInst, defType]);
    const parsed = parseProjectParameters(json);
    expect("parameters" in parsed).toBe(true);
    if (!("parameters" in parsed)) return;
    expect(parsed.parameters).toHaveLength(2);

    const merged = mergeProjectParameters([defInst], [
      { ...defInst, defaultValue: "Quiet" },
      defType,
    ]);
    expect(merged.added).toBe(1);
    expect(merged.updated).toBe(1);

    const model = new ElementModel(new IdMinter("p3a"));
    const l1 = model.mint();
    model.addLevel({ id: l1, name: "L1", elevation: 0, story: true, generatesPlan: true });
    const wt = model.mint();
    model.addType({ id: wt, category: "wall", name: "Interior Wall", parameters: [], values: { thickness: 150 } });
    const w1 = model.mint();
    model.addElement({
      id: w1,
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } },
      parameters: {},
    });
    model.addProjectParameter(defInst);
    model.addProjectParameter(defType);

    const wall = model.element(w1)!;
    expect(resolveProjectParamValue(model, wall, defInst)).toBe("Standard");
    expect(setProjectParamValue(model, wall, defInst, "Studio").ok).toBe(true);
    expect(setProjectParamValue(model, wall, defType, 55).ok).toBe(true);
    expect(resolveProjectParamValue(model, wall, defInst)).toBe("Studio");
    expect(resolveProjectParamValue(model, wall, defType)).toBe(55);

    // .ambd round-trip
    const dto = toDocument(model, "ParamModel");
    const restored = fromDocument(dto).model;
    expect(restored.projectParameters()).toHaveLength(2);
    expect(resolveProjectParamValue(restored, restored.element(w1)!, defInst)).toBe("Studio");

    // Bi-directional schedule read & edit
    const sched = makeSchedule("wall", ["type", "AcousticZone", "STC_Rating"]);
    const rows = scheduleRows(restored, sched, [restored.element(w1)!]).groups[0]!.rows;
    expect(rows[0]!.cells["AcousticZone"]).toBe("Studio");
    expect(rows[0]!.cells["STC_Rating"]).toBe(55);
    expect(editScheduleCell(restored, rows[0]!, "AcousticZone", "Library")).toEqual({ changed: 1 });
    expect(resolveProjectParamValue(restored, restored.element(w1)!, defInst)).toBe("Library");

    // IFC4 Pset_AmalgativeProject export
    const ifc = exportModelToIfc4(restored);
    expect(ifc.step).toContain("Pset_AmalgativeProject");
    expect(ifc.step).toContain("AcousticZone");
    expect(ifc.step).toContain("Library");
    expect(ifc.step).toContain("STC_Rating");
  });

  it("renders Project Parameters in Inspector and Schedules filter/sort/creator", () => {
    const drawing = new Drawing("d-p3a-ui", "Phase A UI");
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    const model = new ElementModel(new IdMinter("pui"));
    const l1 = model.mint();
    model.addLevel({ id: l1, name: "L1", elevation: 0, story: true, generatesPlan: true });
    const wt = model.mint();
    model.addType({ id: wt, category: "wall", name: "W1", parameters: [], values: { thickness: 200 } });
    const w1 = model.mint();
    model.addElement({
      id: w1,
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } },
      parameters: {},
    });
    model.addProjectParameter({
      id: "pp-ui",
      name: "SpecNote",
      kind: "text",
      binding: "instance",
      categories: ["wall"],
      defaultValue: "TBD",
    });

    setBimState(drawing, model);
    syncEmitted(drawing, model, "Init");
    const wallEnt = [...drawing.modelSpace().all()].find((e) => elementOfEmitted(e) === w1)!;
    drawing.setSelection([wallEnt.id]);

    const insp = mount(<BimElementInspector drawing={drawing} session={session} />);
    expect(insp.querySelector('[data-testid="bim-direct-edit-bar"]')).not.toBeNull();
    expect(insp.querySelector('[data-testid="bim-edit-split"]')).not.toBeNull();
    expect(insp.querySelector('[data-testid="bim-inspector-project-params"]')).not.toBeNull();

    const schedEl = mount(<BimSchedulesPanel drawing={drawing} />);
    expect(schedEl.querySelector('[data-testid="bim-schedule-filter"]')).not.toBeNull();
    expect(schedEl.querySelector('[data-testid="bim-project-params-bar"]')).not.toBeNull();

    const viewsEl = mount(<BimViewsPanel drawing={drawing} />);
    expect(viewsEl.querySelector('[data-testid="bim-levels-section"]')).not.toBeNull();
    expect(viewsEl.querySelector(`[data-testid="bim-level-elev-${l1}"]`)).not.toBeNull();
  });
});

describe("BIM 3.0 Phase A — Direct Edit Toolkit & Live Section Ownership", () => {
  it("trims walls to corner, splits walls while re-hosting openings, aligns, matches props, and updates level elevation", () => {
    const model = new ElementModel(new IdMinter("de1"));
    const l1 = model.mint();
    model.addLevel({ id: l1, name: "L1", elevation: 0, story: true, generatesPlan: true });
    const l2 = model.mint();
    model.addLevel({ id: l2, name: "L2", elevation: 3000, story: true, generatesPlan: true });
    const wt1 = model.mint();
    model.addType({ id: wt1, category: "wall", name: "Ext", parameters: [], values: { thickness: 200 } });
    const wt2 = model.mint();
    model.addType({ id: wt2, category: "wall", name: "Int", parameters: [], values: { thickness: 120 } });
    const dt = model.mint();
    model.addType({ id: dt, category: "door", name: "Door", parameters: [], values: { width: 900, height: 2100 } });

    const wA = model.mint();
    model.addElement({
      id: wA,
      category: "wall",
      typeId: wt1,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } },
      parameters: { fireRating: "2 hr", phaseCreated: "p1" },
    });
    const wB = model.mint();
    model.addElement({
      id: wB,
      category: "wall",
      typeId: wt2,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: { x: 5000, y: 500 }, end: { x: 5000, y: 4000 } },
      parameters: {},
    });
    const d1 = model.mint();
    model.addElement({
      id: d1,
      category: "door",
      typeId: dt,
      host: { kind: "element", id: wA },
      level: l1,
      parameters: { offset: 3000, width: 900, height: 2100 },
    });

    // Trim corner extends both walls to (5000, 0)
    const trim = trimWallsToCorner(model, wA, wB);
    expect(trim.ok).toBe(true);
    if (trim.ok) {
      expect(trim.intersection.x).toBeCloseTo(5000, 3);
      expect(trim.intersection.y).toBeCloseTo(0, 3);
    }

    // Split wA at x=2500 -> door at offset 3000 re-hosts onto secondWallId at offset 500
    const split = splitWallAtPoint(model, wA, { x: 2500, y: 0 });
    expect(split.ok).toBe(true);
    if (split.ok) {
      expect(split.movedOpenings).toBe(1);
      expect(model.element(d1)?.host).toEqual({ kind: "element", id: split.secondWallId });
      expect(model.element(d1)?.parameters.offset).toBeCloseTo(500, 1);
    }

    // Match properties copies type + metadata from wA -> wB
    const matched = matchBimProperties(model, wA, [wB]);
    expect(matched).toEqual({ ok: true, updated: 1, skipped: 0 });
    expect(model.element(wB)?.typeId).toBe(wt1);
    expect(model.element(wB)?.parameters.fireRating).toBe("2 hr");

    // Align a parallel offset wall onto wall wA centerline, preserving its length
    const wC = model.mint();
    model.addElement({
      id: wC,
      category: "wall",
      typeId: wt1,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: { x: 1000, y: 600 }, end: { x: 3000, y: 600 } },
      parameters: { height: 3000 },
    });
    const aligned = alignBimElement(model, wC, wA);
    expect(aligned.ok).toBe(true);
    const cLoc = model.element(wC)?.location;
    expect(cLoc?.kind).toBe("line");
    if (cLoc?.kind === "line") {
      expect(cLoc.start.y).toBeCloseTo(0, 3);
      expect(cLoc.end.y).toBeCloseTo(0, 3);
      expect(cLoc.end.x - cLoc.start.x).toBeCloseTo(2000, 3);
    }

    // Update level elevation
    const lvlRes = updateLevelElevation(model, l2, 3600);
    expect(lvlRes).toEqual({ ok: true, previousElevation: 3000, newElevation: 3600 });
    expect(model.level(l2)?.elevation).toBe(3600);
  });

  it("tags projected section/elevation entities with source BIM element ownership", () => {
    const model = new ElementModel(new IdMinter("sec"));
    const l1 = model.mint();
    model.addLevel({ id: l1, name: "L1", elevation: 0, story: true, generatesPlan: true });
    const wt = model.mint();
    model.addType({ id: wt, category: "wall", name: "Wall", parameters: [], values: { thickness: 200 } });
    const w1 = model.mint();
    model.addElement({
      id: w1,
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } },
      parameters: { height: 3000 },
    });
    const elevView = makeView(model.mint(), "South", "elevation", l1);
    elevView.elevationDirection = "south";
    const projected = projectBimSectionOrElevation(model, elevView);
    const owned = projected.filter((e) => elementOfEmitted(e) === w1);
    expect(owned.length).toBeGreaterThan(0);
  });
});
