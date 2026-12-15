import { t, tPlural } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import type { Entity, EntityId } from "../../engine/scene/entity";
import type { Point } from "../../engine/geometry/vec";
import type { Constraint2D, DimensionalConstraint, PointRef } from "../../engine/constraints/types";
import { applyConstraintEdit } from "../../engine/commands/constraintCommands";
import { inferAutoConstraints } from "../../engine/constraints/autoConstrain";
import { findParameter, resolvedValues } from "../../engine/system/systemParameters";
import { pickAtPlanePoint, requireSamePlane } from "../planeGuard";
import { pickTolerance } from "../pickTolerance";

const GEO_KEYWORDS = [
  "Coincident",
  "Fix",
  "Horizontal",
  "Vertical",
  "Parallel",
  "Perpendicular",
  "Collinear",
  "Equal",
  "Concentric",
  "Midpoint",
  "Tangent",
  "Symmetric",
  "List",
  "Remove",
  "Clear",
] as const;

const DIM_KEYWORDS = [
  "Distance",
  "Horizontal",
  "Vertical",
  "Angle",
  "Radius",
  "Edit",
  "Label",
  "List",
  "Remove",
] as const;

const DIM_KINDS = new Set<Constraint2D["kind"]>(["distance", "dx", "dy", "angle", "radius"]);

const isDimensional = (c: Constraint2D): c is DimensionalConstraint => DIM_KINDS.has(c.kind);

