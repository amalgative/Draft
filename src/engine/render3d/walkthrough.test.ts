import { describe, expect, it } from "vitest";
import type { CameraBookmark } from "./cameraBookmarks";
import { interpolateCameraPath, shortestAngleDelta, smoothstep01 } from "./walkthrough";

const bm = (
  name: string,
  azimuth: number,
  elevation: number,
  target: { x: number; y: number; z: number },
  fov = 50,
  halfHeight = 10,
): CameraBookmark => ({
  name,
  orbit: { azimuth, elevation, roll: 0, halfHeight, target },
  projection: "perspective",
  fov,
});

describe("walkthrough camera path interpolation", () => {
  it("wraps azimuth delta along the shortest arc", () => {
    const d = shortestAngleDelta(0.1, Math.PI * 2 - 0.1);
    expect(d).toBeCloseTo(-0.2, 6);
    const d2 = shortestAngleDelta(Math.PI * 2 - 0.1, 0.1);
    expect(d2).toBeCloseTo(0.2, 6);
  });

  it("clamps smoothstep to [0, 1] and eases endpoints", () => {
    expect(smoothstep01(-1)).toBe(0);
    expect(smoothstep01(0)).toBe(0);
    expect(smoothstep01(0.5)).toBeCloseTo(0.5, 6);
    expect(smoothstep01(1)).toBe(1);
    expect(smoothstep01(2)).toBe(1);
  });

  it("returns null for empty bookmarks and exact pose for a single bookmark", () => {
    expect(interpolateCameraPath([], 0.5)).toBeNull();
    const one = bm("Hero", 0.5, 0.3, { x: 1, y: 2, z: 3 }, 45, 8);
    const frame = interpolateCameraPath([one], 0.5)!;
    expect(frame.orbit.target).toEqual({ x: 1, y: 2, z: 3 });
    expect(frame.fov).toBe(45);
  });

  it("smoothly interpolates across 3 bookmarks and shortest-wraps azimuth", () => {
    const list = [
      bm("Start", Math.PI * 2 - 0.2, 0.2, { x: 0, y: 0, z: 0 }, 35, 10),
      bm("Mid", 0.2, 0.4, { x: 10, y: 0, z: 2 }, 55, 20),
      bm("End", 1.2, 0.6, { x: 10, y: 10, z: 4 }, 45, 15),
    ];

    const start = interpolateCameraPath(list, 0)!;
    expect(start.orbit.target).toEqual({ x: 0, y: 0, z: 0 });
    expect(start.fov).toBe(35);

    const quarter = interpolateCameraPath(list, 0.25)!;
    expect(quarter.orbit.target.x).toBeCloseTo(5, 5);
    expect(quarter.fov).toBeCloseTo(45, 5);
    // Azimuth interpolated across 0 (not backwards through PI)
    expect(Math.abs(shortestAngleDelta(quarter.orbit.azimuth, 0))).toBeLessThan(0.05);

    const end = interpolateCameraPath(list, 1)!;
    expect(end.orbit.target).toEqual({ x: 10, y: 10, z: 4 });
    expect(end.fov).toBe(45);
  });
});
