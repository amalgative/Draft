import { t, tPlural } from "../../i18n/t";
import type { Point } from "../../engine/geometry/vec";
import type { CommandDef } from "../../commands/types";
import type { Element } from "../element/element";
import {
  GRID_A_PARAMETER,
  GRID_B_PARAMETER,
  SECTION_DEPTH_PARAMETER,
  SECTION_WIDTH_PARAMETER,
  columnAt,
  columnExtent,
  gridIntersection,
} from "../element/column";
import {
  BEAM_SYSTEM_PARAMETER,
  BEAM_SYSTEM_SPACING_PARAMETER,
  DEFAULT_BEAM_SYSTEM_SPACING,
} from "../element/beamSystem";
import {
  BRACE_END_PARAMETER,
  BRACE_START_PARAMETER,
  writeBraceEnd,
  type BraceEnd,
} from "../element/brace";
import {
  DEFAULT_PAD,
  DEFAULT_SLAB_THICKNESS,
  DEFAULT_STRIP,
  FOUNDATION_COLUMN_PARAMETER,
  FOUNDATION_DEPTH_PARAMETER,
  FOUNDATION_KIND_PARAMETER,
  FOUNDATION_THICKNESS_PARAMETER,
  FOUNDATION_WIDTH_PARAMETER,
} from "../element/foundation";
import { elementOfEmitted } from "../element/solve";
import { STRUCTURAL_PARAMETER } from "../element/structural";
import {
  beginPlacementTool,
  endPlacementTool,
  getPlacementOptions,
} from "../state/placementOptions";
import { echoBimRefusal, ensureDefaultElementType, finishBimSync, requireBimLevel, requireBimState } from "./bimContext";

export const columnCommand: CommandDef = {
  id: "bim.column",
  title: "Structural Column",
  aliases: ["column", "col"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const level = requireBimLevel(ctx, state.model);
    if (!level) return;
    const fallbackTypeId = ensureDefaultElementType(
      state.model,
      "column",
      "Concrete Column 400x400",
      [
        { name: SECTION_WIDTH_PARAMETER, kind: "length", binding: "type" },
        { name: SECTION_DEPTH_PARAMETER, kind: "length", binding: "type" },
      ],
      { [SECTION_WIDTH_PARAMETER]: 400, [SECTION_DEPTH_PARAMETER]: 400, profile: "rectangle" },
    );
    beginPlacementTool("column", state.model);
    let pick: Awaited<ReturnType<typeof ctx.getPoint>>;
    try {
      pick = await ctx.getPoint({ prompt: t("bim.prompt.columnPoint") });
    } finally {
      endPlacementTool();
    }
    if (pick.kind !== "point") return;

    const opts = getPlacementOptions();
    const chosenLevel = (opts.levelId ? state.model.level(opts.levelId) : undefined) ?? level;
    const typeId =
      opts.typeId && state.model.type(opts.typeId)?.category === "column"
        ? opts.typeId
        : fallbackTypeId;

    const grids = state.model.grids();
    let bestDist = Infinity;
    let snappedPair: [string, string] | undefined;
    for (let i = 0; i < grids.length; i++) {
      for (let j = i + 1; j < grids.length; j++) {
        const hit = gridIntersection(grids[i]!, grids[j]!);
        if (!hit) continue;
        const d = Math.hypot(hit.x - pick.point.x, hit.y - pick.point.y);
        if (d < bestDist) {
          bestDist = d;
          snappedPair = [grids[i]!.id, grids[j]!.id];
        }
      }
    }

    const element: Element = {
      id: state.model.mint(),
      category: "column",
      typeId,
      host: snappedPair ? { kind: "grid", id: snappedPair[0] } : { kind: "level", id: chosenLevel.id },
      level: chosenLevel.id,
      parameters: snappedPair
        ? { [GRID_A_PARAMETER]: snappedPair[0], [GRID_B_PARAMETER]: snappedPair[1] }
        : {},
    };
    const refusal = state.model.addElement(element);
    if (refusal) {
      echoBimRefusal(ctx, refusal);
      return;
    }
    finishBimSync(ctx, state, "Column");
    ctx.echo(t("bim.echo.elementPlaced", { name: "Column" }));
  },
};

