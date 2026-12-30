import { describe, expect, it } from "vitest";
import {
  classifyWheel2d,
  classifyWheel3d,
  pinchZoomFactor,
  pinchZoomScaleFactor,
  shouldIgnoreCtrlWheelForSafariGesture,
  softClampTrackpadDelta,
  trackpadOrbitDeltas,
  TrackpadStickyDetector,
  type Wheel3dEventLike,
} from "./trackpadNav";

const makeWheel = (patch: Partial<Wheel3dEventLike>): Wheel3dEventLike => ({
  deltaX: 0,
  deltaY: 0,
  deltaMode: 0,
  ctrlKey: false,
  shiftKey: false,
  ...patch,
});

describe("classifyWheel3d", () => {
  it("treats ctrlKey wheel events as pinchZoom in every mode", () => {
    for (const mode of ["auto", "trackpad", "mouse"] as const) {
      const g = classifyWheel3d(makeWheel({ deltaY: -12, ctrlKey: true }), mode, 0, 100);
      expect(g.kind).toBe("pinchZoom");
      expect(g.isTrackpad).toBe(true);
    }
  });

  it("forces orbit/pan in trackpad mode and wheelZoom in mouse mode", () => {
    const tick = makeWheel({ deltaY: 120, deltaMode: 0 });
    expect(classifyWheel3d(tick, "trackpad", 0, 100).kind).toBe("orbit");
    expect(classifyWheel3d(makeWheel({ deltaY: 120, shiftKey: true }), "trackpad", 0, 100).kind).toBe("pan");
    expect(classifyWheel3d(makeWheel({ deltaX: 8, deltaY: 4 }), "mouse", 0, 100).kind).toBe("wheelZoom");
    expect(classifyWheel3d(makeWheel({ deltaY: 3, deltaMode: 1 }), "mouse", 0, 100).kind).toBe("wheelZoom");
  });

  it("classifies horizontal or smooth pixel deltas as trackpad orbit in auto mode", () => {
    expect(classifyWheel3d(makeWheel({ deltaX: 5, deltaY: 0 }), "auto", 0, 100).kind).toBe("orbit");
    expect(classifyWheel3d(makeWheel({ deltaX: 0, deltaY: 14 }), "auto", 0, 100).kind).toBe("orbit");
    expect(classifyWheel3d(makeWheel({ deltaX: 0, deltaY: 52.5 }), "auto", 0, 100).kind).toBe("orbit");
    expect(classifyWheel3d(makeWheel({ deltaX: 5, deltaY: 10, shiftKey: true }), "auto", 0, 100).kind).toBe("pan");
  });

  it("keeps discrete mouse wheel ticks as wheelZoom in auto mode", () => {
    expect(classifyWheel3d(makeWheel({ deltaY: 3, deltaMode: 1 }), "auto", 0, 100).kind).toBe("wheelZoom");
    expect(classifyWheel3d(makeWheel({ deltaY: 120, deltaMode: 0 }), "auto", 0, 100).kind).toBe("wheelZoom");
    expect(classifyWheel3d(makeWheel({ deltaY: -100, deltaMode: 0 }), "auto", 0, 100).kind).toBe("wheelZoom");
  });

  it("keeps vertical trackpad momentum sticky within 600ms but yields to discrete mouse ticks", () => {
    const detector = new TrackpadStickyDetector();
    expect(detector.classify(makeWheel({ deltaX: 6, deltaY: 8 }), "auto", 1000).kind).toBe("orbit");
    // Purely vertical stroke above 48px within sticky window stays orbit
    expect(detector.classify(makeWheel({ deltaX: 0, deltaY: 64 }), "auto", 1250).kind).toBe("orbit");
    // After 600ms expires, vertical 64px is treated as non-trackpad
    expect(detector.classify(makeWheel({ deltaX: 0, deltaY: 64 }), "auto", 2000).kind).toBe("wheelZoom");
    // Even inside sticky window, a classic 120px discrete notch snaps back to mouse zoom
    expect(detector.classify(makeWheel({ deltaX: 3, deltaY: 2 }), "auto", 3000).kind).toBe("orbit");
    expect(detector.classify(makeWheel({ deltaX: 0, deltaY: 120 }), "auto", 3100).kind).toBe("wheelZoom");
  });
});

