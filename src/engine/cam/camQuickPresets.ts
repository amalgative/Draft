import type { Drawing } from "../scene/drawing";
import { entityBounds } from "../scene/entity";
import type { CamMaterialId } from "./feedsAndSpeeds";
import type { CamOperationKind } from "../../state/camSetupStore";
import type { FdmPrintSettings } from "./fdmPrint";

export interface StockFitResult {
  readonly width: number;
  readonly height: number;
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly source: "selection" | "all";
}

/**
 * Compute stock width & height from selected entities (falling back to all model entities)
 * plus a symmetric margin in millimetres. Returns `null` when no bounded geometry exists.
 */
export function computeStockFromDrawing(
  drawing: Drawing | null | undefined,
  marginMm = 10,
): StockFitResult | null {
  if (!drawing) return null;
  const selected = [...drawing.selected]
    .map((id) => drawing.get(id))
    .filter((e): e is NonNullable<typeof e> => Boolean(e));
  const candidates = selected.length > 0 ? selected : [...drawing.modelSpace().all()];
  const source: "selection" | "all" = selected.length > 0 ? "selection" : "all";

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const ent of candidates) {
    const b = entityBounds(ent);
    if (!b) continue;
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;
  const margin = Math.max(0, marginMm);
  const width = Math.max(10, Math.ceil(maxX - minX + margin * 2));
  const height = Math.max(10, Math.ceil(maxY - minY + margin * 2));
  return { width, height, minX, minY, maxX, maxY, source };
}

export interface CamJobPresetOp {
  readonly kind: CamOperationKind;
  readonly cutDepth: number;
  readonly tabsCount: number;
  readonly stepoverPct: number;
  readonly vBitAngleDeg?: number;
}

export interface CamJobPreset {
  readonly id: "signVcarve" | "sheetThroughCut" | "aluminumPocketDrill";
  readonly material: CamMaterialId;
  readonly stockThickness: number;
  readonly operations: readonly CamJobPresetOp[];
}

export const CAM_JOB_PRESETS: readonly CamJobPreset[] = [
  {
    id: "signVcarve",
    material: "hardwood",
    stockThickness: 18,
    operations: [
      { kind: "vcarve", cutDepth: 3, tabsCount: 0, stepoverPct: 30, vBitAngleDeg: 90 },
      { kind: "profile", cutDepth: 18, tabsCount: 4, stepoverPct: 45 },
    ],
  },
  {
    id: "sheetThroughCut",
    material: "plywood",
    stockThickness: 18,
    operations: [
      { kind: "drill", cutDepth: 12, tabsCount: 0, stepoverPct: 45 },
      { kind: "profile", cutDepth: 18, tabsCount: 4, stepoverPct: 45 },
    ],
  },
  {
    id: "aluminumPocketDrill",
    material: "aluminum6061",
    stockThickness: 10,
    operations: [
      { kind: "drill", cutDepth: 10, tabsCount: 0, stepoverPct: 35 },
      { kind: "pocket", cutDepth: 5, tabsCount: 0, stepoverPct: 30 },
      { kind: "profile", cutDepth: 10, tabsCount: 4, stepoverPct: 35 },
    ],
  },
] as const;

export interface FdmQualityPreset {
  readonly id: "draft" | "standard" | "fine" | "strong";
  readonly patch: Pick<FdmPrintSettings, "layerHeightMm" | "wallLoops" | "infillPct">;
}

export const FDM_QUALITY_PRESETS: readonly FdmQualityPreset[] = [
  { id: "draft", patch: { layerHeightMm: 0.28, wallLoops: 2, infillPct: 15 } },
  { id: "standard", patch: { layerHeightMm: 0.2, wallLoops: 3, infillPct: 20 } },
  { id: "fine", patch: { layerHeightMm: 0.12, wallLoops: 3, infillPct: 25 } },
  { id: "strong", patch: { layerHeightMm: 0.2, wallLoops: 4, infillPct: 40 } },
] as const;

/**
 * Estimate filament length (m) and cost from mass in grams using standard filament density.
 */
export function estimateFdmFilamentMetrics(
  grams: number,
  spoolPricePerKg = 25,
  diameterMm = 1.75,
  densityGPerCm3 = 1.24,
): { readonly lengthMeters: number; readonly estimatedCost: number } {
  const safeGrams = Math.max(0, Number.isFinite(grams) ? grams : 0);
  const volumeCm3 = safeGrams / Math.max(0.1, densityGPerCm3);
  const radiusCm = Math.max(0.05, diameterMm) * 0.05;
  const areaCm2 = Math.PI * radiusCm * radiusCm;
  const lengthCm = volumeCm3 / areaCm2;
  const lengthMeters = Number((lengthCm / 100).toFixed(1));
  const estimatedCost = Number(((safeGrams / 1000) * spoolPricePerKg).toFixed(2));
  return { lengthMeters, estimatedCost };
}
