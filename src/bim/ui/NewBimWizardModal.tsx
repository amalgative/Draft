/**
 * New BIM Project Setup Wizard Modal — 1-screen project setup creating Levels,
 * structural Grids, Pochè style, Shared Coordinates, starter composite Assemblies,
 * and initial Plan / Elevation / Section views.
 */

import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { withPrecisionDefaults, type BaseUnit, type LengthType } from "../../engine/units/units";
import { isImperialUnit } from "../../commands/file/newBimOptions";
import { setUnitsOf, unitsOf } from "../../state/documents";
import { precisionDefaults, useSettingsStore } from "../../state/settingsStore";
import { useModalFocus } from "../../ui/common/modalFocus";
import { ModalPortal } from "../../ui/common/ModalPortal";
import { Select } from "../../ui/common/Select";
import {
  applyBimProjectSetup,
  DEFAULT_BIM_PROJECT_SETUP,
  type BimProjectSetupSpec,
  type BimStarterKit,
} from "../element/multiStorey";
import { syncEmitted } from "../element/sync";
import { getBimState, notifyBimState } from "../state/bimDocumentStore";

const MM_PER_FOOT = 304.8;

function mmToFt(mm: number): number {
  return Math.round((mm / MM_PER_FOOT) * 10) / 10;
}

export interface NewBimWizardModalProps {
  readonly open: boolean;
  readonly drawing: Drawing;
  readonly onClose: () => void;
}

