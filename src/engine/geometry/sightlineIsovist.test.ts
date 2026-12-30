import { describe, expect, it } from "vitest";
import { computeAuditoriumSightlines, computeIsovist2D } from "./sightlineIsovist";

describe("2D Isovist Viewshed & Auditorium Sightline C-Value", () => {
  it("computes occluded 2D Isovist viewshed area against room walls", () => {
    const obstacles = [
      { a: { x: 0, y: 0 }, b: { x: 10000, y: 0 } },
      { a: { x: 10000, y: 0 }, b: { x: 10000, y: 8000 } },
      { a: { x: 10000, y: 8000 }, b: { x: 0, y: 8000 } },
      { a: { x: 0, y: 8000 }, b: { x: 0, y: 0 } },
    ];
    let seq = 1;
    const iso = computeIsovist2D({ x: 5000, y: 4000 }, obstacles, () => "iso-" + String(seq++), {
      rayCount: 72,
      maxRadiusMm: 20000,
    });
    expect(iso.visibleAreaM2).toBeGreaterThan(70);
    expect(iso.visibleAreaM2).toBeLessThan(85);
    expect(iso.occlusivityPct).toBe(100);
  });

  it("evaluates progressive auditorium seating rake with positive C-values >= 90 mm", () => {
    const rows = Array.from({ length: 8 }, (_, idx) => ({
      distanceMm: 4500 + idx * 950,
      eyeElevationMm: 1150 + idx * 220 + idx * idx * 20,
    }));
    let seq = 1;
    const report = computeAuditoriumSightlines({ x: 0, y: 0, z: 950 }, rows, () => "sl-" + String(seq++));
    expect(report.minCValueMm).toBeGreaterThanOrEqual(90);
    expect(report.passPct).toBe(100);
    expect(report.rayEntities).toHaveLength(8);
  });
});
