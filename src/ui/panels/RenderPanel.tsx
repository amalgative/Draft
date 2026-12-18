import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { StringKey } from "../../i18n/catalog";
import type { CommandSession } from "../../commands/session";
import { registry } from "../../commands/registryCore";
import { useSettingsStore } from "../../state/settingsStore";
import { VISUAL_STYLES, visualStyleLabel, type VisualStyle } from "../../engine/render3d/visualStyle";
import { applyLightingPreset, type LightingPresetId } from "../../engine/render3d/lightingRig";
import { Select } from "../common/Select";
import { PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";

const PRESETS: readonly { readonly id: LightingPresetId; readonly key: StringKey }[] = [
  { id: "draft", key: "renderPanel.preset.draft" },
  { id: "studio", key: "renderPanel.preset.studio" },
  { id: "daylight", key: "renderPanel.preset.daylight" },
  { id: "warm", key: "renderPanel.preset.warm" },
  { id: "night", key: "renderPanel.preset.night" },
  { id: "overcast", key: "renderPanel.preset.overcast" },
  { id: "showroom", key: "renderPanel.preset.showroom" },
];

const RENDER_ACTIONS: readonly { readonly id: string; readonly key: StringKey }[] = [
  { id: "view.render", key: "renderPanel.act.render" },
  { id: "view.lighting", key: "renderPanel.act.lighting" },
  { id: "panel.materials", key: "renderPanel.act.materials" },
  { id: "panel.views", key: "renderPanel.act.views" },
  { id: "view.vports", key: "renderPanel.act.vports" },
];

export function RenderPanel({ session }: { session?: CommandSession }) {
  useLanguage();
  const menu = usePanelMenu();
  const visualStyle = useSettingsStore((s) => s.drafting.visualStyle);
  const lightingPreset = useSettingsStore((s) => s.drafting.lightingPreset);

  const runCmd = (id: string) => {
    if (!session) return;
    const def = registry.get(id);
    if (def) void session.run(def).catch(() => {});
  };

  return (
    <div
      data-testid="render-workspace-panel"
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
        <PanelMenu anchor={menu.anchor} onClose={menu.close} items={panelLevelItems(session, "render")} />
      )}

      <div>
        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)", marginBottom: 6 }}>
          {t("renderPanel.section.visualStyle")}
        </div>
        <Select
          ariaLabel={t("renderPanel.section.visualStyle")}
          value={visualStyle}
          options={VISUAL_STYLES.map((vs) => ({ value: vs, label: visualStyleLabel(vs) }))}
          onChange={(v) =>
            useSettingsStore.getState().setDrafting({ visualStyle: v as VisualStyle })
          }
        />
      </div>

      <div>
        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)", marginBottom: 6 }}>
          {t("renderPanel.section.lighting")}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          {PRESETS.map((p) => {
            const active = lightingPreset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  useSettingsStore.getState().setDrafting({ lightingPreset: p.id });
                  applyLightingPreset(p.id);
                }}
                style={{
                  padding: "6px 8px",
                  borderRadius: 4,
                  border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
                  background: active ? "var(--bg-elev)" : "var(--bg)",
                  color: "var(--text)",
                  cursor: "pointer",
                  fontSize: 11.5,
                  textAlign: "left",
                }}
              >
                {t(p.key)}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)", marginBottom: 6 }}>
          {t("renderPanel.section.actions")}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {RENDER_ACTIONS.map((a) => (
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
              {t(a.key)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
