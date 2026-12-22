// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import {
  EMPTY_VISUAL_STYLE_BACKGROUNDS,
  THEME_VIEWPORT_DEFAULTS,
  applyViewportColors,
  resolve2dViewportBg,
  resolve3dViewportBg,
  resolveAutoStroke,
  resolveSheetBackdrop,
} from "./viewportColors";
import {
  SOLAR_LOCATION_PRESETS,
  applyLightingPreset,
  getLightingState,
  updateLightingState,
} from "../engine/render3d/lightingRig";
import { SunVisualDialog } from "../ui/SunVisualDialog";
import { StartScreen } from "../ui/StartScreen";
import { resetDocuments } from "../state/documents";

describe("Wave 1: Viewport Colors, Light Mode, Sun/Moon Dialog & Start Screen", () => {
  let host: HTMLDivElement | null = null;
  let root: Root | null = null;

  afterEach(() => {
    if (root) {
      act(() => root!.unmount());
      root = null;
    }
    if (host) {
      host.remove();
      host = null;
    }
    document.documentElement.removeAttribute("style");
    resetDocuments();
  });

  it("provides light 2D/3D/sheet defaults in light mode and auto-contrasting stroke", () => {
    const empty = {
      viewportBg2d: "",
      viewportBg3d: "",
      sheetBackdropColor: "",
      gridMinorColor: "",
      gridMajorColor: "",
      axisXColor: "",
      axisYColor: "",
      axisZColor: "",
      triadXColor: "",
      triadYColor: "",
      triadZColor: "",
      visualStyleBackgrounds: { ...EMPTY_VISUAL_STYLE_BACKGROUNDS },
    };

    const light2d = resolve2dViewportBg("light", empty);
    const light3d = resolve3dViewportBg("light", empty, "shaded");
    const lightSheet = resolveSheetBackdrop("light", empty);
    expect(light2d).toBe(THEME_VIEWPORT_DEFAULTS.light.bg2d);
    expect(light3d).toBe(THEME_VIEWPORT_DEFAULTS.light.bg3d);
    expect(lightSheet).toBe("#dde2e9");
    expect(resolveAutoStroke(light2d)).toBe("#1b1f27");
    expect(resolveAutoStroke("#14161a")).toBe("#e6e8ec");

    // Per-shade-mode 3D background overrides general 3D bg and 2D bg
    const withShade = {
      ...empty,
      viewportBg2d: "#101010",
      viewportBg3d: "#202020",
      visualStyleBackgrounds: { ...EMPTY_VISUAL_STYLE_BACKGROUNDS, xray: "#05101f" },
    };
    expect(resolve3dViewportBg("light", withShade, "xray")).toBe("#05101f");
    expect(resolve3dViewportBg("light", withShade, "shaded")).toBe("#202020");

    applyViewportColors("light", { ...empty, triadXColor: "#ff1122", sheetBackdropColor: "#cfd6df" });
    expect(document.documentElement.style.getPropertyValue("--canvas-bg")).toBe("#f5f7fa");
    expect(document.documentElement.style.getPropertyValue("--canvas-text")).toBe("#1b1f27");
    expect(document.documentElement.style.getPropertyValue("--sheet-backdrop")).toBe("#cfd6df");
    expect(document.documentElement.style.getPropertyValue("--triad-x")).toBe("#ff1122");
  });

  it("supports moon azimuth/elevation in night mode, shadows toggle, and solar locations in SunVisualDialog", () => {
    expect(SOLAR_LOCATION_PRESETS.length).toBeGreaterThanOrEqual(6);
    applyLightingPreset("night");
    updateLightingState({ shadowsEnabled: false, moonAzimuth: 240, moonElevation: 42 });
    const rig = getLightingState();
    expect(rig.preset).toBe("night");
    expect(rig.shadowsEnabled).toBe(false);
    expect(rig.moonAzimuth).toBe(240);
    expect(rig.moonElevation).toBe(42);

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root!.render(<SunVisualDialog open onClose={() => {}} />);
    });

    const shadowBox = host.querySelector('[data-testid="sun-dialog-shadows"]') as HTMLInputElement;
    expect(shadowBox).toBeTruthy();
    expect(shadowBox.checked).toBe(false);
    expect(host.querySelector('[data-testid="sun-dialog-moon-azimuth"]')).toBeTruthy();

    act(() => {
      shadowBox.click();
    });
    expect(getLightingState().shadowsEnabled).toBe(true);
  });

  it("keeps StartScreen clean without inline examples and opens Examples modal without arch2d", () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root!.render(<StartScreen />);
    });

    expect(host.querySelector('[data-testid="start-sample-cards"]')).toBeNull();
    const btn = host.querySelector('[data-testid="start-examples-btn"]') as HTMLButtonElement;
    expect(btn).toBeTruthy();

    act(() => {
      btn.click();
    });

    const modal = host.querySelector('[data-testid="start-examples-modal"]');
    expect(modal).toBeTruthy();
    const cards = [...modal!.querySelectorAll("[data-sample-id]")].map((el) =>
      el.getAttribute("data-sample-id"),
    );
    expect(cards).toEqual(["bimStudio", "pavilion3d", "cncPlate"]);
    expect(cards).not.toContain("arch2d");
  });
});
