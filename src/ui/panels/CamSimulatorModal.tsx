import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { useModalFocus } from "../common/modalFocus";
import { ModalPortal } from "../common/ModalPortal";
import { Select } from "../common/Select";
import { sampleCamSimulation, stockRectOf, type CamSimTimeline } from "../../engine/cam/camSimulation";
import { setCamPreview } from "../../engine/cam/camPreviewStore";
import { buildStockHeightmap, renderHeightmapIso2D } from "../../engine/cam/heightmapSim";
import { analyzeCamStock } from "../../engine/cam/stockAnalysis";
import type { GcodeBackplotReport } from "../../engine/cam/gcodeBackplot";

export interface CamSimulatorModalProps {
  readonly open: boolean;
  readonly timeline: CamSimTimeline | null;
  readonly backplotReport?: GcodeBackplotReport | null;
  readonly onExportGcode: () => void;
  readonly onClose: () => void;
  readonly onToggleCustomTab?: (opId: string, fraction: number) => void;
  readonly onSetStartFraction?: (opId: string, fraction: number) => void;
}

const SPEED_OPTIONS = ["1", "2", "5", "10", "25"] as const;

export function CamSimulatorModal({
  open,
  timeline,
  backplotReport,
  onExportGcode,
  onClose,
  onToggleCustomTab,
  onSetStartFraction,
}: CamSimulatorModalProps) {
  useLanguage();
  const [progress, setProgress] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState("5");
  const [viewMode, setViewMode] = useState<"2d" | "3d" | "split">("2d");
  const [showInView3d, setShowInView3d] = useState(false);
  const [canvasTool, setCanvasTool] = useState<"inspect" | "tab" | "start">("inspect");
  const [yawDeg, setYawDeg] = useState(-35);
  const [pitchDeg, setPitchDeg] = useState(38);
  const dragRef = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const canvas3dRef = useRef<HTMLCanvasElement>(null);
  useModalFocus(modalRef, { open });

  useEffect(() => {
    if (open) {
      setProgress(0);
      setPlaying(false);
    }
  }, [open, timeline]);

  // Animation loop
  useEffect(() => {
    if (!open || !playing || !timeline || timeline.totalSec <= 0) return;
    let rafId = 0;
    let lastTs = performance.now();
    const mult = Math.max(0.5, Number(speed) || 5);
    const tick = (now: number) => {
      const dtSec = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      setProgress((prev) => {
        const next = prev + (dtSec * mult) / timeline.totalSec;
        if (next >= 1) {
          setPlaying(false);
          return 1;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [open, playing, speed, timeline]);

  const snap = useMemo(
    () => (timeline ? sampleCamSimulation(timeline, progress) : null),
    [timeline, progress],
  );
  const analysis = useMemo(
    () => (timeline ? analyzeCamStock(timeline, progress, { maxGrid: 64 }) : null),
    [timeline, progress],
  );

  // Sync main 2D canvas preview overlay while open
  useEffect(() => {
    if (!open || !timeline) return;
    setCamPreview({
      paths: [],
      rapids: [],
      leadIns: [],
      tabs: [],
      mode: "profile",
      simulation: { timeline, progress },
      show3dStock: showInView3d,
    });
  }, [open, timeline, progress, showInView3d]);

  // Draw 2D milled-kerf swath or 3D isometric stock heightmap
  useEffect(() => {
    if (!open || !timeline || !snap) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const cssW = 640;
    const cssH = 360;
    const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
    canvas.width = cssW * dpr;
    canvas.height = cssH * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (viewMode === "3d") {
      const hm = buildStockHeightmap(timeline, progress, { maxGrid: 64 });
      renderHeightmapIso2D(ctx, hm, cssW, cssH, yawDeg, pitchDeg);
      return;
    }
    if (viewMode === "split") {
      const c3d = canvas3dRef.current;
      const ctx3d = c3d?.getContext("2d");
      if (c3d && ctx3d) {
        c3d.width = cssW * dpr;
        c3d.height = cssH * dpr;
        ctx3d.setTransform(dpr, 0, 0, dpr, 0, 0);
        const hm = buildStockHeightmap(timeline, progress, { maxGrid: 48 });
        renderHeightmapIso2D(ctx3d, hm, cssW, cssH, yawDeg, pitchDeg);
      }
    }

    ctx.fillStyle = "#11151d";
    ctx.fillRect(0, 0, cssW, cssH);

    const zBarW = 54;
    const pad = 28;
    const plotW = cssW - zBarW - pad * 2;
    const plotH = cssH - pad * 2;
    const bw = Math.max(1, timeline.bounds.maxX - timeline.bounds.minX);
    const bh = Math.max(1, timeline.bounds.maxY - timeline.bounds.minY);
    const scale = Math.min(plotW / bw, plotH / bh);
    const offX = pad + (plotW - bw * scale) / 2;
    const offY = pad + (plotH - bh * scale) / 2;
    const sx = (wx: number) => offX + (wx - timeline.bounds.minX) * scale;
    const sy = (wy: number) => offY + (timeline.bounds.maxY - wy) * scale;

    // Stock plate
    const sRect = stockRectOf(timeline.stock);
    ctx.fillStyle = "#1c2330";
    ctx.strokeStyle = "#64748b";
    ctx.lineWidth = 1.2;
    const rx = sx(sRect.minX);
    const ry = sy(sRect.maxY);
    const rw = (sRect.maxX - sRect.minX) * scale;
    const rh = (sRect.maxY - sRect.minY) * scale;
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeRect(rx, ry, rw, rh);

    // Faint unmilled toolpath preview
    ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const seg of timeline.segments) {
      if (seg.kind !== "cut") continue;
      ctx.moveTo(sx(seg.from.x), sy(seg.from.y));
      ctx.lineTo(sx(seg.to.x), sy(seg.to.y));
    }
    ctx.stroke();

    // Progressive milled-kerf swath
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const drawSeg = (segIdx: number, endPt?: { x: number; y: number }) => {
      const seg = timeline.segments[segIdx];
      if (!seg) return;
      const to = endPt ?? seg.to;
      if (seg.kind === "rapid") {
        ctx.strokeStyle = "rgba(245, 158, 11, 0.45)";
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(sx(seg.from.x), sy(seg.from.y));
        ctx.lineTo(sx(to.x), sy(to.y));
        ctx.stroke();
        ctx.setLineDash([]);
        return;
      }
      if (seg.kind === "cut") {
        const depthFrac = seg.passIndex / Math.max(1, seg.passCount);
        const alpha = (0.35 + 0.55 * depthFrac).toFixed(2);
        ctx.strokeStyle = `rgba(139, 92, 246, ${alpha})`;
        ctx.lineWidth = Math.max(2, seg.toolDiameter * scale);
        ctx.beginPath();
        ctx.moveTo(sx(seg.from.x), sy(seg.from.y));
        ctx.lineTo(sx(to.x), sy(to.y));
        ctx.stroke();
      }
    };

    for (let i = 0; i <= snap.completedIndex; i++) drawSeg(i);
    if (snap.partialEnd) drawSeg(snap.completedIndex + 1, snap.partialEnd);

    // Live cutter ring
    const cx = sx(snap.x);
    const cy = sy(snap.y);
    const cr = Math.max(4, (snap.toolDiameter / 2) * scale);
    ctx.strokeStyle = "#f43f5e";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, cr, 0, Math.PI * 2);
    ctx.moveTo(cx - cr - 4, cy);
    ctx.lineTo(cx + cr + 4, cy);
    ctx.moveTo(cx, cy - cr - 4);
    ctx.lineTo(cx, cy + cr + 4);
    ctx.stroke();

    // Red collision indicator rings on 2D kerf canvas
    if (analysis && analysis.collisions.length > 0) {
      ctx.strokeStyle = "#ef4444";
      ctx.fillStyle = "rgba(239, 68, 68, 0.25)";
      ctx.lineWidth = 2;
      for (const col of analysis.collisions) {
        const mx = sx(col.point.x);
        const my = sy(col.point.y);
        ctx.beginPath();
        ctx.arc(mx, my, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Right-hand Z-Pass Depth Bar
    const barX = cssW - zBarW + 10;
    const barY = pad;
    const barH = plotH;
    const barW = 20;
    const zTop = 5;
    const zBot = -Math.max(1, timeline.stock.thickness);
    const zy = (z: number) => barY + ((zTop - Math.max(zBot, Math.min(zTop, z))) / (zTop - zBot)) * barH;

    // Stock slab region on Z bar
    ctx.fillStyle = "#263042";
    ctx.fillRect(barX, zy(0), barW, Math.max(2, zy(zBot) - zy(0)));
    ctx.strokeStyle = "#64748b";
    ctx.lineWidth = 1;
    ctx.strokeRect(barX, barY, barW, barH);

    // Z=0 surface line
    ctx.strokeStyle = "#38bdf8";
    ctx.beginPath();
    ctx.moveTo(barX - 4, zy(0));
    ctx.lineTo(barX + barW + 4, zy(0));
    ctx.stroke();

    // Live Z cutter indicator
    const curZy = zy(snap.z);
    ctx.fillStyle = snap.z <= 0 ? "#a78bfa" : "#f59e0b";
    ctx.fillRect(barX - 3, curZy - 3, barW + 6, 6);

    // Overlay G-code backplot issue segments (out-of-bounds / spoilboard / rapid gouge)
    if (backplotReport && backplotReport.issues.length > 0 && backplotReport.segments.length > 0) {
      const zBarW = 54;
      const pad = 28;
      const plotW = cssW - zBarW - pad * 2;
      const plotH = cssH - pad * 2;
      const bw = Math.max(1, timeline.bounds.maxX - timeline.bounds.minX);
      const bh = Math.max(1, timeline.bounds.maxY - timeline.bounds.minY);
      const scale = Math.min(plotW / bw, plotH / bh);
      const offX = pad + (plotW - bw * scale) / 2;
      const offY = pad + (plotH - bh * scale) / 2;
      const badLines = new Set(backplotReport.issues.map((i) => i.line));
      ctx.save();
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 2.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      for (const seg of backplotReport.segments) {
        if (!badLines.has(seg.line)) continue;
        ctx.moveTo(offX + (seg.x0 - timeline.bounds.minX) * scale, offY + (timeline.bounds.maxY - seg.y0) * scale);
        ctx.lineTo(offX + (seg.x1 - timeline.bounds.minX) * scale, offY + (timeline.bounds.maxY - seg.y1) * scale);
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = "#cbd5e1";
    ctx.font = "10px monospace";
    ctx.fillText("Z0", barX + barW + 5, zy(0) + 3);
    ctx.fillText(String(zBot), barX + barW + 3, zy(zBot) + 3);
  }, [open, timeline, snap, analysis, backplotReport, viewMode, progress, yawDeg, pitchDeg]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (viewMode !== "2d" || canvasTool === "inspect" || !timeline) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 640;
    const py = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 360;
    const zBarW = 54;
    const pad = 28;
    const plotW = 640 - zBarW - pad * 2;
    const plotH = 360 - pad * 2;
    const bw = Math.max(1, timeline.bounds.maxX - timeline.bounds.minX);
    const bh = Math.max(1, timeline.bounds.maxY - timeline.bounds.minY);
    const scale = Math.min(plotW / bw, plotH / bh);
    const offX = pad + (plotW - bw * scale) / 2;
    const offY = pad + (plotH - bh * scale) / 2;
    const wx = timeline.bounds.minX + (px - offX) / scale;
    const wy = timeline.bounds.maxY - (py - offY) / scale;

    const cuts = timeline.segments.filter((s) => s.kind === "cut");
    if (cuts.length === 0) return;
    let bestIdx = 0;
    let bestDist = Infinity;
    cuts.forEach((seg, idx) => {
      const mx = (seg.from.x + seg.to.x) * 0.5;
      const my = (seg.from.y + seg.to.y) * 0.5;
      const d = Math.hypot(wx - mx, wy - my);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });
    const hit = cuts[bestIdx]!;
    const frac = Math.max(0, Math.min(0.999, bestIdx / cuts.length));
    if (canvasTool === "tab") onToggleCustomTab?.(hit.opId, frac);
    else if (canvasTool === "start") onSetStartFraction?.(hit.opId, frac);
  };

  if (!open || !timeline || !snap) return null;

  return (
    <ModalPortal onEscape={onClose}>
    <div
      ref={modalRef}
      className="titleblock-modal-backdrop"
      data-testid="cam-simulator-modal"
      role="dialog"
      aria-modal="true"
      aria-label={t("camSim.title")}
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.65)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 720,
          maxWidth: "95vw",
          maxHeight: "92vh",
          overflowY: "auto",
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: 6,
          boxShadow: "0 18px 48px rgba(0,0,0,0.5)",
          display: "flex",
          flexDirection: "column",
          gap: 10,
          padding: 14,
          color: "var(--text)",
          fontSize: 12,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <strong style={{ fontSize: 13.5 }}>{t("camSim.title")}</strong>
          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" style={btnStyle} onClick={onExportGcode}>
              {t("camSim.exportGcode")}
            </button>
            <button type="button" style={btnStyle} onClick={onClose}>
              {t("camSim.close")}
            </button>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
          <div data-testid="cam-sim-view-mode" style={{ display: "flex", gap: 4 }}>
            <button
              type="button"
              aria-pressed={viewMode === "2d"}
              style={{ ...btnStyle, borderColor: viewMode === "2d" ? "var(--accent)" : "var(--border)" }}
              onClick={() => setViewMode("2d")}
            >
              {t("camSim.view2d")}
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "3d"}
              style={{ ...btnStyle, borderColor: viewMode === "3d" ? "var(--accent)" : "var(--border)" }}
              onClick={() => setViewMode("3d")}
            >
              {t("camSim.view3d")}
            </button>
            <button
              type="button"
              data-testid="cam-sim-split-btn"
              aria-pressed={viewMode === "split"}
              style={{ ...btnStyle, borderColor: viewMode === "split" ? "var(--accent)" : "var(--border)" }}
              onClick={() => setViewMode("split")}
            >
              {t("camSim.viewSplit")}
            </button>
          </div>
          {(viewMode === "2d" || viewMode === "split") && (onToggleCustomTab || onSetStartFraction) && (
            <div style={{ display: "flex", gap: 4 }}>
              <button
                type="button"
                aria-pressed={canvasTool === "inspect"}
                style={{ ...btnStyle, borderColor: canvasTool === "inspect" ? "var(--accent)" : "var(--border)" }}
                onClick={() => setCanvasTool("inspect")}
              >
                {t("camSim.toolInspect")}
              </button>
              <button
                type="button"
                aria-pressed={canvasTool === "tab"}
                style={{ ...btnStyle, borderColor: canvasTool === "tab" ? "var(--accent)" : "var(--border)" }}
                onClick={() => setCanvasTool("tab")}
              >
                {t("camSim.toolTab")}
              </button>
              <button
                type="button"
                aria-pressed={canvasTool === "start"}
                style={{ ...btnStyle, borderColor: canvasTool === "start" ? "var(--accent)" : "var(--border)" }}
                onClick={() => setCanvasTool("start")}
              >
                {t("camSim.toolStart")}
              </button>
            </div>
          )}
          <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={showInView3d}
              onChange={(e) => setShowInView3d(e.target.checked)}
            />
            {t("camSim.showInView3d")}
          </label>
        </div>

        <div
          style={{
            display: viewMode === "split" ? "grid" : "flex",
            gridTemplateColumns: viewMode === "split" ? "1fr 1fr" : undefined,
            gap: 8,
            justifyContent: "center",
          }}
        >
          <canvas
            ref={canvasRef}
            onClick={handleCanvasClick}
            onPointerDown={(e) => {
              if (viewMode !== "3d") return;
              dragRef.current = { x: e.clientX, y: e.clientY, yaw: yawDeg, pitch: pitchDeg };
            }}
            onPointerMove={(e) => {
              if (viewMode !== "3d" || !dragRef.current) return;
              setYawDeg(dragRef.current.yaw + (e.clientX - dragRef.current.x) * 0.5);
              setPitchDeg(Math.max(12, Math.min(78, dragRef.current.pitch + (e.clientY - dragRef.current.y) * 0.4)));
            }}
            onPointerUp={() => {
              dragRef.current = null;
            }}
            onPointerLeave={() => {
              dragRef.current = null;
            }}
            style={{
              width: "100%",
              maxWidth: viewMode === "split" ? undefined : 640,
              height: "auto",
              aspectRatio: "640 / 360",
              borderRadius: 4,
              border: "1px solid var(--border)",
              alignSelf: "center",
              display: "block",
              cursor: viewMode === "3d" ? "grab" : canvasTool === "inspect" ? "default" : "crosshair",
            }}
          />
          {viewMode === "split" && (
            <canvas
              ref={canvas3dRef}
              data-testid="cam-sim-split-3d-canvas"
              onPointerDown={(e) => {
                dragRef.current = { x: e.clientX, y: e.clientY, yaw: yawDeg, pitch: pitchDeg };
              }}
              onPointerMove={(e) => {
                if (!dragRef.current) return;
                setYawDeg(dragRef.current.yaw + (e.clientX - dragRef.current.x) * 0.5);
                setPitchDeg(Math.max(12, Math.min(78, dragRef.current.pitch + (e.clientY - dragRef.current.y) * 0.4)));
              }}
              onPointerUp={() => {
                dragRef.current = null;
              }}
              onPointerLeave={() => {
                dragRef.current = null;
              }}
              style={{
                width: "100%",
                height: "auto",
                aspectRatio: "640 / 360",
                borderRadius: 4,
                border: "1px solid var(--border)",
                display: "block",
                cursor: "grab",
              }}
            />
          )}
        </div>

        {/* Live DRO Strip */}
        <div
          data-testid="cam-sim-dro"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
            gap: 6,
            padding: 8,
            borderRadius: 4,
            border: "1px solid var(--border)",
            background: "var(--bg)",
            fontSize: 11,
            fontFamily: "monospace",
          }}
        >
          <span>X: {snap.x.toFixed(1)}</span>
          <span>Y: {snap.y.toFixed(1)}</span>
          <span>Z: {snap.z.toFixed(2)}</span>
          <span>
            {t("camSim.pass")}: {snap.passIndex}/{snap.passCount}
          </span>
          <span>{snap.opName}</span>
          <span>{snap.moveKind}</span>
          <span>
            {snap.elapsedSec.toFixed(1)}s / {timeline.totalSec.toFixed(1)}s
          </span>
          <span>
            {t("camSim.depth")}: {timeline.stock.thickness}
          </span>
        </div>

        {/* Stock & Collision Diagnostics Strip */}
        {analysis && (
          <div
            data-testid="cam-sim-diagnostics"
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 6,
              padding: "6px 8px",
              borderRadius: 4,
              border: `1px solid ${analysis.collisions.length > 0 ? "#ef4444" : "var(--border)"}`,
              background: "var(--bg)",
              fontSize: 11,
            }}
          >
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
              <span>
                {t("camSim.diag.removed")}:{" "}
                <strong>
                  {analysis.metrics.removedVolumeCm3.toFixed(1)} cm³ ({analysis.metrics.removedPct.toFixed(1)}%)
                </strong>
              </span>
              <span>
                {t("camSim.diag.peakMrr")}:{" "}
                <strong>{analysis.peakMrrCm3PerMin.toFixed(1)} cm³/min</strong>
              </span>
              <span
                style={{
                  marginLeft: "auto",
                  padding: "1px 7px",
                  borderRadius: 10,
                  fontWeight: 600,
                  fontSize: 10.5,
                  color: "#fff",
                  background: analysis.collisions.length > 0 ? "#dc2626" : "#16a34a",
                }}
              >
                {analysis.collisions.length > 0
                  ? t("camSim.diag.collisionsCount", { count: String(analysis.collisions.length) })
                  : t("camSim.diag.clean")}
              </span>
            </div>
            {analysis.collisions.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                {analysis.collisions.slice(0, 12).map((col, idx) => (
                  <button
                    key={`${col.kind}-${col.segmentIndex}-${idx}`}
                    type="button"
                    onClick={() => {
                      setPlaying(false);
                      if (timeline.totalSec > 0) {
                        setProgress(Math.max(0, Math.min(1, col.timeSec / timeline.totalSec)));
                      }
                    }}
                    style={{
                      padding: "2px 6px",
                      borderRadius: 3,
                      border: "1px solid #ef4444",
                      background: "rgba(239, 68, 68, 0.12)",
                      color: "var(--text)",
                      fontSize: 10.5,
                      cursor: "pointer",
                    }}
                  >
                    {col.kind === "rapid_collision"
                      ? t("camSim.collision.rapid")
                      : col.kind === "spoilboard_gouge"
                        ? t("camSim.collision.spoilboard")
                        : t("camSim.collision.holder")}{" "}
                    ({col.penetrationMm.toFixed(1)} mm) @ {col.timeSec.toFixed(1)}s
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Playback & Scrubber */}
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            type="button"
            style={btnStyle}
            onClick={() => {
              if (progress >= 1) setProgress(0);
              setPlaying((p) => !p);
            }}
          >
            {playing ? t("camSim.pause") : t("camSim.play")}
          </button>
          <button
            type="button"
            style={btnStyle}
            onClick={() => {
              setPlaying(false);
              setProgress(0);
            }}
          >
            {t("camSim.reset")}
          </button>
          <div style={{ width: 68 }}>
            <Select
              ariaLabel={t("camSim.speed")}
              value={speed}
              options={SPEED_OPTIONS.map((sp) => ({ value: sp, label: sp + "×" }))}
              onChange={setSpeed}
            />
          </div>
          <input
            type="range"
            aria-label={t("camSim.scrub")}
            min={0}
            max={1000}
            value={Math.round(progress * 1000)}
            onChange={(e) => {
              setPlaying(false);
              setProgress(Number(e.target.value) / 1000);
            }}
            style={{ flex: 1 }}
          />
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}

const btnStyle: React.CSSProperties = {
  padding: "4px 10px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 11.5,
};
