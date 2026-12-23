import { describe, expect, it } from "vitest";
import { readZipEntries } from "../../io/zipRead";
import type { CameraBookmark } from "./cameraBookmarks";
import { buildSolarStudyPlan, buildWalkthroughPlan, packFramesToZip } from "./animationExport";

const BM_A: CameraBookmark = {
  name: "Entry",
  orbit: { azimuth: 0, elevation: 0.3, roll: 0, halfHeight: 1000, target: { x: 0, y: 0, z: 0 } },
  projection: "perspective",
  fov: 45,
};
const BM_B: CameraBookmark = {
  name: "Courtyard",
  orbit: { azimuth: Math.PI / 2, elevation: 0.5, roll: 0, halfHeight: 2000, target: { x: 1000, y: 500, z: 200 } },
  projection: "perspective",
  fov: 35,
};

describe("animationExport", () => {
  it("builds an evenly spaced walkthrough plan from bookmarks", () => {
    const plan = buildWalkthroughPlan([BM_A, BM_B], 5);
    expect(plan).toHaveLength(5);
    expect(plan[0]!.t01).toBe(0);
    expect(plan[0]!.frame.fov).toBeCloseTo(45, 5);
    expect(plan[4]!.t01).toBe(1);
    expect(plan[4]!.frame.fov).toBeCloseTo(35, 5);
    expect(plan[2]!.frame.orbit.target.x).toBeCloseTo(500, 3);
  });

  it("builds an hourly solar study plan from 06:00 to 18:00", () => {
    const plan = buildSolarStudyPlan({ latitudeDeg: 37.77, month: 6, day: 21 });
    expect(plan).toHaveLength(13);
    expect(plan[0]!.label).toBe("solar-0600");
    expect(plan[6]!.label).toBe("solar-1200");
    expect(plan[6]!.solar.elevationDeg).toBeGreaterThan(60);
    expect(plan[12]!.label).toBe("solar-1800");
  });

  it("packs PNG frames into a valid deterministic zip archive", async () => {
    const f1 = new Uint8Array([137, 80, 78, 71, 1]);
    const f2 = new Uint8Array([137, 80, 78, 71, 2]);
    const zip = packFramesToZip([
      { label: "Entry View", bytes: f1 },
      { label: "Entry View", bytes: f2 },
    ]);
    const parsed = await readZipEntries(zip);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.entries.size).toBe(2);
    expect(parsed.entries.get("001-Entry_View.png")).toEqual(f1);
    expect(parsed.entries.get("002-Entry_View.png")).toEqual(f2);
  });
});
