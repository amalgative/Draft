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
  parseShaderGraph,
  parseShaderGraphInput,
  printShaderGraph,
  shaderGraphLockViolation,
  wouldCreateCycle,
  type ShaderGraphDoc,
} from "./shaderGraph";
import { CommandSession } from "../../commands/session";
import { registry } from "../../commands/registry";
import { runGesture } from "../../commands/gesture";
import { exportMaterialPbrZip, exportMaterialToMtlxXml } from "../../io/materialxExport";
import { importPbrFromBrowserFiles } from "../../io/pbrPackImport";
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

  it("round-trips .shader.txt DSL, enforces [locked] nodes, and runs material.shaderGraph undoably", async () => {
    const graph: ShaderGraphDoc = {
      version: 1,
      nodes: [
        { id: "c1", kind: "color", x: 10, y: 20, params: { hex: "#aa5533" }, group: "Base", locked: true },
        { id: "out", kind: "output", x: 240, y: 20, params: { roughness: 0.4, opacity: 1 } },
      ],
      edges: [{ id: "e1", fromNode: "c1", fromPort: "color", toNode: "out", toPort: "baseColor" }],
    };
    const printed = printShaderGraph(graph);
    expect(printed).toContain("[group:Base]");
    expect(printed).toContain("[locked]");

    const parsed = parseShaderGraph(printed);
    expect("error" in parsed).toBe(false);
    if ("error" in parsed) return;
    expect(parsed.graph.nodes[0]?.locked).toBe(true);
    expect(parsed.graph.nodes[0]?.group).toBe("Base");

    const fromTpl = parseShaderGraphInput("brushedMetal");
    expect("error" in fromTpl).toBe(false);
    const fromJson = parseShaderGraphInput(JSON.stringify(graph));
    expect("error" in fromJson).toBe(false);

    const unlocked = { ...parsed.graph, nodes: parsed.graph.nodes.map((n) => ({ ...n, locked: undefined })) };
    expect(shaderGraphLockViolation(graph, unlocked)).toEqual(["c1"]);
    expect(shaderGraphLockViolation(graph, parsed.graph)).toEqual([]);

    const drawing = new Drawing("sg-cmd", "SG");
    drawing.setLayers(defaultLayers());
    const history = historyFor(drawing);
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    const cmdDef = registry.get("material.shaderGraph")!;
    expect(cmdDef).toBeDefined();

    await runGesture(session, cmdDef, ["OakTest", printed]);
    expect(drawing.materials().find((m) => m.name === "OakTest")?.shaderGraph?.nodes).toHaveLength(2);

    // Rejects modifying locked node c1
    await runGesture(session, cmdDef, ["OakTest", "c1 = color(hex: \"#000000\")\nout = output(roughness: 0.4)"]);
    expect(drawing.materials().find((m) => m.name === "OakTest")?.shaderGraph?.nodes[0]?.locked).toBe(true);

    history.undo();
    expect(drawing.materials().find((m) => m.name === "OakTest")).toBeUndefined();
  });

  it("evaluates voronoi, brick, gradient, and bumpNormal, exports MaterialX 1.38 ZIP, and toggles Split/Code mode", () => {
    const graph: ShaderGraphDoc = {
      version: 1,
      nodes: [
        { id: "v", kind: "voronoi", x: 20, y: 20, params: { scale: 5, jitter: 0.8 } },
        { id: "b", kind: "brick", x: 20, y: 180, params: { scale: 4, mortar: 0.08, offset: 0.5, colorA: "#994433", colorB: "#cccccc" } },
        { id: "g", kind: "gradient", x: 240, y: 20, params: { gradKind: "radial", angle: 0, colorA: "#222222", colorB: "#eeeeee" } },
        { id: "bn", kind: "bumpNormal", x: 240, y: 180, params: { strength: 2, invert: false } },
        { id: "mix", kind: "mixColor", x: 460, y: 60, params: { mode: "mix", fac: 0.5 } },
        { id: "out", kind: "output", x: 680, y: 60, params: { roughness: 0.6, metallic: 0.1, opacity: 1 } },
      ],
      edges: [
        { id: "e1", fromNode: "v", fromPort: "fac", toNode: "mix", toPort: "fac" },
        { id: "e2", fromNode: "b", fromPort: "color", toNode: "mix", toPort: "a" },
        { id: "e3", fromNode: "g", fromPort: "color", toNode: "mix", toPort: "b" },
        { id: "e4", fromNode: "b", fromPort: "bump", toNode: "bn", toPort: "height" },
        { id: "e5", fromNode: "mix", fromPort: "color", toNode: "out", toPort: "baseColor" },
        { id: "e6", fromNode: "bn", fromPort: "bump", toNode: "out", toPort: "bump" },
      ],
    };

    const printed = printShaderGraph(graph);
    const parsed = parseShaderGraph(printed);
    expect("error" in parsed).toBe(false);
    if ("error" in parsed) return;
    expect(parsed.graph.nodes.map((n) => n.kind)).toContain("voronoi");
    expect(parsed.graph.nodes.map((n) => n.kind)).toContain("brick");
    expect(parsed.graph.nodes.map((n) => n.kind)).toContain("gradient");
    expect(parsed.graph.nodes.map((n) => n.kind)).toContain("bumpNormal");

    const patch = compileShaderGraphToMaterialPatch(parsed.graph, 16);
    expect(patch.textures && patch.textures.length).toBeGreaterThanOrEqual(2);

    const mat = { ...makePresetMaterial("Brick", "mat-brk"), ...patch, shaderGraph: parsed.graph };
    const xml = exportMaterialToMtlxXml(mat, { base: "brick_diffuse.png", normal: "brick_normal.png" });
    expect(xml).toContain('<materialx version="1.38">');
    expect(xml).toContain("<standard_surface");
    expect(xml).toContain("brick_diffuse.png");

    const zip = exportMaterialPbrZip(mat, 16);
    expect(zip.filename).toBe("brick_materialx.zip");
    expect(zip.entries).toContain("brick.mtlx");
    expect(zip.entries).toContain("brick_diffuse.png");
    expect(zip.entries).toContain("brick_normal.png");
    expect(zip.bytes[0]).toBe(0x50); // 'P'
    expect(zip.bytes[1]).toBe(0x4b); // 'K'

    const drawing = new Drawing("sg-v2", "SGv2");
    drawing.setLayers(defaultLayers());
    drawing.setMaterial(mat);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    act(() => {
      root.render(<ShaderGraphEditorModal open drawing={drawing} material={mat} onClose={() => {}} />);
    });
    cleanups.push(() => {
      act(() => root.unmount());
      host.remove();
    });

    const splitBtn = document.body.querySelector<HTMLButtonElement>('[data-shader-view="split"]')!;
    act(() => splitBtn.click());
    expect(document.body.querySelector('[data-testid="shader-graph-code-pane"]')).not.toBeNull();
    expect(document.body.querySelector('[data-testid="shader-code-status"]')?.textContent).toBe("Valid");
    expect(document.body.querySelector('[data-testid="shader-graph-export-mtlx"]')).not.toBeNull();

    const codeBtn = document.body.querySelector<HTMLButtonElement>('[data-shader-view="code"]')!;
    act(() => codeBtn.click());
    expect(document.body.querySelector('[data-testid="shader-graph-code-pane"]')).not.toBeNull();
  });

  it("evaluates triplanar/edgeWear/aoDirt/heightBlend, round-trips .mtlx ZIP via pbrPackImport, and toggles Live 3D", async () => {
    const graph: ShaderGraphDoc = {
      version: 1,
      nodes: [
        { id: "tp", kind: "triplanar", x: 20, y: 20, params: { scale: 3, blendSharpness: 4, colorA: "#998877" } },
        { id: "ew", kind: "edgeWear", x: 20, y: 180, params: { wearAmount: 0.6, curvatureScale: 3 } },
        { id: "ao", kind: "aoDirt", x: 240, y: 180, params: { dirtRadius: 2, dirtContrast: 1.5, colorA: "#221e1a" } },
        { id: "hb", kind: "heightBlend", x: 460, y: 60, params: { blendContrast: 0.25, heightOffset: 0, colorA: "#aaaaaa", colorB: "#445533" } },
        { id: "out", kind: "output", x: 680, y: 60, params: { roughness: 0.7, metallic: 0.1, opacity: 1 } },
      ],
      edges: [
        { id: "e1", fromNode: "tp", fromPort: "color", toNode: "hb", toPort: "a" },
        { id: "e2", fromNode: "ao", fromPort: "color", toNode: "hb", toPort: "b" },
        { id: "e3", fromNode: "ew", fromPort: "mask", toNode: "hb", toPort: "heightA" },
        { id: "e4", fromNode: "hb", fromPort: "color", toNode: "out", toPort: "baseColor" },
        { id: "e5", fromNode: "ew", fromPort: "mask", toNode: "out", toPort: "roughness" },
      ],
    };

    const printed = printShaderGraph(graph);
    const parsed = parseShaderGraph(printed);
    expect("error" in parsed).toBe(false);
    if ("error" in parsed) return;

    const patch = compileShaderGraphToMaterialPatch(parsed.graph, 16);
    expect(patch.textures && patch.textures.length).toBeGreaterThanOrEqual(2);

    const mat = { ...makePresetMaterial("Limestone", "mat-st"), ...patch, shaderGraph: parsed.graph };
    const zip = exportMaterialPbrZip(mat, 16);
    const zipFile = new File([zip.bytes as BlobPart], zip.filename, { type: "application/zip" });
    const reimported = await importPbrFromBrowserFiles([zipFile]);
    expect(reimported.length).toBeGreaterThanOrEqual(1);
    expect(reimported[0]!.textures?.length).toBeGreaterThanOrEqual(1);

    const drawing = new Drawing("sg-live", "SGLive");
    drawing.setLayers(defaultLayers());
    const orig = makePresetMaterial("Concrete", "mat-live");
    drawing.setMaterial(orig);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    act(() => {
      root.render(<ShaderGraphEditorModal open drawing={drawing} material={orig} onClose={() => {}} />);
    });
    cleanups.push(() => {
      act(() => root.unmount());
      host.remove();
    });

    const liveBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="shader-graph-live3d"]')!;
    expect(liveBtn).not.toBeNull();
    act(() => liveBtn.click());
    expect(liveBtn.getAttribute("aria-pressed")).toBe("true");
  });
});
