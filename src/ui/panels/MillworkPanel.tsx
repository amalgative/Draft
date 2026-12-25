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
import { bus } from "../../ipc/bus";
import { setDocumentMode } from "../../state/documents";
import { DEFAULT_CAM_STOCK, getCamSetup, setCamSetup } from "../../state/camSetupStore";
import {
  clearWorkspaceCanvasTool,
  getWorkspaceCanvasTool,
  setWorkspaceCanvasTool,
  subscribeWorkspaceCanvasTool,
} from "../../state/workspaceCanvasTool";
import {
  getMillworkStudioState,
  subscribeWorkspaceStudios,
  updateMillworkStudioState,
} from "../../state/workspaceStudiosStore";
import {
  buildCabinet3DEntities,
  buildCabinetElevationEntities,
  buildCabinetShopDrawingEntities,
  buildFlatCutListEntities,
  CABINET_PRESETS,
  computeMillworkHardwareBom,
  cutListToCsv,
  estimateMillworkCost,
  generateCabinetCutList,
  MILLWORK_OWNER,
  millworkBomToCsv,
  type CabinetSpec,
} from "../../engine/workspaces/millwork";

export function MillworkPanel({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const menu = usePanelMenu();
  const initialPreset = CABINET_PRESETS[0]!;
  const [, bump] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [placedSeq, setPlacedSeq] = useState(0);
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
    presetId,
    widthRaw,
    depthRaw,
    heightRaw,
    shelvesRaw,
    doorsRaw,
    drawersRaw,
    sheetW,
    sheetH,
    overcut,
  } = getMillworkStudioState(drawing);
  const setPresetId = (v: string) => updateMillworkStudioState(drawing, { presetId: v });
  const setWidthRaw = (v: string) => updateMillworkStudioState(drawing, { widthRaw: v });
  const setDepthRaw = (v: string) => updateMillworkStudioState(drawing, { depthRaw: v });
  const setHeightRaw = (v: string) => updateMillworkStudioState(drawing, { heightRaw: v });
  const setShelvesRaw = (v: string) => updateMillworkStudioState(drawing, { shelvesRaw: v });
  const setDoorsRaw = (v: string) => updateMillworkStudioState(drawing, { doorsRaw: v });
  const setDrawersRaw = (v: string) => updateMillworkStudioState(drawing, { drawersRaw: v });
  const setSheetW = (v: string) => updateMillworkStudioState(drawing, { sheetW: v });
  const setSheetH = (v: string) => updateMillworkStudioState(drawing, { sheetH: v });
  const setOvercut = (v: "none" | "dogbone" | "tbone") =>
    updateMillworkStudioState(drawing, { overcut: v });
  const placeActive = toolSnap?.kind === "millworkPlace" && toolSnap.drawingId === drawing.id;

  const basePreset = CABINET_PRESETS.find((p) => p.id === presetId) ?? initialPreset;
  const spec: CabinetSpec = {
    ...basePreset,
    width: Math.max(150, Number(widthRaw) || basePreset.width),
    depth: Math.max(150, Number(depthRaw) || basePreset.depth),
    height: Math.max(200, Number(heightRaw) || basePreset.height),
    shelfCount: Math.max(0, Math.floor(Number(shelvesRaw) || 0)),
    doorCount: Math.max(0, Math.floor(Number(doorsRaw) || 0)),
    drawerCount: Math.max(0, Math.floor(Number(drawersRaw) || 0)),
  };
  const parts = generateCabinetCutList(spec);
  const bom = computeMillworkHardwareBom(spec, parts);
  const cost = estimateMillworkCost(
    spec,
    parts,
    bom,
    Math.max(400, Number(sheetW) || 2440),
    Math.max(400, Number(sheetH) || 1220),
  );

  const selectPreset = (nextId: string) => {
    setPresetId(nextId);
    const p = CABINET_PRESETS.find((c) => c.id === nextId);
    if (!p) return;
    setWidthRaw(String(p.width));
    setDepthRaw(String(p.depth));
    setHeightRaw(String(p.height));
    setShelvesRaw(String(p.shelfCount));
    setDoorsRaw(String(p.doorCount));
    setDrawersRaw(String(p.drawerCount ?? 0));
  };

  const insertElevation = () => {
    const prev = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === MILLWORK_OWNER);
    const next = buildCabinetElevationEntities(spec, drawing.activeLayer);
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, prev, next, t("millwork.elevationInserted")),
    );
    setNotice(t("millwork.elevationInserted"));
  };

  const insert3d = () => {
    const prev = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === MILLWORK_OWNER);
    const next = buildCabinet3DEntities(spec, drawing.activeLayer);
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, prev, next, t("millwork.inserted3d")),
    );
    setNotice(t("millwork.inserted3d"));
  };

  const insertFlatCutList = () => {
    const w = Math.max(400, Number(sheetW) || 2440);
    const h = Math.max(400, Number(sheetH) || 1220);
    const res = buildFlatCutListEntities(parts, drawing.activeLayer, {
      sheetWidth: w,
      sheetHeight: h,
      cornerOvercut: overcut,
    });
    const prev = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === MILLWORK_OWNER);
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, prev, res.entities, t("millwork.nestedDone")),
    );
    setNotice(t("millwork.nestedSummary", { sheets: String(res.nest.sheetCount) }));
  };

  const insertShopSheet = () => {
    const prev = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === MILLWORK_OWNER);
    const next = buildCabinetShopDrawingEntities(spec, parts, bom, drawing.activeLayer);
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, prev, next, t("millwork.shopSheetBtn")),
    );
    setNotice(t("millwork.shopSheetDone"));
  };

  const sendToCam = () => {
    const w = Math.max(400, Number(sheetW) || 2440);
    const h = Math.max(400, Number(sheetH) || 1220);
    insertFlatCutList();
    const curCam = getCamSetup(drawing);
    const ops =
      curCam.operations.length > 0
        ? curCam.operations
        : [
            {
              id: ["mw-prof", String(Date.now())].join("-"),
              kind: "profile" as const,
              name: spec.name,
              enabled: true,
              toolId: curCam.activeToolId,
              cutDepth: spec.panelThickness,
              stepoverPct: 45,
              tabsCount: 4,
            },
          ];
    setCamSetup(drawing, {
      ...curCam,
      operations: ops,
      stock: {
        ...DEFAULT_CAM_STOCK,
        enabled: true,
        width: w,
        height: h,
        thickness: spec.panelThickness,
      },
      material: "plywood",
    });
    setDocumentMode(drawing, "cam");
  };

  const exportBomCsv = () => {
    try {
      const blob = new Blob([millworkBomToCsv(spec, parts, bom, cost)], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = [spec.id, "bom.csv"].join("-");
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Headless/jsdom environment
    }
  };

  const exportCsv = () => {
    try {
      const blob = new Blob([cutListToCsv(parts)], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${spec.id}-cutlist.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Headless/jsdom environment
    }
  };

  const togglePlaceCanvas = () => {
    if (placeActive) {
      clearWorkspaceCanvasTool();
      return;
    }
    setWorkspaceCanvasTool({
      kind: "millworkPlace",
      drawingId: drawing.id,
      spec,
      rotationDeg: 0,
      onPlace: (x, y, rotationDeg) => {
        setPlacedSeq((n) => {
          const nextIdx = n + 1;
          const entities = buildCabinet3DEntities(spec, drawing.activeLayer, { x, y }, {
            idPrefix: `${spec.id}_${nextIdx}`,
            rotationDeg,
          });
          historyFor(drawing).execute(
            new ModifyEntitiesCommand(drawing, [], entities, t("millwork.inserted3d")),
          );
          return nextIdx;
        });
        setNotice(t("millwork.inserted3d"));
      },
    });
  };

  const clearPlaced = () => {
    const prev = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === MILLWORK_OWNER);
    if (prev.length > 0) {
      historyFor(drawing).execute(
        new ModifyEntitiesCommand(drawing, prev, [], t("millwork.clearBtn")),
      );
    }
    setPlacedSeq(0);
    clearWorkspaceCanvasTool();
  };

  const hardwareTotal = bom.cupHinges + bom.drawerSlidePairs + bom.pulls + bom.shelfPins;

  return (
    <div
      data-testid="millwork-workspace-panel"
      onContextMenu={menu.open}
      style={{ display: "flex", flexDirection: "column", gap: 8, padding: 10, fontSize: 12 }}
    >
      <PanelMenu anchor={menu.anchor} onClose={menu.close} items={panelLevelItems(session, "millwork")} />
      <WorkspaceHeader
        title={t("millwork.title")}
        testId="millwork-workspace-header"
        metrics={[
          { label: t("millwork.metric.size"), value: [spec.width, spec.height].join("×") },
          { label: t("millwork.metric.parts"), value: String(parts.length), accent: true },
          { label: t("millwork.metric.hardware"), value: String(hardwareTotal) },
        ]}
        actions={[
          {
            label: t("millworkStudio.openStudio"),
            onClick: () => bus.emit("pane:mode", { documentId: drawing.id, mode: "millwork" }),
          },
          { label: t("millwork.placeCanvasBtn"), onClick: togglePlaceCanvas, primary: true },
        ]}
      />
      <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("millwork.desc")}</div>

      <Select
        value={presetId}
        ariaLabel={t("millwork.presetLabel")}
        options={CABINET_PRESETS.map((p) => ({ value: p.id, label: p.name }))}
        onChange={selectPreset}
      />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 4 }}>
        <label style={colStyle}>
          <span>{t("millwork.widthLabel")}</span>
          <input type="text" inputMode="decimal" value={widthRaw} onChange={(e) => setWidthRaw(e.target.value)} style={numInput} />
        </label>
        <label style={colStyle}>
          <span>{t("millwork.depthLabel")}</span>
          <input type="text" inputMode="decimal" value={depthRaw} onChange={(e) => setDepthRaw(e.target.value)} style={numInput} />
        </label>
        <label style={colStyle}>
          <span>{t("millwork.heightLabel")}</span>
          <input type="text" inputMode="decimal" value={heightRaw} onChange={(e) => setHeightRaw(e.target.value)} style={numInput} />
        </label>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 4 }}>
        <label style={colStyle}>
          <span>{t("millwork.shelvesLabel")}</span>
          <input type="text" inputMode="numeric" value={shelvesRaw} onChange={(e) => setShelvesRaw(e.target.value)} style={numInput} />
        </label>
        <label style={colStyle}>
          <span>{t("millwork.doorsLabel")}</span>
          <input type="text" inputMode="numeric" value={doorsRaw} onChange={(e) => setDoorsRaw(e.target.value)} style={numInput} />
        </label>
        <label style={colStyle}>
          <span>{t("millwork.drawersLabel")}</span>
          <input type="text" inputMode="numeric" value={drawersRaw} onChange={(e) => setDrawersRaw(e.target.value)} style={numInput} />
        </label>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6 }}>
        <label style={colStyle}>
          <span>{t("millwork.sheetW")}</span>
          <input type="text" inputMode="decimal" value={sheetW} onChange={(e) => setSheetW(e.target.value)} style={numInput} />
        </label>
        <label style={colStyle}>
          <span>{t("millwork.sheetH")}</span>
          <input type="text" inputMode="decimal" value={sheetH} onChange={(e) => setSheetH(e.target.value)} style={numInput} />
        </label>
      </div>

      <Select
        value={overcut}
        ariaLabel={t("millwork.overcutLabel")}
        options={[
          { value: "none", label: t("millwork.overcut.none") },
          { value: "dogbone", label: t("millwork.overcut.dogbone") },
          { value: "tbone", label: t("millwork.overcut.tbone") },
        ]}
        onChange={(v) => setOvercut(v as "none" | "dogbone" | "tbone")}
      />

      <div style={{ display: "flex", gap: 6 }}>
        <button
          type="button"
          data-testid="millwork-place-canvas-btn"
          style={placeActive ? btnPrimary : btnStyle}
          onClick={togglePlaceCanvas}
        >
          {t("millwork.placeCanvasBtn")}
        </button>
        <button
          type="button"
          data-testid="millwork-clear-btn"
          style={btnStyle}
          disabled={placedSeq === 0}
          onClick={clearPlaced}
        >
          {t("millwork.clearBtn")}
        </button>
      </div>

      {placeActive && toolSnap?.kind === "millworkPlace" && (
        <div style={{ fontSize: 10.5, color: "var(--accent)" }}>
          {t("millwork.placeCanvasHint", { deg: String(toolSnap.rotationDeg) })}
        </div>
      )}

      <div style={{ display: "flex", gap: 6 }}>
        <button type="button" style={btnStyle} onClick={insert3d}>
          {t("millwork.insert3d")}
        </button>
        <button
          type="button"
          data-testid="millwork-elevation-btn"
          style={btnStyle}
          onClick={insertElevation}
        >
          {t("millwork.elevationBtn")}
        </button>
        <button type="button" style={btnStyle} onClick={insertFlatCutList}>
          {t("millwork.nestBtn")}
        </button>
      </div>

      <div style={{ display: "flex", gap: 6 }}>
        <button type="button" style={btnPrimary} onClick={sendToCam}>
          {t("millwork.sendToCam")}
        </button>
        <button type="button" data-testid="millwork-shop-sheet-btn" style={btnStyle} onClick={insertShopSheet}>
          {t("millwork.shopSheetBtn")}
        </button>
      </div>

      <div style={{ display: "flex", gap: 6 }}>
        <button type="button" style={btnStyle} onClick={exportCsv}>
          {t("millwork.exportCsv")}
        </button>
        <button type="button" data-testid="millwork-bom-csv-btn" style={btnStyle} onClick={exportBomCsv}>
          {t("millwork.bomCsvBtn")}
        </button>
      </div>

      {notice && <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{notice}</div>}

      <div
        data-testid="millwork-hardware-bom"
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
        <span>{t("millwork.bom.hinges")}: {String(bom.cupHinges)}</span>
        <span>{t("millwork.bom.slides")}: {String(bom.drawerSlidePairs)}</span>
        <span>{t("millwork.bom.pulls")}: {String(bom.pulls)}</span>
        <span>{t("millwork.bom.pins")}: {String(bom.shelfPins)}</span>
        <span style={{ gridColumn: "1 / -1", color: "var(--text-dim)" }}>
          {t("millwork.bom.edgeBand")}: {String(bom.edgeBandingM)} m
        </span>
        <span style={{ gridColumn: "1 / -1", fontWeight: 600 }}>
          {t("millwork.bom.estCost", {
            sheets: String(cost.sheetCount),
            total: cost.totalCostUsd.toFixed(0),
          })}
        </span>
      </div>

      <div style={{ fontSize: 10.5, textTransform: "uppercase", color: "var(--text-dim)" }}>
        {t("millwork.cutListHeading")} ({parts.length})
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
        {parts.map((part) => (
          <div
            key={part.id}
            style={{
              display: "flex",
              justifyContent: "space-between",
              padding: "3px 6px",
              borderRadius: 3,
              background: "var(--bg-panel)",
              border: "1px solid var(--border)",
              fontSize: 11,
            }}
          >
            <span>{part.name} ×{part.quantity}</span>
            <span style={{ color: "var(--text-dim)" }}>
              {String(Math.round(part.length))}×{String(Math.round(part.width))}
            </span>
          </div>
        ))}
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
