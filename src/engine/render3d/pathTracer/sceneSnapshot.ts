/**
 * Backend-agnostic 3D scene snapshot extractor for progressive path tracing.
 *
 * Produces flat, transferable typed arrays (`Float32Array` / `Uint32Array`)
 * shared across:
 *   - Stage 1: WebGL2 GPU BVH path tracer & CPU fallback path tracer
 *   - Stage 2: Native Tauri Rust `wgpu` hardware RT backend (Vulkan / Metal)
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
  OrthographicCamera,
  PerspectiveCamera,
  ShadowMaterial,
  Vector3,
  type BufferGeometry,
  type Camera,
  type Material,
  type Object3D,
  type Scene,
  type Texture,
} from "three";
import {
  clipPlaneVector,
  effectiveSectionBoxForCamera,
  iblPaletteForPreset,
  sunDirectionFromAngles,
  type BoxBounds3D,
  type LightingRigState,
} from "../lightingRig";
import { getCustomPathTraceHdr } from "./hdrDecode";
import { solarPosition } from "../solarCalc";
import { DEFAULT_STYLIZATION_STATE, type RenderStylizationState } from "../stylization";

const ATLAS_TILE_SIZE = 256;
const ATLAS_MAX_TILES = 32;
const ATLAS_MAX_COLS = 8;

export interface PathTraceTileRect {
  readonly fullWidth: number;
  readonly fullHeight: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

export interface PathTraceTextureAtlas {
  readonly width: number;
  readonly height: number;
  readonly tileSize: number;
  readonly cols: number;
  readonly rows: number;
  readonly tileCount: number;
  readonly data: Uint8Array;
}

export interface PathTraceMaterial {
  readonly albedo: readonly [number, number, number];
  readonly roughness: number;
  readonly metalness: number;
  readonly emissive: readonly [number, number, number];
  readonly transmission: number;
  readonly ior: number;
  readonly opacity: number;
  readonly albedoTexIndex: number;
  readonly roughnessTexIndex: number;
  readonly bumpTexIndex: number;
  readonly emissiveTexIndex?: number;
  readonly aoTexIndex?: number;
  readonly clearcoat?: number;
  readonly clearcoatRoughness?: number;
  readonly uvRepeat: readonly [number, number];
  readonly uvOffset: readonly [number, number];
}

export interface PathTraceEnvMap {
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array;
  readonly rotationRad?: number;
}

export interface PathTraceSectionBox {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

export interface PathTraceCamera {
  readonly kind: "perspective" | "orthographic";
  readonly position: readonly [number, number, number];
  readonly right: readonly [number, number, number];
  readonly up: readonly [number, number, number];
  readonly forward: readonly [number, number, number];
  readonly fovRad: number;
  readonly aspect: number;
  readonly orthoHalfW: number;
  readonly orthoHalfH: number;
  readonly apertureRadius?: number;
  readonly focusDistance?: number;
}

export interface PathTraceLight {
  readonly kind: "point" | "spot" | "area";
  readonly position: readonly [number, number, number];
  readonly direction: readonly [number, number, number];
  readonly color: readonly [number, number, number];
  readonly intensity: number;
  readonly radius: number;
  readonly cosOuter: number;
  readonly cosInner: number;
  readonly halfU: readonly [number, number, number];
  readonly halfV: readonly [number, number, number];
}

export interface PathTraceEnvironment {
  readonly sunDir: readonly [number, number, number];
  readonly sunColor: readonly [number, number, number];
  readonly sunIntensity: number;
  readonly sunAngularRadiusRad: number;
  readonly skyZenith: readonly [number, number, number];
  readonly skyHorizon: readonly [number, number, number];
  readonly groundColor: readonly [number, number, number];
  readonly iblIntensity: number;
  readonly exposure: number;
  readonly toneMapping: "none" | "aces" | "neutral";
  readonly shadowsEnabled: boolean;
  readonly clipPlane: readonly [number, number, number, number] | null;
  readonly sectionBox?: PathTraceSectionBox | null;
  readonly sectionPocheColor?: readonly [number, number, number];
  readonly envMap?: PathTraceEnvMap | null;
  readonly bloomIntensity?: number;
  readonly stylization?: RenderStylizationState;
}

export interface PathTraceSceneSnapshot {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly colors: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
  readonly triMatIndices: Uint32Array;
  readonly triangleCount: number;
  readonly vertexCount: number;
  readonly materials: readonly PathTraceMaterial[];
  readonly texAtlas: PathTraceTextureAtlas;
  readonly lights: readonly PathTraceLight[];
  readonly camera: PathTraceCamera;
  readonly env: PathTraceEnvironment;
  readonly bounds: {
    readonly min: readonly [number, number, number];
    readonly max: readonly [number, number, number];
  };
}

function emptyTextureAtlas(): PathTraceTextureAtlas {
  return {
    width: 1,
    height: 1,
    tileSize: 1,
    cols: 1,
    rows: 1,
    tileCount: 0,
    data: new Uint8Array([255, 255, 255, 255]),
  };
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function readRawPixelByte(
  raw: Uint8Array | Uint8ClampedArray | Float32Array | Uint16Array,
  idx: number,
  isFloat: boolean,
): number {
  const v = raw[idx] ?? 0;
  return isFloat ? clampByte(v * 255) : clampByte(v);
}

/**
 * Rasterize a Three.js `Texture` into a top-down `tileSize x tileSize` RGBA8 tile.
 * Row `0` corresponds to `v = 1`, row `tileSize - 1` corresponds to `v = 0`.
 * Supports raw `DataTexture` pixel buffers (browser + Node) and DOM images/canvases.
 */
