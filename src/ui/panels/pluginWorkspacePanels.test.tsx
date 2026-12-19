// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../../engine/scene/entity";
import { CommandSession } from "../../commands/session";
import { bus } from "../../ipc/bus";
import { CoordinationPanel } from "./CoordinationPanel";
import { MillworkPanel } from "./MillworkPanel";
import { SitePanel } from "./SitePanel";
import { MepPanel } from "./MepPanel";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(node: React.ReactNode): HTMLElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

function makeDoc() {
  const drawing = new Drawing("pw-doc", "PluginWorkspaces");
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return { drawing, session };
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
});

describe("Phase D plug-in workspace UI panels", () => {
  it("renders all 4 workspace panels with zero native <select> elements", () => {
    const { drawing, session } = makeDoc();

    const coord = mount(<CoordinationPanel drawing={drawing} session={session} />);
    expect(coord.querySelector('[data-testid="coordination-workspace-panel"]')).not.toBeNull();
    expect(coord.querySelectorAll("select")).toHaveLength(0);
    act(() => root?.unmount());
    host?.remove();

    const mill = mount(<MillworkPanel drawing={drawing} session={session} />);
    expect(mill.querySelector('[data-testid="millwork-workspace-panel"]')).not.toBeNull();
    expect(mill.querySelectorAll("select")).toHaveLength(0);
    act(() => root?.unmount());
    host?.remove();

    const site = mount(<SitePanel drawing={drawing} session={session} />);
    expect(site.querySelector('[data-testid="site-workspace-panel"]')).not.toBeNull();
    expect(site.querySelectorAll("select")).toHaveLength(0);
    act(() => root?.unmount());
    host?.remove();

    const mep = mount(<MepPanel drawing={drawing} session={session} />);
    expect(mep.querySelector('[data-testid="mep-workspace-panel"]')).not.toBeNull();
    expect(mep.querySelectorAll("select")).toHaveLength(0);
  });

  it("wires interactive Phase 2 actions across Coordination, Millwork, Site, and MEP panels", () => {
    // 1. Coordination: run check -> group strip -> locate emits view:zoomWindow -> status cycles
    const cDoc = makeDoc();
    const s1: SolidEntity = {
      id: "s1",
      type: "solid",
      layerId: "S-COLS",
      ...DEFAULT_APPEARANCE,
      at: { x: 0, y: 0 },
      rotation: 0,
      elevation: 0,
      primitive: {
        kind: "extrusion",
        profileId: "s1",
        loop: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 400 }, { x: 0, y: 400 }],
        height: 3000,
      },
    };
    const m1: SolidEntity = {
      id: "m1",
      type: "solid",
      layerId: "M-DUCT",
      ...DEFAULT_APPEARANCE,
      at: { x: 100, y: -200 },
      rotation: 0,
      elevation: 2200,
      primitive: {
        kind: "extrusion",
        profileId: "m1",
        loop: [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 1000 }, { x: 0, y: 1000 }],
        height: 250,
      },
    };
    cDoc.drawing.add(s1);
    cDoc.drawing.add(m1);

    let zoomed = false;
    const off = bus.on("view:zoomWindow", () => {
      zoomed = true;
    });
    const coord = mount(<CoordinationPanel drawing={cDoc.drawing} session={cDoc.session} />);
    const runBtn = [...coord.querySelectorAll("button")].find((b) => b.textContent === "Run Check")!;
    act(() => runBtn.click());
    expect(coord.querySelector('[data-testid="coord-discipline-groups"]')).not.toBeNull();
    const locBtn = coord.querySelector<HTMLButtonElement>('[data-testid="coord-locate-clash-1"]')!;
    act(() => locBtn.click());
    off();
    expect(zoomed).toBe(true);
    expect(cDoc.drawing.selected.size).toBe(2);

    const statusBtn = coord.querySelector<HTMLButtonElement>('[data-testid="coord-status-clash-1"]')!;
    expect(statusBtn.textContent).toBe("Open");
    act(() => statusBtn.click());
    expect(statusBtn.textContent).toBe("Reviewed");
    act(() => root?.unmount());
    host?.remove();

    // 2. Millwork: hardware BOM + shop elevation
    const mwDoc = makeDoc();
    const mill = mount(<MillworkPanel drawing={mwDoc.drawing} session={mwDoc.session} />);
    expect(mill.querySelector('[data-testid="millwork-hardware-bom"]')).not.toBeNull();
    const elevBtn = mill.querySelector<HTMLButtonElement>('[data-testid="millwork-elevation-btn"]')!;
    act(() => elevBtn.click());
    expect([...mwDoc.drawing.modelSpace().all()].some((e) => e.id.includes("mw:elev:"))).toBe(true);
    act(() => root?.unmount());
    host?.remove();

    // 3. Site: generate emits 3D surface mesh + setbacks + slope readout
    const stDoc = makeDoc();
    const site = mount(<SitePanel drawing={stDoc.drawing} session={stDoc.session} />);
    const genBtn = site.querySelector<HTMLButtonElement>('[data-testid="site-generate-btn"]')!;
    act(() => genBtn.click());
    expect([...stDoc.drawing.modelSpace().all()].some((e) => e.type === "surface")).toBe(true);
    expect([...stDoc.drawing.modelSpace().all()].some((e) => e.id === "site:setback:outline")).toBe(true);
    expect(site.querySelector('[data-testid="site-results-card"]')?.textContent).toContain("%");
    act(() => root?.unmount());
    host?.remove();

    // 4. MEP: auto-size + add run (with fitting) + clear
    const mpDoc = makeDoc();
    const mep = mount(<MepPanel drawing={mpDoc.drawing} session={mpDoc.session} />);
    const sizeBtn = mep.querySelector<HTMLButtonElement>('[data-testid="mep-autosize-btn"]')!;
    act(() => sizeBtn.click());
    const addBtn = mep.querySelector<HTMLButtonElement>('[data-testid="mep-add-btn"]')!;
    act(() => addBtn.click());
    expect([...mpDoc.drawing.modelSpace().all()].some((e) => e.id.includes(":fit:"))).toBe(true);
    const clearBtn = mep.querySelector<HTMLButtonElement>('[data-testid="mep-clear-btn"]')!;
    act(() => clearBtn.click());
    expect([...mpDoc.drawing.modelSpace().all()].filter((e) => e.generatedBy === "workspace:mep")).toHaveLength(0);
  });
});
