/**
 * **Create BIM View** modal (`dialog:bimCreateView`).
 * Replaces CLI prompts for `bim.view`, `bim.section`, `bim.elevation`,
 * `bim.callout`, and `bim.legend` with a single clean form.
 */

import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { useModalFocus } from "../../ui/common/modalFocus";
import { ModalPortal } from "../../ui/common/ModalPortal";
import { Select } from "../../ui/common/Select";
import { bimScaleOptions, formatBimLength, isImperialUnit } from "../../commands/file/newBimOptions";
import { unitsOf } from "../../state/documents";
import { useSettingsStore } from "../../state/settingsStore";
import { makeView, type ViewType } from "../views/view";
import { sortedByElevation } from "../element/datum/level";
import { nextViewportPlacement, autoArrangeSheetViewports } from "../views/sheetComposer";
import { syncEmitted } from "../element/sync";
import { getBimState, notifyBimState } from "../state/bimDocumentStore";

export type CreateViewChoice =
  | "plan"
  | "rcp"
  | "framing"
  | "threeD"
  | "section"
  | "elevation"
  | "callout"
  | "legend";

const KIND_TO_VIEW: Record<CreateViewChoice, ViewType> = {
  plan: "plan",
  rcp: "reflectedCeilingPlan",
  framing: "plan",
  threeD: "threeD",
  section: "section",
  elevation: "elevation",
  callout: "callout",
  legend: "draftingView",
};

const KIND_OPTIONS: readonly { readonly value: CreateViewChoice; readonly labelKey: StringKey }[] = [
  { value: "plan", labelKey: "bim.viewKind.plan" },
  { value: "rcp", labelKey: "bim.viewKind.rcp" },
  { value: "framing", labelKey: "bim.viewKind.framing" },
  { value: "threeD", labelKey: "bim.viewKind.threeD" },
  { value: "section", labelKey: "bim.viewKind.section" },
  { value: "elevation", labelKey: "bim.viewKind.elevation" },
  { value: "callout", labelKey: "bim.viewKind.callout" },
  { value: "legend", labelKey: "bim.viewKind.legend" },
];