export const beamCommand: CommandDef = {
  id: "bim.beam",
  title: "Structural Beam",
  aliases: ["beam", "bm"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const level = requireBimLevel(ctx, state.model);
    if (!level) return;
    const fallbackTypeId = ensureDefaultElementType(
      state.model,
      "beam",
      "Concrete Beam 300x500",
      [
        { name: "width", kind: "length", binding: "type" },
        { name: "depth", kind: "length", binding: "type" },
      ],
      { width: 300, depth: 500, profile: "rectangle" },
    );
    beginPlacementTool("beam", state.model);
    let p1: Awaited<ReturnType<typeof ctx.getPoint>>;
    let p2: Awaited<ReturnType<typeof ctx.getPoint>>;
    try {
      p1 = await ctx.getPoint({ prompt: t("bim.prompt.startPoint") });
      if (p1.kind !== "point") return;
      p2 = await ctx.getPoint({ prompt: t("bim.prompt.endPoint"), basePoint: p1.point });
    } finally {
      endPlacementTool();
    }
    if (p2.kind !== "point") return;

    const opts = getPlacementOptions();
    const chosenLevel = (opts.levelId ? state.model.level(opts.levelId) : undefined) ?? level;
    const typeId =
      opts.typeId && state.model.type(opts.typeId)?.category === "beam"
        ? opts.typeId
        : fallbackTypeId;

    const element: Element = {
      id: state.model.mint(),
      category: "beam",
      typeId,
      host: { kind: "level", id: chosenLevel.id },
      level: chosenLevel.id,
      location: { kind: "line", start: { ...p1.point }, end: { ...p2.point } },
      parameters: {},
    };
    const refusal = state.model.addElement(element);
    if (refusal) {
      echoBimRefusal(ctx, refusal);
      return;
    }
    finishBimSync(ctx, state, "Beam");
    ctx.echo(t("bim.echo.elementPlaced", { name: "Beam" }));
  },
};

function snapBraceEnd(
  model: NonNullable<ReturnType<typeof requireBimState>>["model"],
  pt: Point,
  levelZ: number,
  preferTop: boolean,
): BraceEnd {
  let bestCol: { id: string; dist: number } | null = null;
  for (const col of model.elementsOfCategory("column")) {
    const pos = columnAt(model, col);
    if ("refusal" in pos) continue;
    const d = Math.hypot(pos.at.x - pt.x, pos.at.y - pt.y);
    if (d <= 300 && (!bestCol || d < bestCol.dist)) bestCol = { id: col.id, dist: d };
  }
  if (bestCol) {
    return { kind: "column", columnId: bestCol.id, at: preferTop ? "top" : "base" };
  }
  if (preferTop) {
    const levels = model.levels();
    const above = levels.find((l) => l.elevation > levelZ);
    const z = above ? above.elevation : levelZ + 3000;
    return { kind: "point", x: pt.x, y: pt.y, z };
  }
  return { kind: "point", x: pt.x, y: pt.y, z: levelZ };
}

export const braceCommand: CommandDef = {
  id: "bim.brace",
  title: "Structural Brace",
  aliases: ["brace", "br"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const level = requireBimLevel(ctx, state.model);
    if (!level) return;
    const p1 = await ctx.getPoint({ prompt: t("bim.prompt.braceStart") });
    if (p1.kind !== "point") return;
    const p2 = await ctx.getPoint({ prompt: t("bim.prompt.braceEnd"), basePoint: p1.point });
    if (p2.kind !== "point") return;

    const typeId = ensureDefaultElementType(
      state.model,
      "brace",
      "Steel Brace 150x150",
      [
        { name: SECTION_WIDTH_PARAMETER, kind: "length", binding: "type" },
        { name: SECTION_DEPTH_PARAMETER, kind: "length", binding: "type" },
      ],
      { [SECTION_WIDTH_PARAMETER]: 150, [SECTION_DEPTH_PARAMETER]: 150 },
    );

    const startEnd = snapBraceEnd(state.model, p1.point, level.elevation, false);
    const endEnd = snapBraceEnd(state.model, p2.point, level.elevation, true);
    const el: Element = {
      id: state.model.mint(),
      category: "brace",
      typeId,
      host: { kind: "level", id: level.id },
      level: level.id,
      parameters: {
        [BRACE_START_PARAMETER]: writeBraceEnd(startEnd),
        [BRACE_END_PARAMETER]: writeBraceEnd(endEnd),
      },
    };
    const refusal = state.model.addElement(el);
    if (refusal) {
      echoBimRefusal(ctx, refusal);
      return;
    }
    finishBimSync(ctx, state, "Brace");
    ctx.echo(t("bim.echo.elementPlaced", { name: "Brace" }));
  },
};

