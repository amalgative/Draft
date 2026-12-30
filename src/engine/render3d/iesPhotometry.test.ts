import { describe, expect, it } from "vitest";
import {
  BUILTIN_IES_PRESETS,
  computeWorkplaneIlluminanceGrid,
  parseIesPhotometry,
  sampleIesCandela,
} from "./iesPhotometry";
import type { SceneLightSpec } from "./lightingRig";

const SAMPLE_IES = `IESNA:LM-63-2002
[LUMINAIRE] Studio-Downlight-15W
TILT=NONE
1 1600 1.0 5 1 1 2 0.15 0.15 0.05
1.0 1.0 15
0 22.5 45 67.5 90
0
1200 1020 640 180 0
`;

describe("IES LM-63 Photometric Parser & Workplane Lux/UGR Analyzer", () => {
  it("parses LM-63 .ies text and bilinearly interpolates candela intensity", () => {
    const prof = parseIesPhotometry(SAMPLE_IES, "studio-dl");
    expect(prof).not.toBeNull();
    expect(prof!.peakCandela).toBe(1200);
    expect(sampleIesCandela(prof!, 0, 0)).toBeCloseTo(1200, 1);
    expect(sampleIesCandela(prof!, 90, 0)).toBeCloseTo(0, 1);
    expect(sampleIesCandela(prof!, 45, 0)).toBeCloseTo(640, 1);
  });

  it("computes workplane lux heatmap, uniformity, and UGR from IES scene lights", () => {
    const lights: SceneLightSpec[] = [
      {
        id: "l1",
        name: "DL-1",
        kind: "spot",
        enabled: true,
        x: 2000,
        y: 2000,
        z: 2800,
        color: 0xfff5e4,
        intensity: 1.0,
        distance: 8000,
        iesProfileId: "downlight-wide",
      },
      {
        id: "l2",
        name: "DL-2",
        kind: "spot",
        enabled: true,
        x: 6000,
        y: 2000,
        z: 2800,
        color: 0xfff5e4,
        intensity: 1.0,
        distance: 8000,
        iesProfileId: "downlight-wide",
      },
    ];

    let seq = 1;
    const report = computeWorkplaneIlluminanceGrid(
      lights,
      { minX: 0, maxX: 8000, minY: 0, maxY: 4000 },
      () => "lux-" + String(seq++),
      { gridCols: 6, gridRows: 4, profiles: BUILTIN_IES_PRESETS },
    );

    expect(report.meanLux).toBeGreaterThan(80);
    expect(report.maxLux).toBeGreaterThanOrEqual(report.meanLux);
    expect(report.uniformity).toBeGreaterThan(0);
    expect(report.ugr).toBeGreaterThanOrEqual(10);
    expect(report.heatmapEntities).toHaveLength(24);
  });
});
