import { useEffect, useRef, useState } from "react";
import { useModalFocus } from "./common/modalFocus";
import { Select } from "./common/Select";
import {
  BACKDROP_MODES,
  LIGHTING_PRESET_IDS,
  SKY_MODES,
  SOLAR_LOCATION_PRESETS,
  applyLightingPreset,
  getLightingState,
  lightingPresetLabel,
  subscribeLightingState,
  updateLightingState,
  type BackdropMode,
  type LightingPresetId,
  type LightingRigState,
  type SkyMode,
} from "../engine/render3d/lightingRig";
import {
  VISUAL_STYLES,
  visualStyleLabel,
  type VisualStyle,
} from "../engine/render3d/visualStyle";
import { formatSolarTime } from "../engine/render3d/solarCalc";
import { useSettingsStore } from "../state/settingsStore";
import { applyVisualStyle } from "../commands/view/visualStyleCommands";
import type { CommandSession } from "../commands/session";
import { registry } from "../commands/registry";
import { bypassNextDialog } from "../commands/dialogBypass";
import { bus } from "../ipc/bus";
import { t } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";

export function SunVisualDialog({
  open,
  onClose,
  session,
}: {
  open: boolean;
  onClose: () => void;
  session?: CommandSession;
}) {
  useLanguage();
  const [rig, setRig] = useState<LightingRigState>(() => getLightingState());
  const [solarPlaying, setSolarPlaying] = useState(false);
  const visualStyle = useSettingsStore((s) => s.drafting.visualStyle);
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, { open });

  useEffect(() => subscribeLightingState(setRig), []);

  useEffect(() => {
    if (!open && solarPlaying) setSolarPlaying(false);
  }, [open, solarPlaying]);

  useEffect(() => {
    if (!solarPlaying || !open) return;
    const id = window.setInterval(() => {
      const cur = getLightingState().solar.hour;
      const next = cur >= 20 ? 6 : Math.round((cur + 0.25) * 100) / 100;
      updateLightingState({ solar: { enabled: true, hour: next } });
    }, 120);
    return () => window.clearInterval(id);
  }, [solarPlaying, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const isNight = rig.preset === "night";
  const matchedCity = SOLAR_LOCATION_PRESETS.find((c) => c.name === rig.locationName);
  const locationValue = matchedCity ? matchedCity.id : "custom";

  const sectionTitle: React.CSSProperties = {
    fontSize: 10.5,
    fontWeight: 600,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    color: "var(--accent)",
    margin: "10px 0 6px",
  };

  const rowStyle: React.CSSProperties = {
    display: "grid",
    gridTemplateColumns: "140px minmax(0, 1fr) auto",
    gap: 8,
    alignItems: "center",
    fontSize: 12,
    marginBottom: 6,
  };

  const inputStyle: React.CSSProperties = {
    width: "100%",
    boxSizing: "border-box",
    padding: "3px 6px",
    borderRadius: 3,
    border: "1px solid var(--border)",
    background: "var(--bg-elev)",
    color: "var(--text)",
    fontSize: 12,
  };

  return (
    <div
      className="modal-backdrop"
      data-testid="sun-visual-dialog"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("sunDialog.title")}
        style={{ width: 480, maxWidth: "calc(100vw - 32px)", maxHeight: "calc(100vh - 48px)", display: "flex", flexDirection: "column" }}
      >
        <div className="modal-head" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span>{t("sunDialog.title")}</span>
          <button type="button" className="btn-sm" onClick={onClose} aria-label={t("sunDialog.close")}>
            ×
          </button>
        </div>
        <div className="modal-body" style={{ overflowY: "auto", padding: "8px 16px 14px" }}>
          <div style={{ ...sectionTitle, marginTop: 2 }}>{t("sunDialog.section.visual")}</div>
          <div style={rowStyle}>
            <span style={{ color: "var(--text-dim)" }}>{t("sunDialog.visualStyle")}</span>
            <Select
              ariaLabel={t("sunDialog.visualStyle")}
              value={visualStyle}
              options={VISUAL_STYLES.map((s) => ({ value: s, label: visualStyleLabel(s) }))}
              onChange={(v) => {
                applyVisualStyle(v as VisualStyle);
                bus.emit("theme:changed", undefined);
              }}
            />
            <span />
          </div>
          <div style={rowStyle}>
            <span style={{ color: "var(--text-dim)" }}>{t("sunDialog.lightingPreset")}</span>
            <Select
              ariaLabel={t("sunDialog.lightingPreset")}
              value={rig.preset}
              options={LIGHTING_PRESET_IDS.map((id) => ({ value: id, label: lightingPresetLabel(id) }))}
              onChange={(v) => {
                const id = v as LightingPresetId;
                applyLightingPreset(id);
                useSettingsStore.getState().setDrafting({ lightingPreset: id });
              }}
            />
            <span />
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 14, margin: "6px 0 8px", fontSize: 12 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <input
                type="checkbox"
                data-testid="sun-dialog-shadows"
                checked={rig.shadowsEnabled}
                onChange={(e) => updateLightingState({ shadowsEnabled: e.target.checked })}
              />
              {t("sunDialog.shadows")}
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={rig.groundPlane}
                onChange={(e) => updateLightingState({ groundPlane: e.target.checked })}
              />
              {t("renderPanel.toggle.groundPlane")}
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={rig.aoEnabled}
                onChange={(e) => updateLightingState({ aoEnabled: e.target.checked })}
              />
              {t("sunDialog.ao")}
            </label>
          </div>
          <div style={rowStyle}>
            <span style={{ color: "var(--text-dim)" }}>{t("renderPanel.slider.exposure")}</span>
            <input
              type="range"
              min={0.2}
              max={3.0}
              step={0.05}
              value={rig.exposure}
              onChange={(e) => updateLightingState({ exposure: Number(e.target.value) })}
            />
            <span style={{ minWidth: 42, textAlign: "right", fontSize: 11 }}>{rig.exposure.toFixed(2)}</span>
          </div>

          <div style={sectionTitle}>
            {isNight ? t("sunDialog.section.moon") : t("sunDialog.section.sun")}
          </div>
          <div style={rowStyle}>
            <span style={{ color: "var(--text-dim)" }}>
              {isNight ? t("sunDialog.moonAzimuth") : t("sunDialog.sunAzimuth")}
            </span>
            <input
              type="range"
              data-testid={isNight ? "sun-dialog-moon-azimuth" : "sun-dialog-sun-azimuth"}
              min={0}
              max={359}
              step={1}
              value={isNight ? rig.moonAzimuth : rig.sunAzimuth}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (isNight) updateLightingState({ moonAzimuth: v });
                else updateLightingState({ sunAzimuth: v, solar: { enabled: false } });
              }}
            />
            <span style={{ minWidth: 42, textAlign: "right", fontSize: 11 }}>
              {Math.round(isNight ? rig.moonAzimuth : rig.sunAzimuth)}°
            </span>
          </div>
          <div style={rowStyle}>
            <span style={{ color: "var(--text-dim)" }}>
              {isNight ? t("sunDialog.moonElevation") : t("sunDialog.sunElevation")}
            </span>
            <input
              type="range"
              data-testid={isNight ? "sun-dialog-moon-elevation" : "sun-dialog-sun-elevation"}
              min={5}
              max={90}
              step={1}
              value={isNight ? rig.moonElevation : rig.sunElevation}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (isNight) updateLightingState({ moonElevation: v });
                else updateLightingState({ sunElevation: v, solar: { enabled: false } });
              }}
            />
            <span style={{ minWidth: 42, textAlign: "right", fontSize: 11 }}>
              {Math.round(isNight ? rig.moonElevation : rig.sunElevation)}°
            </span>
          </div>

          <div style={sectionTitle}>{t("sunDialog.section.locationTime")}</div>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, marginBottom: 8, cursor: "pointer" }}>
            <input
              type="checkbox"
              data-testid="sun-dialog-solar-enabled"
              checked={rig.solar.enabled}
              onChange={(e) => updateLightingState({ solar: { enabled: e.target.checked } })}
            />
            {t("sunDialog.useSolarStudy")}
          </label>
          <div style={rowStyle}>
            <span style={{ color: "var(--text-dim)" }}>{t("sunDialog.location")}</span>
            <Select
              ariaLabel={t("sunDialog.location")}
              value={locationValue}
              options={[
                ...SOLAR_LOCATION_PRESETS.map((c) => ({ value: c.id, label: c.name })),
                { value: "custom", label: t("sunDialog.customLocation") },
              ]}
              onChange={(val) => {
                const city = SOLAR_LOCATION_PRESETS.find((c) => c.id === val);
                if (city) {
                  updateLightingState({
                    locationName: city.name,
                    solar: { enabled: true, latitudeDeg: city.latitudeDeg },
                  });
                }
              }}
            />
            <span />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 8 }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 11, color: "var(--text-dim)" }}>
              {t("sunDialog.latitude")}
              <input
                type="number"
                min={-89}
                max={89}
                step={0.1}
                style={inputStyle}
                value={rig.solar.latitudeDeg}
                onChange={(e) =>
                  updateLightingState({
                    locationName: t("sunDialog.customLocation"),
                    solar: { latitudeDeg: Number(e.target.value) || 0 },
                  })
                }
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 11, color: "var(--text-dim)" }}>
              {t("sunDialog.month")}
              <input
                type="number"
                min={1}
                max={12}
                style={inputStyle}
                value={rig.solar.month}
                onChange={(e) => updateLightingState({ solar: { enabled: true, month: Number(e.target.value) || 1 } })}
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 11, color: "var(--text-dim)" }}>
              {t("sunDialog.day")}
              <input
                type="number"
                min={1}
                max={31}
                style={inputStyle}
                value={rig.solar.day}
                onChange={(e) => updateLightingState({ solar: { enabled: true, day: Number(e.target.value) || 1 } })}
              />
            </label>
          </div>
          <div style={rowStyle}>
            <span style={{ color: "var(--text-dim)" }}>{t("renderPanel.solar.time")}</span>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <input
                type="range"
                style={{ flex: 1 }}
                min={0}
                max={23.75}
                step={0.25}
                value={rig.solar.hour}
                onChange={(e) => updateLightingState({ solar: { enabled: true, hour: Number(e.target.value) } })}
              />
              <button
                type="button"
                className="btn-sm"
                data-testid="sun-dialog-solar-play"
                onClick={() => setSolarPlaying((p) => !p)}
              >
                {solarPlaying ? t("renderPanel.solar.pause") : t("renderPanel.solar.play")}
              </button>
            </div>
            <span style={{ minWidth: 42, textAlign: "right", fontSize: 11 }}>{formatSolarTime(rig.solar.hour)}</span>
          </div>
          <div style={rowStyle}>
            <span style={{ color: "var(--text-dim)" }}>{t("sunDialog.northOffset")}</span>
            <input
              type="range"
              min={0}
              max={359}
              step={1}
              value={rig.solar.northOffsetDeg}
              onChange={(e) => updateLightingState({ solar: { northOffsetDeg: Number(e.target.value) } })}
            />
            <span style={{ minWidth: 42, textAlign: "right", fontSize: 11 }}>{Math.round(rig.solar.northOffsetDeg)}°</span>
          </div>

          <div style={sectionTitle}>{t("sunDialog.section.backdrop")}</div>
          <div style={rowStyle}>
            <span style={{ color: "var(--text-dim)" }}>{t("sunDialog.backdropMode")}</span>
            <Select
              ariaLabel={t("sunDialog.backdropMode")}
              value={rig.backdropMode}
              options={BACKDROP_MODES.map((m) => ({ value: m, label: m }))}
              onChange={(v) => updateLightingState({ backdropMode: v as BackdropMode })}
            />
            <span />
          </div>
          <div style={rowStyle}>
            <span style={{ color: "var(--text-dim)" }}>{t("sunDialog.skyMode")}</span>
            <Select
              ariaLabel={t("sunDialog.skyMode")}
              value={rig.skyMode}
              options={SKY_MODES.map((m) => ({ value: m, label: m }))}
              onChange={(v) => updateLightingState({ skyMode: v as SkyMode })}
            />
            <span />
          </div>
        </div>
        <div className="modal-foot" style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          {session && (
            <button
              type="button"
              className="btn-sm"
              style={{ marginRight: "auto" }}
              onClick={() => {
                onClose();
                const def = registry.get("view.lighting");
                if (def) {
                  bypassNextDialog("view.lighting");
                  void session.run(def).catch(() => {});
                }
              }}
            >
              {t("dialog.commandLine")}
            </button>
          )}
          <button type="button" onClick={onClose}>
            {t("sunDialog.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
