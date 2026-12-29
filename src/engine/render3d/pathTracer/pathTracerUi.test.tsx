// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../../../engine/scene/drawing";
import { defaultLayers } from "../../../engine/scene/layer";
import { CommandSession } from "../../../commands/session";
import { getLightingState, resetLightingStateForTests } from "../../../engine/render3d/lightingRig";
import { RenderWorkspaceViewport } from "../../../ui/viewports/RenderWorkspaceViewport";

const cleanups: (() => void)[] = [];

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!();
  document.body.innerHTML = "";
});

function mountRenderStudio() {
  const drawing = new Drawing("pt-ui-doc", "PT Studio");
  drawing.setLayers(defaultLayers());
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  act(() => root.render(<RenderWorkspaceViewport drawing={drawing} session={session} />));
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return { host, drawing };
}

describe("RenderWorkspaceViewport Path Trace UI", () => {
  it("toggles Path Trace overlay, controls, Pause/Resume, Denoise, Re-sync, and cleans up", async () => {
    const { host } = mountRenderStudio();
    const toggle = host.querySelector<HTMLButtonElement>('[data-testid="render-studio-pathtrace-toggle"]')!;
    expect(toggle).not.toBeNull();
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(host.querySelector('[data-testid="render-studio-pt-canvas"]')).toBeNull();

    await act(async () => {
      toggle.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector('[data-testid="render-studio-pt-canvas"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="render-studio-pt-controls"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="render-studio-pt-status"]')).not.toBeNull();

    const pauseBtn = host.querySelector<HTMLButtonElement>('[data-testid="render-studio-pt-pause"]')!;
    expect(pauseBtn.textContent).toBe("Pause");
    act(() => pauseBtn.click());
    expect(pauseBtn.textContent).toBe("Resume");

    const denoiseBox = host.querySelector<HTMLInputElement>('[data-testid="render-studio-pt-denoise"]')!;
    expect(denoiseBox.checked).toBe(true);
    act(() => denoiseBox.click());
    expect(denoiseBox.checked).toBe(false);

    const resyncBtn = host.querySelector<HTMLButtonElement>('[data-testid="render-studio-pt-resync"]')!;
    expect(resyncBtn).not.toBeNull();
    act(() => resyncBtn.click());

    // Capture PNG in Path Trace mode triggers cleanly without unhandled errors
    const captureBtn = host.querySelector<HTMLButtonElement>('[data-testid="render-studio-capture"]')!;
    await act(async () => {
      captureBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    // Toggling off unmounts canvas and controls cleanly
    act(() => toggle.click());
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(host.querySelector('[data-testid="render-studio-pt-canvas"]')).toBeNull();
    expect(host.querySelector('[data-testid="render-studio-pt-controls"]')).toBeNull();
  });

  it("applies Environment Gallery looks and adds Materials via categorized swatch grid", () => {
    resetLightingStateForTests();
    const { host, drawing } = mountRenderStudio();

    const envGallery = host.querySelector('[data-testid="render-studio-env-gallery"]');
    expect(envGallery).not.toBeNull();
    const goldenBtn = host.querySelector<HTMLButtonElement>('[data-testid="render-studio-env-look-goldenHour"]')!;
    expect(goldenBtn).not.toBeNull();
    act(() => goldenBtn.click());
    const rig = getLightingState();
    expect(rig.preset).toBe("warm");
    expect(rig.solar.enabled).toBe(true);
    expect(rig.solar.hour).toBeCloseTo(17.5, 2);

    const gallery = host.querySelector('[data-testid="render-studio-preset-gallery"]');
    expect(gallery).not.toBeNull();
    const woodCat = host.querySelector<HTMLButtonElement>('[data-testid="material-preset-cat-wood"]')!;
    act(() => woodCat.click());
    expect(host.querySelector('[data-testid="material-preset-swatch-WalnutWood"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="material-preset-swatch-Brass"]')).toBeNull();

    const walnutBtn = host.querySelector<HTMLButtonElement>('[data-testid="material-preset-swatch-WalnutWood"]')!;
    act(() => walnutBtn.click());
    expect(drawing.materials().some((m) => m.name === "WalnutWood")).toBe(true);
  });
});
