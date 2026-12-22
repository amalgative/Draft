// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { DEFAULT_APPEARANCE } from "../engine/scene/entity";
import { availableWorkspaceModes, showCurrentBarForMode } from "../engine/workspaceModes";
import { ACTIVITY_PANELS } from "../commands/panels";
import {
  DEFAULT_FDM_SETTINGS,
  analyzeFdmPart,
  generateFdmGcode,
} from "../engine/cam/fdmPrint";
import { SpecsPanel } from "./panels/SpecsPanel";
import { CamPanel } from "./panels/CamPanel";
import { MepPanel } from "./panels/MepPanel";
import { SitePanel } from "./panels/SitePanel";
import { RenderPanel } from "./panels/RenderPanel";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(node: React.ReactNode): HTMLElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

function makeDoc(id = "w5-doc") {
  const drawing = new Drawing(id, "Wave5");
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

describe("Wave 5 Workspaces, Specs, and 3D Print (FDM)", () => {
  it("registers the specs workspace mode and panel", () => {
    expect(availableWorkspaceModes().some((m) => m.id === "specs")).toBe(true);
    expect(ACTIVITY_PANELS.some((p) => p.id === "specs" && p.group === "workspace")).toBe(true);
    expect(showCurrentBarForMode("specs")).toBe(false);
  });

  it("loads CSI starter and adds/filters sections in standalone SpecsPanel", () => {
    const { drawing, session } = makeDoc("w5-specs");
    const el = mount(<SpecsPanel drawing={drawing} session={session} />);
    expect(el.querySelector('[data-testid="specs-workspace-panel"]')).not.toBeNull();
    expect(el.querySelectorAll("select")).toHaveLength(0);

    const loadBtn = el.querySelector<HTMLButtonElement>('[data-testid="specs-load-starter"]')!;
    act(() => loadBtn.click());
    const initialCount = el.querySelectorAll('[data-testid="specs-section-row"]').length;
    expect(initialCount).toBeGreaterThan(5);

    act(() => el.querySelector<HTMLButtonElement>('[data-testid="specs-add-toggle"]')!.click());
    const codeInput = el.querySelector<HTMLInputElement>('[data-testid="specs-new-code"]')!;
    const titleInput = el.querySelector<HTMLInputElement>('[data-testid="specs-new-title"]')!;
    act(() => {
      const setVal = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setVal.call(codeInput, "99 99 00");
      codeInput.dispatchEvent(new Event("input", { bubbles: true }));
      setVal.call(titleInput, "Custom Test Spec");
      titleInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => el.querySelector<HTMLButtonElement>('[data-testid="specs-new-submit"]')!.click());
    expect(el.querySelectorAll('[data-testid="specs-section-row"]').length).toBe(initialCount + 1);
  });

  it("analyzes FDM print parts and generates valid Marlin G-code", () => {
    const empty = analyzeFdmPart(undefined, DEFAULT_FDM_SETTINGS);
    expect(empty.warnings).toContain("no_geometry");

    const { drawing } = makeDoc("w5-fdm");
    drawing.add({
      id: drawing.nextId(),
      type: "line",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      a: { x: 0, y: 0 },
      b: { x: 60, y: 40 },
    });
    const fit = analyzeFdmPart(drawing, DEFAULT_FDM_SETTINGS);
    expect(fit.fitsBed).toBe(true);
    expect(fit.layerCount).toBe(100);
    expect(fit.filamentGrams).toBeGreaterThan(0);

    const big = analyzeFdmPart(drawing, { ...DEFAULT_FDM_SETTINGS, bedX: 30 });
    expect(big.fitsBed).toBe(false);
    expect(big.warnings).toContain("exceeds_bed");

    const res = generateFdmGcode(drawing, DEFAULT_FDM_SETTINGS);
    expect(res.gcode).toContain("G28");
    expect(res.gcode).toContain(";LAYER:1");
    expect(res.gcode).toContain("M104 S0");
    expect(res.lineCount).toBeGreaterThan(20);
  });

  it("switches CamPanel to 3D Print (FDM) mode and renders KPI headers across workspaces", () => {
    const { drawing, session } = makeDoc("w5-panels");
    const cam = mount(<CamPanel drawing={drawing} session={session} />);
    expect(cam.querySelector('[data-testid="cam-workspace-header"]')).not.toBeNull();
    expect(cam.querySelectorAll("select")).toHaveLength(0);
    const fdmBtn = cam.querySelector<HTMLButtonElement>('[data-cam-mode="fdm"]')!;
    act(() => fdmBtn.click());
    expect(cam.querySelector('[data-testid="cam-fdm-view"]')).not.toBeNull();
    expect(cam.querySelector('[data-testid="cam-fdm-export-gcode"]')).not.toBeNull();
    expect(cam.querySelectorAll("select")).toHaveLength(0);
    act(() => root?.unmount());
    host?.remove();

    const mep = mount(<MepPanel drawing={drawing} session={session} />);
    expect(mep.querySelector('[data-testid="mep-workspace-header"]')).not.toBeNull();
    expect(mep.querySelectorAll("select")).toHaveLength(0);
    act(() => root?.unmount());
    host?.remove();

    const site = mount(<SitePanel drawing={drawing} session={session} />);
    expect(site.querySelector('[data-testid="site-workspace-header"]')).not.toBeNull();
    expect(site.querySelectorAll("select")).toHaveLength(0);
    act(() => root?.unmount());
    host?.remove();

    const render = mount(<RenderPanel drawing={drawing} session={session} />);
    expect(render.querySelector('[data-testid="render-workspace-header"]')).not.toBeNull();
    expect(render.querySelectorAll("select")).toHaveLength(0);
  });
});
