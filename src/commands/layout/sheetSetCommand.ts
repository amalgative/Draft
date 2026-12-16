import { t, tPlural } from "../../i18n/t";
import { defaultSheetIn } from "../../engine/scene/layout";
import {
  buildSheetIndexCells,
  buildSheetSetSummary,
  collectSheetSyncChanges,
  renumberSheets,
} from "../../engine/scene/sheetSet";
import { REMEASURE, withMerge } from "../../engine/scene/tableEntity";
import type { TableEntity } from "../../engine/scene/entity";
import { makeTable } from "../draw/tableCommands";
import type { CommandContext, CommandDef } from "../types";

const sheetLineMessage = (num: number, name: string, paper: string, vp: number): string =>
  [`#${num}`, name, paper, `VP:${vp}`].join(" | ");

function resolveSheetOption(raw: string): string {
  const norm = raw.trim().toLowerCase();
  const options = ["List", "Add", "Renumber", "Sync", "Index"];
  return options.find((o) => o.toLowerCase() === norm || o.toLowerCase().startsWith(norm)) ?? raw;
}

/** Manage sheets across the drawing, sync title-block fields, and insert a Sheet Index table. */
export const sheetSetCommand: CommandDef = {
  id: "layout.sheetset",
  title: "Sheet Set",
  aliases: ["sheetset", "ssm"],

  async run(ctx: CommandContext) {
    for (;;) {
      const optRes = await ctx.getString({
        prompt: t("sheetset.prompt.option"),
        keywords: ["List", "Add", "Renumber", "Sync", "Index"],
      });
      if (optRes.kind === "cancelled") return;
      const option = resolveSheetOption(
        optRes.kind === "keyword" ? optRes.keyword : optRes.value,
      );

      switch (option) {
        case "List": {
          const summary = buildSheetSetSummary(ctx.drawing);
          ctx.echo(tPlural("sheetset.echo.count", summary.sheetCount));
          for (const s of summary.sheets) {
            ctx.echo(sheetLineMessage(s.number, s.name, s.paper, s.viewportCount));
          }
          break;
        }
        case "Add": {
          const layouts = ctx.drawing.layouts();
          const suggested = ["Sheet", String(layouts.length + 1)].join(" ");
          const nameRes = await ctx.getString({
            prompt: t("sheetset.prompt.newName", { suggested }),
            defaultValue: suggested,
          });
          if (nameRes.kind !== "string") break;
          const name = nameRes.value.trim() || suggested;
          const paper = layouts[0]?.paper ?? defaultSheetIn("inches");
          const created = ctx.drawing.addLayout(name, paper);
          ctx.echo(t("sheetset.echo.added", { name: created.name }));
          break;
        }
        case "Renumber": {
          const prefixRes = await ctx.getString({
            prompt: t("sheetset.prompt.prefix"),
            defaultValue: "A-",
          });
          if (prefixRes.kind !== "string") break;
          const startRes = await ctx.getValue({
            prompt: t("sheetset.prompt.startNumber"),
            defaultValue: 101,
            validate: (v) =>
              Number.isInteger(v) && v >= 0 ? null : t("sheetset.refuse.nonNegativeInt"),
          });
          if (startRes.kind !== "value") break;

          const { renamed } = renumberSheets(ctx.drawing, prefixRes.value, startRes.value);
          const sync = collectSheetSyncChanges(ctx.drawing);
          if (sync.before.length > 0) {
            ctx.modify(sync.before, sync.after, "SHEETSET");
          }
          ctx.echo(tPlural("sheetset.echo.renumbered", renamed));
          break;
        }
        case "Sync": {
          const projRes = await ctx.getString({
            prompt: t("sheetset.prompt.project"),
            defaultValue: "",
          });
          if (projRes.kind === "cancelled") break;
          const revRes = await ctx.getString({
            prompt: t("sheetset.prompt.revision"),
            defaultValue: "",
          });
          if (revRes.kind === "cancelled") break;

          const project = projRes.kind === "string" ? projRes.value.trim() || undefined : undefined;
          const revision = revRes.kind === "string" ? revRes.value.trim() || undefined : undefined;
          const sync = collectSheetSyncChanges(ctx.drawing, { project, revision });
          if (sync.before.length > 0) {
            ctx.modify(sync.before, sync.after, "SHEETSET");
          }
          ctx.echo(
            t("sheetset.echo.synced", {
              fields: sync.textFieldsUpdated,
              blocks: sync.titleBlocksUpdated,
            }),
          );
          break;
        }
        case "Index": {
          const ptRes = await ctx.getPoint({ prompt: t("sheetset.prompt.insertIndex") });
          if (ptRes.kind !== "point") break;
          const summary = buildSheetSetSummary(ctx.drawing);
          const cells = buildSheetIndexCells(summary);
          const base = makeTable(
            ctx.nextId(),
            ptRes.point,
            4,
            cells.length,
            ctx.drawing.activeLayer,
            {
              hasTitle: true,
              hasHeader: true,
              colWidth: 2.4,
            },
          );
          const merged = withMerge(
            {
              ...base,
              cells,
              colWidths: [1.6, 3.6, 2.2, 1.8],
              ...REMEASURE,
            },
            { row: 0, col: 0 },
            { row: 0, col: 3 },
          );
          const entity: TableEntity = { ...base, ...merged };
          ctx.commit([entity], "SHEETSET");
          ctx.echo(tPlural("sheetset.echo.indexCreated", summary.sheetCount));
          break;
        }
        default:
          ctx.refuse(t("sheetset.refuse.unknownOption"));
          break;
      }
    }
  },
};
