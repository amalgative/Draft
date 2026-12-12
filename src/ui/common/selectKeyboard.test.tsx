// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Select } from "./Select";

/**
 * ⛔⛔ **`Select`'s POPUP INTERNALS, WHICH NO TEST HAS EVER REACHED.**
 *
 * `renderToStaticMarkup` renders the popup **closed** — there is no click to
 * open it and no keydown to traverse it — so the arrow keys, Home/End, Enter,
 * Escape, Tab and the type-ahead have shipped unguarded since they were
 * written. `jsdom` landed 2026-09-13, by decision, and this is the first
 * thing it makes testable.
 *
 * ⚠⚠ **THIS TESTS `main`'s `Select` AND NOTHING ELSE.** The shelved
 * `drive-select-search` branch adds a filter box, and the recorded lead there —
 * *"`visible.length` should be a dependency of the positioning effect"* — **is
 * not reproducible here and that is a property of the lead, not a permission
 * question**: the effect keyed on `[open]` alone is CORRECT without a filter,
 * because the popup's height cannot change after it opens. Nothing is lifted
 * off that branch to reach further; doing so would un-shelve it by the back
 * door.
 *
 * ⚠ `Select.tsx` is byte-locked to Redline's copy by `portableDrift.test.ts`.
 * **Nothing here modifies it** — these are assertions about behaviour that
 * already exists, which is the only kind this file may contain.
 */
let root: Root | null = null;
let host: HTMLDivElement | null = null;

const OPTIONS = [
  { value: "a", label: "Alpha" },
  { value: "b", label: "Bravo", disabled: true },
  { value: "c", label: "Charlie" },
  { value: "d", label: "Delta" },
];

const mount = (onChange = vi.fn(), value = "a") => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<Select value={value} options={OPTIONS} onChange={onChange} />));
  const btn = host.querySelector("button")!;
  return { btn, onChange };
};

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

const key = (target: Element | Window, k: string) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
  });

/**
 * ⛔⛔ **QUERY `document`, NOT the container — the popup is a PORTAL.**
 * `Select` renders its listbox into `document.body`, so `host.querySelector`
 * finds nothing however open the list is.
 *
 * ⚠ This was not a guess: the first version of this file asked `host` and got
 * `listbox: false` while the trigger read `aria-expanded="true"` and carried a
 * live `aria-activedescendant`. **Three tests failed and two others — Escape
 * and Tab — PASSED VACUOUSLY**, because they assert the list is CLOSED and a
 * query against the wrong root is always closed. *A false green in the very
 * file written to end false greens.*
 */
const isOpen = () => document.querySelector('[role="listbox"]') !== null;
const activeDesc = () => host!.querySelector("button")!.getAttribute("aria-activedescendant");

describe("⛔ Select opens and traverses by keyboard", () => {
  it("⛔ opens on ArrowDown, Enter and Space while closed", () => {
    for (const k of ["ArrowDown", "Enter", " "]) {
      const { btn } = mount();
      expect(isOpen(), `closed before ${k}`).toBe(false);
      key(btn, k);
      expect(isOpen(), `${k} should open the list`).toBe(true);
      act(() => root!.unmount());
      host!.remove();
    }
  });

  it("⚠ opens with the SELECTED option highlighted, not the first", () => {
    const { btn } = mount(vi.fn(), "d");
    key(btn, "ArrowDown");
    expect(
      activeDesc(),
      "a drafter opening a list should land on what is already chosen",
    ).toMatch(/-3$/);
  });

  /** ⛔ `step()` walks past a disabled option rather than stopping on it. */
  it("⛔ ArrowDown SKIPS a disabled option", () => {
    const { btn } = mount(vi.fn(), "a");
    key(btn, "ArrowDown");
    key(btn, "ArrowDown");
    expect(
      activeDesc(),
      "Bravo is disabled, so ArrowDown from Alpha must land on Charlie",
    ).toMatch(/-2$/);
  });

  it("⛔ ArrowUp wraps around the end of the list", () => {
    const { btn } = mount(vi.fn(), "a");
    key(btn, "ArrowDown");
    key(btn, "ArrowUp");
    expect(activeDesc(), "up from the first option wraps to the last").toMatch(/-3$/);
  });

  it("Home and End go to the first and last selectable option", () => {
    const { btn } = mount(vi.fn(), "c");
    key(btn, "ArrowDown");
    key(btn, "End");
    expect(activeDesc()).toMatch(/-3$/);
    key(btn, "Home");
    expect(activeDesc(), "Home must not land on the disabled Bravo").toMatch(/-0$/);
  });
});