export function BimCreateViewModal({
  open,
  drawing,
  initialKind = "plan",
  onClose,
}: {
  open: boolean;
  drawing: Drawing;
  initialKind?: CreateViewChoice;
  onClose: () => void;
}) {
  useLanguage();
  useSettingsStore((s) => s.units.baseUnit);
  const modalRef = useRef<HTMLDivElement>(null);
  useModalFocus(modalRef, { open });
  const [kind, setKind] = useState<CreateViewChoice>(initialKind);
  const [name, setName] = useState("");
  const [levelId, setLevelId] = useState("");
  const [scale, setScale] = useState<number>(100);
  const [placeSheetId, setPlaceSheetId] = useState("");
  const [activate, setActivate] = useState(true);

  useEffect(() => {
    if (!open) return;
    setKind(initialKind);
    const state = getBimState(drawing);
    const levels = state ? sortedByElevation(state.model.levels()) : [];
    const defaultLvl = state?.model.activeLevel() ?? levels[0];
    setLevelId(defaultLvl?.id ?? "");
    const count = (state?.model.views().length ?? 0) + 1;
    setName(
      initialKind === "plan" && defaultLvl
        ? `${defaultLvl.name} Plan`
        : initialKind === "rcp" && defaultLvl
          ? `${defaultLvl.name} RCP`
          : initialKind === "framing" && defaultLvl
            ? `${defaultLvl.name} Framing`
            : `${initialKind.toUpperCase()} ${count}`,
    );
    setScale(
      isImperialUnit(unitsOf(drawing).baseUnit)
        ? initialKind === "callout"
          ? 12
          : 48
        : initialKind === "callout"
          ? 20
          : 100,
    );
    setPlaceSheetId("");
  }, [open, initialKind, drawing]);

  if (!open) return null;
  const state = getBimState(drawing);
  if (!state) return null;
  const levels = sortedByElevation(state.model.levels());
  const sheets = state.model.sheets();

  const handleCreate = () => {
    const clean = name.trim() || [t("bim.createViewModal.kind"), String(state.model.views().length + 1)].join(" ");
    const v = makeView(
      state.model.mint(),
      clean,
      KIND_TO_VIEW[kind],
      kind === "plan" || kind === "rcp" || kind === "framing" ? levelId || undefined : undefined,
    );
    v.scale = scale;
    state.model.addView(v);
    if (placeSheetId) {
      const sheet = state.model.sheet(placeSheetId);
      if (sheet) {
        const slot = nextViewportPlacement(state.model, sheet);
        sheet.viewports.push({
          id: state.model.mint(),
          viewId: v.id,
          at: slot.at,
          widthMm: slot.widthMm,
          heightMm: slot.heightMm,
          showTitle: true,
        });
        autoArrangeSheetViewports(state.model, sheet);
      }
    }
    if (activate) state.model.setActiveView(v.id);
    syncEmitted(drawing, state.model, "BIM View");
    notifyBimState(drawing);
    onClose();
  };

  return (
    <ModalPortal onEscape={onClose}>
      <div
        ref={modalRef}
        data-testid="bim-create-view-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("bim.createViewModal.title")}
        onClick={onClose}
        style={backdropStyle}
      >
        <div onClick={(e) => e.stopPropagation()} style={cardStyle}>
          <div style={headerStyle}>
            <strong style={{ fontSize: 13.5 }}>{t("bim.createViewModal.title")}</strong>
            <button type="button" onClick={onClose} style={ghostBtn}>×</button>
          </div>
          <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10, fontSize: 12 }}>
            <div style={col}>
              <span style={lbl}>{t("bim.createViewModal.kind")}</span>
              <span data-testid="bim-create-view-kind">
                <Select
                  ariaLabel={t("bim.createViewModal.kind")}
                  value={kind}
                  options={KIND_OPTIONS.map((o) => ({ value: o.value, label: t(o.labelKey) }))}
                  onChange={(v) => setKind(v as CreateViewChoice)}
                />
              </span>
            </div>
            <label style={col}>
              <span style={lbl}>{t("bim.prompt.viewName")}</span>
              <input
                type="text"
                data-testid="bim-create-view-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                style={inputStyle}
              />
            </label>
            {(kind === "plan" || kind === "rcp" || kind === "framing") && levels.length > 0 && (
              <div style={col}>
                <span style={lbl}>{t("bim.metric.levels")}</span>
                <Select
                  ariaLabel={t("bim.metric.levels")}
                  value={levelId}
                  options={levels.map((l) => ({
                    value: l.id,
                    label: l.name + " (" + formatBimLength(l.elevation, unitsOf(drawing).baseUnit) + ")",
                  }))}
                  onChange={(v) => setLevelId(v)}
                />
              </div>
            )}
            <div style={col}>
              <span style={lbl}>{t("bim.views.scale")}</span>
              <Select
                ariaLabel={t("bim.views.scale")}
                value={String(scale)}
                options={bimScaleOptions(unitsOf(drawing).baseUnit, scale).map((o) => ({
                  value: String(o.denominator),
                  label: o.label,
                }))}
                onChange={(v) => setScale(Number(v))}
              />
            </div>
            {sheets.length > 0 && (
              <div style={col}>
                <span style={lbl}>{t("bim.createViewModal.placeOnSheet")}</span>
                <span data-testid="bim-create-view-sheet">
                  <Select
                    ariaLabel={t("bim.createViewModal.placeOnSheet")}
                    value={placeSheetId}
                    options={[
                      { value: "", label: t("bim.quickDialogs.noView") },
                      ...sheets.map((sh) => ({ value: sh.id, label: sh.number + " — " + sh.name })),
                    ]}
                    onChange={(v) => setPlaceSheetId(v)}
                  />
                </span>
              </div>
            )}
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: 11.5 }}>
              <input type="checkbox" checked={activate} onChange={(e) => setActivate(e.target.checked)} />
              {t("bim.createViewModal.openAfter")}
            </label>
          </div>
          <div style={footerStyle}>
            <button type="button" onClick={onClose} style={ghostBtn}>{t("bim.assembly.close")}</button>
            <button type="button" data-testid="bim-create-view-confirm" onClick={handleCreate} style={primaryBtn}>
              {t("bim.createViewModal.createBtn")}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}

const backdropStyle: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "rgba(0,0,0,0.55)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 16,
  zIndex: 1000,
};

const cardStyle: React.CSSProperties = {
  width: 400,
  maxWidth: "94vw",
  background: "var(--bg-panel)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  overflow: "hidden",
  color: "var(--text)",
  boxShadow: "0 18px 48px rgba(0,0,0,0.38)",
};

const headerStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "10px 14px",
  borderBottom: "1px solid var(--border)",
};

const footerStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "flex-end",
  gap: 8,
  padding: "10px 14px",
  borderTop: "1px solid var(--border)",
  background: "var(--bg-elev)",
};

const col: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 4 };
const lbl: React.CSSProperties = { fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)", textTransform: "uppercase" };
const inputStyle: React.CSSProperties = {
  padding: "5px 8px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 12,
};
const ghostBtn: React.CSSProperties = {
  padding: "4px 10px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11,
  cursor: "pointer",
};
const primaryBtn: React.CSSProperties = {
  padding: "5px 12px",
  borderRadius: 4,
  border: "none",
  background: "var(--accent)",
  color: "#fff",
  fontSize: 11,
  fontWeight: 600,
  cursor: "pointer",
};
