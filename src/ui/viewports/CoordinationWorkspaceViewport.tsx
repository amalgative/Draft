/**
 * Dedicated full-canvas **Coordination & Clash Studio** viewport (Phase 3).
 *
 * Split view combining a live `<View3D />` PBR canvas on the left with a
 * discipline-pair summary and interactive clash triage table on the right.
 */

import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { historyFor } from "../../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { bus } from "../../ipc/bus";
import { exportBaseName, setDocumentMode } from "../../state/documents";
import { getBimState } from "../../bim/state/bimDocumentStore";
import {
  buildClashMarkerEntities,
  CLASH_STATUS_ORDER,
  clashFocusBounds,
  COORDINATION_MARKER_OWNER,
  exportClashesBcfJson,
  exportClashesCsv,
  filterClashes,
  groupClashesByDisciplinePair,
  runCoordinationClashCheck,
  type ClashStatus,
  type CoordinationClash,
} from "../../engine/workspaces/coordination";
import {
  getCoordinationStudioState,
  getWorksetAssignments,
  setWorksetAssignments,
  subscribeWorkspaceStudios,
  updateCoordinationStudioState,
} from "../../state/workspaceStudiosStore";
import { focusWorldPoint3d } from "./studioFocus";
import { Select } from "../common/Select";

const View3D = lazy(() => import("../View3D").then((m) => ({ default: m.View3D })));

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

