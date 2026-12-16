import { t, tPlural } from "../../i18n/t";
import { useSettingsStore } from "../../state/settingsStore";
import type { CommandContext, CommandDef } from "../types";
import type { BlockRefEntity } from "../../engine/scene/entity";
import { DEFAULT_APPEARANCE } from "../../engine/scene/entity";
import { makeBlockRefFields, type BlockDefinition } from "../../engine/scene/block";
import {
  PRESET_VIEWS,
  parsePresetView,
  type ViewAngles,
} from "../../engine/render3d/views";
import {
  generateAssocViewEntities,
  refreshAssocViews,
  type AssocViewSpec,
} from "../../engine/render3d/assocViews";
import { blocked, needsSolids } from "../availability";

const VIEW_KEYWORDS = [
  "Front",
  "Top",
  "Right",
  "Left",
  "Back",
  "Bottom",
  "SW",
  "SE",
  "NE",
  "NW",
] as const;

function uniqueViewName(ctx: CommandContext, prefix: string): string {
  if (!ctx.drawing.block(prefix)) return prefix;
  for (let n = 2; ; n++) {
    const candidate = `${prefix}-${n}`;
    if (!ctx.drawing.block(candidate)) return candidate;
  }
}

async function askPresetView(
  ctx: CommandContext,
  defaultView: keyof typeof PRESET_VIEWS,
): Promise<{ key: string; angles: ViewAngles } | null> {
  const res = await ctx.getString({
    prompt: t("assocView.prompt.direction"),
    keywords: VIEW_KEYWORDS,
    defaultValue: defaultView,
  });
  if (res.kind === "cancelled") return null;
  const raw = (res.kind === "keyword" ? res.keyword : res.value).trim();
  const parsed = parsePresetView(raw) ?? defaultView;
  return { key: parsed.toUpperCase(), angles: PRESET_VIEWS[parsed] };
}

function placeAssocBlock(
  ctx: CommandContext,
  namePrefix: string,
  spec: AssocViewSpec,
  at: { x: number; y: number },
  undoLabel: string,
): { name: string; count: number } | null {
  const generated = generateAssocViewEntities(ctx.drawing, spec, () => ctx.nextId());
  if (generated.entities.length === 0) {
    ctx.refuse(t("assocView.refuse.empty"));
    return null;
  }

  const name = uniqueViewName(ctx, namePrefix);
  const def: BlockDefinition = {
    id: name,
    name,
    basePoint: generated.basePoint,
    entities: generated.entities,
    assocView: spec,
  };
  if (!ctx.drawing.setBlock(def)) {
    ctx.refuse(t("flatshot.refuse.noBlock"));
    return null;
  }

  const ref: BlockRefEntity = {
    id: ctx.nextId(),
    layerId: ctx.drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields(def.id, at),
  };
  ctx.commit([ref], undoLabel);
  return { name, count: generated.entities.length };
}

/** VIEWBASE — place a live associative 2D orthographic or isometric view with curved HLR. */
export const viewBaseCommand: CommandDef = {
  id: "draw3d.viewbase",
  title: "Associative View",
  aliases: ["viewbase", "assocview"],

  unavailable: needsSolids,

  async run(ctx) {
    if (blocked(viewBaseCommand, ctx)) return;
    const viewChoice = await askPresetView(ctx, "front");
    if (!viewChoice) return;

    const scaleRes = await ctx.getValue({
      prompt: t("assocView.prompt.scale"),
      defaultValue: 1,
      validate: (v) => (Number.isFinite(v) && v > 0 ? null : t("shell.validate.positive")),
    });
    if (scaleRes.kind !== "value") return;

    const where = await ctx.getPoint({
      prompt: t("flatshot.prompt.insertionPoint"),
      onPreview: (p, ghost) => ghost.marker(p),
    });
    if (where.kind !== "point") return;

    const spec: AssocViewSpec = {
      kind: "base",
      view: viewChoice.angles,
      scale: scaleRes.value,
      curvedHlr: true,
    };
    const placed = placeAssocBlock(
      ctx,
      `VIEW-${viewChoice.key}`,
      spec,
      where.point,
      "VIEWBASE",
    );
    if (!placed) return;
    ctx.echo(t("assocView.echo.placed", { name: placed.name, count: String(placed.count) }));
  },
};

