import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Select } from "./common/Select";
import { useModalFocus } from "./common/modalFocus";
import {
  OFFERED_LANGUAGES,
  effectiveLanguage,
  ensureLanguageLoaded,
  type LanguageTag,
} from "../i18n/localeMeta";
import { t } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";
import { languageLabel } from "./languageLabel";
import { useSettingsStore } from "../state/settingsStore";
import { syncDefaultDrawingUnits } from "../state/documents";
import {
  closeFirstBoot,
  isFirstBootOpen,
  markFirstBootDone,
  subscribeFirstBoot,
} from "../state/firstBoot";
import { resolveUnitSystem, type UnitSystemPref } from "../engine/units/unitSystem";
import type { VportArrangement } from "../engine/render3d/viewports";
import { bus } from "../ipc/bus";

type SurfaceMode = "ribbon" | "toolbars" | "both";
type ThemeChoice = "dark" | "light" | "oled" | "system";
type ProjectionChoice = VportArrangement;

export function FirstBootDialog() {
  useLanguage();
  const open = useSyncExternalStore(subscribeFirstBoot, isFirstBootOpen, isFirstBootOpen);
  const store = useSettingsStore();

  const [language, setLanguage] = useState<LanguageTag>(store.drafting.language);
  const [unitSystem, setUnitSystem] = useState<UnitSystemPref>(store.drafting.defaultUnitSystem);
  const [uiTheme, setUiTheme] = useState<ThemeChoice>(store.drafting.uiTheme);
  const [surface, setSurface] = useState<SurfaceMode>(() =>
    store.drafting.showRibbon && store.drafting.showToolbars
      ? "both"
      : store.drafting.showToolbars
        ? "toolbars"
        : "ribbon",
  );
  const [vportMode, setVportMode] = useState<ProjectionChoice>(store.drafting.vportArrangement);
  const [touchedVport, setTouchedVport] = useState(false);

  const frameRef = useRef<HTMLDivElement | null>(null);
  const startBtnRef = useRef<HTMLButtonElement | null>(null);
  useModalFocus(frameRef, { open, initial: startBtnRef });

  useEffect(() => {
    if (!open) return;
    const d = useSettingsStore.getState().drafting;
    setLanguage(d.language);
    setUnitSystem(d.defaultUnitSystem);
    setUiTheme(d.uiTheme);
    setSurface(
      d.showRibbon && d.showToolbars ? "both" : d.showToolbars ? "toolbars" : "ribbon",
    );
    setVportMode(d.vportArrangement);
    setTouchedVport(false);
  }, [open]);

  if (!open) return null;

  const resolvedSys = resolveUnitSystem(language, unitSystem);
  const onSelectLanguage = (nextRaw: string) => {
    const next = effectiveLanguage(nextRaw);
    setLanguage(next);
    void ensureLanguageLoaded(next).catch(() => {});
    store.setDrafting({ language: next });
    if (!touchedVport) {
      setVportMode(resolveUnitSystem(next, unitSystem) === "metric" ? "first-angle" : "third-angle");
    }
  };

  const onSelectUnits = (next: UnitSystemPref) => {
    setUnitSystem(next);
    if (!touchedVport) {
      setVportMode(resolveUnitSystem(language, next) === "metric" ? "first-angle" : "third-angle");
    }
  };

  const applyAndStart = () => {
    const showRibbon = surface === "ribbon" || surface === "both";
    const showToolbars = surface === "toolbars" || surface === "both";
    store.setDrafting({
      language,
      defaultUnitSystem: unitSystem,
      uiTheme,
      showRibbon,
      showToolbars,
      vportArrangement: vportMode,
    });
    syncDefaultDrawingUnits();
    bus.emit("theme:changed", undefined);
    markFirstBootDone();
  };

  const skipDefaults = () => {
    markFirstBootDone();
    closeFirstBoot();
  };

  return (
    <div className="modal-backdrop" onClick={skipDefaults}>
      <div
        ref={frameRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("firstBoot.title")}
        style={{ width: "min(560px, calc(100vw - 32px))" }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            skipDefaults();
          }
        }}
      >
        <div className="modal-head">
          <div style={{ fontWeight: 600, fontSize: 15 }}>{t("firstBoot.title")}</div>
        </div>
        <div className="modal-body" style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16 }}>
          <p style={{ margin: 0, fontSize: 12, color: "var(--text-dim)", lineHeight: 1.45 }}>
            {t("firstBoot.subtitle")}
          </p>

          <label className="frow" style={{ display: "grid", gridTemplateColumns: "165px 1fr", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 12, fontWeight: 500 }}>{t("settings.language.label")}</span>
            <Select
              ariaLabel={t("settings.language.label")}
              value={effectiveLanguage(language)}
              options={OFFERED_LANGUAGES.map((l) => ({ value: l.tag, label: languageLabel(l) }))}
              onChange={onSelectLanguage}
            />
          </label>

          <label className="frow" style={{ display: "grid", gridTemplateColumns: "165px 1fr", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 12, fontWeight: 500 }}>{t("interface.defaultUnitSystem.label")}</span>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <Select
                ariaLabel={t("interface.defaultUnitSystem.label")}
                value={unitSystem}
                options={[
                  { value: "auto", label: t("settings.unitSystem.auto") },
                  { value: "imperial", label: t("settings.unitSystem.imperial") },
                  { value: "metric", label: t("settings.unitSystem.metric") },
                ]}
                onChange={(v) => onSelectUnits(v as UnitSystemPref)}
              />
              <span style={{ fontSize: 11, color: "var(--accent)" }}>
                {resolvedSys === "metric"
                  ? t("firstBoot.unitsResolved.metric")
                  : t("firstBoot.unitsResolved.imperial")}
              </span>
            </div>
          </label>

          <label className="frow" style={{ display: "grid", gridTemplateColumns: "165px 1fr", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 12, fontWeight: 500 }}>{t("interface.uiTheme.label")}</span>
            <Select
              ariaLabel={t("interface.uiTheme.label")}
              value={uiTheme}
              options={[
                { value: "dark", label: t("interface.theme.dark") },
                { value: "oled", label: t("interface.theme.oled") },
                { value: "light", label: t("interface.theme.light") },
                { value: "system", label: t("interface.theme.system") },
              ]}
              onChange={(v) => {
                const next = v as ThemeChoice;
                setUiTheme(next);
                store.setDrafting({ uiTheme: next });
              }}
            />
          </label>

          <label className="frow" style={{ display: "grid", gridTemplateColumns: "165px 1fr", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 12, fontWeight: 500 }}>{t("firstBoot.surface.label")}</span>
            <Select
              ariaLabel={t("firstBoot.surface.label")}
              value={surface}
              options={[
                { value: "ribbon", label: t("firstBoot.surface.ribbon") },
                { value: "toolbars", label: t("firstBoot.surface.toolbars") },
                { value: "both", label: t("firstBoot.surface.both") },
              ]}
              onChange={(v) => setSurface(v as SurfaceMode)}
            />
          </label>

          <label className="frow" style={{ display: "grid", gridTemplateColumns: "165px 1fr", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 12, fontWeight: 500 }}>{t("3d.vportArrangement.label")}</span>
            <Select
              ariaLabel={t("3d.vportArrangement.label")}
              value={vportMode}
              options={[
                { value: "third-angle", label: t("3d.vport.thirdAngle") },
                { value: "first-angle", label: t("3d.vport.firstAngle") },
              ]}
              onChange={(v) => {
                setTouchedVport(true);
                setVportMode(v as ProjectionChoice);
              }}
            />
          </label>
        </div>
        <div className="modal-foot" style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "10px 16px" }}>
          <button type="button" className="btn" onClick={skipDefaults}>
            {t("firstBoot.btn.skip")}
          </button>
          <button ref={startBtnRef} type="button" className="btn btn-primary" onClick={applyAndStart}>
            {t("firstBoot.btn.start")}
          </button>
        </div>
      </div>
    </div>
  );
}
