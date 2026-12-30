import {
  computeAuditoriumSightlines,
  computeIsovist2D,
  type Segment2D,
} from "../../engine/geometry/sightlineIsovist";
import { AddEntitiesCommand, DeleteEntitiesCommand } from "../../engine/commands/entityCommands";
import { historyFor } from "../../engine/commands/historyFor";
import { makeLayer } from "../../engine/scene/layer";
import type { CommandDef } from "../types";
import { t } from "../../i18n/t";

export const sightlineCommand: CommandDef = {
  id: "view.sightline",
  title: "Sightline & Isovist",
  aliases: ["sightline", "isovist", "cvalue"],
  async run(ctx) {
    const modeRes = await ctx.getString({
      prompt: t("sightline.prompt.mode"),
      keywords: ["Isovist", "TheaterCValue", "Clear"],
    });
    if (modeRes.kind === "cancelled") return;
    const raw = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();

    if (raw === "clear") {
      const ids = [...ctx.drawing.all()]
        .filter((e) => e.layerId === "VIEW_ISOVIST" || e.layerId === "VIEW_SIGHTLINE")
        .map((e) => e.id);
      if (ids.length > 0) {
        historyFor(ctx.drawing).execute(new DeleteEntitiesCommand(ctx.drawing, ids));
      }
      ctx.echo(t("sightline.echo.cleared"));
      return;
    }

    if (raw === "theatercvalue" || raw === "cvalue" || raw === "theater") {
      const ptRes = await ctx.getPoint({ prompt: t("sightline.prompt.focal") });
      const focal = ptRes.kind === "point" ? ptRes.point : { x: 0, y: 0 };
      const rows = Array.from({ length: 12 }, (_, idx) => ({
        distanceMm: 4500 + idx * 950,
        eyeElevationMm: 1150 + idx * 180 + Math.round(idx * idx * 16),
      }));

      if (!ctx.drawing.layer("VIEW_SIGHTLINE")) {
        ctx.drawing.addLayer(makeLayer("VIEW_SIGHTLINE", "#22c55e"));
      }
      const report = computeAuditoriumSightlines(
        { x: focal.x, y: focal.y, z: 950 },
        rows,
        () => ctx.drawing.nextId(),
      );
      historyFor(ctx.drawing).execute(
        new AddEntitiesCommand(ctx.drawing, [...report.rayEntities]),
      );
      ctx.echo(
        t("sightline.echo.cvalue", {
          min: String(report.minCValueMm),
          mean: String(report.meanCValueMm),
          pass: String(report.passPct),
        }),
      );
      return;
    }

    const ptRes = await ctx.getPoint({ prompt: t("sightline.prompt.origin") });
    const origin = ptRes.kind === "point" ? ptRes.point : { x: 4000, y: 3000 };

    const obstacles: Segment2D[] = [];
    for (const e of ctx.drawing.all()) {
      if (e.layerId === "VIEW_ISOVIST" || e.layerId === "VIEW_SIGHTLINE") continue;
      if (e.type === "line") {
        obstacles.push({ a: e.a, b: e.b });
      } else if (e.type === "polyline" && e.vertices.length >= 2) {
        const n = e.closed ? e.vertices.length : e.vertices.length - 1;
        for (let i = 0; i < n; i++) {
          const va = e.vertices[i]!;
          const vb = e.vertices[(i + 1) % e.vertices.length]!;
          obstacles.push({ a: { x: va.x, y: va.y }, b: { x: vb.x, y: vb.y } });
        }
      }
    }

    if (!ctx.drawing.layer("VIEW_ISOVIST")) {
      ctx.drawing.addLayer(makeLayer("VIEW_ISOVIST", "#06b6d4"));
    }
    const iso = computeIsovist2D(origin, obstacles, () => ctx.drawing.nextId(), {
      rayCount: 96,
      maxRadiusMm: 16000,
    });
    historyFor(ctx.drawing).execute(
      new AddEntitiesCommand(ctx.drawing, [...iso.entities]),
    );
    ctx.echo(
      t("sightline.echo.isovist", {
        area: String(iso.visibleAreaM2),
        perim: String(iso.perimeterM),
        occl: String(iso.occlusivityPct),
      }),
    );
  },
};
