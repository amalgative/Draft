/**
 * Dedicated full-canvas **Site & Civil Studio** viewport (Phase 3).
 *
 * Interactive grading, contour, setback, drainage, and cut/fill earthwork studio
 * driven directly by `src/engine/workspaces/siteCivil.ts`.
 */

import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { historyFor } from "../../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { bus } from "../../ipc/bus";
import { exportBaseName, setDocumentMode } from "../../state/documents";
import { getBimState } from "../../bim/state/bimDocumentStore";
import {
  analyzeTopoSlope,
  buildContourLabelEntities,
  buildDrainageArrowEntities,
  buildGradingPadEntities,
  buildSetbackEntities,
  buildTopoEntities,
  buildTopoGrid,
  buildTopoSurfaceEntity,
  computeCutFill,
  computeDrainageArrows,
  computeSetbackEnvelope,
  extractContours,
  formatEarthworkCsv,
  parseSurveyCsv,
  SITE_OWNER,
  solveBalancedPadElevation,
} from "../../engine/workspaces/siteCivil";

import {
  getSiteStudioState,
  subscribeWorkspaceStudios,
  updateSiteStudioState,
} from "../../state/workspaceStudiosStore";

const View3D = lazy(() => import("../View3D").then((m) => ({ default: m.View3D })));

function downloadCsv(name: string, content: string): void {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return;
  try {
    const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  } catch {
    // headless/jsdom fallback
  }
}

