import type { BaseUnit } from "../units/units";
import type { BoxBounds3D } from "./lightingRig";
import type { CameraBookmark } from "./cameraBookmarks";

export type FpWalkMode = "walk" | "fly";

/** Walkable horizontal surface (slab, stair tread, landing, ramp segment) for step-up. */
export interface WalkFloorSurface {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly topZ: number;
}

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface FpWalkState {
  readonly active: boolean;
  readonly mode: FpWalkMode;
  readonly position: Vec3;
  /** Radians around +Z; `0` looks toward `+Y`, `+PI/2` looks toward `+X`. */
  readonly yaw: number;
  /** Radians above/below horizon, clamped to `[-1.45, +1.45]`. */
  readonly pitch: number;
  /** Base movement speed in drawing units / second. */
  readonly speed: number;
  /** Human eye height above floor in drawing units (`1.65 m` equivalent). */
  readonly eyeHeight: number;
  /** Active floor elevation in drawing units (used in `"walk"` mode). */
  readonly floorZ: number;
  /** Wall/solid sliding collision radius in drawing units. */
  readonly collisionRadius: number;
  readonly collisionEnabled: boolean;
  readonly invertY: boolean;
  readonly gamepadLabel: string | null;
}

export interface FpWalkInput {
  /** Forward (+1) / Backward (-1), e.g. W/S or Left Stick Y. */
  readonly forward: number;
  /** Right (+1) / Left (-1), e.g. D/A or Left Stick X. */
  readonly strafe: number;
  /** Up (+1) / Down (-1), e.g. E/Space vs Q/C or R2/L2 triggers. */
  readonly vertical: number;
  /** Instant look delta in radians (from mouse movement). */
  readonly lookYawDelta: number;
  readonly lookPitchDelta: number;
  /** Continuous look rate in radians/sec (from gamepad right stick). */
  readonly lookYawRate: number;
  readonly lookPitchRate: number;
  /** Sprint multiplier active (Shift or L3). */
  readonly sprint: boolean;
}

export interface GamepadEdgeState {
  readonly circle: boolean;
  readonly triangle: boolean;
  readonly l1: boolean;
  readonly r1: boolean;
  readonly dpadUp: boolean;
  readonly dpadDown: boolean;
}

export interface GamepadSample {
  readonly connected: boolean;
  readonly label: string | null;
  readonly forward: number;
  readonly strafe: number;
  readonly vertical: number;
  readonly lookYawRate: number;
  readonly lookPitchRate: number;
  readonly sprint: boolean;
  readonly toggleModePressed: boolean;
  readonly captureBookmarkPressed: boolean;
  readonly prevBookmarkPressed: boolean;
  readonly nextBookmarkPressed: boolean;
  readonly speedUpPressed: boolean;
  readonly speedDownPressed: boolean;
  readonly sunDeltaDeg: number;
  readonly nextEdgeState: GamepadEdgeState;
}

export const EMPTY_GAMEPAD_EDGE: GamepadEdgeState = {
  circle: false,
  triangle: false,
  l1: false,
  r1: false,
  dpadUp: false,
  dpadDown: false,
};

const MAX_PITCH = 1.45;
const DEFAULT_DEADZONE = 0.12;
const SPRINT_MULTIPLIER = 2.4;
const STICK_LOOK_RAD_PER_SEC = 2.15;

/** Drawing units per real-world metre, for natural human eye height & walk pace. */
export function unitsPerMeter(unit: BaseUnit, sceneExtent?: number): number {
  switch (unit) {
    case "millimeters":
      return 1000;
    case "centimeters":
      return 100;
    case "meters":
      return 1;
    case "inches":
      return 39.3700787;
    case "feet":
      return 3.2808399;
    default: {
      // Heuristic for unitless drawings: infer architectural scale from scene size.
      if (sceneExtent && sceneExtent > 2000) return 1000;
      if (sceneExtent && sceneExtent > 200) return 100;
      return 1;
    }
  }
}

