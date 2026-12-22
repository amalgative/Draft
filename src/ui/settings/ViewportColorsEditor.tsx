import { useSettingsStore } from "../../state/settingsStore";
import { THEME_VIEWPORT_DEFAULTS, applyViewportColors, EMPTY_VISUAL_STYLE_BACKGROUNDS } from "../../theme/viewportColors";
import { VISUAL_STYLES, visualStyleLabel, type VisualStyle } from "../../engine/render3d/visualStyle";
import { bus } from "../../ipc/bus";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";

interface SwatchRowProps {
  label: string;
  value: string;
  fallback: string;
  testId: string;
  onChange: (next: string) => void;
}

function SwatchRow({ label, value, fallback, testId, onChange }: SwatchRowProps) {
  const shown = value || fallback;
  return (
    <div className="frow" style={{ alignItems: "center", gap: 8 }}>
      <span style={{ fontSize: 12, color: "var(--text)", minWidth: 0 }}>{label}</span>
      <span style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
        <input
          type="color"
          data-testid={testId}
          aria-label={label}
          value={shown}
          onChange={(e) => onChange(e.target.value)}
          style={{
            width: 30,
            height: 22,
            padding: 0,
            border: "1px solid var(--border-strong, var(--border))",
            borderRadius: 3,
            background: "transparent",
            cursor: "pointer",
          }}
        />
        <span style={{ fontFamily: "ui-monospace, monospace", fontSize: 11, color: "var(--text-dim)", minWidth: 62 }}>
          {value ? value : t("vpColors.themeDefault")}
        </span>
        <button
          type="button"
          className="btn-sm"
          disabled={!value}
          onClick={() => onChange("")}
          style={{ fontSize: 10.5, padding: "2px 6px" }}
        >
          {t("vpColors.reset")}
        </button>
      </span>
    </div>
  );
}

export function ViewportColorsEditor() {
  useLanguage();
  const themePreset = useSettingsStore((s) => s.theme.preset);
  const drafting = useSettingsStore((s) => s.drafting);
  const setDrafting = useSettingsStore((s) => s.setDrafting);
  const defaults = THEME_VIEWPORT_DEFAULTS[themePreset];

  const update = (patch: Partial<typeof drafting>) => {
    const next = { ...useSettingsStore.getState().drafting, ...patch };
    setDrafting(patch);
    applyViewportColors(useSettingsStore.getState().theme.preset, next);
    bus.emit("theme:changed", undefined);
  };

  const resetAll = () => {
    update({
      viewportBg2d: "",
      viewportBg3d: "",
      sheetBackdropColor: "",
      gridMinorColor: "",
      gridMajorColor: "",
      axisXColor: "",
      axisYColor: "",
      axisZColor: "",
      triadXColor: "",
      triadYColor: "",
      triadZColor: "",
      visualStyleBackgrounds: { ...EMPTY_VISUAL_STYLE_BACKGROUNDS },
    });
  };

  const setStyleBg = (style: VisualStyle, hex: string) => {
    const nextMap = { ...drafting.visualStyleBackgrounds, [style]: hex };
    update({ visualStyleBackgrounds: nextMap });
  };

  const groupTitle: React.CSSProperties = {
    fontSize: 10.5,
    fontWeight: 600,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    color: "var(--accent)",
    margin: "12px 0 4px",
  };

  return (
    <div data-testid="viewport-colors-editor" style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <span className="hint" style={{ margin: 0 }}>{t("vpColors.intro")}</span>
        <button
          type="button"
          data-testid="vp-colors-reset-all"
          onClick={resetAll}
          style={{
            padding: "3px 8px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg-elev)",
            color: "var(--text)",
            fontSize: 11,
            cursor: "pointer",
            flexShrink: 0,
          }}
        >
          {t("vpColors.resetAll")}
        </button>
      </div>

      <div style={groupTitle}>{t("vpColors.group.surfaces")}</div>
      <SwatchRow
        label={t("vpColors.bg2d")}
        value={drafting.viewportBg2d}
        fallback={defaults.bg2d}
        testId="vp-color-bg2d"
        onChange={(viewportBg2d) => update({ viewportBg2d })}
      />
      <SwatchRow
        label={t("vpColors.bg3d")}
        value={drafting.viewportBg3d}
        fallback={defaults.bg3d}
        testId="vp-color-bg3d"
        onChange={(viewportBg3d) => update({ viewportBg3d })}
      />
      <SwatchRow
        label={t("vpColors.sheetBackdrop")}
        value={drafting.sheetBackdropColor}
        fallback={defaults.sheetBackdrop}
        testId="vp-color-sheet"
        onChange={(sheetBackdropColor) => update({ sheetBackdropColor })}
      />

      <div style={groupTitle}>{t("vpColors.group.gridAxes")}</div>
      <SwatchRow
        label={t("vpColors.gridMinor")}
        value={drafting.gridMinorColor}
        fallback={defaults.gridMinor}
        testId="vp-color-grid-minor"
        onChange={(gridMinorColor) => update({ gridMinorColor })}
      />
      <SwatchRow
        label={t("vpColors.gridMajor")}
        value={drafting.gridMajorColor}
        fallback={defaults.gridMajor}
        testId="vp-color-grid-major"
        onChange={(gridMajorColor) => update({ gridMajorColor })}
      />
      <SwatchRow
        label={t("vpColors.axisX")}
        value={drafting.axisXColor}
        fallback={defaults.axisX}
        testId="vp-color-axis-x"
        onChange={(axisXColor) => update({ axisXColor })}
      />
      <SwatchRow
        label={t("vpColors.axisY")}
        value={drafting.axisYColor}
        fallback={defaults.axisY}
        testId="vp-color-axis-y"
        onChange={(axisYColor) => update({ axisYColor })}
      />
      <SwatchRow
        label={t("vpColors.axisZ")}
        value={drafting.axisZColor}
        fallback={defaults.axisZ}
        testId="vp-color-axis-z"
        onChange={(axisZColor) => update({ axisZColor })}
      />

      <div style={groupTitle}>{t("vpColors.group.arrows")}</div>
      <SwatchRow
        label={t("vpColors.triadX")}
        value={drafting.triadXColor}
        fallback={defaults.triadX}
        testId="vp-color-triad-x"
        onChange={(triadXColor) => update({ triadXColor })}
      />
      <SwatchRow
        label={t("vpColors.triadY")}
        value={drafting.triadYColor}
        fallback={defaults.triadY}
        testId="vp-color-triad-y"
        onChange={(triadYColor) => update({ triadYColor })}
      />
      <SwatchRow
        label={t("vpColors.triadZ")}
        value={drafting.triadZColor}
        fallback={defaults.triadZ}
        testId="vp-color-triad-z"
        onChange={(triadZColor) => update({ triadZColor })}
      />

      <div style={groupTitle}>{t("vpColors.group.shadeBg")}</div>
      {VISUAL_STYLES.map((style) => (
        <SwatchRow
          key={style}
          label={visualStyleLabel(style)}
          value={drafting.visualStyleBackgrounds?.[style] ?? ""}
          fallback={drafting.viewportBg3d || drafting.viewportBg2d || defaults.bg3d}
          testId={`vp-color-style-${style}`}
          onChange={(hex) => setStyleBg(style, hex)}
        />
      ))}
    </div>
  );
}
