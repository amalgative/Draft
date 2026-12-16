import { afterEach, describe, expect, it } from "vitest";
import {
  applyLightingPreset,
  getLightingState,
  LIGHTING_PRESETS,
  parseLightingPreset,
  resetLightingStateForTests,
  resolveEntityPbrParams,
  sunDirectionFromAngles,
  updateLightingState,
} from "./lightingRig";
import { bus } from "../../ipc/bus";

describe("lightingRig", () => {
  afterEach(() => {
    resetLightingStateForTests();
  });

  it("provides distinct presets with draft keeping classic Lambertian mode and studio/daylight enabling PBR + shadows", () => {
    expect(getLightingState().preset).toBe("draft");
    expect(getLightingState().pbrEnabled).toBe(false);
    expect(getLightingState().shadowsEnabled).toBe(false);

    const emitted: string[] = [];
    const off = bus.on("view3d:lighting", (rig) => emitted.push(rig.preset));

    const studio = applyLightingPreset("studio");
    expect(studio.pbrEnabled).toBe(true);
    expect(studio.shadowsEnabled).toBe(true);
    expect(studio.hemisphereIntensity).toBeGreaterThan(0);

    const daylight = applyLightingPreset("daylight");
    expect(daylight.sunElevation).toBe(48);
    expect(emitted).toEqual(["studio", "daylight"]);
    off();
  });

  it("computes normalized Z-up sun vectors and resolves PBR material parameters", () => {
    const [dx, dy, dz] = sunDirectionFromAngles(0, 30);
    expect(dx).toBeCloseTo(Math.cos(Math.PI / 6), 5);
    expect(dy).toBeCloseTo(0, 5);
    expect(dz).toBeCloseTo(0.5, 5);

    expect(parseLightingPreset("st")).toBe("studio");
    expect(parseLightingPreset("NIGHT")).toBe("night");
    expect(parseLightingPreset("unknown")).toBeNull();

    const pbrMat = {
      id: "m1",
      name: "Steel",
      ambient: { fromObject: false, factor: 1 },
      diffuse: { fromObject: false, factor: 1 },
      specular: { fromObject: false, factor: 1 },
      ambientColor: { r: 0.2, g: 0.2, b: 0.2, a: 1 },
      diffuseColor: { r: 0.5, g: 0.5, b: 0.5, a: 1 },
      specularColor: { r: 1, g: 1, b: 1, a: 1 },
      emissionColor: { r: 0, g: 0, b: 0, a: 1 },
      shine: 0.8,
      opacity: 1,
      refraction: 1,
      bumpScale: 0,
      reflectivity: 0,
      diffuseMap: null,
      specularMap: null,
      bumpMap: null,
      opacityMap: null,
      reflectionMap: null,
      textures: {},
      pbr: {
        baseColor: { r: 0.7, g: 0.7, b: 0.7, a: 1 },
        metallic: 0.9,
        roughness: 0.2,
        specular: 0.5,
        specularTint: 0,
        subsurface: 0,
        subsurfaceScatteringColor: { r: 0, g: 0, b: 0, a: 1 },
        subsurfaceScatteringRadius: 0,
        anisotropic: 0,
        anisotropicRotation: 0,
        sheen: 0,
        sheenTint: 0,
        clearcoat: 0,
        clearcoatRoughness: 0,
        opacity: 1,
        opacityIor: 1.5,
        opacityRoughness: 0,
        emission: { r: 0, g: 0, b: 0, a: 1 },
      },
    };
    const resolved = resolveEntityPbrParams(pbrMat as never, LIGHTING_PRESETS.studio);
    expect(resolved).toEqual({ roughness: 0.2, metalness: 0.9, opacity: 1 });
  });

  it("clamps elevation, exposure, and wraps azimuth in updateLightingState", () => {
    const next = updateLightingState({ sunAzimuth: -30, sunElevation: 95, exposure: 10 });
    expect(next.sunAzimuth).toBe(330);
    expect(next.sunElevation).toBe(90);
    expect(next.exposure).toBe(3);
  });
});
