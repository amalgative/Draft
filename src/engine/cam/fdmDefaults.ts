import type { FdmInfillPattern } from "./fdmSlicer";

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
