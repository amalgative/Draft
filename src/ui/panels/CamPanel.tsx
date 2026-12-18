import { useSyncExternalStore } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { registry } from "../../commands/registryCore";
import { useSettingsStore } from "../../state/settingsStore";
import {
  addCamOperation,
  estimateCamSummary,
  getCamSetup,
  removeCamOperation,
  setActiveCamTool,
  subscribeCamSetup,
  updateCamOperation,
  updateCamStock,
  type CamOperationKind,
} from "../../state/camSetupStore";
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

export function CamPanel({
  drawing,
  session,
}: {
  drawing?: Drawing;
  session?: CommandSession;
}) {
  useLanguage();
  const menu = usePanelMenu();
  const camPost = useSettingsStore((s) => s.drafting.camPost);
  const camTools = useSettingsStore((s) => s.drafting.camTools);
  const setup = useSyncExternalStore(
    subscribeCamSetup,
    () => getCamSetup(drawing),
    () => getCamSetup(drawing),
  );
  const summary = estimateCamSummary(drawing, setup, camTools);

  const runCmd = (id: string) => {
    if (!session) return;
    const def = registry.get(id);
    if (def) void session.run(def).catch(() => {});
  };

  const addOp = (kind: CamOperationKind) => {
    const labelKey =
      kind === "profile"
        ? "camPanel.op.kind.profile"
        : kind === "pocket"
          ? "camPanel.op.kind.pocket"
          : "camPanel.op.kind.drill";
    const activeTool = camTools.find((tl) => tl.id === setup.activeToolId) ?? camTools[0];
    addCamOperation(drawing, {
      kind,
      name: [t(labelKey), setup.operations.length + 1].join(" "),
      enabled: true,
      toolId: activeTool?.id ?? setup.activeToolId,
      cutDepth: Math.min(setup.stock.thickness, kind === "pocket" ? 4 : 6),
      stepoverPct: activeTool?.stepoverPct ?? 45,
      tabsCount: kind === "profile" ? 4 : 0,
    });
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

      {/* Stock / Sheet Setup */}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>
          {t("camPanel.section.stock")}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 4 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 10.5, color: "var(--text-dim)" }}>
            <span>{t("camPanel.stock.width")}</span>
            <input
              type="number"
              aria-label={t("camPanel.stock.width")}
              value={setup.stock.width}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0) updateCamStock(drawing, { width: v });
              }}
              style={numInput}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 10.5, color: "var(--text-dim)" }}>
            <span>{t("camPanel.stock.height")}</span>
            <input
              type="number"
              aria-label={t("camPanel.stock.height")}
              value={setup.stock.height}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0) updateCamStock(drawing, { height: v });
              }}
              style={numInput}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 10.5, color: "var(--text-dim)" }}>
            <span>{t("camPanel.stock.thickness")}</span>
            <input
              type="number"
              aria-label={t("camPanel.stock.thickness")}
              value={setup.stock.thickness}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0) updateCamStock(drawing, { thickness: v });
              }}
              style={numInput}
            />
          </label>
        </div>
        <Select
          ariaLabel={t("camPanel.stock.origin")}
          value={setup.stock.origin}
          options={[
            { value: "bottomLeft", label: t("camPanel.stock.originBottomLeft") },
            { value: "center", label: t("camPanel.stock.originCenter") },
          ]}
          onChange={(v) =>
            updateCamStock(drawing, { origin: v as "bottomLeft" | "center" })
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
            camTools.map((tool) => {
              const active = setup.activeToolId === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setActiveCamTool(drawing, tool.id)}
                  style={{
                    padding: "6px 8px",
                    borderRadius: 4,
                    border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
                    background: active ? "var(--bg-elev)" : "var(--bg)",
                    color: "var(--text)",
                    textAlign: "left",
                    cursor: "pointer",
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
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Persistent Operations Stack */}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>
            {t("camPanel.section.stack")}
          </span>
          <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
            {t("camPanel.summary", {
              ops: String(summary.enabledCount),
              mins: summary.estimatedMinutes.toFixed(1),
            })}
          </span>
        </div>
        <div style={{ display: "flex", gap: 4 }}>
          <button type="button" style={miniBtn} onClick={() => addOp("profile")}>
            + {t("camPanel.op.kind.profile")}
          </button>
          <button type="button" style={miniBtn} onClick={() => addOp("pocket")}>
            + {t("camPanel.op.kind.pocket")}
          </button>
          <button type="button" style={miniBtn} onClick={() => addOp("drill")}>
            + {t("camPanel.op.kind.drill")}
          </button>
        </div>
        {setup.operations.map((op) => (
          <div
            key={op.id}
            style={{
              padding: "6px 8px",
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "var(--bg)",
              display: "flex",
              flexDirection: "column",
              gap: 4,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <input
                type="checkbox"
                checked={op.enabled}
                aria-label={op.name}
                onChange={(e) =>
                  updateCamOperation(drawing, op.id, { enabled: e.target.checked })
                }
              />
              <span style={{ flex: 1, fontWeight: 600, fontSize: 11.5 }}>{op.name}</span>
              <button
                type="button"
                aria-label={t("camPanel.op.remove")}
                onClick={() => removeCamOperation(drawing, op.id)}
                style={{
                  border: "none",
                  background: "transparent",
                  color: "var(--text-dim)",
                  cursor: "pointer",
                  padding: "0 4px",
                  fontSize: 12,
                }}
              >
                ×
              </button>
            </div>
            <div style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 10.5, color: "var(--text-dim)" }}>
              <span>{t("camPanel.op.depth")}</span>
              <input
                type="number"
                aria-label={`${op.name} ${t("camPanel.op.depth")}`}
                value={op.cutDepth}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v > 0) updateCamOperation(drawing, op.id, { cutDepth: v });
                }}
                style={{ ...numInput, width: 52 }}
              />
              {op.kind === "pocket" && (
                <>
                  <span>{t("camPanel.op.stepover")}</span>
                  <input
                    type="number"
                    value={op.stepoverPct}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v >= 5 && v <= 95) {
                        updateCamOperation(drawing, op.id, { stepoverPct: v });
                      }
                    }}
                    style={{ ...numInput, width: 46 }}
                  />
                </>
              )}
              {op.kind === "profile" && (
                <>
                  <span>{t("camPanel.op.tabs")}</span>
                  <input
                    type="number"
                    value={op.tabsCount}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v >= 0) {
                        updateCamOperation(drawing, op.id, { tabsCount: Math.round(v) });
                      }
                    }}
                    style={{ ...numInput, width: 42 }}
                  />
                </>
              )}
            </div>
          </div>
        ))}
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

const numInput: React.CSSProperties = {
  boxSizing: "border-box",
  width: "100%",
  padding: "2px 4px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
  color: "var(--text)",
  fontSize: 11,
};

const miniBtn: React.CSSProperties = {
  flex: 1,
  padding: "4px 6px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 11,
};
