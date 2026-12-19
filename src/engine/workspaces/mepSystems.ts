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
  readonly points: readonly MepPoint3[];
}

export interface MepRunAnalysis {
  readonly id: string;
  readonly segmentCount: number;
  readonly totalLengthMm: number;
  readonly totalLengthM: number;
  readonly crossSectionM2: number;
  readonly estElevationDropMm: number;
}

export interface MepClearanceIssue {
  readonly runId: string;
  readonly solidId: string;
  readonly minDistanceMm: number;
}

export const MEP_OWNER = "workspace:mep";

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
  return {
    id: run.id,
    segmentCount: Math.max(0, run.points.length - 1),
    totalLengthMm: Math.round(len),
    totalLengthM: Math.round((len / 1000) * 100) / 100,
    crossSectionM2: Math.round(area * 10000) / 10000,
    estElevationDropMm: Math.round(drop * 10) / 10,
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
        const mid = {
          x: (a.x + b.x) * 0.5,
          y: (a.y + b.y) * 0.5,
          z: (a.z + b.z) * 0.5,
        };
        const dx = Math.max(box.minX - mid.x, 0, mid.x - box.maxX);
        const dy = Math.max(box.minY - mid.y, 0, mid.y - box.maxY);
        const dz = Math.max(box.minZ - mid.z, 0, mid.z - box.maxZ);
        const d = Math.hypot(dx, dy, dz) - r;
        if (d < bestDist) bestDist = d;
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
  const header = "id,name,system,profile,sizeMm,heightMm,segments,lengthM,dropMm";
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
    ].join(",");
  });
  return [header, ...rows].join("\n");
}
