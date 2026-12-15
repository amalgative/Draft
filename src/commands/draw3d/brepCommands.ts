import { v3, type NurbsCurve } from "@amalgative/geometry-kernel";
import { t, tPlural } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import type { Entity, SurfaceEntity } from "../../engine/scene/entity";
import {
  defaultNurbsTol,
  entityToNurbsCurve,
  makeNurbsSurfaceEntity,
  surfNetwork,
} from "../../engine/nurbs/surfaceOps";
import {
  blendSurfaceEntities,
  editNurbsSurfaceControlPoint,
  extractSurfaceIsocurve,
  intersectSurfaceEntities,
  rebuildSurfaceEntity,
  splitNurbsSurface,
  trimNurbsSurface,
  untrimNurbsSurface,
  worldNurbsFaces,
} from "../../engine/nurbs/brepOps";

const CURVE_TYPES = new Set<Entity["type"]>([
  "line",
  "arc",
  "circle",
  "ellipse",
  "spline",
  "polyline",
]);

function selectedCurves(ctx: CommandContext, ids: readonly string[]): Entity[] {
  const out: Entity[] = [];
  for (const id of ids) {
    const e = ctx.drawing.get(id);
    if (e && CURVE_TYPES.has(e.type)) out.push(e);
  }
  return out;
}

function selectedSurfaces(ctx: CommandContext, ids: readonly string[]): SurfaceEntity[] {
  const out: SurfaceEntity[] = [];
  for (const id of ids) {
    const e = ctx.drawing.get(id);
    if (e && e.type === "surface") out.push(e);
  }
  return out;
}

function inheritSurfaceAppearance(next: SurfaceEntity, target: SurfaceEntity): SurfaceEntity {
  return {
    ...next,
    layerId: target.layerId,
    color: target.color,
    lineweight: target.lineweight,
    linetype: target.linetype,
    ...(target.transparency !== undefined ? { transparency: target.transparency } : {}),
    ...(target.plotStyle !== undefined ? { plotStyle: target.plotStyle } : {}),
    ...(target.material !== undefined ? { material: target.material } : {}),
  };
}

/** SURFINTERSECT — compute exact 3D NURBS intersection curves between two surface sheets. */
export const surfIntersectCommand: CommandDef = {
  id: "draw3d.surfintersect",
  title: "Surface Intersect",
  aliases: ["surfintersect", "sintersect"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("surface.prompt.selectTwoSurfaces"),
      useExisting: true,
    });
    if (sel.kind !== "selection") return;
    let surfs = selectedSurfaces(ctx, sel.ids);
    if (surfs.length === 1) {
      const sel2 = await ctx.getSelection({
        prompt: t("surface.prompt.selectTwoSurfaces"),
        useExisting: false,
      });
      if (sel2.kind !== "selection") return;
      for (const s of selectedSurfaces(ctx, sel2.ids)) {
        if (!surfs.some((prev) => prev.id === s.id)) surfs.push(s);
      }
    }
    if (surfs.length < 2) {
      ctx.refuse(t("surface.refuse.needTwoSurfaces"));
      return;
    }

    const tol = defaultNurbsTol();
    const res = intersectSurfaceEntities(surfs[0]!, surfs[1]!, () => ctx.nextId(), ctx.drawing.activeLayer, tol);
    if (!res.ok) {
      if (res.reason === "no intersection") ctx.refuse(t("surface.refuse.noIntersection"));
      else ctx.refuse(t("surface.refuse.buildFailed", { why: res.reason }));
      return;
    }
    ctx.commit([...res.value], "SURFINTERSECT", "placed");
    ctx.echo(tPlural("surface.echo.curvesCreated", res.value.length));
  },
};

