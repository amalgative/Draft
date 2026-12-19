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
import {
  applyViewTemplate,
  BIM_VIEW_TEMPLATE_IDS,
  DEFAULT_PLAN_VIEW_RANGE,
  DEFAULT_RCP_VIEW_RANGE,
  DETAIL_LEVELS,
  makeView,
  paperToModel,
  POCHE_STYLES,
  ROOM_COLOR_SCHEMES,
  type BimViewTemplateId,
  type DetailLevel,
  type PocheStyle,
  type RoomColorScheme,
  type ViewRange,
} from "../views/view";
import {
  buildRoomLegendEntities,
  collectRoomLegendEntries,
  ROOM_LEGEND_OWNER,
} from "../views/roomScheme";
import { resolveRooms } from "../element/room";
import { publishSheet, publishSheetSet } from "../views/publish";
import { createGridChain, createWallOpeningChain, equalizeChain, tagAllInView } from "../views/dimTools";
import { createCalloutView } from "../views/cdMarkers";
import {
  emitDoorWindowLegend,
  emitWallAssemblyLegend,
  OPENING_LEGEND_OWNER,
  WALL_LEGEND_OWNER,
} from "../views/legends";
import { elementOfEmitted } from "../element/solve";
import {
  ARCHITECTURAL_ASSEMBLY_PRESETS,
  insertAssemblyPreset,
  type AssemblyPresetId,
} from "../element/assemblyPresets";
import type { Category } from "../element/category";
import type { Dimension } from "../views/annotation";
import { makeBlockRefFields } from "../../engine/scene/block";
import { DEFAULT_APPEARANCE, type Entity } from "../../engine/scene/entity";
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
  const [publishPoche, setPublishPoche] = useState<"" | PocheStyle>("");
  const [tagCategory, setTagCategory] = useState<string>("all");
  const [publishingSet, setPublishingSet] = useState(false);
  const [presetId, setPresetId] = useState<AssemblyPresetId>("ext-insulated-masonry");
  const [presetNotice, setPresetNotice] = useState<string | null>(null);
  const [newPhaseName, setNewPhaseName] = useState<string>("");
  const [newOptionSetName, setNewOptionSetName] = useState<string>("");

  useEffect(() => subscribeBimState(drawing, () => bump((n) => n + 1)), [drawing]);
  useEffect(() => bus.on("view3d:lighting", setRig), []);

  const state = getBimState(drawing);
  if (!state) return null;

  const views = state.model.views();
  const active = state.model.activeView();
  const sheets = state.model.sheets();
  const levels = state.model.levels();
  const phases = state.model.phases();
  const phaseFilters = state.model.phaseFilters();
  const optionSets = state.model.designOptionSets();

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
      const res = await publishSheet(
        drawing,
        state.model,
        sheet,
        state.issues,
        publishPoche ? { pocheOverride: publishPoche } : undefined,
      );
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
        <button
          type="button"
          style={actionBtn}
          onClick={() => {
            const level = state.model.activeLevel() ?? state.model.levels()[0];
            const baseTitle = t("bim.views.newRcp").replace(/^\+\s*/, "");
            const prefix = level ? [level.name, baseTitle].join(" — ") : baseTitle;
            const viewName = [prefix, `(${views.length + 1})`].join(" ");
            const v = makeView(state.model.mint(), viewName, "reflectedCeilingPlan", level?.id);
            v.viewRange = { ...DEFAULT_RCP_VIEW_RANGE };
            state.model.addView(v);
            state.model.setActiveView(v.id);
            syncEmitted(drawing, state.model, "Create RCP");
          }}
        >
          {t("bim.views.newRcp")}
        </button>
      </div>

      {/* Project-wide Cut Pochè Default (firm design preference, overridable per view & print) */}
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ fontSize: 11, color: "var(--text-dim)", whiteSpace: "nowrap" }}>
          {t("bim.views.poche.projectLabel")}
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Select
            value={state.model.project.cutPocheDefault}
            ariaLabel={t("bim.views.poche.projectLabel")}
            options={POCHE_STYLES.map((ps) => ({
              value: ps,
              label: t(
                ps === "none"
                  ? "bim.views.poche.none"
                  : ps === "solid"
                    ? "bim.views.poche.solid"
                    : "bim.views.poche.hatch",
              ),
            }))}
            onChange={(val) => {
              state.model.project.cutPocheDefault = val as PocheStyle;
              notifyBimState(drawing);
              syncEmitted(drawing, state.model, "Project Poche");
            }}
          />
        </div>
      </div>

      {/* Starter Assembly Presets */}
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Select
              value={presetId}
              ariaLabel={t("bim.presets.label")}
              options={ARCHITECTURAL_ASSEMBLY_PRESETS.map((p) => ({
                value: p.id,
                label: t(p.nameKey),
              }))}
              onChange={(val) => setPresetId(val as AssemblyPresetId)}
            />
          </div>
          <button
            type="button"
            style={{ ...smallBtn, flexShrink: 0 }}
            onClick={() => {
              const res = insertAssemblyPreset(state.model, presetId);
              setPresetNotice(res.refusal ?? t("bim.presets.inserted", { name: res.type.name }));
              notifyBimState(drawing);
              syncEmitted(drawing, state.model, "InsertAssemblyPreset");
            }}
          >
            {t("bim.presets.addBtn")}
          </button>
        </div>
        {presetNotice && (
          <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>{presetNotice}</div>
        )}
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

      {/* Plan / RCP Cut Range, Template, Pochè & Trace Underlay */}
      {active && (active.type === "plan" || active.type === "reflectedCeilingPlan") && (() => {
        const defaultRange =
          active.type === "reflectedCeilingPlan" ? DEFAULT_RCP_VIEW_RANGE : DEFAULT_PLAN_VIEW_RANGE;
        const vr: ViewRange = active.viewRange ?? defaultRange;
        const minZ = Math.min(vr.viewDepthMm, vr.bottomMm, vr.cutPlaneMm, vr.topMm, -400);
        const maxZ = Math.max(vr.viewDepthMm, vr.bottomMm, vr.cutPlaneMm, vr.topMm, 3200);
        const spanZ = Math.max(100, maxZ - minZ);
        const yOf = (mm: number) => 66 - ((mm - minZ) / spanZ) * 56;
        const yTop = yOf(vr.topMm);
        const yCut = yOf(vr.cutPlaneMm);
        const yBot = yOf(vr.bottomMm);
        const yDep = yOf(vr.viewDepthMm);
        const yZero = yOf(0);
        const updateRange = (key: keyof ViewRange, raw: string) => {
          const parsed = Number(raw.trim());
          if (!Number.isFinite(parsed)) return;
          active.viewRange = { ...vr, [key]: parsed };
          notifyBimState(drawing);
          syncEmitted(drawing, state.model, "View Range");
        };
        const tplLabelKey = (id: BimViewTemplateId) =>
          id === "schematicPoche"
            ? "bim.views.template.schematicPoche"
            : id === "permitPlan"
              ? "bim.views.template.permitPlan"
              : id === "detailedPlan"
                ? "bim.views.template.detailedPlan"
                : id === "rcp"
                  ? "bim.views.template.rcp"
                  : "bim.views.template.structuralPlan";
        return (
          <div
            data-testid="bim-plan-cut-section"
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 6,
              padding: 6,
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
            }}
          >
            <div style={{ fontSize: 10.5, textTransform: "uppercase", color: "var(--text-dim)" }}>
              {t("bim.views.planCutHeading")}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 11, color: "var(--text-dim)", whiteSpace: "nowrap" }}>
                {t("bim.views.templateLabel")}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Select
                  value=""
                  ariaLabel={t("bim.views.templateLabel")}
                  options={[
                    { value: "", label: t("bim.views.templateNone") },
                    ...BIM_VIEW_TEMPLATE_IDS.map((id) => ({ value: id, label: t(tplLabelKey(id)) })),
                  ]}
                  onChange={(val) => {
                    if (!val) return;
                    applyViewTemplate(active, val as BimViewTemplateId);
                    notifyBimState(drawing);
                    syncEmitted(drawing, state.model, "View Template");
                  }}
                />
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ fontSize: 10, color: "var(--text-dim)" }}>{t("bim.views.detailLabel")}</span>
                <Select
                  value={active.detailLevel}
                  ariaLabel={t("bim.views.detailLabel")}
                  options={DETAIL_LEVELS.map((dl) => ({
                    value: dl,
                    label: t(
                      dl === "coarse"
                        ? "bim.views.detail.coarse"
                        : dl === "medium"
                          ? "bim.views.detail.medium"
                          : "bim.views.detail.fine",
                    ),
                  }))}
                  onChange={(val) => {
                    active.detailLevel = val as DetailLevel;
                    notifyBimState(drawing);
                    syncEmitted(drawing, state.model, "Detail Level");
                  }}
                />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ fontSize: 10, color: "var(--text-dim)" }}>{t("bim.views.poche.viewLabel")}</span>
                <Select
                  value={active.pocheStyle ?? ""}
                  ariaLabel={t("bim.views.poche.viewLabel")}
                  options={[
                    { value: "", label: t("bim.views.poche.projectDefault") },
                    ...POCHE_STYLES.map((ps) => ({
                      value: ps,
                      label: t(
                        ps === "none"
                          ? "bim.views.poche.none"
                          : ps === "solid"
                            ? "bim.views.poche.solid"
                            : "bim.views.poche.hatch",
                      ),
                    })),
                  ]}
                  onChange={(val) => {
                    active.pocheStyle = val ? (val as PocheStyle) : undefined;
                    notifyBimState(drawing);
                    syncEmitted(drawing, state.model, "View Poche");
                  }}
                />
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 11, color: "var(--text-dim)", whiteSpace: "nowrap" }}>
                {t("bim.views.underlayLabel")}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Select
                  value={active.underlayLevelId ?? ""}
                  ariaLabel={t("bim.views.underlayLabel")}
                  options={[
                    { value: "", label: t("bim.views.underlayOff") },
                    ...levels
                      .filter((lv) => lv.id !== active.level)
                      .map((lv) => ({ value: lv.id, label: lv.name })),
                  ]}
                  onChange={(val) => {
                    active.underlayLevelId = val || undefined;
                    notifyBimState(drawing);
                    syncEmitted(drawing, state.model, "Trace Underlay");
                  }}
                />
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <span style={{ fontSize: 11, color: "var(--text-dim)", whiteSpace: "nowrap" }}>
                {t("bim.views.roomScheme.label")}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Select
                  value={active.roomColorScheme ?? "none"}
                  ariaLabel={t("bim.views.roomScheme.label")}
                  options={ROOM_COLOR_SCHEMES.map((sc) => ({
                    value: sc,
                    label: t(
                      sc === "none"
                        ? "bim.views.roomScheme.none"
                        : sc === "byName"
                          ? "bim.views.roomScheme.byName"
                          : sc === "byDepartment"
                            ? "bim.views.roomScheme.byDepartment"
                            : "bim.views.roomScheme.byArea",
                    ),
                  }))}
                  onChange={(val) => {
                    active.roomColorScheme = val as RoomColorScheme;
                    notifyBimState(drawing);
                    syncEmitted(drawing, state.model, "RoomColorScheme");
                  }}
                />
              </div>
              <button
                type="button"
                style={{ ...smallBtn, flexShrink: 0 }}
                disabled={(active.roomColorScheme ?? "none") === "none"}
                onClick={() => {
                  const sc = active.roomColorScheme ?? "none";
                  if (sc === "none") return;
                  const roomsRes = resolveRooms(state.model);
                  const entries = collectRoomLegendEntries(state.model, roomsRes.byId, sc);
                  const textH = paperToModel(2.5, { scale: active.scale });
                  const prev = [...drawing.modelSpace().all()].filter(
                    (e) => e.generatedBy === ROOM_LEGEND_OWNER,
                  );
                  const next = buildRoomLegendEntities(
                    entries,
                    { x: 0, y: -2000 },
                    textH,
                    drawing.activeLayer,
                    t("bim.views.roomScheme.legendTitle"),
                  );
                  historyFor(drawing).execute(
                    new ModifyEntitiesCommand(drawing, prev, next, t("bim.views.roomScheme.placeLegend")),
                  );
                }}
              >
                {t("bim.views.roomScheme.placeLegend")}
              </button>
            </div>
            <svg
              data-testid="bim-view-range-diagram"
              viewBox="0 0 180 76"
              style={{
                width: "100%",
                height: 76,
                borderRadius: 3,
                border: "1px solid var(--border)",
                background: "var(--bg)",
              }}
            >
              {/* Primary range band */}
              <rect
                x={28}
                y={Math.min(yTop, yBot)}
                width={124}
                height={Math.max(2, Math.abs(yBot - yTop))}
                fill="rgba(167, 139, 250, 0.16)"
              />
              {/* View depth band */}
              <rect
                x={28}
                y={Math.min(yBot, yDep)}
                width={124}
                height={Math.max(2, Math.abs(yDep - yBot))}
                fill="rgba(148, 163, 184, 0.18)"
              />
              {/* Floor slab datum */}
              <line x1={18} y1={yZero} x2={162} y2={yZero} stroke="currentColor" strokeOpacity={0.55} strokeWidth={2} />
              {/* Top / Bottom / Depth limits */}
              <line x1={28} y1={yTop} x2={152} y2={yTop} stroke="var(--text-dim)" strokeWidth={1} />
              <line x1={28} y1={yBot} x2={152} y2={yBot} stroke="var(--text-dim)" strokeWidth={1} strokeDasharray="3 2" />
              <line x1={28} y1={yDep} x2={152} y2={yDep} stroke="var(--text-dim)" strokeOpacity={0.6} strokeWidth={1} strokeDasharray="2 2" />
              {/* Cut plane */}
              <line x1={16} y1={yCut} x2={164} y2={yCut} stroke="var(--accent, #a78bfa)" strokeWidth={1.6} strokeDasharray="5 3" />
              <polygon points={`16,${yCut} 22,${yCut - 3} 22,${yCut + 3}`} fill="var(--accent, #a78bfa)" />
              <text x={156} y={Math.max(9, yTop + 3)} fontSize={7} fill="var(--text-dim)">{vr.topMm}</text>
              <text x={156} y={Math.max(9, Math.min(72, yCut + 3))} fontSize={7} fill="var(--accent, #a78bfa)">{vr.cutPlaneMm}</text>
              <text x={156} y={Math.max(9, Math.min(72, yBot + 3))} fontSize={7} fill="var(--text-dim)">{vr.bottomMm}</text>
              <text x={4} y={Math.max(9, Math.min(72, yDep + 3))} fontSize={7} fill="var(--text-dim)">{vr.viewDepthMm}</text>
            </svg>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
              {(
                [
                  ["topMm", "bim.views.rangeTop"],
                  ["cutPlaneMm", "bim.views.rangeCut"],
                  ["bottomMm", "bim.views.rangeBottom"],
                  ["viewDepthMm", "bim.views.rangeDepth"],
                ] as const
              ).map(([field, labelKey]) => (
                <label
                  key={field}
                  style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4, fontSize: 10.5, color: "var(--text-dim)" }}
                >
                  <span>{t(labelKey)}</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label={t(labelKey)}
                    defaultValue={String(vr[field])}
                    key={`${active.id}:${field}:${vr[field]}`}
                    onBlur={(e) => updateRange(field, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") updateRange(field, (e.target as HTMLInputElement).value);
                    }}
                    style={{
                      width: 56,
                      padding: "2px 4px",
                      borderRadius: 3,
                      border: "1px solid var(--border)",
                      background: "var(--bg)",
                      color: "var(--text)",
                      fontSize: 10.5,
                    }}
                  />
                </label>
              ))}
            </div>
            <div style={{ display: "flex", gap: 4, alignItems: "center", paddingTop: 4, borderTop: "1px solid var(--border)" }}>
              <button
                type="button"
                style={smallBtn}
                onClick={() => {
                  const selWalls = [...drawing.selected]
                    .map((id) => drawing.get(id))
                    .map((e) => (e ? elementOfEmitted(e) : null))
                    .filter((id): id is string => !!id && state.model.element(id)?.category === "wall");
                  if (selWalls.length) {
                    createWallOpeningChain(state.model, active.id, selWalls[0]!);
                  } else {
                    createGridChain(state.model, active.id);
                  }
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, "Chain Dim");
                }}
              >
                {t("bim.dim.chainBtn")}
              </button>
              <button
                type="button"
                style={smallBtn}
                onClick={() => {
                  const chains = state.model
                    .annotations(active.id)
                    .filter((a): a is Dimension => a.kind === "dimension" && !!a.chainId);
                  const lastChain = chains[chains.length - 1]?.chainId;
                  if (!lastChain) return;
                  const res = equalizeChain(state.model, active.id, lastChain);
                  if (!res.equalized) return;
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, "Equalize Chain");
                }}
              >
                {t("bim.dim.eqBtn")}
              </button>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Select
                  value={tagCategory}
                  ariaLabel={t("bim.tagAll.categoryLabel")}
                  options={[
                    { value: "all", label: t("bim.tagAll.cat.all") },
                    { value: "door", label: t("bim.tagAll.cat.door") },
                    { value: "window", label: t("bim.tagAll.cat.window") },
                    { value: "room", label: t("bim.tagAll.cat.room") },
                    { value: "wall", label: t("bim.tagAll.cat.wall") },
                    { value: "column", label: t("bim.tagAll.cat.column") },
                  ]}
                  onChange={setTagCategory}
                />
              </div>
              <button
                type="button"
                style={smallBtn}
                onClick={() => {
                  const cats = tagCategory === "all" ? undefined : [tagCategory as Category];
                  tagAllInView(state.model, active, cats);
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, "Tag All");
                }}
              >
                {t("bim.tagAll.btn")}
              </button>
            </div>
          </div>
        );
      })()}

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
          {t("bim.revisions.heading")} ({state.model.revisions().length})
        </span>
        <div style={{ display: "flex", gap: 4 }}>
          <button
            type="button"
            style={smallBtn}
            onClick={() => {
              const n = state.model.revisions().length + 1;
              state.model.addRevision({
                id: state.model.mint(),
                number: `R${n}`,
                date: new Date().toISOString().slice(0, 10),
                description: `Revision ${n}`,
                issuedBy: state.model.project.drawnBy || "",
                issued: false,
              });
              notifyBimState(drawing);
              syncEmitted(drawing, state.model, "Add Revision");
            }}
          >
            {t("bim.revisions.add")}
          </button>
          <button
            type="button"
            style={smallBtn}
            disabled={!state.model.revisions().some((r) => !r.issued)}
            onClick={() => {
              for (const r of state.model.revisions()) {
                if (!r.issued) state.model.issueRevision(r.id);
              }
              notifyBimState(drawing);
              syncEmitted(drawing, state.model, "Issue Revision");
            }}
          >
            {t("bim.revisions.issue")}
          </button>
        </div>
      </div>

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
      {sheets.length > 0 && (
        <button
          type="button"
          style={smallBtn}
          disabled={publishingSet}
          onClick={() => {
            setPublishingSet(true);
            setRedlineNotice(null);
            void publishSheetSet(
              drawing,
              state.model,
              sheets,
              state.issues,
              publishPoche ? { pocheOverride: publishPoche } : undefined,
            )
              .then((res) => {
                if (!res.pdf) {
                  setRedlineNotice({ kind: "err", message: res.refusal ?? t("bim.sheets.redlineFailed") });
                  return;
                }
                try {
                  const blob = new Blob([new Uint8Array(res.pdf)], { type: "application/pdf" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  const base = state.model.project.name || "SheetSet";
                  a.download = base + ".pdf";
                  a.click();
                  URL.revokeObjectURL(url);
                } catch {
                  // Headless/jsdom environments may omit createObjectURL
                }
                setRedlineNotice({
                  kind: "ok",
                  message: t("bim.sheets.publishSetDone", { count: String(res.bookmarkCount) }),
                });
              })
              .catch((err) => setRedlineNotice({ kind: "err", message: failureText(err) }))
              .finally(() => setPublishingSet(false));
          }}
        >
          {publishingSet ? t("bim.sheets.redlineSending") : t("bim.sheets.publishSet")}
        </button>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ fontSize: 11, color: "var(--text-dim)", whiteSpace: "nowrap" }}>
          {t("bim.views.poche.printLabel")}
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Select
            value={publishPoche}
            ariaLabel={t("bim.views.poche.printLabel")}
            options={[
              { value: "", label: t("bim.views.poche.viewDefault") },
              ...POCHE_STYLES.map((ps) => ({
                value: ps,
                label: t(
                  ps === "none"
                    ? "bim.views.poche.none"
                    : ps === "solid"
                      ? "bim.views.poche.solid"
                      : "bim.views.poche.hatch",
                ),
              })),
            ]}
            onChange={(val) => setPublishPoche(val as "" | PocheStyle)}
          />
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
      <div
        data-testid="bim-cd-section"
        style={{
          borderTop: "1px solid var(--border)",
          paddingTop: 8,
          marginTop: 4,
          display: "flex",
          flexDirection: "column",
          gap: 6,
          boxSizing: "border-box",
        }}
      >
        <div style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.4, color: "var(--accent)" }}>
          {t("bim.cd.heading")}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 4 }}>
          <button
            type="button"
            data-testid="bim-cd-new-callout"
            style={{ ...smallBtn, minWidth: 0 }}
            disabled={!active || (active.type !== "plan" && active.type !== "reflectedCeilingPlan")}
            onClick={() => {
              if (!active) return;
              const callout = createCalloutView(
                state.model,
                active,
                t("bim.callout.defaultName") + " " + String(views.filter((v) => v.type === "callout").length + 1),
                { minX: 0, minY: 0, maxX: 3000, maxY: 3000 },
              );
              state.model.setActiveView(callout.id);
              notifyBimState(drawing);
              syncEmitted(drawing, state.model, t("cmd.bim.callout.title"));
            }}
          >
            {t("bim.cd.callout")}
          </button>
          <button
            type="button"
            data-testid="bim-cd-opening-legend"
            style={{ ...smallBtn, minWidth: 0 }}
            onClick={() => {
              const prev = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === OPENING_LEGEND_OWNER);
              const next = emitDoorWindowLegend(state.model, { x: 0, y: -5000 });
              if (next.length > 0 || prev.length > 0) {
                historyFor(drawing).execute(
                  new ModifyEntitiesCommand(drawing, prev, next, t("bim.cd.openingLegend")),
                );
              }
            }}
          >
            {t("bim.cd.openingLegend")}
          </button>
          <button
            type="button"
            data-testid="bim-cd-wall-legend"
            style={{ ...smallBtn, minWidth: 0 }}
            onClick={() => {
              const prev = [...drawing.modelSpace().all()].filter((e) => e.generatedBy === WALL_LEGEND_OWNER);
              const next = emitWallAssemblyLegend(state.model, { x: 0, y: -9000 });
              if (next.length > 0 || prev.length > 0) {
                historyFor(drawing).execute(
                  new ModifyEntitiesCommand(drawing, prev, next, t("bim.cd.wallLegend")),
                );
              }
            }}
          >
            {t("bim.cd.wallLegend")}
          </button>
        </div>
      </div>

      <div
        data-testid="bim-phasing-section"
        style={{
          borderTop: "1px solid var(--border)",
          paddingTop: 8,
          marginTop: 4,
          display: "flex",
          flexDirection: "column",
          gap: 6,
          boxSizing: "border-box",
        }}
      >
        <div style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.4, color: "var(--accent)" }}>
          {t("bim.phasing.heading")}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", gap: 4 }}>
          <input
            type="text"
            value={newPhaseName}
            placeholder={t("bim.phasing.namePlaceholder")}
            aria-label={t("bim.phasing.namePlaceholder")}
            onChange={(e) => setNewPhaseName(e.target.value)}
            style={{
              minWidth: 0,
              boxSizing: "border-box",
              padding: "2px 6px",
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg)",
              color: "var(--text)",
              fontSize: 11,
            }}
          />
          <button
            type="button"
            data-testid="bim-phase-add"
            style={smallBtn}
            onClick={() => {
              const name = newPhaseName.trim() || t("bim.phasing.defaultName") + " " + String(phases.length + 1);
              const nextOrder = phases.length > 0 ? Math.max(...phases.map((p) => p.order)) + 1 : 0;
              state.model.addPhase({ id: state.model.mint(), name, order: nextOrder });
              setNewPhaseName("");
              notifyBimState(drawing);
              syncEmitted(drawing, state.model, t("bim.phasing.add"));
            }}
          >
            {t("bim.phasing.add")}
          </button>
        </div>
        {active && phases.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4 }}>
            <Select
              value={active.phaseId ?? ""}
              ariaLabel={t("bim.phasing.viewPhase")}
              options={[
                { value: "", label: t("bim.inspector.phaseNone") },
                ...phases.map((ph) => ({ value: ph.id, label: ph.name })),
              ]}
              onChange={(val) => {
                active.phaseId = val || undefined;
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, t("bim.phasing.viewPhase"));
              }}
            />
            <Select
              value={active.phaseFilterId ?? ""}
              ariaLabel={t("bim.phasing.phaseFilter")}
              options={[
                { value: "", label: t("bim.inspector.phaseNone") },
                ...phaseFilters.map((pf) => ({ value: pf.id, label: pf.name })),
              ]}
              onChange={(val) => {
                active.phaseFilterId = val || undefined;
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, t("bim.phasing.phaseFilter"));
              }}
            />
          </div>
        )}
      </div>

      <div
        data-testid="bim-options-section"
        style={{
          borderTop: "1px solid var(--border)",
          paddingTop: 8,
          marginTop: 4,
          display: "flex",
          flexDirection: "column",
          gap: 6,
          boxSizing: "border-box",
        }}
      >
        <div style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.4, color: "var(--accent)" }}>
          {t("bim.options.heading")}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", gap: 4 }}>
          <input
            type="text"
            value={newOptionSetName}
            placeholder={t("bim.options.setPlaceholder")}
            aria-label={t("bim.options.setPlaceholder")}
            onChange={(e) => setNewOptionSetName(e.target.value)}
            style={{
              minWidth: 0,
              boxSizing: "border-box",
              padding: "2px 6px",
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg)",
              color: "var(--text)",
              fontSize: 11,
            }}
          />
          <button
            type="button"
            data-testid="bim-option-set-add"
            style={smallBtn}
            onClick={() => {
              const name = newOptionSetName.trim() || t("bim.options.defaultSetName") + " " + String(optionSets.length + 1);
              const optAId = state.model.mint();
              const optBId = state.model.mint();
              state.model.addDesignOptionSet({
                id: state.model.mint(),
                name,
                primaryOptionId: optAId,
                options: [
                  { id: optAId, name: t("bim.options.optionA") },
                  { id: optBId, name: t("bim.options.optionB") },
                ],
              });
              setNewOptionSetName("");
              notifyBimState(drawing);
              syncEmitted(drawing, state.model, t("bim.options.addSet"));
            }}
          >
            {t("bim.options.addSet")}
          </button>
        </div>
        {optionSets.map((set) => {
          const activeOpt = state.model.activeDesignOption(set.id) ?? set.primaryOptionId;
          return (
            <div
              key={set.id}
              data-testid={`bim-option-set-${set.id}`}
              style={{
                padding: "4px 6px",
                borderRadius: 3,
                border: "1px solid var(--border)",
                background: "var(--bg)",
                display: "flex",
                flexDirection: "column",
                gap: 4,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4 }}>
                <span style={{ fontWeight: 600, fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {set.name}
                </span>
                <button
                  type="button"
                  data-testid={`bim-option-accept-${set.id}`}
                  style={smallBtn}
                  onClick={() => {
                    state.model.acceptPrimaryDesignOption(set.id);
                    notifyBimState(drawing);
                    syncEmitted(drawing, state.model, t("bim.options.acceptPrimary"));
                  }}
                >
                  {t("bim.options.acceptPrimary")}
                </button>
              </div>
              <Select
                value={activeOpt}
                ariaLabel={set.name}
                options={set.options.map((opt) => ({
                  value: opt.id,
                  label: opt.id === set.primaryOptionId ? opt.name + " (" + t("bim.options.primaryTag") + ")" : opt.name,
                }))}
                onChange={(val) => {
                  state.model.setActiveDesignOption(set.id, val);
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, t("bim.options.heading"));
                }}
              />
            </div>
          );
        })}
      </div>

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
          showRevisionSchedule: true,
          revisions: state.model.revisions().map((r) => ({
            number: r.number,
            date: r.date,
            description: r.description,
            issuedBy: r.issuedBy,
          })),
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
        blockDefinitions={drawing.blocks().map((b) => ({ id: b.id, name: b.name }))}
        onApplyBlock={(blockId) => {
          const prev = [...drawing.all()].filter((e) => e.generatedBy === TITLEBLOCK_GENERATED_BY);
          const ref: Entity = {
            id: `tb:blk:${blockId}`,
            layerId: drawing.activeLayer,
            ...DEFAULT_APPEARANCE,
            ...makeBlockRefFields(blockId, { x: 0, y: 0 }),
            generatedBy: TITLEBLOCK_GENERATED_BY,
          };
          historyFor(drawing).execute(
            new ModifyEntitiesCommand(drawing, prev, [ref], t("titleblock.applied")),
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
