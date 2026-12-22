import { useState } from "react";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { Select } from "../common/Select";
import { PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";
import { WorkspaceHeader } from "./WorkspaceHeader";
import { historyFor } from "../../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import {
  analyzeMepRun,
  buildMepRunEntities,
  checkMepStructuralClearances,
  MEP_OWNER,
  mepScheduleToCsv,
  sizeMepConduit,
  type MepRun,
  type MepSizingResult,
  type MepSystemKind,
} from "../../engine/workspaces/mepSystems";

const SYSTEM_OPTIONS: readonly MepSystemKind[] = [
  "supplyAir",
  "returnAir",
  "hotWater",
  "coldWater",
  "sanitary",
  "electrical",
  "fireProtection",
];

function systemLabel(kind: MepSystemKind): string {
  switch (kind) {
    case "supplyAir":
      return t("mep.sys.supplyAir");
    case "returnAir":
      return t("mep.sys.returnAir");
    case "hotWater":
      return t("mep.sys.hotWater");
    case "coldWater":
      return t("mep.sys.coldWater");
    case "sanitary":
      return t("mep.sys.sanitary");
    case "electrical":
      return t("mep.sys.electrical");
    case "fireProtection":
      return t("mep.sys.fireProtection");
  }
}

export function MepPanel({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const menu = usePanelMenu();
  const [system, setSystem] = useState<MepSystemKind>("supplyAir");
  const [sizeRaw, setSizeRaw] = useState("300");
  const [elevRaw, setElevRaw] = useState("2750");
  const [flowRaw, setFlowRaw] = useState("250");
  const [slopeRaw, setSlopeRaw] = useState("0");
  const [sizing, setSizing] = useState<MepSizingResult | null>(null);
  const [runs, setRuns] = useState<MepRun[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSystemChange = (nextSys: MepSystemKind) => {
    setSystem(nextSys);
    setSizing(null);
    if (nextSys === "sanitary") setSlopeRaw("2");
    else setSlopeRaw("0");
    if (nextSys === "supplyAir" || nextSys === "returnAir") setFlowRaw("250");
    else setFlowRaw("2");
  };

  const autoSize = () => {
    const flowLps = Math.max(0.1, Number(flowRaw) || 1);
    const res = sizeMepConduit(system, flowLps);
    setSizing(res);
    setSizeRaw(String(res.sizeMm));
    setNotice(
      t("mep.sizedSummary", {
        size: String(res.sizeMm),
        vel: String(res.velocityMps),
      }),
    );
  };

  const clearRuns = () => {
    const prev = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === MEP_OWNER);
    if (prev.length > 0) {
      historyFor(drawing).execute(
        new ModifyEntitiesCommand(drawing, prev, [], t("mep.cleared")),
      );
    }
    setRuns([]);
    setNotice(t("mep.cleared"));
  };

  const addSampleRun = () => {
    const sizeMm = Math.max(25, Number(sizeRaw) || 300);
    const z = Number(elevRaw) || 2750;
    const slopePct = Math.max(0, Number(slopeRaw) || 0);
    const flowLps = Math.max(0, Number(flowRaw) || 0);
    const idx = runs.length + 1;
    const yOff = (idx - 1) * 900;
    const run: MepRun = {
      id: `run-${idx}`,
      name: `${system}-${idx}`,
      system,
      profile: system === "supplyAir" || system === "returnAir" ? "rect" : "round",
      sizeMm,
      heightMm: system === "supplyAir" || system === "returnAir" ? Math.round(sizeMm * 0.6) : sizeMm,
      slopePct,
      ...(flowLps > 0 ? { flowLps } : {}),
      points: [
        { x: 0, y: yOff, z },
        { x: 4500, y: yOff, z },
        { x: 4500, y: yOff + 2400, z },
      ],
    };
    const nextRuns = [...runs, run];
    setRuns(nextRuns);
    const entities = buildMepRunEntities(run, drawing.activeLayer);
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, [], entities, t("mep.runAdded")),
    );
    const clearance = checkMepStructuralClearances(drawing, nextRuns);
    setNotice(t("mep.clearanceSummary", { count: String(clearance.length) }));
  };

  const exportCsv = () => {
    try {
      const blob = new Blob([mepScheduleToCsv(runs)], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "mep-schedule.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Headless/jsdom environment
    }
  };

  return (
    <div
      data-testid="mep-workspace-panel"
      onContextMenu={menu.open}
      style={{ display: "flex", flexDirection: "column", gap: 8, padding: 10, fontSize: 12 }}
    >
      <PanelMenu anchor={menu.anchor} onClose={menu.close} items={panelLevelItems(session, "mep")} />
      <WorkspaceHeader
        title={t("mep.title")}
        testId="mep-workspace-header"
        metrics={[
          { label: t("mep.metric.system"), value: systemLabel(system) },
          { label: t("mep.metric.size"), value: [sizeRaw, "mm"].join(" ") },
          { label: t("mep.metric.runs"), value: String(runs.length), accent: runs.length > 0 },
        ]}
        actions={[
          { label: t("mep.metric.autoSize"), onClick: autoSize, primary: true },
        ]}
      />
      <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("mep.desc")}</div>

      <Select
        value={system}
        ariaLabel={t("mep.systemLabel")}
        options={SYSTEM_OPTIONS.map((s) => ({ value: s, label: systemLabel(s) }))}
        onChange={(v) => handleSystemChange(v as MepSystemKind)}
      />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6 }}>
        <label style={colStyle}>
          <span>{t("mep.sizeLabel")}</span>
          <input type="text" inputMode="decimal" value={sizeRaw} onChange={(e) => setSizeRaw(e.target.value)} style={numInput} />
        </label>
        <label style={colStyle}>
          <span>{t("mep.elevLabel")}</span>
          <input type="text" inputMode="decimal" value={elevRaw} onChange={(e) => setElevRaw(e.target.value)} style={numInput} />
        </label>
        <label style={colStyle}>
          <span>{t("mep.flowLabel")}</span>
          <input type="text" inputMode="decimal" value={flowRaw} onChange={(e) => setFlowRaw(e.target.value)} style={numInput} />
        </label>
        <label style={colStyle}>
          <span>{t("mep.slopeLabel")}</span>
          <input type="text" inputMode="decimal" value={slopeRaw} onChange={(e) => setSlopeRaw(e.target.value)} style={numInput} />
        </label>
      </div>

      <div style={{ display: "flex", gap: 6 }}>
        <button type="button" data-testid="mep-autosize-btn" style={btnStyle} onClick={autoSize}>
          {t("mep.autoSizeBtn")}
        </button>
        <button type="button" data-testid="mep-add-btn" style={btnPrimary} onClick={addSampleRun}>
          {t("mep.addRunBtn")}
        </button>
      </div>

      <div style={{ display: "flex", gap: 6 }}>
        <button type="button" style={btnStyle} disabled={runs.length === 0} onClick={exportCsv}>
          {t("mep.exportCsv")}
        </button>
        <button type="button" data-testid="mep-clear-btn" style={btnStyle} disabled={runs.length === 0} onClick={clearRuns}>
          {t("mep.clearBtn")}
        </button>
      </div>

      {sizing && (
        <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
          {t("mep.pressureLabel")}: {String(sizing.pressureDropPaPerM)} Pa/m
        </div>
      )}

      {notice && <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{notice}</div>}

      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {runs.map((r) => {
          const info = analyzeMepRun(r);
          return (
            <div
              key={r.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                padding: "4px 6px",
                borderRadius: 3,
                border: "1px solid var(--border)",
                background: "var(--bg-panel)",
                fontSize: 11,
              }}
            >
              <span>{r.name}</span>
              <span style={{ color: "var(--text-dim)" }}>
                {String(info.totalLengthM)}m · {String(info.fittingCount)} {t("mep.fittingsLabel")}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const colStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 2,
  minWidth: 0,
  fontSize: 10.5,
  color: "var(--text-dim)",
};

const numInput: React.CSSProperties = {
  width: "100%",
  minWidth: 0,
  boxSizing: "border-box",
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
