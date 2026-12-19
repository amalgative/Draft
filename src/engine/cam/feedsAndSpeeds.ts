export const CAM_MATERIALS = [
  "plywood",
  "hardwood",
  "mdf",
  "acrylic",
  "aluminum6061",
  "mildSteel",
] as const;
export type CamMaterialId = (typeof CAM_MATERIALS)[number];

export interface FeedsSpeedsInput {
  readonly material: CamMaterialId;
  readonly toolDiameterMm: number;
  readonly flutes?: number;
  readonly maxRpm?: number;
}

export interface FeedsSpeedsResult {
  readonly spindleRpm: number;
  readonly feedRate: number;
  readonly plungeFeed: number;
  readonly stepDown: number;
  readonly chiploadMm: number;
}

interface MaterialParams {
  /** Target surface cutting speed (m/min). */
  readonly sfmMMin: number;
  /** Nominal chipload (mm/tooth) at ~6mm diameter. */
  readonly baseChiploadMm: number;
  /** Max depth-of-cut fraction of tool diameter. */
  readonly docFactor: number;
}

const MATERIAL_PARAMS: Record<CamMaterialId, MaterialParams> = {
  plywood: { sfmMMin: 300, baseChiploadMm: 0.06, docFactor: 0.5 },
  hardwood: { sfmMMin: 240, baseChiploadMm: 0.045, docFactor: 0.4 },
  mdf: { sfmMMin: 320, baseChiploadMm: 0.065, docFactor: 0.6 },
  acrylic: { sfmMMin: 200, baseChiploadMm: 0.04, docFactor: 0.35 },
  aluminum6061: { sfmMMin: 180, baseChiploadMm: 0.025, docFactor: 0.2 },
  mildSteel: { sfmMMin: 60, baseChiploadMm: 0.015, docFactor: 0.1 },
};

/**
 * Compute starting CNC spindle RPM, feed rate (mm/min), plunge rate (mm/min),
 * step-down depth (mm), and chipload (mm/tooth) for a stock material and cutter.
 */
export function computeFeedsAndSpeeds(input: FeedsSpeedsInput): FeedsSpeedsResult {
  const mat = MATERIAL_PARAMS[input.material] ?? MATERIAL_PARAMS.plywood;
  const dia = Math.max(0.2, Math.min(100, Number.isFinite(input.toolDiameterMm) ? input.toolDiameterMm : 3));
  const flutes = Math.max(1, Math.min(8, Math.round(input.flutes ?? 2)));
  const maxRpm = Math.max(3000, Math.min(60000, input.maxRpm ?? 24000));

  const rawRpm = (mat.sfmMMin * 1000) / (Math.PI * dia);
  const spindleRpm = Math.round(Math.max(3000, Math.min(maxRpm, rawRpm)) / 100) * 100;

  // Gently scale chipload with cutter diameter (clamped 0.35x .. 1.6x of 6mm nominal)
  const scale = Math.max(0.35, Math.min(1.6, Math.sqrt(dia / 6)));
  const chiploadMm = Number((mat.baseChiploadMm * scale).toFixed(4));
  const feedRate = Math.max(50, Math.round(spindleRpm * flutes * chiploadMm));
  const plungeFeed = Math.max(50, Math.round(feedRate * 0.35));
  const stepDown = Number(Math.max(0.2, Math.min(dia, dia * mat.docFactor)).toFixed(2));

  return {
    spindleRpm,
    feedRate,
    plungeFeed,
    stepDown,
    chiploadMm,
  };
}
