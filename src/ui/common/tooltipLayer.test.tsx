// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { TooltipLayer } from "./TooltipLayer";

/**
 * ⛔ **ONE hint, not two** (DRIVE ND1: the side rail showed its own hint and the
 * native `title` under it).
 *
 * The layer borrows a control's `title` while its hint is up, so a browser that
 * renders `title` does not draw a second one — except on a FOCUSED control, which
 * keeps it as its accessible name. A real click FOCUSES a button in WebKitGTK
 * (measured: xdotool click on Xvfb, `document.activeElement` is the button), and a
 * rail button is clicked and then hovered again, so it kept its `title` and
 * WebKitGTK drew it. A rail button is NAMED by `aria-label`; its `title` is a hint
 * like any other and is borrowed whether it has focus or not.
 */

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
  vi.useRealTimers();
});

/** The layer, and one button described by `attrs`. */
function render(attrs: Record<string, string>): HTMLButtonElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  const button = document.createElement("button");
  for (const [k, v] of Object.entries(attrs)) button.setAttribute(k, v);
  button.textContent = attrs["aria-label"] ? "" : "Delete node";
  document.body.appendChild(button);
  root = createRoot(host);
  act(() => root!.render(<TooltipLayer />));
  return button;
}

/** Rest the pointer on `el` long enough for the hint. */
function hover(el: Element): void {
  act(() => {
    el.dispatchEvent(new Event("pointerover", { bubbles: true }));
  });
  act(() => {
    vi.advanceTimersByTime(400);
  });
}

const hint = () => document.querySelector(".tooltip")?.textContent ?? null;

describe("⛔ a hovered control shows ONE hint", () => {
  it("⛔ a FOCUSED button named by aria-label (a rail button after its click) lends its title too", () => {
    const b = render({ "aria-label": "Layers", title: "Layers — the drawing's layers" });
    b.focus();
    // ⚠ The premise: it has focus, as a clicked button does in WebKitGTK.
    expect(document.activeElement).toBe(b);
    hover(b);
    expect(hint()).toBe("Layers — the drawing's layers");
    expect(b.hasAttribute("title"), "the native title stayed up beside ours").toBe(false);
    // …and gets it back when the hint goes.
    act(() => {
      b.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });
    expect(b.getAttribute("title")).toBe("Layers — the drawing's layers");
  });

  it("an unfocused button lends its title, as before", () => {
    const b = render({ "aria-label": "Layers", title: "Layers — the drawing's layers" });
    hover(b);
    expect(hint()).toBe("Layers — the drawing's layers");
    expect(b.hasAttribute("title")).toBe(false);
  });

  it("⚠ a focused control whose title IS its accessible name keeps it — focus needs a name", () => {
    // An icon-only control with no aria-label and no text: `title` is all that names it.
    const b = render({ title: "Zoom extents" });
    b.textContent = "";
    b.focus();
    hover(b);
    expect(hint()).toBe("Zoom extents");
    expect(b.getAttribute("title")).toBe("Zoom extents");
  });
});

describe("⛔⛔ fix/122: the native title is off BEFORE WebKit can pick it up", () => {
  /**
   * WebKitGTK takes a tooltip's text from the element under the pointer on each
   * MOVE and GTK shows it after its own delay — so a `title` still on the control
   * at the last move before the pointer rested came up natively beside ours
   * (driven: the rail showed both). Taken off on ARRIVAL, there is nothing to
   * pick up. Measured with NO timer advanced.
   */
  it("⛔ on pointerover, before any delay, the title is already off — and comes back on leaving", () => {
    const b = render({ "aria-label": "Layers", title: "Layers — the drawing's layers" });
    act(() => {
      b.dispatchEvent(new Event("pointerover", { bubbles: true }));
    });
    expect(b.hasAttribute("title"), "still there for WebKit's next hit test").toBe(false);
    expect(hint(), "ours has not appeared yet").toBeNull();
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(hint()).toBe("Layers — the drawing's layers");
    act(() => {
      document.body.dispatchEvent(new Event("pointerover", { bubbles: true }));
    });
    expect(b.getAttribute("title")).toBe("Layers — the drawing's layers");
  });

  it("⚠ moving onto the control's OWN icon is not leaving it", () => {
    const b = render({ "aria-label": "Layers", title: "Layers — the drawing's layers" });
    const icon = document.createElement("span");
    b.appendChild(icon);
    hover(b);
    act(() => {
      icon.dispatchEvent(new Event("pointerover", { bubbles: true }));
    });
    expect(hint()).toBe("Layers — the drawing's layers");
    expect(b.hasAttribute("title")).toBe(false);
  });
});
