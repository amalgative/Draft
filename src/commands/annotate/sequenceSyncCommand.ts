import { t, tPlural } from "../../i18n/t";
import { useSettingsStore } from "../../state/settingsStore";
import { historyFor } from "../../engine/commands/historyFor";
import { columnCount, REMEASURE, rowCount } from "../../engine/scene/tableEntity";
import { evaluateTableCell } from "../../engine/scene/tableFormulas";
import type { TableEntity } from "../../engine/scene/entity";
import type { Drawing } from "../../engine/scene/drawing";
import { currentValues } from "../../engine/system/systemParameters";
import { getStoredServerSession, wsToHttpBase } from "../../net/serverAuth";
import { recordSuiteActivity } from "../../net/suiteActivity";
import {
  extractParameterPairs,
  readSequenceSheet,
  tableRowsToSequenceWrites,
  writeSequenceCells,
  type SequenceSheetSnapshot,
} from "../../net/sequenceClient";
import { flexTo } from "../system/flexCommands";
import { makeTable } from "../draw/tableCommands";
import { errorText } from "../errorText";
import type { CommandContext, CommandDef } from "../types";

const FALLBACK_SERVER = "http://localhost:8080";

function resolveSyncMode(raw: string): "pushTable" | "pullTable" | "pullParams" | "preview" | null {
  const s = raw.trim().toLowerCase().replace(/[^a-z]/g, "");
  if (s === "pushtable" || s === "push") return "pushTable";
  if (s === "pulltable" || s === "table") return "pullTable";
  if (s === "pullparams" || s === "params") return "pullParams";
  if (s === "preview" || s === "diff" || s === "dryrun") return "preview";
  return null;
}

export interface SequenceParamDiffLine {
  readonly name: string;
  readonly current: string;
  readonly next: string;
}

export interface SequenceParamDiffResult {
  readonly unmatched: number;
  readonly changed: number;
  readonly unchanged: number;
  readonly lines: readonly SequenceParamDiffLine[];
}

/** Pure non-mutating diff between incoming Sequence parameter pairs and `drawing.system`. */
export function diffSequenceParams(
  drawing: Drawing,
  pairs: readonly { readonly name: string; readonly value: number }[],
): SequenceParamDiffResult {
  const sys = drawing.system;
  if (!sys) {
    return { unmatched: pairs.length, changed: 0, unchanged: 0, lines: [] };
  }
  const vals = currentValues(sys);
  let unmatched = 0;
  let changed = 0;
  let unchanged = 0;
  const lines: SequenceParamDiffLine[] = [];

  for (const pair of pairs) {
    const match = sys.parameters.find(
      (p) =>
        p.id.toLowerCase() === pair.name.toLowerCase() ||
        p.name.toLowerCase() === pair.name.toLowerCase(),
    );
    if (!match) {
      unmatched++;
      continue;
    }
    const curRaw = vals[match.id];
    const curNum = typeof curRaw === "number" ? curRaw : Number(curRaw);
    const same = Number.isFinite(curNum) ? Math.abs(curNum - pair.value) <= 1e-6 : String(curRaw) === String(pair.value);
    if (same) {
      unchanged++;
    } else {
      changed++;
      lines.push({
        name: match.name || match.id,
        current: String(curRaw ?? ""),
        next: String(pair.value),
      });
    }
  }
  return { unmatched, changed, unchanged, lines };
}

export interface SequenceTableDiffResult {
  readonly addedRows: number;
  readonly changedCells: number;
  readonly unchangedCells: number;
}

/** Pure non-mutating diff between a drawing table (or null) and an incoming Sequence snapshot. */
export function diffSequenceTable(
  table: TableEntity | null,
  snapshot: SequenceSheetSnapshot,
): SequenceTableDiffResult {
  const incoming = snapshot.grid;
  if (!table) {
    let totalCells = 0;
    for (const r of incoming) totalCells += r.length;
    return {
      addedRows: incoming.length,
      changedCells: totalCells,
      unchangedCells: 0,
    };
  }
  const local = evaluatedTableGrid(table);
  const maxRows = Math.max(local.length, incoming.length);
  let addedRows = 0;
  let changedCells = 0;
  let unchangedCells = 0;

  for (let r = 0; r < maxRows; r++) {
    const lr = local[r];
    const ir = incoming[r];
    if (!lr && ir) {
      addedRows++;
      changedCells += ir.length;
      continue;
    }
    if (!ir) continue;
    const cols = Math.max(lr?.length ?? 0, ir.length);
    for (let c = 0; c < cols; c++) {
      const a = (lr?.[c] ?? "").trim();
      const b = (ir[c] ?? "").trim();
      if (a === b) unchangedCells++;
      else changedCells++;
    }
  }
  return { addedRows, changedCells, unchangedCells };
}

