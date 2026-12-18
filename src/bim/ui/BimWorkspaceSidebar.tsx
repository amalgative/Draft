import { useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { registry } from "../../commands/registryCore";
import { BimElementInspector } from "./BimElementInspector";
import { BimViewsPanel } from "./BimViewsPanel";
import { BimIssuesPanel } from "./BimIssuesPanel";
import { BimSchedule4DPanel } from "./BimSchedule4DPanel";
import { BimSpecPanel } from "./BimSpecPanel";

type BimTab = "inspector" | "views" | "issues" | "specs" | "schedule4d";

export default function BimWorkspaceSidebar({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const [tab, setTab] = useState<BimTab>("views");

  const runCmd = (id: string) => {
    const def = registry.get(id);
    if (def) void session.run(def).catch(() => {});
  };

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
      {(tab === "views" || tab === "inspector") && (
        <div
          style={{
            display: "flex",
            gap: 4,
            padding: "6px 8px",
            borderBottom: "1px solid var(--border)",
            flexWrap: "wrap",
          }}
        >
          {(
            [
              ["bim.level", "LEVEL"],
              ["bim.grid", "GRID"],
              ["bim.wall", "WALL"],
              ["bim.door", "DOOR"],
              ["bim.window", "WINDOW"],
              ["bim.floor", "FLOOR"],
              ["bim.column", "COL"],
              ["bim.beam", "BEAM"],
              ["bim.brace", "BRACE"],
              ["bim.foundation", "FND"],
              ["bim.beamSystem", "BSYS"],
              ["bim.structural", "STRUCT"],
              ["bim.section", "SECT"],
              ["bim.elevation", "ELEV"],
              ["bim.clash", "CLASH"],
              ["bim.ifcOut", "IFC"],
              ["bim.specAudit", "SPEC"],
              ["bim.keynote", "KEY"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => runCmd(id)}
              style={{
                padding: "2px 6px",
                fontSize: 10.5,
                borderRadius: 3,
                border: "1px solid var(--border)",
                background: "var(--bg)",
                color: "var(--text)",
                cursor: "pointer",
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <div style={{ display: "flex", borderBottom: "1px solid var(--border)" }} role="tablist">
        {(
          [
            ["views", t("bim.tab.views")],
            ["inspector", t("bim.tab.inspector")],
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
        {tab === "inspector" && <BimElementInspector drawing={drawing} session={session} />}
        {tab === "issues" && <BimIssuesPanel drawing={drawing} />}
        {tab === "specs" && <BimSpecPanel drawing={drawing} session={session} />}
        {tab === "schedule4d" && <BimSchedule4DPanel drawing={drawing} />}
      </div>
    </aside>
  );
}
