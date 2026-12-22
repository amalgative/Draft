import { useRef, useState, useSyncExternalStore } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { StringKey } from "../../i18n/catalog";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { registry } from "../../commands/registryCore";
import { useSettingsStore } from "../../state/settingsStore";
import {
  addCamOperation,
  duplicateCamOperation,
  estimateCamSummary,
  getCamSetup,
  moveCamOperation,
  removeCamOperation,
  setActiveCamTool,
  setCamMaterial,
  subscribeCamSetup,
  updateCamOperation,
  updateCamStock,
  type CamOperationKind,
} from "../../state/camSetupStore";
import { GCODE_POST_IDS, POST_PROCESSORS, type GcodePostId } from "../../engine/cam/postProcessors";
import { CAM_MATERIALS, computeFeedsAndSpeeds, type CamMaterialId } from "../../engine/cam/feedsAndSpeeds";
import { validateCamSetup, type CamValidationCode } from "../../engine/cam/camValidate";
import {
  buildCamSimulation,
  exportStackGcode,
  type CamSimTimeline,
} from "../../engine/cam/camSimulation";
import { setCamPreview } from "../../engine/cam/camPreviewStore";
import {
  mergeToolLibraries,
  parseToolLibrary,
  serializeToolLibrary,
  upsertCamTool,
} from "../../engine/cam/toolLibrary";
import { applyCornerOvercuts, type CornerOvercutMode } from "../../engine/cam/dogbone";
import { buildShopSetupSheetPdf } from "../../engine/cam/setupSheet";
import { historyFor } from "../../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { bus } from "../../ipc/bus";
import { Select } from "../common/Select";
import { PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";
import { CamSimulatorModal } from "./CamSimulatorModal";
import { WorkspaceHeader } from "./WorkspaceHeader";
import {
  DEFAULT_FDM_SETTINGS,
  FDM_MATERIALS,
  FDM_PRINTER_PRESETS,
  analyzeFdmPart,
  generateFdmGcode,
  type FdmMaterialId,
  type FdmPrintSettings,
  type FdmPrinterPresetId,
} from "../../engine/cam/fdmPrint";

const CAM_ACTIONS: readonly { readonly id: string; readonly labelKey: "camPanel.act.check" | "camPanel.act.preview" | "camPanel.act.dxf" | "camPanel.act.svg" | "camPanel.act.gcode" | "camPanel.act.pocket" | "camPanel.act.drill" | "camPanel.act.nest" }[] = [
  { id: "cam.profilecheck", labelKey: "camPanel.act.check" },
  { id: "cam.preview", labelKey: "camPanel.act.preview" },
  { id: "cam.profileout", labelKey: "camPanel.act.dxf" },
  { id: "cam.profilesvg", labelKey: "camPanel.act.svg" },
  { id: "cam.gcodeout", labelKey: "camPanel.act.gcode" },
  { id: "cam.pocketout", labelKey: "camPanel.act.pocket" },
  { id: "cam.drillout", labelKey: "camPanel.act.drill" },
  { id: "cam.nest2d", labelKey: "camPanel.act.nest" },
];

const MATERIAL_KEY: Record<CamMaterialId, StringKey> = {
  plywood: "camPanel.mat.plywood",
  hardwood: "camPanel.mat.hardwood",
  mdf: "camPanel.mat.mdf",
  acrylic: "camPanel.mat.acrylic",
  aluminum6061: "camPanel.mat.aluminum6061",
  mildSteel: "camPanel.mat.mildSteel",
};

const VALIDATION_KEY: Record<CamValidationCode, StringKey> = {
  no_ops: "camPanel.validate.noOps",
  no_geometry: "camPanel.validate.noGeometry",
  cut_exceeds_stock: "camPanel.validate.cutExceedsStock",
  missing_tool: "camPanel.validate.missingTool",
  plunge_gt_feed: "camPanel.validate.plungeGtFeed",
  stepdown_gt_diameter: "camPanel.validate.stepdownGtDiameter",
  tool_wider_than_stock: "camPanel.validate.toolWiderThanStock",
};

export function CamPanel({
  drawing,
  session,
}: {
  drawing?: Drawing;
  session?: CommandSession;
}) {
  useLanguage();
  const menu = usePanelMenu();
  const camPost = useSettingsStore((s) => s.drafting.camPost);
  const camTools = useSettingsStore((s) => s.drafting.camTools);
  const baseUnit = useSettingsStore((s) => s.units.baseUnit);
  const [simTimeline, setSimTimeline] = useState<CamSimTimeline | null>(null);
  const [simOpen, setSimOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [camMode, setCamMode] = useState<"cnc" | "fdm">("cnc");
  const [fdm, setFdm] = useState<FdmPrintSettings>({ ...DEFAULT_FDM_SETTINGS });
  const toolImportRef = useRef<HTMLInputElement>(null);

  const setup = useSyncExternalStore(
    subscribeCamSetup,
    () => getCamSetup(drawing),
    () => getCamSetup(drawing),
  );
  const summary = estimateCamSummary(drawing, setup, camTools);
  const issues = validateCamSetup(drawing, setup, camTools);
  const activeTool = camTools.find((tl) => tl.id === setup.activeToolId) ?? camTools[0];
  const recommended = computeFeedsAndSpeeds({
    material: setup.material,
    toolDiameterMm: activeTool?.diameter ?? 3,
  });

  const runCmd = (id: string) => {
    if (!session) return;
    const def = registry.get(id);
    if (def) void session.run(def).catch(() => {});
  };

  const addOp = (kind: CamOperationKind) => {
    const labelKey =
      kind === "profile"
        ? "camPanel.op.kind.profile"
        : kind === "pocket"
          ? "camPanel.op.kind.pocket"
          : kind === "drill"
            ? "camPanel.op.kind.drill"
            : kind === "vcarve"
              ? "camPanel.op.kind.vcarve"
              : "camPanel.op.kind.chamfer";
    addCamOperation(drawing, {
      kind,
      name: [t(labelKey), setup.operations.length + 1].join(" "),
      enabled: true,
      toolId: activeTool?.id ?? setup.activeToolId,
      cutDepth:
        kind === "chamfer"
          ? 1.5
          : Math.min(setup.stock.thickness, kind === "pocket" ? 4 : kind === "vcarve" ? 3 : 6),
      stepoverPct: activeTool?.stepoverPct ?? 45,
      tabsCount: kind === "profile" ? 4 : 0,
      ...(kind === "vcarve" || kind === "chamfer" ? { vBitAngleDeg: 90 } : {}),
      ...(kind === "chamfer" ? { chamferWidthMm: 1.5 } : {}),
    });
  };

  const handleSimulate = () => {
    const timeline = buildCamSimulation(drawing, setup, camTools);
    setSimTimeline(timeline);
    setCamPreview({
      paths: [],
      rapids: [],
      leadIns: [],
      tabs: [],
      mode: "profile",
      simulation: { timeline, progress: 0 },
    });
    setSimOpen(true);
  };

  const handleExportStack = () => {
    const res = exportStackGcode(drawing, setup, camTools, camPost, baseUnit);
    setNotice(
      t("camPanel.exportStackDone", {
        ops: String(res.opCount),
        lines: String(res.lineCount),
      }),
    );
    try {
      const blob = new Blob([res.gcode], { type: "text/plain" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "toolpath.nc";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Headless/jsdom environments may omit createObjectURL
    }
  };

  const handleApplyFeeds = () => {
    if (!activeTool) return;
    const updated = {
      ...activeTool,
      spindleRpm: recommended.spindleRpm,
      feedRate: recommended.feedRate,
      plungeFeed: recommended.plungeFeed,
      stepDown: recommended.stepDown,
    };
    useSettingsStore.getState().setDrafting({
      camTools: upsertCamTool(camTools, updated),
    });
    setNotice(t("camPanel.feedsApplied"));
  };

  const handleApplyCornerOvercut = (mode: CornerOvercutMode) => {
    if (!drawing || !activeTool) return;
    const selected = [...drawing.modelSpace().all()].filter(
      (e) => drawing.selected.has(e.id) && e.type === "polyline" && e.closed,
    );
    if (selected.length === 0) {
      setNotice(t("camPanel.dogboneNone"));
      return;
    }
    const before = [];
    const after = [];
    let count = 0;
    for (const ent of selected) {
      if (ent.type !== "polyline") continue;
      const res = applyCornerOvercuts(ent.vertices, ent.closed, {
        toolRadius: activeTool.diameter * 0.5,
        mode,
      });
      if (res.overcutCount > 0) {
        before.push(ent);
        after.push({ ...ent, vertices: res.vertices });
        count += res.overcutCount;
      }
    }
    if (count === 0) {
      setNotice(t("camPanel.dogboneNone"));
      return;
    }
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, before, after, mode === "dogbone" ? "Dogbone" : "T-Bone"),
    );
    setNotice(t("camPanel.dogboneDone", { count: String(count) }));
  };

  const handleExportSetupSheet = () => {
    const timeline = buildCamSimulation(drawing, setup, camTools);
    void buildShopSetupSheetPdf({
      jobName: drawing?.name ?? "Setup",
      setup,
      tools: camTools,
      timeline,
    })
      .then((bytes) => {
        try {
          const blob = new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = "setup-sheet.pdf";
          a.click();
          URL.revokeObjectURL(url);
        } catch {
          // Headless/jsdom may omit createObjectURL
        }
        setNotice(t("camPanel.setupSheetDone"));
      })
      .catch(() => {});
  };

  const handleToggleCustomTab = (opId: string, frac: number) => {
    const op = setup.operations.find((o) => o.id === opId);
    if (!op) return;
    const prev = op.customTabFractions ?? [];
    const hitIdx = prev.findIndex((f) => Math.abs(f - frac) < 0.04);
    const next = hitIdx >= 0 ? prev.filter((_, i) => i !== hitIdx) : [...prev, frac].sort((a, b) => a - b);
    updateCamOperation(drawing, opId, { customTabFractions: next });
    setSimTimeline(buildCamSimulation(drawing, { ...setup, operations: setup.operations.map((o) => o.id === opId ? { ...o, customTabFractions: next } : o) }, camTools));
  };

  const handleSetStartFraction = (opId: string, frac: number) => {
    updateCamOperation(drawing, opId, { startFraction: frac });
    setSimTimeline(buildCamSimulation(drawing, { ...setup, operations: setup.operations.map((o) => o.id === opId ? { ...o, startFraction: frac } : o) }, camTools));
  };

  const fdmAnalysis = analyzeFdmPart(drawing, fdm);
  const exportFdmGcode = () => {
    const res = generateFdmGcode(drawing, fdm);
    try {
      const blob = new Blob([res.gcode], { type: "text/plain" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "print.gcode";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Ignore in headless/jsdom
    }
    setNotice(t("camPanel.fdm.gcodeDone", { lines: res.lineCount, layers: res.layerCount }));
  };

  return (
    <div
      data-testid="cam-workspace-panel"
      onContextMenu={menu.open}
      style={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        padding: 10,
        gap: 10,
        overflowY: "auto",
        fontSize: 12,
      }}
    >
      {session && (
        <PanelMenu anchor={menu.anchor} onClose={menu.close} items={panelLevelItems(session, "cam")} />
      )}

      <div style={{ margin: "-10px -10px 0" }}>
        <WorkspaceHeader
          title={t("panel.cam.label")}
          testId="cam-workspace-header"
          metrics={
            camMode === "cnc"
              ? [
                  { label: t("camPanel.metric.ops"), value: String(setup.operations.length) },
                  {
                    label: t("camPanel.metric.status"),
                    value: issues.length === 0 ? t("camPanel.metric.ready") : t("camPanel.metric.issues", { count: issues.length }),
                    accent: issues.length === 0,
                  },
                ]
              : [
                  { label: t("camPanel.fdm.metric.size"), value: [fdmAnalysis.widthMm, fdmAnalysis.depthMm, fdmAnalysis.heightMm].join("×") },
                  { label: t("camPanel.fdm.metric.layers"), value: String(fdmAnalysis.layerCount) },
                  { label: t("camPanel.fdm.metric.filament"), value: [fdmAnalysis.filamentGrams, "g"].join(" ") },
                  {
                    label: t("camPanel.fdm.metric.bed"),
                    value: fdmAnalysis.fitsBed ? t("camPanel.fdm.fitOk") : t("camPanel.fdm.fitWarn"),
                    accent: fdmAnalysis.fitsBed,
                  },
                ]
          }
        />
      </div>

      <div
        data-testid="cam-mode-switcher"
        style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}
      >
        {(
          [
            { id: "cnc" as const, text: t("camPanel.mode.cnc") },
            { id: "fdm" as const, text: t("camPanel.mode.fdm") },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            data-cam-mode={item.id}
            aria-pressed={camMode === item.id}
            onClick={() => setCamMode(item.id)}
            style={{
              padding: "4px 6px",
              borderRadius: 4,
              border: camMode === item.id ? "1px solid var(--accent)" : "1px solid var(--border)",
              background: camMode === item.id ? "color-mix(in srgb, var(--accent) 18%, transparent)" : "var(--bg-elev)",
              color: "var(--text)",
              fontWeight: camMode === item.id ? 600 : 400,
              fontSize: 11,
              cursor: "pointer",
            }}
          >
            {item.text}
          </button>
        ))}
      </div>

      {camMode === "fdm" ? (
        <div data-testid="cam-fdm-view" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={cardStyle}>
            <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11 }}>
              <span style={{ color: "var(--text-dim)" }}>{t("camPanel.fdm.printer")}</span>
              <Select
                ariaLabel={t("camPanel.fdm.printer")}
                value={fdm.printerId}
                options={FDM_PRINTER_PRESETS.map((p) => ({ value: p.id, label: p.name }))}
                onChange={(v) => {
                  const id = v as FdmPrinterPresetId;
                  const preset = FDM_PRINTER_PRESETS.find((p) => p.id === id) ?? FDM_PRINTER_PRESETS[0];
                  setFdm((prev) => ({
                    ...prev,
                    printerId: id,
                    ...(id !== "custom" ? { bedX: preset.bedX, bedY: preset.bedY, bedZ: preset.bedZ } : {}),
                  }));
                }}
              />
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 4 }}>
              <input type="number" style={numInput} aria-label={`${t("camPanel.fdm.metric.bed")} X`} value={fdm.bedX} onChange={(e) => setFdm((p) => ({ ...p, printerId: "custom", bedX: Math.max(10, Number(e.target.value) || 220) }))} />
              <input type="number" style={numInput} aria-label={`${t("camPanel.fdm.metric.bed")} Y`} value={fdm.bedY} onChange={(e) => setFdm((p) => ({ ...p, printerId: "custom", bedY: Math.max(10, Number(e.target.value) || 220) }))} />
              <input type="number" style={numInput} aria-label={`${t("camPanel.fdm.metric.bed")} Z`} value={fdm.bedZ} onChange={(e) => setFdm((p) => ({ ...p, printerId: "custom", bedZ: Math.max(10, Number(e.target.value) || 250) }))} />
            </div>
            <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11 }}>
              <span style={{ color: "var(--text-dim)" }}>{t("camPanel.fdm.material")}</span>
              <Select
                ariaLabel={t("camPanel.fdm.material")}
                value={fdm.materialId}
                options={FDM_MATERIALS.map((m) => ({ value: m.id, label: m.name }))}
                onChange={(v) => {
                  const id = v as FdmMaterialId;
                  const mat = FDM_MATERIALS.find((m) => m.id === id) ?? FDM_MATERIALS[0];
                  setFdm((prev) => ({ ...prev, materialId: id, nozzleTempC: mat.nozzleTempC, bedTempC: mat.bedTempC }));
                }}
              />
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6, fontSize: 11 }}>
              <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("camPanel.fdm.nozzle")}</span>
                <input type="number" step={0.1} min={0.1} style={numInput} value={fdm.nozzleMm} onChange={(e) => setFdm((p) => ({ ...p, nozzleMm: Math.max(0.1, Number(e.target.value) || 0.4) }))} />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("camPanel.fdm.layerHeight")}</span>
                <input type="number" step={0.04} min={0.05} style={numInput} value={fdm.layerHeightMm} onChange={(e) => setFdm((p) => ({ ...p, layerHeightMm: Math.max(0.05, Number(e.target.value) || 0.2) }))} />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("camPanel.fdm.walls")}</span>
                <input type="number" step={1} min={1} style={numInput} value={fdm.wallLoops} onChange={(e) => setFdm((p) => ({ ...p, wallLoops: Math.max(1, parseInt(e.target.value, 10) || 2) }))} />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("camPanel.fdm.infill")}</span>
                <input type="number" step={5} min={0} max={100} style={numInput} value={fdm.infillPct} onChange={(e) => setFdm((p) => ({ ...p, infillPct: Math.max(0, Math.min(100, Number(e.target.value) || 0)) }))} />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("camPanel.fdm.nozzleTemp")}</span>
                <input type="number" step={5} style={numInput} value={fdm.nozzleTempC} onChange={(e) => setFdm((p) => ({ ...p, nozzleTempC: Number(e.target.value) || 210 }))} />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("camPanel.fdm.bedTemp")}</span>
                <input type="number" step={5} style={numInput} value={fdm.bedTempC} onChange={(e) => setFdm((p) => ({ ...p, bedTempC: Number(e.target.value) || 60 }))} />
              </label>
            </div>
            <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 11 }}>
              <span style={{ color: "var(--text-dim)" }}>{t("camPanel.fdm.speed")}</span>
              <input type="number" step={10} min={10} style={numInput} value={fdm.printSpeedMmS} onChange={(e) => setFdm((p) => ({ ...p, printSpeedMmS: Math.max(10, Number(e.target.value) || 100) }))} />
            </label>
            <div style={{ display: "flex", gap: 14, fontSize: 11 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <input type="checkbox" checked={fdm.supports} onChange={(e) => setFdm((p) => ({ ...p, supports: e.target.checked }))} />
                {t("camPanel.fdm.supports")}
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <input type="checkbox" checked={fdm.brim} onChange={(e) => setFdm((p) => ({ ...p, brim: e.target.checked }))} />
                {t("camPanel.fdm.brim")}
              </label>
            </div>
          </div>

          {fdmAnalysis.warnings.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10.5, color: "var(--danger, #e06c75)" }}>
              {fdmAnalysis.warnings.map((w) => (
                <div key={w}>
                  {t(
                    w === "no_geometry"
                      ? "camPanel.fdm.warn.noGeometry"
                      : w === "exceeds_bed"
                        ? "camPanel.fdm.warn.exceedsBed"
                        : "camPanel.fdm.warn.layerTooThick",
                  )}
                </div>
              ))}
            </div>
          )}

          <div style={cardStyle}>
            <button
              type="button"
              data-testid="cam-fdm-export-gcode"
              onClick={exportFdmGcode}
              style={{
                padding: "6px 10px",
                borderRadius: 4,
                border: "1px solid var(--accent)",
                background: "var(--accent)",
                color: "#fff",
                fontWeight: 600,
                cursor: "pointer",
                fontSize: 11.5,
              }}
            >
              {t("camPanel.fdm.exportGcode")}
            </button>
            <div style={{ display: "flex", gap: 4 }}>
              <button type="button" style={miniBtn} disabled={!session} onClick={() => runCmd("file.threemfout")}>
                {t("camPanel.fdm.export3mf")}
              </button>
              <button type="button" style={miniBtn} disabled={!session} onClick={() => runCmd("file.stlout")}>
                {t("camPanel.fdm.stlExport")}
              </button>
            </div>
            {notice && <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>{notice}</div>}
          </div>
        </div>
      ) : (
        <>

      {/* CAM Studio Card */}
      <div style={cardStyle}>
        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>
          {t("camPanel.section.studio")}
        </div>
        <button
          type="button"
          onClick={handleSimulate}
          style={{
            padding: "6px 10px",
            borderRadius: 4,
            border: "1px solid var(--accent)",
            background: "var(--accent)",
            color: "#ffffff",
            fontWeight: 600,
            cursor: "pointer",
            fontSize: 11.5,
          }}
        >
          {t("camPanel.studio.simulate")}
        </button>
        <button type="button" style={miniBtn} onClick={handleExportStack}>
          {t("camPanel.studio.exportStack")}
        </button>
        <div style={{ display: "flex", gap: 4 }}>
          <button type="button" style={miniBtn} onClick={() => handleApplyCornerOvercut("dogbone")}>
            {t("camPanel.studio.dogbone")}
          </button>
          <button type="button" style={miniBtn} onClick={() => handleApplyCornerOvercut("tbone")}>
            {t("camPanel.studio.tbone")}
          </button>
        </div>
        <button type="button" style={miniBtn} onClick={handleExportSetupSheet}>
          {t("camPanel.studio.setupSheet")}
        </button>
        {notice && (
          <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>{notice}</div>
        )}
      </div>

      {/* Pre-Flight Validation Strip */}
      <div data-testid="cam-validation-strip" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {issues.length === 0 ? (
          <div
            style={{
              padding: "4px 8px",
              borderRadius: 4,
              border: "1px solid #22c55e",
              color: "#22c55e",
              fontSize: 10.5,
            }}
          >
            {t("camPanel.validate.ok")}
          </div>
        ) : (
          issues.map((issue) => (
            <div
              key={issue.id}
              data-severity={issue.severity}
              style={{
                padding: "3px 7px",
                borderRadius: 4,
                border: `1px solid ${issue.severity === "error" ? "#ef4444" : "#f59e0b"}`,
                color: issue.severity === "error" ? "#f87171" : "#fbbf24",
                fontSize: 10.5,
              }}
            >
              {issue.opName ? issue.opName + ": " : ""}
              {t(VALIDATION_KEY[issue.code])}
            </div>
          ))
        )}
      </div>

      <div>
        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)", marginBottom: 6 }}>
          {t("camPanel.section.post")}
        </div>
        <Select
          ariaLabel={t("camPanel.section.post")}
          value={camPost}
          options={GCODE_POST_IDS.map((pid) => ({ value: pid, label: POST_PROCESSORS[pid].name }))}
          onChange={(v) =>
            useSettingsStore.getState().setDrafting({ camPost: v as GcodePostId })
          }
        />
      </div>

      {/* Stock / Sheet Setup */}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>
          {t("camPanel.section.stock")}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 4 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 10.5, color: "var(--text-dim)" }}>
            <span>{t("camPanel.stock.width")}</span>
            <input
              type="number"
              aria-label={t("camPanel.stock.width")}
              value={setup.stock.width}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0) updateCamStock(drawing, { width: v });
              }}
              style={numInput}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 10.5, color: "var(--text-dim)" }}>
            <span>{t("camPanel.stock.height")}</span>
            <input
              type="number"
              aria-label={t("camPanel.stock.height")}
              value={setup.stock.height}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0) updateCamStock(drawing, { height: v });
              }}
              style={numInput}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 10.5, color: "var(--text-dim)" }}>
            <span>{t("camPanel.stock.thickness")}</span>
            <input
              type="number"
              aria-label={t("camPanel.stock.thickness")}
              value={setup.stock.thickness}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0) updateCamStock(drawing, { thickness: v });
              }}
              style={numInput}
            />
          </label>
        </div>
        <Select
          ariaLabel={t("camPanel.stock.origin")}
          value={setup.stock.origin}
          options={[
            { value: "bottomLeft", label: t("camPanel.stock.originBottomLeft") },
            { value: "center", label: t("camPanel.stock.originCenter") },
          ]}
          onChange={(v) =>
            updateCamStock(drawing, { origin: v as "bottomLeft" | "center" })
          }
        />
      </div>

      {/* Material & Feeds/Speeds Calculator */}
      <div style={cardStyle}>
        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>
          {t("camPanel.section.feeds")}
        </div>
        <Select
          ariaLabel={t("camPanel.feeds.material")}
          value={setup.material}
          options={CAM_MATERIALS.map((id) => ({ value: id, label: t(MATERIAL_KEY[id]) }))}
          onChange={(v) => setCamMaterial(drawing, v as CamMaterialId)}
        />
        <div style={{ fontSize: 10.5, color: "var(--text-dim)", fontFamily: "monospace" }}>
          {recommended.spindleRpm} RPM · {recommended.feedRate} / {recommended.plungeFeed} · ΔZ {recommended.stepDown}
        </div>
        <button type="button" style={miniBtn} disabled={!activeTool} onClick={handleApplyFeeds}>
          {t("camPanel.feeds.apply")}
        </button>
      </div>

      <div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 6,
          }}
        >
          <span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>
            {t("camPanel.section.tools")}
          </span>
          <button
            type="button"
            onClick={() => bus.emit("settings:open", { group: "drawing" })}
            style={{
              fontSize: 11,
              padding: "2px 6px",
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "var(--bg)",
              color: "var(--text)",
              cursor: "pointer",
            }}
          >
            {t("camPanel.manageTools")}
          </button>
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gap: 4,
            marginBottom: 6,
          }}
        >
          <button
            type="button"
            data-testid="cam-tools-export"
            style={{ ...miniBtn, minWidth: 0 }}
            onClick={() => {
              const json = serializeToolLibrary(camTools);
              try {
                if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
                  const blob = new Blob([json], { type: "application/json" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "tools.amtools.json";
                  a.click();
                  URL.revokeObjectURL(url);
                }
              } catch {
                // Headless/jsdom environments may omit createObjectURL
              }
              setNotice(t("camPanel.toolsExported", { count: String(camTools.length) }));
            }}
          >
            {t("camPanel.toolsExport")}
          </button>
          <button
            type="button"
            data-testid="cam-tools-import"
            style={{ ...miniBtn, minWidth: 0 }}
            onClick={() => toolImportRef.current?.click()}
          >
            {t("camPanel.toolsImport")}
          </button>
          <input
            ref={toolImportRef}
            type="file"
            accept=".json,.amtools.json"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              void file.text().then((text) => {
                const parsed = parseToolLibrary(text);
                if ("error" in parsed) {
                  setNotice(t("camPanel.toolsImportInvalid"));
                  return;
                }
                const merged = mergeToolLibraries(camTools, parsed.tools);
                useSettingsStore.getState().setDrafting({ camTools: merged.tools });
                setNotice(
                  t("camPanel.toolsImported", {
                    added: String(merged.added),
                    updated: String(merged.updated),
                  }),
                );
              });
            }}
          />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {camTools.length === 0 ? (
            <div style={{ color: "var(--text-dim)", fontSize: 11 }}>{t("camPanel.noTools")}</div>
          ) : (
            camTools.map((tool) => {
              const active = setup.activeToolId === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setActiveCamTool(drawing, tool.id)}
                  style={{
                    padding: "6px 8px",
                    borderRadius: 4,
                    border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
                    background: active ? "var(--bg-elev)" : "var(--bg)",
                    color: "var(--text)",
                    textAlign: "left",
                    cursor: "pointer",
                    display: "flex",
                    flexDirection: "column",
                    gap: 2,
                  }}
                >
                  <span style={{ fontWeight: 600 }}>{tool.name}</span>
                  <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
                    {t("camPanel.toolSummary", {
                      diameter: tool.diameter,
                      stepdown: tool.stepDown,
                      feed: tool.feedRate,
                    })}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Persistent Operations Stack */}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>
            {t("camPanel.section.stack")}
          </span>
          <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
            {t("camPanel.summary", {
              ops: String(summary.enabledCount),
              mins: summary.estimatedMinutes.toFixed(1),
            })}
          </span>
        </div>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          <button type="button" style={miniBtn} onClick={() => addOp("profile")}>
            + {t("camPanel.op.kind.profile")}
          </button>
          <button type="button" style={miniBtn} onClick={() => addOp("pocket")}>
            + {t("camPanel.op.kind.pocket")}
          </button>
          <button type="button" style={miniBtn} onClick={() => addOp("drill")}>
            + {t("camPanel.op.kind.drill")}
          </button>
          <button
            type="button"
            data-testid="cam-add-vcarve"
            style={miniBtn}
            onClick={() => addOp("vcarve")}
          >
            + {t("camPanel.op.kind.vcarve")}
          </button>
          <button
            type="button"
            data-testid="cam-add-chamfer"
            style={miniBtn}
            onClick={() => addOp("chamfer")}
          >
            + {t("camPanel.op.kind.chamfer")}
          </button>
        </div>
        {setup.operations.map((op, idx) => (
          <div
            key={op.id}
            style={{
              padding: "6px 8px",
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "var(--bg)",
              display: "flex",
              flexDirection: "column",
              gap: 4,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <input
                type="checkbox"
                checked={op.enabled}
                aria-label={op.name}
                onChange={(e) =>
                  updateCamOperation(drawing, op.id, { enabled: e.target.checked })
                }
              />
              <span style={{ flex: 1, fontWeight: 600, fontSize: 11.5 }}>{op.name}</span>
              <button
                type="button"
                aria-label={t("camPanel.op.moveUp")}
                disabled={idx === 0}
                onClick={() => moveCamOperation(drawing, op.id, "up")}
                style={iconBtn}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={t("camPanel.op.moveDown")}
                disabled={idx === setup.operations.length - 1}
                onClick={() => moveCamOperation(drawing, op.id, "down")}
                style={iconBtn}
              >
                ↓
              </button>
              <button
                type="button"
                data-testid={`cam-op-duplicate-${op.id}`}
                aria-label={t("camPanel.op.duplicate")}
                title={t("camPanel.op.duplicate")}
                onClick={() => duplicateCamOperation(drawing, op.id)}
                style={iconBtn}
              >
                +
              </button>
              <button
                type="button"
                aria-label={t("camPanel.op.remove")}
                onClick={() => removeCamOperation(drawing, op.id)}
                style={iconBtn}
              >
                ×
              </button>
            </div>
            {camTools.length > 0 && (
              <Select
                ariaLabel={t("camPanel.op.tool")}
                value={op.toolId}
                options={camTools.map((tl) => ({ value: tl.id, label: tl.name }))}
                onChange={(toolId) => updateCamOperation(drawing, op.id, { toolId })}
              />
            )}
            <div style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 10.5, color: "var(--text-dim)" }}>
              <span>{t("camPanel.op.depth")}</span>
              <input
                type="number"
                aria-label={`${op.name} ${t("camPanel.op.depth")}`}
                value={op.cutDepth}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v > 0) updateCamOperation(drawing, op.id, { cutDepth: v });
                }}
                style={{ ...numInput, width: 52 }}
              />
              {op.kind === "pocket" && (
                <>
                  <span>{t("camPanel.op.stepover")}</span>
                  <input
                    type="number"
                    value={op.stepoverPct}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v >= 5 && v <= 95) {
                        updateCamOperation(drawing, op.id, { stepoverPct: v });
                      }
                    }}
                    style={{ ...numInput, width: 46 }}
                  />
                </>
              )}
              {op.kind === "profile" && (
                <>
                  <span>{t("camPanel.op.tabs")}</span>
                  <input
                    type="number"
                    value={op.tabsCount}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v >= 0) {
                        updateCamOperation(drawing, op.id, { tabsCount: Math.round(v) });
                      }
                    }}
                    style={{ ...numInput, width: 42 }}
                  />
                </>
              )}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
              <Select
                ariaLabel={t("camPanel.op.binding")}
                value={op.binding?.kind ?? "all"}
                options={[
                  { value: "all", label: t("camPanel.op.bindAll") },
                  { value: "selection", label: t("camPanel.op.bindSel") },
                  ...(drawing?.layers().map((ly) => ({ value: `layer:${ly.id}`, label: ly.name })) ?? []),
                ]}
                onChange={(val) => {
                  if (val === "all") updateCamOperation(drawing, op.id, { binding: { kind: "all" } });
                  else if (val === "selection") {
                    updateCamOperation(drawing, op.id, {
                      binding: { kind: "selection", entityIds: drawing ? [...drawing.selected] : [] },
                    });
                  } else if (val.startsWith("layer:")) {
                    updateCamOperation(drawing, op.id, { binding: { kind: "layer", layerId: val.slice(6) } });
                  }
                }}
              />
              <Select
                ariaLabel={t("camPanel.op.plunge")}
                value={op.plungeMode ?? "straight"}
                options={[
                  { value: "straight", label: t("camPanel.op.plungeStraight") },
                  { value: "ramp", label: t("camPanel.op.plungeRamp") },
                  { value: "helical", label: t("camPanel.op.plungeHelical") },
                ]}
                onChange={(val) =>
                  updateCamOperation(drawing, op.id, { plungeMode: val as "straight" | "ramp" | "helical" })
                }
              />
              {op.kind !== "drill" && (
                <>
                  <Select
                    ariaLabel={t("camPanel.op.cutSide")}
                    value={op.cutSide ?? "outside"}
                    options={[
                      { value: "outside", label: t("camPanel.op.sideOutside") },
                      { value: "inside", label: t("camPanel.op.sideInside") },
                      { value: "on", label: t("camPanel.op.sideOn") },
                    ]}
                    onChange={(val) =>
                      updateCamOperation(drawing, op.id, { cutSide: val as "outside" | "inside" | "on" })
                    }
                  />
                  <Select
                    ariaLabel={t("camPanel.op.direction")}
                    value={op.direction ?? "climb"}
                    options={[
                      { value: "climb", label: t("camPanel.op.dirClimb") },
                      { value: "conventional", label: t("camPanel.op.dirConv") },
                    ]}
                    onChange={(val) =>
                      updateCamOperation(drawing, op.id, { direction: val as "climb" | "conventional" })
                    }
                  />
                </>
              )}
            </div>
            {op.kind === "profile" && (
              <div style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 10.5, color: "var(--text-dim)" }}>
                <span>{t("camPanel.op.stockToLeave")}</span>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={op.stockToLeave ?? 0}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v >= 0) updateCamOperation(drawing, op.id, { stockToLeave: v });
                  }}
                  style={{ ...numInput, width: 52 }}
                />
              </div>
            )}
            {(op.kind === "vcarve" || op.kind === "chamfer") && (
              <div style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 10.5, color: "var(--text-dim)" }}>
                <span>{t("camPanel.op.vBitAngle")}</span>
                <input
                  type="number"
                  min="30"
                  max="150"
                  value={op.vBitAngleDeg ?? 90}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v >= 30 && v <= 150) {
                      updateCamOperation(drawing, op.id, { vBitAngleDeg: v });
                    }
                  }}
                  style={{ ...numInput, width: 46 }}
                />
                {op.kind === "chamfer" && (
                  <>
                    <span>{t("camPanel.op.chamferWidth")}</span>
                    <input
                      type="number"
                      step="0.25"
                      min="0.1"
                      value={op.chamferWidthMm ?? 1.5}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v > 0) {
                          updateCamOperation(drawing, op.id, { chamferWidthMm: v });
                        }
                      }}
                      style={{ ...numInput, width: 46 }}
                    />
                  </>
                )}
              </div>
            )}
            <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
              <button
                type="button"
                data-testid={`cam-pick-sel-${op.id}`}
                style={miniBtn}
                onClick={() => {
                  const ids = drawing ? [...drawing.selected] : [];
                  updateCamOperation(drawing, op.id, {
                    binding: { kind: "selection", entityIds: ids },
                  });
                }}
              >
                {t("camPanel.op.pickSelected")}
                {op.binding?.kind === "selection" ? ` (${String(op.binding.entityIds.length)})` : ""}
              </button>
              {op.kind !== "drill" && (
                <div style={{ flex: 1 }}>
                  <Select
                    ariaLabel={t("camPanel.op.leadIn")}
                    value={op.leadInMode ?? "none"}
                    options={[
                      { value: "none", label: t("camPanel.op.leadNone") },
                      { value: "tangent", label: t("camPanel.op.leadTangent") },
                      { value: "arc", label: t("camPanel.op.leadArc") },
                    ]}
                    onChange={(val) =>
                      updateCamOperation(drawing, op.id, {
                        leadInMode: val as "none" | "tangent" | "arc",
                      })
                    }
                  />
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      <div>
        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)", marginBottom: 6 }}>
          {t("camPanel.section.operations")}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          {CAM_ACTIONS.map((a) => (
            <button
              key={a.id}
              type="button"
              disabled={!session}
              onClick={() => runCmd(a.id)}
              style={{
                padding: "6px 8px",
                borderRadius: 4,
                border: "1px solid var(--border)",
                background: "var(--bg)",
                color: "var(--text)",
                cursor: session ? "pointer" : "default",
                fontSize: 11.5,
                textAlign: "left",
              }}
            >
              {t(a.labelKey)}
            </button>
          ))}
        </div>
      </div>

      <CamSimulatorModal
        open={simOpen}
        timeline={simTimeline}
        onExportGcode={handleExportStack}
        onToggleCustomTab={handleToggleCustomTab}
        onSetStartFraction={handleSetStartFraction}
        onClose={() => setSimOpen(false)}
      />
        </>
      )}
    </div>
  );
}

const cardStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 6,
  padding: 6,
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
};

const numInput: React.CSSProperties = {
  boxSizing: "border-box",
  width: "100%",
  padding: "2px 4px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
  color: "var(--text)",
  fontSize: 11,
};

const miniBtn: React.CSSProperties = {
  flex: 1,
  padding: "4px 6px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 11,
};

const iconBtn: React.CSSProperties = {
  border: "none",
  background: "transparent",
  color: "var(--text-dim)",
  cursor: "pointer",
  padding: "0 3px",
  fontSize: 12,
};
