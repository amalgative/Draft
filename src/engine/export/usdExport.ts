/**
 * Zero-dependency OpenUSD ASCII (`.usda`) exporter.
 *
 * Exports:
 *   - `exportThreeSceneToUsdaChunks(scene, camera, rig, options)`: full Render
 *     Studio scene with **USD instancing** (`prepend references` +
 *     `instanceable = true` prototypes for `InstancedMesh`) and quantized vertex
 *     welding, streamed in bounded chunks directly into `Blob`.
 *   - `exportSceneSnapshotToUsdaChunks(snapshot, sceneName)`: flat snapshot
 *     variant with quantized vertex welding.
 *   - `exportUsda(drawing)`: drawing solids via the shared `meshableSolids`
 *     contract used by `SAVEAS`, `EXPORT`, and `USDOUT`.
 */

import {
  Color,
  InstancedMesh,
  Matrix3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Vector3,
  type BufferGeometry,
  type Camera,
  type Material,
  type Object3D,
  type Scene,
} from "three";
import type { Drawing } from "../scene/drawing";
import { solidFacesOf } from "../scene/entity";
import { exportBaseName } from "../../state/documents";
import type { LightingRigState } from "../render3d/lightingRig";
import {
  extractPathTraceCamera,
  extractPathTraceEnvironment,
  type PathTraceCamera,
  type PathTraceEnvironment,
  type PathTraceLight,
  type PathTraceMaterial,
  type PathTraceSceneSnapshot,
} from "../render3d/pathTracer/sceneSnapshot";
import { meshableSolids } from "./meshContent";
import type { MeshExport } from "./mesh";
import { PRODUCT_NAME } from "../../product";
import { t } from "../../i18n/t";

const TOLERANCE = 0.005;

const fmt = (v: number): string => {
  const safe = Number.isFinite(v) ? v : 0;
  const r = Number(safe.toFixed(6));
  return Object.is(r, -0) ? "0" : String(r);
};

const fmtPos = (v: number): string => {
  const safe = Number.isFinite(v) ? v : 0;
  const r = Number(safe.toFixed(4));
  return Object.is(r, -0) ? "0" : String(r);
};

const fmtUnit = (v: number): string => {
  const safe = Number.isFinite(v) ? v : 0;
  const r = Number(safe.toFixed(3));
  return Object.is(r, -0) ? "0" : String(r);
};

function sanitizePrimName(raw: string, fallback = "AmalgativeDraft"): string {
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_]/g, "_");
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `_${cleaned}` : cleaned;
}

function fmtVec3(v: readonly [number, number, number]): string {
  return `(${fmt(v[0])}, ${fmt(v[1])}, ${fmt(v[2])})`;
}

function fmtPosVec3(x: number, y: number, z: number): string {
  return `(${fmtPos(x)}, ${fmtPos(y)}, ${fmtPos(z)})`;
}

function fmtUnitVec3(x: number, y: number, z: number): string {
  return `(${fmtUnit(x)}, ${fmtUnit(y)}, ${fmtUnit(z)})`;
}

function createChunkWriter(flushAt = 2048) {
  const chunks: string[] = [];
  const buf: string[] = [];
  const flush = () => {
    if (buf.length > 0) {
      chunks.push(buf.join(""));
      buf.length = 0;
    }
  };
  return {
    push(s: string) {
      buf.push(s);
      if (buf.length >= flushAt) flush();
    },
    line(s: string) {
      buf.push(s, "\n");
      if (buf.length >= flushAt) flush();
    },
    finish(): string[] {
      flush();
      return chunks;
    },
  };
}

function fmtMatrix4(
  r: readonly [number, number, number],
  u: readonly [number, number, number],
  b: readonly [number, number, number],
  p: readonly [number, number, number],
): string {
  return (
    `( (${fmt(r[0])}, ${fmt(r[1])}, ${fmt(r[2])}, 0), ` +
    `(${fmt(u[0])}, ${fmt(u[1])}, ${fmt(u[2])}, 0), ` +
    `(${fmt(b[0])}, ${fmt(b[1])}, ${fmt(b[2])}, 0), ` +
    `(${fmt(p[0])}, ${fmt(p[1])}, ${fmt(p[2])}, 1) )`
  );
}

