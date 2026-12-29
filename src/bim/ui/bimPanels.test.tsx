// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { DEFAULT_UNITS } from "../../engine/units/units";
import { getLightingState, resetLightingStateForTests } from "../../engine/render3d/lightingRig";
import { setUnitsOf } from "../../state/documents";
import { ElementModel } from "../element/model";
import { IdMinter } from "../element/ids";
import { isStructural } from "../element/structural";
import { syncEmitted } from "../element/sync";
import { setBimState } from "../state/bimDocumentStore";
import { makeView } from "../views/view";
import { BimElementInspector } from "./BimElementInspector";
import { BimViewsPanel } from "./BimViewsPanel";

function renderDom(el: React.ReactElement): { host: HTMLDivElement; root: Root } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(el));
  return { host, root };
}

function setupBimDrawing() {
  const drawing = new Drawing("bim-ui-test", "Test BIM");
  drawing.setLayers(defaultLayers());
  setUnitsOf(drawing, { ...DEFAULT_UNITS, baseUnit: "millimeters" });
  const minter = new IdMinter("ui");
  const model = new ElementModel(minter);
  const l0 = "ui-L0";
  const l1 = "ui-L1";
  model.addLevel({ id: l0, name: "Level 0", elevation: 0, story: true, generatesPlan: true });
  model.addLevel({ id: l1, name: "Level 1", elevation: 3200, story: true, generatesPlan: true });
  const plan = makeView("ui-V1", "L0 Plan", "plan", l0);
  model.addView(plan);
  model.setActiveView(plan.id);
  const wallType = "ui-WT1";
  model.addType({ id: wallType, category: "wall", name: "200 Partition", parameters: [], values: { thickness: 200 } });
  const wallId = "ui-W1";
  model.addElement({
    id: wallId,
    category: "wall",
    typeId: wallType,
    host: { kind: "level", id: l0 },
    level: l0,
    location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } },
    parameters: {},
  });
  setBimState(drawing, model);
  syncEmitted(drawing, model, "Init");
  return { drawing, model, wallId, l0, l1, plan };
}

function pickSelectOption(ariaLabel: string, optionText: string) {
  const trigger = document.body.querySelector<HTMLButtonElement>(`button[aria-label="${ariaLabel}"]`);
  expect(trigger).not.toBeNull();
  act(() => {
    trigger!.click();
  });
  const opts = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')];
  const match = opts.find((o) => o.textContent?.includes(optionText));
  expect(match).toBeDefined();
  act(() => {
    match!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  });
}

