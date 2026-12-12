import type { Bounds } from "../viewport/camera";
import { angleOnArc, type Arc } from "./arc";
import {
  add,
  angleTo,
  cross,
  dist,
  dot,
  EPS,
  isZero,
  lengthSq,
  pt,
  scale,
  sub,
  type Point,
} from "./vec";

/**
 * Intersections.
 *
 * TRIM, EXTEND, FILLET, CHAMFER, HATCH boundary tracing and the Intersection
 * object snap all reduce to these functions, which is why plan.md A5 calls the
 * kernel the product. They are pure and heavily tested; nothing here touches a
 * DOM or a store.
 *
 * A recurring distinction: `segment` variants respect endpoints, `infinite`
 * variants do not. TRIM needs the former, EXTEND the latter — an endpoint
 * projected to where it *would* meet a boundary is exactly an infinite-line hit.
 */

/** An intersection point, with the parameter along each input where it occurred. */
export interface Hit {
  point: Point;
  /** Parameter along the first input. For a segment, 0..1 spans it. */
  t1: number;
  /** Parameter along the second input. */
  t2: number;
}

/**
 * Line × line.
 *
 * `bounded1` / `bounded2` control whether each input is treated as a finite
 * segment. Parallel and collinear inputs return no hit: collinear overlap is a
 * continuum, not a point, and every caller wants that treated as "no crossing"
 * rather than an arbitrary representative point.
 */
export function lineLine(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
  bounded1 = true,
  bounded2 = true,
): Hit | null {
  const r = sub(a2, a1);
  const s = sub(b2, b1);
  const denom = cross(r, s);

  // Scale-relative parallelism test: the cross product of two long vectors is
  // large even when they are nearly parallel, so a fixed epsilon would miss it.
  const magnitude = Math.sqrt(lengthSq(r) * lengthSq(s));
  if (Math.abs(denom) <= EPS * Math.max(1, magnitude)) return null;

  const qp = sub(b1, a1);
  const t1 = cross(qp, s) / denom;
  const t2 = cross(qp, r) / denom;

  if (bounded1 && (t1 < -EPS || t1 > 1 + EPS)) return null;
  if (bounded2 && (t2 < -EPS || t2 > 1 + EPS)) return null;

  return { point: add(a1, scale(r, t1)), t1, t2 };
}

/**
 * Line × circle. Returns 0, 1 (tangent) or 2 hits, ordered along the line.
 *
 * `bounded` restricts to the segment. `t2` carries the ANGLE on the circle
 * rather than a 0..1 parameter, since that is what arc containment needs.
 */
export function lineCircle(
  a1: Point,
  a2: Point,
  center: Point,
  radius: number,
  bounded = true,
): Hit[] {
  const d = sub(a2, a1);
  const len2 = lengthSq(d);
  if (isZero(len2) || isZero(radius)) return [];

  const f = sub(a1, center);
  const b = 2 * dot(f, d);
  const c = lengthSq(f) - radius * radius;
  let disc = b * b - 4 * len2 * c;

  // Tolerance is relative to the operand scale so grazing hits on large circles
  // are still recognised as tangents rather than dropped as misses.
  const discTol = EPS * Math.max(1, Math.abs(b * b) + Math.abs(4 * len2 * c));
  if (disc < -discTol) return [];
  if (disc < 0) disc = 0;

  const sq = Math.sqrt(disc);
  const raw = isZero(sq) ? [-b / (2 * len2)] : [(-b - sq) / (2 * len2), (-b + sq) / (2 * len2)];

  const hits: Hit[] = [];
  for (const t of raw) {
    if (bounded && (t < -EPS || t > 1 + EPS)) continue;
    const point = add(a1, scale(d, t));
    hits.push({ point, t1: t, t2: angleTo(center, point) });
  }
  return hits;
}

/** Line × arc — circle hits filtered to those on the arc's sweep. */
export function lineArc(a1: Point, a2: Point, arc: Arc, bounded = true): Hit[] {
  const angTol = arc.radius > EPS ? EPS / arc.radius : Math.PI;
  return lineCircle(a1, a2, arc.center, arc.radius, bounded).filter((h) =>
    angleOnArc(arc, h.t2, angTol),
  );
}

/**
 * Circle × circle. Returns 0, 1 (tangent) or 2 hits.
 *
 * Concentric circles return none — either they never meet, or they are the same
 * circle and the intersection is a continuum rather than points.
 */