/** Evaluated 2D string matrix of an existing `TableEntity` (resolving `=` formulas). */
export function evaluatedTableGrid(table: TableEntity): string[][] {
  const rows = rowCount(table);
  const cols = columnCount(table);
  const out: string[][] = [];
  for (let r = 0; r < rows; r++) {
    const line: string[] = [];
    for (let c = 0; c < cols; c++) {
      line.push(evaluateTableCell(table, r, c));
    }
    out.push(line);
  }
  return out;
}

/**
 * `SEQSYNC` — synchronize schedules and parameters with an Amalgative Sequence
 * spreadsheet via the server's Remote MCP (`/mcp`) tools (`sheet.readSnapshot`,
 * `sheet.writeCell`).
 */
export const sequenceSyncCommand: CommandDef = {
  id: "annotate.seqsync",
  title: "Sequence Sync",
  aliases: ["seqsync", "sequencesync"],

  async run(ctx: CommandContext) {
    const modeRes = await ctx.getString({
      prompt: t("seqSync.prompt.mode"),
      keywords: ["PushTable", "PullTable", "PullParams", "Preview"],
      defaultValue: "PushTable",
    });
    if (modeRes.kind === "cancelled") return;
    const mode = resolveSyncMode(modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value);
    if (!mode) {
      ctx.refuse(t("seqSync.refuse.invalidMode"));
      return;
    }

    const st = useSettingsStore.getState();
    const serverUrl = wsToHttpBase(st.drafting.collabServerUrl.trim() || FALLBACK_SERVER);
    const token = getStoredServerSession(serverUrl)?.token ?? "";

    const roomRes = await ctx.getString({
      prompt: t("seqSync.prompt.roomId"),
      defaultValue: st.drafting.linkedSequenceRoomId,
    });
    if (roomRes.kind === "cancelled") return;
    const roomId = (roomRes.kind === "keyword" ? roomRes.keyword : roomRes.value).trim();

    const sheetRes = await ctx.getString({
      prompt: t("seqSync.prompt.sheetId"),
      defaultValue: st.drafting.linkedSequenceSheetId,
    });
    if (sheetRes.kind === "cancelled") return;
    const sheetId = (sheetRes.kind === "keyword" ? sheetRes.keyword : sheetRes.value).trim();

    if (!roomId || !sheetId) {
      ctx.refuse(t("seqSync.refuse.missingTarget"));
      return;
    }

    try {
      if (mode === "pushTable") {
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
        const snap = await readSequenceSheet(serverUrl, token, { roomId, sheetId });
        const writes = tableRowsToSequenceWrites(evaluatedTableGrid(table), snap, true);
        if (!writes.length) {
          ctx.echo(t("seqSync.echo.nothingToPush"));
          return;
        }
        const res = await writeSequenceCells(serverUrl, token, { roomId, sheetId, writes });
        useSettingsStore.getState().setDrafting({
          linkedSequenceRoomId: roomId,
          linkedSequenceSheetId: sheetId,
        });
        recordSuiteActivity({
          kind: "sequence.sync",
          heading: `SEQSYNC:${sheetId}`,
          detail: `${res.written}`,
          targetRef: roomId,
        });
        ctx.echo(
          tPlural("seqSync.echo.pushed", res.written, {
            count: res.written,
            sheetId,
          }),
        );
        return;
      }

      const snap = await readSequenceSheet(serverUrl, token, { roomId, sheetId });

      if (mode === "preview") {
        const linkedTable =
          [...ctx.drawing.all()].find(
            (e): e is TableEntity => e.type === "table" && e.dataLink?.kind === "sequence" && e.dataLink.sheetId === sheetId,
          ) ??
          [...ctx.drawing.selected]
            .map((id) => ctx.drawing.get(id))
            .find((e): e is TableEntity => e?.type === "table") ??
          null;
        const paramPairs = ctx.drawing.system ? extractParameterPairs(snap) : [];
        const hasAny = Boolean(linkedTable || ctx.drawing.system || snap.grid.length > 0);
        if (!hasAny) {
          ctx.echo(t("seqSync.preview.noTableOrSystem"));
          return;
        }
        if (linkedTable || snap.grid.length > 0) {
          const td = diffSequenceTable(linkedTable, snap);
          ctx.echo(
            t("seqSync.preview.tableHeader", {
              sheetId,
              added: String(td.addedRows),
              changed: String(td.changedCells),
              unchanged: String(td.unchangedCells),
            }),
          );
        }
        if (ctx.drawing.system && paramPairs.length > 0) {
          const pd = diffSequenceParams(ctx.drawing, paramPairs);
          ctx.echo(
            t("seqSync.preview.paramHeader", {
              sheetId,
              added: String(pd.unmatched),
              changed: String(pd.changed),
              unchanged: String(pd.unchanged),
            }),
          );
          for (const line of pd.lines.slice(0, 8)) {
            ctx.echo(
              t("seqSync.preview.paramLine", {
                name: line.name,
                current: line.current,
                next: line.next,
              }),
            );
          }
        }
        return;
      }

      useSettingsStore.getState().setDrafting({
        linkedSequenceRoomId: roomId,
        linkedSequenceSheetId: sheetId,
      });

      if (mode === "pullParams") {
        const sys = ctx.drawing.system;
        if (!sys) {
          ctx.refuse(t("seqSync.refuse.noSystem"));
          return;
        }
        const pairs = extractParameterPairs(snap);
        const history = historyFor(ctx.drawing);
        let updated = 0;
        for (const pair of pairs) {
          const match = sys.parameters.find(
            (p) =>
              p.id.toLowerCase() === pair.name.toLowerCase() ||
              p.name.toLowerCase() === pair.name.toLowerCase(),
          );
          if (!match) continue;
          const res = flexTo(ctx.drawing, history, match.id, pair.value);
          if (res.ok && res.moved.length > 0) updated++;
        }
        recordSuiteActivity({
          kind: "sequence.sync",
          heading: `SEQSYNC:${sheetId}`,
          detail: `${updated}`,
          targetRef: roomId,
        });
        ctx.echo(tPlural("seqSync.echo.paramsPulled", updated, { count: updated, sheetId }));
        return;
      }

      // mode === "pullTable"
      const pick = await ctx.getPoint({ prompt: t("table.prompt.corner") });
      if (pick.kind !== "point") return;

      const grid = snap.grid.length ? snap.grid.map((row) => [...row]) : [[snap.title ?? sheetId]];
      const rows = Math.max(1, grid.length);
      const cols = Math.max(1, Math.max(...grid.map((r) => r.length)));
      const normalized = grid.map((r) => {
        const row = [...r];
        while (row.length < cols) row.push("");
        return row;
      });
      const base = makeTable(ctx.nextId(), pick.point, cols, rows, ctx.drawing.activeLayer, {
        hasTitle: false,
        hasHeader: snap.columns.length > 0,
        colWidth: 2.2,
      });
      const entity: TableEntity = {
        ...base,
        cells: normalized,
        dataLink: {
          kind: "sequence",
          source: roomId,
          sheetId,
          updatedAt: new Date().toISOString(),
        },
        ...REMEASURE,
      };
      ctx.commit([entity], "SEQSYNC");
      recordSuiteActivity({
        kind: "sequence.sync",
        heading: `SEQSYNC:${sheetId}`,
        detail: `${rows}x${cols}`,
        targetRef: roomId,
      });
      ctx.echo(t("seqSync.echo.tablePulled", { sheetId, rows, cols }));
    } catch (err) {
      ctx.refuse(t("seqSync.refuse.failed", { error: errorText(err) }));
    }
  },
};
