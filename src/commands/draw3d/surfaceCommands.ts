import { v3, type NurbsCurve, type NurbsSurface } from "@amalgative/geometry-kernel";
import { t, tPlural } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import type { Entity, SolidEntity, SurfaceEntity } from "../../engine/scene/entity";
import { place, planeFrame, canonicalNormal, WORLD_NORMAL } from "../../engine/geometry/plane";
import {
  defaultNurbsTol,
  deserializeNurbsSurface,
  entityToNurbsCurve,
  makeNurbsSurfaceEntity,
  stitchSurfacesToSolid,
  surfCoonsPatch,
  surfExtrude,
  surfLoft,
  surfOffset,
  surfRevolve,
  surfRuled,
  surfSweep,
  thickenSurfaceToSolid,
} from "../../engine/nurbs/surfaceOps";

const CURVE_TYPES = new Set<Entity["type"]>([
  "line",
  "arc",
  "circle",
  "ellipse",
  "spline",
  "polyline",
]);

function selectedEntities(ctx: CommandContext, ids: readonly string[]): Entity[] {
  const out: Entity[] = [];
  for (const id of ids) {
    const e = ctx.drawing.get(id);
    if (e) out.push(e);
  }
  return out;
}

function toNurbsCurves(
  ctx: CommandContext,
  entities: readonly Entity[],
): NurbsCurve[] | null {
  const tol = defaultNurbsTol();
  const curves: NurbsCurve[] = [];
  for (const e of entities) {
    const r = entityToNurbsCurve(e, tol);
    if (!r.ok) {
      ctx.refuse(t("surface.refuse.buildFailed", { why: r.reason }));
      return null;
    }
    curves.push(r.value);
  }
  return curves;
}

/** SURFEXTRUDE — extrude 2D curves into freeform NURBS surfaces. */
export const surfExtrudeCommand: CommandDef = {
  id: "draw3d.surfextrude",
  title: "Surface Extrude",
  aliases: ["surfextrude", "sextrude"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("surface.prompt.selectCurves"),
      useExisting: true,
    });
    if (sel.kind !== "selection") return;
    const curves = selectedEntities(ctx, sel.ids).filter((e) => CURVE_TYPES.has(e.type));
    if (curves.length === 0) {
      ctx.refuse(t("surface.refuse.needCurve"));
      return;
    }

    const hRes = await ctx.getValue({
      prompt: t("surface.prompt.extrudeHeight"),
      defaultValue: 10,
      validate: (v) => (v !== 0 && Number.isFinite(v) ? null : t("surface.validate.nonZero")),
    });
    if (hRes.kind !== "value") return;

    const frame = planeFrame(canonicalNormal(ctx.drawing.ucs.current.normal ?? WORLD_NORMAL));
    const vec = v3(
      frame.z.x * hRes.value,
      frame.z.y * hRes.value,
      frame.z.z * hRes.value,
    );
    const nurbsCurves = toNurbsCurves(ctx, curves);
    if (!nurbsCurves) return;

    const tol = defaultNurbsTol();
    const out: SurfaceEntity[] = [];
    for (const nc of nurbsCurves) {
      const sRes = surfExtrude(nc, vec, tol);
      if (!sRes.ok) {
        ctx.refuse(t("surface.refuse.buildFailed", { why: sRes.reason }));
        return;
      }
      const entRes = makeNurbsSurfaceEntity(ctx.nextId(), [sRes.value], "Surface", ctx.drawing.activeLayer, tol);
      if (!entRes.ok) {
        ctx.refuse(t("surface.refuse.buildFailed", { why: entRes.reason }));
        return;
      }
      out.push(entRes.value);
    }
    ctx.commit(out, "SURFEXTRUDE", "placed");
    ctx.echo(tPlural("surface.echo.created", out.length));
  },
};

