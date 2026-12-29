import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { bus } from "../../ipc/bus";
import { Select } from "../../ui/common/Select";
import { formatBimLength, isImperialUnit } from "../../commands/file/newBimOptions";
import { unitsOf } from "../../state/documents";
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
import {
  importStarterFamilyIntoModel,
  STARTER_BIM_FAMILIES,
} from "../element/starterFamilyLibrary";
import { syncEmitted } from "../element/sync";
import { openFamilyInCanvasTab } from "../state/familyEditSession";
import { getBimState, notifyBimState, subscribeBimState } from "../state/bimDocumentStore";

function FamilyThumb({ discipline }: { discipline: FamilyDiscipline }) {
  return (
    <svg
      width={32}
      height={32}
      viewBox="0 0 32 32"
      aria-hidden="true"
      style={{
        flexShrink: 0,
        borderRadius: 3,
        border: "1px solid var(--border)",
        background: "var(--bg-panel)",
        color: "var(--accent)",
      }}
    >
      {discipline === "plumbing" && (
        <>
          <rect x={8} y={6} width={16} height={7} rx={2} fill="none" stroke="currentColor" strokeWidth={1.6} />
          <ellipse cx={16} cy={20} rx={6} ry={7} fill="none" stroke="currentColor" strokeWidth={1.6} />
        </>
      )}
      {discipline === "casework" && (
        <>
          <rect x={5} y={8} width={22} height={16} rx={1} fill="none" stroke="currentColor" strokeWidth={1.6} />
          <line x1={16} y1={8} x2={16} y2={24} stroke="currentColor" strokeWidth={1.2} />
          <circle cx={13} cy={16} r={1.2} fill="currentColor" />
          <circle cx={19} cy={16} r={1.2} fill="currentColor" />
        </>
      )}
      {discipline === "furniture" && (
        <>
          <rect x={6} y={9} width={20} height={14} rx={2} fill="none" stroke="currentColor" strokeWidth={1.6} />
          <line x1={6} y1={13} x2={26} y2={13} stroke="currentColor" strokeWidth={1.2} />
          <line x1={10} y1={23} x2={10} y2={26} stroke="currentColor" strokeWidth={1.6} />
          <line x1={22} y1={23} x2={22} y2={26} stroke="currentColor" strokeWidth={1.6} />
        </>
      )}
      {discipline === "lighting" && (
        <>
          <circle cx={16} cy={16} r={7} fill="none" stroke="currentColor" strokeWidth={1.6} />
          <line x1={16} y1={5} x2={16} y2={8} stroke="currentColor" strokeWidth={1.4} />
          <line x1={16} y1={24} x2={16} y2={27} stroke="currentColor" strokeWidth={1.4} />
          <line x1={5} y1={16} x2={8} y2={16} stroke="currentColor" strokeWidth={1.4} />
          <line x1={24} y1={16} x2={27} y2={16} stroke="currentColor" strokeWidth={1.4} />
        </>
      )}
      {discipline === "equipment" && (
        <>
          <rect x={6} y={6} width={20} height={20} rx={2} fill="none" stroke="currentColor" strokeWidth={1.6} />
          <line x1={6} y1={16} x2={26} y2={16} stroke="currentColor" strokeWidth={1.2} />
          <circle cx={16} cy={11} r={2} fill="currentColor" />
        </>
      )}
    </svg>
  );
}

