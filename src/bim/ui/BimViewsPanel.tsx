import { useEffect, useState } from "react";
import { t } from "../../i18n/t";
import { failureText } from "../../failureText";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import {
  getLightingState,
  updateLightingState,
  type LightingRigState,
} from "../../engine/render3d/lightingRig";
import { executeRedlinePublish } from "../../commands/layout/publishRedlineCommand";
import { bus } from "../../ipc/bus";
import { useSettingsStore } from "../../state/settingsStore";
import { Select } from "../../ui/common/Select";
import { syncEmitted } from "../element/sync";
import { makeView } from "../views/view";
import { publishSheet } from "../views/publish";
import {
  alreadyPlaced,
  makeSheet,
  SHEET_SIZES,
  TITLEBLOCK_FIELDS,
  type Titleblock,
} from "../views/sheet";
import { getBimState, notifyBimState, subscribeBimState } from "../state/bimDocumentStore";
import { TitleblockEditorModal } from "../../ui/panels/TitleblockEditorModal";
import {
  buildTitleblockEntities,
  TITLEBLOCK_GENERATED_BY,
  type TitleblockConfig,
} from "../../engine/scene/titleblockBuilder";
import { historyFor } from "../../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";

const BIM_VIEW_SCALES = [20, 50, 100, 200, 500] as const;

