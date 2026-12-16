import { bus } from "../../ipc/bus";
import type { Material as DrawingMaterial } from "../scene/material";

export type LightingPresetId = "draft" | "studio" | "daylight" | "warm" | "night";
export type ProjectionMode = "orthographic" | "perspective";
export type ClipAxis = "x" | "y" | "z";

export interface ClipPlaneState {
  readonly enabled: boolean;
  readonly axis: ClipAxis;
  readonly offset: number;
  readonly flipped: boolean;
}

export const DEFAULT_CLIP_PLANE: ClipPlaneState = {
  enabled: false,
  axis: "z",
  offset: 0,
  flipped: false,
};

export interface LightingRigState {
  readonly preset: LightingPresetId;
  readonly pbrEnabled: boolean;
  readonly shadowsEnabled: boolean;
  readonly shadowRadius: number;
  readonly iblEnabled: boolean;
  readonly iblIntensity: number;
  readonly environmentBackground: boolean;
  readonly projection: ProjectionMode;
  readonly fov: number;
  readonly clipPlane: ClipPlaneState;
  readonly sunAzimuth: number;
  readonly sunElevation: number;
  readonly exposure: number;
  readonly ambientIntensity: number;
  readonly hemisphereSky: number;
  readonly hemisphereGround: number;
  readonly hemisphereIntensity: number;
  readonly keyColor: number;
  readonly keyIntensity: number;
  readonly fillColor: number;
  readonly fillIntensity: number;
  readonly defaultRoughness: number;
  readonly defaultMetalness: number;
}

export const LIGHTING_PRESETS: Record<LightingPresetId, LightingRigState> = {
  draft: {
    preset: "draft",
    pbrEnabled: false,
    shadowsEnabled: false,
    shadowRadius: 1,
    iblEnabled: false,
    iblIntensity: 0,
    environmentBackground: false,
    projection: "orthographic",
    fov: 45,
    clipPlane: { ...DEFAULT_CLIP_PLANE },
    sunAzimuth: 135,
    sunElevation: 45,
    exposure: 1.0,
    ambientIntensity: 0.85,
    hemisphereSky: 0xffffff,
    hemisphereGround: 0x333740,
    hemisphereIntensity: 0,
    keyColor: 0xffffff,
    keyIntensity: 1.9,
    fillColor: 0xdbeafe,
    fillIntensity: 0,
    defaultRoughness: 0.5,
    defaultMetalness: 0.1,
  },
  studio: {
    preset: "studio",
    pbrEnabled: true,
    shadowsEnabled: true,
    shadowRadius: 2.5,
    iblEnabled: true,
    iblIntensity: 0.85,
    environmentBackground: false,
    projection: "orthographic",
    fov: 45,
    clipPlane: { ...DEFAULT_CLIP_PLANE },
    sunAzimuth: 120,
    sunElevation: 50,
    exposure: 1.05,
    ambientIntensity: 0.35,
    hemisphereSky: 0xf0f4f8,
    hemisphereGround: 0x3b4252,
    hemisphereIntensity: 0.65,
    keyColor: 0xffffff,
    keyIntensity: 2.1,
    fillColor: 0xcbd5e1,
    fillIntensity: 0.8,
    defaultRoughness: 0.42,
    defaultMetalness: 0.18,
  },
  daylight: {
    preset: "daylight",
    pbrEnabled: true,
    shadowsEnabled: true,
    shadowRadius: 2.5,
    iblEnabled: true,
    iblIntensity: 0.95,
    environmentBackground: false,
    projection: "orthographic",
    fov: 45,
    clipPlane: { ...DEFAULT_CLIP_PLANE },
    sunAzimuth: 135,
    sunElevation: 48,
    exposure: 1.1,
    ambientIntensity: 0.28,
    hemisphereSky: 0xdbeafe,
    hemisphereGround: 0x57534e,
    hemisphereIntensity: 0.75,
    keyColor: 0xfff5e4,
    keyIntensity: 2.4,
    fillColor: 0xbfdbfe,
    fillIntensity: 0.55,
    defaultRoughness: 0.45,
    defaultMetalness: 0.14,
  },
  warm: {
    preset: "warm",
    pbrEnabled: true,
    shadowsEnabled: true,
    shadowRadius: 2.5,
    iblEnabled: true,
    iblIntensity: 0.8,
    environmentBackground: false,
    projection: "orthographic",
    fov: 45,
    clipPlane: { ...DEFAULT_CLIP_PLANE },
    sunAzimuth: 155,
    sunElevation: 38,
    exposure: 1.0,
    ambientIntensity: 0.32,
    hemisphereSky: 0xfef3c7,
    hemisphereGround: 0x44403c,
    hemisphereIntensity: 0.6,
    keyColor: 0xffe4b5,
    keyIntensity: 2.2,
    fillColor: 0x93c5fd,
    fillIntensity: 0.5,
    defaultRoughness: 0.48,
    defaultMetalness: 0.12,
  },
  night: {
    preset: "night",
    pbrEnabled: true,
    shadowsEnabled: true,
    shadowRadius: 3,
    iblEnabled: true,
    iblIntensity: 0.55,
    environmentBackground: false,
    projection: "orthographic",
    fov: 45,
    clipPlane: { ...DEFAULT_CLIP_PLANE },
    sunAzimuth: 225,
    sunElevation: 32,
    exposure: 0.9,
    ambientIntensity: 0.22,
    hemisphereSky: 0x1e293b,
    hemisphereGround: 0x0f172a,
    hemisphereIntensity: 0.55,
    keyColor: 0xbfdbfe,
    keyIntensity: 1.8,
    fillColor: 0x6366f1,
    fillIntensity: 0.45,
    defaultRoughness: 0.36,
    defaultMetalness: 0.25,
  },
};