/** Friendly display label for PlayStation DualSense, DualShock 4, Xbox, or generic gamepads. */
export function formatGamepadLabel(id: string): string {
  const lower = id.toLowerCase();
  if (lower.includes("dualsense") || lower.includes("0ce6") || lower.includes("0df2")) {
    return "PS5 DualSense";
  }
  if (lower.includes("xbox") || lower.includes("045e") || lower.includes("xinput")) {
    return "Xbox Controller";
  }
  if (
    lower.includes("dualshock") ||
    lower.includes("09cc") ||
    lower.includes("05c4") ||
    (lower.includes("054c") && lower.includes("wireless controller"))
  ) {
    return "DualShock 4";
  }
  if (lower.includes("playstation") || lower.includes("054c")) {
    return "PlayStation Controller";
  }
  const cleaned = id.replace(/\s*\([^)]*\)\s*/g, " ").trim();
  return cleaned.length > 26 ? cleaned.slice(0, 25) + "…" : cleaned || "Gamepad";
}

/** Apply symmetric deadzone + gentle quadratic curve for smooth analog sticks. */
export function shapeStickAxis(raw: number, deadzone = DEFAULT_DEADZONE): number {
  const abs = Math.abs(raw);
  if (abs <= deadzone) return 0;
  const norm = Math.min(1, (abs - deadzone) / (1 - deadzone));
  // Blend linear (0.25) + quadratic (0.75) for fine aiming and crisp max speed.
  const curved = norm * (0.25 + 0.75 * norm);
  return raw < 0 ? -curved : curved;
}

/** Compute the Z-up camera forward unit vector from `(yaw, pitch)`. */
export function fpForwardVector(yaw: number, pitch: number): Vec3 {
  const cp = Math.cos(pitch);
  return {
    x: cp * Math.sin(yaw),
    y: cp * Math.cos(yaw),
    z: Math.sin(pitch),
  };
}

/** Derive initial First-Person pose from a 3D camera eye & target position. */
export function createFpWalkState(opts: {
  readonly eye: Vec3;
  readonly target: Vec3;
  readonly unit: BaseUnit;
  readonly sceneBounds?: BoxBounds3D | null;
  readonly floorZ?: number;
  readonly mode?: FpWalkMode;
  readonly invertY?: boolean;
}): FpWalkState {
  const extent = opts.sceneBounds
    ? Math.max(
        opts.sceneBounds.maxX - opts.sceneBounds.minX,
        opts.sceneBounds.maxY - opts.sceneBounds.minY,
        opts.sceneBounds.maxZ - opts.sceneBounds.minZ,
      )
    : undefined;
  const scale = unitsPerMeter(opts.unit, extent);
  const eyeHeight = 1.65 * scale;
  const speed = 3.5 * scale;
  const collisionRadius = 0.32 * scale;
  const floorZ = opts.floorZ ?? (opts.sceneBounds ? Math.max(0, opts.sceneBounds.minZ) : 0);

  const dx = opts.target.x - opts.eye.x;
  const dy = opts.target.y - opts.eye.y;
  const dz = opts.target.z - opts.eye.z;
  const horiz = Math.hypot(dx, dy);
  const yaw = horiz > 1e-6 ? Math.atan2(dx, dy) : 0;
  const pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, Math.atan2(dz, Math.max(1e-6, horiz))));
  const mode: FpWalkMode = opts.mode ?? "walk";

  return {
    active: true,
    mode,
    position: {
      x: opts.eye.x,
      y: opts.eye.y,
      z: mode === "walk" ? floorZ + eyeHeight : opts.eye.z,
    },
    yaw,
    pitch: mode === "walk" ? Math.max(-0.45, Math.min(0.45, pitch)) : pitch,
    speed,
    eyeHeight,
    floorZ,
    collisionRadius,
    collisionEnabled: true,
    invertY: opts.invertY ?? false,
    gamepadLabel: null,
  };
}

/**
 * Poll standard HTML5 Gamepad API (`navigator.getGamepads()`).
 * Works natively with PlayStation DualSense (PS5), DualShock 4 (PS4), and Xbox
 * controllers over USB or Bluetooth on both Web and Tauri desktop.
 */
