/**
 * BIM 4.0 — Wall Elevation Profile Editing (pure domain module).
 *
 * Allows any straight wall to carry a custom polygonal top elevation profile
 * `[{ t: 0..1, height: mm }, ...]` for sloped clerestories, stepped parapets,
 * gable walls, and shed cuts — extruded directly through `profiledPiece` in `solve.ts`
 * without breaking wall joins, hosted openings, or schedules.
 */

import type { ParameterValue } from "./parameter";

export const WALL_ELEVATION_PROFILE_PARAMETER = "elevationProfile";

export interface WallProfileVertex {
  /** Normalized position along wall length (0 = start, 1 = end). */
  readonly t: number;
  /** Height above wall base level (mm). */
  readonly height: number;
}

export function readWallElevationProfile(
  raw: ParameterValue | null | undefined,
): WallProfileVertex[] | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length < 2) return null;
    const pts: WallProfileVertex[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item === "object" &&
        typeof item.t === "number" &&
        typeof item.height === "number" &&
        Number.isFinite(item.t) &&
        Number.isFinite(item.height)
      ) {
        pts.push({
          t: Math.max(0, Math.min(1, item.t)),
          height: Math.max(100, item.height),
        });
      }
    }
    if (pts.length < 2) return null;
    pts.sort((a, b) => a.t - b.t);
    if (pts[0]!.t > 1e-6) pts.unshift({ t: 0, height: pts[0]!.height });
    if (pts[pts.length - 1]!.t < 1 - 1e-6) {
      pts.push({ t: 1, height: pts[pts.length - 1]!.height });
    }
    return pts;
  } catch {
    return null;
  }
}

export function writeWallElevationProfile(vertices: readonly WallProfileVertex[]): string {
  const clean = vertices
    .map((v) => ({
      t: Math.round(Math.max(0, Math.min(1, v.t)) * 10000) / 10000,
      height: Math.round(Math.max(100, v.height)),
    }))
    .sort((a, b) => a.t - b.t);
  return JSON.stringify(clean);
}

/** Sloped clerestory / shed elevation profile from `startHeightMm` to `endHeightMm`. */
export function makeSlopedWallProfile(
  startHeightMm: number,
  endHeightMm: number,
): WallProfileVertex[] {
  return [
    { t: 0, height: Math.max(100, startHeightMm) },
    { t: 1, height: Math.max(100, endHeightMm) },
  ];
}

/** Gable peak elevation profile rising from `eaveHeightMm` to `ridgeHeightMm` at `peakT`. */
export function makeGableWallProfile(
  eaveHeightMm: number,
  ridgeHeightMm: number,
  peakT = 0.5,
): WallProfileVertex[] {
  const pt = Math.max(0.1, Math.min(0.9, peakT));
  return [
    { t: 0, height: Math.max(100, eaveHeightMm) },
    { t: pt, height: Math.max(100, ridgeHeightMm) },
    { t: 1, height: Math.max(100, eaveHeightMm) },
  ];
}

/** Stepped parapet elevation profile raising the central section to `stepHeightMm`. */
export function makeSteppedParapetProfile(
  baseHeightMm: number,
  stepHeightMm: number,
  stepStartT = 0.25,
  stepEndT = 0.75,
): WallProfileVertex[] {
  const s0 = Math.max(0.05, Math.min(0.45, stepStartT));
  const s1 = Math.max(s0 + 0.05, Math.min(0.95, stepEndT));
  const eps = 0.002;
  return [
    { t: 0, height: Math.max(100, baseHeightMm) },
    { t: s0, height: Math.max(100, baseHeightMm) },
    { t: s0 + eps, height: Math.max(100, stepHeightMm) },
    { t: s1 - eps, height: Math.max(100, stepHeightMm) },
    { t: s1, height: Math.max(100, baseHeightMm) },
    { t: 1, height: Math.max(100, baseHeightMm) },
  ];
}
