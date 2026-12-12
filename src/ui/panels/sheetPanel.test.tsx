// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SheetPanel } from "./SheetPanel";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { DEFAULT_APPEARANCE, makeLine, type ViewportEntity } from "../../engine/scene/entity";
import { makeViewportFields, MODEL_SPACE, PAPER_SIZES, paperSizeIn, viewportRect } from "../../engine/scene/layout";
import type { PlotSetup } from "../common/plotDialogModel";
import { PRESET_VIEWS } from "../../engine/render3d/views";
import { pt } from "../../engine/geometry/vec";
import { historyFor } from "../../engine/commands/historyFor";
import { CommandSession } from "../../commands/session";
import { useSettingsStore } from "../../state/settingsStore";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";
import { bus } from "../../ipc/bus";
import { sheetPlotSettings } from "../../engine/scene/plotPresets";

/**
 * The Sheet panel, mounted in jsdom and driven through its DOM (added
 * 2026-10-06). Every action is checked three ways: the drawing changed as the
 * TYPED command would change it, ONE undo puts it back, and the version log
 * gained exactly one entry — the proof that the panel went through the command
 * (`CommandSession.record`) rather than editing the viewport beside it.
 *
 * ⚠ jsdom has no layout, so this proves what the panel DOES, not how it looks.
 */
let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
  resetLanguageSource();
});

const settle = () => new Promise((r) => setTimeout(r, 0));
/** Long enough for `runGesture` to feed its answers and the command to finish. */
async function flush() {
  await act(async () => {
    for (let i = 0; i < 20; i++) await settle();
  });
}

function setup() {
  setLanguageSource(() => "en-US");
  const drawing = new Drawing("d", "D");
  drawing.setLayers([
    ...defaultLayers(),
    { ...defaultLayers()[0]!, id: "A-WALL", name: "A-WALL", color: "#00ff00", lineweight: 0.5 },
  ]);
  drawing.add(makeLine("m1", pt(0, 0), pt(480, 240), "A-WALL"));
  const layout = drawing.addLayout("Sheet1", { width: 36, height: 24 });
  drawing.setActiveSpace(layout.id);
  const vp = (id: string, x: number): ViewportEntity => ({
    id,
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(x, 12), 14, 20, { target: pt(240, 120), scale: 1 / 48 }),
  });
  drawing.add(vp("v1", 10));
  drawing.add(vp("v2", 27));
  historyFor(drawing).clear();
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => echoes.push(text),
  });
  return { drawing, session, layout, echoes };
}

function render(drawing: Drawing, session: CommandSession) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<SheetPanel drawing={drawing} session={session} />));
  return host;
}

const vpOf = (d: Drawing, id: string) => d.get(id) as ViewportEntity | undefined;

/** Open the dropdown named `aria` and pick the option reading `text`. */
function pick(el: HTMLElement, aria: string, text: string) {
  const box = el.querySelector<HTMLButtonElement>(`button[role="combobox"][aria-label="${aria}"]`);
  if (!box) throw new Error(`no dropdown "${aria}"`);
  act(() => box.click());
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent === text);
  if (!option) throw new Error(`no option "${text}" in "${aria}"`);
  act(() => {
    option.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  });
}

const switchNamed = (el: HTMLElement, aria: string) => {
  const s = el.querySelector<HTMLButtonElement>(`button[role="switch"][aria-label="${aria}"]`);
  if (!s) throw new Error(`no switch "${aria}"`);
  return s;
};

const buttonReading = (el: HTMLElement, text: string) => {
  const b = [...el.querySelectorAll<HTMLButtonElement>("button")].find((x) => x.textContent === text);
  if (!b) throw new Error(`no button "${text}"`);
  return b;
};

/** React's own value setter, then the event React listens for. */
function typeInto(input: HTMLInputElement, text: string, event: "input" | "change" = "input") {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, text);
    input.dispatchEvent(new Event(event, { bubbles: true }));
  });
}

