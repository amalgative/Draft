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
  parseShaderGraph,
  previewMaterialForGraph,
  printShaderGraph,
  wouldCreateCycle,
  type ShaderEdge,
  type ShaderGradientKind,
  type ShaderGraphDoc,
  type ShaderGraphTemplateId,
  type ShaderMathOp,
  type ShaderMixMode,
  type ShaderNode,
  type ShaderNodeKind,
  type ShaderNodeParams,
} from "../../../engine/render3d/shaderGraph";
import { exportMaterialPbrZip } from "../../../io/materialxExport";
import { addAttachment, requestAskFocus, setAskDraft } from "../../../assistant/askThread";
import { bus } from "../../../ipc/bus";
import { Select } from "../../common/Select";
import { MaterialPreviewBall } from "./MaterialPreviewBall";

const NODE_WIDTH = 176;
const NODE_HEADER_H = 26;
const ROW_H = 20;
const EXPORT_NOTICE_STYLE: React.CSSProperties = { fontSize: 10.5, color: "#4ade80" };
const GRADIENT_KINDS: readonly ShaderGradientKind[] = ["linear", "radial", "diagonal"];

const NODE_TITLE_KEYS: Readonly<Record<ShaderNodeKind, StringKey>> = {
  output: "shaderGraph.node.output",
  color: "shaderGraph.node.color",
  value: "shaderGraph.node.value",
  procedural: "shaderGraph.node.procedural",
  noise: "shaderGraph.node.noise",
  checker: "shaderGraph.node.checker",
  voronoi: "shaderGraph.node.voronoi",
  brick: "shaderGraph.node.brick",
  gradient: "shaderGraph.node.gradient",
  bumpNormal: "shaderGraph.node.bumpNormal",
  triplanar: "shaderGraph.node.triplanar",
  edgeWear: "shaderGraph.node.edgeWear",
  aoDirt: "shaderGraph.node.aoDirt",
  heightBlend: "shaderGraph.node.heightBlend",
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
  "voronoi",
  "brick",
  "gradient",
  "bumpNormal",
  "triplanar",
  "edgeWear",
  "aoDirt",
  "heightBlend",
  "colorRamp",
  "mixColor",
  "math",
];

const WIRE_COLOR = "#f59e0b";
const WIRE_SCALAR = "#38bdf8";

function nodeCardHeight(kind: ShaderNodeKind): number {
  const rows = SHADER_NODE_OUTPUTS[kind].length + SHADER_NODE_INPUTS[kind].length;
  return NODE_HEADER_H + Math.max(1, rows) * ROW_H + 12;
}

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
    case "voronoi":
      return { scale: 6, jitter: 0.85 };
    case "brick":
      return { colorA: "#944030", colorB: "#c2bfba", scale: 4, mortar: 0.06, offset: 0.5 };
    case "gradient":
      return { gradKind: "linear", angle: 0, colorA: "#2a2e38", colorB: "#e6e8ec" };
    case "bumpNormal":
      return { strength: 1.5, invert: false };
    case "triplanar":
      return { scale: 3, blendSharpness: 4, colorA: "#ada79e" };
    case "edgeWear":
      return { wearAmount: 0.55, curvatureScale: 3 };
    case "aoDirt":
      return { dirtRadius: 2, dirtContrast: 1.5, colorA: "#29241f" };
    case "heightBlend":
      return { blendContrast: 0.2, heightOffset: 0, colorA: "#9e8f7a", colorB: "#475c3d" };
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

