/**
 * Pure Render Studio stylization model and CPU G-buffer post-process engine.
 *
 * Drives the exact same 18 architectural & artistic stylization modes and 8
 * stackable post-processing controls across:
 *   - WebGL2 GPU Path Tracer (`gpuPathTracer.ts` `TONEMAP_FS`)
 *   - Native Rust `wgpu` Hardware RT (`src-tauri/src/raytrace.rs` `SHADER_POST_WGSL`)
 *   - CPU fallback / headless tests (`cpuPathTracer.ts`)
 *
 * Because every mode operates on the converged HDR radiance plus primary MRT
 * G-buffers (`gAlbedo`, `gNormDepth`), switching styles is instantaneous and
 * preserves accumulated path-traced samples.
 */

export const STYLIZATION_MODES = [
  "photoreal",
  "clay",
  "inkWash",
  "penInk",
  "noirInk",
  "cel",
  "graphite",
  "marker",
  "risograph",
  "watercolor",
  "engraving",
  "stipple",
  "charcoal",
  "woodblock",
  "silkscreen",
  "oilImpasto",
  "tiltShift",
  "solarHeatmap",
] as const;
export type StylizationMode = (typeof STYLIZATION_MODES)[number];

export const COLOR_GRADE_MODES = [
  "none",
  "archCool",
  "kodakWarm",
  "highContrastMono",
  "pastelStudio",
] as const;
export type ColorGradeMode = (typeof COLOR_GRADE_MODES)[number];

export const HATCH_PATTERN_MODES = [
  "none",
  "parallel",
  "crossHatch",
  "contour",
  "stipple",
] as const;
export type HatchPatternMode = (typeof HATCH_PATTERN_MODES)[number];

export const PRINT_PALETTE_MODES = [
  "classic",
  "bauhaus",
  "cyanotype",
  "ochre",
  "terracottaTeal",
] as const;
export type PrintPaletteMode = (typeof PRINT_PALETTE_MODES)[number];

export interface PrintPaletteColors {
  readonly dark: readonly [number, number, number];
  readonly mid: readonly [number, number, number];
  readonly highlight: readonly [number, number, number];
  readonly paper: readonly [number, number, number];
  readonly swatches: readonly [string, string, string];
}

export const PRINT_PALETTE_COLORS: Record<PrintPaletteMode, PrintPaletteColors> = {
  classic: {
    dark: [0.05, 0.09, 0.17],
    mid: [0.82, 0.24, 0.17],
    highlight: [0.93, 0.69, 0.24],
    paper: [0.97, 0.94, 0.86],
    swatches: ["#0d172b", "#d13d2b", "#edaf3d"],
  },
  bauhaus: {
    dark: [0.08, 0.09, 0.11],
    mid: [0.82, 0.16, 0.18],
    highlight: [0.14, 0.36, 0.72],
    paper: [0.95, 0.84, 0.24],
    swatches: ["#14171c", "#d1292e", "#245cb8"],
  },
  cyanotype: {
    dark: [0.04, 0.11, 0.27],
    mid: [0.11, 0.30, 0.58],
    highlight: [0.38, 0.60, 0.80],
    paper: [0.94, 0.97, 0.99],
    swatches: ["#0a1c45", "#1c4d94", "#6199cc"],
  },
  ochre: {
    dark: [0.18, 0.10, 0.06],
    mid: [0.58, 0.26, 0.12],
    highlight: [0.86, 0.64, 0.24],
    paper: [0.98, 0.95, 0.86],
    swatches: ["#2e1a0f", "#94421f", "#dba33d"],
  },
  terracottaTeal: {
    dark: [0.06, 0.22, 0.28],
    mid: [0.78, 0.32, 0.20],
    highlight: [0.22, 0.58, 0.56],
    paper: [0.96, 0.93, 0.87],
    swatches: ["#0f3847", "#c75233", "#38948f"],
  },
};

export interface RenderStylizationState {
  readonly mode: StylizationMode;
  readonly outlineStrength: number;
  readonly paperGrain: number;
  readonly depthMist: number;
  readonly colorGrade: ColorGradeMode;
  readonly shadowCut: number;
  readonly hatchPattern: HatchPatternMode;
  readonly chromaticAberration: number;
  readonly parallaxStrength: number;
  readonly parallaxOffsetX: number;
  readonly parallaxOffsetY: number;
  readonly styleBlend: number;
  readonly printPalette: PrintPaletteMode;
}

export const DEFAULT_STYLIZATION_STATE: RenderStylizationState = {
  mode: "photoreal",
  outlineStrength: 0,
  paperGrain: 0,
  depthMist: 0,
  colorGrade: "none",
  shadowCut: 0.46,
  hatchPattern: "none",
  chromaticAberration: 0,
  parallaxStrength: 0,
  parallaxOffsetX: 0,
  parallaxOffsetY: 0,
  styleBlend: 1,
  printPalette: "classic",
};

export const STYLIZATION_SWATCHES: Record<StylizationMode, readonly [string, string, string]> = {
  photoreal: ["#5f8fc7", "#c9d4e0", "#4f545c"],
  clay: ["#ebe7df", "#d4cec2", "#9e9688"],
  inkWash: ["#f2ece0", "#9aa9b2", "#2b2520"],
  penInk: ["#f7f4ea", "#d8d3c8", "#181b21"],
  noirInk: ["#faf9f5", "#1c1d21", "#050507"],
  cel: ["#4da8da", "#f4a261", "#1f2933"],
  graphite: ["#efeee8", "#a8a69e", "#2d2c28"],
  marker: ["#f7e8d0", "#6ca0c4", "#3d4654"],
  risograph: ["#f5f0e3", "#dc5945", "#125770"],
  watercolor: ["#f6f0e4", "#6b9fc4", "#464c82"],
  engraving: ["#f5f0e3", "#8b8374", "#1b1815"],
  stipple: ["#f8f6f0", "#9c9890", "#141418"],
  charcoal: ["#f7f4ec", "#968c7d", "#141312"],
  woodblock: ["#d24f38", "#d9ac56", "#1d365c"],
  silkscreen: ["#eeaf3d", "#d1402b", "#0f1a2e"],
  oilImpasto: ["#e8a848", "#3d7a9e", "#2d2a3d"],
  tiltShift: ["#7cc4e8", "#e89454", "#3d6b52"],
  solarHeatmap: ["#fff4b8", "#24c2c7", "#141145"],
};

export const STYLIZATION_RECIPE_IDS = [
  "competition",
  "noirGraphic",
  "watercolorConcept",
  "midCenturyPoster",
  "daylightAudit",
] as const;
export type StylizationRecipeId = (typeof STYLIZATION_RECIPE_IDS)[number];

