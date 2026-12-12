// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PropertiesBar } from "./PropertiesBar";
import { Drawing } from "../engine/scene/drawing";
import { useSettingsStore } from "../state/settingsStore";

/**
 * ⛔⛔ **THE COLLAPSE FEATURE, WHICH SHIPPED WITH NO TEST COVERAGE AT ALL.**
 *
 * §11.6c's groups landed on 2026-09-11 and two assertions written for them were
 * deleted the same hour, because they were passing on nothing. Measured then:
 *
 * ```
 * setDrafting({ collapsedPropBar: ["hatch"] });
 * renderToStaticMarkup(hook)  →  []          ← zustand v5 serves getInitialState()
 * getState()                  →  ["hatch"]
 * ```
 *
 * **Under `renderToStaticMarkup` every component reading settings through the
 * zustand hook renders with the SHIPPED DEFAULTS**, whatever the store holds. So
 * the whole interaction was verifiable only by driving the app, and drive did
 * exactly that — 67→84px at 1280, `Standar·` resolving to `Standard`. ⚠ **But a
 * drive is not a regression guard**, and the ruling to add `jsdom`
 * (2026-09-13) is what makes this reachable.
 *
 * ⚠⚠ **`@vitest-environment jsdom` PER FILE, deliberately.** 773 test files run
 * without a DOM today and the suite takes ~72s; making jsdom global would charge
 * every one of them for a DOM to serve a handful. `tools/rendered-dom-gate.md`
 * records the whole argument — and note it closes **gate A only**: jsdom gives a
 * TREE and events, **not layout**. `offsetWidth` here is 0, so the width
 * measurements in that note still cannot be taken in this harness.
 */
let root: Root | null = null;
let host: HTMLDivElement | null = null;

const render = (build: (d: Drawing) => void = () => {}): HTMLElement => {
  const d = new Drawing("d", "Test");
  build(d);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<PropertiesBar drawing={d} />));
  return host;
};

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  useSettingsStore.getState().setDrafting({ collapsedPropBar: [], pinnedPropBar: [], propBarShowAll: false });
});

/**
 * ⚠⚠ **Since §11.6c's quick bar (2026-10-07) only ROW 2's groups collapse**, and
 * row 2 holds a group only when the context asks for it. Every test here pins
 * "Show all" first, so all four groups are on the bar whatever is running —
 * the drafter's own door to every control, and the honest fixture for a
 * gesture that acts on groups.
 *
 * ⚠⚠ **Since fix/109 (2026-10-31) the collapse control is the group's TOGGLE
 * on ROW 1** (Layer, Text, Dimension, Hatch), a press-button with
 * `aria-pressed`, not a label on row 2: the owner read the two rows of group
 * names as a duplicate that did not expand.
 */
const showAll = () => act(() => useSettingsStore.getState().setDrafting({ propBarShowAll: true }));

const labelFor = (el: HTMLElement, text: string): HTMLButtonElement => {
  const found = [...el.querySelectorAll<HTMLButtonElement>("button.propbar-gtoggle")].find(
    (b) => b.textContent === text,
  );
  expect(found, `no group toggle reads ${text}`).toBeDefined();
  return found!;
};

/** The hatch group's controls — the pattern itself is its lead and never goes. */
const controls = (el: HTMLElement) => el.querySelectorAll('[aria-label="Hatch pattern scale"]').length;

describe("⛔ a properties-bar group collapses and comes back", () => {
  /**
   * ⛔⛔ **THE ASSERTION THAT COULD NOT BE MADE BEFORE.** A click on the label
   * removes the group's controls and leaves the label — and the store is what
   * carries it, which is the half `renderToStaticMarkup` could not reach.
   */
  it("⛔ clicking Hatch hides its controls and keeps its toggle", () => {
    showAll();
    const el = render();
    expect(controls(el), "the hatch controls should start visible").toBe(1);

    act(() => labelFor(el, "Hatch").click());

    expect(controls(el), "the hatch controls should be gone").toBe(0);
    expect(
      labelFor(el, "Hatch"),
      "collapsed is NOT hidden — the label is all that represents the group, and " +
        "a group whose label vanished would be unfindable",
    ).toBeDefined();
    expect(labelFor(el, "Hatch").getAttribute("aria-pressed")).toBe("false");
  });

  it("⛔ and clicking it again brings them back", () => {
    showAll();
    const el = render();
    act(() => labelFor(el, "Hatch").click());
    expect(controls(el)).toBe(0);
    act(() => labelFor(el, "Hatch").click());
    expect(controls(el), "a collapse a drafter cannot undo is a deletion").toBe(1);
    expect(labelFor(el, "Hatch").getAttribute("aria-pressed")).toBe("true");
  });

  it("⚠ collapsing one group leaves its neighbours alone", () => {
    showAll();
    const el = render();
    act(() => labelFor(el, "Hatch").click());
    expect(el.querySelectorAll('[aria-label="Text height"]')).toHaveLength(1);
    expect(el.querySelectorAll('[aria-label="Color"]')).toHaveLength(1);
  });

  /**
   * ⛔⛔ **Decided 2026-09-11: *the layer group should still list the current
   * layer*, and `spec.md:7272`: a drafter who cannot see which layer they are
   * drawing on finds out by DRAWING ON THE WRONG ONE.** The quick bar keeps
   * that by putting the layer on ROW 1, which has no collapse control at all —
   * so collapsing EVERY row-2 group still leaves the layer dropdown, with its
   * value, on the bar.
   */
  it("⛔ collapsing every group leaves the LAYER, and every other lead, on the bar", () => {
    showAll();
    const el = render();
    for (const g of ["Layer", "Text", "Dimension", "Hatch"]) act(() => labelFor(el, g).click());
    for (const a of ["Layer", "Text style", "Dimension style", "Hatch pattern"])
      expect(el.querySelectorAll(`[aria-label="${a}"]`), `${a} went with a collapse`).toHaveLength(1);
    expect(el.querySelector('[aria-label="Layer"]')!.textContent, "the layer's NAME is what shows").toContain("0");
  });

  it("⛔ fix/109: one row, four toggles, and no other group control", () => {
    showAll();
    const el = render();
    expect(el.querySelectorAll(".propbar-row")).toHaveLength(1);
    expect(el.querySelectorAll(".propbar-row button.propbar-gtoggle")).toHaveLength(4);
    expect(el.querySelector("button.propbar-group")).toBeNull();
  });

  /** ⚠ The state is the store's, which is why it survives a remount. */
  it("⚠ the collapsed set persists across a remount", () => {
    showAll();
    const el = render();
    act(() => labelFor(el, "Hatch").click());
    act(() => root!.unmount());
    host!.remove();
    const again = render();
    expect(controls(again), "the store is what carries this, not component state").toBe(0);
  });
});