describe("trackpadOrbitDeltas & pinchZoomFactor", () => {
  it("maps dx/dy with sign matching mouse orbit and clamps extreme spikes", () => {
    const small = trackpadOrbitDeltas(10, 20);
    expect(small.dAzimuth).toBeCloseTo(-0.065);
    expect(small.dElevation).toBeCloseTo(0.13);

    const huge = trackpadOrbitDeltas(10000, -10000);
    expect(huge.dAzimuth).toBe(-0.25);
    expect(huge.dElevation).toBe(-0.25);
  });

  it("zooms in (<1) for negative deltaY pinch and out (>1) for positive", () => {
    expect(pinchZoomFactor(-10, 1)).toBeLessThan(1);
    expect(pinchZoomFactor(10, 1)).toBeGreaterThan(1);
    expect(pinchZoomFactor(0, 1)).toBe(1);
    expect(pinchZoomFactor(-1000, 1)).toBeCloseTo(Math.exp(-80 * 0.0085));
  });

  it("classifies 2D wheel gestures (trackpad pan, pinchZoom, mouse wheelZoom) and 2D scale factor", () => {
    expect(classifyWheel2d(makeWheel({ deltaY: -12, ctrlKey: true }), "auto", 0, 100).kind).toBe("pinchZoom");
    expect(classifyWheel2d(makeWheel({ deltaX: 6, deltaY: -4 }), "auto", 0, 100).kind).toBe("pan");
    expect(classifyWheel2d(makeWheel({ deltaY: 120 }), "auto", 0, 100).kind).toBe("wheelZoom");
    expect(classifyWheel2d(makeWheel({ deltaY: 120 }), "trackpad", 0, 100).kind).toBe("pan");
    expect(classifyWheel2d(makeWheel({ deltaX: 8, deltaY: 4 }), "mouse", 0, 100).kind).toBe("wheelZoom");

    const det = new TrackpadStickyDetector();
    expect(det.classify2d(makeWheel({ deltaX: 5, deltaY: 2 }), "auto", 1000).kind).toBe("pan");
    expect(det.classify2d(makeWheel({ deltaX: 0, deltaY: 60 }), "auto", 1200).kind).toBe("pan");
    expect(det.classify2d(makeWheel({ deltaX: 0, deltaY: 120 }), "auto", 1250).kind).toBe("wheelZoom");

    expect(pinchZoomScaleFactor(-10, 1)).toBeGreaterThan(1);
    expect(pinchZoomScaleFactor(10, 1)).toBeLessThan(1);
    expect(pinchZoomScaleFactor(0, 1)).toBe(1);
  });

  it("applies soft-knee damping to fast flicks, extends sticky inertia to 750ms, and deduplicates Safari gestures", () => {
    expect(softClampTrackpadDelta(20)).toBe(20);
    expect(softClampTrackpadDelta(-36)).toBe(-36);
    const damped = softClampTrackpadDelta(100);
    expect(damped).toBeGreaterThan(36);
    expect(damped).toBeLessThan(96);
    expect(softClampTrackpadDelta(10000)).toBeLessThan(96);

    const det = new TrackpadStickyDetector();
    expect(det.classify(makeWheel({ deltaX: 5, deltaY: 2 }), "auto", 1000).kind).toBe("orbit");
    expect(det.classify(makeWheel({ deltaX: 0, deltaY: 64 }), "auto", 1680).kind).toBe("orbit");
    expect(det.classify(makeWheel({ deltaX: 0, deltaY: 64 }), "auto", 2500).kind).toBe("wheelZoom");

    expect(shouldIgnoreCtrlWheelForSafariGesture(1050, 1000)).toBe(true);
    expect(shouldIgnoreCtrlWheelForSafariGesture(1200, 1000)).toBe(false);
    expect(shouldIgnoreCtrlWheelForSafariGesture(100, 0)).toBe(false);
  });
});
