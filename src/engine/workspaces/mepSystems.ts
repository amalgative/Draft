/**
 * Pure Systems / MEP Routing engine (no DOM / React).
 * Builds 2D centerlines + 3D extruded pipe/duct segments, analyzes run lengths
 * and flow velocity estimates, checks structural clearances, and exports CSV schedules.
 */

import type { Drawing } from "../scene/drawing";
import {
  DEFAULT_APPEARANCE,
  makeLine,
  makeText,
  solidFacesOf,
  type Entity,
  type SolidEntity,
} from "../scene/entity";
import { tiltAbout } from "../scene/solid";
import { classifyEntityDiscipline } from "./coordination";

export type MepSystemKind =
  | "supplyAir"
  | "returnAir"
  | "hotWater"
  | "coldWater"
  | "sanitary"
  | "electrical"
  | "fireProtection";

export const MEP_SYSTEM_COLORS: Readonly<Record<MepSystemKind, string>> = {
  supplyAir: "#38bdf8",
  returnAir: "#a78bfa",
  hotWater: "#ef4444",
  coldWater: "#3b82f6",
  sanitary: "#22c55e",
  electrical: "#f59e0b",
  fireProtection: "#dc2626",
};

export interface MepPoint3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface MepRun {
  readonly id: string;
  readonly name: string;
  readonly system: MepSystemKind;
  readonly profile: "round" | "rect";
  readonly sizeMm: number;
  readonly heightMm?: number;
  readonly slopePct?: number;
  readonly flowLps?: number;
  readonly points: readonly MepPoint3[];
}

export interface MepRunAnalysis {
  readonly id: string;
  readonly segmentCount: number;
  readonly fittingCount: number;
  readonly totalLengthMm: number;
  readonly totalLengthM: number;
  readonly crossSectionM2: number;
  readonly estElevationDropMm: number;
  readonly velocityMps?: number;
}

export interface MepSizingResult {
  readonly system: MepSystemKind;
  readonly profile: "round" | "rect";
  readonly sizeMm: number;
  readonly heightMm: number;
  readonly velocityMps: number;
  readonly pressureDropPaPerM: number;
}

export interface MepClearanceIssue {
  readonly runId: string;
  readonly solidId: string;
  readonly minDistanceMm: number;
}

export interface MepTeeFitting {
  readonly at: MepPoint3;
  readonly mainRunId: string;
  readonly branchRunId: string;
  readonly sizeMm: number;
  readonly color: string;
}

/** Build sloped 3D waypoints from 2D vertices, dropping along cumulative run length when slopePct > 0. */
export function buildSlopedMepPoints(
  pts2d: readonly { readonly x: number; readonly y: number }[],
  startZ: number,
  slopePct = 0,
): MepPoint3[] {
  const out: MepPoint3[] = [];
  let accum = 0;
  for (let i = 0; i < pts2d.length; i++) {
    const p = pts2d[i]!;
    if (i > 0) {
      const prev = pts2d[i - 1]!;
      accum += Math.hypot(p.x - prev.x, p.y - prev.y);
    }
    const z = startZ - accum * (slopePct / 100);
    out.push({ x: p.x, y: p.y, z });
  }
  return out;
}

/**
 * Extract ordered 3D MEP waypoints from the active selection (a polyline or a
 * connected chain of line entities). Returns null if no suitable curve is selected.
 */
