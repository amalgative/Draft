/**
 * Visual **BIM View Templates & Graphic Overrides** editor modal.
 *
 * Allows creating, editing, deleting, and batch-applying reusable
 * `CustomViewTemplate` definitions (scale, detail level, cut pochè, mass
 * visibility, and per-category hidden / halftone overrides).
 */

import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { useModalFocus } from "../../ui/common/modalFocus";
import { ModalPortal } from "../../ui/common/ModalPortal";
import { Select } from "../../ui/common/Select";
import { unitsOf } from "../../state/documents";
import { useSettingsStore } from "../../state/settingsStore";
import { bimScaleOptions } from "../../commands/file/newBimOptions";
import type { ElementModel } from "../element/model";
import { CATEGORY_LABELS, type Category } from "../element/category";
import { notifyBimState } from "../state/bimDocumentStore";
import { syncEmitted } from "../element/sync";
import {
  applyTemplateToViews,
  captureViewTemplate,
  DETAIL_LEVELS,
  POCHE_STYLES,
  type CustomViewTemplate,
  type DetailLevel,
  type GraphicOverride,
  type PocheStyle,
  type View,
} from "../views/view";

const OVERRIDE_CATEGORIES: readonly Category[] = [
  "wall",
  "door",
  "window",
  "floor",
  "roof",
  "ceiling",
  "column",
  "beam",
  "stair",
  "room",
  "curtainWall",
];

export interface ViewTemplateEditorModalProps {
  readonly open: boolean;
  readonly drawing: Drawing;
  readonly model: ElementModel;
  readonly activeView: View | null;
  readonly onClose: () => void;
}


