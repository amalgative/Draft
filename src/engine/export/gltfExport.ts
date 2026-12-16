import type { Drawing } from "../scene/drawing";
import { solidFacesOf } from "../scene/entity";
import { meshableSolids } from "./meshContent";
import type { MeshExportReport } from "./mesh";
import { PRODUCT_NAME } from "../../product";
import { t } from "../../i18n/t";

const TOLERANCE = 0.005;

export interface GlbExport {
  bytes: Uint8Array;
  report: MeshExportReport;
}

function align4(len: number): number {
  return (len + 3) & ~3;
}

function computeNormal(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
): [number, number, number] {
  const ux = bx - ax;
  const uy = by - ay;
  const uz = bz - az;
  const vx = cx - ax;
  const vy = cy - ay;
  const vz = cz - az;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

/**
 * Binary glTF 2.0 (.glb) export.
 * Converts visible solids from CAD Z-up to glTF Y-up with normals, materials, and exact bounds.
 */
export function exportGlb(drawing: Drawing): GlbExport {
  const solids = meshableSolids(drawing);
  const accessors: Record<string, unknown>[] = [];
  const bufferViews: Record<string, unknown>[] = [];
  const materials: Record<string, unknown>[] = [];
  const meshes: Record<string, unknown>[] = [];
  const nodes: Record<string, unknown>[] = [];
  const binChunks: Uint8Array[] = [];
  let binByteOffset = 0;
  let totalTriangles = 0;

  for (const solid of solids) {
    const pos: number[] = [];
    const norm: number[] = [];
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    for (const face of solidFacesOf(solid, TOLERANCE)) {
      if (face.length < 3) continue;
      // CAD (x, y, z) -> glTF (x, z, -y)
      const toGltf = (p: { x: number; y: number; z: number }): [number, number, number] => [p.x, p.z, -p.y];
      const a = toGltf(face[0]);
      for (let i = 1; i + 1 < face.length; i++) {
        const b = toGltf(face[i]);
        const c = toGltf(face[i + 1]);
        const n = computeNormal(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
        for (const p of [a, b, c]) {
          pos.push(p[0], p[1], p[2]);
          norm.push(n[0], n[1], n[2]);
          if (p[0] < minX) minX = p[0];
          if (p[1] < minY) minY = p[1];
          if (p[2] < minZ) minZ = p[2];
          if (p[0] > maxX) maxX = p[0];
          if (p[1] > maxY) maxY = p[1];
          if (p[2] > maxZ) maxZ = p[2];
        }
        totalTriangles++;
      }
    }
    if (pos.length === 0) continue;

    const vertCount = pos.length / 3;
    const posBytes = new Uint8Array(new Float32Array(pos).buffer);
    const normBytes = new Uint8Array(new Float32Array(norm).buffer);

    const posViewIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset: binByteOffset, byteLength: posBytes.byteLength, target: 34962 });
    binChunks.push(posBytes);
    binByteOffset += posBytes.byteLength;

    const normViewIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset: binByteOffset, byteLength: normBytes.byteLength, target: 34962 });
    binChunks.push(normBytes);
    binByteOffset += normBytes.byteLength;

    const posAccIdx = accessors.length;
    accessors.push({
      bufferView: posViewIdx,
      componentType: 5126,
      count: vertCount,
      type: "VEC3",
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    });

    const normAccIdx = accessors.length;
    accessors.push({
      bufferView: normViewIdx,
      componentType: 5126,
      count: vertCount,
      type: "VEC3",
    });

    const layerColor = drawing.layer(solid.layerId)?.color ?? "#cccccc";
    const rawColor = solid.color && solid.color !== "bylayer" ? solid.color : layerColor;
    const rgbHex = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : "#cccccc";
    const r = Number.parseInt(rgbHex.slice(1, 3), 16) / 255;
    const g = Number.parseInt(rgbHex.slice(3, 5), 16) / 255;
    const b = Number.parseInt(rgbHex.slice(5, 7), 16) / 255;
    const matIdx = materials.length;
    materials.push({
      pbrMetallicRoughness: {
        baseColorFactor: [Number.isFinite(r) ? r : 0.8, Number.isFinite(g) ? g : 0.8, Number.isFinite(b) ? b : 0.8, 1],
        metallicFactor: 0.1,
        roughnessFactor: 0.7,
      },
    });

    const meshIdx = meshes.length;
    meshes.push({
      name: solid.primitive.kind,
      primitives: [{ attributes: { POSITION: posAccIdx, NORMAL: normAccIdx }, material: matIdx }],
    });
    nodes.push({ name: `solid-${meshIdx + 1}`, mesh: meshIdx });
  }

  const binPaddedLen = align4(binByteOffset);
  const binBuf = new Uint8Array(binPaddedLen);
  let cursor = 0;
  for (const chunk of binChunks) {
    binBuf.set(chunk, cursor);
    cursor += chunk.byteLength;
  }

  const doc: Record<string, unknown> = {
    asset: { version: "2.0", generator: PRODUCT_NAME },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    ...(binByteOffset > 0 ? { buffers: [{ byteLength: binByteOffset }] } : {}),
  };

  const jsonRaw = new TextEncoder().encode(JSON.stringify(doc));
  const jsonPaddedLen = align4(jsonRaw.byteLength);
  const jsonBuf = new Uint8Array(jsonPaddedLen);
  jsonBuf.fill(0x20);
  jsonBuf.set(jsonRaw, 0);

  const hasBin = binPaddedLen > 0;
  const totalLen = 12 + 8 + jsonPaddedLen + (hasBin ? 8 + binPaddedLen : 0);
  const glb = new Uint8Array(totalLen);
  const dv = new DataView(glb.buffer);

  dv.setUint32(0, 0x46546c67, true); // glTF
  dv.setUint32(4, 2, true);
  dv.setUint32(8, totalLen, true);

  dv.setUint32(12, jsonPaddedLen, true);
  dv.setUint32(16, 0x4e4f534a, true); // JSON
  glb.set(jsonBuf, 20);

  if (hasBin) {
    const binHeader = 20 + jsonPaddedLen;
    dv.setUint32(binHeader, binPaddedLen, true);
    dv.setUint32(binHeader + 4, 0x004e4942, true); // BIN\0
    glb.set(binBuf, binHeader + 8);
  }

  return {
    bytes: glb,
    report: {
      solids: solids.length,
      triangles: totalTriangles,
      degraded: [t("export.mesh.parametricLost"), t("export.mesh.noUnits")],
    },
  };
}
