import { useEffect, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { Select } from "../../ui/common/Select";
import {
  collectComponentSchedule,
  familiesByDiscipline,
  FAMILY_DISCIPLINES,
  placeFamilyComponent,
  type FamilyDiscipline,
} from "../element/family";
import { syncEmitted } from "../element/sync";
import { getBimState, notifyBimState, subscribeBimState } from "../state/bimDocumentStore";

export function BimFamiliesPanel({ drawing }: { drawing: Drawing }) {
  useLanguage();
  const [, bump] = useState(0);
  const [discipline, setDiscipline] = useState<"all" | FamilyDiscipline>("all");
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => subscribeBimState(drawing, () => bump((n) => n + 1)), [drawing]);

  const state = getBimState(drawing);
  if (!state) return null;

  const catalog = familiesByDiscipline(discipline);
  const placed = collectComponentSchedule(state.model);
  const totalPlaced = placed.reduce((acc, r) => acc + r.count, 0);

  const disciplineLabel = (d: "all" | FamilyDiscipline): string => {
    switch (d) {
      case "all":
        return t("bim.families.discipline.all");
      case "plumbing":
        return t("bim.families.discipline.plumbing");
      case "casework":
        return t("bim.families.discipline.casework");
      case "furniture":
        return t("bim.families.discipline.furniture");
      case "lighting":
        return t("bim.families.discipline.lighting");
      case "equipment":
        return t("bim.families.discipline.equipment");
    }
  };

  return (
    <div
      data-testid="bim-families-panel"
      style={{
        padding: "8px 10px",
        display: "flex",
        flexDirection: "column",
        gap: 8,
        fontSize: 11.5,
        boxSizing: "border-box",
      }}
    >
      <div
        style={{
          fontSize: 11,
          fontWeight: 600,
          textTransform: "uppercase",
          letterSpacing: 0.4,
          color: "var(--accent)",
        }}
      >
        {t("bim.families.heading")}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 4 }}>
        <Select
          value={discipline}
          ariaLabel={t("bim.families.filterLabel")}
          options={[
            { value: "all", label: disciplineLabel("all") },
            ...FAMILY_DISCIPLINES.map((d) => ({ value: d, label: disciplineLabel(d) })),
          ]}
          onChange={(v) => setDiscipline(v as "all" | FamilyDiscipline)}
        />
      </div>

      <div
        style={{
          fontSize: 10.5,
          color: "var(--text-dim)",
        }}
      >
        {t("bim.families.placedSummary", { count: String(totalPlaced) })}
      </div>

      {notice && (
        <div
          style={{
            fontSize: 10.5,
            padding: "4px 6px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg)",
            color: "var(--text)",
          }}
        >
          {notice}
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {catalog.map((fam) => (
          <div
            key={fam.id}
            data-testid={`bim-family-card-${fam.id}`}
            style={{
              padding: "6px 8px",
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg)",
              display: "grid",
              gridTemplateColumns: "minmax(0, 1fr) auto",
              gap: 6,
              alignItems: "center",
              boxSizing: "border-box",
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontWeight: 600,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {fam.name}
              </div>
              <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                {fam.widthMm + "×" + fam.depthMm + "×" + fam.heightMm + " mm"}
              </div>
            </div>
            <button
              type="button"
              data-testid={`bim-family-place-${fam.id}`}
              style={{
                padding: "3px 8px",
                borderRadius: 3,
                border: "1px solid var(--border)",
                background: "var(--bg-panel)",
                color: "var(--text)",
                cursor: "pointer",
                fontSize: 11,
                whiteSpace: "nowrap",
              }}
              onClick={() => {
                const offset = (totalPlaced % 5) * Math.max(fam.widthMm + 250, 900);
                const res = placeFamilyComponent(state.model, fam.id, { x: offset, y: 0 });
                if ("refused" in res) {
                  setNotice(res.refused);
                  return;
                }
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, t("bim.families.placeAction"));
                setNotice(t("bim.echo.elementPlaced", { name: fam.name }));
              }}
            >
              {t("bim.families.place")}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