describe("⛔ the viewport list", () => {
  it("lists the sheet's viewports in the order they were made, with scale, lock and on", () => {
    const { drawing, session } = setup();
    const el = render(drawing, session);
    expect([...el.querySelectorAll("tr[data-viewport]")].map((r) => r.getAttribute("data-viewport"))).toEqual([
      "v1",
      "v2",
    ]);
    expect(el.textContent).toContain("Viewport 1");
    const scale = el.querySelector('button[role="combobox"][aria-label="Scale of viewport 1"]')!;
    expect(scale.textContent).toContain(`1/4" = 1'-0"`);
    expect(switchNamed(el, "Viewport 1 locked").getAttribute("aria-checked")).toBe("false");
    expect(switchNamed(el, "Viewport 2 on").getAttribute("aria-checked")).toBe("true");
  });

  it("⛔ a row picked in the list is SELECTED in the drawing — and one selected in the drawing is marked in the list", () => {
    const { drawing, session } = setup();
    const el = render(drawing, session);
    const row2 = el.querySelector<HTMLElement>('tr[data-viewport="v2"]')!;
    act(() => row2.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })));
    expect([...drawing.selected]).toEqual(["v2"]);
    expect(row2.getAttribute("aria-selected")).toBe("true");

    act(() => drawing.setSelection(["v1"]));
    expect(el.querySelector('tr[data-viewport="v1"]')!.getAttribute("aria-selected")).toBe("true");
    expect(row2.getAttribute("aria-selected")).toBe("false");
  });

  it("in model space it says where the sheets are, and names LAYOUT", () => {
    const { drawing, session } = setup();
    drawing.setActiveSpace(MODEL_SPACE);
    const el = render(drawing, session);
    expect(el.textContent).toContain("Model space has no paper and no viewports");
    expect(el.textContent).toContain("LAYOUT New");
    expect(el.querySelector("tr[data-viewport]")).toBeNull();
  });
});