function nextConstraintId(prefix: "gc" | "dc", existing: readonly Constraint2D[]): string {
  const used = new Set(existing.map((c) => c.id));
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

function nearestPointRef(entity: Entity, pt: Point): PointRef | null {
  switch (entity.type) {
    case "line": {
      const da = Math.hypot(entity.a.x - pt.x, entity.a.y - pt.y);
      const db = Math.hypot(entity.b.x - pt.x, entity.b.y - pt.y);
      return { entityId: entity.id, part: da <= db ? "start" : "end" };
    }
    case "circle":
    case "arc":
    case "ellipse":
      return { entityId: entity.id, part: "center" };
    case "point":
      return { entityId: entity.id, part: "position" };
    case "polyline": {
      if (entity.vertices.length === 0) return null;
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < entity.vertices.length; i++) {
        const v = entity.vertices[i]!;
        const d = Math.hypot(v.x - pt.x, v.y - pt.y);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      return { entityId: entity.id, part: "vertex", index: best };
    }
    default:
      return null;
  }
}

function resolvePointCoords(ctx: CommandContext, ref: PointRef): Point | null {
  const e = ctx.drawing.get(ref.entityId);
  if (!e) return null;
  if (e.type === "line") {
    if (ref.part === "start") return e.a;
    if (ref.part === "end") return e.b;
  } else if (e.type === "point" && ref.part === "position") {
    return e.at;
  } else if ((e.type === "circle" || e.type === "arc" || e.type === "ellipse") && ref.part === "center") {
    return e.center;
  } else if (e.type === "polyline" && ref.part === "vertex") {
    return e.vertices[ref.index] ?? null;
  }
  return null;
}

function findCenterNear(ctx: CommandContext, pt: Point, tol: number): Entity | null {
  for (const e of ctx.drawing.modelSpace().all()) {
    if (!ctx.drawing.selectable(e)) continue;
    if (e.type === "circle" || e.type === "arc" || e.type === "ellipse") {
      if (Math.hypot(e.center.x - pt.x, e.center.y - pt.y) <= tol) return e;
    } else if (e.type === "point") {
      if (Math.hypot(e.at.x - pt.x, e.at.y - pt.y) <= tol) return e;
    }
  }
  return null;
}

async function pickEntityAtPoint(
  ctx: CommandContext,
  prompt: string,
  acceptCenter = false,
): Promise<{ entity: Entity; at: Point } | null> {
  const tol = pickTolerance(ctx);
  const res = await ctx.getPoint({ prompt });
  if (res.kind !== "point") return null;
  const hit = pickAtPlanePoint(ctx, res.point, tol) ?? (acceptCenter ? findCenterNear(ctx, res.point, tol) : null);
  if (!hit) {
    ctx.echo(t("echo.nothingThere"));
    return null;
  }
  if (!ctx.drawing.selectable(hit)) {
    ctx.echo(t("echo.lockedLayer"));
    return null;
  }
  if (!requireSamePlane(ctx, [hit])) return null;
  return { entity: hit, at: res.point };
}

async function pickPointRef(ctx: CommandContext, prompt: string): Promise<PointRef | null> {
  const picked = await pickEntityAtPoint(ctx, prompt, true);
  if (!picked) return null;
  const ref = nearestPointRef(picked.entity, picked.at);
  if (!ref) {
    ctx.echo(t("constraint.refuse.unsupportedEntity"), "error");
    return null;
  }
  return ref;
}

async function pickLine(ctx: CommandContext, prompt: string): Promise<EntityId | null> {
  const picked = await pickEntityAtPoint(ctx, prompt);
  if (!picked) return null;
  if (picked.entity.type !== "line") {
    ctx.echo(t("constraint.refuse.requiresLine"), "error");
    return null;
  }
  return picked.entity.id;
}

async function pickCurveForConcentric(ctx: CommandContext, prompt: string): Promise<EntityId | null> {
  const picked = await pickEntityAtPoint(ctx, prompt, true);
  if (!picked) return null;
  const kind = picked.entity.type;
  if (kind !== "circle" && kind !== "arc" && kind !== "ellipse") {
    ctx.echo(t("constraint.refuse.requiresConcentric"), "error");
    return null;
  }
  return picked.entity.id;
}

async function pickCurveForEqualOrTangent(ctx: CommandContext, prompt: string): Promise<Entity | null> {
  const picked = await pickEntityAtPoint(ctx, prompt);
  if (!picked) return null;
  const kind = picked.entity.type;
  if (kind !== "line" && kind !== "circle" && kind !== "arc") {
    ctx.echo(t("constraint.refuse.unsupportedEntity"), "error");
    return null;
  }
  return picked.entity;
}

function commitConstraints(
  ctx: CommandContext,
  next: readonly Constraint2D[],
  label: string,
  addedId?: string,
): boolean {
  const res = applyConstraintEdit(ctx.drawing, next, label);
  if (!res.ok) {
    ctx.refuse(t(res.refusal.key, res.refusal.params));
    return false;
  }
  ctx.history.execute(res.command);
  if (addedId) {
    ctx.echo(
      t("constraint.echo.applied", {
        id: addedId,
        count: next.length,
        dof: res.solve.diagnostics.dof,
      }),
    );
  }
  return true;
}

function echoConstraintList(ctx: CommandContext): void {
  const list = ctx.drawing.constraints();
  if (list.length === 0) {
    ctx.echo(t("constraint.echo.none"));
    return;
  }
  const solved = ctx.drawing.solveConstraintsNow();
  ctx.echo(
    tPlural("constraint.echo.summary", list.length, {
      dof: solved.diagnostics.dof,
    }),
  );
  for (const c of list) {
    if (!isDimensional(c)) {
      ctx.echo(t("constraint.echo.geoRow", { id: c.id, kind: c.kind }));
      continue;
    }
    const value = c.kind === "angle" ? ((c.value * 180) / Math.PI).toFixed(2) : c.value.toFixed(4);
    if (c.parameterId) {
      ctx.echo(t("constraint.echo.dimParamRow", { id: c.id, kind: c.kind, value, param: c.parameterId }));
    } else {
      ctx.echo(t("constraint.echo.dimRow", { id: c.id, kind: c.kind, value }));
    }
  }
}

async function removeConstraintById(ctx: CommandContext, label: string): Promise<void> {
  const list = ctx.drawing.constraints();
  if (list.length === 0) {
    ctx.echo(t("constraint.echo.none"));
    return;
  }
  const res = await ctx.getString({
    prompt: t("constraint.prompt.removeId"),
    defaultValue: list[list.length - 1]!.id,
    validate: (raw) => (list.some((c) => c.id === raw.trim()) ? null : t("constraint.validate.notFound")),
  });
  if (res.kind !== "string") return;
  const targetId = res.value.trim();
  const next = list.filter((c) => c.id !== targetId);
  if (commitConstraints(ctx, next, label)) {
    ctx.echo(t("constraint.echo.removed", { id: targetId }));
  }
}

type GeoCreationMode = Exclude<(typeof GEO_KEYWORDS)[number], "List" | "Remove" | "Clear">;
type DimCreationMode = Exclude<(typeof DIM_KEYWORDS)[number], "List" | "Remove" | "Edit" | "Label">;

async function runGeoMode(ctx: CommandContext, mode: GeoCreationMode): Promise<void> {
  const existing = ctx.drawing.constraints();
  const id = nextConstraintId("gc", existing);
  let created: Constraint2D | null = null;

  switch (mode) {
    case "Coincident": {
      const a = await pickPointRef(ctx, t("constraint.prompt.firstPoint"));
      if (!a) return;
      const b = await pickPointRef(ctx, t("constraint.prompt.secondPoint"));
      if (!b) return;
      created = { id, kind: "coincident", a, b };
      break;
    }
    case "Fix": {
      const point = await pickPointRef(ctx, t("constraint.prompt.point"));
      if (!point) return;
      const coords = resolvePointCoords(ctx, point);
      if (!coords) return;
      created = { id, kind: "fix", point, x: coords.x, y: coords.y };
      break;
    }
    case "Horizontal": {
      const a = await pickPointRef(ctx, t("constraint.prompt.firstPoint"));
      if (!a) return;
      const b = await pickPointRef(ctx, t("constraint.prompt.secondPoint"));
      if (!b) return;
      created = { id, kind: "horizontal", a, b };
      break;
    }
    case "Vertical": {
      const a = await pickPointRef(ctx, t("constraint.prompt.firstPoint"));
      if (!a) return;
      const b = await pickPointRef(ctx, t("constraint.prompt.secondPoint"));
      if (!b) return;
      created = { id, kind: "vertical", a, b };
      break;
    }
    case "Parallel": {
      const lineA = await pickLine(ctx, t("constraint.prompt.firstLine"));
      if (!lineA) return;
      const lineB = await pickLine(ctx, t("constraint.prompt.secondLine"));
      if (!lineB) return;
      created = { id, kind: "parallel", lineA, lineB };
      break;
    }
    case "Perpendicular": {
      const lineA = await pickLine(ctx, t("constraint.prompt.firstLine"));
      if (!lineA) return;
      const lineB = await pickLine(ctx, t("constraint.prompt.secondLine"));
      if (!lineB) return;
      created = { id, kind: "perpendicular", lineA, lineB };
      break;
    }
    case "Collinear": {
      const point = await pickPointRef(ctx, t("constraint.prompt.point"));
      if (!point) return;
      const line = await pickLine(ctx, t("constraint.prompt.line"));
      if (!line) return;
      created = { id, kind: "collinear", point, line };
      break;
    }
    case "Equal": {
      const a = await pickCurveForEqualOrTangent(ctx, t("constraint.prompt.firstObject"));
      if (!a) return;
      const b = await pickCurveForEqualOrTangent(ctx, t("constraint.prompt.secondObject"));
      if (!b) return;
      created = { id, kind: "equal", a: a.id, b: b.id };
      break;
    }
    case "Concentric": {
      const a = await pickCurveForConcentric(ctx, t("constraint.prompt.firstObject"));
      if (!a) return;
      const b = await pickCurveForConcentric(ctx, t("constraint.prompt.secondObject"));
      if (!b) return;
      created = { id, kind: "concentric", a, b };
      break;
    }
    case "Midpoint": {
      const point = await pickPointRef(ctx, t("constraint.prompt.point"));
      if (!point) return;
      const a = await pickPointRef(ctx, t("constraint.prompt.firstPoint"));
      if (!a) return;
      const b = await pickPointRef(ctx, t("constraint.prompt.secondPoint"));
      if (!b) return;
      created = { id, kind: "midpoint", point, a, b };
      break;
    }
    case "Tangent": {
      const a = await pickCurveForEqualOrTangent(ctx, t("constraint.prompt.firstObject"));
      if (!a) return;
      const b = await pickCurveForEqualOrTangent(ctx, t("constraint.prompt.secondObject"));
      if (!b) return;
      created = { id, kind: "tangent", a: a.id, b: b.id };
      break;
    }
    case "Symmetric": {
      const a = await pickPointRef(ctx, t("constraint.prompt.firstPoint"));
      if (!a) return;
      const b = await pickPointRef(ctx, t("constraint.prompt.secondPoint"));
      if (!b) return;
      const axisLine = await pickLine(ctx, t("constraint.prompt.symmetryAxis"));
      if (!axisLine) return;
      created = { id, kind: "symmetric", a, b, axisLine };
      break;
    }
  }

  if (!created) return;
  commitConstraints(ctx, [...existing, created], `GEOCONSTRAINT ${mode}`, id);
}

/** GEOCONSTRAINT — apply, inspect, or remove 2D geometric constraints. */
export const geoConstraintCommand: CommandDef = {
  id: "modify.geoconstraint",
  title: "Geometric Constraint",
  aliases: ["geoconstraint", "gc", "constraint"],

  async run(ctx) {
    const modeRes = await ctx.getString({
      prompt: t("constraint.prompt.geoMode"),
      keywords: [...GEO_KEYWORDS],
      defaultValue: "Coincident",
      validate: () => t("constraint.validate.geoMode"),
    });
    if (modeRes.kind === "cancelled") return;
    const mode = modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value;

    const existing = ctx.drawing.constraints();

    if (mode === "List") {
      echoConstraintList(ctx);
      return;
    }
    if (mode === "Remove") {
      await removeConstraintById(ctx, "GEOCONSTRAINT Remove");
      return;
    }
    if (mode === "Clear") {
      if (existing.length === 0) {
        ctx.echo(t("constraint.echo.none"));
        return;
      }
      if (commitConstraints(ctx, [], "GEOCONSTRAINT Clear")) {
        ctx.echo(t("constraint.echo.cleared"));
      }
      return;
    }

    await runGeoMode(ctx, mode as GeoCreationMode);
  },
};

async function runDimMode(ctx: CommandContext, mode: DimCreationMode): Promise<void> {
  const existing = ctx.drawing.constraints();
  const id = nextConstraintId("dc", existing);
  let created: Constraint2D | null = null;

  switch (mode) {
    case "Distance": {
      const a = await pickPointRef(ctx, t("constraint.prompt.firstPoint"));
      if (!a) return;
      const b = await pickPointRef(ctx, t("constraint.prompt.secondPoint"));
      if (!b) return;
      const pa = resolvePointCoords(ctx, a);
      const pb = resolvePointCoords(ctx, b);
      if (!pa || !pb) return;
      const current = Math.hypot(pb.x - pa.x, pb.y - pa.y);
      const valRes = await ctx.getValue({
        prompt: t("constraint.prompt.dimValue", { current: Number(current.toFixed(4)) }),
        defaultValue: current,
        validate: (v) => (v > 0 ? null : t("constraint.validate.positive")),
      });
      if (valRes.kind !== "value") return;
      created = { id, kind: "distance", a, b, value: valRes.value };
      break;
    }
    case "Horizontal": {
      const a = await pickPointRef(ctx, t("constraint.prompt.firstPoint"));
      if (!a) return;
      const b = await pickPointRef(ctx, t("constraint.prompt.secondPoint"));
      if (!b) return;
      const pa = resolvePointCoords(ctx, a);
      const pb = resolvePointCoords(ctx, b);
      if (!pa || !pb) return;
      const current = pb.x - pa.x;
      const valRes = await ctx.getValue({
        prompt: t("constraint.prompt.dimValue", { current: Number(current.toFixed(4)) }),
        defaultValue: current,
        validate: (v) => (Number.isFinite(v) ? null : t("constraint.validate.finite")),
      });
      if (valRes.kind !== "value") return;
      created = { id, kind: "dx", a, b, value: valRes.value };
      break;
    }
    case "Vertical": {
      const a = await pickPointRef(ctx, t("constraint.prompt.firstPoint"));
      if (!a) return;
      const b = await pickPointRef(ctx, t("constraint.prompt.secondPoint"));
      if (!b) return;
      const pa = resolvePointCoords(ctx, a);
      const pb = resolvePointCoords(ctx, b);
      if (!pa || !pb) return;
      const current = pb.y - pa.y;
      const valRes = await ctx.getValue({
        prompt: t("constraint.prompt.dimValue", { current: Number(current.toFixed(4)) }),
        defaultValue: current,
        validate: (v) => (Number.isFinite(v) ? null : t("constraint.validate.finite")),
      });
      if (valRes.kind !== "value") return;
      created = { id, kind: "dy", a, b, value: valRes.value };
      break;
    }
    case "Angle": {
      const lineA = await pickLine(ctx, t("constraint.prompt.firstLine"));
      if (!lineA) return;
      const lineB = await pickLine(ctx, t("constraint.prompt.secondLine"));
      if (!lineB) return;
      const ea = ctx.drawing.get(lineA);
      const eb = ctx.drawing.get(lineB);
      if (!ea || ea.type !== "line" || !eb || eb.type !== "line") return;
      const aa = Math.atan2(ea.b.y - ea.a.y, ea.b.x - ea.a.x);
      const ab = Math.atan2(eb.b.y - eb.a.y, eb.b.x - eb.a.x);
      let diff = ab - aa;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff <= -Math.PI) diff += 2 * Math.PI;
      const currentDeg = (diff * 180) / Math.PI;
      const valRes = await ctx.getValue({
        prompt: t("constraint.prompt.angleValue", { current: Number(currentDeg.toFixed(2)) }),
        defaultValue: currentDeg,
        validate: (v) => (Number.isFinite(v) ? null : t("constraint.validate.finite")),
      });
      if (valRes.kind !== "value") return;
      created = { id, kind: "angle", lineA, lineB, value: (valRes.value * Math.PI) / 180 };
      break;
    }
    case "Radius": {
      const picked = await pickEntityAtPoint(ctx, t("constraint.prompt.radiusObject"), true);
      if (!picked) return;
      if (picked.entity.type !== "circle" && picked.entity.type !== "arc") {
        ctx.echo(t("constraint.refuse.requiresCircleOrArc"), "error");
        return;
      }
      const current = picked.entity.radius;
      const valRes = await ctx.getValue({
        prompt: t("constraint.prompt.dimValue", { current: Number(current.toFixed(4)) }),
        defaultValue: current,
        validate: (v) => (v > 0 ? null : t("constraint.validate.positive")),
      });
      if (valRes.kind !== "value") return;
      created = { id, kind: "radius", entityId: picked.entity.id, value: valRes.value };
      break;
    }
  }

  if (!created) return;
  commitConstraints(ctx, [...existing, created], `DIMCONSTRAINT ${mode}`, id);
}

