import { t } from "../../i18n/t";
import { bus } from "../../ipc/bus";
import type { Material as DrawingMaterial } from "../scene/material";
import { solarPosition } from "./solarCalc";
import {
  DEFAULT_STYLIZATION_STATE,
  normalizeStylizationState,
  type RenderStylizationState,
} from "./stylization";

export type LightingPresetId = "draft" | "studio" | "daylight" | "warm" | "night" | "overcast" | "showroom";
export type ProjectionMode = "orthographic" | "perspective";
export type ClipAxis = "x" | "y" | "z";

export const TONE_MAPPING_MODES = ["aces", "neutral", "reinhard", "none"] as const;
export type ToneMappingMode = (typeof TONE_MAPPING_MODES)[number];

export const SKY_MODES = ["solid", "studioIbl", "physicalSky"] as const;
export type SkyMode = (typeof SKY_MODES)[number];

export const COMPOSITION_GUIDES = ["none", "thirds", "golden"] as const;
export type CompositionGuide = (typeof COMPOSITION_GUIDES)[number];

export const ASPECT_FRAMES = ["viewport", "16:9", "4:3", "1:1", "21:9"] as const;
export type AspectFrame = (typeof ASPECT_FRAMES)[number];

export interface SolarStudyState {
  readonly enabled: boolean;
  readonly latitudeDeg: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly northOffsetDeg: number;
}

export const SOLAR_LOCATION_PRESETS: readonly {
  readonly id: string;
  readonly name: string;
  readonly latitudeDeg: number;
}[] = [
  { id: "new-york", name: "New York", latitudeDeg: 40.7 },
  { id: "london", name: "London", latitudeDeg: 51.5 },
  { id: "los-angeles", name: "Los Angeles", latitudeDeg: 34.1 },
  { id: "tokyo", name: "Tokyo", latitudeDeg: 35.7 },
  { id: "sydney", name: "Sydney", latitudeDeg: -33.9 },
  { id: "reykjavik", name: "Reykjavik", latitudeDeg: 64.1 },
  { id: "singapore", name: "Singapore", latitudeDeg: 1.3 },
  { id: "cairo", name: "Cairo", latitudeDeg: 30.0 },
];

export const DEFAULT_SOLAR_STATE: SolarStudyState = {
  enabled: false,
  latitudeDeg: 40,
  month: 6,
  day: 21,
  hour: 10.5,
  northOffsetDeg: 0,
};

export const BACKDROP_MODES = ["theme", "sky", "solid", "gradient"] as const;
export type BackdropMode = (typeof BACKDROP_MODES)[number];

export const SCENE_LIGHT_KINDS = ["point", "spot", "area"] as const;
export type SceneLightKind = (typeof SCENE_LIGHT_KINDS)[number];

export interface SceneLightSpec {
  readonly id: string;
  readonly name: string;
  readonly kind: SceneLightKind;
  readonly enabled: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly targetX?: number;
  readonly targetY?: number;
  readonly targetZ?: number;
  readonly color: number;
  readonly intensity: number;
  readonly distance: number;
  readonly angleDeg?: number;
  readonly decay?: number;
  readonly width?: number;
  readonly height?: number;
  readonly iesProfileId?: string;
  readonly iesCandelaPeak?: number;
}

export interface SectionBoxState {
  readonly enabled: boolean;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly showCaps: boolean;
  readonly capColor: number;
  readonly dollhouse?: boolean;
}

export const DEFAULT_SECTION_BOX: SectionBoxState = {
  enabled: false,
  minX: 0,
  maxX: 1,
  minY: 0,
  maxY: 1,
  minZ: 0,
  maxZ: 1,
  showCaps: true,
  capColor: 0x334155,
  dollhouse: false,
};

/**
 * When Dollhouse auto-hide is active on a Section Box, automatically peel back
 * the camera-facing exterior faces and roof so interior rooms open up from any
 * orbit angle without manually adjusting all six sliders.
 */
