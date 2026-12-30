import {
  DEFAULT_APPEARANCE,
  type Entity,
  type PolylineEntity,
} from "../../engine/scene/entity";
import type { ElementModel } from "../element/model";
import { formatGridCsv } from "./dataLinkAndQa";
import { evaluateBuildingEnergyAndCost } from "./energyAndCost";

/**
 * Rooftop & Facade Solar PV Array Layout, MPPT String Sizing, Annual Yield
 * (`kWh/yr` / `MWh/yr`), Net-Zero % Coverage & Payback Analyzer (`SOLARPV`).
 */

export type PvMountMode = "rooftop_tilted" | "flush_canopy" | "bipv_facade";

export interface SolarPvOptions {
  readonly mode?: PvMountMode;
  readonly latitudeDeg?: number;
  readonly tiltDeg?: number;
  readonly moduleWidthMm?: number;
  readonly moduleHeightMm?: number;
  readonly moduleWatts?: number;
  readonly setbackMm?: number;
  readonly electricityRateUsdKwh?: number;
  readonly capexUsdPerWatt?: number;
}

export interface SolarPvReport {
  readonly mode: PvMountMode;
  readonly latitudeDeg: number;
  readonly tiltDeg: number;
  readonly rowPitchMm: number;
  readonly moduleCount: number;
  readonly stringCount: number;
  readonly modulesPerString: number;
  readonly capacityKw: number;
  readonly annualYieldKwh: number;
  readonly annualYieldMwh: number;
  readonly buildingDemandKwhYr: number;
  readonly netZeroPct: number;
  readonly carbonOffsetKgYr: number;
  readonly estimatedCapexUsd: number;
  readonly annualSavingsUsd: number;
  readonly paybackYears: number;
  readonly previewEntities: readonly Entity[];
}

function winterSolsticeNoonAltDeg(latDeg: number): number {
  return Math.max(12, 90 - Math.abs(latDeg) - 23.45);
}

/**
 * Pack PV modules across BIM roof/floor footprints (or BIPV facade walls),
 * compute self-shading row pitch, inverter stringing, annual solar generation,
 * Net-Zero % against `ENERGYAUDIT` demand, carbon offset, and ROI payback.
 */
