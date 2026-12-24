// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../../commands/session";
import { defaultSheetIn } from "../../engine/scene/layout";
import { makePresetMaterial } from "../../engine/render3d/pbrMaterials";
import { getLightingState, resetLightingStateForTests } from "../../engine/render3d/lightingRig";
import { listCameraBookmarks } from "../../engine/render3d/cameraBookmarks";
import { modeOf, registerDocumentKindDetector, setDocumentMode, unitsOf } from "../../state/documents";
import { getMaterialSpecLinks } from "../../state/cadSpecStore";
import { getBimState, newBimModel, setBimState } from "../../bim/state/bimDocumentStore";
import { makeSheet, TITLEBLOCK_FIELDS } from "../../bim/views/sheet";
import { makeView } from "../../bim/views/view";
import { BimFamiliesPanel } from "../../bim/ui/BimFamiliesPanel";
import { SheetWorkspaceViewport } from "./SheetWorkspaceViewport";
import { SpecWorkspaceViewport } from "./SpecWorkspaceViewport";
import { SchedulesWorkspaceViewport } from "./SchedulesWorkspaceViewport";
import { CamWorkspaceViewport } from "./CamWorkspaceViewport";
import { RenderWorkspaceViewport } from "./RenderWorkspaceViewport";

vi.mock("../View3D", () => ({
  View3D: () => <div data-testid="mock-view3d" />,
}));
vi.mock("../../engine/render3d/currentView", () => ({
  currentCamera: () => ({ azimuth: 0.7, elevation: 0.5, roll: 0, halfHeight: 10, target: { x: 0, y: 0, z: 0 } }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mount(element: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(element);
  });
  return {
    host,
    unmount: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

function click(el: Element | null) {
  expect(el, "expected clickable element").not.toBeNull();
  act(() => {
    (el as HTMLElement).click();
  });
}

describe("Tracks 1-3 Studio Workspaces", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    resetLightingStateForTests();
  });

  it("Sheets Studio v2: duplicate, reorder, delete, titleblock editor, callout, schedule, and Model View mode sync", () => {
    const drawing = new Drawing("sh-v2", "Sheets v2");
    const session = new CommandSession(drawing, {} as never);
    const model = newBimModel("test");
    const tb = { id: model.mint(), name: "A1", size: "A1" as const, fields: [...TITLEBLOCK_FIELDS] };
    model.addTitleblock(tb);
    const plan = makeView(model.mint(), "Level 1", "plan", model.levels()[0]?.id);
    model.addView(plan);
    const s1 = makeSheet(model.mint(), "A101", "Plan");
    s1.titleblockId = tb.id;
    s1.viewports.push({ id: model.mint(), viewId: plan.id, at: { x: 420, y: 300 }, showTitle: true });
    model.addSheet(s1);
    registerDocumentKindDetector((d) => (getBimState(d) ? "ambd" : null));
    setBimState(drawing, model);
    setDocumentMode(drawing, "sheets");

    const { host, unmount } = mount(<SheetWorkspaceViewport drawing={drawing} session={session} />);
    click(host.querySelector(`[data-testid="sheet-studio-dup-${s1.id}"]`));
    expect(model.sheets().length).toBe(2);

    const s2 = model.sheets()[1]!;
    click(host.querySelector(`[data-testid="sheet-studio-up-${s2.id}"]`));
    expect(model.sheets()[0]?.id).toBe(s2.id);

    click(host.querySelector(`[data-testid="sheet-studio-card-${s1.id}"]`));
    click(host.querySelector('[data-testid="sheet-studio-tb-toggle"]'));
    expect(host.querySelector('[data-testid="sheet-studio-tb-editor"]')).not.toBeNull();

    click(host.querySelector('[data-testid="sheet-studio-add-schedule"]'));
    click(host.querySelector('[data-testid="sheet-studio-add-callout"]'));
    expect(model.views().some((v) => v.type === "schedule")).toBe(true);
    expect(model.views().some((v) => v.type === "callout")).toBe(true);

    click(host.querySelector(`[data-testid="sheet-studio-del-${s2.id}"]`));
    expect(model.sheets().length).toBe(1);

    click(host.querySelector('[data-testid="sheet-studio-back-model"]'));
    expect(modeOf(drawing)).toBe("bim");
    unmount();
  });

  it("Specs Studio v2: collapsible CSI divisions, Audit tab, and Bulk Assign", () => {
    const cad = new Drawing("sp-v2", "Specs v2");
    const session = new CommandSession(cad, {} as never);
    cad.setMaterial(makePresetMaterial("Concrete", "mat-a"));
    cad.setMaterial(makePresetMaterial("OakWood", "mat-b"));

    const { host, unmount } = mount(<SpecWorkspaceViewport drawing={cad} session={session} />);
    click(host.querySelector('[data-testid="spec-studio-seed"]'));

    const divBtn = host.querySelector('[data-testid^="spec-studio-div-"]');
    expect(divBtn).not.toBeNull();
    click(divBtn);
    expect(divBtn!.getAttribute("aria-expanded")).toBe("false");
    click(divBtn);
    expect(divBtn!.getAttribute("aria-expanded")).toBe("true");

    click(host.querySelector('[data-testid="spec-studio-tab-audit"]'));
    expect(host.querySelector('[data-testid="spec-studio-audit-panel"]')).not.toBeNull();

    click(host.querySelector('[data-testid="spec-studio-bulk-assign"]'));
    expect(getMaterialSpecLinks(cad)["mat-a"]).toBeTruthy();
    expect(getMaterialSpecLinks(cad)["mat-b"]).toBeTruthy();
    unmount();
  });

  it("Schedules Studio (2A): CAD summary fallback and BIM preset switching", () => {
    const cad = new Drawing("sch-cad", "CAD Sched");
    const cadSession = new CommandSession(cad, {} as never);
    const cadMount = mount(<SchedulesWorkspaceViewport drawing={cad} session={cadSession} />);
    expect(cadMount.host.querySelector('[data-testid="schedules-studio-table"]')).not.toBeNull();
    click(cadMount.host.querySelector('[data-testid="schedules-studio-preset-blocks"]'));
    click(cadMount.host.querySelector('[data-testid="schedules-studio-preset-entities"]'));
    cadMount.unmount();

    const bim = new Drawing("sch-bim", "BIM Sched");
    const bimSession = new CommandSession(bim, {} as never);
    setBimState(bim, newBimModel("test"));
    const bimMount = mount(<SchedulesWorkspaceViewport drawing={bim} session={bimSession} />);
    click(bimMount.host.querySelector('[data-testid="schedules-studio-preset-walls"]'));
    click(bimMount.host.querySelector('[data-testid="schedules-studio-preset-takeoff"]'));
    bimMount.unmount();
  });

  it("CAM Studio (2B): FDM pack plate, slice, and CNC add operation", () => {
    const drawing = new Drawing("cam-st", "CAM Studio");
    const session = new CommandSession(drawing, {} as never);
    drawing.addLayout("Sheet 1", defaultSheetIn(unitsOf(drawing).baseUnit));

    const { host, unmount } = mount(<CamWorkspaceViewport drawing={drawing} session={session} />);
    click(host.querySelector('[data-testid="cam-studio-pack"]'));
    click(host.querySelector('[data-testid="cam-studio-slice"]'));
    click(host.querySelector('[data-testid="cam-studio-mode-cnc"]'));
    click(host.querySelector('[data-testid="cam-studio-add-op"]'));
    expect(host.querySelector('[data-testid="cam-studio-ops-count"]')?.textContent).toContain("1");
    unmount();
  });

  it("Render Studio (2C): lighting preset, camera bookmark save, and preset material add", async () => {
    const drawing = new Drawing("ren-st", "Render Studio");
    const session = new CommandSession(drawing, {} as never);

    const { host, unmount } = mount(<RenderWorkspaceViewport drawing={drawing} session={session} />);
    click(host.querySelector('[data-testid="render-studio-look-night"]'));
    expect(getLightingState().preset).toBe("night");

    click(host.querySelector('[data-testid="render-studio-save-bookmark"]'));
    expect(listCameraBookmarks(drawing.id).length).toBeGreaterThanOrEqual(1);

    click(host.querySelector('[data-testid="render-studio-add-material"]'));
    expect(drawing.materials().length).toBe(1);
    unmount();
  });

  it("BimFamiliesPanel (Track 3): switches between List and Grid visual preview modes", () => {
    const drawing = new Drawing("fam-grid", "Families Grid");
    setBimState(drawing, newBimModel("test"));
    const { host, unmount } = mount(<BimFamiliesPanel drawing={drawing} />);
    expect(host.querySelector('[data-testid="bim-families-list"]')).not.toBeNull();
    click(host.querySelector('[data-testid="bim-families-view-grid"]'));
    expect(host.querySelector('[data-testid="bim-families-grid"]')).not.toBeNull();
    unmount();
  });
});
