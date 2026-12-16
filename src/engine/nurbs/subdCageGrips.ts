import type { Point3 } from "../geometry/plane";
import type { SurfaceEntity } from "../scene/entity";
import { applyTilt, type Quaternion } from "../scene/solid";
import { surfaceWorldLoops, type SurfacePlacement } from "../scene/surface";
import { readSubdCage, subdEdgeKey, subdMoveVertex } from "./subd";
import type { NurbsResult } from "./surfaceOps";

export interface SubdCageGrip {
  readonly vertexIndex: number;
  readonly at: Point3;
  readonly normal: Point3;
}

export interface SubdCageEdge {
  readonly a: Point3;
  readonly b: Point3;
  readonly crease: number;
}

export interface SubdCageGripData {
  readonly grips: readonly SubdCageGrip[];
  readonly edges: readonly SubdCageEdge[];
}

/** Cap interactive SubD cage handles on dense cages so View3D stays responsive. */
export const MAX_SUBD_GRIP_VERTS = 128;

/** Inverse of `surfaceWorldLoops`: convert a world-space point back into a surface's local frame. */
export function worldPointToSurfaceLocal(placement: SurfacePlacement, world: Point3): Point3 {
  const z0 = placement.elevation ?? 0;
  let untilted = world;
  if (placement.tilt) {
    const q = placement.tilt;
    const norm2 = q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w || 1;
    const qInv: Quaternion = {
      x: -q.x / norm2,
      y: -q.y / norm2,
      z: -q.z / norm2,
      w: q.w / norm2,
    };
    untilted = applyTilt([[world]], placement.at, z0, qInv)[0]![0]!;
  }
  const dx = untilted.x - placement.at.x;
  const dy = untilted.y - placement.at.y;
  const dz = untilted.z - z0;
  const cos = Math.cos(-placement.rotation);
  const sin = Math.sin(-placement.rotation);
  return {
    x: dx * cos - dy * sin,
    y: dx * sin + dy * cos,
    z: dz,
  };
}

/**
 * Extract world-space SubD control-cage vertex grips and unique control-cage
 * edges (carrying crease weights) for a SubD `SurfaceEntity`.
 */
export function subdCageGripData(entity: SurfaceEntity): SubdCageGripData {
  const cage = readSubdCage(entity);
  if (!cage || cage.vertices.length === 0 || cage.vertices.length > MAX_SUBD_GRIP_VERTS) {
    return { grips: [], edges: [] };
  }

  const localVerts: Point3[] = cage.vertices.map((p) => ({ x: p[0], y: p[1], z: p[2] }));
  const worldVerts = surfaceWorldLoops(entity, [localVerts])[0]!;

  const accumNormals: { x: number; y: number; z: number }[] = worldVerts.map(() => ({
    x: 0,
    y: 0,
    z: 0,
  }));
  const seenEdges = new Set<string>();
  const edges: SubdCageEdge[] = [];

  for (const face of cage.faces) {
    if (face.length >= 3) {
      const p0 = worldVerts[face[0]!]!;
      const p1 = worldVerts[face[1]!]!;
      const p2 = worldVerts[face[2]!]!;
      const ux = p1.x - p0.x;
      const uy = p1.y - p0.y;
      const uz = p1.z - p0.z;
      const vx = p2.x - p0.x;
      const vy = p2.y - p0.y;
      const vz = p2.z - p0.z;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      for (const vi of face) {
        const acc = accumNormals[vi];
        if (acc) {
          acc.x += nx;
          acc.y += ny;
          acc.z += nz;
        }
      }
    }
    for (let i = 0; i < face.length; i++) {
      const ia = face[i]!;
      const ib = face[(i + 1) % face.length]!;
      const key = subdEdgeKey(ia, ib);
      if (seenEdges.has(key)) continue;
      seenEdges.add(key);
      edges.push({
        a: worldVerts[ia]!,
        b: worldVerts[ib]!,
        crease: cage.creases[key] ?? 0,
      });
    }
  }

  const grips: SubdCageGrip[] = worldVerts.map((at, vertexIndex) => {
    const acc = accumNormals[vertexIndex]!;
    const len = Math.hypot(acc.x, acc.y, acc.z);
    const normal: Point3 =
      len > 1e-9 ? { x: acc.x / len, y: acc.y / len, z: acc.z / len } : { x: 0, y: 0, z: 1 };
    return { vertexIndex, at, normal };
  });

  return { grips, edges };
}

/** Move a SubD control-cage vertex to a target coordinate in world space. */
export function subdSetVertexWorld(
  entity: SurfaceEntity,
  vertexIndex: number,
  worldTarget: Point3,
): NurbsResult<SurfaceEntity> {
  const cage = readSubdCage(entity);
  if (!cage) return { ok: false, reason: "entity is not a SubD surface" };
  if (!Number.isInteger(vertexIndex) || vertexIndex < 0 || vertexIndex >= cage.vertices.length) {
    return { ok: false, reason: "vertex index out of range" };
  }
  const localTarget = worldPointToSurfaceLocal(entity, worldTarget);
  const cur = cage.vertices[vertexIndex]!;
  return subdMoveVertex(entity, vertexIndex, {
    x: localTarget.x - cur[0],
    y: localTarget.y - cur[1],
    z: localTarget.z - cur[2],
  });
}
