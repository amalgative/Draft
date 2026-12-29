// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { DEFAULT_UNITS } from "../../engine/units/units";
import { setUnitsOf } from "../../state/documents";
import { ElementModel } from "../element/model";
import { IdMinter } from "../element/ids";
import { createStarterTypeForCategory, saveElementTypeAssembly } from "../element/assemblyEditor";
import { BIM_MATERIAL_IDS } from "../element/materials";
import { DISTANCE_PARAMETER, WIDTH_PARAMETER } from "../element/opening";
import { syncEmitted } from "../element/sync";
import { setBimClashes, setBimState } from "../state/bimDocumentStore";
import { bus } from "../../ipc/bus";
import { createDetailCalloutAndPlaceOnSheet } from "../views/detailCalloutFlow";
import { BimAnalysisPanel } from "./BimAnalysisPanel";
import { BimIssuesPanel } from "./BimIssuesPanel";
import { BimSchedulesPanel } from "./BimSchedulesPanel";
import {
  beginPlacementTool,
  endPlacementTool,
  getPlacementOptions,
} from "../state/placementOptions";
import { makeSheet, sheetSizeLabel } from "../views/sheet";
import { makeView } from "../views/view";
import { BimAssemblyModal } from "./BimAssemblyModal";
import { BimCreateViewModal } from "./BimCreateViewModal";
import { BimElementInspector } from "./BimElementInspector";
import { BimFamilyEditorModal } from "./BimFamilyEditorModal";
import { BimPlacementBar } from "./BimPlacementBar";
import { BimSheetComposerModal } from "./BimSheetComposerModal";
import { BimViewsPanel } from "./BimViewsPanel";
import { ViewTemplateEditorModal } from "./ViewTemplateEditorModal";
import { captureViewTemplate } from "../views/view";

const cleanups: (() => void)[] = [];

afterEach(() => {
  endPlacementTool();
  while (cleanups.length > 0) cleanups.pop()!();
  document.body.innerHTML = "";
});

function renderDom(el: React.ReactElement): { host: HTMLDivElement; root: Root } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(el));
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return { host, root };
}

function setInputValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function setupModel(baseUnit: "inches" | "millimeters") {
  const drawing = new Drawing(`polish-${baseUnit}`, "Polish BIM");
  drawing.setLayers(defaultLayers());
  setUnitsOf(drawing, { ...DEFAULT_UNITS, baseUnit });
  const model = new ElementModel(new IdMinter("pol"));
  const l0 = "pol-L0";
  model.addLevel({ id: l0, name: "Level 1", elevation: 0, story: true, generatesPlan: true });
  const plan = makeView("pol-V1", "Level 1 Plan", "plan", l0);
  model.addView(plan);
  model.setActiveView(plan.id);
  setBimState(drawing, model);
  syncEmitted(drawing, model, "Init");
  return { drawing, model, l0, plan };
}