function downloadText(name: string, content: string, mime: string): void {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return;
  try {
    const blob = new Blob([content], { type: mime });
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

export function CoordinationWorkspaceViewport({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const [, bump] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [batchOwner, setBatchOwner] = useState("");

  useEffect(() => {
    const u1 = drawing.subscribe(() => bump((n) => n + 1));
    const u2 = subscribeWorkspaceStudios(drawing, () => bump((n) => n + 1));
    return () => {
      u1();
      u2();
    };
  }, [drawing]);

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

  const groups = useMemo(() => groupClashesByDisciplinePair(clashes), [clashes]);
  const visibleClashes = useMemo(
    () => filterClashes(clashes, { status: statusFilter }),
    [clashes, statusFilter],
  );

  const handleBackToModel = () => {
    setDocumentMode(drawing, getBimState(drawing) ? "bim" : "drafting");
    bus.emit("pane:mode", { documentId: drawing.id, mode: "2d" });
  };

  const runCheck = () => {
    const clearanceMm = Number(clearanceRaw.trim());
    const found = runCoordinationClashCheck(drawing, {
      clearanceMm: Number.isFinite(clearanceMm) ? clearanceMm : 0,
      includeSameDiscipline: includeSame,
    });
    setClashes(found);
    setNotice(t("coordination.summary", { count: String(found.length) }));
  };

  const placeMarkers = () => {
    const prev = [...drawing.modelSpace().all()].filter(
      (e) => e.generatedBy === COORDINATION_MARKER_OWNER,
    );
    const next = buildClashMarkerEntities(clashes, drawing.activeLayer);
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, prev, next, t("coordStudio.placeMarkers")),
    );
  };

  const locateClash = (c: CoordinationClash) => {
    const ids = [c.entityAId, c.entityBId].filter((id) => id && drawing.get(id));
    if (ids.length > 0) drawing.setSelection(ids);
    const bounds = clashFocusBounds(c);
    bus.emit("view:zoomWindow", bounds);
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    const cz = c.center.z;
    focusWorldPoint3d({ x: cx, y: cy, z: cz }, 2600);
  };

  const cycleStatus = (id: string) => {
    setClashes((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const idx = CLASH_STATUS_ORDER.indexOf(c.status ?? "open");
        const nextStatus = CLASH_STATUS_ORDER[(idx + 1) % CLASH_STATUS_ORDER.length]!;
        return { ...c, status: nextStatus };
      }),
    );
  };

  return (
    <div
      data-testid="coord-studio-viewport"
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
      {/* Top Toolbar */}
      <div
        data-testid="coord-studio-toolbar"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 4,
          padding: "5px 8px",
          borderBottom: "1px solid var(--border)",
          background: "var(--bg-panel)",
          flexWrap: "nowrap",
          overflowX: "auto",
          minWidth: 0,
        }}
      >
        <strong style={{ fontSize: 11.5, marginRight: 2, whiteSpace: "nowrap" }}>{t("coordStudio.openStudio")}</strong>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 10.5, whiteSpace: "nowrap" }}>
          <input
            type="text"
            inputMode="decimal"
            aria-label={t("coordStudio.clearanceMm")}
            data-testid="coord-studio-clearance"
            value={clearanceRaw}
            onChange={(e) => setClearanceRaw(e.target.value)}
            style={{ ...inputStyle, width: 42, padding: "2px 4px", fontSize: 10.5 }}
          />
          <span style={{ color: "var(--text-dim)" }}>mm</span>
        </label>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 10.5, cursor: "pointer", whiteSpace: "nowrap" }}>
          <input
            type="checkbox"
            checked={includeSame}
            onChange={(e) => setIncludeSame(e.target.checked)}
          />
          <span>{t("coordStudio.includeSame")}</span>
        </label>
        <button type="button" data-testid="coord-studio-run" style={toolBtn(true)} onClick={runCheck}>
          {t("coordStudio.runCheck")}
        </button>
        <div style={{ width: 118, flexShrink: 0 }}>
          <Select
            ariaLabel={t("coordStudio.title")}
            value={statusFilter}
            options={[
              { value: "all", label: t("bim.families.discipline.all") },
              ...CLASH_STATUS_ORDER.map((s) => ({ value: s, label: statusLabel(s) })),
            ]}
            onChange={(v) => setStatusFilter(v as ClashStatus | "all")}
          />
        </div>
        <div style={{ flex: 1, minWidth: 4 }} />
        <button type="button" data-testid="coord-studio-markers" disabled={clashes.length === 0} style={toolBtn(false)} onClick={placeMarkers}>
          {t("coordStudio.placeMarkers")}
        </button>
        <button
          type="button"
          data-testid="coord-studio-export-bcf"
          disabled={clashes.length === 0}
          style={toolBtn(false)}
          onClick={() => downloadText(exportBaseName(drawing) + "-clashes.bcf.json", exportClashesBcfJson(clashes), "application/json")}
        >
          {t("coordStudio.exportBcf")}
        </button>
        <button
          type="button"
          data-testid="coord-studio-export-csv"
          disabled={clashes.length === 0}
          style={toolBtn(false)}
          onClick={() => downloadText(exportBaseName(drawing) + "-clashes.csv", exportClashesCsv(clashes), "text/csv")}
        >
          {t("schedulesStudio.exportCsv")}
        </button>
        <button type="button" data-testid="coord-studio-back-model" style={toolBtn(false)} onClick={handleBackToModel}>
          {t("schedulesStudio.backToModel")}
        </button>
      </div>

      {notice && (
        <div style={{ padding: "3px 12px", fontSize: 11, borderBottom: "1px solid var(--border)", background: "var(--bg-elev)" }}>
          {notice}
        </div>
      )}

      {/* Split Body: Live 3D | Clash Triage */}
      <div style={{ flex: 1, minHeight: 0, minWidth: 0, width: "100%", display: "flex", overflow: "hidden" }}>
        <div style={{ flex: "1 1 55%", minWidth: 0, position: "relative", borderRight: "1px solid var(--border)", overflow: "hidden" }}>
          <Suspense fallback={<div style={{ padding: 14, color: "var(--text-dim)" }}>{t("shell.loading3d")}</div>}>
            <View3D drawing={drawing} session={session} paneId={"drawing3d:" + drawing.id} />
          </Suspense>
        </div>

        <div
          data-testid="coord-studio-triage"
          style={{
            flex: "1 1 45%",
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            overflowY: "auto",
            overflowX: "hidden",
            padding: 10,
            gap: 8,
            background: "var(--bg-panel)",
            boxSizing: "border-box",
          }}
        >
          {groups.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              {groups.map((g) => (
                <span
                  key={g.key}
                  style={{
                    padding: "2px 7px",
                    borderRadius: 10,
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    fontSize: 10.5,
                  }}
                >
                  {g.key + " · " + g.clashes.length}
                </span>
              ))}
            </div>
          )}
          {visibleClashes.length > 0 && (
            <div
              data-testid="coordination-batch-assign"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                padding: "5px 8px",
                borderRadius: 4,
                border: "1px solid var(--border)",
                background: "var(--bg)",
                fontSize: 10.5,
              }}
            >
              <input
                type="text"
                data-testid="coordination-batch-owner-input"
                aria-label={t("coordStudio.batchOwnerPlaceholder")}
                placeholder={t("coordStudio.batchOwnerPlaceholder")}
                value={batchOwner}
                onChange={(e) => setBatchOwner(e.target.value)}
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: "3px 6px",
                  borderRadius: 3,
                  border: "1px solid var(--border)",
                  background: "var(--bg-panel)",
                  color: "var(--text)",
                  fontSize: 10.5,
                }}
              />
              <button
                type="button"
                data-testid="coordination-batch-assign-btn"
                style={toolBtn(false)}
                onClick={() => {
                  const owner = batchOwner.trim();
                  if (!owner) return;
                  const existing = getWorksetAssignments(drawing);
                  const nextWorksets = [
                    ...existing.filter((w) => w.area !== "Clash Triage"),
                    {
                      id: "ws_clash_" + String(Date.now()),
                      area: "Clash Triage",
                      assignee: owner,
                      status: "checkedOut" as const,
                    },
                  ];
                  setWorksetAssignments(drawing, nextWorksets);
                  setNotice(
                    t("coordStudio.batchAssigned", {
                      count: String(visibleClashes.length),
                      owner,
                    }),
                  );
                }}
              >
                {t("coordStudio.batchAssignBtn")}
              </button>
            </div>
          )}

          {visibleClashes.length === 0 ? (
            <div style={{ margin: "auto", textAlign: "center", fontSize: 12, color: "var(--text-dim)", padding: 16 }}>
              {t("coordStudio.noClashes")}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              {visibleClashes.map((c) => (
                <div
                  key={c.id}
                  data-testid={"coord-studio-clash-" + c.id}
                  onClick={() => locateClash(c)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    padding: "6px 8px",
                    borderRadius: 4,
                    border: c.severity === "hard" ? "1px solid #ef4444" : "1px solid #f59e0b",
                    background: "var(--bg)",
                    cursor: "pointer",
                    fontSize: 11,
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 600 }}>{c.disciplineA + " ↔ " + c.disciplineB}</div>
                    <div style={{ fontSize: 10, color: "var(--text-dim)", fontVariantNumeric: "tabular-nums" }}>
                      {c.id + " · " + Math.round(c.overlapVolume)}
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid={"coord-studio-status-" + c.id}
                    style={{ ...toolBtn(false), padding: "2px 7px", fontSize: 10 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      cycleStatus(c.id);
                    }}
                  >
                    {statusLabel(c.status ?? "open")}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const toolBtn = (active: boolean): React.CSSProperties => ({
  padding: "4px 6px",
  borderRadius: 4,
  border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
  background: active ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "var(--bg)",
  color: active ? "var(--accent)" : "var(--text)",
  fontSize: 10.5,
  cursor: "pointer",
  whiteSpace: "nowrap",
});

const inputStyle: React.CSSProperties = {
  padding: "3px 6px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11.5,
  boxSizing: "border-box",
};
