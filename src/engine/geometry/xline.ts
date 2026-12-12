import type { Bounds } from "../viewport/camera";
import { add, dist, dot, normalize, perp, scale, sub, type Point } from "./vec";

/**
 * Construction lines (spec.md §5.9) — an XLINE is infinite both ways, a RAY one.
 *
 * **The awkward part is not the geometry, it is the INFINITE EXTENT**, and every
 * function here exists because something downstream assumes geometry is bounded:
 *
 * - The R-tree wants a box. An xline's is genuinely infinite, and that is what
 *   it gets — a box that is a candidate for every query, correctly, with the
 *   narrow phase rejecting. Drawings carry a handful of construction lines, not
 *   thousands, so the cost is a few extra narrow-phase tests.
 * - ZOOM EXTENTS wants a finite drawing, so §5.9 excludes construction lines
 *   from it. An infinite line has no extent to zoom to, and including one would
 *   make the command useless in any drawing that had one.
 * - Rendering and plotting want something to draw, which is the CLIP below.
 *
 * A ray is the same line with a start, so everything here takes the `ray` flag
 * rather than branching into a second set of functions.
 */

/** The half-infinite or fully infinite line an entity describes. */
export interface XLine {
  at: Point;
  /** Unit direction. */
  dir: Point;
  /** True for a RAY: the line exists only in `+dir` from `at`. */
  ray?: boolean;
}

/** A unit direction from a point pair, or null when they coincide. */
export const directionBetween = (a: Point, b: Point): Point | null => normalize(sub(b, a));

/**
 * How far along the line a point projects. Negative is behind `at`, which for a
 * RAY is off the line entirely.
 */
export const parameterAt = (x: XLine, p: Point): number => dot(sub(p, x.at), x.dir);

/** Is this parameter ON the line — always, for an xline; forward for a ray. */
export const onLine = (x: XLine, t: number): boolean => !x.ray || t >= -1e-9;

/** The point at parameter `t`. */
export const pointAt = (x: XLine, t: number): Point => add(x.at, scale(x.dir, t));

/**
 * The nearest point ON the construction line, honouring a ray's start.
 *
 * A ray's nearest point to something behind it is its START, exactly as a
 * segment's is its endpoint — which is what makes the Nearest snap land
 * somewhere real rather than off the end of the geometry.
 */
export function closestOnXLine(x: XLine, p: Point): Point {
  const t = parameterAt(x, p);
  return pointAt(x, onLine(x, t) ? t : 0);
}

/** Perpendicular distance to the line, or to a ray's start when behind it. */
export const distanceTo = (x: XLine, p: Point): number => dist(p, closestOnXLine(x, p));

/**
 * The segment of the line inside `box`, or null when it misses.
 *
 * This is what rendering and plotting draw. Clipped by the slab method — the
 * interval of `t` inside the vertical slab intersected with the interval inside
 * the horizontal one — which handles an axis-parallel line without a special
 * case, where clipping edge by edge needs one for every degenerate crossing.
 */
export function clipToBox(x: XLine, box: Bounds): [Point, Point] | null {
  let lo = x.ray ? 0 : -Infinity;
  let hi = Infinity;

  for (const [origin, direction, min, max] of [
    [x.at.x, x.dir.x, box.minX, box.maxX],
    [x.at.y, x.dir.y, box.minY, box.maxY],
  ] as const) {
    if (Math.abs(direction) < 1e-12) {
      // Parallel to this pair of edges: either wholly inside the slab or wholly
      // outside it, and outside means the line never enters the box at all.
      if (origin < min || origin > max) return null;
      continue;
    }
    const a = (min - origin) / direction;
    const b = (max - origin) / direction;
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
  }

  if (!(hi >= lo)) return null;
  return [pointAt(x, lo), pointAt(x, hi)];
}

/** Does the line cross this box at all? */
export const crossesBox = (x: XLine, box: Bounds): boolean => clipToBox(x, box) !== null;

/**
 * A pair of points far enough apart to stand in for the line, centred on
 * whatever region matters.
 *
 * For consumers that can only speak in segments — the intersection family, the
 * snap engine — a segment long enough to cover the drawing IS the line, and the
 * alternative is teaching every one of them what an infinite line is. The length
 * is derived from the region rather than a constant, so a site plan in
 * millimetres and a detail in inches both get a segment that reaches.
 */
export function asLongSegment(x: XLine, near: Bounds): [Point, Point] {
  const span =
    Math.hypot(near.maxX - near.minX, near.maxY - near.minY) +
    dist(x.at, { x: (near.minX + near.maxX) / 2, y: (near.minY + near.maxY) / 2 });
  const reach = Math.max(span * 4, 1);
  return [pointAt(x, x.ray ? 0 : -reach), pointAt(x, reach)];
}

/** The line moved `distance` to the side `through` falls on (spec.md §6.7). */
export function offsetXLine(x: XLine, distance: number, through: Point): XLine | null {
  const n = perp(x.dir);
  const side = dot(sub(through, x.at), n);
  // A pick exactly on the line has no side — refuse rather than guess, as
  // offsetting a straight line already does.
  if (Math.abs(side) < 1e-12) return null;
  return { ...x, at: add(x.at, scale(n, side > 0 ? distance : -distance)) };
}
