// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { DEFAULT_APPEARANCE } from "../engine/scene/entity";
import { resolveEditorCommand } from "../engine/externalEditor";
import { buildGraphLlmReference } from "../engine/graph/llmReference";
import { GraphPane } from "./GraphPane";
import { assignSelectionToNodeGraph } from "./assignToNodeGraph";
import { bus } from "../ipc/bus";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

if (typeof globalThis.ResizeObserver === "undefined") {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

function mount(node: React.ReactNode): HTMLElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
});

describe("Wave 3 Node Graph UX", () => {
  it("resolves external editor presets and custom commands", () => {
    expect(resolveEditorCommand("system", "")).toBe("");
    expect(resolveEditorCommand("vscode", "")).toBe("code");
    expect(resolveEditorCommand("cursor", "")).toBe("cursor");
    expect(resolveEditorCommand("zed", "")).toBe("zed");
    expect(resolveEditorCommand("sublime", "")).toBe("subl");
    expect(resolveEditorCommand("codium", "")).toBe("codium");
    expect(resolveEditorCommand("custom", "  nvim --remote {file}  ")).toBe("nvim --remote {file}");
  });

  it("builds a dynamic LLM reference including syntax, node types, and current graph", () => {
    const ref = buildGraphLlmReference({
      nodes: [{ id: "n1", type: "number", params: { value: 42 }, at: { x: 10, y: 20 } }],
      wires: [],
    });
    expect(ref).toContain("# .graph.txt Reference");
    expect(ref).toContain("| pick |");
    expect(ref).toContain("| circle |");
    expect(ref).toContain("| draw |");
    expect(ref).toContain("n1 = number(value: 42) @ 10,20");
  });

  it("switches GraphPane cleanly between Graph, Split, and <> Code views", () => {
    const drawing = new Drawing("w3-g", "Graph");
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    const el = mount(
      <div style={{ width: 900, height: 600 }}>
        <GraphPane drawing={drawing} session={session} />
      </div>,
    );
    expect(el.querySelector('[data-testid="graph-view-bar"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="graph-code-pane"]')).toBeNull();
    expect(el.querySelector('[data-testid="graph-toolbar-recipes-btn"]')).not.toBeNull();

    const splitBtn = el.querySelector<HTMLButtonElement>('[data-graph-view="split"]')!;
    act(() => splitBtn.click());
    expect(el.querySelector('[data-testid="graph-code-pane"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="graph-copy-llm"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="graph-open-external"]')).not.toBeNull();

    const codeBtn = el.querySelector<HTMLButtonElement>('[data-graph-view="code"]')!;
    act(() => codeBtn.click());
    expect(el.querySelector('[data-testid="graph-code-pane"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="graph-live-preview"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="graph-parse-status"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="graph-load-recipe"]')).not.toBeNull();
  });

  it("assigns selected eligible entities to a pick node and refuses generated entities", async () => {
    const drawing = new Drawing("w3-assign", "Assign");
    const echoes: string[] = [];
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (text) => echoes.push(text),
    });

    const id1 = drawing.nextId();
    drawing.add({
      id: id1,
      type: "line",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      a: { x: 0, y: 0 },
      b: { x: 10, y: 0 },
    });
    const genId = drawing.nextId();
    drawing.add({
      id: genId,
      type: "line",
      layerId: "0",
      generatedBy: "existing-graph-node",
      ...DEFAULT_APPEARANCE,
      a: { x: 0, y: 5 },
      b: { x: 10, y: 5 },
    });

    // Generated-only selection is refused
    drawing.setSelection([genId]);
    const refused = await assignSelectionToNodeGraph(drawing, session);
    expect(refused.ok).toBe(false);
    expect(echoes.length).toBeGreaterThan(0);

    // Eligible selection creates a pick node and shows the panel
    drawing.setSelection([id1]);
    let shownPanel: string | null = null;
    const off = bus.on("panel:show", (p) => {
      shownPanel = p;
    });
    const ok = await assignSelectionToNodeGraph(drawing, session);
    off();

    expect(ok.ok).toBe(true);
    expect(ok.nodeId).toBe("pick1");
    expect(shownPanel).toBe("nodegraph");
    const created = drawing.nodeGraph().nodes.find((n) => n.id === "pick1");
    expect(created?.type).toBe("pick");
    expect(created?.params.ids).toBe(id1);
  });
});
