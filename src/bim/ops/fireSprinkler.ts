import {
  DEFAULT_APPEARANCE,
  makeCircle,
  makeLine,
  type Entity,
} from "../../engine/scene/entity";
import type { ElementModel } from "../element/model";
import { formatGridCsv } from "./dataLinkAndQa";

/**
 * Automated NFPA 13 Fire-Sprinkler Grid Layout, Dry-Spot Coverage Checker &
 * Hazen-Williams Hydraulic Loop Calculator (`SPRINKLER` / `FIRECALC`).
 */

export type SprinklerHazardClass = "light" | "ordinary_1" | "ordinary_2" | "extra";

export interface SprinklerLayoutOptions {
  readonly hazard?: SprinklerHazardClass;
  readonly supplyPressureBar?: number;
  readonly kFactorMetric?: number;
  readonly cFactor?: number;
  readonly levelId?: string;
}

export interface SprinklerHeadSpec {
  readonly headId: string;
  readonly hostElementId: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly coverageRadiusMm: number;
  readonly flowLpm: number;
}

export interface SprinklerLayoutReport {
  readonly hazard: SprinklerHazardClass;
  readonly maxSpacingMm: number;
  readonly headCount: number;
  readonly drySpotCount: number;
  readonly designHeadsOperating: number;
  readonly totalFlowLpm: number;
  readonly requiredRiserBar: number;
  readonly supplyPressureBar: number;
  readonly marginBar: number;
  readonly hydraulicsPass: boolean;
  readonly heads: readonly SprinklerHeadSpec[];
  readonly previewEntities: readonly Entity[];
}

const HAZARD_RULES: Readonly<
  Record<
    SprinklerHazardClass,
    { maxSpacingMm: number; maxAreaM2: number; minPressureBar: number; designHeads: number }
  >
> = {
  light: { maxSpacingMm: 4570, maxAreaM2: 20.9, minPressureBar: 0.5, designHeads: 6 },
  ordinary_1: { maxSpacingMm: 4570, maxAreaM2: 12.1, minPressureBar: 0.7, designHeads: 8 },
  ordinary_2: { maxSpacingMm: 4570, maxAreaM2: 12.1, minPressureBar: 1.0, designHeads: 10 },
  extra: { maxSpacingMm: 3660, maxAreaM2: 9.3, minPressureBar: 1.4, designHeads: 12 },
};

/** Hazen-Williams friction loss in bar per meter of pipe (`Q` in L/min, `d` in mm). */
export function hazenWilliamsLossBarPerM(flowLpm: number, diameterMm: number, cFactor = 120): number {
  if (flowLpm <= 0 || diameterMm <= 0) return 0;
  return 6.05e5 * Math.pow(flowLpm, 1.85) * Math.pow(cFactor, -1.85) * Math.pow(diameterMm, -4.87);
}

/**
 * Lay out NFPA 13 compliant ceiling sprinkler heads across BIM rooms/floors,
 * verify zero dry spots, route branch lines + cross-main, and size riser demand.
 */