export function sampleGamepads(
  gamepads: readonly (Gamepad | null | undefined)[],
  prevEdge: GamepadEdgeState = EMPTY_GAMEPAD_EDGE,
  opts: { readonly deadzone?: number; readonly invertY?: boolean; readonly dtSec?: number } = {},
): GamepadSample {
  const gp = gamepads.find((g): g is Gamepad => Boolean(g && g.connected));
  if (!gp) {
    return {
      connected: false,
      label: null,
      forward: 0,
      strafe: 0,
      vertical: 0,
      lookYawRate: 0,
      lookPitchRate: 0,
      sprint: false,
      toggleModePressed: false,
      captureBookmarkPressed: false,
      prevBookmarkPressed: false,
      nextBookmarkPressed: false,
      speedUpPressed: false,
      speedDownPressed: false,
      sunDeltaDeg: 0,
      nextEdgeState: EMPTY_GAMEPAD_EDGE,
    };
  }

  const dz = opts.deadzone ?? DEFAULT_DEADZONE;
  const inv = opts.invertY ? -1 : 1;
  const ax = gp.axes ?? [];
  const btn = gp.buttons ?? [];
  const pressed = (i: number) => Boolean(btn[i]?.pressed);
  const value = (i: number) => (typeof btn[i]?.value === "number" ? btn[i]!.value : pressed(i) ? 1 : 0);

  // Standard Gamepad layout (PlayStation DualSense / DualShock 4 / Xbox):
  // Left Stick: axes[0] (L/R), axes[1] (Up=-1 / Down=+1)
  // Right Stick: axes[2] (L/R), axes[3] (Up=-1 / Down=+1)
  const strafe = shapeStickAxis(ax[0] ?? 0, dz);
  const forward = -shapeStickAxis(ax[1] ?? 0, dz);
  const lookYawRate = shapeStickAxis(ax[2] ?? 0, dz) * STICK_LOOK_RAD_PER_SEC;
  const lookPitchRate = -shapeStickAxis(ax[3] ?? 0, dz) * STICK_LOOK_RAD_PER_SEC * inv;

  // R2 (btn 7) / Cross (btn 0) ascend; L2 (btn 6) descend
  const r2 = value(7);
  const l2 = value(6);
  const crossUp = pressed(0) ? 0.75 : 0;
  const vertical = Math.max(-1, Math.min(1, Math.max(r2, crossUp) - l2));

  // L3 (btn 10) sprint
  const sprint = pressed(10);

  // Edge-triggered actions: Circle (btn 1), Triangle (btn 3), L1 (btn 4), R1 (btn 5), D-Pad Up/Down (12/13)
  const circle = pressed(1);
  const triangle = pressed(3);
  const l1 = pressed(4);
  const r1 = pressed(5);
  const dpadUp = pressed(12);
  const dpadDown = pressed(13);
  const dpadLeft = pressed(14);
  const dpadRight = pressed(15);
  const dt = opts.dtSec ?? 1 / 60;
  const sunDeltaDeg = ((dpadRight ? 1 : 0) - (dpadLeft ? 1 : 0)) * 45 * dt;

  return {
    connected: true,
    label: formatGamepadLabel(gp.id || "Gamepad"),
    forward,
    strafe,
    vertical,
    lookYawRate,
    lookPitchRate,
    sprint,
    toggleModePressed: circle && !prevEdge.circle,
    captureBookmarkPressed: triangle && !prevEdge.triangle,
    prevBookmarkPressed: l1 && !prevEdge.l1,
    nextBookmarkPressed: r1 && !prevEdge.r1,
    speedUpPressed: dpadUp && !prevEdge.dpadUp,
    speedDownPressed: dpadDown && !prevEdge.dpadDown,
    sunDeltaDeg,
    nextEdgeState: { circle, triangle, l1, r1, dpadUp, dpadDown },
  };
}

