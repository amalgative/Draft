/**
 * Pure-TS animation frame planning & deterministic ZIP packing for
 * camera walkthroughs and solar studies. Zero DOM / React / `/bim/` imports.
 */

import { zipStore } from "../../io/zipStore";
import type { CameraBookmark } from "./cameraBookmarks";
import { formatSolarTime, solarPosition, type SolarOutput } from "./solarCalc";
import { interpolateCameraPath, type InterpolatedCameraFrame } from "./walkthrough";

export interface WalkthroughPlanStep {
  readonly index: number;
  readonly label: string;
  readonly t01: number;
  readonly frame: InterpolatedCameraFrame;
}

export interface SolarStudyPlanOpts {
  readonly latitudeDeg: number;
  readonly month: number;
  readonly day: number;
  readonly startHour?: number;
  readonly endHour?: number;
  readonly stepHours?: number;
  readonly northOffsetDeg?: number;
}

export interface SolarStudyPlanStep {
  readonly index: number;
  readonly label: string;
  readonly hour: number;
  readonly solar: SolarOutput;
}

/** Build an evenly spaced camera walkthrough capture plan across 2+ bookmarks. */
export function buildWalkthroughPlan(
  bookmarks: readonly CameraBookmark[],
  frameCount = 16,
): WalkthroughPlanStep[] {
  if (bookmarks.length === 0) return [];
  const count = Math.max(1, Math.min(120, Math.round(frameCount)));
  const out: WalkthroughPlanStep[] = [];
  for (let i = 0; i < count; i++) {
    const t01 = count === 1 ? 0 : i / (count - 1);
    const frame = interpolateCameraPath(bookmarks, t01);
    if (!frame) continue;
    out.push({
      index: i,
      label: `frame-${String(i + 1).padStart(3, "0")}`,
      t01,
      frame,
    });
  }
  return out;
}

/** Build an hourly solar study capture plan (default 06:00–18:00). */
export function buildSolarStudyPlan(opts: SolarStudyPlanOpts): SolarStudyPlanStep[] {
  const start = Math.max(0, Math.min(23, opts.startHour ?? 6));
  const end = Math.max(start, Math.min(24, opts.endHour ?? 18));
  const step = Math.max(0.25, opts.stepHours ?? 1);
  const out: SolarStudyPlanStep[] = [];
  let idx = 0;
  for (let hour = start; hour <= end + 1e-6; hour += step) {
    const clampedHour = Math.min(24, Number(hour.toFixed(4)));
    const solar = solarPosition({
      latitudeDeg: opts.latitudeDeg,
      month: opts.month,
      day: opts.day,
      hour: clampedHour,
      ...(opts.northOffsetDeg !== undefined ? { northOffsetDeg: opts.northOffsetDeg } : {}),
    });
    out.push({
      index: idx,
      label: `solar-${formatSolarTime(clampedHour).replace(":", "")}`,
      hour: clampedHour,
      solar,
    });
    idx++;
  }
  return out;
}

/** Pack rendered PNG frames into a deterministic store-only `.zip` archive. */
export function packFramesToZip(
  frames: readonly { readonly label: string; readonly bytes: Uint8Array }[],
): Uint8Array {
  const used = new Set<string>();
  const entries = frames.map((f, i) => {
    const safe =
      f.label.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") ||
      `frame-${String(i + 1).padStart(3, "0")}`;
    const num = String(i + 1).padStart(3, "0");
    let name = [num, safe].join("-") + ".png";
    let suffix = 2;
    while (used.has(name)) {
      name = [num, safe, String(suffix)].join("-") + ".png";
      suffix++;
    }
    used.add(name);
    return { name, bytes: f.bytes };
  });
  return zipStore(entries);
}
