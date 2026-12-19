/**
 * Pure Coordination & Clash Review engine (no DOM / React).
 * Classifies entities by discipline, detects 3D bounding-box clashes between
 * solids, generates viewport marker geometry, and exports BCF JSON / CSV reports.
 */

import type { Drawing } from "../scene/drawing";
import type { Bounds } from "../viewport/camera";
import {
  DEFAULT_APPEARANCE,
  makeCircle,
  makeLine,
  solidFacesOf,
  type Entity,
  type SolidEntity,
} from "../scene/entity";

export type CoordinationDiscipline =
  | "architecture"
  | "structure"
  | "mep"
  | "site"
  | "other";

export type ClashSeverity = "hard" | "clearance";

export type ClashStatus = "open" | "reviewed" | "resolved" | "approved";

export const CLASH_STATUS_ORDER: readonly ClashStatus[] = [
  "open",
  "reviewed",
  "resolved",
  "approved",
];

const VALID_DISCIPLINES: ReadonlySet<string> = new Set([
  "architecture",
  "structure",
  "mep",
  "site",
  "other",
]);

export interface Box3 {
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
}

export interface CoordinationClash {
  readonly id: string;
  readonly entityAId: string;
  readonly entityBId: string;
  readonly disciplineA: CoordinationDiscipline;
  readonly disciplineB: CoordinationDiscipline;
  readonly severity: ClashSeverity;
  readonly center: { readonly x: number; readonly y: number; readonly z: number };
  readonly overlapVolume: number;
  readonly penetrationMm: number;
  readonly status?: ClashStatus;
  readonly note?: string;
}

export interface ClashDisciplineGroup {
  readonly key: string;
  readonly disciplineA: CoordinationDiscipline;
  readonly disciplineB: CoordinationDiscipline;
  readonly hardCount: number;
  readonly clearanceCount: number;
  readonly openCount: number;
  readonly clashes: readonly CoordinationClash[];
}

export interface CoordinationCheckOptions {
  readonly clearanceMm?: number;
  readonly includeSameDiscipline?: boolean;
  readonly minOverlapVolume?: number;
}

export const COORDINATION_MARKER_OWNER = "workspace:coordination";

export function classifyEntityDiscipline(
  entity: Entity,
  layerName = "",
): CoordinationDiscipline {
  const haystack = [layerName, entity.layerId, entity.generatedBy ?? "", entity.material ?? ""]
    .join(" ")
    .toLowerCase();
  if (
    haystack.includes("mep") ||
    haystack.includes("hvac") ||
    haystack.includes("duct") ||
    haystack.includes("pipe") ||
    haystack.includes("plumb") ||
    haystack.includes("elec") ||
    haystack.includes("fire") ||
    haystack.includes("sanitary")
  ) {
    return "mep";
  }
  if (
    haystack.includes("struct") ||
    haystack.includes("s-") ||
    haystack.includes("steel") ||
    haystack.includes("beam") ||
    haystack.includes("column") ||
    haystack.includes("footing") ||
    haystack.includes("foundation") ||
    haystack.includes("concrete") ||
    haystack.includes("brace")
  ) {
    return "structure";
  }
  if (
    haystack.includes("site") ||
    haystack.includes("topo") ||
    haystack.includes("civil") ||
    haystack.includes("grade") ||
    haystack.includes("contour") ||
    haystack.includes("setback")
  ) {
    return "site";
  }
  if (
    haystack.includes("arch") ||
    haystack.includes("a-") ||
    haystack.includes("wall") ||
    haystack.includes("door") ||
    haystack.includes("window") ||
    haystack.includes("slab") ||
    haystack.includes("roof") ||
    haystack.includes("stair") ||
    haystack.includes("element:")
  ) {
    return "architecture";
  }
  return "other";
}

function solidWorldBox(solid: SolidEntity): Box3 | null {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const face of solidFacesOf(solid, 5)) {
    for (const p of face) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.z < minZ) minZ = p.z;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
      if (p.z > maxZ) maxZ = p.z;
    }
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, minZ, maxX, maxY, maxZ };
}