/** DIMCONSTRAINT — apply, edit, parameter-label, inspect, or remove 2D dimensional constraints. */
export const dimConstraintCommand: CommandDef = {
  id: "modify.dimconstraint",
  title: "Dimensional Constraint",
  aliases: ["dimconstraint", "dc"],

  async run(ctx) {
    const modeRes = await ctx.getString({
      prompt: t("constraint.prompt.dimMode"),
      keywords: [...DIM_KEYWORDS],
      defaultValue: "Distance",
      validate: () => t("constraint.validate.dimMode"),
    });
    if (modeRes.kind === "cancelled") return;
    const mode = modeRes.kind === "keyword" ? modeRes.keyword : modeRes.value;

    const existing = ctx.drawing.constraints();

    if (mode === "List") {
      echoConstraintList(ctx);
      return;
    }
    if (mode === "Remove") {
      await removeConstraintById(ctx, "DIMCONSTRAINT Remove");
      return;
    }

    if (mode === "Edit") {
      const dims = existing.filter(isDimensional);
      if (dims.length === 0) {
        ctx.echo(t("constraint.echo.none"));
        return;
      }
      const idRes = await ctx.getString({
        prompt: t("constraint.prompt.editId"),
        defaultValue: dims[dims.length - 1]!.id,
        validate: (raw) =>
          dims.some((c) => c.id === raw.trim()) ? null : t("constraint.validate.notFound"),
      });
      if (idRes.kind !== "string") return;
      const targetId = idRes.value.trim();
      const target = dims.find((c) => c.id === targetId)!;
      const currentDisplay = target.kind === "angle" ? (target.value * 180) / Math.PI : target.value;
      const valRes = await ctx.getValue({
        prompt:
          target.kind === "angle"
            ? t("constraint.prompt.angleValue", { current: Number(currentDisplay.toFixed(2)) })
            : t("constraint.prompt.dimValue", { current: Number(currentDisplay.toFixed(4)) }),
        defaultValue: currentDisplay,
        validate: (v) =>
          target.kind === "distance" || target.kind === "radius"
            ? v > 0
              ? null
              : t("constraint.validate.positive")
            : Number.isFinite(v)
              ? null
              : t("constraint.validate.finite"),
      });
      if (valRes.kind !== "value") return;
      const nextVal = target.kind === "angle" ? (valRes.value * Math.PI) / 180 : valRes.value;
      const next = existing.map((c) => {
        if (c.id !== targetId || !isDimensional(c)) return c;
        const { parameterId: _cleared, ...rest } = c;
        return { ...rest, value: nextVal };
      });
      commitConstraints(ctx, next, "DIMCONSTRAINT Edit", targetId);
      return;
    }

    if (mode === "Label") {
      const def = ctx.drawing.system;
      if (!def) {
        ctx.refuse(t("system.refuse.notASystem", { command: "NEWSYSTEM" }));
        return;
      }
      const dims = existing.filter(isDimensional);
      if (dims.length === 0) {
        ctx.echo(t("constraint.echo.none"));
        return;
      }
      const idRes = await ctx.getString({
        prompt: t("constraint.prompt.labelId"),
        defaultValue: dims[dims.length - 1]!.id,
        validate: (raw) =>
          dims.some((c) => c.id === raw.trim()) ? null : t("constraint.validate.notFound"),
      });
      if (idRes.kind !== "string") return;
      const targetId = idRes.value.trim();
      const values = resolvedValues(def);
      const paramRes = await ctx.getString({
        prompt: t("constraint.prompt.labelParameter"),
        keywords: ["None"],
        validate: (raw) => {
          const p = findParameter(def, raw.trim());
          if (!p) return t("constraint.validate.unknownParameter");
          if (typeof values[p.id] !== "number") return t("constraint.validate.numericParameter");
          return null;
        },
      });
      if (paramRes.kind === "cancelled") return;
      if (paramRes.kind === "keyword" && paramRes.keyword === "None") {
        const next = existing.map((c) => {
          if (c.id !== targetId || !isDimensional(c)) return c;
          const { parameterId: _removed, ...rest } = c;
          return rest;
        });
        commitConstraints(ctx, next, "DIMCONSTRAINT Unlabel", targetId);
        return;
      }
      if (paramRes.kind !== "string") return;
      const param = findParameter(def, paramRes.value.trim())!;
      const next = existing.map((c) =>
        c.id === targetId && isDimensional(c) ? { ...c, parameterId: param.id } : c,
      );
      if (commitConstraints(ctx, next, "DIMCONSTRAINT Label", targetId)) {
        ctx.echo(t("constraint.echo.labelled", { id: targetId, name: param.name }));
      }
      return;
    }

    await runDimMode(ctx, mode as DimCreationMode);
  },
};