/** Format a Three.js column-major Matrix4 directly as USD row-vector matrix4d. */
function fmtThreeMatrix4(m: ArrayLike<number>): string {
  return (
    `( (${fmt(m[0]!)}, ${fmt(m[1]!)}, ${fmt(m[2]!)}, ${fmt(m[3]!)}), ` +
    `(${fmt(m[4]!)}, ${fmt(m[5]!)}, ${fmt(m[6]!)}, ${fmt(m[7]!)}), ` +
    `(${fmt(m[8]!)}, ${fmt(m[9]!)}, ${fmt(m[10]!)}, ${fmt(m[11]!)}), ` +
    `(${fmt(m[12]!)}, ${fmt(m[13]!)}, ${fmt(m[14]!)}, ${fmt(m[15]!)}) )`
  );
}

function basisFromDirection(dir: readonly [number, number, number]): {
  right: [number, number, number];
  up: [number, number, number];
  back: [number, number, number];
} {
  const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  // DistantLight shines along local -Z, so +Z points toward the sun.
  const back: [number, number, number] = [dir[0] / dl, dir[1] / dl, dir[2] / dl];
  const ref: [number, number, number] = Math.abs(back[2]) < 0.99 ? [0, 0, 1] : [0, 1, 0];
  let rx = ref[1] * back[2] - ref[2] * back[1];
  let ry = ref[2] * back[0] - ref[0] * back[2];
  let rz = ref[0] * back[1] - ref[1] * back[0];
  const rl = Math.hypot(rx, ry, rz) || 1;
  rx /= rl;
  ry /= rl;
  rz /= rl;
  const up: [number, number, number] = [
    back[1] * rz - back[2] * ry,
    back[2] * rx - back[0] * rz,
    back[0] * ry - back[1] * rx,
  ];
  return { right: [rx, ry, rz], up, back };
}

function writeHeader(w: ReturnType<typeof createChunkWriter>, sceneName: string): void {
  const rootDoc = sanitizePrimName(sceneName);
  w.line("#usda 1.0");
  w.line("(");
  w.line(`    doc = "Exported by ${PRODUCT_NAME} (${rootDoc})"`);
  w.line('    defaultPrim = "Root"');
  w.line("    metersPerUnit = 1");
  w.line('    upAxis = "Z"');
  w.line(")");
  w.line("");
  w.line('def Xform "Root"');
  w.line("{");
}

function writeMaterials(
  w: ReturnType<typeof createChunkWriter>,
  mats: readonly PathTraceMaterial[],
): void {
  w.line('    def Scope "Materials"');
  w.line("    {");
  mats.forEach((m, mi) => {
    const opacity = Math.max(0, Math.min(1, m.opacity * (1 - m.transmission * 0.85)));
    w.line(`        def Material "Mat_${mi}"`);
    w.line("        {");
    w.line(
      `            token outputs:surface.connect = </Root/Materials/Mat_${mi}/PBRShader.outputs:surface>`,
    );
    w.line("");
    w.line('            def Shader "PBRShader"');
    w.line("            {");
    w.line('                uniform token info:id = "UsdPreviewSurface"');
    w.line(`                color3f inputs:diffuseColor = ${fmtVec3(m.albedo)}`);
    w.line(`                float inputs:roughness = ${fmt(Math.max(0, Math.min(1, m.roughness)))}`);
    w.line(`                float inputs:metallic = ${fmt(Math.max(0, Math.min(1, m.metalness)))}`);
    w.line(`                color3f inputs:emissiveColor = ${fmtVec3(m.emissive)}`);
    w.line(`                float inputs:opacity = ${fmt(opacity)}`);
    w.line(`                float inputs:ior = ${fmt(Math.max(1.0, m.ior))}`);
    w.line("                token outputs:surface");
    w.line("            }");
    w.line("        }");
  });
  w.line("    }");
  w.line("");
}