function rasterizeTextureTile(tex: Texture, tileSize: number): Uint8Array | null {
  const img = tex.image as
    | {
        data?: Uint8Array | Uint8ClampedArray | Float32Array | Uint16Array;
        width?: number;
        height?: number;
        naturalWidth?: number;
        naturalHeight?: number;
        complete?: boolean;
      }
    | null
    | undefined;
  if (!img) return null;

  // Path 1: DataTexture / raw pixel buffer (works in Node/Vitest and browser).
  if (img.data && typeof img.width === "number" && typeof img.height === "number" && img.width > 0 && img.height > 0) {
    const srcW = Math.floor(img.width);
    const srcH = Math.floor(img.height);
    const raw = img.data;
    const isFloat = raw instanceof Float32Array;
    const channels = Math.max(1, Math.min(4, Math.floor(raw.length / (srcW * srcH))));
    const flipY = tex.flipY === true;
    const out = new Uint8Array(tileSize * tileSize * 4);

    for (let ty = 0; ty < tileSize; ty++) {
      const vFrac = (ty + 0.5) / tileSize;
      const srcY = flipY ? vFrac * (srcH - 1) : (1 - vFrac) * (srcH - 1);
      const y0 = Math.max(0, Math.min(srcH - 1, Math.floor(srcY)));
      const y1 = Math.max(0, Math.min(srcH - 1, y0 + 1));
      const fy = srcY - y0;

      for (let tx = 0; tx < tileSize; tx++) {
        const uFrac = (tx + 0.5) / tileSize;
        const srcX = uFrac * (srcW - 1);
        const x0 = Math.max(0, Math.min(srcW - 1, Math.floor(srcX)));
        const x1 = Math.max(0, Math.min(srcW - 1, x0 + 1));
        const fx = srcX - x0;

        const i00 = (y0 * srcW + x0) * channels;
        const i10 = (y0 * srcW + x1) * channels;
        const i01 = (y1 * srcW + x0) * channels;
        const i11 = (y1 * srcW + x1) * channels;
        const dst = (ty * tileSize + tx) * 4;

        for (let c = 0; c < 4; c++) {
          let s00: number;
          let s10: number;
          let s01: number;
          let s11: number;
          if (c < channels) {
            s00 = readRawPixelByte(raw, i00 + c, isFloat);
            s10 = readRawPixelByte(raw, i10 + c, isFloat);
            s01 = readRawPixelByte(raw, i01 + c, isFloat);
            s11 = readRawPixelByte(raw, i11 + c, isFloat);
          } else if (c < 3 && channels === 1) {
            s00 = readRawPixelByte(raw, i00, isFloat);
            s10 = readRawPixelByte(raw, i10, isFloat);
            s01 = readRawPixelByte(raw, i01, isFloat);
            s11 = readRawPixelByte(raw, i11, isFloat);
          } else if (c < 3) {
            s00 = 0; s10 = 0; s01 = 0; s11 = 0;
          } else {
            s00 = 255; s10 = 255; s01 = 255; s11 = 255;
          }
          const top = s00 * (1 - fx) + s10 * fx;
          const bot = s01 * (1 - fx) + s11 * fx;
          out[dst + c] = clampByte(top * (1 - fy) + bot * fy);
        }
      }
    }
    return out;
  }

  // Path 2: Browser image / canvas / ImageBitmap / OffscreenCanvas.
  if (typeof document === "undefined") return null;
  if ("complete" in img && img.complete === false) return null;
  const imgW = img.naturalWidth ?? img.width ?? 0;
  const imgH = img.naturalHeight ?? img.height ?? 0;
  if (imgW <= 0 || imgH <= 0) return null;

  try {
    const canvas = document.createElement("canvas");
    canvas.width = tileSize;
    canvas.height = tileSize;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    if (tex.flipY === false) {
      ctx.translate(0, tileSize);
      ctx.scale(1, -1);
    }
    ctx.drawImage(tex.image as CanvasImageSource, 0, 0, tileSize, tileSize);
    const id = ctx.getImageData(0, 0, tileSize, tileSize);
    return new Uint8Array(id.data.buffer, id.data.byteOffset, id.data.byteLength).slice();
  } catch {
    return null;
  }
}

function packTextureAtlas(tiles: readonly Uint8Array[], tileSize: number): PathTraceTextureAtlas {
  const tileCount = tiles.length;
  if (tileCount === 0) return emptyTextureAtlas();
  const cols = Math.min(ATLAS_MAX_COLS, tileCount);
  const rows = Math.ceil(tileCount / cols);
  const width = cols * tileSize;
  const height = rows * tileSize;
  const data = new Uint8Array(width * height * 4);
  data.fill(255);

  for (let i = 0; i < tileCount; i++) {
    const tile = tiles[i]!;
    const cx = i % cols;
    const cy = Math.floor(i / cols);
    const dstOriginX = cx * tileSize;
    const dstOriginY = cy * tileSize;
    for (let y = 0; y < tileSize; y++) {
      const srcStart = y * tileSize * 4;
      const dstStart = ((dstOriginY + y) * width + dstOriginX) * 4;
      data.set(tile.subarray(srcStart, srcStart + tileSize * 4), dstStart);
    }
  }

  return { width, height, tileSize, cols, rows, tileCount, data };
}