describe("BIM surface polish (items 1–4)", () => {
  it("converts BimPlacementBar inputs in Imperial/Metric and handles Space flip safely", () => {
    const { drawing, model } = setupModel("inches");
    createStarterTypeForCategory(model, "wall", "Ext Wall");
    createStarterTypeForCategory(model, "door", "Door 36");
    act(() => {
      beginPlacementTool("wall", model, { heightMm: 3048, offsetMm: 0 });
    });

    const { host } = renderDom(<BimPlacementBar drawing={drawing} />);
    const wallHeight = host.querySelector<HTMLInputElement>('[data-testid="bim-placement-height"]')!;
    expect(wallHeight.value).toBe("10");

    setInputValue(wallHeight, "12");
    expect(getPlacementOptions().heightMm).toBeCloseTo(3657.6, 1);

    // Space on wall MUST NOT flip or prevent wall-chain termination
    const wallSpace = new KeyboardEvent("keydown", { code: "Space", bubbles: true, cancelable: true });
    act(() => {
      window.dispatchEvent(wallSpace);
    });
    expect(wallSpace.defaultPrevented).toBe(false);

    // Switch to door: width/sill in inches, Space flips hand/facing
    act(() => {
      beginPlacementTool("door", model, { widthMm: 914.4, openingHeightMm: 2133.6, flipHand: false, flipFacing: false });
    });
    const doorWidth = host.querySelector<HTMLInputElement>('[data-testid="bim-placement-width"]')!;
    expect(doorWidth.value).toBe("36");
    setInputValue(doorWidth, "32");
    expect(getPlacementOptions().widthMm).toBeCloseTo(812.8, 1);

    const doorSpace = new KeyboardEvent("keydown", { code: "Space", bubbles: true, cancelable: true });
    act(() => {
      window.dispatchEvent(doorSpace);
    });
    expect(doorSpace.defaultPrevented).toBe(true);
    expect(getPlacementOptions().flipHand).toBe(true);
    const flipBtn = host.querySelector<HTMLButtonElement>('[data-testid="bim-placement-flip"]')!;
    expect(flipBtn.dataset.flipState).toBe("10");
    expect(flipBtn.textContent).toContain("↔");

    // Space while focused inside an input must not flip
    const prevHand = getPlacementOptions().flipHand;
    const prevFacing = getPlacementOptions().flipFacing;
    act(() => {
      doorWidth.focus();
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", bubbles: true, cancelable: true }));
    });
    expect(getPlacementOptions().flipHand).toBe(prevHand);
    expect(getPlacementOptions().flipFacing).toBe(prevFacing);
    act(() => doorWidth.blur());

    // Switch to component: Space rotates 90 deg
    act(() => {
      beginPlacementTool("component", model, { componentRotationDeg: 0 });
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", bubbles: true, cancelable: true }));
    });
    expect(getPlacementOptions().componentRotationDeg).toBe(90);

    // Metric drawing uses mm
    const metric = setupModel("millimeters");
    const { host: mHost } = renderDom(<BimPlacementBar drawing={metric.drawing} />);
    act(() => {
      beginPlacementTool("wall", metric.model, { heightMm: 3000 });
    });
    const mWallHeight = mHost.querySelector<HTMLInputElement>('[data-testid="bim-placement-height"]')!;
    expect(mWallHeight.value).toBe("3000");
    setInputValue(mWallHeight, "3400");
    expect(getPlacementOptions().heightMm).toBe(3400);
  });

  it("displays and edits BimElementInspector parameters, listening dims, and section lateral shift in Imperial", () => {
    const { drawing, model, l0 } = setupModel("inches");
    const wt = "pol-WT";
    const dt = "pol-DT";
    model.addType({ id: wt, category: "wall", name: "Ext 6", parameters: [], values: { thickness: 152.4, height: 3048 } });
    model.addType({ id: dt, category: "door", name: "36 Door", parameters: [], values: { [WIDTH_PARAMETER]: 914.4, height: 2133.6 } });
    model.addElement({
      id: "w1",
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l0 },
      level: l0,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 6096, y: 0 } },
      parameters: { height: 3048 },
    });
    model.addElement({
      id: "d1",
      category: "door",
      typeId: dt,
      host: { kind: "element", id: "w1" },
      level: l0,
      parameters: { [DISTANCE_PARAMETER]: 2000, [WIDTH_PARAMETER]: 914.4 },
    });
    syncEmitted(drawing, model, "Seed");

    const wallEnt = [...drawing.modelSpace().all()].find((e) => e.generatedBy === "element:w1")!;
    drawing.setSelection([wallEnt.id]);
    const { host } = renderDom(<BimElementInspector drawing={drawing} />);

    const heightInput = host.querySelector<HTMLInputElement>('input[aria-label="Height"]')!;
    expect(heightInput.value).toBe("10");
    act(() => heightInput.focus());
    setInputValue(heightInput, "12");
    act(() => heightInput.blur());
    expect(model.element("w1")?.parameters.height).toBeCloseTo(3657.6, 1);

    const lenInput = host.querySelector<HTMLInputElement>('input[aria-label="Length"]')!;
    expect(lenInput.value).toBe("20");
    act(() => lenInput.focus());
    setInputValue(lenInput, "24");
    act(() => lenInput.blur());
    expect((model.element("w1")?.location as { kind: "line"; end: { x: number } }).end.x).toBeCloseTo(7315.2, 1);

    // Door in elevation view: width in inches + +2" lateral nudge
    const elev = {
      ...makeView("pol-EL", "South Elev", "elevation"),
      elevationDirection: "south" as const,
    };
    model.addView(elev);
    model.setActiveView(elev.id);
    act(() => {
      syncEmitted(drawing, model, "SwitchElev");
      const doorEnt = [...drawing.modelSpace().all()].find((e) => e.generatedBy === "element:d1")!;
      drawing.setSelection([doorEnt.id]);
    });

    const widthInput = host.querySelector<HTMLInputElement>('input[aria-label="Width"]')!;
    expect(widthInput.value).toBe("36");
    act(() => widthInput.focus());
    setInputValue(widthInput, "30");
    act(() => widthInput.blur());
    expect(model.element("d1")?.parameters[WIDTH_PARAMETER]).toBeCloseTo(762, 1);

    const plusBtn = host.querySelector<HTMLButtonElement>('[data-testid="bim-section-lateral-plus"]')!;
    expect(plusBtn.textContent).toBe('+2"');
    act(() => plusBtn.click());
    const notice = host.querySelector('[data-testid="bim-section-lateral-notice"]')?.textContent ?? "";
    expect(notice).toContain("6'-9\"");
    expect(notice).not.toContain("mm");
    expect(model.element("d1")?.parameters[DISTANCE_PARAMETER]).toBe(2051);
  });

  it("supports Imperial layers, total thickness summary, and safe delete in BimAssemblyModal & ElementModel", () => {
    const { drawing, model, l0 } = setupModel("inches");
    const usedWall = createStarterTypeForCategory(model, "wall", "Used Stud Wall");
    saveElementTypeAssembly(model, usedWall.id, {
      name: "Used Stud Wall",
      layers: [
        { material: BIM_MATERIAL_IDS.wood, thickness: 139.7, function: "structure", priority: 1 },
        { material: BIM_MATERIAL_IDS.wallGypsum, thickness: 15.875, function: "finish", priority: 5 },
      ],
    });
    const unusedWall = createStarterTypeForCategory(model, "wall", "Unused Partition");
    model.addElement({
      id: "w-use",
      category: "wall",
      typeId: usedWall.id,
      host: { kind: "level", id: l0 },
      level: l0,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 3000, y: 0 } },
      parameters: {},
    });

    // Direct model guard
    expect(model.deleteType(usedWall.id)).toBe(false);
    expect(model.type(usedWall.id)).toBeDefined();

    renderDom(
      <BimAssemblyModal
        open
        drawing={drawing}
        initialCategory="wall"
        initialTypeId={usedWall.id}
        onClose={() => {}}
      />,
    );

    const metricsEl = document.body.querySelector('[data-testid="bim-assembly-metrics"]')!;
    expect(metricsEl.textContent).toContain('"');
    expect(metricsEl.textContent).toContain("156");

    const l0Input = document.body.querySelector<HTMLInputElement>('[data-testid="bim-assembly-layer-thickness-0"]')!;
    const l1Input = document.body.querySelector<HTMLInputElement>('[data-testid="bim-assembly-layer-thickness-1"]')!;
    expect(l0Input.value).toBe("5.5");
    expect(l1Input.value).toBe("0.625");

    // In-use badge present and delete disabled
    expect(document.body.querySelector(`[data-testid="bim-assembly-type-count-${usedWall.id}"]`)?.textContent).toBe("1");
    const delBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="bim-assembly-delete"]')!;
    expect(delBtn.disabled).toBe(true);

    // Edit layer thickness in inches and save -> stored in mm
    setInputValue(l0Input, "3.5");
    const saveBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="bim-assembly-save-btn"]')!;
    act(() => saveBtn.click());
    expect(model.type(usedWall.id)?.values.thickness).toBeCloseTo(104.775, 2);

    // Select unused type and delete it
    const unusedBtn = [...document.body.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent === "Unused Partition",
    )!;
    act(() => unusedBtn.click());
    expect(delBtn.disabled).toBe(false);
    act(() => delBtn.click());
    expect(model.type(unusedWall.id)).toBeUndefined();

    // Now usedWall is the only remaining type; duplicate then delete copy
    const dupBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="bim-assembly-duplicate"]')!;
    act(() => dupBtn.click());
    expect(model.types().filter((t) => t.category === "wall")).toHaveLength(2);
    expect(delBtn.disabled).toBe(false);
    act(() => delBtn.click());
    expect(model.types().filter((t) => t.category === "wall")).toHaveLength(1);
    expect(delBtn.disabled).toBe(true);
  });

  it("supports double-click rename, Unplaced badge/filter, and deep-clone Duplicate in BimViewsPanel", () => {
    const { drawing, model, plan } = setupModel("millimeters");
    plan.cropBox = { minX: 0, minY: 0, maxX: 5000, maxY: 4000 };
    plan.viewRange = { topMm: 2400, cutPlaneMm: 1200, bottomMm: 0, viewDepthMm: -1200 };
    plan.filterIds = ["f-1"];
    plan.overrides = [{ target: { kind: "category", category: "wall" }, halftone: true }];

    const unplacedView = makeView("pol-V2", "Roof Plan", "plan", plan.level);
    model.addView(unplacedView);
    const sheet = makeSheet("pol-S1", "A-101", "Plans");
    sheet.viewports.push({ id: "vp-1", viewId: plan.id, at: { x: 100, y: 100 }, showTitle: true });
    model.addSheet(sheet);

    const { host } = renderDom(<BimViewsPanel drawing={drawing} />);

    // Placed vs Unplaced badges
    expect(host.querySelector(`[data-testid="bim-view-placed-${plan.id}"]`)?.textContent).toBe("A-101");
    expect(host.querySelector(`[data-testid="bim-view-unplaced-${unplacedView.id}"]`)).not.toBeNull();

    // Unplaced filter hides placed view
    const filterBtn = host.querySelector<HTMLButtonElement>('[data-testid="bim-views-unplaced-filter"]')!;
    expect(filterBtn.getAttribute("aria-pressed")).toBe("false");
    act(() => filterBtn.click());
    expect(filterBtn.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector(`[data-testid="bim-view-row-${plan.id}"]`)).toBeNull();
    expect(host.querySelector(`[data-testid="bim-view-row-${unplacedView.id}"]`)).not.toBeNull();
    act(() => filterBtn.click());
    expect(host.querySelector(`[data-testid="bim-view-row-${plan.id}"]`)).not.toBeNull();

    // Double-click inline rename
    const v2RowBtn = host.querySelector<HTMLButtonElement>(`[data-testid="bim-view-row-${unplacedView.id}"] button`)!;
    act(() => {
      v2RowBtn.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
    });
    const renameInput = host.querySelector<HTMLInputElement>(`[data-testid="bim-view-rename-input-${unplacedView.id}"]`)!;
    expect(renameInput).not.toBeNull();
    setInputValue(renameInput, "Framing Plan");
    act(() => {
      renameInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      renameInput.blur();
    });
    expect(model.view(unplacedView.id)?.name).toBe("Framing Plan");

    // Duplicate deep-clones cropBox, viewRange, filterIds, overrides
    const dupBtn = host.querySelector<HTMLButtonElement>(`[data-testid="bim-view-dup-${plan.id}"]`)!;
    act(() => dupBtn.click());
    const copy = model.activeView()!;
    expect(copy.id).not.toBe(plan.id);
    expect(copy.cropBox).toEqual(plan.cropBox);
    expect(copy.cropBox).not.toBe(plan.cropBox);
    expect(copy.viewRange).toEqual(plan.viewRange);
    expect(copy.viewRange).not.toBe(plan.viewRange);
    expect(copy.filterIds).toEqual(plan.filterIds);
    expect(copy.filterIds).not.toBe(plan.filterIds);
    expect(copy.overrides[0]).not.toBe(plan.overrides[0]);
    expect(copy.overrides[0]?.target).not.toBe(plan.overrides[0]?.target);
  });
});

