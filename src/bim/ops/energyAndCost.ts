import type { ElementModel } from "../element/model";
import { HEIGHT_PARAMETER, WIDTH_PARAMETER } from "../element/opening";

/**
 * Whole-Building Energy (EUI / Peak HVAC) & CSI/UNIFORMAT Cost + Embodied Carbon
 * Value-Engineering engine (`ENERGYAUDIT` / `COSTEST`).
 *
 * Pure BIM domain module — operates strictly on `ElementModel` without touching
 * vendored `.amqty` / `.amsts` Sequence coupling schemas.
 */

export type ClimateZoneId = "hotHumid" | "mixed" | "temperate" | "cold" | "veryCold";

export interface ClimatePreset {
  readonly id: ClimateZoneId;
  readonly label: string;
  readonly hdd18: number;
  readonly cdd18: number;
  readonly peakHeatDeltaK: number;
  readonly peakCoolDeltaK: number;
  readonly peakSolarWm2: number;
}

export const CLIMATE_PRESETS: Readonly<Record<ClimateZoneId, ClimatePreset>> = {
  hotHumid: {
    id: "hotHumid",
    label: "Hot-Humid",
    hdd18: 450,
    cdd18: 2150,
    peakHeatDeltaK: 14,
    peakCoolDeltaK: 18,
    peakSolarWm2: 520,
  },
  mixed: {
    id: "mixed",
    label: "Mixed",
    hdd18: 1950,
    cdd18: 880,
    peakHeatDeltaK: 24,
    peakCoolDeltaK: 14,
    peakSolarWm2: 430,
  },
  temperate: {
    id: "temperate",
    label: "Temperate",
    hdd18: 1450,
    cdd18: 420,
    peakHeatDeltaK: 18,
    peakCoolDeltaK: 11,
    peakSolarWm2: 390,
  },
  cold: {
    id: "cold",
    label: "Cold",
    hdd18: 3450,
    cdd18: 360,
    peakHeatDeltaK: 34,
    peakCoolDeltaK: 10,
    peakSolarWm2: 360,
  },
  veryCold: {
    id: "veryCold",
    label: "Very Cold",
    hdd18: 4950,
    cdd18: 140,
    peakHeatDeltaK: 42,
    peakCoolDeltaK: 8,
    peakSolarWm2: 310,
  },
};

export interface EnergyAndCostOptions {
  readonly climate?: ClimateZoneId;
  readonly unitCostScale?: number;
  readonly wallUValue?: number;
  readonly glazingUValue?: number;
  readonly roofUValue?: number;
  readonly slabUValue?: number;
  readonly shgc?: number;
}

export interface UniformatLineItem {
  readonly code: string;
  readonly division: string;
  readonly unit: "m2" | "m" | "ea";
  readonly quantity: number;
  readonly unitCostUsd: number;
  readonly totalCostUsd: number;
  readonly embodiedCarbonKg: number;
}

export interface EnergyAndCostReport {
  readonly climate: ClimateZoneId;
  readonly grossFloorAreaM2: number;
  readonly exteriorWallAreaM2: number;
  readonly glazingAreaM2: number;
  readonly roofAreaM2: number;
  readonly wwrPct: number;
  readonly weightedEnvelopeU: number;
  readonly peakHeatingKw: number;
  readonly peakCoolingKw: number;
  readonly euiKwhM2Yr: number;
  readonly totalCostUsd: number;
  readonly costPerM2Usd: number;
  readonly totalEmbodiedCarbonKg: number;
  readonly lineItems: readonly UniformatLineItem[];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function elementAreaM2(model: ElementModel, el: ReturnType<ElementModel["elements"]>[number]): number {
  const paramArea = Number(el.parameters.area ?? el.parameters.areaM2 ?? 0);
  if (Number.isFinite(paramArea) && paramArea > 0) {
    return paramArea > 5000 ? paramArea / 1e6 : paramArea;
  }
  if (el.location?.kind === "line") {
    const len = Math.hypot(
      el.location.end.x - el.location.start.x,
      el.location.end.y - el.location.start.y,
    );
    const widthMm = Number(el.parameters.width ?? model.type(el.typeId)?.values.width ?? 4000);
    return (len * Math.max(1000, widthMm)) / 1e6;
  }
  if (el.location?.kind === "boundary" && el.location.points.length >= 3) {
    const pts = el.location.points;
    let twice = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      twice += a.x * b.y - b.x * a.y;
    }
    return Math.abs(twice) * 0.5 / 1e6;
  }
  return 0;
}

/**
 * Evaluate whole-building operational energy (WWR, peak HVAC kW, EUI kWh/m2*yr)
 * and UNIFORMAT II / CSI elemental cost + embodied carbon breakdown.
 */
