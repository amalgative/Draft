import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { StringKey } from "../../i18n/catalog";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { registry } from "../../commands/registryCore";
import { useSettingsStore } from "../../state/settingsStore";
import { VISUAL_STYLES, visualStyleLabel, type VisualStyle } from "../../engine/render3d/visualStyle";
import {
  addSceneLight,
  applyLightingPreset,
  ASPECT_FRAMES,
  BACKDROP_MODES,
  clearMaterialUvOverride,
  COMPOSITION_GUIDES,
  DEFAULT_SECTION_BOX,
  getLightingState,
  removeSceneLight,
  setMaterialUvOverride,
  SKY_MODES,
  subscribeLightingState,
  TONE_MAPPING_MODES,
  updateLightingState,
  updateSceneLight,
  type AspectFrame,
  type BackdropMode,
  type ClipAxis,
  type CompositionGuide,
  type LightingPresetId,
  type LightingRigState,
  type ProjectionMode,
  type SkyMode,
  type ToneMappingMode,
} from "../../engine/render3d/lightingRig";
import {
  formatSolarTime,
  fovFromFocalLengthMm,
  LENS_PRESETS_MM,
  SOLAR_DATE_PRESETS,
} from "../../engine/render3d/solarCalc";
import { buildSolarStudyPlan, buildWalkthroughPlan } from "../../engine/render3d/animationExport";
import {
  applyRenderPreset,
  buildRenderPreset,
  parseRenderPreset,
  RENDER_PRESET_EXT,
  serializeRenderPreset,
} from "../../engine/render3d/renderPreset";
import {
  captureActive3DRender,
  hasActiveRender3DCapture,
  type RenderCaptureOptions,
} from "../../engine/render3d/renderCapture";
import { currentCamera } from "../../engine/render3d/currentView";
import {
  listCameraBookmarks,
  onCameraBookmarksChange,
  removeCameraBookmark,
  saveCameraBookmark,
} from "../../engine/render3d/cameraBookmarks";
import { bus } from "../../ipc/bus";
import { Select } from "../common/Select";
import { PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";
import { WorkspaceHeader } from "./WorkspaceHeader";
import { RenderPreviewModal, type RenderPreviewFrame } from "./RenderPreviewModal";
import {
  buildTurntableAngles,
  sectionBoxForPreset,
  TURNTABLE_FRAME_OPTIONS,
  type TurntableFrameCount,
} from "../../engine/render3d/turntablePlan";
import { interpolateCameraPath } from "../../engine/render3d/walkthrough";
import {
  makePresetMaterial,
  MATERIAL_PRESET_NAMES,
  type MaterialPresetName,
} from "../../engine/render3d/pbrMaterials";
import { AddMaterialCommand } from "../../engine/commands/materialCommands";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { historyFor } from "../../engine/commands/historyFor";
import type { Entity } from "../../engine/scene/entity";

const PRESETS: readonly { readonly id: LightingPresetId; readonly key: StringKey }[] = [
  { id: "draft", key: "renderPanel.preset.draft" },
  { id: "studio", key: "renderPanel.preset.studio" },
  { id: "daylight", key: "renderPanel.preset.daylight" },
  { id: "warm", key: "renderPanel.preset.warm" },
  { id: "night", key: "renderPanel.preset.night" },
  { id: "overcast", key: "renderPanel.preset.overcast" },
  { id: "showroom", key: "renderPanel.preset.showroom" },
];

const RESOLUTIONS: readonly { readonly id: string; readonly label: string; readonly w: number; readonly h: number }[] = [
  { id: "hd", label: "HD (1280×720)", w: 1280, h: 720 },
  { id: "fhd", label: "FullHD (1920×1080)", w: 1920, h: 1080 },
  { id: "qhd", label: "QHD (2560×1440)", w: 2560, h: 1440 },
  { id: "4k", label: "4K (3840×2160)", w: 3840, h: 2160 },
  { id: "8k", label: "8K (7680×4320)", w: 7680, h: 4320 },
  { id: "16k", label: "16K (15360×8640)", w: 15360, h: 8640 },
];

const RENDER_ACTIONS: readonly { readonly id: string; readonly key: StringKey }[] = [
  { id: "view.render", key: "renderPanel.act.render" },
  { id: "view.lighting", key: "renderPanel.act.lighting" },
  { id: "panel.materials", key: "renderPanel.act.materials" },
  { id: "panel.views", key: "renderPanel.act.views" },
  { id: "view.vports", key: "renderPanel.act.vports" },
];

function SliderRow({
  label,
  value,
  valueLabel,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  valueLabel: string;
  min: number;
  max: number;
  step: number;
  onChange: (next: number) => void;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--text-dim)" }}>
        <span>{label}</span>
        <span>{valueLabel}</span>
      </div>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

export function RenderPanel({
  drawing,
  session,
}: {
  drawing?: Drawing;
  session?: CommandSession;
}) {
  useLanguage();
  const menu = usePanelMenu();
  const visualStyle = useSettingsStore((s) => s.drafting.visualStyle);
  const lightingPreset = useSettingsStore((s) => s.drafting.lightingPreset);
  const savedPresets = useSettingsStore((s) => s.drafting.renderPresets) ?? [];
  const [rig, setRig] = useState<LightingRigState>(() => getLightingState());
  const [uvMatKey, setUvMatKey] = useState("");
  const [bookmarkName, setBookmarkName] = useState("");
  const [, bumpBookmarks] = useState(0);
  const [resId, setResId] = useState("fhd");
  const [styleMode, setStyleMode] = useState<"pbr" | "clay" | "clayInk" | "technical" | "whiteCard" | "transparent">("pbr");
  const [supersample, setSupersample] = useState<1 | 2 | 4>(1);
  const [turntableFrames, setTurntableFrames] = useState<TurntableFrameCount>(8);
  const [rendering, setRendering] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [previewFrames, setPreviewFrames] = useState<RenderPreviewFrame[]>([]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [selectedAmren, setSelectedAmren] = useState("");
  const [solarPlaying, setSolarPlaying] = useState(false);
  const [walkPlaying, setWalkPlaying] = useState(false);
  const [walkDurationSec, setWalkDurationSec] = useState(8);
  const [walkProgress, setWalkProgress] = useState(0);
  const [compactMode, setCompactMode] = useState(false);
  const [matNotice, setMatNotice] = useState<string | null>(null);
  const amrenInputRef = useRef<HTMLInputElement>(null);
  const hdriInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => subscribeLightingState(setRig), []);
  useEffect(() => onCameraBookmarksChange(() => bumpBookmarks((n) => n + 1)), []);

  useEffect(() => {
    if (!solarPlaying) return;
    const id = window.setInterval(() => {
      const cur = getLightingState().solar.hour;
      const next = cur >= 20 ? 6 : Math.round((cur + 0.25) * 100) / 100;
      updateLightingState({ solar: { enabled: true, hour: next } });
    }, 120);
    return () => window.clearInterval(id);
  }, [solarPlaying]);

  const emitWalkFrame = (progress: number) => {
    if (!drawing) return;
    const list = listCameraBookmarks(drawing.id);
    const frame = interpolateCameraPath(list, progress);
    if (!frame) return;
    updateLightingState({ fov: frame.fov, projection: frame.projection });
    bus.emit("view:restore", {
      name: "Walkthrough",
      azimuth: frame.orbit.azimuth,
      elevation: frame.orbit.elevation,
      roll: frame.orbit.roll,
      halfHeight: frame.orbit.halfHeight,
      target: { ...frame.orbit.target },
      visualStyle: "shaded",
      ucs: drawing.ucs.current,
      space: drawing.activeSpace,
    });
  };

  useEffect(() => {
    if (!walkPlaying || !drawing) return;
    const started = performance.now();
    const totalMs = Math.max(1000, walkDurationSec * 1000);
    const id = window.setInterval(() => {
      const p = (performance.now() - started) / totalMs;
      if (p >= 1) {
        setWalkProgress(1);
        emitWalkFrame(1);
        setWalkPlaying(false);
        return;
      }
      setWalkProgress(p);
      emitWalkFrame(p);
    }, 40);
    return () => window.clearInterval(id);
  }, [walkPlaying, walkDurationSec, drawing]);

  const applyPresetSwatch = (presetName: MaterialPresetName) => {
    if (!drawing) return;
    const selected = [...drawing.selected]
      .map((id) => drawing.get(id))
      .filter((e): e is Entity => e !== undefined);
    if (!selected.length) {
      setMatNotice(t("renderPanel.materials.selectFirst"));
      return;
    }
    const existing = drawing.materials().find((m) => m.name.toLowerCase() === presetName.toLowerCase());
    if (!existing) {
      const mat = makePresetMaterial(presetName, presetName);
      historyFor(drawing).execute(new AddMaterialCommand(drawing, mat));
    }
    const matName = existing ? existing.name : presetName;
    const next = selected.map((e) => ({ ...e, material: matName }));
    historyFor(drawing).execute(new ModifyEntitiesCommand(drawing, selected, next, "Apply material"));
    setMatNotice(t("renderPanel.materials.applied", { name: matName, count: String(selected.length) }));
  };

  const runCmd = (id: string) => {
    if (!session) return;
    const def = registry.get(id);
    if (def) void session.run(def).catch(() => {});
  };

  const buildCaptureOpts = (): RenderCaptureOptions | undefined => {
    const ss = supersample > 1 ? { supersample } : {};
    if (styleMode === "clay") return { renderStyle: "clay", ...ss };
    if (styleMode === "clayInk") return { renderStyle: "clayInk", ...ss };
    if (styleMode === "technical") return { renderStyle: "technical", ...ss };
    if (styleMode === "whiteCard") return { renderStyle: "whiteCard", ...ss };
    if (styleMode === "transparent") return { transparentBackground: true, ...ss };
    return supersample > 1 ? ss : undefined;
  };

  const activeRes = RESOLUTIONS.find((r) => r.id === resId) ?? RESOLUTIONS[1]!;

  const handleRenderNow = () => {
    if (!hasActiveRender3DCapture()) {
      setNotice(t("view.render.echo.need3d"));
      return;
    }
    setRendering(true);
    setNotice(null);
    void captureActive3DRender(activeRes.w, activeRes.h, buildCaptureOpts())
      .then((bytes) => {
        if (!bytes || bytes.byteLength === 0) {
          setNotice(t("view.render.echo.failed"));
          return;
        }
        setPreviewFrames([
          { label: activeRes.label, bytes, width: activeRes.w, height: activeRes.h },
        ]);
        setPreviewOpen(true);
      })
      .catch(() => setNotice(t("view.render.echo.failed")))
      .finally(() => setRendering(false));
  };

  const handleBatchViews = () => {
    if (!drawing) return;
    if (!hasActiveRender3DCapture()) {
      setNotice(t("view.render.echo.need3d"));
      return;
    }
    const list = listCameraBookmarks(drawing.id);
    if (!list.length) {
      setNotice(t("view.render.echo.noBookmarks"));
      return;
    }
    setRendering(true);
    setNotice(null);
    const baseOpts = buildCaptureOpts();
    void (async () => {
      const frames: RenderPreviewFrame[] = [];
      for (const bm of list) {
        const bytes = await captureActive3DRender(activeRes.w, activeRes.h, {
          ...(baseOpts ?? {}),
          bookmarkName: bm.name,
          cameraBookmark: bm,
        });
        if (bytes && bytes.byteLength > 0) {
          frames.push({ label: bm.name, bytes, width: activeRes.w, height: activeRes.h });
        }
      }
      if (!frames.length) {
        setNotice(t("view.render.echo.failed"));
        return;
      }
      setPreviewFrames(frames);
      setPreviewOpen(true);
    })()
      .catch(() => setNotice(t("view.render.echo.failed")))
      .finally(() => setRendering(false));
  };

  const handleTurntable = () => {
    if (!hasActiveRender3DCapture()) {
      setNotice(t("view.render.echo.need3d"));
      return;
    }
    setRendering(true);
    setNotice(null);
    const baseOpts = buildCaptureOpts();
    void (async () => {
      const frames: RenderPreviewFrame[] = [];
      for (const deg of buildTurntableAngles(turntableFrames)) {
        const bytes = await captureActive3DRender(activeRes.w, activeRes.h, {
          ...(baseOpts ?? {}),
          azimuthDeltaDeg: deg,
        });
        if (bytes && bytes.byteLength > 0) {
          frames.push({ label: `${deg}°`, bytes, width: activeRes.w, height: activeRes.h });
        }
      }
      if (!frames.length) {
        setNotice(t("view.render.echo.failed"));
        return;
      }
      setPreviewFrames(frames);
      setPreviewOpen(true);
    })()
      .catch(() => setNotice(t("view.render.echo.failed")))
      .finally(() => setRendering(false));
  };

  const handleExportWalkthrough = () => {
    if (!drawing) return;
    if (!hasActiveRender3DCapture()) {
      setNotice(t("view.render.echo.need3d"));
      return;
    }
    const list = listCameraBookmarks(drawing.id);
    if (list.length < 2) {
      setNotice(t("view.render.echo.noBookmarks"));
      return;
    }
    setRendering(true);
    setNotice(null);
    const baseOpts = buildCaptureOpts();
    const plan = buildWalkthroughPlan(list, 16);
    void (async () => {
      const frames: RenderPreviewFrame[] = [];
      for (const step of plan) {
        const bytes = await captureActive3DRender(activeRes.w, activeRes.h, {
          ...(baseOpts ?? {}),
          cameraOrbit: step.frame.orbit,
          cameraFov: step.frame.fov,
          cameraProjection: step.frame.projection,
        });
        if (bytes && bytes.byteLength > 0) {
          frames.push({ label: step.label, bytes, width: activeRes.w, height: activeRes.h });
        }
      }
      if (!frames.length) {
        setNotice(t("view.render.echo.failed"));
        return;
      }
      setPreviewFrames(frames);
      setPreviewOpen(true);
    })()
      .catch(() => setNotice(t("view.render.echo.failed")))
      .finally(() => setRendering(false));
  };

  const handleExportSolarStudy = () => {
    if (!hasActiveRender3DCapture()) {
      setNotice(t("view.render.echo.need3d"));
      return;
    }
    setRendering(true);
    setNotice(null);
    const baseOpts = buildCaptureOpts();
    const plan = buildSolarStudyPlan({
      latitudeDeg: rig.solar.latitudeDeg,
      month: rig.solar.month,
      day: rig.solar.day,
      northOffsetDeg: rig.solar.northOffsetDeg,
    });
    void (async () => {
      const frames: RenderPreviewFrame[] = [];
      for (const step of plan) {
        const bytes = await captureActive3DRender(activeRes.w, activeRes.h, {
          ...(baseOpts ?? {}),
          solarOverride: {
            azimuthDeg: step.solar.azimuthDeg,
            elevationDeg: step.solar.elevationDeg,
          },
        });
        if (bytes && bytes.byteLength > 0) {
          frames.push({ label: step.label, bytes, width: activeRes.w, height: activeRes.h });
        }
      }
      if (!frames.length) {
        setNotice(t("view.render.echo.failed"));
        return;
      }
      setPreviewFrames(frames);
      setPreviewOpen(true);
    })()
      .catch(() => setNotice(t("view.render.echo.failed")))
      .finally(() => setRendering(false));
  };

  const handleSaveAmren = () => {
    const id = `look-${Date.now()}`;
    const label = [rig.preset, rig.skyMode].join("-");
    const preset = buildRenderPreset(id, label, rig);
    const next = [...savedPresets, preset];
    useSettingsStore.getState().setDrafting({ renderPresets: next });
    setSelectedAmren(preset.id);
    setNotice(t("renderPanel.presetSaved"));
    try {
      const blob = new Blob([serializeRenderPreset(preset)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = preset.id + RENDER_PRESET_EXT;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Ignore in headless/jsdom
    }
  };

  const clipValue = rig.clipPlane.enabled ? rig.clipPlane.axis : "off";
  const bookmarks = drawing ? listCameraBookmarks(drawing.id) : [];

  return (
    <div
      data-testid="render-workspace-panel"
      onContextMenu={menu.open}
      style={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        padding: 8,
        gap: 8,
        overflowY: "auto",
        fontSize: 11.5,
      }}
    >
      {session && (
        <PanelMenu anchor={menu.anchor} onClose={menu.close} items={panelLevelItems(session, "render")} />
      )}
      <WorkspaceHeader
        title={t("panel.render.label")}
        testId="render-workspace-header"
        metrics={[
          { label: t("renderPanel.metric.style"), value: visualStyleLabel(visualStyle) },
          { label: t("renderPanel.metric.preset"), value: rig.preset },
          { label: t("renderPanel.metric.lights"), value: String(rig.sceneLights.length), accent: rig.sceneLights.length > 0 },
        ]}
        actions={[
          {
            label: t("renderPanel.action.sunVisual"),
            onClick: () => bus.emit("dialog:sunVisual", undefined),
            primary: true,
          },
          {
            label: t("renderPanel.openStudio"),
            onClick: () => {
              if (drawing) bus.emit("pane:mode", { documentId: drawing.id, mode: "render" });
            },
          },
        ]}
      />
      <div
        data-testid="render-panel-studio-hint"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
          padding: "5px 7px",
          borderRadius: 4,
          border: "1px solid var(--border)",
          background: "var(--bg-panel)",
          fontSize: 10,
          color: "var(--text-dim)",
          lineHeight: 1.35,
        }}
      >
        <span style={{ flex: 1, minWidth: 0 }}>{t("renderPanel.studioSyncHint")}</span>
        <button
          type="button"
          data-testid="render-panel-compact-toggle"
          aria-pressed={compactMode}
          onClick={() => setCompactMode((v) => !v)}
          style={{ ...smallBtn, fontSize: 9.5, padding: "2px 6px", flexShrink: 0 }}
        >
          {compactMode ? t("renderPanel.modeFull") : t("renderPanel.modeCompact")}
        </button>
      </div>

      {!compactMode && (
      <>

      {/* Quick Studio Render */}
      <div style={cardStyle}>
        <div style={headingStyle}>{t("renderPanel.section.studioRender")}</div>
        <div
          data-testid="render-quick-looks"
          role="group"
          aria-label={t("renderPanel.quickLooks")}
          style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 4 }}
        >
          <button
            type="button"
            data-testid="render-look-clay-ao"
            onClick={() => {
              setStyleMode("clay");
              applyLightingPreset("studio");
              useSettingsStore.getState().setDrafting({ lightingPreset: "studio" });
              updateLightingState({ aoEnabled: true, aoIntensity: 1.15 });
            }}
            style={{
              padding: "4px 6px",
              borderRadius: 4,
              border: styleMode === "clay" && rig.aoEnabled ? "1px solid var(--accent)" : "1px solid var(--border)",
              background: "var(--bg)",
              color: styleMode === "clay" && rig.aoEnabled ? "var(--accent)" : "var(--text)",
              fontSize: 10.5,
              cursor: "pointer",
            }}
          >
            {t("renderPanel.look.clayAo")}
          </button>
          <button
            type="button"
            data-testid="render-look-studio-pbr"
            onClick={() => {
              setStyleMode("pbr");
              applyLightingPreset("studio");
              useSettingsStore.getState().setDrafting({ lightingPreset: "studio" });
              updateLightingState({ aoEnabled: true, aoIntensity: 0.75 });
            }}
            style={{
              padding: "4px 6px",
              borderRadius: 4,
              border: styleMode === "pbr" && rig.aoEnabled ? "1px solid var(--accent)" : "1px solid var(--border)",
              background: "var(--bg)",
              color: styleMode === "pbr" && rig.aoEnabled ? "var(--accent)" : "var(--text)",
              fontSize: 10.5,
              cursor: "pointer",
            }}
          >
            {t("renderPanel.look.studioPbr")}
          </button>
          <button
            type="button"
            data-testid="render-look-ink"
            onClick={() => {
              setStyleMode("clayInk");
              updateLightingState({ aoEnabled: false });
            }}
            style={{
              padding: "4px 6px",
              borderRadius: 4,
              border: styleMode === "clayInk" ? "1px solid var(--accent)" : "1px solid var(--border)",
              background: "var(--bg)",
              color: styleMode === "clayInk" ? "var(--accent)" : "var(--text)",
              fontSize: 10.5,
              cursor: "pointer",
            }}
          >
            {t("renderPanel.look.ink")}
          </button>
        </div>
        {drawing && (
          <div
            data-testid="render-quick-cameras"
            role="group"
            aria-label={t("renderPanel.quickCameras")}
            style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 4 }}
          >
            {(
              [
                { id: "iso", key: "renderPanel.cam.iso", azimuth: Math.PI / 4, elevation: 0.58, halfHeight: 5000 },
                { id: "front", key: "renderPanel.cam.front", azimuth: -Math.PI / 2, elevation: 0.02, halfHeight: 5000 },
                { id: "top", key: "renderPanel.cam.top", azimuth: 0, elevation: Math.PI / 2 - 0.01, halfHeight: 6000 },
                { id: "eye", key: "renderPanel.cam.eye", azimuth: Math.PI / 3, elevation: 0.08, halfHeight: 2800 },
              ] as const
            ).map((cam) => (
              <button
                key={cam.id}
                type="button"
                data-testid={`render-cam-${cam.id}`}
                onClick={() => {
                  const ext = drawing.extents();
                  const target = ext
                    ? { x: (ext.minX + ext.maxX) / 2, y: (ext.minY + ext.maxY) / 2, z: 0 }
                    : { x: 0, y: 0, z: 0 };
                  bus.emit("view:restore", {
                    name: cam.id,
                    azimuth: cam.azimuth,
                    elevation: cam.elevation,
                    roll: 0,
                    halfHeight: cam.halfHeight,
                    target,
                    visualStyle: "shaded",
                    ucs: drawing.ucs.current,
                    space: drawing.activeSpace,
                  });
                }}
                style={{
                  padding: "3px 4px",
                  borderRadius: 4,
                  border: "1px solid var(--border)",
                  background: "var(--bg)",
                  color: "var(--text)",
                  fontSize: 10.5,
                  cursor: "pointer",
                }}
              >
                {t(cam.key)}
              </button>
            ))}
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          <Select
            ariaLabel={t("renderPanel.render.resolution")}
            value={resId}
            options={RESOLUTIONS.map((r) => ({ value: r.id, label: r.label }))}
            onChange={setResId}
          />
          <Select
            ariaLabel={t("renderPanel.render.style")}
            value={styleMode}
            options={[
              { value: "pbr", label: t("renderPanel.style.pbr") },
              { value: "clay", label: t("renderPanel.style.clay") },
              { value: "clayInk", label: t("renderPanel.style.clayInk") },
              { value: "technical", label: t("renderPanel.style.technical") },
              { value: "whiteCard", label: t("renderPanel.style.whiteCard") },
              { value: "transparent", label: t("renderPanel.style.transparent") },
            ]}
            onChange={(v) => setStyleMode(v as typeof styleMode)}
          />
        </div>
        <Select
          ariaLabel={t("renderPanel.render.supersample")}
          value={String(supersample)}
          options={([1, 2, 4] as const).map((factor) => ({
            value: String(factor),
            label: factor === 1 ? `${factor}×` : `${factor}× SSAA`,
          }))}
          onChange={(v) => setSupersample((Number(v) === 4 ? 4 : Number(v) === 2 ? 2 : 1) as 1 | 2 | 4)}
        />
        <button
          type="button"
          disabled={rendering}
          onClick={handleRenderNow}
          style={{
            padding: "6px 10px",
            borderRadius: 4,
            border: "1px solid var(--accent)",
            background: "var(--accent)",
            color: "#ffffff",
            fontWeight: 600,
            cursor: rendering ? "default" : "pointer",
            fontSize: 11.5,
          }}
        >
          {rendering ? t("renderPanel.render.busy") : t("renderPanel.render.now")}
        </button>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6 }}>
          <button type="button" disabled={rendering || !drawing} style={smallBtn} onClick={handleBatchViews}>
            {t("renderPanel.render.batch")}
          </button>
          <button type="button" disabled={rendering} style={smallBtn} onClick={handleTurntable}>
            {t("renderPanel.render.turntable")}
          </button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 86px", gap: 6, alignItems: "center" }}>
          <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("renderPanel.turntable.frames")}</span>
          <Select
            ariaLabel={t("renderPanel.turntable.frames")}
            value={String(turntableFrames)}
            options={TURNTABLE_FRAME_OPTIONS.map((n) => ({ value: String(n), label: String(n) }))}
            onChange={(v) => setTurntableFrames(Number(v) as TurntableFrameCount)}
          />
        </div>
        {notice && (
          <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>{notice}</div>
        )}
      </div>

      {/* Placeable Interior Scene Lights */}
      <div data-testid="render-scene-lights" style={cardStyle}>
        <div style={headingStyle}>{t("renderPanel.section.sceneLights")}</div>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 10.5, color: "var(--text-dim)" }}>
          <input
            type="checkbox"
            data-testid="render-toggle-gizmos"
            checked={rig.showGizmos}
            onChange={(e) => updateLightingState({ showGizmos: e.target.checked })}
          />
          <span>{t("renderPanel.light.showGizmos")}</span>
        </label>
        {rig.showGizmos && (
          <div style={{ fontSize: 10, color: "var(--text-dim)" }}>{t("renderPanel.light.gizmoHint")}</div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 4 }}>
          <button
            type="button"
            data-testid="render-add-point"
            style={smallBtn}
            onClick={() => addSceneLight("point")}
          >
            + {t("renderPanel.light.point")}
          </button>
          <button
            type="button"
            data-testid="render-add-spot"
            style={smallBtn}
            onClick={() => addSceneLight("spot")}
          >
            + {t("renderPanel.light.spot")}
          </button>
          <button
            type="button"
            data-testid="render-add-area"
            style={smallBtn}
            onClick={() => addSceneLight("area")}
          >
            + {t("renderPanel.light.area")}
          </button>
        </div>
        {rig.sceneLights.map((light) => (
          <div
            key={light.id}
            style={{
              display: "grid",
              gridTemplateColumns: "auto 1fr 50px 54px auto",
              alignItems: "center",
              gap: 4,
              fontSize: 10.5,
            }}
          >
            <input
              type="checkbox"
              checked={light.enabled}
              aria-label={light.name}
              onChange={(e) => updateSceneLight(light.id, { enabled: e.target.checked })}
            />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {light.name}
            </span>
            <input
              type="text"
              inputMode="decimal"
              title={t("renderPanel.light.intensity")}
              placeholder="I"
              aria-label={`${light.name} ${t("renderPanel.light.intensity")}`}
              value={String(light.intensity)}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 0) updateSceneLight(light.id, { intensity: v });
              }}
              style={{ width: "100%", padding: "2px 4px", fontSize: 10.5, background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 3 }}
            />
            <input
              type="text"
              inputMode="decimal"
              title="Z"
              placeholder="Z"
              aria-label={`${light.name} Z`}
              value={String(light.z)}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) updateSceneLight(light.id, { z: v });
              }}
              style={{ width: "100%", padding: "2px 4px", fontSize: 10.5, background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 3 }}
            />
            <button
              type="button"
              aria-label={t("renderPanel.light.remove")}
              onClick={() => removeSceneLight(light.id)}
              style={{ padding: "1px 5px", fontSize: 11, borderRadius: 3, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", cursor: "pointer" }}
            >
              ×
            </button>
          </div>
        ))}
      </div>

      {/* Saved Look Presets (.amren) */}
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <div style={headingStyle}>{t("renderPanel.section.amren")}</div>
        <Select
          ariaLabel={t("renderPanel.section.amren")}
          value={selectedAmren}
          options={[
            { value: "", label: t("renderPanel.amren.none") },
            ...savedPresets.map((p) => ({ value: p.id, label: p.name })),
          ]}
          onChange={(id) => {
            setSelectedAmren(id);
            const found = savedPresets.find((p) => p.id === id);
            if (!found) return;
            applyRenderPreset(found);
            useSettingsStore.getState().setDrafting({ lightingPreset: found.preset });
          }}
        />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          <button type="button" style={smallBtn} onClick={handleSaveAmren}>
            {t("renderPanel.amren.save")}
          </button>
          <button type="button" style={smallBtn} onClick={() => amrenInputRef.current?.click()}>
            {t("renderPanel.amren.import")}
          </button>
          <input
            ref={amrenInputRef}
            type="file"
            accept=".amren,.json"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              void file
                .text()
                .then((raw) => {
                  const res = parseRenderPreset(raw);
                  if (!res.ok) {
                    setNotice(t("renderPanel.amren.importError"));
                    return;
                  }
                  const next = [...savedPresets.filter((p) => p.id !== res.preset.id), res.preset];
                  useSettingsStore.getState().setDrafting({ renderPresets: next });
                  setSelectedAmren(res.preset.id);
                  applyRenderPreset(res.preset);
                  setNotice(t("renderPanel.amren.imported"));
                })
                .catch(() => setNotice(t("renderPanel.amren.importError")));
              e.target.value = "";
            }}
          />
        </div>
      </div>

      <div>
        <div style={headingStyle}>{t("renderPanel.section.visualStyle")}</div>
        <Select
          ariaLabel={t("renderPanel.section.visualStyle")}
          value={visualStyle}
          options={VISUAL_STYLES.map((vs) => ({ value: vs, label: visualStyleLabel(vs) }))}
          onChange={(v) =>
            useSettingsStore.getState().setDrafting({ visualStyle: v as VisualStyle })
          }
        />
      </div>

      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginBottom: 6 }}>
          <div style={{ ...headingStyle, marginBottom: 0 }}>{t("renderPanel.section.lighting")}</div>
          <button
            type="button"
            data-testid="render-open-sun-dialog"
            style={smallBtn}
            onClick={() => bus.emit("dialog:sunVisual", undefined)}
          >
            {t("sunDialog.openButton")}
          </button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          {PRESETS.map((p) => {
            const active = lightingPreset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  useSettingsStore.getState().setDrafting({ lightingPreset: p.id });
                  applyLightingPreset(p.id);
                }}
                style={{
                  padding: "4px 8px",
                  borderRadius: 4,
                  border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
                  background: active ? "var(--bg-elev)" : "var(--bg)",
                  color: "var(--text)",
                  cursor: "pointer",
                  fontSize: 11,
                  textAlign: "left",
                }}
              >
                {t(p.key)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Physical Sky, Tone Mapping & Solar Study */}
      <div style={cardStyle}>
        <div style={headingStyle}>{t("renderPanel.section.skyTone")}</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          <Select
            ariaLabel={t("renderPanel.sky.label")}
            value={rig.skyMode}
            options={SKY_MODES.map((m) => ({
              value: m,
              label: t(
                m === "solid"
                  ? "renderPanel.sky.solid"
                  : m === "studioIbl"
                    ? "renderPanel.sky.studioIbl"
                    : "renderPanel.sky.physicalSky",
              ),
            }))}
            onChange={(val) => updateLightingState({ skyMode: val as SkyMode })}
          />
          <Select
            ariaLabel={t("renderPanel.tone.label")}
            value={rig.toneMapping}
            options={TONE_MAPPING_MODES.map((m) => ({
              value: m,
              label: t(
                m === "aces"
                  ? "renderPanel.tone.aces"
                  : m === "neutral"
                    ? "renderPanel.tone.neutral"
                    : m === "reinhard"
                      ? "renderPanel.tone.reinhard"
                      : "renderPanel.tone.none",
              ),
            }))}
            onChange={(val) => updateLightingState({ toneMapping: val as ToneMappingMode })}
          />
        </div>

        <label style={checkStyle}>
          <input
            type="checkbox"
            aria-label={t("renderPanel.solar.enable")}
            checked={rig.solar.enabled}
            onChange={(e) => updateLightingState({ solar: { enabled: e.target.checked } })}
          />
          {t("renderPanel.solar.enable")}
        </label>
        {rig.solar.enabled && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
              <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("renderPanel.solar.latitude")}</span>
              <input
                type="number"
                aria-label={t("renderPanel.solar.latitude")}
                min={-89}
                max={89}
                step={1}
                value={rig.solar.latitudeDeg}
                onChange={(e) => updateLightingState({ solar: { latitudeDeg: Number(e.target.value) } })}
                style={{
                  width: 64,
                  padding: "2px 4px",
                  borderRadius: 3,
                  border: "1px solid var(--border)",
                  background: "var(--bg)",
                  color: "var(--text)",
                  fontSize: 11,
                }}
              />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 4 }}>
              {SOLAR_DATE_PRESETS.map((dp) => {
                const active = rig.solar.month === dp.month && rig.solar.day === dp.day;
                return (
                  <button
                    key={dp.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateLightingState({ solar: { month: dp.month, day: dp.day } })}
                    style={{
                      ...smallBtn,
                      borderColor: active ? "var(--accent)" : "var(--border)",
                    }}
                  >
                    {t(
                      dp.id === "summer"
                        ? "renderPanel.solar.summer"
                        : dp.id === "equinox"
                          ? "renderPanel.solar.equinox"
                          : "renderPanel.solar.winter",
                    )}
                  </button>
                );
              })}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <div style={{ flex: 1 }}>
                <SliderRow
                  label={t("renderPanel.solar.time")}
                  value={rig.solar.hour}
                  valueLabel={formatSolarTime(rig.solar.hour) + " (" + Math.round(rig.sunElevation) + "° / " + Math.round(rig.sunAzimuth) + "°)"}
                  min={5}
                  max={20}
                  step={0.25}
                  onChange={(hour) => updateLightingState({ solar: { hour } })}
                />
              </div>
              <button
                type="button"
                data-testid="render-solar-play"
                onClick={() => setSolarPlaying((p) => !p)}
                style={{
                  padding: "3px 8px",
                  borderRadius: 4,
                  border: "1px solid var(--border)",
                  background: solarPlaying ? "var(--accent)" : "var(--bg)",
                  color: solarPlaying ? "var(--accent-fg)" : "var(--text)",
                  fontSize: 10.5,
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                {solarPlaying ? t("renderPanel.solar.pause") : t("renderPanel.solar.play")}
              </button>
              <button
                type="button"
                data-testid="render-solar-export"
                disabled={rendering}
                onClick={handleExportSolarStudy}
                style={{
                  padding: "3px 8px",
                  borderRadius: 4,
                  border: "1px solid var(--border)",
                  background: "var(--bg)",
                  color: "var(--text)",
                  fontSize: 10.5,
                  cursor: rendering ? "default" : "pointer",
                  flexShrink: 0,
                }}
              >
                {t("renderPanel.solar.export")}
              </button>
            </div>
          </div>
        )}

        <label style={checkStyle}>
          <input
            type="checkbox"
            aria-label={t("renderPanel.fog.enable")}
            checked={rig.fogEnabled}
            onChange={(e) => updateLightingState({ fogEnabled: e.target.checked })}
          />
          {t("renderPanel.fog.enable")}
        </label>
        {rig.fogEnabled && (
          <SliderRow
            label={t("renderPanel.fog.density")}
            value={rig.fogDensity}
            valueLabel={(rig.fogDensity * 1000).toFixed(3)}
            min={0.000005}
            max={0.0005}
            step={0.000005}
            onChange={(fogDensity) => updateLightingState({ fogDensity })}
          />
        )}
      </div>

      {/* Sun, Shadows & IBL Studio Controls */}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={headingStyle}>{t("renderPanel.section.sunShadows")}</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11 }}>
          <label style={checkStyle}>
            <input
              type="checkbox"
              aria-label={t("renderPanel.toggle.shadows")}
              checked={rig.shadowsEnabled}
              onChange={(e) => updateLightingState({ shadowsEnabled: e.target.checked })}
            />
            {t("renderPanel.toggle.shadows")}
          </label>
          <label style={checkStyle}>
            <input
              type="checkbox"
              aria-label={t("renderPanel.toggle.groundPlane")}
              checked={rig.groundPlane}
              onChange={(e) => updateLightingState({ groundPlane: e.target.checked })}
            />
            {t("renderPanel.toggle.groundPlane")}
          </label>
          <label style={checkStyle}>
            <input
              type="checkbox"
              aria-label={t("renderPanel.toggle.envBg")}
              checked={rig.environmentBackground}
              onChange={(e) => updateLightingState({ environmentBackground: e.target.checked })}
            />
            {t("renderPanel.toggle.envBg")}
          </label>
        </div>
        <SliderRow
          label={t("renderPanel.slider.azimuth")}
          value={rig.sunAzimuth}
          valueLabel={`${Math.round(rig.sunAzimuth)}°`}
          min={0}
          max={359}
          step={1}
          onChange={(v) => updateLightingState({ sunAzimuth: v })}
        />
        <SliderRow
          label={t("renderPanel.slider.elevation")}
          value={rig.sunElevation}
          valueLabel={`${Math.round(rig.sunElevation)}°`}
          min={5}
          max={90}
          step={1}
          onChange={(v) => updateLightingState({ sunElevation: v })}
        />
        <SliderRow
          label={t("renderPanel.slider.exposure")}
          value={rig.exposure}
          valueLabel={rig.exposure.toFixed(2)}
          min={0.2}
          max={3.0}
          step={0.05}
          onChange={(v) => updateLightingState({ exposure: v })}
        />
        <SliderRow
          label={t("renderPanel.slider.shadowSoftness")}
          value={rig.shadowRadius}
          valueLabel={rig.shadowRadius.toFixed(1)}
          min={1}
          max={8}
          step={0.5}
          onChange={(v) => updateLightingState({ shadowRadius: v })}
        />
        <SliderRow
          label={t("renderPanel.slider.iblIntensity")}
          value={rig.iblIntensity}
          valueLabel={rig.iblIntensity.toFixed(2)}
          min={0}
          max={2}
          step={0.05}
          onChange={(v) => updateLightingState({ iblIntensity: v })}
        />
      </div>

      {/* Camera, Lens, Guides & Section Clip */}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={headingStyle}>{t("renderPanel.section.cameraClip")}</div>
        <Select
          ariaLabel={t("renderPanel.camera.projection")}
          value={rig.projection}
          options={[
            { value: "orthographic", label: t("renderPanel.camera.ortho") },
            { value: "perspective", label: t("renderPanel.camera.persp") },
          ]}
          onChange={(val) => updateLightingState({ projection: val as ProjectionMode })}
        />
        {rig.projection === "perspective" && (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 4 }}>
              {LENS_PRESETS_MM.map((mm) => (
                <button
                  key={mm}
                  type="button"
                  style={smallBtn}
                  onClick={() => updateLightingState({ fov: fovFromFocalLengthMm(mm) })}
                >
                  {mm}mm
                </button>
              ))}
            </div>
            <label style={checkStyle}>
              <input
                type="checkbox"
                aria-label={t("renderPanel.camera.twoPoint")}
                checked={rig.twoPointPerspective}
                onChange={(e) => updateLightingState({ twoPointPerspective: e.target.checked })}
              />
              {t("renderPanel.camera.twoPoint")}
            </label>
            <SliderRow
              label={t("renderPanel.camera.fov")}
              value={rig.fov}
              valueLabel={`${Math.round(rig.fov)}°`}
              min={15}
              max={90}
              step={1}
              onChange={(v) => updateLightingState({ fov: v })}
            />
          </>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          <Select
            ariaLabel={t("renderPanel.camera.aspect")}
            value={rig.aspectFrame}
            options={ASPECT_FRAMES.map((af) => ({
              value: af,
              label: af === "viewport" ? t("renderPanel.aspect.viewport") : af,
            }))}
            onChange={(val) => updateLightingState({ aspectFrame: val as AspectFrame })}
          />
          <Select
            ariaLabel={t("renderPanel.camera.guide")}
            value={rig.compositionGuide}
            options={COMPOSITION_GUIDES.map((cg) => ({
              value: cg,
              label: t(
                cg === "none"
                  ? "renderPanel.guide.none"
                  : cg === "thirds"
                    ? "renderPanel.guide.thirds"
                    : "renderPanel.guide.golden",
              ),
            }))}
            onChange={(val) => updateLightingState({ compositionGuide: val as CompositionGuide })}
          />
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Select
              ariaLabel={t("renderPanel.clip.axis")}
              value={clipValue}
              options={[
                { value: "off", label: t("renderPanel.clip.off") },
                { value: "x", label: "X" },
                { value: "y", label: "Y" },
                { value: "z", label: "Z" },
              ]}
              onChange={(val) => {
                if (val === "off") updateLightingState({ clipPlane: { enabled: false } });
                else updateLightingState({ clipPlane: { enabled: true, axis: val as ClipAxis } });
              }}
            />
          </div>
          {rig.clipPlane.enabled && (
            <label style={checkStyle}>
              <input
                type="checkbox"
                checked={rig.clipPlane.flipped}
                onChange={(e) => updateLightingState({ clipPlane: { flipped: e.target.checked } })}
              />
              {t("renderPanel.clip.flip")}
            </label>
          )}
        </div>

        {/* 6-Face Interactive Section Box with Cut Caps */}
        <div
          data-testid="render-section-box"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 5,
            padding: 8,
            borderRadius: 4,
            border: "1px solid var(--border)",
            background: "var(--bg)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <label style={checkStyle}>
              <input
                type="checkbox"
                aria-label={t("renderPanel.sectionBox.enable")}
                checked={rig.sectionBox.enabled}
                onChange={(e) => updateLightingState({ sectionBox: { enabled: e.target.checked } })}
              />
              {t("renderPanel.sectionBox.enable")}
            </label>
            {rig.sectionBox.enabled && (
              <button
                type="button"
                style={smallBtn}
                onClick={() => updateLightingState({ sectionBox: { ...DEFAULT_SECTION_BOX, enabled: true } })}
              >
                {t("renderPanel.sectionBox.reset")}
              </button>
            )}
          </div>
          {rig.sectionBox.enabled && (
            <>
              <div
                data-testid="render-sectionbox-presets"
                style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4 }}
              >
                <button
                  type="button"
                  data-testid="render-sbox-top"
                  style={smallBtn}
                  onClick={() => updateLightingState({ sectionBox: { ...sectionBoxForPreset("topHalf"), enabled: true } })}
                >
                  {t("renderPanel.sectionBox.presetTop")}
                </button>
                <button
                  type="button"
                  data-testid="render-sbox-front"
                  style={smallBtn}
                  onClick={() => updateLightingState({ sectionBox: { ...sectionBoxForPreset("frontCut"), enabled: true } })}
                >
                  {t("renderPanel.sectionBox.presetFront")}
                </button>
                <button
                  type="button"
                  data-testid="render-sbox-plan"
                  style={smallBtn}
                  onClick={() => updateLightingState({ sectionBox: { ...sectionBoxForPreset("planSlice"), enabled: true } })}
                >
                  {t("renderPanel.sectionBox.presetPlan")}
                </button>
                <button
                  type="button"
                  data-testid="render-sbox-right"
                  style={smallBtn}
                  onClick={() => updateLightingState({ sectionBox: { ...sectionBoxForPreset("rightCut"), enabled: true } })}
                >
                  {t("renderPanel.sectionBox.presetRight")}
                </button>
                <button
                  type="button"
                  data-testid="render-sbox-iso"
                  style={smallBtn}
                  onClick={() =>
                    updateLightingState({
                      sectionBox: { ...sectionBoxForPreset("isoCutaway"), enabled: true, showCaps: true },
                    })
                  }
                >
                  {t("renderPanel.sectionBox.presetIsoCutaway")}
                </button>
                <button
                  type="button"
                  data-testid="render-sbox-dollhouse"
                  aria-pressed={Boolean(rig.sectionBox.dollhouse)}
                  style={smallBtn}
                  onClick={() =>
                    updateLightingState({
                      sectionBox: { enabled: true, dollhouse: !rig.sectionBox.dollhouse },
                    })
                  }
                >
                  {t("renderPanel.sectionBox.dollhouse")}
                </button>
              </div>
              <label style={checkStyle}>
                <input
                  type="checkbox"
                  checked={rig.sectionBox.showCaps}
                  onChange={(e) => updateLightingState({ sectionBox: { showCaps: e.target.checked } })}
                />
                {t("renderPanel.sectionBox.caps")}
              </label>
              <SliderRow
                label={t("renderPanel.sectionBox.minX")}
                value={rig.sectionBox.minX}
                valueLabel={String(Math.round(rig.sectionBox.minX * 100)) + "%"}
                min={0}
                max={0.95}
                step={0.01}
                onChange={(v) => updateLightingState({ sectionBox: { minX: v } })}
              />
              <SliderRow
                label={t("renderPanel.sectionBox.maxX")}
                value={rig.sectionBox.maxX}
                valueLabel={String(Math.round(rig.sectionBox.maxX * 100)) + "%"}
                min={0.05}
                max={1}
                step={0.01}
                onChange={(v) => updateLightingState({ sectionBox: { maxX: v } })}
              />
              <SliderRow
                label={t("renderPanel.sectionBox.minY")}
                value={rig.sectionBox.minY}
                valueLabel={String(Math.round(rig.sectionBox.minY * 100)) + "%"}
                min={0}
                max={0.95}
                step={0.01}
                onChange={(v) => updateLightingState({ sectionBox: { minY: v } })}
              />
              <SliderRow
                label={t("renderPanel.sectionBox.maxY")}
                value={rig.sectionBox.maxY}
                valueLabel={String(Math.round(rig.sectionBox.maxY * 100)) + "%"}
                min={0.05}
                max={1}
                step={0.01}
                onChange={(v) => updateLightingState({ sectionBox: { maxY: v } })}
              />
              <SliderRow
                label={t("renderPanel.sectionBox.minZ")}
                value={rig.sectionBox.minZ}
                valueLabel={String(Math.round(rig.sectionBox.minZ * 100)) + "%"}
                min={0}
                max={0.95}
                step={0.01}
                onChange={(v) => updateLightingState({ sectionBox: { minZ: v } })}
              />
              <SliderRow
                label={t("renderPanel.sectionBox.maxZ")}
                value={rig.sectionBox.maxZ}
                valueLabel={String(Math.round(rig.sectionBox.maxZ * 100)) + "%"}
                min={0.05}
                max={1}
                step={0.01}
                onChange={(v) => updateLightingState({ sectionBox: { maxZ: v } })}
              />
            </>
          )}
        </div>

        {/* Custom HDRI / Environment Rotation / Backdrop Override / Contact AO */}
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
          <div style={headingStyle}>{t("renderPanel.env.section")}</div>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
            <button type="button" style={smallBtn} onClick={() => hdriInputRef.current?.click()}>
              {t("renderPanel.env.importHdri")}
            </button>
            <input
              ref={hdriInputRef}
              type="file"
              accept=".hdr,.jpg,.jpeg,.png,.webp"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  if (rig.customEnvUrl?.startsWith("blob:")) URL.revokeObjectURL(rig.customEnvUrl);
                  const url = URL.createObjectURL(file);
                  updateLightingState({ customEnvUrl: url, customEnvName: file.name, iblEnabled: true });
                } catch {
                  // Ignore environments lacking createObjectURL
                }
                e.target.value = "";
              }}
            />
            {rig.customEnvUrl && (
              <button
                type="button"
                style={smallBtn}
                onClick={() => {
                  try {
                    if (rig.customEnvUrl?.startsWith("blob:")) URL.revokeObjectURL(rig.customEnvUrl);
                  } catch {
                    // noop
                  }
                  updateLightingState({ customEnvUrl: null, customEnvName: null });
                }}
              >
                {t("renderPanel.env.clearHdri")}
              </button>
            )}
          </div>
          {rig.customEnvName && (
            <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>{rig.customEnvName}</div>
          )}
          <SliderRow
            label={t("renderPanel.env.rotation")}
            value={rig.envRotationDeg}
            valueLabel={`${Math.round(rig.envRotationDeg)}°`}
            min={0}
            max={359}
            step={1}
            onChange={(envRotationDeg) => updateLightingState({ envRotationDeg })}
          />
          <div data-testid="render-uv-scale">
            <SliderRow
              label={t("renderPanel.uv.scale")}
              value={rig.uvScale}
              valueLabel={`${rig.uvScale.toFixed(1)}×`}
              min={0.1}
              max={10}
              step={0.1}
              onChange={(uvScale) => updateLightingState({ uvScale })}
            />
          </div>
          <div data-testid="render-uv-rotation">
            <SliderRow
              label={t("renderPanel.uv.rotation")}
              value={rig.uvRotationDeg}
              valueLabel={`${Math.round(rig.uvRotationDeg)}°`}
              min={-180}
              max={180}
              step={1}
              onChange={(uvRotationDeg) => updateLightingState({ uvRotationDeg })}
            />
          </div>
          <div style={{ display: "flex", gap: 4, alignItems: "center", marginTop: 2 }}>
            <input
              type="text"
              data-testid="render-uv-mat-key"
              value={uvMatKey}
              placeholder={t("renderPanel.uv.materialKey")}
              onChange={(e) => setUvMatKey(e.target.value)}
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: 10.5,
                padding: "3px 6px",
                borderRadius: 3,
                border: "1px solid var(--border)",
                background: "var(--bg)",
                color: "var(--text)",
              }}
            />
            <button
              type="button"
              data-testid="render-uv-mat-apply"
              disabled={!uvMatKey.trim()}
              onClick={() => setMaterialUvOverride(uvMatKey, rig.uvScale, rig.uvRotationDeg)}
              style={{ fontSize: 10, padding: "3px 6px", cursor: "pointer" }}
            >
              {t("renderPanel.uv.applyOverride")}
            </button>
            <button
              type="button"
              data-testid="render-uv-mat-clear"
              disabled={!uvMatKey.trim()}
              onClick={() => clearMaterialUvOverride(uvMatKey)}
              style={{ fontSize: 10, padding: "3px 6px", cursor: "pointer" }}
            >
              {t("renderPanel.uv.clearOverride")}
            </button>
          </div>
          {Object.keys(rig.uvOverrides).length > 0 && (
            <div style={{ fontSize: 10, color: "var(--text-dim)" }}>
              {Object.entries(rig.uvOverrides)
                .map(([k, v]) => [k, `${v.uvScale.toFixed(1)}x`, `${Math.round(v.uvRotationDeg)}deg`].join(":"))
                .join(", ")}
            </div>
          )}
          <Select
            ariaLabel={t("renderPanel.env.backdrop")}
            value={rig.backdropMode}
            options={BACKDROP_MODES.map((m) => ({
              value: m,
              label: t(
                m === "theme"
                  ? "renderPanel.env.backdropTheme"
                  : m === "sky"
                    ? "renderPanel.env.backdropSky"
                    : m === "solid"
                      ? "renderPanel.env.backdropSolid"
                      : "renderPanel.env.backdropGradient",
              ),
            }))}
            onChange={(val) => updateLightingState({ backdropMode: val as BackdropMode })}
          />
          {(rig.backdropMode === "solid" || rig.backdropMode === "gradient") && (
            <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 11 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <span>{t("renderPanel.env.colorBottom")}</span>
                <input
                  type="color"
                  value={`#${(rig.backdropColor & 0xffffff).toString(16).padStart(6, "0")}`}
                  onChange={(e) =>
                    updateLightingState({ backdropColor: parseInt(e.target.value.slice(1), 16) || 0x1e2430 })
                  }
                />
              </label>
              {rig.backdropMode === "gradient" && (
                <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <span>{t("renderPanel.env.colorTop")}</span>
                  <input
                    type="color"
                    value={`#${(rig.backdropTopColor & 0xffffff).toString(16).padStart(6, "0")}`}
                    onChange={(e) =>
                      updateLightingState({ backdropTopColor: parseInt(e.target.value.slice(1), 16) || 0x0f172a })
                    }
                  />
                </label>
              )}
            </div>
          )}
          <label style={checkStyle}>
            <input
              type="checkbox"
              aria-label={t("renderPanel.ao.enable")}
              checked={rig.aoEnabled}
              onChange={(e) => updateLightingState({ aoEnabled: e.target.checked })}
            />
            {t("renderPanel.ao.enable")}
          </label>
          {rig.aoEnabled && (
            <SliderRow
              label={t("renderPanel.ao.intensity")}
              value={rig.aoIntensity}
              valueLabel={rig.aoIntensity.toFixed(2)}
              min={0.2}
              max={2.0}
              step={0.05}
              onChange={(aoIntensity) => updateLightingState({ aoIntensity })}
            />
          )}
        </div>
      </div>

      {/* Camera Bookmarks */}
      {drawing && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={headingStyle}>{t("renderPanel.section.bookmarks")}</div>
          <div className="collab-field-row">
            <input
              type="text"
              className="collab-input"
              value={bookmarkName}
              aria-label={t("renderPanel.bookmark.placeholder")}
              placeholder={t("renderPanel.bookmark.placeholder")}
              onChange={(e) => setBookmarkName(e.target.value)}
            />
            <button
              type="button"
              className="collab-btn"
              onClick={() => {
                const cam = currentCamera(drawing.id);
                const name = bookmarkName.trim() || t("renderPanel.bookmark.defaultName");
                const base = {
                  name,
                  orbit: {
                    azimuth: cam.azimuth,
                    elevation: cam.elevation,
                    roll: cam.roll ?? 0,
                    halfHeight: cam.halfHeight,
                    target: { ...cam.target },
                  },
                  projection: rig.projection,
                  fov: rig.fov,
                  lightingPreset: rig.preset,
                  twoPointPerspective: rig.twoPointPerspective,
                  skyMode: rig.skyMode,
                };
                saveCameraBookmark(drawing.id, base);
                setBookmarkName("");
                if (hasActiveRender3DCapture()) {
                  void captureActive3DRender(160, 90)
                    .then((bytes) => {
                      if (!bytes || !bytes.byteLength) return;
                      let bin = "";
                      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
                      const dataUrl = "data:image/png;base64," + btoa(bin);
                      saveCameraBookmark(drawing.id, { ...base, thumbnailDataUrl: dataUrl });
                    })
                    .catch(() => {});
                }
              }}
            >
              {t("renderPanel.bookmark.save")}
            </button>
          </div>
          {bookmarks.map((bm) => (
            <div
              key={bm.name}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                padding: "3px 6px",
                borderRadius: 4,
                border: "1px solid var(--border)",
                background: "var(--bg)",
                fontSize: 11,
              }}
            >
              {bm.thumbnailDataUrl && (
                <img
                  src={bm.thumbnailDataUrl}
                  alt={bm.name}
                  style={{ width: 36, height: 22, objectFit: "cover", borderRadius: 2, flexShrink: 0 }}
                />
              )}
              <button
                type="button"
                onClick={() => {
                  if (bm.lightingPreset) {
                    applyLightingPreset(bm.lightingPreset);
                    useSettingsStore.getState().setDrafting({ lightingPreset: bm.lightingPreset });
                  }
                  updateLightingState({
                    projection: bm.projection,
                    fov: bm.fov,
                    ...(bm.twoPointPerspective !== undefined ? { twoPointPerspective: bm.twoPointPerspective } : {}),
                    ...(bm.skyMode !== undefined ? { skyMode: bm.skyMode } : {}),
                  });
                  bus.emit("view:restore", {
                    name: bm.name,
                    azimuth: bm.orbit.azimuth,
                    elevation: bm.orbit.elevation,
                    roll: bm.orbit.roll,
                    halfHeight: bm.orbit.halfHeight,
                    target: { ...bm.orbit.target },
                    visualStyle: "shaded",
                    ucs: drawing.ucs.current,
                    space: drawing.activeSpace,
                  });
                }}
                style={{
                  flex: 1,
                  textAlign: "left",
                  background: "transparent",
                  border: "none",
                  color: "var(--text)",
                  cursor: "pointer",
                  font: "inherit",
                  padding: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {bm.name}
              </button>
              <button
                type="button"
                aria-label={t("renderPanel.bookmark.delete")}
                onClick={() => removeCameraBookmark(drawing.id, bm.name)}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "var(--text-dim)",
                  cursor: "pointer",
                  padding: "0 4px",
                  fontSize: 12,
                }}
              >
                ×
              </button>
            </div>
          ))}
          {bookmarks.length >= 2 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 4, paddingTop: 6, borderTop: "1px solid var(--border)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <button
                  type="button"
                  data-testid="render-walkthrough-play"
                  onClick={() => {
                    if (!walkPlaying && walkProgress >= 1) setWalkProgress(0);
                    setWalkPlaying((p) => !p);
                  }}
                  style={{
                    padding: "3px 8px",
                    borderRadius: 4,
                    border: "1px solid var(--border)",
                    background: walkPlaying ? "var(--accent)" : "var(--bg)",
                    color: walkPlaying ? "var(--accent-fg)" : "var(--text)",
                    fontSize: 10.5,
                    cursor: "pointer",
                  }}
                >
                  {walkPlaying ? t("renderPanel.walkthrough.stop") : t("renderPanel.walkthrough.play")}
                </button>
                <button
                  type="button"
                  data-testid="render-walkthrough-export"
                  disabled={rendering}
                  onClick={handleExportWalkthrough}
                  style={{
                    padding: "3px 8px",
                    borderRadius: 4,
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    color: "var(--text)",
                    fontSize: 10.5,
                    cursor: rendering ? "default" : "pointer",
                  }}
                >
                  {t("renderPanel.walkthrough.export")}
                </button>
                <div style={{ display: "flex", gap: 3, marginLeft: "auto" }}>
                  {[4, 8, 12].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setWalkDurationSec(sec)}
                      style={{
                        padding: "2px 6px",
                        borderRadius: 3,
                        border: "1px solid var(--border)",
                        background: walkDurationSec === sec ? "var(--accent)" : "var(--bg)",
                        color: walkDurationSec === sec ? "var(--accent-fg)" : "var(--text-dim)",
                        fontSize: 10,
                        cursor: "pointer",
                      }}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="range"
                aria-label={t("renderPanel.walkthrough.play")}
                min={0}
                max={1}
                step={0.01}
                value={walkProgress}
                onChange={(e) => {
                  const p = Number(e.target.value);
                  setWalkPlaying(false);
                  setWalkProgress(p);
                  emitWalkFrame(p);
                }}
              />
            </div>
          )}
        </div>
      )}

      {drawing && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={headingStyle}>{t("renderPanel.materials.heading")}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4 }}>
            {MATERIAL_PRESET_NAMES.map((presetName) => (
              <button
                key={presetName}
                type="button"
                data-material-swatch={presetName}
                onClick={() => applyPresetSwatch(presetName)}
                style={{
                  padding: "4px 6px",
                  borderRadius: 4,
                  border: "1px solid var(--border)",
                  background: "var(--bg)",
                  color: "var(--text)",
                  fontSize: 10.5,
                  cursor: "pointer",
                  textAlign: "left",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {presetName}
              </button>
            ))}
          </div>
          {matNotice && (
            <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>{matNotice}</div>
          )}
        </div>
      )}

      <div>
        <div style={headingStyle}>{t("renderPanel.section.actions")}</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {RENDER_ACTIONS.map((a) => (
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
              {t(a.key)}
            </button>
          ))}
        </div>
      </div>
      </>
      )}

      <RenderPreviewModal
        open={previewOpen}
        frames={previewFrames}
        onClose={() => setPreviewOpen(false)}
      />
    </div>
  );
}

const headingStyle: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  color: "var(--text-dim)",
  marginBottom: 4,
};

const cardStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 6,
  padding: 6,
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
};

const smallBtn: React.CSSProperties = {
  padding: "3px 6px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 11,
};

const checkStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  fontSize: 11,
};