describe("BIM usability pass 2 (family units, arch scales, sheet sizes, view range & overlays)", () => {
  it("converts BimFamilyEditorModal dimensions and solids in Imperial and keeps Metric in mm", () => {
    const imp = setupModel("inches");
    renderDom(<BimFamilyEditorModal open drawing={imp.drawing} onClose={() => {}} />);

    const wInput = document.body.querySelector<HTMLInputElement>('[data-testid="bim-family-width"]')!;
    const dInput = document.body.querySelector<HTMLInputElement>('[data-testid="bim-family-depth"]')!;
    const hInput = document.body.querySelector<HTMLInputElement>('[data-testid="bim-family-height"]')!;
    expect(wInput.value).toBe("36");
    expect(dInput.value).toBe("24");
    expect(hInput.value).toBe("30");

    setInputValue(wInput, "48");
    const solid0W = document.body.querySelector<HTMLInputElement>('[data-testid="bim-family-solid-0-w"]')!;
    setInputValue(solid0W, "48");
    const saveBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="bim-family-save-btn"]')!;
    act(() => saveBtn.click());

    const saved = imp.model.customFamilies()[0]!;
    expect(saved.widthMm).toBeCloseTo(1219.2, 1);
    expect(saved.solids3D[0]!.kind).toBe("box");
    if (saved.solids3D[0]!.kind === "box") {
      expect(saved.solids3D[0]!.width).toBeCloseTo(1219.2, 1);
    }

    // Metric drawing uses mm defaults
    cleanups.pop()!();
    const met = setupModel("millimeters");
    renderDom(<BimFamilyEditorModal open drawing={met.drawing} onClose={() => {}} />);
    const mwInput = document.body.querySelector<HTMLInputElement>('[data-testid="bim-family-width"]')!;
    expect(mwInput.value).toBe("1000");
  });

  it("uses architectural Imperial scales in BimCreateViewModal, BimViewsPanel, and ViewTemplateEditorModal", () => {
    const imp = setupModel("inches");
    imp.plan.scale = 48;

    // BimCreateViewModal defaults to 1/4" = 1'-0" (48) on Imperial and 100 on Metric
    renderDom(<BimCreateViewModal open drawing={imp.drawing} initialKind="plan" onClose={() => {}} />);
    const scaleBtn = document.body.querySelector<HTMLButtonElement>('button[aria-label="Scale"]')!;
    expect(scaleBtn.textContent).toContain('1/4" = 1\'-0"');
    const createBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="bim-create-view-confirm"]')!;
    act(() => createBtn.click());
    expect(imp.model.activeView()?.scale).toBe(48);

    // Callout defaults to 1" = 1'-0" (12) on Imperial
    cleanups.pop()!();
    renderDom(<BimCreateViewModal open drawing={imp.drawing} initialKind="callout" onClose={() => {}} />);
    const calloutScale = document.body.querySelector<HTMLButtonElement>('button[aria-label="Scale"]')!;
    expect(calloutScale.textContent).toContain('1" = 1\'-0"');

    // Metric defaults to 1:100
    cleanups.pop()!();
    const met = setupModel("millimeters");
    renderDom(<BimCreateViewModal open drawing={met.drawing} initialKind="plan" onClose={() => {}} />);
    const metBtn = document.body.querySelector<HTMLButtonElement>('button[aria-label="Scale"]')!;
    expect(metBtn.textContent).toContain("1:100");
    cleanups.pop()!();

    // BimViewsPanel view row renders architectural scale label
    const { host } = renderDom(<BimViewsPanel drawing={imp.drawing} />);
    expect(host.querySelector(`[data-testid="bim-view-row-${imp.plan.id}"]`)?.textContent).toContain('1/4" = 1\'-0"');

    // ViewTemplateEditorModal offers architectural Imperial scales
    const tpl = captureViewTemplate("tpl-1", "Permit", imp.plan, "solid");
    imp.model.addViewTemplate(tpl);
    renderDom(<ViewTemplateEditorModal open drawing={imp.drawing} model={imp.model} activeView={imp.plan} onClose={() => {}} />);
    expect(document.body.textContent).toContain('1/4" = 1\'-0"');
  });

  it("edits View Range in ft and detail batt insulation width in in inside BimViewsPanel", () => {
    const imp = setupModel("inches");
    imp.plan.viewRange = { topMm: 2438.4, cutPlaneMm: 1219.2, bottomMm: 0, viewDepthMm: -1219.2 };

    const { host } = renderDom(<BimViewsPanel drawing={imp.drawing} />);
    const diagram = host.querySelector('[data-testid="bim-view-range-diagram"]')!;
    expect(diagram.textContent).toContain("4'-0\"");

    const cutInput = host.querySelector<HTMLInputElement>('[data-testid="bim-view-range-cutPlaneMm"]')!;
    expect(cutInput.value).toBe("4");
    act(() => cutInput.focus());
    setInputValue(cutInput, "5");
    act(() => cutInput.blur());
    expect(imp.model.view(imp.plan.id)?.viewRange?.cutPlaneMm).toBeCloseTo(1524, 1);

    // Detail batt insulation width: creation input + inline edit in inches
    const battInput = host.querySelector<HTMLInputElement>('input[aria-label="Batt (in)"]')!;
    expect(battInput.value).toBe("5.5");
    setInputValue(battInput, "3.5");
    const addInsul = host.querySelector<HTMLButtonElement>('[data-testid="bim-detail-add-insulation"]')!;
    act(() => addInsul.click());
    const created = imp.model.annotations(imp.plan.id).find((a) => a.kind === "detail" && a.detailKind === "insulation")!;
    expect(created.kind === "detail" ? created.widthMm : 0).toBeCloseTo(88.9, 1);

    const inlineBatt = host.querySelector<HTMLInputElement>(`[data-testid="bim-detail-width-${created.id}"]`)!;
    expect(inlineBatt.value).toBe("3.5");
    setInputValue(inlineBatt, "6");
    const updated = imp.model.annotation(created.id)!;
    expect(updated.kind === "detail" ? updated.widthMm : 0).toBeCloseTo(152.4, 1);
  });

  it("supports ARCH_D default sheet, inch viewport sizing, arch scales, and Delete Sheet in BimSheetComposerModal", () => {
    const imp = setupModel("inches");
    renderDom(<BimSheetComposerModal open drawing={imp.drawing} onClose={() => {}} />);

    // Delete disabled when no sheets exist; create first sheet -> ARCH_D default titleblock
    const delBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="bim-sheet-composer-delete-sheet"]')!;
    expect(delBtn.disabled).toBe(true);

    const newBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="bim-sheet-composer-new-sheet"]')!;
    act(() => newBtn.click());
    expect(imp.model.sheets()).toHaveLength(1);
    const tb = imp.model.titleblocks()[0]!;
    expect(tb.size).toBe("ARCH_D");
    expect(tb.name).toBe(sheetSizeLabel("ARCH_D"));
    expect(delBtn.disabled).toBe(true);

    // Paper size dropdown includes ARCH D (36"×24")
    const sizeBtn = document.body.querySelector<HTMLButtonElement>('button[aria-label="Paper size"]')!;
    expect(sizeBtn.textContent).toContain('ARCH D (36"×24")');

    // Place view on sheet and edit viewport width in inches
    const sh1 = imp.model.sheets()[0]!;
    sh1.viewports.push({
      id: "vp-imp",
      viewId: imp.plan.id,
      at: { x: 457, y: 305 },
      widthMm: 304.8,
      heightMm: 203.2,
      showTitle: true,
    });
    act(() => newBtn.click()); // add second sheet so delete becomes enabled
    expect(imp.model.sheets()).toHaveLength(2);
    expect(delBtn.disabled).toBe(false);
    act(() => delBtn.click());
    expect(imp.model.sheets()).toHaveLength(1);
    expect(delBtn.disabled).toBe(true);

    // Select vp-imp and edit width from 12" -> 16" (406.4 mm)
    const vpEl = document.body.querySelector<SVGGElement>('[data-testid="bim-sheet-vp-vp-imp"]')!;
    act(() => {
      vpEl.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const wInput = document.body.querySelector<HTMLInputElement>('[data-testid="bim-sheet-vp-width"]')!;
    expect(wInput.value).toBe("12");
    setInputValue(wInput, "16");
    expect(sh1.viewports[0]!.widthMm).toBeCloseTo(406.4, 1);

    const vpScale = document.body.querySelector<HTMLButtonElement>('button[aria-label="View scale"]')!;
    expect(vpScale).not.toBeNull();
  });
});

