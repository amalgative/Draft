import { useEffect, useState } from "react";
import { t } from "../../i18n/t";
import { failureText } from "../../failureText";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import {
  getLightingState,
  updateLightingState,
  type LightingRigState,
} from "../../engine/render3d/lightingRig";
import { executeRedlinePublish } from "../../commands/layout/publishRedlineCommand";
import { bus } from "../../ipc/bus";
import { useSettingsStore } from "../../state/settingsStore";
import { setDocumentMode, unitsOf } from "../../state/documents";
import { syncBimModelToRenderStudio } from "../render/bimRenderPrep";
import {
  bimScaleOptions,
  displayNumberToMm,
  formatBimLength,
  formatBimScale,
  isImperialUnit,
  mmToDisplayNumber,
  replaceUnitParen,
} from "../../commands/file/newBimOptions";
import { Select } from "../../ui/common/Select";
import { syncEmitted } from "../element/sync";
import { updateLevelElevation } from "../element/directEdit";
import { setViewUnderlayLevel } from "../element/multiStorey";
import {
  applyCustomViewTemplate,
  applyTemplateToViews,
  applyViewTemplate,
  BIM_VIEW_TEMPLATE_IDS,
  captureViewTemplate,
  DEFAULT_PLAN_VIEW_RANGE,
  DEFAULT_RCP_VIEW_RANGE,
  DETAIL_LEVELS,
  FILTER_OPERATORS,
  makeView,
  paperToModel,
  POCHE_STYLES,
  ROOM_COLOR_SCHEMES,
  VIEW_ORIENTATIONS,
  type BimViewTemplateId,
  type DetailLevel,
  type FilterOperator,
  type PocheStyle,
  type RoomColorScheme,
  type ViewOrientation,
  type ViewRange,
} from "../views/view";
import { DEFAULT_SHARED_COORDINATES } from "../element/coordinates";
import { LINK_DISCIPLINES, type LinkDiscipline } from "../element/federation";
import { sheetsCitingRevision } from "../views/revision";
import {
  buildRoomLegendEntities,
  collectRoomLegendEntries,
  ROOM_LEGEND_OWNER,
} from "../views/roomScheme";
import { resolveRooms } from "../element/room";
import { sectionBoxForBimView } from "../element/bim3dGrips";
import { DETAIL_COMPONENTS, placeDetailComponentInView } from "../views/detailComponentLibrary";
import { publishSheet, publishSheetSet } from "../views/publish";
import { exportBimSheetSetToCad } from "../views/sheetExport";
import { openSheetInWorkspaceTab } from "../state/sheetTabSession";
import { createGridChain, createWallOpeningChain, equalizeChain, tagAllInView } from "../views/dimTools";
import { autoDimensionAllWallsInView, generateCdSheetSet } from "../views/cdAutomation";
import { createCalloutView, createInteriorElevationSet } from "../views/cdMarkers";
import { createDetailCalloutAndPlaceOnSheet } from "../views/detailCalloutFlow";
import {
  emitDoorWindowLegend,
  emitWallAssemblyLegend,
  OPENING_LEGEND_OWNER,
  WALL_LEGEND_OWNER,
} from "../views/legends";
import { generateStructuralFramingPlan } from "../views/framingPlan";
import { buildSubmittalPackageZip } from "../io/submittalPackage";
import { elementOfEmitted } from "../element/solve";
import {
  ARCHITECTURAL_ASSEMBLY_PRESETS,
  insertAssemblyPreset,
  type AssemblyPresetId,
} from "../element/assemblyPresets";
import type { Category } from "../element/category";
import {
  DETAIL_OVERLAY_PATTERNS,
  type DetailOverlayAnnotation,
  type DetailOverlayKind,
  type DetailOverlayPattern,
  type Dimension,
} from "../views/annotation";
import {
  makeDetailOverlayCommand,
  updateDetailOverlay,
} from "../commands/detailOverlayCommands";
import { nextViewportPlacement } from "../views/sheetComposer";
import { makeBlockRefFields } from "../../engine/scene/block";
import { DEFAULT_APPEARANCE, entityBounds, type Entity } from "../../engine/scene/entity";
import {
  alreadyPlaced,
  bimSheetSizeForUnits,
  makeSheet,
  SHEET_SIZES,
  sheetSizeLabel,
  TITLEBLOCK_FIELDS,
  type Titleblock,
} from "../views/sheet";
import { getBimState, notifyBimState, subscribeBimState } from "../state/bimDocumentStore";
import { TitleblockEditorModal } from "../../ui/panels/TitleblockEditorModal";
import { ViewTemplateEditorModal } from "./ViewTemplateEditorModal";
import {
  buildTitleblockEntities,
  TITLEBLOCK_GENERATED_BY,
  type TitleblockConfig,
} from "../../engine/scene/titleblockBuilder";
import { historyFor } from "../../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";

