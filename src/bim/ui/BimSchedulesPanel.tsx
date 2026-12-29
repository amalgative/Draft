import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { entityBounds, type TableEntity } from "../../engine/scene/entity";
import { historyFor } from "../../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { makeTable, withCells } from "../../commands/draw/tableCommands";
import { Select } from "../../ui/common/Select";
import { bus } from "../../ipc/bus";
import { useSettingsStore } from "../../state/settingsStore";
import { unitsOf } from "../../state/documents";
import {
  displayNumberToMm,
  isImperialUnit,
  mmToDisplayNumber,
} from "../../commands/file/newBimOptions";
import { elementOfEmitted } from "../element/solve";
import { resolveRoom } from "../element/room";
import {
  mergeProjectParameters,
  parseProjectParameters,
  PROJECT_PARAM_KINDS,
  serializeProjectParameters,
  type ProjectParamKind,
} from "../element/projectParam";
import { syncEmitted } from "../element/sync";
import { getBimState, notifyBimState, subscribeBimState } from "../state/bimDocumentStore";
import {
  COMPUTED_FIELDS,
  editScheduleCell,
  makeSchedule,
  scheduleRows,
  type ScheduleRow,
} from "../views/schedule";
import { columnHeading, formatCell } from "../views/scheduleTable";
import { buildAreaPlanSchedule } from "../views/areaPlan";
import { renumberMarksInSchedule } from "../views/cdAutomation";
import { exportCobieSingleCsv, exportCobieZipBundle } from "../io/cobieExport";
import { buildOpeningElevationSpec } from "../views/openingElevationSvg";
import {
  buildQuantityTakeoff,
  DEFAULT_TAKEOFF_RATES,
  exportTakeoffCsv,
  type TakeoffRate,
} from "../views/quantityTakeoff";

type SchedulePresetId = "doors" | "windows" | "rooms" | "walls" | "structure" | "areaPlan" | "takeoff";

interface SchedulePreset {
  readonly id: SchedulePresetId;
  readonly labelKey: StringKey;
  readonly categories: readonly ("door" | "window" | "room" | "wall" | "column" | "beam")[];
  readonly fields: readonly string[];
  readonly withRoomArea?: boolean;
}

const SCHEDULE_PRESETS: readonly SchedulePreset[] = [
  {
    id: "doors",
    labelKey: "bim.schedule.category.doors",
    categories: ["door"],
    fields: ["mark", "type", "level", "width", "height", "fireRating", "specCode"],
  },
  {
    id: "windows",
    labelKey: "bim.schedule.category.windows",
    categories: ["window"],
    fields: ["mark", "type", "level", "width", "height", "sillHeight", "specCode"],
  },
  {
    id: "rooms",
    labelKey: "bim.schedule.category.rooms",
    categories: ["room"],
    fields: ["number", "name", "level"],
    withRoomArea: true,
  },
  {
    id: "walls",
    labelKey: "bim.schedule.category.walls",
    categories: ["wall"],
    fields: ["type", "level", "thickness", "height", "structural", "specCode"],
  },
  {
    id: "structure",
    labelKey: "bim.schedule.category.structure",
    categories: ["column", "beam"],
    fields: ["category", "type", "level", "width", "depth", "structural", "specCode"],
  },
  {
    id: "areaPlan",
    labelKey: "bim.areaPlan.preset",
    categories: ["room"],
    fields: ["number", "name", "level"],
  },
  {
    id: "takeoff",
    labelKey: "bim.takeoff.preset",
    categories: ["wall", "door", "window", "column", "beam"],
    fields: ["category"],
  },
];

const COMPUTED_SET = new Set<string>(COMPUTED_FIELDS);
const SCHEDULE_GENERATED_BY = "schedule:bim";
const M2_TO_FT2 = 10.7639104;

function scheduleFieldUnit(
  presetId: SchedulePresetId,
  colKey: string,
  imperial: boolean,
): "in" | "ft" | null {
  if (!imperial) return null;
  if (
    colKey === "width" ||
    colKey === "depth" ||
    colKey === "thickness" ||
    colKey === "sillHeight"
  ) {
    return "in";
  }
  if (colKey === "height") {
    return presetId === "doors" || presetId === "windows" ? "in" : "ft";
  }
  return null;
}

