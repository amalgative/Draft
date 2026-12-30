/**
 * Pure gesture classifier for 3D trackpad navigation vs. physical mouse wheel.
 *
 * Classifies `wheel` events into:
 *   - `"pinchZoom"`: trackpad pinch-to-zoom (`ctrlKey === true` in browsers)
 *   - `"orbit"`: two-finger trackpad swipe (pixel mode with horizontal delta,
 *     fractional/small deltas, or sticky momentum continuation)
 *   - `"pan"`: `Shift` + two-finger trackpad swipe
 *   - `"wheelZoom"`: discrete physical mouse wheel ticks
 */

export const TRACKPAD_NAV_MODES = ["auto", "trackpad", "mouse"] as const;
export type TrackpadNavMode = (typeof TRACKPAD_NAV_MODES)[number];

export interface Wheel3dEventLike {
  readonly deltaX: number;
  readonly deltaY: number;
  readonly deltaMode: number;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
}

export type Wheel3dGestureKind = "pinchZoom" | "wheelZoom" | "orbit" | "pan";
export type Wheel2dGestureKind = "pinchZoom" | "wheelZoom" | "pan";

export interface Wheel3dGesture {
  readonly kind: Wheel3dGestureKind;
  readonly dx: number;
  readonly dy: number;
  /** Whether this event was recognized as trackpad pixel-mode input. */
  readonly isTrackpad: boolean;
}

export interface Wheel2dGesture {
  readonly kind: Wheel2dGestureKind;
  readonly dx: number;
  readonly dy: number;
  /** Whether this event was recognized as trackpad pixel-mode input. */
  readonly isTrackpad: boolean;
}

const STICKY_WINDOW_MS = 750;
const MAX_ORBIT_STEP_RAD = 0.25;
const TRACKPAD_ORBIT_SENSITIVITY = 0.0065;
const PINCH_ZOOM_SENSITIVITY = 0.0085;
const SAFARI_GESTURE_DEDUP_MS = 120;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function isDiscreteMouseTick(ev: Wheel3dEventLike): boolean {
  if (ev.deltaMode !== 0) return true;
  const absY = Math.abs(ev.deltaY);
  return ev.deltaX === 0 && absY >= 100 && absY % 10 === 0;
}

/**
 * Classify a single `wheel` event for 3D viewport navigation.
 */
export function classifyWheel3d(
  ev: Wheel3dEventLike,
  mode: TrackpadNavMode,
  lastTrackpadMs: number,
  nowMs: number,
): Wheel3dGesture {
  const dx = Number.isFinite(ev.deltaX) ? ev.deltaX : 0;
  const dy = Number.isFinite(ev.deltaY) ? ev.deltaY : 0;

  if (ev.ctrlKey) {
    return { kind: "pinchZoom", dx, dy, isTrackpad: true };
  }

  let isTrackpad = false;
  if (mode === "trackpad") {
    isTrackpad = true;
  } else if (mode === "mouse") {
    isTrackpad = false;
  } else if (ev.deltaMode === 0) {
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    const hasHorizontal = absX > 0.5;
    const smoothPixel =
      !Number.isInteger(dy) ||
      !Number.isInteger(dx) ||
      (absY > 0 && absY < 48);
    const sticky =
      lastTrackpadMs > 0 &&
      nowMs - lastTrackpadMs >= 0 &&
      nowMs - lastTrackpadMs < STICKY_WINDOW_MS &&
      !isDiscreteMouseTick(ev);
    isTrackpad = hasHorizontal || smoothPixel || sticky;
  }

  if (isTrackpad) {
    return {
      kind: ev.shiftKey ? "pan" : "orbit",
      dx,
      dy,
      isTrackpad: true,
    };
  }

  return { kind: "wheelZoom", dx, dy, isTrackpad: false };
}

/**
 * Classify a single `wheel` event for 2D/BIM plan/Sheet navigation.
 * Two-finger trackpad swipes pan smoothly; pinch (`ctrlKey`) and discrete
 * mouse wheels zoom anchored at the cursor.
 */
export function classifyWheel2d(
  ev: Wheel3dEventLike,
  mode: TrackpadNavMode,
  lastTrackpadMs: number,
  nowMs: number,
): Wheel2dGesture {
  const g = classifyWheel3d(ev, mode, lastTrackpadMs, nowMs);
  if (g.kind === "pinchZoom") {
    return { kind: "pinchZoom", dx: g.dx, dy: g.dy, isTrackpad: true };
  }
  if (g.isTrackpad) {
    return { kind: "pan", dx: g.dx, dy: g.dy, isTrackpad: true };
  }
  return { kind: "wheelZoom", dx: g.dx, dy: g.dy, isTrackpad: false };
}

