import { useEffect, useRef, useState } from "react";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { documentLabel, exportBaseName } from "../../state/documents";
import { Select } from "../common/Select";
import { PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";
import { WorkspaceHeader } from "./WorkspaceHeader";
import { getBimState, subscribeBimState } from "../../bim/state/bimDocumentStore";
import { getCadSpec, setCadSpec, subscribeCadSpec } from "../../state/cadSpecStore";
import { bus } from "../../ipc/bus";
import { BimSpecPanel } from "../../bim/ui/BimSpecPanel";
import {
  AMSPEC_FORMAT,
  AMSPEC_SCHEMA_VERSION,
  divisionFromCode,
  normalizeSpecDocument,
  SPEC_CLASSIFICATIONS,
  type SpecClassification,
  type SpecDocument,
  type SpecItem,
} from "../../bim/io/amspec";
import { exportSpecManualPdf } from "../../bim/io/specPdf";
import { SpecItemEditor } from "../../bim/ui/SpecItemEditor";
import { createStarterSpecDocument, divisionTitle } from "../../bim/io/csiStarter";
import {
  CSI_CATALOG_PRESETS,
  buildSubmittalLogCsv,
  computeSpecCompleteness,
} from "../../bim/io/csiClauseTemplates";
import { historyFor } from "../../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { DEFAULT_APPEARANCE, type TextEntity } from "../../engine/scene/entity";

function downloadBlob(name: string, content: string, mime: string): void {
  try {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  } catch {
    // Ignore in headless/jsdom
  }
}

export function SpecsPanel({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const menu = usePanelMenu();
  const [, bump] = useState(0);
  const [filter, setFilter] = useState("");
  const [divFilter, setDivFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "excluded">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [quickPresetCode, setQuickPresetCode] = useState<string>(CSI_CATALOG_PRESETS[0]!.code);
  const [showHeader, setShowHeader] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newKeynote, setNewKeynote] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const u1 = subscribeBimState(drawing, () => bump((n) => n + 1));
    const u2 = subscribeCadSpec(drawing, () => bump((n) => n + 1));
    return () => {
      u1();
      u2();
    };
  }, [drawing]);

  const bimState = getBimState(drawing);
  if (bimState) {
    const spec = bimState.model.spec();
    const items = spec?.items ?? [];
    const activeCount = items.filter((i) => i.status === "active").length;
    return (
      <div
        data-testid="specs-workspace-panel"
        onContextMenu={menu.open}
        style={{ height: "100%", display: "flex", flexDirection: "column", minHeight: 0 }}
      >
        <PanelMenu anchor={menu.anchor} onClose={menu.close} items={panelLevelItems(session, "specs")} />
        <WorkspaceHeader
          title={t("panel.specs.label")}
          metrics={[
            { label: t("specsPanel.metric.sections"), value: String(items.length) },
            { label: t("specsPanel.metric.active"), value: String(activeCount), accent: activeCount > 0 },
            { label: t("specsPanel.metric.mode"), value: "BIM" },
          ]}
          actions={[
            {
              label: t("specStudio.openStudio"),
              onClick: () => bus.emit("pane:mode", { documentId: drawing.id, mode: "specs" }),
              testId: "specs-panel-open-studio",
            },
          ]}
        />
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
          <BimSpecPanel drawing={drawing} session={session} />
        </div>
      </div>
    );
  }

  const doc = getCadSpec(drawing);
  const items = doc?.items ?? [];
  const activeCount = items.filter((i) => i.status === "active").length;
  const excludedCount = items.length - activeCount;
  const completeness = computeSpecCompleteness(doc);

  const divisions = [...new Set(items.map((i) => divisionFromCode(i.code)))].sort();
  const q = filter.trim().toLowerCase();
  const visible = items.filter((item) => {
    if (statusFilter === "active" && item.status !== "active") return false;
    if (statusFilter === "excluded" && item.status !== "excluded") return false;
    if (divFilter !== "all" && divisionFromCode(item.code) !== divFilter) return false;
    if (!q) return true;
    return (
      item.code.toLowerCase().includes(q) ||
      item.title.toLowerCase().includes(q) ||
      item.keynote.toLowerCase().includes(q)
    );
  });

  const updateDoc = (next: SpecDocument) => {
    setCadSpec(drawing, next);
    bump((n) => n + 1);
  };

  const loadStarter = () => {
    updateDoc(createStarterSpecDocument(documentLabel(drawing), ""));
    setNotice(t("specsPanel.notice.starterLoaded"));
  };

  const addSection = () => {
    const code = newCode.trim();
    const title = newTitle.trim();
    if (!code || !title) return;
    const base: SpecDocument = doc ?? {
      format: AMSPEC_FORMAT,
      schemaVersion: AMSPEC_SCHEMA_VERSION,
      classification: "csi-masterformat",
      project: { name: documentLabel(drawing), number: "" },
      items: [],
    };
    const item: SpecItem = {
      id: `sec-${Date.now()}-${base.items.length + 1}`,
      division: divisionFromCode(code),
      code,
      title,
      keynote: newKeynote.trim() || code.replace(/\s+/g, "."),
      status: "active",
      mode: "outline",
      metadata: {},
      outlineNotes: "",
    };
    updateDoc(normalizeSpecDocument({ ...base, items: [...base.items, item] }));
    setNewCode("");
    setNewTitle("");
    setNewKeynote("");
    setShowAdd(false);
  };

  const toggleStatus = (id: string) => {
    if (!doc) return;
    updateDoc({
      ...doc,
      items: doc.items.map((it) =>
        it.id === id ? { ...it, status: it.status === "active" ? "excluded" : "active" } : it,
      ),
    });
  };

  const removeItem = (id: string) => {
    if (!doc) return;
    updateDoc({ ...doc, items: doc.items.filter((it) => it.id !== id) });
    if (selectedId === id) setSelectedId(null);
  };

  const updateItem = (next: SpecItem) => {
    if (!doc) return;
    const updated: SpecItem = { ...next, division: divisionFromCode(next.code) };
    updateDoc({
      ...doc,
      items: doc.items.map((it) => (it.id === next.id ? updated : it)),
    });
  };

  const duplicateItem = (item: SpecItem) => {
    if (!doc) return;
    const copy: SpecItem = {
      ...item,
      id: `sec-${Date.now()}-${doc.items.length + 1}`,
      title: `${item.title} (${t("bim.views.copySuffix")})`,
      metadata: {
        ...item.metadata,
        ...(item.metadata.submittals ? { submittals: [...item.metadata.submittals] } : {}),
      },
      ...(item.parts ? { parts: { ...item.parts } } : {}),
    };
    updateDoc(normalizeSpecDocument({ ...doc, items: [...doc.items, copy] }));
    setSelectedId(copy.id);
  };

  const exportPdf = () => {
    if (!doc) return;
    void exportSpecManualPdf(doc).then((bytes) => {
      try {
        const blob = new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = [exportBaseName(drawing) || "project", "-specs.pdf"].join("");
        a.click();
        URL.revokeObjectURL(url);
      } catch {
        // Ignore in headless/jsdom
      }
      setNotice(t("specsPanel.notice.exported"));
    });
  };

  const activeItem = selectedId ? items.find((i) => i.id === selectedId) ?? null : null;

  const exportAmspec = () => {
    if (!doc) return;
    downloadBlob([exportBaseName(drawing) || "project", ".amspec"].join(""), JSON.stringify(doc, null, 2), "application/json");
    setNotice(t("specsPanel.notice.exported"));
  };

  const exportSubmittalsCsv = () => {
    if (!doc) return;
    downloadBlob(
      [exportBaseName(drawing) || "project", "-submittals.csv"].join(""),
      buildSubmittalLogCsv(doc),
      "text/csv",
    );
    setNotice(t("specsPanel.notice.exported"));
  };

  const exportCsv = () => {
    if (!doc) return;
    const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const rows = [
      ["Code", "Title", "Keynote", "Status"].join(","),
      ...doc.items.map((it) => [esc(it.code), esc(it.title), esc(it.keynote), esc(it.status)].join(",")),
    ];
    downloadBlob([exportBaseName(drawing) || "project", "-specs.csv"].join(""), rows.join("\n"), "text/csv");
    setNotice(t("specsPanel.notice.exported"));
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as SpecDocument;
      updateDoc(normalizeSpecDocument(parsed));
      setNotice(t("specsPanel.notice.imported"));
    } catch {
      setNotice(t("bim.spec.refuse.invalidFormat"));
    }
  };

  const insertKeynoteTable = () => {
    const active = items.filter((i) => i.status === "active");
    if (!active.length) return;
    const lines = active.slice(0, 40).map((it, idx): TextEntity => ({
      id: drawing.nextId(),
      type: "text",
      layerId: drawing.activeLayer,
      ...DEFAULT_APPEARANCE,
      at: { x: 0, y: -idx * 4 },
      content: [it.keynote, it.code, it.title].join("  "),
      height: 2.5,
      rotation: 0,
      styleId: drawing.currentTextStyle.styleId,
      hAlign: "left",
      vAlign: "bottom",
    }));
    historyFor(drawing).execute(new ModifyEntitiesCommand(drawing, [], lines, t("specsPanel.insertKeynotes")));
    setNotice(t("specsPanel.notice.inserted"));
  };

  const inputStyle: React.CSSProperties = {
    width: "100%",
    boxSizing: "border-box",
    padding: "3px 6px",
    borderRadius: 3,
    border: "1px solid var(--border)",
    background: "var(--bg)",
    color: "var(--text)",
    fontSize: 11.5,
  };

  const smallBtn: React.CSSProperties = {
    padding: "3px 7px",
    borderRadius: 3,
    border: "1px solid var(--border)",
    background: "var(--bg-elev)",
    color: "var(--text)",
    fontSize: 10.5,
    cursor: "pointer",
  };

  return (
    <div
      data-testid="specs-workspace-panel"
      onContextMenu={menu.open}
      style={{ height: "100%", display: "flex", flexDirection: "column", minHeight: 0, fontSize: 11.5 }}
    >
      <PanelMenu anchor={menu.anchor} onClose={menu.close} items={panelLevelItems(session, "specs")} />
      <WorkspaceHeader
        title={t("panel.specs.label")}
        metrics={[
          { label: t("specsPanel.metric.sections"), value: String(items.length) },
          { label: t("specsPanel.metric.active"), value: String(activeCount), accent: activeCount > 0 },
          { label: t("specsPanel.metric.excluded"), value: String(excludedCount) },
        ]}
        actions={[
          {
            label: t("specStudio.openStudio"),
            onClick: () => bus.emit("pane:mode", { documentId: drawing.id, mode: "specs" }),
            testId: "specs-panel-open-studio",
          },
          { label: t("specsPanel.addSection"), onClick: () => setShowAdd((v) => !v), primary: true, testId: "specs-add-toggle" },
          { label: t("specsPanel.exportAmspec"), onClick: exportAmspec, disabled: !doc },
        ]}
      />

      <div style={{ flex: 1, overflowY: "auto", padding: 10, display: "flex", flexDirection: "column", gap: 8 }}>
        {notice && (
          <div style={{ fontSize: 10.5, color: "var(--accent)", padding: "3px 6px", border: "1px solid var(--border)", borderRadius: 3 }}>
            {notice}
          </div>
        )}

        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          {!doc && (
            <button type="button" data-testid="specs-load-starter" style={smallBtn} onClick={loadStarter}>
              {t("specsPanel.loadStarter")}
            </button>
          )}
          <button type="button" style={smallBtn} onClick={() => importRef.current?.click()}>
            {t("specsPanel.importAmspec")}
          </button>
          <input ref={importRef} type="file" accept=".amspec,.json" style={{ display: "none" }} onChange={(e) => void handleImport(e).catch(() => {})} />
          <button type="button" style={smallBtn} disabled={!doc} onClick={exportCsv}>
            {t("specsPanel.exportCsv")}
          </button>
          <button
            type="button"
            data-testid="spec-export-submittals"
            style={smallBtn}
            disabled={!doc}
            onClick={exportSubmittalsCsv}
          >
            {t("specEditor.exportSubmittals")}
          </button>
          <button
            type="button"
            data-testid="specs-export-pdf"
            style={smallBtn}
            disabled={!doc || activeCount === 0}
            onClick={exportPdf}
          >
            {t("bim.spec.ui.pdfBtn")}
          </button>
          {doc && (
            <button type="button" style={smallBtn} onClick={() => setShowHeader((v) => !v)}>
              {t("specEditor.projectHeader")}
            </button>
          )}
          <button type="button" style={smallBtn} disabled={activeCount === 0} onClick={insertKeynoteTable}>
            {t("specsPanel.insertKeynotes")}
          </button>
        </div>

        {doc && showHeader && (
          <div style={{ display: "flex", flexDirection: "column", gap: 4, padding: 6, border: "1px solid var(--border)", borderRadius: 4, background: "var(--bg-elev)" }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 80px", gap: 4 }}>
              <input
                type="text"
                style={inputStyle}
                value={doc.project.name}
                placeholder={t("specEditor.projectName")}
                aria-label={t("specEditor.projectName")}
                onChange={(e) => updateDoc({ ...doc, project: { ...doc.project, name: e.target.value } })}
              />
              <input
                type="text"
                style={inputStyle}
                value={doc.project.number}
                placeholder={t("specEditor.projectNumber")}
                aria-label={t("specEditor.projectNumber")}
                onChange={(e) => updateDoc({ ...doc, project: { ...doc.project, number: e.target.value } })}
              />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
              <input
                type="text"
                style={inputStyle}
                value={doc.project.issueLabel ?? ""}
                placeholder={t("specEditor.issueLabel")}
                aria-label={t("specEditor.issueLabel")}
                onChange={(e) => updateDoc({ ...doc, project: { ...doc.project, issueLabel: e.target.value } })}
              />
              <Select
                ariaLabel={t("specEditor.classification")}
                value={doc.classification}
                options={SPEC_CLASSIFICATIONS.map((c) => ({ value: c, label: c }))}
                onChange={(v) => updateDoc({ ...doc, classification: v as SpecClassification })}
              />
            </div>
          </div>
        )}

        {showAdd && (
          <div style={{ display: "flex", flexDirection: "column", gap: 5, padding: 8, border: "1px solid var(--border)", borderRadius: 4, background: "var(--bg-elev)" }}>
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", gap: 4 }}>
              <Select
                ariaLabel={t("specEditor.csiPickerLabel")}
                value={quickPresetCode}
                options={CSI_CATALOG_PRESETS.map((p) => ({ value: p.code, label: `${p.code} — ${p.title}` }))}
                onChange={(code) => {
                  setQuickPresetCode(code);
                  const found = CSI_CATALOG_PRESETS.find((p) => p.code === code);
                  if (found) {
                    setNewCode(found.code);
                    setNewTitle(found.title);
                    setNewKeynote(found.keynote);
                  }
                }}
              />
              <button
                type="button"
                style={smallBtn}
                onClick={() => {
                  const found = CSI_CATALOG_PRESETS.find((p) => p.code === quickPresetCode);
                  if (!found) return;
                  const base: SpecDocument = doc ?? {
                    format: AMSPEC_FORMAT,
                    schemaVersion: AMSPEC_SCHEMA_VERSION,
                    classification: "csi-masterformat",
                    project: { name: documentLabel(drawing), number: "" },
                    items: [],
                  };
                  const item: SpecItem = {
                    id: `sec-${Date.now()}-${base.items.length + 1}`,
                    division: found.division,
                    code: found.code,
                    title: found.title,
                    keynote: found.keynote,
                    status: "active",
                    mode: "threePart",
                    metadata: { submittals: [...found.submittals] },
                    parts: { general: found.general, products: found.products, execution: found.execution },
                  };
                  updateDoc(normalizeSpecDocument({ ...base, items: [...base.items, item] }));
                  setSelectedId(item.id);
                  setShowAdd(false);
                }}
              >
                {t("specEditor.addPreset")}
              </button>
            </div>
            <input type="text" style={inputStyle} value={newCode} placeholder="09 29 00" onChange={(e) => setNewCode(e.target.value)} data-testid="specs-new-code" />
            <input type="text" style={inputStyle} value={newTitle} placeholder={t("specsPanel.titlePlaceholder")} onChange={(e) => setNewTitle(e.target.value)} data-testid="specs-new-title" />
            <input type="text" style={inputStyle} value={newKeynote} placeholder={t("specsPanel.keynotePlaceholder")} onChange={(e) => setNewKeynote(e.target.value)} />
            <button type="button" style={smallBtn} onClick={addSection} data-testid="specs-new-submit">
              {t("specsPanel.saveSection")}
            </button>
          </div>
        )}

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4, fontSize: 10, color: "var(--text-dim)" }}>
          <span data-testid="spec-completeness-pill">
            {t("specEditor.completeness", {
              pct: String(completeness.completenessPct),
              subs: String(completeness.submittalTotal),
            })}
          </span>
          <div style={{ display: "flex", gap: 2 }}>
            {(["all", "active", "excluded"] as const).map((st) => (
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
                      : "specEditor.filter.excluded",
                )}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 110px", gap: 6 }}>
          <input
            type="search"
            style={inputStyle}
            value={filter}
            placeholder={t("specsPanel.filterPlaceholder")}
            onChange={(e) => setFilter(e.target.value)}
            data-testid="specs-filter"
          />
          <Select
            ariaLabel={t("specsPanel.divisionFilter")}
            value={divFilter}
            options={[
              { value: "all", label: t("specsPanel.allDivisions") },
              ...divisions.map((d) => ({ value: d, label: divisionTitle(d) })),
            ]}
            onChange={(v) => setDivFilter(v)}
          />
        </div>

        {visible.length === 0 ? (
          <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
            {t("specsPanel.empty")}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {visible.map((it) => {
              const sectionHeading = it.title;
              return (
              <div
                key={it.id}
                data-testid="specs-section-row"
                onClick={() => setSelectedId(it.id)}
                style={{
                  padding: "6px 8px",
                  borderRadius: 4,
                  border: `1px solid ${selectedId === it.id ? "var(--accent)" : "var(--border)"}`,
                  background: "var(--bg-elev)",
                  opacity: it.status === "active" ? 1 : 0.6,
                  display: "flex",
                  flexDirection: "column",
                  gap: 3,
                  cursor: "pointer",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ fontFamily: "ui-monospace, monospace", fontSize: 10.5, color: "var(--accent)", fontWeight: 600 }}>
                    {it.code}
                  </span>
                  <span style={{ fontSize: 11.5, fontWeight: 500, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {sectionHeading}
                  </span>
                  <button type="button" style={smallBtn} onClick={(e) => { e.stopPropagation(); toggleStatus(it.id); }}>
                    {it.status === "active" ? t("specsPanel.statusActive") : t("specsPanel.statusExcluded")}
                  </button>
                  <button type="button" style={{ ...smallBtn, color: "var(--danger, #e06c75)" }} onClick={(e) => { e.stopPropagation(); removeItem(it.id); }}>
                    ×
                  </button>
                </div>
              </div>
              );
            })}
          </div>
        )}

        {activeItem && (
          <SpecItemEditor
            item={activeItem}
            onChange={updateItem}
            onDuplicate={() => duplicateItem(activeItem)}
            onDelete={() => removeItem(activeItem.id)}
          />
        )}
      </div>
    </div>
  );
}