function parseSortableNumber(raw: string): number | null {
  const cleaned = raw.trim().replace(/(?:\s*ft²|\s*m²|'|")$/i, "").trim();
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function csvEscape(cell: string): string {
  if (/[",\n\r]/.test(cell)) return `"${cell.replace(/"/g, '""')}"`;
  return cell;
}

function parseCellInput(raw: string, prev: unknown): string | number | boolean {
  if (typeof prev === "boolean") {
    const low = raw.trim().toLowerCase();
    return low === "true" || low === "yes" || low === "1";
  }
  if (typeof prev === "number") {
    const n = Number(raw.trim());
    if (raw.trim() !== "" && Number.isFinite(n)) return n;
  }
  return raw;
}

interface BuiltTableData {
  readonly title: string;
  readonly keys: readonly string[];
  readonly headings: readonly string[];
  readonly rows: readonly {
    readonly row: ScheduleRow;
    readonly cells: readonly string[];
  }[];
}

export function BimSchedulesPanel({ drawing }: { drawing: Drawing }) {
  useLanguage();
  useSettingsStore((s) => s.units.baseUnit);
  const imperial = isImperialUnit(unitsOf(drawing).baseUnit);
  const [rev, bump] = useState(0);
  const [presetId, setPresetId] = useState<SchedulePresetId>("doors");
  const [itemize, setItemize] = useState(true);
  const [editing, setEditing] = useState<{ rowKey: string; colKey: string; value: string } | null>(
    null,
  );
  const [filterText, setFilterText] = useState("");
  const [sortCol, setSortCol] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  const [paramFormOpen, setParamFormOpen] = useState(false);
  const [newParamName, setNewParamName] = useState("");
  const [newParamKind, setNewParamKind] = useState<ProjectParamKind>("text");
  const [newParamBinding, setNewParamBinding] = useState<"instance" | "type">("instance");
  const paramImportRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showElevations, setShowElevations] = useState(false);
  const [rateOverrides, setRateOverrides] = useState<Record<string, Partial<TakeoffRate>>>({});
  const [rateTier, setRateTier] = useState<"standard" | "economy" | "commercial">("standard");

  useEffect(() => subscribeBimState(drawing, () => bump((n) => n + 1)), [drawing]);

  const state = getBimState(drawing);
  const preset = SCHEDULE_PRESETS.find((p) => p.id === presetId) ?? SCHEDULE_PRESETS[0]!;

  const takeoffReport = useMemo(() => {
    if (!state || preset.id !== "takeoff") return null;
    const mult = rateTier === "economy" ? 0.8 : rateTier === "commercial" ? 1.35 : 1;
    const merged: Record<string, Partial<TakeoffRate>> = {};
    for (const [cat, base] of Object.entries(DEFAULT_TAKEOFF_RATES)) {
      merged[cat] = { unitRate: Math.round(base.unitRate * mult * 100) / 100 };
    }
    for (const [cat, ov] of Object.entries(rateOverrides)) {
      merged[cat] = { ...(merged[cat] ?? {}), ...ov };
    }
    return buildQuantityTakeoff(state.model, merged);
  }, [state, preset.id, rateOverrides, rateTier, rev]);

  const tableData: BuiltTableData | null = useMemo(() => {
    if (!state) return null;
    if (preset.id === "takeoff" && takeoffReport) {
      const headings = [
        t("bim.takeoff.category"),
        t("bim.takeoff.count"),
        t("bim.takeoff.unit"),
        t("bim.takeoff.quantity"),
        t("bim.takeoff.unitRate"),
        t("bim.takeoff.totalCost"),
      ];
      const keys = ["__cat", "__count", "__unit", "__qty", "__rate", "__total"];
      const entries = takeoffReport.rows.map((tr) => ({
        row: {
          key: tr.category,
          count: tr.count,
          elementIds: [],
          cells: {
            __cat: tr.category,
            __count: String(tr.count),
            __unit: tr.unit,
            __qty: tr.quantity.toFixed(2),
            __rate: tr.unitRate.toFixed(2),
            __total: tr.totalCost.toFixed(2),
          },
        } as ScheduleRow,
        cells: [
          tr.category,
          String(tr.count),
          tr.unit,
          tr.quantity.toFixed(2),
          tr.unitRate.toFixed(2),
          tr.totalCost.toFixed(2),
        ],
      }));
      return {
        title: t(preset.labelKey),
        keys,
        headings,
        rows: entries,
      };
    }
    if (preset.id === "areaPlan") {
      const areaRows = buildAreaPlanSchedule(state.model);
      const areaDef = makeSchedule("room", ["number", "name", "level"]);
      const headings = [
        columnHeading(areaDef, 0),
        columnHeading(areaDef, 1),
        columnHeading(areaDef, 2),
        t("bim.areaPlan.net"),
        t("bim.areaPlan.rentable"),
        t("bim.areaPlan.gross"),
      ];
      const keys = ["number", "name", "level", "__net", "__rentable", "__gross"];
      const entries = areaRows.map((ar) => {
        const net = imperial ? (ar.netAreaM2 * M2_TO_FT2).toFixed(1) + " ft²" : ar.netAreaM2.toFixed(2);
        const rentable = imperial ? (ar.rentableAreaM2 * M2_TO_FT2).toFixed(1) + " ft²" : ar.rentableAreaM2.toFixed(2);
        const gross = imperial ? (ar.grossAreaM2 * M2_TO_FT2).toFixed(1) + " ft²" : ar.grossAreaM2.toFixed(2);
        return {
          row: {
            key: ar.roomId,
            count: 1,
            elementIds: [ar.roomId],
            cells: {
              number: ar.number,
              name: ar.name,
              level: ar.levelName,
              __net: net,
              __rentable: rentable,
              __gross: gross,
            },
          } as ScheduleRow,
          cells: [ar.number, ar.name, ar.levelName, net, rentable, gross],
        };
      });
      return {
        title: t(preset.labelKey),
        keys,
        headings,
        rows: entries,
      };
    }
    const customNames: string[] = [];
    for (const cat of preset.categories) {
      for (const pp of state.model.projectParametersForCategory(cat)) {
        if (!customNames.includes(pp.name)) customNames.push(pp.name);
      }
    }
    const fields = [...preset.fields];
    for (const cn of customNames) {
      if (!fields.includes(cn)) fields.push(cn);
    }
    if (!itemize && !fields.includes("count")) fields.push("count");

    const allRows: { row: ScheduleRow; cells: string[] }[] = [];
    const baseDef = makeSchedule(preset.categories[0]!, fields);
    baseDef.itemize = itemize;

    for (const cat of preset.categories) {
      const def = makeSchedule(cat, fields);
      def.itemize = itemize;
      const elements = state.model.elements().filter((e) => e.category === cat);
      if (!elements.length) continue;
      const res = scheduleRows(state.model, def, elements);
      for (const group of res.groups) {
        for (const row of group.rows) {
          const cells = fields.map((k) => {
            const raw = row.cells[k];
            const unit = scheduleFieldUnit(preset.id, k, imperial);
            if (unit && typeof raw === "number" && Number.isFinite(raw)) {
              const disp = mmToDisplayNumber(raw, unit);
              return unit === "in" ? String(disp) + '"' : String(disp) + "'";
            }
            return formatCell(raw);
          });
          if (preset.withRoomArea) {
            let areaMm2 = 0;
            for (const eid of row.elementIds) {
              const el = state.model.element(eid);
              if (el) areaMm2 += resolveRoom(state.model, el).area ?? 0;
            }
            const areaM2 = areaMm2 / 1e6;
            cells.push(
              areaMm2 > 0
                ? imperial
                  ? (areaM2 * M2_TO_FT2).toFixed(1) + " ft²"
                  : areaM2.toFixed(1) + " m²"
                : "—",
            );
          }
          allRows.push({ row, cells });
        }
      }
    }

    const q = filterText.trim().toLowerCase();
    const filteredRows = q
      ? allRows.filter((entry) => entry.cells.some((c) => c.toLowerCase().includes(q)))
      : allRows;

    const headings = fields.map((_, i) => columnHeading(baseDef, i));
    const keys = [...fields];
    if (preset.withRoomArea) {
      keys.push("__roomArea");
      headings.push(t("bim.schedule.col.area"));
    }

    if (sortCol) {
      const idx = keys.indexOf(sortCol.key);
      if (idx >= 0) {
        const mult = sortCol.dir === "asc" ? 1 : -1;
        filteredRows.sort((a, b) => {
          const va = a.cells[idx] ?? "";
          const vb = b.cells[idx] ?? "";
          const na = parseSortableNumber(va);
          const nb = parseSortableNumber(vb);
          if (na !== null && nb !== null) {
            return (na - nb) * mult;
          }
          return va.localeCompare(vb) * mult;
        });
      }
    }

    return {
      title: t(preset.labelKey),
      keys,
      headings,
      rows: filteredRows,
    };
  }, [state, preset, itemize, filterText, sortCol, takeoffReport, imperial]);

  if (!state || !tableData) return null;

  const locateRow = (elementIds: readonly string[]) => {
    const want = new Set(elementIds);
    const ids: string[] = [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const ent of drawing.modelSpace().all()) {
      const owner = elementOfEmitted(ent);
      if (!owner || !want.has(owner)) continue;
      ids.push(ent.id);
      const b = entityBounds(ent);
      if (!b) continue;
      if (b.minX < minX) minX = b.minX;
      if (b.minY < minY) minY = b.minY;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.maxY > maxY) maxY = b.maxY;
    }
    if (ids.length === 0) return;
    drawing.setSelection(ids);
    if (Number.isFinite(minX)) {
      const padX = Math.max(400, (maxX - minX) * 0.25);
      const padY = Math.max(400, (maxY - minY) * 0.25);
      bus.emit("view:zoomWindow", {
        minX: minX - padX,
        minY: minY - padY,
        maxX: maxX + padX,
        maxY: maxY + padY,
      });
    }
  };

  const commitCellEdit = (row: ScheduleRow, colKey: string, nextRaw: string) => {
    setEditing(null);
    if (COMPUTED_SET.has(colKey) || colKey.startsWith("__")) return;
    const unit = scheduleFieldUnit(preset.id, colKey, imperial);
    let parsed: string | number | boolean;
    if (unit) {
      const cleaned = nextRaw.trim().replace(/['"]$/, "").trim();
      const n = Number(cleaned);
      if (cleaned !== "" && Number.isFinite(n)) {
        parsed = displayNumberToMm(n, unit);
      } else {
        parsed = parseCellInput(nextRaw, row.cells[colKey]);
      }
    } else {
      parsed = parseCellInput(nextRaw, row.cells[colKey]);
    }
    if (formatCell(row.cells[colKey]) === formatCell(parsed)) return;
    const res = editScheduleCell(state.model, row, colKey, parsed);
    if ("refused" in res) {
      setNotice(res.refused);
      return;
    }
    setNotice(null);
    notifyBimState(drawing);
    syncEmitted(drawing, state.model, "Edit Schedule");
  };

  const handlePlaceOnDrawing = () => {
    if (!tableData.rows.length) return;
    const genTag = `${SCHEDULE_GENERATED_BY}:${preset.id}`;
    const existing = [...drawing.modelSpace().all()].filter(
      (e) => e.generatedBy === genTag,
    );

    let maxX = 0;
    let maxY = 0;
    let hasModelGeom = false;
    for (const e of drawing.modelSpace().all()) {
      if (e.generatedBy?.startsWith(SCHEDULE_GENERATED_BY)) continue;
      const b = entityBounds(e);
      if (!Number.isFinite(b.maxX) || !Number.isFinite(b.maxY)) continue;
      if (!hasModelGeom || b.maxX > maxX) maxX = b.maxX;
      if (!hasModelGeom || b.maxY > maxY) maxY = b.maxY;
      hasModelGeom = true;
    }

    const scale = 1000;
    const at = hasModelGeom
      ? { x: maxX + 1.5 * scale, y: maxY }
      : { x: 0, y: 0 };

    const gridRows: string[][] = [
      [tableData.title, ...Array<string>(Math.max(0, tableData.headings.length - 1)).fill("")],
      [...tableData.headings],
      ...tableData.rows.map((r) => [...r.cells]),
    ];

    const colWidth = 1.6 * scale;
    const rowHeight = 0.45 * scale;
    const baseTable = makeTable(
      drawing.nextId(),
      at,
      tableData.headings.length,
      gridRows.length,
      drawing.activeLayer,
      { colWidth, rowHeight, hasTitle: true, hasHeader: true },
    );
    const populated = withCells(baseTable, gridRows);
    const tagged: TableEntity = { ...populated, generatedBy: genTag };

    historyFor(drawing).execute(
      new ModifyEntitiesCommand(drawing, existing, [tagged], "Place Schedule"),
    );
    setNotice(t("bim.schedule.placed"));
  };

  const handleExportCsv = () => {
    const lines = [
      tableData.headings.map(csvEscape).join(","),
      ...tableData.rows.map((r) => r.cells.map(csvEscape).join(",")),
    ];
    const csv = lines.join("\n") + "\n";
    const fileName = `${preset.id}-schedule.csv`;
    if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  return (
    <div
      data-testid="bim-schedules-panel"
      style={{ display: "flex", flexDirection: "column", gap: 8, padding: 8, fontSize: 12 }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ width: "100%", minWidth: 0 }}>
          <Select
            ariaLabel={tableData.title}
            value={preset.id}
            options={SCHEDULE_PRESETS.map((p) => ({ value: p.id, label: t(p.labelKey) }))}
            onChange={(next) => {
              setPresetId(next as SchedulePresetId);
              setEditing(null);
              setNotice(null);
            }}
          />
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          <button
            type="button"
            data-testid="bim-schedules-open-studio"
            style={{ ...actionBtn, flex: "1 1 auto", whiteSpace: "nowrap", borderColor: "var(--accent)", color: "var(--accent)" }}
            onClick={() => bus.emit("pane:mode", { documentId: drawing.id, mode: "schedules" })}
          >
            {t("schedulesStudio.openStudio")}
          </button>
          <button
            type="button"
            data-testid="bim-schedules-assign-spec"
            style={{ ...actionBtn, flex: "1 1 auto", whiteSpace: "nowrap" }}
            onClick={() => bus.emit("dialog:bimSpecAssign", undefined)}
          >
            {t("specStudio.assignSpec")}
          </button>
          <button
            type="button"
            data-testid="bim-schedules-new-sheet"
            style={{ ...actionBtn, flex: "1 1 auto", whiteSpace: "nowrap" }}
            onClick={() => bus.emit("dialog:bimSheetCreate", undefined)}
          >
            {t("bim.quickDialogs.newSheetTitle")}
          </button>
          {(preset.id === "doors" || preset.id === "windows") && (
            <>
              <button
                type="button"
                data-testid="bim-schedule-elevations-toggle"
                aria-pressed={showElevations}
                style={{
                  ...actionBtn,
                  flex: "1 1 auto",
                  whiteSpace: "nowrap",
                  borderColor: showElevations ? "var(--accent)" : undefined,
                  color: showElevations ? "var(--accent)" : undefined,
                }}
                onClick={() => setShowElevations((v) => !v)}
              >
                {t("bim.schedule.elevationsToggle")}
              </button>
              <button
                type="button"
                data-testid="bim-schedule-renumber"
                style={{ ...actionBtn, flex: "1 1 auto", whiteSpace: "nowrap" }}
                onClick={() => {
                  const cat = preset.id === "doors" ? "door" : "window";
                  const res = renumberMarksInSchedule(state.model, cat);
                  notifyBimState(drawing);
                  syncEmitted(drawing, state.model, "Auto-Number Marks");
                  setNotice(t("bim.schedule.marksRenumbered", { count: String(res.updated) }));
                }}
              >
                {t("bim.schedule.renumberMarks")}
              </button>
            </>
          )}
          <button
            type="button"
            data-testid="bim-schedule-cobie-export"
            style={{ ...actionBtn, flex: "1 1 auto", whiteSpace: "nowrap" }}
            onClick={() => {
              const csv = exportCobieSingleCsv(state.model);
              try {
                if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
                  const blob = new Blob([csv], { type: "text/csv" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "cobie-handover.csv";
                  a.click();
                  URL.revokeObjectURL(url);
                }
              } catch {
                // Headless/jsdom environments may omit createObjectURL
              }
              setNotice(t("bim.cobie.exported"));
            }}
          >
            {t("bim.cobie.export")}
          </button>
          <button
            type="button"
            data-testid="bim-schedule-cobie-zip"
            style={{ ...actionBtn, flex: "1 1 auto", whiteSpace: "nowrap" }}
            onClick={() => {
              const res = exportCobieZipBundle(state.model);
              try {
                if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
                  const copy = new Uint8Array(res.zip.byteLength);
                  copy.set(res.zip);
                  const blob = new Blob([copy], { type: "application/zip" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "cobie-handover-bundle.zip";
                  a.click();
                  URL.revokeObjectURL(url);
                }
              } catch {
                // Headless/jsdom environments may omit createObjectURL
              }
              setNotice(t("bim.cobie.exportedZip", { warnings: String(res.warnings) }));
            }}
          >
            {t("bim.cobie.exportZip")}
          </button>
        </div>
      </div>

      <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "var(--text-dim)" }}>
        <input
          type="checkbox"
          checked={itemize}
          onChange={(e) => {
            setItemize(e.target.checked);
            setEditing(null);
          }}
        />
        {t("bim.schedule.itemize")}
      </label>

      <input
        type="text"
        data-testid="bim-schedule-filter"
        value={filterText}
        placeholder={t("bim.schedule.filterPlaceholder")}
        onChange={(e) => setFilterText(e.target.value)}
        style={{
          width: "100%",
          boxSizing: "border-box",
          padding: "3px 6px",
          borderRadius: 3,
          border: "1px solid var(--border)",
          background: "var(--bg)",
          color: "var(--text)",
          fontSize: 11,
        }}
      />

      <div
        data-testid="bim-project-params-bar"
        style={{ display: "flex", flexDirection: "column", gap: 4, borderTop: "1px solid var(--border)", paddingTop: 6 }}
      >
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 4 }}>
          <button
            type="button"
            data-testid="bim-params-new-toggle"
            style={actionBtn}
            onClick={() => setParamFormOpen((v) => !v)}
          >
            {t("bim.params.add")}
          </button>
          <button
            type="button"
            data-testid="bim-params-export"
            style={actionBtn}
            onClick={() => {
              const json = serializeProjectParameters(state.model.projectParameters());
              try {
                if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
                  const blob = new Blob([json], { type: "application/json" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "project.amparam";
                  a.click();
                  URL.revokeObjectURL(url);
                }
              } catch {
                // jsdom/headless fallback
              }
              setNotice(t("bim.params.exported", { count: String(state.model.projectParameters().length) }));
            }}
          >
            {t("bim.params.export")}
          </button>
          <button
            type="button"
            data-testid="bim-params-import"
            style={actionBtn}
            onClick={() => paramImportRef.current?.click()}
          >
            {t("bim.params.import")}
          </button>
          <input
            ref={paramImportRef}
            type="file"
            accept=".amparam,.json"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              void file.text().then((text) => {
                const parsed = parseProjectParameters(text);
                if ("error" in parsed) {
                  setNotice(t("bim.params.importInvalid"));
                  return;
                }
                const merged = mergeProjectParameters(state.model.projectParameters(), parsed.parameters);
                for (const def of merged.parameters) state.model.addProjectParameter(def);
                notifyBimState(drawing);
                setNotice(t("bim.params.imported", { added: String(merged.added), updated: String(merged.updated) }));
              }).catch(() => {});
            }}
          />
        </div>
        {paramFormOpen && (
          <div style={{ display: "flex", flexDirection: "column", gap: 4, padding: 6, border: "1px solid var(--border)", borderRadius: 3, background: "var(--bg)" }}>
            <input
              type="text"
              data-testid="bim-params-name-input"
              value={newParamName}
              placeholder={t("bim.params.namePlaceholder")}
              onChange={(e) => setNewParamName(e.target.value)}
              style={{ width: "100%", boxSizing: "border-box", padding: "3px 5px", border: "1px solid var(--border)", borderRadius: 2, background: "var(--bg-panel)", color: "var(--text)", fontSize: 11 }}
            />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4 }}>
              <Select
                ariaLabel={t("bim.params.heading")}
                value={newParamKind}
                options={PROJECT_PARAM_KINDS.map((k) => ({ value: k, label: k }))}
                onChange={(v) => setNewParamKind(v as ProjectParamKind)}
              />
              <Select
                ariaLabel={t("bim.params.binding")}
                value={newParamBinding}
                options={[
                  { value: "instance", label: t("bim.params.bindingInstance") },
                  { value: "type", label: t("bim.params.bindingType") },
                ]}
                onChange={(v) => setNewParamBinding(v as "instance" | "type")}
              />
            </div>
            <button
              type="button"
              data-testid="bim-params-create-btn"
              style={actionBtn}
              onClick={() => {
                const name = newParamName.trim();
                if (!name) return;
                state.model.addProjectParameter({
                  id: state.model.mint(),
                  name,
                  kind: newParamKind,
                  binding: newParamBinding,
                  categories: [...preset.categories],
                });
                setNewParamName("");
                setParamFormOpen(false);
                notifyBimState(drawing);
              }}
            >
              {t("bim.params.create")}
            </button>
          </div>
        )}
      </div>

      <div style={{ display: "flex", gap: 6 }}>
        <button
          type="button"
          style={actionBtn}
          disabled={!tableData.rows.length}
          onClick={handlePlaceOnDrawing}
        >
          {t("bim.schedule.placeOnDrawing")}
        </button>
        <button
          type="button"
          style={actionBtn}
          disabled={!tableData.rows.length}
          onClick={handleExportCsv}
        >
          {t("bim.schedule.exportCsv")}
        </button>
      </div>

      {notice && (
        <div
          style={{
            fontSize: 11,
            padding: "4px 6px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg)",
            color: "var(--text)",
          }}
        >
          {notice}
        </div>
      )}

      {preset.id === "takeoff" && takeoffReport && (
        <div
          data-testid="bim-takeoff-summary"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 6,
            padding: 6,
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "var(--bg)",
            fontSize: 11,
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
            <strong data-testid="bim-takeoff-grand-total" style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
              {t("bim.takeoff.grandTotal", { total: takeoffReport.grandTotal.toFixed(2) })}
            </strong>
            <div style={{ display: "flex", alignItems: "center", gap: 4, flex: "1 1 100%", minWidth: 0 }}>
              <div data-testid="bim-takeoff-tier-select" style={{ flex: 1, minWidth: 0 }}>
                <Select
                  ariaLabel={t("bim.takeoff.ratePreset")}
                  value={rateTier}
                  options={[
                    { value: "standard", label: t("bim.takeoff.tier.standard") },
                    { value: "economy", label: t("bim.takeoff.tier.economy") },
                    { value: "commercial", label: t("bim.takeoff.tier.commercial") },
                  ]}
                  onChange={(next) => {
                    setRateTier(next as "standard" | "economy" | "commercial");
                    setRateOverrides({});
                  }}
                />
              </div>
              <button
                type="button"
                data-testid="bim-schedule-takeoff-csv"
                style={{ ...actionBtn, flex: "0 0 auto", whiteSpace: "nowrap" }}
              onClick={() => {
                const csv = exportTakeoffCsv(takeoffReport);
                try {
                  if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
                    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = "quantity-takeoff.csv";
                    a.click();
                    URL.revokeObjectURL(url);
                  }
                } catch {
                  // Headless/jsdom environments may omit createObjectURL
                }
                setNotice(t("bim.takeoff.exported"));
              }}
            >
                {t("bim.takeoff.exportCsv")}
              </button>
            </div>
          </div>
          {takeoffReport.rows.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {takeoffReport.rows.map((tr) => (
                <div
                  key={tr.category}
                  style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}
                >
                  <span style={{ color: "var(--text-dim)" }}>
                    {tr.category} ({tr.quantity.toFixed(2)} {tr.unit})
                  </span>
                  <input
                    type="number"
                    data-testid={`bim-takeoff-rate-${tr.category}`}
                    aria-label={`${tr.category} ${t("bim.takeoff.unitRate")}`}
                    value={tr.unitRate}
                    step="1"
                    min="0"
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (!Number.isFinite(n) || n < 0) return;
                      setRateOverrides((prev) => ({
                        ...prev,
                        [tr.category]: { unitRate: n },
                      }));
                    }}
                    style={{
                      width: 78,
                      padding: "2px 4px",
                      borderRadius: 2,
                      border: "1px solid var(--border)",
                      background: "var(--bg-panel)",
                      color: "var(--text)",
                      fontSize: 11,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {!tableData.rows.length ? (
        <div style={{ color: "var(--text-dim)", fontSize: 11.5, padding: "12px 4px" }}>
          {t("bim.schedule.empty")}
        </div>
      ) : showElevations && (preset.id === "doors" || preset.id === "windows") ? (
        <div
          data-testid="bim-schedule-elevations-grid"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(112px, 1fr))",
            gap: 6,
          }}
        >
          {tableData.rows.flatMap((entry) =>
            entry.row.elementIds.slice(0, 1).map((eid) => {
              const el = state.model.element(eid);
              if (!el) return null;
              const spec = buildOpeningElevationSpec(state.model, el);
              if (!spec) return null;
              return (
                <button
                  key={eid}
                  type="button"
                  data-testid={`bim-elev-card-${eid}`}
                  onClick={() => locateRow(entry.row.elementIds)}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 3,
                    padding: 6,
                    borderRadius: 4,
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    color: "var(--text)",
                    cursor: "pointer",
                    textAlign: "center",
                  }}
                >
                  <svg
                    viewBox={`0 0 ${spec.viewBoxWidth} ${spec.viewBoxHeight}`}
                    width="100%"
                    height={84}
                    aria-label={spec.mark}
                  >
                    {spec.rects.map((r, i) => (
                      <rect
                        key={`r-${i}`}
                        x={r.x}
                        y={r.y}
                        width={r.width}
                        height={r.height}
                        fill={r.fill}
                        stroke={r.stroke}
                        strokeWidth={r.strokeWidth}
                      />
                    ))}
                    {spec.lines.map((ln, i) => (
                      <line
                        key={`l-${i}`}
                        x1={ln.x1}
                        y1={ln.y1}
                        x2={ln.x2}
                        y2={ln.y2}
                        stroke={ln.stroke}
                        strokeWidth={ln.strokeWidth}
                        strokeDasharray={ln.dashed ? "3 2" : undefined}
                      />
                    ))}
                    {spec.circles.map((c, i) => (
                      <circle key={`c-${i}`} cx={c.cx} cy={c.cy} r={c.r} fill={c.fill} />
                    ))}
                  </svg>
                  <div style={{ fontSize: 11, fontWeight: 600 }}>{spec.mark}</div>
                  <div style={{ fontSize: 9.5, color: "var(--text-dim)", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%", whiteSpace: "nowrap" }}>
                    {spec.typeName}
                  </div>
                  <div style={{ fontSize: 9.5, fontVariantNumeric: "tabular-nums", color: "var(--text-dim)" }}>
                    {spec.dimensionLabel}
                  </div>
                  {spec.fireRating && (
                    <div style={{ fontSize: 9, color: "var(--accent)", fontWeight: 600 }}>
                      {spec.fireRating}
                    </div>
                  )}
                </button>
              );
            }),
          )}
        </div>
      ) : (
        <div
          style={{
            overflowX: "auto",
            border: "1px solid var(--border)",
            borderRadius: 3,
            background: "var(--bg)",
          }}
        >
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
            <thead>
              <tr>
                {tableData.headings.map((h, i) => {
                  const colKey = tableData.keys[i]!;
                  const isSorted = sortCol?.key === colKey;
                  return (
                    <th
                      key={colKey}
                      onClick={() => {
                        setSortCol((prev) =>
                          prev?.key === colKey
                            ? { key: colKey, dir: prev.dir === "asc" ? "desc" : "asc" }
                            : { key: colKey, dir: "asc" },
                        );
                      }}
                      style={{
                        textAlign: "left",
                        padding: "4px 6px",
                        borderBottom: "1px solid var(--border)",
                        color: isSorted ? "var(--accent)" : "var(--text-dim)",
                        fontWeight: 600,
                        whiteSpace: "nowrap",
                        cursor: "pointer",
                      }}
                    >
                      {h}{isSorted ? (sortCol.dir === "asc" ? " ↑" : " ↓") : ""}
                    </th>
                  );
                })}
                <th style={{ width: 28, padding: "4px 4px", borderBottom: "1px solid var(--border)" }} />
              </tr>
            </thead>
            <tbody>
              {tableData.rows.map((entry, rIdx) => {
                const rowKey = `${rIdx}:${entry.row.elementIds.join(",")}`;
                return (
                  <tr key={rowKey} style={{ borderBottom: "1px solid var(--border)" }}>
                    {tableData.keys.map((colKey, cIdx) => {
                      const cellText = entry.cells[cIdx] ?? "";
                      const isEditable = !COMPUTED_SET.has(colKey) && !colKey.startsWith("__");
                      const isEditing =
                        editing?.rowKey === rowKey && editing.colKey === colKey;
                      return (
                        <td
                          key={colKey}
                          onClick={() => {
                            if (isEditable && !isEditing) {
                              const unit = scheduleFieldUnit(preset.id, colKey, imperial);
                              const rawVal = entry.row.cells[colKey];
                              const initial =
                                unit && typeof rawVal === "number" && Number.isFinite(rawVal)
                                  ? String(mmToDisplayNumber(rawVal, unit))
                                  : cellText;
                              setEditing({ rowKey, colKey, value: initial });
                            }
                          }}
                          style={{
                            padding: "3px 6px",
                            whiteSpace: "nowrap",
                            cursor: isEditable ? "text" : "default",
                            color: isEditable ? "var(--text)" : "var(--text-dim)",
                          }}
                        >
                          {isEditing ? (
                            <input
                              type="text"
                              autoFocus
                              value={editing.value}
                              onChange={(e) =>
                                setEditing({ rowKey, colKey, value: e.target.value })
                              }
                              onBlur={() => commitCellEdit(entry.row, colKey, editing.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  commitCellEdit(entry.row, colKey, editing.value);
                                } else if (e.key === "Escape") {
                                  setEditing(null);
                                }
                              }}
                              style={{
                                width: "100%",
                                minWidth: 48,
                                padding: "1px 3px",
                                border: "1px solid var(--accent)",
                                borderRadius: 2,
                                background: "var(--bg-panel)",
                                color: "var(--text)",
                                fontSize: 11,
                              }}
                            />
                          ) : (
                            cellText || "—"
                          )}
                        </td>
                      );
                    })}
                    <td style={{ padding: "2px 4px", textAlign: "center" }}>
                      <button
                        type="button"
                        data-testid={`schedule-locate-${rIdx}`}
                        title={t("bim.schedule.locate")}
                        aria-label={t("bim.schedule.locate")}
                        onClick={() => locateRow(entry.row.elementIds)}
                        style={{
                          padding: "1px 5px",
                          fontSize: 10,
                          borderRadius: 2,
                          border: "1px solid var(--border)",
                          background: "var(--bg-panel)",
                          color: "var(--text)",
                          cursor: "pointer",
                        }}
                      >
                        ⌖
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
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
  fontSize: 11,
};