/**
 * Stateful wrapper around `classifyWheel3d` / `classifyWheel2d` that remembers the
 * most recent trackpad event timestamp so vertical-only momentum stays smooth.
 */
export class TrackpadStickyDetector {
  private lastTrackpadMs = 0;

  classify(
    ev: Wheel3dEventLike,
    mode: TrackpadNavMode,
    nowMs: number = typeof performance !== "undefined" ? performance.now() : Date.now(),
  ): Wheel3dGesture {
    const gesture = classifyWheel3d(ev, mode, this.lastTrackpadMs, nowMs);
    if (gesture.isTrackpad && gesture.kind !== "pinchZoom") {
      this.lastTrackpadMs = nowMs;
    } else if (gesture.kind === "wheelZoom") {
      this.lastTrackpadMs = 0;
    }
    return gesture;
  }

  classify2d(
    ev: Wheel3dEventLike,
    mode: TrackpadNavMode,
    nowMs: number = typeof performance !== "undefined" ? performance.now() : Date.now(),
  ): Wheel2dGesture {
    const gesture = classifyWheel2d(ev, mode, this.lastTrackpadMs, nowMs);
    if (gesture.isTrackpad && gesture.kind !== "pinchZoom") {
      this.lastTrackpadMs = nowMs;
    } else if (gesture.kind === "wheelZoom") {
      this.lastTrackpadMs = 0;
    }
    return gesture;
  }

  reset(): void {
    this.lastTrackpadMs = 0;
  }
}

/**
 * Smooth rational knee curve for trackpad orbit deltas: stays 1:1 linear for
 * gentle finger glides below `knee`, then gently damps fast inertial flicks
 * so they never exceed `cap`.
 */
export function softClampTrackpadDelta(delta: number, knee = 36, cap = 96): number {
  const abs = Math.abs(delta);
  if (abs <= knee) return delta;
  const headroom = Math.max(1, cap - knee);
  const excess = abs - knee;
  return Math.sign(delta) * (knee + (excess * headroom) / (excess + headroom));
}

/**
 * Prevent double-zooming on macOS Safari/WKWebView when both `gesturechange`
 * and a synthetic `ctrlKey` `wheel` event fire for the same pinch gesture.
 */
export function shouldIgnoreCtrlWheelForSafariGesture(
  nowMs: number,
  lastGestureChangeMs: number,
  windowMs = SAFARI_GESTURE_DEDUP_MS,
): boolean {
  return (
    lastGestureChangeMs > 0 &&
    nowMs - lastGestureChangeMs >= 0 &&
    nowMs - lastGestureChangeMs < windowMs
  );
}

/**
 * Convert pixel-mode two-finger swipe deltas into clamped orbit angle deltas (radians).
 */
export function trackpadOrbitDeltas(dx: number, dy: number): {
  readonly dAzimuth: number;
  readonly dElevation: number;
} {
  const sdx = softClampTrackpadDelta(dx);
  const sdy = softClampTrackpadDelta(dy);
  return {
    dAzimuth: clamp(-sdx * TRACKPAD_ORBIT_SENSITIVITY, -MAX_ORBIT_STEP_RAD, MAX_ORBIT_STEP_RAD),
    dElevation: clamp(sdy * TRACKPAD_ORBIT_SENSITIVITY, -MAX_ORBIT_STEP_RAD, MAX_ORBIT_STEP_RAD),
  };
}

/**
 * Convert trackpad pinch-to-zoom `deltaY` into a multiplicative `halfHeight` factor.
 * Negative `deltaY` (spread fingers apart / zoom in) returns `< 1`.
 */
export function pinchZoomFactor(deltaY: number, zoomSpeed = 1): number {
  const safeSpeed = Number.isFinite(zoomSpeed) && zoomSpeed > 0 ? zoomSpeed : 1;
  return Math.exp(clamp(deltaY, -80, 80) * PINCH_ZOOM_SENSITIVITY * safeSpeed);
}

/**
 * Convert trackpad pinch-to-zoom `deltaY` into a multiplicative 2D camera `scale` factor.
 * Negative `deltaY` (spread fingers apart / zoom in) returns `> 1`.
 */
export function pinchZoomScaleFactor(deltaY: number, zoomSpeed = 1): number {
  const safeSpeed = Number.isFinite(zoomSpeed) && zoomSpeed > 0 ? zoomSpeed : 1;
  return Math.exp(clamp(-deltaY, -80, 80) * PINCH_ZOOM_SENSITIVITY * safeSpeed);
}
