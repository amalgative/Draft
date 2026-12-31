import { entityBounds, type Entity, type SolidEntity } from "../scene/entity";
import type { LightingRigState } from "./lightingRig";
import { solarPosition } from "./solarCalc";

/**
 * Pure 3D surface photometry & microclimate probe (`PROBE3D` / `LUXPROBE`).
 * Computes incident illuminance (lux), Daylight Factor (%), solar altitude/azimuth,
 * sun-shadow occlusion, and an approximate Universal Thermal Climate Index (`UTCI` °C).
 */

export type ThermalComfortBand = "cold" | "cool" | "comfortable" | "warm" | "hot";

export interface SurfaceProbeOptions {
  readonly indoor?: boolean;
  readonly ambientTempC?: number;
  readonly windSpeedMs?: number;
  readonly glazingRatio?: number;
  readonly surfaceNormalZ?: number;
  readonly entities?: Iterable<Entity>;
}

export interface SurfaceProbeResult {
  readonly point: { readonly x: number; readonly y: number; readonly z: number };
  readonly illuminanceLux: number;
  readonly daylightFactorPct: number;
  readonly solarAltitudeDeg: number;
  readonly solarAzimuthDeg: number;
  readonly utciTempC: number;
  readonly comfortBand: ThermalComfortBand;
  readonly inShadow: boolean;
}

/**
 * Cast a sun ray from `point` toward `(altDeg, azDeg)` against solid AABBs and
 * `ENTOURAGE_3D` tree canopies to test whether the probed point is in shadow.
 */
export function isPointInSunShadow(
  point: { readonly x: number; readonly y: number; readonly z: number },
  altDeg: number,
  azDeg: number,
  entities: Iterable<Entity>,
): boolean {
  if (altDeg <= 1) return true;
  const altRad = (altDeg * Math.PI) / 180;
  const azRad = (azDeg * Math.PI) / 180;
  // Direction vector toward the sun
  const dx = Math.sin(azRad) * Math.cos(altRad);
  const dy = Math.cos(azRad) * Math.cos(altRad);
  const dz = Math.sin(altRad);
  const ox = point.x;
  const oy = point.y;
  const oz = point.z + 80;

  for (const e of entities) {
    if (e.type === "solid") {
      if (e.layerId.toUpperCase().includes("TOPO")) continue;
      const b = entityBounds(e);
      if (!Number.isFinite(b.minX) || !Number.isFinite(b.maxX)) continue;
      const zMin = e.elevation ?? 0;
      const primH =
        "height" in e.primitive && typeof e.primitive.height === "number"
          ? e.primitive.height
          : 3000;
      const zMax = zMin + Math.max(200, primH);
      if (zMax <= oz) continue;
      // Slab ray-AABB intersection for t > 100mm
      const invX = Math.abs(dx) > 1e-6 ? 1 / dx : Infinity;
      const invY = Math.abs(dy) > 1e-6 ? 1 / dy : Infinity;
      const invZ = 1 / dz;
      const tx1 = (b.minX - ox) * invX;
      const tx2 = (b.maxX - ox) * invX;
      const ty1 = (b.minY - oy) * invY;
      const ty2 = (b.maxY - oy) * invY;
      const tz1 = (zMin - oz) * invZ;
      const tz2 = (zMax - oz) * invZ;
      const tMin = Math.max(
        Math.min(tx1, tx2),
        Math.min(ty1, ty2),
        Math.min(tz1, tz2),
      );
      const tMax = Math.min(
        Math.max(tx1, tx2),
        Math.max(ty1, ty2),
        Math.max(tz1, tz2),
      );
      if (tMax >= Math.max(100, tMin)) return true;
    } else if (e.type === "blockref" && e.layerId === "ENTOURAGE_3D") {
      // Approximate tree canopy sphere occlusion (center at z + 3400, radius 1800)
      const cx = e.at.x;
      const cy = e.at.y;
      const cz = (e.elevation ?? 0) + 3400;
      const r = 1800 * (e.scale?.x ?? 1);
      const vx = cx - ox;
      const vy = cy - oy;
      const vz = cz - oz;
      const proj = vx * dx + vy * dy + vz * dz;
      if (proj < 100) continue;
      const dist2 = vx * vx + vy * vy + vz * vz - proj * proj;
      if (dist2 <= r * r) return true;
    }
  }
  return false;
}

