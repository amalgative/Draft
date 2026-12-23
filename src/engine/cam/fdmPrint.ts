import type { Drawing } from "../scene/drawing";
import { sliceDrawingForFdm, sliceToGcode, type FdmInfillPattern, type FdmSlicedLayer, type FdmSliceResult } from "./fdmSlicer";

export type { FdmInfillPattern, FdmSlicedLayer, FdmSliceResult };
export { sliceDrawingForFdm, sliceToGcode };

export const FDM_PRINTER_PRESETS = [
  { id: "bambuP1S", name: "Bambu Lab P1S / X1C", bedX: 256, bedY: 256, bedZ: 256 },
  { id: "prusaMk4", name: "Prusa MK4", bedX: 250, bedY: 210, bedZ: 220 },
  { id: "ender3", name: "Ender-3 / 220×220", bedX: 220, bedY: 220, bedZ: 250 },
  { id: "voron350", name: "Voron 2.4 (350)", bedX: 350, bedY: 350, bedZ: 350 },
  { id: "custom", name: "Custom", bedX: 220, bedY: 220, bedZ: 250 },
] as const;

export type FdmPrinterPresetId = (typeof FDM_PRINTER_PRESETS)[number]["id"];

export const FDM_MATERIALS = [
  { id: "pla", name: "PLA", nozzleTempC: 210, bedTempC: 60, densityGCm3: 1.24 },
  { id: "petg", name: "PETG", nozzleTempC: 240, bedTempC: 80, densityGCm3: 1.27 },
  { id: "abs", name: "ABS", nozzleTempC: 255, bedTempC: 100, densityGCm3: 1.04 },
  { id: "tpu", name: "TPU 95A", nozzleTempC: 225, bedTempC: 50, densityGCm3: 1.21 },
  { id: "asa", name: "ASA", nozzleTempC: 260, bedTempC: 105, densityGCm3: 1.07 },
] as const;

export type FdmMaterialId = (typeof FDM_MATERIALS)[number]["id"];

export interface FdmPrintSettings {
  printerId: FdmPrinterPresetId;
  bedX: number;
  bedY: number;
  bedZ: number;
  materialId: FdmMaterialId;
  nozzleMm: number;
  layerHeightMm: number;
  wallLoops: number;
  infillPct: number;
  infillPattern: FdmInfillPattern;
  autoArrange: boolean;
  printSpeedMmS: number;
  nozzleTempC: number;
  bedTempC: number;
  supports: boolean;
  brim: boolean;
}

export const DEFAULT_FDM_SETTINGS: FdmPrintSettings = {
  printerId: "bambuP1S",
  bedX: 256,
  bedY: 256,
  bedZ: 256,
  materialId: "pla",
  nozzleMm: 0.4,
  layerHeightMm: 0.2,
  wallLoops: 3,
  infillPct: 20,
  infillPattern: "gyroid",
  autoArrange: true,
  printSpeedMmS: 120,
  nozzleTempC: 210,
  bedTempC: 60,
  supports: false,
  brim: true,
};

export type FdmWarningCode = "no_geometry" | "exceeds_bed" | "layer_too_thick";

export interface FdmAnalysis {
  widthMm: number;
  depthMm: number;
  heightMm: number;
  fitsBed: boolean;
  layerCount: number;
  filamentMeters: number;
  filamentGrams: number;
  estimatedMinutes: number;
  warnings: readonly FdmWarningCode[];
}

