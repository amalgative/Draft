import {
  buildTerrainElevationSampler,
  collectScatterExclusionRegions,
  entourageClearanceMm,
  scatterBiomeInRegion,
  scatterEntourageInRegion,
  type EntourageAssetKind,
  type EntourageBiomeKind,
  type EntourageSeason,
} from "../../engine/geometry/scatter3d";
import { AddEntitiesCommand, ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { historyFor } from "../../engine/commands/historyFor";
import { makeLayer } from "../../engine/scene/layer";
import type { Point } from "../../engine/geometry/vec";
import type { Entity } from "../../engine/scene/entity";
import type { CommandDef } from "../types";
import { setLastGenOp } from "../../state/lastGenOpStore";
import { t } from "../../i18n/t";

const SEASONS: readonly EntourageSeason[] = ["spring", "summer", "autumn", "winter"];

export const scatter3dCommand: CommandDef = {
  id: "draw3d.scatter",
  title: "Scatter 3D",
  aliases: ["scatter3d", "entourage", "scatter"],
  async run(ctx) {
    const assetRes = await ctx.getString({
      prompt: t("scatter3d.prompt.asset"),
      keywords: [
        "DeciduousTree",
        "ConiferTree",
        "Shrub",
        "BollardLight",
        "Bench",
        "Person",
        "CarSedan",
        "StreetLamp",
        "PlanterBox",
        "HedgeRow",
        "OutdoorTable",
        "BiomeParkland",
        "BiomeStreetscape",
        "BiomeCourtyard",
        "BiomeAlpine",
      ],
    });
    if (assetRes.kind === "cancelled") return;
    const raw = (assetRes.kind === "keyword" ? assetRes.keyword : assetRes.value).trim().toLowerCase();

    const biome: EntourageBiomeKind | null =
      raw.includes("parkland")
        ? "parkland"
        : raw.includes("streetscape")
          ? "streetscape"
          : raw.includes("courtyard")
            ? "courtyard"
            : raw.includes("alpine")
              ? "alpine"
              : null;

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
                : raw.includes("car") || raw.includes("sedan")
                  ? "car_sedan"
                  : raw.includes("lamp")
                    ? "street_lamp"
                    : raw.includes("planter")
                      ? "planter_box"
                      : raw.includes("hedge")
                        ? "hedge_row"
                        : raw.includes("table") || raw.includes("umbrella")
                          ? "outdoor_table"
                          : "deciduous_tree";

    const spacingRes = await ctx.getDistance({
      prompt: t("scatter3d.prompt.spacing"),
      basePoint: { x: 0, y: 0 },
      defaultValue: biome || asset === "deciduous_tree" || asset === "conifer_tree" ? 4500 : 2200,
    });
    if (spacingRes.kind === "cancelled") return;
    let curSpacing = spacingRes.kind === "distance" ? spacingRes.value : 3500;
    let curSeason: EntourageSeason = "summer";
    let curSeed = 9043;

    const p1 = await ctx.getPoint({ prompt: t("scatter3d.prompt.corner1") });
    if (p1.kind !== "point") return;
    const p2 = await ctx.getPoint({ prompt: t("scatter3d.prompt.corner2"), basePoint: p1.point });
    if (p2.kind !== "point") return;
    const minX = Math.min(p1.point.x, p2.point.x);
    const maxX = Math.max(p1.point.x, p2.point.x);
    const minY = Math.min(p1.point.y, p2.point.y);
    const maxY = Math.max(p1.point.y, p2.point.y);
    const region: Point[] = [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
    ];

    if (!ctx.drawing.layer("ENTOURAGE_3D")) {
      ctx.drawing.addLayer(makeLayer("ENTOURAGE_3D", "#16a34a"));
    }

    const generateInstances = (spacing: number, season: EntourageSeason, seed: number): { instances: Entity[]; label: string } => {
      const excludeRegions = collectScatterExclusionRegions(
        ctx.drawing.all(),
        region,
        { ignoreLayerIds: new Set(["ENTOURAGE_3D", "SITE_TOPO"]) },
      );
      const sampleElevationMm = buildTerrainElevationSampler(ctx.drawing.all());
      if (biome) {
        const res = scatterBiomeInRegion(
          region,
          () => ctx.drawing.nextId(),
          { biome, minSpacingMm: spacing, maxCount: 72, seed, season, sampleElevationMm, excludeRegions },
          "ENTOURAGE_3D",
        );
        for (const blk of res.blocks) {
          if (!ctx.drawing.block(blk.name)) ctx.drawing.setBlock(blk);
        }
        return { instances: [...res.instances], label: `BIOME_${biome.toUpperCase()}` };
      }
      const res = scatterEntourageInRegion(
        region,
        true,
        () => ctx.drawing.nextId(),
        {
          asset,
          minSpacingMm: spacing,
          maxCount: 80,
          seed,
          season,
          sampleElevationMm,
          excludeRegions,
          excludeMarginMm: entourageClearanceMm(asset),
        },
        "ENTOURAGE_3D",
      );
      if (!ctx.drawing.block(res.blockName)) {
        ctx.drawing.setBlock(res.blockDefinition);
      }
      return { instances: [...res.instances], label: res.blockName };
    };

    const initial = generateInstances(curSpacing, curSeason, curSeed);
    if (initial.instances.length === 0) {
      ctx.refuse(t("scatter3d.refuse.empty"));
      return;
    }

    let placedIds = initial.instances.map((e) => e.id);
    historyFor(ctx.drawing).execute(
      new AddEntitiesCommand(ctx.drawing, initial.instances),
    );

    ctx.echo(
      t("scatter3d.echo.placed", {
        count: String(initial.instances.length),
        block: initial.label,
      }),
    );

    const publishTweaker = (count: number) => {
      setLastGenOp({
        kind: "scatter3d",
        drawingId: ctx.drawing.id,
        commandName: "SCATTER3D",
        summary: `${count} × ${biome ?? asset}`,
        presetValue: curSeason,
        presetOptions: SEASONS.map((s) => ({ value: s, chip: s[0]!.toUpperCase() + s.slice(1) })),
        numericLabel: t("genTweaker.spacing"),
        numericValue: Math.round(curSpacing),
        numericStep: 500,
        numericMin: 1000,
        numericMax: 15000,
        numericUnit: " mm",
        canReseed: true,
        onPreset: (nextSeason) => {
          curSeason = nextSeason as EntourageSeason;
          regenerate();
        },
        onNumeric: (nextSpacing) => {
          curSpacing = nextSpacing;
          regenerate();
        },
        onReseed: () => {
          curSeed += 17;
          regenerate();
        },
      });
    };

    const regenerate = () => {
      const before = placedIds
        .map((id) => ctx.drawing.modelSpace().get(id))
        .filter((e): e is Entity => Boolean(e));
      const next = generateInstances(curSpacing, curSeason, curSeed);
      if (next.instances.length === 0) return;
      historyFor(ctx.drawing).execute(
        new ModifyEntitiesCommand(ctx.drawing, before, next.instances, "Adjust SCATTER3D"),
      );
      placedIds = next.instances.map((e) => e.id);
      publishTweaker(next.instances.length);
    };

    publishTweaker(initial.instances.length);
  },
};
