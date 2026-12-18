import { useEffect, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { StringKey } from "../../i18n/catalog";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { registry } from "../../commands/registryCore";
import { useSettingsStore } from "../../state/settingsStore";
import { VISUAL_STYLES, visualStyleLabel, type VisualStyle } from "../../engine/render3d/visualStyle";
import {
  applyLightingPreset,
  getLightingState,
  subscribeLightingState,
  updateLightingState,
  type ClipAxis,
  type LightingPresetId,
  type LightingRigState,
  type ProjectionMode,
} from "../../engine/render3d/lightingRig";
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

const PRESETS: readonly { readonly id: LightingPresetId; readonly key: StringKey }[] = [
  { id: "draft", key: "renderPanel.preset.draft" },
  { id: "studio", key: "renderPanel.preset.studio" },
  { id: "daylight", key: "renderPanel.preset.daylight" },
  { id: "warm", key: "renderPanel.preset.warm" },
  { id: "night", key: "renderPanel.preset.night" },
  { id: "overcast", key: "renderPanel.preset.overcast" },
  { id: "showroom", key: "renderPanel.preset.showroom" },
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
  const [rig, setRig] = useState<LightingRigState>(() => getLightingState());
  const [bookmarkName, setBookmarkName] = useState("");
  const [, bumpBookmarks] = useState(0);

  useEffect(() => subscribeLightingState(setRig), []);
  useEffect(() => onCameraBookmarksChange(() => bumpBookmarks((n) => n + 1)), []);

  const runCmd = (id: string) => {
    if (!session) return;
    const def = registry.get(id);
    if (def) void session.run(def).catch(() => {});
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
        padding: 10,
        gap: 12,
        overflowY: "auto",
        fontSize: 12,
      }}
    >
      {session && (
        <PanelMenu anchor={menu.anchor} onClose={menu.close} items={panelLevelItems(session, "render")} />
      )}

      <div>
        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)", marginBottom: 6 }}>
          {t("renderPanel.section.visualStyle")}
        </div>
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
        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)", marginBottom: 6 }}>
          {t("renderPanel.section.lighting")}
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
                  padding: "6px 8px",
                  borderRadius: 4,
                  border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
                  background: active ? "var(--bg-elev)" : "var(--bg)",
                  color: "var(--text)",
                  cursor: "pointer",
                  fontSize: 11.5,
                  textAlign: "left",
                }}
              >
                {t(p.key)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Sun, Shadows & IBL Studio Controls */}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>
          {t("renderPanel.section.sunShadows")}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, fontSize: 11 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <input
              type="checkbox"
              aria-label={t("renderPanel.toggle.shadows")}
              checked={rig.shadowsEnabled}
              onChange={(e) => updateLightingState({ shadowsEnabled: e.target.checked })}
            />
            {t("renderPanel.toggle.shadows")}
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <input
              type="checkbox"
              aria-label={t("renderPanel.toggle.groundPlane")}
              checked={rig.groundPlane}
              onChange={(e) => updateLightingState({ groundPlane: e.target.checked })}
            />
            {t("renderPanel.toggle.groundPlane")}
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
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

      {/* Camera & Section Clip */}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>
          {t("renderPanel.section.cameraClip")}
        </div>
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
          <SliderRow
            label={t("renderPanel.camera.fov")}
            value={rig.fov}
            valueLabel={`${Math.round(rig.fov)}°`}
            min={15}
            max={90}
            step={1}
            onChange={(v) => updateLightingState({ fov: v })}
          />
        )}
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
            <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11 }}>
              <input
                type="checkbox"
                checked={rig.clipPlane.flipped}
                onChange={(e) => updateLightingState({ clipPlane: { flipped: e.target.checked } })}
              />
              {t("renderPanel.clip.flip")}
            </label>
          )}
        </div>
      </div>

      {/* Camera Bookmarks */}
      {drawing && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>
            {t("renderPanel.section.bookmarks")}
          </div>
          <div style={{ display: "flex", gap: 4 }}>
            <input
              type="text"
              value={bookmarkName}
              aria-label={t("renderPanel.bookmark.placeholder")}
              placeholder={t("renderPanel.bookmark.placeholder")}
              onChange={(e) => setBookmarkName(e.target.value)}
              style={{
                flex: 1,
                minWidth: 0,
                padding: "4px 6px",
                borderRadius: 4,
                border: "1px solid var(--border)",
                background: "var(--bg)",
                color: "var(--text)",
                fontSize: 11,
              }}
            />
            <button
              type="button"
              onClick={() => {
                const cam = currentCamera(drawing.id);
                saveCameraBookmark(drawing.id, {
                  name: bookmarkName.trim() || t("renderPanel.bookmark.defaultName"),
                  orbit: {
                    azimuth: cam.azimuth,
                    elevation: cam.elevation,
                    roll: cam.roll ?? 0,
                    halfHeight: cam.halfHeight,
                    target: { ...cam.target },
                  },
                  projection: rig.projection,
                  fov: rig.fov,
                });
                setBookmarkName("");
              }}
              style={smallBtn}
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
                gap: 4,
                padding: "3px 6px",
                borderRadius: 4,
                border: "1px solid var(--border)",
                background: "var(--bg)",
                fontSize: 11,
              }}
            >
              <button
                type="button"
                onClick={() => {
                  updateLightingState({ projection: bm.projection, fov: bm.fov });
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
        </div>
      )}

      <div>
        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)", marginBottom: 6 }}>
          {t("renderPanel.section.actions")}
        </div>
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
    </div>
  );
}

const smallBtn: React.CSSProperties = {
  padding: "4px 8px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 11,
};
