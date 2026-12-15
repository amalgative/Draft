import { surfaceDomain } from "@amalgative/geometry-kernel";
import type { Point3 } from "../geometry/plane";
import type { SurfaceEntity } from "../scene/entity";
import { defaultNurbsTol, safeSurfaceNormalAt } from "./surfaceOps";
import { worldNurbsFaces } from "./brepOps";

export interface SurfaceCvGrip {
  readonly faceIndex: number;
  readonly uIndex: number;
  readonly vIndex: number;
  readonly at: Point3;
  readonly normal: Point3;
}

export interface SurfaceCvData {
  readonly grips: readonly SurfaceCvGrip[];
  readonly edges: readonly [Point3, Point3][];
}

/** Avoid cluttering canvas when a dense loft/sweep has more than 64 CVs. */
export const MAX_CVS_PER_SURFACE = 64;

/**
 * Extract world-space NURBS control vertices and control-polygon edges for a
 * `SurfaceEntity`. Returns empty arrays when faces are missing or too dense.
 */
export function surfaceCvData(entity: SurfaceEntity): SurfaceCvData {
  const tol = defaultNurbsTol();
  const facesRes = worldNurbsFaces(entity, tol);
  if (!facesRes.ok) return { grips: [], edges: [] };

  let total = 0;
  for (const s of facesRes.value) {
    total += s.controls.length * (s.controls[0]?.length ?? 0);
  }
  if (total === 0 || total > MAX_CVS_PER_SURFACE) return { grips: [], edges: [] };

  const grips: SurfaceCvGrip[] = [];
  const edges: [Point3, Point3][] = [];

  for (let fi = 0; fi < facesRes.value.length; fi++) {
    const s = facesRes.value[fi]!;
    const dom = surfaceDomain(s);
    const nu = s.controls.length;
    const nv = s.controls[0]?.length ?? 0;

    for (let i = 0; i < nu; i++) {
      const u = dom.u[0] + (nu > 1 ? i / (nu - 1) : 0.5) * (dom.u[1] - dom.u[0]);
      for (let j = 0; j < nv; j++) {
        const v = dom.v[0] + (nv > 1 ? j / (nv - 1) : 0.5) * (dom.v[1] - dom.v[0]);
        const p = s.controls[i]![j]!;
        const n = safeSurfaceNormalAt(s, u, v, tol);
        const at: Point3 = { x: p.x, y: p.y, z: p.z };
        grips.push({
          faceIndex: fi,
          uIndex: i,
          vIndex: j,
          at,
          normal: { x: n.x, y: n.y, z: n.z },
        });
        if (i + 1 < nu) {
          const pu = s.controls[i + 1]![j]!;
          edges.push([at, { x: pu.x, y: pu.y, z: pu.z }]);
        }
        if (j + 1 < nv) {
          const pv = s.controls[i]![j + 1]!;
          edges.push([at, { x: pv.x, y: pv.y, z: pv.z }]);
        }
      }
    }
  }

  return { grips, edges };
}
