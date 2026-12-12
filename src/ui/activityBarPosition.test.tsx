// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { createRoot, type Root } from "react-dom/client";
import type { DockviewApi } from "dockview";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import type { CommandDef } from "../commands/types";
import { registry } from "../commands/registry";
import { useSettingsStore } from "../state/settingsStore";
import { t } from "../i18n/t";
import { VISIBLE_PANELS } from "../commands/panels";
import { panelShownLabel } from "./shellText";
import { installNativeContextMenuSuppressor } from "./nativeContextMenu";
import { ActivityBar } from "./panels/ActivityBar";
import { RailSlot, RAIL_BUTTON_PX, RAIL_GAP_PX, railButtonCount } from "./panels/RailSlot";
import { MenuBar } from "./MenuBar";
import { StatusBar } from "./StatusBar";
import { ALL_SETTING_ROWS } from "./settings/settingsSchema";
import { write } from "./settings/settingPath";
import { placeRail, railHost, railPosition, RAIL_TIP_SIDE, ACTIVITY_BAR_POSITIONS } from "./panels/railPlacement";

/**
 * ⛔⛔ fix/124 — the owner: *"you should be able to pick where the activity bar is
 * located"*; *"right or left. for top or bottom it should be in the middle of the
 * file menu bar or status bar"*.
 *
 *   · ONE setting (`activityBarPosition`), written by every door: the rail's own
 *     right-click Position row, Settings ▸ Interface, and `ACTIVITYBAR Left / Right
 *     / Top / Bottom`.
 *   · Left / Right: the strip on that side. Top / Bottom: a ROW centred in the menu
 *     bar / status bar, never over the menus, the readouts or the toggles; what does
 *     not fit goes behind `»`, last first.
 *   · Hints open toward the drawing (`data-tip-side`).
 *
 * Right-clicks are real `contextmenu` events, with the document suppressor mounted.
 */
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let roots: Root[] = [];
let uninstall: (() => void) | null = null;
const initial = useSettingsStore.getInitialState().drafting;
afterEach(() => {
  act(() => roots.forEach((r) => r.unmount()));
  roots = [];
  uninstall?.();
  uninstall = null;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  useSettingsStore.getState().setDrafting({
    activityBarPosition: initial.activityBarPosition,
    showActivityBar: initial.showActivityBar,
    showMenuBar: initial.showMenuBar,
  });
});

const drawing = new Drawing("d1", "Test");
const session = () => {
  const s = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  return s;
};
const fakeApi = { getPanel: () => undefined } as unknown as DockviewApi;
const mount = (node: React.ReactNode, host: HTMLElement = document.createElement("div")): HTMLElement => {
  uninstall ??= installNativeContextMenuSuppressor(document);
  if (!host.isConnected) document.body.appendChild(host);
  const r = createRoot(host);
  roots.push(r);
  act(() => r.render(node));
  return host;
};
const rightClick = (el: Element): MouseEvent => {
  const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 30, clientY: 300, button: 2 });
  act(() => {
    el.dispatchEvent(ev);
  });
  return ev;
};
const menus = () => [...document.querySelectorAll<HTMLElement>(".context-menu")];
const setPosition = (p: string) => act(() => useSettingsStore.getState().setDrafting({ activityBarPosition: p as never }));
const position = () => useSettingsStore.getState().drafting.activityBarPosition;

describe("placeRail — centred on the BAR, clamped into the free slot, overflow last first", () => {
  const BTN = 30;
  it("centres the row on the bar when the middle is free", () => {
    // Bar 1000; menus take 0..300; the slot is 300..1000. 10 buttons = 300 px.
    const f = placeRail({ bar: 1000, slotLeft: 300, slotWidth: 700 }, 10, BTN);
    expect(f.shown).toBe(10);
    // Centre of the BAR is 500: the row spans 350..650, i.e. 50 px into the slot.
    expect(300 + f.shift + 150).toBe(500);
  });
  it("slides aside rather than cover the menus when the middle is taken", () => {
    // Menus 0..450 — the row centred on the bar would start at 350, under them.
    const f = placeRail({ bar: 1000, slotLeft: 450, slotWidth: 550 }, 10, BTN);
    expect(f.shift).toBe(0);
    expect(f.shown).toBe(10);
  });
  it("never runs past the slot's right end", () => {
    const f = placeRail({ bar: 1000, slotLeft: 0, slotWidth: 320 }, 10, BTN);
    expect(f.shift + 10 * BTN).toBeLessThanOrEqual(320);
  });
  it("⛔ too narrow: as many as fit, then a » — and the row still fits the slot", () => {
    const f = placeRail({ bar: 500, slotLeft: 300, slotWidth: 160 }, 14, BTN);
    expect(f.shown).toBe(4); // 4 × 30 + 30 for the » = 150 ≤ 160
    expect(f.shift + f.shown * BTN + BTN).toBeLessThanOrEqual(160);
  });
  it("no room at all: no buttons, only the »", () => {
    expect(placeRail({ bar: 300, slotLeft: 280, slotWidth: 20 }, 14, BTN).shown).toBe(0);
  });
});

