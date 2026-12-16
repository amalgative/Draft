import { t, tPlural } from "../../i18n/t";
import { columnCount, REMEASURE, rowCount, withMerge } from "../../engine/scene/tableEntity";
import { buildBomTableRows, parseCsvToCells, tableToCsv } from "../../engine/scene/tableFormulas";
import type { Entity, TableEntity } from "../../engine/scene/entity";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { historyFor } from "../../engine/commands/historyFor";
import { getStoredServerSession, wsToHttpBase } from "../../net/serverAuth";
import { readSequenceSheet } from "../../net/sequenceClient";
import { useSettingsStore } from "../../state/settingsStore";
import { readFileBytes, pickFileToRead } from "../../ipc/commands";
import { errorText } from "../errorText";
import type { CommandContext, CommandDef } from "../types";
import { makeTable } from "./tableCommands";

const csvPayloadMessage = (csv: string): string => csv;

function resolveMode(raw: string): "import" | "export" | null {
  const norm = raw.trim().toLowerCase();
  if (norm === "import" || norm === "i") return "import";
  if (norm === "export" || norm === "e") return "export";
  return null;
}

/** Generate a Bill-of-Materials schedule table aggregating block instances in the drawing. */
export const bomScheduleCommand: CommandDef = {
  id: "draw.bomschedule",
  title: "BOM Schedule",
  aliases: ["bomschedule", "bom", "schedule"],

  async run(ctx: CommandContext) {
    const pick = await ctx.getPoint({ prompt: t("bom.prompt.insert") });
    if (pick.kind !== "point") return;

    const data = buildBomTableRows(ctx.drawing);
    const base = makeTable(
      ctx.nextId(),
      pick.point,
      5,
      data.cells.length,
      ctx.drawing.activeLayer,
      {
        hasTitle: true,
        hasHeader: true,
        colWidth: 2.2,
      },
    );
    const merged = withMerge(
      {
        ...base,
        cells: data.cells,
        colWidths: [1.1, 3.0, 2.2, 3.4, 1.3],
        ...REMEASURE,
      },
      { row: 0, col: 0 },
      { row: 0, col: 4 },
    );
    const entity: TableEntity = { ...base, ...merged };
    ctx.commit([entity], "BOMSCHEDULE");
    ctx.echo(tPlural("bom.echo.created", data.totalInstances));
  },
};

/** Import CSV text into a new Table entity or export an existing Table entity as CSV. */
export const tableCsvCommand: CommandDef = {
  id: "modify.tablecsv",
  title: "Table CSV",
  aliases: ["tablecsv", "csvtable"],

  async run(ctx: CommandContext) {
    const modeRes = await ctx.getString({
      prompt: t("tablecsv.prompt.mode"),
      keywords: ["Import", "Export"],
      defaultValue: "Import",
    });
    if (modeRes.kind === "cancelled") return;
    const rawMode = modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value;
    const mode = resolveMode(rawMode);
    if (!mode) {
      ctx.refuse(t("tablecsv.refuse.invalidMode"));
      return;
    }

    if (mode === "export") {
      const sel = await ctx.getSelection({
        prompt: t("tablecsv.prompt.selectTable"),
        useExisting: true,
      });
      if (sel.kind !== "selection") return;
      const table = sel.ids
        .map((id) => ctx.drawing.get(id))
        .find((e): e is TableEntity => e?.type === "table");
      if (!table) {
        ctx.refuse(t("tablecsv.refuse.noTable"));
        return;
      }
      const csv = tableToCsv(table, true);
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(csv).catch(() => {});
      }
      ctx.echo(
        t("tablecsv.echo.exported", {
          rows: rowCount(table),
          cols: columnCount(table),
        }),
      );
      ctx.echo(csvPayloadMessage(csv));
      return;
    }

    const ptRes = await ctx.getPoint({ prompt: t("tablecsv.prompt.insert") });
    if (ptRes.kind !== "point") return;

    const dataRes = await ctx.getString({ prompt: t("tablecsv.prompt.csvData") });
    if (dataRes.kind !== "string" || !dataRes.value.trim()) return;

    const normalized = dataRes.value.includes("\n")
      ? dataRes.value
      : dataRes.value.replace(/\\n/g, "\n");
    const cells = parseCsvToCells(normalized);
    const cols = cells[0]?.length ?? 1;
    const base = makeTable(
      ctx.nextId(),
      ptRes.point,
      cols,
      cells.length,
      ctx.drawing.activeLayer,
      {
        hasTitle: false,
        hasHeader: cells.length > 1,
        colWidth: 2.5,
      },
    );
    const entity: TableEntity = {
      ...base,
      cells,
      dataLink: {
        kind: "csv",
        source: "pasted-csv",
        updatedAt: new Date().toISOString(),
      },
      ...REMEASURE,
    };
    ctx.commit([entity], "TABLECSV");
    ctx.echo(tPlural("tablecsv.echo.imported", cells.length));
  },
};

/**
 * Merge refreshed incoming rows into a table while preserving any existing cells
 * whose authored content is a formula (`=…`). Expands/shrinks `rowHeights` and
 * `colWidths` safely to maintain `tableInvariant`.
 */