export function effectiveSectionBoxForCamera(
  box: SectionBoxState,
  camDirFromTarget?: { readonly x: number; readonly y: number; readonly z: number } | null,
): SectionBoxState {
  if (!box.enabled || !box.dollhouse || !camDirFromTarget) return box;
  const len = Math.hypot(camDirFromTarget.x, camDirFromTarget.y, camDirFromTarget.z);
  if (len < 1e-6) return box;
  const nx = camDirFromTarget.x / len;
  const ny = camDirFromTarget.y / len;
  const nz = camDirFromTarget.z / len;
  let minX = box.minX;
  let maxX = box.maxX;
  let minY = box.minY;
  let maxY = box.maxY;
  const minZ = box.minZ;
  let maxZ = box.maxZ;
  if (nx > 0.22) maxX = Math.min(maxX, 0.88);
  else if (nx < -0.22) minX = Math.max(minX, 0.12);
  if (ny > 0.22) maxY = Math.min(maxY, 0.88);
  else if (ny < -0.22) minY = Math.max(minY, 0.12);
  if (nz > 0.2) maxZ = Math.min(maxZ, 0.82);
  if (maxX <= minX + 0.04) maxX = Math.min(1, minX + 0.04);
  if (maxY <= minY + 0.04) maxY = Math.min(1, minY + 0.04);
  if (maxZ <= minZ + 0.04) maxZ = Math.min(1, minZ + 0.04);
  return { ...box, minX, maxX, minY, maxY, minZ, maxZ };
}

export interface BoxBounds3D {
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
}

export interface ClipPlaneEquation {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly constant: number;
}

/**
 * Compute the 6 inward-facing plane equations (`n·p + constant >= 0` is inside)
 * for a normalized `[0..1]` Section Box against scene world bounds.
 */
export function sectionBoxPlanes(
  box: SectionBoxState,
  bounds: BoxBounds3D,
): readonly ClipPlaneEquation[] {
  if (!box.enabled) return [];
  const sx = Math.max(1e-3, bounds.maxX - bounds.minX);
  const sy = Math.max(1e-3, bounds.maxY - bounds.minY);
  const sz = Math.max(1e-3, bounds.maxZ - bounds.minZ);
  const loX = Math.max(0, Math.min(0.98, box.minX));
  const hiX = Math.max(loX + 0.02, Math.min(1, box.maxX));
  const loY = Math.max(0, Math.min(0.98, box.minY));
  const hiY = Math.max(loY + 0.02, Math.min(1, box.maxY));
  const loZ = Math.max(0, Math.min(0.98, box.minZ));
  const hiZ = Math.max(loZ + 0.02, Math.min(1, box.maxZ));

  const x0 = bounds.minX + loX * sx;
  const x1 = bounds.minX + hiX * sx;
  const y0 = bounds.minY + loY * sy;
  const y1 = bounds.minY + hiY * sy;
  const z0 = bounds.minZ + loZ * sz;
  const z1 = bounds.minZ + hiZ * sz;

  return [
    { nx: 1, ny: 0, nz: 0, constant: -x0 },
    { nx: -1, ny: 0, nz: 0, constant: x1 },
    { nx: 0, ny: 1, nz: 0, constant: -y0 },
    { nx: 0, ny: -1, nz: 0, constant: y1 },
    { nx: 0, ny: 0, nz: 1, constant: -z0 },
    { nx: 0, ny: 0, nz: -1, constant: z1 },
  ];
}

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

export type ShadowMapSize = 512 | 1024 | 2048;
export const SHADOW_MAP_SIZES: readonly ShadowMapSize[] = [512, 1024, 2048];

export type GroundSurfaceStyle =
  | "shadow"
  | "grass"
  | "plaza"
  | "gravel"
  | "waterfront"
  | "studio";

export const GROUND_SURFACE_STYLES: readonly GroundSurfaceStyle[] = [
  "shadow",
  "grass",
  "plaza",
  "gravel",
  "waterfront",
  "studio",
];

export interface LightingRigState {
  readonly preset: LightingPresetId;
  readonly pbrEnabled: boolean;
  readonly shadowsEnabled: boolean;
  readonly shadowRadius: number;
  readonly shadowBias: number;
  readonly shadowNormalBias: number;
  readonly shadowMapSize?: ShadowMapSize;
  readonly iblEnabled: boolean;
  readonly iblIntensity: number;
  readonly environmentBackground: boolean;
  readonly groundPlane: boolean;
  readonly groundStyle?: GroundSurfaceStyle;
  readonly clean3dPresentation?: boolean;
  readonly projection: ProjectionMode;
  readonly fov: number;
  readonly clipPlane: ClipPlaneState;
  readonly sunAzimuth: number;
  readonly sunElevation: number;
  readonly moonAzimuth: number;
  readonly moonElevation: number;
  readonly locationName: string;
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
  readonly toneMapping: ToneMappingMode;
  readonly skyMode: SkyMode;
  readonly twoPointPerspective: boolean;
  readonly fogEnabled: boolean;
  readonly fogDensity: number;
  readonly compositionGuide: CompositionGuide;
  readonly aspectFrame: AspectFrame;
  readonly falseColorLux?: boolean;
  readonly solar: SolarStudyState;
  readonly sectionBox: SectionBoxState;
  readonly sectionPocheColor: number;
  readonly envRotationDeg: number;
  readonly customEnvUrl: string | null;
  readonly customEnvName: string | null;
  readonly backdropMode: BackdropMode;
  readonly backdropColor: number;
  readonly backdropTopColor: number;
  readonly aoEnabled: boolean;
  readonly aoIntensity: number;
  readonly dofAperture: number;
  readonly dofFocusScale: number;
  readonly dofFocusDistanceWorld: number | null;
  readonly bloomIntensity: number;
  readonly stylization: RenderStylizationState;
  readonly sceneLights: readonly SceneLightSpec[];
  readonly showGizmos: boolean;
  readonly uvScale: number;
  readonly uvRotationDeg: number;
  readonly uvOverrides: Readonly<Record<string, { readonly uvScale: number; readonly uvRotationDeg: number }>>;
}