/** SURFREVOLVE — revolve 2D/3D curves around a 3D axis into NURBS surfaces. */
export const surfRevolveCommand: CommandDef = {
  id: "draw3d.surfrevolve",
  title: "Surface Revolve",
  aliases: ["surfrevolve", "srevolve"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("surface.prompt.selectCurves"),
      useExisting: true,
    });
    if (sel.kind !== "selection") return;
    const curves = selectedEntities(ctx, sel.ids).filter((e) => CURVE_TYPES.has(e.type));
    if (curves.length === 0) {
      ctx.refuse(t("surface.refuse.needCurve"));
      return;
    }

    const p1Res = await ctx.getPoint({ prompt: t("surface.prompt.axisStart") });
    if (p1Res.kind !== "point") return;
    const p2Res = await ctx.getPoint({ prompt: t("surface.prompt.axisEnd"), basePoint: p1Res.point });
    if (p2Res.kind !== "point") return;

    const angRes = await ctx.getValue({
      prompt: t("surface.prompt.revolveAngle"),
      defaultValue: 360,
      validate: (v) => (v !== 0 && Number.isFinite(v) ? null : t("surface.validate.nonZero")),
    });
    if (angRes.kind !== "value") return;

    const frame = planeFrame(canonicalNormal(ctx.drawing.ucs.current.normal ?? WORLD_NORMAL));
    const p1w = place(p1Res.point, frame, p1Res.z ?? ctx.drawing.currentElevation);
    const p2w = place(p2Res.point, frame, p2Res.z ?? ctx.drawing.currentElevation);
    const axisOrigin = v3(p1w.x, p1w.y, p1w.z);
    const axisDir = v3(p2w.x - p1w.x, p2w.y - p1w.y, p2w.z - p1w.z);
    if (Math.hypot(axisDir.x, axisDir.y, axisDir.z) <= 1e-9) {
      ctx.refuse(t("surface.refuse.zeroAxis"));
      return;
    }

    const nurbsCurves = toNurbsCurves(ctx, curves);
    if (!nurbsCurves) return;

    const tol = defaultNurbsTol();
    const sweepRad = (angRes.value * Math.PI) / 180;
    const out: SurfaceEntity[] = [];
    for (const nc of nurbsCurves) {
      const sRes = surfRevolve(nc, axisOrigin, axisDir, sweepRad, tol);
      if (!sRes.ok) {
        ctx.refuse(t("surface.refuse.buildFailed", { why: sRes.reason }));
        return;
      }
      const entRes = makeNurbsSurfaceEntity(ctx.nextId(), [sRes.value], "Surface", ctx.drawing.activeLayer, tol);
      if (!entRes.ok) {
        ctx.refuse(t("surface.refuse.buildFailed", { why: entRes.reason }));
        return;
      }
      out.push(entRes.value);
    }
    ctx.commit(out, "SURFREVOLVE", "placed");
    ctx.echo(tPlural("surface.echo.created", out.length));
  },
};

/** SURFLOFT — loft a smooth NURBS surface through two or more section curves. */
export const surfLoftCommand: CommandDef = {
  id: "draw3d.surfloft",
  title: "Surface Loft",
  aliases: ["surfloft", "sloft"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("surface.prompt.selectLoftSections"),
      useExisting: true,
    });
    if (sel.kind !== "selection") return;
    const curves = selectedEntities(ctx, sel.ids).filter((e) => CURVE_TYPES.has(e.type));
    if (curves.length < 2) {
      ctx.refuse(t("surface.refuse.needTwoCurves"));
      return;
    }
    const nurbsCurves = toNurbsCurves(ctx, curves);
    if (!nurbsCurves) return;

    const tol = defaultNurbsTol();
    const sRes = surfLoft(nurbsCurves, undefined, tol);
    if (!sRes.ok) {
      ctx.refuse(t("surface.refuse.buildFailed", { why: sRes.reason }));
      return;
    }
    const entRes = makeNurbsSurfaceEntity(ctx.nextId(), [sRes.value], "Surface", ctx.drawing.activeLayer, tol);
    if (!entRes.ok) {
      ctx.refuse(t("surface.refuse.buildFailed", { why: entRes.reason }));
      return;
    }
    ctx.commit([entRes.value], "SURFLOFT", "placed");
    ctx.echo(tPlural("surface.echo.created", 1));
  },
};

