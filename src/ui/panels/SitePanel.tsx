import { useEffect, useState } from "react";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { bus } from "../../ipc/bus";
import { PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";
import { WorkspaceHeader } from "./WorkspaceHeader";
import { historyFor } from "../../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import {
  clearWorkspaceCanvasTool,
  getWorkspaceCanvasTool,
  setWorkspaceCanvasTool,
  subscribeWorkspaceCanvasTool,
} from "../../state/workspaceCanvasTool";
import {
  getSiteStudioState,
  subscribeWorkspaceStudios,
  updateSiteStudioState,
} from "../../state/workspaceStudiosStore";
import {
  analyzeTopoSlope,
  appendSurveySpotCsv,
  buildContourLabelEntities,
  buildDrainageArrowEntities,
  buildGradingPadEntities,
  buildSetbackEntities,
  buildTopoEntities,
  buildTopoGrid,
  buildTopoSurfaceEntity,
  computeCutFill,
  computeDrainageArrows,
  extractContours,
  extractPadFromSelection,
  formatEarthworkCsv,
  parseSurveyCsv,
  SITE_OWNER,
  solveBalancedPadElevation,
  type CutFillResult,
  type SlopeAnalysis,
} from "../../engine/workspaces/siteCivil";

export function SitePanel({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const menu = usePanelMenu();
  const [, bump] = useState(0);
  const [showContourLabels, setShowContourLabels] = useState(true);
  const [cutFill, setCutFill] = useState<CutFillResult | null>(null);
  const [slope, setSlope] = useState<SlopeAnalysis | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [padBounds, setPadBounds] = useState<{
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  } | null>(null);
  const [toolSnap, setToolSnap] = useState(() => getWorkspaceCanvasTool());

  useEffect(() => {
    const u1 = subscribeWorkspaceCanvasTool(() => setToolSnap(getWorkspaceCanvasTool()));
    const u2 = subscribeWorkspaceStudios(drawing, () => bump((n) => n + 1));
    return () => {
      u1();
      u2();
    };
  }, [drawing]);

  const {
    csvText,
    intervalRaw,
    padElevRaw,
    include3dMesh,
    showSetbacks: drawSetbacks,
    showDrainage,
    sbFront,
    sbBack,
    sbLeft,
    sbRight,
  } = getSiteStudioState(drawing);
  const setCsvText = (v: string) => updateSiteStudioState(drawing, { csvText: v });
  const setIntervalRaw = (v: string) => updateSiteStudioState(drawing, { intervalRaw: v });
  const setPadElevRaw = (v: string) => updateSiteStudioState(drawing, { padElevRaw: v });
  const setInclude3dMesh = (v: boolean) => updateSiteStudioState(drawing, { include3dMesh: v });
  const setDrawSetbacks = (v: boolean) => updateSiteStudioState(drawing, { showSetbacks: v });
  const setShowDrainage = (v: boolean) => updateSiteStudioState(drawing, { showDrainage: v });
  const setSbFront = (v: string) => updateSiteStudioState(drawing, { sbFront: v });
  const setSbBack = (v: string) => updateSiteStudioState(drawing, { sbBack: v });
  const setSbLeft = (v: string) => updateSiteStudioState(drawing, { sbLeft: v });
  const setSbRight = (v: string) => updateSiteStudioState(drawing, { sbRight: v });

  const padToolActive = toolSnap?.kind === "sitePad" && toolSnap.drawingId === drawing.id;
  const spotToolActive = toolSnap?.kind === "siteSpot" && toolSnap.drawingId === drawing.id;

  const generateTopo = (
    overrideCsv?: string,
    overridePad?: { minX: number; minY: number; maxX: number; maxY: number } | null,
  ) => {
    const pts = parseSurveyCsv(overrideCsv ?? csvText);
    if (pts.length < 3) {
      setNotice(t("site.needPoints"));
      return;
    }
    const grid = buildTopoGrid(pts, 24);
    const interval = Math.max(0.1, Number(intervalRaw) || 0.5);
    const contours = extractContours(grid, interval);
    const padElev = Number(padElevRaw) || 101.8;
    const customPad = overridePad === undefined ? padBounds : overridePad;
    const pad = customPad
      ? { ...customPad, elevation: padElev }
      : {
          minX: grid.minX + (grid.maxX - grid.minX) * 0.25,
          maxX: grid.minX + (grid.maxX - grid.minX) * 0.75,
          minY: grid.minY + (grid.maxY - grid.minY) * 0.25,
          maxY: grid.minY + (grid.maxY - grid.minY) * 0.75,
          elevation: padElev,
        };
    const cf = computeCutFill(grid, pad);
    const sl = analyzeTopoSlope(grid);
    setCutFill(cf);
    setSlope(sl);

    const prev = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === SITE_OWNER);
    const next = [
      ...buildTopoEntities(contours, drawing.activeLayer),
      ...(showContourLabels ? buildContourLabelEntities(contours, drawing.activeLayer) : []),
      ...(showDrainage ? buildDrainageArrowEntities(computeDrainageArrows(grid), drawing.activeLayer) : []),
      ...buildGradingPadEntities(pad, cf, drawing.activeLayer),
      ...(include3dMesh ? [buildTopoSurfaceEntity(grid, drawing.activeLayer)] : []),
      ...(drawSetbacks
        ? buildSetbackEntities(
            { minX: grid.minX, minY: grid.minY, maxX: grid.maxX, maxY: grid.maxY },
            {
              front: Math.max(0, Number(sbFront) || 0),
              back: Math.max(0, Number(sbBack) || 0),
              left: Math.max(0, Number(sbLeft) || 0),
              right: Math.max(0, Number(sbRight) || 0),
            },
            drawing.activeLayer,
          )
        : []),
    ];
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, prev, next, t("site.topoGenerated")),
    );
    setNotice(t("site.topoSummary", { count: String(contours.length) }));
  };

  const toggleDrawPad = () => {
    if (padToolActive) {
      clearWorkspaceCanvasTool();
      return;
    }
    const padElev = Number(padElevRaw) || 101.8;
    setWorkspaceCanvasTool({
      kind: "sitePad",
      drawingId: drawing.id,
      elevation: padElev,
      firstCorner: null,
      onCommit: (minX, minY, maxX, maxY) => {
        const nextBounds = { minX, minY, maxX, maxY };
        setPadBounds(nextBounds);
        generateTopo(csvText, nextBounds);
      },
    });
  };

  const togglePickSpot = () => {
    if (spotToolActive) {
      clearWorkspaceCanvasTool();
      return;
    }
    const padElev = Number(padElevRaw) || 101.8;
    setWorkspaceCanvasTool({
      kind: "siteSpot",
      drawingId: drawing.id,
      elevation: padElev,
      onPlace: (x, y) => {
        const nextCsv = appendSurveySpotCsv(csvText, x, y, padElev);
        setCsvText(nextCsv);
        generateTopo(nextCsv, padBounds);
      },
    });
  };

  const padFromSelection = () => {
    const padElev = Number(padElevRaw) || 101.8;
    const extracted = extractPadFromSelection(drawing, padElev);
    if (!extracted) {
      setNotice(t("site.padNoSelection"));
      return;
    }
    const nextBounds = {
      minX: extracted.minX,
      minY: extracted.minY,
      maxX: extracted.maxX,
      maxY: extracted.maxY,
    };
    setPadBounds(nextBounds);
    generateTopo(csvText, nextBounds);
  };

  const handleAutoBalance = () => {
    const pts = parseSurveyCsv(csvText);
    if (pts.length < 3) {
      setNotice(t("site.needPoints"));
      return;
    }
    const grid = buildTopoGrid(pts, 24);
    const bounds = padBounds ?? {
      minX: grid.minX + (grid.maxX - grid.minX) * 0.25,
      maxX: grid.minX + (grid.maxX - grid.minX) * 0.75,
      minY: grid.minY + (grid.maxY - grid.minY) * 0.25,
      maxY: grid.minY + (grid.maxY - grid.minY) * 0.75,
    };
    const balanced = solveBalancedPadElevation(grid, bounds);
    setPadElevRaw(String(balanced.elevation));
    setCutFill(balanced.cutFill);
    const interval = Math.max(0.1, Number(intervalRaw) || 0.5);
    const contours = extractContours(grid, interval);
    const sl = analyzeTopoSlope(grid);
    setSlope(sl);
    const pad = { ...bounds, elevation: balanced.elevation };
    const prev = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === SITE_OWNER);
    const next = [
      ...buildTopoEntities(contours, drawing.activeLayer),
      ...(showContourLabels ? buildContourLabelEntities(contours, drawing.activeLayer) : []),
      ...(showDrainage ? buildDrainageArrowEntities(computeDrainageArrows(grid), drawing.activeLayer) : []),
      ...buildGradingPadEntities(pad, balanced.cutFill, drawing.activeLayer),
      ...(include3dMesh ? [buildTopoSurfaceEntity(grid, drawing.activeLayer)] : []),
    ];
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, prev, next, t("site.balanceBtn")),
    );
    setNotice(t("site.balancedSummary", { elev: balanced.elevation.toFixed(2) }));
  };

  const exportEarthworkCsv = () => {
    if (!cutFill) return;
    const pts = parseSurveyCsv(csvText);
    const grid = pts.length >= 3 ? buildTopoGrid(pts, 16) : null;
    const pad = padBounds
      ? { ...padBounds, elevation: Number(padElevRaw) || 101.8 }
      : {
          minX: grid?.minX ?? 0,
          minY: grid?.minY ?? 0,
          maxX: grid?.maxX ?? 10000,
          maxY: grid?.maxY ?? 10000,
          elevation: Number(padElevRaw) || 101.8,
        };
    try {
      const blob = new Blob([formatEarthworkCsv(cutFill, slope, pad)], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "site-earthwork.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Ignore in headless/jsdom
    }
  };

  return (
    <div
      data-testid="site-workspace-panel"
      onContextMenu={menu.open}
      style={{ display: "flex", flexDirection: "column", gap: 8, padding: 10, fontSize: 12 }}
    >
      <PanelMenu anchor={menu.anchor} onClose={menu.close} items={panelLevelItems(session, "site")} />
      <WorkspaceHeader
        title={t("site.title")}
        testId="site-workspace-header"
        metrics={[
          { label: t("site.metric.interval"), value: [intervalRaw, "m"].join(" ") },
          { label: t("site.metric.cutFill"), value: cutFill ? [cutFill.netVolumeM3.toFixed(1), "m³"].join(" ") : "—", accent: Boolean(cutFill) },
          { label: t("site.metric.maxSlope"), value: slope ? slope.maxSlopePct.toFixed(1) + "%" : "—" },
        ]}
        actions={[
          {
            label: t("siteStudio.openStudio"),
            onClick: () => bus.emit("pane:mode", { documentId: drawing.id, mode: "site" }),
            testId: "site-panel-open-studio",
          },
          { label: t("site.metric.generate"), onClick: () => generateTopo(), primary: true },
        ]}
      />
      <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("site.desc")}</div>

      <label style={colStyle}>
        <span>{t("site.csvLabel")}</span>
        <textarea
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          rows={5}
          style={{
            padding: 6,
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg-app)",
            color: "var(--text)",
            fontFamily: "monospace",
            fontSize: 10.5,
          }}
        />
      </label>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6 }}>
        <label style={colStyle}>
          <span>{t("site.intervalLabel")}</span>
          <input type="text" inputMode="decimal" value={intervalRaw} onChange={(e) => setIntervalRaw(e.target.value)} style={numInput} />
        </label>
        <label style={colStyle}>
          <span>{t("site.padElevLabel")}</span>
          <input type="text" inputMode="decimal" value={padElevRaw} onChange={(e) => setPadElevRaw(e.target.value)} style={numInput} />
        </label>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, fontSize: 11 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <input
            type="checkbox"
            checked={include3dMesh}
            onChange={(e) => setInclude3dMesh(e.target.checked)}
          />
          <span>{t("site.mesh3dLabel")}</span>
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <input
            type="checkbox"
            checked={drawSetbacks}
            onChange={(e) => setDrawSetbacks(e.target.checked)}
          />
          <span>{t("site.setbacksLabel")}</span>
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <input
            type="checkbox"
            checked={showDrainage}
            onChange={(e) => setShowDrainage(e.target.checked)}
          />
          <span>{t("site.drainageLabel")}</span>
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <input
            type="checkbox"
            checked={showContourLabels}
            onChange={(e) => setShowContourLabels(e.target.checked)}
          />
          <span>{t("site.contourLabels")}</span>
        </label>
      </div>

      {drawSetbacks && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6 }}>
          <label style={colStyle}>
            <span>{t("site.setbackFront")}</span>
            <input type="text" inputMode="decimal" value={sbFront} onChange={(e) => setSbFront(e.target.value)} style={numInput} />
          </label>
          <label style={colStyle}>
            <span>{t("site.setbackBack")}</span>
            <input type="text" inputMode="decimal" value={sbBack} onChange={(e) => setSbBack(e.target.value)} style={numInput} />
          </label>
          <label style={colStyle}>
            <span>{t("site.setbackLeft")}</span>
            <input type="text" inputMode="decimal" value={sbLeft} onChange={(e) => setSbLeft(e.target.value)} style={numInput} />
          </label>
          <label style={colStyle}>
            <span>{t("site.setbackRight")}</span>
            <input type="text" inputMode="decimal" value={sbRight} onChange={(e) => setSbRight(e.target.value)} style={numInput} />
          </label>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 4 }}>
        <button
          type="button"
          data-testid="site-draw-pad-btn"
          style={padToolActive ? btnPrimary : btnStyle}
          onClick={toggleDrawPad}
        >
          {t("site.drawPadBtn")}
        </button>
        <button
          type="button"
          data-testid="site-pick-spot-btn"
          style={spotToolActive ? btnPrimary : btnStyle}
          onClick={togglePickSpot}
        >
          {t("site.pickSpotBtn")}
        </button>
        <button
          type="button"
          data-testid="site-pad-from-sel-btn"
          style={btnStyle}
          onClick={padFromSelection}
        >
          {t("site.padFromSelBtn")}
        </button>
      </div>

      {padToolActive && (
        <div style={{ fontSize: 10.5, color: "var(--accent)" }}>{t("site.drawPadHint")}</div>
      )}
      {spotToolActive && (
        <div style={{ fontSize: 10.5, color: "var(--accent)" }}>
          {t("site.pickSpotHint", { elev: padElevRaw })}
        </div>
      )}

      <div style={{ display: "flex", gap: 6 }}>
        <button type="button" data-testid="site-generate-btn" style={{ ...btnPrimary, flex: 1 }} onClick={() => generateTopo()}>
          {t("site.generateBtn")}
        </button>
        <button type="button" data-testid="site-balance-btn" style={btnStyle} onClick={handleAutoBalance}>
          {t("site.balanceBtn")}
        </button>
        <button type="button" data-testid="site-earthwork-csv-btn" style={btnStyle} disabled={!cutFill} onClick={exportEarthworkCsv}>
          {t("site.earthworkCsvBtn")}
        </button>
      </div>

      {notice && <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{notice}</div>}

      {cutFill && (
        <div
          data-testid="site-results-card"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gap: 4,
            padding: 6,
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg-panel)",
            fontSize: 11,
          }}
        >
          <span>{t("site.cutLabel")}: {String(cutFill.cutVolumeM3)}</span>
          <span>{t("site.fillLabel")}: {String(cutFill.fillVolumeM3)}</span>
          <span>{t("site.netLabel")}: {String(cutFill.netVolumeM3)}</span>
          <span>{t("site.areaLabel")}: {String(cutFill.areaM2)}</span>
          {slope && (
            <>
              <span>{t("site.maxSlopeLabel")}: {String(slope.maxSlopePct)}%</span>
              <span>{t("site.avgSlopeLabel")}: {String(slope.avgSlopePct)}%</span>
            </>
          )}
        </div>
      )}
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
  background: "var(--bg-app)",
  color: "var(--text)",
  fontSize: 11,
};

const btnStyle: React.CSSProperties = {
  padding: "4px 6px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg-elev)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 10.5,
};

const btnPrimary: React.CSSProperties = {
  padding: "5px 8px",
  borderRadius: 3,
  border: "1px solid var(--accent)",
  background: "var(--bg-panel)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 11,
  fontWeight: 600,
};
