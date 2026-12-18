import { useEffect, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { elementOfEmitted } from "../element/solve";
import { syncEmitted } from "../element/sync";
import { assignSpecToType, auditModelSpecs } from "../element/specLink";
import {
  AMSPEC_FORMAT,
  AMSPEC_SCHEMA_VERSION,
  divisionFromCode,
  type SpecItem,
  type SpecItemStatus,
  type SpecAuthoringMode,
} from "../io/amspec";
import { createStarterSpecDocument } from "../io/csiStarter";
import { registry } from "../../commands/registryCore";
import {
  getBimState,
  notifyBimState,
  setBimSpecAudit,
  subscribeBimState,
} from "../state/bimDocumentStore";
import type { CommandSession } from "../../commands/session";

export function BimSpecPanel({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const [, bump] = useState(0);
  const [filter, setFilter] = useState("");
  const [showExcluded, setShowExcluded] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => subscribeBimState(drawing, () => bump((n) => n + 1)), [drawing]);

  const state = getBimState(drawing);
  if (!state) return null;

  const spec = state.model.spec();
  const items = spec?.items ?? [];
  const q = filter.trim().toLowerCase();
  const visible = items.filter((item) => {
    if (!showExcluded && item.status !== "active") return false;
    if (!q) return true;
    return (
      item.code.toLowerCase().includes(q) ||
      item.title.toLowerCase().includes(q) ||
      item.keynote.toLowerCase().includes(q)
    );
  });

  const activeItem =
    items.find((i) => i.id === selectedId) ?? visible[0] ?? items[0] ?? null;

  const audit = auditModelSpecs(state.model);
  const usageBySpecId = new Map<string, number>();
  for (const a of audit.manifest.assigned) {
    usageBySpecId.set(a.specItemId, a.elementCount);
  }

  const runViaSession = (id: string) => {
    const def = registry.get(id);
    if (def) void session.run(def).catch(() => {});
  };

  const handleSeedStarter = () => {
    const starter = createStarterSpecDocument(state.model.project.name, state.model.project.number);
    state.model.setSpec(starter);
    notifyBimState(drawing);
    syncEmitted(drawing, state.model, "Seed Spec");
    setSelectedId(starter.items[0]?.id ?? null);
  };

  const handleAddSection = () => {
    const n = items.length + 1;
    const code = `00 ${String(n).padStart(2, "0")} 00`;
    const newItem: SpecItem = {
      id: `spec:${state.model.mint()}`,
      code,
      division: divisionFromCode(code),
      title: t("bim.spec.ui.newSectionTitle"),
      keynote: code,
      status: "active",
      mode: "outline",
      metadata: { submittals: [] },
      outlineNotes: "",
    };
    if (!spec) {
      state.model.setSpec({
        format: AMSPEC_FORMAT,
        schemaVersion: AMSPEC_SCHEMA_VERSION,
        classification: "csi-masterformat",
        project: { name: state.model.project.name, number: state.model.project.number },
        items: [newItem],
      });
    } else {
      state.model.upsertSpecItem(newItem);
    }
    notifyBimState(drawing);
    setSelectedId(newItem.id);
  };

  const updateItem = (next: SpecItem) => {
    state.model.upsertSpecItem({
      ...next,
      division: divisionFromCode(next.code),
    });
    notifyBimState(drawing);
    syncEmitted(drawing, state.model, "Edit Spec");
  };

  const assignToSelection = () => {
    if (!activeItem) return;
    const typeIds = new Set<string>();
    for (const id of drawing.selected) {
      const ent = drawing.get(id);
      const eid = ent ? elementOfEmitted(ent) : null;
      const el = eid ? state.model.element(eid) : undefined;
      if (el) typeIds.add(el.typeId);
    }
    for (const tid of typeIds) assignSpecToType(state.model, tid, activeItem.id);
    if (typeIds.size > 0) {
      setBimSpecAudit(drawing, auditModelSpecs(state.model).findings);
      notifyBimState(drawing);
      syncEmitted(drawing, state.model, "Assign Spec");
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: 8, fontSize: 11.5 }}>
      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
        <button type="button" style={btnStyle} onClick={handleSeedStarter}>
          {t("bim.spec.ui.seedStarter")}
        </button>
        <button type="button" style={btnStyle} onClick={handleAddSection}>
          {t("bim.spec.ui.addSection")}
        </button>
        <button type="button" style={btnStyle} onClick={() => runViaSession("bim.specIn")}>
          {t("bim.spec.ui.importBtn")}
        </button>
        <button type="button" style={btnStyle} onClick={() => runViaSession("bim.specOut")}>
          {t("bim.spec.ui.exportBtn")}
        </button>
        <button type="button" style={btnStyle} onClick={() => runViaSession("bim.specPdf")}>
          {t("bim.spec.ui.pdfBtn")}
        </button>
      </div>

      {!spec ? (
        <div style={{ color: "var(--text-dim)", padding: "6px 2px" }}>
          {t("bim.spec.ui.empty")}
        </div>
      ) : (
        <>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={t("bim.spec.ui.searchPlaceholder")}
              style={{ ...inputStyle, flex: "1 1 120px" }}
            />
            <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10.5, color: "var(--text-dim)", whiteSpace: "nowrap" }}>
              <input
                type="checkbox"
                checked={showExcluded}
                onChange={(e) => setShowExcluded(e.target.checked)}
              />
              {t("bim.spec.ui.showExcluded")}
            </label>
          </div>

          <div
            style={{
              maxHeight: 170,
              overflowY: "auto",
              border: "1px solid var(--border)",
              borderRadius: 4,
              background: "var(--bg)",
            }}
          >
            {visible.map((item) => {
              const sel = activeItem?.id === item.id;
              const usedCount = usageBySpecId.get(item.id) ?? 0;
              const sectionCode = item.code;
              const sectionName = item.title;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    padding: "4px 6px",
                    border: "none",
                    borderBottom: "1px solid var(--border)",
                    background: sel ? "var(--bg-selected, rgba(124,77,255,0.14))" : "transparent",
                    color: item.status === "active" ? "var(--text)" : "var(--text-dim)",
                    cursor: "pointer",
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 4,
                    fontSize: 11,
                  }}
                >
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    <strong>{sectionCode}</strong> {sectionName}
                  </span>
                  <span style={{ fontSize: 10, color: "var(--text-dim)", flexShrink: 0 }}>
                    {usedCount > 0 ? `[${usedCount}]` : item.status === "excluded" ? "×" : ""}
                  </span>
                </button>
              );
            })}
          </div>

          {activeItem && (
            <div style={{ display: "flex", flexDirection: "column", gap: 5, borderTop: "1px solid var(--border)", paddingTop: 6 }}>
              <div style={{ display: "flex", gap: 4 }}>
                <input
                  type="text"
                  value={activeItem.code}
                  aria-label={t("bim.spec.field.code")}
                  onChange={(e) => updateItem({ ...activeItem, code: e.target.value })}
                  style={{ ...inputStyle, width: 68, flexShrink: 0 }}
                />
                <input
                  type="text"
                  value={activeItem.title}
                  aria-label={t("bim.spec.field.title")}
                  onChange={(e) => updateItem({ ...activeItem, title: e.target.value })}
                  style={{ ...inputStyle, flex: 1, minWidth: 0 }}
                />
              </div>
              <input
                type="text"
                value={activeItem.keynote}
                aria-label={t("bim.spec.field.keynote")}
                placeholder={t("bim.spec.field.keynote")}
                onChange={(e) => updateItem({ ...activeItem, keynote: e.target.value })}
                style={inputStyle}
              />
              <div style={{ display: "flex", gap: 4 }}>
                <select
                  value={activeItem.status}
                  aria-label={t("bim.spec.field.status")}
                  onChange={(e) =>
                    updateItem({ ...activeItem, status: e.target.value as SpecItemStatus })
                  }
                  style={{ ...inputStyle, flex: 1 }}
                >
                  <option value="active">{t("bim.spec.status.active")}</option>
                  <option value="excluded">{t("bim.spec.status.excluded")}</option>
                  <option value="superseded">{t("bim.spec.status.superseded")}</option>
                </select>
                <select
                  value={activeItem.mode}
                  aria-label={t("bim.spec.field.mode")}
                  onChange={(e) =>
                    updateItem({
                      ...activeItem,
                      mode: e.target.value as SpecAuthoringMode,
                      ...(e.target.value === "threePart" && !activeItem.parts
                        ? {
                            parts: {
                              general: activeItem.outlineNotes ?? "",
                              products: "",
                              execution: "",
                            },
                          }
                        : {}),
                    })
                  }
                  style={{ ...inputStyle, flex: 1 }}
                >
                  <option value="outline">{t("bim.spec.mode.outline")}</option>
                  <option value="threePart">{t("bim.spec.mode.threePart")}</option>
                </select>
              </div>
              {activeItem.mode === "outline" ? (
                <textarea
                  rows={4}
                  value={activeItem.outlineNotes ?? ""}
                  aria-label={t("bim.spec.field.outlineNotes")}
                  placeholder={t("bim.spec.field.outlineNotes")}
                  onChange={(e) => updateItem({ ...activeItem, outlineNotes: e.target.value })}
                  style={inputStyle}
                />
              ) : (
                <>
                  <textarea
                    rows={2}
                    value={activeItem.parts?.general ?? ""}
                    placeholder={t("bim.spec.pdf.part1")}
                    onChange={(e) =>
                      updateItem({
                        ...activeItem,
                        parts: {
                          general: e.target.value,
                          products: activeItem.parts?.products ?? "",
                          execution: activeItem.parts?.execution ?? "",
                        },
                      })
                    }
                    style={inputStyle}
                  />
                  <textarea
                    rows={2}
                    value={activeItem.parts?.products ?? ""}
                    placeholder={t("bim.spec.pdf.part2")}
                    onChange={(e) =>
                      updateItem({
                        ...activeItem,
                        parts: {
                          general: activeItem.parts?.general ?? "",
                          products: e.target.value,
                          execution: activeItem.parts?.execution ?? "",
                        },
                      })
                    }
                    style={inputStyle}
                  />
                  <textarea
                    rows={2}
                    value={activeItem.parts?.execution ?? ""}
                    placeholder={t("bim.spec.pdf.part3")}
                    onChange={(e) =>
                      updateItem({
                        ...activeItem,
                        parts: {
                          general: activeItem.parts?.general ?? "",
                          products: activeItem.parts?.products ?? "",
                          execution: e.target.value,
                        },
                      })
                    }
                    style={inputStyle}
                  />
                </>
              )}
              <button type="button" style={btnStyle} onClick={assignToSelection}>
                {t("bim.spec.ui.assignSelected")}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const btnStyle: React.CSSProperties = {
  padding: "3px 6px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 10.5,
};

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
