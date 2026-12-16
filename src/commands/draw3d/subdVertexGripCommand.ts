import { t } from "../../i18n/t";
import type { Point3 } from "../../engine/geometry/plane";
import type { SurfaceEntity } from "../../engine/scene/entity";
import { frameFromNormal, type GizmoFrame } from "../../engine/render3d/gizmo";
import { ucsFrame, worldPoint, worldToPlane } from "../../engine/scene/ucs";
import { readSubdCage } from "../../engine/nurbs/subd";
import { subdCageGripData, subdSetVertexWorld } from "../../engine/nurbs/subdCageGrips";
import type { CommandContext, CommandDef } from "../types";
import { setGripGizmo, type GripGizmo } from "./gripGizmo";
import { CONSTRAINT } from "./solidGripCommand";

/**
 * Interactive control-cage vertex grip for a SubD `SurfaceEntity` (unregistered,
 * mirroring `surfaceCvGripCommand`).
 */
export function subdVertexGripCommand(surfaceId: string, vertexIndex: number): CommandDef {
  return {
    id: "grip.subdVertex",
    title: "SubD vertex grip",
    aliases: [],
    async run(ctx: CommandContext) {
      const found = ctx.drawing.get(surfaceId);
      if (!found || found.type !== "surface") return;
      const surface: SurfaceEntity = found;
      const cage = readSubdCage(surface);
      if (!cage) return;

      const data = subdCageGripData(surface);
      const grip = data.grips.find((g) => g.vertexIndex === vertexIndex);
      if (!grip) return;

      const neighborIds = new Set<number>();
      for (const face of cage.faces) {
        for (let i = 0; i < face.length; i++) {
          const a = face[i]!;
          const b = face[(i + 1) % face.length]!;
          if (a === vertexIndex) neighborIds.add(b);
          if (b === vertexIndex) neighborIds.add(a);
        }
      }
      const neighbors: Point3[] = [];
      for (const nid of neighborIds) {
        const ng = data.grips.find((g) => g.vertexIndex === nid);
        if (ng) neighbors.push(ng.at);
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
            prompt: t("subd.prompt.vertexMoveTo", { index: vertexIndex }),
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
          const updated = subdSetVertexWorld(surface, vertexIndex, target);
          if (!updated.ok) {
            ctx.refuse(t("subd.refuse.editFailed", { why: updated.reason }));
            return;
          }
          const changed = ctx.modify([surface], [updated.value], "SUBDEDIT");
          if (changed) {
            ctx.echo(t("subd.echo.vertexMoved", { index: String(vertexIndex) }));
          }
          return;
        }
      } finally {
        setGripGizmo(null);
      }
    },
  };
}
