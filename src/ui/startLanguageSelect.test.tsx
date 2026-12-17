// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import "../i18n/locales";
import { StartScreen } from "./StartScreen";
import { useSettingsStore } from "../state/settingsStore";
import { useUpdaterStore } from "../state/updaterStore";
import { IDLE } from "../updater/core/policy";
import { DEFAULT_UNITS } from "../engine/units/units";
import { CATALOG } from "../i18n/catalog";
import { effectiveLanguage } from "../i18n/localeMeta";
import { resetLanguageSource, setLanguageSource } from "../i18n/t";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  localStorage.clear();
  setLanguageSource(() => effectiveLanguage(useSettingsStore.getState().drafting.language));
  useUpdaterStore.setState({ ...IDLE });
  useSettingsStore.getState().setDrafting({
    language: "en-US",
    defaultUnitSystem: "auto",
  });
  useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS });
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
  resetLanguageSource();
  useUpdaterStore.setState({ ...IDLE });
  useSettingsStore.getState().setDrafting({
    language: "en-US",
    defaultUnitSystem: "auto",
  });
  useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS });
});

function mount() {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<StartScreen />));
  return host;
}

describe("StartScreen boot-up language picker", () => {
  it("renders top-right language picker without altering primary action order and switches language + auto metric units", () => {
    const el = mount();
    const bar = el.querySelector<HTMLElement>("[data-start-language-bar]");
    expect(bar).not.toBeNull();
    expect(el.textContent).toContain(CATALOG["start.title"]);

    act(() => useUpdaterStore.setState({ ...IDLE, stage: "available", version: "0.9.7" }));
    const labels = [...el.querySelectorAll("button")].map((b) => b.textContent);
    expect(labels.slice(0, 3)).toEqual(["New drawing", "Open a drawing", "Update to 0.9.7"]);

    const trigger = bar!.querySelector<HTMLButtonElement>("button.uisel")!;
    expect(trigger).not.toBeNull();
    act(() => trigger.click());

    const heOpt = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) =>
      o.textContent?.includes("עברית"),
    )!;
    expect(heOpt).toBeDefined();
    act(() => {
      heOpt.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });

    expect(useSettingsStore.getState().drafting.language).toBe("he-IL");
    expect(useSettingsStore.getState().units.baseUnit).toBe("millimeters");
    expect(useSettingsStore.getState().units.lengthType).toBe("decimal");
    expect(el.textContent).not.toContain(CATALOG["start.subtitle"]);
  });
});