function expandBox(b: Box3, pad: number): Box3 {
  if (pad <= 0) return b;
  return {
    minX: b.minX - pad,
    minY: b.minY - pad,
    minZ: b.minZ - pad,
    maxX: b.maxX + pad,
    maxY: b.maxY + pad,
    maxZ: b.maxZ + pad,
  };
}

function boxOverlap(a: Box3, b: Box3): {
  volume: number;
  minPenetration: number;
  center: { x: number; y: number; z: number };
} | null {
  const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const oy = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  if (ox <= 0 || oy <= 0 || oz <= 0) return null;
  return {
    volume: ox * oy * oz,
    minPenetration: Math.min(ox, oy, oz),
    center: {
      x: (Math.max(a.minX, b.minX) + Math.min(a.maxX, b.maxX)) * 0.5,
      y: (Math.max(a.minY, b.minY) + Math.min(a.maxY, b.maxY)) * 0.5,
      z: (Math.max(a.minZ, b.minZ) + Math.min(a.maxZ, b.maxZ)) * 0.5,
    },
  };
}

export function runCoordinationClashCheck(
  drawing: Drawing,
  opts: CoordinationCheckOptions = {},
): CoordinationClash[] {
  const clearance = Math.max(0, opts.clearanceMm ?? 0);
  const includeSame = Boolean(opts.includeSameDiscipline);
  const minVol = Math.max(0, opts.minOverlapVolume ?? 1);

  const items: {
    entity: SolidEntity;
    box: Box3;
    discipline: CoordinationDiscipline;
  }[] = [];

  for (const e of drawing.modelSpace().all()) {
    if (e.type !== "solid") continue;
    const box = solidWorldBox(e);
    if (!box) continue;
    const layerName = drawing.layer(e.layerId)?.name ?? "";
    items.push({
      entity: e,
      box,
      discipline: classifyEntityDiscipline(e, layerName),
    });
  }

  const clashes: CoordinationClash[] = [];
  let seq = 0;

  for (let i = 0; i < items.length; i++) {
    const a = items[i]!;
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j]!;
      if (!includeSame && a.discipline === b.discipline) continue;
      if (
        a.entity.generatedBy &&
        b.entity.generatedBy &&
        a.entity.generatedBy === b.entity.generatedBy
      ) {
        continue;
      }

      const hard = boxOverlap(a.box, b.box);
      if (hard && hard.volume >= minVol) {
        clashes.push({
          id: `clash-${++seq}`,
          entityAId: a.entity.id,
          entityBId: b.entity.id,
          disciplineA: a.discipline,
          disciplineB: b.discipline,
          severity: "hard",
          center: hard.center,
          overlapVolume: hard.volume,
          penetrationMm: hard.minPenetration,
          status: "open",
        });
        continue;
      }

      if (clearance > 0) {
        const soft = boxOverlap(expandBox(a.box, clearance * 0.5), expandBox(b.box, clearance * 0.5));
        if (soft && soft.volume >= minVol) {
          clashes.push({
            id: `clash-${++seq}`,
            entityAId: a.entity.id,
            entityBId: b.entity.id,
            disciplineA: a.discipline,
            disciplineB: b.discipline,
            severity: "clearance",
            center: soft.center,
            overlapVolume: soft.volume,
            penetrationMm: soft.minPenetration,
            status: "open",
          });
        }
      }
    }
  }

  return clashes.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === "hard" ? -1 : 1;
    return b.overlapVolume - a.overlapVolume;
  });
}

