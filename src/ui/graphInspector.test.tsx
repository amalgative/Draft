// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { GraphToolbar } from "./GraphToolbar";
import { GraphRail } from "./GraphRail";
import { GraphPane } from "./GraphPane";

function renderDom(el: React.ReactElement): { host: HTMLDivElement; root: Root } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(el));
  return { host, root };
}

const NOOP_CB = { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} };

describe("Node Graph UI overhaul widgets", () => {
  const mounted: { host: HTMLDivElement; root: Root }[] = [];

  afterEach(() => {
    while (mounted.length) {
      const m = mounted.pop()!;
      act(() => m.root.unmount());
      m.host.remove();
    }
  });

  it("filters node palette shelves cleanly and shows empty notice when unmatched", () => {
    const drawing = new Drawing("g-ui-1", "Graph Test");
    const session = new CommandSession(drawing, NOOP_CB);
    const m = renderDom(<GraphToolbar session={session} selected={null} />);
    mounted.push(m);

    const search = m.host.querySelector<HTMLInputElement>("input[type='search']");
    expect(search).not.toBeNull();
    const initialCount = m.host.querySelectorAll("button").length;
    expect(initialCount).toBeGreaterThan(10);

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(search!, "circle");
      search!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const filteredCount = m.host.querySelectorAll("button").length;
    expect(filteredCount).toBeLessThan(initialCount);
    expect(m.host.textContent?.toLowerCase()).toContain("circle");

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(search!, "zzz_nonexistent_zzz");
      search!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(m.host.textContent).toContain("No matching nodes");
  });

  it("collapses GraphRail and GraphToolbar cleanly to narrow strips", () => {
    const drawing = new Drawing("g-ui-2", "Graph Collapse");
    const session = new CommandSession(drawing, NOOP_CB);
    const onToggleLeft = vi.fn();
    const onToggleRight = vi.fn();

    const m = renderDom(
      <div style={{ display: "flex" }}>
        <GraphRail
          drawing={drawing}
          session={session}
          version={0}
          collapsed
          onToggleCollapse={onToggleLeft}
        />
        <GraphToolbar session={session} selected={null} collapsed onToggleCollapse={onToggleRight} />
      </div>,
    );
    mounted.push(m);

    const buttons = m.host.querySelectorAll("button");
    expect(buttons.length).toBe(2);
    act(() => buttons[0]!.click());
    act(() => buttons[1]!.click());
    expect(onToggleLeft).toHaveBeenCalledTimes(1);
    expect(onToggleRight).toHaveBeenCalledTimes(1);
  });

  it("renders zoom HUD (Zoom %, Fit, Tidy) and inspector prompt on GraphPane", () => {
    const drawing = new Drawing("g-ui-3", "Graph Pane");
    drawing.setNodeGraph({
      nodes: [
        { id: "n1", type: "number", params: { value: 12 }, at: { x: 40, y: 40 } },
        { id: "n2", type: "math", params: { op: "add", a: 1, b: 2 }, at: { x: 260, y: 40 } },
      ],
      wires: [{ from: { node: "n1", socket: "value" }, to: { node: "n2", socket: "a" } }],
    });
    const session = new CommandSession(drawing, NOOP_CB);
    const m = renderDom(
      <div style={{ width: 900, height: 600 }}>
        <GraphPane drawing={drawing} session={session} />
      </div>,
    );
    mounted.push(m);

    expect(m.host.textContent).toContain("100%");
    expect(m.host.textContent).toContain("Fit");
    expect(m.host.textContent).toContain("Tidy");

    // Mock canvas bounds and click node `n2` (placed at x=260, y=40) to open Inline Inspector
    const canvas = m.host.querySelector<HTMLCanvasElement>("canvas");
    expect(canvas).not.toBeNull();
    canvas!.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 900,
        bottom: 600,
        width: 900,
        height: 600,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    act(() => {
      canvas!.dispatchEvent(
        new MouseEvent("pointerdown", { bubbles: true, clientX: 290, clientY: 60, button: 0 }),
      );
      canvas!.dispatchEvent(
        new MouseEvent("pointerup", { bubbles: true, clientX: 290, clientY: 60, button: 0 }),
      );
    });

    const inspector = m.host.querySelector('[data-testid="graph-node-inspector"]');
    expect(inspector).not.toBeNull();
    expect(inspector!.textContent).toContain("math");
    expect(inspector!.textContent).toContain("n2");
    expect(inspector!.textContent).toContain("Parameters");
  });
});
