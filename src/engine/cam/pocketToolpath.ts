import { dist, type Point } from "../geometry/vec";
import {
  boundsOfSegments,
  flattenSegments,
  loopAsPolyline,
  polylineSegments,
  type Entity,
  type PolyVertex,
} from "../scene/entity";
import { DEFAULT_LAYER_ID, type LayerId } from "../scene/layer";
import { exactLoopArea, reverseLoop } from "../scene/regionArea";
import { offsetLoop } from "./kerf";
import type { CutPath, ProfileExportPlan } from "./profileExport";

export type PocketDirection = "inside-out" | "outside-in";

export interface PocketOptions {
  /** Cutter diameter in drawing units (must be > 0). */
  readonly toolDiameter: number;
  /** Radial stepover fraction of `toolDiameter` in `(0, 1]`, default `0.5`. */
  readonly stepover?: number;
  /** Concentric ordering: inner rings first (`inside-out`) or perimeter first. */
  readonly direction?: PocketDirection;
}

export interface PocketRing {
  readonly vertices: readonly PolyVertex[];
  readonly passIndex: number;
  readonly ringLevel: number;
  readonly layerId: LayerId;
  readonly color: Entity["color"];
}

export interface PocketToolpathResult {
  readonly rings: readonly PocketRing[];
  readonly ringCount: number;
  readonly skippedOpenCount: number;
  readonly totalLength: number;
  readonly pathPlan: ProfileExportPlan;
}

const MAX_RINGS_PER_PART = 250;

function segLength(a: PolyVertex, b: PolyVertex): number {
  const chord = dist(a, b);
  if (chord <= 1e-12 || Math.abs(a.bulge) <= 1e-9) return chord;
  const theta = 4 * Math.atan(Math.abs(a.bulge));
  const halfSin = Math.sin(theta / 2);
  if (Math.abs(halfSin) <= 1e-12) return chord;
  return (chord / (2 * halfSin)) * theta;
}

function loopPerimeter(vertices: readonly PolyVertex[]): number {
  let len = 0;
  for (let i = 0; i < vertices.length; i++) {
    len += segLength(vertices[i]!, vertices[(i + 1) % vertices.length]!);
  }
  return len;
}

function flattenForInside(loop: readonly PolyVertex[]): readonly Point[] {
  if (loop.some((v) => Math.abs(v.bulge) > 1e-6)) {
    const pts = flattenSegments(polylineSegments(loopAsPolyline(loop)), { ofRadius: 1 / 64 });
    if (pts.length >= 3) return pts;
  }
  return loop;
}

function pointInsideLoop(p: Point, loop: readonly PolyVertex[]): boolean {
  const poly = flattenForInside(loop);
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    const intersect = (a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y + 1e-18) + a.x;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointToSegDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-18) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function segsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const cross = (p: Point, q: Point, r: Point) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  if (Math.abs(d1) <= 1e-9 && pointToSegDist(a, c, d) <= 1e-9) return true;
  if (Math.abs(d2) <= 1e-9 && pointToSegDist(b, c, d) <= 1e-9) return true;
  if (Math.abs(d3) <= 1e-9 && pointToSegDist(c, a, b) <= 1e-9) return true;
  if (Math.abs(d4) <= 1e-9 && pointToSegDist(d, a, b) <= 1e-9) return true;
  return false;
}

