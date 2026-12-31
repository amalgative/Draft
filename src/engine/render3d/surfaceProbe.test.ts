import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../scene/entity";
import { getLightingState } from "./lightingRig";
import { findHitSolidEntity, probeSurfaceMetrics } from "./surfaceProbe";

describe("3D surface photometry & microclimate probe", () => {
  it("computes higher outdoor illuminance than indoor and detects sun-shadow occlusion", () => {
    const rig = getLightingState();
    const outdoor = probeSurfaceMetrics({ x: 0, y: 0, z: 0 }, rig, { indoor: false });
    const indoor = probeSurfaceMetrics({ x: 0, y: 0, z: 0 }, rig, { indoor: true, glazingRatio: 0.3 });
    expect(outdoor.illuminanceLux).toBeGreaterThan(indoor.illuminanceLux);
    expect(outdoor.daylightFactorPct).toBeGreaterThan(indoor.daylightFactorPct);
    expect(outdoor.inShadow).toBe(false);
    expect(Number.isFinite(outdoor.utciTempC)).toBe(true);
    expect(["cold", "cool", "comfortable", "warm", "hot"]).toContain(outdoor.comfortBand);

    // Place a tall canopy slab directly overhead/sunward to cast a shadow on (0,0,0)
    const shadeRoof: SolidEntity = {
      id: "shade-1",
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      elevation: 3000,
      at: { x: 0, y: 0 },
      rotation: 0,
      primitive: { kind: "box", length: 20000, width: 20000, height: 300 },
    };
    const shaded = probeSurfaceMetrics({ x: 0, y: 0, z: 0 }, rig, {
      indoor: false,
      entities: [shadeRoof],
    });
    expect(shaded.inShadow).toBe(true);
    expect(shaded.illuminanceLux).toBeLessThan(outdoor.illuminanceLux * 0.5);
  });

  it("finds the closest solid entity for direct 3D Paint raycast hits", () => {
    const wall: SolidEntity = {
      id: "wall-a",
      type: "solid",
      layerId: "A-WALL",
      ...DEFAULT_APPEARANCE,
      elevation: 0,
      at: { x: 2000, y: 1000 },
      rotation: 0,
      primitive: { kind: "box", length: 4000, width: 300, height: 3000 },
    };
    const topo: SolidEntity = {
      id: "topo-1",
      type: "solid",
      layerId: "SITE_TOPO",
      ...DEFAULT_APPEARANCE,
      elevation: -500,
      at: { x: 2000, y: 1000 },
      rotation: 0,
      primitive: { kind: "box", length: 20000, width: 20000, height: 1000 },
    };
    const hit = findHitSolidEntity([topo, wall], { x: 2100, y: 1000, z: 1500 }, 250);
    expect(hit?.id).toBe("wall-a");

    const miss = findHitSolidEntity([wall], { x: 50000, y: 50000, z: 1500 }, 250);
    expect(miss).toBeNull();
  });
});