function writeLightsAndCamera(
  w: ReturnType<typeof createChunkWriter>,
  env: PathTraceEnvironment,
  lights: readonly PathTraceLight[],
  cam: PathTraceCamera,
): void {
  w.line('    def Xform "Lights"');
  w.line("    {");
  const sunBasis = basisFromDirection(env.sunDir);
  const sunAngleDeg = (env.sunAngularRadiusRad * 180) / Math.PI;
  w.line('        def DistantLight "Sun"');
  w.line("        {");
  w.line(
    `            matrix4d xformOp:transform = ${fmtMatrix4(sunBasis.right, sunBasis.up, sunBasis.back, [0, 0, 0])}`,
  );
  w.line('            uniform token[] xformOpOrder = ["xformOp:transform"]');
  w.line(`            color3f inputs:color = ${fmtVec3(env.sunColor)}`);
  w.line(`            float inputs:intensity = ${fmt(env.sunIntensity * 1000)}`);
  w.line(`            float inputs:angle = ${fmt(Math.max(0.1, sunAngleDeg))}`);
  w.line("        }");

  lights.forEach((lt, li) => {
    w.line(`        def SphereLight "Light_${li}"`);
    w.line("        {");
    w.line(`            double3 xformOp:translate = ${fmtVec3(lt.position)}`);
    w.line('            uniform token[] xformOpOrder = ["xformOp:translate"]');
    w.line(`            color3f inputs:color = ${fmtVec3(lt.color)}`);
    w.line(`            float inputs:intensity = ${fmt(lt.intensity * 100)}`);
    w.line(`            float inputs:radius = ${fmt(Math.max(0.05, lt.radius))}`);
    w.line("        }");
  });
  w.line("    }");
  w.line("");

  const back: [number, number, number] = [-cam.forward[0], -cam.forward[1], -cam.forward[2]];
  const hAp = 36;
  const vAp = hAp / Math.max(0.1, cam.aspect);
  const focalMm =
    cam.kind === "orthographic"
      ? 50
      : (vAp * 0.5) / Math.max(1e-4, Math.tan(Math.max(0.05, cam.fovRad) * 0.5));

  w.line('    def Camera "MainCamera"');
  w.line("    {");
  w.line(`        matrix4d xformOp:transform = ${fmtMatrix4(cam.right, cam.up, back, cam.position)}`);
  w.line('        uniform token[] xformOpOrder = ["xformOp:transform"]');
  w.line(`        token projection = "${cam.kind === "orthographic" ? "orthographic" : "perspective"}"`);
  w.line(`        float focalLength = ${fmt(focalMm)}`);
  w.line(
    `        float horizontalAperture = ${fmt(cam.kind === "orthographic" ? cam.orthoHalfW * 20 : hAp)}`,
  );
  w.line(
    `        float verticalAperture = ${fmt(cam.kind === "orthographic" ? cam.orthoHalfH * 20 : vAp)}`,
  );
  w.line("    }");
  w.line("}");
}

function writeMeshArrays(
  w: ReturnType<typeof createChunkWriter>,
  indent: string,
  triCount: number,
  indices: Uint32Array | number[],
  positions: number[],
  normals: number[],
  colors: number[],
  hasNonWhiteCol: boolean,
): void {
  w.push(indent + "int[] faceVertexCounts = [");
  for (let i = 0; i < triCount; i++) {
    w.push(i === 0 ? "3" : ", 3");
  }
  w.line("]");

  w.push(indent + "int[] faceVertexIndices = [");
  for (let i = 0; i < indices.length; i++) {
    w.push(i === 0 ? String(indices[i]!) : ", " + String(indices[i]!));
  }
  w.line("]");

  w.push(indent + "point3f[] points = [");
  const vCount = positions.length / 3;
  for (let i = 0; i < vCount; i++) {
    const o = i * 3;
    const tok = fmtPosVec3(positions[o]!, positions[o + 1]!, positions[o + 2]!);
    w.push(i === 0 ? tok : ", " + tok);
  }
  w.line("]");

  w.push(indent + "normal3f[] normals = [");
  for (let i = 0; i < vCount; i++) {
    const o = i * 3;
    const tok = fmtUnitVec3(normals[o]!, normals[o + 1]!, normals[o + 2]!);
    w.push(i === 0 ? tok : ", " + tok);
  }
  w.line("] (");
  w.line(indent + '    interpolation = "vertex"');
  w.line(indent + ")");

  if (hasNonWhiteCol) {
    w.push(indent + "color3f[] primvars:displayColor = [");
    for (let i = 0; i < vCount; i++) {
      const o = i * 3;
      const tok = fmtUnitVec3(colors[o]!, colors[o + 1]!, colors[o + 2]!);
      w.push(i === 0 ? tok : ", " + tok);
    }
    w.line("] (");
    w.line(indent + '    interpolation = "vertex"');
    w.line(indent + ")");
  }
}

function defaultMaterial(): PathTraceMaterial {
  return {
    albedo: [0.72, 0.72, 0.72],
    roughness: 0.6,
    metalness: 0,
    emissive: [0, 0, 0],
    transmission: 0,
    ior: 1.5,
    opacity: 1,
    albedoTexIndex: -1,
    roughnessTexIndex: -1,
    bumpTexIndex: -1,
    uvRepeat: [1, 1],
    uvOffset: [0, 0],
  };
}

