import { SystemEditCommand } from "../../engine/commands/systemCommands";
import { isNumericKind } from "../../engine/scene/component";
import {
  addReferencePlane,
  defaultOriginPlanes,
  referencePlanesOf,
  removeReferencePlane,
  resolveReferencePlanes,
  type ReferencePlaneRow,
  type Vec3,
} from "../../engine/system/referencePlanes";
import type { SystemDefinition } from "../../engine/system/systemDefinition";
import { findParameter } from "../../engine/system/systemParameters";
import { t, tPlural } from "../../i18n/t";
import { fmtLen } from "../format";
import type { CommandContext, CommandDef } from "../types";

const ORIENTATIONS: Record<string, Vec3> = {
  XY: { x: 0, y: 0, z: 1 },
  XZ: { x: 0, y: 1, z: 0 },
  YZ: { x: 1, y: 0, z: 0 },
};

function listPlanes(ctx: CommandContext, def: SystemDefinition): void {
  const resolved = resolveReferencePlanes(def);
  if (!resolved.length) {
    ctx.echo(t("refplane.echo.none"));
    return;
  }
  for (const p of resolved) {
    const param = p.parameterId ? def.parameters.find((x) => x.id === p.parameterId) : undefined;
    if (param) {
      ctx.echo(
        t("refplane.echo.rowBound", {
          name: p.name,
          nx: String(p.normal.x),
          ny: String(p.normal.y),
          nz: String(p.normal.z),
          offset: fmtLen(p.offset),
          param: param.name.trim() || param.id,
        }),
      );
    } else {
      ctx.echo(
        t("refplane.echo.row", {
          name: p.name,
          nx: String(p.normal.x),
          ny: String(p.normal.y),
          nz: String(p.normal.z),
          offset: fmtLen(p.offset),
        }),
      );
    }
  }
}

/**
 * REFPLANE — create or manage 3D datum and parameter-driven offset reference
 * planes inside a `.amsys` system definition (*System Definition Spec* §4).
 */
export const refPlaneCommand: CommandDef = {
  id: "system.refplane",
  title: "Reference Plane",
  aliases: ["refplane", "rplane"],

  async run(ctx) {
    const def = ctx.drawing.system;
    if (!def) {
      ctx.echo(t("system.refuse.notASystem", { command: "NEWSYSTEM" }), "error");
      return;
    }
    const existing = referencePlanesOf(def);
    listPlanes(ctx, def);

    const actionRes = await ctx.getString({
      prompt: t("refplane.prompt.action"),
      keywords: existing.length ? ["Add", "Origins", "Remove"] : ["Add", "Origins"],
      defaultValue: "Add",
      validate: () => t("refplane.validate.action"),
    });
    if (actionRes.kind === "cancelled") return;
    const action = actionRes.kind === "keyword" ? actionRes.keyword : actionRes.value;

    if (action === "Origins") {
      const takenNames = new Set(existing.map((p) => p.name.trim().toLowerCase()));
      const candidates = defaultOriginPlanes(() => ctx.drawing.nextId()).filter(
        (p) => !takenNames.has(p.name.toLowerCase()),
      );
      if (!candidates.length) {
        ctx.echo(t("refplane.echo.originsAllPresent"));
        return;
      }
      const after: SystemDefinition = {
        ...def,
        framework: {
          ...def.framework,
          reference_planes: [...def.framework.reference_planes, ...candidates],
        },
      };
      ctx.history.execute(new SystemEditCommand(ctx.drawing, def, after, "REFPLANE origins"));
      ctx.echo(
        tPlural("refplane.echo.originsAdded", candidates.length, {
          names: candidates.map((c) => c.name).join(", "),
        }),
      );
      return;
    }

    if (action === "Remove") {
      const pickRes = await ctx.getString({
        prompt: t("refplane.prompt.removeWhich"),
        validate: (v) => {
          const q = v.trim().toLowerCase();
          const match = existing.find(
            (p) => p.id.toLowerCase() === q || p.name.toLowerCase() === q,
          );
          return match ? null : t("refplane.validate.notFound", { text: v.trim() });
        },
      });
      if (pickRes.kind !== "string") return;
      const q = pickRes.value.trim().toLowerCase();
      const target = existing.find((p) => p.id.toLowerCase() === q || p.name.toLowerCase() === q)!;
      const after = removeReferencePlane(def, target.id);
      ctx.history.execute(new SystemEditCommand(ctx.drawing, def, after, `REFPLANE ${target.id}`));
      ctx.echo(t("refplane.echo.removed", { name: target.name }));
      return;
    }

    // Add a reference plane
    const nameRes = await ctx.getString({
      prompt: t("refplane.prompt.name"),
      validate: (v) => {
        const s = v.trim();
        if (!s) return t("refplane.validate.nameEmpty");
        const clash = existing.some((p) => p.name.toLowerCase() === s.toLowerCase());
        return clash ? t("refplane.validate.nameTaken", { name: s }) : null;
      },
    });
    if (nameRes.kind !== "string") return;
    const name = nameRes.value.trim();

    const oriRes = await ctx.getString({
      prompt: t("refplane.prompt.orientation"),
      keywords: ["XY", "XZ", "YZ"],
      defaultValue: "XY",
      validate: () => t("refplane.validate.orientation"),
    });
    if (oriRes.kind === "cancelled") return;
    const oriWord = (oriRes.kind === "keyword" ? oriRes.keyword : oriRes.value).toUpperCase();
    const normal = ORIENTATIONS[oriWord] ?? ORIENTATIONS.XY;

    const offsetRes = await ctx.getValue({
      prompt: t("refplane.prompt.offset"),
      defaultValue: 0,
    });
    if (offsetRes.kind === "cancelled") return;
    const offset = offsetRes.kind === "value" ? offsetRes.value : 0;

    let parameterId: string | undefined;
    const numericParams = def.parameters.filter((p) => {
      if (typeof p.default !== "number") return false;
      return isNumericKind(p.kind as never) || true;
    });
    if (numericParams.length > 0) {
      const paramRes = await ctx.getString({
        prompt: t("refplane.prompt.bindParam"),
        keywords: ["None"],
        defaultValue: "None",
        validate: (v) => {
          const hit = findParameter(def, v);
          if (!hit || typeof hit.default !== "number") {
            return t("refplane.validate.param", { text: v.trim() });
          }
          return null;
        },
      });
      if (paramRes.kind === "cancelled") return;
      if (paramRes.kind === "string") {
        const hit = findParameter(def, paramRes.value);
        if (hit && typeof hit.default === "number") parameterId = hit.id;
      }
    }

    const row: ReferencePlaneRow = {
      id: ctx.drawing.nextId(),
      name,
      origin: { x: 0, y: 0, z: 0 },
      normal,
      offset,
      ...(parameterId ? { parameterId } : {}),
    };
    const after = addReferencePlane(def, row);
    ctx.history.execute(new SystemEditCommand(ctx.drawing, def, after, `REFPLANE ${row.id}`));
    ctx.echo(t("refplane.echo.added", { name, orientation: oriWord, offset: fmtLen(offset) }));
  },
};
