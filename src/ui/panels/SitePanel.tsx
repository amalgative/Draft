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
  buildGradingPadEntities,
  buildTopoEntities,
  buildTopoGrid,
  computeCutFill,
  extractContours,
  parseSurveyCsv,
  SAMPLE_TOPO_POINTS,
  SITE_OWNER,
  type CutFillResult,
} from "../../engine/workspaces/siteCivil";

const DEFAULT_CSV = SAMPLE_TOPO_POINTS.map((p) =>
  p.label ? `${p.x},${p.y},${p.z},${p.label}` : `${p.x},${p.y},${p.z}`,
).join("\n");

export function SitePanel({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const menu = usePanelMenu();
  const [csvText, setCsvText] = useState(DEFAULT_CSV);
  const [intervalRaw, setIntervalRaw] = useState("0.5");
  const [padElevRaw, setPadElevRaw] = useState("101.8");
  const [cutFill, setCutFill] = useState<CutFillResult | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const generateTopo = () => {
    const pts = parseSurveyCsv(csvText);
    if (pts.length < 3) {
      setNotice(t("site.needPoints"));
      return;
    }
    const grid = buildTopoGrid(pts, 24);
    const interval = Math.max(0.1, Number(intervalRaw) || 0.5);
    const contours = extractContours(grid, interval);
    const padElev = Number(padElevRaw) || 101.8;
    const pad = {
      minX: grid.minX + (grid.maxX - grid.minX) * 0.25,
      maxX: grid.minX + (grid.maxX - grid.minX) * 0.75,
      minY: grid.minY + (grid.maxY - grid.minY) * 0.25,
      maxY: grid.minY + (grid.maxY - grid.minY) * 0.75,
      elevation: padElev,
    };
    const cf = computeCutFill(grid, pad);
    setCutFill(cf);

    const prev = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === SITE_OWNER);
    const next = [
      ...buildTopoEntities(contours, drawing.activeLayer),
      ...buildGradingPadEntities(pad, cf, drawing.activeLayer),
    ];
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, prev, next, t("site.topoGenerated")),
    );
    setNotice(t("site.topoSummary", { count: String(contours.length) }));
  };

  return (
    <div
      data-testid="site-workspace-panel"
      onContextMenu={menu.open}
      style={{ display: "flex", flexDirection: "column", gap: 8, padding: 10, fontSize: 12 }}
    >
      <PanelMenu anchor={menu.anchor} onClose={menu.close} items={panelLevelItems(session, "site")} />
      <div style={{ fontWeight: 600 }}>{t("site.title")}</div>
      <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("site.desc")}</div>

      <label style={colStyle}>
        <span>{t("site.csvLabel")}</span>
        <textarea
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          rows={5}
          style={{
            padding: 6,
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg)",
            color: "var(--text)",
            fontFamily: "monospace",
            fontSize: 10.5,
          }}
        />
      </label>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
        <label style={colStyle}>
          <span>{t("site.intervalLabel")}</span>
          <input type="text" inputMode="decimal" value={intervalRaw} onChange={(e) => setIntervalRaw(e.target.value)} style={numInput} />
        </label>
        <label style={colStyle}>
          <span>{t("site.padElevLabel")}</span>
          <input type="text" inputMode="decimal" value={padElevRaw} onChange={(e) => setPadElevRaw(e.target.value)} style={numInput} />
        </label>
      </div>

      <button type="button" style={btnPrimary} onClick={generateTopo}>
        {t("site.generateBtn")}
      </button>

      {notice && <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{notice}</div>}

      {cutFill && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 4,
            padding: 6,
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg-panel)",
            fontSize: 11,
          }}
        >
          <span>{t("site.cutLabel")}: {String(cutFill.cutVolumeM3)}</span>
          <span>{t("site.fillLabel")}: {String(cutFill.fillVolumeM3)}</span>
          <span>{t("site.netLabel")}: {String(cutFill.netVolumeM3)}</span>
          <span>{t("site.areaLabel")}: {String(cutFill.areaM2)}</span>
        </div>
      )}
    </div>
  );
}

const colStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 2,
  fontSize: 10.5,
  color: "var(--text-dim)",
};

const numInput: React.CSSProperties = {
  padding: "3px 6px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11,
};

const btnPrimary: React.CSSProperties = {
  padding: "5px 8px",
  borderRadius: 3,
  border: "1px solid var(--accent)",
  background: "var(--bg-panel)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 11,
  fontWeight: 600,
};
