import type { Point } from "./vec";
import { dist, sub, ccwSweep } from "./vec";

/**
 * Filleting against ARCS (spec.md §6.9, §1.7's largest remaining gap).
 *
 * FILLET was line–line only. The construction generalises cleanly, and this is
 * that generalisation: **a fillet centre is a point at distance r from both
 * curves**, so finding it is intersecting the two loci of such points.
 *
 * - From a LINE, that locus is the line offset by r — one on each side.
 * - From a CIRCLE of radius R, it is a concentric circle of radius R + r
 *   (outside) or |R − r| (inside).
 *
 * So every case is "intersect two loci and choose": line–line intersects two
 * lines (which is what `fillet.ts` already does by another name), line–arc a
 * line with a circle, and arc–arc two circles. Up to four candidate centres for
 * line–arc and eight for arc–arc, because each locus has two branches.
 *
 * **Which candidate is right is decided by the PICKS**, and §6.9 already says
 * why: "two intersecting lines create four quadrants — the pick points on each
 * entity determine which quadrant is filleted". The same rule extends without
 * change, and it has to, because the alternatives (nearest to some midpoint, or
 * smallest arc) are guesses that would be wrong exactly when a drafter was being
 * deliberate.
 */

/** A curve a fillet can be built against. */
export type FilletCurve =
  | { kind: "line"; a: Point; b: Point }
  | { kind: "arc"; centre: Point; radius: number };

/**
 * A drawn line, arc or circle as the solver sees it: a line is its infinite
 * carrier, and an arc or a circle is its whole circle.
 *
 * Lived inside FILLET as `asCurve` until §16.10's **Ttr** needed the same
 * reading — a circle tangent to two objects at a radius IS a fillet's circle
 * without the trimming — and a second copy of the rule that says what a curve
 * is to the solver would be the first thing to drift. Structural rather than
 * `Entity`-typed so this module still imports nothing but `vec`.
 */
export const filletCurveOf = (
  e:
    | { type: "line"; a: Point; b: Point }
    | { type: "arc" | "circle"; center: Point; radius: number },
): FilletCurve =>
  e.type === "line"
    ? { kind: "line", a: e.a, b: e.b }
    : { kind: "arc", centre: e.center, radius: e.radius };

/** Where a fillet of radius r meets the two curves, and where its centre is. */
export interface FilletSolution {
  centre: Point;
  /** Tangent point on the first curve. */
  t1: Point;
  /** Tangent point on the second curve. */
  t2: Point;
}

const EPS = 1e-9;

/** Unit vector along a line, or null when it has no length. */
function direction(a: Point, b: Point): Point | null {
  const d = sub(b, a);
  const len = Math.hypot(d.x, d.y);
  return len > EPS ? { x: d.x / len, y: d.y / len } : null;
}

/** The foot of the perpendicular from `p` to the INFINITE line through a–b. */
function footOn(a: Point, b: Point, p: Point): Point {
  const d = direction(a, b);
  if (!d) return { ...a };
  const t = (p.x - a.x) * d.x + (p.y - a.y) * d.y;
  return { x: a.x + d.x * t, y: a.y + d.y * t };
}

/** Where two infinite lines cross, or null when they are parallel. */
function lineCross(a1: Point, d1: Point, a2: Point, d2: Point): Point | null {
  const denom = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(denom) < 1e-12) return null;
  const t = ((a2.x - a1.x) * d2.y - (a2.y - a1.y) * d2.x) / denom;
  return { x: a1.x + d1.x * t, y: a1.y + d1.y * t };
}

/** Where a line crosses a circle — none, one or two points. */
function lineCircle(a: Point, d: Point, centre: Point, radius: number): Point[] {
  const f = sub(a, centre);
  const b = 2 * (f.x * d.x + f.y * d.y);
  const c = f.x * f.x + f.y * f.y - radius * radius;
  const disc = b * b - 4 * c;
  if (disc < -EPS) return [];
  const root = Math.sqrt(Math.max(0, disc));
  const ts = root < EPS ? [-b / 2] : [(-b - root) / 2, (-b + root) / 2];
  return ts.map((t) => ({ x: a.x + d.x * t, y: a.y + d.y * t }));
}