describe("where the rail is drawn (`railHost`, the one decision App asks)", () => {
  it("Left / Right / Top / Bottom, off, and Top with the menu bar hidden", () => {
    expect(railHost(true, "left", true)).toBe("left");
    expect(railHost(true, "right", true)).toBe("right");
    expect(railHost(true, "top", true)).toBe("menubar");
    expect(railHost(true, "top", false)).toBe("strip");
    expect(railHost(true, "bottom", false)).toBe("statusbar");
    expect(railHost(false, "top", true)).toBeNull();
  });
  it("a value it does not know is Left (a settings file is editable by hand)", () => {
    expect(railPosition("diagonal")).toBe("left");
    expect(railHost(true, undefined, true)).toBe("left");
  });
  it("⛔ App draws it from railHost in all five places, and nowhere else", () => {
    const src = (readFileSync("src/ui/App.tsx", "utf8") as string).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(src).toMatch(/railHost\(drafting\.showActivityBar, drafting\.activityBarPosition, drafting\.showMenuBar\)/);
    for (const h of ["menubar", "strip", "left", "right", "statusbar"]) expect(src, h).toContain(`railAt === "${h}"`);
    expect(src.match(/<ActivityBar\b/g), "two strips, and the rows go through RailSlot").toHaveLength(2);
    expect(src).not.toMatch(/drafting\.showActivityBar &&/);
  });
});

describe("⛔ each position: the right container, orientation and hint side", () => {
  it("Left and Right: a vertical strip, hints toward the drawing", () => {
    for (const at of ["left", "right"] as const) {
      setPosition(at);
      const el = mount(<ActivityBar api={fakeApi} session={session()} />).querySelector<HTMLElement>(".activitybar")!;
      expect(el.classList.contains(`activitybar-${at}`)).toBe(true);
      expect(el.getAttribute("aria-orientation")).toBe("vertical");
      expect(el.getAttribute("data-tip-side")).toBe(RAIL_TIP_SIDE[at]);
      act(() => roots.forEach((r) => r.unmount()));
      roots = [];
    }
  });

  it("Top: a horizontal row INSIDE the menu bar, after the menus, hints downward", () => {
    setPosition("top");
    mount(<MenuBar session={session()} middle={<RailSlot api={fakeApi} session={session()} />} />);
    const bar = document.querySelector(".menubar")!;
    const rail = bar.querySelector<HTMLElement>(".activitybar")!;
    expect(rail).toBeTruthy();
    expect(rail.getAttribute("aria-orientation")).toBe("horizontal");
    expect(rail.getAttribute("data-tip-side")).toBe("bottom");
    // The menus come first; the row sits in the slot after them.
    const kids = [...bar.children];
    expect(kids.indexOf(bar.querySelector(".rail-slot")!)).toBeGreaterThan(kids.indexOf(bar.querySelector(".menu")!));
  });

  it("Bottom: a horizontal row INSIDE the status bar, between the readouts and the toggles, hints upward", () => {
    setPosition("bottom");
    mount(<StatusBar drawing={drawing} session={session()} middle={<RailSlot api={fakeApi} session={session()} />} />);
    const slot = document.querySelector<HTMLElement>(".rail-slot")!;
    const bar = slot.parentElement!;
    const rail = slot.querySelector<HTMLElement>(".activitybar")!;
    expect(rail.getAttribute("aria-orientation")).toBe("horizontal");
    expect(rail.getAttribute("data-tip-side")).toBe("top");
    const kids = [...bar.children];
    const at = kids.indexOf(slot);
    // Something (the readout) before it and something (the toggles) after it.
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(kids.length - 1);
    expect(kids.slice(at + 1).some((k) => /SNAP|OSNAP|GRID/.test(k.textContent ?? ""))).toBe(true);
  });

  it("⛔ a right-click on the rail IN the status bar opens the rail's menu only — not the bar's as well", () => {
    setPosition("bottom");
    mount(<StatusBar drawing={drawing} session={session()} middle={<RailSlot api={fakeApi} session={session()} />} />);
    const ev = rightClick(document.querySelector(".activitybar")!);
    expect(ev.defaultPrevented).toBe(true);
    expect(menus()).toHaveLength(1);
    expect(menus()[0]!.textContent).toContain(t("interface.showActivityBar.label"));
  });
});

