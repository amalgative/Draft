import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { useModalFocus } from "../common/modalFocus";
import { Select } from "../common/Select";
import {
  titleblockGeometry,
  type TitleblockConfig,
  type TitleblockLayout,
} from "../../engine/scene/titleblockBuilder";

export interface TitleblockEditorModalProps {
  readonly open: boolean;
  readonly initial: TitleblockConfig;
  readonly onCancel: () => void;
  readonly onApply: (config: TitleblockConfig) => void;
}

export function TitleblockEditorModal({
  open,
  initial,
  onCancel,
  onApply,
}: TitleblockEditorModalProps) {
  useLanguage();
  const [draft, setDraft] = useState<TitleblockConfig>(initial);

  useEffect(() => {
    if (open) setDraft(initial);
  }, [open, initial]);

  const geom = useMemo(() => titleblockGeometry(draft), [draft]);
  const modalRef = useRef<HTMLDivElement>(null);
  useModalFocus(modalRef, { open });

  if (!open) return null;

  const w = Math.max(1, draft.paperWidth);
  const h = Math.max(1, draft.paperHeight);
  const rectPoints = geom.outerRect.map((p) => `${p.x},${h - p.y}`).join(" ");

  const updateField = <K extends keyof TitleblockConfig>(key: K, value: TitleblockConfig[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <div
      ref={modalRef}
      className="titleblock-modal-backdrop"
      data-testid="titleblock-editor-modal"
      role="dialog"
      aria-modal="true"
      aria-label={t("titleblock.modalTitle")}
      onClick={onCancel}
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
          width: 680,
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
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <strong style={{ fontSize: 14 }}>{t("titleblock.modalTitle")}</strong>
          <button type="button" onClick={onCancel} style={btnStyle}>
            {t("titleblock.cancel")}
          </button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1.15fr 1fr", gap: 14 }}>
          {/* Live SVG Preview */}
          <div
            style={{
              border: "1px solid var(--border)",
              borderRadius: 4,
              background: "var(--bg)",
              padding: 10,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <svg
              viewBox={`0 0 ${w} ${h}`}
              style={{
                width: "100%",
                height: "auto",
                maxHeight: 280,
                background: "#ffffff",
                border: "1px solid var(--border)",
              }}
            >
              <polygon
                points={rectPoints}
                fill="none"
                stroke="#22252b"
                strokeWidth={Math.min(w, h) * 0.004}
              />
              {geom.segments.map((s, idx) => (
                <line
                  key={idx}
                  x1={s.a.x}
                  y1={h - s.a.y}
                  x2={s.b.x}
                  y2={h - s.b.y}
                  stroke="#373c46"
                  strokeWidth={Math.min(w, h) * 0.0025}
                />
              ))}
              {geom.texts.map((txt, idx) => (
                <text
                  key={idx}
                  x={txt.at.x}
                  y={h - txt.at.y}
                  fontSize={txt.height}
                  fontWeight={txt.bold ? 600 : 400}
                  dominantBaseline="central"
                  fill="#181b20"
                  fontFamily="sans-serif"
                >
                  {txt.content}
                </text>
              ))}
            </svg>
          </div>

          {/* Fields Form */}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <label style={fieldRow}>
              <span style={labelStyle}>{t("titleblock.layout")}</span>
              <Select
                ariaLabel={t("titleblock.layout")}
                value={draft.layout}
                options={[
                  { value: "right", label: t("titleblock.layout.right") },
                  { value: "bottom", label: t("titleblock.layout.bottom") },
                ]}
                onChange={(v) => updateField("layout", v as TitleblockLayout)}
              />
            </label>

            {(
              [
                ["projectName", t("titleblock.projectName")],
                ["projectNumber", t("titleblock.projectNumber")],
                ["sheetNumber", t("titleblock.sheetNumber")],
                ["sheetTitle", t("titleblock.sheetTitle")],
                ["clientName", t("titleblock.clientName")],
                ["scale", t("titleblock.scale")],
                ["drawnBy", t("titleblock.drawnBy")],
                ["issueDate", t("titleblock.issueDate")],
              ] as const
            ).map(([key, label]) => (
              <label key={key} style={fieldRow}>
                <span style={labelStyle}>{label}</span>
                <input
                  type="text"
                  value={draft[key]}
                  onChange={(e) => updateField(key, e.target.value)}
                  style={inputStyle}
                />
              </label>
            ))}
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" onClick={onCancel} style={btnStyle}>
            {t("titleblock.cancel")}
          </button>
          <button
            type="button"
            onClick={() => onApply(draft)}
            style={{
              ...btnStyle,
              background: "var(--accent)",
              color: "#ffffff",
              borderColor: "var(--accent)",
              fontWeight: 600,
            }}
          >
            {t("titleblock.apply")}
          </button>
        </div>
      </div>
    </div>
  );
}

const fieldRow: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "96px minmax(0, 1fr)",
  alignItems: "center",
  gap: 8,
};

const labelStyle: React.CSSProperties = {
  fontSize: 11,
  color: "var(--text-dim)",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "4px 6px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11.5,
  boxSizing: "border-box",
};

const btnStyle: React.CSSProperties = {
  padding: "5px 12px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 12,
};