export function circleCircle(
  c1: Point,
  r1: number,
  c2: Point,
  r2: number,
): Hit[] {
  const d = dist(c1, c2);
  if (isZero(d)) return []; // concentric
  if (isZero(r1) || isZero(r2)) return [];

  // Separate, or one strictly inside the other.
  const tol = EPS * Math.max(1, r1 + r2 + d);
  if (d > r1 + r2 + tol) return [];
  if (d < Math.abs(r1 - r2) - tol) return [];

  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  let h2 = r1 * r1 - a * a;
  if (h2 < 0) h2 = 0; // tangent, or rounding at the boundary
  const h = Math.sqrt(h2);

  const unit = scale(sub(c2, c1), 1 / d);
  const base = add(c1, scale(unit, a));
  const normal = pt(-unit.y, unit.x);

  const mk = (p: Point): Hit => ({
    point: p,
    t1: angleTo(c1, p),
    t2: angleTo(c2, p),
  });

  if (isZero(h)) return [mk(base)];
  return [mk(add(base, scale(normal, h))), mk(add(base, scale(normal, -h)))];
}

/** Arc × arc — circle hits filtered to lie on BOTH sweeps. */
export function arcArc(a: Arc, b: Arc): Hit[] {
  const tolA = a.radius > EPS ? EPS / a.radius : Math.PI;
  const tolB = b.radius > EPS ? EPS / b.radius : Math.PI;
  return circleCircle(a.center, a.radius, b.center, b.radius).filter(
    (h) => angleOnArc(a, h.t1, tolA) && angleOnArc(b, h.t2, tolB),
  );
}

// --- box tests (selection) ------------------------------------------------

const inRange = (v: number, lo: number, hi: number): boolean => v >= lo - EPS && v <= hi + EPS;

export const pointInBox = (p: Point, b: Bounds): boolean =>
  inRange(p.x, b.minX, b.maxX) && inRange(p.y, b.minY, b.maxY);

/**
 * Does segment a→b intersect or lie inside the box?
 *
 * This is the exact narrow phase for CROSSING selection (spec.md §3.1). A
 * bounding-box overlap is not enough: a diagonal line near a box corner has an
 * overlapping bbox while missing the box entirely, and treating that as a hit
 * over-selects in a way that feels broken to a drafter.
 */
export function segmentIntersectsBox(a: Point, b: Point, box: Bounds): boolean {
  if (pointInBox(a, box) || pointInBox(b, box)) return true;

  const corners: [Point, Point][] = [
    [pt(box.minX, box.minY), pt(box.maxX, box.minY)],
    [pt(box.maxX, box.minY), pt(box.maxX, box.maxY)],
    [pt(box.maxX, box.maxY), pt(box.minX, box.maxY)],
    [pt(box.minX, box.maxY), pt(box.minX, box.minY)],
  ];
  for (const [c1, c2] of corners) {
    if (lineLine(a, b, c1, c2, true, true)) return true;
  }
  return false;
}

/** Does the arc intersect or lie inside the box? */
export function arcIntersectsBox(arc: Arc, box: Bounds): boolean {
  const angTol = arc.radius > EPS ? EPS / arc.radius : Math.PI;
  const edges: [Point, Point][] = [
    [pt(box.minX, box.minY), pt(box.maxX, box.minY)],
    [pt(box.maxX, box.minY), pt(box.maxX, box.maxY)],
    [pt(box.maxX, box.maxY), pt(box.minX, box.maxY)],
    [pt(box.minX, box.maxY), pt(box.minX, box.minY)],
  ];
  for (const [e1, e2] of edges) {
    const hits = lineCircle(e1, e2, arc.center, arc.radius, true);
    if (hits.some((h) => angleOnArc(arc, h.t2, angTol))) return true;
  }
  // No edge crossing: the arc is either wholly inside or wholly outside, so one
  // sample point settles it.
  return pointInBox(
    pt(
      arc.center.x + arc.radius * Math.cos(arc.startAngle),
      arc.center.y + arc.radius * Math.sin(arc.startAngle),
    ),
    box,
  );
}

/**
 * Sort hits by their parameter along the first input.
 *
 * TRIM depends on this: to find the two boundaries bracketing the user's click it
 * must walk intersections in order along the target (spec.md §6.8).
 */
export const sortByT1 = (hits: Hit[]): Hit[] => [...hits].sort((a, b) => a.t1 - b.t1);