const STUDIO_PHASE2_DEFAULTS = {
  moonAzimuth: 315,
  moonElevation: 35,
  locationName: "New York",
  sectionBox: DEFAULT_SECTION_BOX,
  sectionPocheColor: 0x262b33,
  envRotationDeg: 0,
  customEnvUrl: null,
  customEnvName: null,
  backdropMode: "theme" as BackdropMode,
  backdropColor: 0x1e2430,
  backdropTopColor: 0x0f172a,
  aoEnabled: false,
  aoIntensity: 0.85,
  dofAperture: 0,
  dofFocusScale: 1.0,
  dofFocusDistanceWorld: null as number | null,
  bloomIntensity: 0,
  stylization: DEFAULT_STYLIZATION_STATE,
  shadowMapSize: 1024 as ShadowMapSize,
  sceneLights: [] as readonly SceneLightSpec[],
  showGizmos: true,
  uvScale: 1,
  uvRotationDeg: 0,
  uvOverrides: {} as Readonly<Record<string, { readonly uvScale: number; readonly uvRotationDeg: number }>>,
};

export const LIGHTING_PRESETS: Record<LightingPresetId, LightingRigState> = {
  draft: {
    preset: "draft",
    pbrEnabled: false,
    shadowsEnabled: false,
    shadowRadius: 1,
    shadowBias: -0.0004,
    shadowNormalBias: 0.02,
    iblEnabled: false,
    iblIntensity: 0,
    environmentBackground: false,
    groundPlane: false,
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
    toneMapping: "none",
    skyMode: "solid",
    twoPointPerspective: false,
    fogEnabled: false,
    fogDensity: 0.00004,
    compositionGuide: "none",
    aspectFrame: "viewport",
    solar: { ...DEFAULT_SOLAR_STATE },
    ...STUDIO_PHASE2_DEFAULTS,
  },
  studio: {
    preset: "studio",
    pbrEnabled: true,
    shadowsEnabled: true,
    shadowRadius: 2.5,
    shadowBias: -0.0004,
    shadowNormalBias: 0.025,
    iblEnabled: true,
    iblIntensity: 0.85,
    environmentBackground: false,
    groundPlane: true,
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
    toneMapping: "aces",
    skyMode: "studioIbl",
    twoPointPerspective: false,
    fogEnabled: false,
    fogDensity: 0.00004,
    compositionGuide: "none",
    aspectFrame: "viewport",
    solar: { ...DEFAULT_SOLAR_STATE },
    ...STUDIO_PHASE2_DEFAULTS,
  },
  daylight: {
    preset: "daylight",
    pbrEnabled: true,
    shadowsEnabled: true,
    shadowRadius: 2.5,
    shadowBias: -0.00035,
    shadowNormalBias: 0.025,
    iblEnabled: true,
    iblIntensity: 0.95,
    environmentBackground: false,
    groundPlane: true,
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
    toneMapping: "aces",
    skyMode: "physicalSky",
    twoPointPerspective: false,
    fogEnabled: false,
    fogDensity: 0.00004,
    compositionGuide: "none",
    aspectFrame: "viewport",
    solar: { ...DEFAULT_SOLAR_STATE },
    ...STUDIO_PHASE2_DEFAULTS,
  },
  warm: {
    preset: "warm",
    pbrEnabled: true,
    shadowsEnabled: true,
    shadowRadius: 2.5,
    shadowBias: -0.0004,
    shadowNormalBias: 0.025,
    iblEnabled: true,
    iblIntensity: 0.8,
    environmentBackground: false,
    groundPlane: true,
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
    toneMapping: "aces",
    skyMode: "physicalSky",
    twoPointPerspective: false,
    fogEnabled: false,
    fogDensity: 0.00004,
    compositionGuide: "none",
    aspectFrame: "viewport",
    solar: { ...DEFAULT_SOLAR_STATE },
    ...STUDIO_PHASE2_DEFAULTS,
  },
  night: {
    preset: "night",
    pbrEnabled: true,
    shadowsEnabled: true,
    shadowRadius: 3,
    shadowBias: -0.0005,
    shadowNormalBias: 0.03,
    iblEnabled: true,
    iblIntensity: 0.55,
    environmentBackground: false,
    groundPlane: true,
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
    toneMapping: "aces",
    skyMode: "studioIbl",
    twoPointPerspective: false,
    fogEnabled: false,
    fogDensity: 0.00004,
    compositionGuide: "none",
    aspectFrame: "viewport",
    solar: { ...DEFAULT_SOLAR_STATE },
    ...STUDIO_PHASE2_DEFAULTS,
  },
  overcast: {
    preset: "overcast",
    pbrEnabled: true,
    shadowsEnabled: true,
    shadowRadius: 4,
    shadowBias: -0.0004,
    shadowNormalBias: 0.03,
    iblEnabled: true,
    iblIntensity: 0.92,
    environmentBackground: false,
    groundPlane: true,
    projection: "orthographic",
    fov: 45,
    clipPlane: { ...DEFAULT_CLIP_PLANE },
    sunAzimuth: 135,
    sunElevation: 65,
    exposure: 1.08,
    ambientIntensity: 0.45,
    hemisphereSky: 0xe2e8f0,
    hemisphereGround: 0x475569,
    hemisphereIntensity: 0.95,
    keyColor: 0xf1f5f9,
    keyIntensity: 1.45,
    fillColor: 0xcbd5e1,
    fillIntensity: 0.75,
    defaultRoughness: 0.52,
    defaultMetalness: 0.1,
    toneMapping: "aces",
    skyMode: "studioIbl",
    twoPointPerspective: false,
    fogEnabled: false,
    fogDensity: 0.00004,
    compositionGuide: "none",
    aspectFrame: "viewport",
    solar: { ...DEFAULT_SOLAR_STATE },
    ...STUDIO_PHASE2_DEFAULTS,
  },
  showroom: {
    preset: "showroom",
    pbrEnabled: true,
    shadowsEnabled: true,
    shadowRadius: 2,
    shadowBias: -0.0003,
    shadowNormalBias: 0.02,
    iblEnabled: true,
    iblIntensity: 1.25,
    environmentBackground: false,
    groundPlane: true,
    projection: "orthographic",
    fov: 45,
    clipPlane: { ...DEFAULT_CLIP_PLANE },
    sunAzimuth: 115,
    sunElevation: 42,
    exposure: 1.12,
    ambientIntensity: 0.24,
    hemisphereSky: 0xf8fafc,
    hemisphereGround: 0x1e293b,
    hemisphereIntensity: 0.55,
    keyColor: 0xffffff,
    keyIntensity: 2.55,
    fillColor: 0xa5b4fc,
    fillIntensity: 1.05,
    defaultRoughness: 0.28,
    defaultMetalness: 0.32,
    toneMapping: "aces",
    skyMode: "studioIbl",
    twoPointPerspective: false,
    fogEnabled: false,
    fogDensity: 0.00004,
    compositionGuide: "none",
    aspectFrame: "viewport",
    solar: { ...DEFAULT_SOLAR_STATE },
    ...STUDIO_PHASE2_DEFAULTS,
  },
};