export function analyzeFdmPart(
  drawing: Drawing | undefined,
  settings: FdmPrintSettings,
): FdmAnalysis {
  const warnings: FdmWarningCode[] = [];
  if (settings.layerHeightMm > settings.nozzleMm * 0.8) {
    warnings.push("layer_too_thick");
  }

  const ext = drawing ? drawing.extents() : null;
  if (!drawing || !ext) {
    warnings.push("no_geometry");
    return {
      widthMm: 0,
      depthMm: 0,
      heightMm: 0,
      fitsBed: true,
      layerCount: 0,
      filamentMeters: 0,
      filamentGrams: 0,
      estimatedMinutes: 0,
      warnings,
    };
  }

  const widthMm = Math.max(0.1, Math.round((ext.maxX - ext.minX) * 10) / 10);
  const depthMm = Math.max(0.1, Math.round((ext.maxY - ext.minY) * 10) / 10);
  let maxHeight = 0;
  for (const e of drawing.modelSpace().all()) {
    if (e.type === "solid" && e.primitive.kind === "extrusion") {
      maxHeight = Math.max(maxHeight, Math.abs(e.primitive.height));
    } else if (e.type === "solid" && e.primitive.kind === "box") {
      maxHeight = Math.max(maxHeight, Math.abs(e.primitive.height));
    }
  }
  const heightMm = maxHeight > 0 ? Math.round(maxHeight * 10) / 10 : 20;
  const fitsBed = widthMm <= settings.bedX && depthMm <= settings.bedY && heightMm <= settings.bedZ;
  if (!fitsBed) warnings.push("exceeds_bed");

  const layerH = Math.max(0.05, settings.layerHeightMm);
  const layerCount = Math.max(1, Math.ceil(heightMm / layerH));
  const areaMm2 = widthMm * depthMm;
  const perimeterMm = 2 * (widthMm + depthMm);
  const wallVolPerLayer = perimeterMm * settings.wallLoops * settings.nozzleMm * layerH;
  const infillVolPerLayer = areaMm2 * (Math.max(0, Math.min(100, settings.infillPct)) / 100) * layerH;
  const solidVolMm3 = Math.max(1, (wallVolPerLayer + infillVolPerLayer) * layerCount * (settings.supports ? 1.15 : 1));
  const filamentAreaMm2 = Math.PI * (1.75 / 2) * (1.75 / 2);
  const filamentMeters = Math.round((solidVolMm3 / filamentAreaMm2 / 1000) * 100) / 100;
  const mat = FDM_MATERIALS.find((m) => m.id === settings.materialId) ?? FDM_MATERIALS[0];
  const filamentGrams = Math.round((solidVolMm3 / 1000) * mat.densityGCm3 * 10) / 10;
  const pathLengthMm = (perimeterMm * settings.wallLoops + (areaMm2 / Math.max(1, settings.nozzleMm * 4)) * (settings.infillPct / 100)) * layerCount;
  const estimatedMinutes = Math.max(1, Math.round(pathLengthMm / Math.max(10, settings.printSpeedMmS) / 60 * 1.25));

  return {
    widthMm,
    depthMm,
    heightMm,
    fitsBed,
    layerCount,
    filamentMeters,
    filamentGrams,
    estimatedMinutes,
    warnings,
  };
}

export function generateFdmGcode(
  drawing: Drawing | undefined,
  settings: FdmPrintSettings,
): { gcode: string; lineCount: number; layerCount: number } {
  const sliced = sliceDrawingForFdm(drawing, settings);
  if (sliced.layers.length > 0) {
    return sliceToGcode(sliced, settings);
  }
  const analysis = analyzeFdmPart(drawing, settings);
  const w = Math.max(10, Math.min(settings.bedX - 4, analysis.widthMm || 40));
  const d = Math.max(10, Math.min(settings.bedY - 4, analysis.depthMm || 40));
  const x0 = Math.round(((settings.bedX - w) / 2) * 100) / 100;
  const y0 = Math.round(((settings.bedY - d) / 2) * 100) / 100;
  const x1 = Math.round((x0 + w) * 100) / 100;
  const y1 = Math.round((y0 + d) * 100) / 100;
  const feed = Math.round(settings.printSpeedMmS * 60);
  const lines: string[] = [
    "; Amalgative Draft FDM Export",
    `; Size: ${analysis.widthMm}x${analysis.depthMm}x${analysis.heightMm}mm`,
    `; Layers: ${analysis.layerCount}, LayerHeight: ${settings.layerHeightMm}mm`,
    "G90",
    "M82",
    `M140 S${settings.bedTempC}`,
    `M104 S${settings.nozzleTempC}`,
    `M190 S${settings.bedTempC}`,
    `M109 S${settings.nozzleTempC}`,
    "G28",
    "G92 E0",
    "G1 Z2.0 F3000",
    "G1 X5 Y10 Z0.28 F3000",
    "G1 X5 Y100 Z0.28 F1500 E10",
    "G92 E0",
  ];

  let e = 0;
  const maxSampleLayers = Math.min(analysis.layerCount, 250);
  const eStep = Math.round((settings.nozzleMm * settings.layerHeightMm * 0.42) * 1000) / 1000;
  for (let i = 1; i <= maxSampleLayers; i++) {
    const z = Math.round(i * settings.layerHeightMm * 100) / 100;
    lines.push(`;LAYER:${i}`);
    lines.push(`G1 Z${z} F1800`);
    lines.push(`G0 X${x0} Y${y0} F6000`);
    e = Math.round((e + w * eStep) * 1000) / 1000;
    lines.push(`G1 X${x1} Y${y0} E${e} F${feed}`);
    e = Math.round((e + d * eStep) * 1000) / 1000;
    lines.push(`G1 X${x1} Y${y1} E${e} F${feed}`);
    e = Math.round((e + w * eStep) * 1000) / 1000;
    lines.push(`G1 X${x0} Y${y1} E${e} F${feed}`);
    e = Math.round((e + d * eStep) * 1000) / 1000;
    lines.push(`G1 X${x0} Y${y0} E${e} F${feed}`);
  }

  lines.push(
    "M104 S0",
    "M140 S0",
    "G91",
    "G1 E-2 F2700",
    "G1 Z10 F3000",
    "G90",
    "G1 X0 Y200 F3000",
    "M84",
  );

  return {
    gcode: lines.join("\n"),
    lineCount: lines.length,
    layerCount: analysis.layerCount,
  };
}
