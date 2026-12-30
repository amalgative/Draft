// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../../commands/session";
import { getLightingState, resetLightingStateForTests } from "../../engine/render3d/lightingRig";
import { makePresetMaterial } from "../../engine/render3d/pbrMaterials";
import { bus } from "../../ipc/bus";
import { newBimModel, setBimState } from "../../bim/state/bimDocumentStore";
import { makeSheet, TITLEBLOCK_FIELDS } from "../../bim/views/sheet";
import { makeView } from "../../bim/views/view";
import { SITE_OWNER } from "../../engine/workspaces/siteCivil";
import { RenderWorkspaceViewport } from "./RenderWorkspaceViewport";
import { CamWorkspaceViewport } from "./CamWorkspaceViewport";
import { SchedulesWorkspaceViewport } from "./SchedulesWorkspaceViewport";
import { SheetWorkspaceViewport } from "./SheetWorkspaceViewport";
import { CoordinationWorkspaceViewport } from "./CoordinationWorkspaceViewport";
import { SiteWorkspaceViewport } from "./SiteWorkspaceViewport";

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

describe("Wave 12 & Specialty Studios (Coordination / Site)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    resetLightingStateForTests();
  });

  it("Render Studio: solar date presets, turntable slider, and click-to-assign toggle", () => {
    const drawing = new Drawing("w12-ren", "W12 Render");
    const session = new CommandSession(drawing, {} as never);
    drawing.setMaterial(makePresetMaterial("Concrete", "mat-r1"));
    const glides: unknown[] = [];
    const off = bus.on("view3d:glide", (ev) => glides.push(ev));

    const { host, unmount } = mount(<RenderWorkspaceViewport drawing={drawing} session={session} />);
    click(host.querySelector('[data-testid="render-studio-acc-sun-env"]'));
    click(host.querySelector('[data-testid="render-studio-solar-winter"]'));
    expect(getLightingState().solar.month).toBe(12);
    expect(getLightingState().solar.day).toBe(21);

    const slider = host.querySelector('[data-testid="render-studio-turntable"]') as HTMLInputElement;
    expect(slider).not.toBeNull();
    click(host.querySelector('[data-testid="render-studio-click-assign"]'));
    expect(host.querySelector('[data-testid="render-studio-click-assign"]')?.getAttribute("aria-pressed")).toBe("true");

    off();
    unmount();
  });

  it("CAM Studio: FDM warnings and per-object override panel after packing", () => {
    const drawing = new Drawing("w12-cam", "W12 CAM");
    const session = new CommandSession(drawing, {} as never);
    const { host, unmount } = mount(<CamWorkspaceViewport drawing={drawing} session={session} />);
    expect(host.querySelector('[data-testid="cam-studio-warnings"]')).not.toBeNull();
    click(host.querySelector('[data-testid="cam-studio-pack"]'));
    expect(host.textContent).toContain("Part Overrides");
    unmount();
  });

  it("Schedules Studio: grouped/itemized toggle, columns strip, totals row, and COBie button", () => {
    const drawing = new Drawing("w12-sch", "W12 Sched");
    const session = new CommandSession(drawing, {} as never);
    setBimState(drawing, newBimModel("test"));

    const { host, unmount } = mount(<SchedulesWorkspaceViewport drawing={drawing} session={session} />);
    click(host.querySelector('[data-testid="schedules-studio-itemize"]'));
    click(host.querySelector('[data-testid="schedules-studio-columns-toggle"]'));
    expect(host.querySelector('[data-testid="schedules-studio-columns-strip"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="schedules-studio-totals"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="schedules-studio-cobie"]')).not.toBeNull();
    unmount();
  });

  it("Sheets Studio: revision strip and quick jump to Schedules Studio", () => {
    const drawing = new Drawing("w12-sh", "W12 Sheets");
    const session = new CommandSession(drawing, {} as never);
    const model = newBimModel("test");
    const tb = { id: model.mint(), name: "A1", size: "A1" as const, fields: [...TITLEBLOCK_FIELDS] };
    model.addTitleblock(tb);
    const plan = makeView(model.mint(), "L1", "plan", model.levels()[0]?.id);
    model.addView(plan);
    const s1 = makeSheet(model.mint(), "A101", "Plan");
    s1.titleblockId = tb.id;
    s1.viewports.push({ id: model.mint(), viewId: plan.id, at: { x: 420, y: 300 }, showTitle: true });
    model.addSheet(s1);
    setBimState(drawing, model);

    const modes: string[] = [];
    const off = bus.on("pane:mode", ({ mode }) => modes.push(mode));
    const { host, unmount } = mount(<SheetWorkspaceViewport drawing={drawing} session={session} />);
    click(host.querySelector(`[data-testid="sheet-studio-card-${s1.id}"]`));
    expect(host.querySelector('[data-testid="sheet-studio-revisions"]')).not.toBeNull();
    click(host.querySelector('[data-testid="sheet-studio-open-schedules"]'));
    expect(modes).toContain("schedules");
    off();
    unmount();
  });

  it("Coordination Studio: renders split 3D + triage, runs clash check, and exits cleanly", () => {
    const drawing = new Drawing("st-coord", "Coord Studio");
    const session = new CommandSession(drawing, {} as never);
    const { host, unmount } = mount(<CoordinationWorkspaceViewport drawing={drawing} session={session} />);
    expect(host.querySelector('[data-testid="coord-studio-triage"]')).not.toBeNull();
    click(host.querySelector('[data-testid="coord-studio-run"]'));
    expect(host.querySelector('[data-testid="coord-studio-back-model"]')).not.toBeNull();
    unmount();
  });

  it("Site & Civil Studio: renders contours, auto-balances pad, and applies entities to model", () => {
    const drawing = new Drawing("st-site", "Site Studio");
    const session = new CommandSession(drawing, {} as never);
    const { host, unmount } = mount(<SiteWorkspaceViewport drawing={drawing} session={session} />);
    expect(host.querySelector('[data-testid="site-studio-canvas"] svg')).not.toBeNull();
    expect(host.querySelector('[data-testid="site-studio-metrics"]')).not.toBeNull();
    click(host.querySelector('[data-testid="site-studio-balance"]'));
    click(host.querySelector('[data-testid="site-studio-apply"]'));
    const generated = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === SITE_OWNER);
    expect(generated.length).toBeGreaterThan(0);
    unmount();
  });
});