describe("⛔⛔ every action is the typed command: one undo step, one version-log entry", () => {
  it("CREATE: four windows from MVIEW 4, as one step", async () => {
    const { drawing, session, layout } = setup();
    const el = render(drawing, session);
    const before = session.versions.length;
    pick(el, "Add viewports", "Four, two by two");
    await flush();
    const count = () => [...layout.space.all()].filter((e) => e.type === "viewport").length;
    expect(count()).toBe(6);
    expect(session.versions.length - before).toBe(1);
    expect(el.querySelectorAll("tr[data-viewport]")).toHaveLength(6);
    act(() => historyFor(drawing).undo());
    expect(count()).toBe(2);
  });

  it("CREATE: one window filling the sheet inside its dashed line, from MVIEW Fit", async () => {
    const { drawing, session, layout } = setup();
    const el = render(drawing, session);
    pick(el, "Add viewports", "One, filling the sheet");
    await flush();
    const made = [...layout.space.all()].filter((e): e is ViewportEntity => e.type === "viewport")[2]!;
    // ⚠ The 36 × 24 sheet has no margins, so the window is a quarter inch in from
    // the paper's edge — its dashed hardware line (ruled 2026-10-19), where it was
    // the whole 36 × 24 under 2026-10-06's "no margins means Fit fills the paper".
    expect([made.center, made.width, made.height]).toEqual([{ x: 18, y: 12 }, 35.5, 23.5]);
  });

  it("SCALE: a listed scale is VPSCALE with that scale", async () => {
    const { drawing, session, echoes } = setup();
    const el = render(drawing, session);
    const before = session.versions.length;
    pick(el, "Scale of viewport 1", "1:50");
    await flush();
    expect(vpOf(drawing, "v1")!.scale).toBe(1 / 50);
    expect(vpOf(drawing, "v2")!.scale, "only the viewport whose row it was").toBe(1 / 48);
    expect(echoes).toContain("1 viewport set to 1:50.");
    expect(session.versions.length - before).toBe(1);
    act(() => historyFor(drawing).undo());
    expect(vpOf(drawing, "v1")!.scale).toBe(1 / 48);
  });

  it("SCALE: Custom… opens a box, and a typed scale is VPSCALE with exactly that text", async () => {
    const { drawing, session } = setup();
    const el = render(drawing, session);
    pick(el, "Scale of viewport 2", "Custom…");
    const box = el.querySelector<HTMLInputElement>('input[aria-label="Custom scale"]')!;
    typeInto(box, "1:37.5");
    act(() => box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await flush();
    expect(vpOf(drawing, "v2")!.scale).toBe(1 / 37.5);
    expect(el.querySelector('input[aria-label="Custom scale"]')).toBeNull();
  });

  it("⛔ SCALE: a custom text that is not a scale is refused HERE — nothing runs, and the command line is not left waiting", async () => {
    const { drawing, session } = setup();
    const el = render(drawing, session);
    pick(el, "Scale of viewport 1", "Custom…");
    const box = el.querySelector<HTMLInputElement>('input[aria-label="Custom scale"]')!;
    typeInto(box, "big");
    act(() => box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await flush();
    expect(vpOf(drawing, "v1")!.scale).toBe(1 / 48);
    expect(el.querySelector('[role="alert"]')!.textContent).toBe(`"big" is not a scale. Type one like 1:48, 1/4"=1'-0".`);
    expect(session.idle, "no VPSCALE parked at its prompt").toBe(true);
  });

  it("LOCK: the switch is VPLOCK", async () => {
    const { drawing, session } = setup();
    const el = render(drawing, session);
    const before = session.versions.length;
    act(() => switchNamed(el, "Viewport 2 locked").click());
    await flush();
    expect(vpOf(drawing, "v2")!.locked).toBe(true);
    expect(switchNamed(el, "Viewport 2 locked").getAttribute("aria-checked")).toBe("true");
    expect(session.versions.length - before).toBe(1);
    act(() => historyFor(drawing).undo());
    expect(vpOf(drawing, "v2")!.locked).toBe(false);
  });

  it("ON/OFF: the switch is MVIEW Off, and MVIEW On back", async () => {
    const { drawing, session } = setup();
    const el = render(drawing, session);
    act(() => switchNamed(el, "Viewport 1 on").click());
    await flush();
    expect(vpOf(drawing, "v1")!.on).toBe(false);
    act(() => switchNamed(el, "Viewport 1 on").click());
    await flush();
    expect(vpOf(drawing, "v1")!.on).toBe(true);
    act(() => historyFor(drawing).undo());
    expect(vpOf(drawing, "v1")!.on).toBe(false);
  });

  it("VIEW: a preset is VPVIEW, and Plan clears it", async () => {
    const { drawing, session } = setup();
    const el = render(drawing, session);
    act(() => drawing.setSelection(["v1"]));
    pick(el, "View in viewport 1", "Front");
    await flush();
    expect(vpOf(drawing, "v1")!.view).toMatchObject({
      azimuth: PRESET_VIEWS.front.azimuth,
      elevation: PRESET_VIEWS.front.elevation,
    });
    pick(el, "View in viewport 1", "Plan");
    await flush();
    expect(vpOf(drawing, "v1")!.view).toBeUndefined();
  });

  it("CLIP: starts VPCLIP and leaves it asking for the shape; UNCLIP is VPCLIP Delete", async () => {
    const { drawing, session } = setup();
    const el = render(drawing, session);
    act(() => drawing.setSelection(["v1"]));
    act(() => buttonReading(el, "Clip…").click());
    await flush();
    expect(session.pendingPrompt?.prompt).toMatch(/closed shape on the sheet/);
    act(() => session.cancel());
    await flush();

    const v1 = vpOf(drawing, "v1")!;
    act(() =>
      drawing.replace({ ...v1, boundary: [pt(3, 2), pt(17, 2), pt(17, 22), pt(3, 22)] }),
    );
    expect(el.textContent).toContain("clipped");
    act(() => buttonReading(el, "Unclip").click());
    await flush();
    expect(vpOf(drawing, "v1")!.boundary).toBeUndefined();
  });

  it("DELETE: ERASE on the chosen viewport, and undo brings it back", async () => {
    const { drawing, session } = setup();
    const el = render(drawing, session);
    act(() => drawing.setSelection(["v2"]));
    act(() => el.querySelector<HTMLButtonElement>('button[aria-label="Delete viewport 2"]')!.click());
    await flush();
    expect(vpOf(drawing, "v2")).toBeUndefined();
    act(() => historyFor(drawing).undo());
    expect(vpOf(drawing, "v2")).toBeDefined();
  });
});

describe("⛔⛔ the layer overrides of the chosen viewport — VPLAYER, without MSPACE", () => {
  function chosen() {
    const s = setup();
    const el = render(s.drawing, s.session);
    act(() => s.drawing.setSelection(["v1"]));
    return { ...s, el };
  }

  it("asks for a viewport until one is chosen, then names it", () => {
    const { drawing, session } = setup();
    const el = render(drawing, session);
    expect(el.textContent).toContain("Choose a viewport above to override its layers.");
    act(() => drawing.setSelection(["v2"]));
    expect(el.textContent).toContain("Layers in viewport 2");
    expect([...el.querySelectorAll("tr[data-layer]")].map((r) => r.getAttribute("data-layer"))).toEqual([
      "0",
      "A-WALL",
    ]);
  });

  it("FREEZE: VPLAYER Freeze for this window only, one step", async () => {
    const { drawing, session, el } = chosen();
    const before = session.versions.length;
    act(() => switchNamed(el, "A-WALL frozen in this viewport").click());
    await flush();
    expect(vpOf(drawing, "v1")!.layerOverrides).toEqual({ "A-WALL": { frozen: true } });
    expect(vpOf(drawing, "v2")!.layerOverrides).toBeUndefined();
    expect(session.versions.length - before).toBe(1);
    act(() => switchNamed(el, "A-WALL frozen in this viewport").click());
    await flush();
    expect(vpOf(drawing, "v1")!.layerOverrides).toBeUndefined();
    act(() => historyFor(drawing).undo());
    expect(vpOf(drawing, "v1")!.layerOverrides).toEqual({ "A-WALL": { frozen: true } });
  });

  it("⛔ the grid SURVIVES the command: it keeps the viewport after the selection goes", async () => {
    const { drawing, el } = chosen();
    act(() => drawing.clearSelection());
    expect(el.textContent).toContain("Layers in viewport 1");
  });

  it("COLOR: VPLAYER Color with the picked colour; the × clears it with ByLayer", async () => {
    const { drawing, el } = chosen();
    typeInto(el.querySelector<HTMLInputElement>('input[aria-label="Color of A-WALL in this viewport"]')!, "#ff0000");
    await flush();
    expect(vpOf(drawing, "v1")!.layerOverrides).toEqual({ "A-WALL": { color: "#ff0000" } });
    act(() => el.querySelector<HTMLButtonElement>('button[aria-label="Clear the color override on A-WALL"]')!.click());
    await flush();
    expect(vpOf(drawing, "v1")!.layerOverrides).toBeUndefined();
  });

  it("⛔ COLOR clears on a layer whose colour is not #rrggbb — layer 0 is ByBackground", async () => {
    const { drawing, el } = chosen();
    typeInto(el.querySelector<HTMLInputElement>('input[aria-label="Color of 0 in this viewport"]')!, "#123456");
    await flush();
    expect(vpOf(drawing, "v1")!.layerOverrides).toEqual({ "0": { color: "#123456" } });
    act(() => el.querySelector<HTMLButtonElement>('button[aria-label="Clear the color override on 0"]')!.click());
    await flush();
    expect(vpOf(drawing, "v1")!.layerOverrides).toBeUndefined();
  });

  it("LINEWEIGHT: VPLAYER Lineweight, and By layer clears it", async () => {
    const { drawing, el } = chosen();
    pick(el, "Lineweight of A-WALL in this viewport", "0.70 mm");
    await flush();
    expect(vpOf(drawing, "v1")!.layerOverrides).toEqual({ "A-WALL": { lineweight: 0.7 } });
    pick(el, "Lineweight of A-WALL in this viewport", "By layer (0.50 mm)");
    await flush();
    expect(vpOf(drawing, "v1")!.layerOverrides).toBeUndefined();
  });

  it("RESET ALL: VPLAYER Reset takes every override off this window", async () => {
    const { drawing, el } = chosen();
    const v1 = vpOf(drawing, "v1")!;
    act(() => drawing.replace({ ...v1, layerOverrides: { "A-WALL": { frozen: true, lineweight: 1 }, "0": { color: "#111111" } } }));
    act(() => buttonReading(el, "Reset all").click());
    await flush();
    expect(vpOf(drawing, "v1")!.layerOverrides).toBeUndefined();
    act(() => historyFor(drawing).undo());
    expect(Object.keys(vpOf(drawing, "v1")!.layerOverrides!).sort()).toEqual(["0", "A-WALL"]);
  });

  it("⛔ with model space ACTIVE through a window, acting from the panel returns to paper space first", async () => {
    const { drawing, el } = chosen();
    act(() => {
      drawing.activateViewport("v2");
    });
    expect(drawing.activeViewport).toBe("v2");
    act(() => switchNamed(el, "A-WALL frozen in this viewport").click());
    await flush();
    expect(drawing.activeViewport).toBeNull();
    expect(vpOf(drawing, "v1")!.layerOverrides).toEqual({ "A-WALL": { frozen: true } });
  });

  it("a layer frozen in the DRAWING is shown frozen and cannot be switched here", () => {
    const { drawing, el } = chosen();
    act(() => drawing.setLayers(drawing.layers().map((l) => (l.id === "A-WALL" ? { ...l, frozen: true } : l))));
    const s = switchNamed(el, "A-WALL frozen in this viewport");
    expect(s.disabled).toBe(true);
    expect(s.getAttribute("aria-checked")).toBe("true");
  });
});

describe("⛔ the sheet's print setup, through PAGESETUP and PLOTSTYLE", () => {
  it("PAPER: PAGESETUP with the size, keeping the orientation", async () => {
    const { drawing, session, layout } = setup();
    const el = render(drawing, session);
    const before = session.versions.length;
    pick(el, "Paper", "ISO_A3");
    await flush();
    const a3 = paperSizeIn(PAPER_SIZES.ISO_A3!, useSettingsStore.getState().units.baseUnit);
    expect(layout.paper.width).toBeCloseTo(a3.width, 9);
    expect(layout.paper.height).toBeCloseTo(a3.height, 9);
    expect(session.versions.length - before).toBe(1);
    act(() => historyFor(drawing).undo());
    expect(layout.paper).toEqual({ width: 36, height: 24 });
  });

  it("ORIENTATION: PAGESETUP Portrait turns the sheet", async () => {
    const { drawing, session, layout } = setup();
    const el = render(drawing, session);
    pick(el, "Orientation", "Portrait");
    await flush();
    expect(layout.paper).toEqual({ width: 24, height: 36 });
  });

  it("⛔ PEN TABLE: the shared control's three answers are PLOTSTYLE Set <table>, None and Inherit", async () => {
    const { drawing, session, layout } = setup();
    drawing.addPlotStyleTable({ name: "Mono", styles: [] });
    const el = render(drawing, session);
    const before = session.versions.length;
    pick(el, "Plot style table", "Mono");
    await flush();
    expect(layout.plotStyleTable).toBe("Mono");
    expect(session.versions.length - before).toBe(1);
    // "Plot as drawn" is NO table on purpose — the empty name — not "follow".
    pick(el, "Plot style table", "Plot as drawn (no table)");
    await flush();
    expect(layout.plotStyleTable).toBe("");
    pick(el, "Plot style table", "Follow the drawing's default");
    await flush();
    expect(layout.plotStyleTable).toBeUndefined();
    act(() => historyFor(drawing).undo());
    expect(layout.plotStyleTable).toBe("");
  });

});

describe("⛔⛔ presets, ink, lineweights and margins (feat/066-plot-presets' API)", () => {
  const office = (over: Partial<PlotSetup> = {}): PlotSetup => ({
    name: "Office",
    paperIs: "sheet",
    scaleMode: { kind: "actual" },
    areaId: "sheet",
    monochrome: true,
    ink: "mono",
    margins: { top: 1, right: 1, bottom: 1, left: 1 },
    ...over,
  });
  const comboText = (el: HTMLElement, aria: string) =>
    el.querySelector(`button[role="combobox"][aria-label="${aria}"]`)!.textContent;

  it("PRESET: choosing one puts the sheet under it — one undo step, one version-log row", async () => {
    const { drawing, session, layout } = setup();
    drawing.savePageSetup(office());
    const el = render(drawing, session);
    expect(comboText(el, "Preset")).toContain("None — the built-in settings");
    const before = session.versions.length;
    pick(el, "Preset", "Office");
    await flush();
    expect(layout.pageSetup).toBe("Office");
    expect(session.versions.length - before).toBe(1);
    // ...and the rows below now read the preset's answers.
    expect(comboText(el, "Ink")).toContain("Black and white");
    act(() => historyFor(drawing).undo());
    expect(layout.pageSetup).toBeUndefined();
  });

  it("⛔ PRESET: the choice is ECHOED — it runs PAGESETUP Apply (DRIVE 10-19 (d))", async () => {
    // Measured before the fix: the row executed the history command itself, so
    // the command line said nothing at all — the only print-setup row that was
    // silent.
    const { drawing, session, layout, echoes } = setup();
    drawing.savePageSetup(office());
    const el = render(drawing, session);
    pick(el, "Preset", "Office");
    await flush();
    expect(layout.pageSetup).toBe("Office");
    expect(echoes).toContain("PAGESETUP");
    expect(echoes).toContain(`${layout.name} now issues under the page setup "Office".`);
    expect(session.idle, "no PAGESETUP parked at its prompt").toBe(true);
    // And back to the drawing's default, the typed `None`.
    pick(el, "Preset", "None — the built-in settings");
    await flush();
    expect(layout.pageSetup).toBeUndefined();
    expect(echoes).toContain(
      `${layout.name} now issues under no named page setup: it follows the drawing's default.`,
    );
    expect(session.idle).toBe(true);
  });

  it("⚠ PRESET with NO named setups still clears the sheet's own settings, and says so", async () => {
    // PAGESETUP Apply refuses on a drawing with no setups, so this one choice
    // keeps the direct edit — and says Apply's sentence through `cli:output`.
    const { drawing, session, layout, echoes } = setup();
    const said: string[] = [];
    const off = bus.on("cli:output", ({ text }) => said.push(text));
    try {
      drawing.setLayoutIssue(layout.id, undefined, { ...sheetPlotSettings(drawing, layout).settings, ink: "gray" });
      const el = render(drawing, session);
      expect(comboText(el, "Preset")).toContain("This sheet's own settings");
      pick(el, "Preset", "None — the built-in settings");
      await flush();
      expect(layout.settings).toBeUndefined();
      expect(said).toEqual([`${layout.name} now issues under no named page setup: it follows the drawing's default.`]);
      expect(echoes, "nothing was typed").not.toContain("PAGESETUP");
    } finally {
      off();
    }
  });

  it("PRESET: a sheet naming none shows the drawing's DEFAULT by name", () => {
    const { drawing, session } = setup();
    drawing.savePageSetup(office({ default: true }));
    const el = render(drawing, session);
    expect(comboText(el, "Preset")).toContain("The default, Office");
    expect(comboText(el, "Ink")).toContain("Black and white");
  });

  it("⛔ INK: PAGESETUP Ink departs from the preset as the sheet's OWN settings, and the preset row says so", async () => {
    const { drawing, session, layout } = setup();
    drawing.savePageSetup(office());
    drawing.setLayoutIssue(layout.id, "Office", undefined);
    const el = render(drawing, session);
    const before = session.versions.length;
    pick(el, "Ink", "Gray");
    await flush();
    expect(session.versions.length - before).toBe(1);
    expect(layout.settings).toMatchObject({ ink: "gray", monochrome: true, margins: { top: 1 } });
    expect(layout.pageSetup, "the preset it departed from is kept").toBe("Office");
    expect(comboText(el, "Preset")).toContain("This sheet's own settings");
    // Choosing the preset again CLEARS the departure.
    pick(el, "Preset", "Office");
    await flush();
    expect(layout.settings).toBeUndefined();
  });

  it("LINEWEIGHTS: PAGESETUP Lineweights — off is stored, on is no field at all", async () => {
    const { drawing, session, layout } = setup();
    const el = render(drawing, session);
    act(() => switchNamed(el, "Plot lineweights").click());
    await flush();
    expect(layout.settings?.lineweights).toBe(false);
    act(() => switchNamed(el, "Plot lineweights").click());
    await flush();
    expect(layout.settings && "lineweights" in layout.settings).toBe(false);
  });

  it("⛔ MARGINS: four boxes are PAGESETUP Margins t,r,b,l; refusals are said HERE and nothing runs", async () => {
    const { drawing, session, layout } = setup();
    const el = render(drawing, session);
    const box = (side: string) => el.querySelector<HTMLInputElement>(`input[aria-label="${side} margin"]`)!;
    const enter = (side: string) =>
      act(() => box(side).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    typeInto(box("Left"), "2");
    enter("Left");
    await flush();
    expect(layout.settings?.margins).toEqual({ top: 0, right: 0, bottom: 0, left: 2 });

    typeInto(box("Right"), "40");
    enter("Right");
    await flush();
    expect(layout.settings?.margins, "refused: nothing changed").toEqual({ top: 0, right: 0, bottom: 0, left: 2 });
    expect(el.querySelector('[role="alert"]')!.textContent).toBe("Those margins leave nothing of the sheet to print.");
    expect(box("Right").value).toBe("0");
    expect(session.idle, "no PAGESETUP parked at its prompt").toBe(true);

    typeInto(box("Top"), "-1");
    enter("Top");
    await flush();
    expect(el.querySelector('[role="alert"]')!.textContent).toBe("A margin cannot be negative.");
    typeInto(box("Top"), "wide");
    enter("Top");
    await flush();
    expect(el.querySelector('[role="alert"]')!.textContent).toBe("Each margin has to be a number.");
    expect(session.idle).toBe(true);

    // All four zero is PAGESETUP Margins Off: no field at all.
    typeInto(box("Left"), "0");
    enter("Left");
    await flush();
    expect(layout.settings && "margins" in layout.settings).toBe(false);
  });

  it("⛔⛔ MARGINS are where the create menu places windows (MVIEW Fit through sheetMargins)", async () => {
    const { drawing, session, layout } = setup();
    drawing.savePageSetup(office({ margins: { top: 1, right: 2, bottom: 3, left: 4 } }));
    drawing.setLayoutIssue(layout.id, "Office", undefined);
    const el = render(drawing, session);
    pick(el, "Add viewports", "One, filling the sheet");
    await flush();
    const made = [...layout.space.all()].filter((e): e is ViewportEntity => e.type === "viewport")[2]!;
    expect(viewportRect(made)).toEqual({ minX: 4, minY: 3, maxX: 34, maxY: 23 });
  });

  it("PEN TABLE: following the default names the table it follows — the preset's, here", () => {
    const { drawing, session } = setup();
    drawing.addPlotStyleTable({ name: "Mono", styles: [] });
    drawing.savePageSetup(office({ penTable: "Mono", default: true }));
    const el = render(drawing, session);
    expect(comboText(el, "Plot style table")).toContain("Follow the drawing's default");
    expect(el.textContent).toContain("Follows the drawing's default: colors and weights come from \"Mono\".");
  });
});

describe("⛔ the three sections FOLD (fix/070, the ~160 px top dock group)", () => {
  afterEach(() => useSettingsStore.getState().setDrafting({ collapsedSheetSections: [] }));

  const sectionOf = (el: HTMLElement, aria: string) => el.querySelector<HTMLElement>(`section[aria-label="${aria}"]`)!;
  const foldOf = (el: HTMLElement, aria: string) =>
    sectionOf(el, aria).querySelector<HTMLButtonElement>("button[aria-expanded]")!;
  const folded = () => useSettingsStore.getState().drafting.collapsedSheetSections;

  it("each section folds and unfolds; kept in the SETTINGS, not the drawing, and no undo step", () => {
    const { drawing, session } = setup();
    drawing.setSelection(["v1"]); // so the layer-overrides grid is showing
    drawing.markSaved();
    const el = render(drawing, session);
    const steps = historyFor(drawing).entries().length;
    const versions = session.versions.length;
    // What each section shows when OPEN, and must not show when folded.
    const shows: [string, string, () => boolean][] = [
      ["Viewports", "viewports", () => el.querySelector("tr[data-viewport]") !== null],
      ["Layers", "layers", () => sectionOf(el, "Layers").children.length > 1],
      ["Print setup", "print", () => el.querySelector('button[role="combobox"][aria-label="Paper"]') !== null],
    ];
    for (const [aria, id, visible] of shows) {
      expect(foldOf(el, aria).getAttribute("aria-expanded"), aria).toBe("true");
      expect(visible(), `${aria} open`).toBe(true);
      act(() => foldOf(el, aria).click());
      expect(foldOf(el, aria).getAttribute("aria-expanded"), aria).toBe("false");
      expect(visible(), `${aria} folded`).toBe(false);
      expect(folded(), aria).toEqual([id]);
      act(() => foldOf(el, aria).click());
      expect(visible(), `${aria} unfolded`).toBe(true);
      expect(folded()).toEqual([]);
    }
    expect(drawing.modified, "a fold is not an edit of the drawing").toBe(false);
    expect(historyFor(drawing).entries().length).toBe(steps);
    expect(session.versions.length).toBe(versions);
  });

  it("a fold is the DRAFTER's: another drawing's Sheet panel opens folded the same way", () => {
    const first = setup();
    const el = render(first.drawing, first.session);
    act(() => foldOf(el, "Print setup").click());
    act(() => root!.unmount());
    host!.remove();
    const second = setup();
    const el2 = render(second.drawing, second.session);
    expect(foldOf(el2, "Print setup").getAttribute("aria-expanded")).toBe("false");
    expect(foldOf(el2, "Viewports").getAttribute("aria-expanded")).toBe("true");
  });

  it("⛔ Add… still works from the Viewports heading — open or folded — and choosing does not fold", async () => {
    const { drawing, session, layout } = setup();
    const el = render(drawing, session);
    const count = () => [...layout.space.all()].filter((e) => e.type === "viewport").length;
    // The menu sits in the heading row, beside the fold button and not inside it.
    const add = sectionOf(el, "Viewports").querySelector('button[role="combobox"][aria-label="Add viewports"]');
    expect(add).not.toBeNull();
    expect(foldOf(el, "Viewports").contains(add)).toBe(false);

    pick(el, "Add viewports", "One, filling the sheet");
    await flush();
    expect(count()).toBe(3);
    expect(foldOf(el, "Viewports").getAttribute("aria-expanded"), "choosing did not fold").toBe("true");

    act(() => foldOf(el, "Viewports").click());
    pick(el, "Add viewports", "Four, two by two");
    await flush();
    expect(count(), "reachable while folded").toBe(7);
    expect(foldOf(el, "Viewports").getAttribute("aria-expanded")).toBe("false");
    act(() => foldOf(el, "Viewports").click());
    expect(el.querySelectorAll("tr[data-viewport]")).toHaveLength(7);
  });
});
