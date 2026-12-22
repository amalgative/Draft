import { useEffect, useMemo, useRef, useState } from "react";
import { nodeTypeOf, NODE_TYPES } from "../engine/graph/nodeTypes";
import { evaluateGraph } from "../engine/graph/evaluate";
import type { NodeGraph, Wire } from "../engine/graph/nodeGraph";
import { t } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";
import type { Drawing } from "../engine/scene/drawing";
import type { CommandSession } from "../commands/session";
import { runGesture } from "../commands/gesture";
import { GraphToolbar } from "./GraphToolbar";
import { GraphRail } from "./GraphRail";
import { GraphCodeTab } from "./GraphCodeTab";
import { Select } from "./common/Select";
import { groupKey, nodeGroup } from "./nodePalette";
import {
  nodeAddCommand,
  nodeConnectCommand,
  nodeDeleteCommand,
  nodeDisconnectCommand,
  nodeMoveCommand,
  nodeSetCommand,
} from "../commands/graph/nodeCommands";
import {
  BOX_W,
  HEADER_H,
  PAD_X,
  PAD_Y,
  PARAM_DY,
  derivedLayoutGraph,
  fitViewport,
  graphBounds,
  groupHeaderColor,
  hitTest,
  hitWire,
  layoutGraph,
  paneToGraph,
  socketKindColor,
  socketsOf,
  wireControlPoints,
  type Hit,
  type Layout,
} from "./graphLayout";

interface Dragging {
  readonly from: { node: string; socket: string; kind: string };
  readonly at: { x: number; y: number };
  readonly detach?: { node: string; socket: string };
}

interface Moving {
  readonly node: string;
  readonly grab: { x: number; y: number };
  readonly origin: { x: number; y: number };
  readonly at: { x: number; y: number };
  readonly screenStart: { x: number; y: number };
  readonly moved: boolean;
}

interface Marquee {
  readonly start: { x: number; y: number };
  readonly end: { x: number; y: number };
}

type ContextMenuState =
  | { readonly kind: "canvas"; readonly screen: { x: number; y: number }; readonly graphAt: { x: number; y: number } }
  | { readonly kind: "node"; readonly screen: { x: number; y: number }; readonly nodeId: string }
  | { readonly kind: "wire"; readonly screen: { x: number; y: number }; readonly wire: Wire };

const cssVar = (name: string, fallback: string): string => {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
};

const sameWire = (a: Wire | null, b: Wire | null): boolean =>
  !!a && !!b && a.from.node === b.from.node && a.from.socket === b.from.socket && a.to.node === b.to.node && a.to.socket === b.to.socket;

const MATH_OP_VALUES = ["add", "subtract", "multiply", "divide"] as const;
const BOOL_OP_VALUES = ["union", "subtract", "intersect"] as const;

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h);
  ctx.arcTo(x, y + h, x, y + h - rad, rad);
  ctx.lineTo(x, y + rad);
  ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

function topRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + rad);
  ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

interface Paint {
  readonly graph: NodeGraph;
  readonly selectedIds: readonly string[];
  readonly selectedWire: Wire | null;
  readonly hoverWire: Wire | null;
  readonly drag: Dragging | null;
  readonly over: Hit;
  readonly pan: { readonly x: number; readonly y: number };
  readonly zoom?: number;
  readonly moving: Moving | null;
  readonly marquee?: Marquee | null;
  readonly errorNodeId?: string | null;
}