export function extractMepRouteFromSelection(
  drawing: Drawing,
  elevationMm: number,
  slopePct = 0,
): MepPoint3[] | null {
  const selected = [...drawing.selected]
    .map((id) => drawing.get(id))
    .filter((e): e is Entity => e !== undefined);
  if (selected.length === 0) return null;

  const poly = selected.find((e) => e.type === "polyline");
  if (poly && poly.type === "polyline" && poly.vertices.length >= 2) {
    const pts2d = poly.vertices.map((v) => ({ x: v.x, y: v.y }));
    if (poly.closed && pts2d.length >= 3) pts2d.push({ ...pts2d[0]! });
    return buildSlopedMepPoints(pts2d, elevationMm, slopePct);
  }

  const lines = selected.filter((e) => e.type === "line");
  if (lines.length === 0) return null;

  const tol = 1e-2;
  const near = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot(a.x - b.x, a.y - b.y) <= tol;

  const remaining = lines.map((l) => ({ a: l.a, b: l.b }));
  const first = remaining.shift()!;
  const chain: { x: number; y: number }[] = [{ x: first.a.x, y: first.a.y }, { x: first.b.x, y: first.b.y }];

  let progressed = true;
  while (progressed && remaining.length > 0) {
    progressed = false;
    const head = chain[0]!;
    const tail = chain[chain.length - 1]!;
    for (let i = 0; i < remaining.length; i++) {
      const seg = remaining[i]!;
      if (near(tail, seg.a)) {
        chain.push({ x: seg.b.x, y: seg.b.y });
        remaining.splice(i, 1);
        progressed = true;
        break;
      }
      if (near(tail, seg.b)) {
        chain.push({ x: seg.a.x, y: seg.a.y });
        remaining.splice(i, 1);
        progressed = true;
        break;
      }
      if (near(head, seg.b)) {
        chain.unshift({ x: seg.a.x, y: seg.a.y });
        remaining.splice(i, 1);
        progressed = true;
        break;
      }
      if (near(head, seg.a)) {
        chain.unshift({ x: seg.b.x, y: seg.b.y });
        remaining.splice(i, 1);
        progressed = true;
        break;
      }
    }
  }
  return chain.length >= 2 ? buildSlopedMepPoints(chain, elevationMm, slopePct) : null;
}

/** Detect 3D Tee junctions where one run's start or end terminates on another run's interior segment. */
export function detectMepTees(
  runs: readonly MepRun[],
  toleranceMm = 180,
): MepTeeFitting[] {
  const tees: MepTeeFitting[] = [];
  const seen = new Set<string>();
  for (const branch of runs) {
    if (branch.points.length < 2) continue;
    const endpoints = [branch.points[0]!, branch.points[branch.points.length - 1]!];
    for (const ep of endpoints) {
      for (const main of runs) {
        if (main.id === branch.id || main.points.length < 2) continue;
        const xyTol = Math.max(toleranceMm, main.sizeMm * 0.75);
        const zTol = Math.max(toleranceMm, main.sizeMm);
        for (let i = 0; i + 1 < main.points.length; i++) {
          const a = main.points[i]!;
          const b = main.points[i + 1]!;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const len2 = dx * dx + dy * dy;
          if (len2 < 1e-4) continue;
          const t = ((ep.x - a.x) * dx + (ep.y - a.y) * dy) / len2;
          // Strictly interior so collinear end-to-end segments stay elbows/joins, not tees.
          if (t < 0.06 || t > 0.94) continue;
          const px = a.x + dx * t;
          const py = a.y + dy * t;
          const pz = a.z + (b.z - a.z) * t;
          if (Math.hypot(ep.x - px, ep.y - py) > xyTol) continue;
          if (Math.abs(ep.z - pz) > zTol) continue;
          const key = [Math.round(px / 25), Math.round(py / 25), Math.round(pz / 25)].join(",");
          if (seen.has(key)) continue;
          seen.add(key);
          tees.push({
            at: { x: px, y: py, z: pz },
            mainRunId: main.id,
            branchRunId: branch.id,
            sizeMm: Math.max(main.sizeMm, branch.sizeMm),
            color: MEP_SYSTEM_COLORS[main.system],
          });
          break;
        }
      }
    }
  }
  return tees;
}

/** Build 3D cross/tee fitting solids tagged with MEP_OWNER. */
export function buildMepTeeEntities(
  tees: readonly MepTeeFitting[],
  layerId: string,
): Entity[] {
  const out: Entity[] = [];
  tees.forEach((tee, idx) => {
    const fw = Math.max(40, tee.sizeMm * 1.35);
    const fh = Math.max(40, tee.sizeMm * 1.25);
    const solid: SolidEntity = {
      id: `mep:tee:${idx}`,
      type: "solid",
      layerId,
      ...DEFAULT_APPEARANCE,
      color: tee.color,
      at: { x: tee.at.x, y: tee.at.y },
      rotation: 0,
      primitive: {
        kind: "extrusion",
        profileId: `mep:tee:${idx}`,
        loop: [
          { x: -fw * 0.5, y: -fw * 0.5 },
          { x: fw * 0.5, y: -fw * 0.5 },
          { x: fw * 0.5, y: fw * 0.5 },
          { x: -fw * 0.5, y: fw * 0.5 },
        ],
        height: fh,
      },
      generatedBy: MEP_OWNER,
    };
    const fz = tee.at.z - fh * 0.5;
    out.push(fz !== 0 ? { ...solid, elevation: fz } : solid);
  });
  return out;
}

export const MEP_OWNER = "workspace:mep";

