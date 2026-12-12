import type { Point } from "../geometry/vec";

/**
 * Tapering a profile — the offset under §16.11's EXTRUDE **Taper**.
 *
 * Its own module for the reason `profile.ts`, `sweep.ts` and `loft.ts` are: what
 * a tapered section IS is a geometry question with an answer, and it should be
 * checkable without a prompt in the way.
 *
 * **A taper is an OFFSET, not a scale**, and `spec.md` says so in as many words.
 * Scaling a rectangle about its centre moves its long sides further than its
 * short ones, so the wall thickness of a tapered opening would come out different
 * on two sides of the same hole — right only for a circle, and silently wrong for
 * every floor plan. An offset moves every edge the same perpendicular distance,
 * which is what a draft angle means on site.
 *
 * The loops here are already TESSELLATED — an extrusion caches its profile as a
 * polygon, arcs included — so this is a polygon offset and not §6.5's OFFSET,
 * which has arcs to preserve. A tessellated circle inset by `d` comes back with
 * its inradius `d` smaller, which is the right answer for the polygon it is.
 */

/** Points closer than this are the same point. */
const SAME = 1e-9;

/** Twice the signed area of a closed loop — positive when wound CCW. */
function area2(loop: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i + 1 < loop.length; i++) {
    sum += loop[i].x * loop[i + 1].y - loop[i + 1].x * loop[i].y;
  }
  return sum;
}

/** Do two segments cross, other than at a shared endpoint? */
function crosses(a1: Point, a2: Point, b1: Point, b2: Point): boolean {
  const d = (p: Point, q: Point, r: Point) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = d(b1, b2, a1);
  const d2 = d(b1, b2, a2);
  const d3 = d(a1, a2, b1);
  const d4 = d(a1, a2, b2);
  // Strict on both sides: touching endpoints are how a polygon is joined, and a
  // shared corner is not a self-intersection.
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}

/**
 * Offset a closed loop inward by `distance` — negative grows it.
 *
 * Returns null when the result is not a body: the section has closed on itself,
 * turned inside out, or crossed. §16.11 requires that case to be REFUSED with a
 * reason rather than approximated, and the reason a drafter needs is always the
 * same one — the taper ate the section before the extrusion reached its height.
 *
 * **Mitred**, which is exact for a convex outline and right for a concave one
 * until an edge is consumed — and an edge being consumed is precisely the case
 * that is refused. That is what makes a miter enough here where it would not be
 * enough for a general offset: this function does not have to survive the
 * topology change, it has to detect it.
 */
export function insetLoop(loop: readonly Point[], distance: number): Point[] | null {
  if (!Number.isFinite(distance)) return null;
  if (Math.abs(distance) < SAME) return loop.map((q) => ({ ...q }));

  // Distinct vertices — the cached loop repeats its first point to close.
  const pts = loop.slice(0, -1);
  const n = pts.length;
  if (n < 3) return null;

  // Inward is LEFT of travel for a counter-clockwise loop, and the caller's loops
  // are CCW by contract (`ringOf` normalises an extrusion's). Taking the winding
  // from the loop itself rather than trusting it costs one pass and means a
  // clockwise loop tapers inward too instead of exploding outward.
  const inward = area2(loop) >= 0 ? 1 : -1;
  const d = distance * inward;

  /** Each edge, moved perpendicular by `d`. */
  const moved: { a: Point; b: Point; dir: Point }[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    // A zero-length edge has no direction to offset along. Dropped rather than
    // refused: a duplicated vertex is a blemish in the source, not a taper that
    // fails, and the edges either side of it meet perfectly well without it.
    if (len < SAME) continue;
    const dir = { x: dx / len, y: dy / len };
    // Left normal of travel.
    const nx = -dir.y * d;
    const ny = dir.x * d;
    moved.push({
      a: { x: a.x + nx, y: a.y + ny },
      b: { x: b.x + nx, y: b.y + ny },
      dir,
    });
  }
  if (moved.length < 3) return null;

  // Each new vertex is where consecutive offset edges meet.
  const out: Point[] = [];
  for (let i = 0; i < moved.length; i++) {
    const prev = moved[(i - 1 + moved.length) % moved.length];
    const next = moved[i];
    const cross = prev.dir.x * next.dir.y - prev.dir.y * next.dir.x;
    if (Math.abs(cross) < 1e-12) {
      // Parallel: either a straight-through vertex, where the two offsets are the
      // same line and the meeting point is simply the moved vertex, or a perfect
      // reversal, which is a spike with no interior and no miter.
      if (prev.dir.x * next.dir.x + prev.dir.y * next.dir.y < 0) return null;
      out.push({ ...next.a });
      continue;
    }
    const ax = next.a.x - prev.a.x;
    const ay = next.a.y - prev.a.y;
    const t = (ax * next.dir.y - ay * next.dir.x) / cross;
    out.push({ x: prev.a.x + prev.dir.x * t, y: prev.a.y + prev.dir.y * t });
  }

  // --- is it still a body? -------------------------------------------------
  //
  // Three ways it may not be, and each is a real shape a drafter can draw:
  // an edge consumed by its neighbours (the offset ran past the corner), the
  // whole outline collapsed or inverted, and a concave notch closing across the
  // shape. The first two are cheap; the third needs the pairwise test.

  for (let i = 0; i < moved.length; i++) {
    const a = out[i];
    const b = out[(i + 1) % out.length];
    // The edge's direction after the offset. Reversed means its two ends crossed
    // over — the edge was eaten, and everything downstream of it is nonsense.
    if ((b.x - a.x) * moved[i].dir.x + (b.y - a.y) * moved[i].dir.y < -SAME) return null;
  }

  const closed = [...out, out[0]];
  // Closed to nothing. There is deliberately no test for the winding having
  // FLIPPED: a polygon cannot invert without either consuming an edge — which
  // reverses it, caught above — or passing through itself, caught below. A sign
  // check here would be a branch no shape can reach, which is worse than absent.
  if (Math.abs(area2(closed)) < 1e-9) return null;

  for (let i = 0; i < out.length; i++) {
    for (let j = i + 2; j < out.length; j++) {
      // Adjacent edges share a corner and the last wraps to the first.
      if (i === 0 && j === out.length - 1) continue;
      if (crosses(out[i], out[(i + 1) % out.length], out[j], out[(j + 1) % out.length])) {
        return null;
      }
    }
  }

  return closed;
}

/**
 * How far a taper of `angle` moves the section over `height`.
 *
 * `height · tan(angle)`, and the height is taken as a MAGNITUDE: an extrusion
 * downward tapers the same way as one upward, because the angle is measured from
 * the vertical either way. Signed by the angle alone, so a negative taper grows.
 */
export const taperInset = (height: number, angle: number): number =>
  Math.abs(height) * Math.tan(angle);
