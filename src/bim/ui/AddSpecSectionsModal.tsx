/**
 * Multi-mode **Add Spec Sections** modal for Specifications Studio.
 *
 * Replaces the cramped single-line preset dropdown with:
 *  - **Catalog:** searchable, division-grouped checkbox multi-select over all
 *    40 CSI MasterFormat templates (Divisions 01–32) with live clause preview.
 *  - **Custom:** clean form for code (live division label), title, keynote,
 *    Outline vs 3-Part mode, and submittal chips.
 *  - **Model Gaps:** scans unassigned BIM types and drawing materials, suggests
 *    matching CSI sections, and creates + links them in one click.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { useModalFocus } from "../../ui/common/modalFocus";
import { ModalPortal } from "../../ui/common/ModalPortal";
import { Select } from "../../ui/common/Select";
import {
  divisionFromCode,
  type SpecAuthoringMode,
  type SpecItem,
} from "../io/amspec";
import {
  CSI_CATALOG_PRESETS,
  STANDARD_SUBMITTAL_CHIPS,
  type CsiClauseTemplate,
} from "../io/csiClauseTemplates";
import { divisionTitle } from "../io/csiStarter";
import { SPEC_ITEM_PARAMETER } from "../element/specLink";
import { getBimState } from "../state/bimDocumentStore";
import { getMaterialSpecLinks } from "../../state/cadSpecStore";

export type AddSectionsTab = "catalog" | "custom" | "gaps";

export interface ModelGapSuggestion {
  readonly key: string;
  readonly targetKind: "type" | "material";
  readonly targetId: string;
  readonly targetName: string;
  readonly preset: CsiClauseTemplate;
}

const KEYWORD_DIV_MAP: readonly [RegExp, string][] = [
  [/concrete|slab|footing|foundation|cmu/i, "03 30 00"],
  [/masonry|brick|block/i, "04 20 00"],
  [/steel|beam|column|metal|brace/i, "05 12 00"],
  [/wood|timber|framing|lumber|oak/i, "06 10 00"],
  [/millwork|cabinet|casework|countertop/i, "06 40 00"],
  [/roof|membrane|tpo/i, "07 54 00"],
  [/insulat/i, "07 21 00"],
  [/door/i, "08 11 13"],
  [/window|glaz|glass|curtain|storefront/i, "08 51 13"],
  [/gypsum|drywall|wall/i, "09 29 00"],
  [/tile|ceramic|porcelain/i, "09 30 00"],
  [/ceiling/i, "09 51 00"],
  [/carpet/i, "09 68 13"],
  [/paint/i, "09 91 00"],
  [/plumb|pipe|sanitary|water/i, "22 10 00"],
  [/hvac|duct|mechanical/i, "23 31 00"],
  [/light|elec|power|conduit/i, "26 51 00"],
  [/sprinkler|fire/i, "21 13 13"],
  [/site|grade|earth|asphalt/i, "31 20 00"],
];

function suggestPresetForName(name: string, category?: string): CsiClauseTemplate {
  const hay = `${name} ${category ?? ""}`;
  for (const [re, code] of KEYWORD_DIV_MAP) {
    if (re.test(hay)) {
      const hit = CSI_CATALOG_PRESETS.find((p) => p.code === code);
      if (hit) return hit;
    }
  }
  return CSI_CATALOG_PRESETS[0]!;
}

export function buildModelGapSuggestions(drawing: Drawing): ModelGapSuggestion[] {
  const out: ModelGapSuggestion[] = [];
  const bimState = getBimState(drawing);
  if (bimState) {
    for (const ty of bimState.model.types()) {
      if (!ty.values[SPEC_ITEM_PARAMETER]) {
        out.push({
          key: `type:${ty.id}`,
          targetKind: "type",
          targetId: ty.id,
          targetName: `${ty.name} (${ty.category})`,
          preset: suggestPresetForName(ty.name, ty.category),
        });
      }
    }
  }
  const matLinks = getMaterialSpecLinks(drawing);
  for (const m of drawing.materials()) {
    if (!matLinks[m.id]) {
      out.push({
        key: `mat:${m.id}`,
        targetKind: "material",
        targetId: m.id,
        targetName: m.name,
        preset: suggestPresetForName(m.name),
      });
    }
  }
  return out;
}

export function presetToSpecItem(preset: CsiClauseTemplate, seq: number): SpecItem {
  return {
    id: `spec:${preset.code.replace(/\s+/g, "-")}-${Date.now().toString(36)}-${seq}`,
    code: preset.code,
    division: divisionFromCode(preset.code),
    title: preset.title,
    keynote: preset.keynote,
    status: "active",
    mode: "threePart",
    metadata: { submittals: [...preset.submittals] },
    parts: {
      general: preset.general,
      products: preset.products,
      execution: preset.execution,
    },
  };
}

export interface AddSpecSectionsModalProps {
  readonly open: boolean;
  readonly drawing: Drawing;
  readonly existingCodes: ReadonlySet<string>;
  readonly initialTab?: AddSectionsTab;
  readonly initialDivision?: string | null;
  readonly onClose: () => void;
  readonly onAddItems: (items: readonly SpecItem[]) => void;
  readonly onCreateAndLink?: (suggestion: ModelGapSuggestion, item: SpecItem) => void;
}

export function AddSpecSectionsModal({
  open,
  drawing,
  existingCodes,
  initialTab = "catalog",
  initialDivision = null,
  onClose,
  onAddItems,
  onCreateAndLink,
}: AddSpecSectionsModalProps) {
  useLanguage();
  const modalRef = useRef<HTMLDivElement>(null);
  useModalFocus(modalRef, { open });

  const [tab, setTab] = useState<AddSectionsTab>(initialTab);
  const [search, setSearch] = useState("");
  const [divFilter, setDivFilter] = useState<string>(initialDivision ?? "all");
  const [checkedCodes, setCheckedCodes] = useState<Set<string>>(() => new Set());
  const [previewCode, setPreviewCode] = useState<string>(CSI_CATALOG_PRESETS[0]!.code);

  // Custom section form state
  const [customCode, setCustomCode] = useState("09 64 00");
  const [customTitle, setCustomTitle] = useState("");
  const [customKeynote, setCustomKeynote] = useState("");
  const [customMode, setCustomMode] = useState<SpecAuthoringMode>("threePart");
  const [customSubs, setCustomSubs] = useState<string[]>(["Product Data"]);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setDivFilter(initialDivision ?? "all");
    setCheckedCodes(new Set());
    setSearch("");
    if (initialDivision) {
      setCustomCode(`${initialDivision} 00 00`);
      const first = CSI_CATALOG_PRESETS.find((p) => p.division === initialDivision);
      if (first) setPreviewCode(first.code);
    }
  }, [open, initialTab, initialDivision]);

  const divisions = useMemo(
    () => [...new Set(CSI_CATALOG_PRESETS.map((p) => p.division))].sort(),
    [],
  );

  const filteredPresets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return CSI_CATALOG_PRESETS.filter((p) => {
      if (divFilter !== "all" && p.division !== divFilter) return false;
      if (!q) return true;
      return (
        p.code.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        p.division.includes(q) ||
        divisionTitle(p.division).toLowerCase().includes(q)
      );
    });
  }, [search, divFilter]);

  const gaps = useMemo(() => (open ? buildModelGapSuggestions(drawing) : []), [open, drawing]);

  if (!open) return null;

  const previewPreset =
    CSI_CATALOG_PRESETS.find((p) => p.code === previewCode) ?? filteredPresets[0] ?? CSI_CATALOG_PRESETS[0]!;

  const toggleCheck = (code: string) => {
    setCheckedCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const handleConfirmCatalog = () => {
    const chosen = CSI_CATALOG_PRESETS.filter((p) => checkedCodes.has(p.code));
    if (chosen.length === 0) return;
    onAddItems(chosen.map((p, idx) => presetToSpecItem(p, idx + 1)));
    onClose();
  };

  const handleConfirmCustom = () => {
    const cleanCode = customCode.trim() || "01 00 00";
    const cleanTitle = customTitle.trim() || cleanCode;
    const item: SpecItem = {
      id: `spec:custom-${Date.now().toString(36)}`,
      code: cleanCode,
      division: divisionFromCode(cleanCode),
      title: cleanTitle,
      keynote: customKeynote.trim(),
      status: "active",
      mode: customMode,
      metadata: { submittals: [...customSubs] },
      ...(customMode === "threePart"
        ? { parts: { general: "", products: "", execution: "" } }
        : { outlineNotes: "" }),
    };
    onAddItems([item]);
    setCustomTitle("");
    setCustomKeynote("");
    onClose();
  };

  const customDiv = divisionFromCode(customCode);

  return (
    <ModalPortal onEscape={onClose}>
      <div
        ref={modalRef}
        data-testid="add-spec-sections-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("specModal.title")}
        onClick={onClose}
        style={{
          position: "fixed",
          inset: 0,
          background: "rgba(0,0,0,0.55)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 16,
          zIndex: 1000,
        }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            width: 820,
            maxWidth: "96vw",
            height: 560,
            maxHeight: "90vh",
            background: "var(--bg-panel)",
            border: "1px solid var(--border)",
            borderRadius: 8,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            color: "var(--text)",
            boxShadow: "0 18px 48px rgba(0,0,0,0.38)",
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
            <strong style={{ fontSize: 13.5 }}>{t("specModal.title")}</strong>
            <div style={{ display: "inline-flex", gap: 6 }}>
              {(
                [
                  ["catalog", t("specModal.tabCatalog")],
                  ["custom", t("specModal.tabCustom")],
                  ["gaps", t("specModal.tabGaps", { count: String(gaps.length) })],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  data-testid={`spec-modal-tab-${id}`}
                  aria-pressed={tab === id}
                  onClick={() => setTab(id)}
                  style={tabBtn(tab === id)}
                >
                  {label}
                </button>
              ))}
              <button type="button" onClick={onClose} style={tabBtn(false)}>
                ×
              </button>
            </div>
          </div>

          {/* Body */}
          <div style={{ flex: 1, minHeight: 0, overflow: "hidden", display: "flex" }}>
            {tab === "catalog" && (
              <>
                <div
                  style={{
                    flex: "1 1 56%",
                    display: "flex",
                    flexDirection: "column",
                    borderRight: "1px solid var(--border)",
                    minHeight: 0,
                  }}
                >
                  <div style={{ padding: 10, display: "flex", gap: 6, borderBottom: "1px solid var(--border)" }}>
                    <input
                      type="text"
                      data-testid="spec-modal-search"
                      placeholder={t("specsPanel.filterPlaceholder")}
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      style={{ ...inputStyle, flex: 1 }}
                    />
                    <div style={{ minWidth: 150, maxWidth: 185 }}>
                      <Select
                        ariaLabel={t("specsPanel.divisionFilter")}
                        value={divFilter}
                        options={[
                          { value: "all", label: t("specsPanel.allDivisions") },
                          ...divisions.map((d) => ({
                            value: d,
                            label: [d, divisionTitle(d)].join(" — "),
                          })),
                        ]}
                        onChange={(v) => setDivFilter(v)}
                      />
                    </div>
                  </div>
                  <div style={{ flex: 1, overflowY: "auto", padding: 8, display: "flex", flexDirection: "column", gap: 4 }}>
                    {filteredPresets.map((p) => {
                      const checked = checkedCodes.has(p.code);
                      const already = existingCodes.has(p.code);
                      return (
                        <label
                          key={p.code}
                          data-testid={`spec-modal-row-${p.code.replace(/\s+/g, "-")}`}
                          onMouseEnter={() => setPreviewCode(p.code)}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                            padding: "6px 8px",
                            borderRadius: 4,
                            border: checked ? "1px solid var(--accent)" : "1px solid var(--border)",
                            background: checked ? "color-mix(in srgb, var(--accent) 12%, transparent)" : "var(--bg)",
                            cursor: "pointer",
                            fontSize: 11.5,
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              toggleCheck(p.code);
                              setPreviewCode(p.code);
                            }}
                          />
                          <span style={{ fontFamily: "ui-monospace, monospace", fontWeight: 700, color: "var(--accent)", width: 66, flexShrink: 0 }}>
                            {p.code}
                          </span>
                          <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {p.title}
                          </span>
                          {already && (
                            <span style={{ fontSize: 9.5, color: "var(--text-dim)", padding: "0 5px", borderRadius: 8, border: "1px solid var(--border)" }}>
                              {t("specModal.addedBadge")}
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                </div>
                <div style={{ flex: "1 1 44%", overflowY: "auto", padding: 14, display: "flex", flexDirection: "column", gap: 8, fontSize: 11.5 }}>
                  <div style={{ fontFamily: "ui-monospace, monospace", fontWeight: 700, color: "var(--accent)" }}>
                    {previewPreset.code + " · " + divisionTitle(previewPreset.division)}
                  </div>
                  <strong style={{ fontSize: 13 }}>{previewPreset.title}</strong>
                  <div style={{ color: "var(--text-dim)", fontSize: 10.5, fontWeight: 600 }}>{t("bim.spec.pdf.part1")}</div>
                  <div>{previewPreset.general}</div>
                  <div style={{ color: "var(--text-dim)", fontSize: 10.5, fontWeight: 600 }}>{t("bim.spec.pdf.part2")}</div>
                  <div>{previewPreset.products}</div>
                  <div style={{ color: "var(--text-dim)", fontSize: 10.5, fontWeight: 600 }}>{t("bim.spec.pdf.part3")}</div>
                  <div>{previewPreset.execution}</div>
                  <div style={{ display: "flex", gap: 4, flexWrap: "wrap", paddingTop: 4 }}>
                    {previewPreset.submittals.map((s) => (
                      <span
                        key={s}
                        style={{
                          fontSize: 10,
                          padding: "1px 6px",
                          borderRadius: 10,
                          border: "1px solid var(--border)",
                          background: "var(--bg-elev)",
                        }}
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
              </>
            )}

            {tab === "custom" && (
              <div style={{ flex: 1, padding: 18, display: "flex", flexDirection: "column", gap: 10, maxWidth: 520, margin: "0 auto", fontSize: 12 }}>
                <label style={fieldCol}>
                  <span style={fieldLabel}>{t("bim.spec.field.code")}</span>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <input
                      type="text"
                      data-testid="spec-modal-custom-code"
                      value={customCode}
                      onChange={(e) => setCustomCode(e.target.value)}
                      style={{ ...inputStyle, width: 120, fontFamily: "ui-monospace, monospace" }}
                    />
                    <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
                      {[customDiv, divisionTitle(customDiv)].join(" — ")}
                    </span>
                  </div>
                </label>
                <label style={fieldCol}>
                  <span style={fieldLabel}>{t("bim.spec.field.title")}</span>
                  <input
                    type="text"
                    data-testid="spec-modal-custom-title"
                    value={customTitle}
                    placeholder={customCode}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    style={inputStyle}
                  />
                </label>
                <label style={fieldCol}>
                  <span style={fieldLabel}>{t("bim.spec.field.keynote")}</span>
                  <input
                    type="text"
                    value={customKeynote}
                    placeholder="09.64"
                    onChange={(e) => setCustomKeynote(e.target.value)}
                    style={inputStyle}
                  />
                </label>
                <label style={fieldCol}>
                  <span style={fieldLabel}>{t("bim.spec.field.mode")}</span>
                  <Select
                    ariaLabel={t("bim.spec.field.mode")}
                    value={customMode}
                    options={[
                      { value: "threePart", label: t("bim.spec.mode.threePart") },
                      { value: "outline", label: t("bim.spec.mode.outline") },
                    ]}
                    onChange={(v) => setCustomMode(v as SpecAuthoringMode)}
                  />
                </label>
                <div style={fieldCol}>
                  <span style={fieldLabel}>{t("specEditor.submittalPlaceholder")}</span>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {STANDARD_SUBMITTAL_CHIPS.map((chip) => {
                      const on = customSubs.includes(chip);
                      return (
                        <button
                          key={chip}
                          type="button"
                          onClick={() =>
                            setCustomSubs((prev) =>
                              prev.includes(chip) ? prev.filter((c) => c !== chip) : [...prev, chip],
                            )
                          }
                          style={tabBtn(on)}
                        >
                          {chip}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {tab === "gaps" && (
              <div style={{ flex: 1, overflowY: "auto", padding: 14, display: "flex", flexDirection: "column", gap: 6 }}>
                {gaps.length === 0 ? (
                  <div style={{ fontSize: 12, color: "var(--text-dim)", padding: 16 }}>
                    {t("specStudio.auditClean")}
                  </div>
                ) : (
                  gaps.map((g) => (
                    <div
                      key={g.key}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        padding: "8px 10px",
                        borderRadius: 5,
                        border: "1px solid var(--border)",
                        background: "var(--bg)",
                        fontSize: 11.5,
                      }}
                    >
                      <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                        <strong>{g.targetName}</strong>
                        <span style={{ fontSize: 10.5, color: "var(--accent)", fontFamily: "ui-monospace, monospace" }}>
                          {[g.preset.code, g.preset.title].join(" — ")}
                        </span>
                      </div>
                      <button
                        type="button"
                        data-testid={`spec-modal-gap-link-${g.targetId}`}
                        onClick={() => {
                          const item = presetToSpecItem(g.preset, 1);
                          if (onCreateAndLink) onCreateAndLink(g, item);
                          else onAddItems([item]);
                        }}
                        style={primaryBtn}
                      >
                        {t("specModal.createAndLink")}
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              gap: 8,
              padding: "10px 14px",
              borderTop: "1px solid var(--border)",
              background: "var(--bg-elev)",
            }}
          >
            <button type="button" onClick={onClose} style={tabBtn(false)}>
              {t("bim.assembly.close")}
            </button>
            {tab === "catalog" && (
              <button
                type="button"
                data-testid="spec-modal-add-selected"
                disabled={checkedCodes.size === 0}
                onClick={handleConfirmCatalog}
                style={{ ...primaryBtn, opacity: checkedCodes.size === 0 ? 0.5 : 1 }}
              >
                {t("specModal.addSelected", { count: String(checkedCodes.size) })}
              </button>
            )}
            {tab === "custom" && (
              <button
                type="button"
                data-testid="spec-modal-add-custom-confirm"
                onClick={handleConfirmCustom}
                style={primaryBtn}
              >
                {t("specStudio.addCustom")}
              </button>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}

const inputStyle: React.CSSProperties = {
  padding: "5px 8px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11.5,
};

const fieldCol: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 4,
};

const fieldLabel: React.CSSProperties = {
  fontSize: 10.5,
  fontWeight: 600,
  color: "var(--text-dim)",
  textTransform: "uppercase",
};

const tabBtn = (active: boolean): React.CSSProperties => ({
  padding: "4px 10px",
  borderRadius: 4,
  border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
  background: active ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "var(--bg)",
  color: active ? "var(--accent)" : "var(--text)",
  fontSize: 11,
  cursor: "pointer",
});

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