const STD_DUCT_MM = [100, 125, 150, 200, 250, 300, 350, 400, 450, 500, 600];
const STD_PIPE_MM = [15, 20, 25, 32, 40, 50, 65, 80, 100, 150, 200];
const STD_CONDUIT_MM = [20, 25, 32, 40, 50, 63, 75, 100];

export function sizeMepConduit(
  system: MepSystemKind,
  flowLps: number,
  targetVelocityMps?: number,
): MepSizingResult {
  const qLps = Math.max(0.05, flowLps);
  const qM3s = qLps / 1000;
  if (system === "electrical") {
    const idx = Math.min(
      STD_CONDUIT_MM.length - 1,
      Math.max(0, Math.floor(Math.log2(Math.max(1, qLps)))),
    );
    const d = STD_CONDUIT_MM[idx]!;
    return {
      system,
      profile: "round",
      sizeMm: d,
      heightMm: d,
      velocityMps: 0,
      pressureDropPaPerM: 0,
    };
  }
  const isAir = system === "supplyAir" || system === "returnAir";
  const vTarget = Math.max(0.2, targetVelocityMps ?? (isAir ? 5.0 : 1.5));
  const areaReq = qM3s / vTarget;
  if (isAir) {
    // Rectangular duct: target W x 0.6W -> area = 0.6 * W^2
    const rawW = Math.sqrt(areaReq / 0.6) * 1000;
    const sizeMm = STD_DUCT_MM.find((s) => s >= rawW) ?? STD_DUCT_MM[STD_DUCT_MM.length - 1]!;
    const heightMm = Math.max(100, Math.round((sizeMm * 0.6) / 50) * 50);
    const wM = sizeMm / 1000;
    const hM = heightMm / 1000;
    const area = wM * hM;
    const vel = qM3s / area;
    const dh = (2 * wM * hM) / (wM + hM);
    const dp = 0.02 * (1 / dh) * 1.2 * vel * vel * 0.5;
    return {
      system,
      profile: "rect",
      sizeMm,
      heightMm,
      velocityMps: Math.round(vel * 100) / 100,
      pressureDropPaPerM: Math.round(dp * 100) / 100,
    };
  }
  const rawD = Math.sqrt((4 * areaReq) / Math.PI) * 1000;
  const sizeMm = STD_PIPE_MM.find((s) => s >= rawD) ?? STD_PIPE_MM[STD_PIPE_MM.length - 1]!;
  const dM = sizeMm / 1000;
  const area = Math.PI * (dM * 0.5) ** 2;
  const vel = qM3s / area;
  const dp = 0.025 * (1 / dM) * 1000 * vel * vel * 0.5;
  return {
    system,
    profile: "round",
    sizeMm,
    heightMm: sizeMm,
    velocityMps: Math.round(vel * 100) / 100,
    pressureDropPaPerM: Math.round(dp * 100) / 100,
  };
}

function countFittings(points: readonly MepPoint3[]): number {
  let count = 0;
  const cosThreshold = Math.cos((5 * Math.PI) / 180);
  for (let i = 1; i + 1 < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const c = points[i + 1]!;
    const v1x = b.x - a.x;
    const v1y = b.y - a.y;
    const v1z = b.z - a.z;
    const v2x = c.x - b.x;
    const v2y = c.y - b.y;
    const v2z = c.z - b.z;
    const l1 = Math.hypot(v1x, v1y, v1z);
    const l2 = Math.hypot(v2x, v2y, v2z);
    if (l1 < 1e-6 || l2 < 1e-6) continue;
    const dot = (v1x * v2x + v1y * v2y + v1z * v2z) / (l1 * l2);
    if (dot < cosThreshold) count += 1;
  }
  return count;
}

export function analyzeMepRun(run: MepRun): MepRunAnalysis {
  let len = 0;
  for (let i = 0; i + 1 < run.points.length; i++) {
    const a = run.points[i]!;
    const b = run.points[i + 1]!;
    len += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  }
  const sizeM = Math.max(0.01, run.sizeMm / 1000);
  const hM = Math.max(0.01, (run.heightMm ?? run.sizeMm) / 1000);
  const area = run.profile === "round" ? Math.PI * (sizeM * 0.5) ** 2 : sizeM * hM;
  const drop = ((run.slopePct ?? 0) / 100) * len;
  const vel =
    run.flowLps !== undefined && run.flowLps > 0
      ? Math.round((run.flowLps / 1000 / area) * 100) / 100
      : undefined;
  return {
    id: run.id,
    segmentCount: Math.max(0, run.points.length - 1),
    fittingCount: countFittings(run.points),
    totalLengthMm: Math.round(len),
    totalLengthM: Math.round((len / 1000) * 100) / 100,
    crossSectionM2: Math.round(area * 10000) / 10000,
    estElevationDropMm: Math.round(drop * 10) / 10,
    ...(vel !== undefined ? { velocityMps: vel } : {}),
  };
}