/** SECTIONVIEW — place a live associative 2D section cut across the 3D model. */
export const sectionViewCommand: CommandDef = {
  id: "draw3d.sectionview",
  title: "Section View",
  aliases: ["sectionview", "secview"],

  unavailable: needsSolids,

  async run(ctx) {
    if (blocked(sectionViewCommand, ctx)) return;
    const modeRes = await ctx.getString({
      prompt: t("assocView.prompt.sectionMode"),
      keywords: ["Level", "Vertical"],
      defaultValue: "Level",
    });
    if (modeRes.kind === "cancelled") return;
    const mode = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();

    let plane: { normal: { x: number; y: number; z: number }; offset: number };
    if (mode.startsWith("v")) {
      const p1 = await ctx.getPoint({ prompt: t("slice.prompt.firstPoint") });
      if (p1.kind !== "point") return;
      const p2 = await ctx.getPoint({
        prompt: t("slice.prompt.secondPoint"),
        basePoint: p1.point,
        onPreview: (p, ghost) => ghost.line(p1.point, p),
      });
      if (p2.kind !== "point") return;
      const dx = p2.point.x - p1.point.x;
      const dy = p2.point.y - p1.point.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-9) {
        ctx.refuse(t("slice.refuse.samePoints"));
        return;
      }
      const normal = { x: -dy / len, y: dx / len, z: 0 };
      plane = { normal, offset: normal.x * p1.point.x + normal.y * p1.point.y };
    } else {
      const zRes = await ctx.getValue({
        prompt: t("assocView.prompt.sectionElevation"),
        defaultValue: ctx.drawing.currentElevation,
      });
      if (zRes.kind !== "value") return;
      plane = { normal: { x: 0, y: 0, z: 1 }, offset: zRes.value };
    }

    const scaleRes = await ctx.getValue({
      prompt: t("assocView.prompt.scale"),
      defaultValue: 1,
      validate: (v) => (Number.isFinite(v) && v > 0 ? null : t("shell.validate.positive")),
    });
    if (scaleRes.kind !== "value") return;

    const where = await ctx.getPoint({
      prompt: t("flatshot.prompt.insertionPoint"),
      onPreview: (p, ghost) => ghost.marker(p),
    });
    if (where.kind !== "point") return;

    const spec: AssocViewSpec = {
      kind: "section",
      view: PRESET_VIEWS.top,
      scale: scaleRes.value,
      sectionPlane: plane,
    };
    const placed = placeAssocBlock(ctx, "SECTION-VIEW", spec, where.point, "SECTIONVIEW");
    if (!placed) return;
    ctx.echo(t("assocView.echo.placed", { name: placed.name, count: String(placed.count) }));
  },
};

/** DETAILVIEW — place a live associative magnified circular detail callout of a 3D view. */
export const detailViewCommand: CommandDef = {
  id: "draw3d.detailview",
  title: "Detail View",
  aliases: ["detailview", "detview"],

  unavailable: needsSolids,

  async run(ctx) {
    if (blocked(detailViewCommand, ctx)) return;
    const viewChoice = await askPresetView(ctx, "top");
    if (!viewChoice) return;

    const centerRes = await ctx.getPoint({
      prompt: t("assocView.prompt.detailCenter"),
    });
    if (centerRes.kind !== "point") return;

    const radRes = await ctx.getValue({
      prompt: t("assocView.prompt.detailRadius"),
      defaultValue: 5,
      validate: (v) => (Number.isFinite(v) && v > 0 ? null : t("shell.validate.positive")),
    });
    if (radRes.kind !== "value") return;

    const scaleRes = await ctx.getValue({
      prompt: t("assocView.prompt.detailScale"),
      defaultValue: 2,
      validate: (v) => (Number.isFinite(v) && v > 0 ? null : t("shell.validate.positive")),
    });
    if (scaleRes.kind !== "value") return;

    const where = await ctx.getPoint({
      prompt: t("flatshot.prompt.insertionPoint"),
      onPreview: (p, ghost) => ghost.marker(p),
    });
    if (where.kind !== "point") return;

    const spec: AssocViewSpec = {
      kind: "detail",
      view: viewChoice.angles,
      scale: scaleRes.value,
      curvedHlr: true,
      detail: { center: centerRes.point, radius: radRes.value },
    };
    const placed = placeAssocBlock(ctx, "DETAIL-VIEW", spec, where.point, "DETAILVIEW");
    if (!placed) return;
    ctx.echo(t("assocView.echo.placed", { name: placed.name, count: String(placed.count) }));
  },
};

/** Programmatically update `autoUpdateAssocViews` from settings/command callers. */
export function setAutoUpdateAssocViewsSetting(enabled: boolean): void {
  useSettingsStore.getState().setDrafting({ autoUpdateAssocViews: enabled });
}

/** VIEWUPDATE — immediately regenerate all associative base, section, and detail views. */
export const viewUpdateCommand: CommandDef = {
  id: "draw3d.viewupdate",
  title: "Update Associative Views",
  aliases: ["viewupdate", "assocupdate"],

  async run(ctx) {
    const updated = refreshAssocViews(ctx.drawing);
    if (updated === 0) {
      ctx.echo(t("assocView.echo.none"));
      return;
    }
    ctx.echo(tPlural("assocView.echo.updated", updated));
  },
};
