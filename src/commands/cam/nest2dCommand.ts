import { t, tPlural } from "../../i18n/t";
import { rotateEntity, translateEntity } from "../../engine/geometry/transform";
import { entityBounds, makePolyline, type Entity } from "../../engine/scene/entity";
import { nestParts2d, type NestPart } from "../../engine/cam/nest2d";
import type { Bounds } from "../../engine/viewport/camera";
import type { CommandContext, CommandDef } from "../types";

const NEST_SHEET_LAYER = "NEST_SHEET";

function unionBounds(a: Bounds, b: Bounds): Bounds {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

function containsBounds(outer: Bounds, inner: Bounds, eps = 1e-6): boolean {
  return (
    inner.minX >= outer.minX - eps &&
    inner.minY >= outer.minY - eps &&
    inner.maxX <= outer.maxX + eps &&
    inner.maxY <= outer.maxY + eps
  );
}

interface PartGroup {
  readonly id: string;
  readonly bounds: Bounds;
  readonly entities: Entity[];
}

/** Group nested holes with their enclosing outer entity so internal cutouts stay registered. */
function groupNestedEntities(entities: readonly Entity[]): PartGroup[] {
  const entries = entities
    .map((e) => ({ entity: e, bounds: entityBounds(e) }))
    .filter((x): x is { entity: Entity; bounds: Bounds } => x.bounds !== null);

  entries.sort((a, b) => {
    const aa = (a.bounds.maxX - a.bounds.minX) * (a.bounds.maxY - a.bounds.minY);
    const ab = (b.bounds.maxX - b.bounds.minX) * (b.bounds.maxY - b.bounds.minY);
    return ab - aa;
  });

  const groups: PartGroup[] = [];
  for (const item of entries) {
    let host: PartGroup | null = null;
    for (const g of groups) {
      if (containsBounds(g.bounds, item.bounds)) {
        host = g;
        break;
      }
    }
    if (host) {
      host.entities.push(item.entity);
    } else {
      groups.push({
        id: item.entity.id,
        bounds: item.bounds,
        entities: [item.entity],
      });
    }
  }
  return groups;
}

export const nest2dCommand: CommandDef = {
  id: "cam.nest2d",
  title: "Nest 2D Parts",
  aliases: ["nest2d", "sheetnest"],

  async run(ctx: CommandContext) {
    const sel = await ctx.getSelection({ prompt: t("cam.nest.prompt.select"), useExisting: true });
    if (sel.kind !== "selection" || !sel.ids.length) return;

    const selectedEntities = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined);
    const groups = groupNestedEntities(selectedEntities);
    if (groups.length === 0) {
      ctx.refuse(t("cam.nest.refuse.noParts"));
      return;
    }

    const wRes = await ctx.getValue({
      prompt: t("cam.nest.prompt.sheetWidth"),
      defaultValue: 1200,
      validate: (v) => (Number.isFinite(v) && v > 0 ? null : t("cam.nest.validate.positive")),
    });
    if (wRes.kind !== "value") return;

    const hRes = await ctx.getValue({
      prompt: t("cam.nest.prompt.sheetHeight"),
      defaultValue: 600,
      validate: (v) => (Number.isFinite(v) && v > 0 ? null : t("cam.nest.validate.positive")),
    });
    if (hRes.kind !== "value") return;

    const sRes = await ctx.getValue({
      prompt: t("cam.nest.prompt.spacing"),
      defaultValue: 5,
      validate: (v) => (Number.isFinite(v) && v >= 0 ? null : t("cam.nest.validate.nonNegative")),
    });
    if (sRes.kind !== "value") return;

    const sheetWidth = wRes.value;
    const sheetHeight = hRes.value;
    const spacing = sRes.value;
    const margin = spacing;

    const parts: NestPart[] = groups.map((g) => ({
      id: g.id,
      width: g.bounds.maxX - g.bounds.minX,
      height: g.bounds.maxY - g.bounds.minY,
      minX: g.bounds.minX,
      minY: g.bounds.minY,
    }));

    const result = nestParts2d(parts, {
      sheetWidth,
      sheetHeight,
      spacing,
      margin,
      allowRotate90: true,
    });

    if (result.placements.length === 0) {
      ctx.refuse(t("cam.nest.refuse.noParts"));
      return;
    }

    let selBounds = groups[0]!.bounds;
    for (const g of groups.slice(1)) selBounds = unionBounds(selBounds, g.bounds);

    const sheetBaseX = selBounds.maxX + Math.max(spacing * 4, 20);
    const sheetBaseY = selBounds.minY;
    const sheetStepX = sheetWidth + Math.max(spacing * 4, 20);

    if (!ctx.drawing.layer(NEST_SHEET_LAYER)) {
      const layer0 = ctx.drawing.layer("0");
      ctx.drawing.addLayer({
        id: NEST_SHEET_LAYER,
        name: NEST_SHEET_LAYER,
        color: "#8b93a1",
        lineweight: layer0?.lineweight ?? 0.25,
        linetype: layer0?.linetype ?? "Continuous",
        on: true,
        frozen: false,
        locked: false,
        plot: true,
      });
    }

    const created: Entity[] = [];
    for (let si = 0; si < result.sheetCount; si++) {
      const ox = sheetBaseX + si * sheetStepX;
      const oy = sheetBaseY;
      created.push(
        makePolyline(
          ctx.nextId(),
          [
            { x: ox, y: oy, bulge: 0 },
            { x: ox + sheetWidth, y: oy, bulge: 0 },
            { x: ox + sheetWidth, y: oy + sheetHeight, bulge: 0 },
            { x: ox, y: oy + sheetHeight, bulge: 0 },
          ],
          true,
          NEST_SHEET_LAYER,
        ),
      );
    }

    const byId = new Map(groups.map((g) => [g.id, g]));
    for (const pl of result.placements) {
      const group = byId.get(pl.id);
      if (!group) continue;
      const ox = sheetBaseX + pl.sheetIndex * sheetStepX;
      const oy = sheetBaseY;
      const targetX = ox + pl.x;
      const targetY = oy + pl.y;
      const origH = group.bounds.maxY - group.bounds.minY;

      for (const orig of group.entities) {
        let moved = orig;
        if (pl.rotate90) {
          const rot = rotateEntity(orig, { x: group.bounds.minX, y: group.bounds.minY }, Math.PI / 2);
          const rotMinX = group.bounds.minX - origH;
          const rotMinY = group.bounds.minY;
          moved = translateEntity(rot, targetX - rotMinX, targetY - rotMinY);
        } else {
          moved = translateEntity(orig, targetX - group.bounds.minX, targetY - group.bounds.minY);
        }
        created.push({ ...moved, id: ctx.nextId() });
      }
    }

    ctx.commit(created, "NEST2D", "placed");
    ctx.echo(
      tPlural("cam.nest.echo.placed", result.placements.length, {
        sheets: tPlural("count.sheets", result.sheetCount),
        utilization: result.utilization.toFixed(1),
      }),
    );
    if (result.unplaced.length > 0) {
      ctx.echo(tPlural("cam.nest.echo.unplaced", result.unplaced.length), "error");
    }
  },
};