/** SURFTRIM — trim a NURBS surface sheet with another cutting surface along its exact intersection curve. */
export const surfTrimCommand: CommandDef = {
  id: "draw3d.surftrim",
  title: "Surface Trim",
  aliases: ["surftrim", "strim"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("surface.prompt.selectTrimTarget"),
      useExisting: true,
    });
    if (sel.kind !== "selection") return;
    const picked = selectedSurfaces(ctx, sel.ids);
    if (picked.length === 0) {
      ctx.refuse(t("surface.refuse.needSurface"));
      return;
    }
    let target = picked[0]!;
    let cutter: SurfaceEntity | undefined = picked[1];
    if (!cutter) {
      const cutterSel = await ctx.getSelection({
        prompt: t("surface.prompt.selectTrimCutter"),
        useExisting: false,
      });
      if (cutterSel.kind !== "selection") return;
      cutter = selectedSurfaces(ctx, cutterSel.ids).find((s) => s.id !== target.id);
    }
    if (!cutter) {
      ctx.refuse(t("surface.refuse.needTwoSurfaces"));
      return;
    }

    const firstKw = t("surface.kw.first");
    const secondKw = t("surface.kw.second");
    const sideRes = await ctx.getString({
      prompt: t("surface.prompt.trimSide"),
      keywords: [firstKw, secondKw],
      defaultValue: firstKw,
    });
    if (sideRes.kind === "cancelled") return;
    const raw = sideRes.kind === "keyword" ? sideRes.keyword : sideRes.value;
    const norm = raw.trim().toLowerCase();
    const side: 0 | 1 =
      norm === secondKw.toLowerCase() || norm === "second" || norm === "2" ? 1 : 0;

    const tol = defaultNurbsTol();
    const res = trimNurbsSurface(target, cutter, side, target.id, target.layerId, tol);
    if (!res.ok) {
      ctx.refuse(t("surface.refuse.trimFailed", { why: res.reason }));
      return;
    }
    const changed = ctx.modify([target], [inheritSurfaceAppearance(res.value, target)], "SURFTRIM");
    if (changed) {
      ctx.echo(tPlural("surface.echo.created", 1));
    }
  },
};

function parseIntPair(raw: string): [number, number] | null {
  const parts = raw
    .trim()
    .split(/[,\s]+/)
    .filter(Boolean);
  if (parts.length !== 2) return null;
  const u = Number(parts[0]);
  const v = Number(parts[1]);
  if (!Number.isInteger(u) || !Number.isInteger(v)) return null;
  return [u, v];
}

function parseDelta3(raw: string): [number, number, number] | null {
  const parts = raw
    .trim()
    .split(/[,\s]+/)
    .filter(Boolean);
  if (parts.length < 2 || parts.length > 3) return null;
  const dx = Number(parts[0]);
  const dy = Number(parts[1]);
  const dz = parts.length === 3 ? Number(parts[2]) : 0;
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(dz)) return null;
  return [dx, dy, dz];
}

/** SURFSPLIT — split a NURBS surface sheet into both trimmed halves along a cutting surface. */
export const surfSplitCommand: CommandDef = {
  id: "draw3d.surfsplit",
  title: "Surface Split",
  aliases: ["surfsplit", "ssplit"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("surface.prompt.selectSplitTarget"),
      useExisting: true,
    });
    if (sel.kind !== "selection") return;
    const picked = selectedSurfaces(ctx, sel.ids);
    if (picked.length === 0) {
      ctx.refuse(t("surface.refuse.needSurface"));
      return;
    }
    const target = picked[0]!;
    let cutter: SurfaceEntity | undefined = picked[1];
    if (!cutter) {
      const cutterSel = await ctx.getSelection({
        prompt: t("surface.prompt.selectTrimCutter"),
        useExisting: false,
      });
      if (cutterSel.kind !== "selection") return;
      cutter = selectedSurfaces(ctx, cutterSel.ids).find((s) => s.id !== target.id);
    }
    if (!cutter) {
      ctx.refuse(t("surface.refuse.needTwoSurfaces"));
      return;
    }

    const tol = defaultNurbsTol();
    const res = splitNurbsSurface(target, cutter, ctx.nextId(), ctx.nextId(), target.layerId, tol);
    if (!res.ok) {
      ctx.refuse(t("surface.refuse.splitFailed", { why: res.reason }));
      return;
    }
    const changed = ctx.modify(
      [target],
      [
        inheritSurfaceAppearance(res.value[0], target),
        inheritSurfaceAppearance(res.value[1], target),
      ],
      "SURFSPLIT",
    );
    if (changed) {
      ctx.echo(tPlural("surface.echo.created", 2));
    }
  },
};

