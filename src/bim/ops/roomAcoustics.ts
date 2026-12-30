import type { Point } from "../../engine/geometry/vec";
import type { ElementModel } from "../element/model";

/**
 * 3D Room Acoustics (`RT60` Sabine / Eyring, `STI` Speech Transmission Index,
 * Flutter-Echo Ray Detection & Acoustic Panel Sizing) (`ACOUSTICCHECK` / `RT60`).
 */

export const OCTAVE_BANDS_HZ = [125, 250, 500, 1000, 2000, 4000] as const;

export type AcousticPresetUse = "office" | "classroom" | "conference" | "auditorium" | "studio";
export type CeilingFinish = "gypsum" | "acousticTile";
export type FloorFinish = "concrete" | "wood" | "carpet";

export interface AcousticTarget {
  readonly minRt60Sec: number;
  readonly maxRt60Sec: number;
  readonly targetMidSec: number;
}

export const ACOUSTIC_TARGETS: Readonly<Record<AcousticPresetUse, AcousticTarget>> = {
  office: { minRt60Sec: 0.45, maxRt60Sec: 0.7, targetMidSec: 0.55 },
  classroom: { minRt60Sec: 0.4, maxRt60Sec: 0.6, targetMidSec: 0.5 },
  conference: { minRt60Sec: 0.35, maxRt60Sec: 0.55, targetMidSec: 0.45 },
  auditorium: { minRt60Sec: 1.1, maxRt60Sec: 1.6, targetMidSec: 1.35 },
  studio: { minRt60Sec: 0.2, maxRt60Sec: 0.35, targetMidSec: 0.28 },
};

const ABSORPTION: Readonly<Record<string, readonly [number, number, number, number, number, number]>> = {
  concrete: [0.01, 0.01, 0.02, 0.02, 0.02, 0.03],
  gypsum: [0.1, 0.08, 0.05, 0.03, 0.03, 0.03],
  glass: [0.18, 0.06, 0.04, 0.03, 0.02, 0.02],
  wood: [0.15, 0.11, 0.1, 0.07, 0.06, 0.07],
  carpet: [0.02, 0.06, 0.14, 0.37, 0.6, 0.65],
  acousticTile: [0.32, 0.52, 0.78, 0.86, 0.84, 0.78],
};

export interface FlutterEchoRay {
  readonly a: Point;
  readonly b: Point;
  readonly distanceM: number;
}

export interface RoomAcousticReport {
  readonly use: AcousticPresetUse;
  readonly volumeM3: number;
  readonly surfaceAreaM2: number;
  readonly rt60ByBandSec: readonly number[];
  readonly rt60MidSec: number;
  readonly eyringMidSec: number;
  readonly sti: number;
  readonly stiRating: "high" | "good" | "fair" | "poor";
  readonly meetsTarget: boolean;
  readonly recommendedPanelM2: number;
  readonly flutterRays: readonly FlutterEchoRay[];
}

export interface AcousticAnalyzeOptions {
  readonly use?: AcousticPresetUse;
  readonly ceilingFinish?: CeilingFinish;
  readonly floorFinish?: FloorFinish;
  readonly ceilingHeightM?: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function stiRatingOf(sti: number): "high" | "good" | "fair" | "poor" {
  if (sti >= 0.75) return "high";
  if (sti >= 0.6) return "good";
  if (sti >= 0.45) return "fair";
  return "poor";
}

/**
 * Analyze Sabine & Eyring RT60 across 6 octave bands, derived STI, flutter-echo
 * rays between parallel hard walls, and recommended NRC-0.85 acoustic panel m².
 */
export function analyzeBimAcoustics(
  model: ElementModel,
  levelId: string,
  options: AcousticAnalyzeOptions = {},
): RoomAcousticReport {
  const use: AcousticPresetUse = options.use ?? "office";
  const target = ACOUSTIC_TARGETS[use];
  const ceilingMat = options.ceilingFinish ?? "gypsum";
  const floorMat = options.floorFinish ?? "wood";
  const ceilingH = Math.max(2.2, options.ceilingHeightM ?? 3.0);

  const walls = model.elementsOfCategory("wall").filter((w) => w.level === levelId && w.location?.kind === "line");
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const w of walls) {
    if (w.location?.kind !== "line") continue;
    for (const p of [w.location.start, w.location.end]) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }

  const widthM = Number.isFinite(minX) && maxX > minX ? Math.max(3, (maxX - minX) / 1000) : 8;
  const depthM = Number.isFinite(minY) && maxY > minY ? Math.max(3, (maxY - minY) / 1000) : 6;
  const floorAreaM2 = widthM * depthM;
  const wallAreaM2 = 2 * (widthM + depthM) * ceilingH;
  const glassShare = Math.min(0.4, model.elementsOfCategory("window").filter((w) => w.level === levelId).length * 0.05);
  const glassAreaM2 = wallAreaM2 * glassShare;
  const opaqueWallM2 = wallAreaM2 - glassAreaM2;
  const surfaceAreaM2 = floorAreaM2 * 2 + wallAreaM2;
  const volumeM3 = floorAreaM2 * ceilingH;

  const ceilAbs = ABSORPTION[ceilingMat]!;
  const floorAbs = ABSORPTION[floorMat]!;
  const wallAbs = ABSORPTION.gypsum!;
  const glassAbs = ABSORPTION.glass!;

  const rt60ByBandSec: number[] = [];
  const eyringByBandSec: number[] = [];
  for (let b = 0; b < OCTAVE_BANDS_HZ.length; b++) {
    const aTotal =
      floorAreaM2 * ceilAbs[b]! +
      floorAreaM2 * floorAbs[b]! +
      opaqueWallM2 * wallAbs[b]! +
      glassAreaM2 * glassAbs[b]!;
    const sabine = (0.161 * volumeM3) / Math.max(0.05, aTotal);
    const alphaBar = Math.min(0.95, Math.max(0.01, aTotal / Math.max(1, surfaceAreaM2)));
    const eyring = (0.161 * volumeM3) / (-surfaceAreaM2 * Math.log(1 - alphaBar));
    rt60ByBandSec.push(round2(sabine));
    eyringByBandSec.push(round2(eyring));
  }

  // Speech-band average across 500, 1000, 2000 Hz (indices 2, 3, 4)
  const rt60MidSec = round2((rt60ByBandSec[2]! + rt60ByBandSec[3]! + rt60ByBandSec[4]!) / 3);
  const eyringMidSec = round2((eyringByBandSec[2]! + eyringByBandSec[3]! + eyringByBandSec[4]!) / 3);
  const sti = round2(Math.max(0.15, Math.min(0.96, 1 - 0.34 * Math.log10(Math.max(0.15, rt60MidSec) / 0.14))));

  // Required extra absorption (Sabins) to bring RT60 down to targetMidSec (using NRC-0.85 panels)
  const currentSabinsMid = (0.161 * volumeM3) / Math.max(0.05, rt60MidSec);
  const neededSabinsMid = (0.161 * volumeM3) / target.targetMidSec;
  const deltaSabins = Math.max(0, neededSabinsMid - currentSabinsMid);
  const recommendedPanelM2 = Math.round((deltaSabins / 0.85) * 10) / 10;

  // Detect flutter-echo risk rays across opposing room axes >= 4.5 m
  const flutterRays: FlutterEchoRay[] = [];
  if (Number.isFinite(minX) && Number.isFinite(minY)) {
    const midX = (minX + maxX) * 0.5;
    const midY = (minY + maxY) * 0.5;
    if (widthM >= 4.5 && rt60MidSec > target.maxRt60Sec) {
      flutterRays.push({
        a: { x: minX, y: midY },
        b: { x: maxX, y: midY },
        distanceM: round2(widthM),
      });
    }
    if (depthM >= 4.5 && rt60MidSec > target.maxRt60Sec) {
      flutterRays.push({
        a: { x: midX, y: minY },
        b: { x: midX, y: maxY },
        distanceM: round2(depthM),
      });
    }
  }

  return {
    use,
    volumeM3: Math.round(volumeM3),
    surfaceAreaM2: Math.round(surfaceAreaM2),
    rt60ByBandSec,
    rt60MidSec,
    eyringMidSec,
    sti,
    stiRating: stiRatingOf(sti),
    meetsTarget: rt60MidSec >= target.minRt60Sec && rt60MidSec <= target.maxRt60Sec,
    recommendedPanelM2,
    flutterRays,
  };
}