function RangeNumberRow({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (next: number) => void;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 11 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <span>{label}</span>
        <input
          type="number"
          step={step}
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          style={numInputStyle}
        />
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Math.max(min, Math.min(max, value))}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ width: "100%", accentColor: "var(--accent)", height: 12, cursor: "pointer" }}
      />
    </div>
  );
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
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 24, y: 24 });
  const [zoom, setZoom] = useState(1);
  const [nodeMenu, setNodeMenu] = useState<{ x: number; y: number; nodeId: string } | null>(null);
  const [viewMode, setViewMode] = useState<"graph" | "split" | "code">("graph");
  const [codeDraft, setCodeDraft] = useState("");
  const [codeDirty, setCodeDirty] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [liveApply, setLiveApply] = useState(false);
  const origMaterialRef = useRef<Material | null>(null);
  const liveMutatedRef = useRef(false);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const panRef = useRef(pan);
  const zoomRef = useRef(zoom);
  panRef.current = pan;
  zoomRef.current = zoom;

  const dragRef = useRef<{ nodeId: string; startX: number; startY: number; origX: number; origY: number } | null>(null);
  const panDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const seqRef = useRef(1);

  useEffect(() => {
    if (!open || !material) return;
    const initial = defaultShaderGraphForMaterial(material);
    setGraph(initial);
    setSelectedNodeId(initial.nodes.find((n) => n.kind === "output")?.id ?? initial.nodes[0]?.id ?? null);
    setPendingOut(null);
    setPan({ x: 24, y: 24 });
    setZoom(1);
    setNodeMenu(null);
    setCodeDraft(printShaderGraph(initial));
    setCodeDirty(false);
    setCodeError(null);
    setExportNotice(null);
    origMaterialRef.current = material;
    liveMutatedRef.current = false;
  }, [open, material?.id]);

  // Live 3D viewport link: stream compiled patches non-destructively while enabled.
  useEffect(() => {
    if (!open || !liveApply || !origMaterialRef.current) return;
    const base = origMaterialRef.current;
    const timer = window.setTimeout(() => {
      const patch = compileShaderGraphToMaterialPatch(graph, 64);
      drawing.setMaterial({ ...base, ...patch });
      liveMutatedRef.current = true;
    }, 120);
    return () => window.clearTimeout(timer);
  }, [open, liveApply, graph, drawing]);

  // Keep `.shader.txt` code pane synchronized when editing nodes visually.
  useEffect(() => {
    if (!codeDirty) {
      setCodeDraft(printShaderGraph(graph));
      setCodeError(null);
    }
  }, [graph, codeDirty]);

  // Native non-passive wheel listener to avoid React passive-listener warnings.
  useEffect(() => {
    if (!open) return;
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.shiftKey) {
        setPan((prev) => ({ x: prev.x - e.deltaY, y: prev.y }));
        return;
      }
      const rect = el.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const curZoom = zoomRef.current;
      const curPan = panRef.current;
      const factor = Math.exp(-e.deltaY * 0.0015);
      const nextZoom = Math.max(0.35, Math.min(2.5, curZoom * factor));
      const gx = (sx - curPan.x) / curZoom;
      const gy = (sy - curPan.y) / curZoom;
      setZoom(nextZoom);
      setPan({ x: sx - gx * nextZoom, y: sy - gy * nextZoom });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [open]);

  const previewMat = useMemo(() => {
    if (!material) return null;
    return previewMaterialForGraph(material, graph);
  }, [material, graph]);

  const groupFrames = useMemo(() => {
    const map = new Map<string, { minX: number; minY: number; maxX: number; maxY: number; allLocked: boolean }>();
    for (const n of graph.nodes) {
      if (!n.group) continue;
      const h = nodeCardHeight(n.kind);
      const gx0 = n.x - 14;
      const gy0 = n.y - 24;
      const gx1 = n.x + NODE_WIDTH + 14;
      const gy1 = n.y + h + 12;
      const cur = map.get(n.group);
      if (!cur) {
        map.set(n.group, { minX: gx0, minY: gy0, maxX: gx1, maxY: gy1, allLocked: Boolean(n.locked) });
      } else {
        cur.minX = Math.min(cur.minX, gx0);
        cur.minY = Math.min(cur.minY, gy0);
        cur.maxX = Math.max(cur.maxX, gx1);
        cur.maxY = Math.max(cur.maxY, gy1);
        cur.allLocked = cur.allLocked && Boolean(n.locked);
      }
    }
    return [...map.entries()];
  }, [graph.nodes]);

  if (!open || !material || !previewMat) return null;

  const selectedNode = graph.nodes.find((n) => n.id === selectedNodeId) ?? null;

  const fitView = () => {
    const el = canvasRef.current;
    if (!el || graph.nodes.length === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of graph.nodes) {
      minX = Math.min(minX, n.x - 20);
      minY = Math.min(minY, n.y - 28);
      maxX = Math.max(maxX, n.x + NODE_WIDTH + 20);
      maxY = Math.max(maxY, n.y + nodeCardHeight(n.kind) + 20);
    }
    const w = Math.max(1, el.clientWidth);
    const h = Math.max(1, el.clientHeight);
    const z = Math.max(0.4, Math.min(1.5, Math.min((w - 32) / Math.max(1, maxX - minX), (h - 32) / Math.max(1, maxY - minY))));
    setZoom(z);
    setPan({
      x: (w - (maxX - minX) * z) / 2 - minX * z,
      y: (h - (maxY - minY) * z) / 2 - minY * z,
    });
  };

  const addNode = (kind: ShaderNodeKind) => {
    const id = "n-" + String(Date.now().toString(36)) + "-" + String(seqRef.current++);
    const newH = nodeCardHeight(kind);
    let x = 20;
    let y = 40;
    const overlaps = (tx: number, ty: number) =>
      graph.nodes.some((n) => {
        const nh = nodeCardHeight(n.kind);
        return tx < n.x + NODE_WIDTH + 16 && tx + NODE_WIDTH + 16 > n.x && ty < n.y + nh + 16 && ty + newH + 16 > n.y;
      });
    // Place in the first clear slot near existing nodes so new cards never overlap Principled BSDF.
    let found = false;
    for (let row = 0; row < 12 && !found; row++) {
      for (let col = 0; col < 5 && !found; col++) {
        const tx = 20 + col * (NODE_WIDTH + 36);
        const ty = 40 + row * 120;
        if (!overlaps(tx, ty)) {
          x = tx;
          y = ty;
          found = true;
        }
      }
    }
    if (!found && graph.nodes.length > 0) {
      y = Math.max(...graph.nodes.map((n) => n.y + nodeCardHeight(n.kind))) + 28;
    }
    const node: ShaderNode = {
      id,
      kind,
      x,
      y,
      params: defaultParamsFor(kind),
    };
    setGraph((prev) => ({ ...prev, nodes: [...prev.nodes, node] }));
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

  const toggleLockNode = (id: string) => {
    setGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) =>
        n.id === id ? { ...n, locked: n.locked ? undefined : true } : n,
      ),
    }));
  };

  const setGroupForNode = (id: string, group: string | undefined) => {
    setGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === id ? { ...n, group } : n)),
    }));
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

  const handleCancel = () => {
    if (liveMutatedRef.current && origMaterialRef.current) {
      drawing.setMaterial(origMaterialRef.current);
      liveMutatedRef.current = false;
    }
    onClose();
  };

  const handleApply = () => {
    if (liveMutatedRef.current && origMaterialRef.current) {
      drawing.setMaterial(origMaterialRef.current);
      liveMutatedRef.current = false;
    }
    const patch = compileShaderGraphToMaterialPatch(graph, 128);
    historyFor(drawing).execute(
      new UpdateMaterialCommand(drawing, material.id, patch, t("shaderGraph.title")),
    );
    onClose();
  };

  const handleAskAi = () => {
    setAskDraft(
      drawing,
      t("shaderGraph.askPrompt", {
        name: material.name,
        code: printShaderGraph(graph),
      }),
    );
    requestAskFocus(drawing);
    bus.emit("panel:show", "assistant");
    onClose();
  };

  const handlePhotoFile = async (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? "");
      const idx = dataUrl.indexOf(",");
      if (idx < 0) return;
      const mimeType =
        file.type === "image/png" || file.type === "image/webp" ? file.type : "image/jpeg";
      addAttachment(drawing, {
        id: `sh-${Date.now().toString(36)}`,
        name: file.name || "material.jpg",
        mimeType,
        base64: dataUrl.slice(idx + 1),
      });
      setAskDraft(drawing, t("shaderGraph.fromPhotoPrompt", { name: material.name }));
      requestAskFocus(drawing);
      bus.emit("panel:show", "assistant");
      onClose();
    };
    reader.readAsDataURL(file);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pd = panDragRef.current;
    if (pd) {
      setPan({ x: pd.origX + (e.clientX - pd.startX), y: pd.origY + (e.clientY - pd.startY) });
      return;
    }
    const d = dragRef.current;
    if (!d) return;
    const dx = (e.clientX - d.startX) / zoomRef.current;
    const dy = (e.clientY - d.startY) / zoomRef.current;
    setGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) =>
        n.id === d.nodeId ? { ...n, x: Math.max(8, d.origX + dx), y: Math.max(8, d.origY + dy) } : n,
      ),
    }));
  };

  const handlePointerUp = () => {
    dragRef.current = null;
    panDragRef.current = null;
  };

  const menuNode = nodeMenu ? graph.nodes.find((n) => n.id === nodeMenu.nodeId) ?? null : null;

  return (
    <div
      data-testid="shader-graph-modal"
      role="dialog"
      aria-label={t("shaderGraph.title")}
      onClick={() => setNodeMenu(null)}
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
          <div style={{ display: "inline-flex", gap: 2 }}>
            {(
              [
                { id: "graph", key: "shaderGraph.view.graph" },
                { id: "split", key: "shaderGraph.view.split" },
                { id: "code", key: "shaderGraph.view.code" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                data-shader-view={m.id}
                aria-pressed={viewMode === m.id}
                style={{ ...btnStyle(viewMode === m.id), padding: "3px 8px", fontSize: 11 }}
                onClick={() => setViewMode(m.id)}
              >
                {t(m.key)}
              </button>
            ))}
          </div>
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
          <button
            type="button"
            data-testid="shader-graph-ask-ai"
            style={btnStyle(true)}
            onClick={handleAskAi}
          >
            {t("shaderGraph.btn.askAi")}
          </button>
          <button
            type="button"
            data-testid="shader-graph-from-photo"
            style={btnStyle(false)}
            onClick={() => photoInputRef.current?.click()}
          >
            {t("shaderGraph.btn.fromPhoto")}
          </button>
          <input
            ref={photoInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handlePhotoFile(file).catch(() => {});
              e.target.value = "";
            }}
          />
          <div style={{ flex: 1 }} />
          {exportNotice && (
            <span style={EXPORT_NOTICE_STYLE}>{exportNotice}</span>
          )}
          <button
            type="button"
            data-testid="shader-graph-live3d"
            aria-pressed={liveApply}
            style={{
              ...btnStyle(liveApply),
              border: liveApply ? "1px solid #22c55e" : "1px solid var(--border)",
              background: liveApply ? "rgba(34,197,94,0.18)" : "var(--bg)",
              color: liveApply ? "#4ade80" : "var(--text)",
            }}
            onClick={() => {
              const next = !liveApply;
              setLiveApply(next);
              if (!next && liveMutatedRef.current && origMaterialRef.current) {
                drawing.setMaterial(origMaterialRef.current);
                liveMutatedRef.current = false;
              }
            }}
          >
            {t("shaderGraph.btn.live3d")}
          </button>
          <button
            type="button"
            data-testid="shader-graph-export-mtlx"
            style={btnStyle(false)}
            onClick={() => {
              const bundle = exportMaterialPbrZip({ ...material, shaderGraph: graph }, 64);
              const blob = new Blob([bundle.bytes as BlobPart], { type: "application/zip" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = bundle.filename;
              a.click();
              window.setTimeout(() => URL.revokeObjectURL(url), 1000);
              setExportNotice(t("shaderGraph.export.done", { file: bundle.filename }));
            }}
          >
            {t("shaderGraph.btn.exportMtlx")}
          </button>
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
            onClick={handleCancel}
          >
            ×
          </button>
        </div>

        {/* Body: Graph Canvas | Code Editor | Preview + Inspector */}
        <div style={{ flex: 1, minHeight: 0, display: "flex", overflow: "hidden" }}>
          <div
            ref={canvasRef}
            data-testid="shader-graph-canvas"
            onPointerDown={(e) => {
              if (e.target === canvasRef.current && e.button === 0) {
                setNodeMenu(null);
                panDragRef.current = {
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: pan.x,
                  origY: pan.y,
                };
              }
            }}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            style={{
              flex: viewMode === "split" ? "1 1 56%" : 1,
              minWidth: 0,
              display: viewMode === "code" ? "none" : "block",
              position: "relative",
              overflow: "hidden",
              background: "var(--bg)",
              backgroundImage: "radial-gradient(var(--border) 1px, transparent 1px)",
              backgroundSize: [Math.max(10, Math.round(18 * zoom)), Math.max(10, Math.round(18 * zoom))]
                .map((v) => String(v) + "px")
                .join(" "),
              backgroundPosition: `${pan.x}px ${pan.y}px`,
              cursor: panDragRef.current ? "grabbing" : "default",
            }}
          >
            <div
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                transformOrigin: "0 0",
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              }}
            >
              {/* Group frames */}
              {groupFrames.map(([gName, gb]) => (
                <div
                  key={gName}
                  style={{
                    position: "absolute",
                    left: gb.minX,
                    top: gb.minY,
                    width: gb.maxX - gb.minX,
                    height: gb.maxY - gb.minY,
                    borderRadius: 8,
                    border: gb.allLocked ? "1.5px solid var(--accent)" : "1px dashed var(--border)",
                    background: gb.allLocked ? "rgba(167,139,250,0.09)" : "rgba(148,163,184,0.06)",
                    pointerEvents: "none",
                  }}
                >
                  <div
                    style={{
                      padding: "3px 8px",
                      fontSize: 10,
                      fontWeight: 700,
                      color: gb.allLocked ? "var(--accent)" : "var(--text-dim)",
                    }}
                  >
                    {gb.allLocked ? `${gName} · LOCK` : gName}
                  </div>
                </div>
              ))}

              {/* Wire SVG overlay */}
              <svg
                width={2000}
                height={1400}
                style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none", overflow: "visible" }}
              >
                {graph.edges.map((edge) => {
                  const fromNode = graph.nodes.find((n) => n.id === edge.fromNode);
                  const toNode = graph.nodes.find((n) => n.id === edge.toNode);
                  if (!fromNode || !toNode) return null;
                  const outDef = SHADER_NODE_OUTPUTS[fromNode.kind].find((s) => s.port === edge.fromPort);
                  const stroke = outDef?.kind === "scalar" ? WIRE_SCALAR : WIRE_COLOR;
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
                      stroke={stroke}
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
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedNodeId(node.id);
                      setNodeMenu(null);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setSelectedNodeId(node.id);
                      setNodeMenu({ x: e.clientX, y: e.clientY, nodeId: node.id });
                    }}
                    style={{
                      position: "absolute",
                      left: node.x,
                      top: node.y,
                      width: NODE_WIDTH,
                      borderRadius: 6,
                      border: isSelected
                        ? "1.5px solid var(--accent)"
                        : node.locked
                          ? "1.5px solid color-mix(in srgb, var(--accent) 75%, transparent)"
                          : "1px solid var(--border)",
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
                        gap: 4,
                        padding: "0 8px",
                        borderBottom: "1px solid var(--border)",
                        background:
                          node.kind === "output"
                            ? "color-mix(in srgb, var(--accent) 22%, var(--bg-panel))"
                            : "var(--bg-elev)",
                        cursor: "grab",
                        fontWeight: 600,
                        borderRadius: "5px 5px 0 0",
                      }}
                    >
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
                        {t(NODE_TITLE_KEYS[node.kind])}
                      </span>
                      {node.locked && (
                        <span
                          style={{
                            fontSize: 8.5,
                            fontWeight: 700,
                            padding: "1px 4px",
                            borderRadius: 3,
                            border: "1px solid var(--accent)",
                            color: "var(--accent)",
                            background: "rgba(167,139,250,0.14)",
                            flexShrink: 0,
                          }}
                        >
                          LOCK
                        </span>
                      )}
                      {node.kind !== "output" && (
                        <button
                          type="button"
                          aria-label={t("shaderGraph.deleteNode")}
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteNode(node.id);
                          }}
                          style={{
                            background: "transparent",
                            border: "none",
                            color: "var(--text-dim)",
                            cursor: "pointer",
                            padding: 0,
                          }}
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
                                background: active ? "#ffffff" : s.kind === "color" ? WIRE_COLOR : WIRE_SCALAR,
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
                                background: linked
                                  ? s.kind === "color"
                                    ? WIRE_COLOR
                                    : WIRE_SCALAR
                                  : "var(--bg-elev)",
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

            {/* Floating Zoom / Fit bar */}
            <div
              style={{
                position: "absolute",
                left: 10,
                bottom: 10,
                display: "flex",
                gap: 4,
                padding: 3,
                borderRadius: 5,
                border: "1px solid var(--border)",
                background: "var(--bg-elev, #1d2026)",
                boxShadow: "0 4px 12px rgba(0,0,0,0.28)",
              }}
            >
              <button
                type="button"
                style={{ ...btnStyle(false), padding: "2px 7px", fontSize: 10.5 }}
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 24, y: 24 });
                }}
              >
                {String(Math.round(zoom * 100)) + "%"}
              </button>
              <button
                type="button"
                style={{ ...btnStyle(false), padding: "2px 7px", fontSize: 10.5 }}
                onClick={fitView}
              >
                {t("shaderGraph.fit")}
              </button>
            </div>
          </div>

          {/* Live .shader.txt Code Editor */}
          {viewMode !== "graph" && (
            <div
              data-testid="shader-graph-code-pane"
              style={{
                flex: viewMode === "split" ? "0 0 38%" : "1 1 auto",
                minWidth: 260,
                display: "flex",
                flexDirection: "column",
                borderLeft: viewMode === "split" ? "1px solid var(--border)" : "none",
                background: "var(--bg)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "6px 10px",
                  borderBottom: "1px solid var(--border)",
                  background: "var(--bg-panel)",
                  fontSize: 11,
                }}
              >
                <span style={{ fontWeight: 600, fontFamily: "ui-monospace, monospace" }}>
                  .shader.txt
                </span>
                <span
                  data-testid="shader-code-status"
                  style={{
                    fontSize: 10,
                    padding: "1px 6px",
                    borderRadius: 3,
                    background: codeError ? "rgba(239,68,68,0.18)" : "rgba(34,197,94,0.16)",
                    color: codeError ? "#f87171" : "#4ade80",
                  }}
                >
                  {codeError ? codeError : t("shaderGraph.code.valid")}
                </span>
                <div style={{ flex: 1 }} />
                <button
                  type="button"
                  data-testid="shader-code-apply"
                  style={{ ...btnStyle(true), padding: "2px 8px", fontSize: 10.5 }}
                  onClick={() => {
                    const parsed = parseShaderGraph(codeDraft);
                    if ("error" in parsed) {
                      setCodeError(
                        parsed.line ? [parsed.error, "L" + parsed.line].join(" ") : parsed.error,
                      );
                      return;
                    }
                    setGraph(parsed.graph);
                    setCodeDirty(false);
                    setCodeError(null);
                  }}
                >
                  {t("shaderGraph.code.apply")}
                </button>
              </div>
              <textarea
                aria-label={t("shaderGraph.code.aria")}
                spellCheck={false}
                value={codeDraft}
                onChange={(e) => {
                  const text = e.target.value;
                  setCodeDraft(text);
                  setCodeDirty(true);
                  const parsed = parseShaderGraph(text);
                  if ("error" in parsed) {
                    setCodeError(
                      parsed.line ? [parsed.error, "L" + parsed.line].join(" ") : parsed.error,
                    );
                  } else {
                    setCodeError(null);
                  }
                }}
                style={{
                  flex: 1,
                  width: "100%",
                  resize: "none",
                  border: "none",
                  outline: "none",
                  padding: 10,
                  background: "var(--bg)",
                  color: "var(--text)",
                  font: '11.5px/1.5 "IBM Plex Mono", ui-monospace, monospace',
                }}
              />
            </div>
          )}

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
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                    <span style={{ fontWeight: 600 }}>{t(NODE_TITLE_KEYS[selectedNode.kind])}</span>
                    <button
                      type="button"
                      style={{ ...btnStyle(Boolean(selectedNode.locked)), padding: "1px 6px", fontSize: 10 }}
                      onClick={() => toggleLockNode(selectedNode.id)}
                    >
                      {selectedNode.locked ? t("shaderGraph.menu.unlockAi") : t("shaderGraph.menu.lockAi")}
                    </button>
                  </div>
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
                    <RangeNumberRow
                      label="value"
                      value={selectedNode.params.value ?? 0.5}
                      min={0}
                      max={2}
                      step={0.05}
                      onChange={(v) => updateNodeParams(selectedNode.id, { value: v })}
                    />
                  )}
                  {selectedNode.kind === "procedural" && (
                    <>
                      <Select
                        ariaLabel={t("shaderGraph.node.procedural")}
                        value={selectedNode.params.kind ?? "concrete"}
                        options={PROCEDURAL_TEXTURE_IDS.map((k) => ({ value: k, label: k }))}
                        onChange={(val) => updateNodeParams(selectedNode.id, { kind: val as ProceduralTextureId })}
                      />
                      <RangeNumberRow
                        label="scale"
                        value={selectedNode.params.scale ?? 1}
                        min={0.25}
                        max={8}
                        step={0.25}
                        onChange={(v) => updateNodeParams(selectedNode.id, { scale: v })}
                      />
                    </>
                  )}
                  {selectedNode.kind === "noise" && (
                    <>
                      <RangeNumberRow
                        label="scale"
                        value={selectedNode.params.scale ?? 4}
                        min={1}
                        max={16}
                        step={1}
                        onChange={(v) => updateNodeParams(selectedNode.id, { scale: v })}
                      />
                      <RangeNumberRow
                        label="detail"
                        value={selectedNode.params.detail ?? 3}
                        min={1}
                        max={6}
                        step={1}
                        onChange={(v) => updateNodeParams(selectedNode.id, { detail: v })}
                      />
                      <RangeNumberRow
                        label="contrast"
                        value={selectedNode.params.contrast ?? 1}
                        min={0.2}
                        max={4}
                        step={0.1}
                        onChange={(v) => updateNodeParams(selectedNode.id, { contrast: v })}
                      />
                    </>
                  )}
                  {(selectedNode.kind === "checker" || selectedNode.kind === "colorRamp" || selectedNode.kind === "mixColor" || selectedNode.kind === "brick" || selectedNode.kind === "gradient" || selectedNode.kind === "heightBlend") && (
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
                  {selectedNode.kind === "colorRamp" && (
                    <>
                      <RangeNumberRow
                        label="low"
                        value={selectedNode.params.low ?? 0.2}
                        min={0}
                        max={1}
                        step={0.05}
                        onChange={(v) => updateNodeParams(selectedNode.id, { low: v })}
                      />
                      <RangeNumberRow
                        label="high"
                        value={selectedNode.params.high ?? 0.8}
                        min={0}
                        max={1}
                        step={0.05}
                        onChange={(v) => updateNodeParams(selectedNode.id, { high: v })}
                      />
                    </>
                  )}
                  {selectedNode.kind === "checker" && (
                    <RangeNumberRow
                      label="scale"
                      value={selectedNode.params.scale ?? 4}
                      min={1}
                      max={16}
                      step={1}
                      onChange={(v) => updateNodeParams(selectedNode.id, { scale: v })}
                    />
                  )}
                  {selectedNode.kind === "voronoi" && (
                    <>
                      <RangeNumberRow
                        label="scale"
                        value={selectedNode.params.scale ?? 6}
                        min={1}
                        max={20}
                        step={1}
                        onChange={(v) => updateNodeParams(selectedNode.id, { scale: v })}
                      />
                      <RangeNumberRow
                        label="jitter"
                        value={selectedNode.params.jitter ?? 0.85}
                        min={0}
                        max={1}
                        step={0.05}
                        onChange={(v) => updateNodeParams(selectedNode.id, { jitter: v })}
                      />
                    </>
                  )}
                  {selectedNode.kind === "brick" && (
                    <>
                      <RangeNumberRow
                        label="scale"
                        value={selectedNode.params.scale ?? 4}
                        min={1}
                        max={12}
                        step={1}
                        onChange={(v) => updateNodeParams(selectedNode.id, { scale: v })}
                      />
                      <RangeNumberRow
                        label="mortar"
                        value={selectedNode.params.mortar ?? 0.06}
                        min={0.01}
                        max={0.3}
                        step={0.01}
                        onChange={(v) => updateNodeParams(selectedNode.id, { mortar: v })}
                      />
                      <RangeNumberRow
                        label="offset"
                        value={selectedNode.params.offset ?? 0.5}
                        min={0}
                        max={1}
                        step={0.05}
                        onChange={(v) => updateNodeParams(selectedNode.id, { offset: v })}
                      />
                    </>
                  )}
                  {selectedNode.kind === "gradient" && (
                    <>
                      <Select
                        ariaLabel={t("shaderGraph.node.gradient")}
                        value={selectedNode.params.gradKind ?? "linear"}
                        options={GRADIENT_KINDS.map((g) => ({ value: g, label: g }))}
                        onChange={(val) =>
                          updateNodeParams(selectedNode.id, { gradKind: val as ShaderGradientKind })
                        }
                      />
                      <RangeNumberRow
                        label="angle"
                        value={selectedNode.params.angle ?? 0}
                        min={0}
                        max={360}
                        step={5}
                        onChange={(v) => updateNodeParams(selectedNode.id, { angle: v })}
                      />
                    </>
                  )}
                  {selectedNode.kind === "bumpNormal" && (
                    <>
                      <RangeNumberRow
                        label="strength"
                        value={selectedNode.params.strength ?? 1.5}
                        min={0.1}
                        max={5}
                        step={0.1}
                        onChange={(v) => updateNodeParams(selectedNode.id, { strength: v })}
                      />
                      <label style={fieldRow}>
                        <span>invert</span>
                        <input
                          type="checkbox"
                          checked={Boolean(selectedNode.params.invert)}
                          onChange={(e) =>
                            updateNodeParams(selectedNode.id, { invert: e.target.checked })
                          }
                        />
                      </label>
                    </>
                  )}
                  {selectedNode.kind === "triplanar" && (
                    <>
                      <RangeNumberRow
                        label="scale"
                        value={selectedNode.params.scale ?? 3}
                        min={1}
                        max={12}
                        step={0.5}
                        onChange={(v) => updateNodeParams(selectedNode.id, { scale: v })}
                      />
                      <RangeNumberRow
                        label="sharpness"
                        value={selectedNode.params.blendSharpness ?? 4}
                        min={0.5}
                        max={16}
                        step={0.5}
                        onChange={(v) => updateNodeParams(selectedNode.id, { blendSharpness: v })}
                      />
                    </>
                  )}
                  {selectedNode.kind === "edgeWear" && (
                    <>
                      <RangeNumberRow
                        label="wear"
                        value={selectedNode.params.wearAmount ?? 0.55}
                        min={0}
                        max={1}
                        step={0.05}
                        onChange={(v) => updateNodeParams(selectedNode.id, { wearAmount: v })}
                      />
                      <RangeNumberRow
                        label="curvature"
                        value={selectedNode.params.curvatureScale ?? 3}
                        min={0.5}
                        max={10}
                        step={0.5}
                        onChange={(v) => updateNodeParams(selectedNode.id, { curvatureScale: v })}
                      />
                    </>
                  )}
                  {selectedNode.kind === "aoDirt" && (
                    <>
                      <RangeNumberRow
                        label="radius"
                        value={selectedNode.params.dirtRadius ?? 2}
                        min={1}
                        max={4}
                        step={1}
                        onChange={(v) => updateNodeParams(selectedNode.id, { dirtRadius: v })}
                      />
                      <RangeNumberRow
                        label="contrast"
                        value={selectedNode.params.dirtContrast ?? 1.5}
                        min={0.2}
                        max={4}
                        step={0.1}
                        onChange={(v) => updateNodeParams(selectedNode.id, { dirtContrast: v })}
                      />
                    </>
                  )}
                  {selectedNode.kind === "heightBlend" && (
                    <>
                      <RangeNumberRow
                        label="contrast"
                        value={selectedNode.params.blendContrast ?? 0.2}
                        min={0.02}
                        max={1}
                        step={0.02}
                        onChange={(v) => updateNodeParams(selectedNode.id, { blendContrast: v })}
                      />
                      <RangeNumberRow
                        label="offset"
                        value={selectedNode.params.heightOffset ?? 0}
                        min={-1}
                        max={1}
                        step={0.05}
                        onChange={(v) => updateNodeParams(selectedNode.id, { heightOffset: v })}
                      />
                    </>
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
                      <RangeNumberRow
                        label="fac"
                        value={selectedNode.params.fac ?? 0.5}
                        min={0}
                        max={1}
                        step={0.05}
                        onChange={(v) => updateNodeParams(selectedNode.id, { fac: v })}
                      />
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
                      <RangeNumberRow
                        label="roughness"
                        value={selectedNode.params.roughness ?? 0.5}
                        min={0}
                        max={1}
                        step={0.05}
                        onChange={(v) => updateNodeParams(selectedNode.id, { roughness: v })}
                      />
                      <RangeNumberRow
                        label="metallic"
                        value={selectedNode.params.metallic ?? 0}
                        min={0}
                        max={1}
                        step={0.05}
                        onChange={(v) => updateNodeParams(selectedNode.id, { metallic: v })}
                      />
                      <RangeNumberRow
                        label="opacity"
                        value={selectedNode.params.opacity ?? 1}
                        min={0}
                        max={1}
                        step={0.05}
                        onChange={(v) => updateNodeParams(selectedNode.id, { opacity: v })}
                      />
                      <RangeNumberRow
                        label="clearcoat"
                        value={selectedNode.params.clearcoat ?? 0}
                        min={0}
                        max={1}
                        step={0.05}
                        onChange={(v) => updateNodeParams(selectedNode.id, { clearcoat: v })}
                      />
                      <RangeNumberRow
                        label="bump"
                        value={selectedNode.params.bump ?? 0}
                        min={0}
                        max={1}
                        step={0.05}
                        onChange={(v) => updateNodeParams(selectedNode.id, { bump: v })}
                      />
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Node context menu */}
      {nodeMenu && menuNode && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: "fixed",
            left: nodeMenu.x,
            top: nodeMenu.y,
            zIndex: 1100,
            minWidth: 148,
            padding: 4,
            borderRadius: 6,
            border: "1px solid var(--border)",
            background: "var(--bg-elev, #1d2026)",
            boxShadow: "0 6px 20px rgba(0,0,0,0.4)",
            display: "flex",
            flexDirection: "column",
            gap: 2,
          }}
        >
          <button
            type="button"
            style={menuItemStyle}
            onClick={() => {
              toggleLockNode(menuNode.id);
              setNodeMenu(null);
            }}
          >
            {menuNode.locked ? t("shaderGraph.menu.unlockAi") : t("shaderGraph.menu.lockAi")}
          </button>
          <button
            type="button"
            style={menuItemStyle}
            onClick={() => {
              const name = window.prompt(t("shaderGraph.group.prompt"), menuNode.group ?? "");
              if (name !== null) setGroupForNode(menuNode.id, name.trim() || undefined);
              setNodeMenu(null);
            }}
          >
            {t("shaderGraph.menu.group")}
          </button>
          {menuNode.group && (
            <button
              type="button"
              style={menuItemStyle}
              onClick={() => {
                setGroupForNode(menuNode.id, undefined);
                setNodeMenu(null);
              }}
            >
              {t("shaderGraph.menu.ungroup")}
            </button>
          )}
          {menuNode.kind !== "output" && (
            <button
              type="button"
              style={{ ...menuItemStyle, color: "var(--danger, #ef4444)" }}
              onClick={() => {
                deleteNode(menuNode.id);
                setNodeMenu(null);
              }}
            >
              {t("shaderGraph.deleteNode")}
            </button>
          )}
        </div>
      )}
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
  width: 72,
  padding: "2px 5px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11,
};

const menuItemStyle: React.CSSProperties = {
  textAlign: "left",
  padding: "4px 8px",
  borderRadius: 4,
  border: "none",
  background: "transparent",
  color: "var(--text)",
  fontSize: 11.5,
  cursor: "pointer",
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
