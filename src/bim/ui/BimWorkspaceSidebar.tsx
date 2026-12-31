import { useEffect, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { WorkspaceHeader } from "../../ui/panels/WorkspaceHeader";
import { GenOpTweakerBar } from "../../ui/GenOpTweakerBar";
import { getBimState, subscribeBimState } from "../state/bimDocumentStore";
import { BimElementInspector } from "./BimElementInspector";
import { BimViewsPanel } from "./BimViewsPanel";
import { BimIssuesPanel } from "./BimIssuesPanel";
import { BimSchedule4DPanel } from "./BimSchedule4DPanel";
import { BimSchedulesPanel } from "./BimSchedulesPanel";
import { BimSpecPanel } from "./BimSpecPanel";
import { BimFamiliesPanel } from "./BimFamiliesPanel";
import { BimWorksetsPanel } from "./BimWorksetsPanel";
import { BimAnalysisPanel } from "./BimAnalysisPanel";
import { extractStructuralAnalyticalModel } from "../analysis/structuralAnalytical";
import { severityOf } from "../element/issue";

type BimTab = "inspector" | "views" | "families" | "schedules" | "issues" | "specs" | "schedule4d" | "worksets" | "analysis";

export default function BimWorkspaceSidebar({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const [tab, setTab] = useState<BimTab>("views");
  const [, setTick] = useState(0);
  useEffect(() => {
    const u1 = subscribeBimState(drawing, () => setTick((n) => n + 1));
    const u2 = drawing.subscribe(() => setTick((n) => n + 1));
    return () => {
      u1();
      u2();
    };
  }, [drawing]);
  const bimState = getBimState(drawing);
  const bimModel = bimState?.model;
  const openIssueCount = bimState
    ? bimState.issues.filter((i) => {
        const sev = severityOf(i.kind);
        return sev === "error" || sev === "warning";
      }).length
    : 0;
  const selectedCount = drawing.selected.size;
  const analysisWarnCount = bimModel ? extractStructuralAnalyticalModel(bimModel).warnings.length : 0;

  return (
    <aside
      aria-label={t("bim.sidebar.aria")}
      data-testid="bim-workspace-panel"
      style={{
        width: "100%",
        height: "100%",
        flex: 1,
        background: "var(--bg-panel)",
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
      }}
    >
      {bimModel && (
        <WorkspaceHeader
          title={t("panel.bim.label")}
          testId="bim-workspace-header"
          metrics={[
            { label: t("bim.metric.levels"), value: String(bimModel.levels().length) },
            { label: t("bim.metric.elements"), value: String(bimModel.elements().length), accent: true },
            { label: t("bim.metric.views"), value: String(bimModel.views().length) },
            { label: t("bim.metric.worksets"), value: String(bimModel.worksets().length) },
          ]}
        />
      )}
      <GenOpTweakerBar drawing={drawing} />
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
          borderBottom: "1px solid var(--border)",
        }}
        role="tablist"
      >
        {(
          [
            ["views", t("bim.tab.views"), 0],
            ["families", t("bim.tab.families"), 0],
            ["inspector", t("bim.tab.inspector"), selectedCount],
            ["schedules", t("bim.tab.schedules"), 0],
            ["issues", t("bim.tab.issues"), openIssueCount],
            ["specs", t("bim.tab.specs"), 0],
            ["schedule4d", t("bim.tab.schedule4d"), 0],
            ["worksets", t("bim.tab.worksets"), 0],
            ["analysis", t("bim.tab.analysis"), analysisWarnCount],
          ] as const
        ).map(([id, label, badge]) => (
          <button
            key={id}
            type="button"
            role="tab"
            data-testid={`bim-tab-${id}`}
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            style={{
              padding: "5px 4px",
              border: "none",
              borderRight: "1px solid var(--border)",
              borderBottom: tab === id ? "2px solid var(--accent)" : "1px solid var(--border)",
              background: tab === id ? "var(--bg)" : "transparent",
              color: tab === id ? "var(--text)" : "var(--text-dim)",
              cursor: "pointer",
              fontSize: 10.5,
              fontWeight: tab === id ? 600 : 400,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 3,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            <span>{label}</span>
            {badge > 0 && (
              <span
                style={{
                  fontSize: 9,
                  padding: "0 4px",
                  borderRadius: 8,
                  background: id === "issues" || id === "analysis" ? "rgba(239,68,68,0.18)" : "rgba(124,77,255,0.18)",
                  color: id === "issues" || id === "analysis" ? "#ef4444" : "var(--accent)",
                  fontWeight: 600,
                }}
              >
                {badge}
              </span>
            )}
          </button>
        ))}
      </div>

      <div style={{ flex: 1, overflowY: "auto", minHeight: 0 }}>
        {tab === "views" && <BimViewsPanel drawing={drawing} session={session} />}
        {tab === "families" && <BimFamiliesPanel drawing={drawing} />}
        {tab === "inspector" && <BimElementInspector drawing={drawing} session={session} />}
        {tab === "schedules" && <BimSchedulesPanel drawing={drawing} />}
        {tab === "issues" && <BimIssuesPanel drawing={drawing} />}
        {tab === "specs" && <BimSpecPanel drawing={drawing} session={session} />}
        {tab === "schedule4d" && <BimSchedule4DPanel drawing={drawing} />}
        {tab === "worksets" && <BimWorksetsPanel drawing={drawing} />}
        {tab === "analysis" && <BimAnalysisPanel drawing={drawing} />}
      </div>
    </aside>
  );
}
