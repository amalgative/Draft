// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ParametersPanel } from "./ParametersPanel";
import { Drawing } from "../../engine/scene/drawing";
import type { LineEntity, PolylineEntity } from "../../engine/scene/entity";
import { makeLine } from "../../engine/scene/entity";
import { applyConstraintEdit } from "../../engine/commands/constraintCommands";
import { historyFor } from "../../engine/commands/historyFor";
import { graphEdit } from "../../engine/commands/graphCommands";
import type { SystemDefinition, SystemParameter } from "../../engine/system/systemDefinition";
import { currentValues } from "../../engine/system/systemParameters";
import { DEPTH, HEIGHT, WIDTH, frameGraph, frameSystem } from "../../engine/system/__fixtures__/frameSystem";
import { CommandSession } from "../../commands/session";
import { flexCommand } from "../../commands/system/flexCommands";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";

/**
 * *System Definition Spec* §3.3's PARAMETER PANEL, rendered in jsdom and
 * driven through its DOM: a value typed in a row regenerates the geometry, is
 * ONE undo step, and a refused value goes back and says why under its row.
 *
 * ⚠ jsdom has no layout, so this proves what the panel DOES, not how it looks.
 */
let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  resetLanguageSource();
});

function render(system: SystemDefinition | null = frameSystem()) {
  setLanguageSource(() => "en-US");
  const drawing = new Drawing("d", "Frame");
  if (system) drawing.setSystem(system);
  const r = graphEdit(drawing, frameGraph(), "Graph text");
  if ("refusal" in r) throw new Error(r.refusal.key);
  historyFor(drawing).execute(r.command);
  historyFor(drawing).clear();
  drawing.markSaved();
  const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<ParametersPanel drawing={drawing} session={session} />));
  return { drawing, session, el: host };
}

const inputNamed = (el: HTMLElement, name: string) => el.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!;

/** React's own value setter, then focusout and blur — both, as a real box sees. */
function type(input: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => {
    input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    input.blur();
  });
}

function widthDrawn(d: Drawing): number {
  const rect = [...d.modelSpace().all()].find(
    (e): e is PolylineEntity => e.type === "polyline" && e.generatedBy !== undefined,
  )!;
  const xs = rect.vertices.map((v) => v.x);
  return Math.max(...xs) - Math.min(...xs);
}

describe("⛔⛔ the Parameters panel lists a system's parameters (§3.3)", () => {
  it("⛔ one row per parameter: its name, its current value in a box, and its kind, scope, default and range", () => {
    const { el } = render(frameSystem([{ ...WIDTH, value: 1500 }, HEIGHT, DEPTH]));
    const rows = [...el.querySelectorAll("tr[data-parameter]")].map((r) => r.getAttribute("data-parameter"));
    expect(rows).toEqual(["a-1", "a-2", "a-3"]);
    expect(inputNamed(el, "Width").value).toBe("1500.0000");
    expect(el.textContent).toContain("a length, instance; default 900.0000, from 300.0000 to 2400.0000");
    expect(el.textContent).toContain("a length, type; default 2100.0000");
  });

  it("⛔ a derived parameter is a READING with its formula, not a box (§3.2)", () => {
    const half: SystemParameter = { ...DEPTH, id: "a-4", name: "Half", drives: undefined, range: undefined, formula: "[a-1] / 2" };
    const { el } = render(frameSystem([WIDTH, half]));
    expect(inputNamed(el, "Half")).toBeNull();
    expect(el.querySelector("[data-derived]")!.textContent).toBe("450.0000 = Width / 2");
  });

  it("⛔ a Yes/No is a SWITCH (the project's rule: a toggle wherever one is possible)", () => {
    const flag: SystemParameter = { id: "f-1", name: "Swing", kind: "yes/no", scope: "type", default: true };
    const { el, drawing } = render(frameSystem([WIDTH, flag]));
    const sw = el.querySelector<HTMLButtonElement>('button[role="switch"][aria-label="Swing"]')!;
    expect(sw.getAttribute("aria-checked")).toBe("true");
    act(() => sw.click());
    expect(currentValues(drawing.system!)["f-1"]).toBe(false);
  });

  it("⛔ says so on a drawing that is not a system, naming NEWSYSTEM, and on one with no parameters, naming PARAM", () => {
    expect(render(null).el.textContent).toContain("not a system definition — NEWSYSTEM starts one");
    act(() => root?.unmount());
    host?.remove();
    expect(render(frameSystem([])).el.textContent).toContain("no parameters yet — PARAM adds one");
  });
});

