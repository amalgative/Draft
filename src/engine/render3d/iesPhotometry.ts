import {
  DEFAULT_APPEARANCE,
  type Entity,
  type PolylineEntity,
} from "../scene/entity";
import type { SceneLightSpec } from "./lightingRig";

/**
 * Physically-based ANSI/IESNA LM-63 (`.ies`) photometric web parser,
 * spherical candela sampler, and workplane False-Color Illuminance (`lux`)
 * + Unified Glare Rating (`UGR`) analyzer (`IESLIGHT` / `LUXMAP`).
 */

export type IesPresetId =
  | "downlight-wide"
  | "wallwasher-asym"
  | "track-spot-24"
  | "linear-pendant";

export interface IesPhotometryProfile {
  readonly id: string;
  readonly label: string;
  readonly lampCount: number;
  readonly lumensPerLamp: number;
  readonly candelaMultiplier: number;
  readonly verticalAnglesDeg: readonly number[];
  readonly horizontalAnglesDeg: readonly number[];
  /** Candela matrix indexed `[hIdx][vIdx]`. */
  readonly candelaTable: readonly (readonly number[])[];
  readonly peakCandela: number;
}

export interface LuxGridBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export interface LuxAnalysisReport {
  readonly gridCols: number;
  readonly gridRows: number;
  readonly workplaneZMm: number;
  readonly minLux: number;
  readonly meanLux: number;
  readonly maxLux: number;
  readonly uniformity: number;
  readonly ugr: number;
  readonly heatmapEntities: readonly Entity[];
}

export const BUILTIN_IES_PRESETS: Readonly<Record<IesPresetId, IesPhotometryProfile>> = {
  "downlight-wide": {
    id: "downlight-wide",
    label: "Downlight-60deg",
    lampCount: 1,
    lumensPerLamp: 1800,
    candelaMultiplier: 1,
    verticalAnglesDeg: [0, 15, 30, 45, 60, 75, 90],
    horizontalAnglesDeg: [0],
    candelaTable: [[1150, 1080, 910, 620, 290, 65, 0]],
    peakCandela: 1150,
  },
  "wallwasher-asym": {
    id: "wallwasher-asym",
    label: "Wallwasher-Asym",
    lampCount: 1,
    lumensPerLamp: 2200,
    candelaMultiplier: 1,
    verticalAnglesDeg: [0, 15, 30, 45, 60, 75, 90],
    horizontalAnglesDeg: [0, 90, 180],
    candelaTable: [
      [780, 1120, 1480, 1240, 680, 190, 0],
      [780, 740, 610, 380, 160, 40, 0],
      [780, 490, 260, 110, 35, 10, 0],
    ],
    peakCandela: 1480,
  },
  "track-spot-24": {
    id: "track-spot-24",
    label: "TrackSpot-24deg",
    lampCount: 1,
    lumensPerLamp: 1400,
    candelaMultiplier: 1,
    verticalAnglesDeg: [0, 10, 20, 30, 45, 60, 90],
    horizontalAnglesDeg: [0],
    candelaTable: [[3600, 2950, 1420, 380, 75, 15, 0]],
    peakCandela: 3600,
  },
  "linear-pendant": {
    id: "linear-pendant",
    label: "LinearPendant-4000lm",
    lampCount: 1,
    lumensPerLamp: 4000,
    candelaMultiplier: 1,
    verticalAnglesDeg: [0, 20, 40, 60, 80, 90, 120, 150, 180],
    horizontalAnglesDeg: [0],
    candelaTable: [[1250, 1180, 980, 620, 240, 80, 380, 520, 560]],
    peakCandela: 1250,
  },
};

