import { ensureStairwellShaftOpening } from "../element/stair";
import { t } from "../../i18n/t";
import type { Point } from "../../engine/geometry/vec";
import type { CommandDef } from "../../commands/types";
import type { Element } from "../element/element";
import { LAYERS_PARAMETER } from "../element/wallType";
import { elementOfEmitted } from "../element/solve";
import { addRoofTrimAllEdges, attachWallsToRoof, detachWallsFromRoof } from "../element/roofPresets";
import { allFamiliesForModel, BIM_FAMILY_CATALOG, placeFamilyComponent } from "../element/family";
import type { TrimKind } from "../element/roof/trim";
import {
  BOUNDARY_FACE_PARAMETER,
  BOUNDARY_WALL_IDS_PARAMETER,
  computeBoundaryFromWallIds,
} from "../element/pickWallsBoundary";
import {
  beginPlacementTool,
  endPlacementTool,
  getPlacementOptions,
  updatePlacementOptions,
} from "../state/placementOptions";
import { echoBimRefusal, finishBimSync, ensureDefaultElementType, requireBimLevel, requireBimState } from "./bimContext";

async function pickClosedLoop(ctx: Parameters<CommandDef["run"]>[0]): Promise<Point[] | null> {
  const pts: Point[] = [];
  const first = await ctx.getPoint({ prompt: t("bim.prompt.startPoint") });
  if (first.kind !== "point") return null;
  pts.push({ ...first.point });
  updatePlacementOptions({ boundaryPoints: [...pts] });

  for (;;) {
    const next = await ctx.getPoint({
      prompt: t("bim.prompt.nextPointFinish"),
      basePoint: pts[pts.length - 1]!,
    });
    if (next.kind !== "point") break;
    pts.push({ ...next.point });
    updatePlacementOptions({ boundaryPoints: [...pts] });
  }
  return pts.length >= 3 ? pts : null;
}

function makeSlabCommand(
  id: string,
  title: string,
  aliases: string[],
  category: "floor" | "roof" | "ceiling",
  defaultName: string,
  thickness: number,
  extraValues: Record<string, number | string | boolean> = {},
): CommandDef {
  return {
    id,
    title,
    aliases,
    docKinds: ["ambd"],
    async run(ctx) {
      const state = requireBimState(ctx);
      if (!state) return;
      const level = requireBimLevel(ctx, state.model);
      if (!level) return;

      const fallbackTypeId = ensureDefaultElementType(
        state.model,
        category,
        defaultName,
        [{ name: "thickness", kind: "length", binding: "type" }],
        {
          thickness,
          [LAYERS_PARAMETER]: JSON.stringify([{ name: "Core", thickness, function: "structure", core: true }]),
          ...extraValues,
        },
      );

      beginPlacementTool(category, state.model);
      let loop: Point[] | null = null;
      let linkedWallIds: string[] | null = null;
      try {
        const initialOpts = getPlacementOptions();
        if (initialOpts.slabBoundaryMode === "pickWalls") {
          const sel = await ctx.getSelection({
            prompt: t("bim.placement.prompt.pickBoundaryWalls"),
            useExisting: true,
          });
          if (sel.kind !== "selection") return;
          const wIds: string[] = [];
          for (const entId of sel.ids) {
            const ent = ctx.drawing.get(entId);
            const owner = ent ? elementOfEmitted(ent) : null;
            if (owner && state.model.element(owner)?.category === "wall" && !wIds.includes(owner)) {
              wIds.push(owner);
            }
          }
          loop = computeBoundaryFromWallIds(state.model, wIds, "exterior");
          if (loop) linkedWallIds = wIds;
        } else {
          loop = await pickClosedLoop(ctx);
        }
      } finally {
        endPlacementTool();
      }
      if (!loop) return;

      const opts = getPlacementOptions();
      const chosenLevel = (opts.levelId ? state.model.level(opts.levelId) : undefined) ?? level;
      const chosenTypeId =
        opts.typeId && state.model.type(opts.typeId)?.category === category
          ? opts.typeId
          : fallbackTypeId;
      const params: Record<string, string | number | boolean> = {};
      if (category === "roof") {
        params.slope = opts.roofSlopeDeg;
        params.overhang = opts.roofOverhangMm;
      }
      if (linkedWallIds) {
        params[BOUNDARY_WALL_IDS_PARAMETER] = JSON.stringify(linkedWallIds);
        params[BOUNDARY_FACE_PARAMETER] = "exterior";
      }

      const element: Element = {
        id: state.model.mint(),
        category,
        typeId: chosenTypeId,
        host: { kind: "level", id: chosenLevel.id },
        level: chosenLevel.id,
        location: { kind: "boundary", points: loop },
        parameters: params,
      };
      const refusal = state.model.addElement(element);
      if (refusal) {
        echoBimRefusal(ctx, refusal);
        return;
      }
      finishBimSync(ctx, state, title);
      ctx.echo(t("bim.echo.elementPlaced", { name: title }));
    },
  };
}