describe("BIM usability pass 3 (Imperial levels/section/callout/schedules/analysis + clash-to-BCF)", () => {
  it("edits Imperial level elevation in ft and nudges section cut by 1' (304.8 mm)", () => {
    const { drawing, model } = setupModel("inches");
    const l2 = "pol-L2";
    model.addLevel({ id: l2, name: "Level 2", elevation: 3048, story: true, generatesPlan: true });
    const sec = makeView("pol-S1", "Section 1", "section");
    model.addView(sec);
    model.setActiveView(sec.id);

    const { host } = renderDom(<BimViewsPanel drawing={drawing} />);

    expect(host.querySelector('[data-testid="bim-levels-section"]')?.textContent).toContain("(ft)");
    const elevInput = host.querySelector<HTMLInputElement>(`[data-testid="bim-level-elev-${l2}"]`)!;
    expect(elevInput.value).toBe("10");
    act(() => elevInput.focus());
    setInputValue(elevInput, "12");
    act(() => elevInput.blur());
    expect(model.level(l2)?.elevation).toBeCloseTo(3657.6, 1);

    const minusBtn = host.querySelector<HTMLButtonElement>('[data-testid="bim-views-section-nudge-minus"]')!;
    const plusBtn = host.querySelector<HTMLButtonElement>('[data-testid="bim-views-section-nudge-plus"]')!;
    expect(minusBtn.textContent).toBe("-1'");
    expect(plusBtn.textContent).toBe("+1'");
    act(() => plusBtn.click());
    expect(sec.sectionCut?.start.y).toBeCloseTo(304.8, 1);
  });

  it("defaults Imperial detail callout to scale 12 (1\" = 1'-0\") and ARCH_D titleblock", () => {
    const { drawing, model, plan } = setupModel("inches");
    const res = createDetailCalloutAndPlaceOnSheet(drawing, model, {
      parentViewId: plan.id,
      cropBox: { minX: 0, minY: 0, maxX: 1500, maxY: 1200 },
    });
    expect(res).not.toBeNull();
    expect(res!.view.scale).toBe(12);
    expect(model.titleblocks()[0]?.size).toBe("ARCH_D");
  });

  it("links clashes to 3D focus, Coordination Studio, and BCF 3.0 topic creation in BimIssuesPanel", () => {
    const { drawing, model, l0 } = setupModel("inches");
    const wt = "pol-WT-c";
    model.addType({ id: wt, category: "wall", name: "Wall", parameters: [], values: { thickness: 150, height: 3000 } });
    model.addElement({
      id: "wa",
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l0 },
      level: l0,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 3000, y: 0 } },
      parameters: {},
    });
    model.addElement({
      id: "wb",
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l0 },
      level: l0,
      location: { kind: "line", start: { x: 1000, y: -1000 }, end: { x: 1000, y: 1000 } },
      parameters: {},
    });
    syncEmitted(drawing, model, "SeedClash");

    setBimClashes(drawing, [
      {
        id: "wa:wb",
        elementA: "wa",
        elementB: "wb",
        categoryA: "wall",
        categoryB: "wall",
        volumeMm3: 1_500_000,
        at: { x: 1000, y: 0, z: 1500 },
        summary: "wall (wa) clashes with wall (wb) — 1500.0 cm³",
      },
    ]);

    const zoomEvents: unknown[] = [];
    const focusEvents: unknown[] = [];
    const modeEvents: unknown[] = [];
    const u1 = bus.on("view:zoomWindow", (e) => zoomEvents.push(e));
    const u2 = bus.on("view3d:focusCamera", (e) => focusEvents.push(e));
    const u3 = bus.on("pane:mode", (e) => modeEvents.push(e));

    try {
      const { host } = renderDom(<BimIssuesPanel drawing={drawing} />);

      const coordBtn = host.querySelector<HTMLButtonElement>('[data-testid="bim-issues-open-coord"]')!;
      act(() => coordBtn.click());
      expect(modeEvents).toContainEqual({ documentId: drawing.id, mode: "coordination" });

      const clashRow = host.querySelector<HTMLDivElement>('[data-testid="bim-clash-row-wa:wb"]')!;
      act(() => clashRow.click());
      expect(zoomEvents.length).toBe(1);
      expect(focusEvents.length).toBe(1);
      expect(drawing.selected.size).toBeGreaterThan(0);

      const bcfBtn = host.querySelector<HTMLButtonElement>('[data-testid="bim-clash-to-bcf-wa:wb"]')!;
      act(() => bcfBtn.click());
      expect(host.textContent).toContain("BCF 3.0 Topics (1)");
      // Clicking again does not duplicate the same topic
      act(() => bcfBtn.click());
      expect(host.textContent).toContain("BCF 3.0 Topics (1)");
    } finally {
      u1();
      u2();
      u3();
    }
  });

  it("formats and edits Imperial schedule cells (in/ft/ft²) and analysis readouts (yd³/ft-in/ft²)", () => {
    const { drawing, model, l0 } = setupModel("inches");
    const wt = "pol-WT-s";
    const dt = "pol-DT-s";
    const rt = "pol-RT-s";
    model.addType({ id: wt, category: "wall", name: "Ext 6", parameters: [], values: { thickness: 152.4, height: 3048 } });
    model.addType({ id: dt, category: "door", name: "36 Door", parameters: [], values: { [WIDTH_PARAMETER]: 914.4, height: 2133.6 } });
    model.addType({ id: rt, category: "room", name: "Room", parameters: [], values: {} });
    model.addElement({
      id: "ws1",
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l0 },
      level: l0,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 3048, y: 0 } },
      parameters: { height: 3048 },
    });
    model.addElement({
      id: "ws2",
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l0 },
      level: l0,
      location: { kind: "line", start: { x: 3048, y: 0 }, end: { x: 3048, y: 3048 } },
      parameters: { height: 3048 },
    });
    model.addElement({
      id: "ws3",
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l0 },
      level: l0,
      location: { kind: "line", start: { x: 3048, y: 3048 }, end: { x: 0, y: 3048 } },
      parameters: { height: 3048 },
    });
    model.addElement({
      id: "ws4",
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l0 },
      level: l0,
      location: { kind: "line", start: { x: 0, y: 3048 }, end: { x: 0, y: 0 } },
      parameters: { height: 3048 },
    });
    model.addElement({
      id: "ds1",
      category: "door",
      typeId: dt,
      host: { kind: "element", id: "ws1" },
      level: l0,
      parameters: { [DISTANCE_PARAMETER]: 1500, [WIDTH_PARAMETER]: 914.4, height: 2133.6 },
    });
    model.addElement({
      id: "rm1",
      category: "room",
      typeId: rt,
      host: { kind: "level", id: l0 },
      level: l0,
      location: { kind: "line", start: { x: 1524, y: 1524 }, end: { x: 1524, y: 1524 } },
      parameters: { number: "101", name: "Living" },
    });
    syncEmitted(drawing, model, "SeedSched");

    const { host } = renderDom(<BimSchedulesPanel drawing={drawing} />);
    expect(host.textContent).toContain('36"');
    expect(host.textContent).toContain('84"');

    // Click the 36" cell to edit in inches -> save 32 -> stores 812.8 mm
    const widthCell = [...host.querySelectorAll("td")].find((td) => td.textContent === '36"')!;
    act(() => widthCell.click());
    const cellInput = widthCell.querySelector<HTMLInputElement>("input")!;
    expect(cellInput.value).toBe("36");
    setInputValue(cellInput, "32");
    act(() => {
      cellInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(model.element("ds1")?.parameters[WIDTH_PARAMETER]).toBeCloseTo(812.8, 1);

    // Analysis panel renders yd³, ft-in span, and ft² area
    const { host: aHost } = renderDom(<BimAnalysisPanel drawing={drawing} />);
    expect(aHost.textContent).toContain("yd³");
    expect(aHost.textContent).toContain("ft²");
    expect(aHost.textContent).toContain("'-");
  });
});
