// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PropertiesBar } from "./PropertiesBar";
import { Drawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeText, type Entity, type TextEntity } from "../engine/scene/entity";
import { makeDimensionFields, type DimensionEntityFields } from "../engine/scene/dimension";
import { drawText } from "../engine/render/textRenderer";
import { CommandSession } from "../commands/session";
import { textCommand } from "../commands/draw/textCommands";
import { useSettingsStore } from "../state/settingsStore";
import { bus } from "../ipc/bus";
import type { CameraState } from "../engine/viewport/camera";

/**
 * ⛔⛔ **THE FOUR ON-SCREEN CHECKS, DRIVEN** — 2026-09-29, for the three requests:
 * change a font from the bar and see it re-render; see a dimension's text
 * properties; drag a box and get wrapped text; use the single-line option.
 *
 * ⚠⚠ **Why here and not in a window.** The dev server was started and reached
 * the licence agreement, which is `rendered-dom-gate.md`'s gate C — *the owner's,
 * and only the owner's* — so a session does not click through it. What this file drives
 * is everything on the near side of that gate with the REAL parts: the real
 * `PropertiesBar` mounted in a DOM and clicked, the real `CommandSession`
 * answering TEXT's prompts the way a click does (`types.ts`: a pick, a snap and
 * a typed coordinate resolve identically), and the real `drawText` painting
 * into a recording canvas. ⚠ What it CANNOT see is pixels and layout — gate B.
 */

let root: Root | null = null;
let host: HTMLDivElement | null = null;

const mount = (d: Drawing, session?: CommandSession): HTMLElement => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<PropertiesBar drawing={d} session={session ?? null} />));
  return host;
};

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  document.body.innerHTML = "";
  useSettingsStore.getState().setDrafting({ textSingleLine: false, propBarShowAll: false });
});

const control = (el: HTMLElement, aria: string): HTMLElement => {
  const c = el.querySelector<HTMLElement>(`[aria-label="${aria}"]`);
  expect(c, `no control labelled ${aria}`).not.toBeNull();
  return c!;
};

/** Open a Select and choose the option reading `label`, as a mouse does. */
const choose = (el: HTMLElement, aria: string, label: string) => {
  act(() => control(el, aria).click());
  const opt = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (o) => o.textContent === label,
  );
  expect(opt, `${aria} offers no "${label}"`).toBeDefined();
  act(() => {
    opt!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  });
};

/** A canvas that records every glyph run and the font it was drawn in. */
function recordingCtx() {
  const drawn: { text: string; font: string }[] = [];
  const state = { font: "" };
  const stack: string[] = [];
  const ctx = {
    get font() {
      return state.font;
    },
    set font(v: string) {
      state.font = v;
    },
    textAlign: "left",
    fillStyle: "",
    textBaseline: "",
    save: () => void stack.push(state.font),
    restore: () => void (state.font = stack.pop() ?? state.font),
    setLineDash: () => {},
    translate: () => {},
    rotate: () => {},
    scale: () => {},
    transform: () => {},
    // 0.6 em per character at the current pixel size.
    measureText: (s: string) => ({
      width: s.length * 0.6 * Number(/(\d+(?:\.\d+)?)px/.exec(state.font)?.[1] ?? 10),
    }),
    fillText: (text: string) => void drawn.push({ text, font: state.font }),
    fillRect: () => {},
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    stroke: () => {},
  } as unknown as CanvasRenderingContext2D;
  return { ctx, drawn };
}

const CAM: CameraState = { scale: 4, offsetX: 0, offsetY: 0 };
const paint = (d: Drawing, e: TextEntity) => {
  const r = recordingCtx();
  drawText(r.ctx, CAM, e, d.textStyle(e.styleId), "#fff");
  return r.drawn;
};
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("⛔⛔ check 1 — select text, change its FONT on the bar, and it re-renders", () => {
  it("⛔ the bar reads By style → Century Gothic, the entity carries it, and the glyphs are drawn in it", () => {
    const d = new Drawing("d", "D");
    d.add(makeText("t1", { x: 0, y: 0 }, "GENERAL NOTE", 2.5, d.activeLayer));
    d.setSelection(["t1"]);
    const el = mount(d);

    expect(control(el, "Font").textContent).toContain("By style (Helvetica Neue)");
    expect(paint(d, d.get("t1") as TextEntity)[0]!.font).toContain("Helvetica Neue");

    choose(el, "Font", "Century Gothic");

    const after = d.get("t1") as TextEntity;
    expect(after.runs).toEqual([{ from: 0, to: 12, font: "Century Gothic" }]);
    expect(control(el, "Font").textContent, "the bar re-read the drawing").toContain("Century Gothic");
    expect(control(el, "Font").className).toContain("propbar-override");
    const drawn = paint(d, after);
    expect(drawn.map((x) => x.text).join("")).toBe("GENERAL NOTE");
    expect(drawn.every((x) => x.font.includes("Century Gothic")), "a glyph was drawn in the old face").toBe(true);

    // ⛔ and back to the style re-attaches — the run is gone, not stored equal
    choose(el, "Font", "By style (Helvetica Neue)");
    expect((d.get("t1") as TextEntity).runs).toBeUndefined();
  });

  it("⛔ two texts: Varies, and one choice applies to BOTH", () => {
    const d = new Drawing("d", "D");
    const a = makeText("t1", { x: 0, y: 0 }, "A", 2.5, d.activeLayer);
    const b = makeText("t2", { x: 0, y: 5 }, "B", 2.5, d.activeLayer);
    d.add({ ...a, runs: [{ from: 0, to: 1, font: "Arial" }] });
    d.add({ ...b, runs: [{ from: 0, to: 1, font: "Verdana" }] });
    d.setSelection(["t1", "t2"]);
    const el = mount(d);
    expect(control(el, "Font").textContent).toContain("Varies");
    choose(el, "Font", "Georgia");
    for (const id of ["t1", "t2"])
      expect((d.get(id) as TextEntity).runs?.[0]?.font, id).toBe("Georgia");
  });
});