export function buildMepRunEntities(run: MepRun, layerId: string): Entity[] {
  const entities: Entity[] = [];
  const color = MEP_SYSTEM_COLORS[run.system];
  const w = Math.max(20, run.sizeMm);
  const h = Math.max(20, run.heightMm ?? run.sizeMm);

  for (let i = 0; i + 1 < run.points.length; i++) {
    const a = run.points[i]!;
    const b = run.points[i + 1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const planLen = Math.hypot(dx, dy);
    const segLen = Math.hypot(dx, dy, dz);
    if (segLen < 1) continue;

    entities.push({
      ...makeLine(`mep:${run.id}:cl:${i}`, { x: a.x, y: a.y }, { x: b.x, y: b.y }, layerId),
      ...DEFAULT_APPEARANCE,
      color,
      linetype: "CENTER",
      generatedBy: MEP_OWNER,
    });

    const across =
      planLen > 1e-6 ? { x: -dy / planLen, y: dx / planLen } : { x: 0, y: 1 };
    const pitch = Math.atan2(dz, planLen || 1e-6);

    const hw = w * 0.5;
    const hh = h * 0.5;
    const solid: SolidEntity = {
      id: `mep:${run.id}:seg:${i}`,
      type: "solid",
      layerId,
      ...DEFAULT_APPEARANCE,
      color,
      at: { x: a.x, y: a.y },
      rotation: Math.atan2(across.y, across.x),
      tilt: tiltAbout({ x: across.x, y: across.y, z: 0 }, Math.PI / 2 - pitch),
      primitive: {
        kind: "extrusion",
        profileId: `mep:${run.id}`,
        loop: [
          { x: -hw, y: -hh },
          { x: hw, y: -hh },
          { x: hw, y: hh },
          { x: -hw, y: hh },
        ],
        height: segLen,
      },
      generatedBy: MEP_OWNER,
    };
    entities.push(a.z !== 0 ? { ...solid, elevation: a.z } : solid);

    if (i === 0) {
      entities.push({
        ...makeText(
          `mep:${run.id}:lbl`,
          { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 + w * 0.7 },
          `${run.name} (${run.sizeMm}mm)`,
          220,
          layerId,
        ),
        ...DEFAULT_APPEARANCE,
        color,
        generatedBy: MEP_OWNER,
      });
    }
  }

  // 3D elbow/bend fittings at interior vertices
  for (let i = 1; i + 1 < run.points.length; i++) {
    const p = run.points[i]!;
    const fw = w * 1.15;
    const fh = h * 1.15;
    const fit: SolidEntity = {
      id: `mep:${run.id}:fit:${i}`,
      type: "solid",
      layerId,
      ...DEFAULT_APPEARANCE,
      color,
      at: { x: p.x, y: p.y },
      rotation: 0,
      primitive: {
        kind: "extrusion",
        profileId: `mep:${run.id}:fit`,
        loop: [
          { x: -fw * 0.5, y: -fw * 0.5 },
          { x: fw * 0.5, y: -fw * 0.5 },
          { x: fw * 0.5, y: fw * 0.5 },
          { x: -fw * 0.5, y: fw * 0.5 },
        ],
        height: fh,
      },
      generatedBy: MEP_OWNER,
    };
    const fz = p.z - fh * 0.5;
    entities.push(fz !== 0 ? { ...fit, elevation: fz } : fit);
  }

  return entities;
}

export function checkMepStructuralClearances(
  drawing: Drawing,
  runs: readonly MepRun[],
  minClearanceMm = 50,
): MepClearanceIssue[] {
  const issues: MepClearanceIssue[] = [];
  const structBoxes: {
    id: string;
    minX: number;
    minY: number;
    minZ: number;
    maxX: number;
    maxY: number;
    maxZ: number;
  }[] = [];

  for (const e of drawing.modelSpace().all()) {
    if (e.type !== "solid") continue;
    if (e.generatedBy === MEP_OWNER) continue;
    const disc = classifyEntityDiscipline(e, drawing.layer(e.layerId)?.name ?? "");
    if (disc !== "structure" && disc !== "architecture") continue;
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (const face of solidFacesOf(e, 10)) {
      for (const p of face) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.z < minZ) minZ = p.z;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
        if (p.z > maxZ) maxZ = p.z;
      }
    }
    if (Number.isFinite(minX)) {
      structBoxes.push({ id: e.id, minX, minY, minZ, maxX, maxY, maxZ });
    }
  }

  for (const run of runs) {
    const r = run.sizeMm * 0.5;
    for (const box of structBoxes) {
      let bestDist = Infinity;
      for (let i = 0; i + 1 < run.points.length; i++) {
        const a = run.points[i]!;
        const b = run.points[i + 1]!;
        for (const t of [0, 0.25, 0.5, 0.75, 1]) {
          const sample = {
            x: a.x + (b.x - a.x) * t,
            y: a.y + (b.y - a.y) * t,
            z: a.z + (b.z - a.z) * t,
          };
          const dx = Math.max(box.minX - sample.x, 0, sample.x - box.maxX);
          const dy = Math.max(box.minY - sample.y, 0, sample.y - box.maxY);
          const dz = Math.max(box.minZ - sample.z, 0, sample.z - box.maxZ);
          const d = Math.hypot(dx, dy, dz) - r;
          if (d < bestDist) bestDist = d;
        }
      }
      if (bestDist < minClearanceMm) {
        issues.push({
          runId: run.id,
          solidId: box.id,
          minDistanceMm: Math.round(bestDist),
        });
      }
    }
  }

  return issues;
}

