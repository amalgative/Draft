import { describe, expect, it } from "vitest";
import {
  buildOrbitTimelineClip,
  buildSectionPeelClip,
  buildSunStudyClip,
  sampleTimelineAt,
  timelineFrameCount,
  type TimelineCameraPose,
} from "./renderTimeline";

const BASE_CAM: TimelineCameraPose = {
  position: { x: 10000, y: 0, z: 6000 },
  target: { x: 0, y: 0, z: 1500 },
  fov: 45,
};

describe("renderTimeline (Keyframe Camera, Sun-Study & Section-Peel)", () => {
  it("interpolates a 6 AM -> 6 PM sun study cleanly across azimuth and elevation", () => {
    const clip = buildSunStudyClip(BASE_CAM, 6, 24);
    expect(timelineFrameCount(clip)).toBe(144);

    const start = sampleTimelineAt(clip, 0)!;
    const noon = sampleTimelineAt(clip, 3)!;
    const dusk = sampleTimelineAt(clip, 6)!;

    expect(start.sunAzimuthDeg).toBeCloseTo(75, 2);
    expect(start.sunElevationDeg).toBeCloseTo(10, 2);
    expect(noon.sunAzimuthDeg).toBeCloseTo(180, 2);
    expect(noon.sunElevationDeg).toBeCloseTo(64, 2);
    expect(dusk.sunAzimuthDeg).toBeCloseTo(285, 2);
    expect(dusk.sunElevationDeg).toBeCloseTo(10, 2);
  });

  it("interpolates a Section Box peel-open reveal from 0.14 to 1.0 with camera motion", () => {
    const clip = buildSectionPeelClip(BASE_CAM, 4, 20);
    const s0 = sampleTimelineAt(clip, 0)!;
    const mid = sampleTimelineAt(clip, 2)!;
    const end = sampleTimelineAt(clip, 4)!;

    expect(s0.sectionMaxZ).toBeCloseTo(0.14, 3);
    expect(mid.sectionMaxZ).toBeCloseTo(0.56, 3);
    expect(end.sectionMaxZ).toBeCloseTo(1.0, 3);
    expect(s0.camera.position.y).toBeLessThan(0);
    expect(end.camera.position.y).toBeGreaterThan(0);
  });

  it("evaluates a 360-degree Catmull-Rom orbit clip smoothly", () => {
    const clip = buildOrbitTimelineClip(BASE_CAM, 8, 24);
    const q1 = sampleTimelineAt(clip, 2)!; // 90 deg -> x ~ 0, y ~ 10000
    expect(q1.camera.position.x).toBeCloseTo(0, 1);
    expect(q1.camera.position.y).toBeCloseTo(10000, 1);
    expect(q1.camera.fov).toBeCloseTo(45, 2);
  });
});
