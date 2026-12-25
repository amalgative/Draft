/**
 * Dedicated full-canvas **Render Studio** viewport (Track 2C).
 *
 * Replaces the default 2D drawing canvas when the user switches to the `Render`
 * workspace mode (`pane:mode: "render"`). Hosts the live `<View3D />` PBR canvas
 * flanked by collapsible **Camera Bookmarks / Sun & Environment** and **Materials**
 * rails, with top-bar Lighting Look pills, Visual Style, Resolution, and PNG capture.
 */

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import type { Entity } from "../../engine/scene/entity";
import { historyFor } from "../../engine/commands/historyFor";
import { AddMaterialCommand } from "../../engine/commands/materialCommands";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import {
  applyLightingPreset,
  BACKDROP_MODES,
  getLightingState,
  SKY_MODES,
  subscribeLightingState,
  updateLightingState,
  type BackdropMode,
  type LightingPresetId,
  type LightingRigState,
  type SkyMode,
} from "../../engine/render3d/lightingRig";
import { VISUAL_STYLES, visualStyleLabel, type VisualStyle } from "../../engine/render3d/visualStyle";
import { applyVisualStyle } from "../../commands/view/visualStyleCommands";
import {
  listCameraBookmarks,
  onCameraBookmarksChange,
  removeCameraBookmark,
  saveCameraBookmark,
} from "../../engine/render3d/cameraBookmarks";
import { currentCamera } from "../../engine/render3d/currentView";
import { captureActive3DRender } from "../../engine/render3d/renderCapture";
import {
  makePresetMaterial,
  MATERIAL_PRESET_NAMES,
  type MaterialPresetName,
} from "../../engine/render3d/pbrMaterials";
import { SOLAR_DATE_PRESETS } from "../../engine/render3d/solarCalc";
import { bus } from "../../ipc/bus";
import { exportBaseName, setDocumentMode } from "../../state/documents";
import { getBimState } from "../../bim/state/bimDocumentStore";
import {
  getRenderStudioState,
  subscribeWorkspaceStudios,
  updateRenderStudioState,
} from "../../state/workspaceStudiosStore";
import { Select } from "../common/Select";

const View3D = lazy(() => import("../View3D").then((m) => ({ default: m.View3D })));

const SOLAR_DATE_KEY: Record<"summer" | "equinox" | "winter", StringKey> = {
  summer: "renderPanel.solar.summer",
  equinox: "renderPanel.solar.equinox",
  winter: "renderPanel.solar.winter",
};

const LOOK_PRESETS: readonly { readonly id: LightingPresetId; readonly key: StringKey }[] = [
  { id: "studio", key: "renderPanel.preset.studio" },
  { id: "daylight", key: "renderPanel.preset.daylight" },
  { id: "warm", key: "renderPanel.preset.warm" },
  { id: "night", key: "renderPanel.preset.night" },
  { id: "overcast", key: "renderPanel.preset.overcast" },
  { id: "showroom", key: "renderPanel.preset.showroom" },
];

const RESOLUTIONS = [
  { id: "hd", label: "HD (1280×720)", w: 1280, h: 720 },
  { id: "fhd", label: "FullHD (1920×1080)", w: 1920, h: 1080 },
  { id: "qhd", label: "QHD (2560×1440)", w: 2560, h: 1440 },
  { id: "4k", label: "4K (3840×2160)", w: 3840, h: 2160 },
] as const;

function captureViewportThumb(container: HTMLElement | null): string | null {
  if (!container) return null;
  try {
    const canvas = container.querySelector("canvas");
    if (!canvas || typeof canvas.toDataURL !== "function") return null;
    return canvas.toDataURL("image/jpeg", 0.65);
  } catch {
    return null;
  }
}

