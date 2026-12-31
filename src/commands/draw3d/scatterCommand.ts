import {
  collectScatterExclusionRegions,
  entourageClearanceMm,
  scatterEntourageInRegion,
  type EntourageAssetKind,
} from "../../engine/geometry/scatter3d";
import { AddEntitiesCommand } from "../../engine/commands/entityCommands";
import { historyFor } from "../../engine/commands/historyFor";
import { makeLayer } from "../../engine/scene/layer";
import type { Point } from "../../engine/geometry/vec";
import type { CommandDef } from "../types";
import { t } from "../../i18n/t";

export const scatter3dCommand: CommandDef = {
  id: "draw3d.scatter",
  title: "Scatter 3D",
  aliases: ["scatter3d", "entourage", "scatter"],
  async run(ctx) {
    const assetRes = await ctx.getString({
      prompt: t("scatter3d.prompt.asset"),
      keywords: ["DeciduousTree", "ConiferTree", "Shrub", "BollardLight", "Bench", "Person"],
    });
    if (assetRes.kind === "cancelled") return;
    const raw = (assetRes.kind === "keyword" ? assetRes.keyword : assetRes.value).trim().toLowerCase();
    const asset: EntourageAssetKind =
      raw.includes("conifer")
        ? "conifer_tree"
        : raw.includes("shrub")
          ? "shrub"
          : raw.includes("bollard")
            ? "bollard_light"
            : raw.includes("bench")
              ? "bench"
              : raw.includes("person")
                ? "person_figure"
                : "deciduous_tree";

    const spacingRes = await ctx.getDistance({
      prompt: t("scatter3d.prompt.spacing"),
      basePoint: { x: 0, y: 0 },
      defaultValue: asset === "deciduous_tree" || asset === "conifer_tree" ? 4500 : 2200,
    });
    if (spacingRes.kind === "cancelled") return;
    const spacingMm = spacingRes.kind === "distance" ? spacingRes.value : 3500;

    let region: Point[] = [];
    let closed = true;

    if (region.length < 2) {
      const p1 = await ctx.getPoint({ prompt: t("scatter3d.prompt.corner1") });
      if (p1.kind !== "point") return;
      const p2 = await ctx.getPoint({ prompt: t("scatter3d.prompt.corner2"), basePoint: p1.point });
      if (p2.kind !== "point") return;
      const minX = Math.min(p1.point.x, p2.point.x);
      const maxX = Math.max(p1.point.x, p2.point.x);
      const minY = Math.min(p1.point.y, p2.point.y);
      const maxY = Math.max(p1.point.y, p2.point.y);
      region = [
        { x: minX, y: minY },
        { x: maxX, y: minY },
        { x: maxX, y: maxY },
        { x: minX, y: maxY },
      ];
      closed = true;
    }

    if (!ctx.drawing.layer("ENTOURAGE_3D")) {
      ctx.drawing.addLayer(makeLayer("ENTOURAGE_3D", "#16a34a"));
    }

    const excludeRegions = collectScatterExclusionRegions(
      ctx.drawing.all(),
      region,
      { ignoreLayerIds: new Set(["ENTOURAGE_3D"]) },
    );

    const res = scatterEntourageInRegion(
      region,
      closed,
      () => ctx.drawing.nextId(),
      {
        asset,
        minSpacingMm: spacingMm,
        maxCount: 80,
        seed: 9043,
        excludeRegions,
        excludeMarginMm: entourageClearanceMm(asset),
      },
      "ENTOURAGE_3D",
    );

    if (res.instances.length === 0) {
      ctx.refuse(t("scatter3d.refuse.empty"));
      return;
    }

    if (!ctx.drawing.block(res.blockName)) {
      ctx.drawing.setBlock(res.blockDefinition);
    }

    historyFor(ctx.drawing).execute(
      new AddEntitiesCommand(ctx.drawing, [...res.instances]),
    );

    ctx.echo(
      t("scatter3d.echo.placed", {
        count: String(res.instances.length),
        block: res.blockName,
      }),
    );
  },
};
