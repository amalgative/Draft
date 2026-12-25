/**
 * Dedicated full-canvas **MEP Systems Studio** viewport.
 *
 * Replaces the default 2D drawing canvas when the user switches to the `MEP`
 * workspace mode (`pane:mode: "mep"`). Combines system sizing, interactive riser
 * schematic preview, network/run analysis, equipment schedule export, and a
 * direct handoff into **Coordination Studio** for structural clearance checks.
 */

import { lazy, Suspense, useEffect, useMemo, useState } from "react";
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
  analyzeMepNetwork,
  analyzeMepRun,
  buildDefaultMepEquipment,
  buildMepRiserDiagramEntities,
  buildMepRunEntities,
  buildMepTeeEntities,
  buildSlopedMepPoints,
  checkMepStructuralClearances,
  detectMepTees,
  extractMepRouteFromSelection,
  MEP_OWNER,
  MEP_SYSTEM_COLORS,
  mepEquipmentScheduleToCsv,
  mepScheduleToCsv,
  sizeMepConduit,
  type MepClearanceIssue,
  type MepPoint3,
  type MepRun,
  type MepSizingResult,
  type MepSystemKind,
} from "../../engine/workspaces/mepSystems";
import {
  getMepStudioState,
  subscribeWorkspaceStudios,
  updateMepStudioState,
} from "../../state/workspaceStudiosStore";
import { focusWorldPoint3d } from "./studioFocus";
import { Select } from "../common/Select";

const SYSTEM_OPTIONS: readonly MepSystemKind[] = [
  "supplyAir",
  "returnAir",
  "hotWater",
  "coldWater",
  "sanitary",
  "electrical",
  "fireProtection",
];

function systemLabel(kind: MepSystemKind): string {
  switch (kind) {
    case "supplyAir":
      return t("mep.sys.supplyAir");
    case "returnAir":
      return t("mep.sys.returnAir");
    case "hotWater":
      return t("mep.sys.hotWater");
    case "coldWater":
      return t("mep.sys.coldWater");
    case "sanitary":
      return t("mep.sys.sanitary");
    case "electrical":
      return t("mep.sys.electrical");
    case "fireProtection":
      return t("mep.sys.fireProtection");
  }
}

const View3D = lazy(() => import("../View3D").then((m) => ({ default: m.View3D })));

const UNIT_MM = " mm";
const UNIT_PA = " Pa";
const UNIT_PA_M = " Pa/m";
const UNIT_MPS = " m/s";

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

