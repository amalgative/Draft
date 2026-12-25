/**
 * New BIM Project Setup Wizard Modal — 1-screen project setup creating Levels,
 * structural Grids, Pochè style, Shared Coordinates, starter composite Assemblies,
 * and initial Plan / Elevation / Section views.
 */

import { useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { useModalFocus } from "../../ui/common/modalFocus";
import { ModalPortal } from "../../ui/common/ModalPortal";
import {
  applyBimProjectSetup,
  DEFAULT_BIM_PROJECT_SETUP,
  type BimProjectSetupSpec,
  type BimStarterKit,
} from "../element/multiStorey";
import { syncEmitted } from "../element/sync";
import { getBimState, notifyBimState } from "../state/bimDocumentStore";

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

  const state = getBimState(drawing);
  if (!open || !state) return null;

  const update = <K extends keyof BimProjectSetupSpec>(key: K, val: BimProjectSetupSpec[K]) => {
    setSpec((prev) => ({ ...prev, [key]: val }));
  };

  const handleApply = () => {
    applyBimProjectSetup(state.model, spec);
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
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("bim.wizard.floorHeight")}</span>
            <input
              type="number"
              data-testid="bim-wizard-f2f"
              min={2200}
              max={8000}
              step={100}
              value={spec.floorToFloorMm}
              onChange={(e) => update("floorToFloorMm", Math.max(2200, Number(e.target.value) || 3200))}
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
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("bim.wizard.gridSpacing")}</span>
            <input
              type="number"
              min={1500}
              max={20000}
              step={500}
              value={spec.gridSpacingMm}
              onChange={(e) => update("gridSpacingMm", Math.max(1500, Number(e.target.value) || 5000))}
              style={{ background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 4, padding: "4px 6px" }}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("bim.wizard.pocheStyle")}</span>
            <select
              value={spec.pocheStyle}
              onChange={(e) => update("pocheStyle", e.target.value as "solid" | "hatch")}
              style={{ background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 4, padding: "4px 6px" }}
            >
              <option value="solid">{t("bim.wizard.pocheSolid")}</option>
              <option value="hatch">{t("bim.wizard.pocheHatch")}</option>
            </select>
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("bim.wizard.starterKit")}</span>
            <select
              value={spec.starterKit}
              onChange={(e) => update("starterKit", e.target.value as BimStarterKit)}
              style={{ background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 4, padding: "4px 6px" }}
            >
              <option value="architectural">{t("bim.wizard.kitArch")}</option>
              <option value="structural">{t("bim.wizard.kitStruct")}</option>
              <option value="minimal">{t("bim.wizard.kitMinimal")}</option>
            </select>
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
