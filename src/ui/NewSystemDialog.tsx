import { useEffect, useRef, useState } from "react";
import { t } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";
import { useModalFocus } from "./common/modalFocus";
import { Select } from "./common/Select";
import { useSettingsStore } from "../state/settingsStore";
import { defaultDrawingUnitsFor } from "../engine/units/unitSystem";
import { baseUnitName, lengthTypeName } from "../engine/units/units";
import { categoryText, nameProblem } from "../commands/file/systemCommands";
import { serveNewSystem, type NewSystemOptions } from "./newSystemRequest";

function defaultOptions(): NewSystemOptions {
  const d = useSettingsStore.getState().drafting;
  const u = defaultDrawingUnitsFor(d.language, d.defaultUnitSystem);
  return {
    name: "",
    category: "",
    lengthType: u.lengthType,
    baseUnit: u.baseUnit,
  };
}

/**
 * New System Definition (`.amsys`) startup dialog — matches `NewFileDialog`
 * so creating a parametric system from the menu asks for name, category, and
 * drawing units instead of dropping straight into sequential CLI prompts.
 */
export function NewSystemDialog() {
  useLanguage();
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<NewSystemOptions>(defaultOptions);
  const resolveRef = useRef<((o: NewSystemOptions | null) => void) | null>(null);

  useEffect(
    () =>
      serveNewSystem((resolve) => {
        resolveRef.current = resolve;
        setOptions(defaultOptions());
        setOpen(true);
      }),
    [],
  );

  const frameRef = useRef<HTMLDivElement | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  useModalFocus(frameRef, { open, initial: nameRef });

  if (!open) return null;

  const problem = nameProblem(options.name) ?? categoryText(options.category);
  const finish = (o: NewSystemOptions | null) => {
    resolveRef.current?.(o);
    resolveRef.current = null;
    setOpen(false);
  };
  const set = <K extends keyof NewSystemOptions>(key: K, value: NewSystemOptions[K]) =>
    setOptions((o) => ({ ...o, [key]: value }));

  const summary = t("newFile.describe.units", {
    format: lengthTypeName(options.lengthType),
    unit: baseUnitName(options.baseUnit),
  });

  return (
    <div className="modal-backdrop" onClick={() => finish(null)}>
      <div
        ref={frameRef}
        className="modal newfile"
        data-testid="new-system-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("cmd.file.newSystem.title")}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            finish(null);
            return;
          }
          if (e.key !== "Enter" || e.defaultPrevented || problem) return;
          const el = e.target as HTMLElement;
          if (el.closest("button") && !el.closest(".uisel")) return;
          e.preventDefault();
          finish(options);
        }}
      >
        <header className="modal-head">
          <strong>{t("cmd.file.newSystem.title")}</strong>
        </header>

        <div className="modal-body newfile-body">
          <section className="newfile-group">
            <label className="frow">
              <span>
                <span className="newfile-label">{t("system.prompt.name")}</span>
              </span>
              <input
                ref={nameRef}
                type="text"
                data-testid="new-system-name"
                aria-label={t("system.prompt.name")}
                value={options.name}
                onChange={(e) => set("name", e.target.value)}
              />
            </label>
            <label className="frow">
              <span>
                <span className="newfile-label">{t("system.prompt.category")}</span>
              </span>
              <input
                type="text"
                data-testid="new-system-category"
                aria-label={t("system.prompt.category")}
                value={options.category}
                onChange={(e) => set("category", e.target.value)}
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
              <Select
                ariaLabel={t("units.prompt.lengthFormat")}
                value={options.lengthType}
                options={[
                  { value: "decimal", label: t("units.format.decimal") },
                  { value: "architectural", label: t("units.format.architectural") },
                  { value: "engineering", label: t("units.format.engineering") },
                  { value: "fractional", label: t("units.format.fractional") },
                ]}
                onChange={(v: string) => set("lengthType", v as NewSystemOptions["lengthType"])}
              />
            </div>
            <div className="frow">
              <span>
                <span className="newfile-label">{t("units.prompt.baseUnit")}</span>
                <span className="hint">{t("newFile.hint.baseUnit")}</span>
              </span>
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
                  const baseUnit = v as NewSystemOptions["baseUnit"];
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
            </div>
          </section>
        </div>

        <footer className="modal-foot newfile-foot">
          <span className={problem ? "newfile-problem" : "newfile-summary"}>
            {problem ?? summary}
          </span>
          <span className="spacer" />
          <button type="button" className="btn" onClick={() => finish(null)}>
            {t("newFile.action.cancel")}
          </button>
          <button
            type="button"
            className="btn primary"
            data-testid="new-system-create"
            disabled={problem !== null}
            onClick={() => finish(options)}
          >
            {t("newFile.action.create")}
          </button>
        </footer>
      </div>
    </div>
  );
}