export function buildClashMarkerEntities(
  clashes: readonly CoordinationClash[],
  layerId: string,
  radius = 250,
): Entity[] {
  const out: Entity[] = [];
  for (const c of clashes) {
    const color = c.severity === "hard" ? "#ef4444" : "#f59e0b";
    const cx = c.center.x;
    const cy = c.center.y;
    out.push({
      ...makeCircle(`coord:${c.id}:ring`, { x: cx, y: cy }, radius, layerId),
      ...DEFAULT_APPEARANCE,
      color,
      lineweight: 0.5,
      generatedBy: COORDINATION_MARKER_OWNER,
    });
    out.push({
      ...makeLine(
        `coord:${c.id}:x1`,
        { x: cx - radius * 0.7, y: cy - radius * 0.7 },
        { x: cx + radius * 0.7, y: cy + radius * 0.7 },
        layerId,
      ),
      ...DEFAULT_APPEARANCE,
      color,
      generatedBy: COORDINATION_MARKER_OWNER,
    });
    out.push({
      ...makeLine(
        `coord:${c.id}:x2`,
        { x: cx - radius * 0.7, y: cy + radius * 0.7 },
        { x: cx + radius * 0.7, y: cy - radius * 0.7 },
        layerId,
      ),
      ...DEFAULT_APPEARANCE,
      color,
      generatedBy: COORDINATION_MARKER_OWNER,
    });
  }
  return out;
}

export function groupClashesByDisciplinePair(
  clashes: readonly CoordinationClash[],
): ClashDisciplineGroup[] {
  const map = new Map<
    string,
    {
      disciplineA: CoordinationDiscipline;
      disciplineB: CoordinationDiscipline;
      hardCount: number;
      clearanceCount: number;
      openCount: number;
      clashes: CoordinationClash[];
    }
  >();
  for (const c of clashes) {
    const [dA, dB] =
      c.disciplineA.localeCompare(c.disciplineB) <= 0
        ? [c.disciplineA, c.disciplineB]
        : [c.disciplineB, c.disciplineA];
    const key = `${dA}\u2194${dB}`;
    let entry = map.get(key);
    if (!entry) {
      entry = {
        disciplineA: dA,
        disciplineB: dB,
        hardCount: 0,
        clearanceCount: 0,
        openCount: 0,
        clashes: [],
      };
      map.set(key, entry);
    }
    if (c.severity === "hard") entry.hardCount += 1;
    else entry.clearanceCount += 1;
    if ((c.status ?? "open") === "open") entry.openCount += 1;
    entry.clashes.push(c);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, v]) => ({ key, ...v }));
}

export function filterClashes(
  clashes: readonly CoordinationClash[],
  filter: {
    readonly status?: ClashStatus | "all";
    readonly severity?: ClashSeverity | "all";
    readonly pairKey?: string | "all";
  },
): CoordinationClash[] {
  return clashes.filter((c) => {
    if (filter.status && filter.status !== "all" && (c.status ?? "open") !== filter.status) {
      return false;
    }
    if (filter.severity && filter.severity !== "all" && c.severity !== filter.severity) {
      return false;
    }
    if (filter.pairKey && filter.pairKey !== "all") {
      const [dA, dB] =
        c.disciplineA.localeCompare(c.disciplineB) <= 0
          ? [c.disciplineA, c.disciplineB]
          : [c.disciplineB, c.disciplineA];
      if (`${dA}\u2194${dB}` !== filter.pairKey) return false;
    }
    return true;
  });
}

export function clashFocusBounds(clash: CoordinationClash, padMm = 1200): Bounds {
  const pad = Math.max(100, padMm);
  return {
    minX: clash.center.x - pad,
    minY: clash.center.y - pad,
    maxX: clash.center.x + pad,
    maxY: clash.center.y + pad,
  };
}

function statusToBcf(status: ClashStatus | undefined): string {
  switch (status ?? "open") {
    case "reviewed":
      return "InProgress";
    case "resolved":
      return "Resolved";
    case "approved":
      return "Closed";
    default:
      return "Open";
  }
}

function statusFromBcf(raw: unknown): ClashStatus {
  const s = String(raw ?? "").toLowerCase();
  if (s === "inprogress" || s === "reviewed") return "reviewed";
  if (s === "resolved") return "resolved";
  if (s === "closed" || s === "approved") return "approved";
  return "open";
}