export function paintGraph(cv: HTMLCanvasElement, p: Paint): void {
  const ctx = cv.getContext("2d");
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth;
  const h = cv.clientHeight;
  const zoom = p.zoom && p.zoom > 0 ? p.zoom : 1;
  cv.width = Math.max(1, Math.round(w * dpr));
  cv.height = Math.max(1, Math.round(h * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const ink = cssVar("--text", "#e4e9ee");
  const dim = cssVar("--text-dim", "#9aa0a6");
  const line = cssVar("--border", "#2a2d33");
  const accent = cssVar("--accent", "#a78bfa");
  const bad = cssVar("--danger", "#c0563a");
  const panel = cssVar("--bg-panel", "#16181d");

  ctx.save();
  ctx.translate(p.pan.x, p.pan.y);
  ctx.scale(zoom, zoom);

  // Subtle background dot grid in graph space
  const step = 24;
  const minGX = Math.floor(-p.pan.x / zoom / step) * step;
  const maxGX = Math.ceil((w - p.pan.x) / zoom / step) * step;
  const minGY = Math.floor(-p.pan.y / zoom / step) * step;
  const maxGY = Math.ceil((h - p.pan.y) / zoom / step) * step;
  if (w > 0 && h > 0 && zoom >= 0.3) {
    ctx.fillStyle = line;
    ctx.globalAlpha = 0.55;
    for (let gx = minGX; gx <= maxGX; gx += step) {
      for (let gy = minGY; gy <= maxGY; gy += step) {
        ctx.fillRect(gx - 0.75, gy - 0.75, 1.5, 1.5);
      }
    }
    ctx.globalAlpha = 1;
  }

  const { graph } = p;
  if (!graph.nodes.length) {
    ctx.restore();
    ctx.fillStyle = dim;
    ctx.font = "13px system-ui, sans-serif";
    ctx.fillText(t("graphPane.empty"), PAD_X, PAD_Y + 16);
    return;
  }

  const at = new Map(layoutGraph(graph));
  if (p.moving) {
    const place = at.get(p.moving.node);
    if (place) {
      at.set(p.moving.node, {
        ...place,
        x: p.moving.at.x - p.moving.grab.x,
        y: p.moving.at.y - p.moving.grab.y,
      });
    }
  }

  // WIRES first, type-colored + hover/selected highlight
  for (const wire of graph.wires) {
    const a = at.get(wire.from.node);
    const b = at.get(wire.to.node);
    const na = graph.nodes.find((n) => n.id === wire.from.node);
    const nb = graph.nodes.find((n) => n.id === wire.to.node);
    if (!a || !b || !na || !nb) continue;
    const s1 = socketsOf(na, a).find((s) => s.side === "out" && s.name === wire.from.socket);
    const s2 = socketsOf(nb, b).find((s) => s.side === "in" && s.name === wire.to.socket);
    if (!s1 || !s2) continue;
    const active = sameWire(wire, p.selectedWire) || sameWire(wire, p.hoverWire);
    ctx.strokeStyle = active ? accent : socketKindColor(s1.kind);
    ctx.lineWidth = active ? 2.6 : 1.75;
    strokeWire(ctx, at, s1, s2);
  }

  if (p.drag) {
    const a = at.get(p.drag.from.node);
    const na = graph.nodes.find((n) => n.id === p.drag!.from.node);
    const s1 = a && na && socketsOf(na, a).find((s) => s.side === "out" && s.name === p.drag!.from.socket);
    if (s1) {
      ctx.save();
      ctx.strokeStyle = socketKindColor(p.drag.from.kind);
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      const bend = Math.max(24, Math.abs(p.drag.at.x - s1.x) / 2);
      ctx.beginPath();
      ctx.moveTo(s1.x, s1.y);
      ctx.bezierCurveTo(s1.x + bend, s1.y, p.drag.at.x - bend, p.drag.at.y, p.drag.at.x, p.drag.at.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  const selectedSet = new Set(p.selectedIds);
  for (const n of graph.nodes) {
    const place = at.get(n.id);
    if (!place) continue;
    const known = nodeTypeOf(n.type);
    const isSelected = selectedSet.has(n.id);
    const hasError = !known || p.errorNodeId === n.id;

    // Card background + rounded outline
    roundedRectPath(ctx, place.x, place.y, BOX_W, place.h, 6);
    ctx.fillStyle = panel;
    ctx.fill();

    if (known) {
      topRoundedRectPath(ctx, place.x, place.y, BOX_W, HEADER_H, 6);
      ctx.fillStyle = groupHeaderColor(nodeGroup(known));
      ctx.fill();
    }

    roundedRectPath(ctx, place.x, place.y, BOX_W, place.h, 6);
    ctx.strokeStyle = isSelected ? accent : hasError ? bad : line;
    ctx.lineWidth = isSelected ? 2 : 1;
    ctx.stroke();

    ctx.fillStyle = ink;
    ctx.font = "600 11.5px system-ui, sans-serif";
    ctx.fillText(n.type, place.x + 10, place.y + 15, BOX_W - 22);
    ctx.fillStyle = dim;
    ctx.font = "10.5px ui-monospace, monospace";
    ctx.fillText(n.id, place.x + 10, place.y + 28, BOX_W - 22);

    if (hasError) {
      ctx.beginPath();
      ctx.arc(place.x + BOX_W - 9, place.y + 11, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = bad;
      ctx.fill();
    }

    ctx.strokeStyle = line;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(place.x, place.y + HEADER_H);
    ctx.lineTo(place.x + BOX_W, place.y + HEADER_H);
    ctx.stroke();

    ctx.font = "10px system-ui, sans-serif";
    const maxSocketLabelW = (BOX_W - 24) / 2;
    for (const s of socketsOf(n, place)) {
      const lit = p.over?.kind === "socket" && p.over.node === n.id && p.over.socket === s.name;
      const compatibleTarget =
        p.drag && s.side === "in" && n.id !== p.drag.from.node && s.kind === p.drag.from.kind;
      const incompatibleTarget =
        p.drag && s.side === "in" && (n.id === p.drag.from.node || s.kind !== p.drag.from.kind);
      const col = socketKindColor(s.kind);

      ctx.save();
      if (incompatibleTarget) ctx.globalAlpha = 0.32;
      ctx.beginPath();
      ctx.arc(s.x, s.y, lit || compatibleTarget ? 5 : 3.75, 0, Math.PI * 2);
      ctx.fillStyle = lit ? accent : col;
      ctx.fill();
      if (compatibleTarget || lit) {
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.fillStyle = incompatibleTarget ? dim : ink;
      ctx.textAlign = s.side === "in" ? "left" : "right";
      ctx.fillText(s.name, s.side === "in" ? s.x + 8 : s.x - 8, s.y + 3, maxSocketLabelW);
      ctx.textAlign = "left";
      ctx.restore();
    }

    const params = { ...(known?.params ?? {}), ...n.params };
    const shown = Object.entries(params)
      .map(([k, v]) => `${k}=${v}`)
      .join("  ");
    if (shown) {
      ctx.fillStyle = dim;
      ctx.font = "10.5px ui-monospace, monospace";
      ctx.fillText(shown, place.x + 8, place.y + place.h + PARAM_DY, BOX_W - 12);
    }
  }

  if (p.marquee) {
    const mx = Math.min(p.marquee.start.x, p.marquee.end.x);
    const my = Math.min(p.marquee.start.y, p.marquee.end.y);
    const mw = Math.abs(p.marquee.end.x - p.marquee.start.x);
    const mh = Math.abs(p.marquee.end.y - p.marquee.start.y);
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.fillStyle = accent;
    ctx.lineWidth = 1 / zoom;
    ctx.globalAlpha = 0.14;
    ctx.fillRect(mx, my, mw, mh);
    ctx.globalAlpha = 0.85;
    ctx.strokeRect(mx, my, mw, mh);
    ctx.restore();
  }

  ctx.restore();
}

function strokeWire(
  ctx: CanvasRenderingContext2D,
  at: Layout,
  s1: { x: number; y: number },
  s2: { x: number; y: number },
): void {
  const [p0, p1, p2, p3] = wireControlPoints(at, s1, s2);
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
  ctx.stroke();
}

function InlineInspectorField({
  nodeId,
  nodeType,
  paramKey,
  value,
  defaultValue,
  session,
}: {
  nodeId: string;
  nodeType: string;
  paramKey: string;
  value: number | string | boolean;
  defaultValue: number | string | boolean;
  session: CommandSession;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => {
    setDraft(String(value));
  }, [nodeId, paramKey, value]);

  const commit = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed && typeof defaultValue === "number") {
      setDraft(String(value));
      return;
    }
    if (trimmed === String(value)) return;
    void runGesture(session, nodeSetCommand, [nodeId, paramKey, trimmed]).catch(() => {});
  };

  if (typeof defaultValue === "boolean") {
    return (
      <label
        style={{
          display: "flex",
          alignItems: "center",
          gap: 5,
          fontSize: 11.5,
          color: "var(--text)",
          cursor: "pointer",
        }}
      >
        <input
          type="checkbox"
          aria-label={paramKey}
          checked={Boolean(value)}
          onChange={(e) => {
            void runGesture(session, nodeSetCommand, [nodeId, paramKey, String(e.target.checked)]).catch(() => {});
          }}
        />
        <span>{paramKey}</span>
      </label>
    );
  }

  const options =
    nodeType === "math" && paramKey === "op"
      ? MATH_OP_VALUES
      : nodeType === "boolean" && paramKey === "op"
        ? BOOL_OP_VALUES
        : null;

  if (options) {
    return (
      <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11.5 }}>
        <span style={{ color: "var(--text-dim)" }}>{paramKey}</span>
        <Select
          ariaLabel={paramKey}
          value={String(value)}
          options={options.map((op) => ({ value: op, label: op }))}
          onChange={(next) => {
            void runGesture(session, nodeSetCommand, [nodeId, paramKey, next]).catch(() => {});
          }}
        />
      </label>
    );
  }

  return (
    <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11.5 }}>
      <span style={{ color: "var(--text-dim)" }}>{paramKey}</span>
      <input
        type="text"
        inputMode={typeof defaultValue === "number" ? "decimal" : "text"}
        aria-label={paramKey}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => commit(draft)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit(draft);
          } else if (e.key === "Escape") {
            setDraft(String(value));
          }
        }}
        style={{
          width: typeof defaultValue === "number" ? 72 : 120,
          height: 24,
          padding: "0 6px",
          borderRadius: 3,
          border: "1px solid var(--border)",
          background: "var(--bg)",
          color: "var(--text)",
          font: "11.5px ui-monospace, monospace",
        }}
      />
    </label>
  );
}

