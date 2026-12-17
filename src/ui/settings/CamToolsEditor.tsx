import { useState } from "react";
import {
  DEFAULT_CAM_TOOLS,
  removeCamTool,
  upsertCamTool,
  type CamToolPreset,
} from "../../engine/cam/toolLibrary";
import { useLanguage } from "../../i18n/useLanguage";
import { t } from "../../i18n/t";
import { useSettingsStore } from "../../state/settingsStore";

export function CamToolsEditor() {
  useLanguage();
  const camTools = useSettingsStore((s) => s.drafting.camTools);
  const camPost = useSettingsStore((s) => s.drafting.camPost);
  const [name, setName] = useState("");
  const [diameter, setDiameter] = useState("6");
  const [feedRate, setFeedRate] = useState("900");
  const [error, setError] = useState<string | null>(null);

  const addTool = () => {
    const cleanName = name.trim();
    const dia = Number(diameter);
    const feed = Number(feedRate);
    if (!cleanName) {
      setError(t("cam.tools.validate.name"));
      return;
    }
    if (!Number.isFinite(dia) || dia <= 0 || !Number.isFinite(feed) || feed <= 0) {
      setError(t("cam.pocket.validate.diameter"));
      return;
    }
    const id =
      cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") ||
      `tool-${camTools.length + 1}`;
    const nextTool: CamToolPreset = {
      id,
      name: cleanName,
      diameter: dia,
      stepoverPct: 50,
      stepDown: Number((dia * 0.5).toFixed(3)),
      feedRate: feed,
      plungeFeed: Math.max(50, Math.round(feed * 0.35)),
      spindleRpm: 14000,
      post: camPost,
    };
    useSettingsStore.getState().setDrafting({ camTools: upsertCamTool(camTools, nextTool) });
    setName("");
    setError(null);
  };

  return (
    <div
      style={{
        marginTop: 10,
        padding: 12,
        border: "1px solid var(--border)",
        borderRadius: 6,
        background: "var(--bg-elev)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <span style={{ fontWeight: 600 }}>{t("cam.tools.ui.title")}</span>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() =>
            useSettingsStore.getState().setDrafting({
              camTools: DEFAULT_CAM_TOOLS.map((x) => ({ ...x })),
            })
          }
        >
          {t("cam.tools.ui.reset")}
        </button>
      </div>
      <p className="hint" style={{ margin: 0 }}>
        {t("cam.tools.ui.hint")}
      </p>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("cam.tools.ui.namePlaceholder")}
          aria-label={t("cam.tools.ui.nameLabel")}
          style={{ width: 140 }}
        />
        <input
          type="number"
          min="0.01"
          step="any"
          value={diameter}
          onChange={(e) => setDiameter(e.target.value)}
          aria-label={t("cam.tools.ui.diaLabel")}
          style={{ width: 72 }}
        />
        <input
          type="number"
          min="1"
          step="10"
          value={feedRate}
          onChange={(e) => setFeedRate(e.target.value)}
          aria-label={t("cam.tools.ui.feedLabel")}
          style={{ width: 76 }}
        />
        <button type="button" className="btn" onClick={addTool}>
          {t("cam.tools.ui.add")}
        </button>
      </div>

      {error && (
        <p className="hint" style={{ margin: 0, color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {camTools.length === 0 ? (
        <p className="hint" style={{ margin: 0 }}>
          {t("cam.tools.ui.empty")}
        </p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {camTools.map((tool) => (
            <div
              key={tool.id}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                padding: "4px 6px",
                borderRadius: 4,
                border: "1px solid var(--border)",
                fontSize: 12,
              }}
            >
              <span>
                <strong>{tool.name}</strong> · D{tool.diameter} · F{tool.feedRate} · {tool.post.toUpperCase()}
              </span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  useSettingsStore.getState().setDrafting({
                    camTools: removeCamTool(camTools, tool.id),
                  })
                }
              >
                {t("cam.tools.ui.remove")}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
