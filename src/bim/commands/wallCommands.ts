import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../../commands/types";
import type { Element } from "../element/element";
import { elementOfEmitted } from "../element/solve";
import {
  DISTANCE_PARAMETER,
  FLIP_FACING_PARAMETER,
  FLIP_HAND_PARAMETER,
  WIDTH_PARAMETER,
} from "../element/opening";
import type { JoinStyle } from "../element/join/joinWalls";
import { findJunctions, junctionKey, singleLayer } from "../element/join/junctions";
import { echoBimRefusal, ensureDefaultElementType, finishBimSync, requireBimLevel, requireBimState } from "./bimContext";

const JOIN_STYLES: readonly JoinStyle[] = ["mitre", "butt", "none"];

function defaultWallTypeId(state: NonNullable<ReturnType<typeof requireBimState>>): string {
  return ensureDefaultElementType(
    state.model,
    "wall",
    "Generic 200 mm",
    [{ name: "thickness", kind: "length", binding: "type" }],
    { thickness: 200 },
  );
}

export const wallCommand: CommandDef = {
  id: "bim.wall",
  title: "Wall",
  aliases: ["wall", "wa"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    let from = await ctx.getPoint({ prompt: t("bim.prompt.wallStart") });
    if (from.kind !== "point") return;

    let drawn = 0;
    for (;;) {
      const to = await ctx.getPoint({
        prompt: t("bim.prompt.nextPoint"),
        basePoint: from.point,
      });
      if (to.kind !== "point") break;

      const level = requireBimLevel(ctx, state.model);
      if (!level) return;
      const element: Element = {
        id: state.model.mint(),
        category: "wall",
        typeId: defaultWallTypeId(state),
        host: { kind: "level", id: level.id },
        level: level.id,
        location: { kind: "line", start: { ...from.point }, end: { ...to.point } },
        parameters: {},
      };
      const refusal = state.model.addElement(element);
      if (refusal) {
        echoBimRefusal(ctx, refusal);
        return;
      }
      finishBimSync(ctx, state, "Wall");
      drawn += 1;
      from = to;
    }

    if (drawn > 0) {
      ctx.echo(tPlural("bim.echo.wallsDrawn", drawn));
    }
  },
};

export const wallTypeCommand: CommandDef = {
  id: "bim.wallType",
  title: "Wall Type",
  aliases: ["walltype"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const nameRes = await ctx.getString({
      prompt: t("bim.prompt.typeName"),
      defaultValue: `Wall ${state.model.types().filter((ty) => ty.category === "wall").length + 1}`,
    });
    if (nameRes.kind !== "string" || !nameRes.value.trim()) return;
    const thickRes = await ctx.getValue({
      prompt: t("bim.prompt.thickness"),
      defaultValue: 200,
    });
    if (thickRes.kind !== "value" || thickRes.value <= 0) return;

    const id = state.model.mint();
    state.model.addType({
      id,
      category: "wall",
      name: nameRes.value.trim(),
      parameters: [{ name: "thickness", kind: "length", binding: "type" }],
      values: { thickness: thickRes.value },
    });
    finishBimSync(ctx, state, "Wall Type");
    ctx.echo(t("bim.echo.typeCreated", { name: nameRes.value.trim() }));
  },
};

