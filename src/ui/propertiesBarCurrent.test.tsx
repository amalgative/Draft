// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PropertiesBar } from "./PropertiesBar";
import { Drawing } from "../engine/scene/drawing";
import type { DimensionEntity, Entity, TextEntity } from "../engine/scene/entity";
import { defaultDimStyles } from "../engine/scene/dimStyle";
import { defaultTextStyles } from "../engine/scene/textStyle";
import { textFont, textOblique, textWidthFactor } from "../engine/scene/textProps";
import { useSettingsStore } from "../state/settingsStore";
import { registry } from "../commands/registry";
import { bus } from "../ipc/bus";
import { CommandSession } from "../commands/session";
import { dimLinearCommand } from "../commands/annotate/dimCommands";
import { textCommand } from "../commands/draw/textCommands";
import { lineCommand } from "../commands/draw/line";
import type { CommandDef } from "../commands/types";

/**
 * ⛔⛔ fix/109 (2026-10-31) — THE OWNER'S THREE REPORTS ABOUT THE PROPERTIES BAR.
 *
 * 1. *"the current settings bar appears to have a duplicate that doesn't
 *    expand on top of the one that works"* — the first row named `Layer:`,
 *    `Text style:`, `Hatch:` and row 2 named its groups `Object:`, `Text:`,
 *    `Dimension:`, `Hatch options:`, in one dimmed label style, and only row 2's
 *    names could be clicked; the owner then ruled *"there shouldnt be two"*.
 *    Now the bar is ONE row, and the names are ONE set of toggles in it.
 * 2. *"make the layer, text, dimension and hatch toggle buttons more readable
 *    maybe have a button around them and the accent color"* — the toggles carry
 *    `aria-pressed`, which `.propbar-gtoggle[aria-pressed="true"]` paints in the
 *    accent (`tools/propbarLayout.test.ts` pins the paint).
 * 3. *"i cant mod the dimension setting in place unless i have a drawn object
 *    selected"*, and *"same with text"* — with nothing selected the bar sets
 *    the CURRENT values, and the next object drawn uses them. One family each.
 *
 * ⚠ jsdom, per file, and the REAL store: `renderToStaticMarkup` serves the
 * store's initial state whatever it holds (`propertiesBarCollapse.test.tsx`).
 */

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let drawing: Drawing;
const session = { activeCommand: null as CommandDef | null };

const mount = (build: (d: Drawing) => void = () => {}): HTMLElement => {
  drawing = new Drawing("d", "Test");
  build(drawing);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<PropertiesBar drawing={drawing} session={session} />));
  return host;
};

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  document.body.innerHTML = "";
  session.activeCommand = null;
  useSettingsStore.getState().setDrafting({
    propBarShowAll: false,
    collapsedPropBar: [],
    pinnedPropBar: [],
    textSingleLine: false,
  });
});

const run = (id: string | null) => {
  session.activeCommand = id === null ? null : (registry.get(id) ?? null);
  act(() => bus.emit("session:state", { busy: id !== null }));
};

const toggles = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>("button.propbar-gtoggle")];
const toggle = (el: HTMLElement, name: string): HTMLButtonElement => {
  const t = toggles(el).find((b) => b.textContent === name);
  expect(t, `no ${name} toggle`).toBeDefined();
  return t!;
};
const pressed = (el: HTMLElement) =>
  Object.fromEntries(toggles(el).map((b) => [b.textContent, b.getAttribute("aria-pressed")]));
/** What follows the four lead controls — what the context or a toggle opens. */
const LEADS = ["Layer", "Text style", "Dimension style", "Hatch pattern"];
const onRow2 = (el: HTMLElement) =>
  [...el.querySelectorAll(".propbar-fit [aria-label]")]
    .map((c) => c.getAttribute("aria-label")!)
    .filter((a) => !LEADS.includes(a) && a !== "More properties");