function convertThreeMaterial(mat: Material | undefined, rig: LightingRigState): PathTraceMaterial {
  if (!mat) {
    return {
      ...defaultMaterial(),
      roughness: rig.defaultRoughness,
      metalness: rig.defaultMetalness,
    };
  }
  const opacity = typeof mat.opacity === "number" ? mat.opacity : 1;
  if (mat instanceof MeshPhysicalMaterial) {
    const ei = mat.emissiveIntensity ?? 1;
    return {
      ...defaultMaterial(),
      albedo: [mat.color.r, mat.color.g, mat.color.b],
      roughness: mat.roughness,
      metalness: mat.metalness,
      emissive: [mat.emissive.r * ei, mat.emissive.g * ei, mat.emissive.b * ei],
      transmission: mat.transmission ?? 0,
      ior: mat.ior ?? 1.5,
      opacity,
    };
  }
  if (mat instanceof MeshStandardMaterial) {
    const ei = mat.emissiveIntensity ?? 1;
    return {
      ...defaultMaterial(),
      albedo: [mat.color.r, mat.color.g, mat.color.b],
      roughness: mat.roughness,
      metalness: mat.metalness,
      emissive: [mat.emissive.r * ei, mat.emissive.g * ei, mat.emissive.b * ei],
      transmission: mat.transparent && opacity < 0.7 ? 1 - opacity : 0,
      ior: 1.5,
      opacity,
    };
  }
  if (mat instanceof MeshBasicMaterial) {
    return {
      ...defaultMaterial(),
      albedo: [mat.color.r, mat.color.g, mat.color.b],
      roughness: 0.9,
      metalness: 0,
      emissive: [mat.color.r * 0.25, mat.color.g * 0.25, mat.color.b * 0.25],
      transmission: mat.transparent && opacity < 0.7 ? 1 - opacity : 0,
      ior: 1.5,
      opacity,
    };
  }
  return {
    ...defaultMaterial(),
    roughness: rig.defaultRoughness,
    metalness: rig.defaultMetalness,
    transmission: mat.transparent && opacity < 0.7 ? 1 - opacity : 0,
    opacity,
  };
}

function matKey(m: PathTraceMaterial): string {
  return [
    m.albedo[0].toFixed(4),
    m.albedo[1].toFixed(4),
    m.albedo[2].toFixed(4),
    m.roughness.toFixed(3),
    m.metalness.toFixed(3),
    m.emissive[0].toFixed(4),
    m.emissive[1].toFixed(4),
    m.emissive[2].toFixed(4),
    m.transmission.toFixed(3),
    m.ior.toFixed(3),
    m.opacity.toFixed(3),
  ].join("|");
}

function hexToLinear(hex: number): [number, number, number] {
  const c = new Color(hex);
  return [c.r, c.g, c.b];
}

function isExcludedObject(obj: Object3D, excluded: ReadonlySet<Object3D> | undefined): boolean {
  let cur: Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return true;
    if (excluded?.has(cur)) return true;
    if (cur.userData?.isHelper || cur.userData?.noPathTrace) return true;
    cur = cur.parent;
  }
  return false;
}

interface WeldedMeshBucket {
  readonly weldMap: Map<string, number>;
  readonly positions: number[];
  readonly normals: number[];
  readonly colors: number[];
  readonly indices: number[];
  hasNonWhiteCol: boolean;
}

function createWeldedBucket(): WeldedMeshBucket {
  return {
    weldMap: new Map(),
    positions: [],
    normals: [],
    colors: [],
    indices: [],
    hasNonWhiteCol: false,
  };
}

function appendWeldedVertex(
  bucket: WeldedMeshBucket,
  px: number,
  py: number,
  pz: number,
  nx: number,
  ny: number,
  nz: number,
  cr: number,
  cg: number,
  cb: number,
): number {
  const key = `${fmtPos(px)},${fmtPos(py)},${fmtPos(pz)}|${fmtUnit(nx)},${fmtUnit(ny)},${fmtUnit(nz)}`;
  const existing = bucket.weldMap.get(key);
  if (existing !== undefined) return existing;
  const id = bucket.positions.length / 3;
  bucket.weldMap.set(key, id);
  bucket.positions.push(px, py, pz);
  bucket.normals.push(nx, ny, nz);
  bucket.colors.push(cr, cg, cb);
  if (Math.abs(cr - 1) > 1e-3 || Math.abs(cg - 1) > 1e-3 || Math.abs(cb - 1) > 1e-3) {
    bucket.hasNonWhiteCol = true;
  }
  return id;
}