export const floorCommand = makeSlabCommand("bim.floor", "Floor", ["floor", "fl"], "floor", "Concrete Slab 200 mm", 200);
export const roofCommand = makeSlabCommand("bim.roof", "Roof", ["roof", "rf"], "roof", "Roof 250 mm", 250, { overhang: 450 });
export const ceilingCommand = makeSlabCommand("bim.ceiling", "Ceiling", ["ceiling", "clg"], "ceiling", "Gypsum Ceiling", 16, { heightOffset: 2600 });

export const roomCommand: CommandDef = {
  id: "bim.room",
  title: "Room",
  aliases: ["room", "rm"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const level = requireBimLevel(ctx, state.model);
    if (!level) return;
    const pick = await ctx.getPoint({ prompt: t("bim.prompt.roomPoint") });
    if (pick.kind !== "point") return;

    const nameRes = await ctx.getString({
      prompt: t("bim.prompt.roomName"),
      defaultValue: `Room ${state.model.elementsOfCategory("room").length + 1}`,
    });
    if (nameRes.kind !== "string") return;

    const typeId = ensureDefaultElementType(state.model, "room", "Room", [], {});
    const element: Element = {
      id: state.model.mint(),
      category: "room",
      typeId,
      host: { kind: "level", id: level.id },
      level: level.id,
      location: { kind: "line", start: { ...pick.point }, end: { ...pick.point } },
      parameters: { name: nameRes.value.trim() || "Room", number: String(state.model.elementsOfCategory("room").length + 101) },
    };
    const refusal = state.model.addElement(element);
    if (refusal) {
      echoBimRefusal(ctx, refusal);
      return;
    }
    finishBimSync(ctx, state, "Room");
    ctx.echo(t("bim.echo.elementPlaced", { name: element.parameters.name as string }));
  },
};

function makeLinearElementCommand(
  id: string,
  title: string,
  aliases: string[],
  category: "stair" | "ramp" | "railing" | "curtainWall",
  defaultName: string,
  values: Record<string, number | string | boolean>,
): CommandDef {
  return {
    id,
    title,
    aliases,
    docKinds: ["ambd"],
    async run(ctx) {
      const state = requireBimState(ctx);
      if (!state) return;
      const level = requireBimLevel(ctx, state.model);
      if (!level) return;
      const fallbackTypeId = ensureDefaultElementType(state.model, category, defaultName, [], values);
      beginPlacementTool(category, state.model);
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
        opts.typeId && state.model.type(opts.typeId)?.category === category
          ? opts.typeId
          : fallbackTypeId;
      const params: Record<string, string | number | boolean> = {};
      if (category === "stair") {
        params.width = opts.stairWidthMm;
        params.tread = opts.stairTreadMm;
        params.riser = opts.stairRiserMm;
      }
      const element: Element = {
        id: state.model.mint(),
        category,
        typeId,
        host: { kind: "level", id: chosenLevel.id },
        level: chosenLevel.id,
        location: { kind: "line", start: { ...p1.point }, end: { ...p2.point } },
        parameters: params,
      };
      const refusal = state.model.addElement(element);
      if (refusal) {
        echoBimRefusal(ctx, refusal);
        return;
      }
      if (category === "stair") {
        ensureStairwellShaftOpening(state.model, element);
      }
      finishBimSync(ctx, state, title);
      ctx.echo(t("bim.echo.elementPlaced", { name: title }));
    },
  };
}

