import { useState } from "react";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";
import { historyFor } from "../../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import {
  buildClashMarkerEntities,
  COORDINATION_MARKER_OWNER,
  exportClashesBcfJson,
  exportClashesCsv,
  runCoordinationClashCheck,
  type CoordinationClash,
} from "../../engine/workspaces/coordination";

export function CoordinationPanel({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const menu = usePanelMenu();
  const [clearanceRaw, setClearanceRaw] = useState("25");
  const [includeSame, setIncludeSame] = useState(false);
  const [clashes, setClashes] = useState<CoordinationClash[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const runCheck = () => {
    const clearanceMm = Number(clearanceRaw.trim());
    const found = runCoordinationClashCheck(drawing, {
      clearanceMm: Number.isFinite(clearanceMm) ? clearanceMm : 0,
      includeSameDiscipline: includeSame,
    });
    setClashes(found);
    setNotice(t("coordination.summary", { count: String(found.length) }));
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

      <div style={{ display: "flex", gap: 6 }}>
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
          disabled={clashes.length === 0}
          onClick={() => downloadText("clashes.csv", exportClashesCsv(clashes), "text/csv")}
        >
          {t("coordination.exportCsv")}
        </button>
      </div>

      {notice && <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{notice}</div>}

      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {clashes.map((c) => (
          <div
            key={c.id}
            style={{
              padding: "5px 7px",
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
              fontSize: 11,
            }}
          >
            <div style={{ fontWeight: 600 }}>
              {c.severity === "hard" ? t("coordination.severity.hard") : t("coordination.severity.clearance")}
              {" — "}
              {c.disciplineA} / {c.disciplineB}
            </div>
            <div style={{ color: "var(--text-dim)" }}>
              {c.entityAId} × {c.entityBId}
            </div>
          </div>
        ))}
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
