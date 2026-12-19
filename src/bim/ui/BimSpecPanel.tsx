import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { failureText } from "../../failureText";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { entityBounds } from "../../engine/scene/entity";
import { Select } from "../../ui/common/Select";
import { elementOfEmitted } from "../element/solve";
import { syncEmitted } from "../element/sync";
import {
  assignSpecToType,
  auditModelSpecs,
  emitKeynoteLegendEntities,
  KEYNOTE_LEGEND_GENERATED_BY,
} from "../element/specLink";
import {
  AMSPEC_FORMAT,
  AMSPEC_SCHEMA_VERSION,
  divisionFromCode,
  type SpecItem,
  type SpecItemStatus,
  type SpecAuthoringMode,
} from "../io/amspec";
import { createStarterSpecDocument } from "../io/csiStarter";
import { buildRecordHandoffZip, computeRecordSpecDiff, applyRecordSpecDiff, type SpecDiffPreview } from "../io/recordHandoff";
import { SpecReconcileModal } from "./SpecReconcileModal";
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
  const [handoffNotice, setHandoffNotice] = useState<{ kind: "ok" | "err"; message: string } | null>(null);
  const [reconcilePreview, setReconcilePreview] = useState<SpecDiffPreview | null>(null);
  const reconcileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => subscribeBimState(drawing, () => bump((n) => n + 1)), [drawing]);

  const state = getBimState(drawing);
  if (!state) return null;

  const spec = state.model.spec();

  const handleDownloadHandoff = () => {
    const zip = buildRecordHandoffZip(state.model, spec);
    const slug = (state.model.project.name || "project")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") || "project";
    const fileName = `${slug}-record-handoff.zip`;
    if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
      const blob = new Blob([zip as unknown as BlobPart], { type: "application/zip" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
    }
    setHandoffNotice({
      kind: "ok",
      message: t("bim.spec.ui.handoffDone", { fileName }),
    });
  };

  const handleReconcileFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const usedSpecIds = new Set(
        auditModelSpecs(state.model).manifest.assigned.map((a) => a.specItemId),
      );
      const preview = computeRecordSpecDiff(spec, text, usedSpecIds);
      if (preview.error || !preview.incomingDoc) {
        setHandoffNotice({ kind: "err", message: preview.error ?? t("bim.spec.refuse.invalidFormat") });
        return;
      }
      setReconcilePreview(preview);
    } catch (err) {
      setHandoffNotice({
        kind: "err",
        message: failureText(err),
      });
    }
  };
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

  const handlePlaceLegend = () => {
    const stale = [...drawing.all()]
      .filter((e) => e.generatedBy === KEYNOTE_LEGEND_GENERATED_BY)
      .map((e) => e.id);
    if (stale.length > 0) drawing.remove(stale);

    let maxX = 29000;
    let maxY = 11400;
    const ents = [...drawing.modelSpace().all()];
    if (ents.length > 0) {
      let modelMaxX = -Infinity;
      let modelMaxY = -Infinity;
      for (const e of ents) {
        const b = entityBounds(e);
        if (b.maxX > modelMaxX) modelMaxX = b.maxX;
        if (b.maxY > modelMaxY) modelMaxY = b.maxY;
      }
      if (Number.isFinite(modelMaxX)) maxX = Math.max(maxX, Math.round(modelMaxX) + 2200);
      if (Number.isFinite(modelMaxY)) maxY = Math.round(modelMaxY);
    }

    const activeView = state.model.activeView();
    const { entities, itemCount } = emitKeynoteLegendEntities(
      state.model,
      { x: maxX, y: maxY },
      activeView?.scale ?? 50,
    );
    for (const ent of entities) drawing.add(ent);
    setHandoffNotice({
      kind: "ok",
      message: t("bim.spec.ui.legendPlaced", { count: String(itemCount) }),
    });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: 8, fontSize: 11.5 }}>
      <div className="collab-actions collab-actions--2">
        <button
          type="button"
          className="collab-btn collab-btn--primary"
          title={t("bim.spec.ui.seedStarter")}
          onClick={handleSeedStarter}
        >
          {t("bim.spec.ui.seedStarter")}
        </button>
        <button
          type="button"
          className="collab-btn"
          title={t("bim.spec.ui.addSection")}
          onClick={handleAddSection}
        >
          {t("bim.spec.ui.addSection")}
        </button>
        <button
          type="button"
          className="collab-btn"
          title={t("bim.spec.ui.importBtn")}
          onClick={() => runViaSession("bim.specIn")}
        >
          {t("bim.spec.ui.importBtn")}
        </button>
        <button
          type="button"
          className="collab-btn"
          title={t("bim.spec.ui.exportBtn")}
          onClick={() => runViaSession("bim.specOut")}
        >
          {t("bim.spec.ui.exportBtn")}
        </button>
        <button
          type="button"
          className="collab-btn"
          title={t("bim.spec.ui.pdfBtn")}
          onClick={() => runViaSession("bim.specPdf")}
        >
          {t("bim.spec.ui.pdfBtn")}
        </button>
        <button
          type="button"
          className="collab-btn collab-btn--primary"
          title={t("bim.spec.ui.placeLegend")}
          onClick={handlePlaceLegend}
        >
          {t("bim.spec.ui.placeLegend")}
        </button>
        <button
          type="button"
          className="collab-btn"
          title={t("bim.spec.ui.handoffZip")}
          onClick={handleDownloadHandoff}
        >
          {t("bim.spec.ui.handoffZip")}
        </button>
        <button
          type="button"
          className="collab-btn"
          title={t("bim.spec.ui.reconcileBtn")}
          onClick={() => reconcileInputRef.current?.click()}
        >
          {t("bim.spec.ui.reconcileBtn")}
        </button>
        <input
          ref={reconcileInputRef}
          type="file"
          accept=".amspec,.json"
          aria-label={t("bim.spec.ui.reconcileBtn")}
          onChange={handleReconcileFile}
          style={{ display: "none" }}
        />
      </div>

      {handoffNotice && (
        <div
          style={{
            padding: "4px 6px",
            borderRadius: 3,
            border: `1px solid ${handoffNotice.kind === "err" ? "var(--danger)" : "var(--border)"}`,
            background: "var(--bg)",
            color: handoffNotice.kind === "err" ? "var(--danger)" : "var(--text-dim)",
            fontSize: 10.5,
          }}
        >
          {handoffNotice.message}
        </div>
      )}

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
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Select
                    value={activeItem.status}
                    ariaLabel={t("bim.spec.field.status")}
                    options={[
                      { value: "active", label: t("bim.spec.status.active") },
                      { value: "excluded", label: t("bim.spec.status.excluded") },
                      { value: "superseded", label: t("bim.spec.status.superseded") },
                    ]}
                    onChange={(val) =>
                      updateItem({ ...activeItem, status: val as SpecItemStatus })
                    }
                  />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Select
                    value={activeItem.mode}
                    ariaLabel={t("bim.spec.field.mode")}
                    options={[
                      { value: "outline", label: t("bim.spec.mode.outline") },
                      { value: "threePart", label: t("bim.spec.mode.threePart") },
                    ]}
                    onChange={(val) =>
                      updateItem({
                        ...activeItem,
                        mode: val as SpecAuthoringMode,
                        ...(val === "threePart" && !activeItem.parts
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
                  />
                </div>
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
                    rows={3}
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
                    style={clauseAreaStyle}
                  />
                  <textarea
                    rows={3}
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
                    style={clauseAreaStyle}
                  />
                  <textarea
                    rows={3}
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
                    style={clauseAreaStyle}
                  />
                </>
              )}
              <button
                type="button"
                className="collab-btn collab-btn--primary"
                title={t("bim.spec.ui.assignSelected")}
                onClick={assignToSelection}
              >
                {t("bim.spec.ui.assignSelected")}
              </button>
            </div>
          )}
        </>
      )}
      <SpecReconcileModal
        key={reconcilePreview ? reconcilePreview.entries.length + ":" + (reconcilePreview.entries[0]?.id ?? "") : "closed"}
        open={reconcilePreview !== null}
        preview={reconcilePreview}
        onCancel={() => setReconcilePreview(null)}
        onApply={(acceptedIds) => {
          if (!reconcilePreview) return;
          const applied = applyRecordSpecDiff(spec, reconcilePreview, acceptedIds);
          state.model.setSpec(applied.merged);
          setBimSpecAudit(drawing, auditModelSpecs(state.model).findings);
          notifyBimState(drawing);
          syncEmitted(drawing, state.model, "Reconcile Spec");
          setHandoffNotice({
            kind: "ok",
            message: t("bim.spec.ui.reconcileDone", {
              added: String(applied.summary.added),
              updated: String(applied.summary.updated),
              superseded: String(applied.summary.superseded),
              preserved: String(applied.summary.preserved),
            }),
          });
          setReconcilePreview(null);
        }}
      />
    </div>
  );
}

const clauseAreaStyle: React.CSSProperties = {
  boxSizing: "border-box",
  minWidth: 0,
  width: "100%",
  padding: "4px 6px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  lineHeight: 1.35,
  minHeight: 54,
  resize: "vertical",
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