function collidesAt(
  x: number,
  y: number,
  z: number,
  radius: number,
  eyeHeight: number,
  obstacles: readonly BoxBounds3D[],
  allowStepUpMax = 0,
): boolean {
  const feetZ = z - eyeHeight * 0.85;
  const headZ = z + eyeHeight * 0.12;
  for (let i = 0; i < obstacles.length; i++) {
    const b = obstacles[i]!;
    if (headZ <= b.minZ || feetZ >= b.maxZ) continue;
    // Ignore thin floor slabs under our feet
    if (b.maxZ - b.minZ < eyeHeight * 0.35 && b.maxZ <= feetZ + eyeHeight * 0.35) continue;
    // Allow climbing low stair risers / ramps when a walkable tread supports the target position.
    if (
      allowStepUpMax > 0 &&
      b.maxZ <= feetZ + allowStepUpMax &&
      b.maxZ - b.minZ <= allowStepUpMax * 1.11
    ) {
      continue;
    }
    const cx = Math.max(b.minX, Math.min(x, b.maxX));
    const cy = Math.max(b.minY, Math.min(y, b.maxY));
    const dx = x - cx;
    const dy = y - cy;
    if (dx * dx + dy * dy < radius * radius) return true;
  }
  return false;
}

/**
 * Find the highest walkable floor/stair/ramp surface beneath `(x, y)` that is
 * reachable within `stepUpMax` above `currentFloorZ` (e.g. climbing stairs/ramps).
 */
export function resolveFloorSupportZ(
  x: number,
  y: number,
  currentFloorZ: number,
  floors: readonly WalkFloorSurface[],
  stepUpMax: number,
): number | null {
  let best: number | null = null;
  const ceiling = currentFloorZ + stepUpMax;
  for (let i = 0; i < floors.length; i++) {
    const f = floors[i]!;
    if (x < f.minX || x > f.maxX || y < f.minY || y > f.maxY) continue;
    if (f.topZ <= ceiling && (best === null || f.topZ > best)) {
      best = f.topZ;
    }
  }
  return best;
}

/** Snap walkthrough viewer cleanly to a specific BIM level elevation at eye height. */
export function jumpToFloor(state: FpWalkState, floorZ: number): FpWalkState {
  return {
    ...state,
    mode: "walk",
    floorZ,
    position: {
      x: state.position.x,
      y: state.position.y,
      z: floorZ + state.eyeHeight,
    },
  };
}

/** Convert a First-Person walkthrough pose into a persistent `CameraBookmark` for Render Studio. */
export function fpStateToCameraBookmark(
  state: FpWalkState,
  name: string,
  fov = 55,
): CameraBookmark {
  const fwd = fpForwardVector(state.yaw, state.pitch);
  const lookDist = Math.max(state.eyeHeight * 2.5, 10);
  const halfHeight = lookDist * Math.tan((fov * Math.PI) / 360);
  return {
    name,
    orbit: {
      azimuth: Math.atan2(-fwd.x, -fwd.y),
      elevation: Math.max(-1.45, Math.min(1.45, -state.pitch)),
      roll: 0,
      halfHeight,
      target: {
        x: state.position.x + fwd.x * lookDist,
        y: state.position.y + fwd.y * lookDist,
        z: state.position.z + fwd.z * lookDist,
      },
    },
    fov,
    projection: "perspective",
  };
}

/** Stateful recorder that captures deduplicated walkthrough path keyframes. */
export interface WalkPathRecorder {
  readonly prefix: string;
  readonly frames: CameraBookmark[];
  lastPos: Vec3 | null;
  lastYaw: number;
  lastPitch: number;
}

export function createWalkRecorder(prefix = "Walk"): WalkPathRecorder {
  return {
    prefix,
    frames: [],
    lastPos: null,
    lastYaw: 0,
    lastPitch: 0,
  };
}

