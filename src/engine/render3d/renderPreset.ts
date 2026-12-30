import { normalizeStylizationState, type RenderStylizationState } from "./stylization";
import {
  applyLightingPreset,
  BACKDROP_MODES,
  LIGHTING_PRESET_IDS,
  SCENE_LIGHT_KINDS,
  SKY_MODES,
  TONE_MAPPING_MODES,
  updateLightingState,
  type BackdropMode,
  type LightingPresetId,
  type LightingRigState,
  type SceneLightKind,
  type SceneLightSpec,
  type SkyMode,
  type SolarStudyState,
  type ToneMappingMode,
} from "./lightingRig";

export const RENDER_PRESET_EXT = ".amren";
export const RENDER_PRESET_VERSION = 1;

export interface RenderPreset {
  readonly version: typeof RENDER_PRESET_VERSION;
  readonly id: string;
  readonly name: string;
  readonly preset: LightingPresetId;
  readonly skyMode: SkyMode;
  readonly toneMapping: ToneMappingMode;
  readonly exposure: number;
  readonly sunAzimuth: number;
  readonly sunElevation: number;
  readonly shadowsEnabled: boolean;
  readonly shadowRadius: number;
  readonly groundPlane: boolean;
  readonly iblIntensity: number;
  readonly fogEnabled: boolean;
  readonly fogDensity: number;
  readonly twoPointPerspective: boolean;
  readonly solar?: SolarStudyState;
  readonly envRotationDeg?: number;
  readonly backdropMode?: BackdropMode;
  readonly backdropColor?: number;
  readonly backdropTopColor?: number;
  readonly aoEnabled?: boolean;
  readonly aoIntensity?: number;
  readonly sceneLights?: readonly SceneLightSpec[];
  readonly stylization?: RenderStylizationState;
}

export function buildRenderPreset(
  id: string,
  name: string,
  rig: LightingRigState,
): RenderPreset {
  return {
    version: RENDER_PRESET_VERSION,
    id: id.trim(),
    name: name.trim(),
    preset: rig.preset,
    skyMode: rig.skyMode,
    toneMapping: rig.toneMapping,
    exposure: rig.exposure,
    sunAzimuth: rig.sunAzimuth,
    sunElevation: rig.sunElevation,
    shadowsEnabled: rig.shadowsEnabled,
    shadowRadius: rig.shadowRadius,
    groundPlane: rig.groundPlane,
    iblIntensity: rig.iblIntensity,
    fogEnabled: rig.fogEnabled,
    fogDensity: rig.fogDensity,
    twoPointPerspective: rig.twoPointPerspective,
    solar: { ...rig.solar },
    envRotationDeg: rig.envRotationDeg,
    backdropMode: rig.backdropMode,
    backdropColor: rig.backdropColor,
    backdropTopColor: rig.backdropTopColor,
    aoEnabled: rig.aoEnabled,
    aoIntensity: rig.aoIntensity,
    sceneLights: rig.sceneLights.map((l) => ({ ...l })),
    stylization: { ...rig.stylization },
  };
}

export function serializeRenderPreset(preset: RenderPreset): string {
  return JSON.stringify(preset, null, 2);
}

