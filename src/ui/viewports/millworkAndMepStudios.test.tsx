// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../../commands/session";
import { makePresetMaterial } from "../../engine/render3d/pbrMaterials";
import { makePolyline } from "../../engine/scene/entity";
import { bus } from "../../ipc/bus";
import { addCamOperation } from "../../state/camSetupStore";
import { MillworkWorkspaceViewport } from "./MillworkWorkspaceViewport";
import { MepWorkspaceViewport } from "./MepWorkspaceViewport";
import { SiteWorkspaceViewport } from "./SiteWorkspaceViewport";
import { SpecWorkspaceViewport } from "./SpecWorkspaceViewport";
import { CoordinationWorkspaceViewport } from "./CoordinationWorkspaceViewport";
import { CamWorkspaceViewport } from "./CamWorkspaceViewport";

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

function makeSession(id: string, name: string) {
  const drawing = new Drawing(id, name);
  const session = new CommandSession(drawing, {} as never);
  return { drawing, session };
}

describe("Millwork, MEP, and cross-studio v3 polish", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("renders Millwork Studio with sheet nesting SVG, elevation tab, BOM tab, and Send to CAM", () => {
    const { drawing, session } = makeSession("mw-1", "MW1");
    const events: string[] = [];
    const off = bus.on("pane:mode", ({ mode }) => events.push(mode));

    const view = mount(<MillworkWorkspaceViewport drawing={drawing} session={session} />);
    expect(view.host.querySelector('[data-testid="millwork-studio-viewport"]')).not.toBeNull();
    expect(view.host.querySelector('[data-testid="millwork-studio-nest-svg"]')).not.toBeNull();

    click(view.host.querySelector('[data-testid="millwork-studio-tab-elevation"]'));
    expect(view.host.querySelector('[data-testid="millwork-studio-elevation-svg"]')).not.toBeNull();

    click(view.host.querySelector('[data-testid="millwork-studio-tab-bom"]'));
    click(view.host.querySelector('[data-testid="millwork-studio-shop-sheet"]'));
    expect([...drawing.modelSpace().all()].length).toBeGreaterThan(0);

    click(view.host.querySelector('[data-testid="millwork-studio-send-cam"]'));
    expect(events).toContain("cam");
    off();
    view.unmount();
  });

  it("renders MEP Studio, adds sample runs, switches tabs, and jumps to Coordination Studio", () => {
    const { drawing, session } = makeSession("mep-1", "MEP1");
    const events: string[] = [];
    const off = bus.on("pane:mode", ({ mode }) => events.push(mode));

    const view = mount(<MepWorkspaceViewport drawing={drawing} session={session} />);
    expect(view.host.querySelector('[data-testid="mep-studio-viewport"]')).not.toBeNull();

    click(view.host.querySelector('[data-testid="mep-studio-add-sample"]'));
    expect(view.host.querySelector('[data-testid="mep-studio-riser-svg"]')).not.toBeNull();
    expect([...drawing.modelSpace().all()].length).toBeGreaterThan(0);

    click(view.host.querySelector('[data-testid="mep-studio-autosize"]'));
    click(view.host.querySelector('[data-testid="mep-studio-tab-runs"]'));
    click(view.host.querySelector('[data-testid="mep-studio-tab-equipment"]'));
    click(view.host.querySelector('[data-testid="mep-studio-check"]'));
    click(view.host.querySelector('[data-testid="mep-studio-open-coord"]'));
    expect(events).toContain("coordination");
    off();
    view.unmount();
  });

  it("toggles Slope Heatmap overlay in Site & Civil Studio", () => {
    const { drawing, session } = makeSession("site-hm", "SiteHM");
    const view = mount(<SiteWorkspaceViewport drawing={drawing} session={session} />);
    expect(view.host.querySelector('[data-testid="site-studio-heatmap-layer"]')).toBeNull();
    click(view.host.querySelector('[data-testid="site-studio-heatmap-toggle"]'));
    expect(view.host.querySelector('[data-testid="site-studio-heatmap-layer"]')).not.toBeNull();
    view.unmount();
  });

  it("shows coverage badge and Schedules Studio jump in Specifications Studio", () => {
    const { drawing, session } = makeSession("spec-cov", "SpecCov");
    drawing.setMaterial(makePresetMaterial("OakWood", "mat-oak"));
    const events: string[] = [];
    const off = bus.on("pane:mode", ({ mode }) => events.push(mode));

    const view = mount(<SpecWorkspaceViewport drawing={drawing} session={session} />);
    const badge = view.host.querySelector('[data-testid="spec-studio-coverage-badge"]');
    expect(badge?.textContent).toContain("0/1");

    click(view.host.querySelector('[data-testid="spec-studio-open-schedules"]'));
    expect(events).toContain("schedules");
    off();
    view.unmount();
  });

  it("renders Coordination Studio single-row toolbar cleanly", () => {
    const { drawing, session } = makeSession("coord-tb", "CoordTB");
    const view = mount(<CoordinationWorkspaceViewport drawing={drawing} session={session} />);
    const tb = view.host.querySelector('[data-testid="coord-studio-toolbar"]') as HTMLElement | null;
    expect(tb?.style.flexWrap).toBe("nowrap");
    view.unmount();
  });

  it("persists studio state across unmount/remount and toggles 3D previews in Site and Millwork Studios", () => {
    const { drawing, session } = makeSession("persist-3d", "Persist3D");

    const mw1 = mount(<MillworkWorkspaceViewport drawing={drawing} session={session} />);
    expect(mw1.host.querySelector('[data-testid="millwork-studio-3d-pane"]')).toBeNull();
    click(mw1.host.querySelector('[data-testid="millwork-studio-3d-toggle"]'));
    expect(mw1.host.querySelector('[data-testid="millwork-studio-3d-pane"]')).not.toBeNull();
    click(mw1.host.querySelector('[data-testid="millwork-studio-tab-bom"]'));
    mw1.unmount();

    const mw2 = mount(<MillworkWorkspaceViewport drawing={drawing} session={session} />);
    expect(mw2.host.querySelector('[data-testid="millwork-studio-3d-pane"]')).not.toBeNull();
    mw2.unmount();

    const site1 = mount(<SiteWorkspaceViewport drawing={drawing} session={session} />);
    expect(site1.host.querySelector('[data-testid="site-studio-3d-pane"]')).toBeNull();
    click(site1.host.querySelector('[data-testid="site-studio-3d-toggle"]'));
    expect(site1.host.querySelector('[data-testid="site-studio-3d-pane"]')).not.toBeNull();
    click(site1.host.querySelector('[data-testid="site-studio-heatmap-toggle"]'));
    site1.unmount();

    const site2 = mount(<SiteWorkspaceViewport drawing={drawing} session={session} />);
    expect(site2.host.querySelector('[data-testid="site-studio-3d-pane"]')).not.toBeNull();
    expect(site2.host.querySelector('[data-testid="site-studio-heatmap-layer"]')).not.toBeNull();
    site2.unmount();

    const mep1 = mount(<MepWorkspaceViewport drawing={drawing} session={session} />);
    click(mep1.host.querySelector('[data-testid="mep-studio-add-sample"]'));
    mep1.unmount();

    const mep2 = mount(<MepWorkspaceViewport drawing={drawing} session={session} />);
    expect(mep2.host.querySelector('[data-testid="mep-studio-riser-svg"]')).not.toBeNull();
    mep2.unmount();
  });

  it("shows synced G-code line preview in CAM Studio CNC mode", () => {
    const { drawing, session } = makeSession("cam-gc", "CamGC");
    drawing.add(
      makePolyline(
        "cam-poly-1",
        [
          { x: 0, y: 0, bulge: 0 },
          { x: 60, y: 0, bulge: 0 },
          { x: 60, y: 40, bulge: 0 },
          { x: 0, y: 40, bulge: 0 },
        ],
        true,
        drawing.activeLayer,
      ),
    );
    addCamOperation(drawing, {
      kind: "profile",
      name: "Outline",
      enabled: true,
      toolId: "",
      cutDepth: 3,
      stepoverPct: 45,
      tabsCount: 2,
    });
    const view = mount(<CamWorkspaceViewport drawing={drawing} session={session} />);
    click(view.host.querySelector('[data-testid="cam-studio-mode-cnc"]'));
    expect(view.host.querySelector('[data-testid="cam-studio-gcode-line"]')).not.toBeNull();
    view.unmount();
  });
});
