import { v3 } from "@amalgative/geometry-kernel";
import { t } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import type { SurfaceEntity } from "../../engine/scene/entity";
import type { Point3 } from "../../engine/geometry/plane";
import { frameFromNormal, type GizmoFrame } from "../../engine/render3d/gizmo";
import { ucsFrame, worldPoint, worldToPlane } from "../../engine/scene/ucs";
import { defaultNurbsTol } from "../../engine/nurbs/surfaceOps";
import { editNurbsSurfaceControlPoint } from "../../engine/nurbs/brepOps";
import { surfaceCvData } from "../../engine/nurbs/surfaceCvGrips";
import { CONSTRAINT } from "./solidGripCommand";
import { setGripGizmo, type GripGizmo } from "./gripGizmo";

/**
 * A hot control-vertex grip on a NURBS `SurfaceEntity`, run as an interactive
 * command (unregistered, same pattern as `solidGripCommand`).
 */
export function surfaceCvGripCommand(
  surfaceId: string,
  faceIndex: number,
  uIndex: number,
  vIndex: number,
): CommandDef {
  return {
    id: "grip.surfaceCv",
    title: "Surface CV grip",
    aliases: [],
    async run(ctx: CommandContext) {
      const found = ctx.drawing.get(surfaceId);
      if (!found || found.type !== "surface") return;
      const surface: SurfaceEntity = found;
      const data = surfaceCvData(surface);
      const grip = data.grips.find(
        (g) => g.faceIndex === faceIndex && g.uIndex === uIndex && g.vIndex === vIndex,
      );
      if (!grip) return;

      const neighbors: Point3[] = [];
      for (const [du, dv] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ] as const) {
        const nbr = data.grips.find(
          (g) => g.faceIndex === faceIndex && g.uIndex === uIndex + du && g.vIndex === vIndex + dv,
        );
        if (nbr) neighbors.push(nbr.at);
      }

      const ucs = ctx.drawing.ucs.current;
      const uf = ucsFrame(ucs);
      const base = worldToPlane(ucs, grip.at);
      const gizmo: GripGizmo = {
        origin: grip.at,
        faceFrame: frameFromNormal(grip.normal),
        worldFrame: [uf.x, uf.y, uf.z] as GizmoFrame,
        useWorld: false,
        handle: { kind: "axis", axis: 2 },
        kind: "move",
      };
      setGripGizmo(gizmo);
      try {
        for (;;) {
          const res = await ctx.getPoint({
            prompt: t("surface.prompt.cvMoveTo", { u: uIndex, v: vIndex }),
            basePoint: base.point,
            keywords: [CONSTRAINT],
            onPreview: (p, ghost, z) => {
              const cand = worldPoint(ctx.drawing.ucs.current, p, z ?? base.z);
              ghost.line3(grip.at, cand);
              for (const n of neighbors) ghost.line3(n, cand);
            },
          });
          if (res.kind === "keyword" && res.keyword === CONSTRAINT) continue;
          if (res.kind !== "point") return;

          const target = worldPoint(ctx.drawing.ucs.current, res.point, res.z ?? base.z);
          const updated = editNurbsSurfaceControlPoint(
            surface,
            faceIndex,
            uIndex,
            vIndex,
            v3(target.x, target.y, target.z),
            "point",
            defaultNurbsTol(),
          );
          if (!updated.ok) {
            ctx.refuse(t("surface.refuse.buildFailed", { why: updated.reason }));
            return;
          }
          const changed = ctx.modify([surface], [updated.value], "SURFCVEDIT");
          if (changed) {
            ctx.echo(t("surface.echo.cvUpdated", { u: uIndex, v: vIndex }));
          }
          return;
        }
      } finally {
        setGripGizmo(null);
      }
    },
  };
}
