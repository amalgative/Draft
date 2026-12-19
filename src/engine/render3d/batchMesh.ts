/**
 * Pure 3D batching & instancing helpers (no DOM / Three.js runtime required).
 * Scales tessellation tolerance on large scenes and packs repeated identical
 * primitive solids into column-major 4×4 transform buffers for `InstancedMesh`.
 */

import type { Entity, SolidEntity } from "../scene/entity";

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
): number {
  if (entityCount > 5000) return baseTolerance * 4;
  if (entityCount > 1000) return baseTolerance * 2;
  return baseTolerance;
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