function hexToLinear(hex: number): [number, number, number] {
  const c = new Color(hex);
  return [c.r, c.g, c.b];
}

function materialKey(m: PathTraceMaterial): string {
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
    m.albedoTexIndex,
    m.roughnessTexIndex,
    m.bumpTexIndex,
    m.emissiveTexIndex ?? -1,
    m.aoTexIndex ?? -1,
    (m.clearcoat ?? 0).toFixed(3),
    (m.clearcoatRoughness ?? 0.1).toFixed(3),
    m.uvRepeat[0].toFixed(3),
    m.uvRepeat[1].toFixed(3),
    m.uvOffset[0].toFixed(3),
    m.uvOffset[1].toFixed(3),
  ].join("|");
}

function textureUvTransform(tex: Texture | null | undefined): {
  uvRepeat: readonly [number, number];
  uvOffset: readonly [number, number];
} {
  if (!tex) return { uvRepeat: [1, 1], uvOffset: [0, 0] };
  return {
    uvRepeat: [tex.repeat?.x ?? 1, tex.repeat?.y ?? 1],
    uvOffset: [tex.offset?.x ?? 0, tex.offset?.y ?? 0],
  };
}

function convertMaterial(
  mat: Material | undefined,
  rig: LightingRigState,
  registerTex: (tex: Texture | null | undefined) => number,
): PathTraceMaterial {
  if (!mat) {
    return {
      albedo: [0.72, 0.72, 0.72],
      roughness: rig.defaultRoughness,
      metalness: rig.defaultMetalness,
      emissive: [0, 0, 0],
      transmission: 0,
      ior: 1.5,
      opacity: 1,
      albedoTexIndex: -1,
      roughnessTexIndex: -1,
      bumpTexIndex: -1,
      emissiveTexIndex: -1,
      aoTexIndex: -1,
      clearcoat: 0,
      clearcoatRoughness: 0.1,
      uvRepeat: [1, 1],
      uvOffset: [0, 0],
    };
  }
  const opacity = typeof mat.opacity === "number" ? mat.opacity : 1;
  if (mat instanceof MeshPhysicalMaterial) {
    const ei = mat.emissiveIntensity ?? 1;
    const primaryTex = mat.map ?? mat.roughnessMap ?? mat.bumpMap ?? mat.normalMap;
    const physTrans = mat.transmission ?? 0;
    const transmission =
      physTrans > 0
        ? physTrans
        : mat.transparent && opacity < 0.98
          ? Math.max(0.08, Math.min(0.95, 1 - opacity))
          : 0;
    return {
      albedo: [mat.color.r, mat.color.g, mat.color.b],
      roughness: mat.roughness,
      metalness: mat.metalness,
      emissive: [mat.emissive.r * ei, mat.emissive.g * ei, mat.emissive.b * ei],
      transmission,
      ior: mat.ior ?? 1.5,
      opacity,
      albedoTexIndex: registerTex(mat.map),
      roughnessTexIndex: registerTex(mat.roughnessMap),
      bumpTexIndex: registerTex(mat.bumpMap ?? mat.normalMap),
      emissiveTexIndex: registerTex(mat.emissiveMap),
      aoTexIndex: registerTex(mat.aoMap),
      clearcoat: Math.max(0, Math.min(1, mat.clearcoat ?? 0)),
      clearcoatRoughness: Math.max(0.04, Math.min(1, mat.clearcoatRoughness ?? 0.1)),
      ...textureUvTransform(primaryTex),
    };
  }
  if (mat instanceof MeshStandardMaterial) {
    const ei = mat.emissiveIntensity ?? 1;
    const primaryTex = mat.map ?? mat.roughnessMap ?? mat.bumpMap ?? mat.normalMap;
    return {
      albedo: [mat.color.r, mat.color.g, mat.color.b],
      roughness: mat.roughness,
      metalness: mat.metalness,
      emissive: [mat.emissive.r * ei, mat.emissive.g * ei, mat.emissive.b * ei],
      transmission: mat.transparent && opacity < 0.98 ? Math.max(0.08, Math.min(0.95, 1 - opacity)) : 0,
      ior: 1.5,
      opacity,
      albedoTexIndex: registerTex(mat.map),
      roughnessTexIndex: registerTex(mat.roughnessMap),
      bumpTexIndex: registerTex(mat.bumpMap ?? mat.normalMap),
      emissiveTexIndex: registerTex(mat.emissiveMap),
      aoTexIndex: registerTex(mat.aoMap),
      clearcoat: 0,
      clearcoatRoughness: 0.1,
      ...textureUvTransform(primaryTex),
    };
  }
  if (mat instanceof MeshBasicMaterial) {
    return {
      albedo: [mat.color.r, mat.color.g, mat.color.b],
      roughness: 0.9,
      metalness: 0,
      emissive: [mat.color.r * 0.25, mat.color.g * 0.25, mat.color.b * 0.25],
      transmission: mat.transparent && opacity < 0.98 ? Math.max(0.08, Math.min(0.95, 1 - opacity)) : 0,
      ior: 1.5,
      opacity,
      albedoTexIndex: registerTex(mat.map),
      roughnessTexIndex: -1,
      bumpTexIndex: -1,
      emissiveTexIndex: -1,
      aoTexIndex: -1,
      clearcoat: 0,
      clearcoatRoughness: 0.1,
      ...textureUvTransform(mat.map),
    };
  }
  return {
    albedo: [0.72, 0.72, 0.72],
    roughness: rig.defaultRoughness,
    metalness: rig.defaultMetalness,
    emissive: [0, 0, 0],
    transmission: mat.transparent && opacity < 0.98 ? Math.max(0.08, Math.min(0.95, 1 - opacity)) : 0,
    ior: 1.5,
    opacity,
    albedoTexIndex: -1,
    roughnessTexIndex: -1,
    bumpTexIndex: -1,
    emissiveTexIndex: -1,
    aoTexIndex: -1,
    clearcoat: 0,
    clearcoatRoughness: 0.1,
    uvRepeat: [1, 1],
    uvOffset: [0, 0],
  };
}