export const STYLIZATION_RECIPES: Record<StylizationRecipeId, Partial<RenderStylizationState>> = {
  competition: {
    mode: "clay",
    outlineStrength: 0.35,
    paperGrain: 0.12,
    depthMist: 0.25,
    colorGrade: "archCool",
    hatchPattern: "none",
    styleBlend: 0.9,
  },
  noirGraphic: {
    mode: "noirInk",
    shadowCut: 0.44,
    outlineStrength: 0.55,
    paperGrain: 0.18,
    colorGrade: "highContrastMono",
    hatchPattern: "crossHatch",
    styleBlend: 1,
  },
  watercolorConcept: {
    mode: "watercolor",
    outlineStrength: 0.28,
    paperGrain: 0.32,
    depthMist: 0.18,
    colorGrade: "pastelStudio",
    hatchPattern: "none",
    styleBlend: 0.85,
  },
  midCenturyPoster: {
    mode: "silkscreen",
    printPalette: "terracottaTeal",
    shadowCut: 0.46,
    outlineStrength: 0.2,
    paperGrain: 0.22,
    colorGrade: "kodakWarm",
    styleBlend: 0.95,
  },
  daylightAudit: {
    mode: "solarHeatmap",
    outlineStrength: 0.4,
    paperGrain: 0,
    depthMist: 0,
    colorGrade: "none",
    hatchPattern: "none",
    styleBlend: 0.9,
  },
};

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const clamp01 = (v: number): number => clamp(v, 0, 1);

export function stylizationModeIndex(mode: StylizationMode | undefined): number {
  switch (mode) {
    case "clay":
      return 1;
    case "inkWash":
      return 2;
    case "penInk":
      return 3;
    case "noirInk":
      return 4;
    case "cel":
      return 5;
    case "graphite":
      return 6;
    case "marker":
      return 7;
    case "risograph":
      return 8;
    case "watercolor":
      return 9;
    case "engraving":
      return 10;
    case "stipple":
      return 11;
    case "charcoal":
      return 12;
    case "woodblock":
      return 13;
    case "silkscreen":
      return 14;
    case "oilImpasto":
      return 15;
    case "tiltShift":
      return 16;
    case "solarHeatmap":
      return 17;
    case "photoreal":
    default:
      return 0;
  }
}

export function colorGradeIndex(grade: ColorGradeMode | undefined): number {
  switch (grade) {
    case "archCool":
      return 1;
    case "kodakWarm":
      return 2;
    case "highContrastMono":
      return 3;
    case "pastelStudio":
      return 4;
    case "none":
    default:
      return 0;
  }
}

export function hatchPatternIndex(pattern: HatchPatternMode | undefined): number {
  switch (pattern) {
    case "parallel":
      return 1;
    case "crossHatch":
      return 2;
    case "contour":
      return 3;
    case "stipple":
      return 4;
    case "none":
    default:
      return 0;
  }
}

export function printPaletteIndex(palette: PrintPaletteMode | undefined): number {
  switch (palette) {
    case "bauhaus":
      return 1;
    case "cyanotype":
      return 2;
    case "ochre":
      return 3;
    case "terracottaTeal":
      return 4;
    case "classic":
    default:
      return 0;
  }
}

export function printPaletteByIndex(idx: number): PrintPaletteColors {
  switch (idx) {
    case 1:
      return PRINT_PALETTE_COLORS.bauhaus;
    case 2:
      return PRINT_PALETTE_COLORS.cyanotype;
    case 3:
      return PRINT_PALETTE_COLORS.ochre;
    case 4:
      return PRINT_PALETTE_COLORS.terracottaTeal;
    default:
      return PRINT_PALETTE_COLORS.classic;
  }
}

export function isStylizationActive(state: RenderStylizationState | undefined): boolean {
  if (!state) return false;
  return (
    state.mode !== "photoreal" ||
    state.outlineStrength > 0.001 ||
    state.paperGrain > 0.001 ||
    state.depthMist > 0.001 ||
    state.colorGrade !== "none" ||
    Math.abs((state.shadowCut ?? 0.46) - 0.46) > 0.005 ||
    (state.hatchPattern ?? "none") !== "none" ||
    (state.chromaticAberration ?? 0) > 0.001 ||
    (state.parallaxStrength ?? 0) > 0.001 ||
    (state.printPalette ?? "classic") !== "classic" ||
    Math.abs((state.styleBlend ?? 1) - 1) > 0.005
  );
}

export function normalizeStylizationState(
  patch?: Partial<RenderStylizationState>,
  base: RenderStylizationState = DEFAULT_STYLIZATION_STATE,
): RenderStylizationState {
  if (!patch) return { ...base };
  const mode =
    patch.mode && (STYLIZATION_MODES as readonly string[]).includes(patch.mode)
      ? patch.mode
      : base.mode;
  const colorGrade =
    patch.colorGrade && (COLOR_GRADE_MODES as readonly string[]).includes(patch.colorGrade)
      ? patch.colorGrade
      : base.colorGrade;
  const hatchPattern =
    patch.hatchPattern && (HATCH_PATTERN_MODES as readonly string[]).includes(patch.hatchPattern)
      ? patch.hatchPattern
      : base.hatchPattern;
  const printPalette =
    patch.printPalette && (PRINT_PALETTE_MODES as readonly string[]).includes(patch.printPalette)
      ? patch.printPalette
      : base.printPalette ?? "classic";
  return {
    mode,
    outlineStrength: clamp01(
      Number.isFinite(patch.outlineStrength) ? (patch.outlineStrength as number) : base.outlineStrength,
    ),
    paperGrain: clamp01(
      Number.isFinite(patch.paperGrain) ? (patch.paperGrain as number) : base.paperGrain,
    ),
    depthMist: clamp01(
      Number.isFinite(patch.depthMist) ? (patch.depthMist as number) : base.depthMist,
    ),
    colorGrade,
    shadowCut: clamp(
      Number.isFinite(patch.shadowCut) ? (patch.shadowCut as number) : base.shadowCut,
      0.05,
      0.95,
    ),
    hatchPattern,
    chromaticAberration: clamp01(
      Number.isFinite(patch.chromaticAberration)
        ? (patch.chromaticAberration as number)
        : base.chromaticAberration,
    ),
    parallaxStrength: clamp01(
      Number.isFinite(patch.parallaxStrength) ? (patch.parallaxStrength as number) : base.parallaxStrength,
    ),
    parallaxOffsetX: clamp(
      Number.isFinite(patch.parallaxOffsetX) ? (patch.parallaxOffsetX as number) : base.parallaxOffsetX,
      -1,
      1,
    ),
    parallaxOffsetY: clamp(
      Number.isFinite(patch.parallaxOffsetY) ? (patch.parallaxOffsetY as number) : base.parallaxOffsetY,
      -1,
      1,
    ),
    styleBlend: clamp01(
      Number.isFinite(patch.styleBlend) ? (patch.styleBlend as number) : (base.styleBlend ?? 1),
    ),
    printPalette,
  };
}