export const LIGHTING_PRESET_IDS: readonly LightingPresetId[] = [
  "draft",
  "studio",
  "daylight",
  "warm",
  "night",
  "overcast",
  "showroom",
];

export const ENVIRONMENT_LOOK_IDS = [
  "clearDaylight",
  "goldenHour",
  "blueHour",
  "overcastSoft",
  "northLight",
  "studioWhite",
  "galleryShowroom",
  "moonlitNight",
  "archInteriorDay",
  "archInteriorEvening",
] as const;

export type EnvironmentLookId = (typeof ENVIRONMENT_LOOK_IDS)[number];

export interface EnvironmentLookPreset {
  readonly id: EnvironmentLookId;
  readonly preset: LightingPresetId;
  readonly skyMode: SkyMode;
  readonly backdropMode: BackdropMode;
  readonly exposure: number;
  readonly solarEnabled: boolean;
  readonly solarHour?: number;
  readonly sunAzimuth?: number;
  readonly sunElevation?: number;
  readonly swatch: readonly [string, string, string];
}

export const ENVIRONMENT_LOOK_PRESETS: readonly EnvironmentLookPreset[] = [
  {
    id: "clearDaylight",
    preset: "daylight",
    skyMode: "physicalSky",
    backdropMode: "sky",
    exposure: 1.1,
    solarEnabled: true,
    solarHour: 11.0,
    swatch: ["#2563eb", "#bae6fd", "#78716c"],
  },
  {
    id: "goldenHour",
    preset: "warm",
    skyMode: "physicalSky",
    backdropMode: "sky",
    exposure: 1.05,
    solarEnabled: true,
    solarHour: 17.5,
    swatch: ["#1e3a8a", "#f59e0b", "#44403c"],
  },
  {
    id: "blueHour",
    preset: "night",
    skyMode: "physicalSky",
    backdropMode: "sky",
    exposure: 0.95,
    solarEnabled: true,
    solarHour: 19.75,
    swatch: ["#0f172a", "#3b82f6", "#1e293b"],
  },
  {
    id: "overcastSoft",
    preset: "overcast",
    skyMode: "studioIbl",
    backdropMode: "gradient",
    exposure: 1.08,
    solarEnabled: false,
    swatch: ["#cbd5e1", "#e2e8f0", "#64748b"],
  },
  {
    id: "northLight",
    preset: "daylight",
    skyMode: "studioIbl",
    backdropMode: "gradient",
    exposure: 1.05,
    solarEnabled: false,
    sunAzimuth: 25,
    sunElevation: 52,
    swatch: ["#93c5fd", "#eff6ff", "#475569"],
  },
  {
    id: "studioWhite",
    preset: "studio",
    skyMode: "studioIbl",
    backdropMode: "solid",
    exposure: 1.08,
    solarEnabled: false,
    swatch: ["#f8fafc", "#e2e8f0", "#94a3b8"],
  },
  {
    id: "galleryShowroom",
    preset: "showroom",
    skyMode: "studioIbl",
    backdropMode: "gradient",
    exposure: 1.14,
    solarEnabled: false,
    swatch: ["#1e293b", "#6366f1", "#0f172a"],
  },
  {
    id: "moonlitNight",
    preset: "night",
    skyMode: "studioIbl",
    backdropMode: "gradient",
    exposure: 0.9,
    solarEnabled: true,
    solarHour: 22.0,
    swatch: ["#020617", "#1e3a8a", "#0f172a"],
  },
  {
    id: "archInteriorDay",
    preset: "daylight",
    skyMode: "studioIbl",
    backdropMode: "solid",
    exposure: 1.15,
    solarEnabled: true,
    solarHour: 13.5,
    swatch: ["#f8fafc", "#e2e8f0", "#cbd5e1"],
  },
  {
    id: "archInteriorEvening",
    preset: "warm",
    skyMode: "studioIbl",
    backdropMode: "gradient",
    exposure: 1.12,
    solarEnabled: false,
    sunAzimuth: 220,
    sunElevation: 18,
    swatch: ["#1e293b", "#f59e0b", "#451a03"],
  },
];