export function extractPathTraceCamera(
  camera: Camera,
  aspectOverride?: number,
  dofOpts?: {
    readonly focusDistance?: number;
    readonly dofAperture?: number;
    readonly dofFocusScale?: number;
    readonly twoPointPerspective?: boolean;
  },
): PathTraceCamera {
  camera.updateMatrixWorld();
  const right = new Vector3();
  const up = new Vector3();
  const back = new Vector3();
  camera.matrixWorld.extractBasis(right, up, back);
  right.normalize();
  up.normalize();
  const forward = back.clone().negate().normalize();
  const pos = new Vector3();
  pos.setFromMatrixPosition(camera.matrixWorld);

  if (dofOpts?.twoPointPerspective && !(camera instanceof OrthographicCamera)) {
    const hLen = Math.hypot(forward.x, forward.y);
    if (hLen > 1e-4) {
      forward.set(forward.x / hLen, forward.y / hLen, 0);
      up.set(0, 0, 1);
      right.crossVectors(forward, up).normalize();
    }
  }

  const dofAmt = Math.max(0, Math.min(1, dofOpts?.dofAperture ?? 0));
  const focusScale = Math.max(0.25, Math.min(2.5, dofOpts?.dofFocusScale ?? 1));
  const baseFocus = Math.max(1e-2, dofOpts?.focusDistance ?? 10);
  const focusDistance = baseFocus * focusScale;
  const apertureRadius = dofAmt > 1e-4 ? focusDistance * 0.025 * dofAmt : 0;

  if (camera instanceof OrthographicCamera) {
    const halfH = Math.max(1e-3, (camera.top - camera.bottom) * 0.5 / Math.max(1e-4, camera.zoom));
    const halfW =
      aspectOverride !== undefined
        ? halfH * aspectOverride
        : Math.max(1e-3, (camera.right - camera.left) * 0.5 / Math.max(1e-4, camera.zoom));
    return {
      kind: "orthographic",
      position: [pos.x, pos.y, pos.z],
      right: [right.x, right.y, right.z],
      up: [up.x, up.y, up.z],
      forward: [forward.x, forward.y, forward.z],
      fovRad: (45 * Math.PI) / 180,
      aspect: halfW / Math.max(1e-4, halfH),
      orthoHalfW: halfW,
      orthoHalfH: halfH,
      apertureRadius: 0,
      focusDistance,
    };
  }

  const persp = camera instanceof PerspectiveCamera ? camera : null;
  const fovRad = ((persp?.fov ?? 45) * Math.PI) / 180;
  const aspect = Math.max(0.1, aspectOverride ?? persp?.aspect ?? 16 / 9);
  return {
    kind: "perspective",
    position: [pos.x, pos.y, pos.z],
    right: [right.x, right.y, right.z],
    up: [up.x, up.y, up.z],
    forward: [forward.x, forward.y, forward.z],
    fovRad,
    aspect,
    orthoHalfW: 1,
    orthoHalfH: 1,
    apertureRadius,
    focusDistance,
  };
}

export interface PathTraceEnvCdf {
  readonly width: number;
  readonly height: number;
  readonly totalWeight: number;
  /** RGBA32F row-major table: .r = conditionalCdf, .g = marginalCdf[y], .b = normWeight, .a = sinTheta. */
  readonly data: Float32Array;
}

const envCdfCache = new WeakMap<Float32Array, PathTraceEnvCdf | null>();

/**
 * Build a compact 2D equirectangular HDRI importance-sampling CDF table
 * (up to `maxW x maxH`) for unbiased MIS environment NEE.
 */
