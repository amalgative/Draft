import { useEffect, useMemo, useRef, useState } from "react";
import { nodeTypeOf, NODE_TYPES } from "../engine/graph/nodeTypes";
import { evaluateGraph } from "../engine/graph/evaluate";
import { printGraph } from "../engine/graph/graphText";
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
  nodeBakeBimCommand,
  nodeConnectCommand,
  nodeDeleteCommand,
  nodeDisconnectCommand,
  nodeMoveCommand,
  nodeSetCommand,
  nodeTextCommand,
} from "../commands/graph/nodeCommands";
import { graphHasBimNodes } from "../engine/graph/bimBake";
import {
  applyDesignOptionGraph,
  deleteDesignOption,
  formatDesignOptionsCsv,
  listDesignOptions,
  onDesignOptionsChange,
  runGoalSeekOptimizer,
  runParetoExplorer,
  saveParetoCandidateAsOption,
  snapshotDesignOption,
  type OptimizeMetric,
  type OptimizeMode,
  type ParetoCandidate,
  type ParetoExploreResult,
} from "../engine/graph/designOptions";
import { requestAskFocus, setAskDraft } from "../assistant/askThread";
import { bus } from "../ipc/bus";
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
const CMP_TH_LEFT: React.CSSProperties = { textAlign: "left", padding: "2px 6px 2px 0" };
const CMP_TH_MID: React.CSSProperties = { padding: "2px 6px" };
const CMP_TH_RIGHT: React.CSSProperties = { padding: "2px 0 2px 6px" };
const CMP_TD_LEFT: React.CSSProperties = { textAlign: "left", padding: "2px 6px 2px 0", color: "var(--text)" };
const CMP_TD_MID: React.CSSProperties = { padding: "2px 6px" };
const PARETO_BAR_STYLE: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 6,
  padding: "6px 8px",
  borderBottom: "1px solid var(--border, #2a2d33)",
  background: "color-mix(in srgb, #a78bfa 7%, var(--bg-panel))",
  fontSize: 10.5,
  flex: "0 0 auto",
};
const PARETO_ROW_STYLE: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  flexWrap: "wrap",
};
const PARETO_RUN_BTN_STYLE: React.CSSProperties = {
  height: 22,
  padding: "0 8px",
  borderRadius: 3,
  border: "1px solid #a78bfa",
  background: "rgba(167, 139, 250, 0.2)",
  color: "#c4b5fd",
  font: "inherit",
  fontWeight: 600,
  cursor: "pointer",
};
const PARETO_SAVE_BTN_STYLE: React.CSSProperties = {
  height: 22,
  padding: "0 8px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "transparent",
  color: "var(--text)",
  font: "inherit",
  cursor: "pointer",
};
const PARETO_SVG_STYLE: React.CSSProperties = {
  width: 260,
  height: 132,
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  display: "block",
};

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

const GROUP_TINTS: readonly { fill: string; stroke: string; text: string }[] = [
  { fill: "rgba(56, 189, 248, 0.06)", stroke: "rgba(56, 189, 248, 0.42)", text: "#7dd3fc" },
  { fill: "rgba(52, 211, 153, 0.06)", stroke: "rgba(52, 211, 153, 0.42)", text: "#6ee7b7" },
  { fill: "rgba(251, 191, 36, 0.06)", stroke: "rgba(251, 191, 36, 0.42)", text: "#fcd34d" },
  { fill: "rgba(244, 114, 182, 0.06)", stroke: "rgba(244, 114, 182, 0.42)", text: "#f9a8d4" },
  { fill: "rgba(129, 140, 248, 0.07)", stroke: "rgba(129, 140, 248, 0.42)", text: "#a5b4fc" },
];

function groupTint(name: string): { fill: string; stroke: string; text: string } {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return GROUP_TINTS[Math.abs(h) % GROUP_TINTS.length]!;
}