let currentState: LightingRigState = {
  ...LIGHTING_PRESETS.draft,
  clipPlane: { ...DEFAULT_CLIP_PLANE },
  solar: { ...DEFAULT_SOLAR_STATE },
  sectionBox: { ...DEFAULT_SECTION_BOX },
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
  rimPanel: number;
  horizon: number;
} {
  switch (preset) {
    case "daylight":
      return { ceiling: 0xd8ecff, wall: 0xaecdf5, floor: 0x3b424c, keyPanel: 0xfff8ef, fillPanel: 0xcbe3ff, rimPanel: 0xe6f2ff, horizon: 0xd4e6fa };
    case "warm":
      return { ceiling: 0xfef3c7, wall: 0xfde68a, floor: 0x44403c, keyPanel: 0xffedd5, fillPanel: 0x93c5fd, rimPanel: 0xfdba74, horizon: 0xfde68a };
    case "night":
      return { ceiling: 0x1e293b, wall: 0x0f172a, floor: 0x090d16, keyPanel: 0xbfdbfe, fillPanel: 0x4f46e5, rimPanel: 0x818cf8, horizon: 0x1e1b4b };
    case "overcast":
      return { ceiling: 0xf1f5f9, wall: 0xcbd5e1, floor: 0x475569, keyPanel: 0xf8fafc, fillPanel: 0xdbeafe, rimPanel: 0xe2e8f0, horizon: 0xcbd5e1 };
    case "showroom":
      return { ceiling: 0x262933, wall: 0x1e212a, floor: 0x13161d, keyPanel: 0xffffff, fillPanel: 0xa5b4fc, rimPanel: 0xfef3c7, horizon: 0x353a47 };
    case "studio":
    case "draft":
    default:
      return { ceiling: 0xeff3f8, wall: 0xcbd5e1, floor: 0x334155, keyPanel: 0xffffff, fillPanel: 0xdbeafe, rimPanel: 0xf8fafc, horizon: 0xd8e2ee };
  }
}