/** Open a bar dropdown and pick an option — `Select`'s options answer to mousedown. */
const choose = (el: HTMLElement, aria: string, label: string) => {
  const ctl = el.querySelector<HTMLElement>(`[aria-label="${aria}"]`);
  expect(ctl, `no ${aria} control`).not.toBeNull();
  expect(ctl!.hasAttribute("disabled"), `${aria} is disabled`).toBe(false);
  act(() => ctl!.click());
  const opt = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent === label);
  expect(opt, `${aria} offers no "${label}"`).toBeDefined();
  act(() => {
    opt!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  });
};

// ── driving a command on the same drawing ────────────────────────────────────
const settle = () => new Promise((r) => setTimeout(r, 0));
async function draw(def: CommandDef, lines: readonly string[], content?: string) {
  const s = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  const running = s.run(def);
  for (const l of lines) {
    await settle();
    s.submitText(l);
  }
  await settle();
  if (content !== undefined) s.submitTextEdit(content);
  else s.cancel();
  await settle();
  await running;
}
const made = <T extends Entity["type"]>(type: T) =>
  [...drawing.all()].filter((e): e is Extract<Entity, { type: T }> => e.type === type);

describe("⛔⛔ fix/109 — ONE bar, ONE set of group names, and it expands", () => {
  const NAMES = ["Layer", "Text", "Dimension", "Hatch"];

  it("⛔⛔ one bar of ONE row, and each group named once — on its toggle", () => {
    useSettingsStore.getState().setDrafting({ propBarShowAll: true });
    const el = mount();
    expect(el.querySelectorAll(".propbar"), "exactly one properties bar").toHaveLength(1);
    expect(el.querySelectorAll(".propbar-row"), "exactly ONE row — a second is the duplicate").toHaveLength(1);
    expect(toggles(el).map((b) => b.textContent)).toEqual(NAMES);
    // ⚠ The duplicate: every group's name, with or without its colon, anywhere
    //   else on the bar. The second row under Show all is where it used to be.
    const names = [...el.querySelectorAll(".propbar *")]
      .filter((n) => n.children.length === 0)
      .map((n) => n.textContent ?? "")
      .filter((s) => /^(Layer|Object|Text|Text style|Dimension|Hatch|Hatch options):?$/.test(s));
    expect(names, "a group named twice reads as a second bar").toEqual(NAMES);
  });

  it("⛔⛔ and it EXPANDS: nothing selected, the Dimension toggle opens the dimension controls", () => {
    const el = mount();
    expect(onRow2(el), "idle, only the leads are on the bar").toEqual([]);
    expect(pressed(el)).toEqual({ Layer: "false", Text: "false", Dimension: "false", Hatch: "false" });
    act(() => toggle(el, "Dimension").click());
    expect(onRow2(el)).toContain("Dimension text height");
    expect(pressed(el).Dimension).toBe("true");
    expect(useSettingsStore.getState().drafting.pinnedPropBar, "the drafter's choice outlives the bar").toEqual(["dim"]);
    act(() => toggle(el, "Dimension").click());
    expect(onRow2(el), "and collapses again").toEqual([]);
    expect(pressed(el).Dimension).toBe("false");
  });

  it("⛔ the on-state the stylesheet paints follows what the bar shows, whatever put it there", () => {
    const el = mount();
    run("draw.text");
    expect(pressed(el)).toEqual({ Layer: "false", Text: "true", Dimension: "false", Hatch: "false" });
    // Turned OFF while TEXT raises it: off, and its controls go.
    act(() => toggle(el, "Text").click());
    expect(pressed(el).Text).toBe("false");
    expect(onRow2(el)).not.toContain("Text height");
    run(null);
    act(() => useSettingsStore.getState().setDrafting({ collapsedPropBar: [], propBarShowAll: true }));
    expect(Object.values(pressed(el)), "Show all lights every toggle").toEqual(["true", "true", "true", "true"]);
  });
});

