import {
  emptyMeshReport,
  facetIsReal,
  finalizeMeshBodies,
  type MeshBodies,
  type MeshBodyRead,
} from "./meshImport";
import type { MeshCache } from "../engine/scene/solid";

/**
 * glTF 2.0 / GLB binary & JSON importer (geometry + hierarchy + Y-up -> Z-up).
 * Zero external dependencies. Never throws on malformed input.
 */

export type GltfRefusal = "notGltf" | "unsupportedVersion" | "corruptJson" | "truncated";

export type GltfOutcome =
  | { readonly ok: true; readonly value: MeshBodies }
  | { readonly ok: false; readonly refusal: GltfRefusal };

interface GltfBuffer {
  readonly uri?: string;
  readonly byteLength?: number;
}
interface GltfBufferView {
  readonly buffer: number;
  readonly byteOffset?: number;
  readonly byteLength?: number;
  readonly byteStride?: number;
}
interface GltfAccessor {
  readonly bufferView?: number;
  readonly byteOffset?: number;
  readonly componentType: number;
  readonly count: number;
  readonly type: string;
}
interface GltfPrimitive {
  readonly attributes?: Record<string, number>;
  readonly indices?: number;
  readonly mode?: number;
}
interface GltfMesh {
  readonly name?: string;
  readonly primitives?: readonly GltfPrimitive[];
}
interface GltfNode {
  readonly name?: string;
  readonly mesh?: number;
  readonly children?: readonly number[];
  readonly matrix?: readonly number[];
  readonly translation?: readonly number[];
  readonly rotation?: readonly number[];
  readonly scale?: readonly number[];
}
interface GltfScene {
  readonly nodes?: readonly number[];
}
interface GltfDocument {
  readonly asset?: { readonly version?: string };
  readonly scene?: number;
  readonly scenes?: readonly GltfScene[];
  readonly nodes?: readonly GltfNode[];
  readonly meshes?: readonly GltfMesh[];
  readonly accessors?: readonly GltfAccessor[];
  readonly bufferViews?: readonly GltfBufferView[];
  readonly buffers?: readonly GltfBuffer[];
}

const IDENTITY: readonly number[] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function mulMat4(a: readonly number[], b: readonly number[]): number[] {
  const out = new Array<number>(16).fill(0);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0] +
        a[1 * 4 + row] * b[col * 4 + 1] +
        a[2 * 4 + row] * b[col * 4 + 2] +
        a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

function nodeMatrix(node: GltfNode): readonly number[] {
  if (node.matrix && node.matrix.length === 16) return node.matrix;
  const tx = node.translation?.[0] ?? 0;
  const ty = node.translation?.[1] ?? 0;
  const tz = node.translation?.[2] ?? 0;
  const qx = node.rotation?.[0] ?? 0;
  const qy = node.rotation?.[1] ?? 0;
  const qz = node.rotation?.[2] ?? 0;
  const qw = node.rotation?.[3] ?? 1;
  const sx = node.scale?.[0] ?? 1;
  const sy = node.scale?.[1] ?? 1;
  const sz = node.scale?.[2] ?? 1;

  const xx = qx * qx;
  const yy = qy * qy;
  const zz = qz * qz;
  const xy = qx * qy;
  const xz = qx * qz;
  const yz = qy * qz;
  const wx = qw * qx;
  const wy = qw * qy;
  const wz = qw * qz;

  return [
    (1 - 2 * (yy + zz)) * sx,
    2 * (xy + wz) * sx,
    2 * (xz - wy) * sx,
    0,
    2 * (xy - wz) * sy,
    (1 - 2 * (xx + zz)) * sy,
    2 * (yz + wx) * sy,
    0,
    2 * (xz + wy) * sz,
    2 * (yz - wx) * sz,
    (1 - 2 * (xx + yy)) * sz,
    0,
    tx,
    ty,
    tz,
    1,
  ];
}

function det3(m: readonly number[]): number {
  return (
    m[0] * (m[5] * m[10] - m[9] * m[6]) -
    m[4] * (m[1] * m[10] - m[9] * m[2]) +
    m[8] * (m[1] * m[6] - m[5] * m[2])
  );
}

function transformToCad(m: readonly number[], x: number, y: number, z: number): [number, number, number] {
  const gx = m[0] * x + m[4] * y + m[8] * z + m[12];
  const gy = m[1] * x + m[5] * y + m[9] * z + m[13];
  const gz = m[2] * x + m[6] * y + m[10] * z + m[14];
  // glTF (+X right, +Y up, +Z out) -> CAD (+X, -Z, +Y): rotation by +90 deg about X
  return [gx || 0, (-gz) || 0, gy || 0];
}

