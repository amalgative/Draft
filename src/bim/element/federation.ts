/**
 * Linked `.ambd` / `.ifc` Multi-File Federation & Cross-Model Clash Detection (BIM 3.0 Phase D).
 */

import { solidFacesOf, type Entity, type SolidEntity } from "../../engine/scene/entity";
import { ModelDocumentSchema, fromDocument } from "../io/ambd";
import { importIfcToBim } from "../io/ifcToBim";
import type { BimClash } from "./clash";
import { IdMinter } from "./ids";
import { ElementModel } from "./model";
import { elementOfEmitted, regenerate } from "./solve";

export const LINK_DISCIPLINES = [
  "architecture",
  "structural",
  "mep",
  "site",
  "other",
] as const;
export type LinkDiscipline = (typeof LINK_DISCIPLINES)[number];

export interface FederatedLink {
  readonly id: string;
  readonly name: string;
  readonly format: "ambd" | "ifc";
  readonly sourcePath: string;
  readonly discipline: LinkDiscipline;
  visible: boolean;
  halftone: boolean;
  loaded: boolean;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  rotationDeg: number;
}

export function transformPointByLink(
  p: { readonly x: number; readonly y: number; readonly z: number },
  link: FederatedLink,
): { x: number; y: number; z: number } {
  const rad = (link.rotationDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    x: link.offsetX + p.x * c - p.y * s,
    y: link.offsetY + p.x * s + p.y * c,
    z: link.offsetZ + p.z,
  };
}

function xf2d(
  p: { readonly x: number; readonly y: number },
  link: FederatedLink,
): { x: number; y: number } {
  const res = transformPointByLink({ x: p.x, y: p.y, z: 0 }, link);
  return { x: res.x, y: res.y };
}

export async function loadFederatedModel(
  link: FederatedLink,
  content: string,
): Promise<{ ok: true; model: ElementModel } | { ok: false; error: string }> {
  if (link.format === "ambd") {
    let raw: unknown;
    try {
      raw = JSON.parse(content);
    } catch {
      return { ok: false, error: "invalid_json" };
    }
    const parsed = ModelDocumentSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: "invalid_ambd" };
    return { ok: true, model: fromDocument(parsed.data).model };
  }

  const m = new ElementModel(new IdMinter("lk"));
  const res = await importIfcToBim(m, content);
  if (res.refusal) return { ok: false, error: res.refusal };
  return { ok: true, model: m };
}

/**
 * Emit transformed read-only coordination entities for a linked `.ambd`/`.ifc` model,
 * optionally halftoned and tagged under `grid:link:<id>`.
 */
export function emitFederatedLinkEntities(
  link: FederatedLink,
  linkedModel: ElementModel,
): Entity[] {
  if (!link.visible || !link.loaded) return [];
  const regen = regenerate(linkedModel);
  const tag = "grid:link:" + link.id;
  const rad = (link.rotationDeg * Math.PI) / 180;
  const htStyle = link.halftone
    ? { color: "#7a8494", transparency: 0.55 }
    : {};

  return regen.entities.map((ent) => {
    const id = "lnk:" + link.id + ":" + ent.id;
    const base = { ...ent, id, generatedBy: tag, ...htStyle };
    if (ent.type === "line") {
      return { ...base, a: xf2d(ent.a, link), b: xf2d(ent.b, link) } as Entity;
    }
    if (ent.type === "polyline") {
      return {
        ...base,
        vertices: ent.vertices.map((v) => ({ ...v, ...xf2d(v, link) })),
      } as Entity;
    }
    if (ent.type === "circle") {
      return { ...base, center: xf2d(ent.center, link) } as Entity;
    }
    if (ent.type === "arc") {
      return {
        ...base,
        center: xf2d(ent.center, link),
        startAngle: ent.startAngle + rad,
        endAngle: ent.endAngle + rad,
      } as Entity;
    }
    if (ent.type === "solid") {
      return {
        ...base,
        at: xf2d(ent.at, link),
        rotation: ent.rotation + rad,
        elevation: (ent.elevation ?? 0) + link.offsetZ,
      } as Entity;
    }
    return base as Entity;
  });
}

