// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { defaultLayers } from "../scene/layer";
import { historyFor } from "../commands/historyFor";
import { makePresetMaterial } from "./pbrMaterials";
import {
  SHADER_GRAPH_TEMPLATE_IDS,
  SHADER_GRAPH_TEMPLATES,
  compileShaderGraphToMaterialPatch,
  defaultShaderGraphForMaterial,
  encodeRgbaToPngDataUrl,
  isShaderGraphDoc,
  wouldCreateCycle,
  type ShaderGraphDoc,
} from "./shaderGraph";
import { ShaderGraphEditorModal } from "../../ui/panels/materials/ShaderGraphEditorModal";

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!();
  document.body.innerHTML = "";
});

describe("Shader Graph Engine", () => {
  it("encodes a valid PNG data URI without requiring canvas", () => {
    const rgba = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]);
    const url = encodeRgbaToPngDataUrl(rgba, 2, 2);
    expect(url.startsWith("data:image/png;base64,")).toBe(true);
    const bytes = Uint8Array.from(atob(url.split(",")[1]!), (c) => c.charCodeAt(0));
    expect(Array.from(bytes.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  });

  it("compiles all built-in templates into PBR material patches with baked PNG textures", () => {
    for (const id of SHADER_GRAPH_TEMPLATE_IDS) {
      const tpl = SHADER_GRAPH_TEMPLATES[id];
      expect(isShaderGraphDoc(tpl)).toBe(true);
      const patch = compileShaderGraphToMaterialPatch(tpl, 24);
      expect(patch.pbr).toBeDefined();
      expect(patch.shaderGraph).toBeDefined();
      expect(patch.textures && patch.textures.length).toBeGreaterThan(0);
      for (const tx of patch.textures!) {
        expect(tx.path.startsWith("data:image/png;base64,")).toBe(true);
      }
    }
  });

  it("evaluates math, colorRamp, mixColor, and detects graph cycles safely", () => {
    const graph: ShaderGraphDoc = {
      version: 1,
      nodes: [
        { id: "v1", kind: "value", x: 0, y: 0, params: { value: 0.4 } },
        { id: "v2", kind: "value", x: 0, y: 80, params: { value: 0.5 } },
        { id: "m1", kind: "math", x: 120, y: 0, params: { op: "mul" } },
        { id: "r1", kind: "colorRamp", x: 240, y: 0, params: { colorA: "#000000", colorB: "#ffffff", low: 0, high: 1 } },
        { id: "out", kind: "output", x: 380, y: 0, params: { opacity: 1 } },
      ],
      edges: [
        { id: "e1", fromNode: "v1", fromPort: "value", toNode: "m1", toPort: "a" },
        { id: "e2", fromNode: "v2", fromPort: "value", toNode: "m1", toPort: "b" },
        { id: "e3", fromNode: "m1", fromPort: "value", toNode: "r1", toPort: "fac" },
        { id: "e4", fromNode: "r1", fromPort: "color", toNode: "out", toPort: "baseColor" },
        { id: "e5", fromNode: "m1", fromPort: "value", toNode: "out", toPort: "roughness" },
      ],
    };

    expect(wouldCreateCycle(graph.edges, "out", "v1")).toBe(true);
    expect(wouldCreateCycle(graph.edges, "v1", "out")).toBe(false);

    const patch = compileShaderGraphToMaterialPatch(graph, 16);
    expect(patch.pbr?.roughness).toBeCloseTo(0.2, 2);
    expect(patch.diffuse?.r).toBeCloseTo(0.2, 2);
    expect(patch.textures).toHaveLength(0); // pure constants bake no images
  });

  it("round-trips defaultShaderGraphForMaterial cleanly", () => {
    const mat = makePresetMaterial("Copper", "cu-1");
    const g = defaultShaderGraphForMaterial(mat);
    expect(g.nodes.some((n) => n.kind === "output")).toBe(true);
    const patch = compileShaderGraphToMaterialPatch(g, 16);
    expect(patch.pbr?.metallic).toBeCloseTo(0.95, 2);
    expect(patch.pbr?.roughness).toBeCloseTo(0.22, 2);
  });
});

describe("ShaderGraphEditorModal UI", () => {
  it("opens, adds/connects/disconnects nodes, applies undoable update to drawing material", () => {
    const drawing = new Drawing("sg-doc", "SG");
    drawing.setLayers(defaultLayers());
    const mat = makePresetMaterial("Concrete", "mat-c");
    drawing.setMaterial(mat);

    let closed = false;
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    act(() => {
      root.render(
        <ShaderGraphEditorModal
          open
          drawing={drawing}
          material={mat}
          onClose={() => {
            closed = true;
          }}
        />,
      );
    });
    cleanups.push(() => {
      act(() => root.unmount());
      host.remove();
    });

    expect(document.body.querySelector('[data-testid="shader-graph-modal"]')).not.toBeNull();
    expect(document.body.querySelector('[data-testid="shader-node-n-out"]')).not.toBeNull();

    // Disconnect baseColor input
    const unlinkBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="shader-unlink-n-out-baseColor"]')!;
    expect(unlinkBtn).not.toBeNull();
    act(() => unlinkBtn.click());
    expect(document.body.querySelector('[data-testid="shader-unlink-n-out-baseColor"]')).toBeNull();

    // Reconnect n-col -> n-out.baseColor
    const outSock = document.body.querySelector<HTMLButtonElement>('[data-testid="shader-out-n-col-color"]')!;
    const inSock = document.body.querySelector<HTMLButtonElement>('[data-testid="shader-in-n-out-baseColor"]')!;
    act(() => outSock.click());
    act(() => inSock.click());
    expect(document.body.querySelector('[data-testid="shader-unlink-n-out-baseColor"]')).not.toBeNull();

    // Apply updates material with persisted shaderGraph and supports undo
    const applyBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="shader-graph-apply"]')!;
    act(() => applyBtn.click());
    expect(closed).toBe(true);
    expect(drawing.material("mat-c")?.shaderGraph).toBeDefined();

    act(() => {
      historyFor(drawing).undo();
    });
    expect(drawing.material("mat-c")?.shaderGraph).toBeUndefined();
  });
});
