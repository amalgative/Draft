/**
 * Dedicated full-canvas **Specifications Studio** viewport (v3).
 *
 * Replaces the default 2D drawing canvas when the user switches to the `Specs`
 * workspace mode (`pane:mode: "specs"`). Provides a clean, multi-pane
 * 3-column CSI MasterFormat workflow:
 *  - Clean top header: title, visual coverage bar, Seed/Auto-Assign, Import,
 *    grouped Export menu, Open Schedules, Back to Model.
 *  - Left rail: division-collapsible section browser with search, division
 *    filter, preset picker, `+ Custom` blank section button, status/submittal
 *    badges, and drag-out support for drag-and-drop assignment.
 *  - Center pane: guided empty state, `Editor | Linked (N) | Audit (M)` tabs,
 *    and `Prev / Next` section stepping.
 *  - Right rail: armed-spec banner with `Assign Selected`, `Bulk Assign`, and
 *    `Highlight Unassigned`, searchable/filterable Materials & Assemblies list
 *    (`All | Unassigned | Linked`), and drag-and-drop assignment targets.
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
  AddSpecSectionsModal,
  type AddSectionsTab,
  type ModelGapSuggestion,
} from "../../bim/ui/AddSpecSectionsModal";
import {
  assignSpecToType,
  assignSpecToWallLayer,
  auditModelSpecs,
  SPEC_ITEM_PARAMETER,
} from "../../bim/element/specLink";
import { autoAssignSpecsToUnassignedTypes } from "../../bim/element/specAutoMatch";
import { computeSpecScheduleCoverage } from "../../bim/element/specCrossCheck";
import { LAYERS_PARAMETER, readLayers } from "../../bim/element/wallType";

const SPEC_DRAG_MIME = "application/x-amdr-spec-id";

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
  const [matSearch, setMatSearch] = useState("");
  const [matFilter, setMatFilter] = useState<"all" | "unassigned" | "linked">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [centerTab, setCenterTab] = useState<"editor" | "linked" | "audit">("editor");
  const [collapsedDivs, setCollapsedDivs] = useState<Set<string>>(() => new Set());
  const [quickPresetCode, setQuickPresetCode] = useState<string>(CSI_CATALOG_PRESETS[0]!.code);
  const [exportOpen, setExportOpen] = useState(false);
  const [addModal, setAddModal] = useState<{ tab: AddSectionsTab; division: string | null } | null>(null);
  const [draggingSpecId, setDraggingSpecId] = useState<string | null>(null);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    if (!exportOpen) return;
    const onDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExportOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [exportOpen]);

  useEffect(() => {
    const onShortcut = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setAddModal({ tab: "catalog", division: null });
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, []);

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
  const flatVisible = orderedGroups.flatMap(([, groupItems]) => groupItems);

  const activeItem = items.find((i) => i.id === selectedId) ?? flatVisible[0] ?? items[0] ?? null;
  const activeIdx = activeItem ? flatVisible.findIndex((i) => i.id === activeItem.id) : -1;

  const matLinks = getMaterialSpecLinks(drawing);
  const materials = drawing.materials();
  const bimTypes = bimState ? bimState.model.types() : [];
  const bimAudit = bimState ? auditModelSpecs(bimState.model) : null;
  const unassignedCadMats = materials.filter((m) => !matLinks[m.id]);
  const totalTracked = bimState ? bimTypes.length + materials.length : materials.length;
  const unassignedTypeCount = bimAudit ? bimAudit.manifest.unassignedTypes.length : 0;
  const orphanCount = bimAudit ? bimAudit.manifest.orphanedRefs.length : 0;
  const auditIssueCount = unassignedTypeCount + orphanCount + unassignedCadMats.length;
  const missingTracked = unassignedCadMats.length + unassignedTypeCount;
  const assignedTracked = Math.max(0, totalTracked - missingTracked);
  const coveragePct = totalTracked > 0 ? Math.round((assignedTracked / totalTracked) * 100) : 0;

  // Reverse links for the active specification section
  const linkedMats = activeItem ? materials.filter((m) => matLinks[m.id] === activeItem.id) : [];
  const linkedTypes = activeItem && bimState
    ? bimTypes.filter((ty) => ty.values[SPEC_ITEM_PARAMETER] === activeItem.id)
    : [];
  const linkedLayers = activeItem && bimState
    ? bimTypes.flatMap((ty) => {
        if (!(LAYERS_PARAMETER in ty.values)) return [];
        return readLayers(ty.values[LAYERS_PARAMETER]).layers
          .map((layer, idx) => ({ ty, layer, idx }))
          .filter(({ layer }) => layer.specItemId === activeItem.id);
      })
    : [];
  const activeLinkedCount = linkedMats.length + linkedTypes.length + linkedLayers.length;

  // Filtered right-rail Materials & BIM Types
  const mq = matSearch.trim().toLowerCase();
  const visibleMaterials = materials.filter((m) => {
    const isLinked = Boolean(matLinks[m.id]);
    if (matFilter === "unassigned" && isLinked) return false;
    if (matFilter === "linked" && !isLinked) return false;
    if (!mq) return true;
    const spec = isLinked ? items.find((i) => i.id === matLinks[m.id]) : undefined;
    return (
      m.name.toLowerCase().includes(mq) ||
      (spec ? spec.code.toLowerCase().includes(mq) || spec.title.toLowerCase().includes(mq) : false)
    );
  });
  const visibleBimTypes = bimTypes.filter((ty) => {
    const assignedId =
      typeof ty.values[SPEC_ITEM_PARAMETER] === "string"
        ? (ty.values[SPEC_ITEM_PARAMETER] as string)
        : undefined;
    const isLinked = Boolean(assignedId);
    if (matFilter === "unassigned" && isLinked) return false;
    if (matFilter === "linked" && !isLinked) return false;
    if (!mq) return true;
    const spec = assignedId ? items.find((i) => i.id === assignedId) : undefined;
    return (
      ty.name.toLowerCase().includes(mq) ||
      ty.category.toLowerCase().includes(mq) ||
      (spec ? spec.code.toLowerCase().includes(mq) || spec.title.toLowerCase().includes(mq) : false)
    );
  });

  const makeBlankDoc = (firstItem: SpecItem): SpecDocument => ({
    format: AMSPEC_FORMAT,
    schemaVersion: AMSPEC_SCHEMA_VERSION,
    classification: "csi-masterformat",
    project: {
      name: bimState ? bimState.model.project.name : exportBaseName(drawing),
      number: bimState ? bimState.model.project.number : "CAD-001",
    },
    items: [firstItem],
  });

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
    setCenterTab("editor");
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
    writeDoc(specDoc ? { ...specDoc, items: [...specDoc.items, newItem] } : makeBlankDoc(newItem));
    setSelectedId(newItem.id);
    setCenterTab("editor");
  };

  const handleAddCustom = () => {
    const div = divFilter !== "all" ? divFilter : "01";
    const code = `${div} 00 00`;
    const newItem: SpecItem = {
      id: "spec:" + Date.now().toString(36) + "-c" + (items.length + 1),
      code,
      division: divisionFromCode(code),
      title: code,
      keynote: "",
      status: "active",
      mode: "threePart",
      metadata: { submittals: [] },
      parts: { general: "", products: "", execution: "" },
    };
    writeDoc(specDoc ? { ...specDoc, items: [...specDoc.items, newItem] } : makeBlankDoc(newItem));
    setSelectedId(newItem.id);
    setCenterTab("editor");
  };

  const handleAddItems = (newItems: readonly SpecItem[]) => {
    if (newItems.length === 0) return;
    if (specDoc) {
      writeDoc({ ...specDoc, items: [...specDoc.items, ...newItems] });
    } else {
      const base = makeBlankDoc(newItems[0]!);
      writeDoc({ ...base, items: [...newItems] });
    }
    setSelectedId(newItems[newItems.length - 1]!.id);
    setCenterTab("editor");
  };

  const handleCreateAndLinkGap = (gap: ModelGapSuggestion, item: SpecItem) => {
    const existing = items.find((i) => i.code === item.code);
    const chosen = existing ?? item;
    if (!existing) {
      handleAddItems([item]);
    }
    if (gap.targetKind === "type" && bimState) {
      assignSpecToType(bimState.model, gap.targetId, chosen.id);
      notifyBimState(drawing);
      syncEmitted(drawing, bimState.model, "AssignSpec");
    } else if (gap.targetKind === "material") {
      assignSpecToDrawingMaterial(drawing, gap.targetId, chosen.id);
    }
    setSelectedId(chosen.id);
    setNotice(t("specStudio.assignedSelected", { count: "1" }));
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
    const copy: SpecItem = {
      ...src,
      id: "spec:" + Date.now().toString(36) + "-dup",
      title: src.title + " (2)",
    };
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

  const resolveDroppedSpecId = (e: React.DragEvent): string | null => {
    const fromTransfer = e.dataTransfer?.getData(SPEC_DRAG_MIME);
    if (fromTransfer) return fromTransfer;
    if (draggingSpecId) return draggingSpecId;
    return null;
  };

  const handleDropOnMaterial = (e: React.DragEvent, matId: string) => {
    e.preventDefault();
    setDropTargetKey(null);
    const specId = resolveDroppedSpecId(e);
    setDraggingSpecId(null);
    if (!specId) return;
    assignSpecToDrawingMaterial(drawing, matId, specId);
    setSelectedId(specId);
    setNotice(t("specStudio.assignedSelected", { count: "1" }));
  };

  const handleDropOnType = (e: React.DragEvent, typeId: string) => {
    e.preventDefault();
    setDropTargetKey(null);
    const specId = resolveDroppedSpecId(e);
    setDraggingSpecId(null);
    if (!specId || !bimState) return;
    assignSpecToType(bimState.model, typeId, specId);
    notifyBimState(drawing);
    syncEmitted(drawing, bimState.model, "AssignSpec");
    setSelectedId(specId);
    setNotice(t("specStudio.assignedSelected", { count: "1" }));
  };

  const handleDropOnLayer = (e: React.DragEvent, typeId: string, layerIdx: number) => {
    e.preventDefault();
    setDropTargetKey(null);
    const specId = resolveDroppedSpecId(e);
    setDraggingSpecId(null);
    if (!specId || !bimState) return;
    assignSpecToWallLayer(bimState.model, typeId, layerIdx, specId);
    notifyBimState(drawing);
    syncEmitted(drawing, bimState.model, "AssignLayerSpec");
    setSelectedId(specId);
    setNotice(t("specStudio.assignedSelected", { count: "1" }));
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
      .filter((e) => typeof e.material === "string" && unassignedMatIds.has(e.material))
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
    setExportOpen(false);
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
      setCenterTab("editor");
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
    setExportOpen(false);
  };

  const handleExportPdf = async () => {
    if (!specDoc) return;
    const bytes = await exportSpecManualPdf(specDoc);
    triggerDownload("project-manual.pdf", bytes, "application/pdf");
    setNotice(t("specsPanel.notice.exported"));
    setExportOpen(false);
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
    setExportOpen(false);
  };

  const handleExportSubmittals = () => {
    if (!specDoc) return;
    const csv = buildSubmittalLogCsv(specDoc);
    triggerDownload("submittal-log.csv", csv, "text/csv;charset=utf-8");
    setNotice(t("specsPanel.notice.exported"));
    setExportOpen(false);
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

  const stepSection = (delta: -1 | 1) => {
    if (flatVisible.length === 0) return;
    const nextIdx =
      activeIdx < 0
        ? 0
        : (activeIdx + delta + flatVisible.length) % flatVisible.length;
    setSelectedId(flatVisible[nextIdx]!.id);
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
      <input
        ref={importRef}
        type="file"
        accept=".amspec,.json"
        style={{ display: "none" }}
        onChange={(e) => void handleImportAmspec(e).catch(() => {})}
      />

      {/* Clean Top Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "7px 14px",
          borderBottom: "1px solid var(--border)",
          background: "var(--bg-panel)",
          flexWrap: "nowrap",
        }}
      >
        <strong style={{ fontSize: 13, letterSpacing: "-0.01em", whiteSpace: "nowrap" }}>
          {t("specStudio.title")}
        </strong>
        {totalTracked > 0 && (
          <div
            data-testid="spec-studio-coverage-badge"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 7,
              padding: "3px 9px",
              borderRadius: 12,
              fontSize: 10.5,
              border: missingTracked > 0 ? "1px solid #d97706" : "1px solid #16a34a",
              color: missingTracked > 0 ? "#d97706" : "#16a34a",
              whiteSpace: "nowrap",
            }}
          >
            <span
              style={{
                width: 44,
                height: 4,
                borderRadius: 2,
                background: "var(--border)",
                overflow: "hidden",
                display: "inline-block",
              }}
            >
              <span
                style={{
                  display: "block",
                  width: `${coveragePct}%`,
                  height: "100%",
                  background: missingTracked > 0 ? "#d97706" : "#16a34a",
                }}
              />
            </span>
            <span>
              {missingTracked > 0
                ? t("specStudio.coverageSummary", { assigned: String(assignedTracked), total: String(totalTracked) }) +
                  " · " +
                  t("specStudio.missingBadge", { count: String(missingTracked) })
                : t("specStudio.coverageSummary", { assigned: String(assignedTracked), total: String(totalTracked) })}
            </span>
          </div>
        )}
        <div style={{ flex: 1 }} />
        <button
          type="button"
          data-testid="spec-studio-open-add-modal"
          style={{ ...toolBtn(true), fontWeight: 600 }}
          onClick={() => setAddModal({ tab: "catalog", division: divFilter !== "all" ? divFilter : null })}
        >
          {t("specModal.openBtn")}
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
        <button
          type="button"
          data-testid="spec-studio-import"
          style={toolBtn(false)}
          onClick={() => importRef.current?.click()}
        >
          {t("specStudio.importAmspec")}
        </button>
        <div ref={exportMenuRef} style={{ position: "relative" }}>
          <button
            type="button"
            data-testid="spec-studio-export-menu"
            aria-expanded={exportOpen}
            style={toolBtn(exportOpen)}
            onClick={() => setExportOpen((v) => !v)}
          >
            {t("specStudio.exportMenu") + " ▾"}
          </button>
          {exportOpen && (
            <div
              data-testid="spec-studio-export-popover"
              style={{
                position: "absolute",
                top: "calc(100% + 4px)",
                right: 0,
                zIndex: 50,
                minWidth: 185,
                display: "flex",
                flexDirection: "column",
                gap: 2,
                padding: 5,
                borderRadius: 6,
                border: "1px solid var(--border)",
                background: "var(--bg-panel)",
                boxShadow: "0 8px 24px rgba(0,0,0,0.22)",
              }}
            >
              <button type="button" data-testid="spec-studio-export" style={menuItemStyle} disabled={!specDoc} onClick={handleExportAmspec}>
                {t("specStudio.exportAmspec")}
              </button>
              <button type="button" style={menuItemStyle} disabled={!specDoc} onClick={() => void handleExportPdf().catch(() => {})}>
                {t("bim.spec.ui.pdfBtn")}
              </button>
              <button type="button" style={menuItemStyle} disabled={!specDoc} onClick={handleExportSubmittals}>
                {t("specEditor.exportSubmittals")}
              </button>
              <button
                type="button"
                data-testid="spec-studio-export-xlsx"
                style={menuItemStyle}
                disabled={!specDoc}
                onClick={() => void handleExportXlsx().catch(() => {})}
              >
                {t("specStudio.exportXlsx")}
              </button>
              {bimState && (
                <button type="button" data-testid="spec-studio-handoff" style={menuItemStyle} onClick={handleRecordHandoff}>
                  {t("bim.spec.ui.handoffZip")}
                </button>
              )}
            </div>
          )}
        </div>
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
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "4px 14px",
            fontSize: 11,
            borderBottom: "1px solid var(--border)",
            background: "var(--bg-elev)",
          }}
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            style={{ border: "none", background: "transparent", color: "var(--text-dim)", cursor: "pointer", fontSize: 12 }}
          >
            ×
          </button>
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
              padding: "4px 14px",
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
        {/* Left: Collapsible CSI Division Browser */}
        <div
          data-testid="spec-studio-list"
          style={{
            width: 276,
            flexShrink: 0,
            borderRight: "1px solid var(--border)",
            background: "var(--bg-panel)",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          {/* Left Rail Controls */}
          <div
            style={{
              padding: 8,
              borderBottom: "1px solid var(--border)",
              display: "flex",
              flexDirection: "column",
              gap: 6,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", color: "var(--text-dim)" }}>
                {t("specStudio.sectionsHeading") + " (" + String(items.length) + ")"}
              </span>
              <button
                type="button"
                data-testid="spec-studio-add-custom"
                style={{ ...toolBtn(false), padding: "2px 7px", fontSize: 10.5 }}
                onClick={handleAddCustom}
              >
                {t("specStudio.addCustom")}
              </button>
            </div>
            <input
              ref={searchRef}
              type="text"
              data-testid="spec-studio-search"
              aria-label={t("specsPanel.filterPlaceholder")}
              placeholder={t("specsPanel.filterPlaceholder")}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }}
            />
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
            <div style={{ display: "flex", gap: 4 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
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
              <button
                type="button"
                data-testid="spec-studio-add-preset"
                style={{ ...toolBtn(false), padding: "3px 7px", flexShrink: 0 }}
                onClick={handleAddPreset}
              >
                {t("specEditor.addPreset")}
              </button>
            </div>
          </div>

          {/* Scrollable Division List */}
          <div style={{ flex: 1, overflowY: "auto", padding: 8, display: "flex", flexDirection: "column", gap: 4 }}>
            {orderedGroups.map(([div, groupItems]) => {
              const collapsed = collapsedDivs.has(div);
              return (
                <div key={div} style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
                    <button
                      type="button"
                      data-testid={"spec-studio-div-" + div}
                      aria-expanded={!collapsed}
                      onClick={() => toggleDivision(div)}
                      style={{
                        flex: 1,
                        minWidth: 0,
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
                    <button
                      type="button"
                      data-testid={"spec-studio-div-add-" + div}
                      title={t("specModal.addToDiv")}
                      onClick={() => setAddModal({ tab: "catalog", division: div })}
                      style={{
                        padding: "3px 6px",
                        borderRadius: 3,
                        border: "1px solid var(--border)",
                        background: "var(--bg)",
                        color: "var(--accent)",
                        fontSize: 11,
                        fontWeight: 700,
                        cursor: "pointer",
                        flexShrink: 0,
                      }}
                    >
                      +
                    </button>
                  </div>
                  {!collapsed &&
                    groupItems.map((item) => {
                      const isSel = activeItem?.id === item.id;
                      const linkCount = countMatLinksForSpec(item.id);
                      const subCount = item.metadata.submittals?.length ?? 0;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          draggable
                          data-testid={"spec-studio-item-" + item.id}
                          onDragStart={(e) => {
                            setDraggingSpecId(item.id);
                            e.dataTransfer?.setData(SPEC_DRAG_MIME, item.id);
                            e.dataTransfer?.setData("text/plain", item.id);
                          }}
                          onDragEnd={() => {
                            setDraggingSpecId(null);
                            setDropTargetKey(null);
                          }}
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
                            cursor: "grab",
                            opacity: item.status === "superseded" ? 0.65 : 1,
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4 }}>
                            <span style={{ fontSize: 10.5, fontWeight: 700, color: "var(--accent)", fontVariantNumeric: "tabular-nums" }}>
                              {item.code}
                            </span>
                            <div style={{ display: "inline-flex", gap: 3, alignItems: "center" }}>
                              {item.status !== "active" && (
                                <span style={{ fontSize: 9, padding: "0 4px", borderRadius: 6, border: "1px solid var(--border)", color: "var(--text-dim)" }}>
                                  {item.status}
                                </span>
                              )}
                              {subCount > 0 && (
                                <span style={{ fontSize: 9, color: "var(--text-dim)" }}>
                                  {subCount}s
                                </span>
                              )}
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
                          </div>
                          <div style={{ fontSize: 11.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {item.title}
                          </div>
                        </button>
                      );
                    })}
                </div>
              );
            })}
          </div>
        </div>

        {/* Center: Editor | Linked | Audit + Prev/Next */}
        <div
          data-testid="spec-studio-editor"
          style={{ flex: 1, minWidth: 280, display: "flex", flexDirection: "column", overflow: "hidden" }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 6,
              padding: "6px 14px",
              borderBottom: "1px solid var(--border)",
              background: "var(--bg-panel)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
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
                data-testid="spec-studio-tab-linked"
                aria-pressed={centerTab === "linked"}
                style={toolBtn(centerTab === "linked")}
                onClick={() => setCenterTab("linked")}
              >
                {t("specStudio.tabLinked", { count: String(activeLinkedCount) })}
              </button>
              <button
                type="button"
                data-testid="spec-studio-tab-audit"
                aria-pressed={centerTab === "audit"}
                style={toolBtn(centerTab === "audit")}
                onClick={() => setCenterTab("audit")}
              >
                {t("specStudio.tabAudit") + (auditIssueCount > 0 ? ` (${auditIssueCount})` : "")}
              </button>
            </div>
            {flatVisible.length > 0 && (
              <div style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10.5, color: "var(--text-dim)" }}>
                <button
                  type="button"
                  data-testid="spec-studio-prev"
                  style={{ ...toolBtn(false), padding: "2px 7px", fontSize: 10.5 }}
                  onClick={() => stepSection(-1)}
                >
                  {"◀ " + t("specStudio.prevSection")}
                </button>
                <span style={{ fontVariantNumeric: "tabular-nums", padding: "0 3px" }}>
                  {(activeIdx >= 0 ? activeIdx + 1 : 0) + " / " + flatVisible.length}
                </span>
                <button
                  type="button"
                  data-testid="spec-studio-next"
                  style={{ ...toolBtn(false), padding: "2px 7px", fontSize: 10.5 }}
                  onClick={() => stepSection(1)}
                >
                  {t("specStudio.nextSection") + " ▶"}
                </button>
              </div>
            )}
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
                <div
                  data-testid="spec-studio-empty-state"
                  style={{
                    maxWidth: 420,
                    margin: "48px auto",
                    padding: 24,
                    borderRadius: 8,
                    border: "1px solid var(--border)",
                    background: "var(--bg-panel)",
                    textAlign: "center",
                    display: "flex",
                    flexDirection: "column",
                    gap: 12,
                  }}
                >
                  <strong style={{ fontSize: 14 }}>{t("specStudio.selectSectionPrompt")}</strong>
                  <div style={{ fontSize: 12, color: "var(--text-dim)", lineHeight: 1.5 }}>
                    {t("specStudio.emptyHint")}
                  </div>
                  <div style={{ display: "flex", justifyContent: "center", gap: 8, flexWrap: "wrap" }}>
                    <button type="button" style={{ ...toolBtn(true), fontWeight: 600 }} onClick={handleSeedStarter}>
                      {t("bim.spec.ui.seedStarter")}
                    </button>
                    <button type="button" style={toolBtn(false)} onClick={() => importRef.current?.click()}>
                      {t("specStudio.importAmspec")}
                    </button>
                    <button type="button" style={toolBtn(false)} onClick={handleAddCustom}>
                      {t("specStudio.addCustom")}
                    </button>
                  </div>
                </div>
              )
            ) : centerTab === "linked" ? (
              <div data-testid="spec-studio-linked-panel" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {activeLinkedCount === 0 ? (
                  <div style={{ fontSize: 12, color: "var(--text-dim)", padding: 16 }}>
                    {t("specStudio.linkedEmpty")}
                  </div>
                ) : (
                  <>
                    {linkedMats.length > 0 && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <strong style={{ fontSize: 11.5 }}>{t("specStudio.drawingMaterials")}</strong>
                        {linkedMats.map((m) => (
                          <div key={m.id} style={auditRowStyle}>
                            <span>{m.name}</span>
                            <div style={{ display: "inline-flex", gap: 4 }}>
                              <button
                                type="button"
                                style={{ ...toolBtn(false), padding: "2px 6px", fontSize: 10 }}
                                onClick={() => {
                                  const ids = [...drawing.modelSpace().all()]
                                    .filter((e) => e.material === m.id)
                                    .map((e) => e.id);
                                  focusEntitiesInModel(drawing, ids, true);
                                }}
                              >
                                {t("specStudio.locateInModel")}
                              </button>
                              <button
                                type="button"
                                style={{ ...toolBtn(false), padding: "2px 6px", fontSize: 10 }}
                                onClick={() => assignSpecToDrawingMaterial(drawing, m.id, null)}
                              >
                                {t("specStudio.clearSpec")}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {linkedTypes.length > 0 && bimState && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <strong style={{ fontSize: 11.5 }}>{t("specStudio.bimTypes")}</strong>
                        {linkedTypes.map((ty) => (
                          <div key={ty.id} style={auditRowStyle}>
                            <span>{ty.name + " · " + ty.category}</span>
                            <div style={{ display: "inline-flex", gap: 4 }}>
                              <button
                                type="button"
                                style={{ ...toolBtn(false), padding: "2px 6px", fontSize: 10 }}
                                onClick={() => {
                                  const elIds = bimState.model
                                    .elements()
                                    .filter((el) => el.typeId === ty.id)
                                    .map((el) => el.id);
                                  focusBimElementsInModel(drawing, elIds, true);
                                }}
                              >
                                {t("specStudio.locateInModel")}
                              </button>
                              <button
                                type="button"
                                style={{ ...toolBtn(false), padding: "2px 6px", fontSize: 10 }}
                                onClick={() => {
                                  assignSpecToType(bimState.model, ty.id, null);
                                  notifyBimState(drawing);
                                  syncEmitted(drawing, bimState.model, "ClearSpec");
                                }}
                              >
                                {t("specStudio.clearSpec")}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {linkedLayers.length > 0 && bimState && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <strong style={{ fontSize: 11.5 }}>{t("specStudio.materialsHeading")}</strong>
                        {linkedLayers.map(({ ty, layer, idx }) => (
                          <div key={ty.id + "-" + idx} style={auditRowStyle}>
                            <span>{ty.name + " — " + layer.material + " (" + layer.thickness + ")"}</span>
                            <button
                              type="button"
                              style={{ ...toolBtn(false), padding: "2px 6px", fontSize: 10 }}
                              onClick={() => {
                                assignSpecToWallLayer(bimState.model, ty.id, idx, null);
                                notifyBimState(drawing);
                                syncEmitted(drawing, bimState.model, "AssignLayerSpec");
                              }}
                            >
                              {t("specStudio.clearSpec")}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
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
                        {bimAudit.manifest.orphanedRefs.map((o, i) => (
                          <div key={o.specItemId + "-" + i} style={auditRowStyle}>
                            <span>{o.label}</span>
                            <span style={{ fontSize: 10, color: "var(--danger, #e06c75)" }}>{o.specItemId}</span>
                          </div>
                        ))}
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

        {/* Right: Smart Assignment Rail */}
        <div
          data-testid="spec-studio-materials"
          style={{
            width: 300,
            flexShrink: 0,
            borderLeft: "1px solid var(--border)",
            background: "var(--bg-panel)",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          {/* Armed Spec Banner + Quick Actions */}
          <div
            style={{
              padding: 9,
              borderBottom: "1px solid var(--border)",
              display: "flex",
              flexDirection: "column",
              gap: 6,
            }}
          >
            <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", color: "var(--text-dim)" }}>
              {t("specStudio.materialsHeading")}
            </div>
            {activeItem && (
              <div
                data-testid="spec-studio-armed-banner"
                style={{
                  padding: "5px 7px",
                  borderRadius: 4,
                  border: "1px solid color-mix(in srgb, var(--accent) 45%, var(--border))",
                  background: "color-mix(in srgb, var(--accent) 10%, transparent)",
                  fontSize: 10.5,
                  display: "flex",
                  flexDirection: "column",
                  gap: 2,
                }}
              >
                <span style={{ color: "var(--accent)", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                  {t("specStudio.armedPrefix") + " " + activeItem.code}
                </span>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {activeItem.title}
                </span>
                <span style={{ fontSize: 9.5, color: "var(--text-dim)" }}>
                  {t("specStudio.dropHint")}
                </span>
              </div>
            )}
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
              {specDoc && (
                <button
                  type="button"
                  data-testid="spec-studio-assign-selected"
                  disabled={!activeItem || drawing.selected.size === 0}
                  style={{ ...toolBtn(false), padding: "3px 7px", fontSize: 10 }}
                  onClick={handleAssignToSelection}
                >
                  {t("specStudio.assignSelected")}
                </button>
              )}
              {specDoc && (
                <button
                  type="button"
                  data-testid="spec-studio-bulk-assign"
                  disabled={!activeItem}
                  style={{ ...toolBtn(false), padding: "3px 7px", fontSize: 10 }}
                  onClick={handleBulkAssign}
                >
                  {t("specStudio.bulkAssign")}
                </button>
              )}
              <button
                type="button"
                data-testid="spec-studio-highlight-unassigned"
                style={{ ...toolBtn(false), padding: "3px 7px", fontSize: 10 }}
                onClick={handleHighlightUnassigned}
              >
                {t("specStudio.highlightUnassigned")}
              </button>
            </div>
            <input
              type="text"
              data-testid="spec-studio-mat-search"
              placeholder={t("specStudio.filterMaterials")}
              value={matSearch}
              onChange={(e) => setMatSearch(e.target.value)}
              style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }}
            />
            <div style={{ display: "flex", gap: 4 }}>
              {(["all", "unassigned", "linked"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  data-testid={"spec-studio-mat-filter-" + f}
                  aria-pressed={matFilter === f}
                  style={{ ...toolBtn(matFilter === f), flex: 1, padding: "2px 4px", fontSize: 10 }}
                  onClick={() => setMatFilter(f)}
                >
                  {f === "all"
                    ? t("specStudio.filterAll")
                    : f === "unassigned"
                      ? t("specStudio.filterUnassigned")
                      : t("specStudio.filterLinked")}
                </button>
              ))}
            </div>
          </div>

          {/* Scrollable Materials & BIM Types */}
          <div style={{ flex: 1, overflowY: "auto", padding: 9, display: "flex", flexDirection: "column", gap: 10 }}>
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
              {visibleMaterials.length === 0 ? (
                <div style={{ fontSize: 11, color: "var(--text-dim)", padding: "4px 0" }}>
                  {t("specStudio.noMaterials")}
                </div>
              ) : (
                visibleMaterials.map((m) => {
                  const linkedId = matLinks[m.id];
                  const linkedItem = linkedId ? items.find((i) => i.id === linkedId) : undefined;
                  const swatch = "rgb(" + m.diffuse.r + ", " + m.diffuse.g + ", " + m.diffuse.b + ")";
                  const dKey = "mat:" + m.id;
                  const isOver = dropTargetKey === dKey;
                  return (
                    <div
                      key={m.id}
                      data-testid={"spec-studio-card-mat-" + m.id}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dropTargetKey !== dKey) setDropTargetKey(dKey);
                      }}
                      onDragLeave={() => {
                        if (dropTargetKey === dKey) setDropTargetKey(null);
                      }}
                      onDrop={(e) => handleDropOnMaterial(e, m.id)}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 4,
                        padding: 6,
                        borderRadius: 4,
                        border: isOver ? "1.5px dashed var(--accent)" : "1px solid var(--border)",
                        background: isOver ? "color-mix(in srgb, var(--accent) 12%, transparent)" : "var(--bg)",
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
                                if (e.material === m.id) ids.push(e.id);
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

            {bimState && visibleBimTypes.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, borderTop: "1px solid var(--border)", paddingTop: 8 }}>
                <span style={{ fontSize: 11, fontWeight: 600 }}>{t("specStudio.bimTypes")}</span>
                {visibleBimTypes.map((ty) => {
                  const assignedId =
                    typeof ty.values[SPEC_ITEM_PARAMETER] === "string"
                      ? (ty.values[SPEC_ITEM_PARAMETER] as string)
                      : undefined;
                  const assignedItem = assignedId ? items.find((i) => i.id === assignedId) : undefined;
                  const layers =
                    LAYERS_PARAMETER in ty.values ? readLayers(ty.values[LAYERS_PARAMETER]).layers : [];
                  const dKey = "type:" + ty.id;
                  const isOver = dropTargetKey === dKey;
                  return (
                    <div
                      key={ty.id}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dropTargetKey !== dKey) setDropTargetKey(dKey);
                      }}
                      onDragLeave={() => {
                        if (dropTargetKey === dKey) setDropTargetKey(null);
                      }}
                      onDrop={(e) => handleDropOnType(e, ty.id)}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 4,
                        padding: 6,
                        borderRadius: 4,
                        border: isOver ? "1.5px dashed var(--accent)" : "1px solid var(--border)",
                        background: isOver ? "color-mix(in srgb, var(--accent) 12%, transparent)" : "var(--bg)",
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
                            const lKey = `layer:${ty.id}:${idx}`;
                            const lOver = dropTargetKey === lKey;
                            return (
                              <div
                                key={ty.id + "-l-" + idx}
                                onDragOver={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  if (dropTargetKey !== lKey) setDropTargetKey(lKey);
                                }}
                                onDragLeave={() => {
                                  if (dropTargetKey === lKey) setDropTargetKey(null);
                                }}
                                onDrop={(e) => {
                                  e.stopPropagation();
                                  handleDropOnLayer(e, ty.id, idx);
                                }}
                                style={{
                                  display: "flex",
                                  justifyContent: "space-between",
                                  alignItems: "center",
                                  gap: 4,
                                  fontSize: 10,
                                  padding: "1px 3px",
                                  borderRadius: 3,
                                  background: lOver ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "transparent",
                                }}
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
      <AddSpecSectionsModal
        open={addModal !== null}
        drawing={drawing}
        existingCodes={new Set(items.map((i) => i.code))}
        initialTab={addModal?.tab ?? "catalog"}
        initialDivision={addModal?.division ?? null}
        onClose={() => setAddModal(null)}
        onAddItems={handleAddItems}
        onCreateAndLink={handleCreateAndLinkGap}
      />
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

const menuItemStyle: React.CSSProperties = {
  padding: "5px 9px",
  borderRadius: 4,
  border: "none",
  background: "transparent",
  color: "var(--text)",
  fontSize: 11,
  textAlign: "left",
  cursor: "pointer",
};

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
