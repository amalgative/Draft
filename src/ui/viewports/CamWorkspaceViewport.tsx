/**
 * Dedicated full-canvas **CAM & 3D Print Studio** viewport (Track 2B).
 *
 * Replaces the default 2D drawing canvas when the user switches to the `CAM`
 * workspace mode (`pane:mode: "cam"`). Dual-mode studio:
 *  - **3D Print (FDM)**: printer/material/quality rails, interactive SVG build
 *    plate with packed part footprints & live layer-scrub toolpath preview,
 *    filament/time/cost metrics, Slice, Auto-Pack Plate, G-code & 3MF export.
 *  - **CNC / Laser**: stock & operation stack rails, interactive SVG stock +
 *    profile/toolpath preview, validation report, G-code & Setup Sheet PDF export.
 */

import { useEffect, useMemo, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { entityBounds } from "../../engine/scene/entity";
import { useSettingsStore } from "../../state/settingsStore";
import { exportBaseName, setDocumentMode, unitsOf } from "../../state/documents";
import { bus } from "../../ipc/bus";
import { getBimState } from "../../bim/state/bimDocumentStore";
import {
  addCamOperation,
  duplicateCamOperation,
  estimateCamSummary,
  getCamSetup,
  moveCamOperation,
  removeCamOperation,
  setCamMaterial,
  subscribeCamSetup,
  updateCamStock,
} from "../../state/camSetupStore";
import { CAM_MATERIALS, type CamMaterialId } from "../../engine/cam/feedsAndSpeeds";
import { validateCamSetup } from "../../engine/cam/camValidate";
import { buildCamSimulation, exportStackGcode, sampleCamSimulation } from "../../engine/cam/camSimulation";
import { buildShopSetupSheetPdf } from "../../engine/cam/setupSheet";
import { FDM_QUALITY_PRESETS, estimateFdmFilamentMetrics } from "../../engine/cam/camQuickPresets";
import {
  FDM_MATERIALS,
  FDM_PRINTER_PRESETS,
  analyzeFdmPart,
  generateFdmGcode,
  sliceDrawingForFdm,
  sliceToGcode,
  type FdmInfillPattern,
  type FdmMaterialId,
  type FdmPrintSettings,
  type FdmPrinterPresetId,
  type FdmSliceResult,
} from "../../engine/cam/fdmPrint";
import {
  canUseComputeWorker,
  sliceFdmAsync,
  sliceToGcodeAsync,
} from "../../engine/workers/computeClient";
import {
  packFdmBuildPlate,
  type FdmPlateLayoutResult,
  type FdmPlateObjectSpec,
} from "../../engine/cam/fdmPlateLayout";
import { export3mf } from "../../io/threeMfIo";
import {
  getCamFdmStudioState,
  subscribeWorkspaceStudios,
  updateCamFdmStudioState,
} from "../../state/workspaceStudiosStore";
import { Select } from "../common/Select";

function downloadFile(name: string, content: string | Uint8Array, mime: string): void {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return;
  try {
    const part: BlobPart =
      typeof content === "string"
        ? content
        : (() => {
            const copy = new Uint8Array(content.byteLength);
            copy.set(content);
            return copy;
          })();
    const blob = new Blob([part], { type: mime });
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

export function CamWorkspaceViewport({
  drawing,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const [, bump] = useState(0);
  const [drawRev, setDrawRev] = useState(0);
  const [slice, setSlice] = useState<FdmSliceResult | null>(null);
  const [activeLayerIdx, setActiveLayerIdx] = useState(0);
  const [plateLayout, setPlateLayout] = useState<FdmPlateLayoutResult | null>(null);
  const [fdmSlicing, setFdmSlicing] = useState(false);
  const [cncSyncedRev, setCncSyncedRev] = useState(0);
  const [cncProgress, setCncProgress] = useState(1);
  const [cncPlaying, setCncPlaying] = useState(false);
  const [cncSpeed, setCncSpeed] = useState<1 | 2 | 4>(1);
  const [notice, setNotice] = useState<string | null>(null);

  const { mode, fdm, partOverrides } = getCamFdmStudioState(drawing);
  const setMode = (v: "fdm" | "cnc") => updateCamFdmStudioState(drawing, { mode: v });
  const setFdm = (fn: (prev: FdmPrintSettings) => FdmPrintSettings) =>
    updateCamFdmStudioState(drawing, (prev) => ({ fdm: fn(prev.fdm) }));
  const setPartOverrides = (
    fn: (
      prev: Readonly<Record<string, { readonly infillPct?: number; readonly layerHeightMm?: number }>>,
    ) => Readonly<Record<string, { readonly infillPct?: number; readonly layerHeightMm?: number }>>,
  ) => updateCamFdmStudioState(drawing, (prev) => ({ partOverrides: fn(prev.partOverrides) }));

  useEffect(() => {
    const u1 = drawing.subscribe(() => {
      setDrawRev((n) => n + 1);
      bump((n) => n + 1);
    });
    const u2 = subscribeCamSetup(() => bump((n) => n + 1));
    const u3 = subscribeWorkspaceStudios(drawing, () => bump((n) => n + 1));
    return () => {
      u1();
      u2();
      u3();
    };
  }, [drawing]);

  useEffect(() => {
    if (!cncPlaying || mode !== "cnc") return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      setCncProgress((prev) => {
        const next = prev + dt * 0.12 * cncSpeed;
        if (next >= 1) {
          setCncPlaying(false);
          return 1;
        }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [cncPlaying, cncSpeed, mode]);

  const camTools = useSettingsStore((s) => s.drafting.camTools ?? []);
  const setup = getCamSetup(drawing);
  const fdmAnalysis = useMemo(() => analyzeFdmPart(drawing, fdm), [drawing, fdm, drawRev]);
  const fdmMat = FDM_MATERIALS.find((m) => m.id === fdm.materialId) ?? FDM_MATERIALS[0]!;
  const filamentMetrics = useMemo(
    () => estimateFdmFilamentMetrics(slice?.filamentGrams ?? fdmAnalysis.filamentGrams, 25, 1.75, fdmMat.densityGCm3),
    [slice?.filamentGrams, fdmAnalysis.filamentGrams, fdmMat.densityGCm3],
  );
  const cncValidation = useMemo(() => validateCamSetup(drawing, setup, camTools), [drawing, setup, camTools, drawRev]);
  const cncSummary = useMemo(() => estimateCamSummary(drawing, setup, camTools), [drawing, setup, camTools, drawRev]);
  const cncSim = useMemo(() => {
    if (mode !== "cnc" || setup.operations.length === 0) return null;
    try {
      return buildCamSimulation(drawing, setup, camTools);
    } catch {
      return null;
    }
  }, [mode, drawing, setup, camTools, drawRev]);
  const cncGcodeLines = useMemo(() => {
    if (mode !== "cnc" || setup.operations.length === 0) return [] as string[];
    try {
      return exportStackGcode(drawing, setup, camTools, "grbl", unitsOf(drawing).baseUnit).gcode.split("\n");
    } catch {
      return [] as string[];
    }
  }, [mode, drawing, setup, camTools, drawRev]);

  const handleBackToModel = () => {
    setDocumentMode(drawing, getBimState(drawing) ? "bim" : "drafting");
    bus.emit("pane:mode", { documentId: drawing.id, mode: "2d" });
  };

  const applyStudioSlice = (res: FdmSliceResult) => {
    setSlice(res);
    const mid = res.layers.length > 0 ? Math.floor(res.layers.length / 2) : 0;
    setActiveLayerIdx(mid);
    setNotice(t("camStudio.layerScrub", { current: String(mid + 1), total: String(res.layers.length) }));
  };

  const handleSlice = () => {
    if (fdmSlicing) return;
    if (!canUseComputeWorker()) {
      applyStudioSlice(sliceDrawingForFdm(drawing, fdm));
      return;
    }
    setFdmSlicing(true);
    void sliceFdmAsync(drawing, fdm)
      .then((res) => {
        applyStudioSlice(res);
      })
      .catch(() => {})
      .finally(() => setFdmSlicing(false));
  };

  const handlePackPlate = () => {
    const parts: FdmPlateObjectSpec[] = [];
    for (const e of drawing.modelSpace().all()) {
      const b = entityBounds(e);
      if (!Number.isFinite(b.minX) || !Number.isFinite(b.maxX)) continue;
      parts.push({
        id: e.id,
        widthMm: Math.max(4, b.maxX - b.minX),
        depthMm: Math.max(4, b.maxY - b.minY),
        heightMm: fdm.layerHeightMm * 10,
      });
    }
    if (parts.length === 0) {
      parts.push({ id: "part-1", widthMm: 60, depthMm: 45, heightMm: 20 });
    }
    const packed = packFdmBuildPlate(parts.slice(0, 64), { bedX: fdm.bedX, bedY: fdm.bedY, bedZ: fdm.bedZ });
    setPlateLayout(packed);
    setNotice("Packed: " + String(packed.items.length));
  };

  const handleExportFdmGcode = () => {
    if (!canUseComputeWorker() || !slice) {
      const res = slice ? sliceToGcode(slice, fdm) : generateFdmGcode(drawing, fdm);
      downloadFile(exportBaseName(drawing) + ".gcode", res.gcode, "text/plain;charset=utf-8");
      setNotice(t("camStudio.exportGcode"));
      return;
    }
    void sliceToGcodeAsync(slice, fdm)
      .then((res) => {
        downloadFile(exportBaseName(drawing) + ".gcode", res.gcode, "text/plain;charset=utf-8");
        setNotice(t("camStudio.exportGcode"));
      })
      .catch(() => {});
  };

  const handleExport3mf = () => {
    try {
      const res = export3mf(drawing);
      downloadFile(exportBaseName(drawing) + ".3mf", res.bytes, "model/3mf");
      setNotice(t("camStudio.export3mf"));
    } catch {
      setNotice(t("camStudio.noOps"));
    }
  };

  const handleExportCncGcode = () => {
    const res = exportStackGcode(drawing, setup, camTools, "grbl", unitsOf(drawing).baseUnit);
    downloadFile(exportBaseName(drawing) + "-cnc.nc", res.gcode, "text/plain;charset=utf-8");
    setNotice(t("camStudio.exportGcode"));
  };

  const handleExportSetupSheet = async () => {
    const pdf = await buildShopSetupSheetPdf({
      jobName: exportBaseName(drawing),
      setup,
      tools: camTools,
      timeline: cncSim ?? undefined,
    });
    downloadFile(exportBaseName(drawing) + "-setup.pdf", pdf, "application/pdf");
    setNotice(t("camStudio.setupSheetPdf"));
  };

  const cncSnap = useMemo(
    () => (cncSim ? sampleCamSimulation(cncSim, cncProgress) : null),
    [cncSim, cncProgress],
  );
  const activeLayer = slice?.layers[Math.min(activeLayerIdx, Math.max(0, (slice?.layers.length ?? 1) - 1))] ?? null;

  return (
    <div
      data-testid="cam-studio-viewport"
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
        <strong style={{ fontSize: 12.5, marginRight: 6 }}>{t("camStudio.title")}</strong>
        <button
          type="button"
          data-testid="cam-studio-mode-fdm"
          aria-pressed={mode === "fdm"}
          style={toolBtn(mode === "fdm")}
          onClick={() => setMode("fdm")}
        >
          {t("camStudio.modeFdm")}
        </button>
        <button
          type="button"
          data-testid="cam-studio-mode-cnc"
          aria-pressed={mode === "cnc"}
          style={toolBtn(mode === "cnc")}
          onClick={() => setMode("cnc")}
        >
          {t("camStudio.modeCnc")}
        </button>
        <div style={{ flex: 1 }} />
        {mode === "fdm" ? (
          <>
            {fdmSlicing && (
              <span
                data-testid="cam-studio-slicing-badge"
                style={{
                  padding: "2px 7px",
                  borderRadius: 10,
                  fontSize: 10.5,
                  border: "1px solid var(--accent)",
                  color: "var(--accent)",
                  whiteSpace: "nowrap",
                }}
              >
                {t("camStudio.slicing")}
              </span>
            )}
            {!fdmSlicing && slice && (
              <span
                data-testid="cam-studio-fdm-estimate"
                style={{
                  padding: "2px 7px",
                  borderRadius: 10,
                  fontSize: 10.5,
                  border: "1px solid var(--border)",
                  color: "var(--text-dim)",
                  whiteSpace: "nowrap",
                }}
              >
                {t("camStudio.fdmEstimate", {
                  grams: String(Math.round(slice.filamentGrams)),
                  mins: String(Math.max(1, Math.round(slice.estimatedMinutes))),
                })}
              </span>
            )}
            <button type="button" data-testid="cam-studio-slice" disabled={fdmSlicing} style={toolBtn(true)} onClick={handleSlice}>
              {t("camStudio.slice")}
            </button>
            <button type="button" data-testid="cam-studio-pack" style={toolBtn(false)} onClick={handlePackPlate}>
              {t("camStudio.packPlate")}
            </button>
            <button type="button" data-testid="cam-studio-export-gcode" style={toolBtn(false)} onClick={handleExportFdmGcode}>
              {t("camStudio.exportGcode")}
            </button>
            <button type="button" data-testid="cam-studio-export-3mf" style={toolBtn(false)} onClick={handleExport3mf}>
              {t("camStudio.export3mf")}
            </button>
          </>
        ) : (
          <>
            {setup.operations.length > 0 && drawRev !== cncSyncedRev && (
              <span
                data-testid="cam-studio-stale-badge"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "2px 7px",
                  borderRadius: 10,
                  fontSize: 10.5,
                  border: "1px solid #d97706",
                  color: "#d97706",
                  whiteSpace: "nowrap",
                }}
              >
                {t("camStudio.staleToolpaths")}
                <button
                  type="button"
                  data-testid="cam-studio-refresh-cnc"
                  style={{ ...toolBtn(false), padding: "1px 6px", fontSize: 10 }}
                  onClick={() => {
                    setCncSyncedRev(drawRev);
                    setNotice(t("camStudio.toolpathsRefreshed"));
                  }}
                >
                  {t("camStudio.refreshToolpaths")}
                </button>
              </span>
            )}
            <button type="button" data-testid="cam-studio-export-gcode" style={toolBtn(true)} onClick={handleExportCncGcode}>
              {t("camStudio.exportGcode")}
            </button>
            <button
              type="button"
              data-testid="cam-studio-setup-pdf"
              style={toolBtn(false)}
              onClick={() => void handleExportSetupSheet().catch(() => {})}
            >
              {t("camStudio.setupSheetPdf")}
            </button>
          </>
        )}
        <button type="button" data-testid="cam-studio-back-model" style={toolBtn(false)} onClick={handleBackToModel}>
          {t("camStudio.backToModel")}
        </button>
      </div>

      {notice && (
        <div style={{ padding: "3px 12px", fontSize: 11, borderBottom: "1px solid var(--border)", background: "var(--bg-elev)" }}>
          {notice}
        </div>
      )}

      {/* 3-Column Body */}
      <div style={{ flex: 1, minHeight: 0, display: "flex", overflow: "hidden" }}>
        {/* Left Settings Rail */}
        <div
          style={{
            width: 248,
            flexShrink: 0,
            borderRight: "1px solid var(--border)",
            background: "var(--bg-panel)",
            overflowY: "auto",
            padding: 10,
            display: "flex",
            flexDirection: "column",
            gap: 10,
            fontSize: 11.5,
          }}
        >
          {mode === "fdm" ? (
            <>
              <Select
                ariaLabel={t("camStudio.modeFdm")}
                value={fdm.printerId}
                options={FDM_PRINTER_PRESETS.map((p) => ({ value: p.id, label: p.name }))}
                onChange={(val) => {
                  const pr = FDM_PRINTER_PRESETS.find((p) => p.id === val);
                  if (pr) {
                    setFdm((prev) => ({ ...prev, printerId: pr.id as FdmPrinterPresetId, bedX: pr.bedX, bedY: pr.bedY, bedZ: pr.bedZ }));
                  }
                }}
              />
              <Select
                ariaLabel={t("camStudio.metricsHeading")}
                value={fdm.materialId}
                options={FDM_MATERIALS.map((m) => ({ value: m.id, label: m.name }))}
                onChange={(val) => {
                  const m = FDM_MATERIALS.find((x) => x.id === val);
                  if (m) {
                    setFdm((prev) => ({ ...prev, materialId: m.id as FdmMaterialId, nozzleTempC: m.nozzleTempC, bedTempC: m.bedTempC }));
                  }
                }}
              />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
                {FDM_QUALITY_PRESETS.map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    style={toolBtn(fdm.layerHeightMm === q.patch.layerHeightMm && fdm.infillPct === q.patch.infillPct)}
                    onClick={() => setFdm((prev) => ({ ...prev, ...q.patch }))}
                  >
                    {q.id}
                  </button>
                ))}
              </div>
              <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("camPanel.fdm.layerHeight") + ": " + fdm.layerHeightMm}</span>
                <input
                  type="number"
                  step={0.04}
                  min={0.08}
                  max={0.4}
                  value={fdm.layerHeightMm}
                  onChange={(e) => setFdm((prev) => ({ ...prev, layerHeightMm: Math.max(0.08, Number(e.target.value) || 0.2) }))}
                  style={inputStyle}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("camPanel.fdm.infill") + ": " + fdm.infillPct}</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={fdm.infillPct}
                  onChange={(e) => setFdm((prev) => ({ ...prev, infillPct: Number(e.target.value) }))}
                />
              </label>
              <Select
                ariaLabel={t("camStudio.buildPlateHeading")}
                value={fdm.infillPattern}
                options={(["grid", "rectilinear", "gyroid"] as const).map((p) => ({ value: p, label: p }))}
                onChange={(val) => setFdm((prev) => ({ ...prev, infillPattern: val as FdmInfillPattern }))}
              />
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={fdm.supports}
                  onChange={(e) => setFdm((prev) => ({ ...prev, supports: e.target.checked }))}
                />
                <span>{t("camPanel.fdm.supports")}</span>
              </label>
            </>
          ) : (
            <>
              <Select
                ariaLabel={t("camStudio.modeCnc")}
                value={setup.material}
                options={CAM_MATERIALS.map((m) => ({ value: m, label: m }))}
                onChange={(val) => setCamMaterial(drawing, val as CamMaterialId)}
              />
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 6 }}>
                <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 10.5, minWidth: 0 }}>
                  <span style={{ color: "var(--text-dim)" }}>W</span>
                  <input
                    type="number"
                    value={setup.stock.width}
                    onChange={(e) => updateCamStock(drawing, { width: Math.max(1, Number(e.target.value) || 1) })}
                    style={{ ...inputStyle, width: "100%", minWidth: 0, boxSizing: "border-box" }}
                  />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 10.5, minWidth: 0 }}>
                  <span style={{ color: "var(--text-dim)" }}>H</span>
                  <input
                    type="number"
                    value={setup.stock.height}
                    onChange={(e) => updateCamStock(drawing, { height: Math.max(1, Number(e.target.value) || 1) })}
                    style={{ ...inputStyle, width: "100%", minWidth: 0, boxSizing: "border-box" }}
                  />
                </label>
              </div>
              <button
                type="button"
                data-testid="cam-studio-add-op"
                style={toolBtn(true)}
                onClick={() =>
                  addCamOperation(drawing, {
                    kind: "profile",
                    name: t("camPanel.op.kind.profile"),
                    enabled: true,
                    toolId: camTools[0]?.id ?? "",
                    cutDepth: 3,
                    stepoverPct: 40,
                    tabsCount: 0,
                  })
                }
              >
                {t("camStudio.addOp")}
              </button>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {setup.operations.length === 0 ? (
                  <div style={{ color: "var(--text-dim)", fontSize: 11 }}>{t("camStudio.noOps")}</div>
                ) : (
                  setup.operations.map((op, i) => (
                    <div
                      key={op.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 4,
                        padding: "5px 6px",
                        borderRadius: 4,
                        border: "1px solid var(--border)",
                        background: "var(--bg)",
                        fontSize: 11,
                      }}
                    >
                      <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {op.name}
                      </span>
                      <button type="button" style={miniBtn} onClick={() => moveCamOperation(drawing, op.id, "up")} disabled={i === 0}>
                        ↑
                      </button>
                      <button type="button" style={miniBtn} onClick={() => duplicateCamOperation(drawing, op.id)}>
                        ⧉
                      </button>
                      <button type="button" style={miniBtn} onClick={() => removeCamOperation(drawing, op.id)}>
                        ×
                      </button>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>

        {/* Center Build-Plate / Toolpath SVG Canvas */}
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
          <div
            data-testid="cam-studio-canvas"
            style={{
              flex: 1,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: 16,
              background: "var(--bg-elev)",
              overflow: "auto",
            }}
          >
            {mode === "fdm" ? (
              <svg
                viewBox={"0 0 " + fdm.bedX + " " + fdm.bedY}
                style={{
                  width: "100%",
                  maxWidth: 540,
                  aspectRatio: fdm.bedX + " / " + fdm.bedY,
                  background: "var(--bg-panel)",
                  border: "1px solid var(--border)",
                  borderRadius: 6,
                }}
              >
                <rect x={0} y={0} width={fdm.bedX} height={fdm.bedY} fill="none" stroke="var(--border)" strokeWidth={1.5} />
                {plateLayout?.items.map((item) => (
                  <rect
                    key={item.id}
                    x={item.xMm}
                    y={fdm.bedY - item.yMm - item.depthMm}
                    width={item.widthMm}
                    height={item.depthMm}
                    fill={item.fitsBed ? "color-mix(in srgb, var(--accent) 20%, transparent)" : "rgba(224,108,117,0.28)"}
                    stroke={item.fitsBed ? "var(--accent)" : "#e06c75"}
                    strokeWidth={1.2}
                  />
                ))}
                {activeLayer?.segments.map((seg, i) => (
                  <line
                    key={i}
                    x1={seg.x1}
                    y1={fdm.bedY - seg.y1}
                    x2={seg.x2}
                    y2={fdm.bedY - seg.y2}
                    stroke={seg.role === "wallOuter" ? "#ea580c" : seg.role === "support" ? "#0284c7" : "#16a34a"}
                    strokeWidth={Math.max(1.2, fdm.bedX / 180)}
                  />
                ))}
              </svg>
            ) : (
              <svg
                viewBox={"0 0 " + Math.max(10, setup.stock.width) + " " + Math.max(10, setup.stock.height)}
                style={{
                  width: "100%",
                  maxWidth: 580,
                  aspectRatio: Math.max(10, setup.stock.width) + " / " + Math.max(10, setup.stock.height),
                  background: "var(--bg-panel)",
                  border: "1px solid var(--border)",
                  borderRadius: 6,
                }}
              >
                <rect
                  x={0}
                  y={0}
                  width={Math.max(10, setup.stock.width)}
                  height={Math.max(10, setup.stock.height)}
                  fill="rgba(59,130,246,0.06)"
                  stroke="var(--accent)"
                  strokeWidth={1.5}
                />
                {cncSim?.segments.slice(0, 600).map((seg, i) => {
                  const done = cncSnap ? i <= cncSnap.completedIndex : true;
                  return (
                    <line
                      key={i}
                      x1={seg.from.x}
                      y1={Math.max(10, setup.stock.height) - seg.from.y}
                      x2={seg.to.x}
                      y2={Math.max(10, setup.stock.height) - seg.to.y}
                      stroke={seg.kind === "rapid" ? "#64748b" : done ? "#16a34a" : "#ea580c"}
                      strokeDasharray={seg.kind === "rapid" ? "3 3" : undefined}
                      strokeWidth={done ? 1.3 : 0.8}
                      opacity={done ? 1 : 0.45}
                    />
                  );
                })}
                {cncSnap && (
                  <circle
                    cx={cncSnap.x}
                    cy={Math.max(10, setup.stock.height) - cncSnap.y}
                    r={Math.max(2.5, setup.stock.width * 0.015)}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth={1.6}
                  />
                )}
              </svg>
            )}
          </div>
          {mode === "cnc" && cncSim && cncSim.segments.length > 0 && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 4,
                padding: "8px 14px",
                borderTop: "1px solid var(--border)",
                background: "var(--bg-panel)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <button
                  type="button"
                  data-testid="cam-studio-cnc-play"
                  style={toolBtn(cncPlaying)}
                  onClick={() => {
                    if (cncPlaying) {
                      setCncPlaying(false);
                    } else {
                      if (cncProgress >= 0.999) setCncProgress(0);
                      setCncPlaying(true);
                    }
                  }}
                >
                  {cncPlaying ? t("camStudio.pause") : t("camStudio.play")}
                </button>
                <button
                  type="button"
                  data-testid="cam-studio-cnc-speed"
                  style={toolBtn(false)}
                  onClick={() => setCncSpeed((s) => (s === 1 ? 2 : s === 2 ? 4 : 1))}
                >
                  {cncSpeed + "×"}
                </button>
                <span style={{ fontSize: 11, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                  {t("camStudio.toolpathPlayback", { pct: String(Math.round(cncProgress * 100)) })}
                </span>
                <input
                  type="range"
                  data-testid="cam-studio-cnc-scrub"
                  min={0}
                  max={100}
                  value={Math.round(cncProgress * 100)}
                  onChange={(e) => {
                    setCncPlaying(false);
                    setCncProgress(Number(e.target.value) / 100);
                  }}
                  style={{ flex: 1 }}
                />
              </div>
              {cncGcodeLines.length > 0 &&
                (() => {
                  const activeLine = Math.min(
                    cncGcodeLines.length - 1,
                    Math.max(0, Math.floor(cncProgress * (cncGcodeLines.length - 1))),
                  );
                  return (
                    <div
                      data-testid="cam-studio-gcode-line"
                      style={{
                        fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                        fontSize: 10.5,
                        color: "var(--accent)",
                        background: "var(--bg)",
                        border: "1px solid var(--border)",
                        borderRadius: 4,
                        padding: "3px 7px",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {t("camStudio.gcodePreview", {
                        line: String(activeLine + 1),
                        total: String(cncGcodeLines.length),
                      }) +
                        "  " +
                        (cncGcodeLines[activeLine] ?? "")}
                    </div>
                  );
                })()}
            </div>
          )}
          {mode === "fdm" && slice && slice.layers.length > 0 && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "8px 14px",
                borderTop: "1px solid var(--border)",
                background: "var(--bg-panel)",
              }}
            >
              <span style={{ fontSize: 11, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                {t("camStudio.layerScrub", { current: String(activeLayerIdx + 1), total: String(slice.layers.length) })}
              </span>
              <input
                type="range"
                data-testid="cam-studio-layer-scrub"
                min={0}
                max={slice.layers.length - 1}
                value={activeLayerIdx}
                onChange={(e) => setActiveLayerIdx(Number(e.target.value))}
                style={{ flex: 1 }}
              />
            </div>
          )}
        </div>

        {/* Right Metrics & Validation Rail */}
        <div
          style={{
            width: 230,
            flexShrink: 0,
            borderLeft: "1px solid var(--border)",
            background: "var(--bg-panel)",
            overflowY: "auto",
            padding: 10,
            display: "flex",
            flexDirection: "column",
            gap: 8,
            fontSize: 11.5,
          }}
        >
          <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", color: "var(--text-dim)" }}>
            {t("camStudio.metricsHeading")}
          </div>
          {mode === "fdm" ? (
            <>
              <div style={metricBox}>{t("camPanel.fdm.metric.size") + ": " + fdm.bedX + "×" + fdm.bedY + "×" + fdm.bedZ}</div>
              <div style={metricBox}>{t("camPanel.fdm.metric.layers") + ": " + (slice?.layers.length ?? fdmAnalysis.layerCount)}</div>
              <div style={metricBox}>{t("camPanel.fdm.metric.filament") + ": " + filamentMetrics.lengthMeters + " m"}</div>
              <div style={metricBox}>{t("camPanel.fdm.material") + ": " + (slice?.filamentGrams ?? fdmAnalysis.filamentGrams).toFixed(1) + " g"}</div>
              <div style={metricBox}>{"$" + filamentMetrics.estimatedCost.toFixed(2)}</div>
              <div style={metricBox}>{"~" + (slice?.estimatedMinutes ?? fdmAnalysis.estimatedMinutes).toFixed(0) + "m"}</div>
              {fdmAnalysis.warnings.length > 0 && (
                <div data-testid="cam-studio-warnings" style={{ display: "flex", flexDirection: "column", gap: 4, borderTop: "1px solid var(--border)", paddingTop: 6 }}>
                  <span style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", color: "#f59e0b" }}>
                    {t("camStudio.warningsHeading")}
                  </span>
                  {fdmAnalysis.warnings.map((w) => (
                    <div key={w} style={{ ...metricBox, borderColor: "#f59e0b", color: "#f59e0b", fontSize: 10.5 }}>
                      {w}
                    </div>
                  ))}
                </div>
              )}
              {plateLayout && plateLayout.items.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 4, borderTop: "1px solid var(--border)", paddingTop: 6 }}>
                  <span style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", color: "var(--text-dim)" }}>
                    {t("camStudio.partOverrides")}
                  </span>
                  {plateLayout.items.slice(0, 4).map((item) => {
                    const ov = partOverrides[item.id];
                    return (
                      <div key={item.id} style={{ ...metricBox, display: "flex", flexDirection: "column", gap: 3 }}>
                        <span style={{ fontSize: 10, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.id}</span>
                        <input
                          type="number"
                          aria-label={t("camPanel.fdm.infill")}
                          value={ov?.infillPct ?? fdm.infillPct}
                          min={0}
                          max={100}
                          step={5}
                          onChange={(e) =>
                            setPartOverrides((prev) => ({
                              ...prev,
                              [item.id]: { ...prev[item.id], infillPct: Number(e.target.value) || 0 },
                            }))
                          }
                          style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <>
              <div data-testid="cam-studio-ops-count" style={metricBox}>{t("camPanel.summary", { ops: String(setup.operations.length), mins: cncSummary.estimatedMinutes.toFixed(1) })}</div>
              <div style={metricBox}>{t("camPanel.section.operations") + ": " + cncSummary.contourCount}</div>
              <div style={metricBox}>{t("specStudio.tabAudit") + ": " + cncValidation.length}</div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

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

const miniBtn: React.CSSProperties = {
  padding: "1px 4px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
  color: "var(--text)",
  fontSize: 10,
  cursor: "pointer",
};

const inputStyle: React.CSSProperties = {
  padding: "3px 6px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11.5,
};

const metricBox: React.CSSProperties = {
  padding: "6px 8px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  fontSize: 11,
  fontVariantNumeric: "tabular-nums",
};
