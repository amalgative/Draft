/**
 * Pure Section Box preset bounds (normalized `[0..1]`, matching `SectionBoxState`)
 * and turntable azimuth angle sequence planner (zero Three.js / React imports).
 */

export const SECTION_BOX_PRESETS = [
  "full",
  "topHalf",
  "frontCut",
  "planSlice",
  "rightCut",
  "isoCutaway",
] as const;
export type SectionBoxPreset = (typeof SECTION_BOX_PRESETS)[number];

export interface NormalizedSectionBox {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export function sectionBoxForPreset(preset: SectionBoxPreset): NormalizedSectionBox {
  switch (preset) {
    case "topHalf":
      return { minX: 0, maxX: 1, minY: 0, maxY: 1, minZ: 0.5, maxZ: 1 };
    case "frontCut":
      return { minX: 0, maxX: 1, minY: 0.5, maxY: 1, minZ: 0, maxZ: 1 };
    case "planSlice":
      return { minX: 0, maxX: 1, minY: 0, maxY: 1, minZ: 0, maxZ: 0.55 };
    case "rightCut":
      return { minX: 0, maxX: 0.5, minY: 0, maxY: 1, minZ: 0, maxZ: 1 };
    case "isoCutaway":
      return { minX: 0, maxX: 0.62, minY: 0.38, maxY: 1, minZ: 0, maxZ: 0.72 };
    case "full":
    default:
      return { minX: 0, maxX: 1, minY: 0, maxY: 1, minZ: 0, maxZ: 1 };
  }
}

export const TURNTABLE_FRAME_OPTIONS = [4, 8, 12] as const;
export type TurntableFrameCount = (typeof TURNTABLE_FRAME_OPTIONS)[number];

/** Return evenly spaced turntable azimuth angles in `[0, 360)`. */
export function buildTurntableAngles(frames: number, startDeg = 0): number[] {
  const count = Math.max(2, Math.min(36, Math.round(Number.isFinite(frames) ? frames : 8)));
  const step = 360 / count;
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const raw = (startDeg + i * step) % 360;
    const norm = raw < 0 ? raw + 360 : raw;
    out.push(Math.round(norm * 100) / 100);
  }
  return out;
}
