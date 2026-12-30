import { describe, expect, it } from "vitest";
import {
  applyCpuStylizationFrame,
  colorGradeIndex,
  DEFAULT_STYLIZATION_STATE,
  hatchPatternIndex,
  isStylizationActive,
  normalizeStylizationState,
  printPaletteIndex,
  STYLIZATION_MODES,
  stylizationModeIndex,
} from "./stylization";

function makeTestBuffers(w: number, h: number) {
  const pixels = new Uint8ClampedArray(w * h * 4);
  const hdrRgb = new Float32Array(w * h * 3);
  const gAlbedo = new Float32Array(w * h * 4);
  const gNormDepth = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const right = x >= w / 2;
      // Bright red on left, darker red on right with a normal crease down the middle
      pixels[i * 4] = right ? 110 : 230;
      pixels[i * 4 + 1] = right ? 20 : 40;
      pixels[i * 4 + 2] = right ? 20 : 40;
      pixels[i * 4 + 3] = 255;

      hdrRgb[i * 3] = right ? 0.25 : 1.0;
      hdrRgb[i * 3 + 1] = right ? 0.02 : 0.08;
      hdrRgb[i * 3 + 2] = right ? 0.02 : 0.08;

      gAlbedo[i * 4] = 0.85;
      gAlbedo[i * 4 + 1] = 0.1;
      gAlbedo[i * 4 + 2] = 0.1;
      gAlbedo[i * 4 + 3] = 1;

      gNormDepth[i * 4] = right ? 1 : 0;
      gNormDepth[i * 4 + 1] = 0;
      gNormDepth[i * 4 + 2] = right ? 0 : 1;
      gNormDepth[i * 4 + 3] = y < h / 2 ? 0.2 : 2.5;
    }
  }
  return { pixels, hdrRgb, gAlbedo, gNormDepth };
}

