import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_SECTION_BOX,
  getLightingState,
  resetLightingStateForTests,
  sectionBoxPlanes,
  updateLightingState,
} from "./lightingRig";
import {
  applyRenderPreset,
  buildRenderPreset,
  parseRenderPreset,
  serializeRenderPreset,
} from "./renderPreset";

describe("Render Studio Phase 2", () => {
  beforeEach(() => {
    resetLightingStateForTests();
  });

  it("computes 6 inward-facing plane equations for an enabled section box", () => {
    expect(
      sectionBoxPlanes(DEFAULT_SECTION_BOX, {
        minX: 0,
        minY: 0,
        minZ: 0,
        maxX: 100,
        maxY: 200,
        maxZ: 50,
      }),
    ).toEqual([]);

    const planes = sectionBoxPlanes(
      { ...DEFAULT_SECTION_BOX, enabled: true, minX: 0.2, maxX: 0.8, minY: 0.1, maxY: 0.9, minZ: 0, maxZ: 0.5 },
      { minX: 0, minY: 0, minZ: 0, maxX: 100, maxY: 200, maxZ: 50 },
    );
    expect(planes).toHaveLength(6);
    // Point at center (50, 100, 12.5) must be strictly inside every plane
    for (const p of planes) {
      expect(p.nx * 50 + p.ny * 100 + p.nz * 12.5 + p.constant).toBeGreaterThan(0);
    }
    // Point at (5, 100, 12.5) is outside the minX = 20 plane
    expect(planes[0]!.nx * 5 + planes[0]!.constant).toBeLessThan(0);
    // Point at (50, 100, 40) is outside the maxZ = 25 plane
    expect(planes[5]!.nz * 40 + planes[5]!.constant).toBeLessThan(0);
  });

  it("updates and clamps section box, env rotation, backdrop, and AO state", () => {
    const next = updateLightingState({
      envRotationDeg: 405,
      backdropMode: "gradient",
      backdropColor: 0x223344,
      backdropTopColor: 0x050a14,
      aoEnabled: true,
      aoIntensity: 3.5,
      sectionBox: { enabled: true, minX: -0.2, maxX: 1.5 },
    });
    expect(next.envRotationDeg).toBeCloseTo(45);
    expect(next.backdropMode).toBe("gradient");
    expect(next.aoEnabled).toBe(true);
    expect(next.aoIntensity).toBeCloseTo(2.5);
    expect(next.sectionBox.minX).toBe(0);
    expect(next.sectionBox.maxX).toBe(1);
    expect(getLightingState().sectionBox.enabled).toBe(true);
  });

  it("round-trips Phase 2 environment, backdrop, and AO fields in .amren presets", () => {
    const rig = updateLightingState({
      envRotationDeg: 120,
      backdropMode: "solid",
      backdropColor: 0x112233,
      backdropTopColor: 0x445566,
      aoEnabled: true,
      aoIntensity: 1.25,
    });
    const preset = buildRenderPreset("studio-ao", "Studio AO", rig);
    const parsed = parseRenderPreset(serializeRenderPreset(preset));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    resetLightingStateForTests();
    const applied = applyRenderPreset(parsed.preset);
    expect(applied.envRotationDeg).toBe(120);
    expect(applied.backdropMode).toBe("solid");
    expect(applied.backdropColor).toBe(0x112233);
    expect(applied.aoEnabled).toBe(true);
    expect(applied.aoIntensity).toBeCloseTo(1.25);
  });

  it("round-trips stylization mode and stackable controls in .amren presets", () => {
    const rig = updateLightingState({
      stylization: {
        mode: "silkscreen",
        outlineStrength: 0.4,
        paperGrain: 0.25,
        depthMist: 0.3,
        colorGrade: "kodakWarm",
        shadowCut: 0.52,
        hatchPattern: "contour",
        chromaticAberration: 0.35,
        parallaxStrength: 0.6,
        parallaxOffsetX: 0,
        parallaxOffsetY: 0,
      },
    });
    const preset = buildRenderPreset("poster-look", "Poster Look", rig);
    const parsed = parseRenderPreset(serializeRenderPreset(preset));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    resetLightingStateForTests();
    const applied = applyRenderPreset(parsed.preset);
    expect(applied.stylization.mode).toBe("silkscreen");
    expect(applied.stylization.shadowCut).toBeCloseTo(0.52);
    expect(applied.stylization.hatchPattern).toBe("contour");
    expect(applied.stylization.chromaticAberration).toBeCloseTo(0.35);
    expect(applied.stylization.parallaxStrength).toBeCloseTo(0.6);
    expect(applied.stylization.outlineStrength).toBeCloseTo(0.4);
    expect(applied.stylization.paperGrain).toBeCloseTo(0.25);
    expect(applied.stylization.depthMist).toBeCloseTo(0.3);
    expect(applied.stylization.colorGrade).toBe("kodakWarm");
  });
});
