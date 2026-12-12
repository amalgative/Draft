// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PropertiesPanel } from "./PropertiesPanel";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../../commands/session";
import { makeBlockRefFields, type BlockDefinition } from "../../engine/scene/block";
import { DEFAULT_APPEARANCE, type BlockRefEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { historyFor } from "../../engine/commands/historyFor";
import { doorComponent } from "../../engine/scene/__fixtures__/doorComponent";
import { CATALOG } from "../../i18n/catalog";
import { useSettingsStore } from "../../state/settingsStore";
import { DEFAULT_UNITS } from "../../engine/units/units";

/**
 * The Properties palette's PARAMETERS group — `.amsys` §3.3's panel, first
 * slice: a placed component's shown parameters as rows that edit THIS instance.
 *
 * ⚠ Rendered in jsdom and driven through the DOM, because the wiring is the
 * part a unit test of `componentParamFields` cannot see: that the panel asks
 * for the rows at all, with the definition in hand, and commits through the
 * history. A group that was built and never mounted would pass every test of
 * its rows.
 */
let root: Root | null = null;
let host: HTMLDivElement | null = null;

function render(def: BlockDefinition, params?: Record<string, number>) {
  const drawing = new Drawing("d", "Test");
  drawing.setBlock(def);
  const ref: BlockRefEntity = {
    id: "ref1",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields("Door", pt(0, 0), params ? { params } : {}),
  };
  drawing.add(ref);
  drawing.setSelection(["ref1"]);
  const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<PropertiesPanel drawing={drawing} session={session} />));
  return { drawing, el: host };
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

const inputNamed = (el: HTMLElement, name: string) =>
  el.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`);

/** React's own value setter — a plain `.value =` is swallowed by its tracker. */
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

describe("a placed component in the Properties palette", () => {
  it("⚠⚠ shows a Parameters group, one row per SHOWN parameter, under its name", () => {
    const { el } = render(doorComponent({ paramSchema: { "n1.value": { name: "Width" } } }));
    expect(el.textContent).toContain(CATALOG["propPanel.parameters"]);
    expect(inputNamed(el, "Width")).not.toBeNull();
    // The derived name, for one nobody named — never the raw key.
    expect(el.querySelector('input[aria-label="n2.value"]')).toBeNull();
    expect(inputNamed(el, "y (n2)")).not.toBeNull();
    // Hidden by the owner's rule: the Yes/No and the text get no row.
    expect(el.textContent).not.toContain("n6");
    expect(el.textContent).not.toContain("n7");
  });

  it("⚠⚠ typing a value edits THIS instance, as one undo step", () => {
    const { drawing, el } = render(doorComponent({ paramSchema: { "n1.value": { name: "Width" } } }));
    type(inputNamed(el, "Width")!, "42");
    expect((drawing.get("ref1") as BlockRefEntity).params).toEqual({ "n1.value": 42 });
    expect(drawing.block("Door")!.params!["n1.value"]).toBe(36);
    historyFor(drawing).undo();
    expect((drawing.get("ref1") as BlockRefEntity).params).toBeUndefined();
  });

  it("⚠⚠ a value past the range is REFUSED, and the row SAYS why (0.6.4 drive test, D4)", () => {
    /**
     * It landed on the range silently: 5000 typed into a 600–1200 Width became
     * 1200 and nothing was said, while INSERT refused the same value aloud.
     */
    const { drawing, el } = render(
      doorComponent({ paramSchema: { "n1.value": { name: "Width", range: { min: 24, max: 48 } } } }),
    );
    type(inputNamed(el, "Width")!, "60");
    expect((drawing.get("ref1") as BlockRefEntity).params, "stored what was not typed").toBeUndefined();
    expect(inputNamed(el, "Width")!.value, "the box goes back").toBe("36");
    const said = el.querySelector('[role="alert"]');
    expect(said?.textContent).toBe("Width must be from 24 to 48.");

    // ⚠ And a value it takes clears what was said.
    type(inputNamed(el, "Width")!, "40");
    expect((drawing.get("ref1") as BlockRefEntity).params).toEqual({ "n1.value": 40 });
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it("⚠ a LENGTH row past its range says so too", () => {
    const { drawing, el } = render(
      doorComponent({ paramSchema: { "n1.value": { name: "Width", kind: "length", range: { min: 24, max: 48 } } } }),
    );
    type(inputNamed(el, "Width")!, "60");
    expect((drawing.get("ref1") as BlockRefEntity).params).toBeUndefined();
    expect(el.querySelector('[role="alert"]')?.textContent).toMatch(/^Width must be from /);
  });

  it("a shown Yes/No is a SWITCH, not a checkbox", () => {
    const { el } = render(doorComponent({ paramSchema: { "n6.on": { name: "Swing", visible: true } } }));
    const sw = el.querySelector('[aria-label="Swing"]');
    expect(sw).not.toBeNull();
    expect(sw!.getAttribute("role")).toBe("switch");
  });

  it("⚠⚠ a LENGTH row is in the DRAWING's units, and takes feet and inches", () => {
    useSettingsStore.setState((s) => ({ units: { ...s.units, lengthType: "architectural" } }));
    try {
      const { drawing, el } = render(
        doorComponent({ paramSchema: { "n1.value": { name: "Width", kind: "length" } } }),
      );
      expect(inputNamed(el, "Width")!.value).toBe(`3'-0"`);
      type(inputNamed(el, "Width")!, `3'6"`);
      expect((drawing.get("ref1") as BlockRefEntity).params).toEqual({ "n1.value": 42 });
    } finally {
      useSettingsStore.setState({ units: DEFAULT_UNITS });
    }
  });

  it("⚠ an ordinary block gets no Parameters group at all", () => {
    const { el } = render(doorComponent({ graph: undefined, params: undefined }));
    expect(el.textContent).not.toContain(CATALOG["propPanel.parameters"]);
  });
});
