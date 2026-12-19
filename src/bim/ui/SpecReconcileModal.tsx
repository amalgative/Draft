import { useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { useModalFocus } from "../../ui/common/modalFocus";
import type { SpecDiffEntry, SpecDiffKind, SpecDiffPreview } from "../io/recordHandoff";

const KIND_COLOR: Record<SpecDiffKind, string> = {
  added: "#16a34a",
  updated: "#2563eb",
  superseded: "#d97706",
  protected: "#9333ea",
  preserved: "#64748b",
  unchanged: "var(--text-dim)",
};

export function SpecReconcileModal({
  open,
  preview,
  onCancel,
  onApply,
}: {
  open: boolean;
  preview: SpecDiffPreview | null;
  onCancel: () => void;
  onApply: (acceptedIds: ReadonlySet<string>) => void;
}) {
  useLanguage();
  const modalRef = useRef<HTMLDivElement>(null);
  useModalFocus(modalRef, { open });
  const actionable = (preview?.entries ?? []).filter(
    (e) => e.kind === "added" || e.kind === "updated" || e.kind === "superseded" || e.kind === "protected",
  );
  const [selected, setSelected] = useState<Set<string>>(() => new Set(actionable.map((e) => e.id)));

  if (!open || !preview) return null;

  const counts = {
    added: preview.entries.filter((e) => e.kind === "added").length,
    updated: preview.entries.filter((e) => e.kind === "updated").length,
    superseded: preview.entries.filter((e) => e.kind === "superseded").length,
    protected: preview.entries.filter((e) => e.kind === "protected").length,
    preserved: preview.entries.filter((e) => e.kind === "preserved").length,
  };

  const kindLabel = (k: SpecDiffKind): string => {
    switch (k) {
      case "added":
        return t("bim.spec.reconcile.kind.added");
      case "updated":
        return t("bim.spec.reconcile.kind.updated");
      case "superseded":
        return t("bim.spec.reconcile.kind.superseded");
      case "protected":
        return t("bim.spec.reconcile.kind.protected");
      case "preserved":
        return t("bim.spec.reconcile.kind.preserved");
      case "unchanged":
        return t("bim.spec.reconcile.kind.unchanged");
    }
  };

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const rows = preview.entries.filter((e) => e.kind !== "unchanged");

  return (
    <div
      ref={modalRef}
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t("bim.spec.reconcile.title")}
      data-testid="spec-reconcile-modal"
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
        style={{
          width: "min(680px, 100%)",
          maxHeight: "82vh",
          display: "flex",
          flexDirection: "column",
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: 6,
          color: "var(--text)",
          overflow: "hidden",
        }}
      >
        <div style={{ padding: "10px 14px", borderBottom: "1px solid var(--border)", fontWeight: 600 }}>
          {t("bim.spec.reconcile.title")}
        </div>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 6,
            padding: "8px 14px",
            borderBottom: "1px solid var(--border)",
            fontSize: 11,
          }}
        >
          {(["added", "updated", "superseded", "protected", "preserved"] as const).map((k) => (
            <span
              key={k}
              style={{
                padding: "2px 7px",
                borderRadius: 10,
                border: `1px solid ${KIND_COLOR[k]}`,
                color: KIND_COLOR[k],
                fontWeight: 600,
              }}
            >
              {kindLabel(k) + ": " + String(counts[k])}
            </span>
          ))}
        </div>
        <div style={{ display: "flex", gap: 6, padding: "6px 14px", borderBottom: "1px solid var(--border)" }}>
          <button
            type="button"
            style={btnStyle}
            onClick={() => setSelected(new Set(actionable.map((e) => e.id)))}
          >
            {t("bim.spec.reconcile.selectAll")}
          </button>
          <button type="button" style={btnStyle} onClick={() => setSelected(new Set())}>
            {t("bim.spec.reconcile.selectNone")}
          </button>
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: "8px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
          {rows.length === 0 ? (
            <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
              {t("bim.spec.reconcile.noChanges")}
            </div>
          ) : (
            rows.map((entry: SpecDiffEntry) => {
              const isActionable = entry.kind !== "preserved";
              const checked = selected.has(entry.id);
              return (
                <label
                  key={entry.id}
                  data-testid={`spec-diff-row-${entry.id}`}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "auto minmax(0, 1fr) auto",
                    gap: 8,
                    alignItems: "start",
                    padding: "6px 8px",
                    borderRadius: 4,
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    fontSize: 11.5,
                  }}
                >
                  <input
                    type="checkbox"
                    disabled={!isActionable}
                    checked={isActionable ? checked : true}
                    onChange={() => toggle(entry.id)}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>
                      {entry.code + " — " + entry.title}
                    </div>
                    {entry.changedFields.length > 0 && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 2, marginTop: 3, fontSize: 10.5, color: "var(--text-dim)" }}>
                        {entry.changedFields.map((ch) => (
                          <div key={ch.field}>
                            {ch.field + ": " + (ch.before || "—") + " → " + (ch.after || "—")}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <span
                    style={{
                      fontSize: 10.5,
                      fontWeight: 600,
                      color: KIND_COLOR[entry.kind],
                      whiteSpace: "nowrap",
                    }}
                  >
                    {kindLabel(entry.kind)}
                  </span>
                </label>
              );
            })
          )}
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            gap: 8,
            padding: "10px 14px",
            borderTop: "1px solid var(--border)",
          }}
        >
          <button type="button" data-testid="spec-reconcile-cancel" style={btnStyle} onClick={onCancel}>
            {t("bim.spec.reconcile.cancel")}
          </button>
          <button
            type="button"
            data-testid="spec-reconcile-apply"
            style={{
              ...btnStyle,
              background: "var(--accent)",
              borderColor: "var(--accent)",
              color: "#ffffff",
              fontWeight: 600,
            }}
            onClick={() => onApply(selected)}
          >
            {t("bim.spec.reconcile.apply")}
          </button>
        </div>
      </div>
    </div>
  );
}

const btnStyle: React.CSSProperties = {
  padding: "4px 10px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 11.5,
};
