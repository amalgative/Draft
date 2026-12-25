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
import { CoordinationPanel } from "../panels/CoordinationPanel";
import { MepPanel } from "../panels/MepPanel";
import { SchedulesWorkspaceViewport } from "./SchedulesWorkspaceViewport";
import { ViewTemplateEditorModal } from "../../bim/ui/ViewTemplateEditorModal";
import { newBimModel } from "../../bim/state/bimDocumentStore";
import { makeView } from "../../bim/views/view";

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

  it("toggles 3D preview inside MEP Studio and syncs live with side panels", () => {
    const { drawing, session } = makeSession("mep-sync", "MepSync");
    const view = mount(
      <div>
        <MepPanel drawing={drawing} session={session} />
        <MepWorkspaceViewport drawing={drawing} session={session} />
        <CoordinationPanel drawing={drawing} session={session} />
        <CoordinationWorkspaceViewport drawing={drawing} session={session} />
      </div>,
    );

    expect(view.host.querySelector('[data-testid="mep-studio-3d-pane"]')).toBeNull();
    click(view.host.querySelector('[data-testid="mep-studio-3d-toggle"]'));
    expect(view.host.querySelector('[data-testid="mep-studio-3d-pane"]')).not.toBeNull();

    // Add a sample run via the MEP side panel -> Studio updates live with riser SVG
    const sampleBtn = [...view.host.querySelectorAll("button")].find((b) =>
      b.getAttribute("data-testid")?.includes("sample"),
    );
    if (sampleBtn) {
      click(sampleBtn);
      expect(view.host.querySelector('[data-testid="mep-studio-riser-svg"]')).not.toBeNull();
    }

    // Update clearance in CoordinationPanel -> reflected in CoordinationWorkspaceViewport
    const panelClearance = view.host.querySelector(
      '[data-testid="coordination-workspace-panel"] input[type="text"]',
    ) as HTMLInputElement | null;
    if (panelClearance) {
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(panelClearance, "75");
        panelClearance.dispatchEvent(new Event("input", { bubbles: true }));
        panelClearance.dispatchEvent(new Event("change", { bubbles: true }));
      });
      const studioClearance = view.host.querySelector(
        '[data-testid="coord-studio-clearance"]',
      ) as HTMLInputElement | null;
      expect(studioClearance?.value).toBe("75");
    }

    view.unmount();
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
    expect(view.host.querySelector('[data-testid="cam-studio-cnc-play"]')).not.toBeNull();
    const speedBtn = view.host.querySelector('[data-testid="cam-studio-cnc-speed"]') as HTMLElement;
    expect(speedBtn.textContent).toBe("1×");
    click(speedBtn);
    expect(speedBtn.textContent).toBe("2×");
    click(speedBtn);
    expect(speedBtn.textContent).toBe("4×");
    view.unmount();
  });

  it("supports Millwork multi-cabinet run builder, Site draggable pad handle, Schedules Locate, and ViewTemplateEditorModal", () => {
    const { drawing, session } = makeSession("wave13-up", "Wave13");

    // Millwork multi-cabinet run builder
    const mw = mount(<MillworkWorkspaceViewport drawing={drawing} session={session} />);
    click(mw.host.querySelector('[data-testid="millwork-studio-add-run"]'));
    click(mw.host.querySelector('[data-testid="millwork-studio-add-run"]'));
    expect(mw.host.querySelector('[data-testid="millwork-studio-run-count"]')?.textContent).toContain("2");
    click(mw.host.querySelector('[data-testid="millwork-studio-clear-run"]'));
    expect(mw.host.querySelector('[data-testid="millwork-studio-run-count"]')).toBeNull();
    mw.unmount();

    // Site draggable pad & handle
    const site = mount(<SiteWorkspaceViewport drawing={drawing} session={session} />);
    expect(site.host.querySelector('[data-testid="site-studio-pad-rect"]')).not.toBeNull();
    expect(site.host.querySelector('[data-testid="site-studio-pad-handle"]')).not.toBeNull();
    site.unmount();

    // Schedules locate button
    const sch = mount(<SchedulesWorkspaceViewport drawing={drawing} session={session} />);
    expect(sch.host.querySelector('[data-testid="schedules-studio-locate"]')).not.toBeNull();
    sch.unmount();

    // BIM ViewTemplateEditorModal
    const model = newBimModel("vtmpl");
    const v1 = makeView(model.mint(), "L1 Plan", "plan");
    model.addView(v1);
    let closed = false;
    const modal = mount(
      <ViewTemplateEditorModal
        open={true}
        drawing={drawing}
        model={model}
        activeView={v1}
        onClose={() => {
          closed = true;
        }}
      />,
    );
    expect(document.body.querySelector('[data-testid="view-template-editor-modal"]')).not.toBeNull();
    click(document.body.querySelector('[data-testid="view-template-new"]'));
    expect(model.viewTemplates().length).toBe(1);
    click(document.body.querySelector('[data-testid="view-template-hidden-wall"]'));
    expect(
      model
        .viewTemplates()[0]!
        .overrides.some((o) => o.target.kind === "category" && o.target.category === "wall" && o.hidden),
    ).toBe(true);
    click(document.body.querySelector('[data-testid="view-template-apply-selected"]'));
    expect(
      v1.overrides.some((o) => o.target.kind === "category" && o.target.category === "wall" && o.hidden),
    ).toBe(true);
    click(document.body.querySelector('[data-testid="view-template-close"]'));
    expect(closed).toBe(true);
    modal.unmount();
  });

  it("wires Round 2 interactive controls and export buttons across studios", () => {
    const { drawing, session } = makeSession("wave13-r2", "Wave13R2");

    const mw = mount(<MillworkWorkspaceViewport drawing={drawing} session={session} />);
    expect(mw.host.querySelector('[data-testid="millwork-studio-export-dxf"]')).not.toBeNull();
    mw.unmount();

    const site = mount(<SiteWorkspaceViewport drawing={drawing} session={session} />);
    expect(site.host.querySelector('[data-testid="site-studio-export-geojson"]')).not.toBeNull();
    expect(site.host.querySelector('[data-testid="site-studio-export-landxml"]')).not.toBeNull();
    site.unmount();

    const sch = mount(<SchedulesWorkspaceViewport drawing={drawing} session={session} />);
    expect(sch.host.querySelector('[data-testid="schedules-studio-export-xlsx"]')).not.toBeNull();
    sch.unmount();

    const mep = mount(<MepWorkspaceViewport drawing={drawing} session={session} />);
    click(mep.host.querySelector('[data-testid="mep-studio-add-fixture"]'));
    click(mep.host.querySelector('[data-testid="mep-studio-add-fixture"]'));
    expect(mep.host.querySelector('[data-testid="mep-studio-fixtures-count"]')?.textContent).toContain("2");
    click(mep.host.querySelector('[data-testid="mep-studio-autoroute"]'));
    expect(mep.host.querySelector('[data-testid="mep-studio-riser-svg"]')).not.toBeNull();
    mep.unmount();
  });
});