export const foundationCommand: CommandDef = {
  id: "bim.foundation",
  title: "Foundation",
  aliases: ["foundation", "fnd", "footing"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const level = requireBimLevel(ctx, state.model);
    if (!level) return;

    const kindRes = await ctx.getString({
      prompt: t("bim.prompt.foundationKind"),
      keywords: ["Pad", "Strip", "Slab"],
      defaultValue: "Pad",
    });
    if (kindRes.kind === "cancelled") return;
    const kw = (kindRes.kind === "keyword" ? kindRes.keyword : kindRes.value).trim().toLowerCase() || "pad";

    if (kw === "pad") {
      const pick = await ctx.getPoint({ prompt: t("bim.prompt.columnPoint") });
      if (pick.kind !== "point") return;
      let nearestCol: Element | null = null;
      let bestDist = 350;
      for (const col of state.model.elementsOfCategory("column")) {
        const at = columnAt(state.model, col);
        if ("refusal" in at) continue;
        const d = Math.hypot(at.at.x - pick.point.x, at.at.y - pick.point.y);
        if (d < bestDist) {
          bestDist = d;
          nearestCol = col;
        }
      }
      const typeId = ensureDefaultElementType(
        state.model,
        "foundation",
        "Pad Footing 1500x1500x500",
        [],
        {
          [FOUNDATION_KIND_PARAMETER]: "pad",
          [FOUNDATION_WIDTH_PARAMETER]: DEFAULT_PAD.width,
          [FOUNDATION_DEPTH_PARAMETER]: DEFAULT_PAD.depth,
          [FOUNDATION_THICKNESS_PARAMETER]: DEFAULT_PAD.thickness,
        },
      );
      const baseEl = nearestCol ? state.model.level(nearestCol.level) ?? level : level;
      const el: Element = {
        id: state.model.mint(),
        category: "foundation",
        typeId,
        host: nearestCol ? { kind: "element", id: nearestCol.id } : { kind: "level", id: baseEl.id },
        level: baseEl.id,
        ...(nearestCol
          ? { parameters: { [FOUNDATION_COLUMN_PARAMETER]: nearestCol.id } }
          : {
              location: { kind: "line", start: { ...pick.point }, end: { ...pick.point } },
              parameters: {},
            }),
      };
      if (nearestCol) void columnExtent(state.model, nearestCol);
      const refusal = state.model.addElement(el);
      if (refusal) {
        echoBimRefusal(ctx, refusal);
        return;
      }
    } else if (kw === "strip") {
      const pick = await ctx.getPoint({ prompt: t("bim.prompt.pickHostWall") });
      if (pick.kind !== "point") return;
      let bestWall: Element | null = null;
      let bestGap = Infinity;
      for (const w of state.model.elementsOfCategory("wall")) {
        const loc = w.location;
        if (loc?.kind !== "line") continue;
        const d = Math.min(
          Math.hypot(pick.point.x - loc.start.x, pick.point.y - loc.start.y),
          Math.hypot(pick.point.x - loc.end.x, pick.point.y - loc.end.y),
        );
        if (d < bestGap) {
          bestGap = d;
          bestWall = w;
        }
      }
      if (!bestWall) {
        ctx.echo(t("bim.refuse.noHostWall"), "error");
        return;
      }
      const typeId = ensureDefaultElementType(
        state.model,
        "foundation",
        "Strip Footing 600x300",
        [],
        {
          [FOUNDATION_KIND_PARAMETER]: "strip",
          [FOUNDATION_WIDTH_PARAMETER]: DEFAULT_STRIP.width,
          [FOUNDATION_THICKNESS_PARAMETER]: DEFAULT_STRIP.thickness,
        },
      );
      const refusal = state.model.addElement({
        id: state.model.mint(),
        category: "foundation",
        typeId,
        host: { kind: "element", id: bestWall.id },
        level: bestWall.level,
        parameters: { [FOUNDATION_KIND_PARAMETER]: "strip" },
      });
      if (refusal) {
        echoBimRefusal(ctx, refusal);
        return;
      }
    } else {
      const pts: Point[] = [];
      const first = await ctx.getPoint({ prompt: t("bim.prompt.startPoint") });
      if (first.kind !== "point") return;
      pts.push({ ...first.point });
      for (;;) {
        const next = await ctx.getPoint({ prompt: t("bim.prompt.nextPointFinish"), basePoint: pts[pts.length - 1]! });
        if (next.kind !== "point") break;
        pts.push({ ...next.point });
      }
      if (pts.length < 3) return;
      const typeId = ensureDefaultElementType(
        state.model,
        "foundation",
        "Mat Slab 400 mm",
        [],
        { [FOUNDATION_KIND_PARAMETER]: "slab", [FOUNDATION_THICKNESS_PARAMETER]: DEFAULT_SLAB_THICKNESS },
      );
      const refusal = state.model.addElement({
        id: state.model.mint(),
        category: "foundation",
        typeId,
        host: { kind: "level", id: level.id },
        level: level.id,
        location: { kind: "boundary", points: pts },
        parameters: { [FOUNDATION_KIND_PARAMETER]: "slab" },
      });
      if (refusal) {
        echoBimRefusal(ctx, refusal);
        return;
      }
    }

    finishBimSync(ctx, state, "Foundation");
    ctx.echo(t("bim.echo.elementPlaced", { name: "Foundation" }));
  },
};

