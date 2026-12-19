import { useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import {
  collectRedlineMarkups,
  isRedlineOverlayVisible,
  redlineOverlayStats,
  setRedlineOverlayVisible,
  toggleRedlineMarkupResolved,
} from "../../io/redlineOverlay";

export function RedlineReviewSection({ drawing }: { drawing: Drawing }) {
  useLanguage();
  const [, bump] = useState(0);
  const items = collectRedlineMarkups(drawing);
  const stats = redlineOverlayStats(items);
  const visible = isRedlineOverlayVisible(drawing);

  return (
    <div
      data-testid="redline-review-section"
      style={{
        borderTop: "1px solid var(--border)",
        padding: "8px 8px 6px",
        display: "flex",
        flexDirection: "column",
        gap: 6,
        fontSize: 11.5,
        boxSizing: "border-box",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <span style={{ fontWeight: 600, fontSize: 11, textTransform: "uppercase", color: "var(--accent)" }}>
          {t("redlineOverlay.heading")}
        </span>
        <button
          type="button"
          data-testid="redline-overlay-toggle"
          style={smallBtn}
          onClick={() => {
            setRedlineOverlayVisible(drawing, !visible);
            bump((n) => n + 1);
          }}
        >
          {visible ? t("redlineOverlay.hide") : t("redlineOverlay.show")}
        </button>
      </div>
      <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
        {t("redlineOverlay.summary", {
          open: String(stats.open),
          resolved: String(stats.resolved),
        })}
      </div>
      {items.length === 0 ? (
        <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
          {t("redlineOverlay.empty")}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {items.map((item) => {
            const markupText = item.label;
            return (
              <div
                key={item.entityId}
                data-testid={`redline-markup-${item.entityId}`}
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(0, 1fr) auto auto",
                  gap: 4,
                  alignItems: "center",
                  padding: "3px 5px",
                  borderRadius: 3,
                  border: "1px solid var(--border)",
                  background: "var(--bg)",
                }}
              >
                <span
                  style={{
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    textDecoration: item.resolved ? "line-through" : "none",
                    color: item.resolved ? "var(--text-dim)" : "var(--text)",
                  }}
                >
                  {markupText}
                </span>
                <button
                  type="button"
                  style={smallBtn}
                  onClick={() => {
                    drawing.setSelection(new Set([item.entityId]));
                  }}
                >
                  {t("redlineOverlay.focus")}
                </button>
                <button
                  type="button"
                  data-testid={`redline-toggle-${item.entityId}`}
                  style={smallBtn}
                  onClick={() => {
                    toggleRedlineMarkupResolved(drawing, item.entityId);
                    bump((n) => n + 1);
                  }}
                >
                  {item.resolved ? t("redlineOverlay.reopen") : t("redlineOverlay.resolve")}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const smallBtn: React.CSSProperties = {
  padding: "2px 5px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 10.5,
  whiteSpace: "nowrap",
};
