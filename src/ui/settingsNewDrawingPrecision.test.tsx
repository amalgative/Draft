// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SettingsPanel } from "./SettingsPanel";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { useSettingsStore } from "../state/settingsStore";
import { ALL_SETTING_ROWS } from "./settings/settingsSchema";
import { DEFAULT_PRECISION } from "../engine/units/units";
import { t } from "../i18n/t";

/**
 * ⛔ **Settings › Drawing › New drawings** (fix/106): the drafter's precision
 * for a new drawing, per kind. Number fields for decimal places (0 to 8) and a
 * dropdown for the smallest inch fraction — neither is on/off, so neither is a
 * toggle. They write the PREFERENCE (`drafting`), never the open drawing's
 * units.
 */
let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  useSettingsStore.getState().setDrafting({
    precisionMillimeters: DEFAULT_PRECISION.millimeters,
    precisionCentimeters: DEFAULT_PRECISION.centimeters,
    precisionMeters: DEFAULT_PRECISION.meters,
    precisionInchFraction: DEFAULT_PRECISION.inchFraction,
    precisionInchDecimals: DEFAULT_PRECISION.inchDecimals,
  });
});

const open = (): HTMLElement => {
  const d = new Drawing("d", "Test");
  const session = new CommandSession(d, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<SettingsPanel open onClose={() => {}} session={session} openGroup={{ group: "Drawing", at: 1 }} />));
  const tab = [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === t("settings.sub.newDrawingPrecision"));
  expect(tab, "no New drawings sub-tab in Drawing").toBeDefined();
  act(() => tab!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  return document.body;
};

/** The row whose label reads `label`. */
const rowFor = (el: HTMLElement, labelKey: Parameters<typeof t>[0]): HTMLElement => {
  const row = [...el.querySelectorAll<HTMLElement>(".frow")].find((r) => r.textContent?.includes(t(labelKey)));
  expect(row, `no row for ${labelKey}`).toBeDefined();
  return row!;
};

/** Type into a React-controlled input — the native setter, then an input event. */
const typeInto = (input: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

describe("⛔ the New drawings rows", () => {
  it("⛔ five rows, each the drafter's preference (not the drawing's units), each owned by UNITS", () => {
    const rows = ALL_SETTING_ROWS.filter((r) => r.key.startsWith("precision"));
    expect(rows.map((r) => [r.key, r.slice ?? "drafting", r.command, r.control.kind])).toEqual([
      ["precisionMillimeters", "drafting", "UNITS", "number"],
      ["precisionCentimeters", "drafting", "UNITS", "number"],
      ["precisionMeters", "drafting", "UNITS", "number"],
      ["precisionInchFraction", "drafting", "UNITS", "choice"],
      ["precisionInchDecimals", "drafting", "UNITS", "number"],
    ]);
  });

  it("⛔ a number field writes a NUMBER of places, clamped 0 to 8", () => {
    const input = rowFor(open(), "settings.precisionMillimeters.label").querySelector<HTMLInputElement>('input[type="number"]')!;
    expect(input.value).toBe("0");
    typeInto(input, "2");
    expect(useSettingsStore.getState().drafting.precisionMillimeters).toBe(2);
    typeInto(input, "12");
    expect(useSettingsStore.getState().drafting.precisionMillimeters).toBe(8);
    expect(useSettingsStore.getState().units.decimalPlaces, "the open drawing's own precision is untouched").toBe(4);
  });

  it("⛔ the fraction dropdown offers 1/2 to 1/128 and writes the NUMBER", () => {
    const row = rowFor(open(), "settings.precisionInchFraction.label");
    const trigger = row.querySelector<HTMLElement>('button, [role="combobox"]')!;
    expect(trigger.textContent).toContain("1/16");
    act(() => trigger.click());
    const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(options.map((o) => o.textContent)).toEqual(["1/2", "1/4", "1/8", "1/16", "1/32", "1/64", "1/128"]);
    act(() => {
      options[6]!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    });
    expect(useSettingsStore.getState().drafting.precisionInchFraction).toBe(128);
  });
});

/** ⛔ The section's one field width — `settingsFieldWidths.test.ts` holds the rule for every section. */
describe("⛔ New drawings draws its fields at one width", () => {
  it("⛔ the open section carries its width class", () => {
    expect(open().querySelector("section.settings-w-m"), "the New drawings section has no width class").not.toBeNull();
  });
});