export const stairCommand = makeLinearElementCommand("bim.stair", "Stair", ["stair", "str"], "stair", "Stair Run", { width: 1100, tread: 280, riser: 175 });
export const rampCommand = makeLinearElementCommand("bim.ramp", "Ramp", ["ramp"], "ramp", "Accessible Ramp", { width: 1200, slope: 12 });
export const railingCommand = makeLinearElementCommand("bim.railing", "Railing", ["railing", "rlg"], "railing", "Guardrail 1100", { height: 1100 });
export const curtainWallCommand = makeLinearElementCommand("bim.curtainWall", "Curtain Wall", ["curtainwall", "cw"], "curtainWall", "Exterior Glazing", { spacing: 1500, thickness: 120 });

export const massCommand: CommandDef = {
  id: "bim.mass",
  title: "Mass",
  aliases: ["mass"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const level = requireBimLevel(ctx, state.model);
    if (!level) return;
    const loop = await pickClosedLoop(ctx);
    if (!loop) return;
    const heightRes = await ctx.getValue({ prompt: t("bim.prompt.height"), defaultValue: 9000 });
    if (heightRes.kind !== "value" || heightRes.value <= 0) return;

    const typeId = ensureDefaultElementType(state.model, "mass", "Conceptual Mass", [], {});
    const element: Element = {
      id: state.model.mint(),
      category: "mass",
      typeId,
      host: { kind: "level", id: level.id },
      level: level.id,
      location: { kind: "boundary", points: loop },
      parameters: { height: heightRes.value },
    };
    const refusal = state.model.addElement(element);
    if (refusal) {
      echoBimRefusal(ctx, refusal);
      return;
    }
    finishBimSync(ctx, state, "Mass");
    ctx.echo(t("bim.echo.elementPlaced", { name: "Mass" }));
  },
};

export const attachRoofCommand: CommandDef = {
  id: "bim.attachRoof",
  title: "Attach Wall to Roof",
  aliases: ["attachroof"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const roofs = state.model.elementsOfCategory("roof");
    if (!roofs.length) {
      ctx.echo(t("bim.roof.refuse.noRoof"), "error");
      return;
    }
    const sel = await ctx.getSelection({ prompt: t("prompt.selectObjects"), useExisting: true });
    if (sel.kind !== "selection") return;
    const wallIds: string[] = [];
    let roofId: string | null = null;
    for (const id of sel.ids) {
      const entity = ctx.drawing.get(id);
      const ownerId = entity ? elementOfEmitted(entity) : null;
      const el = ownerId ? state.model.element(ownerId) : undefined;
      if (!el) continue;
      if (el.category === "wall" && !wallIds.includes(el.id)) wallIds.push(el.id);
      if (el.category === "roof" && !roofId) roofId = el.id;
    }
    if (!roofId) roofId = roofs[0]!.id;
    if (!wallIds.length) {
      ctx.echo(t("bim.roof.refuse.noWalls"), "error");
      return;
    }
    const count = attachWallsToRoof(state.model, wallIds, roofId);
    if (count > 0) finishBimSync(ctx, state, t("cmd.bim.attachRoof.title"));
    ctx.echo(t("bim.roof.echo.attached", { count: String(count) }));
  },
};