describe("⛔⛔ editing a value REGENERATES the geometry immediately (§3.3)", () => {
  it("⛔ a typed width redraws the rectangle — as ONE undo step, not two (focusout then blur)", () => {
    const { el, drawing } = render();
    expect(widthDrawn(drawing)).toBe(900);
    type(inputNamed(el, "Width"), "1500");
    expect(widthDrawn(drawing)).toBe(1500);
    expect(currentValues(drawing.system!)["a-1"]).toBe(1500);
    act(() => historyFor(drawing).undo());
    expect(widthDrawn(drawing)).toBe(900);
    expect(historyFor(drawing).canUndo(), "exactly one step was made").toBe(false);
    // ...and the box follows the undo.
    expect(inputNamed(el, "Width").value).toBe("900.0000");
  });

  it("⛔⛔ a value out of range goes BACK and says why under its row — never clamped", () => {
    const { el, drawing } = render();
    type(inputNamed(el, "Width"), "5000");
    expect(widthDrawn(drawing)).toBe(900);
    expect(inputNamed(el, "Width").value).toBe("900.0000");
    expect(el.querySelector('[role="alert"]')!.textContent).toMatch(/Width.*300.*2400.*Nothing changed\./);
  });

  it("⛔ text that is not a value goes back and says so", () => {
    const { el } = render();
    type(inputNamed(el, "Width"), "wide");
    expect(inputNamed(el, "Width").value).toBe("900.0000");
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('Width cannot be "wide"');
  });

  it("⛔ a refusal under a row GOES when that row's value changes from anywhere — UNDO, REDO, FLEX (DRIVE ND1)", async () => {
    const { el, drawing, session } = render();
    const alert = () => el.querySelector('[role="alert"]')?.textContent ?? null;
    type(inputNamed(el, "Width"), "1500");
    type(inputNamed(el, "Width"), "abc");
    expect(alert()).toContain('Width cannot be "abc"');
    // UNDO: the row now shows 900, a good value — nothing is refused any more.
    act(() => historyFor(drawing).undo());
    expect(inputNamed(el, "Width").value).toBe("900.0000");
    expect(alert(), "the refusal outlived the value it refused against").toBeNull();
    // REDO.
    type(inputNamed(el, "Width"), "abc");
    expect(alert()).toContain('Width cannot be "abc"');
    act(() => historyFor(drawing).redo());
    expect(inputNamed(el, "Width").value).toBe("1500.0000");
    expect(alert()).toBeNull();
    // FLEX at the command line.
    type(inputNamed(el, "Width"), "abc");
    const running = session.run(flexCommand);
    await new Promise((r) => setTimeout(r, 0));
    session.submitText("Width");
    await new Promise((r) => setTimeout(r, 0));
    session.submitText("2000");
    await act(async () => { await running; });
    expect(inputNamed(el, "Width").value).toBe("2000.0000");
    expect(alert()).toBeNull();
  });

  it("⚠ …and STAYS while its own value does: a change to ANOTHER row does not retire it", async () => {
    const { el, session } = render();
    const alert = () => el.querySelector('[role="alert"]')?.textContent ?? null;
    type(inputNamed(el, "Width"), "abc");
    const running = session.run(flexCommand);
    await new Promise((r) => setTimeout(r, 0));
    session.submitText("Height");
    await new Promise((r) => setTimeout(r, 0));
    session.submitText("2400");
    await act(async () => { await running; });
    expect(inputNamed(el, "Height").value).toBe("2400.0000");
    expect(alert()).toContain('Width cannot be "abc"');
  });

  it("⛔ FLEX at the command line and the panel are one door: the box shows what FLEX set", async () => {
    const { el, drawing, session } = render();
    const running = session.run(flexCommand);
    await new Promise((r) => setTimeout(r, 0));
    session.submitText("Width");
    await new Promise((r) => setTimeout(r, 0));
    session.submitText("2000");
    await act(async () => { await running; });
    expect(widthDrawn(drawing)).toBe(2000);
    expect(inputNamed(el, "Width").value).toBe("2000.0000");
  });

  it("⛔ a binding that reaches nothing is said under its row", () => {
    const { el } = render(frameSystem([{ ...WIDTH, drives: "n42.value" }]));
    expect(el.querySelector('[role="alert"]')!.textContent).toBe(
      "Width drives node n42, which the graph no longer has — it moves nothing.",
    );
  });
});