/**
 * Export a live Three.js scene as compact, instanced OpenUSD `.usda` chunks.
 * `InstancedMesh` objects become single welded `/Root/Prototypes/Proto_k`
 * meshes referenced via `instanceable = true` Xforms, keeping scenes like Canal
 * Library orders of magnitude smaller than flattening all instances.
 */
export function exportThreeSceneToUsdaChunks(
  scene: Scene,
  camera: Camera,
  rig: LightingRigState,
  options?: {
    excludeObjects?: ReadonlySet<Object3D>;
    sceneName?: string;
  },
): string[] {
  scene.updateMatrixWorld(true);

  const materials: PathTraceMaterial[] = [];
  const matLookup = new Map<string, number>();
  const registerMat = (mat: Material | undefined): number => {
    const conv = convertThreeMaterial(mat, rig);
    const k = matKey(conv);
    const found = matLookup.get(k);
    if (found !== undefined) return found;
    const id = materials.length;
    materials.push(conv);
    matLookup.set(k, id);
    return id;
  };

  const meshBuckets = new Map<number, WeldedMeshBucket>();
  const getMeshBucket = (matIdx: number): WeldedMeshBucket => {
    let b = meshBuckets.get(matIdx);
    if (!b) {
      b = createWeldedBucket();
      meshBuckets.set(matIdx, b);
    }
    return b;
  };

  interface ProtoRecord {
    readonly name: string;
    readonly matIdx: number;
    readonly bucket: WeldedMeshBucket;
    readonly instanceMatrices: number[][];
  }
  const prototypes: ProtoRecord[] = [];

  const tmpPos = new Vector3();
  const tmpNorm = new Vector3();
  const normalMat = new Matrix3();
  const instMat = new Matrix4();
  const worldMat = new Matrix4();

  const extractWeldedGeometryInto = (
    geom: BufferGeometry,
    meshMat: Material | Material[],
    matrix: Matrix4 | null,
    onTri: (matIdx: number) => WeldedMeshBucket,
  ) => {
    const posAttr = geom.getAttribute("position");
    if (!posAttr || posAttr.count < 3) return;
    const normAttr = geom.getAttribute("normal");
    const colAttr = geom.getAttribute("color");
    const idxAttr = geom.getIndex();
    const totalIndices = idxAttr ? idxAttr.count : posAttr.count;
    if (totalIndices < 3) return;

    const matArr = Array.isArray(meshMat) ? meshMat : [meshMat];
    const groups =
      geom.groups && geom.groups.length > 0
        ? geom.groups
        : [{ start: 0, count: totalIndices, materialIndex: 0 }];

    if (matrix) normalMat.getNormalMatrix(matrix);

    const readCorner = (vi: number): [number, number, number, number, number, number, number, number, number] => {
      tmpPos.fromBufferAttribute(posAttr, vi);
      if (matrix) tmpPos.applyMatrix4(matrix);
      let nx = 0;
      let ny = 0;
      let nz = 1;
      if (normAttr) {
        tmpNorm.fromBufferAttribute(normAttr, vi);
        if (matrix) tmpNorm.applyMatrix3(normalMat);
        tmpNorm.normalize();
        nx = tmpNorm.x;
        ny = tmpNorm.y;
        nz = tmpNorm.z;
      }
      const cr = colAttr ? colAttr.getX(vi) : 1;
      const cg = colAttr ? colAttr.getY(vi) : 1;
      const cb = colAttr ? colAttr.getZ(vi) : 1;
      return [tmpPos.x, tmpPos.y, tmpPos.z, nx, ny, nz, cr, cg, cb];
    };

    for (const grp of groups) {
      const m = matArr[grp.materialIndex ?? 0] ?? matArr[0];
      if (!m || m.depthTest === false || (typeof m.opacity === "number" && m.opacity <= 0.01)) {
        continue;
      }
      const mId = registerMat(m);
      const bucket = onTri(mId);
      const start = Math.max(0, grp.start);
      const end = Math.min(
        totalIndices,
        grp.start + (Number.isFinite(grp.count) ? grp.count : totalIndices),
      );
      for (let i = start; i + 2 < end; i += 3) {
        const ai = idxAttr ? idxAttr.getX(i) : i;
        const bi = idxAttr ? idxAttr.getX(i + 1) : i + 1;
        const ci = idxAttr ? idxAttr.getX(i + 2) : i + 2;
        const ca = readCorner(ai);
        const cb = readCorner(bi);
        const cc = readCorner(ci);
        if (!normAttr) {
          const e1x = cb[0] - ca[0];
          const e1y = cb[1] - ca[1];
          const e1z = cb[2] - ca[2];
          const e2x = cc[0] - ca[0];
          const e2y = cc[1] - ca[1];
          const e2z = cc[2] - ca[2];
          let nx = e1y * e2z - e1z * e2y;
          let ny = e1z * e2x - e1x * e2z;
          let nz = e1x * e2y - e1y * e2x;
          const nl = Math.hypot(nx, ny, nz) || 1;
          nx /= nl;
          ny /= nl;
          nz /= nl;
          ca[3] = nx; ca[4] = ny; ca[5] = nz;
          cb[3] = nx; cb[4] = ny; cb[5] = nz;
          cc[3] = nx; cc[4] = ny; cc[5] = nz;
        }
        const wa = appendWeldedVertex(bucket, ...ca);
        const wb = appendWeldedVertex(bucket, ...cb);
        const wc = appendWeldedVertex(bucket, ...cc);
        if (wa !== wb && wb !== wc && wa !== wc) {
          bucket.indices.push(wa, wb, wc);
        }
      }
    }
  };

  scene.traverse((obj) => {
    if (isExcludedObject(obj, options?.excludeObjects)) return;
    if (obj instanceof InstancedMesh) {
      if (obj.count <= 0) return;
      const localBuckets = new Map<number, WeldedMeshBucket>();
      extractWeldedGeometryInto(obj.geometry, obj.material, null, (mId) => {
        let b = localBuckets.get(mId);
        if (!b) {
          b = createWeldedBucket();
          localBuckets.set(mId, b);
        }
        return b;
      });
      const matrices: number[][] = [];
      for (let i = 0; i < obj.count; i++) {
        obj.getMatrixAt(i, instMat);
        worldMat.multiplyMatrices(obj.matrixWorld, instMat);
        matrices.push(Array.from(worldMat.elements));
      }
      for (const [matIdx, bucket] of localBuckets.entries()) {
        if (bucket.indices.length === 0) continue;
        prototypes.push({
          name: `Proto_${prototypes.length}`,
          matIdx,
          bucket,
          instanceMatrices: matrices,
        });
      }
    } else if (obj instanceof Mesh) {
      extractWeldedGeometryInto(obj.geometry, obj.material, obj.matrixWorld, getMeshBucket);
    }
  });

  if (materials.length === 0) materials.push(defaultMaterial());

  const lights: PathTraceLight[] = [];
  for (const l of rig.sceneLights ?? []) {
    if (!l.enabled) continue;
    const dx = (l.targetX ?? l.x) - l.x;
    const dy = (l.targetY ?? l.y) - l.y;
    const dz = (l.targetZ ?? l.z - 1) - l.z;
    const dl = Math.hypot(dx, dy, dz) || 1;
    const dir: readonly [number, number, number] = [dx / dl, dy / dl, dz / dl];
    const outerRad = ((l.angleDeg ?? 35) * Math.PI) / 180;
    let halfU: readonly [number, number, number] = [0, 0, 0];
    let halfV: readonly [number, number, number] = [0, 0, 0];
    if (l.kind === "area") {
      const helper: readonly [number, number, number] =
        Math.abs(dir[2]) < 0.99 ? [0, 0, 1] : [0, 1, 0];
      let ux = helper[1] * dir[2] - helper[2] * dir[1];
      let uy = helper[2] * dir[0] - helper[0] * dir[2];
      let uz = helper[0] * dir[1] - helper[1] * dir[0];
      const uLen = Math.hypot(ux, uy, uz) || 1;
      ux /= uLen;
      uy /= uLen;
      uz /= uLen;
      let vx = dir[1] * uz - dir[2] * uy;
      let vy = dir[2] * ux - dir[0] * uz;
      let vz = dir[0] * uy - dir[1] * ux;
      const vLen = Math.hypot(vx, vy, vz) || 1;
      vx /= vLen;
      vy /= vLen;
      vz /= vLen;
      const defaultW = l.distance > 0 ? Math.min(1200, l.distance * 0.12) : 1.2;
      const defaultH = l.distance > 0 ? Math.min(600, l.distance * 0.06) : 0.6;
      const hw = Math.max(0.02, (l.width ?? defaultW) * 0.5);
      const hh = Math.max(0.02, (l.height ?? defaultH) * 0.5);
      halfU = [ux * hw, uy * hw, uz * hw];
      halfV = [vx * hh, vy * hh, vz * hh];
    }
    lights.push({
      kind: l.kind === "spot" ? "spot" : l.kind === "area" ? "area" : "point",
      position: [l.x, l.y, l.z],
      direction: dir,
      color: hexToLinear(l.color),
      intensity: Math.max(0, l.intensity),
      radius: Math.max(0.05, l.distance > 0 ? l.distance * 0.02 : 0.25),
      cosOuter: Math.cos(outerRad),
      cosInner: Math.cos(outerRad * 0.72),
      halfU,
      halfV,
    });
  }

  const w = createChunkWriter();
  writeHeader(w, options?.sceneName ?? "AmalgativeDraft");
  writeMaterials(w, materials);

  if (prototypes.length > 0) {
    w.line('    def Scope "Prototypes"');
    w.line("    {");
    for (const proto of prototypes) {
      w.line(`        def Mesh "${proto.name}"`);
      w.line("        {");
      w.line(`            rel material:binding = </Root/Materials/Mat_${proto.matIdx}>`);
      writeMeshArrays(
        w,
        "            ",
        proto.bucket.indices.length / 3,
        proto.bucket.indices,
        proto.bucket.positions,
        proto.bucket.normals,
        proto.bucket.colors,
        proto.bucket.hasNonWhiteCol,
      );
      w.line("        }");
    }
    w.line("    }");
    w.line("");
  }

  w.line('    def Xform "Geometry"');
  w.line("    {");
  for (const [mi, bucket] of [...meshBuckets.entries()].sort((a, b) => a[0] - b[0])) {
    if (bucket.indices.length === 0) continue;
    w.line(`        def Mesh "Mesh_${mi}"`);
    w.line("        {");
    w.line(`            rel material:binding = </Root/Materials/Mat_${mi}>`);
    writeMeshArrays(
      w,
      "            ",
      bucket.indices.length / 3,
      bucket.indices,
      bucket.positions,
      bucket.normals,
      bucket.colors,
      bucket.hasNonWhiteCol,
    );
    w.line("        }");
  }

  prototypes.forEach((proto, pi) => {
    proto.instanceMatrices.forEach((m, ii) => {
      w.line(`        def Xform "Inst_${pi}_${ii}" (`);
      w.line(`            prepend references = </Root/Prototypes/${proto.name}>`);
      w.line("            instanceable = true");
      w.line("        )");
      w.line("        {");
      w.line(`            matrix4d xformOp:transform = ${fmtThreeMatrix4(m)}`);
      w.line('            uniform token[] xformOpOrder = ["xformOp:transform"]');
      w.line("        }");
    });
  });
  w.line("    }");
  w.line("");

  writeLightsAndCamera(w, extractPathTraceEnvironment(rig), lights, extractPathTraceCamera(camera));
  return w.finish();
}