/** SURFNETWORK — build a Gordon NURBS surface through intersecting U and V curve families. */
export const surfNetworkCommand: CommandDef = {
  id: "draw3d.surfnetwork",
  title: "Surface Network",
  aliases: ["surfnetwork", "snetwork", "gordon"],

  async run(ctx) {
    const uSel = await ctx.getSelection({
      prompt: t("surface.prompt.selectNetworkU"),
      useExisting: true,
    });
    if (uSel.kind !== "selection") return;
    const uEntities = selectedCurves(ctx, uSel.ids);
    if (uEntities.length < 2) {
      ctx.refuse(t("surface.refuse.needTwoUCurves"));
      return;
    }

    const uIds = new Set(uEntities.map((e) => e.id));
    const vSel = await ctx.getSelection({
      prompt: t("surface.prompt.selectNetworkV"),
      useExisting: false,
    });
    if (vSel.kind !== "selection") return;
    const vEntities = selectedCurves(ctx, vSel.ids).filter((e) => !uIds.has(e.id));
    if (vEntities.length < 2) {
      ctx.refuse(t("surface.refuse.needTwoVCurves"));
      return;
    }

    const tol = defaultNurbsTol();
    const uCurves: NurbsCurve[] = [];
    for (const e of uEntities) {
      const r = entityToNurbsCurve(e, tol);
      if (!r.ok) {
        ctx.refuse(t("surface.refuse.buildFailed", { why: r.reason }));
        return;
      }
      uCurves.push(r.value);
    }
    const vCurves: NurbsCurve[] = [];
    for (const e of vEntities) {
      const r = entityToNurbsCurve(e, tol);
      if (!r.ok) {
        ctx.refuse(t("surface.refuse.buildFailed", { why: r.reason }));
        return;
      }
      vCurves.push(r.value);
    }

    const surfRes = surfNetwork(uCurves, vCurves, tol);
    if (!surfRes.ok) {
      ctx.refuse(t("surface.refuse.buildFailed", { why: surfRes.reason }));
      return;
    }
    const entRes = makeNurbsSurfaceEntity(ctx.nextId(), [surfRes.value], "Surface", ctx.drawing.activeLayer, tol);
    if (!entRes.ok) {
      ctx.refuse(t("surface.refuse.buildFailed", { why: entRes.reason }));
      return;
    }
    ctx.commit([entRes.value], "SURFNETWORK", "placed");
    ctx.echo(tPlural("surface.echo.created", 1));
  },
};

/** SURFCVEDIT — move one control vertex (u, v) on a NURBS surface by a 3D displacement. */
export const surfCvEditCommand: CommandDef = {
  id: "draw3d.surfcvedit",
  title: "Surface CV Edit",
  aliases: ["surfcvedit", "scvedit"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("surface.prompt.selectCvSurface"),
      useExisting: true,
    });
    if (sel.kind !== "selection") return;
    const target = selectedSurfaces(ctx, sel.ids)[0];
    if (!target) {
      ctx.refuse(t("surface.refuse.needSurface"));
      return;
    }

    const tol = defaultNurbsTol();
    const facesRes = worldNurbsFaces(target, tol);
    if (!facesRes.ok) {
      ctx.refuse(t("surface.refuse.notNurbsFace"));
      return;
    }
    const s = facesRes.value[0]!;
    const nu = s.controls.length;
    const nv = s.controls[0]?.length ?? 0;
    const maxU = nu - 1;
    const maxV = nv - 1;
    ctx.echo(t("surface.echo.cvGrid", { nu, nv }));

    const idxRes = await ctx.getString({
      prompt: t("surface.prompt.cvIndex", { maxU, maxV }),
      defaultValue: "0,0",
      validate: (raw) => {
        const pair = parseIntPair(raw);
        if (!pair || pair[0] < 0 || pair[0] > maxU || pair[1] < 0 || pair[1] > maxV) {
          return t("surface.refuse.invalidCvIndex", { maxU, maxV });
        }
        return null;
      },
    });
    if (idxRes.kind !== "string") return;
    const pair = parseIntPair(idxRes.value);
    if (!pair || pair[0] < 0 || pair[0] > maxU || pair[1] < 0 || pair[1] > maxV) {
      ctx.refuse(t("surface.refuse.invalidCvIndex", { maxU, maxV }));
      return;
    }

    const deltaRes = await ctx.getString({
      prompt: t("surface.prompt.cvDelta"),
      defaultValue: "0,0,1",
      validate: (raw) => (parseDelta3(raw) ? null : t("surface.refuse.invalidDelta")),
    });
    if (deltaRes.kind !== "string") return;
    const d = parseDelta3(deltaRes.value);
    if (!d) {
      ctx.refuse(t("surface.refuse.invalidDelta"));
      return;
    }

    const updated = editNurbsSurfaceControlPoint(target, 0, pair[0], pair[1], v3(d[0], d[1], d[2]), "delta", tol);
    if (!updated.ok) {
      ctx.refuse(t("surface.refuse.buildFailed", { why: updated.reason }));
      return;
    }
    const changed = ctx.modify([target], [updated.value], "SURFCVEDIT");
    if (changed) {
      ctx.echo(t("surface.echo.cvUpdated", { u: pair[0], v: pair[1] }));
    }
  },
};

