import {
  DEFAULT_APPEARANCE,
  makeCircle,
  type Entity,
} from "../../engine/scene/entity";
import type { ElementModel } from "../element/model";
import { formatGridCsv } from "./dataLinkAndQa";

/**
 * Structural Steel Connections, Prefab Spool Grouping & DSTV (`.nc1`) CNC
 * Fabrication Export (`STEELCONN` / `SPOOLOUT` / `DSTV`).
 */

export type SteelBoltGrade = "A325_M20" | "A490_M24";

export interface SteelConnectionOptions {
  readonly boltGrade?: SteelBoltGrade;
  readonly shearDemandKn?: number;
}

export interface SteelConnectionSpec {
  readonly connId: string;
  readonly spoolId: string;
  readonly kind: "fin-plate" | "end-plate" | "base-plate";
  readonly primaryElementId: string;
  readonly secondaryElementId: string;
  readonly boltGrade: SteelBoltGrade;
  readonly boltCount: number;
  readonly plateThicknessMm: number;
  readonly utilizationPct: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface SteelConnectionReport {
  readonly connectionsCreated: number;
  readonly spoolCount: number;
  readonly maxUtilizationPct: number;
  readonly connections: readonly SteelConnectionSpec[];
  readonly previewEntities: readonly Entity[];
}

const BOLT_SHEAR_CAPACITY_KN: Readonly<Record<SteelBoltGrade, number>> = {
  A325_M20: 78,
  A490_M24: 138,
};

/**
 * Auto-detail bolted fin-plate, end-plate, and base-plate connections across
 * BIM beams and columns, group into prefab spools, and check bolt utilization.
 */
export function detailSteelConnectionsAndSpools(
  model: ElementModel,
  nextId: () => string,
  opts: SteelConnectionOptions = {},
): SteelConnectionReport {
  const grade: SteelBoltGrade = opts.boltGrade ?? "A325_M20";
  const shearKn = Math.max(20, opts.shearDemandKn ?? 180);
  const boltCap = BOLT_SHEAR_CAPACITY_KN[grade];

  const columns = model.elements().filter((e) => e.category === "column");
  const beams = model.elements().filter((e) => e.category === "beam" && e.location?.kind === "line");

  const connections: SteelConnectionSpec[] = [];
  const previewEntities: Entity[] = [];
  const spoolSet = new Set<string>();
  let connSeq = 1;

  const colPos = (c: (typeof columns)[number]) =>
    c.location?.kind === "line" ? c.location.start : { x: 0, y: 0 };

  // 1. Column base plates
  columns.forEach((col, idx) => {
    const p = colPos(col);
    const lvZ = model.level(col.level)?.elevation ?? 0;
    const spoolId = "SP-C" + String(idx + 1).padStart(2, "0");
    spoolSet.add(spoolId);
    const boltCount = 4;
    const util = Math.round((shearKn / (boltCount * boltCap)) * 1000) / 10;
    connections.push({
      connId: "SC-" + String(connSeq++),
      spoolId,
      kind: "base-plate",
      primaryElementId: col.id,
      secondaryElementId: col.level,
      boltGrade: grade,
      boltCount,
      plateThicknessMm: 22,
      utilizationPct: util,
      x: Math.round(p.x),
      y: Math.round(p.y),
      z: lvZ,
    });
    previewEntities.push({
      ...makeCircle(nextId(), p, 220, "BIM_STEEL_CONN"),
      ...DEFAULT_APPEARANCE,
      color: "#0ea5e9",
      elevation: lvZ,
    });
  });

  // 2. Beam-to-column & beam-end shear fin-plate / end-plate connections
  beams.forEach((bm, bIdx) => {
    if (bm.location?.kind !== "line") return;
    const lvZ = (model.level(bm.level)?.elevation ?? 0) + 2800;
    const spoolId = "SP-B" + String(bIdx + 1).padStart(2, "0");
    spoolSet.add(spoolId);
    const endpoints = [bm.location.start, bm.location.end];

    for (const ep of endpoints) {
      let nearestCol: (typeof columns)[number] | null = null;
      let bestDist = 600;
      for (const col of columns) {
        const cp = colPos(col);
        const d = Math.hypot(ep.x - cp.x, ep.y - cp.y);
        if (d < bestDist) {
          bestDist = d;
          nearestCol = col;
        }
      }
      const kind: "fin-plate" | "end-plate" = nearestCol ? "end-plate" : "fin-plate";
      const boltCount = Math.max(2, Math.min(8, Math.ceil((shearKn * 1.15) / boltCap) * 2));
      const plateThick = boltCount >= 6 ? 16 : 12;
      const util = Math.round((shearKn / (boltCount * boltCap)) * 1000) / 10;

      connections.push({
        connId: "SC-" + String(connSeq++),
        spoolId,
        kind,
        primaryElementId: bm.id,
        secondaryElementId: nearestCol ? nearestCol.id : "field-splice",
        boltGrade: grade,
        boltCount,
        plateThicknessMm: plateThick,
        utilizationPct: util,
        x: Math.round(ep.x),
        y: Math.round(ep.y),
        z: lvZ,
      });
      previewEntities.push({
        ...makeCircle(nextId(), ep, 160, "BIM_STEEL_CONN"),
        ...DEFAULT_APPEARANCE,
        color: util <= 85 ? "#0284c7" : "#ef4444",
        elevation: lvZ,
      });
    }
  });

  const maxUtil = connections.reduce((m, c) => Math.max(m, c.utilizationPct), 0);
  return {
    connectionsCreated: connections.length,
    spoolCount: spoolSet.size,
    maxUtilizationPct: Math.round(maxUtil * 10) / 10,
    connections,
    previewEntities,
  };
}

/** Generate standard DSTV (`.nc1`) CNC steel fabrication file for bolted steel spools. */
export function exportDstvNc1(report: SteelConnectionReport, projectName = "AMALGATIVE"): string {
  const lines: string[] = [
    "ST",
    "** " + projectName.replace(/\s+/g, "_") + " DSTV-NC1",
    "  001",
    "  SP-01",
    "  S355",
    "  1",
    "  IPE300",
    "  I",
    "  6000.00",
    "  300.00",
    "  150.00",
    "  10.70",
    "  7.10",
    "  15.00",
    "  42.20",
    "BO",
  ];

  report.connections.forEach((c, idx) => {
    const holeDia = c.boltGrade === "A490_M24" ? "26.00" : "22.00";
    for (let b = 0; b < c.boltCount; b++) {
      const bx = 65 + idx * 120;
      const by = 70 + (b % 4) * 55;
      lines.push("  v " + bx.toFixed(2) + " " + by.toFixed(2) + " " + holeDia);
    }
  });

  lines.push("EN");
  return lines.join("\n") + "\n";
}

/** Build Spool & Connection BOM grid for CSV export or Amalgative Sequence push. */
export function formatSteelSpoolGrid(report: SteelConnectionReport): string[][] {
  return [
    ["connId", "spoolId", "kind", "primaryElementId", "secondaryElementId", "boltGrade", "boltCount", "plateThicknessMm", "utilizationPct"],
    ...report.connections.map((c) => [
      c.connId,
      c.spoolId,
      c.kind,
      c.primaryElementId,
      c.secondaryElementId,
      c.boltGrade,
      String(c.boltCount),
      String(c.plateThicknessMm),
      String(c.utilizationPct),
    ]),
  ];
}

export function formatSteelSpoolCsv(report: SteelConnectionReport): string {
  return formatGridCsv(formatSteelSpoolGrid(report));
}