/** Record a keyframe if the camera moved at least `minStepUnits` or turned ≥ `minTurnRad`. */
export function recordWalkSample(
  rec: WalkPathRecorder,
  state: FpWalkState,
  fov = 55,
  minStepUnits = state.eyeHeight * 0.45,
  minTurnRad = 0.22,
): boolean {
  if (rec.lastPos) {
    const dist = Math.hypot(
      state.position.x - rec.lastPos.x,
      state.position.y - rec.lastPos.y,
      state.position.z - rec.lastPos.z,
    );
    const dYaw = Math.abs(state.yaw - rec.lastYaw);
    const dPitch = Math.abs(state.pitch - rec.lastPitch);
    if (dist < minStepUnits && dYaw < minTurnRad && dPitch < minTurnRad) {
      return false;
    }
  }
  const idx = rec.frames.length + 1;
  rec.frames.push(fpStateToCameraBookmark(state, `${rec.prefix} ${idx}`, fov));
  rec.lastPos = { ...state.position };
  rec.lastYaw = state.yaw;
  rec.lastPitch = state.pitch;
  return true;
}

/** Advance first-person camera state by `dtSec` seconds with sliding wall collision & stair step-up. */
export function stepFpWalkthrough(
  state: FpWalkState,
  input: FpWalkInput,
  dtSec: number,
  obstacles: readonly BoxBounds3D[] = [],
  floors: readonly WalkFloorSurface[] = [],
): FpWalkState {
  const dt = Math.max(0, Math.min(0.1, dtSec));
  const yaw = state.yaw + input.lookYawDelta + input.lookYawRate * dt;
  const pitch = Math.max(
    -MAX_PITCH,
    Math.min(MAX_PITCH, state.pitch + input.lookPitchDelta + input.lookPitchRate * dt),
  );

  const moveSpeed = state.speed * (input.sprint ? SPRINT_MULTIPLIER : 1);
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);

  let vx = 0;
  let vy = 0;
  let vz = 0;

  if (state.mode === "walk") {
    // Horizontal movement locked to floor plane; vertical input adjusts floor/eye height gently.
    vx = (sinY * input.forward + cosY * input.strafe) * moveSpeed;
    vy = (cosY * input.forward - sinY * input.strafe) * moveSpeed;
    vz = input.vertical * moveSpeed * 0.55;
  } else {
    // Free 3D fly along view vector.
    const fwd = fpForwardVector(yaw, pitch);
    vx = (fwd.x * input.forward + cosY * input.strafe) * moveSpeed;
    vy = (fwd.y * input.forward - sinY * input.strafe) * moveSpeed;
    vz = (fwd.z * input.forward + input.vertical) * moveSpeed;
  }

  let nextX = state.position.x + vx * dt;
  let nextY = state.position.y + vy * dt;
  let nextZ = state.position.z + vz * dt;
  let floorZ = state.floorZ;

  if (state.mode === "walk") {
    floorZ += vz * dt;
    // Automatic floor/stair/ramp elevation tracking when no manual vertical input is held.
    if (Math.abs(input.vertical) < 1e-4 && floors.length > 0) {
      const support = resolveFloorSupportZ(nextX, nextY, floorZ, floors, state.eyeHeight * 0.38);
      if (support !== null) {
        const blend = 1 - Math.exp(-14 * dt);
        floorZ = floorZ + (support - floorZ) * blend;
      }
    }
    nextZ = floorZ + state.eyeHeight;
  }

  if (state.mode === "walk" && state.collisionEnabled && obstacles.length > 0) {
    const stepUpMax = state.eyeHeight * 0.38;
    const hasSupportAt = (x: number, y: number) =>
      floors.length > 0 && resolveFloorSupportZ(x, y, state.floorZ, floors, stepUpMax) !== null;
    // Independent X/Y axis sliding so the viewer glides along walls smoothly.
    if (
      collidesAt(
        nextX,
        state.position.y,
        nextZ,
        state.collisionRadius,
        state.eyeHeight,
        obstacles,
        hasSupportAt(nextX, state.position.y) ? stepUpMax : 0,
      )
    ) {
      nextX = state.position.x;
    }
    if (
      collidesAt(
        nextX,
        nextY,
        nextZ,
        state.collisionRadius,
        state.eyeHeight,
        obstacles,
        hasSupportAt(nextX, nextY) ? stepUpMax : 0,
      )
    ) {
      nextY = state.position.y;
    }
  }

  return {
    ...state,
    yaw,
    pitch,
    floorZ,
    position: { x: nextX, y: nextY, z: nextZ },
  };
}

