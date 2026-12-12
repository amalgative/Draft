import type { Point } from "../geometry/vec";
import type { Entity } from "./entity";
import { flatten } from "./entity";

/**
 * Polygon and fence selection — §3.4's **WPolygon**, **CPolygon** and **Fence**.
 *
 * The two-corner box already built covers the rectangular cases; these cover the
 * ones a rectangle cannot express, and §3.4 lists them because a plan is full of
 * them: the run of pipework that follows a corridor, the walls on one side of a
 * diagonal, the six columns in an L-shaped bay. A drafter reaching for a window
 * around those either takes too much or makes several passes.
 *
 * Its own module rather than part of the session for the reason `profile.ts` and
 * `taper.ts` are: what a polygon SELECTS is a geometry question with an answer,
 * and it should be checkable without a prompt in the way.
 *
 * **Everything here works on FLATTENED geometry**, which is the same
 * approximation the box selection makes and for the same reason: an arc is
 * already tessellated for drawing, and a selection that disagreed with what is on
 * screen would be worse than one that is a fraction of a pixel out.
 */

/** How a polygon decides what it has caught. */
export type LassoMode = "window" | "crossing" | "fence";

/**
 * Is a point inside a closed polygon?
 *
 * Ray casting, counting crossings of a ray to +X. A point exactly ON the boundary
 * is deliberately not special-cased: it lands on one side or the other depending
 * on the ray, and no drafter can place a selection boundary exactly through a
 * vertex on purpose — treating it as a distinct case would only make the answer
 * harder to predict, not more correct.
 */
export function pointInPolygon(p: Point, poly: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/** Do two segments properly cross? */
function segmentsCross(a1: Point, a2: Point, b1: Point, b2: Point): boolean {
  const side = (p: Point, q: Point, r: Point) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = side(b1, b2, a1);
  const d2 = side(b1, b2, a2);
  const d3 = side(a1, a2, b1);
  const d4 = side(a1, a2, b2);
  if ((d1 > 0) !== (d2 > 0) && (d3 > 0) !== (d4 > 0)) return true;
  // Collinear touching counts: a fence drawn ALONG a wall has caught that wall,
  // and a drafter who traced it meant to.
  const between = (p: Point, q: Point, r: Point) =>
    Math.min(p.x, q.x) - 1e-9 <= r.x &&
    r.x <= Math.max(p.x, q.x) + 1e-9 &&
    Math.min(p.y, q.y) - 1e-9 <= r.y &&
    r.y <= Math.max(p.y, q.y) + 1e-9;
  if (Math.abs(d1) < 1e-12 && between(b1, b2, a1)) return true;
  if (Math.abs(d2) < 1e-12 && between(b1, b2, a2)) return true;
  if (Math.abs(d3) < 1e-12 && between(a1, a2, b1)) return true;
  if (Math.abs(d4) < 1e-12 && between(a1, a2, b2)) return true;
  return false;
}

/** Every segment of a polyline path, closed or open. */
function* spans(path: readonly Point[], close: boolean): Generator<[Point, Point]> {
  for (let i = 0; i + 1 < path.length; i++) yield [path[i], path[i + 1]];
  if (close && path.length > 2) yield [path[path.length - 1], path[0]];
}

/**
 * Does this entity fall inside the lasso, on the given terms?
 *
 * The three modes are three different questions and each is the one §3.4 asks:
 *
 * - **window** — wholly inside. Every point of the entity, so a wall with one end
 *   poking out of the polygon is not caught. The strict reading, and the one that
 *   makes a window safe to erase with.
 * - **crossing** — inside OR touched. Anything the polygon's boundary cuts, plus
 *   anything wholly within it.
 * - **fence** — touched only. A fence is a LINE, not a region: it catches what it
 *   crosses and nothing else, so a fence drawn through the middle of a room
 *   catches the walls it cuts and not the room's contents. That is the whole
 *   difference between it and a crossing polygon, and it is why a fence is worth
 *   having when a crossing polygon already exists.
 */
export function lassoCatches(
  e: Entity,
  path: readonly Point[],
  mode: LassoMode,
  tolerance = 0.01,
): boolean {
  const loops = flatten(e, tolerance);
  if (!loops.length) return false;
  const closed = mode !== "fence";

  if (mode === "window") {
    // A degenerate entity — a zero-length line, a point — has no span to test, so
    // its own points decide it, which is what `every` already does.
    return loops.every((loop) => loop.every((q) => pointInPolygon(q, path)));
  }

  for (const loop of loops) {
    // Wholly inside counts for a crossing polygon and NOT for a fence: an object
    // floating inside a fence's outline was never crossed by the fence itself.
    if (mode === "crossing" && loop.some((q) => pointInPolygon(q, path))) return true;
    // The entity's own loops are already closed where they should be —
    // `flatten` repeats a closed polyline's first point and a circle's — so
    // nothing is added here. Adding a closing span would join the two ends of an
    // OPEN polyline with a segment that is not part of the object.
    for (const [a, b] of spans(loop, false)) {
      for (const [c, d] of spans(path, closed)) {
        if (segmentsCross(a, b, c, d)) return true;
      }
    }
  }
  return false;
}

/**
 * Where a FENCE crosses an entity, in the order the fence meets them.
 *
 * §6.8's fence trim needs the point and not merely the fact: TRIM's click
 * coordinate is what decides WHICH PORTION of an object is removed — the piece
 * between the two intersections bracketing it — so a fence that reported only
 * "this one" would leave the command with nothing to aim at.
 *
 * Ordered along the FENCE rather than along the entity, because that is the
 * order a drafter drew them in and the order they would expect a run of trims to
 * happen. Touching contact is not included: a fence that merely grazes an
 * endpoint has no crossing point to trim at, even though it does catch the object
 * for selection.
 */
export function fenceCrossings(
  e: Entity,
  path: readonly Point[],
  tolerance = 0.01,
): Point[] {
  const out: { at: Point; along: number }[] = [];
  let run = 0;
  for (const [c, d] of spans(path, false)) {
    const len = Math.hypot(d.x - c.x, d.y - c.y);
    for (const loop of flatten(e, tolerance)) {
      for (const [a, b] of spans(loop, false)) {
        const hit = crossingPoint(a, b, c, d);
        if (hit) out.push({ at: hit, along: run + Math.hypot(hit.x - c.x, hit.y - c.y) });
      }
    }
    run += len;
  }
  out.sort((p, q) => p.along - q.along);
  return out.map((p) => p.at);
}

/** Where two segments properly cross, or null. */
function crossingPoint(a1: Point, a2: Point, b1: Point, b2: Point): Point | null {
  const rx = a2.x - a1.x;
  const ry = a2.y - a1.y;
  const sx = b2.x - b1.x;
  const sy = b2.y - b1.y;
  const denom = rx * sy - ry * sx;
  // Parallel, collinear included: a fence running ALONG an edge touches it
  // everywhere and crosses it nowhere, so there is no single point to trim at.
  if (Math.abs(denom) < 1e-12) return null;
  const t = ((b1.x - a1.x) * sy - (b1.y - a1.y) * sx) / denom;
  const u = ((b1.x - a1.x) * ry - (b1.y - a1.y) * rx) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: a1.x + rx * t, y: a1.y + ry * t };
}

/** The bounding box of a lasso path, for narrowing the candidates. */
export function lassoBounds(path: readonly Point[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  return {
    minX: Math.min(...path.map((q) => q.x)),
    minY: Math.min(...path.map((q) => q.y)),
    maxX: Math.max(...path.map((q) => q.x)),
    maxY: Math.max(...path.map((q) => q.y)),
  };
}