export function mepScheduleToCsv(runs: readonly MepRun[]): string {
  const header = "id,name,system,profile,sizeMm,heightMm,segments,lengthM,dropMm,fittings";
  const rows = runs.map((r) => {
    const a = analyzeMepRun(r);
    return [
      r.id,
      `"${r.name}"`,
      r.system,
      r.profile,
      r.sizeMm,
      r.heightMm ?? r.sizeMm,
      a.segmentCount,
      a.totalLengthM,
      a.estElevationDropMm,
      a.fittingCount,
    ].join(",");
  });
  return [header, ...rows].join("\n");
}

export interface MepNetworkSummary {
  readonly runCount: number;
  readonly totalLengthM: number;
  readonly totalPressureDropPa: number;
  readonly peakVelocityMps: number;
  readonly overVelocityRunIds: readonly string[];
  readonly totalFittings: number;
  readonly teeCount: number;
}

/**
 * Aggregate total network length, straight + equivalent-fitting pressure drop (Pa),
 * peak fluid/air velocity (m/s), and velocity-limit exceedances across all runs.
 */
export function analyzeMepNetwork(
  runs: readonly MepRun[],
  tees: readonly MepTeeFitting[] = [],
): MepNetworkSummary {
  let totalLengthM = 0;
  let totalPressureDropPa = 0;
  let peakVelocityMps = 0;
  let totalFittings = tees.length;
  const overVelocityRunIds: string[] = [];

  for (const run of runs) {
    const a = analyzeMepRun(run);
    totalLengthM += a.totalLengthM;
    totalFittings += a.fittingCount;

    const isAir = run.system === "supplyAir" || run.system === "returnAir";
    const areaM2 =
      run.profile === "rect"
        ? Math.max(1e-5, (run.sizeMm / 1000) * ((run.heightMm ?? run.sizeMm * 0.6) / 1000))
        : Math.max(1e-5, Math.PI * Math.pow(run.sizeMm / 2000, 2));
    const flowM3s = (run.flowLps ?? (isAir ? 250 : 2)) / 1000;
    const velocity = flowM3s / areaM2;
    if (velocity > peakVelocityMps) peakVelocityMps = velocity;
    const limit = isAir ? 8.0 : 2.5;
    if (velocity > limit) overVelocityRunIds.push(run.id);

    const sized = sizeMepConduit(run.system, Math.max(0.1, run.flowLps ?? (isAir ? 250 : 2)));
    const equivFittingM = a.fittingCount * (isAir ? 2.5 : 1.2);
    totalPressureDropPa += (a.totalLengthM + equivFittingM) * sized.pressureDropPaPerM;
  }

  // Add minor loss contribution for tee junctions
  totalPressureDropPa += tees.length * 18;

  return {
    runCount: runs.length,
    totalLengthM: Number(totalLengthM.toFixed(2)),
    totalPressureDropPa: Math.round(totalPressureDropPa),
    peakVelocityMps: Number(peakVelocityMps.toFixed(2)),
    overVelocityRunIds,
    totalFittings,
    teeCount: tees.length,
  };
}

