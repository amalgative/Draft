import { t, tPlural } from "../../i18n/t";
import { useSettingsStore } from "../../state/settingsStore";
import { historyFor } from "../../engine/commands/historyFor";
import { columnCount, REMEASURE, rowCount } from "../../engine/scene/tableEntity";
import { evaluateTableCell } from "../../engine/scene/tableFormulas";
import type { TableEntity } from "../../engine/scene/entity";
import { getStoredServerSession, wsToHttpBase } from "../../net/serverAuth";
import {
  extractParameterPairs,
  readSequenceSheet,
  tableRowsToSequenceWrites,
  writeSequenceCells,
} from "../../net/sequenceClient";
import { flexTo } from "../system/flexCommands";
import { makeTable } from "../draw/tableCommands";
import { errorText } from "../errorText";
import type { CommandContext, CommandDef } from "../types";

const FALLBACK_SERVER = "http://localhost:8080";

function resolveSyncMode(raw: string): "pushTable" | "pullTable" | "pullParams" | null {
  const s = raw.trim().toLowerCase().replace(/[^a-z]/g, "");
  if (s === "pushtable" || s === "push") return "pushTable";
  if (s === "pulltable" || s === "table") return "pullTable";
  if (s === "pullparams" || s === "params") return "pullParams";
  return null;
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
      keywords: ["PushTable", "PullTable", "PullParams"],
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
        ctx.echo(
          tPlural("seqSync.echo.pushed", res.written, {
            count: res.written,
            sheetId,
          }),
        );
        return;
      }

      const snap = await readSequenceSheet(serverUrl, token, { roomId, sheetId });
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
      ctx.echo(t("seqSync.echo.tablePulled", { sheetId, rows, cols }));
    } catch (err) {
      ctx.refuse(t("seqSync.refuse.failed", { error: errorText(err) }));
    }
  },
};