export function BimViewsPanel({ drawing }: { drawing: Drawing }) {
  useLanguage();
  const [, bump] = useState(0);
  const [cutLevelId, setCutLevelId] = useState<string>("");
  const [cutHeightText, setCutHeightText] = useState<string>("1200");
  const [rig, setRig] = useState<LightingRigState>(() => getLightingState());
  const [planroomCode, setPlanroomCode] = useState<string>("");
  const [publishingSheetId, setPublishingSheetId] = useState<string | null>(null);
  const [redlineNotice, setRedlineNotice] = useState<{ kind: "ok" | "err"; message: string } | null>(null);
  const [tbOpen, setTbOpen] = useState(false);

  useEffect(() => subscribeBimState(drawing, () => bump((n) => n + 1)), [drawing]);
  useEffect(() => bus.on("view3d:lighting", setRig), []);

  const state = getBimState(drawing);
  if (!state) return null;

  const views = state.model.views();
  const active = state.model.activeView();
  const sheets = state.model.sheets();
  const levels = state.model.levels();

  const applyLevelCut = (levelId: string, heightRaw: string, flipped: boolean) => {
    setCutLevelId(levelId);
    if (!levelId) {
      updateLightingState({ clipPlane: { enabled: false } });
      return;
    }
    const level = levels.find((l) => l.id === levelId);
    if (!level) return;
    const parsed = Number(heightRaw.trim());
    const heightMm = Number.isFinite(parsed) ? parsed : 1200;
    updateLightingState({
      clipPlane: {
        enabled: true,
        axis: "z",
        offset: level.elevation + heightMm,
        flipped,
      },
    });
  };

  const handleNewSheet = () => {
    if (!state.model.titleblocks().length) {
      const tbDef: Titleblock = {
        id: state.model.mint(),
        name: "Standard A1",
        size: "A1",
        fields: [...TITLEBLOCK_FIELDS],
      };
      state.model.addTitleblock(tbDef);
    }
    const tb = state.model.titleblocks()[0];
    const num = `A${101 + sheets.length}`;
    const sheet = makeSheet(state.model.mint(), num, [t("bim.sheets.defaultTitle"), sheets.length + 1].join(" "));
    if (tb) sheet.titleblockId = tb.id;
    state.model.addSheet(sheet);
    notifyBimState(drawing);
    syncEmitted(drawing, state.model, "New Sheet");
  };

  const handleSendToRedline = async (sheetId: string) => {
    const sheet = state.model.sheet(sheetId);
    if (!sheet) return;
    const code = planroomCode.trim();
    if (!code) {
      setRedlineNotice({ kind: "err", message: t("bim.sheets.redlineNeedCode") });
      return;
    }
    setPublishingSheetId(sheetId);
    setRedlineNotice(null);
    try {
      const res = await publishSheet(drawing, state.model, sheet, state.issues);
      if (!res.pdf) {
        setRedlineNotice({
          kind: "err",
          message: res.refusal ?? t("bim.sheets.redlineFailed"),
        });
        return;
      }
      const serverUrl = useSettingsStore.getState().drafting.collabServerUrl || "http://localhost:8080";
      const outcome = await executeRedlinePublish(
        { destination: "planroom", serverUrl, code },
        [{ name: `${sheet.number}.pdf`, bytes: res.pdf, pages: 1 }],
      );
      setRedlineNotice({
        kind: "ok",
        message: t("bim.sheets.redlineDone", {
          number: sheet.number,
          count: String(outcome.items.length),
        }),
      });
    } catch (err) {
      setRedlineNotice({
        kind: "err",
        message: failureText(err),
      });
    } finally {
      setPublishingSheetId(null);
    }
  };

  const activePlacement = active ? alreadyPlaced(sheets, active.id) : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: 8, fontSize: 12 }}>
      <div style={{ display: "flex", gap: 6 }}>
        <button
          type="button"
          style={actionBtn}
          onClick={() => {
            const level = state.model.activeLevel() ?? state.model.levels()[0];
            const baseTitle = t("bim.views.newPlan").replace(/^\+\s*/, "");
            const prefix = level ? [level.name, baseTitle].join(" — ") : baseTitle;
            const viewName = [prefix, `(${views.length + 1})`].join(" ");
            const v = makeView(state.model.mint(), viewName, "plan", level?.id);
            state.model.addView(v);
            state.model.setActiveView(v.id);
            syncEmitted(drawing, state.model, "Create View");
          }}
        >
          {t("bim.views.newPlan")}
        </button>
        <button
          type="button"
          style={actionBtn}
          onClick={() => {
            const v = makeView(state.model.mint(), `3D View (${views.length + 1})`, "threeD");
            state.model.addView(v);
            state.model.setActiveView(v.id);
            syncEmitted(drawing, state.model, "Create 3D View");
          }}
        >
          {t("bim.views.new3d")}
        </button>
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        <button
          type="button"
          style={actionBtn}
          onClick={() => {
            const n = views.filter((v) => v.type === "section").length + 1;
            const v = makeView(state.model.mint(), `Section ${n}`, "section");
            state.model.addView(v);
            state.model.setActiveView(v.id);
            syncEmitted(drawing, state.model, "New Section");
          }}
        >
          {t("bim.views.newSection")}
        </button>
        <button
          type="button"
          style={actionBtn}
          onClick={() => {
            const n = views.filter((v) => v.type === "elevation").length + 1;
            const v = {
              ...makeView(state.model.mint(), `South Elevation ${n}`, "elevation"),
              elevationDirection: "south" as const,
            };
            state.model.addView(v);
            state.model.setActiveView(v.id);
            syncEmitted(drawing, state.model, "New Elevation");
          }}
        >
          {t("bim.views.newElevation")}
        </button>
      </div>

      {/* 3D Level Cut */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 5,
          padding: 6,
          borderRadius: 3,
          border: "1px solid var(--border)",
          background: "var(--bg-panel)",
        }}
      >
        <div style={{ fontSize: 10.5, textTransform: "uppercase", color: "var(--text-dim)" }}>
          {t("bim.views.levelCutHeading")}
        </div>
        <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Select
              value={cutLevelId}
              ariaLabel={t("bim.views.levelCutLevel")}
              options={[
                { value: "", label: t("bim.views.levelCutOff") },
                ...levels.map((lv) => ({ value: lv.id, label: lv.name })),
              ]}
              onChange={(nextId) => applyLevelCut(nextId, cutHeightText, rig.clipPlane.flipped)}
            />
          </div>
          <input
            type="text"
            inputMode="decimal"
            value={cutHeightText}
            aria-label={t("bim.views.levelCutOffset")}
            onChange={(e) => {
              setCutHeightText(e.target.value);
              if (cutLevelId) applyLevelCut(cutLevelId, e.target.value, rig.clipPlane.flipped);
            }}
            style={{
              width: 58,
              padding: "3px 5px",
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg)",
              color: "var(--text)",
              fontSize: 11,
            }}
          />
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center", justifyContent: "space-between" }}>
          <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11 }}>
            <input
              type="checkbox"
              checked={rig.clipPlane.flipped}
              onChange={(e) => {
                if (cutLevelId) applyLevelCut(cutLevelId, cutHeightText, e.target.checked);
                else updateLightingState({ clipPlane: { flipped: e.target.checked } });
              }}
            />
            {t("bim.views.levelCutFlip")}
          </label>
          <button
            type="button"
            style={{ ...smallBtn, flexShrink: 0 }}
            disabled={!rig.clipPlane.enabled && !cutLevelId}
            onClick={() => {
              setCutLevelId("");
              updateLightingState({ clipPlane: { enabled: false } });
            }}
          >
            {t("bim.views.levelCutClear")}
          </button>
        </div>
      </div>

      {/* Active View Scale */}
      {active && (
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: 11, color: "var(--text-dim)", whiteSpace: "nowrap" }}>
            {t("bim.views.scale")}
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Select
              value={String(active.scale)}
              ariaLabel={t("bim.views.scale")}
              options={[
                ...(BIM_VIEW_SCALES.includes(active.scale as (typeof BIM_VIEW_SCALES)[number])
                  ? []
                  : [{ value: String(active.scale), label: `1:${active.scale}` }]),
                ...BIM_VIEW_SCALES.map((sc) => ({ value: String(sc), label: `1:${sc}` })),
              ]}
              onChange={(val) => {
                const parsed = Number(val);
                if (!Number.isFinite(parsed) || parsed <= 0) return;
                active.scale = parsed;
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, "View Scale");
              }}
            />
          </div>
        </div>
      )}

      <div style={{ fontSize: 10.5, textTransform: "uppercase", color: "var(--text-dim)" }}>
        {t("bim.views.heading")} ({views.length})
      </div>
      {views.map((v) => {
        const isCurrent = active?.id === v.id;
        return (
          <button
            key={v.id}
            type="button"
            onClick={() => {
              if (isCurrent) return;
              state.model.setActiveView(v.id);
              syncEmitted(drawing, state.model, "Switch View");
            }}
            style={{
              textAlign: "left",
              padding: "5px 8px",
              borderRadius: 3,
              border: `1px solid ${isCurrent ? "var(--accent)" : "var(--border)"}`,
              background: isCurrent ? "var(--bg-elev)" : "var(--bg-panel)",
              color: "var(--text)",
              cursor: "pointer",
              font: "inherit",
            }}
          >
            <span style={{ fontWeight: isCurrent ? 600 : 400 }}>{v.name}</span>
            <span style={{ marginLeft: 6, color: "var(--text-dim)", fontSize: 10.5 }}>
              ({v.type} 1:{v.scale})
            </span>
          </button>
        );
      })}

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 4 }}>
        <span style={{ fontSize: 10.5, textTransform: "uppercase", color: "var(--text-dim)" }}>
          {t("bim.sheets.heading")} ({sheets.length})
        </span>
        <div style={{ display: "flex", gap: 4 }}>
          <button type="button" style={smallBtn} onClick={() => setTbOpen(true)}>
            {t("titleblock.button")}
          </button>
          <button type="button" style={smallBtn} onClick={handleNewSheet}>
            {t("bim.sheets.newSheet")}
          </button>
        </div>
      </div>

      <input
        type="text"
        value={planroomCode}
        placeholder={t("bim.sheets.redlineCodePlaceholder")}
        aria-label={t("bim.sheets.redlineCodePlaceholder")}
        onChange={(e) => setPlanroomCode(e.target.value)}
        style={{
          padding: "3px 6px",
          borderRadius: 3,
          border: "1px solid var(--border)",
          background: "var(--bg)",
          color: "var(--text)",
          fontSize: 11,
        }}
      />

      {redlineNotice && (
        <div
          style={{
            padding: "4px 6px",
            borderRadius: 3,
            border: `1px solid ${redlineNotice.kind === "err" ? "var(--danger)" : "var(--border)"}`,
            background: "var(--bg)",
            color: redlineNotice.kind === "err" ? "var(--danger)" : "var(--text-dim)",
            fontSize: 10.5,
          }}
        >
          {redlineNotice.message}
        </div>
      )}

      {sheets.length === 0 ? (
        <div style={{ color: "var(--text-dim)", fontSize: 11.5 }}>{t("bim.sheets.none")}</div>
      ) : (
        sheets.map((s) => (
          <div
            key={s.id}
            style={{
              padding: "6px 8px",
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
              display: "flex",
              flexDirection: "column",
              gap: 4,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
              <span style={{ fontWeight: 600 }}>
                {s.number} — {s.name}
              </span>
              <button
                type="button"
                style={smallBtn}
                disabled={publishingSheetId === s.id}
                onClick={() => handleSendToRedline(s.id)}
              >
                {publishingSheetId === s.id
                  ? t("bim.sheets.redlineSending")
                  : t("bim.sheets.sendToRedline")}
              </button>
            </div>
            {s.viewports.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                {s.viewports.map((vp) => {
                  const vpView = state.model.view(vp.viewId);
                  return (
                    <div
                      key={vp.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        fontSize: 11,
                        color: "var(--text-dim)",
                        padding: "2px 4px",
                        borderRadius: 2,
                        background: "var(--bg)",
                      }}
                    >
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {vpView ? `${vpView.name} (1:${vpView.scale})` : vp.viewId}
                      </span>
                      <button
                        type="button"
                        aria-label={t("bim.sheets.removeViewport")}
                        onClick={() => {
                          s.viewports = s.viewports.filter((item) => item.id !== vp.id);
                          notifyBimState(drawing);
                          syncEmitted(drawing, state.model, "Remove Viewport");
                        }}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: "var(--text-dim)",
                          cursor: "pointer",
                          fontSize: 12,
                          padding: "0 4px",
                        }}
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
            <button
              type="button"
              style={smallBtn}
              disabled={!active || activePlacement !== null}
              title={
                activePlacement
                  ? t("bim.sheets.alreadyPlaced", { number: activePlacement.number })
                  : undefined
              }
              onClick={() => {
                if (!active || alreadyPlaced(sheets, active.id)) return;
                s.viewports.push({
                  id: state.model.mint(),
                  viewId: active.id,
                  at: { x: 420, y: 297 },
                  showTitle: true,
                });
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, "Place View");
              }}
            >
              {t("bim.sheets.placeActiveView")}
            </button>
          </div>
        ))
      )}
      <TitleblockEditorModal
        open={tbOpen}
        initial={{
          layout: "right",
          paperWidth: SHEET_SIZES[state.model.titleblocks()[0]?.size ?? "A1"].width,
          paperHeight: SHEET_SIZES[state.model.titleblocks()[0]?.size ?? "A1"].height,
          projectName: state.model.project.name || t("bim.spec.pdf.untitledProject"),
          projectNumber: state.model.project.number || "A-001",
          sheetNumber: sheets[0]?.number ?? "A101",
          sheetTitle: sheets[0]?.name ?? t("bim.sheets.defaultTitle"),
          clientName: state.model.project.clientName || "",
          scale: active ? `1:${active.scale}` : "1:100",
          drawnBy: state.model.project.drawnBy || "",
          issueDate: state.model.project.issueDate || "",
        }}
        onCancel={() => setTbOpen(false)}
        onApply={(cfg: TitleblockConfig) => {
          state.model.project.name = cfg.projectName;
          state.model.project.number = cfg.projectNumber;
          state.model.project.clientName = cfg.clientName;
          state.model.project.drawnBy = cfg.drawnBy;
          state.model.project.issueDate = cfg.issueDate;
          if (sheets[0]) {
            sheets[0].number = cfg.sheetNumber;
            sheets[0].name = cfg.sheetTitle;
          }
          const prev = [...drawing.all()].filter((e) => e.generatedBy === TITLEBLOCK_GENERATED_BY);
          const next = buildTitleblockEntities(cfg, drawing.activeLayer);
          historyFor(drawing).execute(
            new ModifyEntitiesCommand(drawing, prev, next, t("titleblock.applied")),
          );
          notifyBimState(drawing);
          syncEmitted(drawing, state.model, "Update Titleblock");
          setTbOpen(false);
        }}
      />
    </div>
  );
}

const actionBtn: React.CSSProperties = {
  flex: 1,
  padding: "4px 6px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 11.5,
};

const smallBtn: React.CSSProperties = {
  padding: "2px 6px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 10.5,
};