export function RenderWorkspaceViewport({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const [, bump] = useState(0);
  const [rig, setRig] = useState<LightingRigState>(() => {
    const saved = getRenderStudioState(drawing).lighting;
    return saved ?? getLightingState();
  });
  const [presetMat, setPresetMat] = useState<MaterialPresetName>(MATERIAL_PRESET_NAMES[0]!);
  const [capturing, setCapturing] = useState(false);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [clickAssign, setClickAssign] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [compareOpen, setCompareOpen] = useState(false);
  const [slotA, setSlotA] = useState<string | null>(null);
  const [slotB, setSlotB] = useState<string | null>(null);
  const [splitPct, setSplitPct] = useState(50);
  const vpWrapRef = useRef<HTMLDivElement>(null);

  const { visualStyle, resId, turntableDeg } = getRenderStudioState(drawing);
  const setVisualStyle = (v: VisualStyle) => updateRenderStudioState(drawing, { visualStyle: v });
  const setResId = (v: string) => updateRenderStudioState(drawing, { resId: v });
  const setTurntableDeg = (v: number) => updateRenderStudioState(drawing, { turntableDeg: v });

  useEffect(() => {
    const saved = getRenderStudioState(drawing).lighting;
    if (saved) updateLightingState(saved);
    const u1 = drawing.subscribe(() => bump((n) => n + 1));
    const u2 = subscribeLightingState((next) => {
      setRig(next);
      updateRenderStudioState(drawing, { lighting: next });
    });
    const u3 = onCameraBookmarksChange(() => bump((n) => n + 1));
    const u4 = subscribeWorkspaceStudios(drawing, () => bump((n) => n + 1));
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, [drawing]);

  const paneId = "drawing3d:" + drawing.id;
  const bookmarks = listCameraBookmarks(drawing.id);
  const materials = drawing.materials();

  const handleBackToModel = () => {
    setDocumentMode(drawing, getBimState(drawing) ? "bim" : "drafting");
    bus.emit("pane:mode", { documentId: drawing.id, mode: "2d" });
  };

  const handleSaveBookmark = () => {
    const cam = currentCamera();
    if (!cam) return;
    const name = "Camera " + String(bookmarks.length + 1);
    saveCameraBookmark(drawing.id, {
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
      skyMode: rig.skyMode,
    });
    const thumb = captureViewportThumb(vpWrapRef.current);
    if (thumb) {
      setThumbs((prev) => ({ ...prev, [name]: thumb }));
    }
    bump((n) => n + 1);
  };

  const handleCapturePng = async () => {
    const res = RESOLUTIONS.find((r) => r.id === resId) ?? RESOLUTIONS[1]!;
    setCapturing(true);
    try {
      const png = await captureActive3DRender(res.w, res.h);
      if (png && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const copy = new Uint8Array(png.byteLength);
        copy.set(png);
        const blob = new Blob([copy], { type: "image/png" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = exportBaseName(drawing) + "-render.png";
        a.click();
        URL.revokeObjectURL(url);
      }
      setNotice(res.label);
    } finally {
      setCapturing(false);
    }
  };

  const handleAddPresetMaterial = () => {
    const id = "mat-" + Date.now().toString(36);
    const mat = makePresetMaterial(presetMat, id);
    historyFor(drawing).execute(new AddMaterialCommand(drawing, mat, undefined, "AddMaterial"));
  };

  const handleAssignMaterial = (material: string) => {
    if (drawing.selected.size === 0) return;
    const before: Entity[] = [];
    const after: Entity[] = [];
    for (const id of drawing.selected) {
      const e = drawing.get(id);
      if (!e) continue;
      before.push(e);
      after.push({ ...e, material } as Entity);
    }
    if (before.length > 0) {
      historyFor(drawing).execute(
        new ModifyEntitiesCommand(drawing, before, after, "AssignMaterial"),
      );
    }
  };

  return (
    <div
      data-testid="render-studio-viewport"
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
        <strong style={{ fontSize: 12.5, marginRight: 4 }}>{t("renderStudio.title")}</strong>
        <button
          type="button"
          aria-pressed={leftOpen}
          style={toolBtn(leftOpen)}
          onClick={() => setLeftOpen((v) => !v)}
        >
          {t("renderStudio.environmentHeading")}
        </button>
        <div style={{ display: "inline-flex", gap: 3, flexWrap: "wrap" }}>
          {LOOK_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              data-testid={"render-studio-look-" + p.id}
              aria-pressed={rig.preset === p.id}
              style={toolBtn(rig.preset === p.id)}
              onClick={() => applyLightingPreset(p.id)}
            >
              {t(p.key)}
            </button>
          ))}
        </div>
        <div style={{ width: 118 }}>
          <Select
            ariaLabel={t("view3d.aria.visualStyle")}
            value={visualStyle}
            options={VISUAL_STYLES.map((s) => ({ value: s, label: visualStyleLabel(s) }))}
            onChange={(val) => {
              const vs = val as VisualStyle;
              setVisualStyle(vs);
              applyVisualStyle(vs, paneId);
            }}
          />
        </div>
        <div style={{ width: 168 }}>
          <Select
            ariaLabel={t("renderStudio.capturePng")}
            value={resId}
            options={RESOLUTIONS.map((r) => ({ value: r.id, label: r.label }))}
            onChange={setResId}
          />
        </div>
        <div style={{ flex: 1 }} />
        <button
          type="button"
          data-testid="render-studio-compare-toggle"
          aria-pressed={compareOpen}
          style={toolBtn(compareOpen)}
          onClick={() => setCompareOpen((v) => !v)}
        >
          {t("renderStudio.compareAb")}
        </button>
        <button
          type="button"
          data-testid="render-studio-capture-a"
          style={toolBtn(false)}
          onClick={() => {
            const img = captureViewportThumb(vpWrapRef.current);
            if (img) setSlotA(img);
            setCompareOpen(true);
          }}
        >
          {t("renderStudio.captureSlotA")}
        </button>
        <button
          type="button"
          data-testid="render-studio-capture-b"
          style={toolBtn(false)}
          onClick={() => {
            const img = captureViewportThumb(vpWrapRef.current);
            if (img) setSlotB(img);
            setCompareOpen(true);
          }}
        >
          {t("renderStudio.captureSlotB")}
        </button>
        <button
          type="button"
          data-testid="render-studio-capture"
          disabled={capturing}
          style={{ ...toolBtn(true), fontWeight: 600 }}
          onClick={() => void handleCapturePng().catch(() => {})}
        >
          {t("renderStudio.capturePng")}
        </button>
        <button
          type="button"
          aria-pressed={rightOpen}
          style={toolBtn(rightOpen)}
          onClick={() => setRightOpen((v) => !v)}
        >
          {t("renderStudio.materialsHeading")}
        </button>
        <button type="button" data-testid="render-studio-back-model" style={toolBtn(false)} onClick={handleBackToModel}>
          {t("renderStudio.backToModel")}
        </button>
      </div>

      {notice && (
        <div style={{ padding: "3px 12px", fontSize: 10.5, borderBottom: "1px solid var(--border)", background: "var(--bg-elev)" }}>
          {notice}
        </div>
      )}

      {/* 3-Column Body */}
      <div style={{ flex: 1, minHeight: 0, display: "flex", overflow: "hidden" }}>
        {/* Left: Bookmarks & Sun/Environment */}
        {leftOpen && (
          <div
            data-testid="render-studio-env"
            style={{
              width: 240,
              flexShrink: 0,
              borderRight: "1px solid var(--border)",
              background: "var(--bg-panel)",
              overflowY: "auto",
              padding: 10,
              display: "flex",
              flexDirection: "column",
              gap: 12,
              fontSize: 11,
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={sectionHeading}>{t("renderStudio.bookmarksHeading")}</span>
                <button
                  type="button"
                  data-testid="render-studio-save-bookmark"
                  style={{ ...toolBtn(false), padding: "2px 6px", fontSize: 10 }}
                  onClick={handleSaveBookmark}
                >
                  {t("renderStudio.saveBookmark")}
                </button>
              </div>
              {bookmarks.map((bm) => (
                <div
                  key={bm.name}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 4,
                    padding: "4px 6px",
                    borderRadius: 4,
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                  }}
                >
                  <button
                    type="button"
                    style={{
                      flex: 1,
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      background: "transparent",
                      border: "none",
                      color: "var(--text)",
                      textAlign: "left",
                      cursor: "pointer",
                      fontSize: 11,
                      padding: 0,
                      minWidth: 0,
                    }}
                    onClick={() =>
                      bus.emit("view3d:glide", {
                        azimuth: bm.orbit.azimuth,
                        elevation: bm.orbit.elevation,
                        paneId,
                      })
                    }
                  >
                    {thumbs[bm.name] && (
                      <img
                        src={thumbs[bm.name]}
                        alt=""
                        style={{ width: 40, height: 24, objectFit: "cover", borderRadius: 2, border: "1px solid var(--border)", flexShrink: 0 }}
                      />
                    )}
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{bm.name}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={t("sheetStudio.delete")}
                    style={{ background: "transparent", border: "none", color: "var(--text-dim)", cursor: "pointer" }}
                    onClick={() => removeCameraBookmark(drawing.id, bm.name)}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid var(--border)", paddingTop: 10 }}>
              <span style={sectionHeading}>{t("renderStudio.environmentHeading")}</span>
              <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("renderStudio.solarDates")}</span>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 3 }}>
                  {SOLAR_DATE_PRESETS.map((dp) => (
                    <button
                      key={dp.id}
                      type="button"
                      data-testid={"render-studio-solar-" + dp.id}
                      style={{ ...toolBtn(rig.solar.month === dp.month && rig.solar.day === dp.day), padding: "3px 4px", fontSize: 10 }}
                      onClick={() => updateLightingState({ solar: { month: dp.month, day: dp.day } })}
                    >
                      {t(SOLAR_DATE_KEY[dp.id])}
                    </button>
                  ))}
                </div>
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("renderStudio.turntable") + ": " + turntableDeg + "°"}</span>
                <input
                  type="range"
                  data-testid="render-studio-turntable"
                  min={0}
                  max={360}
                  step={5}
                  value={turntableDeg}
                  onChange={(e) => {
                    const deg = Number(e.target.value);
                    setTurntableDeg(deg);
                    bus.emit("view3d:glide", {
                      azimuth: (deg * Math.PI) / 180,
                      elevation: 0.45,
                      paneId,
                    });
                  }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("renderPanel.solar.time") + ": " + rig.solar.hour.toFixed(1)}</span>
                <input
                  type="range"
                  min={5}
                  max={21}
                  step={0.25}
                  value={rig.solar.hour}
                  onChange={(e) =>
                    updateLightingState({ solar: { hour: Number(e.target.value) } })
                  }
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ color: "var(--text-dim)" }}>{t("renderPanel.slider.exposure") + ": " + rig.exposure.toFixed(2)}</span>
                <input
                  type="range"
                  min={0.3}
                  max={2.4}
                  step={0.05}
                  value={rig.exposure}
                  onChange={(e) => updateLightingState({ exposure: Number(e.target.value) })}
                />
              </label>
              <Select
                ariaLabel={t("renderStudio.environmentHeading")}
                value={rig.skyMode}
                options={SKY_MODES.map((m) => ({ value: m, label: m }))}
                onChange={(val) => updateLightingState({ skyMode: val as SkyMode })}
              />
              <Select
                ariaLabel={t("renderStudio.environmentHeading")}
                value={rig.backdropMode}
                options={BACKDROP_MODES.map((m) => ({ value: m, label: m }))}
                onChange={(val) => updateLightingState({ backdropMode: val as BackdropMode })}
              />
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={rig.shadowsEnabled}
                  onChange={(e) => updateLightingState({ shadowsEnabled: e.target.checked })}
                />
                <span>{t("renderPanel.toggle.shadows")}</span>
              </label>
            </div>
          </div>
        )}

        {/* Center: Live 3D PBR Viewport */}
        <div ref={vpWrapRef} style={{ flex: 1, minWidth: 0, position: "relative" }}>
          <Suspense
            fallback={
              <div style={{ padding: 16, color: "var(--text-dim)" }}>{t("shell.loading3d")}</div>
            }
          >
            <View3D drawing={drawing} session={session} paneId={paneId} />
          </Suspense>
          {compareOpen && (
            <div
              data-testid="render-studio-compare-view"
              style={{
                position: "absolute",
                inset: 12,
                background: "var(--bg-panel)",
                border: "1px solid var(--border)",
                borderRadius: 6,
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
              }}
            >
              <div style={{ flex: 1, position: "relative", minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
                {slotA && slotB ? (
                  <>
                    <img src={slotB} alt={t("renderStudio.slotB")} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }} />
                    <img
                      src={slotA}
                      alt={t("renderStudio.slotA")}
                      style={{
                        position: "absolute",
                        inset: 0,
                        width: "100%",
                        height: "100%",
                        objectFit: "contain",
                        clipPath: "inset(0 " + String(100 - splitPct) + "% 0 0)",
                      }}
                    />
                    <span style={{ position: "absolute", top: 8, left: 8, padding: "2px 6px", fontSize: 10, borderRadius: 3, background: "var(--hud-bg)", color: "var(--hud-text)", border: "1px solid var(--hud-border)" }}>
                      {t("renderStudio.slotA")}
                    </span>
                    <span style={{ position: "absolute", top: 8, right: 8, padding: "2px 6px", fontSize: 10, borderRadius: 3, background: "var(--hud-bg)", color: "var(--hud-text)", border: "1px solid var(--hud-border)" }}>
                      {t("renderStudio.slotB")}
                    </span>
                  </>
                ) : (
                  <div style={{ padding: 16, fontSize: 12, color: "var(--text-dim)", textAlign: "center", maxWidth: 380 }}>
                    {t("renderStudio.compareHint")}
                  </div>
                )}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", borderTop: "1px solid var(--border)", background: "var(--bg)" }}>
                <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>{t("renderStudio.slotA")}</span>
                <input
                  type="range"
                  data-testid="render-studio-compare-slider"
                  min={0}
                  max={100}
                  value={splitPct}
                  onChange={(e) => setSplitPct(Number(e.target.value))}
                  style={{ flex: 1 }}
                />
                <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>{t("renderStudio.slotB")}</span>
              </div>
            </div>
          )}
        </div>

        {/* Right: Materials & Swatches */}
        {rightOpen && (
          <div
            data-testid="render-studio-materials"
            style={{
              width: 240,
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
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4 }}>
              <span style={sectionHeading}>{t("renderStudio.materialsHeading")}</span>
              <span style={{ fontSize: 10, color: "var(--text-dim)" }}>
                {t("renderStudio.selectedCount", { count: String(drawing.selected.size) })}
              </span>
            </div>
            <button
              type="button"
              data-testid="render-studio-click-assign"
              aria-pressed={clickAssign}
              style={{ ...toolBtn(clickAssign), fontSize: 10.5, padding: "3px 7px" }}
              onClick={() => setClickAssign((v) => !v)}
            >
              {t("renderStudio.clickToAssign")}
            </button>
            <div style={{ display: "flex", gap: 4 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Select
                  ariaLabel={t("renderStudio.materialsHeading")}
                  value={presetMat}
                  options={MATERIAL_PRESET_NAMES.map((name) => ({ value: name, label: name }))}
                  onChange={(val) => setPresetMat(val as MaterialPresetName)}
                />
              </div>
              <button
                type="button"
                data-testid="render-studio-add-material"
                style={toolBtn(false)}
                onClick={handleAddPresetMaterial}
              >
                +
              </button>
            </div>
            {materials.length === 0 ? (
              <div style={{ color: "var(--text-dim)", fontSize: 11 }}>
                {t("renderStudio.noMaterials")}
              </div>
            ) : (
              materials.map((m) => (
                <div
                  key={m.id}
                  onClick={() => {
                    if (clickAssign && drawing.selected.size > 0) handleAssignMaterial(m.id);
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "5px 6px",
                    borderRadius: 4,
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    cursor: clickAssign ? "pointer" : "default",
                  }}
                >
                  <span
                    style={{
                      width: 14,
                      height: 14,
                      borderRadius: 2,
                      background: "rgb(" + m.diffuse.r + ", " + m.diffuse.g + ", " + m.diffuse.b + ")",
                      border: "1px solid var(--border)",
                      flexShrink: 0,
                    }}
                  />
                  <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {m.name}
                  </span>
                  <button
                    type="button"
                    disabled={drawing.selected.size === 0}
                    style={{ ...toolBtn(false), padding: "2px 6px", fontSize: 10 }}
                    onClick={() => handleAssignMaterial(m.id)}
                  >
                    {t("renderStudio.assignSelected")}
                  </button>
                </div>
              ))
            )}
          </div>
        )}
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
