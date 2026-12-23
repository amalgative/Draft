/**
 * Associative "Pick Walls" boundary chaining for Floors, Roofs, and Ceilings.
 *
 * Chains a set of straight walls into a clean closed boundary polygon along their
 * exterior face, centerline, or interior face, and stores `boundaryWallIds` so
 * slabs can re-sync automatically when host walls move.
 */

import type { Point } from "../../engine/geometry/vec";
import type { ElementId } from "./ids";
import type { ElementModel } from "./model";
import { wallThickness } from "./solve";

export const BOUNDARY_WALL_IDS_PARAMETER = "boundaryWallIds";
export const BOUNDARY_FACE_PARAMETER = "boundaryFace";

export type SlabBoundaryFace = "exterior" | "centerline" | "interior";

function lineIntersection2D(a1: Point, a2: Point, b1: Point, b2: Point): Point | null {
  const dax = a2.x - a1.x;
  const day = a2.y - a1.y;
  const dbx = b2.x - b1.x;
  const dby = b2.y - b1.y;
  const denom = dax * dby - day * dbx;
  if (Math.abs(denom) < 1e-6) return null;
  const t = ((b1.x - a1.x) * dby - (b1.y - a1.y) * dbx) / denom;
  return { x: a1.x + t * dax, y: a1.y + t * day };
}

function offsetSegment(
  start: Point,
  end: Point,
  offsetMm: number,
): { start: Point; end: Point } {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6 || offsetMm === 0) return { start: { ...start }, end: { ...end } };
  const nx = (-dy / len) * offsetMm;
  const ny = (dx / len) * offsetMm;
  return {
    start: { x: start.x + nx, y: start.y + ny },
    end: { x: end.x + nx, y: end.y + ny },
  };
}

/**
 * Chain selected straight walls into a closed boundary loop along the requested face.
 * Orders walls by nearest-endpoint chaining, computes face-offset intersections at corners,
 * and returns a clean closed polygon (at least 3 vertices) or `null` if invalid.
 */
export function computeBoundaryFromWallIds(
  model: ElementModel,
  wallIds: readonly ElementId[],
  face: SlabBoundaryFace = "exterior",
): Point[] | null {
  const segs: { id: string; start: Point; end: Point; thick: number }[] = [];
  for (const id of wallIds) {
    const w = model.element(id);
    if (!w || w.category !== "wall" || w.location?.kind !== "line") continue;
    segs.push({
      id: w.id,
      start: { ...w.location.start },
      end: { ...w.location.end },
      thick: wallThickness(model, w),
    });
  }
  if (segs.length < 3) return null;

  // Nearest-endpoint chain ordering
  const ordered: { start: Point; end: Point; thick: number }[] = [segs[0]!];
  const remaining = segs.slice(1);
  while (remaining.length > 0) {
    const tail = ordered[ordered.length - 1]!.end;
    let bestIdx = 0;
    let bestDist = Infinity;
    let flip = false;
    for (let i = 0; i < remaining.length; i++) {
      const s = remaining[i]!;
      const ds = Math.hypot(s.start.x - tail.x, s.start.y - tail.y);
      const de = Math.hypot(s.end.x - tail.x, s.end.y - tail.y);
      if (ds < bestDist) {
        bestDist = ds;
        bestIdx = i;
        flip = false;
      }
      if (de < bestDist) {
        bestDist = de;
        bestIdx = i;
        flip = true;
      }
    }
    const picked = remaining.splice(bestIdx, 1)[0]!;
    ordered.push(
      flip
        ? { start: picked.end, end: picked.start, thick: picked.thick }
        : { start: picked.start, end: picked.end, thick: picked.thick },
    );
  }

  // Ensure consistent CCW winding for outward exterior offset
  let signedArea = 0;
  for (let i = 0; i < ordered.length; i++) {
    const a = ordered[i]!.start;
    const b = ordered[i]!.end;
    signedArea += a.x * b.y - b.x * a.y;
  }
  const ccwSign = signedArea >= 0 ? 1 : -1;
  const faceSign = face === "exterior" ? -ccwSign : face === "interior" ? ccwSign : 0;

  const shifted = ordered.map((s) => offsetSegment(s.start, s.end, faceSign * (s.thick / 2)));
  const poly: Point[] = [];
  for (let i = 0; i < shifted.length; i++) {
    const prev = shifted[(i - 1 + shifted.length) % shifted.length]!;
    const curr = shifted[i]!;
    const ix = lineIntersection2D(prev.start, prev.end, curr.start, curr.end);
    poly.push(ix ?? { ...curr.start });
  }
  return poly.length >= 3 ? poly : null;
}

/**
 * Re-sync every floor, roof, and ceiling carrying `boundaryWallIds` so moving any linked
 * perimeter wall updates its hosted slab boundary automatically.
 */
export function syncSlabBoundariesFromWalls(model: ElementModel): number {
  let updated = 0;
  for (const el of model.elements()) {
    if (el.category !== "floor" && el.category !== "roof" && el.category !== "ceiling") continue;
    const rawIds = el.parameters[BOUNDARY_WALL_IDS_PARAMETER];
    if (typeof rawIds !== "string" || !rawIds.trim()) continue;
    let wallIds: string[];
    try {
      const parsed = JSON.parse(rawIds);
      if (!Array.isArray(parsed) || parsed.length < 3) continue;
      wallIds = parsed.filter((x): x is string => typeof x === "string");
    } catch {
      continue;
    }
    const faceRaw = el.parameters[BOUNDARY_FACE_PARAMETER];
    const face: SlabBoundaryFace =
      faceRaw === "centerline" || faceRaw === "interior" ? faceRaw : "exterior";
    const poly = computeBoundaryFromWallIds(model, wallIds, face);
    if (!poly) continue;
    el.location = { kind: "boundary", points: poly };
    updated += 1;
  }
  return updated;
}
