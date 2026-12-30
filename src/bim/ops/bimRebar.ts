import {
  DEFAULT_APPEARANCE,
  type Entity,
  type LineEntity,
} from "../../engine/scene/entity";
import type { ElementModel } from "../element/model";
import { formatGridCsv } from "./dataLinkAndQa";

/**
 * 3D Reinforced Concrete Rebar Detailing & ACI / BS 8666 Bar-Bending Schedule
 * (`BIMREBAR` / `BARBEND`).
 */

export interface RebarDetailOptions {
  readonly barDiaMm?: number;
  readonly stirrupDiaMm?: number;
  readonly stirrupSpacingMm?: number;
  readonly coverMm?: number;
  readonly levelId?: string;
}

export interface RebarScheduleRow {
  readonly barMark: string;
  readonly hostElementId: string;
  readonly hostCategory: string;
  readonly shapeCode: "00" | "11" | "51";
  readonly diameterMm: number;
  readonly count: number;
  readonly cutLengthMm: number;
  readonly unitMassKg: number;
  readonly totalMassKg: number;
}

export interface RebarDetailReport {
  readonly elementsDetailed: number;
  readonly totalBars: number;
  readonly totalMassKg: number;
  readonly concreteVolumeM3: number;
  readonly steelRatioKgM3: number;
  readonly rows: readonly RebarScheduleRow[];
  readonly previewEntities: readonly Entity[];
}

function kgPerMeter(diaMm: number): number {
  return (diaMm * diaMm) / 162.2;
}

/**
 * Auto-reinforce BIM columns, beams, floor slabs, and foundations with
 * longitudinal bars, seismic 135-deg stirrups, and orthogonal slab meshes.
 */
