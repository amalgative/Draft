import { useEffect, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { syncEmitted } from "../element/sync";
import { makeView } from "../views/view";
import { getBimState, subscribeBimState } from "../state/bimDocumentStore";

export function BimViewsPanel({ drawing }: { drawing: Drawing }) {
  useLanguage();
  const [, bump] = useState(0);
  useEffect(() => subscribeBimState(drawing, () => bump((n) => n + 1)), [drawing]);

  const state = getBimState(drawing);
  if (!state) return null;

  const views = state.model.views();
  const active = state.model.activeView();
  const sheets = state.model.sheets();

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: 8, fontSize: 12 }}>
      <div style={{ display: "flex", gap: 6 }}>
        <button
          type="button"
          style={actionBtn}
          onClick={() => {
            const level = state.model.activeLevel() ?? state.model.levels()[0];
            const baseTitle = t("bim.views.newPlan").replace(/^\+\s*/, "");
            const prefix = level ? [level.name, baseTitle].join(" — ") : baseTitle;
            const viewName = [prefix, `(${views.length + 1})`].join(" ");
            const v = makeView(state.model.mint(), viewName, "plan", level?.id);
            state.model.addView(v);
            state.model.setActiveView(v.id);
            syncEmitted(drawing, state.model, "Create View");
          }}
        >
          {t("bim.views.newPlan")}
        </button>
        <button
          type="button"
          style={actionBtn}
          onClick={() => {
            const v = makeView(state.model.mint(), `3D View (${views.length + 1})`, "threeD");
            state.model.addView(v);
            state.model.setActiveView(v.id);
            syncEmitted(drawing, state.model, "Create 3D View");
          }}
        >
          {t("bim.views.new3d")}
        </button>
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        <button
          type="button"
          style={actionBtn}
          onClick={() => {
            const n = views.filter((v) => v.type === "section").length + 1;
            const v = makeView(state.model.mint(), `Section ${n}`, "section");
            state.model.addView(v);
            state.model.setActiveView(v.id);
            syncEmitted(drawing, state.model, "New Section");
          }}
        >
          {t("bim.views.newSection")}
        </button>
        <button
          type="button"
          style={actionBtn}
          onClick={() => {
            const n = views.filter((v) => v.type === "elevation").length + 1;
            const v = {
              ...makeView(state.model.mint(), `South Elevation ${n}`, "elevation"),
              elevationDirection: "south" as const,
            };
            state.model.addView(v);
            state.model.setActiveView(v.id);
            syncEmitted(drawing, state.model, "New Elevation");
          }}
        >
          {t("bim.views.newElevation")}
        </button>
      </div>

      <div style={{ fontSize: 10.5, textTransform: "uppercase", color: "var(--text-dim)" }}>
        {t("bim.views.heading")} ({views.length})
      </div>
      {views.map((v) => {
        const isCurrent = active?.id === v.id;
        return (
          <button
            key={v.id}
            type="button"
            onClick={() => {
              state.model.setActiveView(v.id);
              syncEmitted(drawing, state.model, "Switch View");
            }}
            style={{
              textAlign: "left",
              padding: "5px 8px",
              borderRadius: 3,
              border: `1px solid ${isCurrent ? "var(--accent)" : "var(--border)"}`,
              background: isCurrent ? "var(--bg-selected, rgba(124,77,255,0.14))" : "var(--bg-panel)",
              color: "var(--text)",
              cursor: "pointer",
              font: "inherit",
            }}
          >
            <span style={{ fontWeight: isCurrent ? 600 : 400 }}>{v.name}</span>
            <span style={{ marginLeft: 6, color: "var(--text-dim)", fontSize: 10.5 }}>
              ({v.type} 1:{v.scale})
            </span>
          </button>
        );
      })}

      <div style={{ fontSize: 10.5, textTransform: "uppercase", color: "var(--text-dim)", marginTop: 4 }}>
        {t("bim.sheets.heading")} ({sheets.length})
      </div>
      {sheets.length === 0 ? (
        <div style={{ color: "var(--text-dim)", fontSize: 11.5 }}>{t("bim.sheets.none")}</div>
      ) : (
        sheets.map((s) => (
          <div
            key={s.id}
            style={{
              padding: "5px 8px",
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
            }}
          >
            {s.number} — {s.name}
          </div>
        ))
      )}
    </div>
  );
}

const actionBtn: React.CSSProperties = {
  flex: 1,
  padding: "4px 6px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 11.5,
};
