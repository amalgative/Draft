import {
  DEFAULT_APPEARANCE,
  makeCircle,
  type Entity,
  type LineEntity,
  type PolylineEntity,
} from "../../engine/scene/entity";
import {
  makeExtrudedPolygonSolid,
  makeQuadSlabSolid,
} from "../../engine/graph/meshSolidHelper";
import type { ElementModel } from "../element/model";
import { formatGridCsv } from "./dataLinkAndQa";

/**
 * 4D Construction Crane Reach, Lift-Capacity Chart & Site Logistics Planner
 * (`CRANEREACH` / `SITELAYOUT` / `CRANE`).
 */

export type CranePresetKind = "Tower45m" | "Mobile60m";

export interface CraneSpec {
  readonly kind: CranePresetKind;
  readonly maxRadiusM: number;
  readonly maxCapacityTon: number;
  readonly tipLoadTon: number;
  readonly mastHeightM: number;
}

export interface CraneLiftPick {
  readonly elementId: string;
  readonly category: string;
  readonly radiusM: number;
  readonly weightTon: number;
  readonly capacityAtRadiusTon: number;
  readonly utilizationPct: number;
  readonly status: "ok" | "over-capacity" | "out-of-reach";
}

export interface CraneLogisticsReport {
  readonly crane: CraneSpec;
  readonly baseXMm: number;
  readonly baseYMm: number;
  readonly totalPicks: number;
  readonly okCount: number;
  readonly overCapacityCount: number;
  readonly outOfReachCount: number;
  readonly maxUtilizationPct: number;
  readonly picks: readonly CraneLiftPick[];
  readonly overlayEntities: readonly Entity[];
}

const CRANE_SPECS: Readonly<Record<CranePresetKind, CraneSpec>> = {
  Tower45m: {
    kind: "Tower45m",
    maxRadiusM: 45,
    maxCapacityTon: 12,
    tipLoadTon: 2.8,
    mastHeightM: 32,
  },
  Mobile60m: {
    kind: "Mobile60m",
    maxRadiusM: 60,
    maxCapacityTon: 35,
    tipLoadTon: 3.4,
    mastHeightM: 40,
  },
};

function capacityAtRadiusTon(spec: CraneSpec, radiusM: number): number {
  if (radiusM > spec.maxRadiusM) return 0;
  const r = Math.max(4, radiusM);
  return Math.round(Math.min(spec.maxCapacityTon, (spec.tipLoadTon * spec.maxRadiusM) / r) * 100) / 100;
}

/**
 * Place a 3D tower or mobile crane adjacent to the BIM model footprint, audit
 * heavy structural/prefab lifts against the crane load-radius curve, and emit
 * 3D crane geometry, reach rings, and laydown zone on `BIM_CRANE_LOGISTICS`.
 */
