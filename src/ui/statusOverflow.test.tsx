// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../engine/scene/drawing";
import { useSettingsStore } from "../state/settingsStore";
import { installNativeContextMenuSuppressor } from "./nativeContextMenu";
import { StatusBar } from "./StatusBar";
import { fitToggles, toggleRoom } from "./statusOverflow";

/**
 * ⛔⛔ fix/125 — the status bar at a narrow width (the owner: fix now). On main at
 * 900 px the toggles ran off the bar's right end and took LWT and the settings gear
 * with them. Now: the readouts keep their room, the gear is ALWAYS there at the
 * right end, and the toggles that do not fit go behind a `»` — last first, each an
 * On / Off row. With the activity bar at the Bottom the free middle keeps room for
 * its row before the toggles take the rest.
 *
 * jsdom has no layout, so the bar is MEASURED through stubs: a 900 px bar, readouts
 * ending at 380 px, every chip 60 px wide, the gear 30 px.
 */
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

describe("fitToggles / toggleRoom", () => {
  it("all fit: all shown, no »", () => {
    expect(fitToggles([50, 50, 50], 200, 10, 30)).toBe(3);
  });
  it("too narrow: as many as fit WITH room for the », in order", () => {
    // 30 for the » + 10, then 60 + 10 each: 40 + 70 + 70 = 180 <= 200; a third would be 250.
    expect(fitToggles([60, 60, 60, 60], 200, 10, 30)).toBe(2);
  });
  it("⚠ the » is reserved FIRST: 145 px holds two 60 px chips alone, but only one beside the »", () => {
    // Found by a surviving mutant: the fixture above gives 2 with or without the
    // reservation. Here the two answers differ, so the » cannot be squeezed out.
    expect(fitToggles([60, 60, 60], 145, 10, 30)).toBe(1);
  });
  it("no room: none, only the »", () => {
    expect(fitToggles([60, 60], 20, 10, 30)).toBe(0);
  });
  it("the room is what is left between the readouts (+ the middle's minimum) and the gear", () => {
    expect(toggleRoom({ barInnerRight: 890, gearWidth: 30, readoutsEnd: 380, middleMin: 0, gap: 12 })).toBe(890 - 30 - 12 - (380 + 12 + 0 + 12));
    expect(toggleRoom({ barInnerRight: 890, gearWidth: 30, readoutsEnd: 380, middleMin: 150, gap: 12 })).toBe(890 - 30 - 12 - (380 + 12 + 150 + 12));
    expect(toggleRoom({ barInnerRight: 300, gearWidth: 30, readoutsEnd: 380, middleMin: 0, gap: 12 })).toBe(0);
  });
});

let root: Root | null = null;
let uninstall: (() => void) | null = null;
beforeEach(() => {
  const rect = (l: number, w: number) => ({ left: l, right: l + w, width: w, top: 0, bottom: 26, height: 26, x: l, y: 0, toJSON() {} }) as DOMRect;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    // The strip itself: the element whose own child is the gear.
    if (this.querySelector(":scope > .sb-gear")) return rect(0, 900);
    // The element just before the free middle: where the readouts end.
    if (this.nextElementSibling?.matches("[data-sb-middle], .rail-slot")) return rect(300, 80);
    return rect(0, 0);
  });
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
    if (this.hasAttribute("data-sb-toggle")) return 60;
    if (this.classList.contains("sb-gear")) return 30;
    return 0;
  });
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  uninstall?.();
  uninstall = null;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

const mount = (middle?: React.ReactNode) => {
  uninstall = installNativeContextMenuSuppressor(document);
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<StatusBar drawing={new Drawing("d", "Test")} middle={middle} />));
  return host.firstElementChild as HTMLElement;
};
const chips = (bar: Element) => [...bar.querySelectorAll<HTMLElement>("[data-sb-toggle]")].map((e) => e.dataset.sbToggle);

describe("⛔ the status bar at 900 px", () => {
  it("⛔ the toggles that do not fit go behind a », in order; the gear is LAST and always there", () => {
    const bar = mount();
    const shown = chips(bar);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length, "some went behind the »").toBeLessThan(11);
    expect(shown).toEqual(["SNAP", "GRID", "AXES", "ISO", "ORTHO", "POLAR", "OSNAP", "OTRACK", "DYNUCS", "DYN", "LWT"].slice(0, shown.length));
    expect(bar.querySelector("[data-sb-more]")).toBeTruthy();
    const kids = [...bar.children];
    expect(kids[kids.length - 1]!.classList.contains("sb-gear"), "the gear ends the bar").toBe(true);
  });

  it("⛔ the » lists the hidden ones as On / Off rows, and a row flips its toggle through the command", () => {
    const bar = mount();
    const hidden = ["SNAP", "GRID", "AXES", "ISO", "ORTHO", "POLAR", "OSNAP", "OTRACK", "DYNUCS", "DYN", "LWT"].slice(chips(bar).length);
    act(() => bar.querySelector<HTMLElement>("[data-sb-more]")!.click());
    const rows = [...document.querySelectorAll<HTMLElement>(".context-menu .context-menu-choices")];
    expect(rows.map((r) => r.querySelector(".context-menu-choices-label")!.textContent)).toEqual(hidden);
    const lwt = rows.find((r) => r.querySelector(".context-menu-choices-label")!.textContent === "LWT")!;
    const was = useSettingsStore.getState().drafting.showLineweights;
    act(() => [...lwt.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.getAttribute("aria-checked") !== "true")!.click());
    expect(useSettingsStore.getState().drafting.showLineweights).toBe(!was);
    act(() => useSettingsStore.getState().setDrafting({ showLineweights: was }));
  });

  it("⛔ with the activity bar's row in the middle, the toggles leave it room: fewer chips than without", () => {
    const without = chips(mount()).length;
    act(() => root?.unmount());
    document.body.innerHTML = "";
    const withRail = chips(mount(<div className="rail-slot" />)).length;
    expect(withRail).toBeLessThan(without);
  });
});