export const detachRoofCommand: CommandDef = {
  id: "bim.detachRoof",
  title: "Detach Wall from Roof",
  aliases: ["detachroof"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const sel = await ctx.getSelection({ prompt: t("prompt.selectObjects"), useExisting: true });
    if (sel.kind !== "selection") return;
    const wallIds: string[] = [];
    for (const id of sel.ids) {
      const entity = ctx.drawing.get(id);
      const ownerId = entity ? elementOfEmitted(entity) : null;
      const el = ownerId ? state.model.element(ownerId) : undefined;
      if (el?.category === "wall" && !wallIds.includes(el.id)) wallIds.push(el.id);
    }
    const count = detachWallsFromRoof(state.model, wallIds);
    if (count > 0) finishBimSync(ctx, state, t("cmd.bim.detachRoof.title"));
    ctx.echo(t("bim.roof.echo.detached", { count: String(count) }));
  },
};

export const roofTrimCommand: CommandDef = {
  id: "bim.roofTrim",
  title: "Roof Trim",
  aliases: ["rooftrim", "fascia", "gutter"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    const roofs = state.model.elementsOfCategory("roof");
    if (!roofs.length) {
      ctx.echo(t("bim.roof.refuse.noRoof"), "error");
      return;
    }
    let targetRoof = roofs[0]!;
    for (const id of ctx.drawing.selected) {
      const entity = ctx.drawing.get(id);
      const ownerId = entity ? elementOfEmitted(entity) : null;
      const el = ownerId ? state.model.element(ownerId) : undefined;
      if (el?.category === "roof") {
        targetRoof = el;
        break;
      }
    }
    const kindRes = await ctx.getString({
      prompt: t("bim.roof.prompt.trimKind"),
      defaultValue: "fascia",
    });
    const rawKind = kindRes.kind === "string" ? kindRes.value.trim().toLowerCase() : "fascia";
    const kind: TrimKind =
      rawKind === "gutter" ? "gutter" : rawKind === "soffit" ? "soffit" : "fascia";
    const added = addRoofTrimAllEdges(state.model, targetRoof, kind);
    if (added > 0) finishBimSync(ctx, state, t("cmd.bim.roofTrim.title"));
    ctx.echo(t("bim.roof.echo.trimAdded", { count: String(added), kind }));
  },
};

export const componentCommand: CommandDef = {
  id: "bim.component",
  title: "Component",
  aliases: ["component", "cm", "bimcomponent"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;
    beginPlacementTool("component", state.model);
    let famId = getPlacementOptions().componentFamilyId || BIM_FAMILY_CATALOG[0]!.id;
    let pt: Awaited<ReturnType<typeof ctx.getPoint>>;
    try {
      const idRes = await ctx.getString({
        prompt: t("bim.families.promptFamily"),
        defaultValue: famId,
      });
      if (idRes.kind !== "string" || !idRes.value.trim()) return;
      const q = idRes.value.trim();
      const allFams = allFamiliesForModel(state.model);
      famId = allFams.find((f) => f.id === q || f.name.toLowerCase() === q.toLowerCase())?.id ?? q;
      updatePlacementOptions({ componentFamilyId: famId });
      pt = await ctx.getPoint({ prompt: t("bim.prompt.startPoint") });
    } finally {
      endPlacementTool();
    }
    if (pt.kind !== "point") return;
    const opts = getPlacementOptions();
    const res = placeFamilyComponent(
      state.model,
      opts.componentFamilyId || famId,
      pt.point,
      {
        levelId: opts.levelId || undefined,
        rotationDeg: opts.componentRotationDeg,
      },
    );
    if ("refused" in res) {
      echoBimRefusal(ctx, res.refused);
      return;
    }
    finishBimSync(ctx, state, t("cmd.bim.component.title"));
    ctx.echo(t("bim.echo.elementPlaced", { name: opts.componentFamilyId || famId }));
  },
};