async function runHostedOpening(
  ctx: Parameters<CommandDef["run"]>[0],
  category: "door" | "window" | "opening",
  defaultName: string,
  width: number,
  height: number,
  sillHeight: number,
  label: string,
) {
  const state = requireBimState(ctx);
  if (!state) return;
  const pick = await ctx.getPoint({ prompt: t("bim.prompt.pickHostWall") });
  if (pick.kind !== "point") return;

  const walls = state.model
    .elementsOfCategory("wall")
    .filter((w) => w.location?.kind === "line" || w.location?.kind === "arc");
  if (!walls.length) {
    ctx.echo(t("bim.refuse.noHostWall"), "error");
    return;
  }

  let bestWall: Element | null = null;
  let bestDistMm = 0;
  let bestGap = Infinity;
  for (const w of walls) {
    const loc = w.location;
    if (loc?.kind === "line") {
      const { start, end } = loc;
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-6) continue;
      const u = Math.max(0, Math.min(1, ((pick.point.x - start.x) * dx + (pick.point.y - start.y) * dy) / (len * len)));
      const px = start.x + dx * u;
      const py = start.y + dy * u;
      const d = Math.hypot(px - pick.point.x, py - pick.point.y);
      if (d < bestGap) {
        bestGap = d;
        bestWall = w;
        bestDistMm = u * len;
      }
      continue;
    }
    if (loc?.kind === "arc") {
      const { center, radius, startAngle, endAngle } = loc;
      const sweep = endAngle - startAngle;
      const absSweep = Math.abs(sweep);
      if (!(radius > 0) || absSweep < 1e-6) continue;
      const rawAngle = Math.atan2(pick.point.y - center.y, pick.point.x - center.x);
      let delta = sweep > 0 ? rawAngle - startAngle : startAngle - rawAngle;
      delta = ((delta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const u =
        delta <= absSweep
          ? delta / absSweep
          : delta - absSweep < Math.PI * 2 - delta
            ? 1
            : 0;
      const theta = startAngle + u * sweep;
      const px = center.x + Math.cos(theta) * radius;
      const py = center.y + Math.sin(theta) * radius;
      const d = Math.hypot(px - pick.point.x, py - pick.point.y);
      if (d < bestGap) {
        bestGap = d;
        bestWall = w;
        bestDistMm = u * absSweep * radius;
      }
    }
  }
  if (!bestWall) return;

  const typeId = ensureDefaultElementType(
    state.model,
    category,
    defaultName,
    [
      { name: WIDTH_PARAMETER, kind: "length", binding: "type" },
      { name: "height", kind: "length", binding: "type" },
      { name: "sillHeight", kind: "length", binding: "type" },
    ],
    { width, height, sillHeight },
  );

  const el: Element = {
    id: state.model.mint(),
    category,
    typeId,
    host: { kind: "element", id: bestWall.id },
    level: bestWall.level,
    parameters: { [DISTANCE_PARAMETER]: bestDistMm, [WIDTH_PARAMETER]: width },
  };
  const refusal = state.model.addElement(el);
  if (refusal) {
    echoBimRefusal(ctx, refusal);
    return;
  }
  finishBimSync(ctx, state, label);
  ctx.echo(t("bim.echo.elementPlaced", { name: label }));
}

export const doorCommand: CommandDef = {
  id: "bim.door",
  title: "Door",
  aliases: ["door", "dr"],
  docKinds: ["ambd"],
  run: (ctx) => runHostedOpening(ctx, "door", "Single Flush 900x2100", 900, 2100, 0, "Door"),
};

export const windowCommand: CommandDef = {
  id: "bim.window",
  title: "Window",
  aliases: ["window", "wn"],
  docKinds: ["ambd"],
  run: (ctx) => runHostedOpening(ctx, "window", "Fixed 1200x1200", 1200, 1200, 900, "Window"),
};

export const openingCommand: CommandDef = {
  id: "bim.opening",
  title: "Wall Opening",
  aliases: ["opening"],
  docKinds: ["ambd"],
  run: (ctx) => runHostedOpening(ctx, "opening", "Cased Opening 1000x2100", 1000, 2100, 0, "Opening"),
};

export const flipCommand: CommandDef = {
  id: "bim.flip",
  title: "Flip Swing",
  aliases: ["flip", "fliphand", "flipfacing"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const sel = await ctx.getSelection({ prompt: t("prompt.selectObjects"), useExisting: true });
    if (sel.kind !== "selection") return;
    let count = 0;
    for (const id of sel.ids) {
      const entity = ctx.drawing.get(id);
      const ownerId = entity ? elementOfEmitted(entity) : null;
      const el = ownerId ? state.model.element(ownerId) : undefined;
      if (!el || (el.category !== "door" && el.category !== "window")) continue;
      el.parameters[FLIP_HAND_PARAMETER] = !el.parameters[FLIP_HAND_PARAMETER];
      el.parameters[FLIP_FACING_PARAMETER] = !el.parameters[FLIP_FACING_PARAMETER];
      count += 1;
    }
    if (count > 0) finishBimSync(ctx, state, "Flip");
    ctx.echo(tPlural("bim.echo.flipped", count));
  },
};

export const joinCommand: CommandDef = {
  id: "bim.join",
  title: "Wall Join",
  aliases: ["walljoin", "bimjoin"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const pick = await ctx.getPoint({ prompt: t("bim.prompt.pickJunction") });
    if (pick.kind !== "point") return;

    const wallGeoms = state.model
      .elementsOfCategory("wall")
      .flatMap((w) => {
        const loc = w.location;
        if (loc?.kind !== "line") return [];
        const th = Number(state.model.type(w.typeId)?.values.thickness ?? 200) || 200;
        return [singleLayer(w.id, loc.start, loc.end, th / 2)];
      });
    const junctions = findJunctions(wallGeoms);
    let nearest = junctions[0];
    let bestD = Infinity;
    for (const j of junctions) {
      const d = Math.hypot(j.point.x - pick.point.x, j.point.y - pick.point.y);
      if (d < bestD) {
        bestD = d;
        nearest = j;
      }
    }
    if (!nearest || bestD > 500) {
      ctx.echo(t("bim.refuse.noJunction"), "error");
      return;
    }
    const key = junctionKey(nearest);
    const current = state.model.joinOverride(key) ?? "mitre";
    const next = JOIN_STYLES[(JOIN_STYLES.indexOf(current) + 1) % JOIN_STYLES.length]!;
    state.model.setJoinOverride(key, next);
    finishBimSync(ctx, state, "Join");
    ctx.echo(t("bim.echo.joinChanged", { style: next }));
  },
};
