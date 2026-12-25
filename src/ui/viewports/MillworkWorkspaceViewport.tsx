/**
 * Dedicated full-canvas **Millwork & Casework Studio** viewport.
 *
 * Replaces the default 2D drawing canvas when the user switches to the `Millwork`
 * workspace mode (`pane:mode: "millwork"`). Provides a 3-column fabrication studio:
 *  - Left: preset picker, cabinet dimensions, sheet size, and overcut controls
 *  - Center: `Sheet Nesting` (interactive SVG nested sheet layout) |
 *    `Elevation & Parts` (parametric SVG elevation + cut list) |
 *    `Hardware & Cost` (hardware BOM + material cost estimate)
 *  - Right: live yield, sheet count, and cost metrics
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
import { DEFAULT_CAM_STOCK, getCamSetup, setCamSetup } from "../../state/camSetupStore";
import { nestParts2d } from "../../engine/cam/nest2d";
import {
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
import {
  getMillworkStudioState,
  subscribeWorkspaceStudios,
  updateMillworkStudioState,
} from "../../state/workspaceStudiosStore";
import { Select } from "../common/Select";

const View3D = lazy(() => import("../View3D").then((m) => ({ default: m.View3D })));

const PART_COLORS = ["#3b82f6", "#22c55e", "#f59e0b", "#a855f7", "#06b6d4", "#ec4899", "#84cc16", "#f97316"] as const;

const UNIT_MM = " mm";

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

export function MillworkWorkspaceViewport({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const [, bump] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => subscribeWorkspaceStudios(drawing, () => bump((n) => n + 1)), [drawing]);

  const initialPreset = CABINET_PRESETS[0]!;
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
    tab,
    activeSheet,
    show3dPreview,
    runItems,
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
  const setTab = (v: "nesting" | "elevation" | "bom") =>
    updateMillworkStudioState(drawing, { tab: v });
  const setActiveSheet = (v: number) => updateMillworkStudioState(drawing, { activeSheet: v });
  const setShow3dPreview = (v: boolean) => updateMillworkStudioState(drawing, { show3dPreview: v });

  const basePreset = CABINET_PRESETS.find((p) => p.id === presetId) ?? initialPreset;
  const spec: CabinetSpec = useMemo(
    () => ({
      ...basePreset,
      width: Math.max(150, Number(widthRaw) || basePreset.width),
      depth: Math.max(150, Number(depthRaw) || basePreset.depth),
      height: Math.max(200, Number(heightRaw) || basePreset.height),
      shelfCount: Math.max(0, Math.floor(Number(shelvesRaw) || 0)),
      doorCount: Math.max(0, Math.floor(Number(doorsRaw) || 0)),
      drawerCount: Math.max(0, Math.floor(Number(drawersRaw) || 0)),
    }),
    [basePreset, widthRaw, depthRaw, heightRaw, shelvesRaw, doorsRaw, drawersRaw],
  );

  const sheetWidthNum = Math.max(400, Number(sheetW) || 2440);
  const sheetHeightNum = Math.max(400, Number(sheetH) || 1220);

  const activeSpecs = useMemo(
    () => (runItems.length > 0 ? runItems : [spec]),
    [runItems, spec],
  );

  const parts = useMemo(() => {
    if (activeSpecs.length === 1) return generateCabinetCutList(activeSpecs[0]!);
    return activeSpecs.flatMap((sp, idx) =>
      generateCabinetCutList(sp).map((p) => ({
        ...p,
        id: "c" + (idx + 1) + "-" + p.id,
        name: "C" + (idx + 1) + " " + p.name,
      })),
    );
  }, [activeSpecs]);
  const bom = useMemo(() => {
    const acc = { cupHinges: 0, drawerSlidePairs: 0, pulls: 0, shelfPins: 0, edgeBandingM: 0 };
    for (const sp of activeSpecs) {
      const b = computeMillworkHardwareBom(sp, generateCabinetCutList(sp));
      acc.cupHinges += b.cupHinges;
      acc.drawerSlidePairs += b.drawerSlidePairs;
      acc.pulls += b.pulls;
      acc.shelfPins += b.shelfPins;
      acc.edgeBandingM += b.edgeBandingM;
    }
    return acc;
  }, [activeSpecs]);
  const cost = useMemo(
    () => estimateMillworkCost(spec, parts, bom, sheetWidthNum, sheetHeightNum),
    [spec, parts, bom, sheetWidthNum, sheetHeightNum],
  );

  const nest = useMemo(
    () =>
      nestParts2d(
        parts.map((p) => ({
          id: p.name,
          width: p.length,
          height: p.width,
          minX: 0,
          minY: 0,
          quantity: p.quantity,
        })),
        {
          sheetWidth: sheetWidthNum,
          sheetHeight: sheetHeightNum,
          spacing: 12,
          margin: 12,
          allowRotate90: true,
        },
      ),
    [parts, sheetWidthNum, sheetHeightNum],
  );

  const safeSheet = Math.min(activeSheet, Math.max(0, nest.sheetCount - 1));
  const sheetPlacements = nest.placements.filter((pl) => pl.sheetIndex === safeSheet);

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
    setActiveSheet(0);
  };

  const handleBackToModel = () => {
    setDocumentMode(drawing, getBimState(drawing) ? "bim" : "drafting");
    bus.emit("pane:mode", { documentId: drawing.id, mode: "2d" });
  };

  const insertShopSheet = () => {
    const prev = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === MILLWORK_OWNER);
    const next = buildCabinetShopDrawingEntities(spec, parts, bom, drawing.activeLayer);
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, prev, next, t("millworkStudio.insertShopSheet")),
    );
    setNotice(t("millwork.shopSheetDone"));
  };

  const insertFlatCutList = () => {
    const res = buildFlatCutListEntities(parts, drawing.activeLayer, {
      sheetWidth: sheetWidthNum,
      sheetHeight: sheetHeightNum,
      cornerOvercut: overcut,
    });
    const prev = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === MILLWORK_OWNER);
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, prev, res.entities, t("millwork.nestedDone")),
    );
    setNotice(t("millwork.nestedSummary", { sheets: String(res.nest.sheetCount) }));
  };

  const handleSendToCam = () => {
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
        width: sheetWidthNum,
        height: sheetHeightNum,
        thickness: spec.panelThickness,
      },
      material: "plywood",
    });
    setDocumentMode(drawing, "cam");
    bus.emit("pane:mode", { documentId: drawing.id, mode: "cam" });
  };

  const hardwareTotal = bom.cupHinges + bom.drawerSlidePairs + bom.pulls + bom.shelfPins;
  const partColorMap = new Map<string, string>();
  parts.forEach((p, idx) => partColorMap.set(p.name, PART_COLORS[idx % PART_COLORS.length]!));

  return (
    <div
      data-testid="millwork-studio-viewport"
      aria-label={t("millworkStudio.title")}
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
        data-testid="millwork-studio-toolbar"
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
        <strong style={{ fontSize: 11.5, marginRight: 2, whiteSpace: "nowrap" }}>{t("millworkStudio.openStudio")}</strong>
        <button
          type="button"
          data-testid="millwork-studio-tab-nesting"
          aria-pressed={tab === "nesting"}
          style={toolBtn(tab === "nesting")}
          onClick={() => setTab("nesting")}
        >
          {t("millworkStudio.tabNesting")}
        </button>
        <button
          type="button"
          data-testid="millwork-studio-tab-elevation"
          aria-pressed={tab === "elevation"}
          style={toolBtn(tab === "elevation")}
          onClick={() => setTab("elevation")}
        >
          {t("millworkStudio.tabElevation")}
        </button>
        <button
          type="button"
          data-testid="millwork-studio-tab-bom"
          aria-pressed={tab === "bom"}
          style={toolBtn(tab === "bom")}
          onClick={() => setTab("bom")}
        >
          {t("millworkStudio.tabBom")}
        </button>
        <button
          type="button"
          data-testid="millwork-studio-3d-toggle"
          aria-pressed={show3dPreview}
          style={toolBtn(show3dPreview)}
          onClick={() => setShow3dPreview(!show3dPreview)}
        >
          {t("workspace.mode.modeling3d.short")}
        </button>
        <div style={{ flex: 1, minWidth: 4 }} />
        <button type="button" data-testid="millwork-studio-send-cam" style={toolBtn(true)} onClick={handleSendToCam}>
          {t("millworkStudio.sendToCam")}
        </button>
        <button type="button" data-testid="millwork-studio-back-model" style={toolBtn(false)} onClick={handleBackToModel}>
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
          <span style={sectionHeading}>{t("millwork.presetLabel")}</span>
          <Select
            ariaLabel={t("millwork.presetLabel")}
            value={presetId}
            options={CABINET_PRESETS.map((p) => ({ value: p.id, label: p.name }))}
            onChange={selectPreset}
          />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 5 }}>
            <label style={colStyle}>
              <span>{t("millwork.widthLabel")}</span>
              <input type="text" inputMode="decimal" value={widthRaw} onChange={(e) => setWidthRaw(e.target.value)} style={inputStyle} />
            </label>
            <label style={colStyle}>
              <span>{t("millwork.depthLabel")}</span>
              <input type="text" inputMode="decimal" value={depthRaw} onChange={(e) => setDepthRaw(e.target.value)} style={inputStyle} />
            </label>
            <label style={colStyle}>
              <span>{t("millwork.heightLabel")}</span>
              <input type="text" inputMode="decimal" value={heightRaw} onChange={(e) => setHeightRaw(e.target.value)} style={inputStyle} />
            </label>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 5 }}>
            <label style={colStyle}>
              <span>{t("millwork.shelvesLabel")}</span>
              <input type="text" inputMode="numeric" value={shelvesRaw} onChange={(e) => setShelvesRaw(e.target.value)} style={inputStyle} />
            </label>
            <label style={colStyle}>
              <span>{t("millwork.doorsLabel")}</span>
              <input type="text" inputMode="numeric" value={doorsRaw} onChange={(e) => setDoorsRaw(e.target.value)} style={inputStyle} />
            </label>
            <label style={colStyle}>
              <span>{t("millwork.drawersLabel")}</span>
              <input type="text" inputMode="numeric" value={drawersRaw} onChange={(e) => setDrawersRaw(e.target.value)} style={inputStyle} />
            </label>
          </div>

          <span style={sectionHeading}>{t("millworkStudio.sheetSize")}</span>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 5 }}>
            <label style={colStyle}>
              <span>W</span>
              <input type="text" inputMode="decimal" value={sheetW} onChange={(e) => setSheetW(e.target.value)} style={inputStyle} />
            </label>
            <label style={colStyle}>
              <span>H</span>
              <input type="text" inputMode="decimal" value={sheetH} onChange={(e) => setSheetH(e.target.value)} style={inputStyle} />
            </label>
          </div>
          <label style={colStyle}>
            <span>{t("millwork.overcutLabel")}</span>
            <Select
              ariaLabel={t("millwork.overcutLabel")}
              value={overcut}
              options={[
                { value: "none", label: t("millwork.overcut.none") },
                { value: "dogbone", label: t("millwork.overcut.dogbone") },
                { value: "tbone", label: t("millwork.overcut.tbone") },
              ]}
              onChange={(v) => setOvercut(v as "none" | "dogbone" | "tbone")}
            />
          </label>

          <div style={{ display: "flex", flexDirection: "column", gap: 5, borderTop: "1px solid var(--border)", paddingTop: 8 }}>
            <span style={sectionHeading}>{t("millworkStudio.runHeading")}</span>
            <div style={{ display: "flex", gap: 4 }}>
              <button
                type="button"
                data-testid="millwork-studio-add-run"
                style={{ ...toolBtn(true), flex: 1 }}
                onClick={() => updateMillworkStudioState(drawing, { runItems: [...runItems, spec] })}
              >
                {t("millworkStudio.addToRun")}
              </button>
              <button
                type="button"
                data-testid="millwork-studio-clear-run"
                disabled={runItems.length === 0}
                style={toolBtn(false)}
                onClick={() => updateMillworkStudioState(drawing, { runItems: [] })}
              >
                {t("millworkStudio.clearRun")}
              </button>
            </div>
            {runItems.length > 0 && (
              <>
                <div data-testid="millwork-studio-run-count" style={{ fontSize: 10.5, color: "var(--accent)" }}>
                  {t("millworkStudio.runCount", { count: String(runItems.length) })}
                </div>
                {runItems.map((ri, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      fontSize: 10.5,
                      padding: "2px 5px",
                      border: "1px solid var(--border)",
                      borderRadius: 3,
                      background: "var(--bg)",
                    }}
                  >
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {"C" + (idx + 1) + " · " + ri.width + "×" + ri.height}
                    </span>
                    <button
                      type="button"
                      style={{ border: "none", background: "transparent", color: "var(--text-dim)", cursor: "pointer", padding: "0 3px" }}
                      onClick={() =>
                        updateMillworkStudioState(drawing, {
                          runItems: runItems.filter((_, i) => i !== idx),
                        })
                      }
                    >
                      ×
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>

        {/* Center Studio Surface */}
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
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
          {tab === "nesting" && (
            <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", padding: 14, gap: 10, overflow: "auto" }}>
              {nest.sheetCount > 1 && (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {Array.from({ length: nest.sheetCount }, (_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      style={toolBtn(safeSheet === idx)}
                      onClick={() => setActiveSheet(idx)}
                    >
                      {"#" + (idx + 1)}
                    </button>
                  ))}
                </div>
              )}
              <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", minHeight: 240 }}>
                <svg
                  data-testid="millwork-studio-nest-svg"
                  viewBox={"0 0 " + sheetWidthNum + " " + sheetHeightNum}
                  style={{
                    width: "100%",
                    maxWidth: 740,
                    aspectRatio: sheetWidthNum + " / " + sheetHeightNum,
                    background: "var(--bg-panel)",
                    border: "1px solid var(--border)",
                    borderRadius: 6,
                  }}
                >
                  <rect x={0} y={0} width={sheetWidthNum} height={sheetHeightNum} fill="rgba(148,163,184,0.06)" stroke="var(--border)" strokeWidth={4} />
                  {sheetPlacements.map((pl) => {
                    const baseName = pl.id.split("#")[0] ?? pl.id;
                    const color = partColorMap.get(baseName) ?? "#3b82f6";
                    const fs = Math.max(18, Math.min(48, Math.min(pl.width, pl.height) * 0.14));
                    return (
                      <g key={pl.id}>
                        <rect
                          x={pl.x}
                          y={pl.y}
                          width={pl.width}
                          height={pl.height}
                          fill={color}
                          fillOpacity={0.22}
                          stroke={color}
                          strokeWidth={3}
                        />
                        <text
                          x={pl.x + pl.width / 2}
                          y={pl.y + pl.height / 2}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fill="var(--text)"
                          fontSize={fs}
                        >
                          {pl.id}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>
          )}

          {tab === "elevation" && (
            <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", padding: 14, gap: 12, overflow: "auto" }}>
              <div style={{ display: "flex", justifyContent: "center" }}>
                {(() => {
                  const totalW = activeSpecs.reduce((s, sp) => s + sp.width, 0) + Math.max(0, activeSpecs.length - 1) * 20;
                  const maxH = Math.max(...activeSpecs.map((sp) => sp.height), 400);
                  let curX = 0;
                  return (
                    <svg
                      data-testid="millwork-studio-elevation-svg"
                      viewBox={"-80 -60 " + (totalW + 160) + " " + (maxH + 120)}
                      style={{
                        width: "100%",
                        maxWidth: 640,
                        maxHeight: 300,
                        background: "var(--bg-panel)",
                        border: "1px solid var(--border)",
                        borderRadius: 6,
                      }}
                    >
                      {activeSpecs.map((sp, sIdx) => {
                        const ox = curX;
                        const oy = maxH - sp.height;
                        curX += sp.width + 20;
                        const boxH = sp.height - sp.toeKickHeight;
                        return (
                          <g key={sIdx} transform={"translate(" + ox + "," + oy + ")"}>
                            <rect x={0} y={0} width={sp.width} height={boxH} fill="rgba(59,130,246,0.12)" stroke="#3b82f6" strokeWidth={3} />
                            {sp.toeKickHeight > 0 && (
                              <rect x={18} y={boxH} width={Math.max(10, sp.width - 36)} height={sp.toeKickHeight} fill="rgba(100,116,139,0.22)" stroke="#64748b" strokeWidth={2} />
                            )}
                            {Array.from({ length: sp.drawerCount ?? 0 }, (_, idx) => {
                              const dh = (sp.doorCount > 0 ? boxH * 0.25 : boxH) / Math.max(1, sp.drawerCount ?? 1);
                              return <rect key={"dr-" + idx} x={10} y={idx * dh + 6} width={Math.max(10, sp.width - 20)} height={Math.max(8, dh - 12)} fill="none" stroke="#22c55e" strokeWidth={2} />;
                            })}
                            {sp.doorCount > 0 &&
                              Array.from({ length: sp.doorCount }, (_, idx) => {
                                const topY = (sp.drawerCount ?? 0) > 0 ? boxH * 0.25 : 0;
                                const dw = sp.width / sp.doorCount;
                                return <rect key={"door-" + idx} x={idx * dw + 6} y={topY + 6} width={Math.max(10, dw - 12)} height={Math.max(10, boxH - topY - 12)} fill="none" stroke="#f59e0b" strokeWidth={2} />;
                              })}
                          </g>
                        );
                      })}
                      <text x={totalW / 2} y={-22} textAnchor="middle" fill="var(--text-dim)" fontSize={Math.max(22, totalW * 0.032)}>
                        {totalW + " × " + maxH + UNIT_MM}
                      </text>
                    </svg>
                  );
                })()}
              </div>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11, background: "var(--bg-panel)", borderRadius: 6, overflow: "hidden" }}>
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)", color: "var(--text-dim)" }}>
                    <th style={cellStyle}>{t("millwork.cutListHeading")}</th>
                    <th style={cellStyle}>L × W × T</th>
                    <th style={cellStyle}>{t("bim.takeoff.quantity")}</th>
                    <th style={cellStyle}>{t("millwork.metric.size")}</th>
                  </tr>
                </thead>
                <tbody>
                  {parts.map((p) => (
                    <tr key={p.id} style={{ borderBottom: "1px solid var(--border)" }}>
                      <td style={cellStyle}>{p.name}</td>
                      <td style={cellStyle}>{Math.round(p.length) + " × " + Math.round(p.width) + " × " + p.thickness}</td>
                      <td style={cellStyle}>{p.quantity}</td>
                      <td style={{ ...cellStyle, color: "var(--text-dim)" }}>{p.edgeBanding}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === "bom" && (
            <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", padding: 14, gap: 10, overflow: "auto" }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 8 }}>
                <div style={metricBox}>{t("millwork.metric.hardware") + ": " + hardwareTotal}</div>
                <div style={metricBox}>{t("millwork.bom.hinges") + ": " + bom.cupHinges}</div>
                <div style={metricBox}>{t("millwork.bom.slides") + ": " + bom.drawerSlidePairs}</div>
                <div style={metricBox}>{t("millwork.bom.pulls") + ": " + bom.pulls}</div>
                <div style={metricBox}>{t("millwork.bom.pins") + ": " + bom.shelfPins}</div>
                <div style={metricBox}>{t("millwork.bom.edgeBand") + ": " + bom.edgeBandingM.toFixed(1) + " m"}</div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 8 }}>
                <div style={metricBox}>{t("millworkStudio.sheetsCount", { count: String(cost.sheetCount) }) + " — $" + cost.sheetCostUsd.toFixed(2)}</div>
                <div style={metricBox}>{"$" + cost.edgeBandCostUsd.toFixed(2)}</div>
                <div style={metricBox}>{"$" + cost.hardwareCostUsd.toFixed(2)}</div>
                <div style={{ ...metricBox, borderColor: "var(--accent)", fontWeight: 700 }}>
                  {"$" + cost.totalCostUsd.toFixed(2)}
                </div>
              </div>
            </div>
          )}
          </div>
          {show3dPreview && (
            <div
              data-testid="millwork-studio-3d-pane"
              style={{
                flex: "0 0 46%",
                minWidth: 0,
                position: "relative",
                borderLeft: "1px solid var(--border)",
                overflow: "hidden",
              }}
            >
              <Suspense fallback={<div style={{ padding: 14, color: "var(--text-dim)" }}>{t("shell.loading3d")}</div>}>
                <View3D drawing={drawing} session={session} paneId={"mw3d:" + drawing.id} />
              </Suspense>
            </div>
          )}
        </div>

        {/* Right Summary Metrics */}
        <div
          data-testid="millwork-studio-metrics"
          style={{
            width: 215,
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
          <span style={sectionHeading}>{t("millwork.cutListHeading")}</span>
          <div style={metricBox}>{spec.width + " × " + spec.depth + " × " + spec.height + UNIT_MM}</div>
          <div style={metricBox}>{t("millworkStudio.sheetsCount", { count: String(nest.sheetCount) })}</div>
          <div style={metricBox}>{t("millworkStudio.utilization", { pct: String(Math.round(nest.utilization)) })}</div>
          <div style={metricBox}>{t("millwork.metric.parts") + ": " + parts.reduce((s, p) => s + p.quantity, 0)}</div>
          <div style={metricBox}>{t("millwork.metric.hardware") + ": " + hardwareTotal}</div>
          <div style={{ ...metricBox, borderColor: "var(--accent)", fontWeight: 700 }}>{"$" + cost.totalCostUsd.toFixed(2)}</div>
          {nest.unplaced.length > 0 && (
            <div style={{ ...metricBox, borderColor: "#f59e0b", color: "#f59e0b" }}>
              {t("millworkStudio.unplaced", { count: String(nest.unplaced.length) })}
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 5, borderTop: "1px solid var(--border)", paddingTop: 8, marginTop: 4 }}>
            <button type="button" data-testid="millwork-studio-shop-sheet" style={{ ...toolBtn(false), width: "100%" }} onClick={insertShopSheet}>
              {t("millworkStudio.insertShopSheet")}
            </button>
            <button
              type="button"
              style={{ ...toolBtn(false), width: "100%" }}
              onClick={() => downloadCsv(exportBaseName(drawing) + "-cutlist.csv", cutListToCsv(parts))}
            >
              {t("schedulesStudio.exportCsv")}
            </button>
            <button
              type="button"
              style={{ ...toolBtn(false), width: "100%" }}
              onClick={() => downloadCsv(exportBaseName(drawing) + "-bom.csv", millworkBomToCsv(spec, parts, bom, cost))}
            >
              {t("millwork.bomCsvBtn")}
            </button>
            <button
              type="button"
              data-testid="millwork-studio-export-dxf"
              style={{ ...toolBtn(false), width: "100%" }}
              onClick={() => {
                void import("../../engine/workspaces/millworkExport").then(({ exportNestedSheetsToDxf }) => {
                  const dxf = exportNestedSheetsToDxf(nest, sheetWidthNum, sheetHeightNum);
                  downloadCsv(exportBaseName(drawing) + "-cutsheets.dxf", dxf);
                  setNotice(t("millworkStudio.dxfExported", { count: String(nest.sheetCount) }));
                }).catch(() => {});
              }}
            >
              {t("millworkStudio.exportDxf")}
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
  padding: "4px 7px",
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