export function probeSurfaceMetrics(
  point: { readonly x: number; readonly y: number; readonly z: number },
  rig: LightingRigState,
  opts?: SurfaceProbeOptions,
): SurfaceProbeResult {
  const sol = rig.solar.enabled
    ? solarPosition(rig.solar)
    : {
        elevationDeg: rig.sunElevation,
        azimuthDeg: rig.sunAzimuth,
      };
  const altDeg = Math.max(-90, Math.min(90, sol.elevationDeg));
  const azDeg = ((sol.azimuthDeg % 360) + 360) % 360;
  const altRad = (Math.max(0, altDeg) * Math.PI) / 180;

  // Approximate CIE clear-sky horizontal outdoor illuminance (lux)
  const inShadow = opts?.entities
    ? isPointInSunShadow(point, altDeg, azDeg, opts.entities)
    : false;
  const sinAlt = Math.sin(altRad);
  const shadowDirectScale = inShadow ? 0.08 : 1;
  const directSunLux = altDeg > 0 ? 105_000 * Math.pow(sinAlt, 1.15) * shadowDirectScale : 0;
  const diffuseSkyLux = altDeg > 0 ? 12_000 * Math.pow(sinAlt, 0.55) : 250;
  const nightScale = rig.preset === "night" ? 0.04 : 1;
  const overcastScale = rig.preset === "overcast" ? 0.38 : 1;
  const outdoorHorizLux = (directSunLux * overcastScale + diffuseSkyLux) * nightScale * (rig.exposure || 1);

  const normalZ = Math.max(0.05, Math.min(1, opts?.surfaceNormalZ ?? 1));
  const indoor = opts?.indoor ?? false;
  const glazing = Math.max(0.05, Math.min(0.95, opts?.glazingRatio ?? 0.35));

  // Height attenuation factor for subtle elevation realism (mm -> m)
  const elevM = Math.max(0, point.z / 1000);
  const openSkyFactor = Math.min(1.08, 1 + elevM * 0.004);
  const dfOutdoor = indoor ? Math.min(18, glazing * 14.5 * Math.pow(normalZ, 0.5)) : Math.min(100, 96 * normalZ);
  const rawLux = indoor
    ? outdoorHorizLux * (dfOutdoor / 100) + 180 * rig.ambientIntensity
    : outdoorHorizLux * normalZ * openSkyFactor;
  const illuminanceLux = Math.round(Math.max(0, rawLux));
  const daylightFactorPct = Math.round(dfOutdoor * 10) / 10;

  // Approximate UTCI (°C) from ambient air temp, radiant solar load, and wind speed
  const ambientC = opts?.ambientTempC ?? (indoor ? 21.5 : 22.0);
  const windMs = Math.max(0.1, opts?.windSpeedMs ?? (indoor ? 0.25 : 2.2));
  const solarGainC = indoor
    ? glazing * (directSunLux * 0.000045)
    : directSunLux * overcastScale * nightScale * 0.000105;
  const windChillC = Math.min(6.5, Math.sqrt(windMs) * 1.45);
  const utciTempC = Math.round((ambientC + solarGainC - windChillC) * 10) / 10;

  const comfortBand: ThermalComfortBand =
    utciTempC < 9
      ? "cold"
      : utciTempC < 18
        ? "cool"
        : utciTempC <= 26
          ? "comfortable"
          : utciTempC <= 32
            ? "warm"
            : "hot";

  return {
    point: { x: point.x, y: point.y, z: point.z },
    illuminanceLux,
    daylightFactorPct,
    solarAltitudeDeg: Math.round(altDeg * 10) / 10,
    solarAzimuthDeg: Math.round(azDeg * 10) / 10,
    utciTempC,
    comfortBand,
    inShadow,
  };
}

/**
 * Find the closest `SolidEntity` whose world-space AABB contains or lies within
 * `tolMm` of a 3D raycast hit point (used by Render Studio's direct 3D Paint brush).
 */
export function findHitSolidEntity(
  entities: Iterable<Entity>,
  hit: { readonly x: number; readonly y: number; readonly z: number },
  tolMm = 250,
): SolidEntity | null {
  let best: SolidEntity | null = null;
  let bestScore = Infinity;

  for (const e of entities) {
    if (e.type !== "solid") continue;
    const b = entityBounds(e);
    if (!Number.isFinite(b.minX) || !Number.isFinite(b.maxX)) continue;
    const zMin = e.elevation ?? 0;
    const primH =
      "height" in e.primitive && typeof e.primitive.height === "number"
        ? e.primitive.height
        : 3000;
    const zMax = zMin + Math.max(200, primH);

    const dx = Math.max(b.minX - hit.x, 0, hit.x - b.maxX);
    const dy = Math.max(b.minY - hit.y, 0, hit.y - b.maxY);
    const dz = Math.max(zMin - hit.z, 0, hit.z - zMax);
    const dist = Math.hypot(dx, dy, dz);
    if (dist > tolMm) continue;

    const isTopo = e.layerId.toUpperCase().includes("TOPO");
    const vol = Math.max(1, (b.maxX - b.minX) * (b.maxY - b.minY) * (zMax - zMin));
    const score = dist + (isTopo ? 1000 : 0) + Math.cbrt(vol) * 0.001;
    if (score < bestScore) {
      bestScore = score;
      best = e;
    }
  }
  return best;
}
