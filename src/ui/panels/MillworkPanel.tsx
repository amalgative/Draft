import { useState } from "react";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { Select } from "../common/Select";
import { PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";
import { historyFor } from "../../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { setDocumentMode } from "../../state/documents";
import { DEFAULT_CAM_STOCK, getCamSetup, setCamSetup } from "../../state/camSetupStore";
import {
  buildCabinet3DEntities,
  buildFlatCutListEntities,
  CABINET_PRESETS,
  cutListToCsv,
  generateCabinetCutList,
  MILLWORK_OWNER,
} from "../../engine/workspaces/millwork";

export function MillworkPanel({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const menu = usePanelMenu();
  const [presetId, setPresetId] = useState(CABINET_PRESETS[0]!.id);
  const [sheetW, setSheetW] = useState("2440");
  const [sheetH, setSheetH] = useState("1220");
  const [overcut, setOvercut] = useState<"none" | "dogbone" | "tbone">("none");
  const [notice, setNotice] = useState<string | null>(null);

  const spec = CABINET_PRESETS.find((p) => p.id === presetId) ?? CABINET_PRESETS[0]!;
  const parts = generateCabinetCutList(spec);

  const insert3d = () => {
    const prev = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === MILLWORK_OWNER);
    const next = buildCabinet3DEntities(spec, drawing.activeLayer);
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, prev, next, t("millwork.inserted3d")),
    );
    setNotice(t("millwork.inserted3d"));
  };

  const insertFlatCutList = () => {
    const w = Math.max(400, Number(sheetW) || 2440);
    const h = Math.max(400, Number(sheetH) || 1220);
    const res = buildFlatCutListEntities(parts, drawing.activeLayer, {
      sheetWidth: w,
      sheetHeight: h,
      cornerOvercut: overcut,
    });
    const prev = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === MILLWORK_OWNER);
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, prev, res.entities, t("millwork.nestedDone")),
    );
    setNotice(t("millwork.nestedSummary", { sheets: String(res.nest.sheetCount) }));
  };

  const sendToCam = () => {
    const w = Math.max(400, Number(sheetW) || 2440);
    const h = Math.max(400, Number(sheetH) || 1220);
    insertFlatCutList();
    const curCam = getCamSetup(drawing);
    setCamSetup(drawing, {
      ...curCam,
      stock: {
        ...DEFAULT_CAM_STOCK,
        enabled: true,
        width: w,
        height: h,
        thickness: spec.panelThickness,
      },
      material: "plywood",
    });
    setDocumentMode(drawing, "cam");
  };

  const exportCsv = () => {
    try {
      const blob = new Blob([cutListToCsv(parts)], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${spec.id}-cutlist.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Headless/jsdom environment
    }
  };

  return (
    <div
      data-testid="millwork-workspace-panel"
      onContextMenu={menu.open}
      style={{ display: "flex", flexDirection: "column", gap: 8, padding: 10, fontSize: 12 }}
    >
      <PanelMenu anchor={menu.anchor} onClose={menu.close} items={panelLevelItems(session, "millwork")} />
      <div style={{ fontWeight: 600 }}>{t("millwork.title")}</div>
      <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("millwork.desc")}</div>

      <Select
        value={presetId}
        ariaLabel={t("millwork.presetLabel")}
        options={CABINET_PRESETS.map((p) => ({ value: p.id, label: p.name }))}
        onChange={setPresetId}
      />

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
        <label style={colStyle}>
          <span>{t("millwork.sheetW")}</span>
          <input type="text" inputMode="decimal" value={sheetW} onChange={(e) => setSheetW(e.target.value)} style={numInput} />
        </label>
        <label style={colStyle}>
          <span>{t("millwork.sheetH")}</span>
          <input type="text" inputMode="decimal" value={sheetH} onChange={(e) => setSheetH(e.target.value)} style={numInput} />
        </label>
      </div>

      <Select
        value={overcut}
        ariaLabel={t("millwork.overcutLabel")}
        options={[
          { value: "none", label: t("millwork.overcut.none") },
          { value: "dogbone", label: t("millwork.overcut.dogbone") },
          { value: "tbone", label: t("millwork.overcut.tbone") },
        ]}
        onChange={(v) => setOvercut(v as "none" | "dogbone" | "tbone")}
      />

      <div style={{ display: "flex", gap: 6 }}>
        <button type="button" style={btnStyle} onClick={insert3d}>
          {t("millwork.insert3d")}
        </button>
        <button type="button" style={btnStyle} onClick={insertFlatCutList}>
          {t("millwork.nestBtn")}
        </button>
      </div>

      <div style={{ display: "flex", gap: 6 }}>
        <button type="button" style={btnPrimary} onClick={sendToCam}>
          {t("millwork.sendToCam")}
        </button>
        <button type="button" style={btnStyle} onClick={exportCsv}>
          {t("millwork.exportCsv")}
        </button>
      </div>

      {notice && <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{notice}</div>}

      <div style={{ fontSize: 10.5, textTransform: "uppercase", color: "var(--text-dim)" }}>
        {t("millwork.cutListHeading")} ({parts.length})
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
        {parts.map((part) => (
          <div
            key={part.id}
            style={{
              display: "flex",
              justifyContent: "space-between",
              padding: "3px 6px",
              borderRadius: 3,
              background: "var(--bg-panel)",
              border: "1px solid var(--border)",
              fontSize: 11,
            }}
          >
            <span>{part.name} ×{part.quantity}</span>
            <span style={{ color: "var(--text-dim)" }}>
              {String(Math.round(part.length))}×{String(Math.round(part.width))}
            </span>
          </div>
        ))}
      </div>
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
