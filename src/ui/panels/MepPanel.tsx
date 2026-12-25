import { useEffect, useState } from "react";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { Select } from "../common/Select";
import { PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";
import { WorkspaceHeader } from "./WorkspaceHeader";
import { historyFor } from "../../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { entityBounds } from "../../engine/scene/entity";
import { bus } from "../../ipc/bus";
import {
  clearWorkspaceCanvasTool,
  getWorkspaceCanvasTool,
  setWorkspaceCanvasTool,
  subscribeWorkspaceCanvasTool,
} from "../../state/workspaceCanvasTool";
import {
  getMepStudioState,
  subscribeWorkspaceStudios,
  updateMepStudioState,
} from "../../state/workspaceStudiosStore";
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
  mepEquipmentScheduleToCsv,
  mepScheduleToCsv,
  sizeMepConduit,
  type MepClearanceIssue,
  type MepPoint3,
  type MepRun,
  type MepSizingResult,
  type MepSystemKind,
} from "../../engine/workspaces/mepSystems";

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

export function MepPanel({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const menu = usePanelMenu();
  const [, bump] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [toolSnap, setToolSnap] = useState(() => getWorkspaceCanvasTool());

  useEffect(() => {
    const u1 = subscribeWorkspaceCanvasTool(() => setToolSnap(getWorkspaceCanvasTool()));
    const u2 = subscribeWorkspaceStudios(drawing, () => bump((n) => n + 1));
    return () => {
      u1();
      u2();
    };
  }, [drawing]);

  const { system, sizeRaw, elevRaw, flowRaw, slopeRaw, sizing, runs, clashes } =
    getMepStudioState(drawing);
  const setSystem = (v: MepSystemKind) => updateMepStudioState(drawing, { system: v });
  const setSizeRaw = (v: string) => updateMepStudioState(drawing, { sizeRaw: v });
  const setElevRaw = (v: string) => updateMepStudioState(drawing, { elevRaw: v });
  const setFlowRaw = (v: string) => updateMepStudioState(drawing, { flowRaw: v });
  const setSlopeRaw = (v: string) => updateMepStudioState(drawing, { slopeRaw: v });
  const setSizing = (v: MepSizingResult | null) => updateMepStudioState(drawing, { sizing: v });
  const setRuns = (v: readonly MepRun[]) => updateMepStudioState(drawing, { runs: v });
  const setClashes = (v: readonly MepClearanceIssue[]) => updateMepStudioState(drawing, { clashes: v });
  const teeCount = detectMepTees(runs).length;
  const routingActive = toolSnap?.kind === "mepRoute" && toolSnap.drawingId === drawing.id;

  const commitRunPoints = (pts3d: readonly MepPoint3[]) => {
    const sizeMm = Math.max(25, Number(sizeRaw) || 300);
    const slopePct = Math.max(0, Number(slopeRaw) || 0);
    const flowLps = Math.max(0, Number(flowRaw) || 0);
    const idx = runs.length + 1;
    const isAir = system === "supplyAir" || system === "returnAir";
    const run: MepRun = {
      id: `run-${idx}`,
      name: `${system}-${idx}`,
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
    const tees = detectMepTees(nextRuns);
    const nextEntities = [
      ...nextRuns.flatMap((r) => buildMepRunEntities(r, drawing.activeLayer)),
      ...buildMepTeeEntities(tees, drawing.activeLayer),
    ];
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, prev, nextEntities, t("mep.runAdded")),
    );
    const clearance = checkMepStructuralClearances(drawing, nextRuns);
    setClashes(clearance);
    setNotice(
      tees.length > 0
        ? t("mep.routeAddedSummary", {
            tees: String(tees.length),
            issues: String(clearance.length),
          })
        : t("mep.clearanceSummary", { count: String(clearance.length) }),
    );
  };

  const toggleCanvasRoute = () => {
    if (routingActive) {
      clearWorkspaceCanvasTool();
      return;
    }
    const sizeMm = Math.max(25, Number(sizeRaw) || 300);
    const z = Number(elevRaw) || 2750;
    const slopePct = Math.max(0, Number(slopeRaw) || 0);
    const flowLps = Math.max(0, Number(flowRaw) || 0);
    const isAir = system === "supplyAir" || system === "returnAir";
    setWorkspaceCanvasTool({
      kind: "mepRoute",
      drawingId: drawing.id,
      system,
      sizeMm,
      heightMm: isAir ? Math.round(sizeMm * 0.6) : sizeMm,
      elevationMm: z,
      slopePct,
      flowLps,
      points: [],
      onCommit: (pts2d) => {
        if (pts2d.length < 2) {
          setNotice(t("mep.routeNeedPoints"));
          return;
        }
        commitRunPoints(buildSlopedMepPoints(pts2d, z, slopePct));
      },
    });
  };

  const routeFromSelection = () => {
    const z = Number(elevRaw) || 2750;
    const slopePct = Math.max(0, Number(slopeRaw) || 0);
    const pts = extractMepRouteFromSelection(drawing, z, slopePct);
    if (!pts) {
      setNotice(t("mep.routeNoSelection"));
      return;
    }
    commitRunPoints(pts);
  };

  const handleSystemChange = (nextSys: MepSystemKind) => {
    setSystem(nextSys);
    setSizing(null);
    if (nextSys === "sanitary") setSlopeRaw("2");
    else setSlopeRaw("0");
    if (nextSys === "supplyAir" || nextSys === "returnAir") setFlowRaw("250");
    else setFlowRaw("2");
  };

  const autoSize = () => {
    const flowLps = Math.max(0.1, Number(flowRaw) || 1);
    const res = sizeMepConduit(system, flowLps);
    setSizing(res);
    setSizeRaw(String(res.sizeMm));
    setNotice(
      t("mep.sizedSummary", {
        size: String(res.sizeMm),
        vel: String(res.velocityMps),
      }),
    );
  };

  const clearRuns = () => {
    const prev = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === MEP_OWNER);
    if (prev.length > 0) {
      historyFor(drawing).execute(
        new ModifyEntitiesCommand(drawing, prev, [], t("mep.cleared")),
      );
    }
    setRuns([]);
    setClashes([]);
    clearWorkspaceCanvasTool();
    setNotice(t("mep.cleared"));
  };

  const emitRiser = () => {
    if (runs.length === 0) return;
    const entities = buildMepRiserDiagramEntities(runs, drawing.activeLayer);
    if (entities.length === 0) return;
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, [], entities, t("mep.riserBtn")),
    );
    setNotice(t("mep.riserEmitted", { count: String(runs.length) }));
  };

  const exportEquipmentCsv = () => {
    const items = buildDefaultMepEquipment(runs);
    try {
      const blob = new Blob([mepEquipmentScheduleToCsv(items)], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "mep-equipment-schedule.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Headless/jsdom environment
    }
  };

  const focusClashSolid = (solidId: string) => {
    const ent = drawing.get(solidId);
    if (!ent) return;
    drawing.setSelection([ent.id]);
    const b = entityBounds(ent);
    const pad = Math.max(400, Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.3);
    bus.emit("view:fitBounds", { minX: b.minX - pad, minY: b.minY - pad, maxX: b.maxX + pad, maxY: b.maxY + pad });
  };

  const network = analyzeMepNetwork(runs, detectMepTees(runs));

  const addSampleRun = () => {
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

  const exportCsv = () => {
    try {
      const blob = new Blob([mepScheduleToCsv(runs)], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "mep-schedule.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Headless/jsdom environment
    }
  };

  return (
    <div
      data-testid="mep-workspace-panel"
      onContextMenu={menu.open}
      style={{ display: "flex", flexDirection: "column", gap: 8, padding: 10, fontSize: 12 }}
    >
      <PanelMenu anchor={menu.anchor} onClose={menu.close} items={panelLevelItems(session, "mep")} />
      <WorkspaceHeader
        title={t("mep.title")}
        testId="mep-workspace-header"
        metrics={[
          { label: t("mep.metric.system"), value: systemLabel(system) },
          { label: t("mep.metric.size"), value: [sizeRaw, "mm"].join(" ") },
          { label: t("mep.metric.tees"), value: String(teeCount), accent: teeCount > 0 },
          { label: t("mep.metric.runs"), value: String(runs.length), accent: runs.length > 0 },
        ]}
        actions={[
          {
            label: t("mepStudio.openStudio"),
            onClick: () => bus.emit("pane:mode", { documentId: drawing.id, mode: "mep" }),
          },
          { label: t("mep.metric.autoSize"), onClick: autoSize, primary: true },
        ]}
      />
      <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("mep.desc")}</div>

      <Select
        value={system}
        ariaLabel={t("mep.systemLabel")}
        options={SYSTEM_OPTIONS.map((s) => ({ value: s, label: systemLabel(s) }))}
        onChange={(v) => handleSystemChange(v as MepSystemKind)}
      />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6 }}>
        <label style={colStyle}>
          <span>{t("mep.sizeLabel")}</span>
          <input type="text" inputMode="decimal" value={sizeRaw} onChange={(e) => setSizeRaw(e.target.value)} style={numInput} />
        </label>
        <label style={colStyle}>
          <span>{t("mep.elevLabel")}</span>
          <input type="text" inputMode="decimal" value={elevRaw} onChange={(e) => setElevRaw(e.target.value)} style={numInput} />
        </label>
        <label style={colStyle}>
          <span>{t("mep.flowLabel")}</span>
          <input type="text" inputMode="decimal" value={flowRaw} onChange={(e) => setFlowRaw(e.target.value)} style={numInput} />
        </label>
        <label style={colStyle}>
          <span>{t("mep.slopeLabel")}</span>
          <input type="text" inputMode="decimal" value={slopeRaw} onChange={(e) => setSlopeRaw(e.target.value)} style={numInput} />
        </label>
      </div>

      <div style={{ display: "flex", gap: 6 }}>
        <button
          type="button"
          data-testid="mep-route-canvas-btn"
          style={routingActive ? btnPrimary : btnStyle}
          onClick={toggleCanvasRoute}
        >
          {t("mep.routeCanvasBtn")}
        </button>
        <button
          type="button"
          data-testid="mep-route-selection-btn"
          style={btnStyle}
          onClick={routeFromSelection}
        >
          {t("mep.routeSelectionBtn")}
        </button>
      </div>

      {routingActive && toolSnap?.kind === "mepRoute" && (
        <div
          data-testid="mep-route-banner"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 6,
            padding: 6,
            borderRadius: 3,
            border: "1px solid var(--accent)",
            background: "var(--bg-elev)",
            fontSize: 10.5,
          }}
        >
          <span>{t("mep.routeBanner", { count: String(toolSnap.points.length) })}</span>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              data-testid="mep-route-finish-btn"
              style={btnPrimary}
              disabled={toolSnap.points.length < 2}
              onClick={() => {
                const pts = toolSnap.points;
                clearWorkspaceCanvasTool();
                toolSnap.onCommit(pts);
              }}
            >
              {t("mep.routeFinishBtn")}
            </button>
            <button type="button" style={btnStyle} onClick={clearWorkspaceCanvasTool}>
              {t("mep.routeCancelBtn")}
            </button>
          </div>
        </div>
      )}

      <div style={{ display: "flex", gap: 6 }}>
        <button type="button" data-testid="mep-autosize-btn" style={btnStyle} onClick={autoSize}>
          {t("mep.autoSizeBtn")}
        </button>
        <button type="button" data-testid="mep-add-btn" style={btnPrimary} onClick={addSampleRun}>
          {t("mep.addRunBtn")}
        </button>
      </div>

      <div style={{ display: "flex", gap: 6 }}>
        <button type="button" style={btnStyle} disabled={runs.length === 0} onClick={exportCsv}>
          {t("mep.exportCsv")}
        </button>
        <button type="button" data-testid="mep-equip-csv-btn" style={btnStyle} disabled={runs.length === 0} onClick={exportEquipmentCsv}>
          {t("mep.equipCsvBtn")}
        </button>
      </div>

      <div style={{ display: "flex", gap: 6 }}>
        <button type="button" data-testid="mep-riser-btn" style={btnStyle} disabled={runs.length === 0} onClick={emitRiser}>
          {t("mep.riserBtn")}
        </button>
        <button type="button" data-testid="mep-clear-btn" style={btnStyle} disabled={runs.length === 0} onClick={clearRuns}>
          {t("mep.clearBtn")}
        </button>
      </div>

      {runs.length > 0 && (
        <div
          data-testid="mep-network-summary"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 4,
            padding: 6,
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg-panel)",
            fontSize: 10.5,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>{t("mep.net.pressureDrop")}: <strong>{network.totalPressureDropPa} Pa</strong></span>
            <span>{t("mep.net.peakVel")}: <strong>{network.peakVelocityMps} m/s</strong></span>
          </div>
          {network.overVelocityRunIds.length > 0 && (
            <div style={{ color: "#ef4444" }}>
              {t("mep.net.overVelocity", { count: String(network.overVelocityRunIds.length) })}
            </div>
          )}
          {clashes.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              {clashes.slice(0, 8).map((c, idx) => (
                <button
                  key={`${c.runId}-${c.solidId}-${idx}`}
                  type="button"
                  onClick={() => focusClashSolid(c.solidId)}
                  style={{
                    padding: "2px 6px",
                    borderRadius: 3,
                    border: "1px solid #ef4444",
                    background: "rgba(239,68,68,0.12)",
                    color: "var(--text)",
                    fontSize: 10,
                    cursor: "pointer",
                  }}
                >
                  {c.runId} ↔ {c.solidId} ({c.minDistanceMm} mm)
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {sizing && (
        <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
          {t("mep.pressureLabel")}: {String(sizing.pressureDropPaPerM)} Pa/m
        </div>
      )}

      {notice && <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{notice}</div>}

      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {runs.map((r) => {
          const info = analyzeMepRun(r);
          return (
            <div
              key={r.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                padding: "4px 6px",
                borderRadius: 3,
                border: "1px solid var(--border)",
                background: "var(--bg-panel)",
                fontSize: 11,
              }}
            >
              <span>{r.name}</span>
              <span style={{ color: "var(--text-dim)" }}>
                {String(info.totalLengthM)}m · {String(info.fittingCount)} {t("mep.fittingsLabel")}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const colStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 2,
  minWidth: 0,
  fontSize: 10.5,
  color: "var(--text-dim)",
};

const numInput: React.CSSProperties = {
  width: "100%",
  minWidth: 0,
  boxSizing: "border-box",
  padding: "3px 6px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11,
};

const btnStyle: React.CSSProperties = {
  flex: 1,
  padding: "4px 6px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 11,
};

const btnPrimary: React.CSSProperties = {
  ...btnStyle,
  borderColor: "var(--accent)",
  fontWeight: 600,
};
