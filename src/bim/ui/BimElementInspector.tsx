import { useEffect, useState } from "react";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import { useLanguage } from "../../i18n/useLanguage";
import { Select } from "../../ui/common/Select";
import type { Category } from "../element/category";
import {
  ALWAYS_STRUCTURAL_CATEGORIES,
  isStructural,
  STRUCTURAL_PARAMETER,
} from "../element/structural";
import type { Drawing } from "../../engine/scene/drawing";
import { entityBounds, type Entity } from "../../engine/scene/entity";
import { bus } from "../../ipc/bus";
import { registry } from "../../commands/registry";
import type { CommandSession } from "../../commands/session";
import { updatePlacementOptions } from "../state/placementOptions";
import { detach, isGenerated } from "../../engine/scene/generated";
import { DeleteEntitiesCommand, ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { historyFor } from "../../engine/commands/historyFor";
import { elementOfEmitted } from "../element/solve";
import { applySectionLateralEdit } from "../element/sectionLateralEdit";
import { applyListeningDim, computeListeningDims } from "../element/listeningDims";
import {
  FLIP_FACING_PARAMETER,
  FLIP_HAND_PARAMETER,
  WRAPPING_PARAMETER,
  readWrapping,
  type Wrapping,
} from "../element/opening";
import {
  DOOR_GLAZING_PARAMETER,
  DOOR_LEAF_GLAZINGS,
  DOOR_OPERATIONS,
  DOOR_OPERATION_PARAMETER,
  MUNTIN_ROWS_PARAMETER,
  MUNTIN_COLS_PARAMETER,
  WINDOW_OPERATIONS,
  WINDOW_OPERATION_PARAMETER,
  readDoorBuildout,
  readWindowBuildout,
} from "../element/openingBuildout";
import {
  CEILING_STYLES,
  CEILING_STYLE_PARAMETER,
  readCeilingStyle,
} from "../element/ceiling";
import {
  STAIR_CONSTRUCTIONS,
  STAIR_CONSTRUCTION_PARAMETER,
} from "../element/stair";
import {
  DEFAULT_STACKED_WAINSCOT,
  STACKED_SUBWALLS_PARAMETER,
  WALL_PROFILE_PRESETS,
  WALL_PROFILE_PRESET_IDS,
  WALL_PROFILES_PARAMETER,
  readStackedSubWalls,
  readWallProfiles,
  writeStackedSubWalls,
  writeWallProfiles,
  type WallProfilePreset,
} from "../element/wallProfile";
import {
  SLAB_SLOPE_PARAMETER,
  readSlabSlope,
  slabSlopeGrade,
  writeSlabSlope,
} from "../element/slabSlope";
import {
  WALL_ELEVATION_PROFILE_PARAMETER,
  makeGableWallProfile,
  makeSlopedWallProfile,
  makeSteppedParapetProfile,
  readWallElevationProfile,
  writeWallElevationProfile,
} from "../element/wallElevationProfile";
import {
  CURTAIN_PANEL_KINDS,
  GRID_OVERRIDES_PARAMETER,
  addCurtainGridOverride,
  readOverrides,
  removeCurtainGridOverride,
  setCurtainPanelType,
  solveCurtainWall,
  type CurtainPanelKind,
} from "../element/curtainWall";
import {
  BIM_MEP_SYSTEMS,
  MEP_DIAMETER_PARAMETER,
  MEP_ELEVATION_PARAMETER,
  MEP_HEIGHT_PARAMETER,
  MEP_SYSTEM_PARAMETER,
  MEP_WIDTH_PARAMETER,
  isBimMepRun,
} from "../element/mepBim";
import { normalisedBoundary } from "../element/floor";
import { createInteriorElevationSet } from "../views/cdMarkers";
import { ATTACHED_ROOF_PARAMETER } from "../element/wallType";
import {
  addRoofTrimAllEdges,
  applyRoofPreset,
  attachWallsToRoof,
  detachWallsFromRoof,
  ROOF_PRESETS,
  type RoofPreset,
} from "../element/roofPresets";
import { ROOM_TAG_OFFSET_X_PARAMETER, ROOM_TAG_OFFSET_Y_PARAMETER } from "../element/gesture";
import { FAMILY_ID_PARAMETER, rotateComponent } from "../element/family";
import { openFamilyInCanvasTab } from "../state/familyEditSession";
import { PHASE_CREATED_PARAMETER, PHASE_DEMOLISHED_PARAMETER } from "../element/phase";
import { DESIGN_OPTION_PARAMETER } from "../element/designOption";
import {
  alignBimElement,
  matchBimProperties,
  splitWallAtPoint,
  trimWallsToCorner,
} from "../element/directEdit";
import {
  resolveProjectParamValue,
  setProjectParamValue,
} from "../element/projectParam";
import { bulkUpdateBimElements } from "../element/bulkEdit";
import { syncEmitted } from "../element/sync";
import { assignSpecToType, resolveElementKeynote, resolveElementSpecItem, SPEC_ITEM_PARAMETER } from "../element/specLink";
import { activeSpecItems } from "../io/amspec";
import { getBimState, notifyBimState, subscribeBimState } from "../state/bimDocumentStore";
import { guardBimWorksetEdit } from "../state/worksetSync";
import { onPresenceChange } from "../../commands/version/shareCommands";
import { useSettingsStore } from "../../state/settingsStore";
import { unitsOf } from "../../state/documents";
import {
  displayNumberToMm,
  formatBimLength,
  isImperialUnit,
  mmToDisplayNumber,
  type BimDisplayUnit,
} from "../../commands/file/newBimOptions";
import { getStoredServerSession, wsToHttpBase } from "../../net/serverAuth";

function detachBimSelection(drawing: Drawing, generatedSelection: readonly Entity[]): void {
  const detached = generatedSelection.map(detach);
  historyFor(drawing).execute(
    new ModifyEntitiesCommand(drawing, generatedSelection, detached, "Detach BIM Geometry"),
  );
}

const NUMERIC_PARAMS_BY_CATEGORY: Partial<
  Record<Category, readonly { readonly key: string; readonly labelKey: StringKey }[]>
> = {
  wall: [{ key: "height", labelKey: "bim.inspector.param.height" }],
  door: [
    { key: "width", labelKey: "bim.inspector.param.width" },
    { key: "height", labelKey: "bim.inspector.param.height" },
  ],
  window: [
    { key: "width", labelKey: "bim.inspector.param.width" },
    { key: "height", labelKey: "bim.inspector.param.height" },
    { key: "sillHeight", labelKey: "bim.inspector.param.sillHeight" },
  ],
  stair: [
    { key: "width", labelKey: "bim.inspector.param.width" },
    { key: "rise", labelKey: "bim.inspector.param.rise" },
    { key: "treadDepth", labelKey: "bim.inspector.param.treadDepth" },
  ],
  ramp: [
    { key: "width", labelKey: "bim.inspector.param.width" },
    { key: "rise", labelKey: "bim.inspector.param.rise" },
    { key: "thickness", labelKey: "bim.inspector.param.thickness" },
  ],
  floor: [{ key: "thickness", labelKey: "bim.inspector.param.thickness" }],
  ceiling: [
    { key: "offset", labelKey: "bim.inspector.param.offset" },
    { key: "ceilingThickness", labelKey: "bim.inspector.param.thickness" },
  ],
  roof: [
    { key: "slope", labelKey: "bim.inspector.param.slope" },
    { key: "thickness", labelKey: "bim.inspector.param.thickness" },
    { key: "overhang", labelKey: "bim.inspector.param.overhang" },
  ],
  column: [
    { key: "sectionWidth", labelKey: "bim.inspector.param.width" },
    { key: "sectionDepth", labelKey: "bim.inspector.param.depth" },
  ],
  beam: [
    { key: "sectionWidth", labelKey: "bim.inspector.param.width" },
    { key: "sectionDepth", labelKey: "bim.inspector.param.depth" },
    { key: "offset", labelKey: "bim.inspector.param.offset" },
  ],
  brace: [
    { key: "sectionWidth", labelKey: "bim.inspector.param.width" },
    { key: "sectionDepth", labelKey: "bim.inspector.param.depth" },
  ],
  foundation: [
    { key: "width", labelKey: "bim.inspector.param.width" },
    { key: "depth", labelKey: "bim.inspector.param.depth" },
    { key: "thickness", labelKey: "bim.inspector.param.thickness" },
  ],
  mass: [{ key: "height", labelKey: "bim.inspector.param.height" }],
  genericModel: [
    { key: "width", labelKey: "bim.inspector.param.width" },
    { key: "depth", labelKey: "bim.inspector.param.depth" },
    { key: "height", labelKey: "bim.inspector.param.height" },
  ],
};

const STRUCTURAL_CAPABLE: ReadonlySet<Category> = new Set<Category>([
  "wall",
  "floor",
  "column",
  "beam",
  "brace",
  "foundation",
]);

function ParamNumberInput({
  value,
  ariaLabel,
  unit = "mm",
  allowZero = false,
  onCommit,
}: {
  value: number | undefined;
  ariaLabel: string;
  unit?: BimDisplayUnit | "deg";
  allowZero?: boolean;
  onCommit: (next: number) => void;
}) {
  const toDisplay = (v: number | undefined) =>
    v === undefined ? undefined : unit === "in" || unit === "ft" ? mmToDisplayNumber(v, unit) : v;
  const displayVal = toDisplay(value);
  const [draft, setDraft] = useState(displayVal !== undefined ? String(displayVal) : "");
  useEffect(() => {
    setDraft(displayVal !== undefined ? String(displayVal) : "");
  }, [displayVal, unit]);

  const commit = () => {
    const trimmed = draft.trim();
    const parsed = Number(trimmed);
    const ok = allowZero ? parsed >= 0 : parsed > 0;
    if (trimmed && Number.isFinite(parsed) && ok) {
      if (parsed === displayVal) return;
      const nextMm = unit === "in" || unit === "ft" ? displayNumberToMm(parsed, unit) : parsed;
      if (nextMm !== value) onCommit(nextMm);
    } else {
      setDraft(displayVal !== undefined ? String(displayVal) : "");
    }
  };

  const suffix = unit === "deg" ? "°" : unit;

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0 }}>
      <input
        type="text"
        inputMode="decimal"
        aria-label={ariaLabel}
        value={draft}
        placeholder="—"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.currentTarget.blur();
          }
        }}
        style={{
          boxSizing: "border-box",
          flex: 1,
          minWidth: 0,
          width: "100%",
          padding: "2px 4px",
          borderRadius: 3,
          border: "1px solid var(--border)",
          background: "var(--bg)",
          color: "var(--text)",
          fontSize: 11,
        }}
      />
      <span
        style={{
          fontSize: 10,
          color: "var(--text-dim)",
          minWidth: 16,
          textAlign: "right",
          flexShrink: 0,
        }}
      >
        {suffix}
      </span>
    </div>
  );
}

