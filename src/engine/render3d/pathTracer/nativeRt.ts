/**
 * Stage 2 Tauri Rust `wgpu` hardware-RT client bridge.
 *
 * Streams scene snapshots to `src-tauri/src/raytrace.rs`, runs hardware
 * `VK_KHR_ray_query` (Vulkan) or Metal Ray Tracing on the GPU with WGSL
 * À-Trous denoising, and blits raw RGBA8 binary responses onto a 2D canvas.
 */

import { hasTauri } from "../../../ipc/commands";
import {
  colorGradeIndex,
  hatchPatternIndex,
  printPaletteIndex,
  stylizationModeIndex,
} from "../stylization";
import type {
  PathTraceCamera,
  PathTraceEnvironment,
  PathTraceLight,
  PathTraceSceneSnapshot,
  PathTraceTileRect,
} from "./sceneSnapshot";

export interface NativeRtConfig {
  readonly maxBounces: number;
  readonly denoise: boolean;
}

type TauriInvoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunk));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function typedToBase64(arr: Float32Array | Uint32Array): string {
  return bytesToBase64(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength));
}

function toRgbaBytes(raw: unknown, expectedLen: number): Uint8ClampedArray | null {
  if (raw instanceof Uint8Array) {
    return raw.byteLength === expectedLen
      ? new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.byteLength)
      : null;
  }
  if (raw instanceof ArrayBuffer) {
    return raw.byteLength === expectedLen ? new Uint8ClampedArray(raw) : null;
  }
  if (Array.isArray(raw) && raw.length === expectedLen) {
    return Uint8ClampedArray.from(raw as number[]);
  }
  return null;
}

export class NativeRtPathTracer {
  readonly width: number;
  readonly height: number;
  private readonly canvas: HTMLCanvasElement | null;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly invokeFn: TauriInvoke;
  private sampleCountValue = 0;
  private lastRgba: Uint8ClampedArray | null = null;
  private disposed = false;

  private constructor(
    canvas: HTMLCanvasElement | null,
    width: number,
    height: number,
    invokeFn: TauriInvoke,
  ) {
    this.canvas = canvas;
    this.width = width;
    this.height = height;
    this.invokeFn = invokeFn;
    if (canvas) {
      canvas.width = width;
      canvas.height = height;
      this.ctx = canvas.getContext("2d");
    } else {
      this.ctx = null;
    }
  }

  get sampleCount(): number {
    return this.sampleCountValue;
  }

