/**
 * Unified path-tracing backend abstraction and hardware-RT capability probe.
 *
 * Resolution order:
 *   1. Native Tauri Rust `wgpu` hardware RT (`rt_capabilities` / Stage 2 —
 *      Vulkan `VK_KHR_ray_query` on NVIDIA RTX, AMD RDNA 2–4, Intel Arc;
 *      Metal Ray Tracing on Apple Silicon M1–M4+).
 *   2. WebGL2 GPU BVH progressive path tracer + GPU À-Trous denoiser (Stage 1).
 *   3. Pure TypeScript CPU fallback path tracer (headless/software GL).
 */

import { t } from "../../../i18n/t";
import { encodeRgbaToPng } from "../pngEncode";
import { buildFlatBvh, type FlatBvh } from "./bvh";
import { CpuPathTracer } from "./cpuPathTracer";
import { GpuPathTracer } from "./gpuPathTracer";
import { NativeRtPathTracer } from "./nativeRt";
import type {
  PathTraceCamera,
  PathTraceEnvironment,
  PathTraceLight,
  PathTraceSceneSnapshot,
  PathTraceTileRect,
} from "./sceneSnapshot";

export type PathTraceBackendKind = "native-hw-rt" | "webgl2-gpu" | "cpu-fallback";
export type PathTraceVendor = "nvidia" | "amd" | "intel" | "apple" | "unknown";

export interface PathTraceCapabilities {
  readonly backend: PathTraceBackendKind;
  readonly adapterName: string;
  readonly hardwareRt: boolean;
  readonly vendor: PathTraceVendor;
  readonly denoiser?: "optix-ai" | "wgsl-atrous" | "webgl2-atrous";
  readonly backendApi?: string;
  readonly driverInfo?: string;
}

export interface PathTraceMetrics {
  readonly lastSampleMs: number;
  readonly avgSampleMs: number;
  readonly raysPerSec: number;
}

export interface PathTraceSessionConfig {
  readonly targetSamples: number;
  readonly maxBounces: number;
  readonly denoise: boolean;
}

export interface PathTraceSession {
  readonly capabilities: PathTraceCapabilities;
  readonly width: number;
  readonly height: number;
  readonly sampleCount: number;
  readonly targetSamples: number;
  readonly paused: boolean;
  setPaused(paused: boolean): void;
  setConfig(patch: Partial<PathTraceSessionConfig>): void;
  updateCameraAndEnv(
    camera: PathTraceCamera,
    env: PathTraceEnvironment,
    lights?: readonly PathTraceLight[],
  ): void;
  updatePostProcess?(env: PathTraceEnvironment): void;
  updateMaterials?(materials: readonly PathTraceSceneSnapshot["materials"][number][]): void;
  setTileRect?(tile: PathTraceTileRect | null): void | Promise<void>;
  readPixelsRgba?(): Uint8ClampedArray | Uint8Array | null;
  reset(): void;
  step(): boolean;
  stepAsync?(): Promise<boolean>;
  getMetrics(): PathTraceMetrics;
  captureDataUrl(): string | null;
  capturePng(): Promise<Uint8Array | null>;
  dispose(): void;
}

function classifyVendor(name: string): PathTraceVendor {
  const lower = name.toLowerCase();
  if (/nvidia|geforce|rtx|gtx|quadro/.test(lower)) return "nvidia";
  if (/amd|radeon|rdna|rx \d/.test(lower)) return "amd";
  if (/intel|arc |iris|uhd|xe /.test(lower)) return "intel";
  if (/apple|m1|m2|m3|m4/.test(lower)) return "apple";
  return "unknown";
}

/**
 * Probe the Tauri desktop backend for Stage 2 native Rust `wgpu` hardware RT.
 * Returns `null` gracefully on web or when the desktop command is not built yet.
 */