describe("⛔ Select commits and dismisses", () => {
  it("⛔ Enter chooses the highlighted option and closes", () => {
    const { btn, onChange } = mount(vi.fn(), "a");
    key(btn, "ArrowDown");
    key(btn, "ArrowDown");
    key(btn, "Enter");
    expect(onChange).toHaveBeenCalledWith("c");
    expect(isOpen(), "choosing closes the list").toBe(false);
  });

  it("⛔ Escape closes WITHOUT choosing", () => {
    const { btn, onChange } = mount();
    key(btn, "ArrowDown");
    key(btn, "ArrowDown");
    key(btn, "Escape");
    expect(isOpen()).toBe(false);
    expect(onChange, "Escape is a cancel, not a commit").not.toHaveBeenCalled();
  });

  /**
   * ⛔⛔ **ESCAPE FROM ELSEWHERE — the case `Select.tsx` documents as a real
   * defect:** *"a drafter opens the list with the MOUSE and focus is elsewhere,
   * so Escape reached nothing."* The window-level capture listener is the fix,
   * and until today nothing could tell whether it worked.
   */
  it("⛔ Escape dismisses the list when focus is NOT on the trigger", () => {
    const { btn, onChange } = mount();
    key(btn, "ArrowDown");
    expect(isOpen()).toBe(true);

    const elsewhere = document.createElement("input");
    document.body.appendChild(elsewhere);
    elsewhere.focus();
    key(elsewhere, "Escape");

    expect(
      isOpen(),
      "the window listener is what gives Escape reach when focus has moved — " +
        "without it a mouse-opened list can only be dismissed by clicking away",
    ).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
    elsewhere.remove();
  });

  it("⚠ Tab closes the list and does not choose", () => {
    const { btn, onChange } = mount();
    key(btn, "ArrowDown");
    key(btn, "Tab");
    expect(isOpen(), "Tab moves on rather than committing").toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("⚠ Select's type-ahead", () => {
  it("jumps to the option a typed letter names", () => {
    const { btn } = mount(vi.fn(), "a");
    key(btn, "ArrowDown");
    key(btn, "d");
    expect(activeDesc(), "typing `d` should reach Delta").toMatch(/-3$/);
  });

  it("⚠ does not land on a DISABLED option", () => {
    const { btn, onChange } = mount(vi.fn(), "a");
    key(btn, "ArrowDown");
    key(btn, "b");
    key(btn, "Enter");
    expect(
      onChange,
      "type-ahead reaching a disabled option would let Enter commit something " +
        "the list refuses to let a mouse click choose",
    ).not.toHaveBeenCalledWith("b");
  });
});

describe("⚠ what this instrument still cannot see", () => {
  /**
   * ⛔ Stated rather than left for someone to discover: jsdom gives a tree and
   * events, **not layout**. Measured — `offsetWidth` 0, `getBoundingClientRect()`
   * 0, and `getComputedStyle().width` returns the declaration echoed back.
   */
  it("⛔ the openUp reposition is NOT tested here, and cannot be", () => {
    const { btn } = mount();
    key(btn, "ArrowDown");
    const pop = document.querySelector('[role="listbox"]') as HTMLElement;
    expect(
      pop.offsetHeight,
      "if this is ever non-zero, jsdom has gained layout and the edge-aware " +
        "flip in Select.tsx:129-158 becomes testable — see tools/rendered-dom-gate.md",
    ).toBe(0);
  });
});