/** Playback looping behavior for recorded Walkthrough paths. */
export type WalkPlaybackMode = "once" | "loop" | "pingpong";

/** User-adjustable Walkthrough 3.0+ navigation feel & controller settings. */
export interface WalkSettings {
  readonly speedMultiplier: number;
  readonly lookSensitivity: number;
  readonly invertY: boolean;
  readonly deadzone: number;
  readonly rumbleEnabled: boolean;
  readonly playbackMode: WalkPlaybackMode;
}

export const DEFAULT_WALK_SETTINGS: WalkSettings = {
  speedMultiplier: 1.0,
  lookSensitivity: 1.0,
  invertY: false,
  deadzone: DEFAULT_DEADZONE,
  rumbleEnabled: true,
  playbackMode: "once",
};

/** Reorder a keyframe one slot earlier (`-1`) or later (`+1`), returning a new array. */
export function moveWalkKeyframe<T>(frames: readonly T[], index: number, dir: -1 | 1): T[] {
  const target = index + dir;
  if (index < 0 || index >= frames.length || target < 0 || target >= frames.length) {
    return frames.slice();
  }
  const next = frames.slice();
  const tmp = next[index]!;
  next[index] = next[target]!;
  next[target] = tmp;
  return next;
}

/** Delete a keyframe by index, returning a new array. */
export function removeWalkKeyframe<T>(frames: readonly T[], index: number): T[] {
  if (index < 0 || index >= frames.length) return frames.slice();
  return frames.filter((_, i) => i !== index);
}

/** Safe optional haptic pulse on controllers supporting `vibrationActuator`. */
export function triggerGamepadRumble(
  gamepad: Gamepad | null | undefined,
  strength = 0.25,
  durationMs = 80,
): void {
  if (!gamepad) return;
  const act = (gamepad as Gamepad & {
    vibrationActuator?: {
      playEffect?: (
        type: string,
        params: { duration: number; strongMagnitude: number; weakMagnitude: number },
      ) => Promise<unknown>;
    };
  }).vibrationActuator;
  if (act && typeof act.playEffect === "function") {
    const mag = Math.max(0, Math.min(1, strength));
    void act
      .playEffect("dual-rumble", {
        duration: Math.max(20, Math.min(500, durationMs)),
        strongMagnitude: mag,
        weakMagnitude: mag * 0.6,
      })
      .catch(() => {});
  }
}

/** Interpolated camera frame produced during smooth spline path playback. */
export interface WalkPlaybackFrame {
  readonly orbit: CameraBookmark["orbit"];
  readonly fov: number;
  readonly progress: number;
  readonly done: boolean;
}

/**
 * Smoothly sample a recorded `CameraBookmark[]` path using smoothstep easing,
 * optional per-segment durations, and `once | loop | pingpong` playback modes.
 */
