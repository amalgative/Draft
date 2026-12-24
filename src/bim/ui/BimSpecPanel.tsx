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
  buildSpecTakeoff,
  emitKeynoteLegendEntities,
  formatSpecTakeoffCsv,
  KEYNOTE_LEGEND_GENERATED_BY,
  resolveElementSpecItem,
} from "../element/specLink";
import { autoAssignSpecsToUnassignedTypes } from "../element/specAutoMatch";
import {
  AMSPEC_FORMAT,
  AMSPEC_SCHEMA_VERSION,
  divisionFromCode,
  SPEC_CLASSIFICATIONS,
  type SpecClassification,
  type SpecItem,
} from "../io/amspec";
import { createStarterSpecDocument, divisionTitle } from "../io/csiStarter";
import {
  CSI_CATALOG_PRESETS,
  buildSubmittalLogCsv,
  computeSpecCompleteness,
} from "../io/csiClauseTemplates";
import { SpecItemEditor } from "./SpecItemEditor";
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
  const [divFilter, setDivFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "excluded" | "unassigned">("all");
  const [showHeader, setShowHeader] = useState(false);
  const [showExcluded, setShowExcluded] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [quickAddCode, setQuickAddCode] = useState<string>(CSI_CATALOG_PRESETS[0]!.code);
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
  const audit = auditModelSpecs(state.model);
  const usageBySpecId = new Map<string, number>();
  for (const a of audit.manifest.assigned) {
    usageBySpecId.set(a.specItemId, a.elementCount);
  }
  const completeness = computeSpecCompleteness(spec);
  const divisions = [...new Set(items.map((i) => divisionFromCode(i.code)))].sort();
  const q = filter.trim().toLowerCase();
  const visible = items.filter((item) => {
    if (!showExcluded && item.status !== "active") return false;
    if (statusFilter === "active" && item.status !== "active") return false;
    if (statusFilter === "excluded" && item.status !== "excluded") return false;
    if (statusFilter === "unassigned" && (usageBySpecId.get(item.id) ?? 0) > 0) return false;
    if (divFilter !== "all" && divisionFromCode(item.code) !== divFilter) return false;
    if (!q) return true;
    return (
      item.code.toLowerCase().includes(q) ||
      item.title.toLowerCase().includes(q) ||
      item.keynote.toLowerCase().includes(q)
    );
  });

  const activeItem =
    items.find((i) => i.id === selectedId) ?? visible[0] ?? items[0] ?? null;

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
    const preset = CSI_CATALOG_PRESETS.find((p) => p.code === quickAddCode);
    const code = preset ? preset.code : `00 ${String(items.length + 1).padStart(2, "0")} 00`;
    const newItem: SpecItem = {
      id: `spec:${state.model.mint()}`,
      code,
      division: divisionFromCode(code),
      title: preset ? preset.title : t("bim.spec.ui.newSectionTitle"),
      keynote: preset ? preset.keynote : code,
      status: "active",
      mode: preset ? "threePart" : "outline",
      metadata: { submittals: preset ? [...preset.submittals] : [] },
      ...(preset
        ? {
            parts: {
              general: preset.general,
              products: preset.products,
              execution: preset.execution,
            },
          }
        : { outlineNotes: "" }),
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

  const selectLinkedElements = () => {
    if (!activeItem) return;
    const ids = new Set(
      state.model
        .elements()
        .filter((el) => resolveElementSpecItem(state.model, el)?.id === activeItem.id)
        .map((el) => el.id),
    );
    const ents = [...drawing.all()]
      .filter((ent) => {
        const own = elementOfEmitted(ent);
        return own ? ids.has(own) : false;
      })
      .map((ent) => ent.id);
    if (ents.length > 0) drawing.setSelection(ents);
  };

  const isolateLinkedElements = () => {
    if (!activeItem) return;
    const matched = state.model
      .elements()
      .filter((el) => resolveElementSpecItem(state.model, el)?.id === activeItem.id);
    const ids = new Set(matched.map((el) => el.id));
    const cats = [...new Set(matched.map((el) => el.category))];
    const ents = [...drawing.all()]
      .filter((ent) => {
        const own = elementOfEmitted(ent);
        return own ? ids.has(own) : false;
      })
      .map((ent) => ent.id);
    if (ents.length > 0) drawing.setSelection(ents);
    const av = state.model.activeView();
    if (av && cats.length > 0) {
      state.model.addFilter({
        id: "filter:isolate",
        name: "Isolate",
        categories: cats,
        typeIds: [],
        hide: false,
      });
      if (!av.filterIds.includes("filter:isolate")) {
        av.filterIds = [...av.filterIds, "filter:isolate"];
      }
      notifyBimState(drawing);
      syncEmitted(drawing, state.model, "SpecIsolate");
    }
    setHandoffNotice({
      kind: "ok",
      message: t("bim.spec.ui.isolatedCount", { count: String(matched.length) }),
    });
  };

  const handleAutoAssign = () => {
    const res = autoAssignSpecsToUnassignedTypes(state.model);
    setBimSpecAudit(drawing, auditModelSpecs(state.model).findings);
    notifyBimState(drawing);
    syncEmitted(drawing, state.model, "Auto-Assign Specs");
    setHandoffNotice({
      kind: "ok",
      message: t("bim.spec.ui.autoAssigned", { count: String(res.assignedCount) }),
    });
  };

  const handleExportSubmittalsCsv = () => {
    const csv = buildSubmittalLogCsv(spec);
    if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
      try {
        const blob = new Blob([csv], { type: "text/csv" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "submittal-log.csv";
        a.click();
        URL.revokeObjectURL(url);
      } catch {
        // Ignore in headless/jsdom
      }
    }
    setHandoffNotice({ kind: "ok", message: t("specsPanel.notice.exported") });
  };

  const handleExportTakeoffCsv = () => {
    const summary = buildSpecTakeoff(state.model);
    const csv = formatSpecTakeoffCsv(summary);
    if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
      try {
        const blob = new Blob([csv], { type: "text/csv" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "spec-takeoff.csv";
        a.click();
        URL.revokeObjectURL(url);
      } catch {
        // Ignore in headless/jsdom
      }
    }
    setHandoffNotice({ kind: "ok", message: t("specsPanel.notice.exported") });
  };

  const duplicateItem = (item: SpecItem) => {
    const copy: SpecItem = {
      ...item,
      id: `spec:${state.model.mint()}`,
      title: `${item.title} (${t("bim.views.copySuffix")})`,
      metadata: {
        ...item.metadata,
        ...(item.metadata.submittals ? { submittals: [...item.metadata.submittals] } : {}),
      },
      ...(item.parts ? { parts: { ...item.parts } } : {}),
    };
    state.model.upsertSpecItem(copy);
    notifyBimState(drawing);
    setSelectedId(copy.id);
  };

  const deleteItem = (itemId: string) => {
    if (!spec) return;
    state.model.setSpec({
      ...spec,
      items: spec.items.filter((i) => i.id !== itemId),
    });
    setBimSpecAudit(drawing, auditModelSpecs(state.model).findings);
    notifyBimState(drawing);
    setSelectedId(null);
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
          style={{ flex: "1 1 auto" }}
          title={t("bim.spec.ui.placeLegend")}
          onClick={handlePlaceLegend}
        >
          {t("bim.spec.ui.placeLegend")}
        </button>
        <button
          type="button"
          className="collab-btn"
          style={{ flex: "1 1 auto" }}
          title={t("bim.spec.ui.handoffZip")}
          onClick={handleDownloadHandoff}
        >
          {t("bim.spec.ui.handoffZip")}
        </button>
        <button
          type="button"
          className="collab-btn"
          style={{ flex: "1 1 auto" }}
          title={t("bim.spec.ui.reconcileBtn")}
          onClick={() => reconcileInputRef.current?.click()}
        >
          {t("bim.spec.ui.reconcileBtn")}
        </button>
        <button
          type="button"
          data-testid="spec-export-submittals"
          className="collab-btn"
          style={{ flex: "1 1 auto" }}
          disabled={!spec}
          onClick={handleExportSubmittalsCsv}
        >
          {t("specEditor.exportSubmittals")}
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
          {/* Spec Coverage & Audit Summary */}
          <div
            data-testid="bim-spec-audit-summary"
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 4,
              padding: 6,
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "var(--bg)",
              fontSize: 10.5,
            }}
          >
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 4, textAlign: "center" }}>
              <div>
                <strong>{audit.manifest.assigned.length}</strong>
                <div style={{ fontSize: 9.5, color: "var(--text-dim)" }}>{t("bim.spec.audit.assigned")}</div>
              </div>
              <div>
                <strong>{audit.manifest.unassignedTypes.length}</strong>
                <div style={{ fontSize: 9.5, color: "var(--text-dim)" }}>{t("bim.spec.audit.unassigned")}</div>
              </div>
              <div>
                <strong>{audit.manifest.orphanedRefs.length}</strong>
                <div style={{ fontSize: 9.5, color: "var(--text-dim)" }}>{t("bim.spec.audit.orphans")}</div>
              </div>
              <div>
                <strong>{audit.manifest.unusedSpecIds.length}</strong>
                <div style={{ fontSize: 9.5, color: "var(--text-dim)" }}>{t("bim.spec.audit.unused")}</div>
              </div>
            </div>
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
              <button
                type="button"
                className="collab-btn"
                style={{ flex: 1, fontSize: 10 }}
                disabled={audit.manifest.unassignedTypes.length === 0}
                onClick={handleAutoAssign}
              >
                {t("bim.spec.ui.autoAssign")}
              </button>
              <button
                type="button"
                className="collab-btn"
                style={{ flex: 1, fontSize: 10 }}
                onClick={handleExportTakeoffCsv}
              >
                {t("bim.spec.ui.takeoffCsv")}
              </button>
              <button
                type="button"
                className="collab-btn"
                style={{ fontSize: 10 }}
                onClick={() => setShowHeader((v) => !v)}
              >
                {t("specEditor.projectHeader")}
              </button>
            </div>
          </div>

          {showHeader && (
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
              <div style={{ display: "grid", gridTemplateColumns: "1fr 80px", gap: 4 }}>
                <input
                  type="text"
                  value={spec.project.name}
                  placeholder={t("specEditor.projectName")}
                  aria-label={t("specEditor.projectName")}
                  onChange={(e) => {
                    state.model.setSpec({ ...spec, project: { ...spec.project, name: e.target.value } });
                    notifyBimState(drawing);
                  }}
                  style={inputStyle}
                />
                <input
                  type="text"
                  value={spec.project.number}
                  placeholder={t("specEditor.projectNumber")}
                  aria-label={t("specEditor.projectNumber")}
                  onChange={(e) => {
                    state.model.setSpec({ ...spec, project: { ...spec.project, number: e.target.value } });
                    notifyBimState(drawing);
                  }}
                  style={inputStyle}
                />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
                <input
                  type="text"
                  value={spec.project.issueLabel ?? ""}
                  placeholder={t("specEditor.issueLabel")}
                  aria-label={t("specEditor.issueLabel")}
                  onChange={(e) => {
                    state.model.setSpec({ ...spec, project: { ...spec.project, issueLabel: e.target.value } });
                    notifyBimState(drawing);
                  }}
                  style={inputStyle}
                />
                <Select
                  value={spec.classification}
                  ariaLabel={t("specEditor.classification")}
                  options={SPEC_CLASSIFICATIONS.map((c) => ({ value: c, label: c }))}
                  onChange={(v) => {
                    state.model.setSpec({ ...spec, classification: v as SpecClassification });
                    notifyBimState(drawing);
                  }}
                />
              </div>
            </div>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", gap: 4, alignItems: "center" }} data-testid="bim-spec-quick-add">
            <div style={{ minWidth: 0, overflow: "hidden" }}>
              <Select
                ariaLabel={t("specEditor.csiPickerLabel")}
                value={quickAddCode}
                options={CSI_CATALOG_PRESETS.map((p) => ({ value: p.code, label: `${p.code} — ${p.title}` }))}
                onChange={setQuickAddCode}
              />
            </div>
            <button type="button" className="collab-btn collab-btn--primary" style={{ whiteSpace: "nowrap" }} onClick={handleAddSection}>
              {t("specEditor.addPreset")}
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4, fontSize: 10, color: "var(--text-dim)" }}>
            <span data-testid="spec-completeness-pill">
              {t("specEditor.completeness", {
                pct: String(completeness.completenessPct),
                subs: String(completeness.submittalTotal),
              })}
            </span>
            <div style={{ display: "flex", gap: 2 }}>
              {(["all", "active", "excluded", "unassigned"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  aria-pressed={statusFilter === st}
                  onClick={() => setStatusFilter(st)}
                  style={{
                    padding: "1px 4px",
                    borderRadius: 3,
                    border: statusFilter === st ? "1px solid var(--accent)" : "1px solid var(--border)",
                    background: statusFilter === st ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "var(--bg)",
                    color: statusFilter === st ? "var(--accent)" : "var(--text-dim)",
                    fontSize: 9.5,
                    cursor: "pointer",
                  }}
                >
                  {t(
                    st === "all"
                      ? "specEditor.filter.all"
                      : st === "active"
                        ? "specEditor.filter.active"
                        : st === "excluded"
                          ? "specEditor.filter.excluded"
                          : "specEditor.filter.unassigned",
                  )}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 104px", gap: 4, alignItems: "center" }}>
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={t("bim.spec.ui.searchPlaceholder")}
              style={inputStyle}
            />
            <Select
              ariaLabel={t("specsPanel.divisionFilter")}
              value={divFilter}
              options={[
                { value: "all", label: t("specsPanel.allDivisions") },
                ...divisions.map((d) => ({ value: d, label: divisionTitle(d) })),
              ]}
              onChange={setDivFilter}
            />
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10.5, color: "var(--text-dim)", whiteSpace: "nowrap" }}>
            <input
              type="checkbox"
              checked={showExcluded}
              onChange={(e) => setShowExcluded(e.target.checked)}
            />
            {t("bim.spec.ui.showExcluded")}
          </label>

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
            <SpecItemEditor
              item={activeItem}
              onChange={updateItem}
              onDuplicate={() => duplicateItem(activeItem)}
              onDelete={() => deleteItem(activeItem.id)}
              extraActions={
                <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                  <button
                    type="button"
                    className="collab-btn collab-btn--primary"
                    style={{ flex: "1 1 100%" }}
                    title={t("bim.spec.ui.assignSelected")}
                    onClick={assignToSelection}
                  >
                    {t("bim.spec.ui.assignSelected")}
                  </button>
                  <button
                    type="button"
                    className="collab-btn"
                    style={{ flex: "1 1 auto", whiteSpace: "nowrap" }}
                    onClick={selectLinkedElements}
                  >
                    {t("bim.spec.ui.selectLinked")}
                  </button>
                  <button
                    type="button"
                    data-testid="bim-spec-isolate-elements"
                    className="collab-btn"
                    style={{ flex: "1 1 auto", whiteSpace: "nowrap" }}
                    onClick={isolateLinkedElements}
                  >
                    {t("bim.spec.ui.isolateMatches")}
                  </button>
                </div>
              }
            />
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