describe("⛔⛔ check 2 — select a dimension and see its TEXT properties", () => {
  it("⛔ style, font, height, placements and override text show, and the height and text EDIT", () => {
    const d = new Drawing("d", "D");
    d.add({
      id: "dm1",
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeDimensionFields("aligned", { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 3 }, { measurement: 10 }),
    } as Entity);
    d.setSelection(["dm1"]);
    const el = mount(d);

    expect(control(el, "Dimension text style").textContent).toContain("Standard");
    expect(control(el, "Dimension font").textContent).toContain("Helvetica Neue");
    expect(control(el, "Dimension text height").textContent).toContain("2.5");
    expect(control(el, "Dimension text vertical placement").textContent).toContain("Above");
    expect(control(el, "Dimension text horizontal placement").textContent).toContain("Centered");

    choose(el, "Dimension text height", "5");
    const dim = () => d.get("dm1") as unknown as DimensionEntityFields;
    expect(dim().overrides).toEqual({ textHeight: 5 });
    expect(control(el, "Dimension text height").className).toContain("propbar-override");

    // The override text: type, Enter.
    const box = control(el, "Dimension text") as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setValue.call(box, "<> TYP");
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(dim().textOverride).toBe("<> TYP");

    // ⛔ Back to the style's height re-attaches: the override patch is dropped.
    choose(el, "Dimension text height", "2.5");
    expect(dim().overrides).toBeUndefined();
  });
});

describe("⛔⛔ checks 3 and 4 — the TEXT tool's box, and its single-line option", () => {
  /**
   * ⚠ `onPromptChange` emits `session:state` exactly as App's does — it is how
   * the bar learns a command started or stopped (§11.6c), so a session that
   * stayed silent would test a bar that never sees TEXT.
   */
  function session(d: Drawing) {
    const s: CommandSession = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => queueMicrotask(() => bus.emit("session:state", { busy: s.isBusy })),
      onEcho: () => {},
    });
    return s;
  }

  it("⛔ check 3: two corners and a long note give ONE text drawn on SEVERAL wrapped lines", async () => {
    const d = new Drawing("d", "D");
    const s = session(d);
    const running = s.run(textCommand);
    for (const p of ["0,40", "30,20"]) {
      await settle();
      s.submitText(p);
    }
    await settle();
    s.submitTextEdit("THIS NOTE IS FAR TOO LONG TO FIT ON ONE LINE OF A THIRTY UNIT BOX");
    await running;

    const texts = [...d.all()].filter((e): e is TextEntity => e.type === "text");
    expect(texts).toHaveLength(1);
    expect(texts[0]!.wrapWidth).toBe(30);
    const lines = paint(d, texts[0]!);
    expect(lines.length, "the box's text did not wrap").toBeGreaterThan(1);
    // Every drawn line fits the box: 30 units at 4 px/unit, 0.6 em of 10 px.
    for (const l of lines) expect(l.text.trim().length * 0.6 * 10).toBeLessThanOrEqual(30 * 4 + 1e-6);
  });

  /**
   * ⚠⚠ **Since §11.6c's quick bar the switch is on the bar WHILE TEXT RUNS**, so
   * this drives that order: TEXT starts (asking for a box corner), the switch
   * appears, the drafter flips it, and THE PROMPT ON SCREEN changes — the switch
   * answers TEXT's own `Single` keyword. Before, it was flipped with nothing
   * running and only the next TEXT read it.
   */
  it("⛔ check 4: the bar's Single line switch makes the running TEXT one line at a point", async () => {
    const d = new Drawing("d", "D");
    const s = session(d);
    const el = mount(d, s);
    expect(el.querySelector('[aria-label="Single-line text"]'), "nothing running raises no text block").toBeNull();

    const running = s.run(textCommand);
    await settle();
    await act(async () => {});
    expect(s.keywords, "TEXT should be asking for a box corner").toContain("Single");
    const sw = control(el, "Single-line text");
    expect(sw.getAttribute("aria-checked")).toBe("false");
    act(() => sw.click());
    // ⚠ After a settle: TEXT writes the setting when its prompt resolves, which
    //   is a microtask after the click — the command owns that write.
    await settle();
    expect(useSettingsStore.getState().drafting.textSingleLine).toBe(true);
    expect(s.keywords, "the switch must have answered TEXT's prompt, not just stored a setting").toContain("Box");
    await act(async () => {});
    expect(control(el, "Single-line text").getAttribute("aria-checked")).toBe("true");

    for (const a of ["5,5", "2.5", "0"]) {
      await settle();
      s.submitText(a);
    }
    await settle();
    s.submitTextEdit("THIS NOTE IS FAR TOO LONG TO FIT ON ONE LINE OF A THIRTY UNIT BOX");
    await running;

    const [t] = [...d.all()].filter((e): e is TextEntity => e.type === "text");
    expect(t!.wrapWidth).toBeUndefined();
    expect(t!.at).toEqual({ x: 5, y: 5 });
    expect(paint(d, t!), "single-line text must not wrap").toHaveLength(1);
  });
});