export function sampleWalkPath(
  frames: readonly CameraBookmark[],
  elapsedSec: number,
  secPerSegment = 2.2,
  playbackMode: WalkPlaybackMode = "once",
  segmentDurations?: readonly number[],
): WalkPlaybackFrame | null {
  if (frames.length === 0) return null;
  if (frames.length === 1) {
    const f = frames[0]!;
    return { orbit: { ...f.orbit, target: { ...f.orbit.target } }, fov: f.fov || 55, progress: 1, done: true };
  }
  const segCount = frames.length - 1;
  const durs = Array.from({ length: segCount }, (_, i) =>
    Math.max(0.25, segmentDurations?.[i] ?? secPerSegment),
  );
  const totalDur = durs.reduce((s, d) => s + d, 0);
  const rawElapsed = Math.max(0, elapsedSec);
  let eff = rawElapsed;
  let done = false;
  if (playbackMode === "loop" && totalDur > 0) {
    eff = rawElapsed % totalDur;
  } else if (playbackMode === "pingpong" && totalDur > 0) {
    const cycle = totalDur * 2;
    const mod = rawElapsed % cycle;
    eff = mod <= totalDur ? mod : cycle - mod;
  } else {
    eff = Math.min(totalDur, rawElapsed);
    done = rawElapsed >= totalDur;
  }

  let acc = 0;
  let i0 = segCount - 1;
  let localT = 1;
  for (let i = 0; i < segCount; i++) {
    const d = durs[i]!;
    if (eff <= acc + d || i === segCount - 1) {
      i0 = i;
      localT = Math.max(0, Math.min(1, (eff - acc) / d));
      break;
    }
    acc += d;
  }
  const i1 = i0 + 1;
  const s = localT * localT * (3 - 2 * localT);
  const a = frames[i0]!;
  const b = frames[i1]!;
  const lerp = (u: number, v: number) => u + (v - u) * s;
  const dAz = Math.atan2(Math.sin(b.orbit.azimuth - a.orbit.azimuth), Math.cos(b.orbit.azimuth - a.orbit.azimuth));
  return {
    orbit: {
      azimuth: a.orbit.azimuth + dAz * s,
      elevation: lerp(a.orbit.elevation, b.orbit.elevation),
      roll: lerp(a.orbit.roll, b.orbit.roll),
      halfHeight: lerp(a.orbit.halfHeight, b.orbit.halfHeight),
      target: {
        x: lerp(a.orbit.target.x, b.orbit.target.x),
        y: lerp(a.orbit.target.y, b.orbit.target.y),
        z: lerp(a.orbit.target.z, b.orbit.target.z),
      },
    },
    fov: lerp(a.fov || 55, b.fov || 55),
    progress: totalDur > 0 ? eff / totalDur : 1,
    done,
  };
}

/** Normalized `[0..1]` viewer pose for the Walkthrough corner floor-plan minimap. */
export interface MinimapPose {
  readonly nx: number;
  readonly ny: number;
  readonly headingRad: number;
}

export interface MinimapRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

function clamp01Pad(v: number): number {
  return Math.max(0.04, Math.min(0.96, v));
}

/** Project viewer world position & yaw into normalized SVG minimap coordinates (Y flipped upward). */
export function projectMinimapPose(
  pos: Vec3,
  yaw: number,
  bounds: BoxBounds3D | null,
): MinimapPose {
  if (!bounds) return { nx: 0.5, ny: 0.5, headingRad: yaw };
  const spanX = Math.max(1e-3, bounds.maxX - bounds.minX);
  const spanY = Math.max(1e-3, bounds.maxY - bounds.minY);
  const nx = clamp01Pad((pos.x - bounds.minX) / spanX);
  const ny = clamp01Pad(1 - (pos.y - bounds.minY) / spanY);
  return { nx, ny, headingRad: yaw };
}

/** Project wall/obstacle bounds into normalized SVG rectangles for the minimap. */
export function projectMinimapRects(
  boxes: readonly BoxBounds3D[],
  bounds: BoxBounds3D | null,
  maxRects = 120,
): MinimapRect[] {
  if (!bounds || boxes.length === 0) return [];
  const spanX = Math.max(1e-3, bounds.maxX - bounds.minX);
  const spanY = Math.max(1e-3, bounds.maxY - bounds.minY);
  const out: MinimapRect[] = [];
  const step = boxes.length > maxRects ? boxes.length / maxRects : 1;
  for (let i = 0; i < boxes.length && out.length < maxRects; i += step) {
    const b = boxes[Math.floor(i)]!;
    const x0 = Math.max(0, Math.min(1, (b.minX - bounds.minX) / spanX));
    const x1 = Math.max(0, Math.min(1, (b.maxX - bounds.minX) / spanX));
    const y0 = Math.max(0, Math.min(1, 1 - (b.maxY - bounds.minY) / spanY));
    const y1 = Math.max(0, Math.min(1, 1 - (b.minY - bounds.minY) / spanY));
    const w = x1 - x0;
    const h = y1 - y0;
    if (w < 0.004 && h < 0.004) continue;
    out.push({ x: x0, y: y0, w: Math.max(0.01, w), h: Math.max(0.01, h) });
  }
  return out;
}