export function ViewTemplateEditorModal({
  open,
  drawing,
  model,
  activeView,
  onClose,
}: ViewTemplateEditorModalProps) {
  useLanguage();
  useSettingsStore((s) => s.units.baseUnit);
  const baseUnit = unitsOf(drawing).baseUnit;
  const modalRef = useRef<HTMLDivElement>(null);
  useModalFocus(modalRef, { open });

  const [, bump] = useState(0);
  const [selectedTplId, setSelectedTplId] = useState<string>("");
  const [selectedViewIds, setSelectedViewIds] = useState<Set<string>>(() => new Set());
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const tpls = model.viewTemplates();
    setSelectedTplId((prev) => (prev && tpls.some((tp) => tp.id === prev) ? prev : (tpls[0]?.id ?? "")));
    setSelectedViewIds(new Set(model.views().map((v) => v.id)));
    setNotice(null);
  }, [open, model]);

  if (!open) return null;

  const templates = model.viewTemplates();
  const views = model.views();
  const activeTpl: CustomViewTemplate | null =
    templates.find((tp) => tp.id === selectedTplId) ?? templates[0] ?? null;

  const saveTpl = (next: CustomViewTemplate) => {
    model.addViewTemplate(next);
    notifyBimState(drawing);
    bump((n) => n + 1);
  };

  const handleCreateTemplate = () => {
    const id = model.mint();
    const tpl: CustomViewTemplate = activeView
      ? captureViewTemplate(id, activeView.name, activeView, model.project.cutPocheDefault)
      : {
          id,
          name: "Template " + String(templates.length + 1),
          scale: 100,
          detailLevel: "medium",
          pocheStyle: model.project.cutPocheDefault,
          showMasses: false,
          filterIds: [],
          overrides: [],
        };
    model.addViewTemplate(tpl);
    setSelectedTplId(tpl.id);
    notifyBimState(drawing);
    bump((n) => n + 1);
  };

  const handleDeleteTemplate = (id: string) => {
    model.removeViewTemplate(id);
    const remaining = model.viewTemplates();
    setSelectedTplId(remaining[0]?.id ?? "");
    notifyBimState(drawing);
    bump((n) => n + 1);
  };

  const toggleCategoryFlag = (
    tpl: CustomViewTemplate,
    category: Category,
    flag: "hidden" | "halftone",
  ) => {
    const existing = tpl.overrides.find(
      (o) => o.target.kind === "category" && o.target.category === category,
    );
    const nextEntry: GraphicOverride = {
      target: { kind: "category", category },
      ...(existing ? { hidden: existing.hidden, halftone: existing.halftone } : {}),
      [flag]: existing ? !existing[flag] : true,
    };
    const rest = tpl.overrides.filter(
      (o) => !(o.target.kind === "category" && o.target.category === category),
    );
    const keep = Boolean(nextEntry.hidden || nextEntry.halftone);
    saveTpl({
      ...tpl,
      overrides: keep ? [...rest, nextEntry] : rest,
    });
  };

  const handleApplySelected = () => {
    if (!activeTpl || selectedViewIds.size === 0) return;
    const count = applyTemplateToViews(views, activeTpl, selectedViewIds);
    notifyBimState(drawing);
    syncEmitted(drawing, model, t("bim.views.templateLabel"));
    setNotice(t("bim.viewTemplates.applied", { count }));
  };

  return (
    <ModalPortal onEscape={onClose}>
    <div
      ref={modalRef}
      className="titleblock-modal-backdrop"
      data-testid="view-template-editor-modal"
      role="dialog"
      aria-modal="true"
      aria-label={t("bim.viewTemplates.modalTitle")}
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.52)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(760px, 95vw)",
          maxHeight: "88vh",
          background: "var(--bg-panel)",
          color: "var(--text)",
          border: "1px solid var(--border)",
          borderRadius: 8,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          fontSize: 11.5,
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "10px 14px",
            borderBottom: "1px solid var(--border)",
          }}
        >
          <strong style={{ fontSize: 13 }}>{t("bim.viewTemplates.modalTitle")}</strong>
          <button type="button" data-testid="view-template-close" style={btnStyle} onClick={onClose}>
            ×
          </button>
        </div>

        {/* Body */}
        <div style={{ flex: 1, minHeight: 0, display: "flex", overflow: "hidden" }}>
          {/* Left Template List */}
          <div
            style={{
              width: 190,
              flexShrink: 0,
              borderRight: "1px solid var(--border)",
              padding: 10,
              display: "flex",
              flexDirection: "column",
              gap: 6,
              overflowY: "auto",
            }}
          >
            <button
              type="button"
              data-testid="view-template-new"
              style={{ ...btnStyle, borderColor: "var(--accent)", color: "var(--accent)" }}
              onClick={handleCreateTemplate}
            >
              {"+ " + t("bim.viewTemplates.save")}
            </button>
            {templates.map((tp) => (
              <div key={tp.id} style={{ display: "flex", gap: 3 }}>
                <button
                  type="button"
                  data-testid={"view-template-item-" + tp.id}
                  onClick={() => setSelectedTplId(tp.id)}
                  style={{
                    ...btnStyle,
                    flex: 1,
                    textAlign: "left",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    borderColor: activeTpl?.id === tp.id ? "var(--accent)" : "var(--border)",
                  }}
                >
                  {tp.name}
                </button>
                <button
                  type="button"
                  data-testid={"view-template-del-" + tp.id}
                  title={t("bim.viewTemplates.deleteBtn")}
                  style={btnStyle}
                  onClick={() => handleDeleteTemplate(tp.id)}
                >
                  ×
                </button>
              </div>
            ))}
          </div>

          {/* Right Editor */}
          <div style={{ flex: 1, minWidth: 0, padding: 12, overflowY: "auto", display: "flex", flexDirection: "column", gap: 10 }}>
            {activeTpl ? (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 120px 120px 120px", gap: 6 }}>
                  <input
                    type="text"
                    aria-label={t("bim.viewTemplates.namePlaceholder")}
                    value={activeTpl.name}
                    onChange={(e) => saveTpl({ ...activeTpl, name: e.target.value })}
                    style={inputStyle}
                  />
                  <Select
                    ariaLabel={t("bim.views.templateLabel")}
                    value={String(activeTpl.scale)}
                    options={bimScaleOptions(baseUnit, activeTpl.scale).map((o) => ({
                      value: String(o.denominator),
                      label: o.label,
                    }))}
                    onChange={(v) => saveTpl({ ...activeTpl, scale: Number(v) || 100 })}
                  />
                  <Select
                    ariaLabel={t("bim.views.templateLabel")}
                    value={activeTpl.detailLevel}
                    options={DETAIL_LEVELS.map((d) => ({ value: d, label: d }))}
                    onChange={(v) => saveTpl({ ...activeTpl, detailLevel: v as DetailLevel })}
                  />
                  <Select
                    ariaLabel={t("bim.views.templateLabel")}
                    value={activeTpl.pocheStyle}
                    options={POCHE_STYLES.map((p) => ({ value: p, label: p }))}
                    onChange={(v) => saveTpl({ ...activeTpl, pocheStyle: v as PocheStyle })}
                  />
                </div>

                {/* Category Overrides Grid */}
                <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", color: "var(--text-dim)" }}>
                  {t("bim.viewTemplates.categoryOverrides")}
                </div>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
                  <thead>
                    <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)", color: "var(--text-dim)" }}>
                      <th style={{ padding: "4px 6px" }}>{t("filter.criterion.type")}</th>
                      <th style={{ padding: "4px 6px", width: 80 }}>{t("bim.viewTemplates.hidden")}</th>
                      <th style={{ padding: "4px 6px", width: 80 }}>{t("bim.viewTemplates.halftone")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {OVERRIDE_CATEGORIES.map((cat) => {
                      const ov = activeTpl.overrides.find(
                        (o) => o.target.kind === "category" && o.target.category === cat,
                      );
                      return (
                        <tr key={cat} style={{ borderBottom: "1px solid var(--border)" }}>
                          <td style={{ padding: "3px 6px" }}>{CATEGORY_LABELS[cat]}</td>
                          <td style={{ padding: "3px 6px" }}>
                            <input
                              type="checkbox"
                              data-testid={"view-template-hidden-" + cat}
                              checked={Boolean(ov?.hidden)}
                              onChange={() => toggleCategoryFlag(activeTpl, cat, "hidden")}
                            />
                          </td>
                          <td style={{ padding: "3px 6px" }}>
                            <input
                              type="checkbox"
                              data-testid={"view-template-halftone-" + cat}
                              checked={Boolean(ov?.halftone)}
                              onChange={() => toggleCategoryFlag(activeTpl, cat, "halftone")}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                {/* Target Views Selection */}
                {views.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, borderTop: "1px solid var(--border)", paddingTop: 8 }}>
                    {views.map((v) => {
                      const checked = selectedViewIds.has(v.id);
                      return (
                        <label key={v.id} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10.5, cursor: "pointer" }}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setSelectedViewIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(v.id)) next.delete(v.id);
                                else next.add(v.id);
                                return next;
                              });
                            }}
                          />
                          <span>{v.name}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <div style={{ color: "var(--text-dim)", padding: 14 }}>
                {t("bim.viewTemplates.namePlaceholder")}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "8px 14px",
            borderTop: "1px solid var(--border)",
            gap: 8,
          }}
        >
          <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{notice ?? ""}</span>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              data-testid="view-template-apply-selected"
              disabled={!activeTpl || selectedViewIds.size === 0}
              style={{ ...btnStyle, borderColor: "var(--accent)", color: "var(--accent)" }}
              onClick={handleApplySelected}
            >
              {t("bim.viewTemplates.applySelected")}
            </button>
            <button type="button" style={btnStyle} onClick={onClose}>
              ×
            </button>
          </div>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}

const btnStyle: React.CSSProperties = {
  padding: "4px 8px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11,
  cursor: "pointer",
  whiteSpace: "nowrap",
};

const inputStyle: React.CSSProperties = {
  padding: "4px 6px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11,
  minWidth: 0,
};