/**
 * Stream a Render Studio scene snapshot as bounded `.usda` string chunks with
 * quantized `(position, normal)` vertex welding so dense scenes stay compact
 * and never hit V8's maximum single-string length when passed to `Blob`.
 */
export function exportSceneSnapshotToUsdaChunks(
  snapshot: PathTraceSceneSnapshot,
  sceneName = "AmalgativeDraft",
): string[] {
  const w = createChunkWriter();
  writeHeader(w, sceneName);

  const mats = snapshot.materials.length > 0 ? snapshot.materials : [defaultMaterial()];
  writeMaterials(w, mats);

  const triGroups = new Map<number, number[]>();
  for (let ti = 0; ti < snapshot.triangleCount; ti++) {
    const mi = Math.min(mats.length - 1, Math.max(0, snapshot.triMatIndices[ti] ?? 0));
    let bucket = triGroups.get(mi);
    if (!bucket) {
      bucket = [];
      triGroups.set(mi, bucket);
    }
    bucket.push(ti);
  }

  w.line('    def Xform "Geometry"');
  w.line("    {");
  for (const [mi, tris] of [...triGroups.entries()].sort((a, b) => a[0] - b[0])) {
    const bucket = createWeldedBucket();
    for (const ti of tris) {
      const i0 = snapshot.indices[ti * 3]!;
      const i1 = snapshot.indices[ti * 3 + 1]!;
      const i2 = snapshot.indices[ti * 3 + 2]!;
      const addV = (vi: number) => {
        const o = vi * 3;
        return appendWeldedVertex(
          bucket,
          snapshot.positions[o] ?? 0,
          snapshot.positions[o + 1] ?? 0,
          snapshot.positions[o + 2] ?? 0,
          snapshot.normals[o] ?? 0,
          snapshot.normals[o + 1] ?? 0,
          snapshot.normals[o + 2] ?? 1,
          snapshot.colors[o] ?? 1,
          snapshot.colors[o + 1] ?? 1,
          snapshot.colors[o + 2] ?? 1,
        );
      };
      const wa = addV(i0);
      const wb = addV(i1);
      const wc = addV(i2);
      if (wa !== wb && wb !== wc && wa !== wc) bucket.indices.push(wa, wb, wc);
    }

    if (bucket.indices.length === 0) continue;
    w.line(`        def Mesh "Mesh_${mi}"`);
    w.line("        {");
    w.line(`            rel material:binding = </Root/Materials/Mat_${mi}>`);
    writeMeshArrays(
      w,
      "            ",
      bucket.indices.length / 3,
      bucket.indices,
      bucket.positions,
      bucket.normals,
      bucket.colors,
      bucket.hasNonWhiteCol,
    );
    w.line("        }");
  }
  w.line("    }");
  w.line("");

  writeLightsAndCamera(w, snapshot.env, snapshot.lights, snapshot.camera);
  return w.finish();
}