function directGeoCommand(
  id: string,
  title: string,
  aliases: readonly string[],
  mode: GeoCreationMode,
): CommandDef {
  return {
    id,
    title,
    aliases,
    run: (ctx) => runGeoMode(ctx, mode),
  };
}

function directDimCommand(
  id: string,
  title: string,
  aliases: readonly string[],
  mode: DimCreationMode,
): CommandDef {
  return {
    id,
    title,
    aliases,
    run: (ctx) => runDimMode(ctx, mode),
  };
}

export const gcCoincidentCommand = directGeoCommand(
  "modify.gccoincident",
  "Coincident",
  ["gccoincident", "coincident"],
  "Coincident",
);
export const gcHorizontalCommand = directGeoCommand(
  "modify.gchorizontal",
  "Horizontal",
  ["gchorizontal", "gchoriz"],
  "Horizontal",
);
export const gcVerticalCommand = directGeoCommand(
  "modify.gcvertical",
  "Vertical",
  ["gcvertical", "gcvert"],
  "Vertical",
);
export const gcPerpendicularCommand = directGeoCommand(
  "modify.gcperpendicular",
  "Perpendicular",
  ["gcperpendicular", "gcperp"],
  "Perpendicular",
);
export const gcParallelCommand = directGeoCommand(
  "modify.gcparallel",
  "Parallel",
  ["gcparallel", "gcpar"],
  "Parallel",
);
export const gcTangentCommand = directGeoCommand(
  "modify.gctangent",
  "Tangent",
  ["gctangent", "gctan"],
  "Tangent",
);
export const gcEqualCommand = directGeoCommand(
  "modify.gcequal",
  "Equal",
  ["gcequal", "gceq"],
  "Equal",
);
export const gcFixCommand = directGeoCommand(
  "modify.gcfix",
  "Fix",
  ["gcfix"],
  "Fix",
);
export const dcDistanceCommand = directDimCommand(
  "modify.dcdistance",
  "Distance Constraint",
  ["dcdistance", "dcaligned"],
  "Distance",
);
export const dcRadiusCommand = directDimCommand(
  "modify.dcradius",
  "Radius Constraint",
  ["dcradius", "dcrad"],
  "Radius",
);
export const dcAngleCommand = directDimCommand(
  "modify.dcangle",
  "Angle Constraint",
  ["dcangle", "dcang"],
  "Angle",
);