export type MepEquipmentKind = "ahu" | "vav" | "waterHeater" | "panelboard" | "sprinklerRiser";

export interface MepEquipmentItem {
  readonly id: string;
  readonly tag: string;
  readonly kind: MepEquipmentKind;
  readonly system: MepSystemKind;
  readonly capacity: string;
  readonly elevationMm: number;
}

/** Synthesize a clean MEP equipment schedule from active systems/runs. */
export function buildDefaultMepEquipment(runs: readonly MepRun[]): MepEquipmentItem[] {
  const bySystem = new Map<MepSystemKind, { count: number; totalFlow: number; maxElev: number }>();
  for (const r of runs) {
    const prev = bySystem.get(r.system) ?? { count: 0, totalFlow: 0, maxElev: 0 };
    const z = r.points[0]?.z ?? 0;
    bySystem.set(r.system, {
      count: prev.count + 1,
      totalFlow: prev.totalFlow + (r.flowLps ?? 0),
      maxElev: Math.max(prev.maxElev, z),
    });
  }

  const out: MepEquipmentItem[] = [];
  let seq = 1;
  for (const [sys, info] of bySystem.entries()) {
    const kind: MepEquipmentKind =
      sys === "supplyAir"
        ? "ahu"
        : sys === "returnAir"
          ? "vav"
          : sys === "hotWater" || sys === "coldWater" || sys === "sanitary"
            ? "waterHeater"
            : sys === "electrical"
              ? "panelboard"
              : "sprinklerRiser";
    const prefix =
      kind === "ahu"
        ? "AHU"
        : kind === "vav"
          ? "VAV"
          : kind === "waterHeater"
            ? "WH"
            : kind === "panelboard"
              ? "LP"
              : "FP";
    const cap =
      info.totalFlow > 0
        ? [String(Math.round(info.totalFlow)), "L/s"].join(" ")
        : [String(info.count), "runs"].join(" ");
    out.push({
      id: ["eq", String(seq)].join("-"),
      tag: [prefix, String(seq).padStart(2, "0")].join("-"),
      kind,
      system: sys,
      capacity: cap,
      elevationMm: Math.round(info.maxElev),
    });
    seq++;
  }
  return out;
}

export function mepEquipmentScheduleToCsv(items: readonly MepEquipmentItem[]): string {
  const header = "id,tag,kind,system,capacity,elevationMm";
  const rows = items.map((it) =>
    [it.id, it.tag, it.kind, it.system, `"${it.capacity}"`, it.elevationMm].join(","),
  );
  return [header, ...rows].join("\n");
}

/**
 * Emit a 2D vertical schematic riser diagram showing each MEP run's stack elevation,
 * horizontal branch span, and system color coding on `MEP_OWNER`.
 */
export function buildMepRiserDiagramEntities(
  runs: readonly MepRun[],
  layerId: string,
  origin: { readonly x: number; readonly y: number } = { x: 8000, y: 0 },
): Entity[] {
  const out: Entity[] = [];
  if (runs.length === 0) return out;
  const colSpacing = 1400;
  runs.forEach((run, idx) => {
    const x = origin.x + idx * colSpacing;
    const zMin = Math.min(...run.points.map((p) => p.z), 0);
    const zMax = Math.max(...run.points.map((p) => p.z), 3000);
    const y0 = origin.y + zMin;
    const y1 = origin.y + Math.max(zMin + 1200, zMax);
    const color = MEP_SYSTEM_COLORS[run.system];
    out.push({
      ...makeLine(["mep:riser:stack", run.id].join(":"), { x, y: y0 }, { x, y: y1 }, layerId),
      ...DEFAULT_APPEARANCE,
      color,
      generatedBy: MEP_OWNER,
    });
    // Branch tick at top elevation
    out.push({
      ...makeLine(["mep:riser:branch", run.id].join(":"), { x, y: y1 }, { x: x + 750, y: y1 }, layerId),
      ...DEFAULT_APPEARANCE,
      color,
      generatedBy: MEP_OWNER,
    });
    // Tag text
    out.push({
      ...makeText(
        ["mep:riser:lbl", run.id].join(":"),
        { x: x + 80, y: y1 + 120 },
        [run.name, String(run.sizeMm) + "mm"].join(" "),
        110,
        layerId,
      ),
      ...DEFAULT_APPEARANCE,
      color,
      generatedBy: MEP_OWNER,
    });
  });
  return out;
}
