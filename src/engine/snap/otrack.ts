import { dist, type Point } from "../geometry/vec";
import type { EntityId } from "../scene/entity";

/** An object-snap point acquired for Object Snap Tracking (F11 / OTRACK). */
export interface OtrackPoint {
  readonly at: Point;
  readonly entityId?: EntityId;
}

/** Keep at most three recent acquired OTRACK points so rays stay legible. */
export const MAX_OTRACK_POINTS = 3;

/** Remember `next`, most recent first, deduplicated within 1e-6 and capped. */
export function acquireOtrack(
  current: readonly OtrackPoint[],
  next: OtrackPoint,
): readonly OtrackPoint[] {
  const same = (p: OtrackPoint) => dist(p.at, next.at) < 1e-6;
  return [next, ...current.filter((p) => !same(p))].slice(0, MAX_OTRACK_POINTS);
}

/** One active tracking ray shown to explain the OTRACK alignment. */
export interface OtrackRay {
  readonly base: Point;
  readonly angle: number;
}

export interface OtrackResult {
  readonly point: Point;
  readonly rays: readonly OtrackRay[];
}

export interface OtrackOptions {
  readonly aperture: number;
  readonly polar: boolean;
  readonly polarIncrement: number;
  readonly polarThreshold: number;
  readonly isometric?: boolean;
}

const DEG = Math.PI / 180;

function candidateDirections(opts: OtrackOptions): number[] {
  if (opts.isometric) {
    return [30 * DEG, 90 * DEG, 150 * DEG];
  }
  if (opts.polar && opts.polarIncrement > 0) {
    const out: number[] = [];
    for (let deg = 0; deg < 180 - 1e-6; deg += opts.polarIncrement) {
      out.push(deg * DEG);
    }
    return out.length > 0 ? out : [0, Math.PI / 2];
  }
  return [0, Math.PI / 2];
}

interface MatchedRay {
  readonly base: Point;
  readonly angle: number;
  readonly projected: Point;
  readonly perpDist: number;
}

function intersectLines(
  a0: Point,
  aAngle: number,
  b0: Point,
  bAngle: number,
): Point | null {
  const ax = Math.cos(aAngle);
  const ay = Math.sin(aAngle);
  const bx = Math.cos(bAngle);
  const by = Math.sin(bAngle);
  const det = ax * by - ay * bx;
  if (Math.abs(det) <= 1e-4) return null;
  const dx = b0.x - a0.x;
  const dy = b0.y - a0.y;
  const t = (dx * by - dy * bx) / det;
  return { x: a0.x + t * ax, y: a0.y + t * ay };
}

/**
 * Find single-ray alignment or two-ray intersection from acquired OTRACK
 * points, in UCS coordinates. Returns null when cursor is outside `aperture`.
 */
export function findOtrack(
  cursor: Point,
  points: readonly OtrackPoint[],
  opts: OtrackOptions,
): OtrackResult | null {
  if (points.length === 0 || opts.aperture <= 0) return null;
  const dirs = candidateDirections(opts);
  const matchedPerPoint: MatchedRay[] = [];

  for (const pt of points) {
    if (dist(cursor, pt.at) < 1e-6) continue;
    let best: MatchedRay | null = null;
    for (const theta of dirs) {
      const ux = Math.cos(theta);
      const uy = Math.sin(theta);
      const vx = cursor.x - pt.at.x;
      const vy = cursor.y - pt.at.y;
      const proj = vx * ux + vy * uy;
      const px = pt.at.x + proj * ux;
      const py = pt.at.y + proj * uy;
      const perpDist = Math.hypot(cursor.x - px, cursor.y - py);
      if (perpDist <= opts.aperture && (!best || perpDist < best.perpDist)) {
        best = {
          base: pt.at,
          angle: theta,
          projected: { x: px, y: py },
          perpDist,
        };
      }
    }
    if (best) matchedPerPoint.push(best);
  }

  if (matchedPerPoint.length === 0) return null;

  // Prefer the intersection of two non-parallel tracking rays when near the corner.
  let bestIx: { point: Point; rays: readonly [OtrackRay, OtrackRay]; dist: number } | null = null;
  for (let i = 0; i < matchedPerPoint.length; i++) {
    for (let j = i + 1; j < matchedPerPoint.length; j++) {
      const r1 = matchedPerPoint[i]!;
      const r2 = matchedPerPoint[j]!;
      if (dist(r1.base, r2.base) < 1e-6) continue;
      const ix = intersectLines(r1.base, r1.angle, r2.base, r2.angle);
      if (!ix) continue;
      const d = dist(cursor, ix);
      if (d <= opts.aperture * 1.5 && (!bestIx || d < bestIx.dist)) {
        bestIx = {
          point: ix,
          rays: [
            { base: r1.base, angle: r1.angle },
            { base: r2.base, angle: r2.angle },
          ],
          dist: d,
        };
      }
    }
  }
  if (bestIx) {
    return { point: bestIx.point, rays: bestIx.rays };
  }

  matchedPerPoint.sort((a, b) => a.perpDist - b.perpDist);
  const top = matchedPerPoint[0]!;
  return {
    point: top.projected,
    rays: [{ base: top.base, angle: top.angle }],
  };
}