/** SURFREBUILD — rebuild a NURBS surface to target U/V degrees and control-vertex counts. */
export const surfRebuildCommand: CommandDef = {
  id: "draw3d.surfrebuild",
  title: "Surface Rebuild",
  aliases: ["surfrebuild", "srebuild"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("surface.prompt.selectRebuildSurface"),
      useExisting: true,
    });
    if (sel.kind !== "selection") return;
    const target = selectedSurfaces(ctx, sel.ids)[0];
    if (!target) {
      ctx.refuse(t("surface.refuse.needSurface"));
      return;
    }

    const tol = defaultNurbsTol();
    const facesRes = worldNurbsFaces(target, tol);
    if (!facesRes.ok) {
      ctx.refuse(t("surface.refuse.notNurbsFace"));
      return;
    }
    const s = facesRes.value[0]!;
    const curNu = s.controls.length;
    const curNv = s.controls[0]?.length ?? 0;
    ctx.echo(
      t("surface.echo.rebuildCurrent", {
        degU: s.degreeU,
        degV: s.degreeV,
        nu: curNu,
        nv: curNv,
      }),
    );

    const isValidDegrees = (pair: readonly [number, number] | null): pair is [number, number] =>
      !!pair && pair[0] >= 1 && pair[0] <= 7 && pair[1] >= 1 && pair[1] <= 7;

    const degRes = await ctx.getString({
      prompt: t("surface.prompt.rebuildDegrees"),
      defaultValue: `${s.degreeU},${s.degreeV}`,
      validate: (raw) =>
        isValidDegrees(parseIntPair(raw)) ? null : t("surface.refuse.invalidRebuildDegrees"),
    });
    if (degRes.kind !== "string") return;
    const degPair = parseIntPair(degRes.value);
    if (!isValidDegrees(degPair)) {
      ctx.refuse(t("surface.refuse.invalidRebuildDegrees"));
      return;
    }
    const [degU, degV] = degPair;
    const minU = degU + 1;
    const minV = degV + 1;

    const isValidCounts = (pair: readonly [number, number] | null): pair is [number, number] =>
      !!pair && pair[0] >= minU && pair[0] <= 64 && pair[1] >= minV && pair[1] <= 64;

    const cntRes = await ctx.getString({
      prompt: t("surface.prompt.rebuildCounts", { minU, minV }),
      defaultValue: `${Math.max(curNu, minU)},${Math.max(curNv, minV)}`,
      validate: (raw) =>
        isValidCounts(parseIntPair(raw)) ? null : t("surface.refuse.invalidRebuildCounts", { minU, minV }),
    });
    if (cntRes.kind !== "string") return;
    const cntPair = parseIntPair(cntRes.value);
    if (!isValidCounts(cntPair)) {
      ctx.refuse(t("surface.refuse.invalidRebuildCounts", { minU, minV }));
      return;
    }
    const [cntU, cntV] = cntPair;

    const rebuilt = rebuildSurfaceEntity(
      target,
      { degreeU: degU, degreeV: degV, countU: cntU, countV: cntV },
      tol,
    );
    if (!rebuilt.ok) {
      ctx.refuse(t("surface.refuse.buildFailed", { why: rebuilt.reason }));
      return;
    }
    const changed = ctx.modify([target], [rebuilt.value], "SURFREBUILD");
    if (changed) {
      ctx.echo(t("surface.echo.rebuilt", { degU, degV, nu: cntU, nv: cntV }));
    }
  },
};