export function layoutAndCalcFireSprinklers(
  model: ElementModel,
  nextId: () => string,
  opts: SprinklerLayoutOptions = {},
): SprinklerLayoutReport {
  const hazard: SprinklerHazardClass = opts.hazard ?? "ordinary_1";
  const rule = HAZARD_RULES[hazard];
  const supplyBar = Math.max(1.0, opts.supplyPressureBar ?? 4.5);
  const kMetric = Math.max(40, opts.kFactorMetric ?? 80); // K5.6 US ~= 80.6 L/min/bar^0.5
  const cFactor = Math.max(80, opts.cFactor ?? 120);

  const heads: SprinklerHeadSpec[] = [];
  const previewEntities: Entity[] = [];
  let headSeq = 1;
  let drySpotCount = 0;

  const rooms = model.elements().filter(
    (e) =>
      e.category === "room" &&
      e.location?.kind === "boundary" &&
      (!opts.levelId || e.level === opts.levelId),
  );
  const zones =
    rooms.length > 0
      ? rooms
      : model
          .elements()
          .filter(
            (e) =>
              e.category === "floor" &&
              e.location?.kind === "boundary" &&
              (!opts.levelId || e.level === opts.levelId),
          );

  const maxLinearSpace = Math.min(rule.maxSpacingMm, Math.floor(Math.sqrt(rule.maxAreaM2) * 1000));
  const covRadius = Math.round(maxLinearSpace * 0.72);
  const headFlowLpm = Math.round(kMetric * Math.sqrt(rule.minPressureBar) * 10) / 10;

  for (const zEl of zones) {
    if (zEl.location?.kind !== "boundary" || zEl.location.points.length < 3) continue;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of zEl.location.points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const w = maxX - minX;
    const d = maxY - minY;
    if (w < 600 || d < 600) continue;

    const lvZ = (model.level(zEl.level)?.elevation ?? 0) + 2750;
    const cols = Math.max(1, Math.ceil(w / maxLinearSpace));
    const rows = Math.max(1, Math.ceil(d / maxLinearSpace));
    const stepX = w / cols;
    const stepY = d / rows;

    const zoneHeads: SprinklerHeadSpec[] = [];
    for (let r = 0; r < rows; r++) {
      const y = minY + (r + 0.5) * stepY;
      const rowPts: { x: number; y: number }[] = [];
      for (let c = 0; c < cols; c++) {
        const x = minX + (c + 0.5) * stepX;
        const hSpec: SprinklerHeadSpec = {
          headId: "SPK-" + String(headSeq++),
          hostElementId: zEl.id,
          x: Math.round(x),
          y: Math.round(y),
          z: lvZ,
          coverageRadiusMm: covRadius,
          flowLpm: headFlowLpm,
        };
        heads.push(hSpec);
        zoneHeads.push(hSpec);
        rowPts.push({ x, y });

        // Head symbol + coverage circle
        previewEntities.push(
          { ...makeCircle(nextId(), { x, y }, 90, "MEP_SPRINKLER"), ...DEFAULT_APPEARANCE, color: "#e11d48", elevation: lvZ },
          { ...makeCircle(nextId(), { x, y }, covRadius, "MEP_SPRINKLER"), ...DEFAULT_APPEARANCE, color: "#fb7185", elevation: lvZ },
        );
      }
      // Branch line connecting heads in this row
      if (rowPts.length >= 2) {
        previewEntities.push({
          ...makeLine(nextId(), rowPts[0]!, rowPts[rowPts.length - 1]!, "MEP_SPRINKLER"),
          ...DEFAULT_APPEARANCE,
          color: "#be123c",
          elevation: lvZ + 60,
        });
      }
    }

    // Cross-main connecting branch lines
    if (rows >= 2) {
      const mainX = minX + 0.5 * stepX;
      previewEntities.push({
        ...makeLine(
          nextId(),
          { x: mainX, y: minY + 0.5 * stepY },
          { x: mainX, y: maxY - 0.5 * stepY },
          "MEP_SPRINKLER",
        ),
        ...DEFAULT_APPEARANCE,
        color: "#9f1239",
        elevation: lvZ + 120,
      });
    }

    // 6x6 dry-spot coverage audit inside zone bounds
    for (let sy = 0; sy < 6; sy++) {
      for (let sx = 0; sx < 6; sx++) {
        const px = minX + ((sx + 0.5) / 6) * w;
        const py = minY + ((sy + 0.5) / 6) * d;
        const covered = zoneHeads.some((h) => Math.hypot(px - h.x, py - h.y) <= h.coverageRadiusMm);
        if (!covered) drySpotCount++;
      }
    }
  }

  const operating = Math.min(heads.length, rule.designHeads);
  const totalFlowLpm = Math.round(operating * headFlowLpm * 10) / 10;

  // Estimate equivalent hydraulic path: 12m branch DN32 + 25m cross-main DN65 + static elevation head (0.35 bar)
  const branchLoss = hazenWilliamsLossBarPerM(Math.min(totalFlowLpm, headFlowLpm * 4), 32, cFactor) * 12;
  const mainLoss = hazenWilliamsLossBarPerM(totalFlowLpm, 65, cFactor) * 25;
  const elevationBar = 0.35;
  const requiredRiserBar =
    operating > 0
      ? Math.round((rule.minPressureBar + branchLoss + mainLoss + elevationBar) * 100) / 100
      : 0;
  const marginBar = Math.round((supplyBar - requiredRiserBar) * 100) / 100;

  return {
    hazard,
    maxSpacingMm: maxLinearSpace,
    headCount: heads.length,
    drySpotCount,
    designHeadsOperating: operating,
    totalFlowLpm,
    requiredRiserBar,
    supplyPressureBar: supplyBar,
    marginBar,
    hydraulicsPass: heads.length > 0 && drySpotCount === 0 && marginBar >= 0,
    heads,
    previewEntities,
  };
}

/** Export sprinkler schedule & hydraulic summary as RFC-4180 CSV. */
export function formatSprinklerCsv(report: SprinklerLayoutReport): string {
  return formatGridCsv([
    ["headId", "hostElementId", "xMm", "yMm", "zMm", "coverageRadiusMm", "flowLpm"],
    ...report.heads.map((h) => [
      h.headId,
      h.hostElementId,
      String(h.x),
      String(h.y),
      String(h.z),
      String(h.coverageRadiusMm),
      String(h.flowLpm),
    ]),
  ]);
}