export function BimViewsPanel({ drawing, session }: { drawing: Drawing; session?: CommandSession }) {
  useLanguage();
  useSettingsStore((s) => s.units.baseUnit);
  const baseUnit = unitsOf(drawing).baseUnit;
  const imperial = isImperialUnit(baseUnit);
  const [, bump] = useState(0);
  const [cutLevelId, setCutLevelId] = useState<string>("");
  const [cutHeightText, setCutHeightText] = useState<string>(() => (imperial ? "4" : "1200"));
  const [rig, setRig] = useState<LightingRigState>(() => getLightingState());
  const [planroomCode, setPlanroomCode] = useState<string>("");
  const [publishingSheetId, setPublishingSheetId] = useState<string | null>(null);
  const [redlineNotice, setRedlineNotice] = useState<{ kind: "ok" | "err"; message: string } | null>(null);
  const [tbOpen, setTbOpen] = useState(false);
  const [publishPoche, setPublishPoche] = useState<"" | PocheStyle>("");
  const [tagCategory, setTagCategory] = useState<string>("all");
  const [dragSheetId, setDragSheetId] = useState<string | null>(null);
  const [dragOverSheetId, setDragOverSheetId] = useState<string | null>(null);
  const [publishingSet, setPublishingSet] = useState(false);
  const [presetId, setPresetId] = useState<AssemblyPresetId>("ext-insulated-masonry");
  const [presetNotice, setPresetNotice] = useState<string | null>(null);
  const [newPhaseName, setNewPhaseName] = useState<string>("");
  const [newOptionSetName, setNewOptionSetName] = useState<string>("");
  const [tplName, setTplName] = useState<string>("");
  const [tplModalOpen, setTplModalOpen] = useState<boolean>(false);
  const [ruleParam, setRuleParam] = useState<string>("fireRating");
  const [ruleOp, setRuleOp] = useState<FilterOperator>("equals");
  const [ruleVal, setRuleVal] = useState<string>("2 hr");
  const [ruleColor, setRuleColor] = useState<string>("#ef4444");
  const [linkName, setLinkName] = useState<string>("");
  const [linkDisc, setLinkDisc] = useState<LinkDiscipline>("structural");
  const [renamingViewId, setRenamingViewId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>("");
  const [onlyUnplacedViews, setOnlyUnplacedViews] = useState<boolean>(false);
  const [insulWidthMm, setInsulWidthMm] = useState<string>(() => (imperial ? "5.5" : "120"));
  const [regionPattern, setRegionPattern] = useState<DetailOverlayPattern>("hatch");
  const [detailCompId, setDetailCompId] = useState<string>(DETAIL_COMPONENTS[0]?.id ?? "");

  useEffect(() => {
    setCutHeightText(imperial ? "4" : "1200");
    setInsulWidthMm(imperial ? "5.5" : "120");
  }, [imperial]);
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
    const heightMm = Number.isFinite(parsed)
      ? displayNumberToMm(parsed, imperial ? "ft" : "mm")
      : 1200;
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
      const defSz = bimSheetSizeForUnits(imperial);
      const tbDef: Titleblock = {
        id: state.model.mint(),
        name: sheetSizeLabel(defSz),
        size: defSz,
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
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
        <button
          type="button"
          style={{ ...actionBtn, flex: "1 1 auto", whiteSpace: "nowrap" }}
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
          style={{ ...actionBtn, flex: "1 1 auto", whiteSpace: "nowrap" }}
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
          style={{ ...actionBtn, flex: "1 1 auto", whiteSpace: "nowrap" }}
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
        <button
          type="button"
          data-testid="bim-views-framing-plan"
          style={{ ...actionBtn, flex: "1 1 auto", whiteSpace: "nowrap" }}
          onClick={() => {
            const level = state.model.activeLevel() ?? state.model.levels()[0];
            if (!level) return;
            const res = generateStructuralFramingPlan(state.model, level.id);
            if (!res) return;
            state.model.setActiveView(res.view.id);
            notifyBimState(drawing);
            syncEmitted(drawing, state.model, "FramingPlan");
          }}
        >
          {t("bim.views.newFramingPlan")}
        </button>
        <button
          type="button"
          data-testid="bim-views-project-setup-btn"
          style={{ ...actionBtn, flex: "1 1 auto", whiteSpace: "nowrap" }}
          onClick={() => bus.emit("dialog:bimProjectSetup", undefined)}
        >
          {t("bim.wizard.openBtn")}
        </button>
        <button
          type="button"
          data-testid="bim-views-edit-types-btn"
          style={{ ...actionBtn, flex: "1 1 auto", whiteSpace: "nowrap" }}
          onClick={() => bus.emit("dialog:bimAssembly", undefined)}
        >
          {t("bim.placement.editTypes")}
        </button>
        <button
          type="button"
          data-testid="bim-view-templates-edit-modal"
          style={{ ...actionBtn, flex: "1 1 auto", whiteSpace: "nowrap" }}
          onClick={() => setTplModalOpen(true)}
        >
          {t("bim.viewTemplates.editBtn")}
        </button>
        <button
          type="button"
          data-testid="bim-views-levels-btn"
          style={{ ...actionBtn, flex: "1 1 auto", whiteSpace: "nowrap" }}
          onClick={() => bus.emit("dialog:bimLevels", undefined)}
        >
          {t("bim.levelsModal.title")}
        </button>
        <button
          type="button"
          data-testid="bim-views-create-view-btn"
          style={{ ...actionBtn, flex: "1 1 auto", whiteSpace: "nowrap" }}
          onClick={() => bus.emit("dialog:bimCreateView", { kind: "plan" })}
        >
          {t("bim.createViewModal.title")}
        </button>
        <button
          type="button"
          data-testid="bim-views-phasing-btn"
          style={{ ...actionBtn, flex: "1 1 auto", whiteSpace: "nowrap" }}
          onClick={() => bus.emit("dialog:bimPhasing", undefined)}
        >
          {t("bim.phasingModal.title")}
        </button>
        <button
          type="button"
          data-testid="bim-views-export-btn"
          style={{ ...actionBtn, flex: "1 1 auto", whiteSpace: "nowrap" }}
          onClick={() => bus.emit("dialog:bimExport", { tab: "publish" })}
        >
          {t("bim.exportModal.title")}
        </button>
      </div>

      {/* Quick Underlay Ghost Level picker for active Plan views */}
      {(() => {
        const curPlan = state.model.activeView();
        if (!curPlan || curPlan.type !== "plan" || state.model.levels().length <= 1) return null;
        return (
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: 11, color: "var(--text-dim)", whiteSpace: "nowrap" }}>
              {t("bim.views.underlayLabel")}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Select
                value={curPlan.underlayLevelId ?? ""}
                ariaLabel={t("bim.views.underlayLabel")}
                options={[
                  { value: "", label: t("bim.views.underlayNone") },
                  ...state.model
                    .levels()
                    .filter((l) => l.id !== curPlan.level)
                    .map((l) => ({ value: l.id, label: l.name })),
                ]}
                onChange={(val) => {
                  setViewUnderlayLevel(state.model, curPlan.id, val || null);
                  syncEmitted(drawing, state.model, t("bim.views.underlayLabel"));
                }}
              />
            </div>
          </div>
        );
      })()}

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
          <span style={{ fontSize: 10, color: "var(--text-dim)" }}>{imperial ? "ft" : "mm"}</span>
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
            data-testid="bim-3d-cut-active-view"
            style={{ ...smallBtn, flexShrink: 0 }}
            disabled={!active}
            onClick={() => {
              if (!active) return;
              let minX = Infinity;
              let minY = Infinity;
              let maxX = -Infinity;
              let maxY = -Infinity;
              let minZ = 0;
              let maxZ = 4000;
              for (const ent of drawing.modelSpace().all()) {
                const b = entityBounds(ent);
                if (!b) continue;
                if (b.minX < minX) minX = b.minX;
                if (b.minY < minY) minY = b.minY;
                if (b.maxX > maxX) maxX = b.maxX;
                if (b.maxY > maxY) maxY = b.maxY;
                if (ent.type === "solid") {
                  const z0 = ent.elevation ?? 0;
                  const h = "height" in ent.primitive && typeof ent.primitive.height === "number" ? ent.primitive.height : 3000;
                  if (z0 < minZ) minZ = z0;
                  if (z0 + h > maxZ) maxZ = z0 + h;
                }
              }
              if (!Number.isFinite(minX)) {
                minX = -5000;
                maxX = 5000;
                minY = -5000;
                maxY = 5000;
              }
              const box = sectionBoxForBimView(state.model, active, {
                minX,
                minY,
                minZ,
                maxX,
                maxY,
                maxZ,
              });
              updateLightingState({ sectionBox: box });
            }}
          >
            {t("bim.views.cut3dActiveView")}
          </button>
          <button
            type="button"
            style={{ ...smallBtn, flexShrink: 0 }}
            disabled={!rig.clipPlane.enabled && !rig.sectionBox.enabled && !cutLevelId}
            onClick={() => {
              setCutLevelId("");
              updateLightingState({
                clipPlane: { enabled: false },
                sectionBox: { enabled: false },
              });
            }}
          >
            {t("bim.views.levelCutClear")}
          </button>
          <button
            type="button"
            data-testid="bim-send-to-render-studio"
            style={{ ...smallBtn, flexShrink: 0 }}
            onClick={() => {
              syncBimModelToRenderStudio(drawing, state.model, {
                activeView: active,
                applySectionBox: Boolean(active),
                applyInteriorRig: true,
              });
              setDocumentMode(drawing, "render");
              bus.emit("pane:mode", { documentId: drawing.id, mode: "render" });
            }}
          >
            {t("bim.views.sendToRenderStudio")}
          </button>
        </div>
      </div>

      {/* Inline Level Elevations (BIM 3.0 Phase A) */}
      {levels.length > 0 && (
        <div
          data-testid="bim-levels-section"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 4,
            padding: 6,
            borderRadius: 4,
            border: "1px solid var(--border)",
            background: "var(--bg-panel)",
          }}
        >
          <div style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)", textTransform: "uppercase" }}>
            {t("bim.views.levelsHeading") + " (" + (imperial ? "ft" : "mm") + ")"}
          </div>
          {levels.map((lv) => {
            const levelName = lv.name;
            const unitKey = imperial ? "ft" : "mm";
            const dispElev = mmToDisplayNumber(lv.elevation, unitKey);
            const commitElev = (raw: string) => {
              const parsed = Number(raw);
              if (!Number.isFinite(parsed)) return;
              const nextElevMm = displayNumberToMm(parsed, unitKey);
              if (Math.abs(nextElevMm - lv.elevation) <= 0.01) return;
              const res = updateLevelElevation(state.model, lv.id, nextElevMm);
              if (res.ok) {
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, t("bim.views.levelsHeading"));
              }
            };
            return (
              <div
                key={lv.id}
                data-testid={`bim-level-row-${lv.id}`}
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(0, 1fr) 76px",
                  gap: 4,
                  alignItems: "center",
                  fontSize: 11,
                }}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {levelName}
                </span>
                <input
                  type="number"
                  aria-label={t("bim.views.levelElevation", { name: levelName })}
                  data-testid={`bim-level-elev-${lv.id}`}
                  defaultValue={String(dispElev)}
                  key={`${lv.id}:${lv.elevation}:${unitKey}`}
                  style={{
                    minWidth: 0,
                    width: "100%",
                    boxSizing: "border-box",
                    padding: "2px 4px",
                    borderRadius: 3,
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    color: "var(--text)",
                    fontSize: 11,
                    fontVariantNumeric: "tabular-nums",
                  }}
                  onBlur={(e) => commitElev(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      commitElev(e.currentTarget.value);
                    }
                  }}
                />
              </div>
            );
          })}
        </div>
      )}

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
              options={bimScaleOptions(baseUnit, active.scale).map((o) => ({
                value: String(o.denominator),
                label: o.label,
              }))}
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

      {/* Section Cut-Line Nudge / Flip */}
      {active && active.type === "section" && (() => {
        const nudgeMm = imperial ? 304.8 : 250;
        const nudgeMinusLabel = imperial ? "-1'" : "-250";
        const nudgePlusLabel = imperial ? "+1'" : "+250";
        return (
        <div
          data-testid="bim-views-section-controls"
          style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}
        >
          <span style={{ fontSize: 11, color: "var(--text-dim)", marginRight: "auto" }}>
            {t("bim.views.sectionNudge")}
          </span>
          <button
            type="button"
            data-testid="bim-views-section-nudge-minus"
            style={{ ...actionBtn, flex: "0 0 auto" }}
            onClick={() => {
              const cut = active.sectionCut ?? { start: { x: 0, y: 0 }, end: { x: 6000, y: 0 }, flip: false };
              const dx = cut.end.x - cut.start.x;
              const dy = cut.end.y - cut.start.y;
              const len = Math.hypot(dx, dy) || 1;
              const nx = -dy / len;
              const ny = dx / len;
              active.sectionCut = {
                start: { x: cut.start.x - nx * nudgeMm, y: cut.start.y - ny * nudgeMm },
                end: { x: cut.end.x - nx * nudgeMm, y: cut.end.y - ny * nudgeMm },
                flip: cut.flip,
              };
              notifyBimState(drawing);
              syncEmitted(drawing, state.model, "SectionNudge");
            }}
          >
            {nudgeMinusLabel}
          </button>
          <button
            type="button"
            data-testid="bim-views-section-nudge-plus"
            style={{ ...actionBtn, flex: "0 0 auto" }}
            onClick={() => {
              const cut = active.sectionCut ?? { start: { x: 0, y: 0 }, end: { x: 6000, y: 0 }, flip: false };
              const dx = cut.end.x - cut.start.x;
              const dy = cut.end.y - cut.start.y;
              const len = Math.hypot(dx, dy) || 1;
              const nx = -dy / len;
              const ny = dx / len;
              active.sectionCut = {
                start: { x: cut.start.x + nx * nudgeMm, y: cut.start.y + ny * nudgeMm },
                end: { x: cut.end.x + nx * nudgeMm, y: cut.end.y + ny * nudgeMm },
                flip: cut.flip,
              };
              notifyBimState(drawing);
              syncEmitted(drawing, state.model, "SectionNudge");
            }}
          >
            {nudgePlusLabel}
          </button>
          <button
            type="button"
            data-testid="bim-views-section-flip"
            style={{ ...actionBtn, flex: "0 0 auto" }}
            onClick={() => {
              const cut = active.sectionCut ?? { start: { x: 0, y: 0 }, end: { x: 6000, y: 0 }, flip: false };
              active.sectionCut = { ...cut, flip: !cut.flip };
              notifyBimState(drawing);
              syncEmitted(drawing, state.model, "SectionFlip");
            }}
          >
            {t("bim.views.sectionFlip")}
          </button>
        </div>
        );
      })()}

      {/* Elevation Facing Switcher */}
      {active && active.type === "elevation" && (
        <div
          data-testid="bim-views-elev-controls"
          style={{ display: "flex", alignItems: "center", gap: 4 }}
        >
          <span style={{ fontSize: 11, color: "var(--text-dim)", marginRight: "auto" }}>
            {t("bim.views.elevDirection")}
          </span>
          {(["north", "south", "east", "west"] as const).map((dir) => (
            <button
              key={dir}
              type="button"
              data-testid={`bim-views-elev-dir-${dir}`}
              aria-pressed={active.elevationDirection === dir}
              style={{
                ...actionBtn,
                flex: "0 0 auto",
                minWidth: 26,
                borderColor: active.elevationDirection === dir ? "var(--accent)" : undefined,
                color: active.elevationDirection === dir ? "var(--accent)" : undefined,
              }}
              onClick={() => {
                active.elevationDirection = dir;
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, "ElevationDir");
              }}
            >
              {dir[0]!.toUpperCase()}
            </button>
          ))}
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
        const rangeUnit = imperial ? "ft" : "mm";
        const updateRange = (key: keyof ViewRange, raw: string) => {
          const parsed = Number(raw.trim());
          if (!Number.isFinite(parsed)) return;
          active.viewRange = { ...vr, [key]: displayNumberToMm(parsed, rangeUnit) };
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
                    ...state.model.viewTemplates().map((tpl) => ({
                      value: "custom:" + tpl.id,
                      label: tpl.name,
                    })),
                  ]}
                  onChange={(val) => {
                    if (!val) return;
                    if (val.startsWith("custom:")) {
                      const customTpl = state.model.viewTemplate(val.slice("custom:".length));
                      if (customTpl) applyCustomViewTemplate(active, customTpl);
                    } else {
                      applyViewTemplate(active, val as BimViewTemplateId);
                    }
                    notifyBimState(drawing);
                    syncEmitted(drawing, state.model, "View Template");
                  }}
                />
              </div>
            </div>
            <div style={{ display: "flex", gap: 4 }}>
              <input
                type="text"
                value={tplName}
                placeholder={t("bim.viewTemplates.namePlaceholder")}
                onChange={(e) => setTplName(e.target.value)}
                style={{ flex: 1, minWidth: 0, padding: "2px 4px", borderRadius: 3, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", fontSize: 10.5 }}
              />
              <button
                type="button"
                data-testid="bim-view-template-save"
                style={{ ...smallBtn, flexShrink: 0 }}
                onClick={() => {
                  const name = tplName.trim() || active.name;
                  const tpl = captureViewTemplate(
                    state.model.mint(),
                    name,
                    active,
                    state.model.project.cutPocheDefault,
                  );
                  state.model.addViewTemplate(tpl);
                  setTplName("");
                  notifyBimState(drawing);
                }}
              >
                {t("bim.viewTemplates.save")}
              </button>
              <button
                type="button"
                data-testid="bim-view-template-apply-all"
                style={{ ...smallBtn, flexShrink: 0 }}
                onClick={() => {
                  const saved = state.model.viewTemplates();
                  const tpl =
                    saved[saved.length - 1] ??
                    captureViewTemplate(
                      state.model.mint(),
                      active.name,
                      active,
                      state.model.project.cutPocheDefault,
                    );
                  const count = applyTemplateToViews(state.model.views(), tpl);
                  setPresetNotice(t("bim.viewTemplates.applied", { count }));
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, t("bim.views.templateLabel"));
                }}
              >
                {t("bim.viewTemplates.applyAll")}
              </button>
              <button
                type="button"
                data-testid="bim-view-templates-edit-plan"
                style={{ ...smallBtn, flexShrink: 0 }}
                onClick={() => setTplModalOpen(true)}
              >
                {t("bim.viewTemplates.editBtn")}
              </button>
            </div>
            <div
              data-testid="bim-rule-filters-section"
              style={{ display: "flex", flexDirection: "column", gap: 4, paddingTop: 4, borderTop: "1px solid var(--border)" }}
            >
              <div style={{ fontSize: 10, textTransform: "uppercase", color: "var(--text-dim)" }}>
                {t("bim.ruleFilters.heading")}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto minmax(0, 1fr) auto auto", gap: 3, alignItems: "center" }}>
                <input
                  type="text"
                  value={ruleParam}
                  placeholder={t("bim.ruleFilters.paramPlaceholder")}
                  onChange={(e) => setRuleParam(e.target.value)}
                  style={{ minWidth: 0, padding: "2px 4px", borderRadius: 3, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", fontSize: 10.5 }}
                />
                <Select
                  value={ruleOp}
                  ariaLabel={t("bim.ruleFilters.heading")}
                  options={FILTER_OPERATORS.map((op) => ({ value: op, label: op }))}
                  onChange={(v) => setRuleOp(v as FilterOperator)}
                />
                <input
                  type="text"
                  value={ruleVal}
                  placeholder={t("bim.ruleFilters.valuePlaceholder")}
                  onChange={(e) => setRuleVal(e.target.value)}
                  style={{ minWidth: 0, padding: "2px 4px", borderRadius: 3, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", fontSize: 10.5 }}
                />
                <input
                  type="color"
                  value={ruleColor}
                  onChange={(e) => setRuleColor(e.target.value)}
                  style={{ width: 22, height: 22, padding: 0, border: "1px solid var(--border)", background: "transparent" }}
                />
                <button
                  type="button"
                  data-testid="bim-rule-filter-add"
                  style={{ ...smallBtn, flexShrink: 0 }}
                  onClick={() => {
                    const param = ruleParam.trim();
                    if (!param) return;
                    const fid = state.model.mint();
                    state.model.addFilter({
                      id: fid,
                      name: [param, ruleOp, ruleVal].join(" "),
                      categories: [],
                      typeIds: [],
                      rules: [{ parameter: param, operator: ruleOp, value: ruleVal }],
                      matchMode: "all",
                      hide: false,
                    });
                    active.overrides = [
                      ...active.overrides,
                      { target: { kind: "filter", filterId: fid }, lineColor: ruleColor },
                    ];
                    notifyBimState(drawing);
                    syncEmitted(drawing, state.model, t("bim.ruleFilters.heading"));
                  }}
                >
                  {t("bim.ruleFilters.add")}
                </button>
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 4 }}>
              {(["elevation", "coordinate", "slope"] as const).map((sk) => (
                <button
                  key={sk}
                  type="button"
                  data-testid={"bim-spot-add-" + sk}
                  style={{ ...smallBtn, fontSize: 10 }}
                  onClick={() => {
                    state.model.addAnnotation({
                      kind: "spot",
                      id: state.model.mint(),
                      viewId: active.id,
                      spotKind: sk,
                      at: { x: 0, y: 0 },
                    });
                    notifyBimState(drawing);
                    syncEmitted(drawing, state.model, sk);
                  }}
                >
                  {t(
                    sk === "elevation"
                      ? "bim.spot.elevation"
                      : sk === "coordinate"
                        ? "bim.spot.coordinate"
                        : "bim.spot.slope",
                  )}
                </button>
              ))}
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
            {(active.type === "plan" || active.type === "reflectedCeilingPlan") &&
              state.model.elementsOfCategory("room").some((r) => !active.level || r.level === active.level) && (
                <button
                  type="button"
                  data-testid="bim-views-interior-elevs"
                  style={{ ...smallBtn, width: "100%" }}
                  onClick={() => {
                    const levelRooms = state.model
                      .elementsOfCategory("room")
                      .filter((r) => !active.level || r.level === active.level);
                    for (const room of levelRooms) {
                      createInteriorElevationSet(state.model, room, active);
                    }
                    notifyBimState(drawing);
                    syncEmitted(drawing, state.model, t("bim.interiorElev.create"));
                  }}
                >
                  {t("bim.interiorElev.create")}
                </button>
              )}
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
              <text x={176} y={Math.max(9, yTop + 3)} textAnchor="end" fontSize={7} fill="var(--text-dim)">
                {imperial ? formatBimLength(vr.topMm, baseUnit) : vr.topMm}
              </text>
              <text x={176} y={Math.max(9, Math.min(72, yCut + 3))} textAnchor="end" fontSize={7} fill="var(--accent, #a78bfa)">
                {imperial ? formatBimLength(vr.cutPlaneMm, baseUnit) : vr.cutPlaneMm}
              </text>
              <text x={176} y={Math.max(9, Math.min(72, yBot + 3))} textAnchor="end" fontSize={7} fill="var(--text-dim)">
                {imperial ? formatBimLength(vr.bottomMm, baseUnit) : vr.bottomMm}
              </text>
              <text x={4} y={Math.max(9, Math.min(72, yDep + 3))} fontSize={7} fill="var(--text-dim)">
                {imperial ? formatBimLength(vr.viewDepthMm, baseUnit) : vr.viewDepthMm}
              </text>
            </svg>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
              {(
                [
                  ["topMm", "bim.views.rangeTop"],
                  ["cutPlaneMm", "bim.views.rangeCut"],
                  ["bottomMm", "bim.views.rangeBottom"],
                  ["viewDepthMm", "bim.views.rangeDepth"],
                ] as const
              ).map(([field, labelKey]) => {
                const shown = mmToDisplayNumber(vr[field], rangeUnit);
                return (
                  <label
                    key={field}
                    style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 3, fontSize: 10.5, color: "var(--text-dim)" }}
                  >
                    <span>{t(labelKey)}</span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
                      <input
                        type="text"
                        inputMode="decimal"
                        data-testid={`bim-view-range-${field}`}
                        aria-label={t(labelKey)}
                        defaultValue={String(shown)}
                        key={`${active.id}:${field}:${rangeUnit}:${shown}`}
                        onBlur={(e) => updateRange(field, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") updateRange(field, (e.target as HTMLInputElement).value);
                        }}
                        style={{
                          width: 48,
                          padding: "2px 4px",
                          borderRadius: 3,
                          border: "1px solid var(--border)",
                          background: "var(--bg)",
                          color: "var(--text)",
                          fontSize: 10.5,
                        }}
                      />
                      <span style={{ fontSize: 9.5, color: "var(--text-dim)" }}>{rangeUnit}</span>
                    </span>
                  </label>
                );
              })}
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
                data-testid="bim-auto-dim-walls"
                onClick={() => {
                  const res = autoDimensionAllWallsInView(state.model, active.id);
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, "Auto-Dim Walls");
                  setPresetNotice(
                    t("bim.cd.autoDimDone", {
                      chains: String(res.wallChains + res.gridChains),
                      dims: String(res.dimsAdded),
                    }),
                  );
                }}
              >
                {t("bim.cd.autoDimWalls")}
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
            {(() => {
              const detailOverlays = state.model
                .annotations(active.id)
                .filter((a): a is DetailOverlayAnnotation => a.kind === "detail");
              const insertOverlay = (detailKind: DetailOverlayKind) => {
                const selectedBounds = [...drawing.selected]
                  .map((id) => drawing.get(id))
                  .filter((e): e is NonNullable<typeof e> => Boolean(e))
                  .map((e) => entityBounds(e));
                let cx = 2000;
                let cy = 2000;
                let span = 2400;
                if (selectedBounds.length > 0) {
                  let minX = Infinity;
                  let minY = Infinity;
                  let maxX = -Infinity;
                  let maxY = -Infinity;
                  for (const b of selectedBounds) {
                    if (!b) continue;
                    if (b.minX < minX) minX = b.minX;
                    if (b.minY < minY) minY = b.minY;
                    if (b.maxX > maxX) maxX = b.maxX;
                    if (b.maxY > maxY) maxY = b.maxY;
                  }
                  cx = (minX + maxX) * 0.5;
                  cy = (minY + maxY) * 0.5;
                  span = Math.max(800, Math.min(4000, Math.hypot(maxX - minX, maxY - minY) * 0.6));
                }
                const half = span * 0.5;
                const points =
                  detailKind === "filledRegion"
                    ? [
                        { x: cx - half * 0.6, y: cy - half * 0.4 },
                        { x: cx + half * 0.6, y: cy + half * 0.4 },
                      ]
                    : detailKind === "calloutNote"
                      ? [
                          { x: cx - half * 0.3, y: cy - half * 0.1 },
                          { x: cx + half * 0.45, y: cy + half * 0.35 },
                        ]
                      : [
                          { x: cx - half, y: cy },
                          { x: cx + half, y: cy },
                        ];
                const battUnit = imperial ? "in" : "mm";
                const resolvedInsulWidthMm = () =>
                  Math.max(
                    10,
                    displayNumberToMm(Number(insulWidthMm) || (imperial ? 5.5 : 120), battUnit),
                  );
                const overlay: DetailOverlayAnnotation = {
                  kind: "detail",
                  id: state.model.mint(),
                  viewId: active.id,
                  detailKind,
                  points,
                  ...(detailKind === "insulation" ? { widthMm: resolvedInsulWidthMm() } : {}),
                  ...(detailKind === "filledRegion" ? { pattern: regionPattern } : {}),
                  ...(detailKind === "calloutNote" ? { label: t("bim.detail.defaultNote") } : {}),
                };
                state.model.addAnnotation(overlay);
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, "AddOverlay");
              };
              const battUnit = imperial ? "in" : "mm";
              const resolvedInsulWidthMm = () =>
                Math.max(
                  10,
                  displayNumberToMm(Number(insulWidthMm) || (imperial ? 5.5 : 120), battUnit),
                );
              const detailKinds: readonly { readonly id: DetailOverlayKind; readonly text: string }[] = [
                { id: "detailLine", text: t("bim.detail.kind.detailLine") },
                { id: "filledRegion", text: t("bim.detail.kind.filledRegion") },
                { id: "insulation", text: t("bim.detail.kind.insulation") },
                { id: "breakLine", text: t("bim.detail.kind.breakLine") },
                { id: "calloutNote", text: t("bim.detail.kind.calloutNote") },
              ];
              return (
                <div
                  data-testid="bim-detail-overlays"
                  style={{
                    borderTop: "1px solid var(--border)",
                    paddingTop: 6,
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                  }}
                >
                  <div style={{ fontSize: 10, fontWeight: 600, textTransform: "uppercase", color: "var(--text-dim)" }}>
                    {t("bim.detail.heading")}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", fontSize: 10.5 }}>
                    <label style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--text-dim)" }}>
                      <span>{replaceUnitParen(t("bim.detail.widthLabel"), battUnit)}</span>
                      <input
                        type="number"
                        min={imperial ? 0.5 : 10}
                        step={imperial ? 0.5 : 10}
                        value={insulWidthMm}
                        aria-label={replaceUnitParen(t("bim.detail.widthLabel"), battUnit)}
                        onChange={(e) => setInsulWidthMm(e.target.value)}
                        style={{
                          width: 52,
                          padding: "2px 4px",
                          borderRadius: 3,
                          border: "1px solid var(--border)",
                          background: "var(--bg)",
                          color: "var(--text)",
                          fontSize: 10.5,
                        }}
                      />
                    </label>
                    <div style={{ width: 88 }}>
                      <Select
                        ariaLabel={t("bim.detail.patternLabel")}
                        value={regionPattern}
                        options={DETAIL_OVERLAY_PATTERNS.map((pat) => ({
                          value: pat,
                          label: t(
                            pat === "hatch"
                              ? "bim.detail.pattern.hatch"
                              : pat === "solid"
                                ? "bim.detail.pattern.solid"
                                : "bim.detail.pattern.mask",
                          ),
                        }))}
                        onChange={(val) => setRegionPattern(val as DetailOverlayPattern)}
                      />
                    </div>
                  </div>
                  <div style={{ fontSize: 10, color: "var(--text-dim)" }}>
                    {t("bim.detail.drawHint")}
                  </div>
                  <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <Select
                        ariaLabel={t("bim.detail.componentLabel")}
                        value={detailCompId}
                        options={DETAIL_COMPONENTS.map((dc) => ({
                          value: dc.id,
                          label: dc.name,
                        }))}
                        onChange={(val) => setDetailCompId(val)}
                      />
                    </div>
                    <button
                      type="button"
                      data-testid="bim-detail-component-insert"
                      style={smallBtn}
                      disabled={!active || !detailCompId}
                      onClick={() => {
                        if (!active || !detailCompId) return;
                        placeDetailComponentInView(
                          state.model,
                          active.id,
                          detailCompId,
                          { x: 0, y: 0 },
                        );
                        notifyBimState(drawing);
                        syncEmitted(drawing, state.model, "InsertDetail");
                      }}
                    >
                      {t("bim.detail.insertBtn")}
                    </button>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                    {detailKinds.map((dk) => (
                      <button
                        key={dk.id}
                        type="button"
                        data-testid={`bim-detail-add-${dk.id}`}
                        style={smallBtn}
                        onClick={() => {
                          if (session) {
                            const width = resolvedInsulWidthMm();
                            void session
                              .run(
                                makeDetailOverlayCommand(dk.id, {
                                  widthMm: width,
                                  pattern: regionPattern,
                                }),
                              )
                              .catch(() => {});
                            return;
                          }
                          insertOverlay(dk.id);
                        }}
                      >
                        {dk.text}
                      </button>
                    ))}
                  </div>
                  {detailOverlays.length > 0 && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                      {detailOverlays.map((ov) => (
                        <div
                          key={ov.id}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 4,
                            fontSize: 10.5,
                            padding: "2px 4px",
                            borderRadius: 3,
                            border: "1px solid var(--border)",
                            background: "var(--bg)",
                          }}
                        >
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {ov.detailKind}
                          </span>
                          <div style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0 }}>
                            {ov.detailKind === "calloutNote" && (
                              <input
                                type="text"
                                data-testid={`bim-detail-label-${ov.id}`}
                                aria-label={t("bim.detail.promptNoteText")}
                                value={ov.label ?? ""}
                                onChange={(e) => {
                                  updateDetailOverlay(state.model, ov.id, { label: e.target.value });
                                  notifyBimState(drawing);
                                  syncEmitted(drawing, state.model, "UpdateOverlay");
                                }}
                                style={{
                                  width: 82,
                                  padding: "1px 4px",
                                  borderRadius: 3,
                                  border: "1px solid var(--border)",
                                  background: "var(--bg-panel)",
                                  color: "var(--text)",
                                  fontSize: 10,
                                }}
                              />
                            )}
                            {ov.detailKind === "insulation" && (
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
                                <input
                                  type="number"
                                  min={imperial ? 0.5 : 10}
                                  step={imperial ? 0.5 : 10}
                                  data-testid={`bim-detail-width-${ov.id}`}
                                  aria-label={replaceUnitParen(t("bim.detail.widthLabel"), battUnit)}
                                  value={mmToDisplayNumber(ov.widthMm ?? 120, battUnit)}
                                  onChange={(e) => {
                                    const w = Number(e.target.value);
                                    if (!Number.isFinite(w)) return;
                                    const nextMm = displayNumberToMm(w, battUnit);
                                    if (nextMm < 10) return;
                                    updateDetailOverlay(state.model, ov.id, { widthMm: nextMm });
                                    notifyBimState(drawing);
                                    syncEmitted(drawing, state.model, "UpdateOverlay");
                                  }}
                                  style={{
                                    width: 48,
                                    padding: "1px 4px",
                                    borderRadius: 3,
                                    border: "1px solid var(--border)",
                                    background: "var(--bg-panel)",
                                    color: "var(--text)",
                                    fontSize: 10,
                                  }}
                                />
                                <span style={{ fontSize: 9.5, color: "var(--text-dim)" }}>{battUnit}</span>
                              </span>
                            )}
                            {ov.detailKind === "filledRegion" && (
                              <div data-testid={`bim-detail-pattern-${ov.id}`} style={{ width: 68 }}>
                                <Select
                                  ariaLabel={t("bim.detail.patternLabel")}
                                  value={ov.pattern ?? "hatch"}
                                  options={DETAIL_OVERLAY_PATTERNS.map((pat) => ({
                                    value: pat,
                                    label: t(
                                      pat === "hatch"
                                        ? "bim.detail.pattern.hatch"
                                        : pat === "solid"
                                          ? "bim.detail.pattern.solid"
                                          : "bim.detail.pattern.mask",
                                    ),
                                  }))}
                                  onChange={(val) => {
                                    updateDetailOverlay(state.model, ov.id, {
                                      pattern: val as DetailOverlayPattern,
                                    });
                                    notifyBimState(drawing);
                                    syncEmitted(drawing, state.model, "UpdateOverlay");
                                  }}
                                />
                              </div>
                            )}
                            <button
                              type="button"
                              style={smallBtn}
                              onClick={() => {
                                state.model.deleteAnnotation(ov.id);
                                notifyBimState(drawing);
                                syncEmitted(drawing, state.model, "RemoveOverlay");
                              }}
                            >
                              {t("bim.detail.remove")}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        );
      })()}

      {(() => {
        const unplacedCount = views.filter((v) => !alreadyPlaced(sheets, v.id)).length;
        const visibleViews = onlyUnplacedViews
          ? views.filter((v) => !alreadyPlaced(sheets, v.id))
          : views;
        return (
          <>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <div style={{ fontSize: 10.5, textTransform: "uppercase", color: "var(--text-dim)" }}>
                  {t("bim.views.heading")} ({views.length})
                </div>
                <button
                  type="button"
                  data-testid="bim-views-unplaced-filter"
                  aria-pressed={onlyUnplacedViews}
                  onClick={() => setOnlyUnplacedViews((prev) => !prev)}
                  style={{
                    ...smallBtn,
                    padding: "1px 6px",
                    fontSize: 9.5,
                    borderColor: onlyUnplacedViews ? "var(--accent)" : "var(--border)",
                    color: onlyUnplacedViews ? "var(--accent)" : "var(--text-dim)",
                  }}
                >
                  {t("sheetStudio.unplacedViews", { count: unplacedCount })}
                </button>
              </div>
              {levels.length > 0 && (
                <div style={{ width: 120 }}>
                  <Select
                    value={state.model.activeLevel()?.id ?? levels[0]!.id}
                    ariaLabel={t("bim.views.activeLevel")}
                    options={levels.map((lv) => ({ value: lv.id, label: lv.name }))}
                    onChange={(lvId) => {
                      const match = views.find((vw) => vw.type === "plan" && vw.level === lvId);
                      if (match) {
                        state.model.setActiveView(match.id);
                        notifyBimState(drawing);
                        syncEmitted(drawing, state.model, "Switch View");
                      } else {
                        const lv = levels.find((l) => l.id === lvId);
                        if (lv) {
                          const v = makeView(state.model.mint(), `${lv.name} Plan`, "plan", lvId);
                          state.model.addView(v);
                          state.model.setActiveView(v.id);
                          notifyBimState(drawing);
                          syncEmitted(drawing, state.model, "Create View");
                        }
                      }
                    }}
                  />
                </div>
              )}
            </div>
            {visibleViews.map((v) => {
              const isCurrent = active?.id === v.id;
              const placedSheet = alreadyPlaced(sheets, v.id);
              const typeBadge =
                v.type === "plan"
                  ? "Plan"
                  : v.type === "reflectedCeilingPlan"
                    ? "RCP"
                    : v.type === "threeD"
                      ? "3D"
                      : v.type === "section"
                        ? "Sec"
                        : v.type === "elevation"
                          ? "Elev"
                          : v.type === "callout"
                            ? "Callout"
                            : v.type;
              return (
                <div
                  key={v.id}
                  data-testid={`bim-view-row-${v.id}`}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "4px 6px",
                    borderRadius: 3,
                    border: `1px solid ${isCurrent ? "var(--accent)" : "var(--border)"}`,
                    background: isCurrent ? "var(--bg-elev)" : "var(--bg-panel)",
                  }}
                >
                  {renamingViewId === v.id ? (
                    <input
                      type="text"
                      autoFocus
                      data-testid={`bim-view-rename-input-${v.id}`}
                      value={renameDraft}
                      aria-label={t("bim.views.rename")}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onBlur={() => {
                        const trimmed = renameDraft.trim();
                        if (trimmed) {
                          v.name = trimmed;
                          notifyBimState(drawing);
                        }
                        setRenamingViewId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                        if (e.key === "Escape") setRenamingViewId(null);
                      }}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        padding: "2px 4px",
                        borderRadius: 3,
                        border: "1px solid var(--accent)",
                        background: "var(--bg)",
                        color: "var(--text)",
                        fontSize: 11,
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (isCurrent) return;
                        state.model.setActiveView(v.id);
                        syncEmitted(drawing, state.model, "Switch View");
                      }}
                      onDoubleClick={(e) => {
                        e.preventDefault();
                        setRenamingViewId(v.id);
                        setRenameDraft(v.name);
                      }}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        textAlign: "left",
                        padding: "1px 2px",
                        border: "none",
                        background: "transparent",
                        color: "var(--text)",
                        cursor: "pointer",
                        font: "inherit",
                        display: "flex",
                        alignItems: "center",
                        gap: 5,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 600,
                          padding: "1px 4px",
                          borderRadius: 3,
                          border: "1px solid var(--border)",
                          background: "var(--bg)",
                          color: "var(--accent)",
                          flexShrink: 0,
                        }}
                      >
                        {typeBadge}
                      </span>
                      <span
                        style={{
                          fontWeight: isCurrent ? 600 : 400,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {v.name}
                      </span>
                      {placedSheet ? (
                        <span
                          data-testid={`bim-view-placed-${v.id}`}
                          title={t("sheetStudio.placedBadge")}
                          style={{
                            fontSize: 9.5,
                            padding: "1px 4px",
                            borderRadius: 3,
                            border: "1px solid var(--border)",
                            color: "var(--text-dim)",
                            flexShrink: 0,
                          }}
                        >
                          {placedSheet.number}
                        </span>
                      ) : (
                        <span
                          data-testid={`bim-view-unplaced-${v.id}`}
                          style={{
                            fontSize: 9.5,
                            padding: "1px 4px",
                            borderRadius: 3,
                            border: "1px solid var(--border)",
                            color: "var(--text-dim)",
                            textTransform: "capitalize",
                            flexShrink: 0,
                          }}
                        >
                          {t("xref.use.notPlaced")}
                        </span>
                      )}
                      <span style={{ color: "var(--text-dim)", fontSize: 10, flexShrink: 0 }}>
                        {formatBimScale(v.scale, baseUnit)}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    title={t("bim.views.rename")}
                    aria-label={t("bim.views.rename")}
                    onClick={() => {
                      setRenamingViewId(v.id);
                      setRenameDraft(v.name);
                    }}
                    style={{ ...smallBtn, padding: "1px 4px", fontSize: 10 }}
                  >
                    ✎
                  </button>
                  <button
                    type="button"
                    data-testid={`bim-view-dup-${v.id}`}
                    title={t("bim.views.duplicate")}
                    aria-label={t("bim.views.duplicate")}
                    onClick={() => {
                      const copy = {
                        ...v,
                        id: state.model.mint(),
                        name: `${v.name} (${t("bim.views.copySuffix")})`,
                        filterIds: [...v.filterIds],
                        overrides: v.overrides.map((o) => ({ ...o, target: { ...o.target } })),
                        ...(v.viewRange ? { viewRange: { ...v.viewRange } } : {}),
                        ...(v.cropBox ? { cropBox: { ...v.cropBox } } : {}),
                        ...(v.sectionCut
                          ? {
                              sectionCut: {
                                ...v.sectionCut,
                                start: { ...v.sectionCut.start },
                                end: { ...v.sectionCut.end },
                              },
                            }
                          : {}),
                        ...(v.designOptionOverrides
                          ? { designOptionOverrides: { ...v.designOptionOverrides } }
                          : {}),
                        ...(v.interiorOrigin ? { interiorOrigin: { ...v.interiorOrigin } } : {}),
                      };
                      state.model.addView(copy);
                      state.model.setActiveView(copy.id);
                      notifyBimState(drawing);
                      syncEmitted(drawing, state.model, "Duplicate View");
                    }}
                    style={{ ...smallBtn, padding: "1px 4px", fontSize: 10 }}
                  >
                    ⧉
                  </button>
                  {views.length > 1 && (
                    <button
                      type="button"
                      title={t("bim.views.delete")}
                      aria-label={t("bim.views.delete")}
                      onClick={() => {
                        const fallback = views.find((other) => other.id !== v.id);
                        state.model.deleteView(v.id);
                        if (isCurrent && fallback) state.model.setActiveView(fallback.id);
                        notifyBimState(drawing);
                        syncEmitted(drawing, state.model, "Delete View");
                      }}
                      style={{ ...smallBtn, padding: "1px 4px", fontSize: 10, color: "var(--danger, #e06c75)" }}
                    >
                      ×
                    </button>
                  )}
                </div>
              );
            })}
          </>
        );
      })()}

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
          <button
            type="button"
            data-testid="bim-revision-add-cloud"
            style={smallBtn}
            disabled={!active || !state.model.revisions().some((r) => !r.issued)}
            onClick={() => {
              const rev = state.model.revisions().find((r) => !r.issued);
              if (!active || !rev) return;
              state.model.addCloud({
                id: state.model.mint(),
                viewId: active.id,
                revisionId: rev.id,
                from: { x: 0, y: 0 },
                to: { x: 2000, y: 1500 },
              });
              notifyBimState(drawing);
              syncEmitted(drawing, state.model, t("bim.revisions.addCloud"));
            }}
          >
            {t("bim.revisions.addCloud")}
          </button>
        </div>
      </div>
      {state.model.revisions().length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {state.model.revisions().map((rev) => {
            const clouds = state.model.clouds().filter((c) => c.revisionId === rev.id);
            const linkedSheets = sheetsCitingRevision(rev.id, sheets, state.model.clouds())
              .map((s) => s.number)
              .join(", ");
            const revNum = rev.number;
            return (
              <div
                key={rev.id}
                style={{ fontSize: 10.5, color: "var(--text-dim)", display: "flex", justifyContent: "space-between", gap: 6 }}
              >
                <span>{revNum}</span>
                <span>
                  {[t("bim.revisions.cloudsSummary", { count: clouds.length }), linkedSheets]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
            );
          })}
        </div>
      )}

      <div
        data-testid="bim-coords-section"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 4,
          marginTop: 6,
          padding: 6,
          borderRadius: 3,
          border: "1px solid var(--border)",
          background: "var(--bg-panel)",
        }}
      >
        <div style={{ fontSize: 10.5, textTransform: "uppercase", color: "var(--text-dim)" }}>
          {t("bim.coords.heading")}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 4 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 10, color: "var(--text-dim)", minWidth: 0 }}>
            <span>{t("bim.coords.trueNorth")}</span>
            <input
              type="number"
              data-testid="bim-coords-true-north"
              value={String(state.model.project.sharedCoordinates?.trueNorthDeg ?? 0)}
              onChange={(e) => {
                const deg = Number(e.target.value);
                const prev = state.model.project.sharedCoordinates ?? DEFAULT_SHARED_COORDINATES;
                state.model.project.sharedCoordinates = {
                  ...prev,
                  trueNorthDeg: Number.isFinite(deg) ? deg : 0,
                };
                notifyBimState(drawing);
              }}
              style={{ width: "100%", minWidth: 0, boxSizing: "border-box", padding: "2px 4px", borderRadius: 3, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", fontSize: 11 }}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 10, color: "var(--text-dim)", minWidth: 0 }}>
            <span>{t("bim.coords.crs")}</span>
            <input
              type="text"
              data-testid="bim-coords-crs"
              value={state.model.project.sharedCoordinates?.crsName ?? ""}
              placeholder="EPSG:27700"
              onChange={(e) => {
                const prev = state.model.project.sharedCoordinates ?? DEFAULT_SHARED_COORDINATES;
                state.model.project.sharedCoordinates = {
                  ...prev,
                  crsName: e.target.value.trim() || undefined,
                };
                notifyBimState(drawing);
              }}
              style={{ width: "100%", minWidth: 0, boxSizing: "border-box", padding: "2px 4px", borderRadius: 3, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", fontSize: 11 }}
            />
          </label>
        </div>
        {active && (
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: 10, color: "var(--text-dim)", whiteSpace: "nowrap" }}>
              {t("bim.coords.orientation")}
            </span>
            <div style={{ flex: 1, minWidth: 0 }} data-testid="bim-view-orientation">
              <Select
                ariaLabel={t("bim.coords.orientation")}
                value={active.orientation ?? "projectNorth"}
                options={VIEW_ORIENTATIONS.map((o) => ({
                  value: o,
                  label: t(
                    o === "trueNorth" ? "bim.coords.trueNorthLabel" : "bim.coords.projectNorth",
                  ),
                }))}
                onChange={(val) => {
                  active.orientation = val as ViewOrientation;
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, t("bim.coords.orientation"));
                }}
              />
            </div>
          </div>
        )}
      </div>

      <div
        data-testid="bim-federation-section"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 4,
          marginTop: 6,
          padding: 6,
          borderRadius: 3,
          border: "1px solid var(--border)",
          background: "var(--bg-panel)",
        }}
      >
        <div style={{ fontSize: 10.5, textTransform: "uppercase", color: "var(--text-dim)" }}>
          {t("bim.federation.heading")}
        </div>
        <div style={{ display: "flex", gap: 4 }}>
          <input
            type="text"
            value={linkName}
            placeholder={t("bim.federation.namePlaceholder")}
            onChange={(e) => setLinkName(e.target.value)}
            style={{ flex: 1, minWidth: 0, padding: "2px 4px", borderRadius: 3, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)", fontSize: 10.5 }}
          />
          <Select
            ariaLabel={t("bim.federation.heading")}
            value={linkDisc}
            options={LINK_DISCIPLINES.map((d) => ({ value: d, label: d }))}
            onChange={(v) => setLinkDisc(v as LinkDiscipline)}
          />
          <button
            type="button"
            data-testid="bim-federation-add"
            style={{ ...smallBtn, flexShrink: 0 }}
            onClick={() => {
              const name = linkName.trim() || "Model.ifc";
              state.model.addFederatedLink({
                id: state.model.mint(),
                name,
                format: name.toLowerCase().endsWith(".ambd") ? "ambd" : "ifc",
                sourcePath: name,
                discipline: linkDisc,
                visible: true,
                halftone: true,
                loaded: false,
                offsetX: 0,
                offsetY: 0,
                offsetZ: 0,
                rotationDeg: 0,
              });
              setLinkName("");
              notifyBimState(drawing);
            }}
          >
            {t("bim.federation.add")}
          </button>
        </div>
        {state.model.federatedLinks().length === 0 ? (
          <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>{t("bim.federation.empty")}</div>
        ) : (
          state.model.federatedLinks().map((lnk) => {
            const lnkName = lnk.name;
            return (
              <div
                key={lnk.id}
                style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4, fontSize: 10.5 }}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
                  {lnkName}
                </span>
                <button
                  type="button"
                  style={{ ...smallBtn, padding: "1px 4px", fontSize: 10 }}
                  onClick={() => {
                    state.model.updateFederatedLink(lnk.id, { visible: !lnk.visible });
                    notifyBimState(drawing);
                  }}
                >
                  {t("bim.federation.visible")}
                </button>
                <button
                  type="button"
                  style={{ ...smallBtn, padding: "1px 4px", fontSize: 10 }}
                  onClick={() => {
                    state.model.updateFederatedLink(lnk.id, { halftone: !lnk.halftone });
                    notifyBimState(drawing);
                  }}
                >
                  {t("bim.federation.halftone")}
                </button>
                <button
                  type="button"
                  style={{ ...smallBtn, padding: "1px 4px", fontSize: 10 }}
                  onClick={() => {
                    state.model.removeFederatedLink(lnk.id);
                    notifyBimState(drawing);
                  }}
                >
                  {t("bim.federation.remove")}
                </button>
              </div>
            );
          })
        )}
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
        <span style={{ fontSize: 10.5, textTransform: "uppercase", color: "var(--text-dim)" }}>
          {t("bim.sheets.heading")} ({sheets.length})
        </span>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          <button
            type="button"
            style={smallBtn}
            data-testid="bim-generate-cd-set"
            onClick={() => {
              const res = generateCdSheetSet(state.model);
              notifyBimState(drawing);
              syncEmitted(drawing, state.model, "Generate CD Set");
              setRedlineNotice({
                kind: "ok",
                message: t("bim.cd.setGenerated", {
                  sheets: String(res.sheetsCreated),
                  views: String(res.viewsCreated),
                  dims: String(res.dimsAdded),
                  tags: String(res.tagsAdded),
                }),
              });
            }}
          >
            {t("bim.cd.generateSet")}
          </button>
          <button
            type="button"
            style={{ ...smallBtn, borderColor: "var(--accent)", color: "var(--accent)", fontWeight: 600 }}
            data-testid="bim-sheets-open-composer"
            onClick={() => bus.emit("dialog:bimSheetComposer", undefined)}
          >
            {t("bim.sheetComposer.openBtn")}
          </button>
          <button type="button" style={smallBtn} onClick={() => setTbOpen(true)}>
            {t("titleblock.button")}
          </button>
          <button type="button" style={smallBtn} onClick={handleNewSheet}>
            {t("bim.sheets.newSheet")}
          </button>
        </div>
      </div>
      {sheets.length > 0 && (
        <div style={{ display: "flex", gap: 4 }}>
          <button
            type="button"
            style={{ ...smallBtn, flex: 1 }}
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
          <button
            type="button"
            data-testid="bim-sheets-export-dwg-set"
            style={smallBtn}
            onClick={() => {
              const res = exportBimSheetSetToCad(drawing, state.model, sheets, state.issues, "dwg");
              if (!res.bytes) {
                setRedlineNotice({ kind: "err", message: res.refusal ?? t("bim.sheets.redlineFailed") });
                return;
              }
              try {
                const blob = new Blob([new Uint8Array(res.bytes)], { type: "application/acad" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = (state.model.project.name || "SheetSet") + ".dwg";
                a.click();
                URL.revokeObjectURL(url);
              } catch {
                // Headless/jsdom environments may omit createObjectURL
              }
              setRedlineNotice({
                kind: "ok",
                message: t("bim.sheets.exportDwgSetDone", { count: String(sheets.length) }),
              });
            }}
          >
            {t("bim.sheets.exportDwgSet")}
          </button>
          <button
            type="button"
            data-testid="bim-views-submittal-zip"
            style={actionBtn}
            onClick={() => {
              const res = buildSubmittalPackageZip(state.model);
              try {
                if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
                  const copy = new Uint8Array(res.zip.byteLength);
                  copy.set(res.zip);
                  const blob = new Blob([copy], { type: "application/zip" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = res.fileName;
                  a.click();
                  URL.revokeObjectURL(url);
                }
              } catch {
                // Headless/jsdom environments may omit createObjectURL
              }
              setRedlineNotice({
                kind: "ok",
                message: t("bim.views.submittalZipDone", {
                  fileName: res.fileName,
                  files: String(res.fileCount),
                }),
              });
            }}
          >
            {t("bim.views.submittalZip")}
          </button>
        </div>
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
            data-testid={`bim-sheet-card-${s.id}`}
            draggable={sheets.length > 1}
            onDragStart={(e) => {
              setDragSheetId(s.id);
              e.dataTransfer?.setData("text/plain", s.id);
            }}
            onDragOver={(e) => {
              if (!dragSheetId || dragSheetId === s.id) return;
              e.preventDefault();
              setDragOverSheetId(s.id);
            }}
            onDragLeave={() => {
              if (dragOverSheetId === s.id) setDragOverSheetId(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const srcId = dragSheetId || e.dataTransfer?.getData("text/plain");
              setDragSheetId(null);
              setDragOverSheetId(null);
              if (!srcId || srcId === s.id) return;
              const srcSheet = state.model.sheet(srcId);
              const dstSheet = state.model.sheet(s.id);
              if (!srcSheet || !dstSheet) return;
              const tmp = srcSheet.number;
              srcSheet.number = dstSheet.number;
              dstSheet.number = tmp;
              notifyBimState(drawing);
            }}
            onDragEnd={() => {
              setDragSheetId(null);
              setDragOverSheetId(null);
            }}
            style={{
              padding: "6px 8px",
              borderRadius: 3,
              border: dragOverSheetId === s.id ? "1px solid var(--accent)" : "1px solid var(--border)",
              background: "var(--bg-panel)",
              display: "flex",
              flexDirection: "column",
              gap: 4,
              cursor: sheets.length > 1 ? "grab" : "default",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
              <span style={{ fontWeight: 600 }}>
                {s.number} — {s.name}
              </span>
              <div style={{ display: "flex", gap: 4 }}>
                <button
                  type="button"
                  data-testid={`bim-sheet-open-tab-${s.id}`}
                  style={smallBtn}
                  onClick={() => openSheetInWorkspaceTab(drawing, s.id)}
                >
                  {t("bim.sheetTab.openBtn")}
                </button>
                <button
                  type="button"
                  data-testid={`bim-sheet-open-canvas-${s.id}`}
                  style={{ ...smallBtn, borderColor: "var(--accent)", color: "var(--accent)" }}
                  onClick={() => bus.emit("dialog:bimSheetComposer", { sheetId: s.id })}
                >
                  {t("bim.sheetComposer.composeShort")}
                </button>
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
                const placement = nextViewportPlacement(state.model, s);
                s.viewports.push({
                  id: state.model.mint(),
                  viewId: active.id,
                  at: placement.at,
                  widthMm: placement.widthMm,
                  heightMm: placement.heightMm,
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
            data-testid="bim-cd-new-callout-sheet"
            style={{ ...smallBtn, minWidth: 0, borderColor: "var(--accent)", color: "var(--accent)" }}
            disabled={!active || (active.type !== "plan" && active.type !== "reflectedCeilingPlan")}
            onClick={() => {
              if (!active) return;
              const res = createDetailCalloutAndPlaceOnSheet(drawing, state.model, {
                parentViewId: active.id,
              });
              if (res) {
                state.model.setActiveView(res.view.id);
                notifyBimState(drawing);
              }
            }}
          >
            {t("bim.views.createDetailCallout")}
          </button>
          <button
            type="button"
            data-testid="bim-cd-open-sheets-studio"
            style={{ ...smallBtn, minWidth: 0 }}
            onClick={() => bus.emit("pane:mode", { documentId: drawing.id, mode: "sheets" })}
          >
            {t("bim.views.openSheetsStudio")}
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
      <ViewTemplateEditorModal
        open={tplModalOpen}
        drawing={drawing}
        model={state.model}
        activeView={active ?? null}
        onClose={() => setTplModalOpen(false)}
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