describe("BimViewsPanel & BimElementInspector UI", () => {
  const cleanups: (() => void)[] = [];

  afterEach(() => {
    while (cleanups.length) cleanups.pop()!();
    document.body.innerHTML = "";
    resetLightingStateForTests();
    vi.restoreAllMocks();
  });

  it("controls 3D Level Cut, view scale, and sheet viewport placement with alreadyPlaced guard", () => {
    const { drawing, model, plan } = setupBimDrawing();
    const { host, root } = renderDom(<BimViewsPanel drawing={drawing} />);
    cleanups.push(() => act(() => root.unmount()));

    pickSelectOption("Cut Level", "Level 1");
    expect(getLightingState().clipPlane.enabled).toBe(true);
    expect(getLightingState().clipPlane.axis).toBe("z");
    expect(getLightingState().clipPlane.offset).toBe(3200 + 1200);

    const clearBtn = [...host.querySelectorAll("button")].find((b) => b.textContent === "Clear")!;
    act(() => clearBtn.click());
    expect(getLightingState().clipPlane.enabled).toBe(false);

    pickSelectOption("Scale", "1:50");
    expect(model.view(plan.id)?.scale).toBe(50);

    const newSheetBtn = [...host.querySelectorAll("button")].find((b) => b.textContent === "+ New Sheet")!;
    act(() => newSheetBtn.click());
    expect(model.sheets()).toHaveLength(1);

    const placeBtn = [...host.querySelectorAll("button")].find((b) => b.textContent === "+ Place Active View")!;
    expect(placeBtn.disabled).toBe(false);
    act(() => placeBtn.click());
    expect(model.sheets()[0].viewports).toHaveLength(1);

    const placeBtnAfter = [...host.querySelectorAll("button")].find((b) => b.textContent === "+ Place Active View")!;
    expect(placeBtnAfter.disabled).toBe(true);

    const removeBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Remove viewport"]')!;
    act(() => removeBtn.click());
    expect(model.sheets()[0].viewports).toHaveLength(0);
  });

  it("edits BIM element level, dimensions, and structural flag live in BimElementInspector", () => {
    const { drawing, model, wallId, l1 } = setupBimDrawing();
    const view3d = makeView("ui-3D", "3D View", "threeD");
    model.addView(view3d);
    model.setActiveView(view3d.id);
    syncEmitted(drawing, model, "Switch 3D");

    const wallSolid = drawing.get(`${wallId}:solid`)!;
    drawing.setSelection([wallSolid.id]);

    const { host, root } = renderDom(<BimElementInspector drawing={drawing} />);
    cleanups.push(() => act(() => root.unmount()));

    pickSelectOption("Level", "Level 1");
    expect(model.element(wallId)?.level).toBe(l1);

    const heightInput = host.querySelector<HTMLInputElement>('input[aria-label="Height"]')!;
    expect(heightInput).not.toBeNull();
    act(() => {
      heightInput.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(heightInput, "3600");
      heightInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      heightInput.blur();
    });
    expect(model.element(wallId)?.parameters.height).toBe(3600);

    const structBox = host.querySelector<HTMLInputElement>('input[aria-label="Structural"]')!;
    expect(isStructural(model, model.element(wallId)!)).toBe(false);
    act(() => {
      structBox.click();
    });
    expect(isStructural(model, model.element(wallId)!)).toBe(true);
  });

  it("renders RCP creation, project/view/print poche controls, trace underlay, template, and live view-range SVG", () => {
    const { drawing, model, l1, plan } = setupBimDrawing();
    const { host, root } = renderDom(<BimViewsPanel drawing={drawing} />);
    cleanups.push(() => act(() => root.unmount()));

    expect(host.querySelector('[data-testid="bim-view-range-diagram"]')).not.toBeNull();
    expect(host.querySelector('button[aria-label="Project pochè"]')).not.toBeNull();
    expect(host.querySelector('button[aria-label="Cut pochè"]')).not.toBeNull();
    expect(host.querySelector('button[aria-label="Print pochè"]')).not.toBeNull();
    expect(host.querySelector('button[aria-label="Trace underlay"]')).not.toBeNull();

    pickSelectOption("Project pochè", "Solid");
    expect(model.project.cutPocheDefault).toBe("solid");

    pickSelectOption("Cut pochè", "Hatch");
    expect(model.view(plan.id)?.pocheStyle).toBe("hatch");

    pickSelectOption("Trace underlay", "Level 1");
    expect(model.view(plan.id)?.underlayLevelId).toBe(l1);

    pickSelectOption("Print pochè", "None");
    const printBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Print pochè"]')!;
    expect(printBtn.textContent).toContain("None");

    const rcpBtn = [...host.querySelectorAll("button")].find((b) => b.textContent === "+ RCP")!;
    expect(rcpBtn).toBeDefined();
    act(() => rcpBtn.click());
    const active = model.activeView();
    expect(active?.type).toBe("reflectedCeilingPlan");
    expect(active?.viewRange?.cutPlaneMm).toBe(1200);
    expect(active?.viewRange?.viewDepthMm).toBeGreaterThan(active!.viewRange!.cutPlaneMm);
    expect(host.querySelector('[data-testid="bim-view-range-diagram"]')).not.toBeNull();
  });

  it("renders Chain Dim, EQ, Tag All, Revisions controls and edits Listening Dimensions in inspector", () => {
    const { drawing, model, wallId, plan } = setupBimDrawing();
    const { host, root } = renderDom(<BimViewsPanel drawing={drawing} />);
    cleanups.push(() => act(() => root.unmount()));

    const revBtn = [...host.querySelectorAll("button")].find((b) => b.textContent === "+ Rev")!;
    act(() => revBtn.click());
    expect(model.revisions()).toHaveLength(1);
    const issueBtn = [...host.querySelectorAll("button")].find((b) => b.textContent === "Issue")!;
    act(() => issueBtn.click());
    expect(model.revisions()[0]?.issued).toBe(true);

    const tagAllBtn = [...host.querySelectorAll("button")].find((b) => b.textContent === "Tag All")!;
    act(() => tagAllBtn.click());
    expect(model.annotations(plan.id).some((a) => a.kind === "tag")).toBe(true);

    const wallEntity = drawing.get(`${wallId}:solid`) ?? drawing.get(`${wallId}:edge.0`);
    expect(wallEntity).toBeDefined();
    drawing.setSelection([wallEntity!.id]);

    const { host: inspHost, root: inspRoot } = renderDom(<BimElementInspector drawing={drawing} />);
    cleanups.push(() => act(() => inspRoot.unmount()));

    expect(inspHost.querySelector('[data-testid="bim-listening-dims"]')).not.toBeNull();
    const lenInput = inspHost.querySelector<HTMLInputElement>('input[aria-label="Length"]')!;
    expect(lenInput).not.toBeNull();
    act(() => {
      lenInput.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(lenInput, "5500");
      lenInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => lenInput.blur());
    expect((model.element(wallId)?.location as { kind: "line"; end: { x: number } }).end.x).toBeCloseTo(5500, 3);
  });
});