function ringClearsHoles(ring: readonly PolyVertex[], holes: readonly (readonly PolyVertex[])[], minClearance: number): boolean {
  if (holes.length === 0) return true;
  const ringPts = flattenForInside(ring);
  const nRing = ringPts.length;
  if (nRing < 2) return true;
  const tol = minClearance * 0.85;
  for (const h of holes) {
    // Reject if any ring vertex or edge midpoint lies inside a hole polygon.
    for (let i = 0; i < nRing; i++) {
      const a = ringPts[i]!;
      const b = ringPts[(i + 1) % nRing]!;
      if (pointInsideLoop(a, h)) return false;
      const mid = { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
      if (pointInsideLoop(mid, h)) return false;
    }
    const holePts = flattenForInside(h);
    const nHole = holePts.length;
    if (nHole < 2) continue;
    // Reject if any ring edge passes too close to any hole vertex or crosses any hole edge.
    for (let hi = 0; hi < nHole; hi++) {
      const h1 = holePts[hi]!;
      const h2 = holePts[(hi + 1) % nHole]!;
      for (let ri = 0; ri < nRing; ri++) {
        const r1 = ringPts[ri]!;
        const r2 = ringPts[(ri + 1) % nRing]!;
        if (pointToSegDist(h1, r1, r2) < tol) return false;
        if (pointToSegDist(r1, h1, h2) < tol) return false;
        if (segsIntersect(r1, r2, h1, h2)) return false;
      }
    }
  }
  return true;
}

/**
 * Generates concentric 2.5D pocket clearing toolpaths from closed `part` contours in `plan`.
 * Reuses `offsetLoop` (`kerf.ts`) on reversed (clockwise) boundaries so inward offsets prune
 * self-intersections cleanly while preserving arc bulges.
 */
export function generatePocketToolpath(
  plan: ProfileExportPlan,
  opts: PocketOptions,
): PocketToolpathResult {
  const toolD = opts.toolDiameter;
  if (!Number.isFinite(toolD) || toolD <= 0) {
    throw new Error("Pocket tool diameter must be positive.");
  }
  const stepFrac = Math.min(0.95, Math.max(0.1, opts.stepover ?? 0.5));
  const step = toolD * stepFrac;
  const firstOffset = toolD / 2;
  const direction: PocketDirection = opts.direction ?? "inside-out";

  const holes = plan.paths.filter((p) => p.closed && p.role === "hole");
  const parts = plan.paths.filter((p) => p.closed && p.role === "part");
  const skippedOpenCount = plan.paths.filter((p) => !p.closed).length;

  const collected: PocketRing[] = [];
  let partCounter = 0;

  for (const part of parts) {
    if (part.vertices.length < 2) continue;
    const partBoundsBox = boundsOfSegments(polylineSegments(loopAsPolyline(part.vertices)));
    if (!partBoundsBox) continue;
    const localHoles = holes
      .filter((h) => {
        const hb = boundsOfSegments(polylineSegments(loopAsPolyline(h.vertices)));
        if (!hb) return false;
        return (
          hb.minX >= partBoundsBox.minX - 1e-6 &&
          hb.maxX <= partBoundsBox.maxX + 1e-6 &&
          hb.minY >= partBoundsBox.minY - 1e-6 &&
          hb.maxY <= partBoundsBox.maxY + 1e-6 &&
          h.vertices.length >= 2 &&
          pointInsideLoop(h.vertices[0]!, part.vertices)
        );
      })
      .map((h) => h.vertices);

    // Ensure part is clockwise so `offsetLoop(..., d > 0)` steps INWARD toward pocket center.
    const rawArea = exactLoopArea(part.vertices);
    const cwBoundary = rawArea > 0 ? reverseLoop(part.vertices) : [...part.vertices];
    const perPartRings: PocketRing[] = [];
    let currentArea = Math.abs(rawArea);
    let ringLevel = 0;

    while (ringLevel < MAX_RINGS_PER_PART) {
      const distInward = firstOffset + ringLevel * step;
      const off = offsetLoop(cwBoundary, distInward);
      if (off.loops.length === 0) break;

      const kept = off.loops.filter((l) => {
        if (l.vertices.length < 2) return false;
        const a = Math.abs(exactLoopArea(l.vertices));
        if (a <= 1e-7 || a >= currentArea) return false;
        return ringClearsHoles(l.vertices, localHoles, firstOffset);
      });
      if (kept.length === 0) break;

      currentArea = Math.max(...kept.map((l) => Math.abs(exactLoopArea(l.vertices))));
      for (const loop of kept) {
        // Restore CCW climb-cut orientation on the emitted ring.
        const ccw = exactLoopArea(loop.vertices) < 0 ? reverseLoop(loop.vertices) : loop.vertices;
        perPartRings.push({
          vertices: ccw,
          passIndex: partCounter,
          ringLevel,
          layerId: part.layerId ?? DEFAULT_LAYER_ID,
          color: part.color,
        });
      }
      ringLevel++;
    }

    if (direction === "inside-out") {
      perPartRings.sort((a, b) => b.ringLevel - a.ringLevel);
    }
    collected.push(...perPartRings);
    partCounter++;
  }

  let totalLength = 0;
  const cutPaths: CutPath[] = collected.map((r) => {
    totalLength += loopPerimeter(r.vertices);
    return {
      vertices: r.vertices,
      closed: true,
      role: "part",
      layerId: r.layerId,
      color: r.color,
      reversed: false,
      faceted: false,
      mixedLayers: false,
      at: { x: r.vertices[0]!.x, y: r.vertices[0]!.y },
    };
  });

  const pathPlan: ProfileExportPlan = {
    ...plan,
    paths: cutPaths,
  };

  return {
    rings: collected,
    ringCount: collected.length,
    skippedOpenCount,
    totalLength,
    pathPlan,
  };
}
