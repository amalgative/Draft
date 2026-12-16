import { t, tPlural } from "../../i18n/t";
import { columnCount, REMEASURE, rowCount, withMerge } from "../../engine/scene/tableEntity";
import { buildBomTableRows, parseCsvToCells, tableToCsv } from "../../engine/scene/tableFormulas";
import type { TableEntity } from "../../engine/scene/entity";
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
      ...REMEASURE,
    };
    ctx.commit([entity], "TABLECSV");
    ctx.echo(tPlural("tablecsv.echo.imported", cells.length));
  },
};
