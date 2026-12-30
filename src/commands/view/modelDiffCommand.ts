import {
  buildDiffRevClouds,
  computeDrawingDiff,
  DIFF_COLORS,
  formatDiffCsv,
} from "../../engine/scene/modelDiff";
import type { Entity } from "../../engine/scene/entity";
import { makeLayer } from "../../engine/scene/layer";
import { AddEntitiesCommand, DeleteEntitiesCommand } from "../../engine/commands/entityCommands";
import { historyFor } from "../../engine/commands/historyFor";
import type { CommandDef } from "../types";
import { exportBaseName } from "../../state/documents";
import { t } from "../../i18n/t";

const DIFF_LAYER = "DIFF_OVERLAY";
const REVCLOUD_LAYER = "DIFF_REVCLOUDS";

/** Per-drawing in-memory baseline snapshots for `MODELDIFF` / `BIMDIFF`. */
const baselines = new Map<string, readonly Entity[]>();

function cloneSnapshot(entities: readonly Entity[]): readonly Entity[] {
  return entities.map((e) => structuredClone(e));
}

function ensureOverlayLayer(ctx: Parameters<CommandDef["run"]>[0], id: string, color: string): void {
  if (!ctx.drawing.layer(id)) {
    ctx.drawing.addLayer(makeLayer(id, color));
  }
}

function removeDiffLayers(ctx: Parameters<CommandDef["run"]>[0]): number {
  const toRemove = [...ctx.drawing.all()]
    .filter((e) => e.layerId === DIFF_LAYER || e.layerId === REVCLOUD_LAYER)
    .map((e) => e.id);
  if (toRemove.length === 0) return 0;
  historyFor(ctx.drawing).execute(new DeleteEntitiesCommand(ctx.drawing, toRemove));
  return toRemove.length;
}

function downloadCsv(filename: string, csv: string): void {
  if (typeof document === "undefined" || typeof Blob === "undefined") return;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const modelDiffCommand: CommandDef = {
  id: "view.modelDiff",
  title: "Visual Model Diff",
  aliases: ["modeldiff", "bimdiff", "visualdiff"],
  async run(ctx) {
    const res = await ctx.getString({
      prompt: t("modelDiff.prompt.action"),
      keywords: ["Snapshot", "Compare", "RevClouds", "ExportCSV", "Clear"],
    });
    if (res.kind === "cancelled") return;
    const raw = (res.kind === "keyword" ? res.keyword : res.value).trim().toLowerCase();

    if (raw === "snapshot" || raw === "snap" || raw === "save") {
      const ents = [...ctx.drawing.all()]
        .filter((e) => e.layerId !== DIFF_LAYER && e.layerId !== REVCLOUD_LAYER);
      baselines.set(ctx.drawing.id, cloneSnapshot(ents));
      ctx.echo(t("modelDiff.echo.snapshotSaved", { count: String(ents.length) }));
      return;
    }

    if (raw === "clear" || raw === "reset") {
      const removed = removeDiffLayers(ctx);
      ctx.echo(t("modelDiff.echo.cleared", { count: String(removed) }));
      return;
    }

    const base = baselines.get(ctx.drawing.id);
    if (!base) {
      ctx.refuse(t("modelDiff.refuse.noBaseline"));
      return;
    }

    const current = [...ctx.drawing.all()]
      .filter((e) => e.layerId !== DIFF_LAYER && e.layerId !== REVCLOUD_LAYER);
    const diff = computeDrawingDiff(base, current);

    if (raw === "exportcsv" || raw === "csv") {
      const csv = formatDiffCsv(diff);
      downloadCsv(exportBaseName(ctx.drawing) + "-diff.csv", csv);
      ctx.echo(
        t("modelDiff.echo.csvExported", {
          added: String(diff.addedCount),
          modified: String(diff.modifiedCount),
          deleted: String(diff.deletedCount),
        }),
      );
      return;
    }

    if (raw === "revclouds" || raw === "clouds") {
      ensureOverlayLayer(ctx, REVCLOUD_LAYER, "#ef4444");
      const clouds = buildDiffRevClouds(diff, REVCLOUD_LAYER, () => ctx.drawing.nextId());
      if (clouds.length > 0) {
        historyFor(ctx.drawing).execute(new AddEntitiesCommand(ctx.drawing, clouds, t("cmd.view.modelDiff.title")));
      }
      ctx.echo(t("modelDiff.echo.revCloudsAdded", { count: String(clouds.length) }));
      return;
    }

    if (raw === "compare" || raw === "diff" || raw === "") {
      removeDiffLayers(ctx);
      ensureOverlayLayer(ctx, DIFF_LAYER, "#f59e0b");
      const overlays: Entity[] = [];
      for (const entry of diff.entries) {
        if (entry.status === "unchanged") continue;
        const copy = structuredClone(entry.entity) as Entity;
        (copy as { id: string }).id = ctx.drawing.nextId();
        (copy as { layerId: string }).layerId = DIFF_LAYER;
        (copy as { color: string }).color = DIFF_COLORS[entry.status];
        overlays.push(copy);
      }
      if (overlays.length > 0) {
        historyFor(ctx.drawing).execute(new AddEntitiesCommand(ctx.drawing, overlays, t("cmd.view.modelDiff.title")));
      }
      ctx.echo(
        t("modelDiff.echo.compared", {
          added: String(diff.addedCount),
          modified: String(diff.modifiedCount),
          deleted: String(diff.deletedCount),
        }),
      );
      return;
    }

    ctx.refuse(t("lighting.refuse.unknownOption"));
  },
};
