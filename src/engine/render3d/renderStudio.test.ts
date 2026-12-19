import { afterEach, describe, expect, it } from "vitest";
import {
  dayOfYearFromDate,
  focalLengthMmFromFov,
  formatSolarTime,
  fovFromFocalLengthMm,
  solarPosition,
} from "./solarCalc";
import {
  computeAspectCropRect,
  compositionGuideSegments,
} from "./compositionGuides";
import {
  applyLightingPreset,
  resetLightingStateForTests,
  updateLightingState,
} from "./lightingRig";
import {
  applyRenderPreset,
  buildRenderPreset,
  parseRenderPreset,
  serializeRenderPreset,
} from "./renderPreset";
import {
  clearCameraBookmarks,
  getCameraBookmark,
  saveCameraBookmark,
} from "./cameraBookmarks";

describe("Render Studio core math, presets & lighting rig", () => {
  afterEach(() => {
    resetLightingStateForTests();
    clearCameraBookmarks();
  });

  it("computes physical solar positions accurately across seasons and north offset", () => {
    expect(dayOfYearFromDate(1, 1)).toBe(1);
    expect(dayOfYearFromDate(12, 31)).toBe(365);

    const summer = solarPosition({ latitudeDeg: 40, month: 6, day: 21, hour: 12 });
    const winter = solarPosition({ latitudeDeg: 40, month: 12, day: 21, hour: 12 });
    expect(summer.isDaylight).toBe(true);
    expect(winter.isDaylight).toBe(true);
    expect(summer.elevationDeg).toBeGreaterThan(winter.elevationDeg + 40);

    const rotated = solarPosition({ latitudeDeg: 40, month: 6, day: 21, hour: 10, northOffsetDeg: 45 });
    const base = solarPosition({ latitudeDeg: 40, month: 6, day: 21, hour: 10, northOffsetDeg: 0 });
    expect(((rotated.azimuthDeg - base.azimuthDeg + 360) % 360)).toBeCloseTo(45, 3);

    const golden = solarPosition({ latitudeDeg: 40, month: 6, day: 21, hour: 5.5 });
    expect(golden.elevationDeg).toBeGreaterThan(0);
    expect(golden.elevationDeg).toBeLessThan(16);
    expect(golden.sunColorHex).not.toBe(summer.sunColorHex);

    expect(formatSolarTime(14.5)).toBe("14:30");
  });

  it("converts 35mm full-frame focal lengths and vertical FOV cleanly", () => {
    for (const mm of [24, 35, 50, 85]) {
      const fov = fovFromFocalLengthMm(mm);
      expect(fov).toBeGreaterThanOrEqual(15);
      expect(fov).toBeLessThanOrEqual(90);
      expect(focalLengthMmFromFov(fov)).toBeCloseTo(mm, 3);
    }
  });

  it("computes aspect crop frames and composition guide lines", () => {
    const crop169 = computeAspectCropRect(1000, 1000, "16:9");
    expect(crop169.w).toBeCloseTo(1000, 3);
    expect(crop169.h).toBeCloseTo(562.5, 2);
    expect(crop169.y).toBeCloseTo((1000 - 562.5) / 2, 2);

    const crop11 = computeAspectCropRect(1280, 720, "1:1");
    expect(crop11.w).toBeCloseTo(720, 3);
    expect(crop11.h).toBeCloseTo(720, 3);

    expect(compositionGuideSegments(crop169, "none")).toHaveLength(0);
    expect(compositionGuideSegments(crop169, "thirds")).toHaveLength(4);
    expect(compositionGuideSegments(crop169, "golden")).toHaveLength(4);
  });

  it("round-trips and applies .amren render presets and rejects invalid files", () => {
    applyLightingPreset("daylight");
    const rig = updateLightingState({
      skyMode: "physicalSky",
      toneMapping: "neutral",
      exposure: 1.35,
      fogEnabled: true,
      fogDensity: 0.00012,
      twoPointPerspective: true,
      solar: { enabled: true, latitudeDeg: 51.5, month: 6, day: 21, hour: 15 },
    });
    const preset = buildRenderPreset("p1", "London Afternoon", rig);
    const json = serializeRenderPreset(preset);
    const parsed = parseRenderPreset(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      resetLightingStateForTests();
      const applied = applyRenderPreset(parsed.preset);
      expect(applied.skyMode).toBe("physicalSky");
      expect(applied.toneMapping).toBe("neutral");
      expect(applied.exposure).toBeCloseTo(1.35, 3);
      expect(applied.fogEnabled).toBe(true);
      expect(applied.twoPointPerspective).toBe(true);
      expect(applied.solar.enabled).toBe(true);
      expect(applied.solar.latitudeDeg).toBeCloseTo(51.5, 2);
    }

    expect(parseRenderPreset("{broken").ok).toBe(false);
    expect(parseRenderPreset(JSON.stringify({ ...preset, version: 99 })).ok).toBe(false);
    expect(parseRenderPreset(JSON.stringify({ ...preset, preset: "unknown" })).ok).toBe(false);
  });

  it("preserves extended camera bookmark metadata", () => {
    saveCameraBookmark("d1", {
      name: "Hero",
      orbit: { azimuth: 0.5, elevation: 0.3, roll: 0, halfHeight: 5000, target: { x: 0, y: 0, z: 0 } },
      projection: "perspective",
      fov: 37.8,
      lightingPreset: "daylight",
      twoPointPerspective: true,
      skyMode: "physicalSky",
      thumbnailDataUrl: "data:image/png;base64,AAAA",
    });
    const bm = getCameraBookmark("d1", "Hero");
    expect(bm?.lightingPreset).toBe("daylight");
    expect(bm?.twoPointPerspective).toBe(true);
    expect(bm?.skyMode).toBe("physicalSky");
    expect(bm?.thumbnailDataUrl).toBe("data:image/png;base64,AAAA");
  });
});
