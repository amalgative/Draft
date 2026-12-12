// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Corner3D } from "./Corner3D";
import { GRAPH_TOOLBAR_WIDTH, GraphToolbar } from "./GraphToolbar";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { resetLanguageSource, setLanguageSource } from "../i18n/t";

/**
 * ⛔ **The pane-mode button does not cover `Delete node`** (DRIVE ND1).
 *
 * In a graph pane (a component's `Name [graph]` BEDIT tab, or any pane switched to
 * the graph) the mode button floats at the pane's bottom-right — which over a graph
 * is the foot of the node palette, where `Delete node` is pinned. Measured in
 * WebKitGTK at 600, 900 and 1200 px: the button covered the right half of
 * `Delete node` (the button read "Delete r…" beside it) and a click at that half
 * hit GRAPH. After: it sits 12 px left of the palette, on the canvas, and the same
 * point hits `Delete node`.
 *
 * ⚠ jsdom has no layout, so this pins the CAUSE: the button's right offset clears
 * the palette's width, and the palette is that width.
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

function mount(node: React.ReactNode): HTMLElement {
  setLanguageSource(() => "en-US");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

function parts() {
  const drawing = new Drawing("d", "Widget [graph]");
  const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  return { drawing, session };
}

const px = (v: string): number => {
  expect(v, `"${v}" is not a px length`).toMatch(/^\d+(\.\d+)?px$/);
  return parseFloat(v);
};

describe("⛔ the mode button over a GRAPH pane clears the node palette", () => {
  it("⛔ its right offset is wider than the palette, with a gap", () => {
    const { drawing, session } = parts();
    const el = mount(<Corner3D drawing={drawing} session={session} mode="graph" />);
    const button = el.querySelector<HTMLButtonElement>("button[aria-pressed]")!;
    // ⚠ The premise: this is the mode button, reading GRAPH, anchored bottom-right.
    expect(button.textContent).toBe("GRAPH");
    expect(button.style.position).toBe("absolute");
    expect(px(button.style.right)).toBeGreaterThanOrEqual(GRAPH_TOOLBAR_WIDTH + 8);
  });

  it("the palette IS that wide — the number the button clears is the one it draws at", () => {
    const { session } = parts();
    const el = mount(<GraphToolbar session={session} selected={null} />);
    const bar = el.querySelector<HTMLElement>('[role="toolbar"]')!;
    expect(px(bar.style.width)).toBe(GRAPH_TOOLBAR_WIDTH);
    expect(bar.textContent).toContain("Delete node");
  });

  it("over a 2D or 3D pane, where there is no palette, it stays in the corner", () => {
    for (const mode of ["2d", "3d"] as const) {
      const { drawing, session } = parts();
      const el = mount(<Corner3D drawing={drawing} session={session} mode={mode} />);
      expect(px(el.querySelector<HTMLButtonElement>("button[aria-pressed]")!.style.right)).toBe(12);
      act(() => root?.unmount());
      host?.remove();
    }
  });
});