  static async create(
    canvas: HTMLCanvasElement | null,
    width: number,
    height: number,
    snapshot: PathTraceSceneSnapshot,
    config: NativeRtConfig,
  ): Promise<NativeRtPathTracer | null> {
    if (!hasTauri()) {
      return null;
    }
    const safeW = Math.max(16, Math.floor(width));
    const safeH = Math.max(16, Math.floor(height));
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const payload = {
        width: safeW,
        height: safeH,
        positionsB64: typedToBase64(snapshot.positions),
        normalsB64: typedToBase64(snapshot.normals),
        colorsB64: typedToBase64(snapshot.colors),
        uvsB64: typedToBase64(snapshot.uvs),
        indicesB64: typedToBase64(snapshot.indices),
        triMatIndicesB64: typedToBase64(snapshot.triMatIndices),
        texAtlas: {
          width: snapshot.texAtlas.width,
          height: snapshot.texAtlas.height,
          tileSize: snapshot.texAtlas.tileSize,
          cols: snapshot.texAtlas.cols,
          rows: snapshot.texAtlas.rows,
          tileCount: snapshot.texAtlas.tileCount,
          rgbaB64: bytesToBase64(snapshot.texAtlas.data),
        },
        materials: snapshot.materials.map((m) => ({
          albedo: [...m.albedo],
          roughness: m.roughness,
          metalness: m.metalness,
          emissive: [...m.emissive],
          transmission: m.transmission,
          ior: m.ior,
          opacity: m.opacity,
          albedoTexIndex: m.albedoTexIndex,
          roughnessTexIndex: m.roughnessTexIndex,
          bumpTexIndex: m.bumpTexIndex,
          emissiveTexIndex: m.emissiveTexIndex ?? -1,
          aoTexIndex: m.aoTexIndex ?? -1,
          clearcoat: m.clearcoat ?? 0,
          clearcoatRoughness: m.clearcoatRoughness ?? 0.1,
          uvRepeat: [...m.uvRepeat],
          uvOffset: [...m.uvOffset],
        })),
        lights: snapshot.lights.map((l) => ({
          kind: l.kind,
          position: [...l.position],
          direction: [...l.direction],
          color: [...l.color],
          intensity: l.intensity,
          radius: l.radius,
          cosOuter: l.cosOuter,
          cosInner: l.cosInner,
          halfU: [...l.halfU],
          halfV: [...l.halfV],
        })),
        camera: {
          kind: snapshot.camera.kind,
          position: [...snapshot.camera.position],
          right: [...snapshot.camera.right],
          up: [...snapshot.camera.up],
          forward: [...snapshot.camera.forward],
          fovRad: snapshot.camera.fovRad,
          aspect: snapshot.camera.aspect,
          orthoHalfW: snapshot.camera.orthoHalfW,
          orthoHalfH: snapshot.camera.orthoHalfH,
          apertureRadius: snapshot.camera.apertureRadius ?? 0,
          focusDistance: snapshot.camera.focusDistance ?? 10,
        },
        env: {
          sunDir: [...snapshot.env.sunDir],
          sunColor: [...snapshot.env.sunColor],
          sunIntensity: snapshot.env.sunIntensity,
          sunAngularRadiusRad: snapshot.env.sunAngularRadiusRad,
          skyZenith: [...snapshot.env.skyZenith],
          skyHorizon: [...snapshot.env.skyHorizon],
          groundColor: [...snapshot.env.groundColor],
          iblIntensity: snapshot.env.iblIntensity,
          exposure: snapshot.env.exposure,
          toneMapping: snapshot.env.toneMapping,
          shadowsEnabled: snapshot.env.shadowsEnabled,
          clipPlane: snapshot.env.clipPlane ? [...snapshot.env.clipPlane] : null,
          bloomIntensity: snapshot.env.bloomIntensity ?? 0,
          styleMode: stylizationModeIndex(snapshot.env.stylization?.mode),
          outlineStrength: snapshot.env.stylization?.outlineStrength ?? 0,
          paperGrain: snapshot.env.stylization?.paperGrain ?? 0,
          depthMist: snapshot.env.stylization?.depthMist ?? 0,
          colorGrade: colorGradeIndex(snapshot.env.stylization?.colorGrade),
          shadowCut: snapshot.env.stylization?.shadowCut ?? 0.46,
          hatchPattern: hatchPatternIndex(snapshot.env.stylization?.hatchPattern),
          chromaticAberration: snapshot.env.stylization?.chromaticAberration ?? 0,
          parallaxStrength: snapshot.env.stylization?.parallaxStrength ?? 0,
          parallaxOffset: [
            snapshot.env.stylization?.parallaxOffsetX ?? 0,
            snapshot.env.stylization?.parallaxOffsetY ?? 0,
          ],
          styleBlend: snapshot.env.stylization?.styleBlend ?? 1,
          printPalette: printPaletteIndex(snapshot.env.stylization?.printPalette),
          sectionBox: snapshot.env.sectionBox
            ? {
                min: [...snapshot.env.sectionBox.min],
                max: [...snapshot.env.sectionBox.max],
              }
            : null,
          envMap: snapshot.env.envMap
            ? {
                width: snapshot.env.envMap.width,
                height: snapshot.env.envMap.height,
                rgbaF32B64: typedToBase64(snapshot.env.envMap.data),
                rotationRad: snapshot.env.envMap.rotationRad ?? 0,
              }
            : null,
        },
        maxBounces: Math.max(1, Math.min(8, Math.floor(config.maxBounces))),
        denoise: Boolean(config.denoise),
      };
      const res = (await invoke("rt_load_scene", { payload })) as {
        width: number;
        height: number;
        sampleCount?: number;
      };
      const instance = new NativeRtPathTracer(
        canvas,
        res?.width ?? safeW,
        res?.height ?? safeH,
        invoke as TauriInvoke,
      );
      instance.sampleCountValue = res?.sampleCount ?? 0;
      return instance;
    } catch {
      return null;
    }
  }

  async stepSample(batchSamples = 1): Promise<boolean> {
    if (this.disposed || !hasTauri()) return false;
    const count = Math.max(1, Math.min(8, Math.floor(batchSamples)));
    try {
      const invoke = this.invokeFn;
      const raw = await invoke<ArrayBuffer | Uint8Array | number[]>("rt_render_step", {
        samples: count,
      });
      if (this.disposed) return false;
      const rgba = toRgbaBytes(raw, this.width * this.height * 4);
      if (!rgba) return false;
      const copy = new Uint8ClampedArray(rgba.byteLength);
      copy.set(rgba);
      this.lastRgba = copy;
      if (this.ctx && typeof ImageData !== "undefined") {
        this.ctx.putImageData(new ImageData(copy, this.width, this.height), 0, 0);
      }
      this.sampleCountValue += count;
      return true;
    } catch {
      return false;
    }
  }

  setConfig(patch: Partial<NativeRtConfig>): void {
    if (this.disposed || !hasTauri()) return;
    if (patch.maxBounces !== undefined) {
      this.sampleCountValue = 0;
    }
    const invoke = this.invokeFn;
    void invoke<{ sampleCount?: number } | null>("rt_update_view", {
      payload: {
        maxBounces:
          patch.maxBounces !== undefined
            ? Math.max(1, Math.min(8, Math.floor(patch.maxBounces)))
            : undefined,
        denoise: patch.denoise,
      },
    })
      .then((status) => {
        if (!this.disposed && status && typeof status.sampleCount === "number") {
          this.sampleCountValue = status.sampleCount;
        }
      })
      .catch(() => {});
  }

  updateCameraAndEnv(
    camera: PathTraceCamera,
    env: PathTraceEnvironment,
    lights?: readonly PathTraceLight[],
  ): void {
    if (this.disposed || !hasTauri()) return;
    this.sampleCountValue = 0;
    const invoke = this.invokeFn;
    invoke("rt_update_view", {
      payload: {
        camera: {
          kind: camera.kind,
          position: [...camera.position],
          right: [...camera.right],
          up: [...camera.up],
          forward: [...camera.forward],
          fovRad: camera.fovRad,
          aspect: camera.aspect,
          orthoHalfW: camera.orthoHalfW,
          orthoHalfH: camera.orthoHalfH,
          apertureRadius: camera.apertureRadius ?? 0,
          focusDistance: camera.focusDistance ?? 10,
        },
        env: {
          sunDir: [...env.sunDir],
          sunColor: [...env.sunColor],
          sunIntensity: env.sunIntensity,
          sunAngularRadiusRad: env.sunAngularRadiusRad,
          skyZenith: [...env.skyZenith],
          skyHorizon: [...env.skyHorizon],
          groundColor: [...env.groundColor],
          iblIntensity: env.iblIntensity,
          exposure: env.exposure,
          toneMapping: env.toneMapping,
          shadowsEnabled: env.shadowsEnabled,
          clipPlane: env.clipPlane ? [...env.clipPlane] : null,
          bloomIntensity: env.bloomIntensity ?? 0,
          styleMode: stylizationModeIndex(env.stylization?.mode),
          outlineStrength: env.stylization?.outlineStrength ?? 0,
          paperGrain: env.stylization?.paperGrain ?? 0,
          depthMist: env.stylization?.depthMist ?? 0,
          colorGrade: colorGradeIndex(env.stylization?.colorGrade),
          shadowCut: env.stylization?.shadowCut ?? 0.46,
          hatchPattern: hatchPatternIndex(env.stylization?.hatchPattern),
          chromaticAberration: env.stylization?.chromaticAberration ?? 0,
          parallaxStrength: env.stylization?.parallaxStrength ?? 0,
          parallaxOffset: [
            env.stylization?.parallaxOffsetX ?? 0,
            env.stylization?.parallaxOffsetY ?? 0,
          ],
          styleBlend: env.stylization?.styleBlend ?? 1,
          printPalette: printPaletteIndex(env.stylization?.printPalette),
          sectionBox: env.sectionBox
            ? {
                min: [...env.sectionBox.min],
                max: [...env.sectionBox.max],
              }
            : null,
        },
        ...(lights !== undefined
          ? {
              lights: lights.map((l) => ({
                kind: l.kind,
                position: [...l.position],
                direction: [...l.direction],
                color: [...l.color],
                intensity: l.intensity,
                radius: l.radius,
                cosOuter: l.cosOuter,
                cosInner: l.cosInner,
                halfU: [...l.halfU],
                halfV: [...l.halfV],
              })),
            }
          : {}),
      },
    }).catch(() => {});
  }

  updatePostProcess(env: PathTraceEnvironment): void {
    if (this.disposed || !hasTauri()) return;
    const invoke = this.invokeFn;
    invoke("rt_update_view", {
      payload: {
        postOnly: true,
        env: {
          sunDir: [...env.sunDir],
          sunColor: [...env.sunColor],
          sunIntensity: env.sunIntensity,
          sunAngularRadiusRad: env.sunAngularRadiusRad,
          skyZenith: [...env.skyZenith],
          skyHorizon: [...env.skyHorizon],
          groundColor: [...env.groundColor],
          iblIntensity: env.iblIntensity,
          exposure: env.exposure,
          toneMapping: env.toneMapping,
          shadowsEnabled: env.shadowsEnabled,
          clipPlane: env.clipPlane ? [...env.clipPlane] : null,
          bloomIntensity: env.bloomIntensity ?? 0,
          styleMode: stylizationModeIndex(env.stylization?.mode),
          outlineStrength: env.stylization?.outlineStrength ?? 0,
          paperGrain: env.stylization?.paperGrain ?? 0,
          depthMist: env.stylization?.depthMist ?? 0,
          colorGrade: colorGradeIndex(env.stylization?.colorGrade),
          shadowCut: env.stylization?.shadowCut ?? 0.46,
          hatchPattern: hatchPatternIndex(env.stylization?.hatchPattern),
          chromaticAberration: env.stylization?.chromaticAberration ?? 0,
          parallaxStrength: env.stylization?.parallaxStrength ?? 0,
          parallaxOffset: [
            env.stylization?.parallaxOffsetX ?? 0,
            env.stylization?.parallaxOffsetY ?? 0,
          ],
          styleBlend: env.stylization?.styleBlend ?? 1,
          printPalette: printPaletteIndex(env.stylization?.printPalette),
          sectionBox: env.sectionBox
            ? {
                min: [...env.sectionBox.min],
                max: [...env.sectionBox.max],
              }
            : null,
        },
      },
    })
      .then(() => invoke<ArrayBuffer | Uint8Array | number[]>("rt_render_step", { samples: 0 }))
      .then((raw) => {
        if (this.disposed) return;
        const expected = this.width * this.height * 4;
        const rgba = toRgbaBytes(raw, expected);
        if (rgba) {
          this.lastRgba = rgba;
          if (this.ctx && typeof ImageData !== "undefined") {
            this.ctx.putImageData(
              new ImageData(new Uint8ClampedArray(rgba), this.width, this.height),
              0,
              0,
            );
          }
        }
      })
      .catch(() => {});
  }

  updateMaterials(materials: readonly PathTraceSceneSnapshot["materials"][number][]): void {
    if (this.disposed || !hasTauri() || materials.length === 0) return;
    this.sampleCountValue = 0;
    const invoke = this.invokeFn;
    void invoke("rt_update_view", {
      payload: {
        materials: materials.map((m) => ({
          albedo: [...m.albedo],
          roughness: m.roughness,
          metalness: m.metalness,
          emissive: [...m.emissive],
          transmission: m.transmission,
          ior: m.ior,
          opacity: m.opacity,
          albedoTexIndex: m.albedoTexIndex,
          roughnessTexIndex: m.roughnessTexIndex,
          bumpTexIndex: m.bumpTexIndex,
          emissiveTexIndex: m.emissiveTexIndex ?? -1,
          aoTexIndex: m.aoTexIndex ?? -1,
          clearcoat: m.clearcoat ?? 0,
          clearcoatRoughness: m.clearcoatRoughness ?? 0.1,
          uvRepeat: [...m.uvRepeat],
          uvOffset: [...m.uvOffset],
        })),
      },
    }).catch(() => {});
  }

  async setTileRect(tile: PathTraceTileRect | null): Promise<void> {
    if (this.disposed || !hasTauri()) return;
    this.sampleCountValue = 0;
    const invoke = this.invokeFn;
    await invoke("rt_update_view", {
      payload: {
        tileOffsetX: tile ? tile.offsetX : 0,
        tileOffsetY: tile ? tile.offsetY : 0,
        fullWidth: tile ? tile.fullWidth : this.width,
        fullHeight: tile ? tile.fullHeight : this.height,
      },
    }).catch(() => {});
  }

  readPixelsRgba(): Uint8ClampedArray | null {
    return this.lastRgba;
  }

  reset(): void {
    this.sampleCountValue = 0;
    if (this.disposed || !hasTauri()) return;
    const invoke = this.invokeFn;
    void invoke("rt_update_view", {
      payload: { maxBounces: undefined, denoise: undefined },
    }).catch(() => {});
  }

  captureDataUrl(): string | null {
    if (!this.canvas || typeof this.canvas.toDataURL !== "function") return null;
    try {
      return this.canvas.toDataURL("image/png");
    } catch {
      return null;
    }
  }

  capturePng(): Promise<Uint8Array | null> {
    if (!this.canvas || typeof this.canvas.toBlob !== "function") {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      try {
        this.canvas!.toBlob((blob) => {
          if (!blob) {
            resolve(null);
            return;
          }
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
    if (this.disposed || !hasTauri()) return;
    this.disposed = true;
    const invoke = this.invokeFn;
    void invoke("rt_dispose").catch(() => {});
  }
}
