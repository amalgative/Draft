/**
 * Dedicated full-canvas **Schedules Studio** viewport (Track 2A).
 *
 * Replaces the default 2D drawing canvas when the user opens Schedules Studio
 * (`pane:mode: "schedules"`). Provides a full-screen interactive spreadsheet for
 * Door, Window, Room, Wall, Structure, Area Plan, and Quantity Takeoff schedules
 * (BIM `.ambd`) — editing any non-computed cell writes directly back to the BIM
 * element. On plain CAD `.amdr` drawings, shows a live summary schedule of Layers,
 * Blocks, and Entity counts with CSV export.
 */

import { useEffect, useMemo, useState } from "react";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import { useLanguage } from "../../i18n/useLanguage";
import { Select } from "../common/Select";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { bus } from "../../ipc/bus";
import { exportBaseName, setDocumentMode } from "../../state/documents";
import { getBimState, notifyBimState, subscribeBimState } from "../../bim/state/bimDocumentStore";
import { syncEmitted } from "../../bim/element/sync";
import {
  COMPUTED_FIELDS,
  editScheduleCell,
  makeSchedule,
  scheduleRows,
  type ScheduleRow,
} from "../../bim/views/schedule";
import { columnHeading, formatCell } from "../../bim/views/scheduleTable";
import { makeView } from "../../bim/views/view";
import {
  getSchedulesStudioState,
  subscribeWorkspaceStudios,
  updateSchedulesStudioState,
} from "../../state/workspaceStudiosStore";
import { focusBimElementsInModel, focusEntitiesInModel } from "./studioFocus";
import { makeSheet, TITLEBLOCK_FIELDS } from "../../bim/views/sheet";
import { autoArrangeSheetViewports, nextViewportPlacement } from "../../bim/views/sheetComposer";
import { buildAreaPlanSchedule } from "../../bim/views/areaPlan";
import { renumberMarksInSchedule } from "../../bim/views/cdAutomation";
import { buildQuantityTakeoff, DEFAULT_TAKEOFF_RATES, exportTakeoffCsv } from "../../bim/views/quantityTakeoff";
import { exportCobieSingleCsv } from "../../bim/io/cobieExport";
import { resolveRoom } from "../../bim/element/room";

type BimPresetId = "doors" | "windows" | "rooms" | "walls" | "structure" | "areaPlan" | "takeoff";
type CadPresetId = "layers" | "blocks" | "entities";

interface BimPreset {
  readonly id: BimPresetId;
  readonly labelKey: StringKey;
  readonly categories: readonly ("door" | "window" | "room" | "wall" | "column" | "beam")[];
  readonly fields: readonly string[];
  readonly withRoomArea?: boolean;
}

const BIM_PRESETS: readonly BimPreset[] = [
  { id: "doors", labelKey: "bim.schedule.category.doors", categories: ["door"], fields: ["mark", "type", "level", "width", "height", "fireRating", "specCode"] },
  { id: "windows", labelKey: "bim.schedule.category.windows", categories: ["window"], fields: ["mark", "type", "level", "width", "height", "sillHeight", "specCode"] },
  { id: "rooms", labelKey: "bim.schedule.category.rooms", categories: ["room"], fields: ["number", "name", "level"], withRoomArea: true },
  { id: "walls", labelKey: "bim.schedule.category.walls", categories: ["wall"], fields: ["type", "level", "thickness", "height", "structural", "specCode"] },
  { id: "structure", labelKey: "bim.schedule.category.structure", categories: ["column", "beam"], fields: ["category", "type", "level", "width", "depth", "structural", "specCode"] },
  { id: "areaPlan", labelKey: "bim.areaPlan.preset", categories: ["room"], fields: ["number", "name", "level"] },
  { id: "takeoff", labelKey: "bim.takeoff.preset", categories: ["wall", "door", "window", "column", "beam"], fields: ["category"] },
];

const COMPUTED_SET = new Set<string>(COMPUTED_FIELDS);