interface Aabb3D {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

function transformedSolidBox(solid: SolidEntity, link?: FederatedLink): Aabb3D | null {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const face of solidFacesOf(solid, 1)) {
    for (const raw of face) {
      const p = link ? transformPointByLink(raw, link) : raw;
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.z < minZ) minZ = p.z;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
      if (p.z > maxZ) maxZ = p.z;
    }
  }
  return Number.isFinite(minX) ? { minX, minY, minZ, maxX, maxY, maxZ } : null;
}

function overlap3D(a: Aabb3D, b: Aabb3D, tol: number): {
  volumeMm3: number;
  at: { x: number; y: number; z: number };
} | null {
  const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const oy = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  if (ox <= tol || oy <= tol || oz <= tol) return null;
  return {
    volumeMm3: ox * oy * oz,
    at: {
      x: (Math.max(a.minX, b.minX) + Math.min(a.maxX, b.maxX)) / 2,
      y: (Math.max(a.minY, b.minY) + Math.min(a.maxY, b.maxY)) / 2,
      z: (Math.max(a.minZ, b.minZ) + Math.min(a.maxZ, b.maxZ)) / 2,
    },
  };
}

/**
 * Deterministic cross-model 3D clash detection across the host model and every
 * visible loaded federated link.
 */
export function detectFederatedClashes(
  hostModel: ElementModel,
  loadedLinks: readonly { readonly link: FederatedLink; readonly model: ElementModel }[],
  opts: { readonly toleranceMm?: number } = {},
): BimClash[] {
  const tol = opts.toleranceMm ?? 1;
  type Entry = {
    sourceId: string;
    refId: string;
    category: BimClash["categoryA"];
    box: Aabb3D;
  };

  const groups: Entry[][] = [];
  const hostEntries: Entry[] = [];
  for (const ent of regenerate(hostModel).entities) {
    if (ent.type !== "solid") continue;
    const elId = elementOfEmitted(ent);
    const el = elId ? hostModel.element(elId) : undefined;
    if (!el || el.category === "room" || el.category === "mass") continue;
    const box = transformedSolidBox(ent);
    if (box) hostEntries.push({ sourceId: "host", refId: el.id, category: el.category, box });
  }
  groups.push(hostEntries);

  for (const { link, model } of loadedLinks) {
    if (!link.loaded || !link.visible) continue;
    const list: Entry[] = [];
    for (const ent of regenerate(model).entities) {
      if (ent.type !== "solid") continue;
      const elId = elementOfEmitted(ent);
      const el = elId ? model.element(elId) : undefined;
      if (!el || el.category === "room" || el.category === "mass") continue;
      const box = transformedSolidBox(ent, link);
      if (box) {
        list.push({
          sourceId: link.id,
          refId: link.name + ":" + el.id,
          category: el.category,
          box,
        });
      }
    }
    groups.push(list);
  }

  const seen = new Map<string, BimClash>();
  for (let gA = 0; gA < groups.length; gA += 1) {
    for (let gB = gA + 1; gB < groups.length; gB += 1) {
      for (const a of groups[gA]!) {
        for (const b of groups[gB]!) {
          const hit = overlap3D(a.box, b.box, tol);
          if (!hit) continue;
          const pairKey = a.refId < b.refId ? a.refId + "|" + b.refId : b.refId + "|" + a.refId;
          const existing = seen.get(pairKey);
          if (!existing || hit.volumeMm3 > existing.volumeMm3) {
            seen.set(pairKey, {
              id: "fed-clash:" + pairKey,
              elementA: a.refId,
              elementB: b.refId,
              categoryA: a.category,
              categoryB: b.category,
              volumeMm3: hit.volumeMm3,
              at: hit.at,
              summary: [a.category, a.refId, "x", b.category, b.refId].join(" "),
            });
          }
        }
      }
    }
  }

  return [...seen.values()].sort((a, b) => a.id.localeCompare(b.id));
}
