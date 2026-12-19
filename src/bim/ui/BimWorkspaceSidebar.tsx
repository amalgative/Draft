import { useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { BimElementInspector } from "./BimElementInspector";
import { BimViewsPanel } from "./BimViewsPanel";
import { BimIssuesPanel } from "./BimIssuesPanel";
import { BimSchedule4DPanel } from "./BimSchedule4DPanel";
import { BimSchedulesPanel } from "./BimSchedulesPanel";
import { BimSpecPanel } from "./BimSpecPanel";
import { BimFamiliesPanel } from "./BimFamiliesPanel";

type BimTab = "inspector" | "views" | "families" | "schedules" | "issues" | "specs" | "schedule4d";

export default function BimWorkspaceSidebar({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const [tab, setTab] = useState<BimTab>("views");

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
      <div style={{ display: "flex", flexWrap: "wrap", borderBottom: "1px solid var(--border)" }} role="tablist">
        {(
          [
            ["views", t("bim.tab.views")],
            ["families", t("bim.tab.families")],
            ["inspector", t("bim.tab.inspector")],
            ["schedules", t("bim.tab.schedules")],
            ["issues", t("bim.tab.issues")],
            ["specs", t("bim.tab.specs")],
            ["schedule4d", t("bim.tab.schedule4d")],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            style={{
              flex: 1,
              padding: "6px 4px",
              border: "none",
              borderBottom: tab === id ? "2px solid var(--accent)" : "2px solid transparent",
              background: "transparent",
              color: tab === id ? "var(--text)" : "var(--text-dim)",
              cursor: "pointer",
              fontSize: 11,
              fontWeight: tab === id ? 600 : 400,
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div style={{ flex: 1, overflowY: "auto", minHeight: 0 }}>
        {tab === "views" && <BimViewsPanel drawing={drawing} />}
        {tab === "families" && <BimFamiliesPanel drawing={drawing} />}
        {tab === "inspector" && <BimElementInspector drawing={drawing} session={session} />}
        {tab === "schedules" && <BimSchedulesPanel drawing={drawing} />}
        {tab === "issues" && <BimIssuesPanel drawing={drawing} />}
        {tab === "specs" && <BimSpecPanel drawing={drawing} session={session} />}
        {tab === "schedule4d" && <BimSchedule4DPanel drawing={drawing} />}
      </div>
    </aside>
  );
}
