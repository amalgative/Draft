import { t, tPlural } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import type { SolidEntity, SurfaceEntity } from "../../engine/scene/entity";
import { defaultNurbsTol } from "../../engine/nurbs/surfaceOps";
import {
  isSubdSurface,
  makeSubdSurfaceEntity,
  readSubdCage,
  subdBoxCage,
  subdBridgeFaces,
  subdFromSolid,
  subdMoveVertex,
  subdSetCrease,
  subdSetLevel,
  subdSubdivideCage,
  subdToNurbs,
} from "../../engine/nurbs/subd";

function parsePair(raw: string): [number, number] | null {
  const parts = raw
    .trim()
    .split(/[,\s]+/)
    .filter(Boolean);
  if (parts.length !== 2) return null;
  const a = Number(parts[0]);
  const b = Number(parts[1]);
  if (!Number.isInteger(a) || !Number.isInteger(b)) return null;
  return [a, b];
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

async function pickSubdSurface(ctx: CommandContext): Promise<SurfaceEntity | null> {
  const sel = await ctx.getSelection({
    prompt: t("subd.prompt.selectSubd"),
    useExisting: true,
  });
  if (sel.kind !== "selection") return null;
  for (const id of sel.ids) {
    const e = ctx.drawing.get(id);
    if (e && isSubdSurface(e)) return e;
  }
  ctx.refuse(t("subd.refuse.needSubd"));
  return null;
}

/** SUBDBOX — create a Catmull-Clark SubD box cage or convert an existing 3D solid to SubD. */
export const subdBoxCommand: CommandDef = {
  id: "draw3d.subdbox",
  title: "SubD Box",
  aliases: ["subdbox", "subd"],

  async run(ctx) {
    const first = await ctx.getPoint({
      prompt: t("subd.prompt.firstCorner"),
      keywords: ["FromSolid"],
    });
    if (first.kind === "cancelled") return;

    if (first.kind === "keyword") {
      const sel = await ctx.getSelection({
        prompt: t("subd.prompt.selectSolid"),
        useExisting: true,
      });
      if (sel.kind !== "selection") return;
      let solid: SolidEntity | undefined;
      for (const id of sel.ids) {
        const e = ctx.drawing.get(id);
        if (e && e.type === "solid") {
          solid = e;
          break;
        }
      }
      if (!solid) {
        ctx.refuse(t("subd.refuse.needSolid"));
        return;
      }
      const cage = subdFromSolid(solid, 2);
      if (!cage) {
        ctx.refuse(t("subd.refuse.buildFailed"));
        return;
      }
      const ent = makeSubdSurfaceEntity(ctx.nextId(), cage, "SubD", ctx.drawing.activeLayer, {
        at: solid.at,
        rotation: solid.rotation,
        elevation: solid.elevation,
        tilt: solid.tilt,
      });
      ctx.commit([ent], "SubD box", "placed");
      ctx.echo(t("subd.echo.created"));
      return;
    }

    const lenRes = await ctx.getValue({
      prompt: t("subd.prompt.length"),
      defaultValue: 10,
      validate: (v) => (Number.isFinite(v) && v > 0 ? null : t("shell.validate.positive")),
    });
    if (lenRes.kind !== "value") return;

    const widRes = await ctx.getValue({
      prompt: t("subd.prompt.width"),
      defaultValue: 10,
      validate: (v) => (Number.isFinite(v) && v > 0 ? null : t("shell.validate.positive")),
    });
    if (widRes.kind !== "value") return;

    const hgtRes = await ctx.getValue({
      prompt: t("subd.prompt.height"),
      defaultValue: 10,
      validate: (v) => (Number.isFinite(v) && v > 0 ? null : t("shell.validate.positive")),
    });
    if (hgtRes.kind !== "value") return;

    const cage = subdBoxCage(lenRes.value, widRes.value, hgtRes.value, 2);
    const ent = makeSubdSurfaceEntity(ctx.nextId(), cage, "SubD", ctx.drawing.activeLayer, {
      at: first.point,
      rotation: 0,
      ...(first.z !== undefined && first.z !== 0 ? { elevation: first.z } : {}),
    });
    ctx.commit([ent], "SubD box", "placed");
    ctx.echo(t("subd.echo.created"));
  },
};

/** SUBDEDIT — refine, crease, move cage vertices, bridge faces, or adjust smoothness of a SubD entity. */
export const subdEditCommand: CommandDef = {
  id: "draw3d.subdedit",
  title: "SubD Edit",
  aliases: ["subdedit", "subdcage"],

  async run(ctx) {
    const target = await pickSubdSurface(ctx);
    if (!target) return;
    const cage = readSubdCage(target);
    if (!cage) {
      ctx.refuse(t("subd.refuse.needSubd"));
      return;
    }

    const actRes = await ctx.getString({
      prompt: t("subd.prompt.action"),
      keywords: ["Subdivide", "Crease", "Move", "Bridge", "Level"],
      defaultValue: "Subdivide",
    });
    if (actRes.kind === "cancelled") return;
    const action = (actRes.kind === "keyword" ? actRes.keyword : actRes.value).trim().toLowerCase();

    if (action === "subdivide" || action === "sub") {
      const res = subdSubdivideCage(target, 1);
      if (!res.ok) {
        ctx.refuse(t("subd.refuse.editFailed", { why: res.reason }));
        return;
      }
      if (ctx.modify([target], [res.value], "SubD subdivide")) {
        const nextCage = readSubdCage(res.value);
        ctx.echo(t("subd.echo.subdivided", { faces: String(nextCage?.faces.length ?? 0) }));
      }
      return;
    }

    if (action === "crease" || action === "cr") {
      const edgeRes = await ctx.getString({
        prompt: t("subd.prompt.creaseEdge"),
        keywords: ["All"],
        defaultValue: "All",
      });
      if (edgeRes.kind === "cancelled") return;
      const rawEdge = (edgeRes.kind === "keyword" ? edgeRes.keyword : edgeRes.value).trim();

      let edgeA = -1;
      let edgeB = -1;
      if (rawEdge.toLowerCase() !== "all") {
        const parsed = parsePair(rawEdge);
        if (!parsed) {
          ctx.refuse(t("subd.refuse.invalidEdge"));
          return;
        }
        [edgeA, edgeB] = parsed;
      }

      const wRes = await ctx.getValue({
        prompt: t("subd.prompt.creaseWeight"),
        defaultValue: 1,
        validate: (v) =>
          Number.isFinite(v) && v >= 0 && v <= 1 ? null : t("subd.validate.creaseWeight"),
      });
      if (wRes.kind !== "value") return;

      const res = subdSetCrease(target, edgeA, edgeB, wRes.value);
      if (!res.ok) {
        ctx.refuse(t("subd.refuse.editFailed", { why: res.reason }));
        return;
      }
      if (ctx.modify([target], [res.value], "SubD crease")) {
        ctx.echo(t("subd.echo.creased", { weight: String(wRes.value) }));
      }
      return;
    }

    if (action === "move" || action === "m") {
      const idxRes = await ctx.getValue({
        prompt: t("subd.prompt.vertexIndex", { max: String(cage.vertices.length - 1) }),
        defaultValue: 0,
        validate: (v) =>
          Number.isInteger(v) && v >= 0 && v < cage.vertices.length
            ? null
            : t("subd.validate.vertexIndex"),
      });
      if (idxRes.kind !== "value") return;

      const deltaRes = await ctx.getString({
        prompt: t("subd.prompt.moveDelta"),
        defaultValue: "0,0,2",
      });
      if (deltaRes.kind === "cancelled") return;
      const rawDelta = deltaRes.kind === "keyword" ? deltaRes.keyword : deltaRes.value;
      const delta = parseDelta3(rawDelta);
      if (!delta) {
        ctx.refuse(t("subd.refuse.invalidDelta"));
        return;
      }

      const res = subdMoveVertex(target, idxRes.value, {
        x: delta[0],
        y: delta[1],
        z: delta[2],
      });
      if (!res.ok) {
        ctx.refuse(t("subd.refuse.editFailed", { why: res.reason }));
        return;
      }
      if (ctx.modify([target], [res.value], "SubD move")) {
        ctx.echo(t("subd.echo.vertexMoved", { index: String(idxRes.value) }));
      }
      return;
    }

    if (action === "bridge" || action === "br") {
      const pairRes = await ctx.getString({
        prompt: t("subd.prompt.bridgeFaces", { max: String(cage.faces.length - 1) }),
        defaultValue: "0,1",
      });
      if (pairRes.kind === "cancelled") return;
      const rawPair = pairRes.kind === "keyword" ? pairRes.keyword : pairRes.value;
      const pair = parsePair(rawPair);
      if (!pair) {
        ctx.refuse(t("subd.refuse.invalidFacePair"));
        return;
      }

      const segRes = await ctx.getValue({
        prompt: t("subd.prompt.bridgeSegments"),
        defaultValue: 1,
        validate: (v) =>
          Number.isInteger(v) && v >= 1 && v <= 8 ? null : t("subd.validate.bridgeSegments"),
      });
      if (segRes.kind !== "value") return;

      const res = subdBridgeFaces(target, pair[0], pair[1], segRes.value);
      if (!res.ok) {
        ctx.refuse(t("subd.refuse.editFailed", { why: res.reason }));
        return;
      }
      if (ctx.modify([target], [res.value], "SubD bridge")) {
        const nextCage = readSubdCage(res.value);
        ctx.echo(t("subd.echo.bridged", { faces: String(nextCage?.faces.length ?? 0) }));
      }
      return;
    }

    const lvlRes = await ctx.getValue({
      prompt: t("subd.prompt.level"),
      defaultValue: cage.level,
      validate: (v) =>
        Number.isInteger(v) && v >= 0 && v <= 4 ? null : t("subd.validate.level"),
    });
    if (lvlRes.kind !== "value") return;

    const res = subdSetLevel(target, lvlRes.value);
    if (!res.ok) {
      ctx.refuse(t("subd.refuse.editFailed", { why: res.reason }));
      return;
    }
    if (ctx.modify([target], [res.value], "SubD level")) {
      ctx.echo(t("subd.echo.levelSet", { level: String(lvlRes.value) }));
    }
  },
};

/** SUBDTONURBS — convert a Catmull-Clark SubD cage entity into exact NURBS patches. */
export const subdToNurbsCommand: CommandDef = {
  id: "draw3d.subdtonurbs",
  title: "SubD to NURBS",
  aliases: ["subdtonurbs", "tonurbs"],

  async run(ctx) {
    const target = await pickSubdSurface(ctx);
    if (!target) return;

    const res = subdToNurbs(target, target.id, target.layerId, defaultNurbsTol());
    if (!res.ok) {
      ctx.refuse(t("subd.refuse.editFailed", { why: res.reason }));
      return;
    }

    if (ctx.modify([target], [res.value], "SubD to NURBS")) {
      ctx.echo(tPlural("subd.echo.convertedNurbs", res.value.faces.length));
    }
  },
};