export function evaluateBuildingEnergyAndCost(
  model: ElementModel,
  options: EnergyAndCostOptions = {},
): EnergyAndCostReport {
  const climateId: ClimateZoneId = options.climate ?? "temperate";
  const climate = CLIMATE_PRESETS[climateId];
  const costScale = Math.max(0.25, options.unitCostScale ?? 1.0);
  const wallU = Math.max(0.08, options.wallUValue ?? 0.32);
  const glassU = Math.max(0.5, options.glazingUValue ?? 1.8);
  const roofU = Math.max(0.08, options.roofUValue ?? 0.22);
  const slabU = Math.max(0.1, options.slabUValue ?? 0.28);
  const shgc = Math.max(0.15, Math.min(0.85, options.shgc ?? 0.42));

  const walls = model.elementsOfCategory("wall");
  const windows = model.elementsOfCategory("window");
  const doors = model.elementsOfCategory("door");
  const floors = model.elementsOfCategory("floor");
  const roofs = model.elementsOfCategory("roof");
  const columns = model.elementsOfCategory("column");
  const beams = model.elementsOfCategory("beam");

  let grossWallAreaM2 = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const w of walls) {
    if (w.location?.kind !== "line") continue;
    const lenMm = Math.hypot(w.location.end.x - w.location.start.x, w.location.end.y - w.location.start.y);
    const heightMm = Number(w.parameters.height ?? model.type(w.typeId)?.values.height ?? 3000);
    grossWallAreaM2 += (lenMm * Math.max(300, heightMm)) / 1e6;
    for (const p of [w.location.start, w.location.end]) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }

  let glazingAreaM2 = 0;
  for (const win of windows) {
    const ty = model.type(win.typeId);
    const ww = Number(win.parameters[WIDTH_PARAMETER] ?? ty?.values[WIDTH_PARAMETER] ?? 1200);
    const wh = Number(win.parameters[HEIGHT_PARAMETER] ?? ty?.values[HEIGHT_PARAMETER] ?? 1400);
    glazingAreaM2 += (Math.max(200, ww) * Math.max(200, wh)) / 1e6;
  }

  let doorAreaM2 = 0;
  for (const d of doors) {
    const ty = model.type(d.typeId);
    const dw = Number(d.parameters[WIDTH_PARAMETER] ?? ty?.values[WIDTH_PARAMETER] ?? 915);
    const dh = Number(d.parameters[HEIGHT_PARAMETER] ?? ty?.values[HEIGHT_PARAMETER] ?? 2135);
    doorAreaM2 += (Math.max(300, dw) * Math.max(600, dh)) / 1e6;
  }

  let floorAreaM2 = 0;
  for (const f of floors) floorAreaM2 += elementAreaM2(model, f);
  const footprintAreaM2 =
    Number.isFinite(minX) && maxX > minX && maxY > minY
      ? ((maxX - minX) * (maxY - minY)) / 1e6
      : 0;
  const grossFloorAreaM2 = Math.max(1, floorAreaM2 > 1 ? floorAreaM2 : footprintAreaM2 || 100);

  let roofAreaM2 = 0;
  for (const r of roofs) roofAreaM2 += elementAreaM2(model, r);
  if (roofAreaM2 < 1) roofAreaM2 = Math.max(grossFloorAreaM2, footprintAreaM2);

  let structuralLenM = 0;
  for (const c of columns) {
    const ch = Number(c.parameters.height ?? model.type(c.typeId)?.values.height ?? 3000);
    structuralLenM += Math.max(1000, ch) / 1000;
  }
  for (const b of beams) {
    if (b.location?.kind === "line") {
      structuralLenM +=
        Math.hypot(b.location.end.x - b.location.start.x, b.location.end.y - b.location.start.y) / 1000;
    }
  }

  // Approximate exterior wall share if not explicitly tagged
  const extWallGrossM2 = Math.max(glazingAreaM2 + doorAreaM2, grossWallAreaM2 * 0.62);
  const opaqueExtWallM2 = Math.max(0, extWallGrossM2 - glazingAreaM2 - doorAreaM2);
  const interiorWallM2 = Math.max(0, grossWallAreaM2 - extWallGrossM2);
  const wwrPct = extWallGrossM2 > 1e-3 ? Math.min(95, (glazingAreaM2 / extWallGrossM2) * 100) : 0;

  const totalEnvArea = Math.max(1, opaqueExtWallM2 + glazingAreaM2 + doorAreaM2 + roofAreaM2 + grossFloorAreaM2);
  const uaTotal =
    opaqueExtWallM2 * wallU +
    glazingAreaM2 * glassU +
    doorAreaM2 * 1.4 +
    roofAreaM2 * roofU +
    grossFloorAreaM2 * slabU;
  const weightedEnvelopeU = uaTotal / totalEnvArea;

  // Ventilation & infiltration heat loss (0.35 ACH at 3.0m height)
  const volumeM3 = grossFloorAreaM2 * 3.0;
  const ventUA = 0.34 * 0.35 * volumeM3;
  const totalUA = uaTotal + ventUA;

  const peakHeatingKw = (totalUA * climate.peakHeatDeltaK) / 1000;
  const internalGainKw = grossFloorAreaM2 * 0.012;
  const solarGainKw = (glazingAreaM2 * shgc * climate.peakSolarWm2) / 1000;
  const peakCoolingKw = Math.max(0, (totalUA * climate.peakCoolDeltaK) / 1000 + solarGainKw + internalGainKw);

  const annualHeatingKwh = (totalUA * climate.hdd18 * 24) / 1000 / 0.92;
  const annualCoolingKwh = ((totalUA * climate.cdd18 * 24) / 1000 + solarGainKw * 850) / 3.2;
  const lightingAndPlugKwh = grossFloorAreaM2 * 36;
  const dhwKwh = grossFloorAreaM2 * 14;
  const euiKwhM2Yr = (annualHeatingKwh + annualCoolingKwh + lightingAndPlugKwh + dhwKwh) / grossFloorAreaM2;

  const lineItems: UniformatLineItem[] = [
    {
      code: "A10",
      division: "A10-Foundations",
      unit: "m2",
      quantity: round1(grossFloorAreaM2),
      unitCostUsd: round2(185 * costScale),
      totalCostUsd: Math.round(grossFloorAreaM2 * 185 * costScale),
      embodiedCarbonKg: Math.round(grossFloorAreaM2 * 128),
    },
    {
      code: "B10",
      division: "B10-Superstructure",
      unit: "m",
      quantity: round1(Math.max(0, structuralLenM)),
      unitCostUsd: round2(240 * costScale),
      totalCostUsd: Math.round(Math.max(0, structuralLenM) * 240 * costScale),
      embodiedCarbonKg: Math.round(Math.max(0, structuralLenM) * 95),
    },
    {
      code: "B20",
      division: "B20-Enclosure",
      unit: "m2",
      quantity: round1(extWallGrossM2),
      unitCostUsd: round2((opaqueExtWallM2 * 310 + glazingAreaM2 * 640 + doorAreaM2 * 490) / Math.max(1, extWallGrossM2) * costScale),
      totalCostUsd: Math.round((opaqueExtWallM2 * 310 + glazingAreaM2 * 640 + doorAreaM2 * 490) * costScale),
      embodiedCarbonKg: Math.round(opaqueExtWallM2 * 82 + glazingAreaM2 * 145 + doorAreaM2 * 68),
    },
    {
      code: "B30",
      division: "B30-Roofing",
      unit: "m2",
      quantity: round1(roofAreaM2),
      unitCostUsd: round2(195 * costScale),
      totalCostUsd: Math.round(roofAreaM2 * 195 * costScale),
      embodiedCarbonKg: Math.round(roofAreaM2 * 64),
    },
    {
      code: "C10",
      division: "C10-Interiors",
      unit: "m2",
      quantity: round1(interiorWallM2),
      unitCostUsd: round2(145 * costScale),
      totalCostUsd: Math.round(interiorWallM2 * 145 * costScale),
      embodiedCarbonKg: Math.round(interiorWallM2 * 34),
    },
    {
      code: "D30",
      division: "D30-HVAC-MEP",
      unit: "m2",
      quantity: round1(grossFloorAreaM2),
      unitCostUsd: round2(265 * costScale),
      totalCostUsd: Math.round(grossFloorAreaM2 * 265 * costScale),
      embodiedCarbonKg: Math.round(grossFloorAreaM2 * 52),
    },
  ];

  const totalCostUsd = lineItems.reduce((acc, row) => acc + row.totalCostUsd, 0);
  const totalEmbodiedCarbonKg = lineItems.reduce((acc, row) => acc + row.embodiedCarbonKg, 0);

  return {
    climate: climateId,
    grossFloorAreaM2: round1(grossFloorAreaM2),
    exteriorWallAreaM2: round1(extWallGrossM2),
    glazingAreaM2: round1(glazingAreaM2),
    roofAreaM2: round1(roofAreaM2),
    wwrPct: round1(wwrPct),
    weightedEnvelopeU: round2(weightedEnvelopeU),
    peakHeatingKw: round1(peakHeatingKw),
    peakCoolingKw: round1(peakCoolingKw),
    euiKwhM2Yr: round1(euiKwhM2Yr),
    totalCostUsd,
    costPerM2Usd: Math.round(totalCostUsd / Math.max(1, grossFloorAreaM2)),
    totalEmbodiedCarbonKg,
    lineItems,
  };
}

/** Format the UNIFORMAT value-engineering breakdown as RFC-4180 CSV. */
export function formatValueEngineeringCsv(report: EnergyAndCostReport): string {
  const lines = [
    "code,division,quantity,unit,unitCostUsd,totalCostUsd,embodiedCarbonKg",
    ...report.lineItems.map((r) =>
      [r.code, `"${r.division}"`, r.quantity, r.unit, r.unitCostUsd, r.totalCostUsd, r.embodiedCarbonKg].join(","),
    ),
    [
      "SUMMARY",
      `"Climate=${report.climate} EUI=${report.euiKwhM2Yr}kWh/m2yr WWR=${report.wwrPct}% PeakHeat=${report.peakHeatingKw}kW PeakCool=${report.peakCoolingKw}kW"`,
      report.grossFloorAreaM2,
      "m2",
      report.costPerM2Usd,
      report.totalCostUsd,
      report.totalEmbodiedCarbonKg,
    ].join(","),
  ];
  return lines.join("\n") + "\n";
}
