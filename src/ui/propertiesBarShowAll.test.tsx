// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PropertiesBar } from "./PropertiesBar";
import { Drawing } from "../engine/scene/drawing";
import { useSettingsStore } from "../state/settingsStore";
import { registry } from "../commands/registry";
import { bus } from "../ipc/bus";
import type { CommandDef } from "../commands/types";

/**
 * ⛔⛔ fix/110 (2026-10-31) — the owner, driving fix/109's one-row bar in the
 * AppImage: *"the show all button doesnt flip off when you minimize one of the
 * buttons and re expand them all when you re click it seams to stop working
 * after the first use"*.
 *
 * The rule, as an INVARIANT of the state rather than a patch on one event:
 * **Show all is ON exactly when every group is showing.** Turning it on opens
 * all four, whatever was collapsed; collapsing any group turns it off and leaves
 * the others open; turning it off returns each group to its own state; turning
 * it on again opens all four — every time.
 *
 * ⚠ jsdom and the REAL store, as `propertiesBarCollapse.test.tsx` explains.
 */
let root: Root | null = null;
let host: HTMLDivElement | null = null;
const session = { activeCommand: null as CommandDef | null };

const mount = (): HTMLElement => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<PropertiesBar drawing={new Drawing("d", "Test")} session={session} />));
  return host;
};

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  session.activeCommand = null;
  useSettingsStore.getState().setDrafting({ propBarShowAll: false, collapsedPropBar: [], pinnedPropBar: [] });
});

const NAMES = ["Layer", "Text", "Dimension", "Hatch"] as const;
const toggle = (el: HTMLElement, name: string): HTMLButtonElement => {
  const t = [...el.querySelectorAll<HTMLButtonElement>("button.propbar-gtoggle")].find((b) => b.textContent === name);
  expect(t, `no ${name} toggle`).toBeDefined();
  return t!;
};
const showAllSwitch = (el: HTMLElement) =>
  el.querySelector<HTMLElement>('[aria-label="Show every properties-bar control"]')!;
/** What the drafter SEES: the switch's state and which groups are open. */
const switchOn = (el: HTMLElement) => showAllSwitch(el).getAttribute("aria-checked") === "true";
const open = (el: HTMLElement) => NAMES.filter((n) => toggle(el, n).getAttribute("aria-pressed") === "true");
/** One control from each group past its lead — present exactly when the group is open. */
const PROBE: Record<(typeof NAMES)[number], string> = {
  Layer: "Color",
  Text: "Text height",
  Dimension: "Dimension text height",
  Hatch: "Hatch pattern scale",
};
const controlsOpen = (el: HTMLElement) => NAMES.filter((n) => el.querySelector(`[aria-label="${PROBE[n]}"]`) !== null);

const click = (b: HTMLElement) => act(() => b.click());
const allOpen = (el: HTMLElement, when: string) => {
  expect(switchOn(el), `${when}: the Show all switch`).toBe(true);
  expect(open(el), `${when}: every toggle lit`).toEqual([...NAMES]);
  expect(controlsOpen(el), `${when}: every group's controls on the bar`).toEqual([...NAMES]);
};

describe("⛔⛔ Show all is ON exactly when every group is showing", () => {
  it("⛔⛔ the owner's sequence, cycled: collapse flips it off, and ON re-opens all four every time", () => {
    const el = mount();
    expect(switchOn(el)).toBe(false);

    click(showAllSwitch(el));
    allOpen(el, "Show all on");

    click(toggle(el, "Text"));
    expect(switchOn(el), "collapsing Text must flip Show all OFF, visibly").toBe(false);
    expect(open(el), "and leave the other three open").toEqual(["Layer", "Dimension", "Hatch"]);
    expect(controlsOpen(el)).toEqual(["Layer", "Dimension", "Hatch"]);

    click(showAllSwitch(el));
    allOpen(el, "Show all on again, after a collapse");

    click(toggle(el, "Layer"));
    expect(switchOn(el)).toBe(false);
    click(toggle(el, "Hatch"));
    expect(switchOn(el)).toBe(false);
    expect(open(el)).toEqual(["Text", "Dimension"]);

    click(showAllSwitch(el));
    allOpen(el, "Show all on after collapsing two");

    for (let cycle = 1; cycle <= 4; cycle++) {
      click(showAllSwitch(el));
      expect(switchOn(el), `cycle ${cycle}: off`).toBe(false);
      expect(open(el).length, `cycle ${cycle}: off is not still everything`).toBeLessThan(4);
      click(showAllSwitch(el));
      allOpen(el, `cycle ${cycle}: on`);
      click(toggle(el, NAMES[cycle % 4]));
      expect(switchOn(el), `cycle ${cycle}: collapsing ${NAMES[cycle % 4]}`).toBe(false);
      click(showAllSwitch(el));
      allOpen(el, `cycle ${cycle}: on after collapsing ${NAMES[cycle % 4]}`);
    }
  });

  it("⛔ turning Show all OFF returns each group to its own state — the context's and the drafter's", () => {
    useSettingsStore.getState().setDrafting({ pinnedPropBar: ["dim"] });
    const el = mount();
    session.activeCommand = registry.get("draw.text") ?? null;
    act(() => bus.emit("session:state", { busy: true }));
    expect(open(el), "TEXT raises Text; Dimension is the drafter's").toEqual(["Text", "Dimension"]);
    click(showAllSwitch(el));
    allOpen(el, "on");
    click(showAllSwitch(el));
    expect(switchOn(el)).toBe(false);
    expect(open(el), "back to what TEXT and the drafter asked for").toEqual(["Text", "Dimension"]);
  });

  /** fix/110's choice: the switch says what is TRUE, so opening the last group lights it. */
  it("⚠ opening the last closed group by hand turns Show all ON — and OFF still flips it", () => {
    const el = mount();
    for (const n of NAMES) click(toggle(el, n));
    allOpen(el, "all four opened by hand");
    click(showAllSwitch(el));
    expect(switchOn(el), "off must not be stuck on").toBe(false);
    expect(open(el).length).toBeLessThan(4);
  });

  it("⚠ a stuck state saved by fix/109 (Show all on, a group collapsed) reads OFF and one press opens all", () => {
    useSettingsStore.getState().setDrafting({ propBarShowAll: true, collapsedPropBar: ["text"] });
    const el = mount();
    expect(switchOn(el), "the switch must not claim everything is showing").toBe(false);
    click(showAllSwitch(el));
    allOpen(el, "one press");
  });
});