describe("2D Constraints section in ParametersPanel", () => {
  function renderConstrained() {
    setLanguageSource(() => "en-US");
    const drawing = new Drawing("d", "Constrained");
    const l1 = makeLine("l1", { x: 0, y: 0 }, { x: 10, y: 0 }, drawing.activeLayer);
    drawing.add(l1);
    const res = applyConstraintEdit(
      drawing,
      [
        { id: "gc1", kind: "fix", point: { entityId: "l1", part: "start" }, x: 0, y: 0 },
        { id: "gc2", kind: "horizontal", a: { entityId: "l1", part: "start" }, b: { entityId: "l1", part: "end" } },
        { id: "dc1", kind: "distance", a: { entityId: "l1", part: "start" }, b: { entityId: "l1", part: "end" }, value: 10 },
      ],
      "Setup",
    );
    if (!res.ok) throw new Error("setup conflict");
    historyFor(drawing).execute(res.command);
    historyFor(drawing).clear();
    const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root!.render(<ParametersPanel drawing={drawing} session={session} />));
    return { drawing, session, el: host };
  }

  it("renders constraints with DOF status and edits dimensional value as one undo step", () => {
    const { drawing, el } = renderConstrained();
    expect(el.querySelectorAll('[data-constraint]')).toHaveLength(3);
    expect(el.querySelector('[data-constraint-status]')!.textContent).toBe("Fully constrained");
    const box = inputNamed(el, "dc1");
    expect(box.value).toBe("10.0000");

    type(box, "25");
    const updatedLine = drawing.get("l1") as LineEntity;
    expect(Math.hypot(updatedLine.b.x - updatedLine.a.x, updatedLine.b.y - updatedLine.a.y)).toBeCloseTo(25, 5);
    expect(inputNamed(el, "dc1").value).toBe("25.0000");

    act(() => historyFor(drawing).undo());
    const restoredLine = drawing.get("l1") as LineEntity;
    expect(Math.hypot(restoredLine.b.x - restoredLine.a.x, restoredLine.b.y - restoredLine.a.y)).toBeCloseTo(10, 5);
    expect(inputNamed(el, "dc1").value).toBe("10.0000");
  });

  it("refuses invalid dimensional edits inline and supports undoable deletion", () => {
    const { drawing, el } = renderConstrained();
    type(inputNamed(el, "dc1"), "-5");
    expect(inputNamed(el, "dc1").value).toBe("10.0000");
    expect(el.querySelector('[role="alert"]')!.textContent).toContain("greater than zero");

    const delBtn = el.querySelector<HTMLButtonElement>('[data-constraint="dc1"] button')!;
    act(() => delBtn.click());
    expect(drawing.constraints().map((c) => c.id)).toEqual(["gc1", "gc2"]);
    expect(el.querySelector('[data-constraint-status]')!.textContent).toBe("1 DOF");

    act(() => historyFor(drawing).undo());
    expect(drawing.constraints().map((c) => c.id)).toEqual(["gc1", "gc2", "dc1"]);
  });

  it("renders 2D Constraints above the compact NEWSYSTEM notice on non-system drawings", () => {
    const { el } = renderConstrained();
    const panel = el.querySelector<HTMLElement>(".parameters-panel")!;
    const children = [...panel.children];
    const constraintsIdx = children.findIndex((c) => c.classList.contains("param-constraints"));
    const emptyIdx = children.findIndex((c) => c.classList.contains("palette-empty"));
    expect(constraintsIdx).toBeGreaterThanOrEqual(0);
    expect(emptyIdx).toBeGreaterThan(constraintsIdx);
    expect((children[emptyIdx] as HTMLElement).style.minHeight).toBe("auto");
  });
});
