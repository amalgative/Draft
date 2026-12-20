import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { Select } from "../../ui/common/Select";
import {
  allFamiliesForModel,
  collectComponentSchedule,
  FAMILY_DISCIPLINES,
  placeFamilyComponent,
  type FamilyDiscipline,
} from "../element/family";
import {
  createDefaultCustomFamily,
  parseAmfam,
  serializeAmfam,
} from "../element/customFamily";
import { syncEmitted } from "../element/sync";
import { getBimState, notifyBimState, subscribeBimState } from "../state/bimDocumentStore";

export function BimFamiliesPanel({ drawing }: { drawing: Drawing }) {
  useLanguage();
  const [, bump] = useState(0);
  const [discipline, setDiscipline] = useState<"all" | FamilyDiscipline>("all");
  const [notice, setNotice] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newW, setNewW] = useState("900");
  const [newD, setNewD] = useState("600");
  const [newH, setNewH] = useState("900");
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => subscribeBimState(drawing, () => bump((n) => n + 1)), [drawing]);

  const state = getBimState(drawing);
  if (!state) return null;

  const catalog = allFamiliesForModel(state.model, discipline);
  const customIds = new Set(state.model.customFamilies().map((f) => f.id));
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

      <div
        data-testid="bim-amfam-bar"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 4,
          padding: 6,
          borderRadius: 3,
          border: "1px solid var(--border)",
          background: "var(--bg)",
        }}
      >
        <div style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>
          {t("bim.amfam.heading")}
        </div>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          <button
            type="button"
            style={{
              padding: "3px 6px",
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
              color: "var(--text)",
              cursor: "pointer",
              fontSize: 10.5,
            }}
            onClick={() => setShowCreate((s) => !s)}
          >
            {t("bim.amfam.new")}
          </button>
          <button
            type="button"
            data-testid="bim-amfam-export"
            style={{
              padding: "3px 6px",
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
              color: "var(--text)",
              cursor: "pointer",
              fontSize: 10.5,
            }}
            onClick={() => {
              const list = state.model.customFamilies();
              const json = serializeAmfam(list);
              if (typeof Blob !== "undefined" && typeof URL.createObjectURL === "function") {
                const blob = new Blob([json], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = "families.amfam";
                a.click();
                URL.revokeObjectURL(url);
              }
              setNotice(t("bim.amfam.exported", { count: list.length }));
            }}
          >
            {t("bim.amfam.export")}
          </button>
          <button
            type="button"
            data-testid="bim-amfam-import"
            style={{
              padding: "3px 6px",
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
              color: "var(--text)",
              cursor: "pointer",
              fontSize: 10.5,
            }}
            onClick={() => fileRef.current?.click()}
          >
            {t("bim.amfam.import")}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".amfam,.json"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              void file.text().then((text) => {
                const parsed = parseAmfam(text);
                if (!parsed.ok) {
                  setNotice(t("bim.amfam.importInvalid"));
                  return;
                }
                for (const fam of parsed.families) {
                  state.model.addCustomFamily(fam);
                }
                notifyBimState(drawing);
                setNotice(t("bim.amfam.imported", { count: parsed.families.length }));
              });
              e.target.value = "";
            }}
          />
        </div>
        {showCreate && (
          <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 2 }}>
            <input
              type="text"
              value={newName}
              placeholder={t("bim.amfam.namePlaceholder")}
              onChange={(e) => setNewName(e.target.value)}
              style={{
                padding: "3px 5px",
                borderRadius: 3,
                border: "1px solid var(--border)",
                background: "var(--bg-panel)",
                color: "var(--text)",
                fontSize: 11,
              }}
            />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 4 }}>
              <input
                type="number"
                value={newW}
                aria-label="W"
                onChange={(e) => setNewW(e.target.value)}
                style={{ minWidth: 0, padding: "2px 4px", borderRadius: 3, border: "1px solid var(--border)", background: "var(--bg-panel)", color: "var(--text)", fontSize: 10.5 }}
              />
              <input
                type="number"
                value={newD}
                aria-label="D"
                onChange={(e) => setNewD(e.target.value)}
                style={{ minWidth: 0, padding: "2px 4px", borderRadius: 3, border: "1px solid var(--border)", background: "var(--bg-panel)", color: "var(--text)", fontSize: 10.5 }}
              />
              <input
                type="number"
                value={newH}
                aria-label="H"
                onChange={(e) => setNewH(e.target.value)}
                style={{ minWidth: 0, padding: "2px 4px", borderRadius: 3, border: "1px solid var(--border)", background: "var(--bg-panel)", color: "var(--text)", fontSize: 10.5 }}
              />
            </div>
            <button
              type="button"
              data-testid="bim-amfam-create"
              style={{
                padding: "3px 6px",
                borderRadius: 3,
                border: "1px solid var(--border)",
                background: "var(--bg-panel)",
                color: "var(--text)",
                cursor: "pointer",
                fontSize: 11,
              }}
              onClick={() => {
                const name = newName.trim();
                if (!name) return;
                const def = createDefaultCustomFamily(
                  state.model.mint(),
                  name,
                  discipline === "all" ? "equipment" : discipline,
                  Number(newW) || 900,
                  Number(newD) || 600,
                  Number(newH) || 900,
                );
                state.model.addCustomFamily(def);
                setNewName("");
                setShowCreate(false);
                notifyBimState(drawing);
              }}
            >
              {t("bim.amfam.create")}
            </button>
          </div>
        )}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {catalog.map((fam) => {
          const isCustom = customIds.has(fam.id);
          return (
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
            <div style={{ display: "flex", gap: 4 }}>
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
              {isCustom && (
                <button
                  type="button"
                  style={{
                    padding: "3px 6px",
                    borderRadius: 3,
                    border: "1px solid var(--border)",
                    background: "var(--bg-panel)",
                    color: "var(--text-dim)",
                    cursor: "pointer",
                    fontSize: 10.5,
                  }}
                  onClick={() => {
                    state.model.removeCustomFamily(fam.id);
                    notifyBimState(drawing);
                  }}
                >
                  {t("bim.amfam.delete")}
                </button>
              )}
            </div>
          </div>
          );
        })}
      </div>
    </div>
  );
}
