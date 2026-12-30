/**
 * Deterministic architectural path-tracing benchmark scene & runner.
 *
 * Uses pure typed arrays with zero Three.js or DOM requirement so it runs
 * identically in Vitest, browser WebGL2, and native Tauri Vulkan/Metal RT.
 */

import { createBestPathTraceSession, type PathTraceCapabilities } from "./backend";
import type { PathTraceSceneSnapshot } from "./sceneSnapshot";

export interface PathTraceBenchmarkResult {
  readonly capabilities: PathTraceCapabilities;
  readonly width: number;
  readonly height: number;
  readonly samples: number;
  readonly maxBounces: number;
  readonly totalMs: number;
  readonly avgSampleMs: number;
  readonly raysPerSec: number;
}

/** Build a small, deterministic box room + glazed pane + metallic block + area light. */
export function createBenchmarkSceneSnapshot(): PathTraceSceneSnapshot {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const triMatIndices: number[] = [];

  const pushQuad = (
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    p3: readonly [number, number, number],
    n: readonly [number, number, number],
    matIdx: number,
  ) => {
    const base = positions.length / 3;
    for (const p of [p0, p1, p2, p3]) {
      positions.push(p[0], p[1], p[2]);
      normals.push(n[0], n[1], n[2]);
      colors.push(1, 1, 1);
    }
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    triMatIndices.push(matIdx, matIdx);
  };

  // Floor (mat 0: matte concrete)
  pushQuad([-4, -4, 0], [4, -4, 0], [4, 4, 0], [-4, 4, 0], [0, 0, 1], 0);
  // Back wall (mat 0)
  pushQuad([-4, 4, 0], [4, 4, 0], [4, 4, 4], [-4, 4, 4], [0, -1, 0], 0);
  // Left wall (mat 0)
  pushQuad([-4, -4, 0], [-4, 4, 0], [-4, 4, 4], [-4, -4, 4], [1, 0, 0], 0);
  // Metallic block front + top (mat 1: brushed metal)
  pushQuad([-1.2, 0.5, 0], [0.8, 0.5, 0], [0.8, 0.5, 1.8], [-1.2, 0.5, 1.8], [0, -1, 0], 1);
  pushQuad([-1.2, 0.5, 1.8], [0.8, 0.5, 1.8], [0.8, 2.2, 1.8], [-1.2, 2.2, 1.8], [0, 0, 1], 1);
  // Glazed pane (mat 2: architectural glass)
  pushQuad([1.2, 0.2, 0.2], [2.8, 0.2, 0.2], [2.8, 0.2, 2.4], [1.2, 0.2, 2.4], [0, -1, 0], 2);

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    colors: new Float32Array(colors),
    uvs: new Float32Array(uvs),
    indices: new Uint32Array(indices),
    triMatIndices: new Uint32Array(triMatIndices),
    triangleCount: indices.length / 3,
    vertexCount: positions.length / 3,
    materials: [
      {
        albedo: [0.76, 0.75, 0.72],
        roughness: 0.78,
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
      },
      {
        albedo: [0.85, 0.87, 0.9],
        roughness: 0.22,
        metalness: 0.92,
        emissive: [0, 0, 0],
        transmission: 0,
        ior: 1.5,
        opacity: 1,
        albedoTexIndex: -1,
        roughnessTexIndex: -1,
        bumpTexIndex: -1,
        uvRepeat: [1, 1],
        uvOffset: [0, 0],
      },
      {
        albedo: [0.82, 0.92, 0.98],
        roughness: 0.05,
        metalness: 0,
        emissive: [0, 0, 0],
        transmission: 0.85,
        ior: 1.5,
        opacity: 0.35,
        albedoTexIndex: -1,
        roughnessTexIndex: -1,
        bumpTexIndex: -1,
        uvRepeat: [1, 1],
        uvOffset: [0, 0],
      },
    ],
    texAtlas: {
      width: 1,
      height: 1,
      tileSize: 1,
      cols: 1,
      rows: 1,
      tileCount: 0,
      data: new Uint8Array([255, 255, 255, 255]),
    },
    lights: [
      {
        kind: "area",
        position: [0, 0, 3.8],
        direction: [0, 0, -1],
        color: [1, 0.96, 0.9],
        intensity: 12,
        radius: 0.5,
        cosOuter: -1,
        cosInner: -1,
        halfU: [1, 0, 0],
        halfV: [0, 0.6, 0],
      },
    ],
    camera: {
      kind: "perspective",
      position: [0.4, -5.2, 2.2],
      right: [1, 0, 0],
      up: [0, 0.25, 0.9682],
      forward: [-0.08, 0.965, -0.249],
      fovRad: (45 * Math.PI) / 180,
      aspect: 16 / 9,
      orthoHalfW: 1,
      orthoHalfH: 1,
    },
    env: {
      sunDir: [0.45, -0.55, 0.7],
      sunColor: [1, 0.95, 0.85],
      sunIntensity: 2.2,
      sunAngularRadiusRad: 0.03,
      skyZenith: [0.22, 0.44, 0.82],
      skyHorizon: [0.75, 0.84, 0.94],
      groundColor: [0.24, 0.23, 0.22],
      iblIntensity: 0.9,
      exposure: 1.0,
      toneMapping: "aces",
      shadowsEnabled: true,
      clipPlane: null,
      bloomIntensity: 0,
    },
    bounds: {
      min: [-4, -4, 0],
      max: [4, 4, 4],
    },
  };
}

/** Run a short timed path-tracing benchmark on the best available RT backend. */
export async function runPathTraceBenchmark(opts?: {
  readonly width?: number;
  readonly height?: number;
  readonly samples?: number;
  readonly maxBounces?: number;
  readonly forceCpu?: boolean;
}): Promise<PathTraceBenchmarkResult> {
  const width = Math.max(16, Math.floor(opts?.width ?? 320));
  const height = Math.max(16, Math.floor(opts?.height ?? 180));
  const samples = Math.max(1, Math.floor(opts?.samples ?? 8));
  const maxBounces = Math.max(1, Math.min(8, Math.floor(opts?.maxBounces ?? 4)));
  const snap = createBenchmarkSceneSnapshot();
  const canvas =
    !opts?.forceCpu && typeof document !== "undefined"
      ? document.createElement("canvas")
      : null;
  if (canvas) {
    canvas.width = width;
    canvas.height = height;
  }

  const session = await createBestPathTraceSession(canvas, width, height, snap, {
    config: { targetSamples: samples, maxBounces, denoise: true },
    forceCpu: opts?.forceCpu,
  });

  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const t0 = now();
  try {
    while (session.sampleCount < samples) {
      const ok = session.stepAsync ? await session.stepAsync() : session.step();
      if (!ok) break;
    }
    // Synchronize async GPU command queues (WebGL2) before stopping the clock.
    if (session.capabilities.backend === "webgl2-gpu") {
      session.readPixelsRgba?.();
    }
  } finally {
    session.dispose();
  }
  const totalMs = Math.max(0.01, now() - t0);
  const doneSamples = Math.max(1, session.sampleCount || samples);
  const avgSampleMs = totalMs / doneSamples;
  const raysPerSec = (width * height * (maxBounces + 1)) / (avgSampleMs / 1000);

  return {
    capabilities: session.capabilities,
    width,
    height,
    samples: doneSamples,
    maxBounces,
    totalMs,
    avgSampleMs,
    raysPerSec,
  };
}
