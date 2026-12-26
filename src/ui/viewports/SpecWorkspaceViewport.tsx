/**
 * Dedicated full-canvas **Specifications Studio** viewport (v2).
 *
 * Replaces the default 2D drawing canvas when the user switches to the `Specs`
 * workspace mode (`pane:mode: "specs"`). Provides a 3-column MasterFormat studio:
 *  - Left: searchable, division-collapsible specification section list
 *  - Center: `Editor` (full-size `SpecItemEditor`) | `Audit` (`auditModelSpecs` + CAD unassigned)
 *  - Right: **Materials & Assemblies** list with one-click Assign / Clear spec
 *    links for both Drawing Materials (`cadSpecStore`) and BIM Types & Material Layers.
 */

import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { historyFor } from "../../engine/commands/historyFor";
import { AddMaterialCommand } from "../../engine/commands/materialCommands";
import { makePresetMaterial } from "../../engine/render3d/pbrMaterials";
import { bus } from "../../ipc/bus";
import { exportBaseName, setDocumentMode } from "../../state/documents";
import { Select } from "../common/Select";
import {
  assignSpecToDrawingMaterial,
  getCadSpec,
  getMaterialSpecLinks,
  setCadSpec,
  subscribeCadSpec,
} from "../../state/cadSpecStore";
import { getBimState, notifyBimState, subscribeBimState } from "../../bim/state/bimDocumentStore";
import { elementOfEmitted } from "../../bim/element/solve";
import { syncEmitted } from "../../bim/element/sync";
import { focusBimElementsInModel, focusEntitiesInModel } from "./studioFocus";
import {
  AMSPEC_FORMAT,
  AMSPEC_SCHEMA_VERSION,
  divisionFromCode,
  parseSpecDocument,
  serializeSpecDocument,
  type SpecDocument,
  type SpecItem,
} from "../../bim/io/amspec";
import { createStarterSpecDocument, divisionTitle } from "../../bim/io/csiStarter";
import { buildSubmittalLogCsv, CSI_CATALOG_PRESETS } from "../../bim/io/csiClauseTemplates";
import { buildRecordHandoffZip } from "../../bim/io/recordHandoff";
import { exportSpecManualPdf } from "../../bim/io/specPdf";
import { SpecItemEditor } from "../../bim/ui/SpecItemEditor";
import {
  assignSpecToType,
  assignSpecToWallLayer,
  auditModelSpecs,
  SPEC_ITEM_PARAMETER,
} from "../../bim/element/specLink";
import { autoAssignSpecsToUnassignedTypes } from "../../bim/element/specAutoMatch";
import { computeSpecScheduleCoverage } from "../../bim/element/specCrossCheck";
import { LAYERS_PARAMETER, readLayers } from "../../bim/element/wallType";