function mix1(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function hash21(px: number, py: number): number {
  const n = Math.sin(px * 127.1 + py * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash21(ix, iy);
  const b = hash21(ix + 1, iy);
  const c = hash21(ix, iy + 1);
  const d = hash21(ix + 1, iy + 1);
  return mix1(mix1(a, b, ux), mix1(c, d, ux), uy);
}

function linearToSrgb1(c: number): number {
  const x = clamp01(c);
  return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

function applyColorGradeCpu(
  r: number,
  g: number,
  b: number,
  gradeIdx: number,
): [number, number, number] {
  if (gradeIdx === 1) {
    // Arch Cool Minimal
    const l = r * 0.2126 + g * 0.7152 + b * 0.0722;
    return [
      clamp01(mix1(l, r, 0.84) * 0.96),
      clamp01(mix1(l, g, 0.84) * 0.99),
      clamp01(mix1(l, b, 0.84) * 1.05 + 0.02),
    ];
  }
  if (gradeIdx === 2) {
    // Kodak Warm
    return [
      clamp01(Math.pow(clamp01(r), 0.95) * 1.06 + 0.015),
      clamp01(Math.pow(clamp01(g), 0.98) * 1.01 + 0.005),
      clamp01(Math.pow(clamp01(b), 1.05) * 0.91),
    ];
  }
  if (gradeIdx === 3) {
    // High-Contrast Mono
    const l = r * 0.2126 + g * 0.7152 + b * 0.0722;
    const c = clamp01((l - 0.5) * 1.32 + 0.5);
    return [c, c, c];
  }
  if (gradeIdx === 4) {
    // Pastel Studio
    const l = r * 0.2126 + g * 0.7152 + b * 0.0722;
    return [
      clamp01(mix1(l, r, 0.65) * 0.88 + 0.11),
      clamp01(mix1(l, g, 0.65) * 0.87 + 0.11),
      clamp01(mix1(l, b, 0.65) * 0.88 + 0.12),
    ];
  }
  return [clamp01(r), clamp01(g), clamp01(b)];
}

function solarRampCpu(t: number): [number, number, number] {
  const x = clamp01(t);
  if (x < 0.2) {
    const k = x / 0.2;
    return [mix1(0.08, 0.14, k), mix1(0.06, 0.26, k), mix1(0.28, 0.62, k)];
  }
  if (x < 0.42) {
    const k = (x - 0.2) / 0.22;
    return [mix1(0.14, 0.12, k), mix1(0.26, 0.74, k), mix1(0.62, 0.76, k)];
  }
  if (x < 0.64) {
    const k = (x - 0.42) / 0.22;
    return [mix1(0.12, 0.58, k), mix1(0.74, 0.86, k), mix1(0.76, 0.30, k)];
  }
  if (x < 0.84) {
    const k = (x - 0.64) / 0.2;
    return [mix1(0.58, 0.96, k), mix1(0.86, 0.48, k), mix1(0.30, 0.12, k)];
  }
  const k = (x - 0.84) / 0.16;
  return [mix1(0.96, 1.0, k), mix1(0.48, 0.96, k), mix1(0.12, 0.74, k)];
}

function applyHatchOverlayCpu(
  sr: number,
  sg: number,
  sb: number,
  px: number,
  py: number,
  nx: number,
  ny: number,
  luma: number,
  shadowCut: number,
  pattern: number,
  darkBg: boolean,
): [number, number, number] {
  if (pattern <= 0) return [sr, sg, sb];
  const inkR = darkBg ? 0.92 : 0.08;
  const inkG = darkBg ? 0.90 : 0.08;
  const inkB = darkBg ? 0.86 : 0.10;
  let mask = 0;
  const dark = clamp01(1 - luma / Math.max(0.2, shadowCut + 0.36));
  if (pattern === 1) {
    const s = Math.abs(Math.sin((px + py) * 0.62));
    if (luma < shadowCut + 0.30) mask = smoothstep(0.68, 0.92, s) * dark * 0.82;
  } else if (pattern === 2) {
    const s1 = Math.abs(Math.sin((px + py) * 0.60));
    const s2 = Math.abs(Math.sin((px - py) * 0.60));
    if (luma < shadowCut + 0.32) mask = Math.max(mask, smoothstep(0.66, 0.90, s1) * dark * 0.78);
    if (luma < shadowCut + 0.06) mask = Math.max(mask, smoothstep(0.68, 0.92, s2) * clamp01(1 - luma / Math.max(0.12, shadowCut + 0.06)) * 0.88);
  } else if (pattern === 3) {
    const ang = Math.atan2(ny, nx) + 0.72;
    const coord = px * Math.cos(ang) + py * Math.sin(ang);
    const s1 = Math.abs(Math.sin(coord * 0.72));
    const s2 = Math.abs(Math.sin((-px * Math.sin(ang) + py * Math.cos(ang)) * 0.68));
    if (luma < shadowCut + 0.30) mask = Math.max(mask, smoothstep(0.62, 0.88, s1) * dark * 0.85);
    if (luma < shadowCut + 0.02) mask = Math.max(mask, smoothstep(0.68, 0.92, s2) * clamp01(1 - luma / Math.max(0.12, shadowCut + 0.02)) * 0.88);
  } else if (pattern === 4) {
    const gx = Math.floor(px / 4);
    const gy = Math.floor(py / 4);
    const fx = (px - gx * 4) / 4 - 0.5;
    const fy = (py - gy * 4) / 4 - 0.5;
    const jx = (hash21(gx, gy) - 0.5) * 0.45;
    const jy = (hash21(gy + 17.3, gx + 9.1) - 0.5) * 0.45;
    const dist = Math.hypot(fx - jx, fy - jy);
    if (dist < dark * 0.48 && dark > 0.08) mask = 0.86;
  }
  return [mix1(sr, inkR, mask), mix1(sg, inkG, mask), mix1(sb, inkB, mask)];
}

/**
 * Apply the 18-mode G-buffer stylization + 8 stackable controls in-place on
 * an RGBA8 output frame (`pixels`), reading linear HDR irradiance (`hdrRgb`)
 * and primary G-buffers (`gAlbedo`, `gNormDepth`).
 */
export function applyCpuStylizationFrame(opts: {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8ClampedArray;
  readonly hdrRgb: Float32Array;
  readonly gAlbedo: Float32Array;
  readonly gNormDepth: Float32Array;
  readonly exposure: number;
  readonly skyHorizon: readonly [number, number, number];
  readonly stylization: RenderStylizationState;
}): void {
  const { width, height, pixels, hdrRgb, gAlbedo, gNormDepth, exposure, skyHorizon, stylization } = opts;
  const modeIdx = stylizationModeIndex(stylization.mode);
  const gradeIdx = colorGradeIndex(stylization.colorGrade);
  const outlineStrength = clamp01(stylization.outlineStrength);
  const paperGrain = clamp01(stylization.paperGrain);
  const depthMist = clamp01(stylization.depthMist);
  const shadowCut = clamp(Number.isFinite(stylization.shadowCut) ? stylization.shadowCut : 0.46, 0.05, 0.95);
  const hatchIdx = hatchPatternIndex(stylization.hatchPattern);
  const styleBlend = clamp01(Number.isFinite(stylization.styleBlend) ? stylization.styleBlend : 1);
  const pal = printPaletteByIndex(printPaletteIndex(stylization.printPalette));
  const chromaticAb = clamp01(Number.isFinite(stylization.chromaticAberration) ? stylization.chromaticAberration : 0);
  const parallaxStrength = clamp01(Number.isFinite(stylization.parallaxStrength) ? stylization.parallaxStrength : 0);
  let pOffX = clamp(Number.isFinite(stylization.parallaxOffsetX) ? stylization.parallaxOffsetX : 0, -1, 1);
  let pOffY = clamp(Number.isFinite(stylization.parallaxOffsetY) ? stylization.parallaxOffsetY : 0, -1, 1);
  if (parallaxStrength > 0.001 && Math.hypot(pOffX, pOffY) < 0.001) {
    pOffX = 0.72;
    pOffY = -0.24;
  }
  const exp = Math.max(0.05, exposure);

  // Snapshot original pixels so spatial warps and blurs never read overwritten output.
  const srcPixels = new Uint8ClampedArray(pixels);

  const horizonR = linearToSrgb1(skyHorizon[0] * exp);
  const horizonG = linearToSrgb1(skyHorizon[1] * exp);
  const horizonB = linearToSrgb1(skyHorizon[2] * exp);

  const pxAtUv = (u: number, v: number): [number, number] => [
    Math.max(0, Math.min(width - 1, Math.round(clamp01(u) * Math.max(1, width - 1)))),
    Math.max(0, Math.min(height - 1, Math.round(clamp01(v) * Math.max(1, height - 1)))),
  ];

  const sampleSrcSrgb = (u: number, v: number): [number, number, number] => {
    const [sx, sy] = pxAtUv(u, v);
    const pi = (sy * width + sx) * 4;
    return [(srcPixels[pi] ?? 0) / 255, (srcPixels[pi + 1] ?? 0) / 255, (srcPixels[pi + 2] ?? 0) / 255];
  };

  const sampleHdrRgb = (u: number, v: number): [number, number, number] => {
    const [sx, sy] = pxAtUv(u, v);
    const hi = (sy * width + sx) * 3;
    return [
      Math.max(0, hdrRgb[hi] ?? 0) * exp,
      Math.max(0, hdrRgb[hi + 1] ?? 0) * exp,
      Math.max(0, hdrRgb[hi + 2] ?? 0) * exp,
    ];
  };

  const kuwaharaCpu = (cx: number, cy: number): [number, number, number] => {
    let bestVar = 1e9;
    let bestR = 0;
    let bestG = 0;
    let bestB = 0;
    const ranges: readonly [number, number, number, number][] = [
      [-2, 0, -2, 0],
      [0, 2, -2, 0],
      [-2, 0, 0, 2],
      [0, 2, 0, 2],
    ];
    for (const [x0, x1, y0, y1] of ranges) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumL = 0;
      let sumL2 = 0;
      let count = 0;
      for (let dy = y0; dy <= y1; dy++) {
        const sy = Math.max(0, Math.min(height - 1, cy + dy));
        for (let dx = x0; dx <= x1; dx++) {
          const sx = Math.max(0, Math.min(width - 1, cx + dx));
          const pi = (sy * width + sx) * 4;
          const r = (srcPixels[pi] ?? 0) / 255;
          const g = (srcPixels[pi + 1] ?? 0) / 255;
          const b = (srcPixels[pi + 2] ?? 0) / 255;
          const l = r * 0.2126 + g * 0.7152 + b * 0.0722;
          sumR += r;
          sumG += g;
          sumB += b;
          sumL += l;
          sumL2 += l * l;
          count++;
        }
      }
      const inv = 1 / Math.max(1, count);
      const meanL = sumL * inv;
      const variance = Math.max(0, sumL2 * inv - meanL * meanL);
      if (variance < bestVar) {
        bestVar = variance;
        bestR = sumR * inv;
        bestG = sumG * inv;
        bestB = sumB * inv;
      }
    }
    return [bestR, bestG, bestB];
  };

  const sampleEdge = (x: number, y: number, cNx: number, cNy: number, cNz: number, cD: number, cHit: number): number => {
    let maxDiffN = 0;
    let maxDiffD = 0;
    let sil = 0;
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const;
    for (const [dx, dy] of dirs) {
      const nx = Math.max(0, Math.min(width - 1, x + dx));
      const ny = Math.max(0, Math.min(height - 1, y + dy));
      const ni = (ny * width + nx) * 4;
      const nHit = gAlbedo[ni + 3] ?? 0;
      if (Math.abs(nHit - cHit) > 0.5) {
        sil = 1;
        continue;
      }
      if (cHit < 0.5) continue;
      const dn =
        Math.abs((gNormDepth[ni] ?? 0) - cNx) +
        Math.abs((gNormDepth[ni + 1] ?? 0) - cNy) +
        Math.abs((gNormDepth[ni + 2] ?? 0) - cNz);
      if (dn > maxDiffN) maxDiffN = dn;
      const dd = Math.abs((gNormDepth[ni + 3] ?? cD) - cD) / Math.max(0.05, cD);
      if (dd > maxDiffD) maxDiffD = dd;
    }
    const eN = smoothstep(0.28, 0.72, maxDiffN);
    const eD = smoothstep(0.06, 0.22, maxDiffD);
    return clamp01(Math.max(sil, eN, eD));
  };

  const needEdge = modeIdx >= 2 || outlineStrength > 0.001 || chromaticAb > 0.001;

  for (let py = 0; py < height; py++) {
    const v = py / Math.max(1, height - 1);
    for (let px = 0; px < width; px++) {
      const u = px / Math.max(1, width - 1);
      const pi = (py * width + px) * 4;

      // Pre-warp 1: 2.5D Depth Parallax
      let su = u;
      let sv = v;
      if (parallaxStrength > 0.001) {
        const maxShiftX = pOffX * parallaxStrength * 0.032;
        const maxShiftY = pOffY * parallaxStrength * 0.032;
        let bestNear = 0;
        const steps = [0.25, 0.5, 0.75, 1.0];
        for (const s of steps) {
          const [qx, qy] = pxAtUv(u - maxShiftX * (s - 0.35), v - maxShiftY * (s - 0.35));
          const qi = (qy * width + qx) * 4;
          const qHit = gAlbedo[qi + 3] ?? 0;
          const qD = Math.max(0, gNormDepth[qi + 3] ?? 1e4);
          const nearFactor = qHit > 0.5 ? 1 / (1 + qD * 0.08) : 0;
          if (nearFactor > bestNear) bestNear = nearFactor;
        }
        su = clamp01(u - maxShiftX * (bestNear - 0.32));
        sv = clamp01(v - maxShiftY * (bestNear - 0.32));
      }

      const [sx, sy] = pxAtUv(su, sv);
      const gi = (sy * width + sx) * 4;

      // Pre-warp 2: Radial Chromatic Aberration
      let sr: number;
      let sg: number;
      let sb: number;
      let hR: number;
      let hG: number;
      let hB: number;
      if (chromaticAb > 0.001) {
        const rx = su - 0.5;
        const ry = sv - 0.5;
        const r2 = rx * rx + ry * ry;
        const caX = rx * (0.010 + 0.036 * r2) * chromaticAb;
        const caY = ry * (0.010 + 0.036 * r2) * chromaticAb;
        [sr] = sampleSrcSrgb(su + caX, sv + caY);
        [, sg] = sampleSrcSrgb(su, sv);
        [, , sb] = sampleSrcSrgb(su - caX, sv - caY);
        [hR] = sampleHdrRgb(su + caX, sv + caY);
        [, hG] = sampleHdrRgb(su, sv);
        [, , hB] = sampleHdrRgb(su - caX, sv - caY);
      } else {
        [sr, sg, sb] = sampleSrcSrgb(su, sv);
        [hR, hG, hB] = sampleHdrRgb(su, sv);
      }

      const baseSr = sr;
      const baseSg = sg;
      const baseSb = sb;

      const hit = gAlbedo[gi + 3] ?? 0;
      const cAlbR = Math.max(0.05, clamp01(gAlbedo[gi] ?? 0.7));
      const cAlbG = Math.max(0.05, clamp01(gAlbedo[gi + 1] ?? 0.7));
      const cAlbB = Math.max(0.05, clamp01(gAlbedo[gi + 2] ?? 0.7));
      const cNx = gNormDepth[gi] ?? 0;
      const cNy = gNormDepth[gi + 1] ?? 0;
      const cNz = gNormDepth[gi + 2] ?? 1;
      const cD = Math.max(0, gNormDepth[gi + 3] ?? 1e4);

      const irrR = hR / cAlbR;
      const irrG = hG / cAlbG;
      const irrB = hB / cAlbB;
      const irrLuma = irrR * 0.2126 + irrG * 0.7152 + irrB * 0.0722;
      const luma = sr * 0.2126 + sg * 0.7152 + sb * 0.0722;
      const edge = needEdge ? sampleEdge(sx, sy, cNx, cNy, cNz, cD, hit) : 0;

      if (modeIdx === 1) {
        // Clay Maquette
        if (hit > 0.5) {
          const cr = linearToSrgb1((irrR * 0.84) / (1 + irrR * 0.35));
          const cg = linearToSrgb1((irrG * 0.81) / (1 + irrG * 0.35));
          const cb = linearToSrgb1((irrB * 0.76) / (1 + irrB * 0.35));
          const cl = cr * 0.2126 + cg * 0.7152 + cb * 0.0722;
          sr = mix1(cr, cl, 0.2);
          sg = mix1(cg, cl, 0.2);
          sb = mix1(cb, cl, 0.2);
        } else {
          sr = mix1(0.88, 0.78, v);
          sg = mix1(0.90, 0.81, v);
          sb = mix1(0.93, 0.85, v);
        }
      } else if (modeIdx === 2) {
        // Ink & Wash
        const gran = valueNoise(px * 0.045, py * 0.045) * 0.14 - 0.07;
        const tooth = valueNoise(px * 0.28, py * 0.28) * 0.08 - 0.04;
        if (hit > 0.5) {
          sr = mix1(luma, sr, 0.62) * (0.98 + gran + tooth) + 0.04;
          sg = mix1(luma, sg, 0.62) * (0.96 + gran + tooth) + 0.03;
          sb = mix1(luma, sb, 0.62) * (0.91 + gran + tooth) + 0.01;
          sr = mix1(sr, 0.15, edge * 0.85);
          sg = mix1(sg, 0.12, edge * 0.85);
          sb = mix1(sb, 0.10, edge * 0.85);
        } else {
          sr = mix1(0.95, 0.87, v) + gran * 0.4 + tooth * 0.4;
          sg = mix1(0.93, 0.87, v) + gran * 0.4 + tooth * 0.4;
          sb = mix1(0.88, 0.89, v) + gran * 0.4 + tooth * 0.4;
        }
      } else if (modeIdx === 3) {
        // Pen & Ink
        const h1 = Math.sin((px + py) * 0.9) > 0.55 ? 0.14 : 0;
        const shadowTone = hit > 0.5 ? (luma < 0.35 ? 0.24 + h1 : luma < 0.62 ? 0.08 : 0) : 0;
        sr = 0.97 - shadowTone;
        sg = 0.96 - shadowTone;
        sb = 0.92 - shadowTone * 0.95;
        sr = mix1(sr, 0.09, edge * 0.95);
        sg = mix1(sg, 0.10, edge * 0.95);
        sb = mix1(sb, 0.12, edge * 0.95);
      } else if (modeIdx === 4) {
        // Noir Ink (harsh binary black-and-white graphic-novel shadow cut driven by shadowCut)
        if (hit > 0.5) {
          const shadowSig = mix1(luma, clamp01(irrLuma * 0.52), 0.45);
          const cutLo = clamp(shadowCut - 0.009, 0.02, 0.96);
          const cutHi = clamp(shadowCut + 0.009, 0.04, 0.98);
          const litMask = smoothstep(cutLo, cutHi, shadowSig);
          let tone = mix1(0.02, 0.98, litMask);
          if (litMask > 0.5) {
            const inkMask = smoothstep(0.24, 0.34, edge);
            tone = mix1(tone, 0.02, inkMask);
          } else {
            const reliefMask = smoothstep(0.55, 0.66, edge);
            tone = mix1(tone, 0.94, reliefMask);
          }
          sr = tone;
          sg = tone * 0.995;
          sb = tone * 0.985;
        } else {
          const skyInk = smoothstep(0.24, 0.36, edge);
          sr = mix1(0.98, 0.02, skyInk);
          sg = mix1(0.975, 0.02, skyInk);
          sb = mix1(0.96, 0.03, skyInk);
        }
      } else if (modeIdx === 5) {
        // Cel / Ligne Claire
        if (hit > 0.5) {
          const band = Math.max(0.22, Math.floor(clamp01(irrLuma * 0.55) * 4 + 0.35) / 4);
          sr = linearToSrgb1(cAlbR * band * 1.18);
          sg = linearToSrgb1(cAlbG * band * 1.18);
          sb = linearToSrgb1(cAlbB * band * 1.18);
          const cl = sr * 0.2126 + sg * 0.7152 + sb * 0.0722;
          sr = mix1(cl, sr, 1.18);
          sg = mix1(cl, sg, 1.18);
          sb = mix1(cl, sb, 1.18);
          sr = mix1(sr, 0.10, edge * 0.9);
          sg = mix1(sg, 0.11, edge * 0.9);
          sb = mix1(sb, 0.14, edge * 0.9);
        }
      } else if (modeIdx === 6) {
        // Graphite Cross-Hatch
        const tooth = valueNoise(px * 0.4, py * 0.4) * 0.09 - 0.045;
        if (hit > 0.5) {
          const ink1 = smoothstep(0.42, 0.72, Math.abs(Math.sin((px * 0.72 + py * 0.72) * 0.75)));
          const ink2 = smoothstep(0.45, 0.75, Math.abs(Math.sin((px * 0.72 - py * 0.72) * 0.75)));
          let shade = 0.94 + tooth - (1 - clamp01(luma)) * 0.36;
          if (luma < 0.65) shade -= (1 - luma / 0.65) * ink1 * 0.28;
          if (luma < 0.38) shade -= (1 - luma / 0.38) * ink2 * 0.32;
          shade = mix1(shade, 0.14, edge * 0.85);
          sr = shade;
          sg = shade * 0.99;
          sb = shade * 0.96;
        } else {
          const sky = mix1(0.95, 0.86, v) + tooth * 0.5;
          sr = sky;
          sg = sky * 0.99;
          sb = sky * 0.96;
        }
      } else if (modeIdx === 7) {
        // Copic Marker
        if (hit > 0.5) {
          const q = Math.floor(clamp01(luma) * 5 + 0.3) / 5;
          const warm = smoothstep(0.55, 0.9, q);
          const cool = 1 - smoothstep(0.15, 0.5, q);
          sr = mix1(luma, sr, 0.78) * (0.94 + q * 0.18) * (1 + warm * 0.05 - cool * 0.12);
          sg = mix1(luma, sg, 0.78) * (0.94 + q * 0.18) * (1 - cool * 0.06);
          sb = mix1(luma, sb, 0.78) * (0.94 + q * 0.18) * (1 - warm * 0.06 + cool * 0.08);
          sr = mix1(sr, 0.14, edge * 0.88);
          sg = mix1(sg, 0.15, edge * 0.88);
          sb = mix1(sb, 0.19, edge * 0.88);
        } else {
          sr = mix1(0.96, 0.87, v);
          sg = mix1(0.91, 0.89, v);
          sb = mix1(0.84, 0.92, v);
        }
      } else if (modeIdx === 8) {
        // Risograph 2-Color Halftone (staggered custom palette screens)
        const cellX = ((px % 6) + 0.5) / 6 - 0.5;
        const cellY = ((py % 6) + 0.5) / 6 - 0.5;
        const dist = Math.hypot(cellX, cellY);
        const cCellX = (((px + 3) % 6) + 0.5) / 6 - 0.5;
        const cCellY = (((py + 2) % 6) + 0.5) / 6 - 0.5;
        const cDist = Math.hypot(cCellX, cCellY);
        const dark = 1 - clamp01(luma);
        const inkA = hit > 0.5 ? (dist < dark * 0.62 ? 0.92 : 0) : 0;
        const inkB = hit > 0.5 ? (cDist < smoothstep(0.10, 0.85, dark) * 0.58 ? 0.88 : 0) : 0;
        const useClassicRiso = printPaletteIndex(stylization.printPalette) === 0;
        const colPaper = useClassicRiso ? ([0.96, 0.94, 0.89] as const) : pal.paper;
        const colB = useClassicRiso ? ([0.89, 0.34, 0.24] as const) : pal.mid;
        const colA = useClassicRiso ? ([0.07, 0.34, 0.44] as const) : pal.dark;
        sr = colPaper[0];
        sg = colPaper[1];
        sb = colPaper[2];
        sr = mix1(sr, colB[0], inkB);
        sg = mix1(sg, colB[1], inkB);
        sb = mix1(sb, colB[2], inkB);
        const aMix = Math.min(1, inkA + edge * 0.9);
        sr = mix1(sr, colA[0], aMix);
        sg = mix1(sg, colA[1], aMix);
        sb = mix1(sb, colA[2], aMix);
      } else if (modeIdx === 9) {
        // True Watercolor (Kuwahara brush wash + wet-edge pigment rims + ultramarine shadows)
        const bloom = valueNoise(px * 0.025, py * 0.025) * 0.16 - 0.08;
        const tooth = valueNoise(px * 0.24, py * 0.24) * 0.09 - 0.045;
        if (hit > 0.5) {
          const [kr, kg, kb] = kuwaharaCpu(sx, sy);
          const kl = kr * 0.2126 + kg * 0.7152 + kb * 0.0722;
          const paperR = 0.98;
          const paperG = 0.955;
          const paperB = 0.90;
          const washLift = smoothstep(0.76, 0.98, kl);
          const coolShadow = 1 - smoothstep(0.06, 0.42, kl);
          let wr = mix1(kl, kr, 1.32) * (1 + bloom * 0.7 + tooth);
          let wg = mix1(kl, kg, 1.32) * (1 + bloom * 0.7 + tooth);
          let wb = mix1(kl, kb, 1.32) * (1 + bloom * 0.7 + tooth);
          // Cool ultramarine pigment shift in shadows
          wr = mix1(wr, wr * 0.72 + 0.08, coolShadow * 0.65);
          wg = mix1(wg, wg * 0.76 + 0.10, coolShadow * 0.65);
          wb = mix1(wb, wb * 0.96 + 0.24, coolShadow * 0.65);
          // Lift bright areas to cotton paper
          wr = mix1(wr, paperR, washLift * 0.82);
          wg = mix1(wg, paperG, washLift * 0.82);
          wb = mix1(wb, paperB, washLift * 0.82);
          // Wet-edge pigment backrun pooling rim
          const rim = smoothstep(0.18, 0.72, edge) * 0.48;
          sr = wr * (1 - rim) + wr * 0.42 * rim;
          sg = wg * (1 - rim) + wg * 0.40 * rim;
          sb = wb * (1 - rim) + Math.min(1, wb * 0.56 + 0.06) * rim;
        } else {
          const skyBloom = valueNoise(px * 0.018 + 7.1, py * 0.018) * 0.12;
          sr = mix1(0.97, 0.76, v) + (bloom * 0.45 + tooth * 0.35);
          sg = mix1(0.95, 0.84, v) + (bloom * 0.40 + tooth * 0.35);
          sb = mix1(0.91, 0.93, v) + (skyBloom * 0.55 + tooth * 0.35);
        }
      } else if (modeIdx === 10) {
        // Copperplate Engraving (surface-normal-aligned burin hatching)
        const paper = valueNoise(px * 0.32, py * 0.32) * 0.04 - 0.02;
        if (hit > 0.5) {
          const ang = Math.atan2(cNy, cNx) + 0.55;
          const u1 = px * Math.cos(ang) + py * Math.sin(ang);
          const u2 = -px * Math.sin(ang) + py * Math.cos(ang);
          const line1 = smoothstep(0.55, 0.86, Math.abs(Math.sin(u1 * 0.78)));
          const line2 = smoothstep(0.58, 0.88, Math.abs(Math.sin(u2 * 0.74)));
          const line3 = smoothstep(0.62, 0.90, Math.abs(Math.sin((px * 0.7 + py * 0.7) * 0.85)));
          let ink = 0;
          if (luma < shadowCut + 0.34) ink = Math.max(ink, line1 * clamp01(1 - luma / (shadowCut + 0.34)) * 0.82);
          if (luma < shadowCut + 0.06) ink = Math.max(ink, line2 * clamp01(1 - luma / Math.max(0.12, shadowCut + 0.06)) * 0.88);
          if (luma < Math.max(0.14, shadowCut - 0.20)) ink = Math.max(ink, line3 * 0.95);
          ink = Math.max(ink, edge * 0.96);
          sr = mix1(0.96 + paper, 0.09, ink);
          sg = mix1(0.94 + paper, 0.08, ink);
          sb = mix1(0.89 + paper, 0.07, ink);
        } else {
          const skyRule = smoothstep(0.72, 0.92, Math.abs(Math.sin(py * 0.72))) * (1 - v) * 0.22;
          sr = mix1(0.97 + paper, 0.22, skyRule);
          sg = mix1(0.95 + paper, 0.21, skyRule);
          sb = mix1(0.90 + paper, 0.19, skyRule);
        }
      } else if (modeIdx === 11) {
        // Stipple Ink (jittered micro-grid dot density)
        sr = 0.975;
        sg = 0.962;
        sb = 0.935;
        if (hit > 0.5) {
          const gx = Math.floor(px / 3);
          const gy = Math.floor(py / 3);
          const fx = (px - gx * 3) / 3 - 0.5;
          const fy = (py - gy * 3) / 3 - 0.5;
          const jx = (hash21(gx * 1.7, gy * 2.3) - 0.5) * 0.55;
          const jy = (hash21(gy * 3.1 + 11.7, gx * 1.3 + 5.9) - 0.5) * 0.55;
          const dDot = Math.hypot(fx - jx, fy - jy);
          const dark = clamp01(1 - mix1(luma, clamp01(irrLuma * 0.55), 0.35));
          const dotOn = dDot < dark * 0.56 ? smoothstep(0.06, 0.22, dark) : 0;
          const ink = Math.min(1, Math.max(dotOn * 0.94, smoothstep(0.28, 0.56, edge) * 0.96));
          sr = mix1(sr, 0.06, ink);
          sg = mix1(sg, 0.06, ink);
          sb = mix1(sb, 0.08, ink);
        } else {
          const skyInk = smoothstep(0.28, 0.52, edge) * 0.9;
          sr = mix1(sr, 0.06, skyInk);
          sg = mix1(sg, 0.06, skyInk);
          sb = mix1(sb, 0.08, skyInk);
        }
      } else if (modeIdx === 12) {
        // Charcoal & White Chalk on Toned Kraft Paper
        const grain = (valueNoise(px * 0.35, py * 0.35) - 0.5) * 0.14 + (hash21(px * 0.8, py * 0.8) - 0.5) * 0.07;
        const baseR = 0.58 + grain;
        const baseG = 0.54 + grain * 0.96;
        const baseB = 0.49 + grain * 0.90;
        if (hit > 0.5) {
          const sig = mix1(luma, clamp01(irrLuma * 0.55), 0.35);
          const charMask = 1 - smoothstep(Math.max(0.06, shadowCut - 0.22), shadowCut + 0.08, sig);
          const chalkMask = smoothstep(shadowCut + 0.16, Math.min(0.98, shadowCut + 0.42), sig);
          const edgeChalk = smoothstep(0.24, 0.58, edge) * smoothstep(shadowCut - 0.04, shadowCut + 0.28, sig);
          const edgeChar = smoothstep(0.24, 0.58, edge) * (1 - edgeChalk);
          sr = mix1(baseR, 0.06, charMask * 0.94);
          sg = mix1(baseG, 0.055, charMask * 0.94);
          sb = mix1(baseB, 0.055, charMask * 0.94);
          const w = Math.min(1, chalkMask * 0.92 + edgeChalk * 0.72);
          sr = mix1(sr, 0.97, w);
          sg = mix1(sg, 0.96, w);
          sb = mix1(sb, 0.92, w);
          sr = mix1(sr, 0.05, edgeChar * 0.82);
          sg = mix1(sg, 0.045, edgeChar * 0.82);
          sb = mix1(sb, 0.045, edgeChar * 0.82);
        } else {
          sr = mix1(baseR + 0.04, baseR - 0.08, v);
          sg = mix1(baseG + 0.04, baseG - 0.08, v);
          sb = mix1(baseB + 0.05, baseB - 0.06, v);
        }
      } else if (modeIdx === 13) {
        // Woodblock / Ukiyo-e Print (5 mineral pigments + woodgrain + sumi keylines)
        const wood = (valueNoise(px * 0.025, py * 0.24) - 0.5) * 0.08;
        if (hit > 0.5) {
          const sig = clamp01(mix1(luma, clamp01(irrLuma * 0.52), 0.35));
          let pr: number;
          let pg: number;
          let pb: number;
          if (sig < 0.22) {
            pr = 0.09; pg = 0.16; pb = 0.29; // indigo
          } else if (sig < 0.42) {
            pr = 0.16; pg = 0.29; pb = 0.46; // prussian blue
          } else if (sig < 0.62) {
            pr = 0.80; pg = 0.30; pb = 0.21; // vermilion
          } else if (sig < 0.80) {
            pr = 0.86; pg = 0.67; pb = 0.34; // ochre
          } else {
            pr = 0.95; pg = 0.91; pb = 0.82; // washi cream
          }
          // Subtle tint toward original hue so sage/green trees keep organic variety
          sr = mix1(pr, cAlbR * 0.55 + pr * 0.45, 0.26) + wood;
          sg = mix1(pg, cAlbG * 0.55 + pg * 0.45, 0.26) + wood;
          sb = mix1(pb, cAlbB * 0.55 + pb * 0.45, 0.26) + wood;
          const keyline = smoothstep(0.20, 0.45, edge);
          sr = mix1(sr, 0.05, keyline * 0.96);
          sg = mix1(sg, 0.05, keyline * 0.96);
          sb = mix1(sb, 0.07, keyline * 0.96);
        } else {
          // Layered indigo-to-cream woodblock sky
          const skyBand = smoothstep(0.18, 0.55, 1 - v);
          sr = mix1(0.95, 0.17, skyBand) + wood * 0.6;
          sg = mix1(0.91, 0.30, skyBand) + wood * 0.6;
          sb = mix1(0.81, 0.48, skyBand) + wood * 0.6;
        }
      } else if (modeIdx === 14) {
        // 4-Color Silkscreen Poster (crisp binary cut driven by shadowCut + custom palette)
        if (hit > 0.5) {
          const sig = clamp01(mix1(luma, clamp01(irrLuma * 0.52), 0.42));
          const c0 = Math.max(0.06, shadowCut - 0.18);
          const c1 = shadowCut;
          const c2 = Math.min(0.94, shadowCut + 0.22);
          if (sig < c0) {
            sr = pal.dark[0]; sg = pal.dark[1]; sb = pal.dark[2];
          } else if (sig < c1) {
            sr = pal.mid[0]; sg = pal.mid[1]; sb = pal.mid[2];
          } else if (sig < c2) {
            sr = pal.highlight[0]; sg = pal.highlight[1]; sb = pal.highlight[2];
          } else {
            sr = pal.paper[0]; sg = pal.paper[1]; sb = pal.paper[2];
          }
          const line = smoothstep(0.24, 0.36, edge);
          sr = mix1(sr, pal.dark[0], line);
          sg = mix1(sg, pal.dark[1], line);
          sb = mix1(sb, pal.dark[2], line);
        } else {
          const skyCut = smoothstep(0.24, 0.36, edge);
          sr = mix1(pal.paper[0], pal.dark[0], skyCut);
          sg = mix1(pal.paper[1], pal.dark[1], skyCut);
          sb = mix1(pal.paper[2], pal.dark[2], skyCut);
        }
      } else if (modeIdx === 15) {
        // Oil Impasto / Palette Knife (Kuwahara brush wash + broken knife dabs + paint-edge relief + linen weave)
        const [kr, kg, kb] = kuwaharaCpu(sx, sy);
        const kl = kr * 0.2126 + kg * 0.7152 + kb * 0.0722;
        const b1 = valueNoise(px * 0.09 + py * 0.04, -px * 0.04 + py * 0.22);
        const b2 = valueNoise((px + 2.5) * 0.09 + (py - 2.5) * 0.04, -(px + 2.5) * 0.04 + (py - 2.5) * 0.22);
        const knifeBump = (b1 - b2) * (hit > 0.5 ? 0.28 : 0.07);
        const edgeThick = clamp((luma - kl) * 0.65, -0.09, 0.11) * (hit > 0.5 ? 1.0 : 0.2);
        const weave = (valueNoise(px * 0.65, py * 0.65) - 0.5) * 0.028;
        const impasto = knifeBump + edgeThick + weave;
        const sat = hit > 0.5 ? 1.38 : 1.16;
        sr = clamp01(mix1(kl, kr, sat) * 1.04 + impasto * 1.05);
        sg = clamp01(mix1(kl, kg, sat) * 1.01 + impasto * 0.98);
        sb = clamp01(mix1(kl, kb, sat) * 0.96 + impasto * 0.85);
      } else if (modeIdx === 16) {
        // Tilt-Shift Miniature (narrower focal band + 13-tap creamy bokeh + miniature vibrancy)
        const bandDist = Math.abs(v - 0.55);
        const blurFactor = smoothstep(0.07, 0.36, bandDist);
        const rad = blurFactor * 7.5;
        if (rad >= 0.5) {
          let br = 0;
          let bg = 0;
          let bb = 0;
          const taps: readonly [number, number][] = [
            [0, 0],
            [0.5, 0],
            [-0.5, 0],
            [0, 0.5],
            [0, -0.5],
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
            [0.7, 0.7],
            [-0.7, 0.7],
            [0.7, -0.7],
            [-0.7, -0.7],
          ];
          for (const [tx, ty] of taps) {
            const bx = Math.max(0, Math.min(width - 1, Math.round(sx + tx * rad)));
            const by = Math.max(0, Math.min(height - 1, Math.round(sy + ty * rad)));
            const bi = (by * width + bx) * 4;
            br += (srcPixels[bi] ?? 0) / 255;
            bg += (srcPixels[bi + 1] ?? 0) / 255;
            bb += (srcPixels[bi + 2] ?? 0) / 255;
          }
          sr = br / 13;
          sg = bg / 13;
          sb = bb / 13;
        }
        const tl = sr * 0.2126 + sg * 0.7152 + sb * 0.0722;
        sr = clamp01((mix1(tl, sr, 1.38) - 0.5) * 1.12 + 0.5);
        sg = clamp01((mix1(tl, sg, 1.38) - 0.5) * 1.12 + 0.5);
        sb = clamp01((mix1(tl, sb, 1.38) - 0.5) * 1.12 + 0.5);
      } else if (modeIdx === 17) {
        // Solar / Irradiance Heatmap (false-color daylight ramp + iso-lux contours)
        if (hit > 0.5) {
          const val = clamp01(Math.log2(1 + irrLuma * 2.2) / 2.2);
          [sr, sg, sb] = solarRampCpu(val);
          const band = val * 10;
          const frac = band - Math.floor(band);
          const iso = 1 - smoothstep(0.015, 0.06, Math.min(frac, 1 - frac));
          sr = mix1(sr, 0.06, iso * 0.65);
          sg = mix1(sg, 0.07, iso * 0.65);
          sb = mix1(sb, 0.14, iso * 0.65);
          sr = mix1(sr, 0.04, edge * 0.72);
          sg = mix1(sg, 0.05, edge * 0.72);
          sb = mix1(sb, 0.10, edge * 0.72);
        } else {
          sr = mix1(0.11, 0.05, v);
          sg = mix1(0.12, 0.05, v);
          sb = mix1(0.24, 0.13, v);
        }
      }

      // Stackable 1: Hatch Overlay
      if (hatchIdx > 0 && hit > 0.5) {
        const darkBg = modeIdx === 4 && sr < 0.2;
        [sr, sg, sb] = applyHatchOverlayCpu(sr, sg, sb, px, py, cNx, cNy, luma, shadowCut, hatchIdx, darkBg);
      }

      // Stackable 2: Stylized edge spectral fringe for chromatic aberration
      if (chromaticAb > 0.001 && modeIdx !== 0 && edge > 0.12) {
        const side = u >= 0.5 ? 1 : -1;
        const fringe = edge * chromaticAb * 0.55;
        sr = clamp01(sr + (side > 0 ? fringe * 0.65 : -fringe * 0.25));
        sb = clamp01(sb + (side < 0 ? fringe * 0.75 : -fringe * 0.25));
      }

      // Stackable 3: Depth-Cued Atmospheric Mist
      if (depthMist > 0.001 && hit > 0.5) {
        const mist = clamp01(1 - Math.exp(-cD * depthMist * 1.4));
        sr = mix1(sr, horizonR, mist);
        sg = mix1(sg, horizonG, mist);
        sb = mix1(sb, horizonB, mist);
      }

      // Stackable 4: Edge Outline Overlay
      if (outlineStrength > 0.001) {
        const useLightRelief = modeIdx === 4 && sr < 0.15;
        const oR = useLightRelief ? 0.88 : 0.05;
        const oG = useLightRelief ? 0.87 : 0.05;
        const oB = useLightRelief ? 0.85 : 0.06;
        sr = mix1(sr, oR, edge * outlineStrength);
        sg = mix1(sg, oG, edge * outlineStrength);
        sb = mix1(sb, oB, edge * outlineStrength);
      }

      // Stackable 5: Color Grade
      if (gradeIdx > 0) {
        [sr, sg, sb] = applyColorGradeCpu(sr, sg, sb, gradeIdx);
      }

      // Stackable 6: Paper Grain & Subtle Vignette
      if (paperGrain > 0.001) {
        const g1 = hash21(px * 0.91 + 17.3, py * 0.91 + 31.7) - 0.5;
        const g2 = valueNoise(px * 0.22, py * 0.22) - 0.5;
        const grain = (g1 * 0.65 + g2 * 0.55) * 0.16 * paperGrain;
        const vig = 1 - paperGrain * 0.22 * smoothstep(0.32, 0.92, Math.hypot(u - 0.5, v - 0.5) * 1.4);
        sr = sr * vig + grain;
        sg = sg * vig + grain;
        sb = sb * vig + grain;
      }

      if (styleBlend < 0.999) {
        sr = mix1(baseSr, sr, styleBlend);
        sg = mix1(baseSg, sg, styleBlend);
        sb = mix1(baseSb, sb, styleBlend);
      }

      pixels[pi] = Math.max(0, Math.min(255, Math.round(clamp01(sr) * 255)));
      pixels[pi + 1] = Math.max(0, Math.min(255, Math.round(clamp01(sg) * 255)));
      pixels[pi + 2] = Math.max(0, Math.min(255, Math.round(clamp01(sb) * 255)));
    }
  }
}