export const LIGHTING_PRESET_IDS: readonly LightingPresetId[] = [
  "draft",
  "studio",
  "daylight",
  "warm",
  "night",
];

let currentState: LightingRigState = {
  ...LIGHTING_PRESETS.draft,
  clipPlane: { ...DEFAULT_CLIP_PLANE },
};

/** Compute the Three.js clipping plane `(normal, constant)` for `n·p + c >= 0`, or null when disabled. */
export function clipPlaneVector(
  clip: ClipPlaneState,
): { normal: [number, number, number]; constant: number } | null {
  if (!clip.enabled) return null;
  const sign = clip.flipped ? 1 : -1;
  const offset = Number.isFinite(clip.offset) ? clip.offset : 0;
  const normal: [number, number, number] =
    clip.axis === "x" ? [sign, 0, 0] : clip.axis === "y" ? [0, sign, 0] : [0, 0, sign];
  return { normal, constant: -sign * offset };
}

/** Palette colors for procedural studio IBL light-box panels per preset. */
export function iblPaletteForPreset(preset: LightingPresetId): {
  ceiling: number;
  wall: number;
  floor: number;
  keyPanel: number;
  fillPanel: number;
} {
  switch (preset) {
    case "daylight":
      return { ceiling: 0xdbeafe, wall: 0x93c5fd, floor: 0x44403c, keyPanel: 0xfff7ed, fillPanel: 0xbfdbfe };
    case "warm":
      return { ceiling: 0xfef3c7, wall: 0xfde68a, floor: 0x44403c, keyPanel: 0xffedd5, fillPanel: 0x93c5fd };
    case "night":
      return { ceiling: 0x1e293b, wall: 0x0f172a, floor: 0x090d16, keyPanel: 0xbfdbfe, fillPanel: 0x4f46e5 };
    case "studio":
    case "draft":
    default:
      return { ceiling: 0xf8fafc, wall: 0xe2e8f0, floor: 0x334155, keyPanel: 0xffffff, fillPanel: 0xcbd5e1 };
  }
}

/** Convert azimuth/elevation (degrees) into a unit light direction vector in Z-up space. */
export function sunDirectionFromAngles(
  azimuthDeg: number,
  elevationDeg: number,
): [number, number, number] {
  const az = (azimuthDeg * Math.PI) / 180;
  const el = (Math.max(1, Math.min(89, elevationDeg)) * Math.PI) / 180;
  const cosEl = Math.cos(el);
  return [
    cosEl * Math.cos(az),
    cosEl * Math.sin(az),
    Math.sin(el),
  ];
}

export function parseLightingPreset(raw: string): LightingPresetId | null {
  const norm = raw.trim().toLowerCase();
  return (
    LIGHTING_PRESET_IDS.find((id) => id === norm || id.startsWith(norm)) ?? null
  );
}

/** Resolve effective roughness/metalness/opacity for a DrawingMaterial or fallback defaults. */
export function resolveEntityPbrParams(
  material: DrawingMaterial | undefined,
  rig: LightingRigState,
): { roughness: number; metalness: number; opacity: number } {
  if (!material) {
    return {
      roughness: rig.defaultRoughness,
      metalness: rig.defaultMetalness,
      opacity: 1,
    };
  }
  if (material.pbr) {
    return {
      roughness: Math.max(0.04, Math.min(1, material.pbr.roughness)),
      metalness: Math.max(0, Math.min(1, material.pbr.metallic)),
      opacity: Math.max(0.05, Math.min(1, material.pbr.opacity)),
    };
  }
  const normShine = Math.max(0, Math.min(1, (material.shine ?? 128) / 255));
  return {
    roughness: Math.max(0.08, Math.min(0.96, 1 - normShine * 0.75)),
    metalness: Math.max(0, Math.min(1, material.reflectivity ?? rig.defaultMetalness)),
    opacity: Math.max(0.05, Math.min(1, 1 - (material.transparency ?? 0))),
  };
}

export function getLightingState(): LightingRigState {
  return currentState;
}

export function applyLightingPreset(preset: LightingPresetId): LightingRigState {
  currentState = {
    ...LIGHTING_PRESETS[preset],
    projection: currentState.projection,
    fov: currentState.fov,
    clipPlane: { ...currentState.clipPlane },
  };
  bus.emit("view3d:lighting", currentState);
  return currentState;
}

export function updateLightingState(
  patch: Partial<Omit<LightingRigState, "clipPlane">> & { clipPlane?: Partial<ClipPlaneState> },
): LightingRigState {
  currentState = {
    ...currentState,
    ...patch,
    shadowRadius: Math.max(1, Math.min(8, patch.shadowRadius ?? currentState.shadowRadius)),
    iblIntensity: Math.max(0, Math.min(2, patch.iblIntensity ?? currentState.iblIntensity)),
    fov: Math.max(15, Math.min(90, patch.fov ?? currentState.fov)),
    clipPlane: patch.clipPlane
      ? { ...currentState.clipPlane, ...patch.clipPlane }
      : { ...currentState.clipPlane },
    sunAzimuth: ((patch.sunAzimuth ?? currentState.sunAzimuth) % 360 + 360) % 360,
    sunElevation: Math.max(5, Math.min(90, patch.sunElevation ?? currentState.sunElevation)),
    exposure: Math.max(0.2, Math.min(3.0, patch.exposure ?? currentState.exposure)),
  };
  bus.emit("view3d:lighting", currentState);
  return currentState;
}

export function resetLightingStateForTests(): void {
  currentState = { ...LIGHTING_PRESETS.draft, clipPlane: { ...DEFAULT_CLIP_PLANE } };
}