export function planCraneLogistics(
  model: ElementModel,
  nextId: () => string,
  preset: CranePresetKind = "Tower45m",
): CraneLogisticsReport {
  const crane = CRANE_SPECS[preset];
  const heavyCats = new Set(["column", "beam", "floor", "roof", "wall", "stair"]);
  const elements = model.elements().filter((e) => heavyCats.has(e.category));

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const centroids: {
    el: (typeof elements)[number];
    cx: number;
    cy: number;
    cz: number;
    weightTon: number;
  }[] = [];

  for (const el of elements) {
    const lvZ = model.level(el.level)?.elevation ?? 0;
    let cx = 0;
    let cy = 0;
    let lenM = 4;
    if (el.location?.kind === "line") {
      cx = (el.location.start.x + el.location.end.x) * 0.5;
      cy = (el.location.start.y + el.location.end.y) * 0.5;
      lenM = Math.max(1, Math.hypot(el.location.end.x - el.location.start.x, el.location.end.y - el.location.start.y) / 1000);
    } else if (
      (el.location?.kind === "boundary" || el.location?.kind === "polyline") &&
      el.location.points.length > 0
    ) {
      for (const p of el.location.points) {
        cx += p.x;
        cy += p.y;
      }
      cx /= el.location.points.length;
      cy /= el.location.points.length;
      lenM = 6;
    } else if (el.location?.kind === "arc") {
      cx = el.location.center.x;
      cy = el.location.center.y;
      lenM = Math.max(2, (el.location.radius * 2) / 1000);
    }

    if (cx < minX) minX = cx;
    if (cx > maxX) maxX = cx;
    if (cy < minY) minY = cy;
    if (cy > maxY) maxY = cy;

    // Conservative precast/steel/CLT pick weight estimate (metric tons)
    const density = el.category === "beam" || el.category === "column" ? 2.45 : 1.85;
    const volM3 =
      el.category === "wall"
        ? lenM * 0.25 * 3.0
        : el.category === "floor" || el.category === "roof"
          ? Math.max(2.5, lenM * 0.6)
          : lenM * 0.35 * 0.35;
    const weightTon = Math.round(Math.max(0.45, Math.min(18, volM3 * density)) * 100) / 100;
    centroids.push({ el, cx, cy, cz: lvZ + 1800, weightTon });
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 12000;
    minY = 0;
    maxY = 10000;
  }

  // Position crane base clear of SW footprint corner
  const baseXMm = Math.round(minX - 6000);
  const baseYMm = Math.round((minY + maxY) * 0.5);
  const mastH = crane.mastHeightM * 1000;
  const maxRMm = crane.maxRadiusM * 1000;
  const layerId = "BIM_CRANE_LOGISTICS";

  const overlayEntities: Entity[] = [];

  // 1. 3D Tower Crane Mast + Slewing Jib + Counter-Jib solids
  const mastHalf = 900;
  overlayEntities.push(
    makeExtrudedPolygonSolid(
      nextId(),
      layerId,
      "#eab308",
      [
        { x: baseXMm - mastHalf, y: baseYMm - mastHalf },
        { x: baseXMm + mastHalf, y: baseYMm - mastHalf },
        { x: baseXMm + mastHalf, y: baseYMm + mastHalf },
        { x: baseXMm - mastHalf, y: baseYMm + mastHalf },
      ],
      0,
      mastH,
      "crane-mast-3d",
    ),
  );
  // Main jib extending +X across building
  overlayEntities.push(
    makeQuadSlabSolid(
      nextId(),
      layerId,
      "#facc15",
      [
        { x: baseXMm - 11000, y: baseYMm - 700, z: mastH + 1400 },
        { x: baseXMm + maxRMm, y: baseYMm - 500, z: mastH + 1400 },
        { x: baseXMm + maxRMm, y: baseYMm + 500, z: mastH + 1400 },
        { x: baseXMm - 11000, y: baseYMm + 700, z: mastH + 1400 },
      ],
      1400,
      "crane-jib-3d",
    ),
  );

  // 2. Max reach & inner high-capacity radius rings on site ground
  overlayEntities.push({
    ...makeCircle(nextId(), { x: baseXMm, y: baseYMm }, maxRMm, layerId),
    ...DEFAULT_APPEARANCE,
    color: "#f59e0b",
    elevation: 50,
  });
  overlayEntities.push({
    ...makeCircle(nextId(), { x: baseXMm, y: baseYMm }, maxRMm * 0.5, layerId),
    ...DEFAULT_APPEARANCE,
    color: "#22c55e",
    elevation: 50,
  });

  // 3. Material laydown & truck staging pad south of crane
  const laydown: PolylineEntity = {
    id: nextId(),
    type: "polyline",
    layerId,
    ...DEFAULT_APPEARANCE,
    color: "#06b6d4",
    closed: true,
    elevation: 40,
    vertices: [
      { x: baseXMm - 5000, y: baseYMm - 12000, bulge: 0 },
      { x: baseXMm + 7000, y: baseYMm - 12000, bulge: 0 },
      { x: baseXMm + 7000, y: baseYMm - 4500, bulge: 0 },
      { x: baseXMm - 5000, y: baseYMm - 4500, bulge: 0 },
    ],
  };
  overlayEntities.push(laydown);

  // 4. Audit each pick against load-at-radius chart
  const picks: CraneLiftPick[] = [];
  let okCount = 0;
  let overCapacityCount = 0;
  let outOfReachCount = 0;
  let maxUtilizationPct = 0;

  for (const item of centroids) {
    const rM = Math.round((Math.hypot(item.cx - baseXMm, item.cy - baseYMm) / 1000) * 100) / 100;
    const cap = capacityAtRadiusTon(crane, rM);
    const status: CraneLiftPick["status"] =
      rM > crane.maxRadiusM ? "out-of-reach" : item.weightTon > cap ? "over-capacity" : "ok";
    const util = cap > 0 ? Math.round((item.weightTon / cap) * 1000) / 10 : 999;
    if (status === "ok") okCount++;
    else if (status === "over-capacity") overCapacityCount++;
    else outOfReachCount++;
    if (util < 999 && util > maxUtilizationPct) maxUtilizationPct = util;

    picks.push({
      elementId: item.el.id,
      category: item.el.category,
      radiusM: rM,
      weightTon: item.weightTon,
      capacityAtRadiusTon: cap,
      utilizationPct: util,
      status,
    });

    const line: LineEntity = {
      id: nextId(),
      type: "line",
      layerId,
      ...DEFAULT_APPEARANCE,
      color: status === "ok" ? (util > 80 ? "#f59e0b" : "#22c55e") : "#ef4444",
      elevation: Math.round(item.cz),
      a: { x: baseXMm, y: baseYMm },
      b: { x: item.cx, y: item.cy },
    };
    overlayEntities.push(line);
  }

  return {
    crane,
    baseXMm,
    baseYMm,
    totalPicks: picks.length,
    okCount,
    overCapacityCount,
    outOfReachCount,
    maxUtilizationPct,
    picks,
    overlayEntities,
  };
}

export function formatCraneLiftGrid(report: CraneLogisticsReport): string[][] {
  return [
    ["elementId", "category", "radiusM", "weightTon", "capAtRadiusTon", "utilPct", "status"],
    ...report.picks.map((p) => [
      p.elementId,
      p.category,
      String(p.radiusM),
      String(p.weightTon),
      String(p.capacityAtRadiusTon),
      String(p.utilizationPct),
      p.status,
    ]),
  ];
}

export function formatCraneLiftCsv(report: CraneLogisticsReport): string {
  return formatGridCsv(formatCraneLiftGrid(report));
}