export function detailBimRebar(
  model: ElementModel,
  nextId: () => string,
  opts: RebarDetailOptions = {},
): RebarDetailReport {
  const mainDia = Math.max(10, Math.min(32, opts.barDiaMm ?? 20));
  const stirrupDia = Math.max(8, Math.min(16, opts.stirrupDiaMm ?? 10));
  const stirrupSpace = Math.max(75, Math.min(300, opts.stirrupSpacingMm ?? 150));
  const cover = Math.max(25, Math.min(75, opts.coverMm ?? 40));

  const rows: RebarScheduleRow[] = [];
  const previewEntities: Entity[] = [];
  let markSeq = 1;
  let elementsDetailed = 0;
  let concreteVolumeM3 = 0;

  const pushRow = (
    hostElementId: string,
    hostCategory: string,
    shapeCode: "00" | "11" | "51",
    diameterMm: number,
    count: number,
    cutLengthMm: number,
  ) => {
    const unitMass = Math.round(kgPerMeter(diameterMm) * (cutLengthMm / 1000) * 100) / 100;
    const totalMass = Math.round(unitMass * count * 100) / 100;
    rows.push({
      barMark: "RB-" + String(markSeq++),
      hostElementId,
      hostCategory,
      shapeCode,
      diameterMm,
      count,
      cutLengthMm: Math.round(cutLengthMm),
      unitMassKg: unitMass,
      totalMassKg: totalMass,
    });
  };

  const addBarLine = (ax: number, ay: number, bx: number, by: number, z: number, color: string) => {
    const line: LineEntity = {
      id: nextId(),
      type: "line",
      layerId: "BIM_REBAR",
      ...DEFAULT_APPEARANCE,
      color,
      a: { x: ax, y: ay },
      b: { x: bx, y: by },
      elevation: z,
    };
    previewEntities.push(line);
  };

  for (const el of model.elements()) {
    if (opts.levelId && el.level !== opts.levelId) continue;
    const lvZ = model.level(el.level)?.elevation ?? 0;
    const ty = model.type(el.typeId);

    if (el.category === "column") {
      const w = Number(el.parameters.width ?? ty?.values.width ?? 400);
      const d = Number(el.parameters.depth ?? ty?.values.depth ?? 400);
      const h = Number(el.parameters.height ?? ty?.values.height ?? 3200);
      const cx = el.location?.kind === "line" ? el.location.start.x : 0;
      const cy = el.location?.kind === "line" ? el.location.start.y : 0;

      elementsDetailed++;
      concreteVolumeM3 += (w / 1000) * (d / 1000) * (h / 1000);

      // Longitudinal bars (4 corner + intermediate if >= 450mm) + 40d lap splice
      const longCount = w >= 450 || d >= 450 ? 8 : 4;
      const lapLen = h + 40 * mainDia;
      pushRow(el.id, "column", "00", mainDia, longCount, lapLen);

      // Closed seismic 135-deg ties (Shape 51)
      const tieW = Math.max(80, w - cover * 2);
      const tieD = Math.max(80, d - cover * 2);
      const hookLen = 2 * Math.max(75, 10 * stirrupDia);
      const tieCutLen = 2 * (tieW + tieD) + hookLen;
      const tieCount = Math.max(3, Math.ceil(h / stirrupSpace) + 1);
      pushRow(el.id, "column", "51", stirrupDia, tieCount, tieCutLen);

      // Preview tie rectangle at mid-height
      const x0 = cx - tieW * 0.5;
      const x1 = cx + tieW * 0.5;
      const y0 = cy - tieD * 0.5;
      const y1 = cy + tieD * 0.5;
      addBarLine(x0, y0, x1, y0, lvZ + h * 0.5, "#dc2626");
      addBarLine(x1, y0, x1, y1, lvZ + h * 0.5, "#dc2626");
      addBarLine(x1, y1, x0, y1, lvZ + h * 0.5, "#dc2626");
      addBarLine(x0, y1, x0, y0, lvZ + h * 0.5, "#dc2626");
    } else if (el.category === "beam" && el.location?.kind === "line") {
      const { start, end } = el.location;
      const span = Math.hypot(end.x - start.x, end.y - start.y);
      if (span < 300) continue;
      const w = Number(el.parameters.width ?? ty?.values.width ?? 300);
      const d = Number(el.parameters.depth ?? ty?.values.depth ?? 500);
      elementsDetailed++;
      concreteVolumeM3 += (w / 1000) * (d / 1000) * (span / 1000);

      // Bottom tension bars (Shape 00) + Top negative-moment bars with 90-deg hooks (Shape 11)
      pushRow(el.id, "beam", "00", mainDia, 3, Math.max(300, span - cover * 2));
      pushRow(el.id, "beam", "11", mainDia, 2, span + 24 * mainDia);

      // Closed shear stirrups (Shape 51)
      const stW = Math.max(80, w - cover * 2);
      const stD = Math.max(120, d - cover * 2);
      const stCutLen = 2 * (stW + stD) + 20 * stirrupDia;
      const stCount = Math.max(3, Math.ceil(span / stirrupSpace) + 1);
      pushRow(el.id, "beam", "51", stirrupDia, stCount, stCutLen);

      addBarLine(start.x, start.y, end.x, end.y, lvZ + 2800, "#dc2626");
    } else if (
      (el.category === "floor" || el.category === "foundation") &&
      el.location?.kind === "boundary" &&
      el.location.points.length >= 3
    ) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of el.location.points) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const spanX = maxX - minX;
      const spanY = maxY - minY;
      if (spanX < 400 || spanY < 400) continue;

      const thick = Number(el.parameters.thickness ?? ty?.values.thickness ?? (el.category === "foundation" ? 450 : 200));
      const meshCover = el.category === "foundation" ? Math.max(50, cover) : cover;
      const meshSpacing = 200;
      const meshDia = el.category === "foundation" ? Math.max(16, mainDia - 4) : 12;

      elementsDetailed++;
      concreteVolumeM3 += (spanX / 1000) * (spanY / 1000) * (thick / 1000);

      const xBarCount = Math.max(2, Math.ceil(spanY / meshSpacing) + 1) * 2;
      const yBarCount = Math.max(2, Math.ceil(spanX / meshSpacing) + 1) * 2;
      pushRow(el.id, el.category, "00", meshDia, xBarCount, Math.max(300, spanX - meshCover * 2));
      pushRow(el.id, el.category, "00", meshDia, yBarCount, Math.max(300, spanY - meshCover * 2));

      // Representative orthogonal mesh preview lines
      const previewStep = Math.max(800, Math.min(spanX, spanY) / 4);
      for (let y = minY + meshCover; y <= maxY - meshCover; y += previewStep) {
        addBarLine(minX + meshCover, y, maxX - meshCover, y, lvZ + 40, "#ef4444");
      }
      for (let x = minX + meshCover; x <= maxX - meshCover; x += previewStep) {
        addBarLine(x, minY + meshCover, x, maxY - meshCover, lvZ + 55, "#f97316");
      }
    }
  }

  const totalBars = rows.reduce((s, r) => s + r.count, 0);
  const totalMassKg = Math.round(rows.reduce((s, r) => s + r.totalMassKg, 0) * 10) / 10;
  const volRounded = Math.round(concreteVolumeM3 * 100) / 100;
  const steelRatioKgM3 = volRounded > 0 ? Math.round((totalMassKg / volRounded) * 10) / 10 : 0;

  return {
    elementsDetailed,
    totalBars,
    totalMassKg,
    concreteVolumeM3: volRounded,
    steelRatioKgM3,
    rows,
    previewEntities,
  };
}

/** Build a 2D Bar-Bending Schedule (BBS) grid for CSV or Amalgative Sequence push. */
export function formatRebarBbsGrid(report: RebarDetailReport): string[][] {
  return [
    ["barMark", "hostElementId", "hostCategory", "shapeCode", "diameterMm", "count", "cutLengthMm", "totalMassKg"],
    ...report.rows.map((r) => [
      r.barMark,
      r.hostElementId,
      r.hostCategory,
      r.shapeCode,
      String(r.diameterMm),
      String(r.count),
      String(r.cutLengthMm),
      String(r.totalMassKg),
    ]),
  ];
}

export function formatRebarBbsCsv(report: RebarDetailReport): string {
  return formatGridCsv(formatRebarBbsGrid(report));
}