export function GraphPane({
  drawing,
  session,
  hideViewToggle = false,
}: {
  drawing: Drawing;
  session: CommandSession;
  hideViewToggle?: boolean;
}) {
  useLanguage();
  const ref = useRef<HTMLCanvasElement | null>(null);
  const inspectorInputRef = useRef<HTMLDivElement | null>(null);

  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [selectedWire, setSelectedWire] = useState<Wire | null>(null);
  const [hoverWire, setHoverWire] = useState<Wire | null>(null);
  const [drag, setDrag] = useState<Dragging | null>(null);
  const [over, setOver] = useState<Hit>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [moving, setMoving] = useState<Moving | null>(null);
  const [marquee, setMarquee] = useState<Marquee | null>(null);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [viewMode, setViewMode] = useState<"graph" | "split" | "code">("graph");
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [quickAdd, setQuickAdd] = useState<{ screen: { x: number; y: number }; query: string; index: number } | null>(
    null,
  );

  const panFrom = useRef<{ x: number; y: number } | null>(null);
  const spaceDown = useRef(false);

  const [version, setVersion] = useState(0);
  useEffect(() => drawing.subscribe(() => setVersion((v) => v + 1)), [drawing]);

  const graph = drawing.nodeGraph();
  const primarySelected = selectedIds.length === 1 ? selectedIds[0]! : null;

  // Lightweight live evaluation status so broken/refusing nodes display an indicator
  const errorNodeId = useMemo(() => {
    if (!graph.nodes.length) return null;
    try {
      let seq = 0;
      const evalRes = evaluateGraph(graph, {
        nextId: () => `__probe_${++seq}`,
        layerId: drawing.activeLayer,
        lookup: (id) => drawing.get(id),
        definition: (id) => drawing.block(id),
      });
      if (!evalRes.refusal) return null;
      const msg = evalRes.refusal.params?.id ?? evalRes.refusal.params?.node ?? null;
      if (msg && graph.nodes.some((n) => n.id === msg)) return msg;
    } catch {
      return null;
    }
    return null;
  }, [graph, drawing, version]);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const paint = () =>
      paintGraph(cv, {
        graph: drawing.nodeGraph(),
        selectedIds,
        selectedWire,
        hoverWire,
        drag,
        over,
        pan,
        zoom,
        moving,
        marquee,
        errorNodeId,
      });
    paint();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(paint);
    ro.observe(cv);
    return () => ro.disconnect();
  }, [drawing, selectedIds, selectedWire, hoverWire, drag, over, pan, zoom, moving, marquee, errorNodeId, version]);

  // Dismiss menus on outside click
  useEffect(() => {
    if (!contextMenu && !quickAdd) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-graph-popover]")) return;
      setContextMenu(null);
      setQuickAdd(null);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [contextMenu, quickAdd]);

  const where = (client: { clientX: number; clientY: number }, el: HTMLCanvasElement) =>
    paneToGraph({ x: client.clientX, y: client.clientY }, el.getBoundingClientRect(), pan, zoom);

  const hit = (client: { clientX: number; clientY: number }, el: HTMLCanvasElement): Hit => {
    const g = drawing.nodeGraph();
    return hitTest(g, layoutGraph(g), where(client, el));
  };

  const handleFitGraph = () => {
    const cv = ref.current;
    if (!cv) return;
    const g = drawing.nodeGraph();
    const next = fitViewport(graphBounds(layoutGraph(g)), cv.clientWidth, cv.clientHeight);
    setPan(next.pan);
    setZoom(next.zoom);
  };

  const handleAutoArrange = async () => {
    const g = drawing.nodeGraph();
    const derived = derivedLayoutGraph(g);
    const current = layoutGraph(g);
    for (const n of g.nodes) {
      const target = derived.get(n.id);
      const cur = current.get(n.id);
      if (!target || !cur) continue;
      if (Math.hypot(target.x - cur.x, target.y - cur.y) > 1) {
        await runGesture(session, nodeMoveCommand, [n.id, `${target.x},${target.y}`]);
      }
    }
    handleFitGraph();
  };

  const disconnectAllOnNode = async (nodeId: string) => {
    const wires = drawing.nodeGraph().wires.filter((w) => w.from.node === nodeId || w.to.node === nodeId);
    for (const w of wires) {
      await runGesture(session, nodeDisconnectCommand, [`${w.to.node}.${w.to.socket}`]);
    }
  };

  const deleteNodes = async (ids: readonly string[]) => {
    for (const id of ids) {
      await runGesture(session, nodeDeleteCommand, [id]);
    }
    setSelectedIds([]);
  };

  const quickAddMatches = useMemo(() => {
    const q = (quickAdd?.query ?? "").trim().toLowerCase();
    if (!q) return NODE_TYPES;
    return NODE_TYPES.filter((d) => d.type.toLowerCase().includes(q));
  }, [quickAdd?.query]);

  const singleSelectedNode = useMemo(() => {
    if (!primarySelected) return null;
    const node = graph.nodes.find((n) => n.id === primarySelected);
    if (!node) return null;
    const def = nodeTypeOf(node.type);
    const merged = { ...(def?.params ?? {}), ...node.params };
    const entries = Object.entries(merged);
    return { node, def, entries };
  }, [graph, primarySelected]);

  const hudBtnStyle: React.CSSProperties = {
    height: 24,
    padding: "0 8px",
    borderRadius: 4,
    border: "1px solid var(--border, #2a2d33)",
    background: "var(--bg-panel)",
    color: "var(--text, #e4e9ee)",
    font: "11px system-ui, sans-serif",
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
  };

  const menuItemStyle: React.CSSProperties = {
    display: "block",
    width: "100%",
    textAlign: "left",
    padding: "5px 10px",
    border: "none",
    borderRadius: 3,
    background: "transparent",
    color: "var(--text, #e4e9ee)",
    font: "12px system-ui, sans-serif",
    cursor: "pointer",
  };

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
      }}
    >
      <div style={{ display: "flex", flex: "1 1 auto", minHeight: 0 }}>
        <GraphRail
          drawing={drawing}
          session={session}
          version={version}
          collapsed={leftCollapsed}
          onToggleCollapse={() => setLeftCollapsed((v) => !v)}
        />
        <div
          style={{
            position: "relative",
            flex: "1 1 auto",
            minWidth: 0,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
          }}
        >
          <div style={{ position: "relative", flex: "1 1 auto", minHeight: 0, display: "flex", flexDirection: "column" }}>
          {!hideViewToggle && (
            <div
              data-testid="graph-view-bar"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 4,
                padding: "4px 8px",
                borderBottom: "1px solid var(--border, #2a2d33)",
                background: "var(--bg-panel)",
                flex: "0 0 auto",
              }}
            >
              {(
                [
                  { id: "graph", key: "graphWindow.tab.graph" },
                  { id: "split", key: "graphPane.view.split" },
                  { id: "code", key: "graphPane.view.code" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  data-graph-view={m.id}
                  aria-pressed={viewMode === m.id}
                  onClick={() => setViewMode(m.id)}
                  style={{
                    font: "11.5px system-ui, sans-serif",
                    padding: "2px 8px",
                    borderRadius: 3,
                    border: viewMode === m.id ? "1px solid var(--accent)" : "1px solid var(--border, #2a2d33)",
                    background: viewMode === m.id ? "color-mix(in srgb, var(--accent) 18%, transparent)" : "transparent",
                    color: viewMode === m.id ? "var(--text)" : "var(--text-dim, #9aa0a6)",
                    fontWeight: viewMode === m.id ? 600 : 400,
                    cursor: "pointer",
                  }}
                >
                  {t(m.key)}
                </button>
              ))}
            </div>
          )}
          <div style={{ position: "relative", flex: "1 1 auto", minHeight: 0, display: "flex" }}>
          <div
            style={{
              position: "relative",
              flex: viewMode === "split" ? "1 1 55%" : "1 1 auto",
              minWidth: 0,
              minHeight: 0,
              display: viewMode === "code" ? "none" : "flex",
              flexDirection: "column",
            }}
          >
          <div style={{ position: "relative", flex: "1 1 auto", minHeight: 0 }}>
            <canvas
              ref={ref}
              aria-label={t("graphPane.aria")}
              tabIndex={0}
              style={{ position: "absolute", inset: 0, width: "100%", height: "100%", outline: "none" }}
              onPointerDown={(e) => {
                const el = e.currentTarget as HTMLCanvasElement;
                el.focus();
                setContextMenu(null);
                setQuickAdd(null);

                if (e.button === 1 || (e.button === 0 && spaceDown.current)) {
                  e.preventDefault();
                  el.setPointerCapture?.(e.pointerId);
                  panFrom.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
                  return;
                }
                if (e.button !== 0) return;

                const h = hit(e, el);
                if (h?.kind === "socket" && h.side === "out") {
                  el.setPointerCapture?.(e.pointerId);
                  const n = drawing.nodeGraph().nodes.find((x) => x.id === h.node);
                  const def = n ? nodeTypeOf(n.type) : undefined;
                  const kind = def?.outputs.find((s) => s.name === h.socket)?.kind ?? "number";
                  setSelectedWire(null);
                  setDrag({ from: { node: h.node, socket: h.socket, kind }, at: where(e, el) });
                  return;
                }
                if (h?.kind === "socket" && h.side === "in") {
                  const gNow = drawing.nodeGraph();
                  const wired = gNow.wires.find((w) => w.to.node === h.node && w.to.socket === h.socket);
                  if (wired) {
                    el.setPointerCapture?.(e.pointerId);
                    const fromN = gNow.nodes.find((x) => x.id === wired.from.node);
                    const def = fromN ? nodeTypeOf(fromN.type) : undefined;
                    const kind = def?.outputs.find((s) => s.name === wired.from.socket)?.kind ?? "number";
                    setSelectedWire(null);
                    setDrag({
                      from: { node: wired.from.node, socket: wired.from.socket, kind },
                      at: where(e, el),
                      detach: { node: h.node, socket: h.socket },
                    });
                    return;
                  }
                }
                if (h?.kind === "node") {
                  setSelectedWire(null);
                  if (e.shiftKey) {
                    setSelectedIds((prev) =>
                      prev.includes(h.node) ? prev.filter((id) => id !== h.node) : [...prev, h.node],
                    );
                  } else {
                    setSelectedIds([h.node]);
                  }
                  el.setPointerCapture?.(e.pointerId);
                  const gNow = drawing.nodeGraph();
                  const place = layoutGraph(gNow).get(h.node);
                  const wPt = where(e, el);
                  if (place) {
                    setMoving({
                      node: h.node,
                      grab: { x: wPt.x - place.x, y: wPt.y - place.y },
                      origin: { x: place.x, y: place.y },
                      at: wPt,
                      screenStart: { x: e.clientX, y: e.clientY },
                      moved: false,
                    });
                  }
                  return;
                }

                // Check wire click
                const ptG = where(e, el);
                const gNow = drawing.nodeGraph();
                const wHit = hitWire(gNow, layoutGraph(gNow), ptG);
                if (wHit) {
                  setSelectedIds([]);
                  setSelectedWire(wHit);
                  return;
                }

                // Empty canvas -> start marquee box select
                setSelectedWire(null);
                if (!e.shiftKey) setSelectedIds([]);
                el.setPointerCapture?.(e.pointerId);
                setMarquee({ start: ptG, end: ptG });
              }}
              onPointerMove={(e) => {
                const el = e.currentTarget as HTMLCanvasElement;
                if (panFrom.current) {
                  setPan({ x: e.clientX - panFrom.current.x, y: e.clientY - panFrom.current.y });
                } else if (moving) {
                  const moved =
                    moving.moved ||
                    Math.hypot(e.clientX - moving.screenStart.x, e.clientY - moving.screenStart.y) > 3;
                  setMoving({ ...moving, at: where(e, el), moved });
                } else if (drag) {
                  const ptG = where(e, el);
                  setDrag({ ...drag, at: ptG });
                  setOver(hit(e, el));
                } else if (marquee) {
                  setMarquee({ ...marquee, end: where(e, el) });
                } else {
                  const h = hit(e, el);
                  setOver(h);
                  if (!h) {
                    const gNow = drawing.nodeGraph();
                    setHoverWire(hitWire(gNow, layoutGraph(gNow), where(e, el)));
                  } else {
                    setHoverWire(null);
                  }
                }
              }}
              onPointerUp={(e) => {
                const el = e.currentTarget as HTMLCanvasElement;
                panFrom.current = null;
                if (marquee) {
                  const x0 = Math.min(marquee.start.x, marquee.end.x);
                  const y0 = Math.min(marquee.start.y, marquee.end.y);
                  const x1 = Math.max(marquee.start.x, marquee.end.x);
                  const y1 = Math.max(marquee.start.y, marquee.end.y);
                  setMarquee(null);
                  if (Math.hypot(x1 - x0, y1 - y0) > 4) {
                    const gNow = drawing.nodeGraph();
                    const at = layoutGraph(gNow);
                    const picked: string[] = [];
                    for (const n of gNow.nodes) {
                      const pl = at.get(n.id);
                      if (!pl) continue;
                      if (pl.x + BOX_W >= x0 && pl.x <= x1 && pl.y + pl.h >= y0 && pl.y <= y1) {
                        picked.push(n.id);
                      }
                    }
                    setSelectedIds((prev) => (e.shiftKey ? Array.from(new Set([...prev, ...picked])) : picked));
                  }
                  return;
                }
                if (moving) {
                  const wPt = where(e, el);
                  const to = { x: wPt.x - moving.grab.x, y: wPt.y - moving.grab.y };
                  const node = moving.node;
                  const didMove =
                    moving.moved || Math.hypot(to.x - moving.origin.x, to.y - moving.origin.y) > 3;
                  setMoving(null);
                  if (didMove) {
                    void runGesture(session, nodeMoveCommand, [node, `${Math.round(to.x)},${Math.round(to.y)}`]).catch(() => {});
                  }
                  return;
                }
                if (!drag) return;
                const h = hit(e, el);
                const { from, detach } = drag;
                setDrag(null);
                const onInput = h?.kind === "socket" && h.side === "in" ? h : null;
                if (detach && onInput && onInput.node === detach.node && onInput.socket === detach.socket) {
                  return;
                }
                if (detach) {
                  void runGesture(session, nodeDisconnectCommand, [`${detach.node}.${detach.socket}`])
                    .then(
                      () =>
                        onInput &&
                        runGesture(session, nodeConnectCommand, [
                          `${from.node}.${from.socket}`,
                          `${onInput.node}.${onInput.socket}`,
                        ]),
                    )
                    .catch(() => {});
                  return;
                }
                if (!onInput) return;
                void runGesture(session, nodeConnectCommand, [
                  `${from.node}.${from.socket}`,
                  `${onInput.node}.${onInput.socket}`,
                ]).catch(() => {});
              }}
              onPointerLeave={() => {
                setOver(null);
                setHoverWire(null);
              }}
              onWheel={(e) => {
                e.preventDefault();
                if (e.shiftKey) {
                  setPan((v) => ({ x: v.x - e.deltaY, y: v.y }));
                  return;
                }
                const rect = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
                const sx = e.clientX - rect.left;
                const sy = e.clientY - rect.top;
                const factor = Math.pow(1.0015, -e.deltaY);
                const nextZoom = Math.max(0.25, Math.min(2.5, zoom * factor));
                const scaleRatio = nextZoom / zoom;
                setPan((v) => ({
                  x: sx - (sx - v.x) * scaleRatio,
                  y: sy - (sy - v.y) * scaleRatio,
                }));
                setZoom(nextZoom);
              }}
              onDoubleClick={(e) => {
                const h = hit(e, e.currentTarget as HTMLCanvasElement);
                if (h?.kind === "node") void runGesture(session, nodeSetCommand, [h.node]).catch(() => {});
                else void runGesture(session, nodeAddCommand, []).catch(() => {});
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                const el = e.currentTarget as HTMLCanvasElement;
                const rect = el.getBoundingClientRect();
                const screen = { x: e.clientX - rect.left, y: e.clientY - rect.top };
                const h = hit(e, el);
                if (h?.kind === "node") {
                  setSelectedIds([h.node]);
                  setSelectedWire(null);
                  setContextMenu({ kind: "node", screen, nodeId: h.node });
                  return;
                }
                const gNow = drawing.nodeGraph();
                const wHit = hitWire(gNow, layoutGraph(gNow), where(e, el));
                if (wHit) {
                  setSelectedIds([]);
                  setSelectedWire(wHit);
                  setContextMenu({ kind: "wire", screen, wire: wHit });
                  return;
                }
                setContextMenu({ kind: "canvas", screen, graphAt: where(e, el) });
              }}
              onKeyDown={(e) => {
                if (e.code === "Space") {
                  spaceDown.current = true;
                  return;
                }
                if ((e.key === "A" || e.key === "a") && e.shiftKey) {
                  e.preventDefault();
                  const el = e.currentTarget as HTMLCanvasElement;
                  setQuickAdd({
                    screen: { x: Math.max(24, el.clientWidth / 2 - 110), y: Math.max(24, el.clientHeight / 3) },
                    query: "",
                    index: 0,
                  });
                  return;
                }
                if ((e.key === "f" || e.key === "F") && !e.ctrlKey && !e.metaKey) {
                  e.preventDefault();
                  handleFitGraph();
                  return;
                }
                if (e.key === "Escape") {
                  setContextMenu(null);
                  setQuickAdd(null);
                  setSelectedIds([]);
                  setSelectedWire(null);
                  return;
                }
                if (e.key !== "Delete" && e.key !== "Backspace") return;
                if (selectedWire) {
                  e.preventDefault();
                  const target = selectedWire;
                  setSelectedWire(null);
                  void runGesture(session, nodeDisconnectCommand, [`${target.to.node}.${target.to.socket}`]).catch(() => {});
                  return;
                }
                if (!selectedIds.length) return;
                e.preventDefault();
                void deleteNodes(selectedIds).catch(() => {});
              }}
              onKeyUp={(e) => {
                if (e.code === "Space") spaceDown.current = false;
              }}
            />

            {/* Floating bottom-left viewport HUD */}
            <div
              data-graph-popover
              style={{
                position: "absolute",
                left: 10,
                bottom: 10,
                display: "flex",
                alignItems: "center",
                gap: 4,
                padding: 3,
                borderRadius: 5,
                background: "var(--bg-elev, #1d2026)",
                border: "1px solid var(--border, #2a2d33)",
                boxShadow: "0 4px 12px rgba(0,0,0,0.28)",
              }}
            >
              <button
                type="button"
                style={hudBtnStyle}
                title={t("graphPane.zoomReset")}
                onClick={() => {
                  setPan({ x: 0, y: 0 });
                  setZoom(1);
                }}
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                style={hudBtnStyle}
                title={t("graphPane.fitTip")}
                onClick={handleFitGraph}
              >
                {t("graphPane.fit")}
              </button>
              <button
                type="button"
                style={hudBtnStyle}
                title={t("graphPane.tidyTip")}
                onClick={() => void handleAutoArrange().catch(() => {})}
              >
                {t("graphPane.tidy")}
              </button>
            </div>

            {/* Right-click context menu */}
            {contextMenu && (
              <div
                className="graph-context-menu"
                data-graph-popover
                style={{
                  position: "absolute",
                  left: Math.max(6, contextMenu.screen.x),
                  top: Math.max(6, contextMenu.screen.y),
                  minWidth: 164,
                  padding: 4,
                  borderRadius: 5,
                  background: "var(--bg-elev, #1d2026)",
                  border: "1px solid var(--border, #2a2d33)",
                  boxShadow: "0 6px 20px rgba(0,0,0,0.35)",
                }}
              >
                {contextMenu.kind === "canvas" && (
                  <>
                    <button
                      type="button"
                      style={menuItemStyle}
                      onClick={() => {
                        const pos = contextMenu.screen;
                        setContextMenu(null);
                        setQuickAdd({ screen: pos, query: "", index: 0 });
                      }}
                    >
                      {t("graphPane.menu.addNode")}
                    </button>
                    <button
                      type="button"
                      style={menuItemStyle}
                      onClick={() => {
                        setContextMenu(null);
                        handleFitGraph();
                      }}
                    >
                      {t("graphPane.menu.fit")}
                    </button>
                    <button
                      type="button"
                      style={menuItemStyle}
                      onClick={() => {
                        setContextMenu(null);
                        void handleAutoArrange().catch(() => {});
                      }}
                    >
                      {t("graphPane.menu.tidy")}
                    </button>
                  </>
                )}
                {contextMenu.kind === "node" && (
                  <>
                    <button
                      type="button"
                      style={menuItemStyle}
                      onClick={() => {
                        setContextMenu(null);
                        const firstInput = inspectorInputRef.current?.querySelector("input, button.uiselect-trigger, select") as HTMLElement | null;
                        firstInput?.focus();
                      }}
                    >
                      {t("graphPane.menu.editParams")}
                    </button>
                    <button
                      type="button"
                      style={menuItemStyle}
                      onClick={() => {
                        const id = contextMenu.nodeId;
                        setContextMenu(null);
                        void disconnectAllOnNode(id).catch(() => {});
                      }}
                    >
                      {t("graphPane.menu.disconnect")}
                    </button>
                    <button
                      type="button"
                      style={{ ...menuItemStyle, color: "var(--danger, #c0563a)" }}
                      onClick={() => {
                        const id = contextMenu.nodeId;
                        setContextMenu(null);
                        void deleteNodes([id]).catch(() => {});
                      }}
                    >
                      {t("graphPane.menu.delete")}
                    </button>
                  </>
                )}
                {contextMenu.kind === "wire" && (
                  <button
                    type="button"
                    style={menuItemStyle}
                    onClick={() => {
                      const w = contextMenu.wire;
                      setContextMenu(null);
                      setSelectedWire(null);
                      void runGesture(session, nodeDisconnectCommand, [`${w.to.node}.${w.to.socket}`]).catch(() => {});
                    }}
                  >
                    {t("graphPane.menu.disconnectWire")}
                  </button>
                )}
              </div>
            )}

            {/* Quick-Add Fuzzy Search Popover (Shift+A or right-click Add Node…) */}
            {quickAdd && (
              <div
                className="graph-quick-add"
                data-graph-popover
                style={{
                  position: "absolute",
                  left: Math.max(8, quickAdd.screen.x),
                  top: Math.max(8, quickAdd.screen.y),
                  width: 220,
                  padding: 6,
                  borderRadius: 6,
                  background: "var(--bg-elev, #1d2026)",
                  border: "1px solid var(--border, #2a2d33)",
                  boxShadow: "0 8px 24px rgba(0,0,0,0.42)",
                }}
              >
                <input
                  type="search"
                  autoFocus
                  value={quickAdd.query}
                  aria-label={t("graphPane.quickAddPlaceholder")}
                  placeholder={t("graphPane.quickAddPlaceholder")}
                  onChange={(e) => setQuickAdd({ ...quickAdd, query: e.target.value, index: 0 })}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setQuickAdd((q) =>
                        q ? { ...q, index: Math.min(Math.max(0, quickAddMatches.length - 1), q.index + 1) } : null,
                      );
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setQuickAdd((q) => (q ? { ...q, index: Math.max(0, q.index - 1) } : null));
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      const chosen = quickAddMatches[quickAdd.index] ?? quickAddMatches[0];
                      if (chosen) {
                        setQuickAdd(null);
                        void runGesture(session, nodeAddCommand, [chosen.type]).catch(() => {});
                      }
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      setQuickAdd(null);
                    }
                  }}
                  style={{
                    width: "100%",
                    height: 26,
                    padding: "2px 8px",
                    marginBottom: 4,
                    borderRadius: 4,
                    border: "1px solid var(--accent, #a78bfa)",
                    background: "var(--bg)",
                    color: "var(--text)",
                    font: "12px system-ui, sans-serif",
                    outline: "none",
                  }}
                />
                <div style={{ maxHeight: 190, overflowY: "auto", display: "flex", flexDirection: "column", gap: 1 }}>
                  {quickAddMatches.map((d, i) => (
                    <button
                      key={d.type}
                      type="button"
                      onClick={() => {
                        setQuickAdd(null);
                        void runGesture(session, nodeAddCommand, [d.type]).catch(() => {});
                      }}
                      style={{
                        ...menuItemStyle,
                        display: "flex",
                        justifyContent: "space-between",
                        background: i === quickAdd.index ? "var(--bg-panel)" : "transparent",
                      }}
                    >
                      <span>{d.type}</span>
                      <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                        {t(groupKey(nodeGroup(d)))}
                      </span>
                    </button>
                  ))}
                  {quickAddMatches.length === 0 && (
                    <div style={{ fontSize: 11, color: "var(--text-dim)", padding: "4px 6px" }}>
                      {t("graphToolbar.noMatches")}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Inline Node Parameter Inspector Bar */}
          {singleSelectedNode && (
            <div
              ref={inspectorInputRef}
              data-testid="graph-node-inspector"
              style={{
                flex: "0 0 auto",
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: "8px 14px",
                padding: "6px 10px",
                borderTop: "1px solid var(--border, #2a2d33)",
                background: "var(--bg-panel)",
                font: "12px system-ui, sans-serif",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontWeight: 600, color: "var(--text)" }}>{singleSelectedNode.node.type}</span>
                <span style={{ fontFamily: "ui-monospace, monospace", fontSize: 11, color: "var(--text-dim)" }}>
                  {singleSelectedNode.node.id}
                </span>
                <span style={{ fontSize: 10.5, color: "var(--text-dim)", textTransform: "uppercase" }}>
                  {t("graphPane.inspectorTitle")}
                </span>
              </div>
              {singleSelectedNode.entries.length > 0 ? (
                singleSelectedNode.entries.map(([k, val]) => {
                  const defVal = singleSelectedNode.def?.params?.[k] ?? val;
                  return (
                    <InlineInspectorField
                      key={`${singleSelectedNode.node.id}.${k}`}
                      nodeId={singleSelectedNode.node.id}
                      nodeType={singleSelectedNode.node.type}
                      paramKey={k}
                      value={val}
                      defaultValue={defVal}
                      session={session}
                    />
                  );
                })
              ) : (
                <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
                  {t("graphPane.inspectorSelect")}
                </span>
              )}
            </div>
          )}
          </div>
          {viewMode !== "graph" && (
            <div
              data-testid="graph-code-pane"
              style={{
                position: "relative",
                flex: viewMode === "split" ? "1 1 45%" : "1 1 auto",
                minWidth: 0,
                minHeight: 0,
                borderLeft: viewMode === "split" ? "1px solid var(--border, #2a2d33)" : undefined,
              }}
            >
              <GraphCodeTab drawing={drawing} session={session} />
            </div>
          )}
          </div>
          </div>
        </div>
        {viewMode === "graph" && (
          <GraphToolbar
            session={session}
            selected={primarySelected}
            collapsed={rightCollapsed}
            onToggleCollapse={() => setRightCollapsed((v) => !v)}
          />
        )}
      </div>
    </div>
  );
}