describe("⛔ every door writes the ONE setting", () => {
  it("the rail's right-click: a Position row, the current place lit; choosing one writes it", () => {
    setPosition("left");
    mount(<ActivityBar api={fakeApi} session={session()} />);
    const ev = rightClick(document.querySelector(".activitybar")!);
    expect(ev.defaultPrevented).toBe(true);
    const row = [...menus()[0]!.querySelectorAll<HTMLElement>(".context-menu-choices")].find(
      (r) => r.querySelector(".context-menu-choices-label")?.textContent === t("window.menu.position"),
    )!;
    const buttons = [...row.querySelectorAll<HTMLButtonElement>("button")];
    expect(buttons.map((b) => b.textContent)).toEqual(ACTIVITY_BAR_POSITIONS.map((p) => t(`interface.dock.${p}` as never)));
    expect(buttons.filter((b) => b.getAttribute("aria-checked") === "true").map((b) => b.textContent)).toEqual([t("interface.dock.left")]);
    act(() => buttons.find((b) => b.textContent === t("interface.dock.bottom"))!.click());
    expect(position()).toBe("bottom");
  });

  it("Settings ▸ Interface: the row sits beside the on/off toggle, names ACTIVITYBAR, and writes the setting", () => {
    const keys = ALL_SETTING_ROWS.map((r) => r.key);
    const row = ALL_SETTING_ROWS.find((r) => r.key === "activityBarPosition")!;
    expect(keys.indexOf("activityBarPosition")).toBe(keys.indexOf("showActivityBar") + 1);
    expect(row.command).toBe("ACTIVITYBAR");
    const st = useSettingsStore.getState();
    act(() => st.setDrafting(write(st.drafting, "activityBarPosition", "right")));
    expect(position()).toBe("right");
  });

  it("ACTIVITYBAR: names each place once; Top writes it AND shows the rail; ON/OFF still toggle", async () => {
    const settle = () => new Promise((r) => setTimeout(r, 0));
    const def = registry.get("settings.activitybar") as CommandDef;
    const s = session();
    act(() => useSettingsStore.getState().setDrafting({ showActivityBar: false }));
    const running = s.run(def);
    await settle();
    const prompt = s.prompt;
    expect(prompt.split("[ON/OFf/Left/Right/Top/Bottom]").length - 1, prompt).toBe(1);
    s.submitText("T");
    await settle();
    await running;
    expect(position()).toBe("top");
    expect(useSettingsStore.getState().drafting.showActivityBar).toBe(true);
    const again = s.run(def);
    await settle();
    s.submitText("OF");
    await settle();
    await again;
    expect(useSettingsStore.getState().drafting.showActivityBar).toBe(false);
    expect(position(), "turning it off keeps its place").toBe("top");
  });
});

describe("⛔ the narrow-width rule: what does not fit goes behind », and stays reachable", () => {
  it("a row given room for three shows three, then a » listing the rest by name", () => {
    setPosition("top");
    mount(<ActivityBar api={fakeApi} session={session()} maxButtons={3} />);
    const rail = document.querySelector(".activitybar")!;
    expect(rail.querySelectorAll("button[data-panel]")).toHaveLength(3);
    const more = rail.querySelector<HTMLElement>("[data-rail-more]")!;
    expect(more).toBeTruthy();
    act(() => more.click());
    const listed = [...menus()[0]!.querySelectorAll("[role='menuitem']")].map((e) => e.textContent);
    expect(listed.length).toBe(railButtonCount(useSettingsStore.getState().drafting.libraries) - 3);
    // Last first: the first one hidden is the rail's FOURTH entry, named as on its button.
    expect(listed[0]).toBe(panelShownLabel(VISIBLE_PANELS[3]!));
  });

  it("⛔ measured in the bar: a slot 160 px wide keeps the row inside it, with a »", () => {
    setPosition("top");
    // A bar 500 px wide whose menus leave 300..460 free.
    const bar = document.createElement("div");
    bar.setAttribute("data-test-bar", "");
    document.body.appendChild(bar);
    const rect = (x: number, w: number) => ({ left: x, right: x + w, width: w, top: 0, bottom: 28, height: 28, x, y: 0, toJSON() {} }) as DOMRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.hasAttribute("data-test-bar")) return rect(0, 500);
      if (this.hasAttribute("data-rail-slot")) return rect(300, 160);
      return rect(0, 0);
    });
    mount(<RailSlot api={fakeApi} session={session()} />, bar);
    const shown = document.querySelectorAll(".activitybar > button[data-panel], .activitybar > button:not([data-rail-more])").length;
    const btn = RAIL_BUTTON_PX + RAIL_GAP_PX;
    const left = parseFloat(document.querySelector<HTMLElement>(".rail-slot-row")!.style.left);
    expect(document.querySelector("[data-rail-more]"), "the rest behind »").toBeTruthy();
    expect(left + shown * btn + btn, "the row and its » inside the slot").toBeLessThanOrEqual(160);
    expect(shown).toBe(Math.floor((160 - btn) / btn));
  });
});