function decodeBase64DataUri(uri: string): Uint8Array | null {
  const idx = uri.indexOf(",");
  if (!uri.startsWith("data:") || idx < 0) return null;
  const meta = uri.slice(0, idx).toLowerCase();
  const payload = uri.slice(idx + 1);
  if (!meta.includes(";base64")) return null;
  try {
    const bin = atob(payload);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function readScalarIndex(view: DataView, byteOffset: number, componentType: number): number | null {
  if (componentType === 5121) return byteOffset + 1 <= view.byteLength ? view.getUint8(byteOffset) : null;
  if (componentType === 5123) return byteOffset + 2 <= view.byteLength ? view.getUint16(byteOffset, true) : null;
  if (componentType === 5125) return byteOffset + 4 <= view.byteLength ? view.getUint32(byteOffset, true) : null;
  return null;
}

function componentSize(componentType: number): number {
  switch (componentType) {
    case 5120:
    case 5121:
      return 1;
    case 5122:
    case 5123:
      return 2;
    case 5125:
    case 5126:
      return 4;
    default:
      return 0;
  }
}

function readPositions(
  doc: GltfDocument,
  buffers: readonly (Uint8Array | null)[],
  accIndex: number,
  world: readonly number[],
): number[] | null {
  const acc = doc.accessors?.[accIndex];
  if (!acc || acc.type !== "VEC3" || acc.componentType !== 5126 || acc.bufferView === undefined) return null;
  const bv = doc.bufferViews?.[acc.bufferView];
  if (!bv) return null;
  const buf = buffers[bv.buffer];
  if (!buf) return null;
  const baseOffset = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const stride = bv.byteStride && bv.byteStride >= 12 ? bv.byteStride : 12;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (acc.count > 0 && baseOffset + (acc.count - 1) * stride + 12 > buf.byteLength) return null;

  const out: number[] = [];
  for (let i = 0; i < acc.count; i++) {
    const off = baseOffset + i * stride;
    const x = view.getFloat32(off, true);
    const y = view.getFloat32(off + 4, true);
    const z = view.getFloat32(off + 8, true);
    const [cx, cy, cz] = transformToCad(world, x, y, z);
    out.push(cx, cy, cz);
  }
  return out;
}

function readIndices(doc: GltfDocument, buffers: readonly (Uint8Array | null)[], accIndex: number): number[] | null {
  const acc = doc.accessors?.[accIndex];
  if (!acc || acc.type !== "SCALAR" || acc.bufferView === undefined) return null;
  const bv = doc.bufferViews?.[acc.bufferView];
  if (!bv) return null;
  const buf = buffers[bv.buffer];
  if (!buf) return null;
  const elemSize = componentSize(acc.componentType);
  if (!elemSize) return null;
  const baseOffset = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const stride = bv.byteStride && bv.byteStride >= elemSize ? bv.byteStride : elemSize;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const out: number[] = [];
  for (let i = 0; i < acc.count; i++) {
    const v = readScalarIndex(view, baseOffset + i * stride, acc.componentType);
    if (v === null) return null;
    out.push(v);
  }
  return out;
}

export function readGltf(bytes: Uint8Array): GltfOutcome {
  if (bytes.length < 4) return { ok: false, refusal: "notGltf" };
  let doc: GltfDocument;
  let glbBin: Uint8Array | null = null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length >= 12 && view.getUint32(0, true) === 0x46546c67) {
    // Binary GLB container
    const version = view.getUint32(4, true);
    if (version !== 2) return { ok: false, refusal: "unsupportedVersion" };
    const totalLength = view.getUint32(8, true);
    if (totalLength > bytes.length || totalLength < 20) return { ok: false, refusal: "truncated" };

    let cursor = 12;
    let jsonChunk: Uint8Array | null = null;
    while (cursor + 8 <= totalLength) {
      const chunkLen = view.getUint32(cursor, true);
      const chunkType = view.getUint32(cursor + 4, true);
      cursor += 8;
      if (cursor + chunkLen > totalLength) return { ok: false, refusal: "truncated" };
      const data = bytes.subarray(cursor, cursor + chunkLen);
      if (chunkType === 0x4e4f534a && !jsonChunk) jsonChunk = data;
      else if (chunkType === 0x004e4942 && !glbBin) glbBin = data;
      cursor += chunkLen;
    }
    if (!jsonChunk) return { ok: false, refusal: "corruptJson" };
    try {
      doc = JSON.parse(new TextDecoder("utf-8").decode(jsonChunk)) as GltfDocument;
    } catch {
      return { ok: false, refusal: "corruptJson" };
    }
  } else {
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return { ok: false, refusal: "notGltf" };
    }
    try {
      doc = JSON.parse(text) as GltfDocument;
    } catch {
      return { ok: false, refusal: "notGltf" };
    }
    if (!doc || typeof doc !== "object" || !doc.asset?.version) {
      return { ok: false, refusal: "notGltf" };
    }
  }

  if (!doc.asset?.version?.startsWith("2.")) {
    return { ok: false, refusal: "unsupportedVersion" };
  }

  const report = emptyMeshReport();
  const buffers: (Uint8Array | null)[] = (doc.buffers ?? []).map((b, i) => {
    if (!b.uri) return i === 0 ? glbBin : null;
    const data = decodeBase64DataUri(b.uri);
    if (!data) {
      report.unsupported.set("external buffer URI", (report.unsupported.get("external buffer URI") ?? 0) + 1);
    }
    return data;
  });

  const bodies: MeshBodyRead[] = [];

  const emitMesh = (meshIdx: number, world: readonly number[], label: string): void => {
    const mesh = doc.meshes?.[meshIdx];
    if (!mesh?.primitives?.length) return;
    const flipWinding = det3(world) < 0;
    const verts: number[] = [];
    const tris: number[] = [];

    for (const prim of mesh.primitives) {
      const mode = prim.mode ?? 4;
      if (mode !== 4 && mode !== 5 && mode !== 6) {
        report.unsupported.set(`primitive mode ${mode}`, (report.unsupported.get(`primitive mode ${mode}`) ?? 0) + 1);
        continue;
      }
      const posAcc = prim.attributes?.POSITION;
      if (posAcc === undefined) continue;
      const positions = readPositions(doc, buffers, posAcc, world);
      if (!positions) {
        report.skipped.set("primitive", (report.skipped.get("primitive") ?? 0) + 1);
        continue;
      }
      const baseVertex = verts.length / 3;
      const vertCount = positions.length / 3;
      for (let i = 0; i < positions.length; i++) verts.push(positions[i]);

      const rawIdx =
        prim.indices !== undefined
          ? readIndices(doc, buffers, prim.indices)
          : Array.from({ length: vertCount }, (_, k) => k);
      if (!rawIdx) {
        report.skipped.set("primitive indices", (report.skipped.get("primitive indices") ?? 0) + 1);
        continue;
      }

      const triTuples: [number, number, number][] = [];
      if (mode === 4) {
        for (let i = 0; i + 2 < rawIdx.length; i += 3) triTuples.push([rawIdx[i], rawIdx[i + 1], rawIdx[i + 2]]);
      } else if (mode === 5) {
        for (let i = 0; i + 2 < rawIdx.length; i++) {
          triTuples.push(i % 2 === 0 ? [rawIdx[i], rawIdx[i + 1], rawIdx[i + 2]] : [rawIdx[i + 1], rawIdx[i], rawIdx[i + 2]]);
        }
      } else if (mode === 6) {
        for (let i = 1; i + 1 < rawIdx.length; i++) triTuples.push([rawIdx[0], rawIdx[i], rawIdx[i + 1]]);
      }

      for (const [ia, ib, ic] of triTuples) {
        const a = ia;
        const b = flipWinding ? ic : ib;
        const c = flipWinding ? ib : ic;
        if (a < 0 || b < 0 || c < 0 || a >= vertCount || b >= vertCount || c >= vertCount) continue;
        const coords = [
          positions[a * 3], positions[a * 3 + 1], positions[a * 3 + 2],
          positions[b * 3], positions[b * 3 + 1], positions[b * 3 + 2],
          positions[c * 3], positions[c * 3 + 1], positions[c * 3 + 2],
        ];
        if (!coords.every(Number.isFinite)) {
          report.skipped.set("degenerate facet", (report.skipped.get("degenerate facet") ?? 0) + 1);
          continue;
        }
        if (!facetIsReal(null, coords, report)) continue;
        tris.push(baseVertex + a, baseVertex + b, baseVertex + c);
      }
    }

    if (tris.length > 0) {
      bodies.push({
        closed: false,
        name: mesh.name?.trim() || label,
        mesh: {
          verts,
          tris,
        } satisfies MeshCache,
        triangles: tris.length / 3,
      });
    }
  };

  const visitNode = (nodeIdx: number, parentWorld: readonly number[]): void => {
    const node = doc.nodes?.[nodeIdx];
    if (!node) return;
    const world = mulMat4(parentWorld, nodeMatrix(node));
    if (node.mesh !== undefined) emitMesh(node.mesh, world, node.name?.trim() || "gltf");
    if (node.children) {
      for (const child of node.children) visitNode(child, world);
    }
  };

  if (doc.nodes?.length) {
    const activeScene = doc.scenes?.[doc.scene ?? 0] ?? doc.scenes?.[0];
    const roots = activeScene?.nodes ?? doc.nodes.map((_, i) => i);
    for (const rootIdx of roots) visitNode(rootIdx, IDENTITY);
  } else if (doc.meshes?.length) {
    for (let i = 0; i < doc.meshes.length; i++) emitMesh(i, IDENTITY, `mesh-${i + 1}`);
  }

  return finalizeMeshBodies(bodies, report) as GltfOutcome;
}
