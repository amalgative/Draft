/**
 * Pure TypeScript CPU progressive path tracer & bilateral denoiser.
 *
 * Serves two roles:
 *   1. Deterministic software fallback when WebGL2 float accumulation buffers
 *      and native Rust `wgpu` hardware RT are both unavailable.
 *   2. Headless pixel-level test harness for Vitest/jsdom.
 *
 * Shares the exact `PathTraceSceneSnapshot` and `FlatBvh` layout used by the
 * WebGL2 GPU tracer and Stage 2's native Tauri Rust `wgpu` backend.
 */

import { buildFlatBvh, traceBvhRay, type FlatBvh } from "./bvh";
import { applyCpuStylizationFrame, isStylizationActive } from "../stylization";
import type {
  PathTraceCamera,
  PathTraceEnvironment,
  PathTraceLight,
  PathTraceMaterial,
  PathTraceSceneSnapshot,
  PathTraceTextureAtlas,
  PathTraceTileRect,
} from "./sceneSnapshot";

export interface CpuPathTraceConfig {
  readonly maxBounces: number;
  readonly denoise: boolean;
}

const DEFAULT_MAT: PathTraceMaterial = {
  albedo: [0.72, 0.72, 0.72],
  roughness: 0.65,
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

function srgbToLinear(c: number): number {
  const x = clamp01(c);
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

function sampleAtlasBilinear(
  atlas: PathTraceTextureAtlas,
  tileIdx: number,
  u: number,
  v: number,
  repeat: readonly [number, number],
  offset: readonly [number, number],
): [number, number, number] {
  if (tileIdx < 0 || tileIdx >= atlas.tileCount || atlas.tileSize <= 0) {
    return [1, 1, 1];
  }
  const ts = atlas.tileSize;
  const cols = Math.max(1, atlas.cols);
  const tx = tileIdx % cols;
  const ty = Math.floor(tileIdx / cols);
  const fu = (((u * repeat[0] + offset[0]) % 1) + 1) % 1;
  const fv = (((v * repeat[1] + offset[1]) % 1) + 1) % 1;

  const fx = fu * Math.max(0, ts - 1);
  const fy = (1 - fv) * Math.max(0, ts - 1);
  const x0 = Math.max(0, Math.min(ts - 1, Math.floor(fx)));
  const y0 = Math.max(0, Math.min(ts - 1, Math.floor(fy)));
  const x1 = Math.max(0, Math.min(ts - 1, x0 + 1));
  const y1 = Math.max(0, Math.min(ts - 1, y0 + 1));
  const ax = fx - x0;
  const ay = fy - y0;

  const ox = tx * ts;
  const oy = ty * ts;
  const w = atlas.width;
  const d = atlas.data;
  const i00 = ((oy + y0) * w + ox + x0) * 4;
  const i10 = ((oy + y0) * w + ox + x1) * 4;
  const i01 = ((oy + y1) * w + ox + x0) * 4;
  const i11 = ((oy + y1) * w + ox + x1) * 4;

  const ch = (c: number) => {
    const top = (d[i00 + c] ?? 255) * (1 - ax) + (d[i10 + c] ?? 255) * ax;
    const bot = (d[i01 + c] ?? 255) * (1 - ax) + (d[i11 + c] ?? 255) * ax;
    return (top * (1 - ay) + bot * ay) / 255;
  };
  return [ch(0), ch(1), ch(2)];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function dot3(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): number {
  return ax * bx + ay * by + az * bz;
}

function len3(x: number, y: number, z: number): number {
  return Math.hypot(x, y, z) || 1;
}

const INV_PI = 1 / Math.PI;

function sampleEnvMapCpu(
  dx: number,
  dy: number,
  dz: number,
  env: PathTraceEnvironment,
): [number, number, number] | null {
  const em = env.envMap;
  if (!em || em.width <= 0 || em.height <= 0 || em.data.length < em.width * em.height * 4) {
    return null;
  }
  const w = em.width;
  const h = em.height;
  const phi = Math.atan2(dy, dx) + (em.rotationRad ?? 0);
  const uRaw = 0.5 - phi / (2 * Math.PI);
  const u = uRaw - Math.floor(uRaw);
  const v = clamp01(Math.acos(Math.max(-1, Math.min(1, dz))) / Math.PI);
  const fx = u * w - 0.5;
  const fy = v * (h - 1);
  const x0 = ((Math.floor(fx) % w) + w) % w;
  const x1 = (x0 + 1) % w;
  const y0 = Math.max(0, Math.min(h - 1, Math.floor(fy)));
  const y1 = Math.min(h - 1, y0 + 1);
  const ax = fx - Math.floor(fx);
  const ay = fy - Math.floor(fy);
  const d = em.data;
  const i00 = (y0 * w + x0) * 4;
  const i10 = (y0 * w + x1) * 4;
  const i01 = (y1 * w + x0) * 4;
  const i11 = (y1 * w + x1) * 4;
  const s = Math.max(0, env.iblIntensity);
  const ch = (c: number) => {
    const top = d[i00 + c]! * (1 - ax) + d[i10 + c]! * ax;
    const bot = d[i01 + c]! * (1 - ax) + d[i11 + c]! * ax;
    return (top * (1 - ay) + bot * ay) * s;
  };
  return [ch(0), ch(1), ch(2)];
}

function skyRadiance(
  dx: number,
  dy: number,
  dz: number,
  env: PathTraceEnvironment,
  allowSunDisk: boolean,
): [number, number, number] {
  const custom = sampleEnvMapCpu(dx, dy, dz, env);
  if (custom) return custom;
  const up = dz;
  const sunElev = clamp01(env.sunDir[2]);
  const lowSun = Math.pow(1 - sunElev, 2.2);
  const whR = env.skyHorizon[0] * (1 - lowSun * 0.45) + env.sunColor[0] * 1.15 * lowSun * 0.45;
  const whG = env.skyHorizon[1] * (1 - lowSun * 0.45) + env.sunColor[1] * 1.15 * lowSun * 0.45;
  const whB = env.skyHorizon[2] * (1 - lowSun * 0.45) + env.sunColor[2] * 1.15 * lowSun * 0.45;
  let r: number;
  let g: number;
  let b: number;
  if (up >= 0) {
    const t = Math.pow(clamp01(up), 0.48);
    const band = Math.exp(-up * 7.5) * lowSun * 0.25;
    r = whR + (env.skyZenith[0] - whR) * t + env.sunColor[0] * band;
    g = whG + (env.skyZenith[1] - whG) * t + env.sunColor[1] * band;
    b = whB + (env.skyZenith[2] - whB) * t + env.sunColor[2] * band;
  } else {
    const t = Math.pow(clamp01(-up), 0.42);
    r = whR + (env.groundColor[0] - whR) * t;
    g = whG + (env.groundColor[1] - whG) * t;
    b = whB + (env.groundColor[2] - whB) * t;
  }
  const mu = Math.max(-1, Math.min(1, dot3(dx, dy, dz, env.sunDir[0], env.sunDir[1], env.sunDir[2])));
  if (env.sunIntensity > 0) {
    const gm = 0.78;
    const g2 = gm * gm;
    const denom = Math.max(0.02, 1 + g2 - 2 * gm * mu);
    const mie = Math.min(1.6, (1 - g2) / (4 * Math.PI * denom * Math.sqrt(denom)));
    const hFade = clamp01((dz + 0.15) / 0.35);
    const mieW = mie * 0.14 * env.sunIntensity * hFade * hFade * (3 - 2 * hFade);
    r += env.sunColor[0] * mieW;
    g += env.sunColor[1] * mieW;
    b += env.sunColor[2] * mieW;
  }
  const cosAng = Math.cos(Math.max(0.005, env.sunAngularRadiusRad));
  if (allowSunDisk && env.sunIntensity > 0 && mu >= cosAng) {
    r += env.sunColor[0] * env.sunIntensity * 3.5;
    g += env.sunColor[1] * env.sunIntensity * 3.5;
    b += env.sunColor[2] * env.sunIntensity * 3.5;
  }
  const s = Math.max(0, env.iblIntensity);
  return [r * s, g * s, b * s];
}

function fresnelSchlick3(
  cosTheta: number,
  f0R: number,
  f0G: number,
  f0B: number,
): [number, number, number] {
  const f = Math.pow(clamp01(1 - cosTheta), 5);
  return [f0R + (1 - f0R) * f, f0G + (1 - f0G) * f, f0B + (1 - f0B) * f];
}

function distributionGgx(ndoth: number, alpha: number): number {
  const a2 = alpha * alpha;
  const denom = ndoth * ndoth * (a2 - 1) + 1;
  return a2 / Math.max(1e-6, Math.PI * denom * denom);
}

function visibilitySmithGgx(ndotv: number, ndotl: number, alpha: number): number {
  const a2 = alpha * alpha;
  const gv = ndotl * Math.sqrt(ndotv * ndotv * (1 - a2) + a2);
  const gl = ndotv * Math.sqrt(ndotl * ndotl * (1 - a2) + a2);
  return 0.5 / Math.max(1e-5, gv + gl);
}

function evalDirectBrdf(
  nx: number, ny: number, nz: number,
  vx: number, vy: number, vz: number,
  lx: number, ly: number, lz: number,
  albR: number, albG: number, albB: number,
  roughness: number,
  metalness: number,
  clearcoat = 0,
  clearcoatRoughness = 0.1,
): [number, number, number] {
  const ndotl = dot3(nx, ny, nz, lx, ly, lz);
  if (ndotl <= 0) return [0, 0, 0];
  const ndotv = Math.max(1e-4, dot3(nx, ny, nz, vx, vy, vz));
  let hx = vx + lx;
  let hy = vy + ly;
  let hz = vz + lz;
  const hl = len3(hx, hy, hz);
  hx /= hl; hy /= hl; hz /= hl;
  const ndoth = Math.max(0, dot3(nx, ny, nz, hx, hy, hz));
  const vdoth = Math.max(0, dot3(vx, vy, vz, hx, hy, hz));
  const alpha = Math.max(0.002, roughness * roughness);
  const f0R = 0.04 * (1 - metalness) + albR * metalness;
  const f0G = 0.04 * (1 - metalness) + albG * metalness;
  const f0B = 0.04 * (1 - metalness) + albB * metalness;
  const [fr, fg, fb] = fresnelSchlick3(vdoth, f0R, f0G, f0B);
  const dVis = distributionGgx(ndoth, alpha) * visibilitySmithGgx(ndotv, ndotl, alpha);
  const kdR = (1 - fr) * (1 - metalness) * INV_PI;
  const kdG = (1 - fg) * (1 - metalness) * INV_PI;
  const kdB = (1 - fb) * (1 - metalness) * INV_PI;
  let r = kdR * albR + fr * dVis;
  let g = kdG * albG + fg * dVis;
  let b = kdB * albB + fb * dVis;
  if (clearcoat > 0.001) {
    const ccAlpha = Math.max(0.002, clearcoatRoughness * clearcoatRoughness);
    const fc = clearcoat * (0.04 + 0.96 * Math.pow(clamp01(1 - vdoth), 5));
    const ccSpec = fc * distributionGgx(ndoth, ccAlpha) * visibilitySmithGgx(ndotv, ndotl, ccAlpha);
    const att = 1 - fc;
    r = r * att + ccSpec;
    g = g * att + ccSpec;
    b = b * att + ccSpec;
  }
  return [r * ndotl, g * ndotl, b * ndotl];
}

function pcgHash(v: number): number {
  let state = (Math.imul(v >>> 0, 747796405) + 2891336453) >>> 0;
  let word = Math.imul(((state >>> ((state >>> 28) + 4)) ^ state) >>> 0, 277803737) >>> 0;
  return ((word >>> 22) ^ word) >>> 0;
}

function frac(x: number): number {
  return x - Math.floor(x);
}

function sampleGgxVndf(
  nx: number, ny: number, nz: number,
  vx: number, vy: number, vz: number,
  alpha: number,
  u1: number,
  u2: number,
): [number, number, number] {
  const ax = Math.abs(nz) < 0.999 ? 0 : 1;
  const az = Math.abs(nz) < 0.999 ? 1 : 0;
  let tx = -az * ny;
  let ty = az * nx - ax * nz;
  let tz = ax * ny;
  const tl = len3(tx, ty, tz);
  tx /= tl; ty /= tl; tz /= tl;
  const bx = ny * tz - nz * ty;
  const by = nz * tx - nx * tz;
  const bz = nx * ty - ny * tx;

  const vlx = dot3(vx, vy, vz, tx, ty, tz);
  const vly = dot3(vx, vy, vz, bx, by, bz);
  const vlz = Math.max(1e-4, dot3(vx, vy, vz, nx, ny, nz));
  let vhx = alpha * vlx;
  let vhy = alpha * vly;
  let vhz = vlz;
  const vhl = len3(vhx, vhy, vhz);
  vhx /= vhl; vhy /= vhl; vhz /= vhl;

  const phi = 2 * Math.PI * u2;
  const z = (1 - u1) * (1 + vhz) - vhz;
  const sinT = Math.sqrt(Math.max(0, 1 - z * z));
  const nhx = sinT * Math.cos(phi) + vhx;
  const nhy = sinT * Math.sin(phi) + vhy;
  const nhz = z + vhz;

  let hlx = alpha * nhx;
  let hly = alpha * nhy;
  let hlz = Math.max(1e-5, nhz);
  const hll = len3(hlx, hly, hlz);
  hlx /= hll; hly /= hll; hlz /= hll;

  const hx = tx * hlx + bx * hly + nx * hlz;
  const hy = ty * hlx + by * hly + ny * hlz;
  const hz = tz * hlx + bz * hly + nz * hlz;
  const hl = len3(hx, hy, hz);
  return [hx / hl, hy / hl, hz / hl];
}

function sampleSunDisk(
  sx: number, sy: number, sz: number,
  angRad: number,
  u1: number,
  u2: number,
): [number, number, number] {
  const r = Math.sqrt(clamp01(u1)) * Math.sin(Math.max(0, angRad));
  const phi = 2 * Math.PI * u2;
  const lx = r * Math.cos(phi);
  const ly = r * Math.sin(phi);
  const lz = Math.sqrt(Math.max(0, 1 - r * r));
  const ax = Math.abs(sz) < 0.999 ? 0 : 1;
  const az = Math.abs(sz) < 0.999 ? 1 : 0;
  let tx = -az * sy;
  let ty = az * sx - ax * sz;
  let tz = ax * sy;
  const tl = len3(tx, ty, tz);
  tx /= tl; ty /= tl; tz /= tl;
  const bx = sy * tz - sz * ty;
  const by = sz * tx - sx * tz;
  const bz = sx * ty - sy * tx;
  const dx = tx * lx + bx * ly + sx * lz;
  const dy = ty * lx + by * ly + sy * lz;
  const dz = tz * lx + bz * ly + sz * lz;
  const dl = len3(dx, dy, dz);
  return [dx / dl, dy / dl, dz / dl];
}

function cosineHemisphere(
  nx: number,
  ny: number,
  nz: number,
  u1: number,
  u2: number,
): [number, number, number] {
  const r = Math.sqrt(u1);
  const phi = 2 * Math.PI * u2;
  const lx = r * Math.cos(phi);
  const ly = r * Math.sin(phi);
  const lz = Math.sqrt(Math.max(0, 1 - u1));

  // Orthonormal basis around normal
  const ax = Math.abs(nz) < 0.999 ? 0 : 1;
  const ay = 0;
  const az = Math.abs(nz) < 0.999 ? 1 : 0;
  let tx = ay * nz - az * ny;
  let ty = az * nx - ax * nz;
  let tz = ax * ny - ay * nx;
  const tl = len3(tx, ty, tz);
  tx /= tl;
  ty /= tl;
  tz /= tl;
  const bx = ny * tz - nz * ty;
  const by = nz * tx - nx * tz;
  const bz = nx * ty - ny * tx;

  const dx = tx * lx + bx * ly + nx * lz;
  const dy = ty * lx + by * ly + ny * lz;
  const dz = tz * lx + bz * ly + nz * lz;
  const dl = len3(dx, dy, dz);
  return [dx / dl, dy / dl, dz / dl];
}

function toneMapChannel(v: number, mode: PathTraceEnvironment["toneMapping"]): number {
  const x = Math.max(0, v);
  if (mode === "none") return clamp01(x);
  if (mode === "neutral") {
    return clamp01(x / (1 + x));
  }
  // ACES Filmic approximation (Narkowicz)
  return clamp01((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14));
}

function linearToSrgbByte(linear: number): number {
  const c = clamp01(linear);
  const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(s * 255)));
}

function clipRejected(
  px: number,
  py: number,
  pz: number,
  clip: readonly [number, number, number, number] | null,
  sectionBox?: PathTraceEnvironment["sectionBox"],
): boolean {
  if (clip && px * clip[0] + py * clip[1] + pz * clip[2] + clip[3] < 0) return true;
  if (sectionBox) {
    if (
      px < sectionBox.min[0] || py < sectionBox.min[1] || pz < sectionBox.min[2] ||
      px > sectionBox.max[0] || py > sectionBox.max[1] || pz > sectionBox.max[2]
    ) {
      return true;
    }
  }
  return false;
}

export class CpuPathTracer {
  readonly width: number;
  readonly height: number;
  private snapshot: PathTraceSceneSnapshot;
  private tile: PathTraceTileRect | null = null;
  private bvh: FlatBvh;
  private accum: Float32Array;
  private denoised: Float32Array;
  private gAlbedo: Float32Array;
  private gNormDepth: Float32Array;
  private pixels: Uint8ClampedArray;
  private _sampleCount = 0;
  private config: CpuPathTraceConfig;
  private canvas: HTMLCanvasElement | null;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private disposed = false;

  constructor(
    width: number,
    height: number,
    snapshot: PathTraceSceneSnapshot,
    options?: {
      bvh?: FlatBvh;
      config?: Partial<CpuPathTraceConfig>;
      canvas?: HTMLCanvasElement | null;
    },
  ) {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.snapshot = snapshot;
    this.bvh = options?.bvh ?? buildFlatBvh(snapshot.positions, snapshot.indices);
    this.config = {
      maxBounces: options?.config?.maxBounces ?? 4,
      denoise: options?.config?.denoise ?? true,
    };
    this.accum = new Float32Array(this.width * this.height * 3);
    this.denoised = new Float32Array(this.width * this.height * 3);
    this.gAlbedo = new Float32Array(this.width * this.height * 4);
    this.gNormDepth = new Float32Array(this.width * this.height * 4);
    this.pixels = new Uint8ClampedArray(this.width * this.height * 4);
    this.canvas = options?.canvas ?? null;
    if (this.canvas) {
      this.canvas.width = this.width;
      this.canvas.height = this.height;
      try {
        this.ctx2d = this.canvas.getContext("2d");
      } catch {
        this.ctx2d = null;
      }
    }
  }

  get sampleCount(): number {
    return this._sampleCount;
  }

  reset(): void {
    this.accum.fill(0);
    this.gAlbedo.fill(0);
    this.gNormDepth.fill(0);
    this._sampleCount = 0;
  }

  setConfig(patch: Partial<CpuPathTraceConfig>): void {
    const prevBounces = this.config.maxBounces;
    this.config = { ...this.config, ...patch };
    if (patch.maxBounces !== undefined && patch.maxBounces !== prevBounces) {
      this.reset();
    } else {
      this.renderDisplay();
    }
  }

  updateCameraAndEnv(
    camera: PathTraceCamera,
    env: PathTraceEnvironment,
    lights?: readonly PathTraceLight[],
  ): void {
    this.snapshot = {
      ...this.snapshot,
      camera,
      env,
      ...(lights !== undefined ? { lights } : {}),
    };
    this.reset();
  }

  updatePostProcess(env: PathTraceEnvironment): void {
    this.snapshot = { ...this.snapshot, env };
    this.renderDisplay();
  }

  updateMaterials(materials: readonly PathTraceSceneSnapshot["materials"][number][]): void {
    if (materials.length === 0) return;
    this.snapshot = { ...this.snapshot, materials };
    this.reset();
  }

  setTileRect(tile: PathTraceTileRect | null): void {
    this.tile = tile;
    this.reset();
  }

  private traceWithClip(
    origin: readonly [number, number, number],
    dir: readonly [number, number, number],
    anyHit = false,
  ) {
    const clip = this.snapshot.env.clipPlane;
    const sectionBox = this.snapshot.env.sectionBox;
    let ox = origin[0];
    let oy = origin[1];
    let oz = origin[2];
    let travelled = 0;
    for (let skip = 0; skip < 8; skip++) {
      const hit = traceBvhRay(
        this.bvh,
        this.snapshot.positions,
        this.snapshot.indices,
        [ox, oy, oz],
        dir,
        1e-4,
        1e30,
        anyHit && !clip && !sectionBox,
      );
      if (!hit) return null;
      const hx = ox + dir[0] * hit.t;
      const hy = oy + dir[1] * hit.t;
      const hz = oz + dir[2] * hit.t;
      if (!clipRejected(hx, hy, hz, clip, sectionBox)) {
        return { ...hit, t: travelled + hit.t };
      }
      ox = hx + dir[0] * 1e-3;
      oy = hy + dir[1] * 1e-3;
      oz = hz + dir[2] * 1e-3;
      travelled += hit.t + 1e-3;
    }
    return null;
  }

  stepSample(): void {
    if (this.disposed) return;
    const { width, height, snapshot, config } = this;
    const { camera, env, normals, colors, uvs, texAtlas, indices, triMatIndices, materials, lights } = snapshot;
    const sampleIdx = this._sampleCount;
    const sIdx = sampleIdx + 1;
    const weight = 1 / sIdx;
    const offX = this.tile?.offsetX ?? 0;
    const offY = this.tile?.offsetY ?? 0;
    const fullW = Math.max(1, this.tile?.fullWidth ?? width);
    const fullH = Math.max(1, this.tile?.fullHeight ?? height);

    for (let py = 0; py < height; py++) {
      const fullPy = offY + py;
      for (let px = 0; px < width; px++) {
        const fullPx = offX + px;
        const baseHash = pcgHash((Math.imul(fullPx, 1973) + Math.imul(fullPy, 9277) + 911) >>> 0);
        const h1 = pcgHash((baseHash ^ 0x9e3779b9) >>> 0);
        const h2 = pcgHash((baseHash ^ 0x85ebca6b) >>> 0);
        const h3 = pcgHash((baseHash ^ 0xc2b2ae35) >>> 0);
        const rng = mulberry32((baseHash ^ Math.imul(sIdx, 26699)) >>> 0);

        const r2JitX = frac(0.7548776662 * sIdx + (baseHash & 0xffff) / 65536);
        const r2JitY = frac(0.5698402909 * sIdx + (baseHash >>> 16) / 65536);
        const r2SunX = frac(0.6180339887 * sIdx + (h1 & 0xffff) / 65536);
        const r2SunY = frac(0.3247179572 * sIdx + (h1 >>> 16) / 65536);
        const r2BrdfX = frac(0.8191725134 * sIdx + (h2 & 0xffff) / 65536);
        const r2BrdfY = frac(0.6710436067 * sIdx + (h2 >>> 16) / 65536);
        const r2AreaX = frac(0.8566748839 * sIdx + (h3 & 0xffff) / 65536);
        const r2AreaY = frac(0.7338918566 * sIdx + (h3 >>> 16) / 65536);

        const u = ((fullPx + r2JitX) / fullW) * 2 - 1;
        const v = (1 - (fullPy + r2JitY) / fullH) * 2 - 1;

        let ox: number;
        let oy: number;
        let oz: number;
        let dx: number;
        let dy: number;
        let dz: number;

        if (camera.kind === "orthographic") {
          ox = camera.position[0] + camera.right[0] * u * camera.orthoHalfW + camera.up[0] * v * camera.orthoHalfH;
          oy = camera.position[1] + camera.right[1] * u * camera.orthoHalfW + camera.up[1] * v * camera.orthoHalfH;
          oz = camera.position[2] + camera.right[2] * u * camera.orthoHalfW + camera.up[2] * v * camera.orthoHalfH;
          dx = camera.forward[0];
          dy = camera.forward[1];
          dz = camera.forward[2];
        } else {
          const tanHalf = Math.tan(camera.fovRad * 0.5);
          const rx = camera.forward[0] + camera.right[0] * u * tanHalf * camera.aspect + camera.up[0] * v * tanHalf;
          const ry = camera.forward[1] + camera.right[1] * u * tanHalf * camera.aspect + camera.up[1] * v * tanHalf;
          const rz = camera.forward[2] + camera.right[2] * u * tanHalf * camera.aspect + camera.up[2] * v * tanHalf;
          const rl = len3(rx, ry, rz);
          ox = camera.position[0];
          oy = camera.position[1];
          oz = camera.position[2];
          dx = rx / rl;
          dy = ry / rl;
          dz = rz / rl;
          const ap = camera.apertureRadius ?? 0;
          const fd = camera.focusDistance ?? 10;
          if (ap > 1e-6 && fd > 1e-4) {
            const fwdDot = Math.max(1e-4, dot3(dx, dy, dz, camera.forward[0], camera.forward[1], camera.forward[2]));
            const tFocus = fd / fwdDot;
            const fx = ox + dx * tFocus;
            const fy = oy + dy * tFocus;
            const fz = oz + dz * tFocus;
            const lr = Math.sqrt(rng()) * ap;
            const lphi = 2 * Math.PI * rng();
            const lx = lr * Math.cos(lphi);
            const ly = lr * Math.sin(lphi);
            ox += camera.right[0] * lx + camera.up[0] * ly;
            oy += camera.right[1] * lx + camera.up[1] * ly;
            oz += camera.right[2] * lx + camera.up[2] * ly;
            const ndx = fx - ox;
            const ndy = fy - oy;
            const ndz = fz - oz;
            const ndl = len3(ndx, ndy, ndz);
            dx = ndx / ndl;
            dy = ndy / ndl;
            dz = ndz / ndl;
          }
        }

        const camOx = ox;
        const camOy = oy;
        const camOz = oz;
        const camDx = dx;
        const camDy = dy;
        const camDz = dz;

        let directR = 0;
        let directG = 0;
        let directB = 0;
        let indirectR = 0;
        let indirectG = 0;
        let indirectB = 0;

        let hasReflBranch = false;
        let reflOx = 0; let reflOy = 0; let reflOz = 0;
        let reflDx = 0; let reflDy = 0; let reflDz = 0;
        let reflThrR = 0; let reflThrG = 0; let reflThrB = 0;
        let reflRough = 0;

        for (let branch = 0; branch < 2; branch++) {
          if (branch === 1 && !hasReflBranch) break;
          let thrR = branch === 0 ? 1 : reflThrR;
          let thrG = branch === 0 ? 1 : reflThrG;
          let thrB = branch === 0 ? 1 : reflThrB;
          ox = branch === 0 ? camOx : reflOx;
          oy = branch === 0 ? camOy : reflOy;
          oz = branch === 0 ? camOz : reflOz;
          dx = branch === 0 ? camDx : reflDx;
          dy = branch === 0 ? camDy : reflDy;
          dz = branch === 0 ? camDz : reflDz;
          let lastBounceSpec = branch === 0;
          let isFirstOpaque = true;
          let pathMaxRough = branch === 0 ? 0 : reflRough;

          for (let bounce = 0; bounce <= config.maxBounces; bounce++) {
            const hit = this.traceWithClip([ox, oy, oz], [dx, dy, dz], false);
            if (!hit) {
              const sky = skyRadiance(dx, dy, dz, env, (branch === 0 && bounce === 0) || lastBounceSpec);
              if (isFirstOpaque) {
                directR += thrR * sky[0];
                directG += thrG * sky[1];
                directB += thrB * sky[2];
              } else {
                indirectR += thrR * sky[0];
                indirectG += thrG * sky[1];
                indirectB += thrB * sky[2];
              }
              break;
            }

          const i0 = indices[hit.triIndex * 3]! * 3;
          const i1 = indices[hit.triIndex * 3 + 1]! * 3;
          const i2 = indices[hit.triIndex * 3 + 2]! * 3;
          const w0 = 1 - hit.u - hit.v;
          const w1 = hit.u;
          const w2 = hit.v;

          let nx = normals[i0]! * w0 + normals[i1]! * w1 + normals[i2]! * w2;
          let ny = normals[i0 + 1]! * w0 + normals[i1 + 1]! * w1 + normals[i2 + 1]! * w2;
          let nz = normals[i0 + 2]! * w0 + normals[i1 + 2]! * w1 + normals[i2 + 2]! * w2;
          const nl = len3(nx, ny, nz);
          nx /= nl;
          ny /= nl;
          nz /= nl;

          const frontFace = dot3(nx, ny, nz, dx, dy, dz) < 0;
          if (!frontFace) {
            nx = -nx;
            ny = -ny;
            nz = -nz;
            if (bounce === 0 && (env.clipPlane || env.sectionBox) && env.sectionPocheColor) {
              directR += thrR * env.sectionPocheColor[0];
              directG += thrG * env.sectionPocheColor[1];
              directB += thrB * env.sectionPocheColor[2];
              break;
            }
          }

          const mat = materials[triMatIndices[hit.triIndex] ?? 0] ?? DEFAULT_MAT;
          const vcr = colors[i0]! * w0 + colors[i1]! * w1 + colors[i2]! * w2;
          const vcg = colors[i0 + 1]! * w0 + colors[i1 + 1]! * w1 + colors[i2 + 1]! * w2;
          const vcb = colors[i0 + 2]! * w0 + colors[i1 + 2]! * w1 + colors[i2 + 2]! * w2;

          let hitU = 0;
          let hitV = 0;
          const ui0 = indices[hit.triIndex * 3]! * 2;
          const ui1 = indices[hit.triIndex * 3 + 1]! * 2;
          const ui2 = indices[hit.triIndex * 3 + 2]! * 2;
          if (uvs.length > ui2 + 1 && uvs.length > ui1 + 1 && uvs.length > ui0 + 1) {
            hitU = uvs[ui0]! * w0 + uvs[ui1]! * w1 + uvs[ui2]! * w2;
            hitV = uvs[ui0 + 1]! * w0 + uvs[ui1 + 1]! * w1 + uvs[ui2 + 1]! * w2;
          }

          let albR = mat.albedo[0] * vcr;
          let albG = mat.albedo[1] * vcg;
          let albB = mat.albedo[2] * vcb;
          if (mat.albedoTexIndex >= 0) {
            const s = sampleAtlasBilinear(texAtlas, mat.albedoTexIndex, hitU, hitV, mat.uvRepeat, mat.uvOffset);
            albR *= srgbToLinear(s[0]);
            albG *= srgbToLinear(s[1]);
            albB *= srgbToLinear(s[2]);
          }
          const aoIdx = mat.aoTexIndex ?? -1;
          if (aoIdx >= 0) {
            const aoS = sampleAtlasBilinear(texAtlas, aoIdx, hitU, hitV, mat.uvRepeat, mat.uvOffset)[0];
            const aoMix = 1 - 0.85 + 0.85 * aoS;
            albR *= aoMix;
            albG *= aoMix;
            albB *= aoMix;
          }
          const clearcoat = clamp01(mat.clearcoat ?? 0);
          const ccRough = Math.max(0.04, clamp01(mat.clearcoatRoughness ?? 0.1));
          let emR = mat.emissive[0];
          let emG = mat.emissive[1];
          let emB = mat.emissive[2];
          const emIdx = mat.emissiveTexIndex ?? -1;
          if (emIdx >= 0) {
            const es = sampleAtlasBilinear(texAtlas, emIdx, hitU, hitV, mat.uvRepeat, mat.uvOffset);
            const elR = srgbToLinear(es[0]);
            const elG = srgbToLinear(es[1]);
            const elB = srgbToLinear(es[2]);
            if (emR + emG + emB < 1e-4) {
              emR = elR; emG = elG; emB = elB;
            } else {
              emR *= elR; emG *= elG; emB *= elB;
            }
          }

          let effRoughness = clamp01(mat.roughness);
          if (mat.roughnessTexIndex >= 0) {
            const rs = sampleAtlasBilinear(texAtlas, mat.roughnessTexIndex, hitU, hitV, mat.uvRepeat, mat.uvOffset);
            effRoughness = Math.max(0.04, Math.min(1, effRoughness * rs[1]));
          }

          if (mat.bumpTexIndex >= 0 && texAtlas.tileSize > 1) {
            const du = 1 / Math.max(8, texAtlas.tileSize);
            const h0 = sampleAtlasBilinear(texAtlas, mat.bumpTexIndex, hitU, hitV, mat.uvRepeat, mat.uvOffset)[0];
            const hU = sampleAtlasBilinear(texAtlas, mat.bumpTexIndex, hitU + du, hitV, mat.uvRepeat, mat.uvOffset)[0];
            const hV = sampleAtlasBilinear(texAtlas, mat.bumpTexIndex, hitU, hitV + du, mat.uvRepeat, mat.uvOffset)[0];
            const bxS = (h0 - hU) * 0.7;
            const byS = (h0 - hV) * 0.7;
            const ax = Math.abs(nz) < 0.999 ? 0 : 1;
            const az = Math.abs(nz) < 0.999 ? 1 : 0;
            let tx = -az * ny;
            let ty = az * nx - ax * nz;
            let tz = ax * ny;
            const tl = len3(tx, ty, tz);
            tx /= tl; ty /= tl; tz /= tl;
            const btx = ny * tz - nz * ty;
            const bty = nz * tx - nx * tz;
            const btz = nx * ty - ny * tx;
            nx += tx * bxS + btx * byS;
            ny += ty * bxS + bty * byS;
            nz += tz * bxS + btz * byS;
            const nLen2 = len3(nx, ny, nz);
            nx /= nLen2; ny /= nLen2; nz /= nLen2;
          }

          // Path roughness regularization curbs indirect caustic / glossy fireflies
          if (bounce > 0 || branch === 1) {
            effRoughness = Math.max(effRoughness, pathMaxRough * 0.65);
          }

          // Emissive contribution
          if (branch === 0 && bounce === 0) {
            const gi = (py * width + px) * 4;
            this.gAlbedo[gi] = clamp01(albR);
            this.gAlbedo[gi + 1] = clamp01(albG);
            this.gAlbedo[gi + 2] = clamp01(albB);
            this.gAlbedo[gi + 3] = 1;
            this.gNormDepth[gi] = nx;
            this.gNormDepth[gi + 1] = ny;
            this.gNormDepth[gi + 2] = nz;
            this.gNormDepth[gi + 3] = Math.min(1e4, hit.t);
          }
          if (isFirstOpaque) {
            directR += thrR * emR;
            directG += thrG * emG;
            directB += thrB * emB;
          } else {
            indirectR += thrR * emR;
            indirectG += thrG * emG;
            indirectB += thrB * emB;
          }

          const hx = ox + dx * hit.t;
          const hy = oy + dy * hit.t;
          const hz = oz + dz * hit.t;
          const vx = -dx;
          const vy = -dy;
          const vz = -dz;
          const eps = Math.max(1e-3, hit.t * 1e-4);
          const alpha = Math.max(0.002, effRoughness * effRoughness);

          // Thin-walled architectural glass / water with deterministic primary Fresnel split & back-face pass-through
          if (mat.transmission > 0.05) {
            if (!frontFace) {
              const passEps = Math.max(1e-3, hit.t * 1e-5);
              ox = hx + dx * passEps; oy = hy + dy * passEps; oz = hz + dz * passEps;
              continue;
            }
            const cosI = clamp01(dot3(nx, ny, nz, vx, vy, vz));
            const f0s = Math.pow((Math.max(1.01, mat.ior) - 1) / (Math.max(1.01, mat.ior) + 1), 2);
            const fresnel = f0s + (1 - f0s) * Math.pow(1 - cosI, 5);
            if (branch === 0 && bounce === 0) {
              // Direct dielectric GGX sun glint (smooth & firefly-free)
              const [sjx, sjy, sjz] = sampleSunDisk(
                env.sunDir[0], env.sunDir[1], env.sunDir[2],
                env.sunAngularRadiusRad,
                r2SunX, r2SunY,
              );
              const ndotlG = dot3(nx, ny, nz, sjx, sjy, sjz);
              if (ndotlG > 0 && env.sunIntensity > 0) {
                let sunVis = 1;
                if (env.shadowsEnabled) {
                  const shG = this.traceWithClip([hx + nx * eps, hy + ny * eps, hz + nz * eps], [sjx, sjy, sjz], true);
                  if (shG) {
                    const smG = materials[triMatIndices[shG.triIndex] ?? 0] ?? DEFAULT_MAT;
                    if (smG.transmission < 0.05) sunVis = 0;
                  }
                }
                if (sunVis > 0) {
                  let hgx = vx + sjx; let hgy = vy + sjy; let hgz = vz + sjz;
                  const hgl = len3(hgx, hgy, hgz);
                  hgx /= hgl; hgy /= hgl; hgz /= hgl;
                  const ndothG = Math.max(0, dot3(nx, ny, nz, hgx, hgy, hgz));
                  const ndotvG = Math.max(1e-4, dot3(nx, ny, nz, vx, vy, vz));
                  const specG = fresnel * distributionGgx(ndothG, alpha) * visibilitySmithGgx(ndotvG, ndotlG, alpha) * ndotlG * env.sunIntensity * Math.PI;
                  directR += thrR * specG * env.sunColor[0];
                  directG += thrG * specG * env.sunColor[1];
                  directB += thrB * specG * env.sunColor[2];
                }
              }
              // Queue deterministic reflection branch
              hasReflBranch = true;
              const [rhx, rhy, rhz] = sampleGgxVndf(nx, ny, nz, vx, vy, vz, alpha, r2BrdfX, r2BrdfY);
              const vDotH = dot3(vx, vy, vz, rhx, rhy, rhz);
              let rx = 2 * vDotH * rhx - vx;
              let ry = 2 * vDotH * rhy - vy;
              let rz = 2 * vDotH * rhz - vz;
              if (dot3(nx, ny, nz, rx, ry, rz) <= 0) {
                const rDot = dot3(dx, dy, dz, nx, ny, nz);
                rx = dx - 2 * rDot * nx;
                ry = dy - 2 * rDot * ny;
                rz = dz - 2 * rDot * nz;
              }
              const rdl = len3(rx, ry, rz);
              reflOx = hx + nx * eps; reflOy = hy + ny * eps; reflOz = hz + nz * eps;
              reflDx = rx / rdl; reflDy = ry / rdl; reflDz = rz / rdl;
              reflThrR = thrR * fresnel; reflThrG = thrG * fresnel; reflThrB = thrB * fresnel;
              reflRough = effRoughness;
              // Continue branch 0 along transmitted ray
              ox = hx - nx * eps; oy = hy - ny * eps; oz = hz - nz * eps;
              thrR *= (1 - fresnel) * (0.55 + 0.45 * albR);
              thrG *= (1 - fresnel) * (0.55 + 0.45 * albG);
              thrB *= (1 - fresnel) * (0.55 + 0.45 * albB);
              lastBounceSpec = false;
              continue;
            }
            if (rng() < fresnel) {
              const [rhx, rhy, rhz] = sampleGgxVndf(nx, ny, nz, vx, vy, vz, alpha, rng(), rng());
              const vDotH = dot3(vx, vy, vz, rhx, rhy, rhz);
              let rx = 2 * vDotH * rhx - vx;
              let ry = 2 * vDotH * rhy - vy;
              let rz = 2 * vDotH * rhz - vz;
              if (dot3(nx, ny, nz, rx, ry, rz) <= 0) {
                const rDot = dot3(dx, dy, dz, nx, ny, nz);
                rx = dx - 2 * rDot * nx;
                ry = dy - 2 * rDot * ny;
                rz = dz - 2 * rDot * nz;
              }
              const dl = len3(rx, ry, rz);
              dx = rx / dl; dy = ry / dl; dz = rz / dl;
              ox = hx + nx * eps; oy = hy + ny * eps; oz = hz + nz * eps;
              pathMaxRough = Math.max(pathMaxRough, effRoughness);
            } else {
              ox = hx - nx * eps; oy = hy - ny * eps; oz = hz - nz * eps;
              thrR *= 0.55 + 0.45 * albR;
              thrG *= 0.55 + 0.45 * albG;
              thrB *= 0.55 + 0.45 * albB;
            }
            lastBounceSpec = true;
            continue;
          }

          const useStratified = isFirstOpaque;
          isFirstOpaque = false;

          const traceShadowTrans = (
            sx: number, sy: number, sz: number,
            ldx: number, ldy: number, ldz: number,
            maxDist: number,
          ): [number, number, number] => {
            if (!env.shadowsEnabled) return [1, 1, 1];
            let trR = 1; let trG = 1; let trB = 1;
            let cx = sx; let cy = sy; let cz = sz;
            let rem = maxDist;
            for (let skip = 0; skip < 4; skip++) {
              if (rem <= eps) return [trR, trG, trB];
              const sh = this.traceWithClip([cx, cy, cz], [ldx, ldy, ldz], false);
              if (!sh || sh.t > rem) return [trR, trG, trB];
              const sm = materials[triMatIndices[sh.triIndex] ?? 0] ?? DEFAULT_MAT;
              if (sm.transmission < 0.05) return [0, 0, 0];
              trR *= (0.65 + 0.35 * sm.albedo[0]) * sm.transmission;
              trG *= (0.65 + 0.35 * sm.albedo[1]) * sm.transmission;
              trB *= (0.65 + 0.35 * sm.albedo[2]) * sm.transmission;
              if (Math.max(trR, trG, trB) < 0.01) return [0, 0, 0];
              const adv = sh.t + Math.max(eps, sh.t * 1e-4);
              cx += ldx * adv; cy += ldy * adv; cz += ldz * adv;
              rem -= adv;
            }
            return [trR, trG, trB];
          };

          // Direct sun lighting (uniform polar disk sampling + GGX + Lambertian BRDF)
          const [sunJx, sunJy, sunJz] = sampleSunDisk(
            env.sunDir[0], env.sunDir[1], env.sunDir[2],
            env.sunAngularRadiusRad,
            useStratified ? r2SunX : rng(),
            useStratified ? r2SunY : rng(),
          );
          if (dot3(nx, ny, nz, sunJx, sunJy, sunJz) > 0 && env.sunIntensity > 0) {
            const [shR, shG, shB] = traceShadowTrans(
              hx + nx * eps, hy + ny * eps, hz + nz * eps,
              sunJx, sunJy, sunJz,
              1e20,
            );
            if (Math.max(shR, shG, shB) > 0.001) {
              const [bR, bG, bB] = evalDirectBrdf(
                nx, ny, nz, vx, vy, vz,
                sunJx, sunJy, sunJz,
                albR, albG, albB, effRoughness, mat.metalness, clearcoat, ccRough,
              );
              const sunScale = env.sunIntensity * Math.PI;
              const cr = thrR * bR * env.sunColor[0] * shR * sunScale;
              const cg = thrG * bG * env.sunColor[1] * shG * sunScale;
              const cb = thrB * bB * env.sunColor[2] * shB * sunScale;
              if (useStratified) {
                directR += cr; directG += cg; directB += cb;
              } else {
                indirectR += cr; indirectG += cg; indirectB += cb;
              }
            }
          }

          // Local point / spot / area lights
          for (let li = 0; li < lights.length; li++) {
            const lt = lights[li]!;
            let targetX = lt.position[0];
            let targetY = lt.position[1];
            let targetZ = lt.position[2];
            if (lt.kind === "area") {
              const su = (useStratified ? frac(r2AreaX + li * 0.381966) : rng()) * 2 - 1;
              const sv = (useStratified ? frac(r2AreaY + li * 0.618034) : rng()) * 2 - 1;
              targetX += lt.halfU[0] * su + lt.halfV[0] * sv;
              targetY += lt.halfU[1] * su + lt.halfV[1] * sv;
              targetZ += lt.halfU[2] * su + lt.halfV[2] * sv;
            }
            const lx = targetX - hx;
            const ly = targetY - hy;
            const lz = targetZ - hz;
            const distSq = Math.max(1e-2, lx * lx + ly * ly + lz * lz);
            const dist = Math.sqrt(distSq);
            const ldx = lx / dist;
            const ldy = ly / dist;
            const ldz = lz / dist;
            if (dot3(nx, ny, nz, ldx, ldy, ldz) <= 0) continue;
            let spotAtt = 1;
            if (lt.kind === "area") {
              const cosLight = dot3(-ldx, -ldy, -ldz, lt.direction[0], lt.direction[1], lt.direction[2]);
              if (cosLight <= 0.001) continue;
              spotAtt = cosLight;
            } else if (lt.kind === "spot") {
              const c = dot3(-ldx, -ldy, -ldz, lt.direction[0], lt.direction[1], lt.direction[2]);
              if (c < lt.cosOuter) continue;
              spotAtt = clamp01((c - lt.cosOuter) / Math.max(1e-4, lt.cosInner - lt.cosOuter));
            }
            const [shLR, shLG, shLB] = traceShadowTrans(
              hx + nx * eps, hy + ny * eps, hz + nz * eps,
              ldx, ldy, ldz,
              Math.max(eps, dist - eps),
            );
            if (Math.max(shLR, shLG, shLB) > 0.001) {
              const [bR, bG, bB] = evalDirectBrdf(
                nx, ny, nz, vx, vy, vz, ldx, ldy, ldz,
                albR, albG, albB, effRoughness, mat.metalness, clearcoat, ccRough,
              );
              const att = (lt.intensity * spotAtt * Math.PI) / (1 + distSq * 0.01);
              const cr = thrR * bR * lt.color[0] * shLR * att;
              const cg = thrG * bG * lt.color[1] * shLG * att;
              const cb = thrB * bB * lt.color[2] * shLB * att;
              if (useStratified) {
                directR += cr; directG += cg; directB += cb;
              } else {
                indirectR += cr; indirectG += cg; indirectB += cb;
              }
            }
          }

          // Importance-sampled Clearcoat / GGX VNDF specular vs Fresnel-weighted Lambertian diffuse bounce
          const ndotv = Math.max(1e-4, dot3(nx, ny, nz, vx, vy, vz));
          const fcView = clearcoat > 0.001
            ? clearcoat * (0.04 + 0.96 * Math.pow(clamp01(1 - ndotv), 5))
            : 0;
          const pCoat = fcView * 0.5;
          if (pCoat > 0.001 && rng() < pCoat) {
            const ccAlpha = Math.max(0.002, ccRough * ccRough);
            const vu1 = useStratified ? r2BrdfX : rng();
            const vu2 = useStratified ? r2BrdfY : rng();
            const [rhx, rhy, rhz] = sampleGgxVndf(nx, ny, nz, vx, vy, vz, ccAlpha, vu1, vu2);
            const vDotH = Math.max(1e-4, dot3(vx, vy, vz, rhx, rhy, rhz));
            const wx = 2 * vDotH * rhx - vx;
            const wy = 2 * vDotH * rhy - vy;
            const wz = 2 * vDotH * rhz - vz;
            const ndotl = dot3(nx, ny, nz, wx, wy, wz);
            if (ndotl <= 0) break;
            const fcH = clearcoat * (0.04 + 0.96 * Math.pow(clamp01(1 - vDotH), 5));
            const a2c = ccAlpha * ccAlpha;
            const svc = Math.sqrt(ndotv * ndotv * (1 - a2c) + a2c);
            const slc = Math.sqrt(ndotl * ndotl * (1 - a2c) + a2c);
            const g2c = (ndotl * (ndotv + svc)) / Math.max(1e-5, ndotl * svc + ndotv * slc);
            const wCoat = Math.min(4, (fcH * g2c) / Math.max(0.05, pCoat));
            thrR *= wCoat;
            thrG *= wCoat;
            thrB *= wCoat;
            const dl = len3(wx, wy, wz);
            dx = wx / dl; dy = wy / dl; dz = wz / dl;
            lastBounceSpec = true;
            pathMaxRough = Math.max(pathMaxRough, ccRough);
          } else {
            if (pCoat > 0.001) {
              const baseScale = (1 - fcView) / Math.max(0.05, 1 - pCoat);
              thrR *= baseScale;
              thrG *= baseScale;
              thrB *= baseScale;
            }
          const f0R = 0.04 * (1 - mat.metalness) + albR * mat.metalness;
          const f0G = 0.04 * (1 - mat.metalness) + albG * mat.metalness;
          const f0B = 0.04 * (1 - mat.metalness) + albB * mat.metalness;
          const [fvR, fvG, fvB] = fresnelSchlick3(ndotv, f0R, f0G, f0B);
          const fLuma = fvR * 0.2126 + fvG * 0.7152 + fvB * 0.0722;
          const pSpec = Math.max(0.08, Math.min(0.95, fLuma * (1 - mat.metalness) + mat.metalness));

          if (rng() < pSpec) {
            const vu1 = useStratified ? r2BrdfX : rng();
            const vu2 = useStratified ? r2BrdfY : rng();
            const [rhx, rhy, rhz] = sampleGgxVndf(nx, ny, nz, vx, vy, vz, alpha, vu1, vu2);
            const vDotH = Math.max(1e-4, dot3(vx, vy, vz, rhx, rhy, rhz));
            const wx = 2 * vDotH * rhx - vx;
            const wy = 2 * vDotH * rhy - vy;
            const wz = 2 * vDotH * rhz - vz;
            const ndotl = dot3(nx, ny, nz, wx, wy, wz);
            if (ndotl <= 0) break;
            const [fr, fg, fb] = fresnelSchlick3(vDotH, f0R, f0G, f0B);
            const a2 = alpha * alpha;
            const sv = Math.sqrt(ndotv * ndotv * (1 - a2) + a2);
            const sl = Math.sqrt(ndotl * ndotl * (1 - a2) + a2);
            const g2OverG1 = (ndotl * (ndotv + sv)) / Math.max(1e-5, ndotl * sv + ndotv * sl);
            const kG = g2OverG1 / Math.max(0.05, pSpec);
            thrR *= Math.min(4, fr * kG);
            thrG *= Math.min(4, fg * kG);
            thrB *= Math.min(4, fb * kG);
            const dl = len3(wx, wy, wz);
            dx = wx / dl; dy = wy / dl; dz = wz / dl;
            lastBounceSpec = true;
            pathMaxRough = Math.max(pathMaxRough, effRoughness);
          } else {
            const dNext = cosineHemisphere(
              nx, ny, nz,
              useStratified ? r2BrdfX : rng(),
              useStratified ? r2BrdfY : rng(),
            );
            dx = dNext[0]; dy = dNext[1]; dz = dNext[2];
            const invP = 1 / Math.max(0.05, 1 - pSpec);
            thrR *= (1 - fvR) * (1 - mat.metalness) * albR * invP;
            thrG *= (1 - fvG) * (1 - mat.metalness) * albG * invP;
            thrB *= (1 - fvB) * (1 - mat.metalness) * albB * invP;
            lastBounceSpec = false;
            pathMaxRough = Math.max(pathMaxRough, 0.65);
          }
          }

          ox = hx + nx * eps;
          oy = hy + ny * eps;
          oz = hz + nz * eps;

          // Russian roulette after bounce 2
          if (bounce >= 2) {
            const p = Math.max(0.05, Math.min(0.95, Math.max(thrR, thrG, thrB)));
            if (rng() > p) break;
            thrR /= p;
            thrG /= p;
            thrB /= p;
          }
          }
        }

        const radR = Math.min(32, Math.max(0, directR)) + Math.min(8, Math.max(0, indirectR));
        const radG = Math.min(32, Math.max(0, directG)) + Math.min(8, Math.max(0, indirectG));
        const radB = Math.min(32, Math.max(0, directB)) + Math.min(8, Math.max(0, indirectB));

        const idx = (py * width + px) * 3;
        this.accum[idx] = this.accum[idx]! * (1 - weight) + radR * weight;
        this.accum[idx + 1] = this.accum[idx + 1]! * (1 - weight) + radG * weight;
        this.accum[idx + 2] = this.accum[idx + 2]! * (1 - weight) + radB * weight;
      }
    }

    this._sampleCount = sampleIdx + 1;
    this.renderDisplay();
  }

  renderDisplay(): void {
    const { width, height, accum, denoised, pixels, config, snapshot } = this;
    const src = config.denoise ? denoised : accum;

    if (config.denoise) {
      // Adaptive edge-preserving 3×3 bilateral denoise
      const sigma = 0.25 + 0.75 / Math.sqrt(Math.max(1, this._sampleCount));
      const invSig2 = 1 / (2 * sigma * sigma);
      for (let py = 0; py < height; py++) {
        for (let px = 0; px < width; px++) {
          const cIdx = (py * width + px) * 3;
          const cr = accum[cIdx]!;
          const cg = accum[cIdx + 1]!;
          const cb = accum[cIdx + 2]!;
          let sr = 0;
          let sg = 0;
          let sb = 0;
          let sw = 0;
          for (let oy = -1; oy <= 1; oy++) {
            const ny = Math.max(0, Math.min(height - 1, py + oy));
            for (let ox = -1; ox <= 1; ox++) {
              const nx = Math.max(0, Math.min(width - 1, px + ox));
              const nIdx = (ny * width + nx) * 3;
              const nr = accum[nIdx]!;
              const ng = accum[nIdx + 1]!;
              const nb = accum[nIdx + 2]!;
              const dr = nr - cr;
              const dg = ng - cg;
              const db = nb - cb;
              const w = Math.exp(-(dr * dr + dg * dg + db * db) * invSig2) * (ox === 0 && oy === 0 ? 2 : 1);
              sr += nr * w;
              sg += ng * w;
              sb += nb * w;
              sw += w;
            }
          }
          const invW = sw > 0 ? 1 / sw : 1;
          denoised[cIdx] = sr * invW;
          denoised[cIdx + 1] = sg * invW;
          denoised[cIdx + 2] = sb * invW;
        }
      }
    }

    const exp = snapshot.env.exposure;
    const tm = snapshot.env.toneMapping;
    const bloom = snapshot.env.bloomIntensity ?? 0;
    for (let py = 0; py < height; py++) {
      for (let px = 0; px < width; px++) {
        const i = (py * width + px) * 3;
        const p = (py * width + px) * 4;
        let rr = src[i]!;
        let gg = src[i + 1]!;
        let bb = src[i + 2]!;
        if (bloom > 0.001) {
          let gr = 0;
          let ggSum = 0;
          let gb = 0;
          let wSum = 0;
          const offs = [[2, 0], [-2, 0], [0, 2], [0, -2]] as const;
          for (const [ox, oy] of offs) {
            const sx = Math.max(0, Math.min(width - 1, px + ox));
            const sy = Math.max(0, Math.min(height - 1, py + oy));
            const ni = (sy * width + sx) * 3;
            const nr = src[ni]!;
            const ng = src[ni + 1]!;
            const nb = src[ni + 2]!;
            const l = 0.2126 * nr + 0.7152 * ng + 0.0722 * nb;
            const k = Math.max(0, Math.min(1, (l - 0.85) / 1.35));
            gr += nr * k;
            ggSum += ng * k;
            gb += nb * k;
            wSum += 1;
          }
          const scale = (bloom * 0.55) / Math.max(1, wSum);
          rr += gr * scale;
          gg += ggSum * scale;
          bb += gb * scale;
        }
        pixels[p] = linearToSrgbByte(toneMapChannel(rr * exp, tm));
        pixels[p + 1] = linearToSrgbByte(toneMapChannel(gg * exp, tm));
        pixels[p + 2] = linearToSrgbByte(toneMapChannel(bb * exp, tm));
        pixels[p + 3] = 255;
      }
    }

    if (isStylizationActive(snapshot.env.stylization)) {
      applyCpuStylizationFrame({
        width,
        height,
        pixels,
        hdrRgb: src,
        gAlbedo: this.gAlbedo,
        gNormDepth: this.gNormDepth,
        exposure: exp,
        skyHorizon: snapshot.env.skyHorizon,
        stylization: snapshot.env.stylization!,
      });
    }

    if (this.ctx2d && typeof ImageData !== "undefined") {
      try {
        const img = new ImageData(new Uint8ClampedArray(pixels), width, height);
        this.ctx2d.putImageData(img, 0, 0);
      } catch {
        // Ignore in minimal canvas shims
      }
    }
  }

  getPixels(): Uint8ClampedArray {
    return this.pixels;
  }

  readPixelsRgba(): Uint8ClampedArray {
    return this.pixels;
  }

  captureDataUrl(): string | null {
    if (!this.canvas || typeof this.canvas.toDataURL !== "function") return null;
    try {
      return this.canvas.toDataURL("image/png");
    } catch {
      return null;
    }
  }

  async capturePng(): Promise<Uint8Array | null> {
    if (!this.canvas || typeof this.canvas.toBlob !== "function") return null;
    return new Promise((resolve) => {
      try {
        this.canvas!.toBlob((blob) => {
          if (!blob) return resolve(null);
          void blob
            .arrayBuffer()
            .then((ab) => resolve(new Uint8Array(ab)))
            .catch(() => resolve(null));
        }, "image/png");
      } catch {
        resolve(null);
      }
    });
  }

  dispose(): void {
    this.disposed = true;
    this.ctx2d = null;
    this.canvas = null;
  }
}
