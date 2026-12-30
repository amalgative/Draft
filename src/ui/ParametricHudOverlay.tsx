import { useEffect, useRef, useState } from "react";
import { t } from "../i18n/t";
import type { Drawing } from "../engine/scene/drawing";
import type { CommandSession } from "../commands/session";
import { drawNodeIdOfEntity, traceUpstreamControls } from "../engine/graph/parametricRig";
import { nodeSetCommand } from "../commands/graph/nodeCommands";
import { runGesture } from "../commands/gesture";
import { bus } from "../ipc/bus";

export interface ParametricHudOverlayProps {
  readonly drawing: Drawing;
  readonly session: CommandSession;
  /** Offset from the right viewport edge (e.g. `132` in 3D to clear the ViewCube). */
  readonly rightOffset?: number;
  readonly topOffset?: number;
}

/**
 * Compact floating top-right HUD shown when one or more graph-generated entities
 * (`generatedBy: "node:<drawId>"`) are selected. Surfaces upstream `number` sliders
 * and `point` X/Y controls directly on the canvas.
 */
export function ParametricHudOverlay({
  drawing,
  session,
  rightOffset = 12,
  topOffset = 12,
}: ParametricHudOverlayProps) {
  const [, setTick] = useState(0);
  const parentRef = useRef<HTMLElement | null>(null);
  const [parentWidth, setParentWidth] = useState(9999);
  const [hudNode, setHudNode] = useState<HTMLDivElement | null>(null);

  useEffect(() => drawing.subscribe(() => setTick((v) => v + 1)), [drawing]);
  useEffect(() => {
    const parent = hudNode?.parentElement ?? null;
    parentRef.current = parent;
    if (!parent || typeof ResizeObserver === "undefined") return;
    setParentWidth(parent.clientWidth || 9999);
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (typeof w === "number" && w > 0) setParentWidth(w);
    });
    ro.observe(parent);
    return () => ro.disconnect();
  }, [hudNode]);

  const drawIds = new Set<string>();
  for (const id of drawing.selected) {
    const drawId = drawNodeIdOfEntity(drawing.get(id));
    if (drawId) drawIds.add(drawId);
  }
  if (drawIds.size === 0) return null;

  const graph = drawing.nodeGraph();
  if (graph.nodes.length === 0) return null;

  const seenNumbers = new Set<string>();
  const seenPoints = new Set<string>();
  const numbers: ReturnType<typeof traceUpstreamControls>["numbers"][number][] = [];
  const points: ReturnType<typeof traceUpstreamControls>["points"][number][] = [];

  for (const drawId of drawIds) {
    const traced = traceUpstreamControls(graph, drawId);
    for (const n of traced.numbers) {
      if (seenNumbers.has(n.id)) continue;
      seenNumbers.add(n.id);
      numbers.push(n);
    }
    for (const p of traced.points) {
      if (seenPoints.has(p.pointNodeId)) continue;
      seenPoints.add(p.pointNodeId);
      points.push(p);
    }
  }

  if (numbers.length === 0 && points.length === 0) return null;

  const setNumberNode = (nodeId: string, nextVal: number) => {
    if (!Number.isFinite(nextVal)) return;
    void runGesture(session, nodeSetCommand, [nodeId, "value", String(nextVal)]).catch(() => {});
  };

  const tooNarrow = parentWidth < 260;
  const effectiveRight = rightOffset > 40 && parentWidth < 380 ? 8 : rightOffset;
  const effectiveTop = rightOffset > 40 && parentWidth < 380 ? 156 : topOffset;

  return (
    <div
      ref={setHudNode}
      data-testid="parametric-hud-overlay"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      style={{
        position: "absolute",
        top: effectiveTop,
        right: effectiveRight,
        width: 224,
        maxWidth: "calc(100% - 16px)",
        maxHeight: 280,
        overflowY: "auto",
        padding: "7px 9px",
        borderRadius: 6,
        background: "var(--hud-bg, rgba(20, 22, 26, 0.92))",
        border: "1px solid var(--accent, #a78bfa)",
        boxShadow: "var(--hud-shadow, 0 6px 20px rgba(0,0,0,0.35))",
        color: "var(--hud-text, var(--text, #e8eaed))",
        font: '11px "IBM Plex Mono", ui-monospace, monospace',
        zIndex: 25,
        display: tooNarrow ? "none" : "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span
          aria-hidden="true"
          style={{
            width: 8,
            height: 8,
            transform: "rotate(45deg)",
            background: "#a78bfa",
            flexShrink: 0,
          }}
        />
        <span
          style={{
            flex: 1,
            fontFamily: "system-ui, sans-serif",
            fontWeight: 600,
            fontSize: 11,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {t("paramHud.title")}
        </span>
        <button
          type="button"
          data-testid="parametric-hud-open-graph"
          onClick={() => bus.emit("panel:show", "nodegraph")}
          style={{
            padding: "1px 6px",
            borderRadius: 3,
            border: "1px solid var(--accent, #a78bfa)",
            background: "color-mix(in srgb, var(--accent, #a78bfa) 16%, transparent)",
            color: "var(--accent, #a78bfa)",
            font: "10px system-ui, sans-serif",
            cursor: "pointer",
          }}
        >
          {t("paramHud.btn.graph")}
        </button>
      </div>

      {numbers.map((ctrl) => (
        <div key={ctrl.id} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ color: "var(--text-dim, #9aa0a6)", fontSize: 10, flex: 1 }}>
              {ctrl.id}
              {ctrl.locked ? " 🔒" : ""}
            </span>
            <input
              type="number"
              aria-label={ctrl.id}
              disabled={ctrl.locked}
              value={ctrl.value}
              step={ctrl.step}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) setNumberNode(ctrl.id, v);
              }}
              style={{
                width: 68,
                padding: "1px 4px",
                borderRadius: 3,
                border: "1px solid var(--border, #2a2d33)",
                background: "var(--bg, #14161a)",
                color: "var(--text, #e8eaed)",
                font: "10.5px ui-monospace, monospace",
                textAlign: "right",
              }}
            />
          </div>
          <input
            type="range"
            aria-label={[ctrl.id, "slider"].join(" ")}
            disabled={ctrl.locked}
            min={Math.min(ctrl.min, ctrl.value)}
            max={Math.max(ctrl.max, ctrl.value)}
            step={ctrl.step}
            value={ctrl.value}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v)) setNumberNode(ctrl.id, v);
            }}
            style={{ width: "100%", accentColor: "#a78bfa", cursor: ctrl.locked ? "not-allowed" : "pointer" }}
          />
        </div>
      ))}

      {points.map((ptCtrl) => (
        <div key={ptCtrl.pointNodeId} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={{ color: "#c4b5fd", fontSize: 10 }}>
            {["◆", ptCtrl.pointNodeId].join(" ")}
            {ptCtrl.locked ? " 🔒" : ""}
          </span>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 3, fontSize: 10 }}>
              <span style={{ color: "var(--text-dim, #9aa0a6)" }}>X</span>
              <input
                type="number"
                disabled={ptCtrl.locked}
                value={ptCtrl.x}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v)) setNumberNode(ptCtrl.xNodeId, v);
                }}
                style={{
                  width: "100%",
                  minWidth: 0,
                  padding: "1px 3px",
                  borderRadius: 3,
                  border: "1px solid var(--border, #2a2d33)",
                  background: "var(--bg, #14161a)",
                  color: "var(--text, #e8eaed)",
                  font: "10.5px ui-monospace, monospace",
                  textAlign: "right",
                }}
              />
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 3, fontSize: 10 }}>
              <span style={{ color: "var(--text-dim, #9aa0a6)" }}>Y</span>
              <input
                type="number"
                disabled={ptCtrl.locked}
                value={ptCtrl.y}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v)) setNumberNode(ptCtrl.yNodeId, v);
                }}
                style={{
                  width: "100%",
                  minWidth: 0,
                  padding: "1px 3px",
                  borderRadius: 3,
                  border: "1px solid var(--border, #2a2d33)",
                  background: "var(--bg, #14161a)",
                  color: "var(--text, #e8eaed)",
                  font: "10.5px ui-monospace, monospace",
                  textAlign: "right",
                }}
              />
            </label>
          </div>
        </div>
      ))}
    </div>
  );
}