export function layoutAndSizeBimSolarPv(
  model: ElementModel,
  nextId: () => string,
  opts: SolarPvOptions = {},
): SolarPvReport {
  const mode: PvMountMode = opts.mode ?? "rooftop_tilted";
  const lat = opts.latitudeDeg ?? 40;
  const tiltDeg =
    opts.tiltDeg ?? (mode === "flush_canopy" ? 5 : mode === "bipv_facade" ? 90 : Math.min(35, Math.max(10, Math.round(Math.abs(lat) * 0.75))));
  const modW = Math.max(600, opts.moduleWidthMm ?? 1134);
  const modH = Math.max(900, opts.moduleHeightMm ?? 1722);
  const modWatts = Math.max(100, opts.moduleWatts ?? 440);
  const setback = Math.max(0, opts.setbackMm ?? 1000);
  const rateUsd = Math.max(0.05, opts.electricityRateUsdKwh ?? 0.16);
  const capexPerW = Math.max(0.5, opts.capexUsdPerWatt ?? 2.35);

  const tiltRad = (tiltDeg * Math.PI) / 180;
  const winterAltRad = (winterSolsticeNoonAltDeg(lat) * Math.PI) / 180;
  const projDepth = modH * Math.cos(tiltRad);
  const shadowGap = mode === "rooftop_tilted" ? (modH * Math.sin(tiltRad)) / Math.tan(winterAltRad) : 120;
  const rowPitchMm = Math.round(projDepth + Math.max(120, shadowGap));

  const previewEntities: Entity[] = [];
  let moduleCount = 0;

  // Gather candidate footprints: roofs first, falling back to top-level floor slabs
  const roofs = model.elements().filter((e) => e.category === "roof" && e.location?.kind === "boundary");
  const surfaces =
    roofs.length > 0
      ? roofs
      : model.elements().filter((e) => e.category === "floor" && e.location?.kind === "boundary");

  if (mode === "bipv_facade") {
    const walls = model.elements().filter((e) => e.category === "wall" && e.location?.kind === "line");
    for (const w of walls) {
      if (w.location?.kind !== "line") continue;
      const dx = w.location.end.x - w.location.start.x;
      const dy = w.location.end.y - w.location.start.y;
      const len = Math.hypot(dx, dy);
      if (len < modW) continue;
      const lvZ = model.level(w.level)?.elevation ?? 0;
      const h = Number(w.parameters.height ?? model.type(w.typeId)?.values.height ?? 3000);
      const cols = Math.floor((len - 400) / (modW + 40));
      const rows = Math.max(1, Math.floor((h - 600) / (modH + 40)));
      const ux = dx / len;
      const uy = dy / len;
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          const s0 = 200 + c * (modW + 40);
          const s1 = s0 + modW;
          const p0 = { x: w.location.start.x + ux * s0, y: w.location.start.y + uy * s0 };
          const p1 = { x: w.location.start.x + ux * s1, y: w.location.start.y + uy * s1 };
          const poly: PolylineEntity = {
            id: nextId(),
            type: "polyline",
            layerId: "BIM_SOLAR_PV",
            ...DEFAULT_APPEARANCE,
            color: "#2563eb",
            closed: true,
            elevation: lvZ + 400 + r * (modH + 40),
            vertices: [
              { x: p0.x, y: p0.y, bulge: 0 },
              { x: p1.x, y: p1.y, bulge: 0 },
              { x: p1.x - uy * 60, y: p1.y + ux * 60, bulge: 0 },
              { x: p0.x - uy * 60, y: p0.y + ux * 60, bulge: 0 },
            ],
          };
          previewEntities.push(poly);
          moduleCount++;
        }
      }
    }
  } else {
    for (const s of surfaces) {
      if (s.location?.kind !== "boundary" || s.location.points.length < 3) continue;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of s.location.points) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const usableW = maxX - minX - setback * 2;
      const usableD = maxY - minY - setback * 2;
      if (usableW < modW || usableD < Math.max(modH * 0.5, projDepth)) continue;

      const lvZ = (model.level(s.level)?.elevation ?? 0) + (s.category === "roof" ? 3100 : 3200);
      const cols = Math.floor(usableW / (modW + 40));
      const rows = Math.floor(usableD / Math.max(projDepth + 100, rowPitchMm));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x0 = minX + setback + c * (modW + 40);
          const y0 = minY + setback + r * rowPitchMm;
          const poly: PolylineEntity = {
            id: nextId(),
            type: "polyline",
            layerId: "BIM_SOLAR_PV",
            ...DEFAULT_APPEARANCE,
            color: "#2563eb",
            closed: true,
            elevation: lvZ,
            vertices: [
              { x: x0, y: y0, bulge: 0 },
              { x: x0 + modW, y: y0, bulge: 0 },
              { x: x0 + modW, y: y0 + projDepth, bulge: 0 },
              { x: x0, y: y0 + projDepth, bulge: 0 },
            ],
          };
          previewEntities.push(poly);
          moduleCount++;
        }
      }
    }
  }

  const capacityKw = Math.round(((moduleCount * modWatts) / 1000) * 100) / 100;
  const modulesPerString = moduleCount >= 12 ? 12 : Math.max(1, moduleCount);
  const stringCount = moduleCount > 0 ? Math.ceil(moduleCount / modulesPerString) : 0;

  // Latitude & tilt specific yield (kWh / kWp / yr), accounting for 0.82 performance ratio
  const peakSunHoursPerDay = Math.max(2.6, 5.8 - Math.abs(lat) * 0.042);
  const tiltFactor = mode === "bipv_facade" ? 0.68 : 1 - Math.abs(tiltDeg - Math.abs(lat) * 0.8) * 0.004;
  const specificYield = peakSunHoursPerDay * 365 * 0.82 * Math.max(0.55, tiltFactor);
  const annualYieldKwh = Math.round(capacityKw * specificYield);
  const annualYieldMwh = Math.round((annualYieldKwh / 1000) * 100) / 100;

  const energy = evaluateBuildingEnergyAndCost(model);
  const buildingDemandKwhYr = Math.max(1, Math.round(energy.grossFloorAreaM2 * energy.euiKwhM2Yr));
  const netZeroPct = Math.round((annualYieldKwh / buildingDemandKwhYr) * 1000) / 10;
  const carbonOffsetKgYr = Math.round(annualYieldKwh * 0.42);
  const estimatedCapexUsd = Math.round(capacityKw * 1000 * capexPerW);
  const annualSavingsUsd = Math.round(annualYieldKwh * rateUsd);
  const paybackYears =
    annualSavingsUsd > 0 ? Math.round((estimatedCapexUsd / annualSavingsUsd) * 10) / 10 : 0;

  return {
    mode,
    latitudeDeg: lat,
    tiltDeg,
    rowPitchMm,
    moduleCount,
    stringCount,
    modulesPerString,
    capacityKw,
    annualYieldKwh,
    annualYieldMwh,
    buildingDemandKwhYr,
    netZeroPct,
    carbonOffsetKgYr,
    estimatedCapexUsd,
    annualSavingsUsd,
    paybackYears,
    previewEntities,
  };
}

/** Export Solar PV sizing & net-zero summary as RFC-4180 CSV. */
export function formatSolarPvCsv(report: SolarPvReport): string {
  return formatGridCsv([
    ["metric", "value"],
    ["mode", report.mode],
    ["latitudeDeg", String(report.latitudeDeg)],
    ["tiltDeg", String(report.tiltDeg)],
    ["rowPitchMm", String(report.rowPitchMm)],
    ["moduleCount", String(report.moduleCount)],
    ["stringCount", String(report.stringCount)],
    ["capacityKw", String(report.capacityKw)],
    ["annualYieldKwh", String(report.annualYieldKwh)],
    ["buildingDemandKwhYr", String(report.buildingDemandKwhYr)],
    ["netZeroPct", String(report.netZeroPct)],
    ["carbonOffsetKgYr", String(report.carbonOffsetKgYr)],
    ["estimatedCapexUsd", String(report.estimatedCapexUsd)],
    ["annualSavingsUsd", String(report.annualSavingsUsd)],
    ["paybackYears", String(report.paybackYears)],
  ]);
}