function triggerDownload(name: string, data: string | Uint8Array, mime: string): void {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return;
  try {
    const part: BlobPart =
      typeof data === "string"
        ? data
        : (() => {
            const copy = new Uint8Array(data.byteLength);
            copy.set(data);
            return copy;
          })();
    const blob = new Blob([part], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  } catch {
    // headless/jsdom fallback
  }
}

export function SpecWorkspaceViewport({
  drawing,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const [, bump] = useState(0);
  const [filter, setFilter] = useState("");
  const [divFilter, setDivFilter] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [centerTab, setCenterTab] = useState<"editor" | "audit">("editor");
  const [collapsedDivs, setCollapsedDivs] = useState<Set<string>>(() => new Set());
  const [quickPresetCode, setQuickPresetCode] = useState<string>(CSI_CATALOG_PRESETS[0]!.code);
  const [notice, setNotice] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const u1 = drawing.subscribe(() => bump((n) => n + 1));
    const u2 = subscribeBimState(drawing, () => bump((n) => n + 1));
    const u3 = subscribeCadSpec(drawing, () => bump((n) => n + 1));
    return () => {
      u1();
      u2();
      u3();
    };
  }, [drawing]);

  const bimState = getBimState(drawing);
  const specDoc: SpecDocument | null = bimState ? bimState.model.spec() : getCadSpec(drawing);
  const items = specDoc?.items ?? [];
  const divisions = [...new Set(items.map((i) => divisionFromCode(i.code)))].sort();

  const q = filter.trim().toLowerCase();
  const visible = items.filter((item) => {
    if (divFilter !== "all" && divisionFromCode(item.code) !== divFilter) return false;
    if (!q) return true;
    return (
      item.code.toLowerCase().includes(q) ||
      item.title.toLowerCase().includes(q) ||
      item.keynote.toLowerCase().includes(q)
    );
  });

  const grouped = new Map<string, SpecItem[]>();
  for (const item of visible) {
    const div = divisionFromCode(item.code);
    const bucket = grouped.get(div);
    if (bucket) bucket.push(item);
    else grouped.set(div, [item]);
  }
  const orderedGroups = [...grouped.entries()].sort((a, b) => a[0].localeCompare(b[0]));

  const activeItem = items.find((i) => i.id === selectedId) ?? visible[0] ?? items[0] ?? null;
  const matLinks = getMaterialSpecLinks(drawing);
  const materials = drawing.materials();
  const bimTypes = bimState ? bimState.model.types() : [];
  const bimAudit = bimState ? auditModelSpecs(bimState.model) : null;
  const unassignedCadMats = materials.filter((m) => !matLinks[m.id]);
  const totalTracked = bimState ? bimTypes.length + materials.length : materials.length;
  const missingTracked =
    unassignedCadMats.length +
    (bimAudit ? bimAudit.findings.filter((f) => f.kind === "unassignedType").length : 0);
  const assignedTracked = Math.max(0, totalTracked - missingTracked);

  const writeDoc = (next: SpecDocument) => {
    if (bimState) {
      bimState.model.setSpec(next);
      notifyBimState(drawing);
      syncEmitted(drawing, bimState.model, "EditSpec");
    } else {
      setCadSpec(drawing, next);
    }
  };

  const handleBackToModel = () => {
    setDocumentMode(drawing, bimState ? "bim" : "drafting");
    bus.emit("pane:mode", { documentId: drawing.id, mode: "2d" });
  };

  const handleSeedStarter = () => {
    const name = bimState ? bimState.model.project.name : exportBaseName(drawing);
    const num = bimState ? bimState.model.project.number : "CAD-001";
    const starter = createStarterSpecDocument(name, num);
    writeDoc(starter);
    setSelectedId(starter.items[0]?.id ?? null);
  };

  const handleAddPreset = () => {
    const preset = CSI_CATALOG_PRESETS.find((p) => p.code === quickPresetCode) ?? CSI_CATALOG_PRESETS[0]!;
    const newItem: SpecItem = {
      id: "spec:" + Date.now().toString(36) + "-" + (items.length + 1),
      code: preset.code,
      division: divisionFromCode(preset.code),
      title: preset.title,
      keynote: preset.keynote,
      status: "active",
      mode: "threePart",
      metadata: { submittals: [...preset.submittals] },
      parts: {
        general: preset.general,
        products: preset.products,
        execution: preset.execution,
      },
    };
    const nextDoc: SpecDocument = specDoc
      ? { ...specDoc, items: [...specDoc.items, newItem] }
      : {
          format: AMSPEC_FORMAT,
          schemaVersion: AMSPEC_SCHEMA_VERSION,
          classification: "csi-masterformat",
          project: {
            name: bimState ? bimState.model.project.name : exportBaseName(drawing),
            number: bimState ? bimState.model.project.number : "CAD-001",
          },
          items: [newItem],
        };
    writeDoc(nextDoc);
    setSelectedId(newItem.id);
  };

  const handleUpdateItem = (next: SpecItem) => {
    if (!specDoc) return;
    writeDoc({
      ...specDoc,
      items: specDoc.items.map((it) =>
        it.id === next.id ? { ...next, division: divisionFromCode(next.code) } : it,
      ),
    });
  };

  const handleDuplicateItem = (src: SpecItem) => {
    if (!specDoc) return;
    const copy: SpecItem = { ...src, id: "spec:" + Date.now().toString(36) + "-dup", title: src.title + " (2)" };
    writeDoc({ ...specDoc, items: [...specDoc.items, copy] });
    setSelectedId(copy.id);
  };

  const handleDeleteItem = (id: string) => {
    if (!specDoc) return;
    const nextItems = specDoc.items.filter((it) => it.id !== id);
    writeDoc({ ...specDoc, items: nextItems });
    if (selectedId === id) setSelectedId(nextItems[0]?.id ?? null);
  };

  const handleQuickAddMaterial = () => {
    const id = "mat-" + Date.now().toString(36);
    const mat = makePresetMaterial("Concrete", id);
    historyFor(drawing).execute(new AddMaterialCommand(drawing, mat, undefined, "AddMaterial"));
  };

  const handleBulkAssign = () => {
    if (!activeItem) return;
    let count = 0;
    if (bimState && drawing.selected.size > 0) {
      const seenTypes = new Set<string>();
      for (const eid of drawing.selected) {
        const ent = drawing.get(eid);
        const bimId = ent ? elementOfEmitted(ent) : null;
        const el = bimId ? bimState.model.element(bimId) : undefined;
        if (el && !seenTypes.has(el.typeId)) {
          seenTypes.add(el.typeId);
          assignSpecToType(bimState.model, el.typeId, activeItem.id);
          count++;
        }
      }
      if (count > 0) {
        notifyBimState(drawing);
        syncEmitted(drawing, bimState.model, "BulkAssignSpec");
      }
    }
    if (count === 0) {
      for (const m of unassignedCadMats) {
        assignSpecToDrawingMaterial(drawing, m.id, activeItem.id);
        count++;
      }
    }
    setNotice(t("specStudio.bulkAssigned", { count: String(count) }));
  };

  const handleAssignToSelection = () => {
    if (!activeItem || drawing.selected.size === 0) return;
    let count = 0;
    if (bimState) {
      const seenTypes = new Set<string>();
      for (const eid of drawing.selected) {
        const ent = drawing.get(eid);
        const bimId = ent ? elementOfEmitted(ent) : null;
        const el = bimId ? bimState.model.element(bimId) : undefined;
        if (el && !seenTypes.has(el.typeId)) {
          seenTypes.add(el.typeId);
          assignSpecToType(bimState.model, el.typeId, activeItem.id);
          count++;
        }
      }
      if (count > 0) {
        notifyBimState(drawing);
        syncEmitted(drawing, bimState.model, "AssignSpecToSelection");
      }
    }
    const seenMats = new Set<string>();
    for (const eid of drawing.selected) {
      const ent = drawing.get(eid);
      const matId = ent && "material" in ent && typeof ent.material === "string" ? ent.material : null;
      if (matId && !seenMats.has(matId)) {
        seenMats.add(matId);
        assignSpecToDrawingMaterial(drawing, matId, activeItem.id);
        count++;
      }
    }
    setNotice(t("specStudio.assignedSelected", { count: String(count) }));
  };

  const handleHighlightUnassigned = () => {
    if (bimState) {
      const unassignedTypeIds = new Set(
        bimState.model
          .types()
          .filter((ty) => !ty.values[SPEC_ITEM_PARAMETER])
          .map((ty) => ty.id),
      );
      const elIds = bimState.model
        .elements()
        .filter((el) => unassignedTypeIds.has(el.typeId))
        .map((el) => el.id);
      if (elIds.length === 0) {
        setNotice(t("specStudio.noneUnassigned"));
        return;
      }
      focusBimElementsInModel(drawing, elIds);
      return;
    }
    const unassignedMatIds = new Set(unassignedCadMats.map((m) => m.id));
    const entIds = [...drawing.modelSpace().all()]
      .filter((e) => "material" in e && typeof e.material === "string" && unassignedMatIds.has(e.material))
      .map((e) => e.id);
    if (entIds.length === 0) {
      setNotice(t("specStudio.noneUnassigned"));
      return;
    }
    focusEntitiesInModel(drawing, entIds);
  };

  const handleExportAmspec = () => {
    if (!specDoc) return;
    triggerDownload("project.amspec", serializeSpecDocument(specDoc), "application/json");
    setNotice(t("specsPanel.notice.exported"));
  };

  const handleImportAmspec = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const raw = await file.text();
    const res = parseSpecDocument(raw);
    if (res.doc) {
      writeDoc(res.doc);
      setSelectedId(res.doc.items[0]?.id ?? null);
      setNotice(t("specsPanel.notice.imported"));
    } else if (res.error) {
      setNotice(res.error);
    }
  };

  const handleRecordHandoff = () => {
    if (!bimState) return;
    const zip = buildRecordHandoffZip(bimState.model, specDoc);
    const fileName = "record-handoff.zip";
    triggerDownload(fileName, zip, "application/zip");
    setNotice(t("bim.spec.ui.handoffDone", { fileName }));
  };

  const handleExportPdf = async () => {
    if (!specDoc) return;
    const bytes = await exportSpecManualPdf(specDoc);
    triggerDownload("project-manual.pdf", bytes, "application/pdf");
    setNotice(t("specsPanel.notice.exported"));
  };

  const handleExportXlsx = async () => {
    if (!specDoc) return;
    const { buildXlsxWorkbook } = await import("../../io/xlsxExport");
    const sectionRows = specDoc.items.map((it) => [it.code, it.title, it.keynote, it.metadata.manufacturer ?? ""]);
    const matRows = materials.map((m) => {
      const linkId = matLinks[m.id];
      const item = linkId ? specDoc.items.find((it) => it.id === linkId) : undefined;
      return [m.name, item ? item.code : "", item ? item.title : ""];
    });
    const auditRows = bimState
      ? bimState.model
          .types()
          .filter((ty) => !ty.values[SPEC_ITEM_PARAMETER])
          .map((ty) => [ty.name, ty.category, "Missing"])
      : unassignedCadMats.map((m) => [m.name, "Material", "Missing"]);
    const bytes = buildXlsxWorkbook([
      { name: "Sections", columns: ["Code", "Title", "Keynote", "Manufacturer"], rows: sectionRows },
      { name: "Materials", columns: ["Material", "Code", "Title"], rows: matRows },
      { name: "Audit", columns: ["Item", "Category", "Status"], rows: auditRows },
    ]);
    triggerDownload(
      exportBaseName(drawing) + "-specs.xlsx",
      bytes,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    setNotice(t("specStudio.xlsxExported"));
  };

  const handleExportSubmittals = () => {
    if (!specDoc) return;
    const csv = buildSubmittalLogCsv(specDoc);
    triggerDownload("submittal-log.csv", csv, "text/csv;charset=utf-8");
    setNotice(t("specsPanel.notice.exported"));
  };

  const toggleDivision = (div: string) => {
    setCollapsedDivs((prev) => {
      const next = new Set(prev);
      if (next.has(div)) next.delete(div);
      else next.add(div);
      return next;
    });
  };

  const countMatLinksForSpec = (specId: string): number => {
    let n = 0;
    for (const v of Object.values(matLinks)) if (v === specId) n++;
    if (bimState) {
      for (const ty of bimTypes) {
        if (ty.values[SPEC_ITEM_PARAMETER] === specId) n++;
      }
    }
    return n;
  };

  return (
    <div
      data-testid="spec-studio-viewport"
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        background: "var(--bg)",
        color: "var(--text)",
        overflow: "hidden",
      }}
    >
      {/* Hidden .amspec file input */}
      <input
        ref={importRef}
        type="file"
        accept=".amspec,.json"
        style={{ display: "none" }}
        onChange={(e) => void handleImportAmspec(e).catch(() => {})}
      />

      {/* Top Toolbar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "6px 12px",
          borderBottom: "1px solid var(--border)",
          background: "var(--bg-panel)",
          flexWrap: "wrap",
        }}
      >
        <strong style={{ fontSize: 12.5, marginRight: 4 }}>{t("specStudio.title")}</strong>
        <input
          type="text"
          data-testid="spec-studio-search"
          aria-label={t("specsPanel.filterPlaceholder")}
          placeholder={t("specsPanel.filterPlaceholder")}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{ ...inputStyle, width: 150 }}
        />
        <div style={{ width: 124 }}>
          <Select
            ariaLabel={t("specsPanel.divisionFilter")}
            value={divFilter}
            options={[
              { value: "all", label: t("specsPanel.allDivisions") },
              ...divisions.map((div) => ({
                value: div,
                label: div + " — " + divisionTitle(div),
              })),
            ]}
            onChange={setDivFilter}
          />
        </div>
        <div style={{ width: 180 }}>
          <Select
            ariaLabel={t("specEditor.csiPickerLabel")}
            value={quickPresetCode}
            options={CSI_CATALOG_PRESETS.map((p) => ({
              value: p.code,
              label: p.code + " — " + p.title,
            }))}
            onChange={setQuickPresetCode}
          />
        </div>
        <button type="button" data-testid="spec-studio-add-preset" style={toolBtn(false)} onClick={handleAddPreset}>
          {t("specEditor.addPreset")}
        </button>
        {!specDoc && (
          <button
            type="button"
            data-testid="spec-studio-seed"
            style={{ ...toolBtn(true), fontWeight: 600 }}
            onClick={handleSeedStarter}
          >
            {t("bim.spec.ui.seedStarter")}
          </button>
        )}
        {specDoc && (
          <button
            type="button"
            data-testid="spec-studio-bulk-assign"
            disabled={!activeItem}
            style={toolBtn(false)}
            onClick={handleBulkAssign}
          >
            {t("specStudio.bulkAssign")}
          </button>
        )}
        {specDoc && (
          <button
            type="button"
            data-testid="spec-studio-assign-selected"
            disabled={!activeItem || drawing.selected.size === 0}
            style={toolBtn(false)}
            onClick={handleAssignToSelection}
          >
            {t("specStudio.assignSelected")}
          </button>
        )}
        <button
          type="button"
          data-testid="spec-studio-highlight-unassigned"
          style={toolBtn(false)}
          onClick={handleHighlightUnassigned}
        >
          {t("specStudio.highlightUnassigned")}
        </button>
        {bimState && specDoc && (
          <button
            type="button"
            data-testid="spec-studio-auto-assign"
            style={toolBtn(false)}
            onClick={() => {
              const res = autoAssignSpecsToUnassignedTypes(bimState.model);
              notifyBimState(drawing);
              syncEmitted(drawing, bimState.model, "AutoAssignSpec");
              setNotice(t("bim.spec.ui.autoAssigned", { count: String(res.assignedCount) }));
            }}
          >
            {t("bim.spec.ui.autoAssign")}
          </button>
        )}
        <div style={{ flex: 1 }} />
        <button type="button" data-testid="spec-studio-import" style={toolBtn(false)} onClick={() => importRef.current?.click()}>
          {t("specStudio.importAmspec")}
        </button>
        <button type="button" data-testid="spec-studio-export" style={toolBtn(false)} disabled={!specDoc} onClick={handleExportAmspec}>
          {t("specStudio.exportAmspec")}
        </button>
        {bimState && (
          <button type="button" data-testid="spec-studio-handoff" style={toolBtn(false)} onClick={handleRecordHandoff}>
            {t("bim.spec.ui.handoffZip")}
          </button>
        )}
        <button type="button" style={toolBtn(false)} disabled={!specDoc} onClick={handleExportSubmittals}>
          {t("specEditor.exportSubmittals")}
        </button>
        <button type="button" style={toolBtn(false)} disabled={!specDoc} onClick={() => void handleExportPdf().catch(() => {})}>
          {t("bim.spec.ui.pdfBtn")}
        </button>
        <button
          type="button"
          data-testid="spec-studio-export-xlsx"
          style={toolBtn(false)}
          disabled={!specDoc}
          onClick={() => void handleExportXlsx().catch(() => {})}
        >
          {t("specStudio.exportXlsx")}
        </button>
        {totalTracked > 0 && (
          <span
            data-testid="spec-studio-coverage-badge"
            style={{
              padding: "2px 7px",
              borderRadius: 10,
              fontSize: 10.5,
              border: missingTracked > 0 ? "1px solid #d97706" : "1px solid #16a34a",
              color: missingTracked > 0 ? "#d97706" : "#16a34a",
              whiteSpace: "nowrap",
            }}
          >
            {missingTracked > 0
              ? t("specStudio.coverageSummary", { assigned: String(assignedTracked), total: String(totalTracked) }) +
                " · " +
                t("specStudio.missingBadge", { count: String(missingTracked) })
              : t("specStudio.coverageSummary", { assigned: String(assignedTracked), total: String(totalTracked) })}
          </span>
        )}
        <button
          type="button"
          data-testid="spec-studio-open-schedules"
          style={toolBtn(false)}
          onClick={() => bus.emit("pane:mode", { documentId: drawing.id, mode: "schedules" })}
        >
          {t("specStudio.openSchedules")}
        </button>
        <button
          type="button"
          data-testid="spec-studio-back-model"
          style={toolBtn(false)}
          onClick={handleBackToModel}
        >
          {t("specStudio.backToModel")}
        </button>
      </div>

      {notice && (
        <div style={{ padding: "4px 12px", fontSize: 11, borderBottom: "1px solid var(--border)", background: "var(--bg-elev)" }}>
          {notice}
        </div>
      )}

      {bimState && (() => {
        const schedCov = computeSpecScheduleCoverage(bimState.model);
        if (schedCov.length === 0) return null;
        return (
          <div
            data-testid="spec-studio-sched-check"
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "4px 12px",
              fontSize: 10.5,
              borderBottom: "1px solid var(--border)",
              background: "var(--bg-panel)",
              flexWrap: "wrap",
            }}
          >
            <strong style={{ color: "var(--text-dim)" }}>{t("specStudio.schedCheckLabel")}</strong>
            {schedCov.map((row) => (
              <span
                key={row.category}
                data-testid={"spec-studio-sched-" + row.category}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "1px 6px",
                  borderRadius: 10,
                  border: row.missing > 0 ? "1px solid #d97706" : "1px solid #16a34a",
                  color: row.missing > 0 ? "#d97706" : "#16a34a",
                }}
              >
                <span style={{ textTransform: "capitalize" }}>
                  {row.category + " " + String(row.assigned) + "/" + String(row.total)}
                </span>
                {row.missing > 0 && activeItem && (
                  <button
                    type="button"
                    data-testid={"spec-studio-fill-" + row.category}
                    onClick={() => {
                      for (const id of row.missingIds) {
                        const el = bimState.model.element(id);
                        if (el) {
                          el.parameters = { ...el.parameters, [SPEC_ITEM_PARAMETER]: activeItem.id };
                        }
                      }
                      notifyBimState(drawing);
                      syncEmitted(drawing, bimState.model, "AssignSpecCategory");
                      setNotice(t("specStudio.assignedCategory", { count: String(row.missing), category: row.category }));
                    }}
                    style={{
                      padding: "0 4px",
                      fontSize: 9.5,
                      borderRadius: 3,
                      border: "1px solid currentColor",
                      background: "transparent",
                      color: "inherit",
                      cursor: "pointer",
                    }}
                  >
                    {t("specStudio.fillMissingBtn")}
                  </button>
                )}
              </span>
            ))}
          </div>
        );
      })()}

      {/* 3-Column Body */}
      <div style={{ flex: 1, minHeight: 0, display: "flex", overflow: "hidden" }}>
        {/* Left: Collapsible CSI Division Tree */}
        <div
          data-testid="spec-studio-list"
          style={{
            width: 260,
            flexShrink: 0,
            borderRight: "1px solid var(--border)",
            background: "var(--bg-panel)",
            overflowY: "auto",
            padding: 8,
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", color: "var(--text-dim)", padding: "0 4px 4px" }}>
            {t("specStudio.sectionsHeading")}
          </div>
          {orderedGroups.map(([div, groupItems]) => {
            const collapsed = collapsedDivs.has(div);
            return (
              <div key={div} style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <button
                  type="button"
                  data-testid={"spec-studio-div-" + div}
                  aria-expanded={!collapsed}
                  onClick={() => toggleDivision(div)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 4,
                    padding: "4px 6px",
                    borderRadius: 3,
                    border: "none",
                    background: "var(--bg-elev)",
                    color: "var(--text-dim)",
                    fontSize: 10.5,
                    fontWeight: 700,
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {(collapsed ? "▸ " : "▾ ") + div + " — " + divisionTitle(div)}
                  </span>
                  <span>{groupItems.length}</span>
                </button>
                {!collapsed &&
                  groupItems.map((item) => {
                    const isSel = activeItem?.id === item.id;
                    const linkCount = countMatLinksForSpec(item.id);
                    const sectionHeading = item.title;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={"spec-studio-item-" + item.id}
                        onClick={() => {
                          setSelectedId(item.id);
                          setCenterTab("editor");
                        }}
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 2,
                          padding: "6px 8px",
                          marginLeft: 6,
                          borderRadius: 4,
                          border: isSel ? "1px solid var(--accent)" : "1px solid var(--border)",
                          background: isSel ? "color-mix(in srgb, var(--accent) 14%, transparent)" : "var(--bg)",
                          color: "var(--text)",
                          textAlign: "left",
                          cursor: "pointer",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4 }}>
                          <span style={{ fontSize: 10.5, fontWeight: 700, color: "var(--accent)", fontVariantNumeric: "tabular-nums" }}>
                            {item.code}
                          </span>
                          {linkCount > 0 && (
                            <span
                              style={{
                                fontSize: 9.5,
                                padding: "0 5px",
                                borderRadius: 8,
                                background: "color-mix(in srgb, var(--accent) 18%, transparent)",
                                color: "var(--accent)",
                                fontWeight: 600,
                              }}
                            >
                              {linkCount}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 11.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {sectionHeading}
                        </div>
                      </button>
                    );
                  })}
              </div>
            );
          })}
        </div>

        {/* Center: Editor | Audit */}
        <div
          data-testid="spec-studio-editor"
          style={{ flex: 1, minWidth: 280, display: "flex", flexDirection: "column", overflow: "hidden" }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "6px 14px",
              borderBottom: "1px solid var(--border)",
              background: "var(--bg-panel)",
            }}
          >
            <button
              type="button"
              data-testid="spec-studio-tab-editor"
              aria-pressed={centerTab === "editor"}
              style={toolBtn(centerTab === "editor")}
              onClick={() => setCenterTab("editor")}
            >
              {t("specStudio.tabEditor")}
            </button>
            <button
              type="button"
              data-testid="spec-studio-tab-audit"
              aria-pressed={centerTab === "audit"}
              style={toolBtn(centerTab === "audit")}
              onClick={() => setCenterTab("audit")}
            >
              {t("specStudio.tabAudit")}
            </button>
          </div>
          <div style={{ flex: 1, overflowY: "auto", padding: 14 }}>
            {centerTab === "editor" ? (
              activeItem ? (
                <SpecItemEditor
                  item={activeItem}
                  onChange={handleUpdateItem}
                  onDuplicate={() => handleDuplicateItem(activeItem)}
                  onDelete={() => handleDeleteItem(activeItem.id)}
                />
              ) : (
                <div style={{ padding: 24, textAlign: "center", color: "var(--text-dim)", fontSize: 12.5 }}>
                  {t("specStudio.selectSectionPrompt")}
                </div>
              )
            ) : (
              <div data-testid="spec-studio-audit-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {bimAudit ? (
                  <>
                    {bimAudit.manifest.unassignedTypes.length === 0 &&
                    bimAudit.manifest.orphanedRefs.length === 0 &&
                    unassignedCadMats.length === 0 ? (
                      <div style={{ color: "var(--text-dim)", fontSize: 12 }}>{t("specStudio.auditClean")}</div>
                    ) : null}
                    {bimAudit.manifest.unassignedTypes.length > 0 && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <strong style={{ fontSize: 11.5 }}>{t("specStudio.auditUnassignedTypes")}</strong>
                        {bimAudit.manifest.unassignedTypes.map((ut) => (
                          <div key={ut.typeId} style={auditRowStyle}>
                            <span>{ut.name}</span>
                            <button
                              type="button"
                              disabled={!activeItem}
                              style={{ ...toolBtn(false), padding: "2px 7px", fontSize: 10 }}
                              onClick={() => {
                                if (!bimState || !activeItem) return;
                                assignSpecToType(bimState.model, ut.typeId, activeItem.id);
                                notifyBimState(drawing);
                                syncEmitted(drawing, bimState.model, "AssignSpec");
                              }}
                            >
                              {t("specStudio.assignSpec")}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    {bimAudit.manifest.orphanedRefs.length > 0 && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <strong style={{ fontSize: 11.5 }}>{t("specStudio.auditOrphans")}</strong>
                        {bimAudit.manifest.orphanedRefs.map((o, i) => {
                          const orphanText = o.label;
                          return (
                            <div key={o.specItemId + "-" + i} style={auditRowStyle}>
                              <span>{orphanText}</span>
                              <span style={{ fontSize: 10, color: "var(--danger, #e06c75)" }}>{o.specItemId}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                ) : null}
                {unassignedCadMats.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <strong style={{ fontSize: 11.5 }}>{t("specStudio.auditUnassignedMaterials")}</strong>
                    {unassignedCadMats.map((m) => (
                      <div key={m.id} style={auditRowStyle}>
                        <span>{m.name}</span>
                        <button
                          type="button"
                          disabled={!activeItem}
                          style={{ ...toolBtn(false), padding: "2px 7px", fontSize: 10 }}
                          onClick={() => {
                            if (activeItem) assignSpecToDrawingMaterial(drawing, m.id, activeItem.id);
                          }}
                        >
                          {t("specStudio.assignSpec")}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {!bimAudit && unassignedCadMats.length === 0 && (
                  <div style={{ color: "var(--text-dim)", fontSize: 12 }}>{t("specStudio.auditClean")}</div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Materials & Assemblies Assignment */}
        <div
          data-testid="spec-studio-materials"
          style={{
            width: 290,
            flexShrink: 0,
            borderLeft: "1px solid var(--border)",
            background: "var(--bg-panel)",
            overflowY: "auto",
            padding: 10,
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "var(--text-dim)" }}>
            {t("specStudio.materialsHeading")}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 11, fontWeight: 600 }}>{t("specStudio.drawingMaterials")}</span>
              <button
                type="button"
                data-testid="spec-studio-add-material"
                style={{ ...toolBtn(false), padding: "2px 7px", fontSize: 10.5 }}
                onClick={handleQuickAddMaterial}
              >
                {t("specStudio.addQuickMaterial")}
              </button>
            </div>
            {materials.length === 0 ? (
              <div style={{ fontSize: 11, color: "var(--text-dim)", padding: "6px 0" }}>
                {t("specStudio.noMaterials")}
              </div>
            ) : (
              materials.map((m) => {
                const linkedId = matLinks[m.id];
                const linkedItem = linkedId ? items.find((i) => i.id === linkedId) : undefined;
                const swatch = "rgb(" + m.diffuse.r + ", " + m.diffuse.g + ", " + m.diffuse.b + ")";
                return (
                  <div
                    key={m.id}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                      padding: 6,
                      borderRadius: 4,
                      border: "1px solid var(--border)",
                      background: "var(--bg)",
                      fontSize: 11,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span
                        style={{
                          width: 12,
                          height: 12,
                          borderRadius: 2,
                          background: swatch,
                          border: "1px solid var(--border)",
                          flexShrink: 0,
                        }}
                      />
                      <span style={{ flex: 1, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {m.name}
                      </span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4 }}>
                      <span style={{ fontSize: 10, color: linkedItem ? "var(--accent)" : "var(--text-dim)", fontVariantNumeric: "tabular-nums" }}>
                        {linkedItem ? linkedItem.code : t("specStudio.unassigned")}
                      </span>
                      <div style={{ display: "inline-flex", gap: 3 }}>
                        <button
                          type="button"
                          data-testid={"spec-studio-locate-mat-" + m.id}
                          title={t("specStudio.locateInModel")}
                          style={{ ...toolBtn(false), padding: "2px 5px", fontSize: 10 }}
                          onClick={() => {
                            const ids: string[] = [];
                            for (const e of drawing.modelSpace().all()) {
                              if ((e as { materialId?: string }).materialId === m.id) ids.push(e.id);
                            }
                            focusEntitiesInModel(drawing, ids, true);
                          }}
                        >
                          ⌖
                        </button>
                        <button
                          type="button"
                          data-testid={"spec-studio-assign-mat-" + m.id}
                          disabled={!activeItem}
                          style={{ ...toolBtn(false), padding: "2px 6px", fontSize: 10 }}
                          onClick={() => {
                            if (activeItem) assignSpecToDrawingMaterial(drawing, m.id, activeItem.id);
                          }}
                        >
                          {t("specStudio.assignSpec")}
                        </button>
                        {linkedId && (
                          <button
                            type="button"
                            data-testid={"spec-studio-clear-mat-" + m.id}
                            style={{ ...toolBtn(false), padding: "2px 6px", fontSize: 10 }}
                            onClick={() => assignSpecToDrawingMaterial(drawing, m.id, null)}
                          >
                            {t("specStudio.clearSpec")}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {bimState && bimTypes.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6, borderTop: "1px solid var(--border)", paddingTop: 8 }}>
              <span style={{ fontSize: 11, fontWeight: 600 }}>{t("specStudio.bimTypes")}</span>
              {bimTypes.map((ty) => {
                const assignedId =
                  typeof ty.values[SPEC_ITEM_PARAMETER] === "string"
                    ? (ty.values[SPEC_ITEM_PARAMETER] as string)
                    : undefined;
                const assignedItem = assignedId ? items.find((i) => i.id === assignedId) : undefined;
                const layers =
                  LAYERS_PARAMETER in ty.values ? readLayers(ty.values[LAYERS_PARAMETER]).layers : [];
                return (
                  <div
                    key={ty.id}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                      padding: 6,
                      borderRadius: 4,
                      border: "1px solid var(--border)",
                      background: "var(--bg)",
                      fontSize: 11,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                      <span style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {ty.name}
                      </span>
                      <span style={{ fontSize: 9.5, color: "var(--text-dim)" }}>{ty.category}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4 }}>
                      <span style={{ fontSize: 10, color: assignedItem ? "var(--accent)" : "var(--text-dim)", fontVariantNumeric: "tabular-nums" }}>
                        {assignedItem ? assignedItem.code : t("specStudio.unassigned")}
                      </span>
                      <div style={{ display: "inline-flex", gap: 3 }}>
                        <button
                          type="button"
                          data-testid={"spec-studio-locate-type-" + ty.id}
                          title={t("specStudio.locateInModel")}
                          style={{ ...toolBtn(false), padding: "2px 5px", fontSize: 10 }}
                          onClick={() => {
                            const elIds = bimState.model
                              .elements()
                              .filter((el) => el.typeId === ty.id)
                              .map((el) => el.id);
                            focusBimElementsInModel(drawing, elIds, true);
                          }}
                        >
                          ⌖
                        </button>
                        <button
                          type="button"
                          data-testid={"spec-studio-assign-type-" + ty.id}
                          disabled={!activeItem}
                          style={{ ...toolBtn(false), padding: "2px 6px", fontSize: 10 }}
                          onClick={() => {
                            if (!activeItem) return;
                            assignSpecToType(bimState.model, ty.id, activeItem.id);
                            notifyBimState(drawing);
                            syncEmitted(drawing, bimState.model, "AssignSpec");
                          }}
                        >
                          {t("specStudio.assignSpec")}
                        </button>
                        {assignedId && (
                          <button
                            type="button"
                            data-testid={"spec-studio-clear-type-" + ty.id}
                            style={{ ...toolBtn(false), padding: "2px 6px", fontSize: 10 }}
                            onClick={() => {
                              assignSpecToType(bimState.model, ty.id, null);
                              notifyBimState(drawing);
                              syncEmitted(drawing, bimState.model, "ClearSpec");
                            }}
                          >
                            {t("specStudio.clearSpec")}
                          </button>
                        )}
                      </div>
                    </div>
                    {layers.length > 0 && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 2, paddingLeft: 6, borderLeft: "2px solid var(--border)" }}>
                        {layers.map((layer, idx) => {
                          const lSpec = layer.specItemId
                            ? items.find((i) => i.id === layer.specItemId)
                            : undefined;
                          return (
                            <div
                              key={ty.id + "-l-" + idx}
                              style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4, fontSize: 10 }}
                            >
                              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--text-dim)" }}>
                                {layer.material + " (" + layer.thickness + ")"}
                              </span>
                              <button
                                type="button"
                                style={{ ...toolBtn(false), padding: "1px 5px", fontSize: 9.5 }}
                                disabled={!activeItem && !lSpec}
                                onClick={() => {
                                  assignSpecToWallLayer(
                                    bimState.model,
                                    ty.id,
                                    idx,
                                    lSpec ? null : activeItem?.id ?? null,
                                  );
                                  notifyBimState(drawing);
                                  syncEmitted(drawing, bimState.model, "AssignLayerSpec");
                                }}
                              >
                                {lSpec ? lSpec.code : t("specStudio.assignSpec")}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const toolBtn = (active: boolean): React.CSSProperties => ({
  padding: "4px 9px",
  borderRadius: 4,
  border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
  background: active ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "var(--bg)",
  color: active ? "var(--accent)" : "var(--text)",
  fontSize: 11,
  cursor: "pointer",
  whiteSpace: "nowrap",
});

const auditRowStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: 8,
  padding: "6px 8px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
  fontSize: 11.5,
};

const inputStyle: React.CSSProperties = {
  padding: "3px 6px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11.5,
};
