// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSettingsStore } from "../../state/settingsStore";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../../commands/session";
import {
  addDocument,
  resetDocuments,
  setActiveWorkspaceMode,
} from "../../state/documents";
import { CamPanel } from "./CamPanel";
import { RenderPanel } from "./RenderPanel";
import { SpecsPanel } from "./SpecsPanel";
import { PropertiesPanel } from "./PropertiesPanel";
import { ActivityBar } from "./ActivityBar";
import { clearCamSetup, getCamSetup } from "../../state/camSetupStore";
import { clearCameraBookmarks } from "../../engine/render3d/cameraBookmarks";

function renderIntoDom(element: React.ReactElement): { host: HTMLDivElement; root: Root } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(element));
  return { host, root };
}

describe("Workspace-specific panels & filtered ActivityBar", () => {
  const cleanups: (() => void)[] = [];

  afterEach(() => {
    while (cleanups.length) cleanups.pop()!();
    document.body.innerHTML = "";
    useSettingsStore.getState().setDrafting({ showAllActivityPanels: false });
    resetDocuments();
    vi.restoreAllMocks();
  });

  it("renders CamPanel with configured post-processor, cutter tools, and CAM actions", () => {
    const { host, root } = renderIntoDom(<CamPanel />);
    cleanups.push(() => act(() => root.unmount()));
    expect(host.querySelector('[data-testid="cam-workspace-panel"]')).not.toBeNull();
    expect(host.textContent).toContain("GRBL");
    expect(host.textContent).toContain("Profile Check");
    expect(host.textContent).toContain("CNC G-Code");
  });

  it("renders RenderPanel with visual styles, lighting presets, and render actions", () => {
    const { host, root } = renderIntoDom(<RenderPanel />);
    cleanups.push(() => act(() => root.unmount()));
    expect(host.querySelector('[data-testid="render-workspace-panel"]')).not.toBeNull();
    expect(host.textContent).toContain("Showroom");
    expect(host.textContent).toContain("Render Image");
  });

  it("filters ActivityBar icons by workspace mode unless showAllActivityPanels is enabled", () => {
    const drawing = new Drawing("ws-panel-doc", "Plan");
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    addDocument({ drawing, session });
    expect(setActiveWorkspaceMode("cam")).toBe(true);
    useSettingsStore.getState().setDrafting({ showAllActivityPanels: false });

    const r1 = renderIntoDom(<ActivityBar api={null} session={session} />);
    expect(r1.host.querySelector('button[aria-label="CAM"]')).not.toBeNull();
    expect(r1.host.querySelector('button[aria-label="Materials"]')).toBeNull();
    act(() => r1.root.unmount());
    r1.host.remove();

    useSettingsStore.getState().setDrafting({ showAllActivityPanels: true });
    const r2 = renderIntoDom(<ActivityBar api={null} session={session} />);
    cleanups.push(() => act(() => r2.root.unmount()));
    expect(r2.host.querySelector('button[aria-label="CAM"]')).not.toBeNull();
    expect(r2.host.querySelector('button[aria-label="Materials"]')).not.toBeNull();
  });

  it("RenderPanel renders sun/shadows/ground/clip controls and saves/deletes camera bookmarks", () => {
    const drawing = new Drawing("ws-render-doc", "RenderDoc");
    cleanups.push(() => clearCameraBookmarks(drawing.id));
    const { host, root } = renderIntoDom(<RenderPanel drawing={drawing} />);
    cleanups.push(() => act(() => root.unmount()));

    expect(host.textContent).toContain("Sun & Shadows");
    expect(host.textContent).toContain("Ground Shadow Catcher");
    expect(host.textContent).toContain("Camera & Section Clip");

    const input = host.querySelector('input[placeholder="View bookmark name…"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "Hero Angle");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const saveBtn = [...host.querySelectorAll("button")].find((b) => b.textContent === "Save")!;
    expect(saveBtn).toBeDefined();
    act(() => saveBtn.click());
    expect(host.textContent).toContain("Hero Angle");

    const delBtn = host.querySelector('button[aria-label="Delete"]') as HTMLButtonElement;
    expect(delBtn).not.toBeNull();
    act(() => delBtn.click());
    expect(host.textContent).not.toContain("Hero Angle");
  });

  it("CamPanel manages persistent stock, active cutter, and operations stack per drawing", () => {
    const drawing = new Drawing("ws-cam-doc", "CamDoc");
    cleanups.push(() => clearCamSetup(drawing));
    const { host, root } = renderIntoDom(<CamPanel drawing={drawing} />);
    cleanups.push(() => act(() => root.unmount()));

    expect(host.textContent).toContain("Stock Setup");
    expect(host.textContent).toContain("Operations Stack");

    const addPocket = [...host.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Pocket"),
    )!;
    expect(addPocket).toBeDefined();
    act(() => addPocket.click());
    expect(getCamSetup(drawing).operations.some((op) => op.kind === "pocket")).toBe(true);

    const removeBtns = host.querySelectorAll('button[aria-label="Remove operation"]');
    expect(removeBtns.length).toBeGreaterThan(0);
    const countBefore = getCamSetup(drawing).operations.length;
    act(() => (removeBtns[0] as HTMLButtonElement).click());
    expect(getCamSetup(drawing).operations.length).toBe(countBefore - 1);
  });

  it("PropertiesPanel shows Drawing Overview when nothing is selected", () => {
    const drawing = new Drawing("ws-prop-doc", "PropDoc");
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    addDocument({ drawing, session });
    setActiveWorkspaceMode("modeling3d");

    const { host, root } = renderIntoDom(<PropertiesPanel drawing={drawing} session={session} />);
    cleanups.push(() => act(() => root.unmount()));

    const overview = host.querySelector('[data-testid="properties-overview"]');
    expect(overview).not.toBeNull();
    expect(overview!.textContent).toContain("Drawing Overview");
    expect(overview!.textContent).toContain("3D & Parametric");
    expect(overview!.textContent).toContain("Model");
    expect(overview!.textContent).toContain("Objects");
  });

  it("SpecsPanel renders CSI quick-add presets, completeness pill, submittal chips, and Fill 3-Part template", () => {
    const drawing = new Drawing("ws-specs-doc", "SpecsDoc");
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    const { host, root } = renderIntoDom(<SpecsPanel drawing={drawing} session={session} />);
    cleanups.push(() => act(() => root.unmount()));

    const starterBtn = host.querySelector<HTMLButtonElement>('[data-testid="specs-load-starter"]')!;
    act(() => starterBtn.click());
    expect(host.querySelector('[data-testid="spec-completeness-pill"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="spec-export-submittals"]')).not.toBeNull();

    // Select first section row and test Fill 3-Part + submittal chips
    const row = host.querySelector<HTMLElement>('[data-testid="specs-section-row"]')!;
    act(() => row.click());
    const fillBtn = host.querySelector<HTMLButtonElement>('[data-testid="spec-fill-template"]')!;
    act(() => fillBtn.click());
    expect(host.querySelector('[data-testid="spec-submittal-chips"]')).not.toBeNull();
  });
});
