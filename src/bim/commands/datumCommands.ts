import { t } from "../../i18n/t";
import type { CommandDef } from "../../commands/types";
import { levelAbove, sortedByElevation, type Level } from "../element/datum/level";
import { nextGridName, type Grid } from "../element/datum/grid";
import { getBimToolOptions } from "../state/placementOptions";
import { finishBimSync, requireBimState } from "./bimContext";

function suggestedElevation(levels: readonly Level[]): number {
  const sorted = sortedByElevation(levels);
  if (!sorted.length) return 0;
  const top = sorted[sorted.length - 1]!;
  const below = sorted.length > 1 ? sorted[sorted.length - 2]! : null;
  const storey = below ? top.elevation - below.elevation : 3000;
  return top.elevation + (storey > 0 ? storey : 3000);
}

export const levelCommand: CommandDef = {
  id: "bim.level",
  title: "Level",
  aliases: ["level", "lev"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const m = state.model;

    const nameRes = await ctx.getString({
      prompt: t("bim.prompt.levelName"),
      defaultValue: `Level ${m.levels().length + 1}`,
    });
    if (nameRes.kind !== "string") return;
    const name = nameRes.value.trim();
    if (!name) {
      ctx.echo(t("bim.refuse.emptyName"), "error");
      return;
    }
    if (m.levels().some((l) => l.name.toLowerCase() === name.toLowerCase())) {
      ctx.echo(t("bim.refuse.duplicateLevel", { name }), "error");
      return;
    }

    const elevRes = await ctx.getValue({
      prompt: t("bim.prompt.elevation"),
      defaultValue: suggestedElevation(m.levels()),
    });
    if (elevRes.kind !== "value" || !Number.isFinite(elevRes.value)) return;

    const level: Level = {
      id: m.mint(),
      name,
      elevation: elevRes.value,
      story: true,
      generatesPlan: true,
    };
    m.addLevel(level);
    finishBimSync(ctx, state, "Level");
    const above = levelAbove(m.levels(), level.elevation);
    ctx.echo(
      t("bim.echo.levelCreated", {
        name: level.name,
        elevation: String(level.elevation),
        above: above ? above.name : "-",
      }),
    );
  },
};

export const bimGridCommand: CommandDef = {
  id: "bim.grid",
  title: "Structural Grid",
  aliases: ["grid", "gr", "bimgrid"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const m = state.model;

    const p1 = await ctx.getPoint({ prompt: t("bim.prompt.startPoint") });
    if (p1.kind !== "point") return;
    const p2 = await ctx.getPoint({ prompt: t("bim.prompt.endPoint"), basePoint: p1.point });
    if (p2.kind !== "point") return;

    const dx = p2.point.x - p1.point.x;
    const dy = p2.point.y - p1.point.y;
    if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) {
      ctx.echo(t("bim.refuse.zeroLength"), "error");
      return;
    }

    const toolOpts = getBimToolOptions(ctx.drawing.id);
    const sequence =
      toolOpts.gridSequence === "auto"
        ? Math.abs(dy) > Math.abs(dx)
          ? "number"
          : "letter"
        : toolOpts.gridSequence;
    const existing = m.grids().filter((g) => g.sequence === sequence).map((g) => g.name);
    const grid: Grid = {
      id: m.mint(),
      name: nextGridName(sequence, existing),
      sequence,
      start: { ...p1.point },
      end: { ...p2.point },
      bubbleStart: toolOpts.gridBubbleStart,
      bubbleEnd: toolOpts.gridBubbleEnd,
      bottomLevelId: null,
      topLevelId: null,
    };
    m.addGrid(grid);
    finishBimSync(ctx, state, "Grid");
    ctx.echo(t("bim.echo.gridCreated", { name: grid.name }));
  },
};