export function buildHdriImportanceTable(
  envMap: PathTraceEnvMap,
  maxW = 128,
  maxH = 64,
): PathTraceEnvCdf | null {
  const { width, height, data } = envMap;
  if (width < 2 || height < 2 || data.length < width * height * 4) return null;
  if (envCdfCache.has(data)) {
    return envCdfCache.get(data) ?? null;
  }
  const cw = Math.max(2, Math.min(maxW, width));
  const ch = Math.max(2, Math.min(maxH, height));
  const weights = new Float32Array(cw * ch);
  const rowSums = new Float32Array(ch);
  let totalWeight = 0;

  for (let cy = 0; cy < ch; cy++) {
    const sy0 = Math.floor((cy * height) / ch);
    const sy1 = Math.max(sy0 + 1, Math.floor(((cy + 1) * height) / ch));
    const v = (cy + 0.5) / ch;
    const sinT = Math.max(0.005, Math.sin(v * Math.PI));
    let rowSum = 0;
    for (let cx = 0; cx < cw; cx++) {
      const sx0 = Math.floor((cx * width) / cw);
      const sx1 = Math.max(sx0 + 1, Math.floor(((cx + 1) * width) / cw));
      let lumaSum = 0;
      let count = 0;
      for (let sy = sy0; sy < sy1 && sy < height; sy++) {
        for (let sx = sx0; sx < sx1 && sx < width; sx++) {
          const idx = (sy * width + sx) * 4;
          const r = data[idx] ?? 0;
          const g = data[idx + 1] ?? 0;
          const b = data[idx + 2] ?? 0;
          if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
            lumaSum += Math.max(0, r * 0.2126 + g * 0.7152 + b * 0.0722);
            count++;
          }
        }
      }
      const w = count > 0 ? Math.min(1000, (lumaSum / count) * sinT) : 0;
      weights[cy * cw + cx] = w;
      rowSum += w;
    }
    rowSums[cy] = rowSum;
    totalWeight += rowSum;
  }

  if (totalWeight <= 1e-6) {
    envCdfCache.set(data, null);
    return null;
  }

  const out = new Float32Array(cw * ch * 4);
  let marginalAcc = 0;
  for (let cy = 0; cy < ch; cy++) {
    const rowSum = rowSums[cy]!;
    marginalAcc += rowSum / totalWeight;
    const marginalCdf = cy === ch - 1 ? 1 : Math.min(1, marginalAcc);
    const v = (cy + 0.5) / ch;
    const sinT = Math.max(0.005, Math.sin(v * Math.PI));
    let condAcc = 0;
    for (let cx = 0; cx < cw; cx++) {
      const w = weights[cy * cw + cx]!;
      condAcc += rowSum > 1e-8 ? w / rowSum : 1 / cw;
      const condCdf = cx === cw - 1 ? 1 : Math.min(1, condAcc);
      const base = (cy * cw + cx) * 4;
      out[base] = condCdf;
      out[base + 1] = marginalCdf;
      out[base + 2] = w / totalWeight;
      out[base + 3] = sinT;
    }
  }

  const result: PathTraceEnvCdf = { width: cw, height: ch, totalWeight, data: out };
  envCdfCache.set(data, result);
  return result;
}

export function extractHdriDominantLight(
  envMap: PathTraceEnvMap,
): { readonly dir: readonly [number, number, number]; readonly color: readonly [number, number, number]; readonly intensity: number } | null {
  const { width, height, data } = envMap;
  if (width < 2 || height < 2 || data.length < width * height * 4) return null;
  const rot = envMap.rotationRad ?? 0;
  const stepX = Math.max(1, Math.floor(width / 128));
  const stepY = Math.max(1, Math.floor(height / 64));

  let weightedSum = 0;
  let weightTotal = 0;
  let peakLuma = 0;
  let peakX = 0;
  let peakY = 0;
  let peakR = 1;
  let peakG = 1;
  let peakB = 1;

  for (let y = 0; y < height; y += stepY) {
    const v = y / Math.max(1, height - 1);
    const theta = v * Math.PI;
    const sinT = Math.max(0.01, Math.sin(theta));
    const cosT = Math.cos(theta);
    for (let x = 0; x < width; x += stepX) {
      const idx = (y * width + x) * 4;
      const r = data[idx] ?? 0;
      const g = data[idx + 1] ?? 0;
      const b = data[idx + 2] ?? 0;
      if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) continue;
      const luma = Math.max(0, r * 0.2126 + g * 0.7152 + b * 0.0722);
      weightedSum += luma * sinT;
      weightTotal += sinT;
      if (cosT >= -0.05 && luma > peakLuma) {
        peakLuma = luma;
        peakX = x;
        peakY = y;
        peakR = Math.max(0.01, r);
        peakG = Math.max(0.01, g);
        peakB = Math.max(0.01, b);
      }
    }
  }

  const meanLuma = weightTotal > 0 ? weightedSum / weightTotal : 0;
  if (peakLuma <= 0.2 || peakLuma <= meanLuma * 3.0) return null;

  const u = (peakX + 0.5) / width;
  const v = peakY / Math.max(1, height - 1);
  const phi = (0.5 - u) * Math.PI * 2 - rot;
  const theta = v * Math.PI;
  const sinT = Math.sin(theta);
  const dx = sinT * Math.cos(phi);
  const dy = sinT * Math.sin(phi);
  const dz = Math.cos(theta);
  const dl = Math.hypot(dx, dy, dz) || 1;
  const maxC = Math.max(peakR, peakG, peakB, 1e-4);
  const intensity = Math.max(0.8, Math.min(6.0, (peakLuma / Math.max(0.5, meanLuma)) * 0.25));
  return {
    dir: [dx / dl, dy / dl, dz / dl],
    color: [peakR / maxC, peakG / maxC, peakB / maxC],
    intensity,
  };
}