describe("⛔⛔ fix/109 — nothing selected, the bar sets what the NEXT object is made with", () => {
  /** The owner's first report: the dimension setting, with nothing selected. */
  it("⛔ DIMENSION STYLE — a lead, set with nothing selected, and the next DIM uses it", async () => {
    const el = mount((d) => d.addDimStyle({ ...defaultDimStyles()[0], id: "Arch", name: "Arch" }));
    choose(el, "Dimension style", "Arch");
    expect(drawing.currentDimStyle.styleId).toBe("Arch");
    await draw(dimLinearCommand, ["0,0", "20,0", "10,10"]);
    const [dim] = made("dimension");
    expect(dim, "DIMLINEAR drew nothing").toBeDefined();
    expect((dim as DimensionEntity).styleId).toBe("Arch");
  });

  it("⛔ DIMENSION SETTINGS — live with nothing selected; they override the style for the next DIM only", async () => {
    const el = mount();
    act(() => toggle(el, "Dimension").click());
    choose(el, "Dimension text vertical placement", "Centered");
    choose(el, "Dimension text height", "5");
    expect(drawing.currentDimStyle.overrides).toEqual({ textPlacement: "centered", textHeight: 5 });
    expect(drawing.dimStyle(drawing.currentDimStyle.styleId).textHeight, "the STYLE is DIMSTYLE's").toBe(2.5);
    await draw(dimLinearCommand, ["0,0", "20,0", "10,10"]);
    const [dim] = made("dimension") as DimensionEntity[];
    expect(dim.overrides).toEqual({ textPlacement: "centered", textHeight: 5 });
  });

  /** The owner's second report: "same with text". */
  it("⛔ TEXT — font, width, oblique and height set with nothing selected, and the next TEXT uses them", async () => {
    const el = mount((d) =>
      d.addTextStyle({ ...defaultTextStyles()[0], id: "Mono", name: "Mono", font: "Courier New" }),
    );
    act(() => toggle(el, "Text").click());
    choose(el, "Font", "Courier New");
    choose(el, "Width factor", "0.8");
    choose(el, "Oblique angle", "15°");
    choose(el, "Text height", "5");
    const cur = drawing.currentTextStyle;
    expect([cur.font, cur.widthFactor, cur.oblique, cur.height]).toEqual(["Courier New", 0.8, 15, 5]);
    await draw(textCommand, ["0,0", "40,10"], "NOTE");
    const [txt] = made("text") as TextEntity[];
    expect(txt, "TEXT drew nothing").toBeDefined();
    const style = drawing.textStyle(txt.styleId);
    expect(textFont(txt, style)).toBe("Courier New");
    expect(textWidthFactor(txt, style)).toBeCloseTo(0.8, 12);
    expect(textOblique(txt, style)).toBeCloseTo(15, 9);
    expect(txt.height).toBe(5);
  });

  it("⚠ TEXT — choosing the style's own value stores nothing, and the next text carries no run", async () => {
    const el = mount();
    act(() => toggle(el, "Text").click());
    choose(el, "Width factor", "0.8");
    choose(el, "Width factor", "1");
    expect(drawing.currentTextStyle.widthFactor).toBeUndefined();
    await draw(textCommand, ["0,0", "40,10"], "NOTE");
    const [txt] = made("text") as TextEntity[];
    expect(txt.stretch, "a style's own width is not an override").toBeUndefined();
  });

  /** Colour, linetype and lineweight were always current-capable — but unreachable idle. */
  it("⛔ COLOR — the Layer toggle reaches it with nothing selected, and the next LINE uses it", async () => {
    const el = mount();
    act(() => toggle(el, "Layer").click());
    choose(el, "Color", "Red");
    expect(drawing.currentColor).toBe("#ff0000");
    await draw(lineCommand, ["0,0", "10,0"]);
    const [line] = made("line");
    expect(line, "LINE drew nothing").toBeDefined();
    expect(line.color).toBe("#ff0000");
  });

  it("offers 'Load font file…' in the web Font dropdown even without Chromium queryLocalFonts()", () => {
    const el = mount();
    act(() => toggle(el, "Text").click());
    const ctl = el.querySelector<HTMLElement>('[aria-label="Font"]');
    expect(ctl).not.toBeNull();
    act(() => ctl!.click());
    const labels = [...document.querySelectorAll<HTMLElement>('[role="option"]')].map((o) => o.textContent);
    expect(labels).toContain("Load font file…");
  });
});