export async function probeNativeRtCapabilities(): Promise<PathTraceCapabilities | null> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
    return null;
  }
  try {
    const core = await import("@tauri-apps/api/core");
    const res = (await core.invoke("rt_capabilities")) as Partial<PathTraceCapabilities> | null;
    if (res && typeof res.adapterName === "string" && typeof res.hardwareRt === "boolean") {
      return {
        backend: res.hardwareRt ? "native-hw-rt" : "webgl2-gpu",
        adapterName: res.adapterName,
        hardwareRt: res.hardwareRt,
        vendor: res.vendor ?? classifyVendor(res.adapterName),
        denoiser:
          res.denoiser === "optix-ai"
            ? "optix-ai"
            : res.denoiser === "wgsl-atrous"
              ? "wgsl-atrous"
              : undefined,
        ...(res.backendApi ? { backendApi: res.backendApi } : {}),
        ...(res.driverInfo ? { driverInfo: res.driverInfo } : {}),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function probeWebgl2Capabilities(
  canvas?: HTMLCanvasElement | null,
): PathTraceCapabilities | null {
  try {
    const target =
      canvas ??
      (typeof document !== "undefined" ? document.createElement("canvas") : null);
    if (!target) return null;
    const gl = target.getContext("webgl2", { preserveDrawingBuffer: true, antialias: false });
    if (!gl) return null;
    const hasFloat =
      Boolean(gl.getExtension("EXT_color_buffer_float")) ||
      Boolean(gl.getExtension("EXT_color_buffer_half_float"));
    if (!hasFloat) return null;
    let adapterName = "WebGL2 GPU";
    try {
      const dbg = gl.getExtension("WEBGL_debug_renderer_info") as
        | { UNMASKED_RENDERER_WEBGL: number }
        | null;
      if (dbg) {
        const raw = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
        if (typeof raw === "string" && raw.trim()) adapterName = raw.trim();
      }
    } catch {
      // Ignore restricted renderer info
    }
    return {
      backend: "webgl2-gpu",
      adapterName,
      hardwareRt: false,
      vendor: classifyVendor(adapterName),
      denoiser: "webgl2-atrous",
    };
  } catch {
    return null;
  }
}

export async function detectPathTraceCapabilities(
  canvas?: HTMLCanvasElement | null,
): Promise<PathTraceCapabilities> {
  const native = await probeNativeRtCapabilities();
  if (native && native.hardwareRt) return native;

  const glCaps = probeWebgl2Capabilities(canvas);
  if (glCaps) return glCaps;

  return {
    backend: "cpu-fallback",
    adapterName: t("renderStudio.pt.cpuBadge"),
    hardwareRt: false,
    vendor: "unknown",
  };
}

export function createPathTraceSession(
  canvas: HTMLCanvasElement | null,
  width: number,
  height: number,
  snapshot: PathTraceSceneSnapshot,
  options?: {
    bvh?: FlatBvh;
    config?: Partial<PathTraceSessionConfig>;
    forceCpu?: boolean;
  },
): PathTraceSession {
  const bvh = options?.bvh ?? buildFlatBvh(snapshot.positions, snapshot.indices);
  let targetSamples = Math.max(1, options?.config?.targetSamples ?? 64);
  let maxBounces = Math.max(1, Math.min(8, options?.config?.maxBounces ?? 4));
  let denoise = options?.config?.denoise ?? true;
  let paused = false;

  const gpu =
    !options?.forceCpu && canvas
      ? GpuPathTracer.create(canvas, width, height, snapshot, {
          bvh,
          config: { maxBounces, denoise },
        })
      : null;

  const cpu = gpu
    ? null
    : new CpuPathTracer(width, height, snapshot, {
        bvh,
        config: { maxBounces, denoise },
        canvas,
      });

  const capabilities: PathTraceCapabilities = gpu
    ? probeWebgl2Capabilities(canvas) ?? {
        backend: "webgl2-gpu",
        adapterName: "WebGL2 GPU",
        hardwareRt: false,
        vendor: "unknown",
        denoiser: "webgl2-atrous",
      }
    : {
        backend: "cpu-fallback",
        adapterName: t("renderStudio.pt.cpuBadge"),
        hardwareRt: false,
        vendor: "unknown",
      };

  const safeW = Math.max(1, Math.floor(width));
  const safeH = Math.max(1, Math.floor(height));
  let lastSampleMs = 0;
  let totalSampleMs = 0;
  let timedSamples = 0;
  let prevStepEndMs = 0;
  const nowMs = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const recordTiming = (ms: number, count = 1) => {
    if (count <= 0 || !Number.isFinite(ms) || ms < 0) return;
    lastSampleMs = ms / count;
    totalSampleMs += ms;
    timedSamples += count;
  };
  const resetTiming = () => {
    lastSampleMs = 0;
    totalSampleMs = 0;
    timedSamples = 0;
    prevStepEndMs = 0;
  };
  const readMetrics = (): PathTraceMetrics => {
    const avg = timedSamples > 0 ? totalSampleMs / timedSamples : 0;
    const raysPerSample = safeW * safeH * (maxBounces + 1);
    return {
      lastSampleMs,
      avgSampleMs: avg,
      raysPerSec: avg > 0.001 ? raysPerSample / (avg / 1000) : 0,
    };
  };

  const session: PathTraceSession = {
    capabilities,
    width: safeW,
    height: safeH,
    get sampleCount() {
      return gpu ? gpu.sampleCount : cpu!.sampleCount;
    },
    get targetSamples() {
      return targetSamples;
    },
    get paused() {
      return paused;
    },
    setPaused(next: boolean) {
      paused = next;
      prevStepEndMs = 0;
    },
    setConfig(patch: Partial<PathTraceSessionConfig>) {
      if (patch.targetSamples !== undefined) {
        targetSamples = Math.max(1, Math.floor(patch.targetSamples));
      }
      if (patch.maxBounces !== undefined) {
        maxBounces = Math.max(1, Math.min(8, Math.floor(patch.maxBounces)));
      }
      if (patch.denoise !== undefined) {
        denoise = patch.denoise;
      }
      if (gpu) gpu.setConfig({ maxBounces, denoise });
      else cpu!.setConfig({ maxBounces, denoise });
    },
    updateCameraAndEnv(
      camera: PathTraceCamera,
      env: PathTraceEnvironment,
      lights?: readonly PathTraceLight[],
    ) {
      resetTiming();
      if (gpu) gpu.updateCameraAndEnv(camera, env, lights);
      else cpu!.updateCameraAndEnv(camera, env, lights);
    },
    updatePostProcess(env: PathTraceEnvironment) {
      if (gpu) gpu.updatePostProcess(env);
      else cpu!.updatePostProcess(env);
    },
    updateMaterials(materials: readonly PathTraceSceneSnapshot["materials"][number][]) {
      resetTiming();
      if (gpu) gpu.updateMaterials(materials);
      else cpu!.updateMaterials(materials);
    },
    setTileRect(tile: PathTraceTileRect | null) {
      resetTiming();
      if (gpu) gpu.setTileRect(tile);
      else cpu!.setTileRect(tile);
    },
    readPixelsRgba() {
      return gpu ? gpu.readPixelsRgba() : cpu!.readPixelsRgba();
    },
    reset() {
      resetTiming();
      if (gpu) gpu.reset();
      else cpu!.reset();
    },
    step(): boolean {
      if (paused) return false;
      const cur = gpu ? gpu.sampleCount : cpu!.sampleCount;
      if (cur >= targetSamples) return false;
      const t0 = nowMs();
      if (gpu) gpu.stepSample();
      else cpu!.stepSample();
      const t1 = nowMs();
      const syncDt = t1 - t0;
      const gapDt = prevStepEndMs > 0 ? t1 - prevStepEndMs : syncDt;
      const effectiveDt = gapDt < 2000 ? Math.max(syncDt, gapDt) : syncDt;
      prevStepEndMs = t1;
      recordTiming(effectiveDt, 1);
      return true;
    },
    getMetrics(): PathTraceMetrics {
      return readMetrics();
    },
    captureDataUrl(): string | null {
      return gpu ? gpu.captureDataUrl() : cpu!.captureDataUrl();
    },
    capturePng(): Promise<Uint8Array | null> {
      return gpu ? gpu.capturePng() : cpu!.capturePng();
    },
    dispose() {
      if (gpu) gpu.dispose();
      else cpu!.dispose();
    },
  };

  return session;
}

/**
 * Prefer Stage 2 native Tauri Rust `wgpu` hardware RT (Vulkan / Metal) when
 * available, probing BEFORE creating a WebGL2 context on `canvas` (since a
 * single canvas cannot hold both `"2d"` and `"webgl2"` contexts).
 * Automatically falls back to Stage 1 WebGL2 GPU BVH or CPU software tracing.
 */
export async function createBestPathTraceSession(
  canvas: HTMLCanvasElement | null,
  width: number,
  height: number,
  snapshot: PathTraceSceneSnapshot,
  options?: {
    bvh?: FlatBvh;
    config?: Partial<PathTraceSessionConfig>;
    forceCpu?: boolean;
  },
): Promise<PathTraceSession> {
  if (!options?.forceCpu && canvas) {
    const nativeCaps = await probeNativeRtCapabilities();
    if (nativeCaps && nativeCaps.hardwareRt) {
      let targetSamples = Math.max(1, options?.config?.targetSamples ?? 64);
      let maxBounces = Math.max(1, Math.min(8, options?.config?.maxBounces ?? 4));
      let denoise = options?.config?.denoise ?? true;
      let paused = false;

      const native = await NativeRtPathTracer.create(canvas, width, height, snapshot, {
        maxBounces,
        denoise,
      });
      if (native) {
        let nLastMs = 0;
        let nTotalMs = 0;
        let nTimed = 0;
        const nNow = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
        return {
          capabilities: nativeCaps,
          width: native.width,
          height: native.height,
          get sampleCount() {
            return native.sampleCount;
          },
          get targetSamples() {
            return targetSamples;
          },
          get paused() {
            return paused;
          },
          setPaused(next: boolean) {
            paused = next;
          },
          setConfig(patch: Partial<PathTraceSessionConfig>) {
            if (patch.targetSamples !== undefined) {
              targetSamples = Math.max(1, Math.floor(patch.targetSamples));
            }
            if (patch.maxBounces !== undefined) {
              maxBounces = Math.max(1, Math.min(8, Math.floor(patch.maxBounces)));
            }
            if (patch.denoise !== undefined) {
              denoise = patch.denoise;
            }
            native.setConfig({ maxBounces, denoise });
          },
          updateCameraAndEnv(
            camera: PathTraceCamera,
            env: PathTraceEnvironment,
            lights?: readonly PathTraceLight[],
          ) {
            nLastMs = 0;
            nTotalMs = 0;
            nTimed = 0;
            native.updateCameraAndEnv(camera, env, lights);
          },
          updatePostProcess(env: PathTraceEnvironment) {
            native.updatePostProcess(env);
          },
          updateMaterials(materials: readonly PathTraceSceneSnapshot["materials"][number][]) {
            nLastMs = 0;
            nTotalMs = 0;
            nTimed = 0;
            native.updateMaterials(materials);
          },
          setTileRect(tile: PathTraceTileRect | null) {
            nLastMs = 0;
            nTotalMs = 0;
            nTimed = 0;
            return native.setTileRect(tile);
          },
          readPixelsRgba() {
            return native.readPixelsRgba();
          },
          reset() {
            nLastMs = 0;
            nTotalMs = 0;
            nTimed = 0;
            native.reset();
          },
          step(): boolean {
            return false;
          },
          async stepAsync(): Promise<boolean> {
            if (paused) return false;
            const remaining = targetSamples - native.sampleCount;
            if (remaining <= 0) return false;
            const batch = Math.min(4, remaining);
            const t0 = nNow();
            const ok = await native.stepSample(batch);
            const dt = nNow() - t0;
            if (ok && Number.isFinite(dt) && dt >= 0) {
              nLastMs = dt / batch;
              nTotalMs += dt;
              nTimed += batch;
            }
            return ok;
          },
          getMetrics(): PathTraceMetrics {
            const avg = nTimed > 0 ? nTotalMs / nTimed : 0;
            const raysPerSample = native.width * native.height * (maxBounces + 1);
            return {
              lastSampleMs: nLastMs,
              avgSampleMs: avg,
              raysPerSec: avg > 0.001 ? raysPerSample / (avg / 1000) : 0,
            };
          },
          captureDataUrl(): string | null {
            return native.captureDataUrl();
          },
          capturePng(): Promise<Uint8Array | null> {
            return native.capturePng();
          },
          dispose() {
            native.dispose();
          },
        };
      }
    }
  }

  return createPathTraceSession(canvas, width, height, snapshot, options);
}

/**
 * Render a standalone offline path-traced PNG at `(width, height)` using the
 * best available backend (native hardware RT, WebGL2 GPU BVH, or CPU fallback).
 *
 * Captures larger than 2048 px (including 4K, 8K, and 16K) automatically run in
 * overlapping tiles using a single GPU/native session and stream rows straight
 * to PNG via `encodeRgbaToPng`, avoiding VRAM limits and canvas ceilings.
 */
export async function renderPathTracedPng(
  snapshot: PathTraceSceneSnapshot,
  width: number,
  height: number,
  options?: {
    samples?: number;
    maxBounces?: number;
    denoise?: boolean;
    forceCpu?: boolean;
    signal?: AbortSignal;
    tileSize?: number;
    apron?: number;
    onProgress?: (
      done: number,
      total: number,
      tile?: { tileIndex: number; tileCount: number },
    ) => void;
  },
): Promise<Uint8Array | null> {
  if (options?.signal?.aborted) return null;
  const w = Math.max(16, Math.min(16384, Math.floor(width)));
  const h = Math.max(16, Math.min(16384, Math.floor(height)));
  const total = Math.max(1, Math.floor(options?.samples ?? 64));
  const useTiling =
    w > 2048 ||
    h > 2048 ||
    (options?.tileSize !== undefined && (w > options.tileSize || h > options.tileSize));

  const offscreenCanvas =
    typeof document !== "undefined" ? document.createElement("canvas") : null;

  if (!useTiling) {
    const session = await createBestPathTraceSession(offscreenCanvas, w, h, snapshot, {
      config: {
        targetSamples: total,
        maxBounces: options?.maxBounces ?? 4,
        denoise: options?.denoise ?? true,
      },
      forceCpu: options?.forceCpu,
    });
    try {
      while (session.sampleCount < total) {
        if (options?.signal?.aborted) return null;
        const ok = session.stepAsync ? await session.stepAsync() : session.step();
        if (!ok) break;
        options?.onProgress?.(session.sampleCount, total);
        await new Promise((r) => setTimeout(r, 0));
      }
      if (options?.signal?.aborted) return null;
      return await session.capturePng();
    } finally {
      session.dispose();
    }
  }

  const tileMax = Math.max(16, Math.floor(options?.tileSize ?? 1024));
  const apron = Math.max(0, Math.min(64, Math.floor(options?.apron ?? 16)));
  const bufW = Math.min(w, tileMax + 2 * apron);
  const bufH = Math.min(h, tileMax + 2 * apron);

  const tiles: { tx0: number; ty0: number; tw: number; th: number }[] = [];
  for (let ty0 = 0; ty0 < h; ty0 += tileMax) {
    const th = Math.min(tileMax, h - ty0);
    for (let tx0 = 0; tx0 < w; tx0 += tileMax) {
      const tw = Math.min(tileMax, w - tx0);
      tiles.push({ tx0, ty0, tw, th });
    }
  }

  const session = await createBestPathTraceSession(offscreenCanvas, bufW, bufH, snapshot, {
    config: {
      targetSamples: total,
      maxBounces: options?.maxBounces ?? 4,
      denoise: options?.denoise ?? true,
    },
    forceCpu: options?.forceCpu,
  });

  try {
    const fullRgba = new Uint8Array(w * h * 4);
    const fullRowBytes = w * 4;
    const tileRowBytes = bufW * 4;

    for (let i = 0; i < tiles.length; i++) {
      if (options?.signal?.aborted) return null;
      const { tx0, ty0, tw, th } = tiles[i]!;
      const rx0 = Math.min(Math.max(0, tx0 - apron), w - bufW);
      const ry0 = Math.min(Math.max(0, ty0 - apron), h - bufH);
      const cropX = tx0 - rx0;
      const cropY = ty0 - ry0;

      if (!session.setTileRect || !session.readPixelsRgba) {
        return null;
      }
      await session.setTileRect({
        offsetX: rx0,
        offsetY: ry0,
        fullWidth: w,
        fullHeight: h,
      });

      while (session.sampleCount < total) {
        if (options?.signal?.aborted) return null;
        const ok = session.stepAsync ? await session.stepAsync() : session.step();
        if (!ok) break;
        options?.onProgress?.(session.sampleCount, total, {
          tileIndex: i + 1,
          tileCount: tiles.length,
        });
        await new Promise((r) => setTimeout(r, 0));
      }
      if (options?.signal?.aborted) return null;

      const tileRgba = session.readPixelsRgba();
      if (!tileRgba || tileRgba.byteLength < bufW * bufH * 4) return null;
      const copyBytes = tw * 4;
      for (let r = 0; r < th; r++) {
        const srcOff = (cropY + r) * tileRowBytes + cropX * 4;
        const dstOff = (ty0 + r) * fullRowBytes + tx0 * 4;
        fullRgba.set(tileRgba.subarray(srcOff, srcOff + copyBytes), dstOff);
      }
    }

    if (options?.signal?.aborted) return null;
    return await encodeRgbaToPng(fullRgba, w, h);
  } finally {
    session.dispose();
  }
}