export function exportSceneSnapshotToUsda(
  snapshot: PathTraceSceneSnapshot,
  sceneName = "AmalgativeDraft",
): string {
  return exportSceneSnapshotToUsdaChunks(snapshot, sceneName).join("");
}

/**
 * OpenUSD ASCII (`.usda`) solid export for `SAVEAS` / `EXPORT` / `USDOUT`.
 */
export function exportUsda(drawing: Drawing, name?: string): MeshExport {
  const solids = meshableSolids(drawing);
  const rootName = sanitizePrimName(name || exportBaseName(drawing) || "amalgative");
  const lines: string[] = [
    "#usda 1.0",
    "(",
    `    doc = "Exported by ${PRODUCT_NAME} (${rootName})"`,
    '    defaultPrim = "Root"',
    "    metersPerUnit = 1",
    '    upAxis = "Z"',
    ")",
    "",
    'def Xform "Root"',
    "{",
  ];

  let totalTris = 0;

  solids.forEach((solid, si) => {
    const posIndex = new Map<string, number>();
    const pts: string[] = [];
    const fvc: string[] = [];
    const fvi: string[] = [];

    const intern = (x: number, y: number, z: number): number => {
      const k = `${fmt(x)},${fmt(y)},${fmt(z)}`;
      const existing = posIndex.get(k);
      if (existing !== undefined) return existing;
      const id = pts.length;
      pts.push(fmtVec3([x, y, z]));
      posIndex.set(k, id);
      return id;
    };

    for (const face of solidFacesOf(solid, TOLERANCE)) {
      if (face.length < 3) continue;
      const a = intern(face[0].x, face[0].y, face[0].z);
      for (let i = 1; i + 1 < face.length; i++) {
        const b = intern(face[i].x, face[i].y, face[i].z);
        const c = intern(face[i + 1].x, face[i + 1].y, face[i + 1].z);
        if (a !== b && b !== c && a !== c) {
          fvc.push("3");
          fvi.push(String(a), String(b), String(c));
          totalTris++;
        }
      }
    }

    if (fvc.length === 0) return;
    lines.push(`    def Mesh "Solid_${si}"`);
    lines.push("    {");
    lines.push(`        int[] faceVertexCounts = [${fvc.join(", ")}]`);
    lines.push(`        int[] faceVertexIndices = [${fvi.join(", ")}]`);
    lines.push(`        point3f[] points = [${pts.join(", ")}]`);
    lines.push("    }");
  });

  lines.push("}");

  return {
    text: lines.join("\n") + "\n",
    report: {
      solids: solids.length,
      triangles: totalTris,
      degraded: [t("export.mesh.parametricLost")],
    },
  };
}
