import { useEffect, useMemo, useState } from "react";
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
import { elementOfEmitted } from "../element/solve";
import { resolveRoom } from "../element/room";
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

type SchedulePresetId = "doors" | "windows" | "rooms" | "walls" | "structure";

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
];

const COMPUTED_SET = new Set<string>(COMPUTED_FIELDS);
const SCHEDULE_GENERATED_BY = "schedule:bim";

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
  const [, bump] = useState(0);
  const [presetId, setPresetId] = useState<SchedulePresetId>("doors");
  const [itemize, setItemize] = useState(true);
  const [editing, setEditing] = useState<{ rowKey: string; colKey: string; value: string } | null>(
    null,
  );
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => subscribeBimState(drawing, () => bump((n) => n + 1)), [drawing]);

  const state = getBimState(drawing);
  const preset = SCHEDULE_PRESETS.find((p) => p.id === presetId) ?? SCHEDULE_PRESETS[0]!;

  const tableData: BuiltTableData | null = useMemo(() => {
    if (!state) return null;
    const fields = [...preset.fields];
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
          const cells = fields.map((k) => formatCell(row.cells[k]));
          if (preset.withRoomArea) {
            let areaMm2 = 0;
            for (const eid of row.elementIds) {
              const el = state.model.element(eid);
              if (el) areaMm2 += resolveRoom(state.model, el).area ?? 0;
            }
            cells.push(areaMm2 > 0 ? `${(areaMm2 / 1e6).toFixed(1)} m²` : "—");
          }
          allRows.push({ row, cells });
        }
      }
    }

    const headings = fields.map((_, i) => columnHeading(baseDef, i));
    const keys = [...fields];
    if (preset.withRoomArea) {
      keys.push("__roomArea");
      headings.push(t("bim.schedule.col.area"));
    }

    return {
      title: t(preset.labelKey),
      keys,
      headings,
      rows: allRows,
    };
  }, [state, preset, itemize]);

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
    const parsed = parseCellInput(nextRaw, row.cells[colKey]);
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
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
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

      {!tableData.rows.length ? (
        <div style={{ color: "var(--text-dim)", fontSize: 11.5, padding: "12px 4px" }}>
          {t("bim.schedule.empty")}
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
                {tableData.headings.map((h, i) => (
                  <th
                    key={tableData.keys[i]}
                    style={{
                      textAlign: "left",
                      padding: "4px 6px",
                      borderBottom: "1px solid var(--border)",
                      color: "var(--text-dim)",
                      fontWeight: 600,
                      whiteSpace: "nowrap",
                    }}
                  >
                    {h}
                  </th>
                ))}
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
                              setEditing({ rowKey, colKey, value: cellText });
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
