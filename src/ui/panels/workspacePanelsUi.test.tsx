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
import { ActivityBar } from "./ActivityBar";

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
});