export function MepWorkspaceViewport({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const [, bump] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [fixtures, setFixtures] = useState<{ id: string; tag: string; x: number; y: number; z: number }[]>([]);

  useEffect(() => subscribeWorkspaceStudios(drawing, () => bump((n) => n + 1)), [drawing]);

  const { system, sizeRaw, elevRaw, flowRaw, slopeRaw, sizing, runs, clashes, tab, show3dPreview } =
    getMepStudioState(drawing);
  const setSystem = (v: MepSystemKind) => updateMepStudioState(drawing, { system: v });
  const setSizeRaw = (v: string) => updateMepStudioState(drawing, { sizeRaw: v });
  const setElevRaw = (v: string) => updateMepStudioState(drawing, { elevRaw: v });
  const setFlowRaw = (v: string) => updateMepStudioState(drawing, { flowRaw: v });
  const setSlopeRaw = (v: string) => updateMepStudioState(drawing, { slopeRaw: v });
  const setSizing = (v: MepSizingResult | null) => updateMepStudioState(drawing, { sizing: v });
  const setRuns = (v: readonly MepRun[]) => updateMepStudioState(drawing, { runs: v });
  const setClashes = (v: readonly MepClearanceIssue[]) => updateMepStudioState(drawing, { clashes: v });
  const setTab = (v: "riser" | "runs" | "equipment") => updateMepStudioState(drawing, { tab: v });
  const setShow3dPreview = (v: boolean) => updateMepStudioState(drawing, { show3dPreview: v });

  const tees = useMemo(() => detectMepTees(runs), [runs]);
  const network = useMemo(() => analyzeMepNetwork(runs, tees), [runs, tees]);
  const equipment = useMemo(() => buildDefaultMepEquipment(runs), [runs]);

  const commitRunPoints = (pts3d: readonly MepPoint3[]) => {
    const sizeMm = Math.max(25, Number(sizeRaw) || 300);
    const slopePct = Math.max(0, Number(slopeRaw) || 0);
    const flowLps = Math.max(0, Number(flowRaw) || 0);
    const idx = runs.length + 1;
    const isAir = system === "supplyAir" || system === "returnAir";
    const run: MepRun = {
      id: "run-" + idx,
      name: system + "-" + idx,
      system,
      profile: isAir ? "rect" : "round",
      sizeMm,
      heightMm: isAir ? Math.round(sizeMm * 0.6) : sizeMm,
      slopePct,
      ...(flowLps > 0 ? { flowLps } : {}),
      points: pts3d,
    };
    const nextRuns = [...runs, run];
    setRuns(nextRuns);
    const prev = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === MEP_OWNER);
    const nextTees = detectMepTees(nextRuns);
    const nextEntities = [
      ...nextRuns.flatMap((r) => buildMepRunEntities(r, drawing.activeLayer)),
      ...buildMepTeeEntities(nextTees, drawing.activeLayer),
    ];
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, prev, nextEntities, t("mep.runAdded")),
    );
    const clearance = checkMepStructuralClearances(drawing, nextRuns);
    setClashes(clearance);
    setNotice(t("mep.clearanceSummary", { count: String(clearance.length) }));
  };

  const handleAddSampleRun = () => {
    const z = Number(elevRaw) || 2750;
    const slopePct = Math.max(0, Number(slopeRaw) || 0);
    const yOff = runs.length * 900;
    commitRunPoints(
      buildSlopedMepPoints(
        [
          { x: 0, y: yOff },
          { x: 4500, y: yOff },
          { x: 4500, y: yOff + 2400 },
        ],
        z,
        slopePct,
      ),
    );
  };

  const handleRouteFromSelection = () => {
    const z = Number(elevRaw) || 2750;
    const slopePct = Math.max(0, Number(slopeRaw) || 0);
    const pts = extractMepRouteFromSelection(drawing, z, slopePct);
    if (!pts) {
      setNotice(t("mep.routeNoSelection"));
      return;
    }
    commitRunPoints(pts);
  };

  const handleAutoSize = () => {
    const flowLps = Math.max(0.1, Number(flowRaw) || 1);
    const res = sizeMepConduit(system, flowLps);
    setSizing(res);
    setSizeRaw(String(res.sizeMm));
    setNotice(t("mep.sizedSummary", { size: String(res.sizeMm), vel: String(res.velocityMps) }));
  };

  const handleAddFixture = () => {
    const z = Number(elevRaw) || 2750;
    setFixtures((prev) => {
      const idx = prev.length + 1;
      return [
        ...prev,
        {
          id: "fx-" + idx,
          tag: "F" + idx,
          x: (idx - 1) * 1800,
          y: (idx % 2) * 1200,
          z,
        },
      ];
    });
  };

  const handleAutoRouteFixtures = () => {
    if (fixtures.length < 2) return;
    const z = Number(elevRaw) || 2750;
    const slopePct = Math.max(0, Number(slopeRaw) || 0);
    const sorted = [...fixtures].sort((a, b) => a.x - b.x);
    const path2d: { x: number; y: number }[] = [];
    for (let i = 0; i < sorted.length; i++) {
      const fx = sorted[i]!;
      if (i > 0) {
        const prev = sorted[i - 1]!;
        if (prev.y !== fx.y) {
          path2d.push({ x: fx.x, y: prev.y });
        }
      }
      path2d.push({ x: fx.x, y: fx.y });
    }
    const pts = buildSlopedMepPoints(path2d, z, slopePct);
    commitRunPoints(pts);
    setNotice(t("mepStudio.routedCount", { count: String(Math.max(1, pts.length - 1)) }));
  };

  const handleCheckClearances = () => {
    const issues = checkMepStructuralClearances(drawing, runs);
    setClashes(issues);
    setNotice(t("mep.clearanceSummary", { count: String(issues.length) }));
  };

  const handlePlaceRiserDiagram = () => {
    if (runs.length === 0) return;
    const prev = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === MEP_OWNER);
    const next = [
      ...runs.flatMap((r) => buildMepRunEntities(r, drawing.activeLayer)),
      ...buildMepTeeEntities(tees, drawing.activeLayer),
      ...buildMepRiserDiagramEntities(runs, drawing.activeLayer),
    ];
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, prev, next, t("mepStudio.tabRiser")),
    );
  };

  const handleBackToModel = () => {
    setDocumentMode(drawing, getBimState(drawing) ? "bim" : "drafting");
    bus.emit("pane:mode", { documentId: drawing.id, mode: "2d" });
  };

  const handleOpenCoordination = () => {
    setDocumentMode(drawing, "coordination");
    bus.emit("pane:mode", { documentId: drawing.id, mode: "coordination" });
  };

  // Compute SVG riser projection bounds
  const riserBounds = useMemo(() => {
    let minX = 0;
    let maxX = 5000;
    let minZ = 0;
    let maxZ = 3500;
    for (const r of runs) {
      for (const p of r.points) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
      }
    }
    const padX = Math.max(400, (maxX - minX) * 0.12);
    const padZ = Math.max(400, (maxZ - minZ) * 0.18);
    return {
      x: minX - padX,
      y: -(maxZ + padZ),
      w: Math.max(1200, maxX - minX + padX * 2),
      h: Math.max(1200, maxZ - minZ + padZ * 2),
    };
  }, [runs]);

  return (
    <div
      data-testid="mep-studio-viewport"
      aria-label={t("mepStudio.title")}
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
        data-testid="mep-studio-toolbar"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 4,
          padding: "5px 8px",
          borderBottom: "1px solid var(--border)",
          background: "var(--bg-panel)",
          flexWrap: "nowrap",
          overflowX: "auto",
          minWidth: 0,
        }}
      >
        <strong style={{ fontSize: 11.5, marginRight: 2, whiteSpace: "nowrap" }}>{t("mepStudio.openStudio")}</strong>
        <button
          type="button"
          data-testid="mep-studio-tab-riser"
          aria-pressed={tab === "riser"}
          style={toolBtn(tab === "riser")}
          onClick={() => setTab("riser")}
        >
          {t("mepStudio.tabRiser")}
        </button>
        <button
          type="button"
          data-testid="mep-studio-tab-runs"
          aria-pressed={tab === "runs"}
          style={toolBtn(tab === "runs")}
          onClick={() => setTab("runs")}
        >
          {t("mepStudio.tabRuns")}
        </button>
        <button
          type="button"
          data-testid="mep-studio-tab-equipment"
          aria-pressed={tab === "equipment"}
          style={toolBtn(tab === "equipment")}
          onClick={() => setTab("equipment")}
        >
          {t("mepStudio.tabEquipment")}
        </button>
        <div style={{ flex: 1, minWidth: 4 }} />
        <button type="button" data-testid="mep-studio-add-sample" style={toolBtn(true)} onClick={handleAddSampleRun}>
          {t("mepStudio.addSampleRun")}
        </button>
        <button type="button" data-testid="mep-studio-open-coord" style={toolBtn(false)} onClick={handleOpenCoordination}>
          {t("mepStudio.openCoordination")}
        </button>
        <button
          type="button"
          data-testid="mep-studio-3d-toggle"
          aria-pressed={show3dPreview}
          style={toolBtn(show3dPreview)}
          onClick={() => setShow3dPreview(!show3dPreview)}
        >
          {t("workspace.mode.modeling3d.short")}
        </button>
        <button type="button" data-testid="mep-studio-back-model" style={toolBtn(false)} onClick={handleBackToModel}>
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
        {/* Left Controls Rail */}
        <div
          style={{
            width: 244,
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
          <span style={sectionHeading}>{t("mep.metric.system")}</span>
          <Select
            ariaLabel={t("mep.metric.system")}
            value={system}
            options={SYSTEM_OPTIONS.map((s) => ({ value: s, label: systemLabel(s) }))}
            onChange={(v) => {
              const next = v as MepSystemKind;
              setSystem(next);
              setSizing(null);
              setSlopeRaw(next === "sanitary" ? "2" : "0");
              setFlowRaw(next === "supplyAir" || next === "returnAir" ? "250" : "2");
            }}
          />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6 }}>
            <label style={colStyle}>
              <span>{t("mep.sizeLabel")}</span>
              <input type="text" inputMode="decimal" value={sizeRaw} onChange={(e) => setSizeRaw(e.target.value)} style={inputStyle} />
            </label>
            <label style={colStyle}>
              <span>{t("mep.elevLabel")}</span>
              <input type="text" inputMode="decimal" value={elevRaw} onChange={(e) => setElevRaw(e.target.value)} style={inputStyle} />
            </label>
            <label style={colStyle}>
              <span>{t("mep.flowLabel")}</span>
              <input type="text" inputMode="decimal" value={flowRaw} onChange={(e) => setFlowRaw(e.target.value)} style={inputStyle} />
            </label>
            <label style={colStyle}>
              <span>{t("mep.slopeLabel")}</span>
              <input type="text" inputMode="decimal" value={slopeRaw} onChange={(e) => setSlopeRaw(e.target.value)} style={inputStyle} />
            </label>
          </div>
          <button type="button" data-testid="mep-studio-autosize" style={toolBtn(true)} onClick={handleAutoSize}>
            {t("mep.metric.autoSize")}
          </button>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4 }}>
            <button type="button" data-testid="mep-studio-add-fixture" style={toolBtn(false)} onClick={handleAddFixture}>
              {t("mepStudio.addFixture")}
            </button>
            <button
              type="button"
              data-testid="mep-studio-autoroute"
              disabled={fixtures.length < 2}
              style={toolBtn(false)}
              onClick={handleAutoRouteFixtures}
            >
              {t("mepStudio.autoRoute")}
            </button>
          </div>
          {fixtures.length > 0 && (
            <span data-testid="mep-studio-fixtures-count" style={{ fontSize: 10, color: "var(--text-dim)" }}>
              {t("mepStudio.fixturesCount", { count: String(fixtures.length) })}
            </span>
          )}
          <button type="button" style={toolBtn(false)} onClick={handleRouteFromSelection}>
            {t("mep.routeSelectionBtn")}
          </button>
          <button type="button" disabled={runs.length === 0} style={toolBtn(false)} onClick={handlePlaceRiserDiagram}>
            {t("mepStudio.tabRiser")}
          </button>
          {sizing && (
            <div style={metricBox}>
              {sizing.sizeMm + UNIT_MM + " · " + sizing.velocityMps.toFixed(2) + UNIT_MPS + " · " + sizing.pressureDropPaPerM.toFixed(1) + UNIT_PA_M}
            </div>
          )}
        </div>

        {/* Center View (+ optional 3D Preview) */}
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            flexDirection: show3dPreview ? "row" : "column",
            background: "var(--bg-elev)",
            overflow: "hidden",
          }}
        >
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", overflow: "auto", padding: 14, gap: 10 }}>
          {tab === "riser" && (
            <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
              {runs.length > 0 || fixtures.length > 0 ? (
                <svg
                  data-testid="mep-studio-riser-svg"
                  viewBox={[riserBounds.x, riserBounds.y, riserBounds.w, riserBounds.h].join(" ")}
                  style={{
                    width: "100%",
                    maxWidth: 740,
                    aspectRatio: "16 / 10",
                    background: "var(--bg-panel)",
                    border: "1px solid var(--border)",
                    borderRadius: 6,
                    cursor: "crosshair",
                  }}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    if (rect.width <= 0 || rect.height <= 0) return;
                    const fx = riserBounds.x + ((e.clientX - rect.left) / rect.width) * riserBounds.w;
                    const fz = -(riserBounds.y + ((e.clientY - rect.top) / rect.height) * riserBounds.h);
                    setFixtures((prev) => {
                      const idx = prev.length + 1;
                      return [...prev, { id: "fx-" + idx, tag: "F" + idx, x: Math.round(fx), y: 0, z: Math.round(fz) }];
                    });
                  }}
                >
                  {/* Reference datum line z=0 */}
                  <line
                    x1={riserBounds.x}
                    y1={0}
                    x2={riserBounds.x + riserBounds.w}
                    y2={0}
                    stroke="#64748b"
                    strokeWidth={Math.max(6, riserBounds.w * 0.002)}
                    strokeDasharray="40 24"
                  />
                  {runs.map((r) => {
                    const color = MEP_SYSTEM_COLORS[r.system];
                    return (
                      <polyline
                        key={r.id}
                        fill="none"
                        stroke={color}
                        strokeWidth={Math.max(18, r.sizeMm * 0.12)}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={r.points.map((p) => p.x + "," + -p.z).join(" ")}
                      />
                    );
                  })}
                  {tees.map((tee, idx) => (
                    <circle
                      key={idx}
                      cx={tee.at.x}
                      cy={-tee.at.z}
                      r={Math.max(24, riserBounds.w * 0.012)}
                      fill="#f59e0b"
                      stroke="var(--bg)"
                      strokeWidth={6}
                    />
                  ))}
                  {fixtures.map((fx) => (
                    <g key={fx.id} data-testid={"mep-studio-fixture-" + fx.id}>
                      <rect
                        x={fx.x - Math.max(40, riserBounds.w * 0.014)}
                        y={-fx.z - Math.max(40, riserBounds.w * 0.014)}
                        width={Math.max(80, riserBounds.w * 0.028)}
                        height={Math.max(80, riserBounds.w * 0.028)}
                        rx={12}
                        fill="var(--accent)"
                        stroke="var(--bg)"
                        strokeWidth={8}
                      />
                      <text
                        x={fx.x}
                        y={-fx.z - Math.max(64, riserBounds.w * 0.022)}
                        textAnchor="middle"
                        fontSize={Math.max(90, riserBounds.w * 0.024)}
                        fill="var(--text)"
                      >
                        {fx.tag}
                      </text>
                    </g>
                  ))}
                </svg>
              ) : (
                <div style={{ color: "var(--text-dim)", fontSize: 12, textAlign: "center", maxWidth: 360 }}>
                  {t("mepStudio.emptyRuns")}
                </div>
              )}
            </div>
          )}

          {tab === "runs" && (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11, background: "var(--bg-panel)", borderRadius: 6, overflow: "hidden" }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)", color: "var(--text-dim)" }}>
                  <th style={cellStyle}>{t("mep.metric.system")}</th>
                  <th style={cellStyle}>{t("mep.sizeLabel")}</th>
                  <th style={cellStyle}>m</th>
                  <th style={cellStyle}>m/s</th>
                  <th style={cellStyle}>{t("mep.fittingsLabel")}</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => {
                  const info = analyzeMepRun(r);
                  const over = network.overVelocityRunIds.includes(r.id);
                  return (
                    <tr
                      key={r.id}
                      data-testid={"mep-studio-run-" + r.id}
                      onClick={() => {
                        if (r.points.length === 0) return;
                        let sx = 0;
                        let sy = 0;
                        let sz = 0;
                        for (const p of r.points) {
                          sx += p.x;
                          sy += p.y;
                          sz += p.z;
                        }
                        const n = r.points.length;
                        focusWorldPoint3d({ x: sx / n, y: sy / n, z: sz / n }, Math.max(r.sizeMm * 8, 2200));
                      }}
                      style={{
                        borderBottom: "1px solid var(--border)",
                        color: over ? "#d97706" : undefined,
                        cursor: "pointer",
                      }}
                    >
                      <td style={cellStyle}>{r.name}</td>
                      <td style={cellStyle}>{r.sizeMm + UNIT_MM}</td>
                      <td style={cellStyle}>{info.totalLengthM.toFixed(2)}</td>
                      <td style={cellStyle}>{info.velocityMps !== undefined ? info.velocityMps.toFixed(2) : "—"}</td>
                      <td style={cellStyle}>{info.fittingCount}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {tab === "equipment" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button
                  type="button"
                  disabled={equipment.length === 0}
                  style={toolBtn(false)}
                  onClick={() => downloadCsv(exportBaseName(drawing) + "-mep-equipment.csv", mepEquipmentScheduleToCsv(equipment))}
                >
                  {t("schedulesStudio.exportCsv")}
                </button>
              </div>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11, background: "var(--bg-panel)", borderRadius: 6, overflow: "hidden" }}>
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)", color: "var(--text-dim)" }}>
                    <th style={cellStyle}>{t("layer.col.name")}</th>
                    <th style={cellStyle}>{t("mep.metric.system")}</th>
                    <th style={cellStyle}>{t("filter.criterion.type")}</th>
                    <th style={cellStyle}>{t("mep.flowLabel")}</th>
                    <th style={cellStyle}>{t("mep.elevLabel")}</th>
                  </tr>
                </thead>
                <tbody>
                  {equipment.map((eq) => (
                    <tr key={eq.id} style={{ borderBottom: "1px solid var(--border)" }}>
                      <td style={cellStyle}>{eq.tag}</td>
                      <td style={cellStyle}>{systemLabel(eq.system)}</td>
                      <td style={cellStyle}>{eq.kind}</td>
                      <td style={cellStyle}>{eq.capacity}</td>
                      <td style={cellStyle}>{eq.elevationMm + UNIT_MM}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          </div>
          {show3dPreview && (
            <div
              data-testid="mep-studio-3d-pane"
              style={{
                flex: "0 0 46%",
                minWidth: 0,
                position: "relative",
                borderLeft: "1px solid var(--border)",
                overflow: "hidden",
              }}
            >
              <Suspense fallback={<div style={{ padding: 14, color: "var(--text-dim)" }}>{t("shell.loading3d")}</div>}>
                <View3D drawing={drawing} session={session} paneId={"mep3d:" + drawing.id} />
              </Suspense>
            </div>
          )}
        </div>

        {/* Right Network Metrics */}
        <div
          data-testid="mep-studio-metrics"
          style={{
            width: 220,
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
          <span style={sectionHeading}>{t("mep.metric.runs")}</span>
          <div style={metricBox}>{t("mep.metric.runs") + ": " + network.runCount}</div>
          <div style={metricBox}>{t("mep.metric.tees") + ": " + network.teeCount}</div>
          <div style={metricBox}>{network.totalLengthM.toFixed(2) + " m"}</div>
          <div style={metricBox}>{network.peakVelocityMps.toFixed(2) + " m/s"}</div>
          <div style={metricBox}>{network.totalPressureDropPa + UNIT_PA}</div>
          {network.overVelocityRunIds.length > 0 && (
            <div style={{ ...metricBox, borderColor: "#d97706", color: "#d97706" }}>
              {t("mepStudio.velocityWarning", { count: String(network.overVelocityRunIds.length) })}
            </div>
          )}
          {clashes.length > 0 && (
            <div style={{ ...metricBox, borderColor: "#ef4444", color: "#ef4444" }}>
              {t("mep.clearanceSummary", { count: String(clashes.length) })}
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 5, borderTop: "1px solid var(--border)", paddingTop: 8, marginTop: 4 }}>
            <button type="button" data-testid="mep-studio-check" style={{ ...toolBtn(false), width: "100%" }} onClick={handleCheckClearances}>
              {t("mepStudio.checkClearances")}
            </button>
            <button
              type="button"
              disabled={runs.length === 0}
              style={{ ...toolBtn(false), width: "100%" }}
              onClick={() => downloadCsv(exportBaseName(drawing) + "-mep-runs.csv", mepScheduleToCsv(runs))}
            >
              {t("schedulesStudio.exportCsv")}
            </button>
          </div>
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

const colStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 2,
  minWidth: 0,
  fontSize: 10.5,
  color: "var(--text-dim)",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  minWidth: 0,
  boxSizing: "border-box",
  padding: "3px 6px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11,
};

const toolBtn = (active: boolean): React.CSSProperties => ({
  padding: "4px 6px",
  borderRadius: 4,
  border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
  background: active ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "var(--bg)",
  color: active ? "var(--accent)" : "var(--text)",
  fontSize: 10.5,
  cursor: "pointer",
  whiteSpace: "nowrap",
});

const metricBox: React.CSSProperties = {
  padding: "6px 8px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  fontSize: 11,
  fontVariantNumeric: "tabular-nums",
};

const cellStyle: React.CSSProperties = {
  padding: "6px 8px",
  fontVariantNumeric: "tabular-nums",
};