/** SURFLOFTGUIDE — loft a smooth NURBS surface through section curves constrained by guide curves or a centerline. */
export const surfLoftGuidedCommand: CommandDef = {
  id: "draw3d.surfloftguide",
  title: "Guided Surface Loft",
  aliases: ["surfloftguide", "loftguide", "sloftguide"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("surface.prompt.selectLoftSections"),
      useExisting: true,
    });
    if (sel.kind !== "selection") return;
    const sectionEntities = selectedEntities(ctx, sel.ids).filter((e) => CURVE_TYPES.has(e.type));
    if (sectionEntities.length < 2) {
      ctx.refuse(t("surface.refuse.needTwoCurves"));
      return;
    }

    const modeRes = await ctx.getString({
      prompt: t("surface.prompt.loftGuideMode"),
      keywords: ["Guides", "Centerline"],
      defaultValue: "Guides",
    });
    if (modeRes.kind === "cancelled") return;
    const rawMode = (modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value).trim().toLowerCase();
    const isCenterline = rawMode.startsWith("c");

    const guideSel = await ctx.getSelection({
      prompt: isCenterline ? t("surface.prompt.selectCenterline") : t("surface.prompt.selectGuides"),
      useExisting: false,
    });
    if (guideSel.kind !== "selection") return;
    const guideEntities = selectedEntities(ctx, guideSel.ids).filter(
      (e) => CURVE_TYPES.has(e.type) && !sectionEntities.some((s) => s.id === e.id),
    );
    if (guideEntities.length === 0) {
      ctx.refuse(t("surface.refuse.needCurve"));
      return;
    }

    const nurbsSections = toNurbsCurves(ctx, sectionEntities);
    if (!nurbsSections) return;
    const nurbsGuides = toNurbsCurves(ctx, isCenterline ? guideEntities.slice(0, 1) : guideEntities);
    if (!nurbsGuides) return;

    const tol = defaultNurbsTol();
    const sRes = surfLoft(
      nurbsSections,
      isCenterline ? { centerline: nurbsGuides[0] } : { guides: nurbsGuides },
      tol,
    );
    if (!sRes.ok) {
      ctx.refuse(t("surface.refuse.buildFailed", { why: sRes.reason }));
      return;
    }
    const entRes = makeNurbsSurfaceEntity(ctx.nextId(), [sRes.value], "Surface", ctx.drawing.activeLayer, tol);
    if (!entRes.ok) {
      ctx.refuse(t("surface.refuse.buildFailed", { why: entRes.reason }));
      return;
    }
    ctx.commit([entRes.value], "SURFLOFTGUIDE", "placed");
    ctx.echo(tPlural("surface.echo.created", 1));
  },
};