export function extractPathTraceEnvironment(
  rig: LightingRigState,
  sceneBounds?: BoxBounds3D | null,
  camera?: PathTraceCamera | null,
): PathTraceEnvironment {
  let az = rig.sunAzimuth;
  let el = rig.sunElevation;
  let sunColor = hexToLinear(rig.keyColor);
  const pal = iblPaletteForPreset(rig.preset);
  let skyZenith = hexToLinear(pal.ceiling);
  let skyHorizon = hexToLinear(pal.horizon);
  const groundColor = hexToLinear(pal.floor);

  if (rig.solar.enabled) {
    const sp = solarPosition(rig.solar);
    if (sp.isDaylight) {
      az = sp.azimuthDeg;
      el = Math.max(3, sp.elevationDeg);
      sunColor = hexToLinear(sp.sunColorHex);
      skyZenith = hexToLinear(sp.skyZenithHex);
      skyHorizon = hexToLinear(sp.skyHorizonHex);
    } else {
      az = rig.moonAzimuth;
      el = Math.max(5, rig.moonElevation);
      sunColor = [0.55, 0.68, 0.92];
      skyZenith = [0.02, 0.03, 0.08];
      skyHorizon = [0.05, 0.07, 0.14];
    }
  }

  const sunDir = sunDirectionFromAngles(az, el);
  const clip = clipPlaneVector(rig.clipPlane);
  const clipPlane: [number, number, number, number] | null = clip
    ? [clip.normal[0], clip.normal[1], clip.normal[2], clip.constant]
    : null;

  let sectionBox: PathTraceSectionBox | null = null;
  if (rig.sectionBox?.enabled && sceneBounds) {
    const camDir = camera
      ? { x: -camera.forward[0], y: -camera.forward[1], z: -camera.forward[2] }
      : null;
    const effBox = effectiveSectionBoxForCamera(rig.sectionBox, camDir);
    const sx = Math.max(1e-3, sceneBounds.maxX - sceneBounds.minX);
    const sy = Math.max(1e-3, sceneBounds.maxY - sceneBounds.minY);
    const sz = Math.max(1e-3, sceneBounds.maxZ - sceneBounds.minZ);
    const loX = Math.max(0, Math.min(0.98, effBox.minX));
    const hiX = Math.max(loX + 0.02, Math.min(1, effBox.maxX));
    const loY = Math.max(0, Math.min(0.98, effBox.minY));
    const hiY = Math.max(loY + 0.02, Math.min(1, effBox.maxY));
    const loZ = Math.max(0, Math.min(0.98, effBox.minZ));
    const hiZ = Math.max(loZ + 0.02, Math.min(1, effBox.maxZ));
    sectionBox = {
      min: [
        sceneBounds.minX + loX * sx,
        sceneBounds.minY + loY * sy,
        sceneBounds.minZ + loZ * sz,
      ],
      max: [
        sceneBounds.minX + hiX * sx,
        sceneBounds.minY + hiY * sy,
        sceneBounds.minZ + hiZ * sz,
      ],
    };
  }
  const sectionPocheColor = hexToLinear(rig.sectionPocheColor ?? 0x262b33);

  const cachedHdr = getCustomPathTraceHdr(rig.customEnvUrl);
  const envMap: PathTraceEnvMap | null = cachedHdr
    ? {
        ...cachedHdr,
        rotationRad: ((rig.envRotationDeg ?? 0) * Math.PI) / 180,
      }
    : null;

  const hdriPeak = envMap ? extractHdriDominantLight(envMap) : null;

  return {
    sunDir: hdriPeak ? hdriPeak.dir : sunDir,
    sunColor: hdriPeak ? hdriPeak.color : sunColor,
    sunIntensity: hdriPeak ? hdriPeak.intensity : rig.keyIntensity,
    sunAngularRadiusRad: (Math.max(0.5, Math.min(8, rig.shadowRadius || 2)) * Math.PI) / 180,
    skyZenith,
    skyHorizon,
    groundColor,
    iblIntensity: rig.iblEnabled ? Math.max(0.1, rig.iblIntensity) : 0.15,
    exposure: Math.max(0.1, rig.exposure),
    toneMapping: rig.toneMapping === "none" ? "none" : rig.toneMapping === "neutral" ? "neutral" : "aces",
    shadowsEnabled: rig.shadowsEnabled,
    clipPlane,
    sectionBox,
    sectionPocheColor,
    envMap,
    bloomIntensity: Math.max(0, Math.min(1, rig.bloomIntensity ?? 0)),
    stylization: rig.stylization ? { ...rig.stylization } : DEFAULT_STYLIZATION_STATE,
  };
}

function isExcluded(obj: Object3D, excluded: ReadonlySet<Object3D> | undefined): boolean {
  let cur: Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return true;
    if (excluded?.has(cur)) return true;
    if (cur.userData?.isHelper || cur.userData?.noPathTrace) return true;
    cur = cur.parent;
  }
  return false;
}

