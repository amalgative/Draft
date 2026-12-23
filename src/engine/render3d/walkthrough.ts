import type { CameraBookmark, CameraBookmarkOrbit } from "./cameraBookmarks";
import type { ProjectionMode } from "./lightingRig";

export interface InterpolatedCameraFrame {
  readonly orbit: CameraBookmarkOrbit;
  readonly fov: number;
  readonly projection: ProjectionMode;
}

/** Shortest signed angular delta from `from` to `to` (radians, wrapped to `[-pi, pi]`). */
export function shortestAngleDelta(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Smooth cubic ease-in-out on `[0, 1]`. */
export function smoothstep01(u: number): number {
  const c = Math.max(0, Math.min(1, u));
  return c * c * (3 - 2 * c);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Smoothly interpolate a camera walkthrough pose along an ordered list of bookmarks.
 * `t01` runs from `0` (first bookmark) to `1` (last bookmark).
 */
export function interpolateCameraPath(
  bookmarks: readonly CameraBookmark[],
  t01: number,
): InterpolatedCameraFrame | null {
  if (bookmarks.length === 0) return null;
  if (bookmarks.length === 1 || t01 <= 0) {
    const first = bookmarks[0]!;
    return {
      orbit: {
        azimuth: first.orbit.azimuth,
        elevation: first.orbit.elevation,
        roll: first.orbit.roll,
        halfHeight: first.orbit.halfHeight,
        target: { ...first.orbit.target },
      },
      fov: first.fov,
      projection: first.projection,
    };
  }
  if (t01 >= 1) {
    const last = bookmarks[bookmarks.length - 1]!;
    return {
      orbit: {
        azimuth: last.orbit.azimuth,
        elevation: last.orbit.elevation,
        roll: last.orbit.roll,
        halfHeight: last.orbit.halfHeight,
        target: { ...last.orbit.target },
      },
      fov: last.fov,
      projection: last.projection,
    };
  }

  const segCount = bookmarks.length - 1;
  const scaled = t01 * segCount;
  const idx = Math.min(segCount - 1, Math.floor(scaled));
  const local = smoothstep01(scaled - idx);
  const a = bookmarks[idx]!;
  const b = bookmarks[idx + 1]!;

  return {
    orbit: {
      azimuth: a.orbit.azimuth + shortestAngleDelta(a.orbit.azimuth, b.orbit.azimuth) * local,
      elevation: lerp(a.orbit.elevation, b.orbit.elevation, local),
      roll: a.orbit.roll + shortestAngleDelta(a.orbit.roll, b.orbit.roll) * local,
      halfHeight: lerp(a.orbit.halfHeight, b.orbit.halfHeight, local),
      target: {
        x: lerp(a.orbit.target.x, b.orbit.target.x, local),
        y: lerp(a.orbit.target.y, b.orbit.target.y, local),
        z: lerp(a.orbit.target.z, b.orbit.target.z, local),
      },
    },
    fov: lerp(a.fov, b.fov, local),
    projection: local < 0.5 ? a.projection : b.projection,
  };
}
