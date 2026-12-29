import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "../../../i18n/t";
import type { StringKey } from "../../../i18n/catalog";
import { useLanguage } from "../../../i18n/useLanguage";
import type { Drawing } from "../../../engine/scene/drawing";
import type { Material } from "../../../engine/scene/material";
import { historyFor } from "../../../engine/commands/historyFor";
import { UpdateMaterialCommand } from "../../../engine/commands/materialCommands";
import { PROCEDURAL_TEXTURE_IDS, type ProceduralTextureId } from "../../../engine/render3d/pbrMaterials";
import {
  SHADER_GRAPH_TEMPLATE_IDS,
  SHADER_GRAPH_TEMPLATES,
  SHADER_NODE_INPUTS,
  SHADER_NODE_OUTPUTS,
  cloneShaderGraph,
  compileShaderGraphToMaterialPatch,
  defaultShaderGraphForMaterial,
  previewMaterialForGraph,
  wouldCreateCycle,
  type ShaderEdge,
  type ShaderGraphDoc,
  type ShaderGraphTemplateId,
  type ShaderMathOp,
  type ShaderMixMode,
  type ShaderNode,
  type ShaderNodeKind,
  type ShaderNodeParams,
} from "../../../engine/render3d/shaderGraph";
import { Select } from "../../common/Select";
import { MaterialPreviewBall } from "./MaterialPreviewBall";

const NODE_WIDTH = 176;
const NODE_HEADER_H = 26;
const ROW_H = 20;

const NODE_TITLE_KEYS: Readonly<Record<ShaderNodeKind, StringKey>> = {
  output: "shaderGraph.node.output",
  color: "shaderGraph.node.color",
  value: "shaderGraph.node.value",
  procedural: "shaderGraph.node.procedural",
  noise: "shaderGraph.node.noise",
  checker: "shaderGraph.node.checker",
  colorRamp: "shaderGraph.node.colorRamp",
  mixColor: "shaderGraph.node.mixColor",
  math: "shaderGraph.node.math",
};

const ADDABLE_KINDS: readonly ShaderNodeKind[] = [
  "color",
  "value",
  "procedural",
  "noise",
  "checker",
  "colorRamp",
  "mixColor",
  "math",
];

function defaultParamsFor(kind: ShaderNodeKind): ShaderNodeParams {
  switch (kind) {
    case "color":
      return { hex: "#c88a55" };
    case "value":
      return { value: 0.5 };
    case "procedural":
      return { kind: "concrete", scale: 1 };
    case "noise":
      return { scale: 4, detail: 3, contrast: 1 };
    case "checker":
      return { colorA: "#2b3038", colorB: "#eceef0", scale: 4 };
    case "colorRamp":
      return { colorA: "#30343a", colorB: "#d6d4ce", low: 0.2, high: 0.8 };
    case "mixColor":
      return { mode: "mix", fac: 0.5, colorA: "#b0b0b0", colorB: "#505050" };
    case "math":
      return { op: "mul", a: 0.5, b: 0.5 };
    case "output":
      return { baseColor: "#b8b8b8", roughness: 0.5, metallic: 0, opacity: 1, clearcoat: 0, bump: 0 };
  }
}

function socketPos(node: ShaderNode, port: string, side: "in" | "out"): { x: number; y: number } {
  const list = side === "in" ? SHADER_NODE_INPUTS[node.kind] : SHADER_NODE_OUTPUTS[node.kind];
  const idx = Math.max(0, list.findIndex((s) => s.port === port));
  const yOffset =
    side === "out"
      ? NODE_HEADER_H + 14 + idx * ROW_H
      : NODE_HEADER_H + 14 + SHADER_NODE_OUTPUTS[node.kind].length * ROW_H + idx * ROW_H;
  return {
    x: side === "out" ? node.x + NODE_WIDTH : node.x,
    y: node.y + yOffset,
  };
}

export interface ShaderGraphEditorModalProps {
  open: boolean;
  drawing: Drawing;
  material: Material | null;
  onClose: () => void;
}

