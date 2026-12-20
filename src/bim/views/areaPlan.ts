/**
 * Area Plans (Gross / Rentable / Net) & Program Variance Schedules (BIM 3.0 Phase D).
 */

import type { Element } from "../element/element";
import { enclosingLoopEdges, insetLoop } from "../element/enclosure";
import { floorArea } from "../element/floor";
import type { ElementModel } from "../element/model";
import { bounds, roomPoint } from "../element/room";
import { LAYERS_PARAMETER, resolvedStack, totalThickness } from "../element/wallType";

export const AREA_PLAN_POLICIES = ["gross", "rentable", "net"] as const;
export type AreaPlanPolicy = (typeof AREA_PLAN_POLICIES)[number];

export interface AreaProgramTarget {
  readonly id: string;
  readonly department: string;
  readonly policy: AreaPlanPolicy;
  readonly targetAreaM2: number;
}

export interface AreaPlanRow {
  readonly roomId: string;
  readonly number: string;
  readonly name: string;
  readonly department: string;
  readonly levelName: string;
  readonly netAreaM2: number;
  readonly rentableAreaM2: number;
  readonly grossAreaM2: number;
}

export interface ProgramVarianceRow {
  readonly department: string;
  readonly policy: AreaPlanPolicy;
  readonly actualAreaM2: number;
  readonly targetAreaM2: number;
  readonly varianceM2: number;
  readonly variancePct: number;
}

function wallThicknessOf(model: ElementModel, wallId: string): number {
  const el = model.element(wallId);
  if (!el) return 0;
  const typeObj = model.type(el.typeId);
  const { layers } = resolvedStack(
    typeObj?.values[LAYERS_PARAMETER] ?? null,
    typeObj?.values["thickness"] ?? null,
  );
  return totalThickness(layers);
}

/**
 * Compute Net (interior finish face), Rentable (wall centerline), and Gross (exterior face)
 * areas in m² for a room bounded by walls.
 */
export function computeRoomAreasByPolicy(
  model: ElementModel,
  room: Element,
): { netM2: number; rentableM2: number; grossM2: number } | null {
  const at = roomPoint(room);
  if (!at) return null;
  const sameLevel = (e: Element) => e.level === room.level && bounds(e);
  const found = enclosingLoopEdges(model, at, sameLevel);
  if (!found || found.points.length < 3) return null;

  const halves = found.walls.map((wId) => wallThicknessOf(model, wId) / 2);
  const rentableMm2 = floorArea(found.points);
  const netPoly = insetLoop(found.points, halves);
  const grossPoly = insetLoop(
    found.points,
    halves.map((h) => -h),
  );

  const netMm2 = netPoly ? floorArea(netPoly) : rentableMm2;
  const grossMm2 = grossPoly ? floorArea(grossPoly) : rentableMm2;

  return {
    netM2: netMm2 / 1e6,
    rentableM2: rentableMm2 / 1e6,
    grossM2: grossMm2 / 1e6,
  };
}

export function buildAreaPlanSchedule(model: ElementModel): AreaPlanRow[] {
  const rows: AreaPlanRow[] = [];
  for (const room of model.elementsOfCategory("room")) {
    const areas = computeRoomAreasByPolicy(model, room);
    if (!areas) continue;
    const lvl = model.level(room.level);
    rows.push({
      roomId: room.id,
      number: String(room.parameters["number"] ?? ""),
      name: String(room.parameters["name"] ?? room.id),
      department: String(room.parameters["department"] ?? "General"),
      levelName: lvl?.name ?? room.level,
      netAreaM2: areas.netM2,
      rentableAreaM2: areas.rentableM2,
      grossAreaM2: areas.grossM2,
    });
  }
  return rows.sort((a, b) =>
    a.number.localeCompare(b.number, undefined, { numeric: true }) ||
    a.name.localeCompare(b.name),
  );
}

export function buildProgramVariance(
  rows: readonly AreaPlanRow[],
  targets: readonly AreaProgramTarget[],
): ProgramVarianceRow[] {
  return targets.map((tgt) => {
    const deptKey = tgt.department.trim().toLowerCase();
    const matching = rows.filter((r) => r.department.trim().toLowerCase() === deptKey);
    const actualAreaM2 = matching.reduce((sum, r) => {
      if (tgt.policy === "net") return sum + r.netAreaM2;
      if (tgt.policy === "gross") return sum + r.grossAreaM2;
      return sum + r.rentableAreaM2;
    }, 0);
    const varianceM2 = actualAreaM2 - tgt.targetAreaM2;
    const variancePct =
      tgt.targetAreaM2 > 0 ? (varianceM2 / tgt.targetAreaM2) * 100 : 0;
    return {
      department: tgt.department,
      policy: tgt.policy,
      actualAreaM2,
      targetAreaM2: tgt.targetAreaM2,
      varianceM2,
      variancePct,
    };
  });
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function exportAreaPlanCsv(
  rows: readonly AreaPlanRow[],
  variance: readonly ProgramVarianceRow[],
): string {
  const lines: string[] = [
    ["Number", "Name", "Department", "Level", "NetM2", "RentableM2", "GrossM2"].join(","),
  ];
  for (const r of rows) {
    lines.push(
      [
        r.number,
        r.name,
        r.department,
        r.levelName,
        r.netAreaM2.toFixed(2),
        r.rentableAreaM2.toFixed(2),
        r.grossAreaM2.toFixed(2),
      ]
        .map(csvCell)
        .join(","),
    );
  }
  if (variance.length > 0) {
    lines.push("");
    lines.push(["Department", "Policy", "ActualM2", "TargetM2", "VarianceM2", "VariancePct"].join(","));
    for (const v of variance) {
      lines.push(
        [
          v.department,
          v.policy,
          v.actualAreaM2.toFixed(2),
          v.targetAreaM2.toFixed(2),
          v.varianceM2.toFixed(2),
          v.variancePct.toFixed(1),
        ]
          .map(csvCell)
          .join(","),
      );
    }
  }
  return lines.join("\n");
}
