import { describe, expect, it } from "vitest";
import {
  DEFAULT_WALK_SETTINGS,
  moveWalkKeyframe,
  removeWalkKeyframe,
  sampleWalkPath,
} from "./render3d/fpWalkthrough";
import { fitShadowCameraParams } from "../ui/view3d/setupLighting";
import type { CameraBookmark } from "./render3d/cameraBookmarks";

function makeBm(name: string, az: number, x: number): CameraBookmark {
  return {
    name,
    orbit: {
      azimuth: az,
      elevation: 0.2,
      roll: 0,
      halfHeight: 10,
      target: { x, y: 0, z: 0 },
    },
    fov: 50,
    projection: "perspective",
  };
}

describe("Wave 24 pure helpers", () => {
  it("reorders and removes walk keyframes without mutating input", () => {
    const items = ["a", "b", "c"];
    expect(moveWalkKeyframe(items, 1, -1)).toEqual(["b", "a", "c"]);
    expect(moveWalkKeyframe(items, 0, -1)).toEqual(["a", "b", "c"]);
    expect(moveWalkKeyframe(items, 1, 1)).toEqual(["a", "c", "b"]);
    expect(removeWalkKeyframe(items, 1)).toEqual(["a", "c"]);
    expect(items).toEqual(["a", "b", "c"]);
  });

  it("samples loop and pingpong playback modes with custom per-segment durations", () => {
    const frames = [makeBm("k1", 0, 0), makeBm("k2", 1, 10), makeBm("k3", 2, 20)];
    expect(DEFAULT_WALK_SETTINGS.deadzone).toBeCloseTo(0.12, 4);
    expect(DEFAULT_WALK_SETTINGS.playbackMode).toBe("once");

    const loop = sampleWalkPath(frames, 3.5, 2, "loop", [1, 2]);
    expect(loop).not.toBeNull();
    expect(loop!.done).toBe(false);
    // total = 3s, 3.5 % 3 = 0.5s (halfway through seg 0 -> x ~= 5)
    expect(loop!.orbit.target.x).toBeCloseTo(5, 3);

    const pp = sampleWalkPath(frames, 4, 2, "pingpong", [1, 2]);
    expect(pp).not.toBeNull();
    expect(pp!.done).toBe(false);
    // cycle = 6s, mod = 4s -> reverse eff = 2s (halfway through seg 1 -> x ~= 15)
    expect(pp!.orbit.target.x).toBeCloseTo(15, 3);
  });

  it("fits directional shadow camera bounds to scene extents", () => {
    const p = fitShadowCameraParams({
      minX: -50,
      minY: -50,
      minZ: 0,
      maxX: 50,
      maxY: 50,
      maxZ: 30,
    });
    expect(p.halfExtent).toBeGreaterThan(75);
    expect(p.far).toBeGreaterThanOrEqual(500);
    expect(p.center).toEqual([0, 0, 15]);
  });
});