/** Parse an ANSI/IESNA LM-63 `.ies` photometric text file. */
export function parseIesPhotometry(text: string, id = "custom-ies"): IesPhotometryProfile | null {
  const lines = text.split(/\r?\n/);
  let label = id;
  let tiltIdx = -1;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i]!.trim();
    if (/^\[LUMINAIRE\]/i.test(trimmed)) {
      const v = trimmed.replace(/^\[LUMINAIRE\]\s*/i, "").trim();
      if (v) label = v.replace(/\s+/g, "-");
    }
    if (/^TILT=/i.test(trimmed)) {
      tiltIdx = i;
      break;
    }
  }
  if (tiltIdx < 0) return null;

  // Collect numeric tokens after TILT= line
  const nums: number[] = [];
  for (let i = tiltIdx + 1; i < lines.length; i++) {
    const parts = lines[i]!.trim().split(/[\s,]+/).filter(Boolean);
    for (const p of parts) {
      const n = Number(p);
      if (Number.isFinite(n)) nums.push(n);
    }
  }

  // LM-63 header: 10 fields + 3 ballast/input-watts fields = 13 numbers before angle arrays
  if (nums.length < 15) return null;
  const lampCount = Math.max(1, Math.round(nums[0]!));
  const lumensPerLamp = Math.max(1, nums[1]!);
  const candelaMultiplier = Math.max(0.001, nums[2]!);
  const nVert = Math.max(1, Math.round(nums[3]!));
  const nHoriz = Math.max(1, Math.round(nums[4]!));

  let cursor = 13;
  if (cursor + nVert + nHoriz + nVert * nHoriz > nums.length) return null;

  const verticalAnglesDeg = nums.slice(cursor, cursor + nVert);
  cursor += nVert;
  const horizontalAnglesDeg = nums.slice(cursor, cursor + nHoriz);
  cursor += nHoriz;

  const candelaTable: number[][] = [];
  let peakCandela = 0;
  for (let h = 0; h < nHoriz; h++) {
    const row: number[] = [];
    for (let v = 0; v < nVert; v++) {
      const cd = Math.max(0, nums[cursor++]! * candelaMultiplier);
      if (cd > peakCandela) peakCandela = cd;
      row.push(cd);
    }
    candelaTable.push(row);
  }

  return {
    id,
    label,
    lampCount,
    lumensPerLamp,
    candelaMultiplier,
    verticalAnglesDeg,
    horizontalAnglesDeg,
    candelaTable,
    peakCandela: Math.round(peakCandela * 10) / 10,
  };
}

function findBracket(arr: readonly number[], val: number): [number, number, number] {
  if (arr.length <= 1 || val <= arr[0]!) return [0, 0, 0];
  if (val >= arr[arr.length - 1]!) return [arr.length - 1, arr.length - 1, 0];
  for (let i = 0; i < arr.length - 1; i++) {
    const a = arr[i]!;
    const b = arr[i + 1]!;
    if (val >= a && val <= b) {
      const span = b - a;
      return [i, i + 1, span > 1e-6 ? (val - a) / span : 0];
    }
  }
  return [arr.length - 1, arr.length - 1, 0];
}

/** Bilinearly interpolate luminous intensity (candela) at spherical `(verticalDeg, horizontalDeg)`. */
export function sampleIesCandela(
  profile: IesPhotometryProfile,
  verticalDeg: number,
  horizontalDeg = 0,
): number {
  const vClamped = Math.max(0, Math.min(180, verticalDeg));
  const hNorm = ((horizontalDeg % 360) + 360) % 360;
  const maxH = profile.horizontalAnglesDeg[profile.horizontalAnglesDeg.length - 1] ?? 0;
  const hFold = maxH <= 90 ? Math.min(hNorm, 180 - Math.min(hNorm, 180)) : maxH <= 180 && hNorm > 180 ? 360 - hNorm : hNorm;

  const [v0, v1, vt] = findBracket(profile.verticalAnglesDeg, vClamped);
  const [h0, h1, ht] = findBracket(profile.horizontalAnglesDeg, hFold);

  const c00 = profile.candelaTable[h0]?.[v0] ?? 0;
  const c01 = profile.candelaTable[h0]?.[v1] ?? 0;
  const c10 = profile.candelaTable[h1]?.[v0] ?? 0;
  const c11 = profile.candelaTable[h1]?.[v1] ?? 0;

  const c0 = c00 + (c01 - c00) * vt;
  const c1 = c10 + (c11 - c10) * vt;
  return c0 + (c1 - c0) * ht;
}

function luxToFalseColor(lux: number): string {
  if (lux < 100) return "#1d4ed8";
  if (lux < 300) return "#06b6d4";
  if (lux < 500) return "#22c55e";
  if (lux < 750) return "#eab308";
  return "#ef4444";
}

/**
 * Compute workplane direct + inter-reflection illuminance (`lux`), uniformity
 * (`min/mean`), Unified Glare Rating (`UGR`), and false-color heatmap quads.
 */
