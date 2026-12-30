/**
 * Pure procedural equirectangular HDRI library + IES-style spot beam profiles.
 *
 * Generates linear `Float32Array` RGBA HDR environment maps that plug straight
 * into `setCustomPathTraceHdr()` and the 2D HDRI CDF MIS importance sampler
 * (zero external downloads, zero network latency, deterministic lighting).
 */

import type { PathTraceEnvMap } from "./pathTracer/sceneSnapshot";

export const PROCEDURAL_HDRI_IDS = [
  "studioSoftbox",
  "museumSkylight",
  "goldenCoast",
  "overcastCourtyard",
  "twilight",
] as const;
export type ProceduralHdriId = (typeof PROCEDURAL_HDRI_IDS)[number];

export interface ProceduralHdriMeta {
  readonly id: ProceduralHdriId;
  readonly swatch: readonly [string, string, string];
  readonly defaultExposure: number;
  readonly defaultIblIntensity: number;
}

export const PROCEDURAL_HDRI_LIBRARY: readonly ProceduralHdriMeta[] = [
  { id: "studioSoftbox", swatch: ["#f8fafc", "#cbd5e1", "#334155"], defaultExposure: 0.95, defaultIblIntensity: 1.0 },
  { id: "museumSkylight", swatch: ["#e2e8f0", "#d6d3d1", "#57534e"], defaultExposure: 1.05, defaultIblIntensity: 0.95 },
  { id: "goldenCoast", swatch: ["#38bdf8", "#fbbf24", "#78350f"], defaultExposure: 0.9, defaultIblIntensity: 1.1 },
  { id: "overcastCourtyard", swatch: ["#cbd5e1", "#94a3b8", "#475569"], defaultExposure: 1.1, defaultIblIntensity: 1.0 },
  { id: "twilight", swatch: ["#0f172a", "#3b82f6", "#f97316"], defaultExposure: 1.25, defaultIblIntensity: 0.95 },
];

export const BEAM_PROFILE_IDS = ["wide", "museum", "downlight", "accent", "graze"] as const;
export type BeamProfileId = (typeof BEAM_PROFILE_IDS)[number];

export interface BeamProfileSpec {
  readonly id: BeamProfileId;
  readonly angleDeg: number;
  readonly intensityScale: number;
  readonly decay: number;
}

export const BEAM_PROFILES: Record<BeamProfileId, BeamProfileSpec> = {
  wide: { id: "wide", angleDeg: 62, intensityScale: 1.0, decay: 1.5 },
  museum: { id: "museum", angleDeg: 28, intensityScale: 1.4, decay: 2.0 },
  downlight: { id: "downlight", angleDeg: 42, intensityScale: 1.2, decay: 2.0 },
  accent: { id: "accent", angleDeg: 16, intensityScale: 2.0, decay: 2.2 },
  graze: { id: "graze", angleDeg: 22, intensityScale: 1.6, decay: 1.8 },
};

const hdriCache = new Map<ProceduralHdriId, PathTraceEnvMap>();

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / Math.max(1e-6, e1 - e0));
  return t * t * (3 - 2 * t);
};

function gaussianLobe(dx: number, dy: number, dz: number, lx: number, ly: number, lz: number, sharpness: number): number {
  const dot = dx * lx + dy * ly + dz * lz;
  if (dot <= 0) return 0;
  return Math.pow(dot, sharpness);
}

/**
 * Generate (or return cached) linear Float32 equirectangular HDRI map.
 */
