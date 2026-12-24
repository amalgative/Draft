/**
 * BIM Quantity Takeoff & Cost Rollup engine (pure domain module).
 *
 * Groups BIM elements by category and computes area (`m²`), volume (`m³`),
 * or count quantities multiplied by editable unit rates, plus deterministic CSV export.
 */

import type { Category } from "../element/category";
import type { ElementModel } from "../element/model";
import { totalThickness, readLayers, LAYERS_PARAMETER } from "../element/wallType";

export interface TakeoffRate {
  readonly unit: "m2" | "m3" | "ea" | "m";
  readonly unitRate: number;
}

export const DEFAULT_TAKEOFF_RATES: Readonly<Record<string, TakeoffRate>> = {
  wall: { unit: "m2", unitRate: 185 },
  floor: { unit: "m3", unitRate: 320 },
  roof: { unit: "m2", unitRate: 145 },
  ceiling: { unit: "m2", unitRate: 65 },
  column: { unit: "m3", unitRate: 480 },
  beam: { unit: "m", unitRate: 110 },
  door: { unit: "ea", unitRate: 850 },
  window: { unit: "ea", unitRate: 1150 },
  curtainWall: { unit: "m2", unitRate: 620 },
  stair: { unit: "ea", unitRate: 4200 },
  railing: { unit: "m", unitRate: 210 },
  foundation: { unit: "m3", unitRate: 340 },
};

export interface TakeoffRow {
  readonly category: Category;
  readonly count: number;
  readonly unit: TakeoffRate["unit"];
  readonly quantity: number;
  readonly unitRate: number;
  readonly totalCost: number;
}

export interface TakeoffReport {
  readonly rows: readonly TakeoffRow[];
  readonly grandTotal: number;
}

function polygonAreaMm2(pts: readonly { readonly x: number; readonly y: number }[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

function lineLengthMm(el: { readonly location?: { readonly kind: string; readonly start?: { x: number; y: number }; readonly end?: { x: number; y: number } } }): number {
  if (el.location?.kind !== "line" || !el.location.start || !el.location.end) return 0;
  return Math.hypot(el.location.end.x - el.location.start.x, el.location.end.y - el.location.start.y);
}

/** Build a grouped, subtotaled BIM quantity takeoff & cost rollup report. */
export function buildQuantityTakeoff(
  model: ElementModel,
  overrides: Readonly<Partial<Record<string, Partial<TakeoffRate>>>> = {},
): TakeoffReport {
  const buckets = new Map<Category, { count: number; quantity: number }>();

  for (const el of model.elements()) {
    const ty = model.type(el.typeId);
    const rate = {
      ...(DEFAULT_TAKEOFF_RATES[el.category] ?? { unit: "ea" as const, unitRate: 0 }),
      ...(overrides[el.category] ?? {}),
    };
    let qty = 1;
    if (rate.unit === "m") {
      qty = lineLengthMm(el) / 1000;
    } else if (rate.unit === "m2") {
      if (el.location?.kind === "line") {
        const lenM = lineLengthMm(el) / 1000;
        const hMm = Number(el.parameters.height ?? ty?.values.height ?? 3000);
        qty = lenM * (Math.max(100, hMm) / 1000);
      } else if (el.location?.kind === "boundary") {
        qty = polygonAreaMm2(el.location.points) / 1e6;
      }
    } else if (rate.unit === "m3") {
      if (el.location?.kind === "boundary") {
        const areaM2 = polygonAreaMm2(el.location.points) / 1e6;
        const thickMm = Number(el.parameters.thickness ?? ty?.values.thickness ?? 200);
        qty = areaM2 * (Math.max(50, thickMm) / 1000);
      } else if (el.category === "column") {
        const wMm = Number(el.parameters.width ?? ty?.values.width ?? 300);
        const dMm = Number(el.parameters.depth ?? ty?.values.depth ?? wMm);
        const hMm = Number(el.parameters.height ?? ty?.values.height ?? 3000);
        qty = (wMm / 1000) * (dMm / 1000) * (hMm / 1000);
      } else if (el.category === "wall" && el.location?.kind === "line") {
        const rawLayers = ty?.values[LAYERS_PARAMETER];
        const layers = typeof rawLayers === "string" ? readLayers(rawLayers).layers : [];
        const tMm = layers.length > 0 ? totalThickness(layers) : Number(ty?.values.thickness ?? 200);
        const hMm = Number(el.parameters.height ?? ty?.values.height ?? 3000);
        qty = (lineLengthMm(el) / 1000) * (hMm / 1000) * (tMm / 1000);
      }
    }

    const cur = buckets.get(el.category) ?? { count: 0, quantity: 0 };
    cur.count += 1;
    cur.quantity += Number.isFinite(qty) ? qty : 0;
    buckets.set(el.category, cur);
  }

  const rows: TakeoffRow[] = [];
  let grandTotal = 0;
  for (const [category, agg] of [...buckets.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const rate = {
      ...(DEFAULT_TAKEOFF_RATES[category] ?? { unit: "ea" as const, unitRate: 0 }),
      ...(overrides[category] ?? {}),
    };
    const quantity = Math.round(agg.quantity * 100) / 100;
    const totalCost = Math.round(quantity * rate.unitRate * 100) / 100;
    grandTotal += totalCost;
    rows.push({
      category,
      count: agg.count,
      unit: rate.unit,
      quantity,
      unitRate: rate.unitRate,
      totalCost,
    });
  }

  return { rows, grandTotal: Math.round(grandTotal * 100) / 100 };
}

/** Export a takeoff report as deterministic CSV text. */
export function exportTakeoffCsv(report: TakeoffReport): string {
  const header = "Category,Count,Unit,Quantity,UnitRate,TotalCost";
  const lines = report.rows.map((r) =>
    [r.category, String(r.count), r.unit, r.quantity.toFixed(2), r.unitRate.toFixed(2), r.totalCost.toFixed(2)].join(","),
  );
  lines.push(["TOTAL", "", "", "", "", report.grandTotal.toFixed(2)].join(","));
  return [header, ...lines].join("\n");
}