export function lightingPresetLabel(preset: LightingPresetId): string {
  switch (preset) {
    case "draft":
      return t("3d.lighting.draft");
    case "studio":
      return t("3d.lighting.studio");
    case "daylight":
      return t("3d.lighting.daylight");
    case "warm":
      return t("3d.lighting.warm");
    case "night":
      return t("3d.lighting.night");
    case "overcast":
      return t("3d.lighting.overcast");
    case "showroom":
      return t("3d.lighting.showroom");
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
  if (!norm) return null;
  return (
    LIGHTING_PRESET_IDS.find((id) => id === norm) ??
    LIGHTING_PRESET_IDS.find((id) => id.startsWith(norm)) ??
    null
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

const lightingListeners = new Set<(state: LightingRigState) => void>();

export function subscribeLightingState(fn: (state: LightingRigState) => void): () => void {
  lightingListeners.add(fn);
  return () => lightingListeners.delete(fn);
}

function emitLightingState(): void {
  bus.emit("view3d:lighting", currentState);
  for (const fn of lightingListeners) fn(currentState);
}

export function getLightingState(): LightingRigState {
  return currentState;
}

export function applyLightingPreset(preset: LightingPresetId): LightingRigState {
  currentState = {
    ...LIGHTING_PRESETS[preset],
    projection: currentState.projection,
    fov: currentState.fov,
    twoPointPerspective: currentState.twoPointPerspective,
    compositionGuide: currentState.compositionGuide,
    aspectFrame: currentState.aspectFrame,
    clipPlane: { ...currentState.clipPlane },
    solar: { ...currentState.solar },
    moonAzimuth: currentState.moonAzimuth,
    moonElevation: currentState.moonElevation,
    locationName: currentState.locationName,
    sectionBox: { ...currentState.sectionBox },
    customEnvUrl: currentState.customEnvUrl,
    customEnvName: currentState.customEnvName,
    envRotationDeg: currentState.envRotationDeg,
    backdropMode: currentState.backdropMode,
    backdropColor: currentState.backdropColor,
    backdropTopColor: currentState.backdropTopColor,
    aoEnabled: currentState.aoEnabled,
    aoIntensity: currentState.aoIntensity,
    dofAperture: currentState.dofAperture,
    dofFocusScale: currentState.dofFocusScale,
    dofFocusDistanceWorld: currentState.dofFocusDistanceWorld,
    bloomIntensity: currentState.bloomIntensity,
    stylization: { ...currentState.stylization },
    shadowMapSize: currentState.shadowMapSize ?? 1024,
    sceneLights: currentState.sceneLights,
    showGizmos: currentState.showGizmos,
    uvScale: currentState.uvScale,
    uvRotationDeg: currentState.uvRotationDeg,
    uvOverrides: currentState.uvOverrides,
  };
  emitLightingState();
  return currentState;
}

export function updateLightingState(
  patch: Partial<Omit<LightingRigState, "clipPlane" | "solar" | "sectionBox" | "stylization">> & {
    clipPlane?: Partial<ClipPlaneState>;
    solar?: Partial<SolarStudyState>;
    sectionBox?: Partial<SectionBoxState>;
    stylization?: Partial<RenderStylizationState>;
  },
): LightingRigState {
  const nextSolar: SolarStudyState = patch.solar
    ? {
        ...currentState.solar,
        ...patch.solar,
        latitudeDeg: Math.max(-89, Math.min(89, patch.solar.latitudeDeg ?? currentState.solar.latitudeDeg)),
        month: Math.max(1, Math.min(12, Math.round(patch.solar.month ?? currentState.solar.month))),
        day: Math.max(1, Math.min(31, Math.round(patch.solar.day ?? currentState.solar.day))),
        hour: Math.max(0, Math.min(24, patch.solar.hour ?? currentState.solar.hour)),
        northOffsetDeg: ((patch.solar.northOffsetDeg ?? currentState.solar.northOffsetDeg) % 360 + 360) % 360,
      }
    : { ...currentState.solar };

  let sunAz = ((patch.sunAzimuth ?? currentState.sunAzimuth) % 360 + 360) % 360;
  let sunEl = Math.max(5, Math.min(90, patch.sunElevation ?? currentState.sunElevation));
  let keyColor = patch.keyColor ?? currentState.keyColor;
  let hemisphereSky = patch.hemisphereSky ?? currentState.hemisphereSky;

  if (nextSolar.enabled && (patch.solar !== undefined || (patch.sunAzimuth === undefined && patch.sunElevation === undefined))) {
    const sol = solarPosition(nextSolar);
    sunAz = sol.azimuthDeg;
    sunEl = sol.elevationDeg > 0 ? Math.max(5, Math.min(90, sol.elevationDeg)) : 5;
    keyColor = sol.sunColorHex;
    hemisphereSky = sol.skyZenithHex;
  }

  const nextSectionBox: SectionBoxState = patch.sectionBox
    ? {
        ...currentState.sectionBox,
        ...patch.sectionBox,
        minX: Math.max(0, Math.min(0.98, patch.sectionBox.minX ?? currentState.sectionBox.minX)),
        maxX: Math.max(0.02, Math.min(1, patch.sectionBox.maxX ?? currentState.sectionBox.maxX)),
        minY: Math.max(0, Math.min(0.98, patch.sectionBox.minY ?? currentState.sectionBox.minY)),
        maxY: Math.max(0.02, Math.min(1, patch.sectionBox.maxY ?? currentState.sectionBox.maxY)),
        minZ: Math.max(0, Math.min(0.98, patch.sectionBox.minZ ?? currentState.sectionBox.minZ)),
        maxZ: Math.max(0.02, Math.min(1, patch.sectionBox.maxZ ?? currentState.sectionBox.maxZ)),
      }
    : { ...currentState.sectionBox };

  currentState = {
    ...currentState,
    ...patch,
    shadowRadius: Math.max(1, Math.min(8, patch.shadowRadius ?? currentState.shadowRadius)),
    iblIntensity: Math.max(0, Math.min(2, patch.iblIntensity ?? currentState.iblIntensity)),
    fov: Math.max(15, Math.min(90, patch.fov ?? currentState.fov)),
    fogDensity: Math.max(0, Math.min(0.002, patch.fogDensity ?? currentState.fogDensity)),
    envRotationDeg: ((patch.envRotationDeg ?? currentState.envRotationDeg) % 360 + 360) % 360,
    aoIntensity: Math.max(0.1, Math.min(2.5, patch.aoIntensity ?? currentState.aoIntensity)),
    dofAperture: Math.max(0, Math.min(1, patch.dofAperture ?? currentState.dofAperture)),
    dofFocusScale: Math.max(0.25, Math.min(2.5, patch.dofFocusScale ?? currentState.dofFocusScale)),
    dofFocusDistanceWorld:
      patch.dofFocusDistanceWorld !== undefined
        ? patch.dofFocusDistanceWorld === null
          ? null
          : Math.max(0.1, patch.dofFocusDistanceWorld)
        : currentState.dofFocusDistanceWorld,
    bloomIntensity: Math.max(0, Math.min(1, patch.bloomIntensity ?? currentState.bloomIntensity)),
    stylization: patch.stylization
      ? normalizeStylizationState(patch.stylization, currentState.stylization)
      : { ...currentState.stylization },
    clipPlane: patch.clipPlane
      ? { ...currentState.clipPlane, ...patch.clipPlane }
      : { ...currentState.clipPlane },
    sunAzimuth: sunAz,
    sunElevation: sunEl,
    moonAzimuth: ((patch.moonAzimuth ?? currentState.moonAzimuth) % 360 + 360) % 360,
    moonElevation: Math.max(5, Math.min(90, patch.moonElevation ?? currentState.moonElevation)),
    locationName: patch.locationName ?? currentState.locationName,
    keyColor,
    hemisphereSky,
    exposure: Math.max(0.2, Math.min(3.0, patch.exposure ?? currentState.exposure)),
    uvScale: Math.max(0.1, Math.min(20, patch.uvScale ?? currentState.uvScale)),
    uvRotationDeg: Math.max(-180, Math.min(180, patch.uvRotationDeg ?? currentState.uvRotationDeg)),
    uvOverrides: patch.uvOverrides ?? currentState.uvOverrides,
    solar: nextSolar,
    sectionBox: nextSectionBox,
    groundStyle: patch.groundStyle ?? currentState.groundStyle,
    clean3dPresentation: patch.clean3dPresentation ?? currentState.clean3dPresentation,
  };
  emitLightingState();
  return currentState;
}

export function applyEnvironmentLook(id: EnvironmentLookId): LightingRigState {
  const spec = ENVIRONMENT_LOOK_PRESETS.find((p) => p.id === id);
  if (!spec) return currentState;
  applyLightingPreset(spec.preset);
  return updateLightingState({
    iblEnabled: true,
    skyMode: spec.skyMode,
    backdropMode: spec.backdropMode,
    exposure: spec.exposure,
    ...(spec.sunAzimuth !== undefined ? { sunAzimuth: spec.sunAzimuth } : {}),
    ...(spec.sunElevation !== undefined ? { sunElevation: spec.sunElevation } : {}),
    solar: {
      enabled: spec.solarEnabled,
      ...(spec.solarHour !== undefined ? { hour: spec.solarHour } : {}),
    },
  });
}

/** Resolve effective UV scale/rotation for a material key, falling back to scene defaults. */
export function resolveUvTransform(
  rig: LightingRigState,
  materialKey?: string,
): { readonly uvScale: number; readonly uvRotationDeg: number } {
  const ov = materialKey ? rig.uvOverrides[materialKey] : undefined;
  return {
    uvScale: ov?.uvScale ?? rig.uvScale ?? 1,
    uvRotationDeg: ov?.uvRotationDeg ?? rig.uvRotationDeg ?? 0,
  };
}

/** Set or update a per-material UV scale/rotation override. */
export function setMaterialUvOverride(
  materialKey: string,
  uvScale: number,
  uvRotationDeg: number,
): LightingRigState {
  const key = materialKey.trim();
  if (!key) return currentState;
  return updateLightingState({
    uvOverrides: {
      ...currentState.uvOverrides,
      [key]: {
        uvScale: Math.max(0.1, Math.min(20, uvScale)),
        uvRotationDeg: Math.max(-180, Math.min(180, uvRotationDeg)),
      },
    },
  });
}

/** Clear a per-material UV override (reverts material back to global UV scale/rotation). */
export function clearMaterialUvOverride(materialKey: string): LightingRigState {
  if (!(materialKey in currentState.uvOverrides)) return currentState;
  const next = { ...currentState.uvOverrides };
  delete next[materialKey];
  return updateLightingState({ uvOverrides: next });
}

let sceneLightSeq = 1;

export function addSceneLight(
  kind: SceneLightKind,
  partial: Partial<SceneLightSpec> = {},
): SceneLightSpec {
  const id = partial.id ?? `light-${sceneLightSeq++}`;
  const spec: SceneLightSpec = {
    id,
    name: partial.name ?? `${kind}-${sceneLightSeq - 1}`,
    kind,
    enabled: partial.enabled ?? true,
    x: partial.x ?? 0,
    y: partial.y ?? 0,
    z: partial.z ?? 2600,
    ...(partial.targetX !== undefined ? { targetX: partial.targetX } : {}),
    ...(partial.targetY !== undefined ? { targetY: partial.targetY } : {}),
    ...(partial.targetZ !== undefined ? { targetZ: partial.targetZ } : {}),
    color: partial.color ?? (kind === "spot" ? 0xfff3d6 : 0xffffff),
    intensity: partial.intensity ?? (kind === "area" ? 18 : 12),
    distance: partial.distance ?? 15000,
    ...(kind === "spot" ? { angleDeg: partial.angleDeg ?? 35 } : {}),
    ...(kind === "area"
      ? { width: partial.width ?? 1200, height: partial.height ?? 600 }
      : {}),
    decay: partial.decay ?? 2,
  };
  updateLightingState({ sceneLights: [...currentState.sceneLights, spec] });
  return spec;
}

export function updateSceneLight(
  id: string,
  patch: Partial<Omit<SceneLightSpec, "id">>,
): void {
  updateLightingState({
    sceneLights: currentState.sceneLights.map((l) =>
      l.id === id ? { ...l, ...patch } : l,
    ),
  });
}

export function removeSceneLight(id: string): void {
  updateLightingState({
    sceneLights: currentState.sceneLights.filter((l) => l.id !== id),
  });
}

export function clearSceneLights(): void {
  updateLightingState({ sceneLights: [] });
}

export function resetLightingStateForTests(): void {
  sceneLightSeq = 1;
  currentState = {
    ...LIGHTING_PRESETS.draft,
    clipPlane: { ...DEFAULT_CLIP_PLANE },
    solar: { ...DEFAULT_SOLAR_STATE },
    sectionBox: { ...DEFAULT_SECTION_BOX },
    sceneLights: [],
  };
  for (const fn of lightingListeners) fn(currentState);
}