export function exportClashesBcfJson(
  clashes: readonly CoordinationClash[],
  projectName = "Amalgative Draft",
): string {
  const payload = {
    schema: "bcf-lite-v2",
    project: projectName,
    exportedAt: new Date().toISOString(),
    topicCount: clashes.length,
    topics: clashes.map((c) => ({
      guid: c.id,
      topicType: c.severity === "hard" ? "Clash" : "Clearance",
      topicStatus: statusToBcf(c.status),
      title: [c.disciplineA, c.disciplineB, c.severity].join(" / "),
      description: [c.entityAId, c.entityBId, String(Math.round(c.overlapVolume))].join(" | "),
      referenceIds: [c.entityAId, c.entityBId],
      disciplineA: c.disciplineA,
      disciplineB: c.disciplineB,
      penetrationMm: c.penetrationMm,
      overlapVolume: c.overlapVolume,
      ...(c.note ? { note: c.note } : {}),
      viewpoint: {
        cameraTarget: c.center,
      },
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export function importClashesBcfJson(jsonText: string): {
  clashes: CoordinationClash[];
  error?: string;
} {
  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.topics)) {
      return { clashes: [], error: "invalid-bcf-json" };
    }
    const out: CoordinationClash[] = [];
    for (let i = 0; i < parsed.topics.length; i++) {
      const topic = parsed.topics[i] as Record<string, unknown> | null;
      if (!topic || typeof topic !== "object") continue;
      const refs = Array.isArray(topic.referenceIds) ? topic.referenceIds : [];
      const vp = topic.viewpoint as Record<string, unknown> | undefined;
      const tgt = vp?.cameraTarget as Record<string, unknown> | undefined;
      const x = Number(tgt?.x ?? 0);
      const y = Number(tgt?.y ?? 0);
      const z = Number(tgt?.z ?? 0);
      const rawType = String(topic.topicType ?? "").toLowerCase();
      const dA = String(topic.disciplineA ?? "");
      const dB = String(topic.disciplineB ?? "");
      const rawTitle = String(topic.title ?? "").split("/").map((s) => s.trim().toLowerCase());
      const discA: CoordinationDiscipline = VALID_DISCIPLINES.has(dA)
        ? (dA as CoordinationDiscipline)
        : VALID_DISCIPLINES.has(rawTitle[0] ?? "")
          ? (rawTitle[0] as CoordinationDiscipline)
          : "other";
      const discB: CoordinationDiscipline = VALID_DISCIPLINES.has(dB)
        ? (dB as CoordinationDiscipline)
        : VALID_DISCIPLINES.has(rawTitle[1] ?? "")
          ? (rawTitle[1] as CoordinationDiscipline)
          : "other";
      const descParts = String(topic.description ?? "").split("|").map((s) => s.trim());
      const vol = Number(topic.overlapVolume ?? descParts[2] ?? 0);
      const pen = Number(topic.penetrationMm ?? 0);
      out.push({
        id: typeof topic.guid === "string" && topic.guid ? topic.guid : `clash-import-${i + 1}`,
        entityAId: String(refs[0] ?? descParts[0] ?? ""),
        entityBId: String(refs[1] ?? descParts[1] ?? ""),
        disciplineA: discA,
        disciplineB: discB,
        severity: rawType === "clearance" ? "clearance" : "hard",
        center: {
          x: Number.isFinite(x) ? x : 0,
          y: Number.isFinite(y) ? y : 0,
          z: Number.isFinite(z) ? z : 0,
        },
        overlapVolume: Number.isFinite(vol) ? vol : 0,
        penetrationMm: Number.isFinite(pen) ? pen : 0,
        status: statusFromBcf(topic.topicStatus),
        ...(typeof topic.note === "string" && topic.note ? { note: topic.note } : {}),
      });
    }
    return { clashes: out };
  } catch {
    return { clashes: [], error: "invalid-bcf-json" };
  }
}

export function exportClashesCsv(clashes: readonly CoordinationClash[]): string {
  const header = "id,severity,disciplineA,entityA,disciplineB,entityB,x,y,z,penetrationMm,overlapVolumeMm3";
  const rows = clashes.map((c) =>
    [
      c.id,
      c.severity,
      c.disciplineA,
      c.entityAId,
      c.disciplineB,
      c.entityBId,
      Math.round(c.center.x),
      Math.round(c.center.y),
      Math.round(c.center.z),
      Math.round(c.penetrationMm),
      Math.round(c.overlapVolume),
    ].join(","),
  );
  return [header, ...rows].join("\n");
}