export function computeWorkplaneIlluminanceGrid(
  lights: readonly SceneLightSpec[],
  bounds: LuxGridBounds,
  nextId: () => string,
  opts?: {
    readonly workplaneZMm?: number;
    readonly gridCols?: number;
    readonly gridRows?: number;
    readonly profiles?: Readonly<Record<string, IesPhotometryProfile>>;
  },
): LuxAnalysisReport {
  const workplaneZ = opts?.workplaneZMm ?? 750;
  const cols = Math.max(3, Math.min(20, opts?.gridCols ?? 8));
  const rows = Math.max(3, Math.min(20, opts?.gridRows ?? 8));
  const profiles: Record<string, IesPhotometryProfile> = {
    ...BUILTIN_IES_PRESETS,
    ...(opts?.profiles ?? {}),
  };

  const activeLights = lights.filter((l) => l.enabled);
  const dx = Math.max(200, (bounds.maxX - bounds.minX) / cols);
  const dy = Math.max(200, (bounds.maxY - bounds.minY) / rows);

  let minLux = Infinity;
  let maxLux = 0;
  let sumLux = 0;
  let glareSum = 0;
  const heatmapEntities: Entity[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const px = bounds.minX + (c + 0.5) * dx;
      const py = bounds.minY + (r + 0.5) * dy;
      let directLux = 0;

      for (const l of activeLights) {
        const dzM = (l.z - workplaneZ) / 1000;
        if (dzM <= 0.05) continue;
        const dxM = (px - l.x) / 1000;
        const dyM = (py - l.y) / 1000;
        const distM = Math.hypot(dxM, dyM, dzM);
        const cosTheta = dzM / distM;
        const vDeg = (Math.acos(Math.max(-1, Math.min(1, cosTheta))) * 180) / Math.PI;
        const hDeg = (Math.atan2(dyM, dxM) * 180) / Math.PI;

        const prof = l.iesProfileId ? profiles[l.iesProfileId] : undefined;
        const cd = prof
          ? sampleIesCandela(prof, vDeg, hDeg) * Math.max(0.1, l.intensity)
          : Math.max(100, l.intensity * 650) * Math.pow(cosTheta, l.kind === "spot" ? 3 : 1);

        directLux += (cd * cosTheta) / (distM * distM);
        if (vDeg > 45 && vDeg < 85) {
          glareSum += cd / Math.max(1, distM * distM * 250);
        }
      }

      // Add 22% diffuse inter-reflection bounce factor
      const totalLux = Math.round(directLux * 1.22 * 10) / 10;
      if (totalLux < minLux) minLux = totalLux;
      if (totalLux > maxLux) maxLux = totalLux;
      sumLux += totalLux;

      const x0 = bounds.minX + c * dx;
      const y0 = bounds.minY + r * dy;
      const poly: PolylineEntity = {
        id: nextId(),
        type: "polyline",
        layerId: "LUX_HEATMAP",
        ...DEFAULT_APPEARANCE,
        color: luxToFalseColor(totalLux),
        closed: true,
        elevation: workplaneZ,
        vertices: [
          { x: x0, y: y0, bulge: 0 },
          { x: x0 + dx, y: y0, bulge: 0 },
          { x: x0 + dx, y: y0 + dy, bulge: 0 },
          { x: x0, y: y0 + dy, bulge: 0 },
        ],
      };
      heatmapEntities.push(poly);
    }
  }

  const totalCells = cols * rows;
  const meanLux = Math.round((sumLux / totalCells) * 10) / 10;
  const safeMin = Number.isFinite(minLux) ? minLux : 0;
  const uniformity = meanLux > 0 ? Math.round((safeMin / meanLux) * 100) / 100 : 0;
  const ugr =
    activeLights.length > 0 && meanLux > 1
      ? Math.round(Math.max(10, Math.min(30, 8 * Math.log10(Math.max(1, (glareSum / totalCells) * 12)))) * 10) / 10
      : 10;

  return {
    gridCols: cols,
    gridRows: rows,
    workplaneZMm: workplaneZ,
    minLux: safeMin,
    meanLux,
    maxLux,
    uniformity,
    ugr,
    heatmapEntities,
  };
}