/** SURFEXTRACTISO — extract a single constant-U or constant-V isocurve spline from a NURBS surface. */
export const surfExtractIsoCommand: CommandDef = {
  id: "draw3d.surfextractiso",
  title: "Extract Isocurve",
  aliases: ["surfextractiso", "sextractiso"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("surface.prompt.selectIsoSurface"),
      useExisting: true,
    });
    if (sel.kind !== "selection") return;
    const target = selectedSurfaces(ctx, sel.ids)[0];
    if (!target) {
      ctx.refuse(t("surface.refuse.needSurface"));
      return;
    }

    const dirRes = await ctx.getString({
      prompt: t("surface.prompt.isoDirection"),
      keywords: ["U", "V"],
      defaultValue: "U",
    });
    if (dirRes.kind === "cancelled") return;
    const rawDir = (dirRes.kind === "keyword" ? dirRes.keyword : dirRes.value).trim().toLowerCase();
    const fixed: "u" | "v" = rawDir.startsWith("v") ? "v" : "u";

    const paramRes = await ctx.getValue({
      prompt: t("surface.prompt.isoParam"),
      defaultValue: 0.5,
    });
    if (paramRes.kind !== "value") return;
    if (!Number.isFinite(paramRes.value) || paramRes.value < 0 || paramRes.value > 1) {
      ctx.refuse(t("surface.refuse.invalidIsoParam"));
      return;
    }

    const tol = defaultNurbsTol();
    const res = extractSurfaceIsocurve(target, fixed, paramRes.value, ctx.nextId(), ctx.drawing.activeLayer, tol);
    if (!res.ok) {
      ctx.refuse(t("surface.refuse.buildFailed", { why: res.reason }));
      return;
    }
    ctx.commit([res.value], "SURFEXTRACTISO", "placed");
    ctx.echo(tPlural("surface.echo.curvesCreated", 1));
  },
};

/** SURFUNTRIM — restore the full untrimmed NURBS parameter domain of a trimmed surface. */
export const surfUntrimCommand: CommandDef = {
  id: "draw3d.surfuntrim",
  title: "Surface Untrim",
  aliases: ["surfuntrim", "suntrim"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("surface.prompt.selectUntrimSurface"),
      useExisting: true,
    });
    if (sel.kind !== "selection") return;
    const target = selectedSurfaces(ctx, sel.ids)[0];
    if (!target) {
      ctx.refuse(t("surface.refuse.needSurface"));
      return;
    }

    const tol = defaultNurbsTol();
    const res = untrimNurbsSurface(target, tol);
    if (!res.ok) {
      ctx.refuse(t("surface.refuse.buildFailed", { why: res.reason }));
      return;
    }
    const changed = ctx.modify([target], [res.value], "SURFUNTRIM");
    if (changed) {
      ctx.echo(t("surface.echo.untrimmed"));
    }
  },
};

/** SURFBLEND — construct a smooth G1 or G2 blend surface bridging two surface edges. */
export const surfBlendCommand: CommandDef = {
  id: "draw3d.surfblend",
  title: "Surface Blend",
  aliases: ["surfblend", "sblend"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("surface.prompt.selectTwoSurfaces"),
      useExisting: true,
    });
    if (sel.kind !== "selection") return;
    const surfs = selectedSurfaces(ctx, sel.ids);
    if (surfs.length === 1) {
      const sel2 = await ctx.getSelection({
        prompt: t("surface.prompt.selectTwoSurfaces"),
        useExisting: false,
      });
      if (sel2.kind !== "selection") return;
      for (const s of selectedSurfaces(ctx, sel2.ids)) {
        if (!surfs.some((prev) => prev.id === s.id)) surfs.push(s);
      }
    }
    if (surfs.length < 2) {
      ctx.refuse(t("surface.refuse.needTwoSurfaces"));
      return;
    }

    const contRes = await ctx.getString({
      prompt: t("surface.prompt.blendContinuity"),
      keywords: ["G1", "G2"],
      defaultValue: "G1",
    });
    if (contRes.kind === "cancelled") return;
    const rawCont = (contRes.kind === "keyword" ? contRes.keyword : contRes.value).trim().toUpperCase();
    const continuity: "G1" | "G2" = rawCont === "G2" ? "G2" : "G1";

    const tol = defaultNurbsTol();
    const res = blendSurfaceEntities(surfs[0]!, surfs[1]!, { continuity }, ctx.nextId(), ctx.drawing.activeLayer, tol);
    if (!res.ok) {
      ctx.refuse(t("surface.refuse.blendFailed", { why: res.reason }));
      return;
    }
    ctx.commit([res.value], "SURFBLEND", "placed");
    ctx.echo(tPlural("surface.echo.created", 1));
  },
};