const SHORT_KIND: Readonly<Record<string, string>> = {
  number: "num",
  point: "pt",
  curve: "crv",
  solid: "sol",
  surface: "srf",
  vector: "vec",
  angle: "ang",
  draw: "out",
};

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
  readonly nodeStats?: Readonly<Record<string, { readonly count: number; readonly kind: string }>>;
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

  // GROUP FRAMES behind wires and nodes
  const groups = new Map<string, { minX: number; minY: number; maxX: number; maxY: number; allLocked: boolean; count: number }>();
  for (const n of graph.nodes) {
    if (!n.group) continue;
    const place = at.get(n.id);
    if (!place) continue;
    const cur = groups.get(n.group);
    const gx0 = place.x - 16;
    const gy0 = place.y - 26;
    const gx1 = place.x + BOX_W + 16;
    const gy1 = place.y + place.h + PARAM_DY + 12;
    if (!cur) {
      groups.set(n.group, { minX: gx0, minY: gy0, maxX: gx1, maxY: gy1, allLocked: Boolean(n.locked), count: 1 });
    } else {
      cur.minX = Math.min(cur.minX, gx0);
      cur.minY = Math.min(cur.minY, gy0);
      cur.maxX = Math.max(cur.maxX, gx1);
      cur.maxY = Math.max(cur.maxY, gy1);
      cur.allLocked = cur.allLocked && Boolean(n.locked);
      cur.count++;
    }
  }
  for (const [gName, gb] of groups) {
    const tint = groupTint(gName);
    ctx.save();
    roundedRectPath(ctx, gb.minX, gb.minY, gb.maxX - gb.minX, gb.maxY - gb.minY, 8);
    ctx.fillStyle = gb.allLocked ? "rgba(167, 139, 250, 0.09)" : tint.fill;
    ctx.fill();
    ctx.strokeStyle = gb.allLocked ? accent : tint.stroke;
    ctx.lineWidth = gb.allLocked ? 1.5 : 1;
    ctx.setLineDash(gb.allLocked ? [] : [5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = gb.allLocked ? accent : tint.text;
    ctx.font = "600 10.5px system-ui, sans-serif";
    const label = gb.allLocked ? `${gName}  LOCK` : gName;
    ctx.fillText(label, gb.minX + 10, gb.minY + 15);
    ctx.restore();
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
    ctx.strokeStyle = isSelected ? accent : hasError ? bad : n.locked ? accent : line;
    ctx.lineWidth = isSelected ? 2 : n.locked ? 1.5 : 1;
    ctx.stroke();

    ctx.fillStyle = ink;
    ctx.font = "600 11.5px system-ui, sans-serif";
    ctx.fillText(n.type, place.x + 10, place.y + 15, n.locked ? BOX_W - 60 : BOX_W - 22);
    ctx.fillStyle = dim;
    ctx.font = "10.5px ui-monospace, monospace";
    ctx.fillText(n.id, place.x + 10, place.y + 28, BOX_W - 22);

    if (hasError) {
      ctx.beginPath();
      ctx.arc(place.x + BOX_W - 9, place.y + 11, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = bad;
      ctx.fill();
    } else if (n.locked) {
      const badgeW = 40;
      const badgeH = 14;
      const bx = place.x + BOX_W - badgeW - 6;
      const by = place.y + 5;
      roundedRectPath(ctx, bx, by, badgeW, badgeH, 3);
      ctx.fillStyle = "rgba(167, 139, 250, 0.16)";
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1;
      ctx.stroke();
      // Tiny padlock icon + LOCK text
      ctx.strokeStyle = accent;
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(bx + 7, by + 6, 2.2, Math.PI, 0);
      ctx.stroke();
      ctx.fillRect(bx + 4.5, by + 6.5, 5, 4);
      ctx.font = "700 8px ui-monospace, monospace";
      ctx.textAlign = "left";
      ctx.fillText("LOCK", bx + 12.5, by + 10);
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
    const stat = p.nodeStats?.[n.id];
    let badgeW = 0;
    const badgeText = stat
      ? [String(stat.count), SHORT_KIND[stat.kind] ?? stat.kind].join(" ")
      : "";
    if (stat) {
      ctx.save();
      ctx.font = "600 9px ui-monospace, monospace";
      badgeW = Math.max(30, ctx.measureText(badgeText).width + 8);
      ctx.restore();
    }
    if (shown) {
      const maxFooterW = stat ? Math.max(24, BOX_W - badgeW - 18) : BOX_W - 12;
      ctx.save();
      ctx.font = "10.5px ui-monospace, monospace";
      ctx.fillStyle = dim;
      ctx.beginPath();
      ctx.rect(place.x + 6, place.y + place.h + 1, maxFooterW + 2, 18);
      ctx.clip();
      let display = shown;
      if (ctx.measureText(display).width > maxFooterW) {
        while (display.length > 1 && ctx.measureText(display + "…").width > maxFooterW) {
          display = display.slice(0, -1);
        }
        display = display + "…";
      }
      ctx.fillText(display, place.x + 8, place.y + place.h + PARAM_DY);
      ctx.restore();
    }
    if (stat) {
      ctx.save();
      ctx.font = "600 9px ui-monospace, monospace";
      const bx = place.x + BOX_W - badgeW - 2;
      const by = place.y + place.h + 4;
      roundedRectPath(ctx, bx, by, badgeW, 13, 3);
      ctx.fillStyle = "rgba(148, 163, 184, 0.14)";
      ctx.fill();
      ctx.fillStyle = socketKindColor(stat.kind === "draw" ? "curve" : stat.kind);
      ctx.textAlign = "center";
      ctx.fillText(badgeText, bx + badgeW / 2, by + 9.5);
      ctx.restore();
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

  /** Live range scrub slider + editable bounds for numeric parameters. */
  const isNumber = typeof defaultValue === "number";
  const numericVal = isNumber ? Number(draft) : NaN;
  const fallbackSpan = (() => {
    const abs = Math.max(Math.abs(Number(value) || 0), Math.abs(Number(defaultValue) || 0));
    if (abs <= 1) return { min: 0, max: 2, step: 0.01 };
    if (abs <= 20) return { min: 0, max: Math.max(20, Math.ceil(abs * 2)), step: 0.1 };
    if (abs <= 500) return { min: 0, max: Math.max(500, Math.ceil((abs * 2) / 10) * 10), step: 1 };
    return { min: 0, max: Math.max(2000, Math.ceil((abs * 2) / 100) * 100), step: 10 };
  })();
  const [sliderMin, setSliderMin] = useState(fallbackSpan.min);
  const [sliderMax, setSliderMax] = useState(fallbackSpan.max);
  useEffect(() => {
    const num = Number(value);
    if (Number.isFinite(num)) {
      if (num < sliderMin) setSliderMin(Math.floor(num));
      if (num > sliderMax) setSliderMax(Math.ceil(num * 1.25));
    }
    // Only expand bounds when the value jumps outside current range.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeId, paramKey, value]);
  const scrubTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (scrubTimerRef.current !== null) window.clearTimeout(scrubTimerRef.current);
    };
  }, []);

  if (isNumber) {
    const clamped = Number.isFinite(numericVal)
      ? Math.max(sliderMin, Math.min(sliderMax, numericVal))
      : sliderMin;
    const step = sliderMax - sliderMin <= 2 ? 0.01 : sliderMax - sliderMin <= 50 ? 0.1 : sliderMax - sliderMin <= 500 ? 1 : 10;
    const showBounds = nodeType === "number" && paramKey === "value";
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5 }}>
        <span style={{ color: "var(--text-dim)" }}>{paramKey}</span>
        {showBounds && (
          <input
            type="number"
            aria-label={paramKey}
            value={sliderMin}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v < sliderMax) setSliderMin(v);
            }}
            style={{
              width: 44,
              height: 22,
              padding: "0 3px",
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg)",
              color: "var(--text-dim)",
              font: "10px ui-monospace, monospace",
            }}
          />
        )}
        <input
          type="range"
          data-testid={`graph-slider-${nodeId}-${paramKey}`}
          aria-label={paramKey}
          min={sliderMin}
          max={sliderMax}
          step={step}
          value={clamped}
          onChange={(e) => {
            const raw = e.target.value;
            setDraft(raw);
            if (scrubTimerRef.current !== null) window.clearTimeout(scrubTimerRef.current);
            scrubTimerRef.current = window.setTimeout(() => {
              scrubTimerRef.current = null;
              void runGesture(session, nodeSetCommand, [nodeId, paramKey, raw]).catch(() => {});
            }, 60);
          }}
          onPointerUp={() => {
            if (scrubTimerRef.current !== null) {
              window.clearTimeout(scrubTimerRef.current);
              scrubTimerRef.current = null;
              commit(draft);
            }
          }}
          style={{ width: 92, accentColor: "var(--accent, #a78bfa)", cursor: "ew-resize" }}
        />
        {showBounds && (
          <input
            type="number"
            aria-label={paramKey}
            value={sliderMax}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v > sliderMin) setSliderMax(v);
            }}
            style={{
              width: 48,
              height: 22,
              padding: "0 3px",
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg)",
              color: "var(--text-dim)",
              font: "10px ui-monospace, monospace",
            }}
          />
        )}
        <input
          type="text"
          inputMode="decimal"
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
            width: 64,
            height: 24,
            padding: "0 6px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg)",
            color: "var(--text)",
            font: "11.5px ui-monospace, monospace",
          }}
        />
      </div>
    );
  }

  return (
    <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11.5 }}>
      <span style={{ color: "var(--text-dim)" }}>{paramKey}</span>
      <input
        type="text"
        inputMode="text"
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
          width: 120,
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
  const [quickAdd, setQuickAdd] = useState<{
    screen: { x: number; y: number };
    query: string;
    index: number;
    graphAt?: { x: number; y: number };
    fromSocket?: { node: string; socket: string; kind: string };
  } | null>(null);
  const [aiRigOpen, setAiRigOpen] = useState(false);
  const [aiRigPrompt, setAiRigPrompt] = useState("");
  const [liveBim, setLiveBim] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [optimizeOpen, setOptimizeOpen] = useState(false);
  const [optMetric, setOptMetric] = useState<OptimizeMetric>("floorAreaM2");
  const [optMode, setOptMode] = useState<OptimizeMode>("maximize");
  const [optTarget, setOptTarget] = useState("100");
  const [optStatus, setOptStatus] = useState<string | null>(null);
  const [optTick, setOptTick] = useState(0);
  const [paretoOpen, setParetoOpen] = useState(false);
  const [paretoXMetric, setParetoXMetric] = useState<OptimizeMetric>("floorAreaM2");
  const [paretoXMode, setParetoXMode] = useState<"minimize" | "maximize">("maximize");
  const [paretoYMetric, setParetoYMetric] = useState<OptimizeMetric>("embodiedCarbonKg");
  const [paretoYMode, setParetoYMode] = useState<"minimize" | "maximize">("minimize");
  const [paretoResult, setParetoResult] = useState<ParetoExploreResult | null>(null);
  const [activeParetoId, setActiveParetoId] = useState<string | null>(null);

  const panFrom = useRef<{ x: number; y: number } | null>(null);
  const spaceDown = useRef(false);
  const panRef = useRef(pan);
  const zoomRef = useRef(zoom);
  panRef.current = pan;
  zoomRef.current = zoom;

  const [version, setVersion] = useState(0);
  useEffect(() => drawing.subscribe(() => setVersion((v) => v + 1)), [drawing]);
  useEffect(() => onDesignOptionsChange(() => setOptTick((v) => v + 1)), []);

  const graph = drawing.nodeGraph();
  const primarySelected = selectedIds.length === 1 ? selectedIds[0]! : null;
  const designOptions = useMemo(() => listDesignOptions(drawing), [drawing, optTick, version]);
  const hasBimNodes = useMemo(() => graphHasBimNodes(graph), [graph]);

  // Associative Live BIM auto-sync when enabled.
  useEffect(() => {
    if (!liveBim || !hasBimNodes || graph.nodes.length === 0) return;
    const timer = window.setTimeout(() => {
      void runGesture(session, nodeBakeBimCommand, []).catch(() => {});
    }, 350);
    return () => window.clearTimeout(timer);
  }, [liveBim, hasBimNodes, graph, session, version]);

  // Native non-passive wheel listener to zoom smoothly without passive listener warnings.
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.shiftKey) {
        setPan((v) => ({ x: v.x - e.deltaY, y: v.y }));
        return;
      }
      const rect = cv.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const curZoom = zoomRef.current;
      const factor = Math.pow(1.0015, -e.deltaY);
      const nextZoom = Math.max(0.25, Math.min(2.5, curZoom * factor));
      const scaleRatio = nextZoom / curZoom;
      setPan((v) => ({
        x: sx - (sx - v.x) * scaleRatio,
        y: sy - (sy - v.y) * scaleRatio,
      }));
      setZoom(nextZoom);
    };
    cv.addEventListener("wheel", onWheel, { passive: false });
    return () => cv.removeEventListener("wheel", onWheel);
  }, [viewMode]);

  // Lightweight live evaluation status + per-node output count badges
  const { errorNodeId, nodeStats } = useMemo(() => {
    if (!graph.nodes.length) return { errorNodeId: null, nodeStats: undefined };
    try {
      let seq = 0;
      const evalRes = evaluateGraph(graph, {
        nextId: () => `__probe_${++seq}`,
        layerId: drawing.activeLayer,
        lookup: (id) => drawing.get(id),
        definition: (id) => drawing.block(id),
      });
      if (!evalRes.refusal) return { errorNodeId: null, nodeStats: evalRes.nodeStats };
      const msg = evalRes.refusal.params?.id ?? evalRes.refusal.params?.node ?? null;
      return {
        errorNodeId: msg && graph.nodes.some((n) => n.id === msg) ? msg : null,
        nodeStats: evalRes.nodeStats,
      };
    } catch {
      return { errorNodeId: null, nodeStats: undefined };
    }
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
        nodeStats,
      });
    paint();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(paint);
    ro.observe(cv);
    return () => ro.disconnect();
  }, [drawing, selectedIds, selectedWire, hoverWire, drag, over, pan, zoom, moving, marquee, errorNodeId, nodeStats, version]);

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
    const kindFilter = quickAdd?.fromSocket?.kind;
    const base = kindFilter
      ? NODE_TYPES.filter((d) => d.inputs.some((s) => s.kind === kindFilter))
      : NODE_TYPES;
    if (!q) return base;
    return base.filter((d) => d.type.toLowerCase().includes(q));
  }, [quickAdd?.query, quickAdd?.fromSocket?.kind]);

  const commitQuickAdd = (type: string) => {
    const qa = quickAdd;
    setQuickAdd(null);
    if (qa?.fromSocket) {
      const def = nodeTypeOf(type);
      const compat = def?.inputs.find((s) => s.kind === qa.fromSocket!.kind);
      if (compat) {
        const g = drawing.nodeGraph();
        let seq = g.nodes.length + 1;
        while (g.nodes.some((n) => n.id === `n${seq}`)) seq++;
        const newId = `n${seq}`;
        const gx = Math.round(qa.graphAt?.x ?? 200);
        const gy = Math.round(qa.graphAt?.y ?? 100);
        const nextGraph: NodeGraph = {
          nodes: [...g.nodes, { id: newId, type, params: {}, at: { x: gx, y: gy } }],
          wires: [
            ...g.wires,
            {
              from: { node: qa.fromSocket.node, socket: qa.fromSocket.socket },
              to: { node: newId, socket: compat.name },
            },
          ],
        };
        void runGesture(session, nodeTextCommand, [printGraph(nextGraph)]).catch(() => {});
        return;
      }
    }
    void runGesture(session, nodeAddCommand, [type]).catch(() => {});
  };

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
              <div style={{ flex: 1 }} />
              <button
                type="button"
                data-testid="graph-ai-rig"
                onClick={() => setAiRigOpen((v) => !v)}
                style={{
                  font: "11px system-ui, sans-serif",
                  padding: "2px 8px",
                  borderRadius: 3,
                  border: "1px solid var(--accent)",
                  background: "color-mix(in srgb, var(--accent) 14%, transparent)",
                  color: "var(--accent)",
                  cursor: "pointer",
                }}
              >
                {t("graphPane.btn.aiRig")}
              </button>
              {hasBimNodes && (
                <>
                  <button
                    type="button"
                    data-testid="graph-live-bim"
                    aria-pressed={liveBim}
                    onClick={() => setLiveBim((v) => !v)}
                    style={{
                      font: "11px system-ui, sans-serif",
                      padding: "2px 8px",
                      borderRadius: 3,
                      border: liveBim ? "1px solid #22c55e" : "1px solid var(--border, #2a2d33)",
                      background: liveBim ? "rgba(34, 197, 94, 0.2)" : "transparent",
                      color: liveBim ? "#4ade80" : "var(--text-dim, #9aa0a6)",
                      cursor: "pointer",
                    }}
                  >
                    {t("graphPane.btn.liveBim")}
                  </button>
                  <button
                    type="button"
                    data-testid="graph-bake-bim"
                    onClick={() => void runGesture(session, nodeBakeBimCommand, []).catch(() => {})}
                    style={{
                      font: "11px system-ui, sans-serif",
                      padding: "2px 8px",
                      borderRadius: 3,
                      border: "1px solid #22c55e",
                      background: "rgba(34, 197, 94, 0.14)",
                      color: "#22c55e",
                      cursor: "pointer",
                    }}
                  >
                    {t("graphPane.btn.bakeBim")}
                  </button>
                </>
              )}
            </div>
          )}
          {/* Design Options Strip */}
          {graph.nodes.length > 0 && (
            <div
              data-testid="graph-design-options"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 4,
                padding: "3px 8px",
                borderBottom: "1px solid var(--border, #2a2d33)",
                background: "var(--bg)",
                fontSize: 10.5,
                overflowX: "auto",
                flex: "0 0 auto",
              }}
            >
              <span style={{ color: "var(--text-dim)", flexShrink: 0 }}>
                {t("graphPane.options.heading")}
              </span>
              {designOptions.map((opt) => (
                <div
                  key={opt.id}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "1px 6px",
                    borderRadius: 3,
                    border: "1px solid var(--border)",
                    background: "var(--bg-panel)",
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      const next = applyDesignOptionGraph(drawing.nodeGraph(), opt);
                      void runGesture(session, nodeTextCommand, [printGraph(next)]).catch(() => {});
                    }}
                    style={{
                      border: "none",
                      background: "transparent",
                      color: "var(--text)",
                      font: "inherit",
                      cursor: "pointer",
                      padding: 0,
                    }}
                  >
                    {[opt.name, String(opt.metrics.entities) + "e"].join(" · ")}
                  </button>
                  <button
                    type="button"
                    aria-label={t("graphPane.options.delete")}
                    onClick={() => deleteDesignOption(drawing, opt.id)}
                    style={{
                      border: "none",
                      background: "transparent",
                      color: "var(--text-dim)",
                      cursor: "pointer",
                      padding: 0,
                      fontSize: 10,
                    }}
                  >
                    ×
                  </button>
                </div>
              ))}
              <button
                type="button"
                data-testid="graph-option-add"
                onClick={() => snapshotDesignOption(drawing)}
                style={{
                  padding: "1px 6px",
                  borderRadius: 3,
                  border: "1px solid var(--border)",
                  background: "transparent",
                  color: "var(--accent)",
                  font: "inherit",
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                {t("graphPane.options.add")}
              </button>
              <button
                type="button"
                data-testid="graph-option-compare"
                aria-pressed={compareOpen}
                onClick={() => setCompareOpen((v) => !v)}
                style={{
                  padding: "1px 6px",
                  borderRadius: 3,
                  border: compareOpen ? "1px solid var(--accent)" : "1px solid var(--border)",
                  background: compareOpen ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "transparent",
                  color: compareOpen ? "var(--accent)" : "var(--text-dim)",
                  font: "inherit",
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                {t("graphPane.options.compare")}
              </button>
              <button
                type="button"
                data-testid="graph-option-optimize"
                aria-pressed={optimizeOpen}
                onClick={() => setOptimizeOpen((v) => !v)}
                style={{
                  padding: "1px 6px",
                  borderRadius: 3,
                  border: optimizeOpen ? "1px solid #38bdf8" : "1px solid var(--border)",
                  background: optimizeOpen ? "rgba(56, 189, 248, 0.14)" : "transparent",
                  color: optimizeOpen ? "#38bdf8" : "var(--text-dim)",
                  font: "inherit",
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                {t("graphPane.options.optimize")}
              </button>
              <button
                type="button"
                data-testid="graph-pareto-toggle"
                aria-pressed={paretoOpen}
                onClick={() => setParetoOpen((v) => !v)}
                style={{
                  padding: "1px 6px",
                  borderRadius: 3,
                  border: paretoOpen ? "1px solid #a78bfa" : "1px solid var(--border)",
                  background: paretoOpen ? "rgba(167, 139, 250, 0.16)" : "transparent",
                  color: paretoOpen ? "#c4b5fd" : "var(--text-dim)",
                  font: "inherit",
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                {t("graphPane.pareto.toggle")}
              </button>
            </div>
          )}
          {/* Multi-Objective Pareto Trade-Off Explorer */}
          {paretoOpen && graph.nodes.length > 0 && (() => {
            const metricOptions = [
              { value: "floorAreaM2", label: t("graphPane.optimize.metric.floorArea") },
              { value: "envelopeAreaM2", label: t("graphPane.optimize.metric.envelope") },
              { value: "facadeToFloorRatio", label: t("graphPane.optimize.metric.ratio") },
              { value: "volumeM3", label: t("graphPane.optimize.metric.volume") },
              { value: "solarKwhM2", label: t("graphPane.optimize.metric.solar") },
              { value: "daylightFactorPct", label: t("graphPane.optimize.metric.daylight") },
              { value: "embodiedCarbonKg", label: t("graphPane.optimize.metric.carbon") },
              { value: "maxDeflectionMm", label: t("graphPane.optimize.metric.deflection") },
              { value: "maxUtilizationPct", label: t("graphPane.optimize.metric.utilization") },
              { value: "maxTwistMm", label: t("graphPane.optimize.metric.twist") },
              { value: "netCutFillM3", label: t("graphPane.optimize.metric.cutFill") },
              { value: "pvYieldMwhYr", label: t("graphPane.optimize.metric.pvYield") },
              { value: "clarityC80Db", label: t("graphPane.optimize.metric.clarityC80") },
            ];
            const dirOptions = [
              { value: "maximize", label: t("graphPane.optimize.mode.max") },
              { value: "minimize", label: t("graphPane.optimize.mode.min") },
            ];
            const pts = paretoResult?.points ?? [];
            const frontier = paretoResult?.frontier ?? [];
            let minX = Infinity;
            let maxX = -Infinity;
            let minY = Infinity;
            let maxY = -Infinity;
            for (const p of pts) {
              if (p.x < minX) minX = p.x;
              if (p.x > maxX) maxX = p.x;
              if (p.y < minY) minY = p.y;
              if (p.y > maxY) maxY = p.y;
            }
            const spanX = Math.max(1e-6, maxX - minX);
            const spanY = Math.max(1e-6, maxY - minY);
            const sx = (v: number) => 18 + ((v - minX) / spanX) * 224;
            const sy = (v: number) => 114 - ((v - minY) / spanY) * 96;
            const polyPoints = frontier.map((p) => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(" ");
            const applyCandidate = (cand: ParetoCandidate) => {
              setActiveParetoId(cand.id);
              const nextG = applyDesignOptionGraph(drawing.nodeGraph(), {
                id: cand.id,
                name: cand.id,
                createdAt: 0,
                numberParams: cand.params,
                metrics: cand.metrics,
              });
              void runGesture(session, nodeTextCommand, [printGraph(nextG)]).catch(() => {});
            };
            const activePt = pts.find((p) => p.id === activeParetoId) ?? frontier[0] ?? null;
            const activeReadout = activePt
              ? [activePt.x.toFixed(1), activePt.y.toFixed(1)].join(" / ")
              : "";
            return (
              <div data-testid="graph-pareto-panel" style={PARETO_BAR_STYLE}>
                <div style={PARETO_ROW_STYLE}>
                  <span style={{ color: "var(--text-dim)" }}>X</span>
                  <div style={{ width: 122 }}>
                    <Select
                      ariaLabel={t("graphPane.pareto.xAxis")}
                      value={paretoXMetric}
                      options={metricOptions}
                      onChange={(val) => setParetoXMetric(val as OptimizeMetric)}
                    />
                  </div>
                  <div style={{ width: 78 }}>
                    <Select
                      ariaLabel={t("graphPane.pareto.xDir")}
                      value={paretoXMode}
                      options={dirOptions}
                      onChange={(val) => setParetoXMode(val as "minimize" | "maximize")}
                    />
                  </div>
                  <span style={{ color: "var(--text-dim)" }}>Y</span>
                  <div style={{ width: 122 }}>
                    <Select
                      ariaLabel={t("graphPane.pareto.yAxis")}
                      value={paretoYMetric}
                      options={metricOptions}
                      onChange={(val) => setParetoYMetric(val as OptimizeMetric)}
                    />
                  </div>
                  <div style={{ width: 78 }}>
                    <Select
                      ariaLabel={t("graphPane.pareto.yDir")}
                      value={paretoYMode}
                      options={dirOptions}
                      onChange={(val) => setParetoYMode(val as "minimize" | "maximize")}
                    />
                  </div>
                  <button
                    type="button"
                    data-testid="graph-pareto-run"
                    style={PARETO_RUN_BTN_STYLE}
                    onClick={() => {
                      const res = runParetoExplorer(drawing, {
                        xGoal: { metric: paretoXMetric, mode: paretoXMode },
                        yGoal: { metric: paretoYMetric, mode: paretoYMode },
                      });
                      setParetoResult(res);
                      setActiveParetoId(res.frontier[0]?.id ?? null);
                    }}
                  >
                    {t("graphPane.pareto.explore")}
                  </button>
                  {frontier.length > 0 && (
                    <button
                      type="button"
                      data-testid="graph-pareto-save-frontier"
                      style={PARETO_SAVE_BTN_STYLE}
                      onClick={() => {
                        const picks = frontier.slice(0, 3);
                        for (let i = 0; i < picks.length; i++) {
                          saveParetoCandidateAsOption(drawing, picks[i]!);
                        }
                        setCompareOpen(true);
                      }}
                    >
                      {t("graphPane.pareto.saveFrontier")}
                    </button>
                  )}
                </div>
                {pts.length > 0 && (
                  <div style={PARETO_ROW_STYLE}>
                    <svg
                      data-testid="graph-pareto-chart"
                      viewBox="0 0 260 132"
                      style={PARETO_SVG_STYLE}
                      role="img"
                      aria-label={t("graphPane.pareto.chartAria")}
                    >
                      <line x1={18} y1={114} x2={242} y2={114} stroke="rgba(148,163,184,0.35)" strokeWidth={1} />
                      <line x1={18} y1={18} x2={18} y2={114} stroke="rgba(148,163,184,0.35)" strokeWidth={1} />
                      {frontier.length >= 2 && (
                        <polyline
                          points={polyPoints}
                          fill="none"
                          stroke="#a78bfa"
                          strokeWidth={1.6}
                          strokeDasharray="3 2"
                        />
                      )}
                      {pts.map((p) => {
                        const cx = sx(p.x);
                        const cy = sy(p.y);
                        const isSelected = p.id === activeParetoId;
                        const fill = isSelected ? "#38bdf8" : p.paretoOptimal ? "#4ade80" : "#64748b";
                        const radius = isSelected ? 4.5 : p.paretoOptimal ? 3.5 : 2.3;
                        const opacity = p.paretoOptimal || isSelected ? 1 : 0.55;
                        return (
                          <circle
                            key={p.id}
                            cx={cx}
                            cy={cy}
                            r={radius}
                            fill={fill}
                            fillOpacity={opacity}
                            style={{ cursor: "pointer" }}
                            onClick={() => applyCandidate(p)}
                          />
                        );
                      })}
                    </svg>
                    <div style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10, color: "var(--text-dim)" }}>
                      <span>
                        {t("graphPane.pareto.summary", {
                          frontier: String(frontier.length),
                          total: String(pts.length),
                        })}
                      </span>
                      {activeReadout && (
                        <span style={{ fontFamily: "ui-monospace, monospace", color: "var(--text)" }}>
                          {activeReadout}
                        </span>
                      )}
                      <span>{t("graphPane.pareto.clickHint")}</span>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
          {/* Goal-Seeking Optimizer Bar */}
          {optimizeOpen && graph.nodes.length > 0 && (
            <div
              data-testid="graph-optimize-bar"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                padding: "4px 8px",
                borderBottom: "1px solid var(--border, #2a2d33)",
                background: "color-mix(in srgb, #38bdf8 8%, var(--bg-panel))",
                fontSize: 10.5,
                flex: "0 0 auto",
                flexWrap: "wrap",
              }}
            >
              <div style={{ width: 132 }}>
                <Select
                  ariaLabel={t("graphPane.optimize.metric")}
                  value={optMetric}
                  options={[
                    { value: "floorAreaM2", label: t("graphPane.optimize.metric.floorArea") },
                    { value: "envelopeAreaM2", label: t("graphPane.optimize.metric.envelope") },
                    { value: "facadeToFloorRatio", label: t("graphPane.optimize.metric.ratio") },
                    { value: "volumeM3", label: t("graphPane.optimize.metric.volume") },
                    { value: "solarKwhM2", label: t("graphPane.optimize.metric.solar") },
                    { value: "daylightFactorPct", label: t("graphPane.optimize.metric.daylight") },
                    { value: "embodiedCarbonKg", label: t("graphPane.optimize.metric.carbon") },
                    { value: "maxDeflectionMm", label: t("graphPane.optimize.metric.deflection") },
                    { value: "maxUtilizationPct", label: t("graphPane.optimize.metric.utilization") },
                    { value: "maxTwistMm", label: t("graphPane.optimize.metric.twist") },
              { value: "netCutFillM3", label: t("graphPane.optimize.metric.cutFill") },
                    { value: "pvYieldMwhYr", label: t("graphPane.optimize.metric.pvYield") },
                    { value: "clarityC80Db", label: t("graphPane.optimize.metric.clarityC80") },
                    { value: "entities", label: t("graphPane.optimize.metric.entities") },
                    { value: "totalLength", label: t("graphPane.optimize.metric.length") },
                  ]}
                  onChange={(val) => setOptMetric(val as OptimizeMetric)}
                />
              </div>
              <div style={{ width: 96 }}>
                <Select
                  ariaLabel={t("graphPane.optimize.mode")}
                  value={optMode}
                  options={[
                    { value: "maximize", label: t("graphPane.optimize.mode.max") },
                    { value: "minimize", label: t("graphPane.optimize.mode.min") },
                    { value: "target", label: t("graphPane.optimize.mode.target") },
                  ]}
                  onChange={(val) => setOptMode(val as OptimizeMode)}
                />
              </div>
              {optMode === "target" && (
                <input
                  type="number"
                  value={optTarget}
                  aria-label={t("graphPane.optimize.target")}
                  onChange={(e) => setOptTarget(e.target.value)}
                  style={{
                    width: 68,
                    height: 22,
                    padding: "0 4px",
                    borderRadius: 3,
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    color: "var(--text)",
                    font: "10.5px ui-monospace, monospace",
                  }}
                />
              )}
              <button
                type="button"
                data-testid="graph-optimize-solve"
                onClick={() => {
                  const res = runGoalSeekOptimizer(drawing, {
                    metric: optMetric,
                    mode: optMode,
                    target: optMode === "target" ? Number(optTarget) || 0 : undefined,
                  });
                  setOptStatus(
                    t("graphPane.optimize.done", {
                      saved: String(res.saved.length),
                      evals: String(res.evaluated),
                    }),
                  );
                  if (res.saved.length > 0) setCompareOpen(true);
                }}
                style={{
                  height: 22,
                  padding: "0 8px",
                  borderRadius: 3,
                  border: "1px solid #38bdf8",
                  background: "rgba(56, 189, 248, 0.2)",
                  color: "#7dd3fc",
                  font: "inherit",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {t("graphPane.optimize.solve")}
              </button>
              {optStatus && (
                <span style={{ color: "var(--text-dim)", fontSize: 10 }}>{optStatus}</span>
              )}
            </div>
          )}
          {/* Design Option Compare Matrix */}
          {compareOpen && designOptions.length > 0 && (
            <div
              data-testid="graph-compare-matrix"
              style={{
                padding: "5px 8px",
                borderBottom: "1px solid var(--border, #2a2d33)",
                background: "var(--bg-panel)",
                font: "10.5px ui-monospace, monospace",
                flex: "0 0 auto",
                overflowX: "auto",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                <span style={{ fontFamily: "system-ui, sans-serif", fontWeight: 600, color: "var(--text)" }}>
                  {t("graphPane.compare.title")}
                </span>
                <button
                  type="button"
                  data-testid="graph-compare-copy-csv"
                  onClick={() => {
                    const csv = formatDesignOptionsCsv(designOptions);
                    void navigator.clipboard?.writeText(csv).catch(() => {});
                    setOptStatus(t("graphPane.compare.copied"));
                  }}
                  style={{
                    padding: "1px 6px",
                    borderRadius: 3,
                    border: "1px solid var(--border)",
                    background: "transparent",
                    color: "var(--text)",
                    font: "10px system-ui, sans-serif",
                    cursor: "pointer",
                  }}
                >
                  {t("graphPane.compare.copyCsv")}
                </button>
              </div>
              <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "right" }}>
                <thead>
                  <tr style={{ color: "var(--text-dim)", borderBottom: "1px solid var(--border)" }}>
                    <th style={CMP_TH_LEFT}>{t("graphPane.compare.col.option")}</th>
                    <th style={CMP_TH_MID}>{t("graphPane.compare.col.entities")}</th>
                    <th style={CMP_TH_MID}>{t("graphPane.compare.col.floor")}</th>
                    <th style={CMP_TH_MID}>{t("graphPane.compare.col.env")}</th>
                    <th style={CMP_TH_MID}>{t("graphPane.compare.col.ratio")}</th>
                    <th style={CMP_TH_MID}>{t("graphPane.compare.col.carbon")}</th>
                    <th style={CMP_TH_RIGHT}>{t("graphPane.compare.col.delta")}</th>
                  </tr>
                </thead>
                <tbody>
                  {designOptions.map((opt, idx) => {
                    const baseFloor = designOptions[0]?.metrics.floorAreaM2 ?? 0;
                    const floor = opt.metrics.floorAreaM2 ?? 0;
                    const env = opt.metrics.envelopeAreaM2 ?? 0;
                    const ratio = opt.metrics.facadeToFloorRatio ?? 0;
                    const carbon = opt.metrics.embodiedCarbonKg ?? 0;
                    const delta = floor - baseFloor;
                    const deltaColor =
                      idx === 0
                        ? "var(--text-dim)"
                        : delta > 0
                          ? "#4ade80"
                          : delta < 0
                            ? "#f87171"
                            : "var(--text-dim)";
                    const deltaStyle: React.CSSProperties = {
                      padding: "2px 0 2px 6px",
                      color: deltaColor,
                    };
                    return (
                      <tr key={opt.id} style={{ borderBottom: "1px solid rgba(148,163,184,0.12)" }}>
                        <td style={CMP_TD_LEFT}>{opt.name}</td>
                        <td style={CMP_TD_MID}>{opt.metrics.entities}</td>
                        <td style={CMP_TD_MID}>{floor.toFixed(1)}</td>
                        <td style={CMP_TD_MID}>{env.toFixed(1)}</td>
                        <td style={CMP_TD_MID}>{ratio.toFixed(2)}</td>
                        <td style={CMP_TD_MID}>{Math.round(carbon)}</td>
                        <td style={deltaStyle}>
                          {idx === 0 ? "—" : (delta >= 0 ? "+" : "") + delta.toFixed(1)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {/* Compact AI Rig Popover */}
          {aiRigOpen && (
            <div
              data-testid="graph-ai-rig-popover"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                padding: "5px 8px",
                borderBottom: "1px solid var(--accent)",
                background: "color-mix(in srgb, var(--accent) 8%, var(--bg-panel))",
                flex: "0 0 auto",
              }}
            >
              <input
                type="text"
                autoFocus
                value={aiRigPrompt}
                placeholder={t("graphPane.aiRig.placeholder")}
                onChange={(e) => setAiRigPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && aiRigPrompt.trim()) {
                    setAskDraft(drawing, t("graphPane.aiRig.prompt", { desc: aiRigPrompt.trim() }));
                    requestAskFocus(drawing);
                    bus.emit("panel:show", "assistant");
                    setAiRigOpen(false);
                    setAiRigPrompt("");
                  } else if (e.key === "Escape") {
                    setAiRigOpen(false);
                  }
                }}
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: 24,
                  padding: "2px 6px",
                  borderRadius: 3,
                  border: "1px solid var(--border)",
                  background: "var(--bg)",
                  color: "var(--text)",
                  font: "11px system-ui, sans-serif",
                }}
              />
              <button
                type="button"
                onClick={() => {
                  if (!aiRigPrompt.trim()) return;
                  setAskDraft(drawing, t("graphPane.aiRig.prompt", { desc: aiRigPrompt.trim() }));
                  requestAskFocus(drawing);
                  bus.emit("panel:show", "assistant");
                  setAiRigOpen(false);
                  setAiRigPrompt("");
                }}
                style={{
                  height: 24,
                  padding: "0 8px",
                  borderRadius: 3,
                  border: "1px solid var(--accent)",
                  background: "color-mix(in srgb, var(--accent) 20%, transparent)",
                  color: "var(--accent)",
                  font: "11px system-ui, sans-serif",
                  cursor: "pointer",
                }}
              >
                {t("graphPane.aiRig.send")}
              </button>
              <button
                type="button"
                onClick={() => setAiRigOpen(false)}
                style={{
                  border: "none",
                  background: "transparent",
                  color: "var(--text-dim)",
                  cursor: "pointer",
                }}
              >
                ×
              </button>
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
                if (!onInput) {
                  if (!h && e.currentTarget) {
                    const rect = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
                    setQuickAdd({
                      screen: { x: e.clientX - rect.left, y: e.clientY - rect.top },
                      query: "",
                      index: 0,
                      graphAt: where(e, e.currentTarget as HTMLCanvasElement),
                      fromSocket: from,
                    });
                  }
                  return;
                }
                void runGesture(session, nodeConnectCommand, [
                  `${from.node}.${from.socket}`,
                  `${onInput.node}.${onInput.socket}`,
                ]).catch(() => {});
              }}
              onPointerLeave={() => {
                setOver(null);
                setHoverWire(null);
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

            {/* Interactive minimap for graphs with 5+ nodes */}
            {graph.nodes.length >= 5 && (() => {
              const layout = layoutGraph(graph);
              const bounds = graphBounds(layout);
              if (!bounds) return null;
              const mmW = 132;
              const mmH = 82;
              const pad = 28;
              const bw = Math.max(1, bounds.maxX - bounds.minX + pad * 2);
              const bh = Math.max(1, bounds.maxY - bounds.minY + pad * 2);
              const scale = Math.min(mmW / bw, mmH / bh);
              const ox = (mmW - bw * scale) / 2 - (bounds.minX - pad) * scale;
              const oy = (mmH - bh * scale) / 2 - (bounds.minY - pad) * scale;
              const cv = ref.current;
              const vw = cv ? cv.clientWidth / zoom : 600;
              const vh = cv ? cv.clientHeight / zoom : 400;
              const vx = -pan.x / zoom;
              const vy = -pan.y / zoom;
              return (
                <svg
                  data-testid="graph-minimap"
                  data-graph-popover
                  width={mmW}
                  height={mmH}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const gx = (e.clientX - rect.left - ox) / scale;
                    const gy = (e.clientY - rect.top - oy) / scale;
                    if (!cv) return;
                    setPan({
                      x: cv.clientWidth / 2 - gx * zoom,
                      y: cv.clientHeight / 2 - gy * zoom,
                    });
                  }}
                  style={{
                    position: "absolute",
                    right: 10,
                    bottom: 10,
                    borderRadius: 5,
                    border: "1px solid var(--border, #2a2d33)",
                    background: "rgba(18, 20, 26, 0.86)",
                    boxShadow: "0 4px 12px rgba(0,0,0,0.32)",
                    cursor: "pointer",
                  }}
                >
                  {graph.nodes.map((n) => {
                    const pl = layout.get(n.id);
                    if (!pl) return null;
                    return (
                      <rect
                        key={n.id}
                        x={pl.x * scale + ox}
                        y={pl.y * scale + oy}
                        width={Math.max(4, BOX_W * scale)}
                        height={Math.max(3, pl.h * scale)}
                        rx={1}
                        fill={n.locked ? "#a78bfa" : "#64748b"}
                        opacity={0.85}
                      />
                    );
                  })}
                  <rect
                    x={vx * scale + ox}
                    y={vy * scale + oy}
                    width={Math.max(6, vw * scale)}
                    height={Math.max(4, vh * scale)}
                    fill="rgba(167,139,250,0.08)"
                    stroke="#a78bfa"
                    strokeWidth={1}
                  />
                </svg>
              );
            })()}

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
                        const g = drawing.nodeGraph();
                        const nextNodes = g.nodes.map((node) => {
                          if (node.id !== id) return node;
                          if (node.locked) {
                            const { locked: _drop, ...rest } = node;
                            return rest;
                          }
                          return { ...node, locked: true };
                        });
                        const nextGraph: NodeGraph = { nodes: nextNodes, wires: g.wires };
                        void runGesture(session, nodeTextCommand, [printGraph(nextGraph)]).catch(() => {});
                      }}
                    >
                      {drawing.nodeGraph().nodes.find((n) => n.id === contextMenu.nodeId)?.locked
                        ? t("graphPane.node.unlockAi")
                        : t("graphPane.node.lockAi")}
                    </button>
                    {(() => {
                      const targetNode = drawing.nodeGraph().nodes.find((n) => n.id === contextMenu.nodeId);
                      const grp = targetNode?.group;
                      const groupNodes = grp ? drawing.nodeGraph().nodes.filter((n) => n.group === grp) : [];
                      const allGroupLocked = groupNodes.length > 0 && groupNodes.every((n) => n.locked);
                      return (
                        <>
                          <button
                            type="button"
                            style={menuItemStyle}
                            onClick={() => {
                              const id = contextMenu.nodeId;
                              setContextMenu(null);
                              const g = drawing.nodeGraph();
                              const curNode = g.nodes.find((n) => n.id === id);
                              if (!curNode) return;
                              if (curNode.group) {
                                const nextNodes = g.nodes.map((node) => {
                                  if (node.id !== id) return node;
                                  const { group: _drop, ...rest } = node;
                                  return rest;
                                });
                                void runGesture(session, nodeTextCommand, [printGraph({ nodes: nextNodes, wires: g.wires })]).catch(() => {});
                              } else {
                                const existingGroups = new Set(g.nodes.map((n) => n.group).filter(Boolean));
                                let idx = 1;
                                while (existingGroups.has(`Group${idx}`)) idx++;
                                const nextName = `Group${idx}`;
                                const nextNodes = g.nodes.map((node) =>
                                  node.id === id ? { ...node, group: nextName } : node,
                                );
                                void runGesture(session, nodeTextCommand, [printGraph({ nodes: nextNodes, wires: g.wires })]).catch(() => {});
                              }
                            }}
                          >
                            {grp ? t("graphPane.group.remove") : t("graphPane.group.add")}
                          </button>
                          {grp && (
                            <>
                              <button
                                type="button"
                                style={menuItemStyle}
                                onClick={() => {
                                  setContextMenu(null);
                                  const nextName = window.prompt(t("graphPane.group.rename"), grp)?.trim();
                                  if (!nextName || nextName === grp) return;
                                  const g = drawing.nodeGraph();
                                  const nextNodes = g.nodes.map((node) =>
                                    node.group === grp ? { ...node, group: nextName } : node,
                                  );
                                  void runGesture(session, nodeTextCommand, [printGraph({ nodes: nextNodes, wires: g.wires })]).catch(() => {});
                                }}
                              >
                                {t("graphPane.group.rename")}
                              </button>
                              <button
                                type="button"
                                style={menuItemStyle}
                                onClick={() => {
                                  setContextMenu(null);
                                  const g = drawing.nodeGraph();
                                  const nextNodes = g.nodes.map((node) => {
                                    if (node.group !== grp) return node;
                                    if (allGroupLocked) {
                                      const { locked: _drop, ...rest } = node;
                                      return rest;
                                    }
                                    return { ...node, locked: true };
                                  });
                                  void runGesture(session, nodeTextCommand, [printGraph({ nodes: nextNodes, wires: g.wires })]).catch(() => {});
                                }}
                              >
                                {allGroupLocked
                                  ? t("graphPane.group.unlockAi", { group: grp })
                                  : t("graphPane.group.lockAi", { group: grp })}
                              </button>
                            </>
                          )}
                        </>
                      );
                    })()}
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
                      if (chosen) commitQuickAdd(chosen.type);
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
                      onClick={() => commitQuickAdd(d.type)}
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

          {/* Multi-selection floating action pill */}
          {selectedIds.length >= 2 && (
            <div
              data-testid="graph-multi-select-bar"
              style={{
                flex: "0 0 auto",
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "5px 10px",
                borderTop: "1px solid var(--border, #2a2d33)",
                background: "var(--bg-panel)",
                font: "11.5px system-ui, sans-serif",
              }}
            >
              <span style={{ color: "var(--text-dim)" }}>
                {t("graphPane.multi.count", { count: String(selectedIds.length) })}
              </span>
              <button
                type="button"
                className="btn"
                style={{ fontSize: 11, padding: "2px 8px" }}
                onClick={() => {
                  const g = drawing.nodeGraph();
                  const selSet = new Set(selectedIds);
                  const existingGroups = new Set(g.nodes.map((n) => n.group).filter(Boolean));
                  let idx = 1;
                  while (existingGroups.has(`Group${idx}`)) idx++;
                  const nextName = `Group${idx}`;
                  const nextNodes = g.nodes.map((node) =>
                    selSet.has(node.id) ? { ...node, group: nextName } : node,
                  );
                  void runGesture(session, nodeTextCommand, [printGraph({ nodes: nextNodes, wires: g.wires })]).catch(() => {});
                }}
              >
                {t("graphPane.group.selected")}
              </button>
              <button
                type="button"
                className="btn"
                style={{ fontSize: 11, padding: "2px 8px" }}
                onClick={() => {
                  const g = drawing.nodeGraph();
                  const selSet = new Set(selectedIds);
                  const nextNodes = g.nodes.map((node) =>
                    selSet.has(node.id) ? { ...node, locked: true } : node,
                  );
                  void runGesture(session, nodeTextCommand, [printGraph({ nodes: nextNodes, wires: g.wires })]).catch(() => {});
                }}
              >
                {t("graphPane.node.lockSelectedAi")}
              </button>
            </div>
          )}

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
