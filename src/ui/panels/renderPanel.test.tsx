// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getLightingState, resetLightingStateForTests, updateLightingState } from "../../engine/render3d/lightingRig";
import { registerRender3DCapture } from "../../engine/render3d/renderCapture";
import { fovFromFocalLengthMm } from "../../engine/render3d/solarCalc";
import { useSettingsStore } from "../../state/settingsStore";
import { RenderPanel } from "./RenderPanel";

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

describe("RenderPanel (Render Studio)", () => {
  const cleanups: (() => void)[] = [];

  afterEach(() => {
    while (cleanups.length) cleanups.pop()!();
    document.body.innerHTML = "";
    resetLightingStateForTests();
    useSettingsStore.getState().setDrafting({ renderPresets: [] });
    vi.restoreAllMocks();
  });

  it("drives sky mode, tone mapping, solar study, 35mm lens presets, 2-point perspective, .amren save, and preview modal", async () => {
    const offCapture = registerRender3DCapture("test-pane", async () => new Uint8Array([137, 80, 78, 71]));
    cleanups.push(offCapture);

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    cleanups.push(() => act(() => root.unmount()));

    act(() => root.render(<RenderPanel />));

    pickSelectOption("Sky mode", "Physical sky");
    expect(getLightingState().skyMode).toBe("physicalSky");

    pickSelectOption("Tone mapping", "Neutral");
    expect(getLightingState().toneMapping).toBe("neutral");

    const solarToggle = host.querySelector<HTMLInputElement>('input[aria-label="Solar study"]')!;
    act(() => solarToggle.click());
    expect(getLightingState().solar.enabled).toBe(true);
    const prevEl = getLightingState().sunElevation;

    const timeSlider = host.querySelector<HTMLInputElement>('input[aria-label="Time of day"]')!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(timeSlider, "18");
      timeSlider.dispatchEvent(new Event("input", { bubbles: true }));
      timeSlider.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(getLightingState().sunElevation).not.toBe(prevEl);

    act(() => updateLightingState({ projection: "perspective" }));
    const lens35 = [...host.querySelectorAll("button")].find((b) => b.textContent === "35mm")!;
    act(() => lens35.click());
    expect(getLightingState().fov).toBeCloseTo(fovFromFocalLengthMm(35), 2);

    const twoPt = host.querySelector<HTMLInputElement>('input[aria-label="2-point perspective"]')!;
    act(() => twoPt.click());
    expect(getLightingState().twoPointPerspective).toBe(true);

    const saveAmren = [...host.querySelectorAll("button")].find((b) => b.textContent === "Save .amren")!;
    act(() => saveAmren.click());
    expect(useSettingsStore.getState().drafting.renderPresets?.length).toBe(1);

    const renderBtn = [...host.querySelectorAll("button")].find((b) => b.textContent === "Render Now")!;
    await act(async () => {
      renderBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(document.body.querySelector('[data-testid="render-preview-modal"]')).not.toBeNull();
    expect(document.body.querySelector('[data-testid="render-preview-res"]')?.textContent).toContain("1920");
  });
});