export function ShaderGraphEditorModal({
  open,
  drawing,
  material,
  onClose,
}: ShaderGraphEditorModalProps) {
  useLanguage();
  const [graph, setGraph] = useState<ShaderGraphDoc>(() =>
    material ? defaultShaderGraphForMaterial(material) : cloneShaderGraph(SHADER_GRAPH_TEMPLATES.architecturalWood),
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [pendingOut, setPendingOut] = useState<{ nodeId: string; port: string } | null>(null);
  const dragRef = useRef<{ nodeId: string; startX: number; startY: number; origX: number; origY: number } | null>(null);
  const seqRef = useRef(1);

  useEffect(() => {
    if (!open || !material) return;
    const initial = defaultShaderGraphForMaterial(material);
    setGraph(initial);
    setSelectedNodeId(initial.nodes.find((n) => n.kind === "output")?.id ?? initial.nodes[0]?.id ?? null);
    setPendingOut(null);
  }, [open, material?.id]);

  const previewMat = useMemo(() => {
    if (!material) return null;
    return previewMaterialForGraph(material, graph);
  }, [material, graph]);

  if (!open || !material || !previewMat) return null;

  const selectedNode = graph.nodes.find((n) => n.id === selectedNodeId) ?? null;

  const addNode = (kind: ShaderNodeKind) => {
    const id = "n-" + String(Date.now().toString(36)) + "-" + String(seqRef.current++);
    const offset = (graph.nodes.length % 5) * 28;
    const node: ShaderNode = {
      id,
      kind,
      x: 120 + offset,
      y: 80 + offset,
      params: defaultParamsFor(kind),
    };
    setGraph((prev) => ({
      ...prev,
      nodes: [...prev.nodes, node],
    }));
    setSelectedNodeId(id);
  };

  const deleteNode = (id: string) => {
    const target = graph.nodes.find((n) => n.id === id);
    if (!target || target.kind === "output") return;
    setGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.filter((n) => n.id !== id),
      edges: prev.edges.filter((e) => e.fromNode !== id && e.toNode !== id),
    }));
    if (selectedNodeId === id) setSelectedNodeId(null);
  };

  const updateNodeParams = (id: string, patch: Partial<ShaderNodeParams>) => {
    setGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, ...patch } } : n)),
    }));
  };

  const connectInput = (toNode: string, toPort: string) => {
    if (!pendingOut) return;
    if (wouldCreateCycle(graph.edges, pendingOut.nodeId, toNode)) {
      setPendingOut(null);
      return;
    }
    const edge: ShaderEdge = {
      id: "e-" + String(Date.now().toString(36)) + "-" + String(seqRef.current++),
      fromNode: pendingOut.nodeId,
      fromPort: pendingOut.port,
      toNode,
      toPort,
    };
    setGraph((prev) => ({
      ...prev,
      edges: [
        ...prev.edges.filter((e) => !(e.toNode === toNode && e.toPort === toPort)),
        edge,
      ],
    }));
    setPendingOut(null);
  };

  const disconnectInput = (toNode: string, toPort: string) => {
    setGraph((prev) => ({
      ...prev,
      edges: prev.edges.filter((e) => !(e.toNode === toNode && e.toPort === toPort)),
    }));
  };

  const disconnectEdge = (edgeId: string) => {
    setGraph((prev) => ({
      ...prev,
      edges: prev.edges.filter((e) => e.id !== edgeId),
    }));
  };

  const handleApply = () => {
    const patch = compileShaderGraphToMaterialPatch(graph, 128);
    historyFor(drawing).execute(
      new UpdateMaterialCommand(drawing, material.id, patch, t("shaderGraph.title")),
    );
    onClose();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    setGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) =>
        n.id === d.nodeId ? { ...n, x: Math.max(8, d.origX + dx), y: Math.max(8, d.origY + dy) } : n,
      ),
    }));
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  return (
    <div
      data-testid="shader-graph-modal"
      role="dialog"
      aria-label={t("shaderGraph.title")}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        background: "rgba(0,0,0,0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        style={{
          width: "min(1080px, 96vw)",
          height: "min(680px, 90vh)",
          background: "var(--bg-panel)",
          color: "var(--text)",
          border: "1px solid var(--border)",
          borderRadius: 8,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* Header Bar */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            padding: "8px 12px",
            borderBottom: "1px solid var(--border)",
            background: "var(--bg)",
            flexWrap: "wrap",
          }}
        >
          <strong style={{ fontSize: 13 }}>{t("shaderGraph.title")}</strong>
          <span style={{ fontSize: 11.5, color: "var(--text-dim)" }}>{material.name}</span>
          <div style={{ width: 158 }}>
            <Select
              ariaLabel={t("shaderGraph.templates")}
              value=""
              buttonLabel={t("shaderGraph.templates")}
              options={SHADER_GRAPH_TEMPLATE_IDS.map((tid) => ({ value: tid, label: tid }))}
              onChange={(val) => {
                if (!val) return;
                const tpl = SHADER_GRAPH_TEMPLATES[val as ShaderGraphTemplateId];
                if (tpl) {
                  setGraph(cloneShaderGraph(tpl));
                  setSelectedNodeId(tpl.nodes.find((n) => n.kind === "output")?.id ?? null);
                  setPendingOut(null);
                }
              }}
            />
          </div>
          <div style={{ width: 140 }}>
            <Select
              ariaLabel={t("shaderGraph.addNode")}
              value=""
              buttonLabel={"+ " + t("shaderGraph.addNode")}
              options={ADDABLE_KINDS.map((k) => ({ value: k, label: t(NODE_TITLE_KEYS[k]) }))}
              onChange={(val) => {
                if (val) addNode(val as ShaderNodeKind);
              }}
            />
          </div>
          <div style={{ flex: 1 }} />
          <button
            type="button"
            data-testid="shader-graph-apply"
            style={{ ...btnStyle(true), fontWeight: 600 }}
            onClick={handleApply}
          >
            {t("shaderGraph.apply")}
          </button>
          <button
            type="button"
            data-testid="shader-graph-close"
            style={btnStyle(false)}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        {/* Body: Graph Canvas | Preview + Inspector */}
        <div style={{ flex: 1, minHeight: 0, display: "flex", overflow: "hidden" }}>
          <div
            data-testid="shader-graph-canvas"
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            style={{
              flex: 1,
              minWidth: 0,
              position: "relative",
              overflow: "auto",
              background: "var(--bg)",
              backgroundImage: "radial-gradient(var(--border) 1px, transparent 1px)",
              backgroundSize: "18px 18px",
            }}
          >
            {/* Wire SVG overlay */}
            <svg
              width={1200}
              height={760}
              style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
            >
              {graph.edges.map((edge) => {
                const fromNode = graph.nodes.find((n) => n.id === edge.fromNode);
                const toNode = graph.nodes.find((n) => n.id === edge.toNode);
                if (!fromNode || !toNode) return null;
                const a = socketPos(fromNode, edge.fromPort, "out");
                const b = socketPos(toNode, edge.toPort, "in");
                const dx = Math.max(40, Math.abs(b.x - a.x) * 0.5);
                const d =
                  "M " +
                  a.x +
                  " " +
                  a.y +
                  " C " +
                  (a.x + dx) +
                  " " +
                  a.y +
                  " " +
                  (b.x - dx) +
                  " " +
                  b.y +
                  " " +
                  b.x +
                  " " +
                  b.y;
                return (
                  <path
                    key={edge.id}
                    data-testid={"shader-edge-" + edge.id}
                    d={d}
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth={2.2}
                    style={{ pointerEvents: "stroke", cursor: "pointer" }}
                    onClick={() => disconnectEdge(edge.id)}
                  />
                );
              })}
            </svg>

            {/* Nodes */}
            {graph.nodes.map((node) => {
              const isSelected = node.id === selectedNodeId;
              const outs = SHADER_NODE_OUTPUTS[node.kind];
              const ins = SHADER_NODE_INPUTS[node.kind];
              return (
                <div
                  key={node.id}
                  data-testid={"shader-node-" + node.id}
                  onClick={() => setSelectedNodeId(node.id)}
                  style={{
                    position: "absolute",
                    left: node.x,
                    top: node.y,
                    width: NODE_WIDTH,
                    borderRadius: 6,
                    border: isSelected ? "1.5px solid var(--accent)" : "1px solid var(--border)",
                    background: "var(--bg-panel)",
                    boxShadow: "0 4px 12px rgba(0,0,0,0.22)",
                    userSelect: "none",
                    fontSize: 11,
                  }}
                >
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedNodeId(node.id);
                      dragRef.current = {
                        nodeId: node.id,
                        startX: e.clientX,
                        startY: e.clientY,
                        origX: node.x,
                        origY: node.y,
                      };
                    }}
                    style={{
                      height: NODE_HEADER_H,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "0 8px",
                      borderBottom: "1px solid var(--border)",
                      background: node.kind === "output" ? "color-mix(in srgb, var(--accent) 22%, var(--bg-panel))" : "var(--bg-elev)",
                      cursor: "grab",
                      fontWeight: 600,
                      borderRadius: "5px 5px 0 0",
                    }}
                  >
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {t(NODE_TITLE_KEYS[node.kind])}
                    </span>
                    {node.kind !== "output" && (
                      <button
                        type="button"
                        aria-label={t("shaderGraph.deleteNode")}
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteNode(node.id);
                        }}
                        style={{ background: "transparent", border: "none", color: "var(--text-dim)", cursor: "pointer", padding: 0 }}
                      >
                        ×
                      </button>
                    )}
                  </div>

                  <div style={{ padding: "4px 0" }}>
                    {outs.map((s) => {
                      const active = pendingOut?.nodeId === node.id && pendingOut.port === s.port;
                      return (
                        <div
                          key={"out-" + s.port}
                          style={{
                            height: ROW_H,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "flex-end",
                            gap: 5,
                            paddingRight: 0,
                          }}
                        >
                          <span style={{ color: "var(--text-dim)", fontSize: 10.5 }}>{s.port}</span>
                          <button
                            type="button"
                            data-testid={"shader-out-" + node.id + "-" + s.port}
                            onClick={(e) => {
                              e.stopPropagation();
                              setPendingOut(active ? null : { nodeId: node.id, port: s.port });
                            }}
                            style={{
                              width: 11,
                              height: 11,
                              borderRadius: "50%",
                              marginRight: -6,
                              border: "1px solid var(--bg)",
                              background: active ? "#f59e0b" : s.kind === "color" ? "#60a5fa" : "#a3e635",
                              cursor: "crosshair",
                              padding: 0,
                            }}
                          />
                        </div>
                      );
                    })}

                    {ins.map((s) => {
                      const linked = graph.edges.some((e) => e.toNode === node.id && e.toPort === s.port);
                      return (
                        <div
                          key={"in-" + s.port}
                          style={{
                            height: ROW_H,
                            display: "flex",
                            alignItems: "center",
                            gap: 5,
                          }}
                        >
                          <button
                            type="button"
                            data-testid={"shader-in-" + node.id + "-" + s.port}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (pendingOut) connectInput(node.id, s.port);
                            }}
                            style={{
                              width: 11,
                              height: 11,
                              borderRadius: "50%",
                              marginLeft: -6,
                              border: "1px solid var(--bg)",
                              background: linked ? "var(--accent)" : s.kind === "color" ? "#60a5fa" : "#a3e635",
                              cursor: "pointer",
                              padding: 0,
                            }}
                          />
                          <span style={{ flex: 1, fontSize: 10.5 }}>{s.port}</span>
                          {linked && (
                            <button
                              type="button"
                              aria-label={t("shaderGraph.disconnect")}
                              data-testid={"shader-unlink-" + node.id + "-" + s.port}
                              onClick={(e) => {
                                e.stopPropagation();
                                disconnectInput(node.id, s.port);
                              }}
                              style={{
                                background: "transparent",
                                border: "none",
                                color: "var(--text-dim)",
                                cursor: "pointer",
                                fontSize: 10,
                                padding: "0 5px",
                              }}
                            >
                              ×
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Rail: Live Preview + Node Inspector */}
          <div
            style={{
              width: 248,
              flexShrink: 0,
              borderLeft: "1px solid var(--border)",
              background: "var(--bg-panel)",
              padding: 12,
              display: "flex",
              flexDirection: "column",
              gap: 12,
              overflowY: "auto",
              fontSize: 11.5,
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
              <div style={headingStyle}>{t("shaderGraph.preview")}</div>
              <MaterialPreviewBall material={previewMat} size={108} />
            </div>

            <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={headingStyle}>{t("shaderGraph.inspector")}</div>
              {selectedNode && (
                <>
                  <div style={{ fontWeight: 600 }}>{t(NODE_TITLE_KEYS[selectedNode.kind])}</div>
                  {selectedNode.kind === "color" && (
                    <label style={fieldRow}>
                      <span>hex</span>
                      <input
                        type="color"
                        value={selectedNode.params.hex ?? "#b8b8b8"}
                        onChange={(e) => updateNodeParams(selectedNode.id, { hex: e.target.value })}
                      />
                    </label>
                  )}
                  {selectedNode.kind === "value" && (
                    <label style={fieldRow}>
                      <span>value</span>
                      <input
                        type="number"
                        step={0.05}
                        min={0}
                        max={2}
                        value={selectedNode.params.value ?? 0.5}
                        onChange={(e) => updateNodeParams(selectedNode.id, { value: Number(e.target.value) })}
                        style={numInputStyle}
                      />
                    </label>
                  )}
                  {selectedNode.kind === "procedural" && (
                    <>
                      <Select
                        ariaLabel={t("shaderGraph.node.procedural")}
                        value={selectedNode.params.kind ?? "concrete"}
                        options={PROCEDURAL_TEXTURE_IDS.map((k) => ({ value: k, label: k }))}
                        onChange={(val) => updateNodeParams(selectedNode.id, { kind: val as ProceduralTextureId })}
                      />
                      <label style={fieldRow}>
                        <span>scale</span>
                        <input
                          type="number"
                          step={0.25}
                          min={0.25}
                          max={8}
                          value={selectedNode.params.scale ?? 1}
                          onChange={(e) => updateNodeParams(selectedNode.id, { scale: Number(e.target.value) })}
                          style={numInputStyle}
                        />
                      </label>
                    </>
                  )}
                  {selectedNode.kind === "noise" && (
                    <>
                      <label style={fieldRow}>
                        <span>scale</span>
                        <input
                          type="number"
                          step={1}
                          min={1}
                          max={16}
                          value={selectedNode.params.scale ?? 4}
                          onChange={(e) => updateNodeParams(selectedNode.id, { scale: Number(e.target.value) })}
                          style={numInputStyle}
                        />
                      </label>
                      <label style={fieldRow}>
                        <span>detail</span>
                        <input
                          type="number"
                          step={1}
                          min={1}
                          max={6}
                          value={selectedNode.params.detail ?? 3}
                          onChange={(e) => updateNodeParams(selectedNode.id, { detail: Number(e.target.value) })}
                          style={numInputStyle}
                        />
                      </label>
                      <label style={fieldRow}>
                        <span>contrast</span>
                        <input
                          type="number"
                          step={0.1}
                          min={0.2}
                          max={4}
                          value={selectedNode.params.contrast ?? 1}
                          onChange={(e) => updateNodeParams(selectedNode.id, { contrast: Number(e.target.value) })}
                          style={numInputStyle}
                        />
                      </label>
                    </>
                  )}
                  {(selectedNode.kind === "checker" || selectedNode.kind === "colorRamp" || selectedNode.kind === "mixColor") && (
                    <>
                      <label style={fieldRow}>
                        <span>{t("shaderGraph.node.color") + " A"}</span>
                        <input
                          type="color"
                          value={selectedNode.params.colorA ?? "#30343a"}
                          onChange={(e) => updateNodeParams(selectedNode.id, { colorA: e.target.value })}
                        />
                      </label>
                      <label style={fieldRow}>
                        <span>{t("shaderGraph.node.color") + " B"}</span>
                        <input
                          type="color"
                          value={selectedNode.params.colorB ?? "#dcdcdc"}
                          onChange={(e) => updateNodeParams(selectedNode.id, { colorB: e.target.value })}
                        />
                      </label>
                    </>
                  )}
                  {selectedNode.kind === "checker" && (
                    <label style={fieldRow}>
                      <span>scale</span>
                      <input
                        type="number"
                        step={1}
                        min={1}
                        max={16}
                        value={selectedNode.params.scale ?? 4}
                        onChange={(e) => updateNodeParams(selectedNode.id, { scale: Number(e.target.value) })}
                        style={numInputStyle}
                      />
                    </label>
                  )}
                  {selectedNode.kind === "mixColor" && (
                    <>
                      <Select
                        ariaLabel={t("shaderGraph.node.mixColor")}
                        value={selectedNode.params.mode ?? "mix"}
                        options={[
                          { value: "mix", label: t("shaderGraph.op.mix") },
                          { value: "multiply", label: t("shaderGraph.op.multiply") },
                          { value: "add", label: t("shaderGraph.op.add") },
                        ]}
                        onChange={(val) => updateNodeParams(selectedNode.id, { mode: val as ShaderMixMode })}
                      />
                      <label style={fieldRow}>
                        <span>fac</span>
                        <input
                          type="number"
                          step={0.05}
                          min={0}
                          max={1}
                          value={selectedNode.params.fac ?? 0.5}
                          onChange={(e) => updateNodeParams(selectedNode.id, { fac: Number(e.target.value) })}
                          style={numInputStyle}
                        />
                      </label>
                    </>
                  )}
                  {selectedNode.kind === "math" && (
                    <>
                      <Select
                        ariaLabel={t("shaderGraph.node.math")}
                        value={selectedNode.params.op ?? "mul"}
                        options={[
                          { value: "add", label: t("shaderGraph.op.add") },
                          { value: "sub", label: t("shaderGraph.op.sub") },
                          { value: "mul", label: t("shaderGraph.op.mul") },
                          { value: "invert", label: t("shaderGraph.op.invert") },
                          { value: "power", label: t("shaderGraph.op.power") },
                          { value: "clamp", label: t("shaderGraph.op.clamp") },
                        ]}
                        onChange={(val) => updateNodeParams(selectedNode.id, { op: val as ShaderMathOp })}
                      />
                      <label style={fieldRow}>
                        <span>a</span>
                        <input
                          type="number"
                          step={0.05}
                          value={selectedNode.params.a ?? 0.5}
                          onChange={(e) => updateNodeParams(selectedNode.id, { a: Number(e.target.value) })}
                          style={numInputStyle}
                        />
                      </label>
                      <label style={fieldRow}>
                        <span>b</span>
                        <input
                          type="number"
                          step={0.05}
                          value={selectedNode.params.b ?? 0.5}
                          onChange={(e) => updateNodeParams(selectedNode.id, { b: Number(e.target.value) })}
                          style={numInputStyle}
                        />
                      </label>
                    </>
                  )}
                  {selectedNode.kind === "output" && (
                    <>
                      <label style={fieldRow}>
                        <span>{t("material.pbr.baseColor")}</span>
                        <input
                          type="color"
                          value={selectedNode.params.baseColor ?? "#b8b8b8"}
                          onChange={(e) => updateNodeParams(selectedNode.id, { baseColor: e.target.value })}
                        />
                      </label>
                      <label style={fieldRow}>
                        <span>roughness</span>
                        <input
                          type="number"
                          step={0.05}
                          min={0}
                          max={1}
                          value={selectedNode.params.roughness ?? 0.5}
                          onChange={(e) => updateNodeParams(selectedNode.id, { roughness: Number(e.target.value) })}
                          style={numInputStyle}
                        />
                      </label>
                      <label style={fieldRow}>
                        <span>metallic</span>
                        <input
                          type="number"
                          step={0.05}
                          min={0}
                          max={1}
                          value={selectedNode.params.metallic ?? 0}
                          onChange={(e) => updateNodeParams(selectedNode.id, { metallic: Number(e.target.value) })}
                          style={numInputStyle}
                        />
                      </label>
                      <label style={fieldRow}>
                        <span>opacity</span>
                        <input
                          type="number"
                          step={0.05}
                          min={0}
                          max={1}
                          value={selectedNode.params.opacity ?? 1}
                          onChange={(e) => updateNodeParams(selectedNode.id, { opacity: Number(e.target.value) })}
                          style={numInputStyle}
                        />
                      </label>
                      <label style={fieldRow}>
                        <span>clearcoat</span>
                        <input
                          type="number"
                          step={0.05}
                          min={0}
                          max={1}
                          value={selectedNode.params.clearcoat ?? 0}
                          onChange={(e) => updateNodeParams(selectedNode.id, { clearcoat: Number(e.target.value) })}
                          style={numInputStyle}
                        />
                      </label>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const headingStyle: React.CSSProperties = {
  fontSize: 10.5,
  fontWeight: 700,
  textTransform: "uppercase",
  color: "var(--text-dim)",
};

const fieldRow: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 8,
  fontSize: 11,
};

const numInputStyle: React.CSSProperties = {
  width: 82,
  padding: "2px 5px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11,
};

const btnStyle = (active: boolean): React.CSSProperties => ({
  padding: "4px 10px",
  borderRadius: 4,
  border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
  background: active ? "color-mix(in srgb, var(--accent) 18%, transparent)" : "var(--bg)",
  color: active ? "var(--accent)" : "var(--text)",
  fontSize: 11.5,
  cursor: "pointer",
});