/** Where two circles cross — none, one or two points. */
function circleCircle(c1: Point, r1: number, c2: Point, r2: number): Point[] {
  const d = dist(c1, c2);
  // Concentric, or too far apart, or one swallowing the other.
  if (d < EPS || d > r1 + r2 + EPS || d < Math.abs(r1 - r2) - EPS) return [];
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h2 = r1 * r1 - a * a;
  const h = Math.sqrt(Math.max(0, h2));
  const mid = { x: c1.x + ((c2.x - c1.x) * a) / d, y: c1.y + ((c2.y - c1.y) * a) / d };
  if (h < EPS) return [mid];
  const ox = (h * (c2.y - c1.y)) / d;
  const oy = (h * (c1.x - c2.x)) / d;
  return [
    { x: mid.x + ox, y: mid.y + oy },
    { x: mid.x - ox, y: mid.y - oy },
  ];
}

/**
 * Every point at distance `r` from a curve, as a locus the other can be
 * intersected with.
 *
 * A line gives two parallel lines and a circle two concentric ones — except when
 * the inner one collapses (r equal to R), which is a real case: a fillet of
 * exactly the circle's own radius has its centre on the circle's centre.
 */
function lociAt(c: FilletCurve, r: number): (
  | { kind: "line"; a: Point; d: Point }
  | { kind: "circle"; centre: Point; radius: number }
)[] {
  if (c.kind === "line") {
    const d = direction(c.a, c.b);
    if (!d) return [];
    const n = { x: -d.y, y: d.x };
    return [
      { kind: "line", a: { x: c.a.x + n.x * r, y: c.a.y + n.y * r }, d },
      { kind: "line", a: { x: c.a.x - n.x * r, y: c.a.y - n.y * r }, d },
    ];
  }
  const out: { kind: "circle"; centre: Point; radius: number }[] = [
    { kind: "circle", centre: c.centre, radius: c.radius + r },
  ];
  const inner = Math.abs(c.radius - r);
  if (inner > EPS) out.push({ kind: "circle", centre: c.centre, radius: inner });
  return out;
}

/** The point of `c` nearest to `p` — the tangent point once `p` is a centre. */
function nearestOn(c: FilletCurve, p: Point): Point {
  if (c.kind === "line") return footOn(c.a, c.b, p);
  const d = sub(p, c.centre);
  const len = Math.hypot(d.x, d.y);
  // A centre exactly ON the circle's centre is equidistant from every point of
  // it, so there is no nearest one. The caller rejects that solution rather than
  // picking a direction arbitrarily.
  if (len < EPS) return { ...c.centre };
  return { x: c.centre.x + (d.x / len) * c.radius, y: c.centre.y + (d.y / len) * c.radius };
}

/**
 * The fillet of radius `r` between two curves, chosen by where they were picked.
 *
 * Returns null when no circle of that radius is tangent to both — a radius too
 * large to fit between them, or two curves that never come close enough.
 *
 * **Chosen by summed distance from the picks to the TANGENT POINTS**, not to the
 * centre. The tangent points are where the drafter's geometry actually ends up,
 * and the centre of a large fillet can be a long way from both picks and from
 * the corner they meant — so scoring by the centre would pick a different fillet
 * from the one under the cursor exactly when the radius is big enough to matter.
 */