export function mergeLinkedTableCells(
  table: TableEntity,
  incoming: readonly (readonly string[])[],
): Pick<TableEntity, "cells" | "rowHeights" | "colWidths"> {
  const cols = Math.max(
    1,
    columnCount(table),
    ...incoming.map((r) => r.length),
  );
  const rows = Math.max(1, incoming.length);
  const cells: string[][] = [];
  for (let r = 0; r < rows; r++) {
    const srcRow = incoming[r] ?? [];
    const oldRow = table.cells[r] ?? [];
    const nextRow: string[] = [];
    for (let c = 0; c < cols; c++) {
      const existing = oldRow[c] ?? "";
      if (existing.trim().startsWith("=")) {
        nextRow.push(existing);
      } else {
        nextRow.push(srcRow[c] ?? "");
      }
    }
    cells.push(nextRow);
  }
  const defaultH = table.rowHeights[0] ?? 0.5;
  const defaultW = table.colWidths[0] ?? 2.2;
  const rowHeights = Array.from({ length: rows }, (_, r) => table.rowHeights[r] ?? defaultH);
  const colWidths = Array.from({ length: cols }, (_, c) => table.colWidths[c] ?? defaultW);
  return { cells, rowHeights, colWidths };
}

/**
 * `TABLEUPDATE` (`DATALINKUPDATE`) — refresh linked CSV or Sequence tables
 * (preserving `=` formulas) and recompute table layout metrics undoably.
 */
export const tableUpdateCommand: CommandDef = {
  id: "annotate.tableupdate",
  title: "Update Linked Tables",
  aliases: ["tableupdate", "datalinkupdate"],

  async run(ctx: CommandContext) {
    const selectedTables = [...ctx.drawing.selected]
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is TableEntity => e?.type === "table");
    const allTables = [...ctx.drawing.all()].filter((e): e is TableEntity => e.type === "table");
    const targets =
      selectedTables.length > 0
        ? selectedTables
        : allTables.filter((tbl) => tbl.dataLink !== undefined);
    const working = targets.length > 0 ? targets : allTables;
    if (!working.length) {
      ctx.refuse(t("tablecsv.refuse.noTable"));
      return;
    }

    const st = useSettingsStore.getState();
    const serverUrl = wsToHttpBase(st.drafting.collabServerUrl.trim() || "http://localhost:8080");
    const token = getStoredServerSession(serverUrl)?.token ?? "";

    const before: Entity[] = [];
    const after: Entity[] = [];
    let csvCache: string[][] | null = null;

    for (const tbl of working) {
      if (tbl.dataLink?.kind === "sequence" && tbl.dataLink.sheetId) {
        try {
          const snap = await readSequenceSheet(serverUrl, token, {
            roomId: tbl.dataLink.source,
            sheetId: tbl.dataLink.sheetId,
          });
          const merged = mergeLinkedTableCells(tbl, snap.grid.length ? snap.grid : [[snap.title ?? tbl.dataLink.sheetId]]);
          before.push(tbl);
          after.push({
            ...tbl,
            ...merged,
            dataLink: {
              ...tbl.dataLink,
              updatedAt: new Date().toISOString(),
            },
            ...REMEASURE,
          });
        } catch (err) {
          ctx.refuse(t("tableUpdate.refuse.failed", { error: errorText(err) }));
          return;
        }
      } else if (tbl.dataLink?.kind === "csv") {
        if (!csvCache) {
          let rawCsv: string | null = null;
          if (tbl.dataLink.source && tbl.dataLink.source !== "pasted-csv" && !tbl.dataLink.source.startsWith("mem:")) {
            try {
              const bytes = await readFileBytes(tbl.dataLink.source);
              rawCsv = new TextDecoder().decode(bytes);
            } catch {
              rawCsv = null;
            }
          }
          if (!rawCsv) {
            const promptRes = await ctx.getString({
              prompt: t("tableUpdate.prompt.csvOrBrowse"),
              keywords: ["Browse"],
              defaultValue: "Browse",
            });
            if (promptRes.kind === "cancelled") return;
            if (promptRes.kind === "keyword" || !promptRes.value.trim()) {
              const picked = await pickFileToRead(
                t("tableUpdate.pick.title"),
                t("tableUpdate.pick.label"),
                ["csv", "tsv", "txt"],
              );
              if (!picked) continue;
              const bytes = await readFileBytes(picked);
              rawCsv = new TextDecoder().decode(bytes);
            } else {
              const txt = promptRes.value;
              rawCsv = txt.includes("\n") ? txt : txt.replace(/\\n/g, "\n");
            }
          }
          if (rawCsv && rawCsv.trim()) {
            csvCache = parseCsvToCells(rawCsv);
          }
        }
        if (csvCache) {
          const merged = mergeLinkedTableCells(tbl, csvCache);
          before.push(tbl);
          after.push({
            ...tbl,
            ...merged,
            dataLink: {
              ...tbl.dataLink,
              updatedAt: new Date().toISOString(),
            },
            ...REMEASURE,
          });
        }
      } else {
        before.push(tbl);
        after.push({ ...tbl, ...REMEASURE });
      }
    }

    if (!after.length) {
      ctx.echo(t("tableUpdate.echo.noneUpdated"));
      return;
    }

    historyFor(ctx.drawing).execute(new ModifyEntitiesCommand(ctx.drawing, before, after, "TABLEUPDATE"));
    ctx.echo(tPlural("tableUpdate.echo.updated", after.length));
  },
};