const AUTOCONSTRAIN_TYPES = new Set<Entity["type"]>([
  "line",
  "circle",
  "arc",
  "ellipse",
  "point",
  "polyline",
]);

/** AUTOCONSTRAIN — infer coincident, concentric, ortho, parallel, and perpendicular constraints. */
export const autoConstrainCommand: CommandDef = {
  id: "modify.autoconstrain",
  title: "Auto Constrain",
  aliases: ["autoconstrain", "aconstrain"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("constraint.prompt.autoSelect"),
      useExisting: true,
    });
    if (sel.kind !== "selection") return;

    const candidates: Entity[] = [];
    for (const id of sel.ids) {
      const e = ctx.drawing.get(id);
      if (e && AUTOCONSTRAIN_TYPES.has(e.type)) candidates.push(e);
    }
    if (candidates.length === 0) {
      ctx.refuse(t("constraint.refuse.unsupportedEntity"));
      return;
    }

    const existing = ctx.drawing.constraints();
    const added = inferAutoConstraints(candidates, existing, (id) => ctx.drawing.get(id));
    if (added.length === 0) {
      ctx.echo(t("constraint.echo.autoNone"));
      return;
    }

    const res = applyConstraintEdit(ctx.drawing, [...existing, ...added], "AUTOCONSTRAIN");
    if (!res.ok) {
      ctx.refuse(t(res.refusal.key, res.refusal.params));
      return;
    }
    ctx.history.execute(res.command);
    ctx.echo(
      tPlural("constraint.echo.autoAdded", added.length, {
        dof: res.solve.diagnostics.dof,
      }),
    );
  },
};
