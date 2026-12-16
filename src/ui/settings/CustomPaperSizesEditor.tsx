import { useState } from "react";
import { PAPER_SIZES, type CustomPaperSize } from "../../engine/scene/layout";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { useSettingsStore } from "../../state/settingsStore";
import { Select } from "../common/Select";

/** Settings editor for managing user-defined custom paper stocks. */
export function CustomPaperSizesEditor() {
  useLanguage();
  const customPaperSizes = useSettingsStore((s) => s.drafting.customPaperSizes);
  const baseUnit = useSettingsStore((s) => s.units.baseUnit);
  const setDrafting = useSettingsStore((s) => s.setDrafting);

  const defaultUnit: CustomPaperSize["unit"] =
    baseUnit === "millimeters" || baseUnit === "centimeters" || baseUnit === "meters"
      ? "millimeters"
      : "inches";

  const [name, setName] = useState("");
  const [width, setWidth] = useState("");
  const [height, setHeight] = useState("");
  const [unit, setUnit] = useState<CustomPaperSize["unit"]>(defaultUnit);
  const [error, setError] = useState<string | null>(null);

  const addPaper = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t("paperSize.validate.nameRequired"));
      return;
    }
    const builtinLower = new Set(Object.keys(PAPER_SIZES).map((k) => k.toLowerCase()));
    if (builtinLower.has(trimmed.toLowerCase())) {
      setError(t("paperSize.validate.builtin"));
      return;
    }
    const w = Number(width.trim());
    const h = Number(height.trim());
    if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(h) || h <= 0) {
      setError(t("paperSize.validate.positiveNumber"));
      return;
    }
    const entry: CustomPaperSize = { name: trimmed, width: w, height: h, unit };
    const next = [...customPaperSizes.filter((c) => c.name.toLowerCase() !== trimmed.toLowerCase()), entry];
    setDrafting({ customPaperSizes: next });
    setName("");
    setWidth("");
    setHeight("");
    setError(null);
  };

  const removePaper = (targetName: string) => {
    setDrafting({
      customPaperSizes: customPaperSizes.filter((c) => c.name !== targetName),
    });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 14 }}>
      <p className="hint">{t("paperSize.ui.description")}</p>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("paperSize.ui.namePlaceholder")}
          aria-label={t("paperSize.ui.nameLabel")}
          style={{ width: 130 }}
        />
        <input
          type="number"
          min="0.01"
          step="any"
          value={width}
          onChange={(e) => setWidth(e.target.value)}
          placeholder={t("paperSize.ui.widthPlaceholder")}
          aria-label={t("paperSize.ui.widthLabel")}
          style={{ width: 76 }}
        />
        <input
          type="number"
          min="0.01"
          step="any"
          value={height}
          onChange={(e) => setHeight(e.target.value)}
          placeholder={t("paperSize.ui.heightPlaceholder")}
          aria-label={t("paperSize.ui.heightLabel")}
          style={{ width: 76 }}
        />
        <Select
          ariaLabel={t("paperSize.ui.unitLabel")}
          value={unit}
          options={[
            { value: "inches", label: t("paperSize.unit.inches") },
            { value: "millimeters", label: t("paperSize.unit.millimeters") },
          ]}
          onChange={(v) => setUnit(v)}
        />
        <button type="button" className="btn" onClick={addPaper}>
          {t("paperSize.ui.add")}
        </button>
      </div>

      {error && (
        <p className="hint" style={{ color: "var(--danger, #e57373)" }}>
          {error}
        </p>
      )}

      {customPaperSizes.length === 0 ? (
        <p className="hint">{t("paperSize.echo.none")}</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {customPaperSizes.map((c) => (
            <div
              key={c.name}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                padding: "4px 8px",
                border: "1px solid var(--border)",
                borderRadius: 4,
              }}
            >
              <span>
                {t("paperSize.echo.entry", {
                  name: c.name,
                  width: c.width,
                  height: c.height,
                  unit: c.unit === "millimeters" ? t("paperSize.unit.mm") : t("paperSize.unit.in"),
                })}
              </span>
              <button
                type="button"
                className="btn"
                onClick={() => removePaper(c.name)}
              >
                {t("paperSize.ui.remove")}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
