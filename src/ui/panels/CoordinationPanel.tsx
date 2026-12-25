import { useEffect, useRef, useState } from "react";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { bus } from "../../ipc/bus";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { Select } from "../common/Select";
import { PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";
import { historyFor } from "../../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import {
  getCoordinationStudioState,
  subscribeWorkspaceStudios,
  updateCoordinationStudioState,
} from "../../state/workspaceStudiosStore";
import {
  buildClashMarkerEntities,
  CLASH_STATUS_ORDER,
  clashFocusBounds,
  COORDINATION_MARKER_OWNER,
  exportClashesBcfJson,
  exportClashesCsv,
  filterClashes,
  groupClashesByDisciplinePair,
  importClashesBcfJson,
  runCoordinationClashCheck,
  type ClashStatus,
  type CoordinationClash,
} from "../../engine/workspaces/coordination";

function statusLabel(status: ClashStatus): string {
  switch (status) {
    case "open":
      return t("coordination.status.open");
    case "reviewed":
      return t("coordination.status.reviewed");
    case "resolved":
      return t("coordination.status.resolved");
    case "approved":
      return t("coordination.status.approved");
  }
}

export function CoordinationPanel({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const menu = usePanelMenu();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [, bump] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => subscribeWorkspaceStudios(drawing, () => bump((n) => n + 1)), [drawing]);

  const { clearanceRaw, includeSame, statusFilter, clashes } = getCoordinationStudioState(drawing);
  const setClearanceRaw = (v: string) => updateCoordinationStudioState(drawing, { clearanceRaw: v });
  const setIncludeSame = (v: boolean) => updateCoordinationStudioState(drawing, { includeSame: v });
  const setStatusFilter = (v: ClashStatus | "all") =>
    updateCoordinationStudioState(drawing, { statusFilter: v });
  const setClashes = (
    next:
      | readonly CoordinationClash[]
      | ((prev: readonly CoordinationClash[]) => readonly CoordinationClash[]),
  ) =>
    updateCoordinationStudioState(drawing, (prev) => ({
      clashes: typeof next === "function" ? next(prev.clashes) : next,
    }));

  const groups = groupClashesByDisciplinePair(clashes);
  const visibleClashes = filterClashes(clashes, { status: statusFilter });

  const runCheck = () => {
    const clearanceMm = Number(clearanceRaw.trim());
    const found = runCoordinationClashCheck(drawing, {
      clearanceMm: Number.isFinite(clearanceMm) ? clearanceMm : 0,
      includeSameDiscipline: includeSame,
    });
    setClashes(found);
    setNotice(t("coordination.summary", { count: String(found.length) }));
  };

  const locateClash = (c: CoordinationClash) => {
    const ids = [c.entityAId, c.entityBId].filter((id) => id && drawing.get(id));
    if (ids.length > 0) drawing.setSelection(ids);
    bus.emit("view:zoomWindow", clashFocusBounds(c));
  };

  const cycleStatus = (id: string) => {
    setClashes((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const cur = c.status ?? "open";
        const next = CLASH_STATUS_ORDER[(CLASH_STATUS_ORDER.indexOf(cur) + 1) % CLASH_STATUS_ORDER.length]!;
        return { ...c, status: next };
      }),
    );
  };

  const handleImportBcf = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    const res = importClashesBcfJson(text);
    if (res.error) {
      setNotice(t("coordination.importError"));
      return;
    }
    setClashes(res.clashes);
    setNotice(t("coordination.importedCount", { count: String(res.clashes.length) }));
  };

  const applyMarkers = () => {
    const prev = [...drawing.modelSpace().all()].filter(
      (e) => e.generatedBy === COORDINATION_MARKER_OWNER,
    );
    const next = buildClashMarkerEntities(clashes, drawing.activeLayer);
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, prev, next, t("coordination.markersApplied")),
    );
    setNotice(t("coordination.markersApplied"));
  };

  const clearMarkers = () => {
    const prev = [...drawing.modelSpace().all()].filter(
      (e) => e.generatedBy === COORDINATION_MARKER_OWNER,
    );
    if (!prev.length) return;
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, prev, [], t("coordination.markersCleared")),
    );
    setNotice(t("coordination.markersCleared"));
  };

  const downloadText = (filename: string, text: string, mime: string) => {
    try {
      const blob = new Blob([text], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Headless/jsdom environment
    }
  };

  return (
    <div
      data-testid="coordination-workspace-panel"
      onContextMenu={menu.open}
      style={{ display: "flex", flexDirection: "column", gap: 8, padding: 10, fontSize: 12 }}
    >
      <PanelMenu anchor={menu.anchor} onClose={menu.close} items={panelLevelItems(session, "coordination")} />
      <div style={{ fontWeight: 600 }}>{t("coordination.title")}</div>
      <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("coordination.desc")}</div>

      <label style={rowStyle}>
        <span>{t("coordination.clearanceLabel")}</span>
        <input
          type="text"
          inputMode="decimal"
          value={clearanceRaw}
          onChange={(e) => setClearanceRaw(e.target.value)}
          style={numInput}
        />
      </label>

      <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11 }}>
        <input
          type="checkbox"
          checked={includeSame}
          onChange={(e) => setIncludeSame(e.target.checked)}
        />
        <span>{t("coordination.includeSame")}</span>
      </label>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        <button
          type="button"
          data-testid="coord-panel-open-studio"
          style={{ ...btnStyle, borderColor: "var(--accent)", color: "var(--accent)" }}
          onClick={() => bus.emit("pane:mode", { documentId: drawing.id, mode: "coordination" })}
        >
          {t("coordStudio.openStudio")}
        </button>
        <button type="button" style={btnPrimary} onClick={runCheck}>
          {t("coordination.runCheck")}
        </button>
        <button type="button" style={btnStyle} onClick={applyMarkers} disabled={clashes.length === 0}>
          {t("coordination.placeMarkers")}
        </button>
        <button type="button" style={btnStyle} onClick={clearMarkers}>
          {t("coordination.clearMarkers")}
        </button>
      </div>

      <div style={{ display: "flex", gap: 6 }}>
        <button
          type="button"
          style={btnStyle}
          disabled={clashes.length === 0}
          onClick={() => downloadText("clashes.bcf.json", exportClashesBcfJson(clashes), "application/json")}
        >
          {t("coordination.exportBcf")}
        </button>
        <button
          type="button"
          style={btnStyle}
          onClick={() => fileInputRef.current?.click()}
        >
          {t("coordination.importBcf")}
        </button>
        <button
          type="button"
          style={btnStyle}
          disabled={clashes.length === 0}
          onClick={() => downloadText("clashes.csv", exportClashesCsv(clashes), "text/csv")}
        >
          {t("coordination.exportCsv")}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.bcf.json"
          style={{ display: "none" }}
          onChange={(e) => {
            void handleImportBcf(e.target.files?.[0] ?? null);
            e.target.value = "";
          }}
        />
      </div>

      {clashes.length > 0 && (
        <Select
          value={statusFilter}
          ariaLabel={t("coordination.filterLabel")}
          options={[
            { value: "all", label: t("coordination.filter.all") },
            ...CLASH_STATUS_ORDER.map((st) => ({ value: st, label: statusLabel(st) })),
          ]}
          onChange={(v) => setStatusFilter(v as ClashStatus | "all")}
        />
      )}

      {groups.length > 0 && (
        <div
          data-testid="coord-discipline-groups"
          style={{ display: "flex", flexWrap: "wrap", gap: 4, fontSize: 10.5 }}
        >
          {groups.map((g) => (
            <span
              key={g.key}
              style={{
                padding: "2px 6px",
                borderRadius: 3,
                border: "1px solid var(--border)",
                background: "var(--bg-panel)",
              }}
            >
              {g.key} ({String(g.clashes.length)})
            </span>
          ))}
        </div>
      )}

      {notice && <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{notice}</div>}

      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {visibleClashes.map((c) => {
          const st = c.status ?? "open";
          return (
            <div
              key={c.id}
              style={{
                padding: "5px 7px",
                borderRadius: 3,
                border: "1px solid var(--border)",
                background: "var(--bg-panel)",
                fontSize: 11,
                display: "flex",
                flexDirection: "column",
                gap: 4,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                <span style={{ fontWeight: 600 }}>
                  {c.severity === "hard" ? t("coordination.severity.hard") : t("coordination.severity.clearance")}
                  {" — "}
                  {c.disciplineA} / {c.disciplineB}
                </span>
                <button
                  type="button"
                  data-testid={`coord-status-${c.id}`}
                  style={miniBtnStyle}
                  onClick={() => cycleStatus(c.id)}
                >
                  {statusLabel(st)}
                </button>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                <span style={{ color: "var(--text-dim)" }}>
                  {c.entityAId} × {c.entityBId}
                </span>
                <button
                  type="button"
                  data-testid={`coord-locate-${c.id}`}
                  style={miniBtnStyle}
                  onClick={() => locateClash(c)}
                >
                  {t("coordination.locate")}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const rowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 8,
  fontSize: 11,
};

const numInput: React.CSSProperties = {
  width: 72,
  padding: "3px 6px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11,
};

const btnStyle: React.CSSProperties = {
  flex: 1,
  padding: "4px 6px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 11,
};

const btnPrimary: React.CSSProperties = {
  ...btnStyle,
  borderColor: "var(--accent)",
  fontWeight: 600,
};

const miniBtnStyle: React.CSSProperties = {
  padding: "2px 6px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 10,
};
