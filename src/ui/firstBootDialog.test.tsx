// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import "../i18n/locales";
import { FirstBootDialog } from "./FirstBootDialog";
import { useSettingsStore } from "../state/settingsStore";
import {
  hasCompletedFirstBoot,
  openFirstBoot,
  resetFirstBootForTests,
} from "../state/firstBoot";
import { DEFAULT_UNITS } from "../engine/units/units";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  localStorage.clear();
  resetFirstBootForTests();
  useSettingsStore.getState().setDrafting({
    language: "en-US",
    defaultUnitSystem: "auto",
    uiTheme: "dark",
    showRibbon: true,
    showToolbars: false,
    vportArrangement: "third-angle",
  });
  useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS });
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
  resetFirstBootForTests();
  useSettingsStore.getState().setDrafting({
    language: "en-US",
    defaultUnitSystem: "auto",
    uiTheme: "dark",
    showRibbon: true,
    showToolbars: false,
    vportArrangement: "third-angle",
  });
  useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS });
});

function mount() {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    openFirstBoot();
    root!.render(<FirstBootDialog />);
  });
  return host;
}

describe("FirstBootDialog", () => {
  it("opens on request, switches non-US languages to metric defaults, and persists on Start", () => {
    const el = mount();
    expect(el.querySelector('[role="dialog"]')).not.toBeNull();
    expect(hasCompletedFirstBoot()).toBe(false);

    // Open the Language <Select> portal and select Japanese (ja-JP) or German (de-DE).
    const langTrigger = el.querySelectorAll<HTMLButtonElement>("button.uisel")[0]!;
    act(() => langTrigger.click());
    const deOpt = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) =>
      o.textContent?.includes("Deutsch"),
    )!;
    expect(deOpt).toBeDefined();
    act(() => {
      deOpt.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });

    // Resolved helper text should switch to Metric (millimeters) automatically.
    expect(el.textContent).toMatch(/millimeter|Millimeter/i);

    const startBtn = el.querySelector<HTMLButtonElement>("button.btn-primary")!;
    expect(startBtn).not.toBeNull();
    act(() => startBtn.click());

    expect(hasCompletedFirstBoot()).toBe(true);
    expect(useSettingsStore.getState().drafting.language).toBe("de-DE");
    expect(useSettingsStore.getState().drafting.vportArrangement).toBe("first-angle");
    expect(useSettingsStore.getState().units.baseUnit).toBe("millimeters");
    expect(useSettingsStore.getState().units.lengthType).toBe("decimal");
    expect(el.querySelector('[role="dialog"]')).toBeNull();
  });
});
