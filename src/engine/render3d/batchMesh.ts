/**
 * Pure 3D batching & instancing helpers (no DOM / Three.js runtime required).
 * Scales tessellation tolerance on large scenes and packs repeated identical
 * primitive solids into column-major 4×4 transform buffers for `InstancedMesh`.
 */

import type { BlockRefEntity, Entity, SolidEntity } from "../scene/entity";
import type { BlockDefinition } from "../scene/block";

export interface InstancedBlockRefGroup {
  readonly definitionId: string;
  readonly prototypeEntities: readonly Entity[];
  readonly instances: readonly BlockRefEntity[];
  readonly matrices: Float32Array;
}

export interface InstancedBlockRefPartition {
  readonly instanced: InstancedBlockRefGroup[];
  readonly remainder: Entity[];
}

export interface InstancedSolidGroup {
  readonly key: string;
  readonly prototype: SolidEntity;
  readonly instances: readonly SolidEntity[];
  readonly matrices: Float32Array;
}

export interface InstancedPartition {
  readonly instanced: InstancedSolidGroup[];
  readonly remainder: Entity[];
}

export function adaptiveTessellationTolerance(
  entityCount: number,
  baseTolerance: number,
  lowPower = false,
): number {
  const mult = lowPower ? 2 : 1;
  if (entityCount > 5000) return baseTolerance * 4 * mult;
  if (entityCount > 1000) return baseTolerance * 2 * mult;
  if (entityCount > 250 && lowPower) return baseTolerance * 1.5 * mult;
  return baseTolerance * mult;
}

export interface MergeableFaceMesh {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly colors: Float32Array;
  readonly triangleCount: number;
}

/**
 * Merge multiple static `FaceMesh` buffers sharing a material into one contiguous
 * Float32Array geometry to collapse WebGL draw calls on large BIM/3D models.
 */
export function mergeFaceMeshes(meshes: readonly MergeableFaceMesh[]): MergeableFaceMesh | null {
  let totalFloats = 0;
  let totalTris = 0;
  for (let i = 0; i < meshes.length; i++) {
    const m = meshes[i]!;
    if (m.triangleCount === 0) continue;
    totalFloats += m.positions.length;
    totalTris += m.triangleCount;
  }
  if (totalTris === 0) return null;
  if (meshes.length === 1) return meshes[0]!;
  const positions = new Float32Array(totalFloats);
  const normals = new Float32Array(totalFloats);
  const colors = new Float32Array(totalFloats);
  let off = 0;
  for (let i = 0; i < meshes.length; i++) {
    const m = meshes[i]!;
    if (m.triangleCount === 0) continue;
    positions.set(m.positions, off);
    normals.set(m.normals, off);
    colors.set(m.colors, off);
    off += m.positions.length;
  }
  return { positions, normals, colors, triangleCount: totalTris };
}

function solidFingerprint(s: SolidEntity): string | null {
  const p = s.primitive;
  // Skip complex B-rep / custom / CSG solids that rarely repeat identically
  if (
    p.kind === "imported" ||
    p.kind === "sweep" ||
    p.kind === "loft" ||
    p.kind === "boolean" ||
    p.kind === "fillet" ||
    p.kind === "chamfer"
  ) {
    return null;
  }
  let shapeKey: string;
  if (p.kind === "extrusion") {
    const loopKey = p.loop
      .map((pt) => `${pt.x.toFixed(2)},${pt.y.toFixed(2)}`)
      .join(";");
    shapeKey = `ext:${p.height.toFixed(2)}:${loopKey}`;
  } else {
    shapeKey = JSON.stringify(p);
  }
  return [
    shapeKey,
    s.layerId,
    s.material ?? "",
    s.color ?? "",
    s.transparency ?? 0,
  ].join("|");
}

function writeSolidMatrix(out: Float32Array, offset: number, s: SolidEntity): void {
  const rz = s.rotation || 0;
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);

  // Compose optional tilt quaternion after Z-rotation: M = T * Q_tilt * Rz
  const q = s.tilt;
  if (q) {
    const { x, y, z, w } = q;
    const x2 = x + x;
    const y2 = y + y;
    const z2 = z + z;
    const xx = x * x2;
    const xy = x * y2;
    const xz = x * z2;
    const yy = y * y2;
    const yz = y * z2;
    const zz = z * z2;
    const wx = w * x2;
    const wy = w * y2;
    const wz = w * z2;

    const r00 = 1 - (yy + zz);
    const r01 = xy - wz;
    const r02 = xz + wy;
    const r10 = xy + wz;
    const r11 = 1 - (xx + zz);
    const r12 = yz - wx;
    const r20 = xz - wy;
    const r21 = yz + wx;
    const r22 = 1 - (xx + yy);

    // Column-major: (Q * Rz)
    out[offset + 0] = r00 * cz + r01 * sz;
    out[offset + 1] = r10 * cz + r11 * sz;
    out[offset + 2] = r20 * cz + r21 * sz;
    out[offset + 3] = 0;

    out[offset + 4] = -r00 * sz + r01 * cz;
    out[offset + 5] = -r10 * sz + r11 * cz;
    out[offset + 6] = -r20 * sz + r21 * cz;
    out[offset + 7] = 0;

    out[offset + 8] = r02;
    out[offset + 9] = r12;
    out[offset + 10] = r22;
    out[offset + 11] = 0;
  } else {
    out[offset + 0] = cz;
    out[offset + 1] = sz;
    out[offset + 2] = 0;
    out[offset + 3] = 0;

    out[offset + 4] = -sz;
    out[offset + 5] = cz;
    out[offset + 6] = 0;
    out[offset + 7] = 0;

    out[offset + 8] = 0;
    out[offset + 9] = 0;
    out[offset + 10] = 1;
    out[offset + 11] = 0;
  }

  out[offset + 12] = s.at.x;
  out[offset + 13] = s.at.y;
  out[offset + 14] = s.elevation ?? 0;
  out[offset + 15] = 1;
}

