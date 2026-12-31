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
  makeTubePathSolid,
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

    // Realistic prefabricated panel / plank / steel member lift weight estimate (metric tons)
    const weightTon =
      el.category === "wall"
        ? Math.round(Math.max(0.45, Math.min(2.6, Math.min(lenM, 3.6) * 3.0 * 0.14 * 1.4)) * 100) / 100
        : el.category === "floor" || el.category === "roof"
          ? Math.round(Math.max(1.2, Math.min(4.2, Math.min(lenM, 7.2) * 1.2 * 0.22 * 2.2)) * 100) / 100
          : el.category === "stair"
            ? 2.8
            : Math.round(Math.max(0.45, Math.min(2.8, Math.min(lenM, 10) * 0.32 * 0.32 * 2.45)) * 100) / 100;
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

  // 1. Multi-part 3D Tower Crane: slim mast, cathead apex, operator cab, jib, counterweight & hoist hook
  const mastHalf = 550;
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
  // Operator cab offset beside mast top
  overlayEntities.push(
    makeExtrudedPolygonSolid(
      nextId(),
      layerId,
      "#334155",
      [
        { x: baseXMm + mastHalf, y: baseYMm - 1700 },
        { x: baseXMm + mastHalf + 1500, y: baseYMm - 1700 },
        { x: baseXMm + mastHalf + 1500, y: baseYMm - 300 },
        { x: baseXMm + mastHalf, y: baseYMm - 300 },
      ],
      mastH - 2200,
      mastH,
      "crane-cab-3d",
    ),
  );
  // Cathead apex tower above slewing ring
  overlayEntities.push(
    makeExtrudedPolygonSolid(
      nextId(),
      layerId,
      "#ca8a04",
      [
        { x: baseXMm - 420, y: baseYMm - 420 },
        { x: baseXMm + 420, y: baseYMm - 420 },
        { x: baseXMm + 420, y: baseYMm + 420 },
        { x: baseXMm - 420, y: baseYMm + 420 },
      ],
      mastH,
      mastH + 4600,
      "crane-apex-3d",
    ),
  );
  // Slim horizontal slewing jib extending -10m counter-jib to +maxR main jib
  overlayEntities.push(
    makeQuadSlabSolid(
      nextId(),
      layerId,
      "#facc15",
      [
        { x: baseXMm - 10000, y: baseYMm - 450, z: mastH + 850 },
        { x: baseXMm + maxRMm, y: baseYMm - 380, z: mastH + 850 },
        { x: baseXMm + maxRMm, y: baseYMm + 380, z: mastH + 850 },
        { x: baseXMm - 10000, y: baseYMm + 450, z: mastH + 850 },
      ],
      850,
      "crane-jib-3d",
    ),
  );
  // Concrete ballast counterweight at counter-jib tail
  overlayEntities.push(
    makeExtrudedPolygonSolid(
      nextId(),
      layerId,
      "#475569",
      [
        { x: baseXMm - 10400, y: baseYMm - 1200 },
        { x: baseXMm - 7200, y: baseYMm - 1200 },
        { x: baseXMm - 7200, y: baseYMm + 1200 },
        { x: baseXMm - 10400, y: baseYMm + 1200 },
      ],
      mastH - 400,
      mastH + 1700,
      "crane-counterweight-3d",
    ),
  );
  // Guy cables from apex to main jib and counterweight
  overlayEntities.push(
    makeTubePathSolid(
      nextId(),
      layerId,
      "#cbd5e1",
      [
        { x: baseXMm - 8800, y: baseYMm, z: mastH + 900 },
        { x: baseXMm, y: baseYMm, z: mastH + 4500 },
        { x: baseXMm + Math.min(maxRMm * 0.65, 28000), y: baseYMm, z: mastH + 900 },
      ],
      75,
      "crane-guy-cable-3d",
    ),
  );
  // Red trolley, vertical drop hoist cable, and hook block over building centroid
  const pickX = Math.round(Math.max(baseXMm + 4000, Math.min(baseXMm + maxRMm - 2000, (minX + maxX) * 0.5)));
  overlayEntities.push(
    makeExtrudedPolygonSolid(
      nextId(),
      layerId,
      "#dc2626",
      [
        { x: pickX - 550, y: baseYMm - 550 },
        { x: pickX + 550, y: baseYMm - 550 },
        { x: pickX + 550, y: baseYMm + 550 },
        { x: pickX - 550, y: baseYMm + 550 },
      ],
      mastH - 450,
      mastH + 250,
      "crane-trolley-3d",
    ),
  );
  overlayEntities.push(
    makeTubePathSolid(
      nextId(),
      layerId,
      "#e2e8f0",
      [
        { x: pickX, y: baseYMm, z: mastH - 450 },
        { x: pickX, y: baseYMm, z: 7200 },
      ],
      55,
      "crane-hoist-cable-3d",
    ),
  );
  overlayEntities.push(
    makeExtrudedPolygonSolid(
      nextId(),
      layerId,
      "#ef4444",
      [
        { x: pickX - 380, y: baseYMm - 380 },
        { x: pickX + 380, y: baseYMm - 380 },
        { x: pickX + 380, y: baseYMm + 380 },
        { x: pickX - 380, y: baseYMm + 380 },
      ],
      6300,
      7200,
      "crane-hook-3d",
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

export interface CraneTimelinePose {
  readonly progress01: number;
  readonly activePickIndex: number;
  readonly activePickLabel: string;
  readonly pickWeightTonnes: number;
  readonly utilizationPct: number;
  readonly boomAzimuthRad: number;
  readonly trolleyRadiusM: number;
  readonly hookZMm: number;
}

/**
 * Smoothly interpolate the tower crane boom slew, trolley radius, and hook
 * elevation along the planned lift sequence for 4D schedule scrubbing (`0..1`).
 */
export function computeCranePoseAtProgress(
  report: CraneLogisticsReport,
  progress01: number,
): CraneTimelinePose {
  const p = Math.max(0, Math.min(1, Number.isFinite(progress01) ? progress01 : 0));
  if (report.picks.length === 0) {
    return {
      progress01: p,
      activePickIndex: 0,
      activePickLabel: "Standby",
      pickWeightTonnes: 0,
      utilizationPct: 0,
      boomAzimuthRad: p * Math.PI * 0.5,
      trolleyRadiusM: Math.min(18, report.crane.maxRadiusM * 0.45),
      hookZMm: Math.round(report.crane.mastHeightM * 1000 * 0.65),
    };
  }
  const scaled = p * (report.picks.length - 1);
  const idx = Math.min(report.picks.length - 1, Math.floor(scaled));
  const nextIdx = Math.min(report.picks.length - 1, idx + 1);
  const frac = scaled - idx;
  const a = report.picks[idx]!;
  const b = report.picks[nextIdx]!;
  const azA = ((idx + 0.5) / report.picks.length) * Math.PI * 1.65 - 0.6;
  const azB = ((nextIdx + 0.5) / report.picks.length) * Math.PI * 1.65 - 0.6;
  const boomAzimuthRad = azA + (azB - azA) * frac;
  const trolleyRadiusM = Math.round((a.radiusM + (b.radiusM - a.radiusM) * frac) * 10) / 10;
  const mastMm = report.crane.mastHeightM * 1000;
  const hookZMm = Math.round(Math.max(2500, mastMm * (0.28 + 0.52 * (1 - Math.abs(frac - 0.5) * 2))));

  return {
    progress01: p,
    activePickIndex: idx,
    activePickLabel: `${a.category} (${a.elementId})`,
    pickWeightTonnes: a.weightTon,
    utilizationPct: a.utilizationPct,
    boomAzimuthRad,
    trolleyRadiusM,
    hookZMm,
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
