import { describe, expect, it } from "vitest";
import { newBimModel } from "../state/bimDocumentStore";
import {
  computeAsBuiltDeviation,
  extractBimFromPointCloud,
  formatDeviationCsv,
  parsePointCloudText,
} from "./scanToBim";

describe("Point-Cloud Scan-to-BIM & As-Built Deviation Heatmap", () => {
  it("extracts floor slab, vertical walls, and columns from a synthetic 3D point cloud", () => {
    const model = newBimModel();
    const pts: { x: number; y: number; z: number }[] = [];

    // Floor slab plane at z = 0
    for (let x = 0; x <= 6000; x += 1000) {
      for (let y = 0; y <= 4000; y += 1000) {
        pts.push({ x, y, z: 0 });
      }
    }
    // Two vertical walls at x = 0 and y = 0
    for (let y = 0; y <= 4000; y += 500) {
      pts.push({ x: 0, y, z: 1200 });
      pts.push({ x: 0, y, z: 2200 });
    }
    for (let x = 0; x <= 6000; x += 500) {
      pts.push({ x, y: 0, z: 1200 });
      pts.push({ x, y: 0, z: 2200 });
    }
    // Isolated column cluster at (3000, 2000)
    for (const z of [800, 1200, 1600, 2000, 2400]) {
      pts.push({ x: 3000, y: 2000, z });
    }

    const res = extractBimFromPointCloud(model, pts);
    expect(res.levelsDetected).toBeGreaterThanOrEqual(1);
    expect(res.slabsCreated).toBeGreaterThanOrEqual(1);
    expect(res.wallsCreated).toBeGreaterThanOrEqual(2);
    expect(res.columnsCreated).toBeGreaterThanOrEqual(1);

    let seq = 1;
    const dev = computeAsBuiltDeviation(model, pts, () => "dev-" + String(seq++), 50);
    expect(dev.totalPoints).toBe(pts.length);
    expect(dev.withinTol).toBeGreaterThan(0);
    expect(dev.diagnosticEntities.length).toBe(pts.length);
    expect(formatDeviationCsv(dev)).toContain("distanceMm,bucket,nearestElementId");
  });

  it("parses XYZ/CSV point cloud text ignoring comments", () => {
    const parsed = parsePointCloudText("# comment\n0 0 0\n1000, 2000, 3000\nbad line");
    expect(parsed).toEqual([
      { x: 0, y: 0, z: 0 },
      { x: 1000, y: 2000, z: 3000 },
    ]);
  });
});