export const beamSystemCommand: CommandDef = {
  id: "bim.beamSystem",
  title: "Beam System",
  aliases: ["beamsystem", "bsys"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const level = requireBimLevel(ctx, state.model);
    if (!level) return;

    const pts: Point[] = [];
    const first = await ctx.getPoint({ prompt: t("bim.prompt.startPoint") });
    if (first.kind !== "point") return;
    pts.push({ ...first.point });
    for (;;) {
      const next = await ctx.getPoint({ prompt: t("bim.prompt.nextPointFinish"), basePoint: pts[pts.length - 1]! });
      if (next.kind !== "point") break;
      pts.push({ ...next.point });
    }
    if (pts.length < 3) return;

    const spRes = await ctx.getValue({
      prompt: t("bim.prompt.beamSpacing"),
      defaultValue: DEFAULT_BEAM_SYSTEM_SPACING,
    });
    if (spRes.kind !== "value" || !(spRes.value > 0)) return;

    const typeId = ensureDefaultElementType(
      state.model,
      "beam",
      "Joist System 150x300",
      [
        { name: SECTION_WIDTH_PARAMETER, kind: "length", binding: "type" },
        { name: SECTION_DEPTH_PARAMETER, kind: "length", binding: "type" },
      ],
      { [SECTION_WIDTH_PARAMETER]: 150, [SECTION_DEPTH_PARAMETER]: 300 },
    );

    const refusal = state.model.addElement({
      id: state.model.mint(),
      category: "beam",
      typeId,
      host: { kind: "level", id: level.id },
      level: level.id,
      location: { kind: "boundary", points: pts },
      parameters: {
        [BEAM_SYSTEM_PARAMETER]: true,
        [BEAM_SYSTEM_SPACING_PARAMETER]: spRes.value,
      },
    });
    if (refusal) {
      echoBimRefusal(ctx, refusal);
      return;
    }
    finishBimSync(ctx, state, "Beam System");
    ctx.echo(t("bim.echo.elementPlaced", { name: "Beam System" }));
  },
};

export const structuralFlagCommand: CommandDef = {
  id: "bim.structural",
  title: "Toggle Structural",
  aliases: ["structural", "structflag"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const sel = await ctx.getSelection({ prompt: t("prompt.selectObjects"), useExisting: true });
    if (sel.kind !== "selection") return;
    const seen = new Set<string>();
    let toggled = 0;
    for (const id of sel.ids) {
      const ent = ctx.drawing.get(id);
      const owner = ent ? elementOfEmitted(ent) : null;
      if (!owner || seen.has(owner)) continue;
      seen.add(owner);
      const el = state.model.element(owner);
      if (!el || (el.category !== "wall" && el.category !== "floor")) continue;
      el.parameters[STRUCTURAL_PARAMETER] = el.parameters[STRUCTURAL_PARAMETER] !== true;
      toggled += 1;
    }
    if (toggled === 0) {
      ctx.echo(t("bim.refuse.noStructuralTarget"), "error");
      return;
    }
    finishBimSync(ctx, state, "Toggle Structural");
    ctx.echo(tPlural("bim.echo.structuralToggled", toggled));
  },
};