export function generateProceduralHdri(
  id: ProceduralHdriId,
  width = 128,
  height = 64,
): PathTraceEnvMap {
  if (width === 128 && height === 64) {
    const hit = hdriCache.get(id);
    if (hit) return hit;
  }
  const w = Math.max(16, Math.floor(width));
  const h = Math.max(8, Math.floor(height));
  const data = new Float32Array(w * h * 4);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const theta = v * Math.PI;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta); // +1 zenith, -1 nadir
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const phi = (0.5 - u) * Math.PI * 2;
      const dx = sinT * Math.cos(phi);
      const dy = sinT * Math.sin(phi);
      const dz = cosT;

      let r = 0;
      let g = 0;
      let b = 0;

      if (id === "studioSoftbox") {
        // Dark neutral cyclorama with two overhead studio softboxes + crisp rim strip
        const bg = dz > 0 ? mix(0.14, 0.24, dz) : mix(0.12, 0.06, -dz);
        r = bg; g = bg; b = bg * 1.04;
        const key = gaussianLobe(dx, dy, dz, 0.62, 0.45, 0.64, 18) * 14.0;
        const fill = gaussianLobe(dx, dy, dz, -0.72, 0.32, 0.61, 10) * 6.5;
        const rim = gaussianLobe(dx, dy, dz, -0.15, -0.92, 0.36, 28) * 9.0;
        r += key * 1.04 + fill * 0.90 + rim * 1.0;
        g += key * 1.00 + fill * 0.95 + rim * 1.02;
        b += key * 0.94 + fill * 1.08 + rim * 1.08;
      } else if (id === "museumSkylight") {
        // Tall diffused atrium skylight band + warm terrazzo bounce floor
        const skylight = smoothstep(0.32, 0.72, dz) * (1 - smoothstep(0.22, 0.55, Math.abs(dy)));
        const wall = dz > 0 ? mix(0.22, 0.45, dz) : mix(0.20, 0.14, -dz);
        r = wall * 1.03 + skylight * 8.0;
        g = wall * 1.00 + skylight * 8.2;
        b = wall * 0.96 + skylight * 8.6;
        const warmBounce = gaussianLobe(dx, dy, dz, 0.3, 0.2, -0.93, 4) * 0.18;
        r += warmBounce * 1.2;
        g += warmBounce * 1.0;
        b += warmBounce * 0.7;
      } else if (id === "goldenCoast") {
        // Warm low-elevation solar disk + azure zenith + reflective sea horizon
        const up = clamp01(dz);
        const hor = Math.exp(-Math.abs(dz) * 5.2);
        if (dz >= 0) {
          r = mix(1.25, 0.22, Math.pow(up, 0.52));
          g = mix(0.76, 0.48, Math.pow(up, 0.52));
          b = mix(0.42, 1.05, Math.pow(up, 0.52));
        } else {
          r = mix(0.68, 0.08, Math.pow(clamp01(-dz), 0.45));
          g = mix(0.52, 0.14, Math.pow(clamp01(-dz), 0.45));
          b = mix(0.36, 0.22, Math.pow(clamp01(-dz), 0.45));
        }
        const sun = gaussianLobe(dx, dy, dz, 0.78, 0.48, 0.39, 140) * 32.0;
        const glow = gaussianLobe(dx, dy, dz, 0.78, 0.48, 0.39, 10) * 1.8;
        r += sun * 1.0 + glow * 1.1 + hor * 0.45;
        g += sun * 0.78 + glow * 0.68 + hor * 0.28;
        b += sun * 0.45 + glow * 0.32 + hor * 0.10;
      } else if (id === "overcastCourtyard") {
        // Soft shadow-friendly cloud canopy with subtle directional break
        const cloud = Math.sin(dx * 5.2 + dy * 3.1) * 0.08 + Math.cos(dx * 9.0 - dy * 7.2) * 0.04;
        if (dz >= 0) {
          const t = Math.pow(clamp01(dz), 0.45);
          const lum = mix(0.62, 1.12, t) + cloud * (0.4 + 0.6 * dz);
          r = lum * 0.96; g = lum * 0.99; b = lum * 1.05;
        } else {
          const t = Math.pow(clamp01(-dz), 0.45);
          const lum = mix(0.45, 0.16, t);
          r = lum * 0.98; g = lum * 0.97; b = lum * 0.94;
        }
        const sunBreak = gaussianLobe(dx, dy, dz, 0.45, 0.35, 0.82, 8) * 1.9;
        r += sunBreak * 1.02; g += sunBreak * 1.0; b += sunBreak * 0.96;
      } else {
        // Twilight: cobalt upper dome, burnt amber sunset band, gentle city bounce
        if (dz >= 0) {
          const t = Math.pow(clamp01(dz), 0.42);
          r = mix(0.42, 0.03, t);
          g = mix(0.24, 0.06, t);
          b = mix(0.38, 0.22, t);
        } else {
          const t = Math.pow(clamp01(-dz), 0.5);
          r = mix(0.18, 0.04, t);
          g = mix(0.12, 0.04, t);
          b = mix(0.20, 0.06, t);
        }
        const sunsetBand = gaussianLobe(dx, dy, dz, -0.78, -0.52, 0.12, 12) * 4.2;
        const moon = gaussianLobe(dx, dy, dz, 0.52, 0.55, 0.65, 90) * 6.0;
        r += sunsetBand * 1.35 + moon * 0.62;
        g += sunsetBand * 0.56 + moon * 0.78;
        b += sunsetBand * 0.24 + moon * 1.15;
      }

      const idx = (y * w + x) * 4;
      data[idx] = Math.max(0, Math.min(64, r));
      data[idx + 1] = Math.max(0, Math.min(64, g));
      data[idx + 2] = Math.max(0, Math.min(64, b));
      data[idx + 3] = 1;
    }
  }

  const envMap: PathTraceEnvMap = { width: w, height: h, data, rotationRad: 0 };
  if (w === 128 && h === 64) {
    hdriCache.set(id, envMap);
  }
  return envMap;
}