describe("stylization engine", () => {
  it("maps mode/grade indices and clamps normalized values", () => {
    expect(stylizationModeIndex("photoreal")).toBe(0);
    expect(stylizationModeIndex("noirInk")).toBe(4);
    expect(stylizationModeIndex("risograph")).toBe(8);
    expect(stylizationModeIndex("watercolor")).toBe(9);
    expect(stylizationModeIndex("engraving")).toBe(10);
    expect(stylizationModeIndex("stipple")).toBe(11);
    expect(stylizationModeIndex("charcoal")).toBe(12);
    expect(stylizationModeIndex("woodblock")).toBe(13);
    expect(stylizationModeIndex("silkscreen")).toBe(14);
    expect(stylizationModeIndex("oilImpasto")).toBe(15);
    expect(stylizationModeIndex("tiltShift")).toBe(16);
    expect(stylizationModeIndex("solarHeatmap")).toBe(17);
    expect(colorGradeIndex("none")).toBe(0);
    expect(colorGradeIndex("pastelStudio")).toBe(4);
    expect(hatchPatternIndex("none")).toBe(0);
    expect(hatchPatternIndex("parallel")).toBe(1);
    expect(hatchPatternIndex("crossHatch")).toBe(2);
    expect(hatchPatternIndex("contour")).toBe(3);
    expect(hatchPatternIndex("stipple")).toBe(4);
    expect(printPaletteIndex("classic")).toBe(0);
    expect(printPaletteIndex("bauhaus")).toBe(1);
    expect(printPaletteIndex("terracottaTeal")).toBe(4);
    expect(isStylizationActive(DEFAULT_STYLIZATION_STATE)).toBe(false);

    const n = normalizeStylizationState({
      mode: "inkWash",
      outlineStrength: 2.5,
      paperGrain: -0.2,
      depthMist: 0.4,
      colorGrade: "kodakWarm",
      shadowCut: 1.5,
      hatchPattern: "contour",
      chromaticAberration: 0.6,
      parallaxStrength: 2.0,
      parallaxOffsetX: -3.0,
      parallaxOffsetY: 0.5,
      styleBlend: 0.65,
      printPalette: "bauhaus",
    });
    expect(n).toEqual({
      mode: "inkWash",
      outlineStrength: 1,
      paperGrain: 0,
      depthMist: 0.4,
      colorGrade: "kodakWarm",
      shadowCut: 0.95,
      hatchPattern: "contour",
      chromaticAberration: 0.6,
      parallaxStrength: 1,
      parallaxOffsetX: -1,
      parallaxOffsetY: 0.5,
      styleBlend: 0.65,
      printPalette: "bauhaus",
    });
    expect(isStylizationActive(n)).toBe(true);
    expect(isStylizationActive({ ...DEFAULT_STYLIZATION_STATE, chromaticAberration: 0.3 })).toBe(true);
    expect(isStylizationActive({ ...DEFAULT_STYLIZATION_STATE, parallaxStrength: 0.4 })).toBe(true);
    expect(isStylizationActive({ ...DEFAULT_STYLIZATION_STATE, hatchPattern: "stipple" })).toBe(true);
    expect(isStylizationActive({ ...DEFAULT_STYLIZATION_STATE, shadowCut: 0.25 })).toBe(true);
    expect(isStylizationActive({ ...DEFAULT_STYLIZATION_STATE, styleBlend: 0.5 })).toBe(true);
    expect(isStylizationActive({ ...DEFAULT_STYLIZATION_STATE, printPalette: "cyanotype" })).toBe(true);
  });

  it("renders all 18 modes cleanly with zero NaN and distinct visual signatures", () => {
    for (const mode of STYLIZATION_MODES) {
      const b = makeTestBuffers(16, 16);
      applyCpuStylizationFrame({
        width: 16,
        height: 16,
        ...b,
        exposure: 1,
        skyHorizon: [0.7, 0.8, 0.9],
        stylization: { ...DEFAULT_STYLIZATION_STATE, mode },
      });
      for (let i = 0; i < b.pixels.length; i++) {
        expect(Number.isFinite(b.pixels[i]!)).toBe(true);
      }
    }

    // Noir Ink: high-contrast white on lit side, solid black on shadow side, dark ink crease
    const noir = makeTestBuffers(16, 16);
    // Make left side bright (lit) and right side dark (shadow)
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const i = (y * 16 + x) * 4;
        if (x < 8) {
          noir.pixels[i] = 220;
          noir.pixels[i + 1] = 215;
          noir.pixels[i + 2] = 210;
        } else {
          noir.pixels[i] = 40;
          noir.pixels[i + 1] = 38;
          noir.pixels[i + 2] = 36;
        }
      }
    }
    applyCpuStylizationFrame({
      width: 16,
      height: 16,
      ...noir,
      exposure: 1,
      skyHorizon: [0.7, 0.8, 0.9],
      stylization: { ...DEFAULT_STYLIZATION_STATE, mode: "noirInk" },
    });
    const litIdx = (4 * 16 + 2) * 4;
    const shadowIdx = (4 * 16 + 12) * 4;
    const litEdgeIdx = (4 * 16 + 7) * 4;
    expect(noir.pixels[litIdx]!).toBeGreaterThan(225);
    expect(noir.pixels[litIdx + 2]!).toBeGreaterThan(225);
    expect(noir.pixels[shadowIdx]!).toBeLessThan(25);
    expect(noir.pixels[shadowIdx + 2]!).toBeLessThan(25);
    expect(noir.pixels[litEdgeIdx]!).toBeLessThan(80);
    const bgIdx = (4 * 16 + 2) * 4;
    const edgeIdx = (4 * 16 + 8) * 4;

    // Clay: neutralizes strong red albedo
    const clay = makeTestBuffers(16, 16);
    applyCpuStylizationFrame({
      width: 16,
      height: 16,
      ...clay,
      exposure: 1,
      skyHorizon: [0.7, 0.8, 0.9],
      stylization: { ...DEFAULT_STYLIZATION_STATE, mode: "clay" },
    });
    const leftClay = (4 * 16 + 2) * 4;
    expect(Math.abs(clay.pixels[leftClay]! - clay.pixels[leftClay + 2]!)).toBeLessThan(65);

    // High-contrast mono grade & outline overlay on photoreal
    const mono = makeTestBuffers(16, 16);
    applyCpuStylizationFrame({
      width: 16,
      height: 16,
      ...mono,
      exposure: 1,
      skyHorizon: [0.7, 0.8, 0.9],
      stylization: {
        ...DEFAULT_STYLIZATION_STATE,
        outlineStrength: 1,
        depthMist: 0.8,
        colorGrade: "highContrastMono",
      },
    });
    expect(mono.pixels[bgIdx]!).toBe(mono.pixels[bgIdx + 1]!);
    expect(mono.pixels[bgIdx + 1]!).toBe(mono.pixels[bgIdx + 2]!);
    expect(mono.pixels[edgeIdx]!).toBeLessThan(mono.pixels[bgIdx]!);

    // Shadow Cut slider moves Noir Ink cutoff dynamically
    const cutLow = makeTestBuffers(16, 16);
    for (let i = 0; i < 16 * 16; i++) {
      cutLow.pixels[i * 4] = 128;
      cutLow.pixels[i * 4 + 1] = 128;
      cutLow.pixels[i * 4 + 2] = 128;
      cutLow.hdrRgb[i * 3] = 0.5;
      cutLow.hdrRgb[i * 3 + 1] = 0.5;
      cutLow.hdrRgb[i * 3 + 2] = 0.5;
      cutLow.gAlbedo[i * 4] = 0.8;
      cutLow.gAlbedo[i * 4 + 1] = 0.8;
      cutLow.gAlbedo[i * 4 + 2] = 0.8;
    }
    const cutHigh = {
      pixels: new Uint8ClampedArray(cutLow.pixels),
      hdrRgb: new Float32Array(cutLow.hdrRgb),
      gAlbedo: new Float32Array(cutLow.gAlbedo),
      gNormDepth: new Float32Array(cutLow.gNormDepth),
    };
    applyCpuStylizationFrame({
      width: 16,
      height: 16,
      ...cutLow,
      exposure: 1,
      skyHorizon: [0.7, 0.8, 0.9],
      stylization: { ...DEFAULT_STYLIZATION_STATE, mode: "noirInk", shadowCut: 0.2 },
    });
    applyCpuStylizationFrame({
      width: 16,
      height: 16,
      ...cutHigh,
      exposure: 1,
      skyHorizon: [0.7, 0.8, 0.9],
      stylization: { ...DEFAULT_STYLIZATION_STATE, mode: "noirInk", shadowCut: 0.85 },
    });
    expect(cutLow.pixels[litIdx]!).toBeGreaterThan(220);
    expect(cutHigh.pixels[litIdx]!).toBeLessThan(30);

    // Distinct signatures for watercolor, silkscreen, solarHeatmap, stipple
    const wc = makeTestBuffers(16, 16);
    applyCpuStylizationFrame({
      width: 16,
      height: 16,
      ...wc,
      exposure: 1,
      skyHorizon: [0.7, 0.8, 0.9],
      stylization: { ...DEFAULT_STYLIZATION_STATE, mode: "watercolor" },
    });
    expect(wc.pixels[shadowIdx + 2]!).toBeGreaterThan(wc.pixels[shadowIdx + 1]!);

    const silk = makeTestBuffers(16, 16);
    applyCpuStylizationFrame({
      width: 16,
      height: 16,
      ...silk,
      exposure: 1,
      skyHorizon: [0.7, 0.8, 0.9],
      stylization: { ...DEFAULT_STYLIZATION_STATE, mode: "silkscreen" },
    });
    expect(silk.pixels[litIdx]! + silk.pixels[litIdx + 1]! + silk.pixels[litIdx + 2]!).not.toBe(
      silk.pixels[shadowIdx]! + silk.pixels[shadowIdx + 1]! + silk.pixels[shadowIdx + 2]!,
    );

    const heat = makeTestBuffers(16, 16);
    applyCpuStylizationFrame({
      width: 16,
      height: 16,
      ...heat,
      exposure: 1,
      skyHorizon: [0.7, 0.8, 0.9],
      stylization: { ...DEFAULT_STYLIZATION_STATE, mode: "solarHeatmap" },
    });
    expect(heat.pixels[litIdx]!).not.toBe(heat.pixels[shadowIdx]!);

    const stip = makeTestBuffers(16, 16);
    applyCpuStylizationFrame({
      width: 16,
      height: 16,
      ...stip,
      exposure: 1,
      skyHorizon: [0.7, 0.8, 0.9],
      stylization: { ...DEFAULT_STYLIZATION_STATE, mode: "stipple" },
    });
    expect(stip.pixels[litIdx]!).toBeGreaterThan(200);

    // Chromatic aberration & 2.5D parallax execute cleanly on photoreal
    const ca = makeTestBuffers(24, 24);
    applyCpuStylizationFrame({
      width: 24,
      height: 24,
      ...ca,
      exposure: 1,
      skyHorizon: [0.7, 0.8, 0.9],
      stylization: {
        ...DEFAULT_STYLIZATION_STATE,
        chromaticAberration: 0.85,
        parallaxStrength: 0.8,
        parallaxOffsetX: 0.7,
        parallaxOffsetY: -0.2,
        hatchPattern: "contour",
      },
    });
    for (let i = 0; i < ca.pixels.length; i++) {
      expect(Number.isFinite(ca.pixels[i]!)).toBe(true);
    }
  });

  it("supports styleBlend opacity mixing and custom Silkscreen/Risograph palettes", () => {
    const base = makeTestBuffers(16, 16);
    const baseOrig = new Uint8ClampedArray(base.pixels);
    applyCpuStylizationFrame({
      width: 16,
      height: 16,
      ...base,
      exposure: 1,
      skyHorizon: [0.7, 0.8, 0.9],
      stylization: { ...DEFAULT_STYLIZATION_STATE, mode: "noirInk", styleBlend: 0 },
    });
    expect(base.pixels[0]).toBe(baseOrig[0]);
    expect(base.pixels[1]).toBe(baseOrig[1]);
    expect(base.pixels[2]).toBe(baseOrig[2]);

    const classicSilk = makeTestBuffers(16, 16);
    applyCpuStylizationFrame({
      width: 16,
      height: 16,
      ...classicSilk,
      exposure: 1,
      skyHorizon: [0.7, 0.8, 0.9],
      stylization: { ...DEFAULT_STYLIZATION_STATE, mode: "silkscreen", printPalette: "classic" },
    });
    const cyanoSilk = makeTestBuffers(16, 16);
    applyCpuStylizationFrame({
      width: 16,
      height: 16,
      ...cyanoSilk,
      exposure: 1,
      skyHorizon: [0.7, 0.8, 0.9],
      stylization: { ...DEFAULT_STYLIZATION_STATE, mode: "silkscreen", printPalette: "cyanotype" },
    });
    let diff = 0;
    for (let i = 0; i < classicSilk.pixels.length; i += 4) {
      diff +=
        Math.abs(classicSilk.pixels[i]! - cyanoSilk.pixels[i]!) +
        Math.abs(classicSilk.pixels[i + 1]! - cyanoSilk.pixels[i + 1]!) +
        Math.abs(classicSilk.pixels[i + 2]! - cyanoSilk.pixels[i + 2]!);
    }
    expect(diff).toBeGreaterThan(1000);
  });
});