export function extractPathTraceScene(
  scene: Scene,
  camera: Camera,
  rig: LightingRigState,
  options?: {
    excludeObjects?: ReadonlySet<Object3D>;
    aspect?: number;
  },
): PathTraceSceneSnapshot {
  scene.updateMatrixWorld(true);

  const posOut: number[] = [];
  const normOut: number[] = [];
  const colOut: number[] = [];
  const uvOut: number[] = [];
  const idxOut: number[] = [];
  const matIdxOut: number[] = [];
  const materials: PathTraceMaterial[] = [];
  const matLookup = new Map<string, number>();
  const texLookup = new Map<Texture, number>();
  const texTiles: Uint8Array[] = [];

  const registerTex = (tex: Texture | null | undefined): number => {
    if (!tex) return -1;
    const existing = texLookup.get(tex);
    if (existing !== undefined) return existing;
    if (texTiles.length >= ATLAS_MAX_TILES) return -1;
    const tile = rasterizeTextureTile(tex, ATLAS_TILE_SIZE);
    if (!tile) {
      texLookup.set(tex, -1);
      return -1;
    }
    const id = texTiles.length;
    texTiles.push(tile);
    texLookup.set(tex, id);
    return id;
  };

  const registerMat = (mat: Material | undefined): number => {
    const converted = convertMaterial(mat, rig, registerTex);
    const k = materialKey(converted);
    const found = matLookup.get(k);
    if (found !== undefined) return found;
    const id = materials.length;
    materials.push(converted);
    matLookup.set(k, id);
    return id;
  };

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  const tmpPos = new Vector3();
  const tmpNorm = new Vector3();
  const instMat = new Matrix4();
  const worldMat = new Matrix4();
  const normalMat = new Matrix3();

  const emitGeometry = (
    geom: BufferGeometry,
    meshMat: Material | Material[],
    matrix: Matrix4,
  ) => {
    const posAttr = geom.getAttribute("position");
    if (!posAttr || posAttr.count < 3) return;
    const normAttr = geom.getAttribute("normal");
    const colAttr = geom.getAttribute("color");
    const uvAttr = geom.getAttribute("uv");
    const idxAttr = geom.getIndex();
    const totalIndices = idxAttr ? idxAttr.count : posAttr.count;
    if (totalIndices < 3) return;

    const matArr = Array.isArray(meshMat) ? meshMat : [meshMat];
    const groups =
      geom.groups && geom.groups.length > 0
        ? geom.groups
        : [{ start: 0, count: totalIndices, materialIndex: 0 }];

    normalMat.getNormalMatrix(matrix);
    const baseVertex = posOut.length / 3;

    for (let i = 0; i < posAttr.count; i++) {
      tmpPos.fromBufferAttribute(posAttr, i).applyMatrix4(matrix);
      posOut.push(tmpPos.x, tmpPos.y, tmpPos.z);
      if (tmpPos.x < minX) minX = tmpPos.x;
      if (tmpPos.y < minY) minY = tmpPos.y;
      if (tmpPos.z < minZ) minZ = tmpPos.z;
      if (tmpPos.x > maxX) maxX = tmpPos.x;
      if (tmpPos.y > maxY) maxY = tmpPos.y;
      if (tmpPos.z > maxZ) maxZ = tmpPos.z;

      if (normAttr) {
        tmpNorm.fromBufferAttribute(normAttr, i).applyMatrix3(normalMat).normalize();
        normOut.push(tmpNorm.x, tmpNorm.y, tmpNorm.z);
      } else {
        normOut.push(0, 0, 1);
      }

      if (colAttr) {
        colOut.push(colAttr.getX(i), colAttr.getY(i), colAttr.getZ(i));
      } else {
        colOut.push(1, 1, 1);
      }

      if (uvAttr) {
        uvOut.push(uvAttr.getX(i), uvAttr.getY(i));
      } else {
        const ax = Math.abs(normAttr ? tmpNorm.x : 0);
        const ay = Math.abs(normAttr ? tmpNorm.y : 0);
        const az = Math.abs(normAttr ? tmpNorm.z : 1);
        const uvScale = 0.08;
        if (ax >= ay && ax >= az) {
          uvOut.push(tmpPos.y * uvScale, tmpPos.z * uvScale);
        } else if (ay >= ax && ay >= az) {
          uvOut.push(tmpPos.x * uvScale, tmpPos.z * uvScale);
        } else {
          uvOut.push(tmpPos.x * uvScale, tmpPos.y * uvScale);
        }
      }
    }

    for (const grp of groups) {
      const m = matArr[grp.materialIndex ?? 0] ?? matArr[0];
      if (
        !m ||
        m instanceof ShadowMaterial ||
        m.depthTest === false ||
        (typeof m.opacity === "number" && m.opacity <= 0.01)
      ) {
        continue;
      }
      const mId = registerMat(m);
      const start = Math.max(0, grp.start);
      const end = Math.min(totalIndices, grp.start + (Number.isFinite(grp.count) ? grp.count : totalIndices));
      for (let i = start; i + 2 < end; i += 3) {
        const a = baseVertex + (idxAttr ? idxAttr.getX(i) : i);
        const b = baseVertex + (idxAttr ? idxAttr.getX(i + 1) : i + 1);
        const c = baseVertex + (idxAttr ? idxAttr.getX(i + 2) : i + 2);
        idxOut.push(a, b, c);
        matIdxOut.push(mId);

        if (!normAttr) {
          const ax = posOut[a * 3]!;
          const ay = posOut[a * 3 + 1]!;
          const az = posOut[a * 3 + 2]!;
          const e1x = posOut[b * 3]! - ax;
          const e1y = posOut[b * 3 + 1]! - ay;
          const e1z = posOut[b * 3 + 2]! - az;
          const e2x = posOut[c * 3]! - ax;
          const e2y = posOut[c * 3 + 1]! - ay;
          const e2z = posOut[c * 3 + 2]! - az;
          let nx = e1y * e2z - e1z * e2y;
          let ny = e1z * e2x - e1x * e2z;
          let nz = e1x * e2y - e1y * e2x;
          const nl = Math.hypot(nx, ny, nz) || 1;
          nx /= nl;
          ny /= nl;
          nz /= nl;
          for (const vi of [a, b, c]) {
            normOut[vi * 3] = nx;
            normOut[vi * 3 + 1] = ny;
            normOut[vi * 3 + 2] = nz;
          }
        }
      }
    }
  };

  scene.traverse((obj) => {
    if (isExcluded(obj, options?.excludeObjects)) return;
    if (obj instanceof InstancedMesh) {
      for (let i = 0; i < obj.count; i++) {
        obj.getMatrixAt(i, instMat);
        worldMat.multiplyMatrices(obj.matrixWorld, instMat);
        emitGeometry(obj.geometry, obj.material, worldMat);
      }
    } else if (obj instanceof Mesh) {
      emitGeometry(obj.geometry, obj.material, obj.matrixWorld);
    }
  });

  const lights = extractPathTraceLights(rig);

  const bounds =
    minX <= maxX
      ? { min: [minX, minY, minZ] as readonly [number, number, number], max: [maxX, maxY, maxZ] as readonly [number, number, number] }
      : { min: [0, 0, 0] as readonly [number, number, number], max: [0, 0, 0] as readonly [number, number, number] };
  const boxBounds: BoxBounds3D | null =
    minX <= maxX
      ? { minX, minY, minZ, maxX, maxY, maxZ }
      : null;
  const cx = (bounds.min[0] + bounds.max[0]) * 0.5;
  const cy = (bounds.min[1] + bounds.max[1]) * 0.5;
  const cz = (bounds.min[2] + bounds.max[2]) * 0.5;
  const camWorld = new Vector3();
  camera.updateMatrixWorld();
  camWorld.setFromMatrixPosition(camera.matrixWorld);
  const autoFocusDist =
    rig.dofFocusDistanceWorld !== null && rig.dofFocusDistanceWorld > 0
      ? rig.dofFocusDistanceWorld
      : boxBounds
        ? Math.max(0.5, Math.hypot(camWorld.x - cx, camWorld.y - cy, camWorld.z - cz))
        : 10;

  const ptCamera = extractPathTraceCamera(camera, options?.aspect, {
    focusDistance: autoFocusDist,
    dofAperture: rig.dofAperture ?? 0,
    dofFocusScale: rig.dofFocusScale ?? 1,
    twoPointPerspective: rig.twoPointPerspective,
  });

  return {
    positions: new Float32Array(posOut),
    normals: new Float32Array(normOut),
    colors: new Float32Array(colOut),
    uvs: new Float32Array(uvOut),
    indices: new Uint32Array(idxOut),
    triMatIndices: new Uint32Array(matIdxOut),
    triangleCount: Math.floor(idxOut.length / 3),
    vertexCount: Math.floor(posOut.length / 3),
    materials,
    texAtlas: packTextureAtlas(texTiles, ATLAS_TILE_SIZE),
    lights,
    camera: ptCamera,
    env: extractPathTraceEnvironment(rig, boxBounds, ptCamera),
    bounds,
  };
}