/** SURFSWEEP — sweep a profile curve along 1 or 2 rail curves into a NURBS surface. */
export const surfSweepCommand: CommandDef = {
  id: "draw3d.surfsweep",
  title: "Surface Sweep",
  aliases: ["surfsweep", "ssweep"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("surface.prompt.selectSweepCurves"),
      useExisting: true,
    });
    if (sel.kind !== "selection") return;
    let curves = selectedEntities(ctx, sel.ids).filter((e) => CURVE_TYPES.has(e.type));
    if (curves.length === 0) {
      ctx.refuse(t("surface.refuse.needCurve"));
      return;
    }
    if (curves.length === 1) {
      const railSel = await ctx.getSelection({
        prompt: t("surface.prompt.selectRail"),
        useExisting: false,
      });
      if (railSel.kind !== "selection") return;
      curves = [
        ...curves,
        ...selectedEntities(ctx, railSel.ids).filter((e) => CURVE_TYPES.has(e.type)),
      ];
    }
    if (curves.length < 2) {
      ctx.refuse(t("surface.refuse.needTwoCurves"));
      return;
    }
    const nurbsCurves = toNurbsCurves(ctx, curves.slice(0, 3));
    if (!nurbsCurves) return;

    const tol = defaultNurbsTol();
    const sRes = surfSweep(
      nurbsCurves[0]!,
      nurbsCurves[1]!,
      nurbsCurves[2] ? { rail2: nurbsCurves[2] } : undefined,
      tol,
    );
    if (!sRes.ok) {
      ctx.refuse(t("surface.refuse.buildFailed", { why: sRes.reason }));
      return;
    }
    const entRes = makeNurbsSurfaceEntity(ctx.nextId(), [sRes.value], "Surface", ctx.drawing.activeLayer, tol);
    if (!entRes.ok) {
      ctx.refuse(t("surface.refuse.buildFailed", { why: entRes.reason }));
      return;
    }
    ctx.commit([entRes.value], "SURFSWEEP", "placed");
    ctx.echo(tPlural("surface.echo.created", 1));
  },
};

/** SURFPATCH — build a ruled or Coons boundary NURBS patch across 2 or 4 curves. */
export const surfPatchCommand: CommandDef = {
  id: "draw3d.surfpatch",
  title: "Surface Patch",
  aliases: ["surfpatch", "spatch", "coons"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("surface.prompt.selectPatchEdges"),
      useExisting: true,
    });
    if (sel.kind !== "selection") return;
    const curves = selectedEntities(ctx, sel.ids).filter((e) => CURVE_TYPES.has(e.type));
    if (curves.length !== 2 && curves.length !== 4) {
      ctx.refuse(t("surface.refuse.patchEdgeCount", { count: String(curves.length) }));
      return;
    }
    const nurbsCurves = toNurbsCurves(ctx, curves);
    if (!nurbsCurves) return;

    const tol = defaultNurbsTol();
    const sRes =
      nurbsCurves.length === 2
        ? surfRuled(nurbsCurves[0]!, nurbsCurves[1]!, tol)
        : surfCoonsPatch(nurbsCurves[0]!, nurbsCurves[1]!, nurbsCurves[2]!, nurbsCurves[3]!, tol);
    if (!sRes.ok) {
      ctx.refuse(t("surface.refuse.buildFailed", { why: sRes.reason }));
      return;
    }
    const entRes = makeNurbsSurfaceEntity(ctx.nextId(), [sRes.value], "Surface", ctx.drawing.activeLayer, tol);
    if (!entRes.ok) {
      ctx.refuse(t("surface.refuse.buildFailed", { why: entRes.reason }));
      return;
    }
    ctx.commit([entRes.value], "SURFPATCH", "placed");
    ctx.echo(tPlural("surface.echo.created", 1));
  },
};

