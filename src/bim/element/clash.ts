/**
 * BIM 3D Solid Clash Detection routed into the BIM Issues Panel (`clashes`),
 * reusing Draft's Manifold boolean `interferences` engine when loaded, with a
 * deterministic 3D AABB broad-phase & fallback so headless/unit contexts stay fast.
 *
 * Keeps `BimClash` strictly separate from live `ISSUE_KINDS` (`issue.test.ts` invariant).
 */

import { t } from "../../i18n/t";
import { interferences, loadKernel } from "../../engine/scene/boolean";
import { solidFacesOf, type SolidEntity } from "../../engine/scene/entity";
import type { Point3 } from "../../engine/scene/solid";
import type { Category } from "./category";
import type { Element } from "./element";
import { FOUNDATION_COLUMN_PARAMETER } from "./foundation";
import type { ElementModel } from "./model";
import { cutsItsHost } from "./opening";
import { elementOfEmitted, regenerate } from "./solve";

export interface BimClash {
  readonly id: string;
  readonly elementA: string;
  readonly elementB: string;
  readonly categoryA: Category;
  readonly categoryB: Category;
  readonly volumeMm3: number;
  readonly at: { readonly x: number; readonly y: number; readonly z: number };
  readonly summary: string;
}

interface Aabb3D {
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
}

interface SolidEntry {
  readonly element: Element;
  readonly solid: SolidEntity;
  readonly faces: Point3[][];
  readonly box: Aabb3D;
}

function solidAabb(faces: readonly Point3[][]): Aabb3D | null {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const face of faces) {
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

function boxOverlap(a: Aabb3D, b: Aabb3D, tol: number): {
  volume: number;
  center: { x: number; y: number; z: number };
} | null {
  const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const oy = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  if (ox <= tol || oy <= tol || oz <= tol) return null;
  return {
    volume: ox * oy * oz,
    center: {
      x: (Math.max(a.minX, b.minX) + Math.min(a.maxX, b.maxX)) / 2,
      y: (Math.max(a.minY, b.minY) + Math.min(a.maxY, b.maxY)) / 2,
      z: (Math.max(a.minZ, b.minZ) + Math.min(a.maxZ, b.maxZ)) / 2,
    },
  };
}

function isIntentionalRelation(
  a: Element,
  b: Element,
  joinedPairs: ReadonlySet<string>,
): boolean {
  if (a.id === b.id) return true;
  // Hosted openings and their host wall do not clash.
  if (cutsItsHost(a) && a.host?.kind === "element" && a.host.id === b.id) return true;
  if (cutsItsHost(b) && b.host?.kind === "element" && b.host.id === a.id) return true;
  // Pad/strip foundations sitting under their referenced column or host wall do not clash.
  if (a.category === "foundation" && a.parameters[FOUNDATION_COLUMN_PARAMETER] === b.id) {
    return true;
  }
  if (b.category === "foundation" && b.parameters[FOUNDATION_COLUMN_PARAMETER] === a.id) {
    return true;
  }
  // Solved wall junctions intentionally meet cleanly at corners/tees.
  const key = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
  if (joinedPairs.has(key)) return true;
  return false;
}

/**
 * Run non-destructive 3D solid clash detection across emitted BIM elements.
 * Skips hosted pairs, foundations under their columns/walls, and solved wall junctions.
 */
export async function detectBimClashes(
  model: ElementModel,
  opts: { readonly toleranceMm?: number; readonly useKernel?: boolean } = {},
): Promise<BimClash[]> {
  const tol = opts.toleranceMm ?? 1;
  const regen = regenerate(model);

  const joinedPairs = new Set<string>();
  for (const j of regen.junctions) {
    const ids = j.members.map((m) => m.id);
    for (let i = 0; i < ids.length; i++) {
      for (let k = i + 1; k < ids.length; k++) {
        const a = ids[i]!;
        const b = ids[k]!;
        joinedPairs.add(a < b ? `${a}:${b}` : `${b}:${a}`);
      }
    }
  }

  const entries: SolidEntry[] = [];
  for (const ent of regen.entities) {
    if (ent.type !== "solid") continue;
    const ownerId = elementOfEmitted(ent);
    if (!ownerId) continue;
    const el = model.element(ownerId);
    if (!el || el.category === "room" || el.category === "mass") continue;
    const faces = solidFacesOf(ent, 1);
    const box = solidAabb(faces);
    if (!box) continue;
    entries.push({ element: el, solid: ent, faces, box });
  }

  let kernelReady = false;
  if (opts.useKernel !== false && entries.length >= 2) {
    try {
      await loadKernel();
      kernelReady = true;
    } catch {
      kernelReady = false;
    }
  }

  const seenPairs = new Map<string, BimClash>();
  for (let i = 0; i < entries.length; i++) {
    const ea = entries[i]!;
    for (let j = i + 1; j < entries.length; j++) {
      const eb = entries[j]!;
      if (isIntentionalRelation(ea.element, eb.element, joinedPairs)) continue;
      const aabb = boxOverlap(ea.box, eb.box, tol);
      if (!aabb) continue;

      let volume = aabb.volume;
      if (kernelReady) {
        const origin = { x: aabb.center.x, y: aabb.center.y, z: aabb.center.z };
        const res = interferences([ea.faces, eb.faces], origin, 2, true);
        if (Array.isArray(res)) {
          if (res.length === 0) continue;
          volume = res.reduce((sum, c) => sum + c.volume, 0);
          if (volume <= 1) continue;
        }
      }

      const [firstId, secondId, firstCat, secondCat] =
        ea.element.id <= eb.element.id
          ? [ea.element.id, eb.element.id, ea.element.category, eb.element.category]
          : [eb.element.id, ea.element.id, eb.element.category, ea.element.category];
      const pairKey = `${firstId}:${secondId}`;
      const existing = seenPairs.get(pairKey);
      if (existing && existing.volumeMm3 >= volume) continue;

      const cm3 = (volume / 1000).toFixed(1);
      seenPairs.set(pairKey, {
        id: pairKey,
        elementA: firstId,
        elementB: secondId,
        categoryA: firstCat,
        categoryB: secondCat,
        volumeMm3: volume,
        at: aabb.center,
        summary: t("bim.clash.summary", {
          catA: firstCat,
          idA: firstId,
          catB: secondCat,
          idB: secondId,
          volume: cm3,
        }),
      });
    }
  }

  return [...seenPairs.values()].sort((a, b) => b.volumeMm3 - a.volumeMm3);
}