export function parseRenderPreset(
  raw: string,
): { ok: true; preset: RenderPreset } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: "invalid_json" };
  }
  if (!parsed || typeof parsed !== "object") {
    return { ok: false, error: "invalid_object" };
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.version !== RENDER_PRESET_VERSION) {
    return { ok: false, error: "unsupported_version" };
  }
  if (typeof obj.id !== "string" || !obj.id.trim()) {
    return { ok: false, error: "missing_id" };
  }
  if (typeof obj.name !== "string" || !obj.name.trim()) {
    return { ok: false, error: "missing_name" };
  }
  const presetId = obj.preset;
  if (typeof presetId !== "string" || !LIGHTING_PRESET_IDS.includes(presetId as LightingPresetId)) {
    return { ok: false, error: "invalid_preset" };
  }
  const skyMode = SKY_MODES.includes(obj.skyMode as SkyMode) ? (obj.skyMode as SkyMode) : "studioIbl";
  const toneMapping = TONE_MAPPING_MODES.includes(obj.toneMapping as ToneMappingMode)
    ? (obj.toneMapping as ToneMappingMode)
    : "aces";
  const num = (v: unknown, fallback: number) =>
    typeof v === "number" && Number.isFinite(v) ? v : fallback;
  const rawSolar = obj.solar && typeof obj.solar === "object" ? (obj.solar as Record<string, unknown>) : null;
  const solar: SolarStudyState | undefined = rawSolar
    ? {
        enabled: Boolean(rawSolar.enabled),
        latitudeDeg: num(rawSolar.latitudeDeg, 40),
        month: num(rawSolar.month, 6),
        day: num(rawSolar.day, 21),
        hour: num(rawSolar.hour, 10.5),
        northOffsetDeg: num(rawSolar.northOffsetDeg, 0),
      }
    : undefined;

  return {
    ok: true,
    preset: {
      version: RENDER_PRESET_VERSION,
      id: obj.id.trim(),
      name: obj.name.trim(),
      preset: presetId as LightingPresetId,
      skyMode,
      toneMapping,
      exposure: num(obj.exposure, 1.0),
      sunAzimuth: num(obj.sunAzimuth, 135),
      sunElevation: num(obj.sunElevation, 45),
      shadowsEnabled: obj.shadowsEnabled !== false,
      shadowRadius: num(obj.shadowRadius, 2.5),
      groundPlane: obj.groundPlane !== false,
      iblIntensity: num(obj.iblIntensity, 0.85),
      fogEnabled: Boolean(obj.fogEnabled),
      fogDensity: num(obj.fogDensity, 0.00004),
      twoPointPerspective: Boolean(obj.twoPointPerspective),
      ...(solar ? { solar } : {}),
      ...(typeof obj.envRotationDeg === "number" && Number.isFinite(obj.envRotationDeg)
        ? { envRotationDeg: obj.envRotationDeg }
        : {}),
      ...(BACKDROP_MODES.includes(obj.backdropMode as BackdropMode)
        ? { backdropMode: obj.backdropMode as BackdropMode }
        : {}),
      ...(typeof obj.backdropColor === "number" && Number.isFinite(obj.backdropColor)
        ? { backdropColor: obj.backdropColor }
        : {}),
      ...(typeof obj.backdropTopColor === "number" && Number.isFinite(obj.backdropTopColor)
        ? { backdropTopColor: obj.backdropTopColor }
        : {}),
      ...(typeof obj.aoEnabled === "boolean" ? { aoEnabled: obj.aoEnabled } : {}),
      ...(typeof obj.aoIntensity === "number" && Number.isFinite(obj.aoIntensity)
        ? { aoIntensity: obj.aoIntensity }
        : {}),
      ...(Array.isArray(obj.sceneLights)
        ? {
            sceneLights: obj.sceneLights
              .filter(
                (l): l is Record<string, unknown> =>
                  Boolean(l) &&
                  typeof l === "object" &&
                  typeof (l as Record<string, unknown>).id === "string" &&
                  SCENE_LIGHT_KINDS.includes((l as Record<string, unknown>).kind as SceneLightKind),
              )
              .map((l) => ({
                id: String(l.id),
                name: typeof l.name === "string" ? l.name : String(l.id),
                kind: l.kind as SceneLightKind,
                enabled: l.enabled !== false,
                x: num(l.x, 0),
                y: num(l.y, 0),
                z: num(l.z, 2600),
                ...(typeof l.targetX === "number" ? { targetX: l.targetX } : {}),
                ...(typeof l.targetY === "number" ? { targetY: l.targetY } : {}),
                ...(typeof l.targetZ === "number" ? { targetZ: l.targetZ } : {}),
                color: num(l.color, 0xffffff),
                intensity: num(l.intensity, 12),
                distance: num(l.distance, 15000),
                ...(typeof l.angleDeg === "number" ? { angleDeg: l.angleDeg } : {}),
                ...(typeof l.decay === "number" ? { decay: l.decay } : {}),
              })),
          }
        : {}),
      ...(obj.stylization && typeof obj.stylization === "object"
        ? { stylization: normalizeStylizationState(obj.stylization as Partial<RenderStylizationState>) }
        : {}),
    },
  };
}

export function applyRenderPreset(preset: RenderPreset): LightingRigState {
  applyLightingPreset(preset.preset);
  return updateLightingState({
    skyMode: preset.skyMode,
    toneMapping: preset.toneMapping,
    exposure: preset.exposure,
    sunAzimuth: preset.sunAzimuth,
    sunElevation: preset.sunElevation,
    shadowsEnabled: preset.shadowsEnabled,
    shadowRadius: preset.shadowRadius,
    groundPlane: preset.groundPlane,
    iblIntensity: preset.iblIntensity,
    fogEnabled: preset.fogEnabled,
    fogDensity: preset.fogDensity,
    twoPointPerspective: preset.twoPointPerspective,
    ...(preset.solar ? { solar: preset.solar } : {}),
    ...(preset.envRotationDeg !== undefined ? { envRotationDeg: preset.envRotationDeg } : {}),
    ...(preset.backdropMode !== undefined ? { backdropMode: preset.backdropMode } : {}),
    ...(preset.backdropColor !== undefined ? { backdropColor: preset.backdropColor } : {}),
    ...(preset.backdropTopColor !== undefined ? { backdropTopColor: preset.backdropTopColor } : {}),
    ...(preset.aoEnabled !== undefined ? { aoEnabled: preset.aoEnabled } : {}),
    ...(preset.aoIntensity !== undefined ? { aoIntensity: preset.aoIntensity } : {}),
    ...(preset.sceneLights !== undefined ? { sceneLights: preset.sceneLights.map((l) => ({ ...l })) } : {}),
    ...(preset.stylization ? { stylization: preset.stylization } : {}),
  });
}