export function NewBimWizardModal({ open, drawing, onClose }: NewBimWizardModalProps) {
  useLanguage();
  const modalRef = useRef<HTMLDivElement>(null);
  useModalFocus(modalRef, { open });
  const [spec, setSpec] = useState<BimProjectSetupSpec>(DEFAULT_BIM_PROJECT_SETUP);
  const [projectName, setProjectName] = useState("");
  const [projectNumber, setProjectNumber] = useState("");
  const [lengthType, setLengthType] = useState<LengthType>(() => unitsOf(drawing).lengthType);
  const [baseUnit, setBaseUnit] = useState<BaseUnit>(() => unitsOf(drawing).baseUnit);

  useEffect(() => {
    if (!open) return;
    const current = getBimState(drawing);
    const u = unitsOf(drawing);
    setLengthType(u.lengthType);
    setBaseUnit(u.baseUnit);
    if (current) {
      setProjectName(current.model.project.name);
      setProjectNumber(current.model.project.number);
      setSpec((prev) => ({
        ...prev,
        pocheStyle: current.model.project.cutPocheDefault === "hatch" ? "hatch" : "solid",
        trueNorthDeg: current.model.project.sharedCoordinates?.trueNorthDeg ?? prev.trueNorthDeg,
      }));
    }
  }, [open, drawing]);

  const state = getBimState(drawing);
  if (!open || !state) return null;

  const imperial = isImperialUnit(baseUnit);

  const update = <K extends keyof BimProjectSetupSpec>(key: K, val: BimProjectSetupSpec[K]) => {
    setSpec((prev) => ({ ...prev, [key]: val }));
  };

  const handleApply = () => {
    const trimmedName = projectName.trim();
    const trimmedNumber = projectNumber.trim();
    state.model.project.name = trimmedName;
    state.model.project.number = trimmedNumber;
    if (trimmedName) drawing.name = trimmedName;
    const nextUnits = withPrecisionDefaults(
      { ...unitsOf(drawing), lengthType, baseUnit },
      precisionDefaults(),
    );
    setUnitsOf(drawing, nextUnits);
    useSettingsStore.getState().setUnits(nextUnits);
    applyBimProjectSetup(state.model, { ...spec, imperial });
    syncEmitted(drawing, state.model, t("bim.wizard.applyAction"));
    notifyBimState(drawing);
    onClose();
  };

  return (
    <ModalPortal onEscape={onClose}>
    <div
      ref={modalRef}
      className="titleblock-modal-backdrop"
      data-testid="bim-project-wizard-modal"
      role="dialog"
      aria-modal="true"
      aria-label={t("bim.wizard.modalTitle")}
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 540,
          maxWidth: "95vw",
          maxHeight: "90vh",
          overflowY: "auto",
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: 6,
          boxShadow: "0 18px 48px rgba(0,0,0,0.45)",
          display: "flex",
          flexDirection: "column",
          gap: 12,
          padding: 16,
          color: "var(--text)",
          fontSize: 12,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong style={{ fontSize: 14 }}>{t("bim.wizard.modalTitle")}</strong>
          <button type="button" onClick={onClose} style={{ padding: "4px 10px" }}>
            {t("bim.assembly.close")}
          </button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("bim.wizard.projectName")}</span>
            <input
              type="text"
              data-testid="bim-wizard-project-name"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              style={{ background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 4, padding: "4px 6px" }}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("bim.wizard.projectNumber")}</span>
            <input
              type="text"
              data-testid="bim-wizard-project-number"
              value={projectNumber}
              onChange={(e) => setProjectNumber(e.target.value)}
              style={{ background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 4, padding: "4px 6px" }}
            />
          </label>
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("units.prompt.lengthFormat")}</span>
            <Select
              ariaLabel={t("units.prompt.lengthFormat")}
              value={lengthType}
              options={[
                { value: "decimal", label: t("units.format.decimal") },
                { value: "architectural", label: t("units.format.architectural") },
                { value: "engineering", label: t("units.format.engineering") },
                { value: "fractional", label: t("units.format.fractional") },
              ]}
              onChange={(v) => setLengthType(v as LengthType)}
            />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("units.prompt.baseUnit")}</span>
            <Select
              ariaLabel={t("units.prompt.baseUnit")}
              value={baseUnit}
              options={[
                { value: "inches", label: t("units.base.inches") },
                { value: "feet", label: t("units.base.feet") },
                { value: "millimeters", label: t("units.base.millimeters") },
                { value: "centimeters", label: t("units.base.centimeters") },
                { value: "meters", label: t("units.base.meters") },
              ]}
              onChange={(v) => {
                const next = v as BaseUnit;
                setBaseUnit(next);
                const metric =
                  next === "millimeters" || next === "centimeters" || next === "meters";
                setLengthType((prev) =>
                  metric && (prev === "architectural" || prev === "engineering")
                    ? "decimal"
                    : !metric && prev === "decimal"
                      ? "architectural"
                      : prev,
                );
              }}
            />
          </div>
          <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("bim.wizard.stories")}</span>
            <input
              type="number"
              data-testid="bim-wizard-stories"
              min={1}
              max={20}
              value={spec.stories}
              onChange={(e) => update("stories", Math.max(1, Number(e.target.value) || 1))}
              style={{ background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 4, padding: "4px 6px" }}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
              {imperial ? t("bim.wizard.floorHeightFt") : t("bim.wizard.floorHeight")}
            </span>
            <input
              type="number"
              data-testid="bim-wizard-f2f"
              min={imperial ? 7 : 2200}
              max={imperial ? 26 : 8000}
              step={imperial ? 0.5 : 100}
              value={imperial ? mmToFt(spec.floorToFloorMm) : spec.floorToFloorMm}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (!Number.isFinite(v) || v <= 0) return;
                const mm = imperial ? Math.round(v * MM_PER_FOOT) : Math.round(v);
                update("floorToFloorMm", Math.max(2200, Math.min(8000, mm)));
              }}
              style={{ background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 4, padding: "4px 6px" }}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("bim.wizard.gridX")}</span>
            <input
              type="number"
              min={0}
              max={12}
              value={spec.gridXCount}
              onChange={(e) => update("gridXCount", Math.max(0, Number(e.target.value) || 0))}
              style={{ background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 4, padding: "4px 6px" }}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("bim.wizard.gridY")}</span>
            <input
              type="number"
              min={0}
              max={12}
              value={spec.gridYCount}
              onChange={(e) => update("gridYCount", Math.max(0, Number(e.target.value) || 0))}
              style={{ background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 4, padding: "4px 6px" }}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
              {imperial ? t("bim.wizard.gridSpacingFt") : t("bim.wizard.gridSpacing")}
            </span>
            <input
              type="number"
              min={imperial ? 5 : 1500}
              max={imperial ? 65 : 20000}
              step={imperial ? 1 : 500}
              value={imperial ? mmToFt(spec.gridSpacingMm) : spec.gridSpacingMm}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (!Number.isFinite(v) || v <= 0) return;
                const mm = imperial ? Math.round(v * MM_PER_FOOT) : Math.round(v);
                update("gridSpacingMm", Math.max(1500, Math.min(20000, mm)));
              }}
              style={{ background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 4, padding: "4px 6px" }}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("bim.wizard.pocheStyle")}</span>
            <Select
              ariaLabel={t("bim.wizard.pocheStyle")}
              value={spec.pocheStyle}
              options={[
                { value: "solid", label: t("bim.wizard.pocheSolid") },
                { value: "hatch", label: t("bim.wizard.pocheHatch") },
              ]}
              onChange={(v) => update("pocheStyle", v as "solid" | "hatch")}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("bim.wizard.starterKit")}</span>
            <Select
              ariaLabel={t("bim.wizard.starterKit")}
              value={spec.starterKit}
              options={[
                { value: "architectural", label: t("bim.wizard.kitArch") },
                { value: "structural", label: t("bim.wizard.kitStruct") },
                { value: "minimal", label: t("bim.wizard.kitMinimal") },
              ]}
              onChange={(v) => update("starterKit", v as BimStarterKit)}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("bim.wizard.trueNorth")}</span>
            <input
              type="number"
              min={-180}
              max={180}
              step={5}
              value={spec.trueNorthDeg}
              onChange={(e) => update("trueNorthDeg", Number(e.target.value) || 0)}
              style={{ background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 4, padding: "4px 6px" }}
            />
          </label>
        </div>

        <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={spec.basementEnabled}
            onChange={(e) => update("basementEnabled", e.target.checked)}
          />
          <span>{t("bim.wizard.includeBasement")}</span>
        </label>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button
            type="button"
            data-testid="bim-wizard-apply-btn"
            onClick={handleApply}
            style={{
              padding: "6px 14px",
              borderRadius: 4,
              border: "none",
              background: "var(--accent)",
              color: "#fff",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {t("bim.wizard.applyBtn")}
          </button>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}