/**
 * Partition repeated identical primitive solids into instanced groups
 * (`count >= minInstances`), leaving unique/non-solid entities in `remainder`.
 */
export function partitionInstancedSolids(
  entities: readonly Entity[],
  minInstances = 4,
): InstancedPartition {
  const buckets = new Map<string, SolidEntity[]>();
  const remainder: Entity[] = [];
  const threshold = Math.max(2, minInstances);

  for (const e of entities) {
    if (e.type !== "solid") {
      remainder.push(e);
      continue;
    }
    const key = solidFingerprint(e);
    if (!key) {
      remainder.push(e);
      continue;
    }
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(e);
  }

  const instanced: InstancedSolidGroup[] = [];
  for (const [key, list] of buckets) {
    if (list.length < threshold) {
      remainder.push(...list);
      continue;
    }
    const matrices = new Float32Array(list.length * 16);
    for (let i = 0; i < list.length; i++) {
      writeSolidMatrix(matrices, i * 16, list[i]!);
    }
    instanced.push({
      key,
      prototype: list[0]!,
      instances: list,
      matrices,
    });
  }

  return { instanced, remainder };
}

function writeBlockRefMatrix(
  out: Float32Array,
  offset: number,
  ref: BlockRefEntity,
  basePoint: { readonly x: number; readonly y: number },
): void {
  const rz = ref.rotation || 0;
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  const sx = ref.scale?.x ?? 1;
  const sy = ref.scale?.y ?? 1;
  const szScale = (Math.abs(sx) + Math.abs(sy)) * 0.5;
  const bx = basePoint.x || 0;
  const by = basePoint.y || 0;

  // M = T(at.x, at.y, elevation) * Rz(rz) * S(sx, sy, avg) * T(-bx, -by, 0)
  const m00 = cz * sx;
  const m10 = sz * sx;
  const m01 = -sz * sy;
  const m11 = cz * sy;

  out[offset + 0] = m00;
  out[offset + 1] = m10;
  out[offset + 2] = 0;
  out[offset + 3] = 0;

  out[offset + 4] = m01;
  out[offset + 5] = m11;
  out[offset + 6] = 0;
  out[offset + 7] = 0;

  out[offset + 8] = 0;
  out[offset + 9] = 0;
  out[offset + 10] = szScale;
  out[offset + 11] = 0;

  out[offset + 12] = ref.at.x - (m00 * bx + m01 * by);
  out[offset + 13] = ref.at.y - (m10 * bx + m11 * by);
  out[offset + 14] = ref.elevation ?? 0;
  out[offset + 15] = 1;
}

/**
 * Partition repeated `BlockRefEntity` instances (e.g. `SCATTER3D` trees,
 * bollards, benches, urban entourage) into GPU `InstancedMesh` groups
 * (`count >= minGroupSize`). Only batches blocks with >= 1 solid and no nested
 * blockrefs so transforms and materials stay exact.
 */
export function partitionInstancedBlockRefs(
  entities: readonly Entity[],
  resolveBlock: (id: string) => BlockDefinition | undefined,
  minGroupSize = 4,
): InstancedBlockRefPartition {
  const buckets = new Map<string, { def: BlockDefinition; list: BlockRefEntity[] }>();
  const eligCache = new Map<string, BlockDefinition | null>();
  const remainder: Entity[] = [];
  const threshold = Math.max(2, minGroupSize);

  for (const e of entities) {
    if (e.type !== "blockref" || (e.color && e.color !== "ByLayer" && e.color !== "ByBlock")) {
      remainder.push(e);
      continue;
    }
    let def = eligCache.get(e.definitionId);
    if (def === undefined) {
      const candidate = resolveBlock(e.definitionId);
      const valid =
        candidate &&
        candidate.entities.some((sub) => sub.type === "solid") &&
        !candidate.entities.some((sub) => sub.type === "blockref");
      def = valid ? candidate : null;
      eligCache.set(e.definitionId, def);
    }
    if (!def) {
      remainder.push(e);
      continue;
    }
    let bucket = buckets.get(e.definitionId);
    if (!bucket) {
      bucket = { def, list: [] };
      buckets.set(e.definitionId, bucket);
    }
    bucket.list.push(e);
  }

  const instanced: InstancedBlockRefGroup[] = [];
  for (const [definitionId, { def, list }] of buckets) {
    if (list.length < threshold) {
      remainder.push(...list);
      continue;
    }
    const matrices = new Float32Array(list.length * 16);
    for (let i = 0; i < list.length; i++) {
      writeBlockRefMatrix(matrices, i * 16, list[i]!, def.basePoint);
    }
    instanced.push({
      definitionId,
      prototypeEntities: def.entities,
      instances: list,
      matrices,
    });
  }

  return { instanced, remainder };
}
