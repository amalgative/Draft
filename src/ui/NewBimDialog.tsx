import { useEffect, useRef, useState } from "react";
import { t } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";
import { useModalFocus } from "./common/modalFocus";
import { Select } from "./common/Select";
import { useSettingsStore } from "../state/settingsStore";
import {
  defaultNewBimOptions,
  describeNewBim,
  isImperialUnit,
  type BimStarterKitOption,
  type NewBimOptions,
} from "../commands/file/newBimOptions";
import { serveNewBim } from "./newBimRequest";

const MM_PER_FOOT = 304.8;

function mmToFt(mm: number): number {
  return Math.round((mm / MM_PER_FOOT) * 10) / 10;
}

/**
 * New Building Model (`.ambd`) startup dialog — mirrors `NewFileDialog` so
 * launching BIM from Start Screen, File menu, or workspace switcher always
 * asks for project identity, drawing units (respecting `en-US`/pref defaults
 * instead of hardcoding metric), and initial building/grid parameters.
 */
export function NewBimDialog() {
  useLanguage();
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<NewBimOptions>(() => {
    const d = useSettingsStore.getState().drafting;
    return defaultNewBimOptions(d.language, d.defaultUnitSystem);
  });
  const resolveRef = useRef<((o: NewBimOptions | null) => void) | null>(null);

  useEffect(
    () =>
      serveNewBim((resolve) => {
        resolveRef.current = resolve;
        const d = useSettingsStore.getState().drafting;
        setOptions(defaultNewBimOptions(d.language, d.defaultUnitSystem));
        setOpen(true);
      }),
    [],
  );

  const frameRef = useRef<HTMLDivElement | null>(null);
  const createRef = useRef<HTMLButtonElement>(null);
  useModalFocus(frameRef, { open, initial: createRef });

  if (!open) return null;

  const imperial = isImperialUnit(options.baseUnit);

  const finish = (o: NewBimOptions | null) => {
    resolveRef.current?.(o);
    resolveRef.current = null;
    setOpen(false);
  };

  const set = <K extends keyof NewBimOptions>(key: K, value: NewBimOptions[K]) =>
    setOptions((o) => ({ ...o, [key]: value }));

  return (
    <div className="modal-backdrop" onClick={() => finish(null)}>
      <div
        ref={frameRef}
        className="modal newfile"
        data-testid="new-bim-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("cmd.file.newBim.title")}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            finish(null);
            return;
          }
          if (e.key !== "Enter" || e.defaultPrevented) return;
          const el = e.target as HTMLElement;
          if (el.closest("button") && !el.closest(".uisel")) return;
          e.preventDefault();
          finish(options);
        }}
      >
        <header className="modal-head">
          <strong>{t("cmd.file.newBim.title")}</strong>
        </header>

        <div className="modal-body newfile-body">
          <section className="newfile-group">
            <h3 className="newfile-head">{t("bim.wizard.head.project")}</h3>
            <label className="frow">
              <span>
                <span className="newfile-label">{t("bim.wizard.projectName")}</span>
              </span>
              <input
                type="text"
                data-testid="new-bim-project-name"
                aria-label={t("bim.wizard.projectName")}
                value={options.projectName}
                onChange={(e) => set("projectName", e.target.value)}
              />
            </label>
            <label className="frow">
              <span>
                <span className="newfile-label">{t("bim.wizard.projectNumber")}</span>
              </span>
              <input
                type="text"
                data-testid="new-bim-project-number"
                aria-label={t("bim.wizard.projectNumber")}
                value={options.projectNumber}
                onChange={(e) => set("projectNumber", e.target.value)}
              />
            </label>
          </section>

          <section className="newfile-group">
            <h3 className="newfile-head">{t("newFile.head.units")}</h3>
            <div className="frow">
              <span>
                <span className="newfile-label">{t("units.prompt.lengthFormat")}</span>
                <span className="hint">{t("newFile.hint.lengthFormat")}</span>
              </span>
              <span data-testid="new-bim-length-type">
                <Select
                  ariaLabel={t("units.prompt.lengthFormat")}
                  value={options.lengthType}
                  options={[
                    { value: "decimal", label: t("units.format.decimal") },
                    { value: "architectural", label: t("units.format.architectural") },
                    { value: "engineering", label: t("units.format.engineering") },
                    { value: "fractional", label: t("units.format.fractional") },
                  ]}
                  onChange={(v: string) => set("lengthType", v as NewBimOptions["lengthType"])}
                />
              </span>
            </div>
            <div className="frow">
              <span>
                <span className="newfile-label">{t("units.prompt.baseUnit")}</span>
                <span className="hint">{t("newFile.hint.baseUnit")}</span>
              </span>
              <span data-testid="new-bim-base-unit">
                <Select
                  ariaLabel={t("units.prompt.baseUnit")}
                  value={options.baseUnit}
                  options={[
                    { value: "inches", label: t("units.base.inches") },
                    { value: "feet", label: t("units.base.feet") },
                    { value: "millimeters", label: t("units.base.millimeters") },
                    { value: "centimeters", label: t("units.base.centimeters") },
                    { value: "meters", label: t("units.base.meters") },
                  ]}
                  onChange={(v: string) => {
                    const baseUnit = v as NewBimOptions["baseUnit"];
                    const metric =
                      baseUnit === "millimeters" ||
                      baseUnit === "centimeters" ||
                      baseUnit === "meters";
                    setOptions((o) => ({
                      ...o,
                      baseUnit,
                      ...(metric &&
                      (o.lengthType === "architectural" || o.lengthType === "engineering")
                        ? { lengthType: "decimal" }
                        : !metric && o.lengthType === "decimal"
                          ? { lengthType: "architectural" }
                          : {}),
                    }));
                  }}
                />
              </span>
            </div>
          </section>

          <section className="newfile-group">
            <h3 className="newfile-head">{t("bim.wizard.head.building")}</h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 }}>
              <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("bim.wizard.stories")}</span>
                <input
                  type="number"
                  data-testid="new-bim-stories"
                  min={1}
                  max={20}
                  value={options.stories}
                  onChange={(e) => set("stories", Math.max(1, Number(e.target.value) || 1))}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
                  {imperial ? t("bim.wizard.floorHeightFt") : t("bim.wizard.floorHeight")}
                </span>
                <input
                  type="number"
                  data-testid="new-bim-f2f"
                  min={imperial ? 7 : 2200}
                  max={imperial ? 26 : 8000}
                  step={imperial ? 0.5 : 100}
                  value={imperial ? mmToFt(options.floorToFloorMm) : options.floorToFloorMm}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (!Number.isFinite(v) || v <= 0) return;
                    const mm = imperial ? Math.round(v * MM_PER_FOOT) : Math.round(v);
                    set("floorToFloorMm", Math.max(2200, Math.min(8000, mm)));
                  }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("bim.wizard.gridX")}</span>
                <input
                  type="number"
                  min={0}
                  max={12}
                  value={options.gridXCount}
                  onChange={(e) => set("gridXCount", Math.max(0, Number(e.target.value) || 0))}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("bim.wizard.gridY")}</span>
                <input
                  type="number"
                  min={0}
                  max={12}
                  value={options.gridYCount}
                  onChange={(e) => set("gridYCount", Math.max(0, Number(e.target.value) || 0))}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
                  {imperial ? t("bim.wizard.gridSpacingFt") : t("bim.wizard.gridSpacing")}
                </span>
                <input
                  type="number"
                  data-testid="new-bim-grid-spacing"
                  min={imperial ? 5 : 1500}
                  max={imperial ? 65 : 20000}
                  step={imperial ? 1 : 500}
                  value={imperial ? mmToFt(options.gridSpacingMm) : options.gridSpacingMm}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (!Number.isFinite(v) || v <= 0) return;
                    const mm = imperial ? Math.round(v * MM_PER_FOOT) : Math.round(v);
                    set("gridSpacingMm", Math.max(1500, Math.min(20000, mm)));
                  }}
                />
              </label>
              <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("bim.wizard.pocheStyle")}</span>
                <Select
                  ariaLabel={t("bim.wizard.pocheStyle")}
                  value={options.pocheStyle}
                  options={[
                    { value: "solid", label: t("bim.wizard.pocheSolid") },
                    { value: "hatch", label: t("bim.wizard.pocheHatch") },
                  ]}
                  onChange={(v: string) => set("pocheStyle", v as "solid" | "hatch")}
                />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("bim.wizard.starterKit")}</span>
                <Select
                  ariaLabel={t("bim.wizard.starterKit")}
                  value={options.starterKit}
                  options={[
                    { value: "architectural", label: t("bim.wizard.kitArch") },
                    { value: "structural", label: t("bim.wizard.kitStruct") },
                    { value: "minimal", label: t("bim.wizard.kitMinimal") },
                  ]}
                  onChange={(v: string) => set("starterKit", v as BimStarterKitOption)}
                />
              </div>
              <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("bim.wizard.trueNorth")}</span>
                <input
                  type="number"
                  min={-180}
                  max={180}
                  step={5}
                  value={options.trueNorthDeg}
                  onChange={(e) => set("trueNorthDeg", Number(e.target.value) || 0)}
                />
              </label>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: 12 }}>
              <input
                type="checkbox"
                checked={options.basementEnabled}
                onChange={(e) => set("basementEnabled", e.target.checked)}
              />
              <span>{t("bim.wizard.includeBasement")}</span>
            </label>
          </section>
        </div>

        <footer className="modal-foot newfile-foot">
          <span className="newfile-summary">{describeNewBim(options)}</span>
          <span className="spacer" />
          <button type="button" className="btn" onClick={() => finish(null)}>
            {t("newFile.action.cancel")}
          </button>
          <button
            ref={createRef}
            type="button"
            className="btn primary"
            data-testid="new-bim-create"
            onClick={() => finish(options)}
          >
            {t("newFile.action.create")}
          </button>
        </footer>
      </div>
    </div>
  );
}