export function BimFamiliesPanel({ drawing }: { drawing: Drawing }) {
  useLanguage();
  const [, bump] = useState(0);
  const [discipline, setDiscipline] = useState<"all" | FamilyDiscipline>("all");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [showStarter, setShowStarter] = useState(false);
  const [selectedVariantByFam, setSelectedVariantByFam] = useState<Record<string, string>>({});
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const [newName, setNewName] = useState("");
  const [newW, setNewW] = useState("900");
  const [newD, setNewD] = useState("600");
  const [newH, setNewH] = useState("900");
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => subscribeBimState(drawing, () => bump((n) => n + 1)), [drawing]);

  const state = getBimState(drawing);
  if (!state) return null;

  const q = search.trim().toLowerCase();
  const catalog = allFamiliesForModel(state.model, discipline).filter(
    (fam) => !q || fam.name.toLowerCase().includes(q) || fam.discipline.toLowerCase().includes(q),
  );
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

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 4 }}>
        <Select
          value={discipline}
          ariaLabel={t("bim.families.filterLabel")}
          options={[
            { value: "all", label: disciplineLabel("all") },
            ...FAMILY_DISCIPLINES.map((d) => ({ value: d, label: disciplineLabel(d) })),
          ]}
          onChange={(v) => setDiscipline(v as "all" | FamilyDiscipline)}
        />
        <input
          type="search"
          data-testid="bim-families-search"
          value={search}
          placeholder={t("bim.families.searchPlaceholder")}
          onChange={(e) => setSearch(e.target.value)}
          style={{
            minWidth: 0,
            padding: "3px 6px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg)",
            color: "var(--text)",
            fontSize: 11,
          }}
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
            data-testid="bim-amfam-visual-editor"
            style={{
              padding: "3px 6px",
              borderRadius: 3,
              border: "1px solid var(--accent)",
              background: "var(--bg-panel)",
              color: "var(--accent)",
              cursor: "pointer",
              fontSize: 10.5,
              fontWeight: 600,
            }}
            onClick={() => bus.emit("dialog:bimFamilyEditor", undefined)}
          >
            {t("bim.familyEditor.openBtn")}
          </button>
          <button
            type="button"
            data-testid="bim-amfam-new-canvas"
            style={{
              padding: "3px 6px",
              borderRadius: 3,
              border: "1px solid var(--accent)",
              background: "color-mix(in srgb, var(--accent) 14%, transparent)",
              color: "var(--accent)",
              cursor: "pointer",
              fontSize: 10.5,
              fontWeight: 600,
            }}
            onClick={() => openFamilyInCanvasTab(drawing)}
          >
            {t("bim.familyCanvas.newBtn")}
          </button>
          <button
            type="button"
            data-testid="bim-starter-library-toggle"
            aria-pressed={showStarter}
            style={{
              padding: "3px 6px",
              borderRadius: 3,
              border: showStarter ? "1px solid var(--accent)" : "1px solid var(--border)",
              background: showStarter ? "color-mix(in srgb, var(--accent) 14%, transparent)" : "var(--bg-panel)",
              color: showStarter ? "var(--accent)" : "var(--text)",
              cursor: "pointer",
              fontSize: 10.5,
              fontWeight: showStarter ? 600 : 400,
            }}
            onClick={() => setShowStarter((s) => !s)}
          >
            {t("bim.starter.toggle")}
          </button>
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
              }).catch(() => {});
              e.target.value = "";
            }}
          />
        </div>
        {showStarter && (
          <div
            data-testid="bim-starter-library-drawer"
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 4,
              marginTop: 4,
              padding: 6,
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
              maxHeight: 240,
              overflowY: "auto",
            }}
          >
            <div style={{ fontSize: 10, fontWeight: 600, color: "var(--accent)" }}>
              {t("bim.starter.heading")}
            </div>
            {STARTER_BIM_FAMILIES.filter(
              (f) =>
                (discipline === "all" || f.discipline === discipline) &&
                (!q || f.name.toLowerCase().includes(q) || f.discipline.toLowerCase().includes(q)),
            ).map((fam) => (
              <div
                key={fam.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 6,
                  padding: "4px 6px",
                  borderRadius: 3,
                  border: "1px solid var(--border)",
                  background: "var(--bg)",
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 11, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {fam.name}
                  </div>
                  <div style={{ fontSize: 9.5, color: "var(--text-dim)" }}>
                    {[fam.discipline, `${fam.widthMm}×${fam.depthMm}×${fam.heightMm}`].join(" · ")}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 3 }}>
                  <button
                    type="button"
                    data-testid={`bim-starter-import-${fam.id}`}
                    style={{
                      padding: "2px 6px",
                      borderRadius: 3,
                      border: "1px solid var(--border)",
                      background: "var(--bg-panel)",
                      color: "var(--text)",
                      fontSize: 10,
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                    onClick={() => {
                      const imported = importStarterFamilyIntoModel(state.model, fam.id);
                      if (imported) {
                        notifyBimState(drawing);
                        setNotice(t("bim.starter.imported", { name: imported.name }));
                      }
                    }}
                  >
                    {t("bim.starter.importBtn")}
                  </button>
                  <button
                    type="button"
                    data-testid={`bim-starter-edit-${fam.id}`}
                    style={{
                      padding: "2px 6px",
                      borderRadius: 3,
                      border: "1px solid var(--accent)",
                      background: "var(--bg-panel)",
                      color: "var(--accent)",
                      fontSize: 10,
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                    onClick={() => {
                      const imported = importStarterFamilyIntoModel(state.model, fam.id);
                      if (imported) {
                        notifyBimState(drawing);
                        openFamilyInCanvasTab(drawing, imported.id);
                      }
                    }}
                  >
                    {t("bim.starter.importCanvasBtn")}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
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

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 4 }}>
        <button
          type="button"
          data-testid="bim-families-view-list"
          aria-pressed={viewMode === "list"}
          onClick={() => setViewMode("list")}
          style={{
            padding: "2px 7px",
            borderRadius: 3,
            border: viewMode === "list" ? "1px solid var(--accent)" : "1px solid var(--border)",
            background: viewMode === "list" ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "var(--bg)",
            color: viewMode === "list" ? "var(--accent)" : "var(--text)",
            fontSize: 10.5,
            cursor: "pointer",
          }}
        >
          {t("bim.families.viewList")}
        </button>
        <button
          type="button"
          data-testid="bim-families-view-grid"
          aria-pressed={viewMode === "grid"}
          onClick={() => setViewMode("grid")}
          style={{
            padding: "2px 7px",
            borderRadius: 3,
            border: viewMode === "grid" ? "1px solid var(--accent)" : "1px solid var(--border)",
            background: viewMode === "grid" ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "var(--bg)",
            color: viewMode === "grid" ? "var(--accent)" : "var(--text)",
            fontSize: 10.5,
            cursor: "pointer",
          }}
        >
          {t("bim.families.viewGrid")}
        </button>
      </div>

      <div
        data-testid={viewMode === "grid" ? "bim-families-grid" : "bim-families-list"}
        style={
          viewMode === "grid"
            ? { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6 }
            : { display: "flex", flexDirection: "column", gap: 6 }
        }
      >
        {catalog.map((fam) => {
          const isCustom = customIds.has(fam.id);
          const variants = "types" in fam ? fam.types : undefined;
          const activeVariantId = selectedVariantByFam[fam.id] ?? variants?.[0]?.id ?? "";
          const activeVariant = variants?.find((v) => v.id === activeVariantId);
          return (
          <div
            key={fam.id}
            data-testid={`bim-family-card-${fam.id}`}
            style={{
              padding: "6px 8px",
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg)",
              display: viewMode === "grid" ? "flex" : "grid",
              flexDirection: viewMode === "grid" ? "column" : undefined,
              gridTemplateColumns: viewMode === "grid" ? undefined : "auto minmax(0, 1fr) auto",
              gap: 6,
              alignItems: viewMode === "grid" ? "stretch" : "center",
              boxSizing: "border-box",
            }}
          >
            <FamilyThumb discipline={fam.discipline} />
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
                {(() => {
                  const u = unitsOf(drawing).baseUnit;
                  const w = activeVariant?.widthMm ?? fam.widthMm;
                  const d = activeVariant?.depthMm ?? fam.depthMm;
                  const h = activeVariant?.heightMm ?? fam.heightMm;
                  if (isImperialUnit(u)) {
                    return [formatBimLength(w, u), formatBimLength(d, u), formatBimLength(h, u)].join("×");
                  }
                  return w + "×" + d + "×" + h + " mm";
                })()}
              </div>
              {variants && variants.length > 0 && (
                <div style={{ marginTop: 3, maxWidth: 160 }}>
                  <Select
                    ariaLabel={t("bim.families.typeVariant")}
                    value={activeVariantId}
                    options={variants.map((tv) => ({ value: tv.id, label: tv.name }))}
                    onChange={(val) =>
                      setSelectedVariantByFam((prev) => ({ ...prev, [fam.id]: val }))
                    }
                  />
                </div>
              )}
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
                  const offset = (totalPlaced % 5) * Math.max((activeVariant?.widthMm ?? fam.widthMm) + 250, 900);
                  const res = placeFamilyComponent(
                    state.model,
                    fam.id,
                    { x: offset, y: 0 },
                    activeVariant ? { familyTypeId: activeVariant.id } : undefined,
                  );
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
                <>
                  <button
                    type="button"
                    data-testid={`bim-family-canvas-${fam.id}`}
                    style={{
                      padding: "3px 6px",
                      borderRadius: 3,
                      border: "1px solid var(--accent)",
                      background: "var(--bg-panel)",
                      color: "var(--accent)",
                      cursor: "pointer",
                      fontSize: 10.5,
                      whiteSpace: "nowrap",
                    }}
                    onClick={() => openFamilyInCanvasTab(drawing, fam.id)}
                  >
                    {t("bim.familyCanvas.canvasShort")}
                  </button>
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
                </>
              )}
            </div>
          </div>
          );
        })}
      </div>
    </div>
  );
}
