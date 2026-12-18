import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { CommandSession } from "../../commands/session";
import { registry } from "../../commands/registryCore";
import { useSettingsStore } from "../../state/settingsStore";
import { GCODE_POST_IDS, POST_PROCESSORS, type GcodePostId } from "../../engine/cam/postProcessors";
import { bus } from "../../ipc/bus";
import { Select } from "../common/Select";
import { PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";

const CAM_ACTIONS: readonly { readonly id: string; readonly labelKey: "camPanel.act.check" | "camPanel.act.preview" | "camPanel.act.dxf" | "camPanel.act.svg" | "camPanel.act.gcode" | "camPanel.act.pocket" | "camPanel.act.drill" | "camPanel.act.nest" }[] = [
  { id: "cam.profilecheck", labelKey: "camPanel.act.check" },
  { id: "cam.preview", labelKey: "camPanel.act.preview" },
  { id: "cam.profileout", labelKey: "camPanel.act.dxf" },
  { id: "cam.profilesvg", labelKey: "camPanel.act.svg" },
  { id: "cam.gcodeout", labelKey: "camPanel.act.gcode" },
  { id: "cam.pocketout", labelKey: "camPanel.act.pocket" },
  { id: "cam.drillout", labelKey: "camPanel.act.drill" },
  { id: "cam.nest2d", labelKey: "camPanel.act.nest" },
];

export function CamPanel({ session }: { session?: CommandSession }) {
  useLanguage();
  const menu = usePanelMenu();
  const camPost = useSettingsStore((s) => s.drafting.camPost);
  const camTools = useSettingsStore((s) => s.drafting.camTools);

  const runCmd = (id: string) => {
    if (!session) return;
    const def = registry.get(id);
    if (def) void session.run(def).catch(() => {});
  };

  return (
    <div
      data-testid="cam-workspace-panel"
      onContextMenu={menu.open}
      style={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        padding: 10,
        gap: 12,
        overflowY: "auto",
        fontSize: 12,
      }}
    >
      {session && (
        <PanelMenu anchor={menu.anchor} onClose={menu.close} items={panelLevelItems(session, "cam")} />
      )}

      <div>
        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)", marginBottom: 6 }}>
          {t("camPanel.section.post")}
        </div>
        <Select
          ariaLabel={t("camPanel.section.post")}
          value={camPost}
          options={GCODE_POST_IDS.map((pid) => ({ value: pid, label: POST_PROCESSORS[pid].name }))}
          onChange={(v) =>
            useSettingsStore.getState().setDrafting({ camPost: v as GcodePostId })
          }
        />
      </div>

      <div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 6,
          }}
        >
          <span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>
            {t("camPanel.section.tools")}
          </span>
          <button
            type="button"
            onClick={() => bus.emit("settings:open", { group: "drawing" })}
            style={{
              fontSize: 11,
              padding: "2px 6px",
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "var(--bg)",
              color: "var(--text)",
              cursor: "pointer",
            }}
          >
            {t("camPanel.manageTools")}
          </button>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {camTools.length === 0 ? (
            <div style={{ color: "var(--text-dim)", fontSize: 11 }}>{t("camPanel.noTools")}</div>
          ) : (
            camTools.map((tool) => (
              <div
                key={tool.id}
                style={{
                  padding: "6px 8px",
                  borderRadius: 4,
                  border: "1px solid var(--border)",
                  background: "var(--bg)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 2,
                }}
              >
                <span style={{ fontWeight: 600 }}>{tool.name}</span>
                <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
                  {t("camPanel.toolSummary", {
                    diameter: tool.diameter,
                    stepdown: tool.stepDown,
                    feed: tool.feedRate,
                  })}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      <div>
        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)", marginBottom: 6 }}>
          {t("camPanel.section.operations")}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          {CAM_ACTIONS.map((a) => (
            <button
              key={a.id}
              type="button"
              disabled={!session}
              onClick={() => runCmd(a.id)}
              style={{
                padding: "6px 8px",
                borderRadius: 4,
                border: "1px solid var(--border)",
                background: "var(--bg)",
                color: "var(--text)",
                cursor: session ? "pointer" : "default",
                fontSize: 11.5,
                textAlign: "left",
              }}
            >
              {t(a.labelKey)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
