/**
 * Keyframe Camera, Sun-Study & Section-Peel Animation Timeline engine.
 *
 * Pure, deterministic interpolation for Render Studio animations — works with
 * WebGL2 / Native wgpu Path Tracing, Shaded 3D, and all 18 Stylization modes.
 */

export interface Vec3Tuple {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface TimelineCameraPose {
  readonly position: Vec3Tuple;
  readonly target: Vec3Tuple;
  readonly fov: number;
}

export interface RenderTimelineKeyframe {
  readonly id: string;
  readonly timeSec: number;
  readonly camera: TimelineCameraPose;
  readonly sunAzimuthDeg?: number;
  readonly sunElevationDeg?: number;
  readonly sectionMaxZ?: number;
  readonly label?: string;
}

export type TimelineEasing = "linear" | "easeInOut" | "catmullRom";
export type TimelinePresetId = "orbit" | "sunStudy" | "sectionPeel" | "custom";

export interface RenderTimelineClip {
  readonly durationSec: number;
  readonly fps: number;
  readonly easing: TimelineEasing;
  readonly preset: TimelinePresetId;
  readonly keyframes: readonly RenderTimelineKeyframe[];
}

export interface TimelineSample {
  readonly timeSec: number;
  readonly progress: number;
  readonly camera: TimelineCameraPose;
  readonly sunAzimuthDeg?: number;
  readonly sunElevationDeg?: number;
  readonly sectionMaxZ?: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/** Uniform Catmull-Rom spline interpolation for a single scalar channel. */
function catmullRom1D(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function lerpVec3(a: Vec3Tuple, b: Vec3Tuple, t: number): Vec3Tuple {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) };
}

function catmullVec3(
  p0: Vec3Tuple,
  p1: Vec3Tuple,
  p2: Vec3Tuple,
  p3: Vec3Tuple,
  t: number,
): Vec3Tuple {
  return {
    x: catmullRom1D(p0.x, p1.x, p2.x, p3.x, t),
    y: catmullRom1D(p0.y, p1.y, p2.y, p3.y, t),
    z: catmullRom1D(p0.z, p1.z, p2.z, p3.z, t),
  };
}

/** Sort keyframes ascending by `timeSec` and clamp into `[0, durationSec]`. */
export function normalizeTimelineClip(clip: RenderTimelineClip): RenderTimelineClip {
  const durationSec = Math.max(0.5, Number.isFinite(clip.durationSec) ? clip.durationSec : 6);
  const fps = clamp(Math.round(Number.isFinite(clip.fps) ? clip.fps : 24), 4, 60);
  const sorted = [...clip.keyframes]
    .map((k) => ({ ...k, timeSec: clamp(k.timeSec, 0, durationSec) }))
    .sort((a, b) => a.timeSec - b.timeSec);
  return { ...clip, durationSec, fps, keyframes: sorted };
}

/** Evaluate interpolated camera, sun, and section-box state at `timeSec`. */
export function sampleTimelineAt(clip: RenderTimelineClip, timeSec: number): TimelineSample | null {
  const norm = normalizeTimelineClip(clip);
  const kfs = norm.keyframes;
  if (kfs.length === 0) return null;

  const tClamped = clamp(timeSec, 0, norm.durationSec);
  const progress = norm.durationSec > 1e-6 ? tClamped / norm.durationSec : 0;

  if (kfs.length === 1 || tClamped <= kfs[0]!.timeSec) {
    const k = kfs[0]!;
    return {
      timeSec: tClamped,
      progress,
      camera: k.camera,
      ...(k.sunAzimuthDeg != null ? { sunAzimuthDeg: k.sunAzimuthDeg } : {}),
      ...(k.sunElevationDeg != null ? { sunElevationDeg: k.sunElevationDeg } : {}),
      ...(k.sectionMaxZ != null ? { sectionMaxZ: k.sectionMaxZ } : {}),
    };
  }

  const last = kfs[kfs.length - 1]!;
  if (tClamped >= last.timeSec) {
    return {
      timeSec: tClamped,
      progress,
      camera: last.camera,
      ...(last.sunAzimuthDeg != null ? { sunAzimuthDeg: last.sunAzimuthDeg } : {}),
      ...(last.sunElevationDeg != null ? { sunElevationDeg: last.sunElevationDeg } : {}),
      ...(last.sectionMaxZ != null ? { sectionMaxZ: last.sectionMaxZ } : {}),
    };
  }

  let idx = 0;
  for (let i = 0; i < kfs.length - 1; i++) {
    if (tClamped >= kfs[i]!.timeSec && tClamped <= kfs[i + 1]!.timeSec) {
      idx = i;
      break;
    }
  }

  const k1 = kfs[idx]!;
  const k2 = kfs[idx + 1]!;
  const span = Math.max(1e-6, k2.timeSec - k1.timeSec);
  const rawU = clamp((tClamped - k1.timeSec) / span, 0, 1);
  const u = norm.easing === "easeInOut" ? smoothstep(rawU) : rawU;

  let camera: TimelineCameraPose;
  if (norm.easing === "catmullRom" && kfs.length >= 3) {
    const k0 = kfs[Math.max(0, idx - 1)]!;
    const k3 = kfs[Math.min(kfs.length - 1, idx + 2)]!;
    camera = {
      position: catmullVec3(k0.camera.position, k1.camera.position, k2.camera.position, k3.camera.position, rawU),
      target: catmullVec3(k0.camera.target, k1.camera.target, k2.camera.target, k3.camera.target, rawU),
      fov: clamp(catmullRom1D(k0.camera.fov, k1.camera.fov, k2.camera.fov, k3.camera.fov, rawU), 12, 110),
    };
  } else {
    camera = {
      position: lerpVec3(k1.camera.position, k2.camera.position, u),
      target: lerpVec3(k1.camera.target, k2.camera.target, u),
      fov: clamp(lerp(k1.camera.fov, k2.camera.fov, u), 12, 110),
    };
  }

  const sunAzimuthDeg =
    k1.sunAzimuthDeg != null && k2.sunAzimuthDeg != null
      ? lerp(k1.sunAzimuthDeg, k2.sunAzimuthDeg, u)
      : (k1.sunAzimuthDeg ?? k2.sunAzimuthDeg);
  const sunElevationDeg =
    k1.sunElevationDeg != null && k2.sunElevationDeg != null
      ? lerp(k1.sunElevationDeg, k2.sunElevationDeg, u)
      : (k1.sunElevationDeg ?? k2.sunElevationDeg);
  const sectionMaxZ =
    k1.sectionMaxZ != null && k2.sectionMaxZ != null
      ? clamp(lerp(k1.sectionMaxZ, k2.sectionMaxZ, u), 0.05, 1)
      : (k1.sectionMaxZ ?? k2.sectionMaxZ);

  return {
    timeSec: tClamped,
    progress,
    camera,
    ...(sunAzimuthDeg != null ? { sunAzimuthDeg } : {}),
    ...(sunElevationDeg != null ? { sunElevationDeg } : {}),
    ...(sectionMaxZ != null ? { sectionMaxZ } : {}),
  };
}

/** Build a 6 AM -> 6 PM architectural sun-study timeline clip. */
export function buildSunStudyClip(
  baseCamera: TimelineCameraPose,
  durationSec = 6,
  fps = 24,
): RenderTimelineClip {
  const dur = Math.max(1, durationSec);
  return {
    durationSec: dur,
    fps,
    easing: "easeInOut",
    preset: "sunStudy",
    keyframes: [
      { id: "sun-0", timeSec: 0, camera: baseCamera, sunAzimuthDeg: 75, sunElevationDeg: 10, label: "06:00" },
      { id: "sun-1", timeSec: dur * 0.25, camera: baseCamera, sunAzimuthDeg: 120, sunElevationDeg: 38, label: "09:00" },
      { id: "sun-2", timeSec: dur * 0.5, camera: baseCamera, sunAzimuthDeg: 180, sunElevationDeg: 64, label: "12:00" },
      { id: "sun-3", timeSec: dur * 0.75, camera: baseCamera, sunAzimuthDeg: 240, sunElevationDeg: 38, label: "15:00" },
      { id: "sun-4", timeSec: dur, camera: baseCamera, sunAzimuthDeg: 285, sunElevationDeg: 10, label: "18:00" },
    ],
  };
}

/** Build a Section Box vertical peel-open reveal clip (maxZ 0.14 -> 1.0 with gentle orbit). */
export function buildSectionPeelClip(
  baseCamera: TimelineCameraPose,
  durationSec = 6,
  fps = 24,
): RenderTimelineClip {
  const dur = Math.max(1, durationSec);
  const dx = baseCamera.position.x - baseCamera.target.x;
  const dy = baseCamera.position.y - baseCamera.target.y;
  const dz = baseCamera.position.z - baseCamera.target.z;
  const rotCam = (deg: number): TimelineCameraPose => {
    const rad = (deg * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return {
      position: {
        x: baseCamera.target.x + dx * c - dy * s,
        y: baseCamera.target.y + dx * s + dy * c,
        z: baseCamera.target.z + dz,
      },
      target: baseCamera.target,
      fov: baseCamera.fov,
    };
  };
  return {
    durationSec: dur,
    fps,
    easing: "easeInOut",
    preset: "sectionPeel",
    keyframes: [
      { id: "peel-0", timeSec: 0, camera: rotCam(-18), sectionMaxZ: 0.14, label: "0%" },
      { id: "peel-1", timeSec: dur * 0.5, camera: rotCam(0), sectionMaxZ: 0.56, label: "50%" },
      { id: "peel-2", timeSec: dur, camera: rotCam(18), sectionMaxZ: 1.0, label: "100%" },
    ],
  };
}

/** Build a smooth 360-degree camera orbit clip with Catmull-Rom interpolation. */
export function buildOrbitTimelineClip(
  baseCamera: TimelineCameraPose,
  durationSec = 8,
  fps = 24,
): RenderTimelineClip {
  const dur = Math.max(1, durationSec);
  const dx = baseCamera.position.x - baseCamera.target.x;
  const dy = baseCamera.position.y - baseCamera.target.y;
  const dz = baseCamera.position.z - baseCamera.target.z;
  const steps = 8;
  const keyframes: RenderTimelineKeyframe[] = [];
  for (let i = 0; i <= steps; i++) {
    const frac = i / steps;
    const rad = frac * Math.PI * 2;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    keyframes.push({
      id: `orbit-${i}`,
      timeSec: dur * frac,
      camera: {
        position: {
          x: baseCamera.target.x + dx * c - dy * s,
          y: baseCamera.target.y + dx * s + dy * c,
          z: baseCamera.target.z + dz,
        },
        target: baseCamera.target,
        fov: baseCamera.fov,
      },
      label: String(Math.round(frac * 360)) + "°",
    });
  }
  return {
    durationSec: dur,
    fps,
    easing: "catmullRom",
    preset: "orbit",
    keyframes,
  };
}

/** Total discrete frames for export given `durationSec * fps`. */
export function timelineFrameCount(clip: RenderTimelineClip): number {
  const norm = normalizeTimelineClip(clip);
  return Math.max(2, Math.round(norm.durationSec * norm.fps));
}
