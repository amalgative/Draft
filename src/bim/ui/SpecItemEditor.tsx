import { useState, type ReactNode } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { Select } from "../../ui/common/Select";
import type { SpecAuthoringMode, SpecItem, SpecItemStatus } from "../io/amspec";
import { findCsiTemplateForCode, STANDARD_SUBMITTAL_CHIPS } from "../io/csiClauseTemplates";

export interface SpecItemEditorProps {
  readonly item: SpecItem;
  readonly onChange: (next: SpecItem) => void;
  readonly onDuplicate: () => void;
  readonly onDelete: () => void;
  readonly extraActions?: ReactNode;
}

export function SpecItemEditor({
  item,
  onChange,
  onDuplicate,
  onDelete,
  extraActions,
}: SpecItemEditorProps) {
  useLanguage();
  const [submittalDraft, setSubmittalDraft] = useState("");
  const submittals = item.metadata.submittals ?? [];

  const updateMeta = (patch: Partial<SpecItem["metadata"]>) => {
    onChange({
      ...item,
      metadata: { ...item.metadata, ...patch },
    });
  };

  const addSubmittal = () => {
    const val = submittalDraft.trim();
    if (!val) return;
    if (!submittals.includes(val)) {
      updateMeta({ submittals: [...submittals, val] });
    }
    setSubmittalDraft("");
  };

  const toggleSubmittalChip = (chip: string) => {
    if (submittals.includes(chip)) {
      updateMeta({ submittals: submittals.filter((s) => s !== chip) });
    } else {
      updateMeta({ submittals: [...submittals, chip] });
    }
  };

  const handleFillTemplate = () => {
    const tpl = findCsiTemplateForCode(item.code);
    if (!tpl) return;
    const mergedSubs = [...submittals];
    for (const s of tpl.submittals) {
      if (!mergedSubs.includes(s)) mergedSubs.push(s);
    }
    onChange({
      ...item,
      mode: "threePart",
      parts: {
        general: item.parts?.general?.trim() || tpl.general,
        products: item.parts?.products?.trim() || tpl.products,
        execution: item.parts?.execution?.trim() || tpl.execution,
      },
      metadata: {
        ...item.metadata,
        submittals: mergedSubs,
      },
    });
  };

  return (
    <div
      data-testid="spec-item-editor"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
        borderTop: "1px solid var(--border)",
        paddingTop: 6,
      }}
    >
      <div style={{ display: "flex", gap: 4 }}>
        <input
          type="text"
          value={item.code}
          aria-label={t("bim.spec.field.code")}
          onChange={(e) => onChange({ ...item, code: e.target.value })}
          style={{ ...inputStyle, width: 76, flexShrink: 0, fontFamily: "ui-monospace, monospace" }}
        />
        <input
          type="text"
          value={item.title}
          aria-label={t("bim.spec.field.title")}
          onChange={(e) => onChange({ ...item, title: e.target.value })}
          style={{ ...inputStyle, flex: 1, minWidth: 0 }}
        />
      </div>

      <input
        type="text"
        value={item.keynote}
        aria-label={t("bim.spec.field.keynote")}
        placeholder={t("bim.spec.field.keynote")}
        onChange={(e) => onChange({ ...item, keynote: e.target.value })}
        style={inputStyle}
      />

      <div style={{ display: "flex", gap: 4 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Select
            value={item.status}
            ariaLabel={t("bim.spec.field.status")}
            options={[
              { value: "active", label: t("bim.spec.status.active") },
              { value: "excluded", label: t("bim.spec.status.excluded") },
              { value: "superseded", label: t("bim.spec.status.superseded") },
            ]}
            onChange={(val) => onChange({ ...item, status: val as SpecItemStatus })}
          />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Select
            value={item.mode}
            ariaLabel={t("bim.spec.field.mode")}
            options={[
              { value: "outline", label: t("bim.spec.mode.outline") },
              { value: "threePart", label: t("bim.spec.mode.threePart") },
            ]}
            onChange={(val) =>
              onChange({
                ...item,
                mode: val as SpecAuthoringMode,
                ...(val === "threePart" && !item.parts
                  ? {
                      parts: {
                        general: item.outlineNotes ?? "",
                        products: "",
                        execution: "",
                      },
                    }
                  : {}),
              })
            }
          />
        </div>
        <button
          type="button"
          data-testid="spec-fill-template"
          style={{ ...btnStyle, flexShrink: 0, whiteSpace: "nowrap" }}
          onClick={handleFillTemplate}
        >
          {t("specEditor.fillTemplate")}
        </button>
      </div>

      {item.mode === "outline" ? (
        <textarea
          rows={4}
          value={item.outlineNotes ?? ""}
          aria-label={t("bim.spec.field.outlineNotes")}
          placeholder={t("bim.spec.field.outlineNotes")}
          onChange={(e) => onChange({ ...item, outlineNotes: e.target.value })}
          style={clauseAreaStyle}
        />
      ) : (
        <>
          <textarea
            rows={3}
            value={item.parts?.general ?? ""}
            aria-label={t("bim.spec.pdf.part1")}
            placeholder={t("bim.spec.pdf.part1")}
            onChange={(e) =>
              onChange({
                ...item,
                parts: {
                  general: e.target.value,
                  products: item.parts?.products ?? "",
                  execution: item.parts?.execution ?? "",
                },
              })
            }
            style={clauseAreaStyle}
          />
          <textarea
            rows={3}
            value={item.parts?.products ?? ""}
            aria-label={t("bim.spec.pdf.part2")}
            placeholder={t("bim.spec.pdf.part2")}
            onChange={(e) =>
              onChange({
                ...item,
                parts: {
                  general: item.parts?.general ?? "",
                  products: e.target.value,
                  execution: item.parts?.execution ?? "",
                },
              })
            }
            style={clauseAreaStyle}
          />
          <textarea
            rows={3}
            value={item.parts?.execution ?? ""}
            aria-label={t("bim.spec.pdf.part3")}
            placeholder={t("bim.spec.pdf.part3")}
            onChange={(e) =>
              onChange({
                ...item,
                parts: {
                  general: item.parts?.general ?? "",
                  products: item.parts?.products ?? "",
                  execution: e.target.value,
                },
              })
            }
            style={clauseAreaStyle}
          />
        </>
      )}

      {/* Structured Metadata & Submittals */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 4,
          padding: 6,
          borderRadius: 4,
          border: "1px solid var(--border)",
          background: "var(--bg)",
        }}
      >
        <div style={{ fontSize: 10, fontWeight: 600, textTransform: "uppercase", color: "var(--text-dim)" }}>
          {t("specEditor.metadataHeading")}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
          <input
            type="text"
            value={item.metadata.manufacturer ?? ""}
            placeholder={t("bim.spec.field.manufacturer")}
            aria-label={t("bim.spec.field.manufacturer")}
            onChange={(e) => updateMeta({ manufacturer: e.target.value })}
            style={inputStyle}
          />
          <input
            type="text"
            value={item.metadata.product ?? ""}
            placeholder={t("bim.spec.field.product")}
            aria-label={t("bim.spec.field.product")}
            onChange={(e) => updateMeta({ product: e.target.value })}
            style={inputStyle}
          />
          <input
            type="text"
            value={item.metadata.fireRating ?? ""}
            placeholder={t("specEditor.fireRating")}
            aria-label={t("specEditor.fireRating")}
            onChange={(e) => updateMeta({ fireRating: e.target.value })}
            style={inputStyle}
          />
          <input
            type="text"
            value={item.metadata.finish ?? ""}
            placeholder={t("specEditor.finish")}
            aria-label={t("specEditor.finish")}
            onChange={(e) => updateMeta({ finish: e.target.value })}
            style={inputStyle}
          />
        </div>
        <input
          type="text"
          value={item.metadata.unitBasis ?? ""}
          placeholder={t("specEditor.unitBasis")}
          aria-label={t("specEditor.unitBasis")}
          onChange={(e) => updateMeta({ unitBasis: e.target.value })}
          style={inputStyle}
        />

        <div style={{ display: "flex", gap: 4 }}>
          <input
            type="text"
            value={submittalDraft}
            placeholder={t("specEditor.submittalPlaceholder")}
            aria-label={t("specEditor.submittalPlaceholder")}
            onChange={(e) => setSubmittalDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addSubmittal();
              }
            }}
            style={{ ...inputStyle, flex: 1 }}
          />
          <button type="button" style={btnStyle} onClick={addSubmittal}>
            {t("specEditor.addSubmittal")}
          </button>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 3 }} data-testid="spec-submittal-chips">
          {STANDARD_SUBMITTAL_CHIPS.map((chip) => {
            const active = submittals.includes(chip);
            return (
              <button
                key={chip}
                type="button"
                aria-pressed={active}
                onClick={() => toggleSubmittalChip(chip)}
                style={{
                  padding: "1px 5px",
                  borderRadius: 8,
                  border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
                  background: active ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "var(--bg-panel)",
                  color: active ? "var(--accent)" : "var(--text-dim)",
                  fontSize: 9.5,
                  cursor: "pointer",
                }}
              >
                {active ? `✓ ${chip}` : `+ ${chip}`}
              </button>
            );
          })}
        </div>
        {submittals.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {submittals.map((sub) => (
              <span
                key={sub}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "1px 6px",
                  borderRadius: 10,
                  border: "1px solid var(--border)",
                  background: "var(--bg-panel)",
                  fontSize: 10,
                }}
              >
                <span>{sub}</span>
                <button
                  type="button"
                  aria-label={t("specEditor.removeSubmittal")}
                  onClick={() => updateMeta({ submittals: submittals.filter((s) => s !== sub) })}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "var(--text-dim)",
                    cursor: "pointer",
                    padding: 0,
                    fontSize: 10.5,
                  }}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {extraActions}

      <div style={{ display: "flex", gap: 4 }}>
        <button type="button" style={{ ...btnStyle, flex: 1 }} onClick={onDuplicate}>
          {t("specEditor.duplicate")}
        </button>
        <button
          type="button"
          style={{ ...btnStyle, flex: 1, color: "var(--danger, #e06c75)" }}
          onClick={onDelete}
        >
          {t("specEditor.delete")}
        </button>
      </div>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  boxSizing: "border-box",
  minWidth: 0,
  width: "100%",
  padding: "3px 5px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11,
  font: "inherit",
};

const clauseAreaStyle: React.CSSProperties = {
  ...inputStyle,
  lineHeight: 1.35,
  minHeight: 54,
  resize: "vertical",
};

const btnStyle: React.CSSProperties = {
  padding: "3px 7px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 10.5,
};