function csvEscape(cell: string): string {
  return /[",\n\r]/.test(cell) ? '"' + cell.replace(/"/g, '""') + '"' : cell;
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

function downloadCsv(name: string, csv: string): void {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return;
  try {
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  } catch {
    // headless/jsdom fallback
  }
}

interface TableModel {
  readonly columns: readonly { readonly key: string; readonly heading: string; readonly editable: boolean }[];
  readonly rows: readonly {
    readonly key: string;
    readonly values: Record<string, string>;
    readonly rawRow?: ScheduleRow;
    readonly elementIds: readonly string[];
  }[];
  readonly csvText: string;
}

export function SchedulesWorkspaceViewport({
  drawing,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const [, bump] = useState(0);
  const [drawRev, setDrawRev] = useState(0);
  const [search, setSearch] = useState("");
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortAsc, setSortAsc] = useState(true);
  const [colsOpen, setColsOpen] = useState(false);
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ rowKey: string; field: string; draft: string } | null>(null);
  const [bulkCol, setBulkCol] = useState<string>("");
  const [bulkValue, setBulkValue] = useState<string>("");
  const [filterName, setFilterName] = useState<string>("");
  const [notice, setNotice] = useState<string | null>(null);

  const schedState = getSchedulesStudioState(drawing);
  const bimPresetId = (BIM_PRESETS.some((p) => p.id === schedState.bimPresetId) ? schedState.bimPresetId : "doors") as BimPresetId;
  const cadPresetId = (schedState.cadPresetId === "layers" || schedState.cadPresetId === "blocks" || schedState.cadPresetId === "entities" ? schedState.cadPresetId : "layers") as CadPresetId;
  const itemize = schedState.itemize;
  const hiddenCols = new Set(schedState.hiddenCols);
  const setBimPresetId = (v: BimPresetId) => updateSchedulesStudioState(drawing, { bimPresetId: v });
  const setCadPresetId = (v: CadPresetId) => updateSchedulesStudioState(drawing, { cadPresetId: v });
  const setItemize = (fn: (v: boolean) => boolean) =>
    updateSchedulesStudioState(drawing, (prev) => ({ itemize: fn(prev.itemize) }));
  const setHiddenCols = (fn: (prev: Set<string>) => Set<string>) =>
    updateSchedulesStudioState(drawing, (prev) => ({ hiddenCols: [...fn(new Set(prev.hiddenCols))] }));

  useEffect(() => {
    const u1 = drawing.subscribe(() => {
      setDrawRev((n) => n + 1);
      bump((n) => n + 1);
    });
    const u2 = subscribeBimState(drawing, () => bump((n) => n + 1));
    const u3 = subscribeWorkspaceStudios(drawing, () => bump((n) => n + 1));
    return () => {
      u1();
      u2();
      u3();
    };
  }, [drawing]);

  const bimState = getBimState(drawing);
  const isBim = bimState !== null;

  const bimTable = useMemo<TableModel | null>(() => {
    if (!bimState) return null;
    const model = bimState.model;
    const preset = BIM_PRESETS.find((p) => p.id === bimPresetId) ?? BIM_PRESETS[0]!;

    if (preset.id === "areaPlan") {
      const areaRows = buildAreaPlanSchedule(model);
      const cols = [
        { key: "number", heading: "Number", editable: false },
        { key: "name", heading: "Name", editable: false },
        { key: "level", heading: "Level", editable: false },
        { key: "areaM2", heading: "Area (m²)", editable: false },
      ];
      const rows = areaRows.map((r, i) => {
        const values: Record<string, string> = {
          number: r.number,
          name: r.name,
          level: r.levelName,
          areaM2: r.netAreaM2.toFixed(2),
        };
        return { key: "area-" + i, values, elementIds: [r.roomId] };
      });
      const csv = [
        cols.map((c) => csvEscape(c.heading)).join(","),
        ...rows.map((r) => cols.map((c) => csvEscape(r.values[c.key] ?? "")).join(",")),
      ].join("\n");
      return { columns: cols, rows, csvText: csv };
    }

    if (preset.id === "takeoff") {
      const report = buildQuantityTakeoff(model, DEFAULT_TAKEOFF_RATES);
      const cols = [
        { key: "category", heading: "Category", editable: false },
        { key: "count", heading: "Count", editable: false },
        { key: "quantity", heading: "Quantity", editable: false },
        { key: "unit", heading: "Unit", editable: false },
        { key: "cost", heading: "Cost", editable: false },
      ];
      const rows = report.rows.map((ln, i) => {
        const values: Record<string, string> = {
          category: ln.category,
          count: String(ln.count),
          quantity: ln.quantity.toFixed(2),
          unit: ln.unit,
          cost: ln.totalCost.toFixed(2),
        };
        return { key: "to-" + i, values, elementIds: [] };
      });
      return { columns: cols, rows, csvText: exportTakeoffCsv(report) };
    }

    const baseFields = preset.withRoomArea ? [...preset.fields, "areaM2"] : [...preset.fields];
    const queryFields = itemize ? [...preset.fields] : [...preset.fields, "count"];
    const fieldKeys = itemize ? baseFields : [...baseFields, "count"];
    const allRows: ScheduleRow[] = [];
    const sampleDef = makeSchedule(preset.categories[0]!, queryFields);
    sampleDef.itemize = itemize;
    const elements = model.elements();
    for (const cat of preset.categories) {
      const def = makeSchedule(cat, queryFields);
      def.itemize = itemize;
      const result = scheduleRows(model, def, elements);
      for (const g of result.groups) allRows.push(...g.rows);
    }

    const cols = fieldKeys.map((key, idx) => ({
      key,
      heading: key === "areaM2" ? "Area (m²)" : columnHeading(sampleDef, idx),
      editable: !COMPUTED_SET.has(key) && key !== "areaM2",
    }));

    const rows = allRows.map((row, idx) => {
      const values: Record<string, string> = {};
      for (const k of fieldKeys) {
        if (k === "areaM2") {
          const el = row.elementIds[0] ? model.element(row.elementIds[0]) : undefined;
          const room = el ? resolveRoom(model, el) : null;
          values[k] = room && room.area !== null ? (room.area / 1e6).toFixed(2) : "—";
        } else {
          values[k] = formatCell(row.cells[k]);
        }
      }
      return {
        key: row.elementIds.join("|") || "r-" + idx,
        values,
        rawRow: row,
        elementIds: row.elementIds,
      };
    });

    const csv = [
      cols.map((c) => csvEscape(c.heading)).join(","),
      ...rows.map((r) => cols.map((c) => csvEscape(r.values[c.key] ?? "")).join(",")),
    ].join("\n");
    return { columns: cols, rows, csvText: csv };
  }, [bimState, bimPresetId, itemize, bimState?.model.elements().length, drawRev]);

  const cadTable = useMemo<TableModel>(() => {
    if (cadPresetId === "layers") {
      const cols = [
        { key: "name", heading: "Name", editable: false },
        { key: "color", heading: "Color", editable: false },
        { key: "visible", heading: "Visible", editable: false },
        { key: "locked", heading: "Locked", editable: false },
      ];
      const rows = drawing.layers().map((ly) => {
        const values: Record<string, string> = {
          name: ly.name,
          color: ly.color,
          visible: ly.on ? "Yes" : "No",
          locked: ly.locked ? "Yes" : "No",
        };
        return { key: ly.id, values, elementIds: [] };
      });
      const csv = [
        cols.map((c) => csvEscape(c.heading)).join(","),
        ...rows.map((r) => cols.map((c) => csvEscape(r.values[c.key] ?? "")).join(",")),
      ].join("\n");
      return { columns: cols, rows, csvText: csv };
    }
    if (cadPresetId === "blocks") {
      const usage = drawing.blockUsage();
      const cols = [
        { key: "name", heading: "Block", editable: false },
        { key: "entities", heading: "Geometry", editable: false },
        { key: "refs", heading: "References", editable: false },
      ];
      const rows = drawing.blocks().map((b) => {
        const values: Record<string, string> = {
          name: b.name,
          entities: String(b.entities.length),
          refs: String(usage.get(b.id) ?? 0),
        };
        return { key: b.id, values, elementIds: [] };
      });
      const csv = [
        cols.map((c) => csvEscape(c.heading)).join(","),
        ...rows.map((r) => cols.map((c) => csvEscape(r.values[c.key] ?? "")).join(",")),
      ].join("\n");
      return { columns: cols, rows, csvText: csv };
    }
    const counts = new Map<string, number>();
    for (const e of drawing.modelSpace().all()) {
      counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
    }
    const cols = [
      { key: "type", heading: "Entity Type", editable: false },
      { key: "count", heading: "Count", editable: false },
    ];
    const rows = [...counts.entries()].sort().map(([type, count]) => {
      const values: Record<string, string> = { type, count: String(count) };
      return { key: type, values, elementIds: [] };
    });
    const csv = [
      cols.map((c) => csvEscape(c.heading)).join(","),
      ...rows.map((r) => cols.map((c) => csvEscape(r.values[c.key] ?? "")).join(",")),
    ].join("\n");
    return { columns: cols, rows, csvText: csv };
  }, [drawing, cadPresetId, drawRev]);

  const table = isBim && bimTable ? bimTable : cadTable;
  const q = search.trim().toLowerCase();
  const filteredRows = table.rows.filter((r) => {
    if (!q) return true;
    return Object.values(r.values).some((v) => v.toLowerCase().includes(q));
  });
  const sortedRows = sortCol
    ? [...filteredRows].sort((a, b) => {
        const av = a.values[sortCol] ?? "";
        const bv = b.values[sortCol] ?? "";
        const cmp = av.localeCompare(bv, undefined, { numeric: true });
        return sortAsc ? cmp : -cmp;
      })
    : filteredRows;

  const handleBackToModel = () => {
    setDocumentMode(drawing, isBim ? "bim" : "drafting");
    bus.emit("pane:mode", { documentId: drawing.id, mode: "2d" });
  };

  const handleCommitEdit = (field: string, rawDraft: string, rawRow?: ScheduleRow) => {
    setEditing(null);
    if (!bimState || !rawRow) return;
    const nextVal = parseCellInput(rawDraft, rawRow.cells[field]);
    const res = editScheduleCell(bimState.model, rawRow, field, nextVal);
    if (res === null) {
      notifyBimState(drawing);
      syncEmitted(drawing, bimState.model, "EditSchedule");
      bump((n) => n + 1);
    }
  };

  const handleSelectRow = (rowKey: string, elementIds: readonly string[]) => {
    setSelectedRowKey(rowKey);
    if (!isBim || elementIds.length === 0) return;
    focusBimElementsInModel(drawing, elementIds, false);
  };

  const handleLocateSelected = () => {
    const row = sortedRows.find((r) => r.key === selectedRowKey) ?? sortedRows[0];
    if (!row) return;
    if (isBim && row.elementIds.length > 0) {
      focusBimElementsInModel(drawing, row.elementIds, true);
    } else if (!isBim) {
      const entityIds: string[] = [];
      for (const e of drawing.modelSpace().all()) {
        if (cadPresetId === "layers" && e.layerId === row.values.name) entityIds.push(e.id);
        else if (cadPresetId === "entities" && e.type === row.values.type) entityIds.push(e.id);
        else if (cadPresetId === "blocks" && e.type === "blockref" && (e as { name?: string }).name === row.values.name) {
          entityIds.push(e.id);
        }
      }
      if (entityIds.length > 0) focusEntitiesInModel(drawing, entityIds, true);
    }
  };

  const handlePlaceOnSheet = () => {
    if (!bimState) return;
    const preset = BIM_PRESETS.find((p) => p.id === bimPresetId) ?? BIM_PRESETS[0]!;
    if (preset.id === "areaPlan" || preset.id === "takeoff") return;
    const model = bimState.model;
    const cat = preset.categories[0]!;
    const v = makeView(model.mint(), t(preset.labelKey), "schedule");
    v.schedule = makeSchedule(cat, [...preset.fields]);
    model.addView(v);
    let sheet = model.sheets()[0];
    if (!sheet) {
      let tb = model.titleblocks()[0];
      if (!tb) {
        tb = { id: model.mint(), name: "A1", size: "A1", fields: [...TITLEBLOCK_FIELDS] };
        model.addTitleblock(tb);
      }
      sheet = makeSheet(model.mint(), "A101", "Sheet 1");
      sheet.titleblockId = tb.id;
      model.addSheet(sheet);
    }
    const slot = nextViewportPlacement(model, sheet);
    sheet.viewports.push({
      id: model.mint(),
      viewId: v.id,
      at: slot.at,
      widthMm: slot.widthMm,
      heightMm: slot.heightMm,
      showTitle: true,
    });
    autoArrangeSheetViewports(model, sheet);
    notifyBimState(drawing);
    setDocumentMode(drawing, "sheets");
    bus.emit("pane:mode", { documentId: drawing.id, mode: "sheets" });
  };

  const handleRenumber = () => {
    if (!bimState) return;
    const preset = BIM_PRESETS.find((p) => p.id === bimPresetId) ?? BIM_PRESETS[0]!;
    if (preset.id !== "doors" && preset.id !== "windows") return;
    const cat = preset.categories[0] as "door" | "window";
    const prefix = cat === "door" ? "D" : "W";
    renumberMarksInSchedule(bimState.model, cat, prefix);
    notifyBimState(drawing);
    syncEmitted(drawing, bimState.model, "RenumberMarks");
    setNotice(t("schedulesStudio.renumberMarks"));
  };

  const editableColumns = table.columns.filter((c) => c.editable);
  const activeBulkCol = editableColumns.some((c) => c.key === bulkCol)
    ? bulkCol
    : editableColumns[0]?.key ?? "";

  const handleBulkFill = () => {
    if (!bimState || !activeBulkCol) return;
    let updated = 0;
    for (const row of sortedRows) {
      if (!row.rawRow) continue;
      const prevRaw = row.rawRow.cells[activeBulkCol];
      const nextVal = parseCellInput(bulkValue, prevRaw);
      if (editScheduleCell(bimState.model, row.rawRow, activeBulkCol, nextVal) === null) {
        updated += 1;
      }
    }
    if (updated > 0) {
      notifyBimState(drawing);
      syncEmitted(drawing, bimState.model, "ScheduleBulkFill");
      bump((n) => n + 1);
      setNotice(t("schedulesStudio.bulkFilled", { count: String(updated) }));
    }
  };

  const rowCountLabel = t("schedulesStudio.rowsCount", { count: String(sortedRows.length) });

  return (
    <div
      data-testid="schedules-studio-viewport"
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        background: "var(--bg)",
        color: "var(--text)",
        overflow: "hidden",
      }}
    >
      {/* Top Toolbar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "6px 12px",
          borderBottom: "1px solid var(--border)",
          background: "var(--bg-panel)",
          flexWrap: "wrap",
        }}
      >
        <strong style={{ fontSize: 12.5, marginRight: 6 }}>{t("schedulesStudio.title")}</strong>
        <input
          type="text"
          data-testid="schedules-studio-search"
          aria-label={t("specsPanel.filterPlaceholder")}
          placeholder={t("specsPanel.filterPlaceholder")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ ...inputStyle, width: 170 }}
        />
        <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{rowCountLabel}</span>
        {isBim && bimPresetId !== "areaPlan" && bimPresetId !== "takeoff" && (
          <button
            type="button"
            data-testid="schedules-studio-itemize"
            aria-pressed={!itemize}
            style={toolBtn(!itemize)}
            onClick={() => setItemize((v) => !v)}
          >
            {itemize ? t("schedulesStudio.itemized") : t("schedulesStudio.grouped")}
          </button>
        )}
        <button
          type="button"
          data-testid="schedules-studio-columns-toggle"
          aria-pressed={colsOpen}
          style={toolBtn(colsOpen)}
          onClick={() => setColsOpen((v) => !v)}
        >
          {t("schedulesStudio.columns")}
        </button>
        <button
          type="button"
          data-testid="schedules-studio-locate"
          disabled={sortedRows.length === 0}
          style={toolBtn(false)}
          onClick={handleLocateSelected}
        >
          {t("schedulesStudio.locateInModel")}
        </button>
        <div style={{ flex: 1 }} />
        {isBim && (
          <button
            type="button"
            data-testid="schedules-studio-open-sheets"
            style={toolBtn(false)}
            onClick={() => bus.emit("pane:mode", { documentId: drawing.id, mode: "sheets" })}
          >
            {t("sheetStudio.openStudio")}
          </button>
        )}
        {isBim && (
          <button
            type="button"
            data-testid="schedules-studio-assign-spec"
            style={toolBtn(false)}
            onClick={() => bus.emit("dialog:bimSpecAssign", undefined)}
          >
            {t("specStudio.assignSpec")}
          </button>
        )}
        {isBim && (
          <button
            type="button"
            data-testid="schedules-studio-tag-all"
            style={toolBtn(false)}
            onClick={() => bus.emit("dialog:bimTagAll", undefined)}
          >
            {t("bim.quickDialogs.applyTags")}
          </button>
        )}
        {isBim && (
          <button
            type="button"
            data-testid="schedules-studio-cobie"
            style={toolBtn(false)}
            onClick={() => {
              if (!bimState) return;
              downloadCsv("cobie.csv", exportCobieSingleCsv(bimState.model));
            }}
          >
            {t("schedulesStudio.cobieCsv")}
          </button>
        )}
        {isBim && (bimPresetId === "doors" || bimPresetId === "windows") && (
          <button type="button" data-testid="schedules-studio-renumber" style={toolBtn(false)} onClick={handleRenumber}>
            {t("schedulesStudio.renumberMarks")}
          </button>
        )}
        {isBim && bimPresetId !== "areaPlan" && bimPresetId !== "takeoff" && (
          <button type="button" data-testid="schedules-studio-place" style={toolBtn(false)} onClick={handlePlaceOnSheet}>
            {t("schedulesStudio.placeOnSheet")}
          </button>
        )}
        <button
          type="button"
          data-testid="schedules-studio-export"
          style={toolBtn(false)}
          onClick={() => downloadCsv((isBim ? bimPresetId : cadPresetId) + ".csv", table.csvText)}
        >
          {t("schedulesStudio.exportCsv")}
        </button>
        <button
          type="button"
          data-testid="schedules-studio-export-xlsx"
          style={toolBtn(false)}
          onClick={() => {
            void import("../../io/xlsxExport").then(({ buildXlsxWorkbook }) => {
              const sheets: { name: string; columns: string[]; rows: string[][] }[] = [
                {
                  name: isBim ? bimPresetId : cadPresetId,
                  columns: table.columns.map((c) => c.heading),
                  rows: table.rows.map((r) => table.columns.map((c) => r.values[c.key] ?? "")),
                },
              ];
              if (isBim && bimState) {
                const report = buildQuantityTakeoff(bimState.model, DEFAULT_TAKEOFF_RATES);
                if (bimPresetId !== "takeoff" && report.rows.length > 0) {
                  sheets.push({
                    name: "Takeoff",
                    columns: ["Category", "Count", "Quantity", "Unit", "Cost"],
                    rows: report.rows.map((ln) => [ln.category, String(ln.count), ln.quantity.toFixed(2), ln.unit, ln.totalCost.toFixed(2)]),
                  });
                }
                const areas = buildAreaPlanSchedule(bimState.model);
                if (bimPresetId !== "areaPlan" && areas.length > 0) {
                  sheets.push({
                    name: "Areas",
                    columns: ["Number", "Name", "Level", "Area (m²)"],
                    rows: areas.map((r) => [r.number, r.name, r.levelName, r.netAreaM2.toFixed(2)]),
                  });
                }
              } else {
                if (cadPresetId !== "layers") {
                  sheets.push({
                    name: "Layers",
                    columns: ["Name", "Entities"],
                    rows: drawing.layers().map((l) => [l.name, String([...drawing.modelSpace().all()].filter((e) => e.layerId === l.id).length)]),
                  });
                }
              }
              const bytes = buildXlsxWorkbook(sheets);
              if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
                const copy = new Uint8Array(bytes.byteLength);
                copy.set(bytes);
                const blob = new Blob([copy], {
                  type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = exportBaseName(drawing) + "-schedules.xlsx";
                a.click();
                URL.revokeObjectURL(url);
              }
              setNotice(t("schedulesStudio.xlsxExported"));
            }).catch(() => {});
          }}
        >
          {t("schedulesStudio.exportXlsx")}
        </button>
        <button type="button" data-testid="schedules-studio-back-model" style={toolBtn(false)} onClick={handleBackToModel}>
          {t("schedulesStudio.backToModel")}
        </button>
      </div>

      {isBim && editableColumns.length > 0 && (
        <div
          data-testid="schedules-studio-bulk-fill"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            padding: "4px 12px",
            borderBottom: "1px solid var(--border)",
            background: "var(--bg-elev)",
            fontSize: 11,
          }}
        >
          <span style={{ color: "var(--text-dim)", fontWeight: 600 }}>{t("schedulesStudio.bulkFillLabel")}</span>
          <div style={{ width: 132 }}>
            <Select
              ariaLabel={t("schedulesStudio.bulkFillColumn")}
              value={activeBulkCol}
              options={editableColumns.map((col) => ({ value: col.key, label: col.heading }))}
              onChange={(val) => setBulkCol(val)}
            />
          </div>
          <input
            type="text"
            data-testid="schedules-studio-bulk-value"
            aria-label={t("schedulesStudio.bulkFillValue")}
            placeholder={t("schedulesStudio.bulkFillValue")}
            value={bulkValue}
            onChange={(e) => setBulkValue(e.target.value)}
            style={{ ...inputStyle, width: 160 }}
          />
          <button
            type="button"
            data-testid="schedules-studio-bulk-apply"
            style={toolBtn(false)}
            onClick={handleBulkFill}
          >
            {t("schedulesStudio.bulkFillApply")}
          </button>
        </div>
      )}

      {colsOpen && (
        <div
          data-testid="schedules-studio-columns-strip"
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 8,
            padding: "5px 12px",
            borderBottom: "1px solid var(--border)",
            background: "var(--bg-elev)",
            fontSize: 11,
          }}
        >
          {table.columns.map((col) => {
            const visible = !hiddenCols.has(col.key);
            return (
              <label key={col.key} style={{ display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={visible}
                  onChange={() => {
                    setHiddenCols((prev) => {
                      const next = new Set(prev);
                      if (next.has(col.key)) next.delete(col.key);
                      else next.add(col.key);
                      return next;
                    });
                  }}
                />
                <span>{col.heading}</span>
              </label>
            );
          })}
        </div>
      )}

      {notice && (
        <div style={{ padding: "4px 12px", fontSize: 11, borderBottom: "1px solid var(--border)", background: "var(--bg-elev)" }}>
          {notice}
        </div>
      )}

      {(() => {
        const savedFilters = schedState.savedFilters ?? [];
        const activePreset = isBim ? bimPresetId : cadPresetId;
        const costTotal =
          isBim && bimPresetId === "takeoff"
            ? table.rows.reduce((sum, r) => sum + (Number(r.values.cost) || 0), 0)
            : null;
        return (
          <div
            data-testid="schedules-studio-presets-bar"
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "4px 12px",
              borderBottom: "1px solid var(--border)",
              background: "var(--bg-panel)",
              fontSize: 10.5,
              flexWrap: "wrap",
            }}
          >
            <input
              type="text"
              data-testid="schedules-studio-filter-name"
              aria-label={t("schedulesStudio.filterNamePlaceholder")}
              placeholder={t("schedulesStudio.filterNamePlaceholder")}
              value={filterName}
              onChange={(e) => setFilterName(e.target.value)}
              style={{
                padding: "2px 6px",
                borderRadius: 3,
                border: "1px solid var(--border)",
                background: "var(--bg)",
                color: "var(--text)",
                fontSize: 10.5,
                width: 130,
              }}
            />
            <button
              type="button"
              data-testid="schedules-studio-save-filter"
              style={toolBtn(false)}
              onClick={() => {
                const nm = filterName.trim();
                if (!nm) return;
                const next = [
                  ...savedFilters.filter((f) => f.name !== nm),
                  {
                    id: "flt_" + String(Date.now()),
                    name: nm,
                    presetId: activePreset,
                    search,
                    itemize,
                  },
                ];
                updateSchedulesStudioState(drawing, { savedFilters: next });
                setFilterName("");
                setNotice(t("schedulesStudio.filterSaved", { name: nm }));
              }}
            >
              {t("schedulesStudio.saveFilterBtn")}
            </button>
            {savedFilters.map((f) => (
              <span
                key={f.id}
                data-testid={"schedules-studio-saved-" + f.id}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 3,
                  padding: "1px 6px",
                  borderRadius: 10,
                  border: "1px solid var(--border)",
                  background: "var(--bg)",
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (isBim) updateSchedulesStudioState(drawing, { bimPresetId: f.presetId, itemize: f.itemize });
                    else updateSchedulesStudioState(drawing, { cadPresetId: f.presetId });
                    setSearch(f.search);
                  }}
                  style={{ border: 0, background: "transparent", color: "var(--text)", fontSize: 10.5, cursor: "pointer", padding: 0 }}
                >
                  {f.name}
                </button>
                <button
                  type="button"
                  aria-label={t("dialog.close")}
                  onClick={() => {
                    updateSchedulesStudioState(drawing, {
                      savedFilters: savedFilters.filter((x) => x.id !== f.id),
                    });
                  }}
                  style={{ border: 0, background: "transparent", color: "var(--text-dim)", fontSize: 10, cursor: "pointer", padding: 0 }}
                >
                  ×
                </button>
              </span>
            ))}
            {costTotal !== null && (
              <span
                data-testid="schedules-studio-summary-total"
                style={{ marginLeft: "auto", fontWeight: 600, color: "var(--accent)" }}
              >
                {t("schedulesStudio.summaryTotal", { total: costTotal.toFixed(2) })}
              </span>
            )}
          </div>
        );
      })()}

      {/* Body */}
      <div style={{ flex: 1, minHeight: 0, display: "flex", overflow: "hidden" }}>
        {/* Left Preset Rail */}
        <div
          style={{
            width: 205,
            flexShrink: 0,
            borderRight: "1px solid var(--border)",
            background: "var(--bg-panel)",
            overflowY: "auto",
            padding: 8,
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          {isBim
            ? BIM_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  data-testid={"schedules-studio-preset-" + p.id}
                  onClick={() => {
                    setBimPresetId(p.id);
                    setEditing(null);
                    setSortCol(null);
                  }}
                  style={navBtn(bimPresetId === p.id)}
                >
                  {t(p.labelKey)}
                </button>
              ))
            : (
                [
                  ["layers", "schedulesStudio.cadSummaryLayers"],
                  ["blocks", "schedulesStudio.cadSummaryBlocks"],
                  ["entities", "schedulesStudio.cadSummaryEntities"],
                ] as const
              ).map(([id, key]) => (
                <button
                  key={id}
                  type="button"
                  data-testid={"schedules-studio-preset-" + id}
                  onClick={() => {
                    setCadPresetId(id);
                    setSortCol(null);
                  }}
                  style={navBtn(cadPresetId === id)}
                >
                  {t(key)}
                </button>
              ))}
        </div>

        {/* Center Spreadsheet */}
        {(() => {
          const visibleCols = table.columns.filter((c) => !hiddenCols.has(c.key));
          return (
        <div style={{ flex: 1, minWidth: 0, overflow: "auto", padding: 12 }}>
          <table
            data-testid="schedules-studio-table"
            style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}
          >
            <thead>
              <tr>
                {visibleCols.map((col) => (
                  <th
                    key={col.key}
                    onClick={() => {
                      if (sortCol === col.key) setSortAsc((v) => !v);
                      else {
                        setSortCol(col.key);
                        setSortAsc(true);
                      }
                    }}
                    style={{
                      position: "sticky",
                      top: 0,
                      textAlign: "left",
                      padding: "6px 8px",
                      background: "var(--bg-panel)",
                      borderBottom: "1px solid var(--border)",
                      fontWeight: 700,
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {col.heading + (sortCol === col.key ? (sortAsc ? " ▲" : " ▼") : "")}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((row) => (
                <tr
                  key={row.key}
                  data-testid={"schedules-studio-row-" + row.key}
                  onClick={() => handleSelectRow(row.key, row.elementIds)}
                  style={{
                    borderBottom: "1px solid var(--border)",
                    cursor: "pointer",
                    background: selectedRowKey === row.key ? "color-mix(in srgb, var(--accent) 14%, transparent)" : undefined,
                  }}
                >
                  {visibleCols.map((col) => {
                    const isEditing = editing && editing.rowKey === row.key && editing.field === col.key;
                    return (
                      <td
                        key={col.key}
                        onDoubleClick={(e) => {
                          if (!col.editable || !row.rawRow) return;
                          e.stopPropagation();
                          const prev = row.rawRow.cells[col.key];
                          setEditing({ rowKey: row.key, field: col.key, draft: prev === undefined || prev === null ? "" : String(prev) });
                        }}
                        style={{ padding: "5px 8px", whiteSpace: "nowrap" }}
                      >
                        {isEditing ? (
                          <input
                            type="text"
                            autoFocus
                            data-testid={"schedules-studio-edit-" + col.key}
                            value={editing.draft}
                            onChange={(e) => setEditing({ ...editing, draft: e.target.value })}
                            onBlur={() => handleCommitEdit(col.key, editing.draft, row.rawRow)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") handleCommitEdit(col.key, editing.draft, row.rawRow);
                              if (e.key === "Escape") setEditing(null);
                            }}
                            style={{ ...inputStyle, width: "100%", minWidth: 64 }}
                          />
                        ) : (
                          row.values[col.key] ?? ""
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr data-testid="schedules-studio-totals" style={{ background: "var(--bg-panel)", fontWeight: 700, borderTop: "2px solid var(--border)" }}>
                {visibleCols.map((col, idx) => {
                  if (idx === 0) {
                    return <td key={col.key} style={totalCellStyle}>{t("schedulesStudio.totals") + " (" + sortedRows.length + ")"}</td>;
                  }
                  const sum = sortedRows.reduce((acc, r) => {
                    const n = Number(r.values[col.key]);
                    return Number.isFinite(n) ? acc + n : acc;
                  }, 0);
                  const allNumeric = sortedRows.length > 0 && sortedRows.every((r) => {
                    const raw = (r.values[col.key] ?? "").trim();
                    return raw !== "" && Number.isFinite(Number(raw));
                  });
                  return (
                    <td key={col.key} style={{ padding: "6px 8px", fontVariantNumeric: "tabular-nums" }}>
                      {allNumeric ? (Number.isInteger(sum) ? String(sum) : sum.toFixed(2)) : ""}
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          </table>
        </div>
          );
        })()}
      </div>
    </div>
  );
}

const toolBtn = (active: boolean): React.CSSProperties => ({
  padding: "4px 9px",
  borderRadius: 4,
  border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
  background: active ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "var(--bg)",
  color: active ? "var(--accent)" : "var(--text)",
  fontSize: 11,
  cursor: "pointer",
  whiteSpace: "nowrap",
});

const navBtn = (active: boolean): React.CSSProperties => ({
  padding: "7px 9px",
  borderRadius: 4,
  border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
  background: active ? "color-mix(in srgb, var(--accent) 14%, transparent)" : "var(--bg)",
  color: active ? "var(--accent)" : "var(--text)",
  fontSize: 11.5,
  fontWeight: active ? 600 : 400,
  cursor: "pointer",
  textAlign: "left",
});

const totalCellStyle: React.CSSProperties = {
  padding: "6px 8px",
};

const inputStyle: React.CSSProperties = {
  padding: "3px 6px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11.5,
};