/** SURFOFFSET — create an offset NURBS surface at a signed normal distance. */
export const surfOffsetCommand: CommandDef = {
  id: "draw3d.surfoffset",
  title: "Surface Offset",
  aliases: ["surfoffset", "soffset"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("surface.prompt.selectSurfaces"),
      useExisting: true,
    });
    if (sel.kind !== "selection") return;
    const surfs = selectedEntities(ctx, sel.ids).filter((e): e is SurfaceEntity => e.type === "surface");
    if (surfs.length === 0) {
      ctx.refuse(t("surface.refuse.needSurface"));
      return;
    }

    const dRes = await ctx.getValue({
      prompt: t("surface.prompt.offsetDistance"),
      defaultValue: 1,
      validate: (v) => (v !== 0 && Number.isFinite(v) ? null : t("surface.validate.nonZero")),
    });
    if (dRes.kind !== "value") return;

    const tol = defaultNurbsTol();
    const out: SurfaceEntity[] = [];
    for (const s of surfs) {
      const nextFaces: NurbsSurface[] = [];
      for (const f of s.faces) {
        const ns = deserializeNurbsSurface(f.surface, tol);
        if (!ns) {
          ctx.refuse(t("surface.refuse.notNurbsFace"));
          return;
        }
        const off = surfOffset(ns, dRes.value, tol);
        if (!off.ok) {
          ctx.refuse(t("surface.refuse.buildFailed", { why: off.reason }));
          return;
        }
        nextFaces.push(off.value);
      }
      const entRes = makeNurbsSurfaceEntity(
        ctx.nextId(),
        nextFaces,
        s.name || "Surface",
        ctx.drawing.activeLayer,
        tol,
      );
      if (!entRes.ok) {
        ctx.refuse(t("surface.refuse.buildFailed", { why: entRes.reason }));
        return;
      }
      out.push({
        ...entRes.value,
        at: { ...s.at },
        rotation: s.rotation,
        ...(s.elevation !== undefined ? { elevation: s.elevation } : {}),
        ...(s.tilt ? { tilt: { ...s.tilt } } : {}),
      });
    }
    ctx.commit(out, "SURFOFFSET", "placed");
    ctx.echo(tPlural("surface.echo.created", out.length));
  },
};

/** THICKEN — thicken one or more surfaces into watertight 3D solids. */
export const thickenCommand: CommandDef = {
  id: "draw3d.thicken",
  title: "Thicken",
  aliases: ["thicken"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("surface.prompt.selectSurfaces"),
      useExisting: true,
    });
    if (sel.kind !== "selection") return;
    const surfs = selectedEntities(ctx, sel.ids).filter((e): e is SurfaceEntity => e.type === "surface");
    if (surfs.length === 0) {
      ctx.refuse(t("surface.refuse.needSurface"));
      return;
    }

    const thRes = await ctx.getValue({
      prompt: t("surface.prompt.thickness"),
      defaultValue: 1,
      validate: (v) => (v !== 0 && Number.isFinite(v) ? null : t("surface.validate.nonZero")),
    });
    if (thRes.kind !== "value") return;

    const tol = defaultNurbsTol();
    const out: SolidEntity[] = [];
    for (const s of surfs) {
      const solidRes = thickenSurfaceToSolid(s, thRes.value, ctx.nextId(), ctx.drawing.activeLayer, tol);
      if (!solidRes.ok) {
        ctx.refuse(t("surface.refuse.buildFailed", { why: solidRes.reason }));
        return;
      }
      out.push(solidRes.value);
    }
    ctx.commit(out, "THICKEN", "placed");
    ctx.echo(tPlural("surface.echo.solidCreated", out.length));
  },
};

/** SURFSCULPT — stitch closed sets of SurfaceEntity sheets into a watertight 3D solid. */
export const surfSculptCommand: CommandDef = {
  id: "draw3d.surfsculpt",
  title: "Surface Sculpt",
  aliases: ["surfsculpt", "stitch"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("surface.prompt.selectSurfaces"),
      useExisting: true,
    });
    if (sel.kind !== "selection") return;
    const surfs = selectedEntities(ctx, sel.ids).filter((e): e is SurfaceEntity => e.type === "surface");
    if (surfs.length < 2) {
      ctx.refuse(t("surface.refuse.needTwoSurfaces"));
      return;
    }

    const tol = defaultNurbsTol();
    const res = stitchSurfacesToSolid(surfs, ctx.nextId(), ctx.drawing.activeLayer, tol);
    if (!res.ok) {
      ctx.refuse(t("surface.refuse.notWatertight", { why: res.reason }));
      return;
    }
    ctx.commit([res.value], "SURFSCULPT", "placed");
    ctx.echo(tPlural("surface.echo.solidCreated", 1));
  },
};