export function filletBetween(
  c1: FilletCurve,
  c2: FilletCurve,
  p1: Point,
  p2: Point,
  r: number,
): FilletSolution | null {
  if (!(r > EPS)) return null;

  const candidates: Point[] = [];
  for (const l1 of lociAt(c1, r)) {
    for (const l2 of lociAt(c2, r)) {
      if (l1.kind === "line" && l2.kind === "line") {
        const at = lineCross(l1.a, l1.d, l2.a, l2.d);
        if (at) candidates.push(at);
      } else if (l1.kind === "line" && l2.kind === "circle") {
        candidates.push(...lineCircle(l1.a, l1.d, l2.centre, l2.radius));
      } else if (l1.kind === "circle" && l2.kind === "line") {
        candidates.push(...lineCircle(l2.a, l2.d, l1.centre, l1.radius));
      } else if (l1.kind === "circle" && l2.kind === "circle") {
        candidates.push(...circleCircle(l1.centre, l1.radius, l2.centre, l2.radius));
      }
    }
  }
  if (!candidates.length) return null;

  let best: FilletSolution | null = null;
  let bestScore = Infinity;
  for (const centre of candidates) {
    // A centre on a circle's own centre has no unique tangent point.
    if (c1.kind === "arc" && dist(centre, c1.centre) < EPS) continue;
    if (c2.kind === "arc" && dist(centre, c2.centre) < EPS) continue;
    const t1 = nearestOn(c1, centre);
    const t2 = nearestOn(c2, centre);
    // Every candidate came from an intersection of the two loci, so it IS at
    // distance r from both — but floating point and the collapsed-inner-circle
    // case can produce near-misses, and a fillet that is not tangent is not a
    // fillet.
    if (Math.abs(dist(centre, t1) - r) > 1e-6) continue;
    if (Math.abs(dist(centre, t2) - r) > 1e-6) continue;
    const score = dist(p1, t1) + dist(p2, t2);
    if (score < bestScore) {
      bestScore = score;
      best = { centre, t1, t2 };
    }
  }
  return best;
}

/**
 * Which way round the fillet arc runs, from `t1` to `t2` about `center`.
 *
 * The MINOR way — a fillet is the short way round by construction, since the
 * long way would sweep back across the geometry it is rounding. Returned as a
 * flag rather than as angles so the caller can build whatever it stores.
 */
export function filletSweepsCCW(centre: Point, t1: Point, t2: Point): boolean {
  const a1 = Math.atan2(t1.y - centre.y, t1.x - centre.x);
  const a2 = Math.atan2(t2.y - centre.y, t2.x - centre.x);
  let delta = a2 - a1;
  while (delta <= -Math.PI) delta += Math.PI * 2;
  while (delta > Math.PI) delta -= Math.PI * 2;
  return delta > 0;
}


// --- turning entities into curves, and trimming them back ------------------

/**
 * Which end of an arc a fillet keeps, and the arc that results.
 *
 * The tangent point becomes the arc's new start or end — whichever leaves the
 * PICK on the surviving side, which is the same rule §6.9 states for lines:
 * "the pick points on each entity determine which tails are trimmed".
 *
 * Returns null when the tangent point is not on the arc at all. That is a real
 * case and not an error: a fillet can be tangent to the arc's underlying CIRCLE
 * at a point the arc itself does not reach, and rounding to a corner the drafter
 * cannot see would be worse than refusing.
 */
export function arcTrimmedTo(
  arc: { centre: Point; radius: number; startAngle: number; endAngle: number },
  tangent: Point,
  pick: Point,
): { startAngle: number; endAngle: number } | null {
  const at = Math.atan2(tangent.y - arc.centre.y, tangent.x - arc.centre.x);
  if (!angleWithin(arc, at)) return null;
  const pickAt = Math.atan2(pick.y - arc.centre.y, pick.x - arc.centre.x);
  if (!angleWithin(arc, pickAt)) return null;

  // The pick sits either between the start and the tangent point, or between the
  // tangent point and the end. Whichever it is, that is the piece to keep.
  const toTangent = ccwSweep(arc.startAngle, at);
  const toPick = ccwSweep(arc.startAngle, pickAt);
  return toPick <= toTangent
    ? { startAngle: arc.startAngle, endAngle: at }
    : { startAngle: at, endAngle: arc.endAngle };
}

/** Is this angle on the arc? Arcs run counter-clockwise from start to end. */
function angleWithin(
  arc: { startAngle: number; endAngle: number },
  angle: number,
): boolean {
  const span = ccwSweep(arc.startAngle, arc.endAngle);
  // A zero span is a full circle by the convention the rest of the kernel uses,
  // and every angle is on it.
  if (span < EPS) return true;
  return ccwSweep(arc.startAngle, angle) <= span + EPS;
}
