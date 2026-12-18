/**
 * Clipping a face line by a wall's body — the second half of B6's geometry.
 *
 * **NEW in Build.** A corner is solved by *extending* two faces to where they meet
 * (`joinWalls.ts`); a **tee** and a **cross** are solved by *removing* the part of a face
 * that runs through another wall's body. Those are different operations and both are
 * needed, which is worth stating because it is the thing that makes B6 a subsystem rather
 * than a function:
 *
 * - **mitre** extends. It cannot remove a middle.
 * - **clip** removes a middle. It cannot extend.
 *
 * A wall that tees into another needs the through-wall's near face interrupted across the
 * incoming wall's thickness — a hole in the middle of a line — and no amount of endpoint
 * trimming produces that.
 *
 * ⚠ **This is emphatically NOT a boolean operation on solids** (`plan.md` B6). It is 2D,
 * in the wall's own plane, on lines. Doing it with the `manifold` kernel on wall solids is
 * the mistake B6 exists to refuse: *"a model that looks right in 3D and is wrong in every
 * plan, which is the worst possible failure ordering — the 3D pane is where you would
 * notice, and the plan is what you issue."*
 */

import { dot, sub, type Point } from "../../../engine/geometry/vec";

/** A parameter interval along a segment, in [0,1]. */
export interface Interval {
  readonly from: number;
  readonly to: number;
}

/** A wall's footprint: four corners, in either winding — see `insideInterval`. */
export type Quad = readonly [Point, Point, Point, Point];

/**
 * Twice the signed area. Positive for counter-clockwise, negative for clockwise.
 *
 * ⚠ **`insideInterval` computes this rather than trusting the caller's winding**, and that
 * is worth the four lines: the first version of `wallQuad` produced a *clockwise* quad while
 * the clipper assumed counter-clockwise, so every inward normal pointed outward and every
 * line was reported as entirely outside the wall. It failed as "no tee ever cleans up",
 * which is a long way from "your winding is backwards".
 */
function signedArea2(quad: Quad): number {
  let total = 0;
  for (let i = 0; i < 4; i += 1) {
    const p = quad[i];
    const q = quad[(i + 1) % 4];
    total += p.x * q.y - q.x * p.y;
  }
  return total;
}

/**
 * The footprint between two signed offsets of a location line.
 *
 * ⚠ **Asymmetric, because §4.1's alignment makes it so.** A wall aligned to its exterior
 * finish face has its whole body on one side of the line, and a symmetric ±half quad would
 * clip the wrong strip of the plan.
 */
export function wallBodyQuad(start: Point, end: Point, high: number, low: number): Quad | null {
  const d = sub(end, start);
  const len = Math.hypot(d.x, d.y);
  if (len === 0) return null;
  const n = { x: -d.y / len, y: d.x / len };
  return [
    { x: start.x + n.x * high, y: start.y + n.y * high },
    { x: end.x + n.x * high, y: end.y + n.y * high },
    { x: end.x + n.x * low, y: end.y + n.y * low },
    { x: start.x + n.x * low, y: start.y + n.y * low },
  ];
}

/** The footprint of a wall's location line at a given half-thickness. */
export function wallQuad(start: Point, end: Point, half: number): Quad | null {
  const d = sub(end, start);
  const len = Math.hypot(d.x, d.y);
  if (len === 0) return null;
  const n = { x: (-d.y / len) * half, y: (d.x / len) * half };
  return [
    { x: start.x + n.x, y: start.y + n.y },
    { x: end.x + n.x, y: end.y + n.y },
    { x: end.x - n.x, y: end.y - n.y },
    { x: start.x - n.x, y: start.y - n.y },
  ];
}

/**
 * The interval of segment `a`→`b` that lies inside the convex quad, or null.
 *
 * Half-plane (Cyrus–Beck) clipping: the inside of a convex polygon is the intersection of
 * its edges' inner half-planes, so the inside portion of a line is the intersection of the
 * intervals each edge allows. Convexity is what makes the answer a single interval — which
 * is why this takes a quad rather than a polygon, and why a future non-convex footprint
 * would need a different routine rather than a bigger array.
 */
export function insideInterval(a: Point, b: Point, quad: Quad): Interval | null {
  const d = sub(b, a);
  let lo = 0;
  let hi = 1;
  // +1 for counter-clockwise, -1 for clockwise — so the normal below points inward either way.
  const winding = signedArea2(quad) >= 0 ? 1 : -1;

  for (let i = 0; i < 4; i += 1) {
    const p = quad[i];
    const q = quad[(i + 1) % 4];
    const edge = sub(q, p);
    const n = { x: (-edge.y) * winding, y: edge.x * winding };
    const denom = dot(n, d);
    const numer = dot(n, sub(p, a));

    if (Math.abs(denom) < 1e-12) {
      // Parallel to this edge: wholly outside if it starts outside, otherwise no constraint.
      if (numer > 0) return null;
      continue;
    }
    const t = numer / denom;
    if (denom > 0) {
      // Entering this half-plane.
      if (t > lo) lo = t;
    } else {
      // Leaving it.
      if (t < hi) hi = t;
    }
    if (lo > hi) return null;
  }
  return lo < hi ? { from: lo, to: hi } : null;
}

/**
 * Subtract intervals from [0,1], returning what is left.
 *
 * ⚠ **All the intervals at once, not one at a time.** This is where invariant 11 is either
 * kept or lost: subtracting sequentially and re-splitting after each step makes the result
 * depend on the order the intervals arrived in, which is the order the walls were drawn in.
 * Sorting and merging first makes the output a pure function of the *set*.
 */
export function subtractIntervals(cuts: readonly Interval[]): Interval[] {
  const clamped = cuts
    .map((c) => ({ from: Math.max(0, Math.min(c.from, c.to)), to: Math.min(1, Math.max(c.from, c.to)) }))
    .filter((c) => c.to - c.from > 1e-9)
    .sort((p, q) => p.from - q.from || p.to - q.to);

  // Merge overlaps so two walls crossing at almost the same place leave one gap, not two
  // slivers with a sub-micron line between them that would plot as a smudge.
  const merged: Interval[] = [];
  for (const c of clamped) {
    const last = merged[merged.length - 1];
    if (last && c.from <= last.to + 1e-9) {
      merged[merged.length - 1] = { from: last.from, to: Math.max(last.to, c.to) };
    } else {
      merged.push({ ...c });
    }
  }

  const kept: Interval[] = [];
  let cursor = 0;
  for (const c of merged) {
    if (c.from - cursor > 1e-9) kept.push({ from: cursor, to: c.from });
    cursor = Math.max(cursor, c.to);
  }
  if (1 - cursor > 1e-9) kept.push({ from: cursor, to: 1 });
  return kept;
}

/** A point along `a`→`b` at parameter `t`. */
export function at(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}