export function SiteWorkspaceViewport({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const [, bump] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [padDrag, setPadDrag] = useState<{
    mode: "move" | "resize";
    startClientX: number;
    startClientY: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => subscribeWorkspaceStudios(drawing, () => bump((n) => n + 1)), [drawing]);

  const {
    csvText,
    intervalRaw,
    padElevRaw,
    sbFront,
    sbBack,
    sbLeft,
    sbRight,
    showContours,
    showSetbacks,
    showDrainage,
    showSlopeHeatmap,
    include3dMesh,
    show3dPreview,
    padMinXFrac,
    padMaxXFrac,
    padMinYFrac,
    padMaxYFrac,
  } = getSiteStudioState(drawing);
  const setCsvText = (v: string) => updateSiteStudioState(drawing, { csvText: v });
  const setIntervalRaw = (v: string) => updateSiteStudioState(drawing, { intervalRaw: v });
  const setPadElevRaw = (v: string) => updateSiteStudioState(drawing, { padElevRaw: v });
  const setSbFront = (v: string) => updateSiteStudioState(drawing, { sbFront: v });
  const setSbBack = (v: string) => updateSiteStudioState(drawing, { sbBack: v });
  const setSbLeft = (v: string) => updateSiteStudioState(drawing, { sbLeft: v });
  const setSbRight = (v: string) => updateSiteStudioState(drawing, { sbRight: v });
  const setShowContours = (v: boolean) => updateSiteStudioState(drawing, { showContours: v });
  const setShowSetbacks = (v: boolean) => updateSiteStudioState(drawing, { showSetbacks: v });
  const setShowDrainage = (v: boolean) => updateSiteStudioState(drawing, { showDrainage: v });
  const setShowSlopeHeatmap = (v: boolean) => updateSiteStudioState(drawing, { showSlopeHeatmap: v });
  const setInclude3dMesh = (v: boolean) => updateSiteStudioState(drawing, { include3dMesh: v });
  const setShow3dPreview = (v: boolean) => updateSiteStudioState(drawing, { show3dPreview: v });

  const computed = useMemo(() => {
    const pts = parseSurveyCsv(csvText);
    if (pts.length < 3) return null;
    const grid = buildTopoGrid(pts, 20);
    const interval = Math.max(0.1, Number(intervalRaw) || 0.5);
    const contours = extractContours(grid, interval);
    const padBounds = {
      minX: grid.minX + (grid.maxX - grid.minX) * padMinXFrac,
      maxX: grid.minX + (grid.maxX - grid.minX) * padMaxXFrac,
      minY: grid.minY + (grid.maxY - grid.minY) * padMinYFrac,
      maxY: grid.minY + (grid.maxY - grid.minY) * padMaxYFrac,
    };
    const padElev = Number(padElevRaw) || 101.8;
    const pad = { ...padBounds, elevation: padElev };
    const cutFill = computeCutFill(grid, pad);
    const slope = analyzeTopoSlope(grid);
    const arrows = computeDrainageArrows(grid, 4);
    const setbacks = computeSetbackEnvelope(
      { minX: grid.minX, minY: grid.minY, maxX: grid.maxX, maxY: grid.maxY },
      {
        front: Math.max(0, Number(sbFront) || 0),
        back: Math.max(0, Number(sbBack) || 0),
        left: Math.max(0, Number(sbLeft) || 0),
        right: Math.max(0, Number(sbRight) || 0),
      },
    );
    return { grid, contours, pad, cutFill, slope, arrows, setbacks };
  }, [csvText, intervalRaw, padElevRaw, sbFront, sbBack, sbLeft, sbRight, padMinXFrac, padMaxXFrac, padMinYFrac, padMaxYFrac]);

  useEffect(() => {
    if (!padDrag) return;
    const onMove = (ev: PointerEvent) => {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dfx = (ev.clientX - padDrag.startClientX) / rect.width;
      const dfy = -(ev.clientY - padDrag.startClientY) / rect.height;
      const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
      if (padDrag.mode === "move") {
        const w = padDrag.maxX - padDrag.minX;
        const h = padDrag.maxY - padDrag.minY;
        const nextMinX = clamp(padDrag.minX + dfx, 0.02, 0.98 - w);
        const nextMinY = clamp(padDrag.minY + dfy, 0.02, 0.98 - h);
        updateSiteStudioState(drawing, {
          padMinXFrac: Number(nextMinX.toFixed(3)),
          padMaxXFrac: Number((nextMinX + w).toFixed(3)),
          padMinYFrac: Number(nextMinY.toFixed(3)),
          padMaxYFrac: Number((nextMinY + h).toFixed(3)),
        });
      } else {
        const nextMaxX = clamp(padDrag.maxX + dfx, padDrag.minX + 0.1, 0.98);
        const nextMaxY = clamp(padDrag.maxY + dfy, padDrag.minY + 0.1, 0.98);
        updateSiteStudioState(drawing, {
          padMaxXFrac: Number(nextMaxX.toFixed(3)),
          padMaxYFrac: Number(nextMaxY.toFixed(3)),
        });
      }
    };
    const onUp = () => setPadDrag(null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [padDrag, drawing]);

  const handleBackToModel = () => {
    setDocumentMode(drawing, getBimState(drawing) ? "bim" : "drafting");
    bus.emit("pane:mode", { documentId: drawing.id, mode: "2d" });
  };

  const handleAutoBalance = () => {
    if (!computed) return;
    const balanced = solveBalancedPadElevation(computed.grid, {
      minX: computed.pad.minX,
      minY: computed.pad.minY,
      maxX: computed.pad.maxX,
      maxY: computed.pad.maxY,
    });
    setPadElevRaw(String(balanced.elevation));
    setNotice(t("site.balancedSummary", { elev: balanced.elevation.toFixed(2) }));
  };

  const handleApplyToModel = () => {
    if (!computed) return;
    const prev = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === SITE_OWNER);
    const lotBounds = {
      minX: computed.grid.minX,
      minY: computed.grid.minY,
      maxX: computed.grid.maxX,
      maxY: computed.grid.maxY,
    };
    const next = [
      ...(showContours ? buildTopoEntities(computed.contours, drawing.activeLayer) : []),
      ...(showContours ? buildContourLabelEntities(computed.contours, drawing.activeLayer) : []),
      ...(showDrainage ? buildDrainageArrowEntities(computed.arrows, drawing.activeLayer) : []),
      ...(showSetbacks
        ? buildSetbackEntities(lotBounds, {
            front: Math.max(0, Number(sbFront) || 0),
            back: Math.max(0, Number(sbBack) || 0),
            left: Math.max(0, Number(sbLeft) || 0),
            right: Math.max(0, Number(sbRight) || 0),
          }, drawing.activeLayer)
        : []),
      ...buildGradingPadEntities(computed.pad, computed.cutFill, drawing.activeLayer),
      ...(include3dMesh ? [buildTopoSurfaceEntity(computed.grid, drawing.activeLayer)] : []),
    ];
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, prev, next, t("siteStudio.applyModel")),
    );
    setNotice(t("siteStudio.applyModel"));
  };

  return (
    <div
      data-testid="site-studio-viewport"
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        background: "var(--bg)",
        color: "var(--text)",
        overflow: "hidden",
      }}
    >
      {/* Top Toolbar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "6px 12px",
          borderBottom: "1px solid var(--border)",
          background: "var(--bg-panel)",
          flexWrap: "wrap",
        }}
      >
        <strong style={{ fontSize: 12.5, marginRight: 4 }}>{t("siteStudio.title")}</strong>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11 }}>
          <span style={{ color: "var(--text-dim)" }}>{t("siteStudio.contourInterval")}</span>
          <input
            type="text"
            inputMode="decimal"
            value={intervalRaw}
            onChange={(e) => setIntervalRaw(e.target.value)}
            style={{ ...inputStyle, width: 52 }}
          />
        </label>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11 }}>
          <span style={{ color: "var(--text-dim)" }}>{t("siteStudio.padElevation")}</span>
          <input
            type="text"
            inputMode="decimal"
            data-testid="site-studio-pad-elev"
            value={padElevRaw}
            onChange={(e) => setPadElevRaw(e.target.value)}
            style={{ ...inputStyle, width: 64 }}
          />
        </label>
        <button type="button" data-testid="site-studio-balance" style={toolBtn(false)} onClick={handleAutoBalance}>
          {t("siteStudio.autoBalance")}
        </button>
        <div style={{ flex: 1 }} />
        <button type="button" data-testid="site-studio-apply" disabled={!computed} style={toolBtn(true)} onClick={handleApplyToModel}>
          {t("siteStudio.applyModel")}
        </button>
        <button
          type="button"
          data-testid="site-studio-export-csv"
          disabled={!computed}
          style={toolBtn(false)}
          onClick={() => {
            if (!computed) return;
            downloadCsv(
              exportBaseName(drawing) + "-earthwork.csv",
              formatEarthworkCsv(computed.cutFill, computed.slope, computed.pad),
            );
          }}
        >
          {t("siteStudio.exportCsv")}
        </button>
        <button
          type="button"
          data-testid="site-studio-export-geojson"
          disabled={!computed}
          style={toolBtn(false)}
          onClick={() => {
            if (!computed) return;
            void import("../../engine/workspaces/siteExport").then(({ exportSiteToGeoJson }) => {
              const json = exportSiteToGeoJson({
                surfaceName: exportBaseName(drawing),
                grid: computed.grid,
                contours: computed.contours,
                pad: computed.pad,
                cutFill: computed.cutFill,
              });
              downloadCsv(exportBaseName(drawing) + "-site.geojson", json);
              setNotice(t("siteStudio.exportedGeoJson"));
            }).catch(() => {});
          }}
        >
          {t("siteStudio.exportGeoJson")}
        </button>
        <button
          type="button"
          data-testid="site-studio-export-landxml"
          disabled={!computed}
          style={toolBtn(false)}
          onClick={() => {
            if (!computed) return;
            void import("../../engine/workspaces/siteExport").then(({ exportSiteToLandXml }) => {
              const xml = exportSiteToLandXml({
                surfaceName: exportBaseName(drawing),
                grid: computed.grid,
                contours: computed.contours,
                pad: computed.pad,
                cutFill: computed.cutFill,
              });
              downloadCsv(exportBaseName(drawing) + "-site.xml", xml);
              setNotice(t("siteStudio.exportedLandXml"));
            }).catch(() => {});
          }}
        >
          {t("siteStudio.exportLandXml")}
        </button>
        <button
          type="button"
          data-testid="site-studio-3d-toggle"
          aria-pressed={show3dPreview}
          style={toolBtn(show3dPreview)}
          onClick={() => setShow3dPreview(!show3dPreview)}
        >
          {t("workspace.mode.modeling3d.short")}
        </button>
        <button type="button" data-testid="site-studio-back-model" style={toolBtn(false)} onClick={handleBackToModel}>
          {t("schedulesStudio.backToModel")}
        </button>
      </div>

      {notice && (
        <div style={{ padding: "3px 12px", fontSize: 11, borderBottom: "1px solid var(--border)", background: "var(--bg-elev)" }}>
          {notice}
        </div>
      )}

      {/* 3-Column Body */}
      <div style={{ flex: 1, minHeight: 0, display: "flex", overflow: "hidden" }}>
        {/* Left: Survey CSV, Setbacks & Layers */}
        <div
          style={{
            width: 245,
            flexShrink: 0,
            borderRight: "1px solid var(--border)",
            background: "var(--bg-panel)",
            overflowY: "auto",
            padding: 10,
            display: "flex",
            flexDirection: "column",
            gap: 10,
            fontSize: 11,
          }}
        >
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={sectionHeading}>{t("siteStudio.surveyPoints")}</span>
            <textarea
              data-testid="site-studio-csv"
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              rows={7}
              style={{
                ...inputStyle,
                width: "100%",
                fontFamily: "monospace",
                fontSize: 10.5,
              }}
            />
          </label>

          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={sectionHeading}>{t("siteStudio.setbacks")}</span>
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 6 }}>
              {(
                [
                  ["F", sbFront, setSbFront],
                  ["B", sbBack, setSbBack],
                  ["L", sbLeft, setSbLeft],
                  ["R", sbRight, setSbRight],
                ] as const
              ).map(([lbl, val, setter]) => (
                <label key={lbl} style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                  <span style={{ color: "var(--text-dim)", fontSize: 10 }}>{lbl}</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={val}
                    onChange={(e) => setter(e.target.value)}
                    style={{ ...inputStyle, width: "100%", minWidth: 0 }}
                  />
                </label>
              ))}
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={showContours} onChange={(e) => setShowContours(e.target.checked)} />
              <span>{t("siteStudio.layerContours")}</span>
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={showSetbacks} onChange={(e) => setShowSetbacks(e.target.checked)} />
              <span>{t("siteStudio.setbacks")}</span>
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={showDrainage} onChange={(e) => setShowDrainage(e.target.checked)} />
              <span>{t("site.drainageLabel")}</span>
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <input
                type="checkbox"
                data-testid="site-studio-heatmap-toggle"
                checked={showSlopeHeatmap}
                onChange={(e) => setShowSlopeHeatmap(e.target.checked)}
              />
              <span>{t("siteStudio.slopeHeatmap")}</span>
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={include3dMesh} onChange={(e) => setInclude3dMesh(e.target.checked)} />
              <span>{t("site.mesh3dLabel")}</span>
            </label>
          </div>
        </div>

        {/* Center: Interactive SVG Site & Grading Canvas (+ optional 3D Preview) */}
        <div
          data-testid="site-studio-canvas"
          style={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            alignItems: "stretch",
            justifyContent: "center",
            background: "var(--bg-elev)",
            overflow: "hidden",
          }}
        >
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, padding: 14, overflow: "auto" }}>
          {computed ? (
            (() => {
              const g = computed.grid;
              const gw = Math.max(1, g.maxX - g.minX);
              const gh = Math.max(1, g.maxY - g.minY);
              const vb = [g.minX - gw * 0.05, -g.maxY - gh * 0.05, gw * 1.1, gh * 1.1].join(" ");
              const sw = Math.max(1, gw * 0.004);
              return (
                <svg
                  ref={svgRef}
                  viewBox={vb}
                  style={{
                    width: "100%",
                    maxWidth: 680,
                    aspectRatio: gw + " / " + gh,
                    background: "var(--bg-panel)",
                    border: "1px solid var(--border)",
                    borderRadius: 6,
                  }}
                >
                  {/* Lot Boundary */}
                  <rect x={g.minX} y={-g.maxY} width={gw} height={gh} fill="rgba(34,197,94,0.06)" stroke="#64748b" strokeWidth={sw} />
                  {/* Optional Slope Heatmap Overlay */}
                  {showSlopeHeatmap &&
                    (() => {
                      const cells: React.ReactNode[] = [];
                      const stepX = g.dx;
                      const stepY = g.dy;
                      const dxM = Math.max(0.01, stepX / 1000);
                      const dyM = Math.max(0.01, stepY / 1000);
                      for (let r = 0; r < g.rows - 1; r++) {
                        for (let c = 0; c < g.cols - 1; c++) {
                          const z00 = g.values[r * g.cols + c] ?? 0;
                          const z10 = g.values[r * g.cols + c + 1] ?? z00;
                          const z01 = g.values[(r + 1) * g.cols + c] ?? z00;
                          const gx = (z10 - z00) / dxM;
                          const gy = (z01 - z00) / dyM;
                          const slopePct = Math.sqrt(gx * gx + gy * gy) * 100;
                          const fill =
                            slopePct >= 15
                              ? "rgba(239,68,68,0.34)"
                              : slopePct >= 8
                                ? "rgba(245,158,11,0.28)"
                                : "rgba(34,197,94,0.20)";
                          const x0 = g.minX + c * stepX;
                          const y0 = g.minY + r * stepY;
                          cells.push(
                            <rect
                              key={r + "-" + c}
                              x={x0}
                              y={-(y0 + stepY)}
                              width={stepX}
                              height={stepY}
                              fill={fill}
                            />,
                          );
                        }
                      }
                      return <g data-testid="site-studio-heatmap-layer">{cells}</g>;
                    })()}
                  {/* Setback Envelope */}
                  {showSetbacks && computed.setbacks && (
                    <rect
                      x={computed.setbacks.minX}
                      y={-computed.setbacks.maxY}
                      width={Math.max(0, computed.setbacks.maxX - computed.setbacks.minX)}
                      height={Math.max(0, computed.setbacks.maxY - computed.setbacks.minY)}
                      fill="none"
                      stroke="#f59e0b"
                      strokeDasharray={sw * 4 + " " + sw * 3}
                      strokeWidth={sw}
                    />
                  )}
                  {/* Contours */}
                  {showContours &&
                    computed.contours.map((ctr, idx) => (
                      <polyline
                        key={idx}
                        fill="none"
                        stroke={ctr.isMajor ? "#15803d" : "#16a34a"}
                        strokeWidth={ctr.isMajor ? sw * 1.4 : sw * 0.7}
                        points={ctr.points.map((p) => p.x + "," + -p.y).join(" ")}
                      />
                    ))}
                  {/* Grading Pad (draggable + corner resize handle) */}
                  <rect
                    data-testid="site-studio-pad-rect"
                    x={computed.pad.minX}
                    y={-computed.pad.maxY}
                    width={computed.pad.maxX - computed.pad.minX}
                    height={computed.pad.maxY - computed.pad.minY}
                    fill="rgba(59,130,246,0.16)"
                    stroke="#3b82f6"
                    strokeWidth={sw * 1.4}
                    style={{ cursor: "move" }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setPadDrag({
                        mode: "move",
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        minX: padMinXFrac,
                        maxX: padMaxXFrac,
                        minY: padMinYFrac,
                        maxY: padMaxYFrac,
                      });
                    }}
                  />
                  <circle
                    data-testid="site-studio-pad-handle"
                    cx={computed.pad.maxX}
                    cy={-computed.pad.maxY}
                    r={Math.max(120, gw * 0.015)}
                    fill="#3b82f6"
                    stroke="#ffffff"
                    strokeWidth={sw}
                    style={{ cursor: "nesw-resize" }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setPadDrag({
                        mode: "resize",
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        minX: padMinXFrac,
                        maxX: padMaxXFrac,
                        minY: padMinYFrac,
                        maxY: padMaxYFrac,
                      });
                    }}
                  />
                  {/* Drainage Arrows */}
                  {showDrainage &&
                    computed.arrows.map((ar, idx) => (
                      <line
                        key={idx}
                        x1={ar.x}
                        y1={-ar.y}
                        x2={ar.x + ar.dx}
                        y2={-(ar.y + ar.dy)}
                        stroke="#0284c7"
                        strokeWidth={sw * 0.9}
                      />
                    ))}
                </svg>
              );
            })()
          ) : (
            <div style={{ color: "var(--text-dim)", fontSize: 12 }}>{t("site.needPoints")}</div>
          )}
          <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>{t("siteStudio.dragPadHint")}</div>
          </div>
          {show3dPreview && (
            <div
              data-testid="site-studio-3d-pane"
              style={{
                flex: "0 0 46%",
                minWidth: 0,
                position: "relative",
                borderLeft: "1px solid var(--border)",
                overflow: "hidden",
              }}
            >
              <Suspense fallback={<div style={{ padding: 14, color: "var(--text-dim)" }}>{t("shell.loading3d")}</div>}>
                <View3D drawing={drawing} session={session} paneId={"site3d:" + drawing.id} />
              </Suspense>
            </div>
          )}
        </div>

        {/* Right: Earthwork & Slope Metrics */}
        <div
          data-testid="site-studio-metrics"
          style={{
            width: 225,
            flexShrink: 0,
            borderLeft: "1px solid var(--border)",
            background: "var(--bg-panel)",
            overflowY: "auto",
            padding: 10,
            display: "flex",
            flexDirection: "column",
            gap: 8,
            fontSize: 11,
          }}
        >
          <span style={sectionHeading}>{t("siteStudio.metricsHeading")}</span>
          {computed && (
            <>
              <div style={metricBox}>{t("site.metric.cutFill") + ": " + computed.cutFill.netVolumeM3.toFixed(1) + " m³"}</div>
              <div style={metricBox}>{t("site.metric.maxSlope") + ": " + computed.slope.maxSlopePct.toFixed(1) + "%"}</div>
              <div style={metricBox}>{"+" + computed.cutFill.cutVolumeM3.toFixed(1) + " / -" + computed.cutFill.fillVolumeM3.toFixed(1) + " m³"}</div>
              <div style={metricBox}>{computed.cutFill.areaM2.toFixed(1) + " m²"}</div>
              <div style={metricBox}>{t("siteStudio.layerContours") + ": " + computed.contours.length}</div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const sectionHeading: React.CSSProperties = {
  fontSize: 10.5,
  fontWeight: 700,
  textTransform: "uppercase",
  color: "var(--text-dim)",
};

const toolBtn = (active: boolean): React.CSSProperties => ({
  padding: "4px 9px",
  borderRadius: 4,
  border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
  background: active ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "var(--bg)",
  color: active ? "var(--accent)" : "var(--text)",
  fontSize: 11,
  cursor: "pointer",
  whiteSpace: "nowrap",
});

const inputStyle: React.CSSProperties = {
  padding: "3px 6px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11.5,
  boxSizing: "border-box",
};

const metricBox: React.CSSProperties = {
  padding: "6px 8px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  fontSize: 11,
  fontVariantNumeric: "tabular-nums",
};