export function BimElementInspector({
  drawing,
  session,
}: {
  drawing: Drawing;
  session?: CommandSession;
}) {
  useLanguage();
  useSettingsStore((s) => s.units.baseUnit);
  const baseUnit = unitsOf(drawing).baseUnit;
  const imperial = isImperialUnit(baseUnit);
  const [, bump] = useState(0);
  const [profilePreset, setProfilePreset] = useState<WallProfilePreset>("baseboard");
  const [searchQuery, setSearchQuery] = useState("");
  const [lateralDelta, setLateralDelta] = useState(() => (imperial ? "4" : "100"));
  const [lateralNotice, setLateralNotice] = useState<string | null>(null);
  useEffect(() => {
    setLateralDelta(imperial ? "4" : "100");
  }, [imperial]);
  useEffect(() => {
    const u1 = drawing.subscribe(() => bump((n) => n + 1));
    const u2 = subscribeBimState(drawing, () => bump((n) => n + 1));
    const u3 = onPresenceChange(() => bump((n) => n + 1));
    return () => {
      u1();
      u2();
      u3();
    };
  }, [drawing]);

  const state = getBimState(drawing);
  if (!state) return null;

  const selectedEntities = [...drawing.selected]
    .map((id) => drawing.get(id))
    .filter((e): e is NonNullable<typeof e> => e !== undefined);

  const elements = new Map<string, ReturnType<typeof state.model.element>>();
  for (const ent of selectedEntities) {
    const owner = elementOfEmitted(ent);
    if (owner && !elements.has(owner)) {
      const el = state.model.element(owner);
      if (el) elements.set(owner, el);
    }
  }

  if (elements.size === 0) {
    const allEls = state.model.elements();
    const counts = new Map<Category, number>();
    for (const el of allEls) {
      counts.set(el.category, (counts.get(el.category) ?? 0) + 1);
    }
    const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const q = searchQuery.trim().toLowerCase();
    const matches = q
      ? allEls
          .filter((el) => {
            const ty = state.model.type(el.typeId);
            const lv = state.model.level(el.level);
            const mark = typeof el.parameters.mark === "string" ? el.parameters.mark : "";
            const name = typeof el.parameters.name === "string" ? el.parameters.name : "";
            return (
              el.category.toLowerCase().includes(q) ||
              mark.toLowerCase().includes(q) ||
              name.toLowerCase().includes(q) ||
              (ty?.name ?? "").toLowerCase().includes(q) ||
              (lv?.name ?? "").toLowerCase().includes(q)
            );
          })
          .slice(0, 25)
      : [];
    const activeView = state.model.activeView();
    return (
      <div
        data-testid="bim-quick-browser"
        style={{ padding: "8px 10px", fontSize: 11.5, display: "flex", flexDirection: "column", gap: 6 }}
      >
        <div style={{ color: "var(--text-dim)" }}>{t("bim.inspector.empty")}</div>
        <input
          type="search"
          data-testid="bim-quick-search"
          value={searchQuery}
          aria-label={t("bim.inspector.searchPlaceholder")}
          placeholder={t("bim.inspector.searchPlaceholder")}
          onChange={(e) => setSearchQuery(e.target.value)}
          style={{
            width: "100%",
            boxSizing: "border-box",
            padding: "4px 6px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg)",
            color: "var(--text)",
            fontSize: 11,
          }}
        />
        <div
          data-testid="bim-inspector-quick-managers"
          style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}
        >
          {(
            [
              ["levels", "bim.levelsModal.title", () => bus.emit("dialog:bimLevels", undefined)],
              ["view", "bim.createViewModal.title", () => bus.emit("dialog:bimCreateView", { kind: "plan" })],
              ["phasing", "bim.phasingModal.title", () => bus.emit("dialog:bimPhasing", undefined)],
              ["export", "bim.exportModal.title", () => bus.emit("dialog:bimExport", { tab: "publish" })],
            ] as const
          ).map(([id, labelKey, onClick]) => (
            <button
              key={id}
              type="button"
              data-testid={`bim-inspector-quick-${id}`}
              onClick={onClick}
              style={{
                padding: "4px 6px",
                borderRadius: 3,
                border: "1px solid var(--border)",
                background: "var(--bg)",
                color: "var(--text)",
                fontSize: 10,
                cursor: "pointer",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {t(labelKey)}
            </button>
          ))}
        </div>
        {(() => {
          const OVERLAY_IDS = new Set([
            "MEP_SPRINKLER",
            "BIM_FRAMING",
            "BIM_REBAR",
            "ACOUSTIC_RAYS",
            "ACOUSTIC_SEATS",
            "BIM_DIGITAL_TWIN",
            "BIM_SOLAR_PV",
            "BIM_STEEL_CONN",
            "BIM_CRANE_LOGISTICS",
            "BIM_CLASH_SOLVED",
          ]);
          const allEnts = [...drawing.all()];
          const activeLayers = drawing
            .layers()
            .filter((l) => OVERLAY_IDS.has(l.id) && allEnts.some((e) => e.layerId === l.id));
          if (activeLayers.length === 0) return null;
          return (
            <div
              data-testid="bim-analysis-overlays-bar"
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 4,
                padding: "5px 6px",
                borderRadius: 4,
                border: "1px solid var(--border)",
                background: "color-mix(in srgb, var(--accent) 6%, var(--bg))",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 4,
                }}
              >
                <span style={{ fontSize: 10, fontWeight: 600, color: "var(--text-dim)" }}>
                  {t("bim.inspector.overlaysLabel")}
                </span>
                <button
                  type="button"
                  data-testid="bim-clear-overlays-btn"
                  onClick={() => {
                    const ids = allEnts
                      .filter((e) => OVERLAY_IDS.has(e.layerId))
                      .map((e) => e.id);
                    if (ids.length > 0) {
                      historyFor(drawing).execute(new DeleteEntitiesCommand(drawing, ids));
                    }
                  }}
                  style={{
                    padding: "1px 5px",
                    borderRadius: 3,
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    color: "var(--text-dim)",
                    fontSize: 9.5,
                    cursor: "pointer",
                  }}
                >
                  {t("bim.inspector.clearOverlays")}
                </button>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 3 }}>
                {activeLayers.map((layer) => (
                  <button
                    key={layer.id}
                    type="button"
                    data-testid={`bim-overlay-toggle-${layer.id}`}
                    onClick={() => drawing.updateLayer(layer.id, { on: !layer.on })}
                    style={{
                      padding: "2px 5px",
                      borderRadius: 3,
                      border: `1px solid ${layer.on ? "var(--accent)" : "var(--border)"}`,
                      background: layer.on
                        ? "color-mix(in srgb, var(--accent) 16%, transparent)"
                        : "transparent",
                      color: layer.on ? "var(--text)" : "var(--text-dim)",
                      fontSize: 9.5,
                      cursor: "pointer",
                      opacity: layer.on ? 1 : 0.6,
                    }}
                  >
                    {layer.id.replace(/^(BIM_|MEP_|ACOUSTIC_)/, "")}
                  </button>
                ))}
              </div>
            </div>
          );
        })()}
        {activeView && activeView.filterIds.includes("filter:isolate") && (
          <button
            type="button"
            data-testid="bim-show-all-categories"
            onClick={() => {
              activeView.filterIds = activeView.filterIds.filter((id) => id !== "filter:isolate");
              notifyBimState(drawing);
              syncEmitted(drawing, state.model, "ResetFilter");
            }}
            style={{
              padding: "3px 6px",
              borderRadius: 3,
              border: "1px solid var(--accent)",
              background: "color-mix(in srgb, var(--accent) 14%, transparent)",
              color: "var(--accent)",
              fontSize: 10.5,
              cursor: "pointer",
            }}
          >
            {t("bim.inspector.showAllCategories")}
          </button>
        )}
        {q ? (
          <div data-testid="bim-quick-search-results" style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            {matches.length === 0 ? (
              <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>{t("bim.inspector.noMatches")}</div>
            ) : (
              matches.map((el) => {
                const ty = state.model.type(el.typeId);
                const lv = state.model.level(el.level);
                const label =
                  (typeof el.parameters.mark === "string" && el.parameters.mark) ||
                  (typeof el.parameters.name === "string" && el.parameters.name) ||
                  ty?.name ||
                  el.category;
                return (
                  <button
                    key={el.id}
                    type="button"
                    onClick={() => {
                      const ents = [...drawing.all()]
                        .filter((ent) => elementOfEmitted(ent) === el.id)
                        .map((ent) => ent.id);
                      if (ents.length > 0) {
                        drawing.setSelection(ents);
                        const firstEnt = drawing.get(ents[0]!);
                        if (firstEnt) {
                          const b = entityBounds(firstEnt);
                          if (b) {
                            const pad = Math.max(250, Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.25);
                            bus.emit("view:fitBounds", {
                              minX: b.minX - pad,
                              minY: b.minY - pad,
                              maxX: b.maxX + pad,
                              maxY: b.maxY + pad,
                            });
                          }
                        }
                      }
                    }}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 4,
                      padding: "3px 6px",
                      borderRadius: 3,
                      border: "1px solid var(--border)",
                      background: "var(--bg)",
                      color: "var(--text)",
                      fontSize: 10.5,
                      cursor: "pointer",
                      textAlign: "left",
                    }}
                  >
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {label}
                    </span>
                    <span style={{ color: "var(--text-dim)", fontSize: 9.5, flexShrink: 0 }}>
                      {el.category}{lv ? ` · ${lv.name}` : ""}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        ) : rows.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ fontSize: 10, fontWeight: 600, textTransform: "uppercase", color: "var(--accent)" }}>
              {t("bim.inspector.quickSelect")}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4 }}>
              {rows.map(([cat, count]) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    const targetIds = new Set(
                      state.model.elementsOfCategory(cat).map((e) => e.id),
                    );
                    const ents = [...drawing.all()]
                      .filter((ent) => {
                        const own = elementOfEmitted(ent);
                        return own ? targetIds.has(own) : false;
                      })
                      .map((ent) => ent.id);
                    if (ents.length > 0) drawing.setSelection(ents);
                  }}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    padding: "4px 6px",
                    borderRadius: 3,
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    color: "var(--text)",
                    fontSize: 10.5,
                    cursor: "pointer",
                    textTransform: "capitalize",
                  }}
                >
                  <span>{cat}</span>
                  <span style={{ color: "var(--text-dim)", fontWeight: 600 }}>{count}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  const first = [...elements.values()][0]!;
  const selectedList = [...elements.values()].filter((e): e is NonNullable<typeof e> => Boolean(e));
  const typeObj = state.model.type(first.typeId);
  const compatibleTypes = state.model.types().filter((ty) => ty.category === first.category);
  const levels = state.model.levels();
  const generatedSelection = selectedEntities.filter(isGenerated);
  const specDoc = state.model.spec();
  const activeSpecs = specDoc ? activeSpecItems(specDoc) : [];
  const linkedSpec = resolveElementSpecItem(state.model, first);
  const linkedKeynote = resolveElementKeynote(state.model, first);
  const assignedTypeSpecId =
    typeof typeObj?.values[SPEC_ITEM_PARAMETER] === "string"
      ? typeObj.values[SPEC_ITEM_PARAMETER]
      : "";
  const categoryParams = NUMERIC_PARAMS_BY_CATEGORY[first.category] ?? [];
  const showStructural = STRUCTURAL_CAPABLE.has(first.category);
  const structuralAlways = ALWAYS_STRUCTURAL_CATEGORIES.has(first.category);
  const structuralChecked = isStructural(state.model, first);
  const listeningDims = computeListeningDims(state.model, new Set(elements.keys()));
  const allRoofs = state.model.elementsOfCategory("roof");
  const attachedRoofId =
    typeof first.parameters[ATTACHED_ROOF_PARAMETER] === "string"
      ? (first.parameters[ATTACHED_ROOF_PARAMETER] as string)
      : "";
  const hasRoomTagOffset =
    first.category === "room" &&
    (Math.abs(Number(first.parameters[ROOM_TAG_OFFSET_X_PARAMETER]) || 0) > 1 ||
      Math.abs(Number(first.parameters[ROOM_TAG_OFFSET_Y_PARAMETER]) || 0) > 1);
  const phases = state.model.phases();
  const phaseCreatedVal =
    typeof first.parameters[PHASE_CREATED_PARAMETER] === "string"
      ? (first.parameters[PHASE_CREATED_PARAMETER] as string)
      : "";
  const phaseDemolishedVal =
    typeof first.parameters[PHASE_DEMOLISHED_PARAMETER] === "string"
      ? (first.parameters[PHASE_DEMOLISHED_PARAMETER] as string)
      : "";
  const optionSets = state.model.designOptionSets();
  const elementOptVal =
    typeof first.parameters[DESIGN_OPTION_PARAMETER] === "string"
      ? (first.parameters[DESIGN_OPTION_PARAMETER] as string)
      : "";
  const presetLabel = (preset: RoofPreset): string => {
    switch (preset) {
      case "hip":
        return t("bim.roof.preset.hip");
      case "gable":
        return t("bim.roof.preset.gable");
      case "shed":
        return t("bim.roof.preset.shed");
      case "flat":
        return t("bim.roof.preset.flat");
    }
  };

  const collabServerUrl = useSettingsStore.getState().drafting.collabServerUrl;
  const collabDisplayName = useSettingsStore.getState().drafting.collabDisplayName;
  const storedSession = getStoredServerSession(wsToHttpBase(collabServerUrl.trim() || "http://localhost:8080"));
  const currentUser = storedSession?.identity || collabDisplayName.trim() || "local";
  const worksetLock = guardBimWorksetEdit(drawing, first.id, currentUser);

  const activeViewForEdit = state.model.activeView();
  const inSectionOrElev =
    activeViewForEdit?.type === "section" || activeViewForEdit?.type === "elevation";
  const canLateralShift =
    inSectionOrElev &&
    (first.category === "door" ||
      first.category === "window" ||
      first.category === "opening" ||
      first.location?.kind === "line");
  const runLateralShift = (delta: number) => {
    const res = applySectionLateralEdit(state.model, first.id, delta, imperial ? 0 : 10);
    if (res.ok) {
      notifyBimState(drawing);
      syncEmitted(drawing, state.model, "LateralShift");
      const reselected = [...drawing.modelSpace().all()]
        .filter((e) => elementOfEmitted(e) === first.id)
        .map((e) => e.id);
      if (reselected.length > 0) {
        drawing.setSelection([reselected[0]!]);
      }
      const shiftedMsg = t("bim.sectionEdit.shifted", {
        delta: imperial ? `${mmToDisplayNumber(res.appliedDeltaMm, "in")}"` : String(res.appliedDeltaMm),
        pos: imperial ? formatBimLength(res.newPositionMm, baseUnit) : String(res.newPositionMm),
      });
      setLateralNotice(imperial ? shiftedMsg.replace(/ mm/g, "") : shiftedMsg);
    } else {
      setLateralNotice(t("bim.sectionEdit.refused", { reason: res.refused }));
    }
  };

  return (
    <div style={{ borderTop: "1px solid var(--border)", padding: "8px 10px", fontSize: 11.5 }}>
      {!worksetLock.allowed && (
        <div
          data-testid="bim-workset-lock-banner"
          style={{
            marginBottom: 8,
            padding: "5px 8px",
            borderRadius: 4,
            border: "1px solid var(--danger, #e06c75)",
            background: "color-mix(in srgb, var(--danger, #e06c75) 14%, transparent)",
            color: "var(--text)",
            fontSize: 11,
            fontWeight: 500,
          }}
        >
          {t("bim.workset.lockBanner", {
            user: worksetLock.lockedBy ?? "",
            workset: worksetLock.worksetName ?? "",
          })}
        </div>
      )}
      <fieldset
        disabled={!worksetLock.allowed}
        style={{
          border: 0,
          padding: 0,
          margin: 0,
          minWidth: 0,
          opacity: worksetLock.allowed ? 1 : 0.65,
        }}
      >
      {selectedList.length > 1 && (() => {
        const cats = new Set(selectedList.map((e) => e.category));
        const sharedCat = cats.size === 1 ? first.category : null;
        const sharedTypes = sharedCat ? state.model.types().filter((ty) => ty.category === sharedCat) : [];
        const hasOpenings = selectedList.some((e) => e.category === "door" || e.category === "window");
        const ids = selectedList.map((e) => e.id);
        const applyBulk = (patch: Parameters<typeof bulkUpdateBimElements>[2]) => {
          if (bulkUpdateBimElements(state.model, ids, patch) > 0) {
            notifyBimState(drawing);
            syncEmitted(drawing, state.model, "BulkEditBim");
          }
        };
        return (
          <div
            data-testid="bim-bulk-edit"
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 4,
              marginBottom: 6,
              padding: "6px",
              borderRadius: 4,
              border: "1px solid var(--accent)",
              background: "color-mix(in srgb, var(--accent) 8%, transparent)",
              fontSize: 10.5,
            }}
          >
            <strong style={{ fontSize: 11 }}>{t("bim.bulk.heading", { count: String(selectedList.length) })}</strong>
            {sharedTypes.length > 0 && (
              <Select
                ariaLabel={t("bim.bulk.type")}
                value={first.typeId}
                options={sharedTypes.map((ty) => ({ value: ty.id, label: ty.name }))}
                onChange={(v: string) => applyBulk({ typeId: v })}
              />
            )}
            {levels.length > 0 && (
              <Select
                ariaLabel={t("bim.bulk.level")}
                value={first.level}
                options={levels.map((lv) => ({ value: lv.id, label: lv.name }))}
                onChange={(v: string) => applyBulk({ level: v })}
              />
            )}
            {activeSpecs.length > 0 && (
              <Select
                ariaLabel={t("bim.bulk.spec")}
                value=""
                options={[
                  { value: "", label: t("bim.bulk.assignSpec") },
                  ...activeSpecs.map((s) => ({ value: s.id, label: s.code + " " + s.title })),
                ]}
                onChange={(v: string) => {
                  if (v) applyBulk({ specItemId: v });
                }}
              />
            )}
            {hasOpenings && (
              <div style={{ display: "flex", gap: 4 }}>
                <button
                  type="button"
                  data-testid="bim-bulk-flip-hand"
                  onClick={() => applyBulk({ flipHand: true })}
                  style={{
                    flex: 1,
                    padding: "3px 6px",
                    borderRadius: 3,
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    color: "var(--text)",
                    fontSize: 10.5,
                    cursor: "pointer",
                  }}
                >
                  {t("bim.bulk.flipHand")}
                </button>
                <button
                  type="button"
                  data-testid="bim-bulk-flip-facing"
                  onClick={() => applyBulk({ flipFacing: true })}
                  style={{
                    flex: 1,
                    padding: "3px 6px",
                    borderRadius: 3,
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    color: "var(--text)",
                    fontSize: 10.5,
                    cursor: "pointer",
                  }}
                >
                  {t("bim.bulk.flipFacing")}
                </button>
              </div>
            )}
          </div>
        );
      })()}
      {state.model.activeView() && (
        <div style={{ display: "flex", gap: 4, marginBottom: 6 }}>
          <button
            type="button"
            data-testid="bim-isolate-category"
            onClick={() => {
              const av = state.model.activeView();
              if (!av) return;
              state.model.addFilter({
                id: "filter:isolate",
                name: "Isolate",
                categories: [first.category],
                typeIds: [],
                hide: false,
              });
              if (!av.filterIds.includes("filter:isolate")) {
                av.filterIds = [...av.filterIds, "filter:isolate"];
              }
              notifyBimState(drawing);
              syncEmitted(drawing, state.model, "Isolate Category");
            }}
            style={{
              flex: 1,
              padding: "3px 6px",
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg)",
              color: "var(--text)",
              fontSize: 10.5,
              cursor: "pointer",
            }}
          >
            {t("bim.inspector.isolateCategory")}
          </button>
          {state.model.activeView()!.filterIds.includes("filter:isolate") && (
            <button
              type="button"
              data-testid="bim-show-all-categories"
              onClick={() => {
                const av = state.model.activeView();
                if (!av) return;
                av.filterIds = av.filterIds.filter((id) => id !== "filter:isolate");
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, "ResetFilter");
              }}
              style={{
                flex: 1,
                padding: "3px 6px",
                borderRadius: 3,
                border: "1px solid var(--accent)",
                background: "color-mix(in srgb, var(--accent) 14%, transparent)",
                color: "var(--accent)",
                fontSize: 10.5,
                cursor: "pointer",
              }}
            >
              {t("bim.inspector.showAllCategories")}
            </button>
          )}
          {(() => {
            const famId =
              typeof first.parameters[FAMILY_ID_PARAMETER] === "string"
                ? (first.parameters[FAMILY_ID_PARAMETER] as string)
                : undefined;
            if (!famId || !state.model.customFamilies().some((f) => f.id === famId)) return null;
            return (
              <button
                type="button"
                data-testid="bim-inspector-edit-family-canvas"
                onClick={() => openFamilyInCanvasTab(drawing, famId)}
                style={{
                  flex: 1,
                  padding: "3px 6px",
                  borderRadius: 3,
                  border: "1px solid var(--accent)",
                  background: "var(--bg)",
                  color: "var(--accent)",
                  fontSize: 10.5,
                  cursor: "pointer",
                }}
              >
                {t("bim.familyCanvas.editBtn")}
              </button>
            );
          })()}
        </div>
      )}
      {canLateralShift && (
        <div
          data-testid="bim-section-lateral-bar"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 4,
            marginBottom: 6,
            padding: "5px 6px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg)",
          }}
        >
          <span style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>
            {t("bim.sectionEdit.lateralTitle")}
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
            <button
              type="button"
              data-testid="bim-section-lateral-minus"
              onClick={() => runLateralShift(imperial ? -50.8 : -50)}
              style={{
                padding: "2px 6px",
                borderRadius: 3,
                border: "1px solid var(--border)",
                background: "var(--bg-panel)",
                color: "var(--text)",
                fontSize: 10.5,
                cursor: "pointer",
              }}
            >
              {imperial ? '-2"' : "-50"}
            </button>
            <button
              type="button"
              data-testid="bim-section-lateral-plus"
              onClick={() => runLateralShift(imperial ? 50.8 : 50)}
              style={{
                padding: "2px 6px",
                borderRadius: 3,
                border: "1px solid var(--border)",
                background: "var(--bg-panel)",
                color: "var(--text)",
                fontSize: 10.5,
                cursor: "pointer",
              }}
            >
              {imperial ? '+2"' : "+50"}
            </button>
            <input
              type="number"
              data-testid="bim-section-lateral-input"
              aria-label={imperial ? "in" : "mm"}
              value={lateralDelta}
              onChange={(e) => setLateralDelta(e.target.value)}
              style={{
                width: 60,
                padding: "2px 4px",
                borderRadius: 3,
                border: "1px solid var(--border)",
                background: "var(--bg-panel)",
                color: "var(--text)",
                fontSize: 10.5,
              }}
            />
            <span style={{ fontSize: 10, color: "var(--text-dim)" }}>{imperial ? "in" : "mm"}</span>
            <button
              type="button"
              data-testid="bim-section-lateral-shift"
              onClick={() =>
                runLateralShift(displayNumberToMm(Number(lateralDelta) || 0, imperial ? "in" : "mm"))
              }
              style={{
                padding: "2px 8px",
                borderRadius: 3,
                border: "1px solid var(--accent)",
                background: "var(--bg-panel)",
                color: "var(--accent)",
                fontSize: 10.5,
                cursor: "pointer",
              }}
            >
              {t("bim.sectionEdit.shift")}
            </button>
          </div>
          {lateralNotice && (
            <div
              data-testid="bim-section-lateral-notice"
              style={{ fontSize: 10, color: "var(--text-dim)" }}
            >
              {lateralNotice}
            </div>
          )}
        </div>
      )}
      <div
        style={{
          fontSize: 11,
          fontWeight: 600,
          textTransform: "uppercase",
          letterSpacing: 0.4,
          color: "var(--accent)",
          marginBottom: 6,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <span>{t("bim.inspector.heading")}</span>
        {selectedList.length > 1 && (
          <span
            data-testid="bim-batch-edit-badge"
            style={{
              fontSize: 9.5,
              padding: "1px 5px",
              borderRadius: 8,
              background: "rgba(124,77,255,0.16)",
              color: "var(--accent)",
            }}
          >
            {t("bim.inspector.batchCount", { count: String(selectedList.length) })}
          </span>
        )}
      </div>
      <div style={{ display: "flex", gap: 4, marginBottom: 6 }}>
        <button
          type="button"
          onClick={() => {
            if (selectedEntities.length === 0) return;
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            for (const ent of selectedEntities) {
              const b = entityBounds(ent);
              if (b.minX < minX) minX = b.minX;
              if (b.minY < minY) minY = b.minY;
              if (b.maxX > maxX) maxX = b.maxX;
              if (b.maxY > maxY) maxY = b.maxY;
            }
            if (Number.isFinite(minX)) {
              const pad = Math.max(500, Math.max(maxX - minX, maxY - minY) * 0.25);
              bus.emit("view:fitBounds", { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad });
            }
          }}
          style={{
            flex: 1,
            padding: "3px 6px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg)",
            color: "var(--text)",
            fontSize: 10.5,
            cursor: "pointer",
          }}
        >
          {t("bim.inspector.zoomTo")}
        </button>
        <button
          type="button"
          onClick={() => {
            const sameIds = new Set(
              state.model
                .elements()
                .filter((el) => el.typeId === first.typeId)
                .map((el) => el.id),
            );
            const ents = [...drawing.all()]
              .filter((ent) => {
                const own = elementOfEmitted(ent);
                return own ? sameIds.has(own) : false;
              })
              .map((ent) => ent.id);
            if (ents.length > 0) drawing.setSelection(ents);
          }}
          style={{
            flex: 1,
            padding: "3px 6px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg)",
            color: "var(--text)",
            fontSize: 10.5,
            cursor: "pointer",
          }}
        >
          {t("bim.inspector.selectSameType")}
        </button>
      </div>
      <div style={{ display: "flex", gap: 4, marginBottom: 6 }}>
        <button
          type="button"
          data-testid="bim-inspector-edit-type-btn"
          onClick={() =>
            bus.emit("dialog:bimAssembly", {
              category: first.category,
              typeId: first.typeId,
            })
          }
          style={{
            flex: 1,
            padding: "3px 6px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg)",
            color: "var(--text)",
            fontSize: 10.5,
            cursor: "pointer",
          }}
        >
          {t("bim.ctx.editType")}
        </button>
        <button
          type="button"
          data-testid="bim-inspector-copy-levels-btn"
          onClick={() =>
            bus.emit("dialog:bimCopyLevels", {
              elementIds: [...elements.keys()],
            })
          }
          style={{
            flex: 1,
            padding: "3px 6px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg)",
            color: "var(--text)",
            fontSize: 10.5,
            cursor: "pointer",
          }}
        >
          {t("bim.ctx.copyToLevels")}
        </button>
      </div>
      <div style={{ display: "flex", gap: 4, marginBottom: 6, flexWrap: "wrap" }}>
        {session && registry.get(`bim.${first.category}`) && (
          <button
            type="button"
            data-testid="bim-inspector-create-similar-btn"
            onClick={() => {
              updatePlacementOptions({
                typeId: first.typeId,
                levelId: first.level ?? "",
              });
              const def = registry.get(`bim.${first.category}`);
              if (def) void session.run(def).catch(() => {});
            }}
            style={{
              flex: "1 1 auto",
              padding: "3px 6px",
              borderRadius: 3,
              border: "1px solid var(--accent)",
              background: "color-mix(in srgb, var(--accent) 12%, transparent)",
              color: "var(--accent)",
              fontSize: 10.5,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {t("bim.createViewModal.createBtn") + " " + first.category}
          </button>
        )}
        <button
          type="button"
          data-testid="bim-inspector-assign-spec-btn"
          onClick={() => bus.emit("dialog:bimSpecAssign", undefined)}
          style={{
            flex: "1 1 auto",
            padding: "3px 6px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg)",
            color: "var(--text)",
            fontSize: 10.5,
            cursor: "pointer",
          }}
        >
          {t("specStudio.assignSpec")}
        </button>
        <button
          type="button"
          data-testid="bim-inspector-open-specs-btn"
          onClick={() => bus.emit("pane:mode", { documentId: drawing.id, mode: "specs" })}
          style={{
            flex: "1 1 auto",
            padding: "3px 6px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg)",
            color: "var(--text)",
            fontSize: 10.5,
            cursor: "pointer",
          }}
        >
          {t("workspace.mode.specs.short")}
        </button>
        <button
          type="button"
          data-testid="bim-inspector-open-schedules-btn"
          onClick={() => bus.emit("pane:mode", { documentId: drawing.id, mode: "schedules" })}
          style={{
            flex: "1 1 auto",
            padding: "3px 6px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg)",
            color: "var(--text)",
            fontSize: 10.5,
            cursor: "pointer",
          }}
        >
          {t("cmd.bim.takeoff.title")}
        </button>
        <button
          type="button"
          data-testid="bim-inspector-tag-all-btn"
          onClick={() => bus.emit("dialog:bimTagAll", undefined)}
          style={{
            flex: "1 1 auto",
            padding: "3px 6px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg)",
            color: "var(--text)",
            fontSize: 10.5,
            cursor: "pointer",
          }}
        >
          {t("bim.quickDialogs.applyTags")}
        </button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "82px 1fr", gap: "4px 8px", alignItems: "center" }}>
        <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.count")}</span>
        <span>{elements.size}</span>
        <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.category")}</span>
        <span style={{ textTransform: "capitalize" }}>{first.category}</span>
        <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.type")}</span>
        <span>
          {compatibleTypes.length > 1 ? (
            <Select
              value={first.typeId}
              ariaLabel={t("bim.inspector.type")}
              options={compatibleTypes.map((ty) => ({ value: ty.id, label: ty.name }))}
              onChange={(nextTypeId) => {
                for (const el of selectedList) {
                  if (el.category === first.category) el.typeId = nextTypeId;
                }
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, "Change Type");
              }}
            />
          ) : (
            typeObj?.name ?? first.typeId
          )}
        </span>
        <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.level")}</span>
        <span>
          <Select
            value={first.level}
            ariaLabel={t("bim.inspector.level")}
            options={levels.map((lv) => ({ value: lv.id, label: lv.name }))}
            onChange={(nextLevel) => {
              for (const el of selectedList) el.level = nextLevel;
              notifyBimState(drawing);
              syncEmitted(drawing, state.model, "Change Level");
            }}
          />
        </span>
        {categoryParams.map((p) => {
          const raw = first.parameters[p.key] ?? typeObj?.values[p.key];
          const numVal = typeof raw === "number" && Number.isFinite(raw) ? raw : undefined;
          const label = t(p.labelKey);
          const paramUnit: BimDisplayUnit | "deg" =
            p.key === "slope"
              ? "deg"
              : p.key === "height" && (first.category === "wall" || first.category === "mass")
                ? imperial
                  ? "ft"
                  : "mm"
                : imperial
                  ? "in"
                  : "mm";
          const allowZero =
            p.key === "slope" || p.key === "sillHeight" || p.key === "offset" || p.key === "overhang";
          return (
            <div key={p.key} style={{ display: "contents" }}>
              <span style={{ color: "var(--text-dim)" }}>{label}</span>
              <ParamNumberInput
                value={numVal}
                ariaLabel={label}
                unit={paramUnit}
                allowZero={allowZero}
                onCommit={(nextVal) => {
                  for (const el of selectedList) {
                    if (el.category === first.category) {
                      el.parameters = { ...el.parameters, [p.key]: nextVal };
                    }
                  }
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, "Edit Parameter");
                  if (inSectionOrElev) {
                    const editedIds = new Set(selectedList.map((el) => el.id));
                    const reselected = [...drawing.modelSpace().all()]
                      .filter((e) => {
                        const owner = elementOfEmitted(e);
                        return owner !== null && editedIds.has(owner);
                      })
                      .map((e) => e.id);
                    if (reselected.length > 0) drawing.setSelection([reselected[0]!]);
                  }
                }}
              />
            </div>
          );
        })}
        {showStructural && (
          <>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.structural")}</span>
            <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11 }}>
              <input
                type="checkbox"
                aria-label={t("bim.inspector.structural")}
                checked={structuralChecked}
                disabled={structuralAlways}
                onChange={(e) => {
                  for (const el of selectedList) {
                    el.parameters = { ...el.parameters, [STRUCTURAL_PARAMETER]: e.target.checked };
                  }
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, "Toggle Structural");
                }}
              />
              <span>{structuralAlways ? t("bim.inspector.structuralAlways") : t("bim.inspector.structuralToggle")}</span>
            </label>
          </>
        )}
        <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.spec")}</span>
        <span>
          {specDoc ? (
            <Select
              value={assignedTypeSpecId}
              ariaLabel={t("bim.inspector.spec")}
              options={[
                { value: "", label: t("bim.inspector.specNone") },
                ...activeSpecs.map((item) => ({
                  value: item.id,
                  label: item.code + " - " + item.title,
                })),
              ]}
              onChange={(val) => {
                if (!typeObj) return;
                assignSpecToType(state.model, typeObj.id, val.trim() || null);
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, "Assign Spec");
              }}
            />
          ) : (
            linkedSpec ? linkedSpec.code + " - " + linkedSpec.title : t("bim.inspector.specNone")
          )}
        </span>
        {linkedKeynote && (
          <>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.spec.field.keynote")}</span>
            <span>{linkedKeynote}</span>
          </>
        )}
        {phases.length > 0 && (
          <>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.phaseCreated")}</span>
            <span>
              <Select
                value={phaseCreatedVal}
                ariaLabel={t("bim.inspector.phaseCreated")}
                options={[
                  { value: "", label: t("bim.inspector.phaseNone") },
                  ...phases.map((ph) => ({ value: ph.id, label: ph.name })),
                ]}
                onChange={(val) => {
                  for (const el of selectedList) {
                    const next = { ...el.parameters };
                    if (val) next[PHASE_CREATED_PARAMETER] = val;
                    else delete next[PHASE_CREATED_PARAMETER];
                    el.parameters = next;
                  }
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, t("bim.inspector.phaseCreated"));
                }}
              />
            </span>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.phaseDemolished")}</span>
            <span>
              <Select
                value={phaseDemolishedVal}
                ariaLabel={t("bim.inspector.phaseDemolished")}
                options={[
                  { value: "", label: t("bim.inspector.phaseNone") },
                  ...phases.map((ph) => ({ value: ph.id, label: ph.name })),
                ]}
                onChange={(val) => {
                  for (const el of selectedList) {
                    const next = { ...el.parameters };
                    if (val) next[PHASE_DEMOLISHED_PARAMETER] = val;
                    else delete next[PHASE_DEMOLISHED_PARAMETER];
                    el.parameters = next;
                  }
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, t("bim.inspector.phaseDemolished"));
                }}
              />
            </span>
          </>
        )}
        {optionSets.length > 0 && (
          <>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.designOption")}</span>
            <span>
              <Select
                value={elementOptVal}
                ariaLabel={t("bim.inspector.designOption")}
                options={[
                  { value: "", label: t("bim.options.mainModel") },
                  ...optionSets.flatMap((set) =>
                    set.options.map((opt) => ({
                      value: opt.id,
                      label: set.name + ": " + opt.name,
                    })),
                  ),
                ]}
                onChange={(val) => {
                  for (const el of selectedList) {
                    const next = { ...el.parameters };
                    if (val) next[DESIGN_OPTION_PARAMETER] = val;
                    else delete next[DESIGN_OPTION_PARAMETER];
                    el.parameters = next;
                  }
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, t("bim.inspector.designOption"));
                }}
              />
            </span>
          </>
        )}
      </div>
      {first.category === "genericModel" && (
        <button
          type="button"
          data-testid="bim-component-rotate"
          style={{ ...inspectorBtnStyle, marginTop: 8, width: "100%" }}
          onClick={() => {
            for (const el of selectedList) {
              if (el.category === "genericModel") rotateComponent(el, 90);
            }
            notifyBimState(drawing);
            syncEmitted(drawing, state.model, t("bim.families.rotate90"));
          }}
        >
          {t("bim.families.rotate90")}
        </button>
      )}
      {listeningDims.length > 0 && (
        <div
          data-testid="bim-listening-dims"
          style={{
            marginTop: 8,
            paddingTop: 6,
            borderTop: "1px solid var(--border)",
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          <div style={{ fontSize: 10.5, textTransform: "uppercase", color: "var(--text-dim)" }}>
            {t("bim.listening.heading")}
          </div>
          {listeningDims.map((ld) => {
            const labelKey =
              ld.kind === "wallLength"
                ? "bim.listening.wallLength"
                : ld.kind === "wallToWall"
                  ? "bim.listening.wallToWall"
                  : ld.kind === "openingFromStart"
                    ? "bim.listening.fromStart"
                    : "bim.listening.fromEnd";
            const label = t(labelKey);
            const dimUnit: BimDisplayUnit =
              ld.kind === "wallLength" || ld.kind === "wallToWall"
                ? imperial
                  ? "ft"
                  : "mm"
                : imperial
                  ? "in"
                  : "mm";
            return (
              <div
                key={ld.id}
                style={{ display: "grid", gridTemplateColumns: "82px 1fr", gap: "4px 8px", alignItems: "center" }}
              >
                <span style={{ color: "var(--text-dim)", fontSize: 11 }}>{label}</span>
                <ParamNumberInput
                  value={imperial ? ld.valueMm : Math.round(ld.valueMm)}
                  ariaLabel={label}
                  unit={dimUnit}
                  onCommit={(nextVal) => {
                    const res = applyListeningDim(state.model, ld, nextVal);
                    if (res.ok) {
                      notifyBimState(drawing);
                      syncEmitted(drawing, state.model, "Listening Dim");
                    }
                  }}
                />
              </div>
            );
          })}
        </div>
      )}
      {(first.category === "door" || first.category === "window") && (
        <div
          style={{
            marginTop: 8,
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gap: 6,
          }}
        >
          <button
            type="button"
            data-testid="bim-flip-hand"
            style={inspectorBtnStyle}
            onClick={() => {
              for (const el of selectedList) {
                if (el.category === "door" || el.category === "window") {
                  el.parameters = {
                    ...el.parameters,
                    [FLIP_HAND_PARAMETER]: !el.parameters[FLIP_HAND_PARAMETER],
                  };
                }
              }
              notifyBimState(drawing);
              syncEmitted(drawing, state.model, t("bim.inspector.flipHand"));
            }}
          >
            {t("bim.inspector.flipHand")}
          </button>
          <button
            type="button"
            data-testid="bim-flip-swing"
            style={inspectorBtnStyle}
            onClick={() => {
              for (const el of selectedList) {
                if (el.category === "door" || el.category === "window") {
                  el.parameters = {
                    ...el.parameters,
                    [FLIP_FACING_PARAMETER]: !el.parameters[FLIP_FACING_PARAMETER],
                  };
                }
              }
              notifyBimState(drawing);
              syncEmitted(drawing, state.model, t("bim.inspector.flipSwing"));
            }}
          >
            {t("bim.inspector.flipSwing")}
          </button>
        </div>
      )}
      {first.category === "door" && (() => {
        const db = readDoorBuildout(state.model, first);
        return (
          <div style={{ marginTop: 8, display: "grid", gridTemplateColumns: "82px 1fr", gap: "4px 8px", alignItems: "center" }}>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.assembly.doorOperation")}</span>
            <Select
              value={db.operation}
              ariaLabel={t("bim.assembly.doorOperation")}
              options={DOOR_OPERATIONS.map((op) => ({ value: op, label: op }))}
              onChange={(val) => {
                for (const el of selectedList) {
                  if (el.category === "door") {
                    el.parameters = { ...el.parameters, [DOOR_OPERATION_PARAMETER]: val };
                  }
                }
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, t("bim.assembly.doorOperation"));
              }}
            />
            <span style={{ color: "var(--text-dim)" }}>{t("bim.assembly.doorGlazing")}</span>
            <Select
              value={db.glazing}
              ariaLabel={t("bim.assembly.doorGlazing")}
              options={DOOR_LEAF_GLAZINGS.map((g) => ({ value: g, label: g }))}
              onChange={(val) => {
                for (const el of selectedList) {
                  if (el.category === "door") {
                    el.parameters = { ...el.parameters, [DOOR_GLAZING_PARAMETER]: val };
                  }
                }
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, t("bim.assembly.doorGlazing"));
              }}
            />
          </div>
        );
      })()}
      {first.category === "window" && (() => {
        const wb = readWindowBuildout(state.model, first);
        const gridKey = `${wb.muntinRows}x${wb.muntinCols}`;
        const gridPresets = ["1x1", "2x2", "3x2", "4x2", "3x3"] as const;
        return (
          <div style={{ marginTop: 8, display: "grid", gridTemplateColumns: "82px 1fr", gap: "4px 8px", alignItems: "center" }}>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.assembly.windowOperation")}</span>
            <Select
              value={wb.operation}
              ariaLabel={t("bim.assembly.windowOperation")}
              options={WINDOW_OPERATIONS.map((op) => ({ value: op, label: op }))}
              onChange={(val) => {
                for (const el of selectedList) {
                  if (el.category === "window") {
                    el.parameters = { ...el.parameters, [WINDOW_OPERATION_PARAMETER]: val };
                  }
                }
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, t("bim.assembly.windowOperation"));
              }}
            />
            <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.muntinGrid")}</span>
            <Select
              value={(gridPresets as readonly string[]).includes(gridKey) ? gridKey : "1x1"}
              ariaLabel={t("bim.inspector.muntinGrid")}
              options={gridPresets.map((g) => ({ value: g, label: g }))}
              onChange={(val) => {
                const [hStr, vStr] = val.split("x");
                const mh = Math.max(1, Number(hStr) || 1);
                const mv = Math.max(1, Number(vStr) || 1);
                for (const el of selectedList) {
                  if (el.category === "window") {
                    el.parameters = {
                      ...el.parameters,
                      [MUNTIN_ROWS_PARAMETER]: mh,
                      [MUNTIN_COLS_PARAMETER]: mv,
                    };
                  }
                }
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, t("bim.inspector.muntinGrid"));
              }}
            />
          </div>
        );
      })()}
      {first.category === "stair" && (() => {
        const curConst = String(
          first.parameters[STAIR_CONSTRUCTION_PARAMETER] ??
            state.model.type(first.typeId)?.values[STAIR_CONSTRUCTION_PARAMETER] ??
            "closedStringer",
        );
        return (
          <div style={{ marginTop: 8, display: "grid", gridTemplateColumns: "82px 1fr", gap: "4px 8px", alignItems: "center" }}>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.assembly.stairConstruction")}</span>
            <Select
              value={curConst}
              ariaLabel={t("bim.assembly.stairConstruction")}
              options={STAIR_CONSTRUCTIONS.map((c) => ({ value: c, label: c }))}
              onChange={(val) => {
                for (const el of selectedList) {
                  if (el.category === "stair") {
                    el.parameters = { ...el.parameters, [STAIR_CONSTRUCTION_PARAMETER]: val };
                  }
                }
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, t("bim.assembly.stairConstruction"));
              }}
            />
          </div>
        );
      })()}
      {first.category === "ceiling" && (() => {
        const curStyle = readCeilingStyle(state.model, first);
        return (
          <div style={{ marginTop: 8, display: "grid", gridTemplateColumns: "82px 1fr", gap: "4px 8px", alignItems: "center" }}>
            <span style={{ color: "var(--text-dim)" }}>{t("bim.assembly.ceilingStyle")}</span>
            <Select
              value={curStyle}
              ariaLabel={t("bim.assembly.ceilingStyle")}
              options={CEILING_STYLES.map((s) => ({ value: s, label: s }))}
              onChange={(val) => {
                for (const el of selectedList) {
                  if (el.category === "ceiling") {
                    el.parameters = { ...el.parameters, [CEILING_STYLE_PARAMETER]: val };
                  }
                }
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, t("bim.assembly.ceilingStyle"));
              }}
            />
          </div>
        );
      })()}
      {first.category === "wall" && allRoofs.length > 0 && (
        <div style={{ marginTop: 8, display: "grid", gridTemplateColumns: "82px 1fr", gap: "4px 8px", alignItems: "center" }}>
          <span style={{ color: "var(--text-dim)" }}>{t("bim.inspector.attachRoof")}</span>
          <Select
            value={attachedRoofId}
            ariaLabel={t("bim.inspector.attachRoof")}
            options={[
              { value: "", label: t("bim.inspector.attachRoofNone") },
              ...allRoofs.map((r, idx) => ({
                value: r.id,
                label: t("bim.inspector.roofItem") + " " + String(idx + 1) + " (" + r.id + ")",
              })),
            ]}
            onChange={(val) => {
              const wallIds = selectedList.filter((e) => e.category === "wall").map((e) => e.id);
              if (val) attachWallsToRoof(state.model, wallIds, val);
              else detachWallsFromRoof(state.model, wallIds);
              notifyBimState(drawing);
              syncEmitted(
                drawing,
                state.model,
                val ? t("cmd.bim.attachRoof.title") : t("cmd.bim.detachRoof.title"),
              );
            }}
          />
        </div>
      )}
      {first.category === "roof" && (
        <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ fontSize: 10.5, textTransform: "uppercase", color: "var(--text-dim)" }}>
            {t("bim.roof.shapeHeading")}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4 }}>
            {ROOF_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                data-testid={`bim-roof-preset-${preset}`}
                style={inspectorBtnStyle}
                onClick={() => {
                  for (const el of selectedList) {
                    if (el.category === "roof") applyRoofPreset(state.model, el, preset);
                  }
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, t("bim.roof.shapeHeading"));
                }}
              >
                {presetLabel(preset)}
              </button>
            ))}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4 }}>
            <button
              type="button"
              data-testid="bim-roof-add-fascia"
              style={inspectorBtnStyle}
              onClick={() => {
                for (const el of selectedList) {
                  if (el.category === "roof") addRoofTrimAllEdges(state.model, el, "fascia");
                }
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, t("bim.roof.addFascia"));
              }}
            >
              {t("bim.roof.addFascia")}
            </button>
            <button
              type="button"
              data-testid="bim-roof-add-gutter"
              style={inspectorBtnStyle}
              onClick={() => {
                for (const el of selectedList) {
                  if (el.category === "roof") addRoofTrimAllEdges(state.model, el, "gutter");
                }
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, t("bim.roof.addGutter"));
              }}
            >
              {t("bim.roof.addGutter")}
            </button>
          </div>
        </div>
      )}
      {hasRoomTagOffset && (
        <button
          type="button"
          data-testid="bim-room-reset-tag"
          style={{ ...inspectorBtnStyle, marginTop: 8, width: "100%" }}
          onClick={() => {
            for (const el of selectedList) {
              if (el.category !== "room") continue;
              const next = { ...el.parameters };
              delete next[ROOM_TAG_OFFSET_X_PARAMETER];
              delete next[ROOM_TAG_OFFSET_Y_PARAMETER];
              el.parameters = next;
            }
            notifyBimState(drawing);
            syncEmitted(drawing, state.model, t("bim.inspector.resetRoomTag"));
          }}
        >
          {t("bim.inspector.resetRoomTag")}
        </button>
      )}
      {selectedList.length > 0 && (() => {
        const selectedWalls = selectedList.filter((el) => el.category === "wall");
        const canSplit = selectedWalls.length === 1 && (selectedWalls[0]!.location?.kind === "line" || selectedWalls[0]!.location?.kind === "arc");
        const canTrim = selectedWalls.length === 2;
        const canAlign = selectedList.length === 2;
        const canMatch = selectedList.length >= 2 && selectedList.every((el) => el.category === selectedList[0]!.category);
        if (!canSplit && !canTrim && !canAlign && !canMatch) return null;
        return (
          <div
            data-testid="bim-direct-edit-bar"
            style={{
              marginTop: 8,
              paddingTop: 6,
              borderTop: "1px solid var(--border)",
              display: "flex",
              flexDirection: "column",
              gap: 4,
            }}
          >
            <div style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)", textTransform: "uppercase" }}>
              {t("bim.inspector.directEdit")}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4 }}>
              {canSplit && (
                <button
                  type="button"
                  data-testid="bim-edit-split"
                  style={inspectorBtnStyle}
                  onClick={() => {
                    const res = splitWallAtPoint(state.model, selectedWalls[0]!.id);
                    if (res.ok) {
                      notifyBimState(drawing);
                      syncEmitted(drawing, state.model, t("bim.edit.splitWall"));
                    }
                  }}
                >
                  {t("bim.edit.splitWall")}
                </button>
              )}
              {canTrim && (
                <button
                  type="button"
                  data-testid="bim-edit-trim"
                  style={inspectorBtnStyle}
                  onClick={() => {
                    const res = trimWallsToCorner(state.model, selectedWalls[0]!.id, selectedWalls[1]!.id);
                    if (res.ok) {
                      notifyBimState(drawing);
                      syncEmitted(drawing, state.model, t("bim.edit.trimCorner"));
                    }
                  }}
                >
                  {t("bim.edit.trimCorner")}
                </button>
              )}
              {canAlign && (
                <button
                  type="button"
                  data-testid="bim-edit-align"
                  style={inspectorBtnStyle}
                  onClick={() => {
                    const res = alignBimElement(state.model, selectedList[1]!.id, selectedList[0]!.id);
                    if (res.ok) {
                      notifyBimState(drawing);
                      syncEmitted(drawing, state.model, t("bim.edit.align"));
                    }
                  }}
                >
                  {t("bim.edit.align")}
                </button>
              )}
              {canMatch && (
                <button
                  type="button"
                  data-testid="bim-edit-match"
                  style={inspectorBtnStyle}
                  onClick={() => {
                    const res = matchBimProperties(
                      state.model,
                      selectedList[0]!.id,
                      selectedList.slice(1).map((el) => el.id),
                    );
                    if (res.ok) {
                      notifyBimState(drawing);
                      syncEmitted(drawing, state.model, t("bim.edit.matchProps"));
                    }
                  }}
                >
                  {t("bim.edit.matchProps")}
                </button>
              )}
            </div>
          </div>
        );
      })()}
      {selectedList.length > 0 && (() => {
        const primaryEl = selectedList[0]!;
        const customDefs = state.model.projectParametersForCategory(primaryEl.category);
        if (customDefs.length === 0) return null;
        return (
          <div
            data-testid="bim-inspector-project-params"
            style={{
              marginTop: 8,
              paddingTop: 6,
              borderTop: "1px solid var(--border)",
              display: "flex",
              flexDirection: "column",
              gap: 4,
            }}
          >
            <div style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)", textTransform: "uppercase" }}>
              {t("bim.params.heading")}
            </div>
            {customDefs.map((def) => {
              const curVal = resolveProjectParamValue(state.model, primaryEl, def);
              const strVal = curVal === null ? "" : String(curVal);
              const commit = (raw: string | boolean) => {
                const nextVal =
                  def.kind === "yesNo"
                    ? Boolean(raw)
                    : def.kind === "number" || def.kind === "length" || def.kind === "area"
                      ? String(raw).trim() === ""
                        ? null
                        : Number(raw)
                      : String(raw);
                for (const el of selectedList) {
                  if (def.categories.includes(el.category)) {
                    setProjectParamValue(state.model, el, def, nextVal);
                  }
                }
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, t("bim.params.heading"));
              };
              const defLabel = def.name;
              return (
                <div
                  key={def.id}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
                    gap: 4,
                    alignItems: "center",
                    fontSize: 11,
                  }}
                >
                  <span style={{ color: "var(--text-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {defLabel}
                  </span>
                  {def.kind === "yesNo" ? (
                    <input
                      type="checkbox"
                      checked={curVal === true}
                      onChange={(e) => commit(e.target.checked)}
                    />
                  ) : def.kind === "choice" && def.choices?.length ? (
                    <Select
                      ariaLabel={defLabel}
                      value={strVal}
                      options={[
                        { value: "", label: "—" },
                        ...def.choices.map((c) => ({ value: c, label: c })),
                      ]}
                      onChange={(v) => commit(v)}
                    />
                  ) : (
                    <input
                      type={def.kind === "number" || def.kind === "length" || def.kind === "area" ? "number" : "text"}
                      defaultValue={strVal}
                      key={`${primaryEl.id}:${def.id}:${strVal}`}
                      style={{
                        minWidth: 0,
                        width: "100%",
                        padding: "2px 4px",
                        border: "1px solid var(--border)",
                        borderRadius: 2,
                        background: "var(--bg)",
                        color: "var(--text)",
                        fontSize: 11,
                      }}
                      onBlur={(e) => commit(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commit(e.currentTarget.value);
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        );
      })()}
      {first.category === "wall" && typeObj && (() => {
        const curWrap = readWrapping(typeObj.values[WRAPPING_PARAMETER] ?? null);
        const curStacked = readStackedSubWalls(
          first.parameters[STACKED_SUBWALLS_PARAMETER] ??
            typeObj.values[STACKED_SUBWALLS_PARAMETER] ??
            null,
        );
        const curProfiles = readWallProfiles(
          first.parameters[WALL_PROFILES_PARAMETER] ??
            typeObj.values[WALL_PROFILES_PARAMETER] ??
            null,
        );
        const wrapLabel = (w: Wrapping): StringKey =>
          w === "inserts"
            ? "bim.envelope.wrapInserts"
            : w === "ends"
              ? "bim.envelope.wrapEnds"
              : w === "both"
                ? "bim.envelope.wrapBoth"
                : "bim.envelope.wrapNone";
        const presetLabel = (p: WallProfilePreset): StringKey =>
          p === "cornice"
            ? "bim.envelope.preset.cornice"
            : p === "stringcourse"
              ? "bim.envelope.preset.stringcourse"
              : p === "parapetCap"
                ? "bim.envelope.preset.parapetCap"
                : p === "revealGroove"
                  ? "bim.envelope.preset.revealGroove"
                  : "bim.envelope.preset.baseboard";
        return (
          <div
            data-testid="bim-wall-envelope-section"
            style={{
              marginTop: 8,
              paddingTop: 6,
              borderTop: "1px solid var(--border)",
              display: "flex",
              flexDirection: "column",
              gap: 4,
            }}
          >
            <div style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)", textTransform: "uppercase" }}>
              {t("bim.envelope.heading")}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.3fr)", gap: 4, alignItems: "center", fontSize: 11 }}>
              <span style={{ color: "var(--text-dim)" }}>{t("bim.envelope.wrapping")}</span>
              <Select
                ariaLabel={t("bim.envelope.wrapping")}
                value={curWrap}
                options={(["none", "inserts", "ends", "both"] as const).map((w) => ({
                  value: w,
                  label: t(wrapLabel(w)),
                }))}
                onChange={(val) => {
                  typeObj.values[WRAPPING_PARAMETER] = val;
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, t("bim.envelope.wrapping"));
                }}
              />
            </div>
            <button
              type="button"
              data-testid="bim-wall-stack-toggle"
              style={{ ...inspectorBtnStyle, width: "100%" }}
              onClick={() => {
                const next = { ...first.parameters };
                if (curStacked.length > 0) {
                  delete next[STACKED_SUBWALLS_PARAMETER];
                } else {
                  const encoded = writeStackedSubWalls(DEFAULT_STACKED_WAINSCOT);
                  if (encoded) next[STACKED_SUBWALLS_PARAMETER] = encoded;
                }
                first.parameters = next;
                notifyBimState(drawing);
                syncEmitted(drawing, state.model, t("bim.envelope.heading"));
              }}
            >
              {curStacked.length > 0 ? t("bim.envelope.stackedClear") : t("bim.envelope.stackedApply")}
            </button>
            <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>{t("bim.envelope.profiles")}</div>
            <div style={{ display: "flex", gap: 4 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Select
                  ariaLabel={t("bim.envelope.profiles")}
                  value={profilePreset}
                  options={WALL_PROFILE_PRESET_IDS.map((p) => ({
                    value: p,
                    label: t(presetLabel(p)),
                  }))}
                  onChange={(val) => setProfilePreset(val as WallProfilePreset)}
                />
              </div>
              <button
                type="button"
                data-testid="bim-wall-profile-add"
                style={{ ...inspectorBtnStyle, flexShrink: 0 }}
                onClick={() => {
                  const nextList = [
                    ...curProfiles,
                    { id: state.model.mint(), ...WALL_PROFILE_PRESETS[profilePreset] },
                  ];
                  const next = { ...first.parameters };
                  const encoded = writeWallProfiles(nextList);
                  if (encoded) next[WALL_PROFILES_PARAMETER] = encoded;
                  first.parameters = next;
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, t("bim.envelope.profiles"));
                }}
              >
                {t("bim.envelope.addProfile")}
              </button>
            </div>
            {curProfiles.map((prof) => {
              const pName = t(presetLabel(prof.preset));
              return (
                <div
                  key={prof.id}
                  style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4, fontSize: 11 }}
                >
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {pName}
                  </span>
                  <button
                    type="button"
                    style={{ ...inspectorBtnStyle, padding: "2px 6px", fontSize: 10 }}
                    onClick={() => {
                      const nextList = curProfiles.filter((item) => item.id !== prof.id);
                      const next = { ...first.parameters };
                      const encoded = writeWallProfiles(nextList);
                      if (encoded) next[WALL_PROFILES_PARAMETER] = encoded;
                      else delete next[WALL_PROFILES_PARAMETER];
                      first.parameters = next;
                      notifyBimState(drawing);
                      syncEmitted(drawing, state.model, t("bim.envelope.profiles"));
                    }}
                  >
                    {t("bim.envelope.removeProfile")}
                  </button>
                </div>
              );
            })}
          </div>
        );
      })()}
      {first.category === "floor" && first.location?.kind === "boundary" && (() => {
        const curSlope = readSlabSlope(first.parameters[SLAB_SLOPE_PARAMETER] ?? null);
        const pts = normalisedBoundary(first.location.points);
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        let sx = 0;
        let sy = 0;
        for (const p of pts) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
          sx += p.x;
          sy += p.y;
        }
        const midY = pts.length > 0 ? (minY + maxY) / 2 : 0;
        const cx = pts.length > 0 ? sx / pts.length : 0;
        const cy = pts.length > 0 ? sy / pts.length : 0;
        const slopeSummary =
          curSlope?.kind === "arrow"
            ? t("bim.slabSlope.activeArrow", { percent: slabSlopeGrade(curSlope).percent.toFixed(1) })
            : curSlope?.kind === "points"
              ? t("bim.slabSlope.activeDrain", { count: curSlope.points.length })
              : null;
        return (
          <div
            data-testid="bim-slab-slope-section"
            style={{
              marginTop: 8,
              paddingTop: 6,
              borderTop: "1px solid var(--border)",
              display: "flex",
              flexDirection: "column",
              gap: 4,
            }}
          >
            <div style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)", textTransform: "uppercase" }}>
              {t("bim.slabSlope.heading")}
            </div>
            {slopeSummary && (
              <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{slopeSummary}</div>
            )}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
              <button
                type="button"
                data-testid="bim-slab-slope-arrow"
                style={inspectorBtnStyle}
                onClick={() => {
                  const run = Math.max(100, maxX - minX);
                  const encoded = writeSlabSlope({
                    kind: "arrow",
                    tail: { x: minX, y: midY },
                    head: { x: maxX, y: midY },
                    tailOffset: 0,
                    headOffset: run * 0.02,
                  });
                  if (!encoded) return;
                  first.parameters = { ...first.parameters, [SLAB_SLOPE_PARAMETER]: encoded };
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, t("bim.slabSlope.heading"));
                }}
              >
                {t("bim.slabSlope.arrow2")}
              </button>
              <button
                type="button"
                data-testid="bim-slab-slope-drain"
                style={inspectorBtnStyle}
                onClick={() => {
                  const encoded = writeSlabSlope({
                    kind: "points",
                    points: [{ id: state.model.mint(), x: cx, y: cy, elevationOffset: -50 }],
                  });
                  if (!encoded) return;
                  first.parameters = { ...first.parameters, [SLAB_SLOPE_PARAMETER]: encoded };
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, t("bim.slabSlope.heading"));
                }}
              >
                {t("bim.slabSlope.drain")}
              </button>
            </div>
            {curSlope && (
              <button
                type="button"
                data-testid="bim-slab-slope-clear"
                style={{ ...inspectorBtnStyle, width: "100%" }}
                onClick={() => {
                  const next = { ...first.parameters };
                  delete next[SLAB_SLOPE_PARAMETER];
                  first.parameters = next;
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, t("bim.slabSlope.heading"));
                }}
              >
                {t("bim.slabSlope.clear")}
              </button>
            )}
          </div>
        );
      })()}
      {first.category === "wall" && first.location?.kind === "line" && (() => {
        const elevProf = readWallElevationProfile(first.parameters[WALL_ELEVATION_PROFILE_PARAMETER]);
        const baseH = Number(first.parameters.height ?? state.model.type(first.typeId)?.values.height ?? 3000);
        const applyProf = (verts: readonly { t: number; height: number }[] | null) => {
          const next = { ...first.parameters };
          if (!verts) delete next[WALL_ELEVATION_PROFILE_PARAMETER];
          else next[WALL_ELEVATION_PROFILE_PARAMETER] = writeWallElevationProfile(verts);
          first.parameters = next;
          notifyBimState(drawing);
          syncEmitted(drawing, state.model, t("bim.wallElev.heading"));
        };
        return (
          <div
            data-testid="bim-wall-elev-profile-section"
            style={{
              marginTop: 8,
              paddingTop: 8,
              borderTop: "1px solid var(--border)",
              display: "flex",
              flexDirection: "column",
              gap: 5,
            }}
          >
            <div style={{ fontSize: 10.5, fontWeight: 600, color: "var(--accent)", textTransform: "uppercase" }}>
              {t("bim.wallElev.heading")}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4 }}>
              <button
                type="button"
                data-testid="bim-wall-elev-sloped"
                style={inspectorBtnStyle}
                onClick={() => applyProf(makeSlopedWallProfile(baseH, baseH + 900))}
              >
                {t("bim.wallElev.sloped")}
              </button>
              <button
                type="button"
                data-testid="bim-wall-elev-gable"
                style={inspectorBtnStyle}
                onClick={() => applyProf(makeGableWallProfile(baseH, baseH + 1200, 0.5))}
              >
                {t("bim.wallElev.gable")}
              </button>
              <button
                type="button"
                data-testid="bim-wall-elev-parapet"
                style={inspectorBtnStyle}
                onClick={() => applyProf(makeSteppedParapetProfile(baseH, baseH + 600))}
              >
                {t("bim.wallElev.parapet")}
              </button>
              <button
                type="button"
                data-testid="bim-wall-elev-reset"
                disabled={!elevProf}
                style={inspectorBtnStyle}
                onClick={() => applyProf(null)}
              >
                {t("bim.wallElev.reset")}
              </button>
            </div>
          </div>
        );
      })()}
      {first.category === "curtainWall" && (() => {
        const solved = solveCurtainWall(state.model, first);
        if ("refusal" in solved) return null;
        const sol = solved.solution;
        const overrides = readOverrides(first.parameters[GRID_OVERRIDES_PARAMETER]);
        const maxU = Math.max(0, ...sol.panels.map((p) => p.u));
        const maxV = Math.max(0, ...sol.panels.map((p) => p.v));
        const cyclePanel = (u: number, v: number, currentKind: string) => {
          const idx = CURTAIN_PANEL_KINDS.findIndex((k) => k.toLowerCase() === currentKind.toLowerCase());
          const nextKind: CurtainPanelKind = CURTAIN_PANEL_KINDS[(idx + 1) % CURTAIN_PANEL_KINDS.length]!;
          setCurtainPanelType(first, u, v, nextKind);
          notifyBimState(drawing);
          syncEmitted(drawing, state.model, t("bim.cw.heading"));
        };
        return (
          <div
            data-testid="bim-curtain-wall-editor"
            style={{
              marginTop: 8,
              paddingTop: 8,
              borderTop: "1px solid var(--border)",
              display: "flex",
              flexDirection: "column",
              gap: 6,
            }}
          >
            <div style={{ fontSize: 10.5, fontWeight: 600, color: "var(--accent)", textTransform: "uppercase" }}>
              {t("bim.cw.heading")}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4 }}>
              <button
                type="button"
                data-testid="bim-cw-add-u"
                style={inspectorBtnStyle}
                onClick={() => {
                  const mid = Math.round(sol.length * (0.35 + (overrides.length % 5) * 0.1));
                  addCurtainGridOverride(first, state.model.mint(), { kind: "add", direction: "u", at: mid });
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, t("bim.cw.heading"));
                }}
              >
                {t("bim.cw.addU")}
              </button>
              <button
                type="button"
                data-testid="bim-cw-add-v"
                style={inspectorBtnStyle}
                onClick={() => {
                  const mid = Math.round(sol.height * (0.35 + (overrides.length % 4) * 0.12));
                  addCurtainGridOverride(first, state.model.mint(), { kind: "add", direction: "v", at: mid });
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, t("bim.cw.heading"));
                }}
              >
                {t("bim.cw.addV")}
              </button>
            </div>
            {overrides.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                {overrides.map((ov) => (
                  <button
                    key={ov.id}
                    type="button"
                    style={{ ...inspectorBtnStyle, fontSize: 10 }}
                    onClick={() => {
                      removeCurtainGridOverride(first, ov.id);
                      notifyBimState(drawing);
                      syncEmitted(drawing, state.model, t("bim.cw.heading"));
                    }}
                  >
                    {[ov.direction.toUpperCase(), ov.kind === "add" || ov.kind === "move" ? String(Math.round(ov.at)) : String(ov.index), "×"].join(" ")}
                  </button>
                ))}
              </div>
            )}
            <div style={{ fontSize: 10, color: "var(--text-dim)" }}>{t("bim.cw.panelHint")}</div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: `repeat(${maxU + 1}, minmax(0, 1fr))`,
                gap: 3,
              }}
            >
              {Array.from({ length: maxV + 1 }, (_, ri) => maxV - ri).flatMap((v) =>
                Array.from({ length: maxU + 1 }, (_, u) => {
                  const cell = sol.panels.find((p) => p.u === u && p.v === v);
                  const kind = cell?.typeName ?? "Glazed";
                  return (
                    <button
                      key={`${u},${v}`}
                      type="button"
                      data-testid={`bim-cw-cell-${u}-${v}`}
                      onClick={() => cyclePanel(u, v, kind)}
                      style={{
                        padding: "4px 2px",
                        fontSize: 9.5,
                        borderRadius: 3,
                        border: "1px solid var(--border)",
                        background:
                          kind === "Spandrel"
                            ? "#334155"
                            : kind === "Louver"
                              ? "#475569"
                              : kind === "Empty"
                                ? "transparent"
                                : "rgba(56,189,248,0.18)",
                        color: "var(--text)",
                        cursor: "pointer",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {kind.slice(0, 4)}
                    </button>
                  );
                }),
              )}
            </div>
          </div>
        );
      })()}
      {isBimMepRun(first) && (
        <div
          data-testid="bim-mep-run-inspector"
          style={{
            marginTop: 8,
            paddingTop: 8,
            borderTop: "1px solid var(--border)",
            display: "flex",
            flexDirection: "column",
            gap: 5,
          }}
        >
          <div style={{ fontSize: 10.5, fontWeight: 600, color: "var(--accent)", textTransform: "uppercase" }}>
            {t("bim.mep.inspectorHeading")}
          </div>
          <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 11 }}>
            <span>{t("bim.mep.system")}</span>
            <div style={{ minWidth: 120 }}>
              <Select
                ariaLabel={t("bim.mep.system")}
                value={String(first.parameters[MEP_SYSTEM_PARAMETER] ?? "supply_air")}
                options={BIM_MEP_SYSTEMS.map((sys) => ({ value: sys, label: sys }))}
                onChange={(next) => {
                  first.parameters = { ...first.parameters, [MEP_SYSTEM_PARAMETER]: next };
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, t("bim.mep.inspectorHeading"));
                }}
              />
            </div>
          </label>
          <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 11 }}>
            <span>{t("bim.mep.elevation")}</span>
            <div style={{ width: 88 }}>
              <ParamNumberInput
                value={Number(first.parameters[MEP_ELEVATION_PARAMETER] ?? 2400)}
                ariaLabel={t("bim.mep.elevation")}
                unit={imperial ? "ft" : "mm"}
                allowZero
                onCommit={(next) => {
                  first.parameters = { ...first.parameters, [MEP_ELEVATION_PARAMETER]: next };
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, t("bim.mep.inspectorHeading"));
                }}
              />
            </div>
          </label>
          <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 11 }}>
            <span>{t("bim.mep.size")}</span>
            <div style={{ width: 88 }}>
              <ParamNumberInput
                value={Number(first.parameters[MEP_WIDTH_PARAMETER] ?? first.parameters[MEP_DIAMETER_PARAMETER] ?? 250)}
                ariaLabel={t("bim.mep.size")}
                unit={imperial ? "in" : "mm"}
                onCommit={(next) => {
                  const v = Math.max(25, next);
                  first.parameters = {
                    ...first.parameters,
                    [MEP_WIDTH_PARAMETER]: v,
                    [MEP_DIAMETER_PARAMETER]: v,
                    [MEP_HEIGHT_PARAMETER]: Math.round(v * 0.7),
                  };
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, t("bim.mep.inspectorHeading"));
                }}
              />
            </div>
          </label>
        </div>
      )}
      {first.category === "room" && (
        <button
          type="button"
          data-testid="bim-room-interior-elevs"
          style={{ ...inspectorBtnStyle, marginTop: 8, width: "100%" }}
          onClick={() => {
            createInteriorElevationSet(
              state.model,
              first,
              state.model.activeView() ?? undefined,
            );
            notifyBimState(drawing);
            syncEmitted(drawing, state.model, t("bim.interiorElev.create"));
          }}
        >
          {t("bim.interiorElev.create")}
        </button>
      )}
      {generatedSelection.length > 0 && (
        <button
          type="button"
          style={{
            marginTop: 8,
            width: "100%",
            padding: "4px 8px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg-panel)",
            color: "var(--text)",
            cursor: "pointer",
            font: "inherit",
          }}
          onClick={() => detachBimSelection(drawing, generatedSelection)}
        >
          {t("bim.inspector.detach")}
        </button>
      )}
      </fieldset>
    </div>
  );
}

const inspectorBtnStyle: React.CSSProperties = {
  minWidth: 0,
  padding: "4px 6px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 11,
};