export function extractPathTraceLights(rig: LightingRigState): PathTraceLight[] {
  const lights: PathTraceLight[] = [];
  for (const l of rig.sceneLights ?? []) {
    if (!l.enabled) continue;
    const dx = (l.targetX ?? l.x) - l.x;
    const dy = (l.targetY ?? l.y) - l.y;
    const dz = (l.targetZ ?? l.z - 1) - l.z;
    const dl = Math.hypot(dx, dy, dz) || 1;
    const dir: readonly [number, number, number] = [dx / dl, dy / dl, dz / dl];
    const outerRad = ((l.angleDeg ?? 35) * Math.PI) / 180;
    const innerRad = outerRad * 0.72;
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
      cosInner: Math.cos(innerRad),
      halfU,
      halfV,
    });
  }
  return lights;
}

/**
 * Re-extract `PathTraceMaterial[]` in the exact same deterministic traversal order
 * as `extractPathTraceScene`, enabling zero-BVH-rebuild material updates.
 */
export function extractPathTraceMaterials(
  scene: Scene,
  rig: LightingRigState,
  options?: {
    readonly excludeObjects?: ReadonlySet<Object3D>;
    readonly prevMaterials?: readonly PathTraceMaterial[];
  },
): PathTraceMaterial[] {
  const mats: PathTraceMaterial[] = [];
  const lookup = new Map<string, number>();
  const noopTex = () => -1;
  const register = (mat: Material | undefined) => {
    const converted = convertMaterial(mat, rig, noopTex);
    const prev = options?.prevMaterials?.[mats.length];
    const merged: PathTraceMaterial =
      prev &&
      prev.albedoTexIndex >= 0
        ? {
            ...converted,
            albedoTexIndex: prev.albedoTexIndex,
            roughnessTexIndex: prev.roughnessTexIndex,
            bumpTexIndex: prev.bumpTexIndex,
            ...(prev.emissiveTexIndex !== undefined ? { emissiveTexIndex: prev.emissiveTexIndex } : {}),
            ...(prev.aoTexIndex !== undefined ? { aoTexIndex: prev.aoTexIndex } : {}),
          }
        : converted;
    const k = materialKey(merged);
    if (!lookup.has(k)) {
      lookup.set(k, mats.length);
      mats.push(merged);
    }
  };

  scene.traverse((obj) => {
    if (isExcluded(obj, options?.excludeObjects)) return;
    if (obj instanceof InstancedMesh || obj instanceof Mesh) {
      const m = obj.material;
      if (Array.isArray(m)) {
        for (const item of m) register(item);
      } else {
        register(m);
      }
    }
  });
  return mats;
}
