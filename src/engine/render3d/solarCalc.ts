export interface SolarInput {
  readonly latitudeDeg: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly northOffsetDeg?: number;
}

export interface SolarOutput {
  readonly azimuthDeg: number;
  readonly elevationDeg: number;
  readonly isDaylight: boolean;
  readonly sunColorHex: number;
  readonly skyZenithHex: number;
  readonly skyHorizonHex: number;
}

export interface SolarDatePreset {
  readonly id: "summer" | "equinox" | "winter";
  readonly month: number;
  readonly day: number;
}

export const SOLAR_DATE_PRESETS: readonly SolarDatePreset[] = [
  { id: "summer", month: 6, day: 21 },
  { id: "equinox", month: 3, day: 21 },
  { id: "winter", month: 12, day: 21 },
];

export const LENS_PRESETS_MM = [24, 35, 50, 85] as const;

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

/** Compute 1-based day-of-year (1..365) from calendar month (1..12) and day (1..31). */
export function dayOfYearFromDate(month: number, day: number): number {
  const m = Math.max(1, Math.min(12, Math.round(month)));
  let sum = 0;
  for (let i = 0; i < m - 1; i++) sum += MONTH_DAYS[i]!;
  const maxDay = MONTH_DAYS[m - 1]!;
  const d = Math.max(1, Math.min(maxDay, Math.round(day)));
  return Math.max(1, Math.min(365, sum + d));
}

function lerpChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

function lerpColor(hexA: number, hexB: number, t: number): number {
  const c = Math.max(0, Math.min(1, t));
  const r = lerpChannel((hexA >> 16) & 0xff, (hexB >> 16) & 0xff, c);
  const g = lerpChannel((hexA >> 8) & 0xff, (hexB >> 8) & 0xff, c);
  const b = lerpChannel(hexA & 0xff, hexB & 0xff, c);
  return (r << 16) | (g << 8) | b;
}

/**
 * Compute approximate solar azimuth (clockwise from North, 0..360), elevation (-90..90),
 * daylight state, and physical sky/sun tints for architectural sun studies.
 */
export function solarPosition(input: SolarInput): SolarOutput {
  const latDeg = Math.max(-89, Math.min(89, input.latitudeDeg));
  const latRad = (latDeg * Math.PI) / 180;
  const doy = dayOfYearFromDate(input.month, input.day);
  const declDeg = 23.44 * Math.sin(((2 * Math.PI) / 365) * (284 + doy));
  const declRad = (declDeg * Math.PI) / 180;
  const hourAngleDeg = (input.hour - 12) * 15;
  const haRad = (hourAngleDeg * Math.PI) / 180;

  const sinEl =
    Math.sin(latRad) * Math.sin(declRad) +
    Math.cos(latRad) * Math.cos(declRad) * Math.cos(haRad);
  const elRad = Math.asin(Math.max(-1, Math.min(1, sinEl)));
  const elevationDeg = (elRad * 180) / Math.PI;

  const cosAzDenom = Math.cos(latRad) * Math.cos(elRad);
  let azDeg = 180;
  if (Math.abs(cosAzDenom) > 1e-6) {
    const cosAz = (Math.sin(declRad) - Math.sin(latRad) * sinEl) / cosAzDenom;
    const baseAz = (Math.acos(Math.max(-1, Math.min(1, cosAz))) * 180) / Math.PI;
    azDeg = hourAngleDeg > 0 ? 360 - baseAz : baseAz;
  }
  const offset = input.northOffsetDeg ?? 0;
  const azimuthDeg = (((azDeg + offset) % 360) + 360) % 360;
  const isDaylight = elevationDeg > 0;

  let sunColorHex = 0xfff5e4;
  let skyZenithHex = 0x3b82f6;
  let skyHorizonHex = 0xdbeafe;

  if (elevationDeg <= 0) {
    const tNight = Math.max(0, Math.min(1, (elevationDeg + 12) / 12));
    sunColorHex = lerpColor(0x64748b, 0xff9e5e, tNight);
    skyZenithHex = lerpColor(0x0b1020, 0x1e293b, tNight);
    skyHorizonHex = lerpColor(0x162033, 0x7c4a46, tNight);
  } else if (elevationDeg < 15) {
    const tGold = elevationDeg / 15;
    sunColorHex = lerpColor(0xffa95c, 0xfff1d6, tGold);
    skyZenithHex = lerpColor(0x1f3a68, 0x3b72c4, tGold);
    skyHorizonHex = lerpColor(0xf59e6b, 0xd8e8fa, tGold);
  } else {
    const tDay = Math.min(1, (elevationDeg - 15) / 45);
    sunColorHex = lerpColor(0xfff1d6, 0xfff9f0, tDay);
    skyZenithHex = lerpColor(0x3b72c4, 0x2563c9, tDay);
    skyHorizonHex = lerpColor(0xd8e8fa, 0xc8e0fb, tDay);
  }

  return {
    azimuthDeg,
    elevationDeg,
    isDaylight,
    sunColorHex,
    skyZenithHex,
    skyHorizonHex,
  };
}

/** Format fractional hour (e.g. 14.5) as `HH:MM`. */
export function formatSolarTime(hour: number): string {
  const norm = ((hour % 24) + 24) % 24;
  const totalMins = Math.round(norm * 60) % (24 * 60);
  const hh = Math.floor(totalMins / 60);
  const mm = totalMins % 60;
  return [String(hh).padStart(2, "0"), String(mm).padStart(2, "0")].join(":");
}

/** Vertical FOV (degrees, clamped 15..90) for a 35mm full-frame focal length (24mm sensor height). */
export function fovFromFocalLengthMm(mm: number): number {
  const safe = Math.max(8, Math.min(400, Number.isFinite(mm) ? mm : 35));
  const fov = (2 * Math.atan(24 / (2 * safe)) * 180) / Math.PI;
  return Math.max(15, Math.min(90, fov));
}

/** Equivalent 35mm full-frame focal length (mm) from vertical FOV (degrees). */
export function focalLengthMmFromFov(fovDeg: number): number {
  const safe = Math.max(15, Math.min(90, Number.isFinite(fovDeg) ? fovDeg : 45));
  return 24 / (2 * Math.tan((safe * Math.PI) / 360));
}
