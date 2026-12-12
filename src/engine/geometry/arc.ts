import type { Bounds } from "../viewport/camera";
import type { Tolerance } from "./tolerance";
import {
  add,
  angleTo,
  cross,
  dist,
  eq,
  EPS,
  isZero,
  lengthSq,
  mid,
  normalizeAngle,
  perp,
  pt,
  scale,
  sub,
  TAU,
  type Point,
} from "./vec";

/**
 * Arc and circle geometry.
 *
 * CONVENTION: an arc always sweeps COUNTER-CLOCKWISE from `startAngle` to
 * `endAngle` (spec.md §5.4). A clockwise arc is stored by swapping its
 * endpoints. Keeping one direction removes an entire class of sign bugs from
 * every consumer — trim, offset, fillet and linetype tracing all assume it.
 */
export interface Arc {
  center: Point;
  radius: number;
  /** Radians, 0 = East. */
  startAngle: number;
  endAngle: number;
}

/** CCW sweep in (0, 2π]. A full circle reads as 2π, never 0. */
export function arcSweep(arc: Arc): number {
  const s = normalizeAngle(arc.startAngle);
  const e = normalizeAngle(arc.endAngle);
  const d = normalizeAngle(e - s);
  // Coincident angles mean a full circle rather than a degenerate zero sweep —
  // an arc with no extent is not a thing any command should produce.
  return isZero(d) ? TAU : d;
}

export const arcLength = (arc: Arc): number => arc.radius * arcSweep(arc);

/** Point on the circle at `angle`. */
export const pointAtAngle = (center: Point, radius: number, angle: number): Point =>
  pt(center.x + radius * Math.cos(angle), center.y + radius * Math.sin(angle));

export const arcStart = (arc: Arc): Point =>
  pointAtAngle(arc.center, arc.radius, arc.startAngle);
export const arcEnd = (arc: Arc): Point => pointAtAngle(arc.center, arc.radius, arc.endAngle);

/** Point at parameter t ∈ [0,1] along the CCW sweep. */
export const arcPointAt = (arc: Arc, t: number): Point =>
  pointAtAngle(arc.center, arc.radius, arc.startAngle + arcSweep(arc) * t);

export const arcMidpoint = (arc: Arc): Point => arcPointAt(arc, 0.5);

/**
 * Does `angle` lie on the arc's CCW sweep?
 *
 * `tol` is an ANGULAR tolerance. Callers testing whether an intersection point
 * lies on an arc should pass a tolerance derived from their linear tolerance
 * divided by the radius, so the test is consistent at any scale.
 */
export function angleOnArc(arc: Arc, angle: number, tol = EPS): boolean {
  const sweep = arcSweep(arc);
  if (sweep >= TAU - EPS) return true; // full circle
  const rel = normalizeAngle(angle - arc.startAngle);
  return rel <= sweep + tol || rel >= TAU - tol;
}

/** Is this point on the arc (not merely on its circle)? */
export function pointOnArc(arc: Arc, p: Point, tol = EPS): boolean {
  if (!eq(dist(arc.center, p), arc.radius, tol)) return false;
  const angTol = arc.radius > tol ? tol / arc.radius : Math.PI;
  return angleOnArc(arc, angleTo(arc.center, p), angTol);
}

/** Unit tangent at `angle`, pointing along the CCW sweep direction. */
export const tangentAtAngle = (angle: number): Point =>
  pt(-Math.sin(angle), Math.cos(angle));

/**
 * Tight bounding box.
 *
 * The endpoints alone are NOT enough: an arc bulging past an axis extreme
 * reaches further than either end. Each of the four cardinal points is included
 * only if its angle falls within the sweep. Getting this wrong silently corrupts
 * the R-tree — geometry would be missing from selections and snaps in exactly
 * the region where the arc bulges out.
 */
export function arcBounds(arc: Arc): Bounds {
  const s = arcStart(arc);
  const e = arcEnd(arc);
  let minX = Math.min(s.x, e.x);
  let minY = Math.min(s.y, e.y);
  let maxX = Math.max(s.x, e.x);
  let maxY = Math.max(s.y, e.y);

  const extremes: [number, (p: Point) => void][] = [
    [0, (p) => { maxX = Math.max(maxX, p.x); }],
    [Math.PI / 2, (p) => { maxY = Math.max(maxY, p.y); }],
    [Math.PI, (p) => { minX = Math.min(minX, p.x); }],
    [(3 * Math.PI) / 2, (p) => { minY = Math.min(minY, p.y); }],
  ];
  for (const [angle, apply] of extremes) {
    if (angleOnArc(arc, angle)) apply(pointAtAngle(arc.center, arc.radius, angle));
  }
  return { minX, minY, maxX, maxY };
}

export const circleBounds = (center: Point, radius: number): Bounds => ({
  minX: center.x - radius,
  minY: center.y - radius,
  maxX: center.x + radius,
  maxY: center.y + radius,
});

/**
 * Circle through three points (the circumcircle), or null if they are collinear.
 *
 * Solved in coordinates RELATIVE TO `a`, not absolute. The textbook absolute
 * formula is algebraically identical and perfectly adequate for well-conditioned
 * input — three points spread widely around the circle survive it even at survey
 * coordinates. It fails on the combination that matters in practice:
 *
 *   a SHALLOW arc (three points close together, as when picking nearby object
 *   snaps on a small detail) AND a large coordinate offset.
 *
 * There the intermediate `x² + y²` terms reach ~1e14 while the differences that
 * carry the answer are ~1e-2, so subtracting them discards the result. Measured
 * at origin 1e7 with radius 0.1 over a 0.16 rad sweep: relative form errs ~5e-8,
 * absolute form errs ~53 world units — a wrong answer, not a rounding artifact.
 * Translating to `a` first keeps the operands small and costs nothing.
 *
 * Covered by the "SHALLOW arc far from the origin" test, which the absolute form
 * fails and this one passes.
 */
export function circleFrom3Points(
  a: Point,
  b: Point,
  c: Point,
): { center: Point; radius: number } | null {
  const bx = b.x - a.x;
  const by = b.y - a.y;
  const cx = c.x - a.x;
  const cy = c.y - a.y;

  const d = 2 * (bx * cy - by * cx);
  const bLen2 = bx * bx + by * by;
  const cLen2 = cx * cx + cy * cy;

  // Collinear (or coincident) — scale the tolerance by the operand magnitudes so
  // this holds at any drawing scale.
  const magnitude = Math.max(bLen2, cLen2);
  if (Math.abs(d) <= EPS * Math.max(1, magnitude)) return null;

  const ux = (cy * bLen2 - by * cLen2) / d;
  const uy = (bx * cLen2 - cx * bLen2) / d;
  const center = pt(a.x + ux, a.y + uy);
  return { center, radius: Math.hypot(ux, uy) };
}

/**
 * Arc through three points, in order (spec.md §5.4 default ARC mode).
 *
 * The result sweeps CCW and passes through `through`. When the CCW path from
 * `start` to `end` does not contain `through`, the endpoints are swapped — the
 * resulting geometry is the arc the user asked for, but its stored start is the
 * point they clicked last. Consumers needing the user's original direction must
 * track it separately.
 */
export function arcFrom3Points(start: Point, through: Point, end: Point): Arc | null {
  const circle = circleFrom3Points(start, through, end);
  if (!circle) return null;
  const { center, radius } = circle;

  const a1 = angleTo(center, start);
  const a2 = angleTo(center, through);
  const a3 = angleTo(center, end);

  const forward: Arc = { center, radius, startAngle: a1, endAngle: a3 };
  if (angleOnArc(forward, a2)) return forward;
  return { center, radius, startAngle: a3, endAngle: a1 };
}

/**
 * Bulge → arc (spec.md §5.2).
 *
 * The bulge factor is `tan(sweep / 4)`: zero is a straight segment, ±1 is a
 * semicircle, and the sign gives direction (positive = CCW from p1 to p2). It is
 * the DXF polyline representation, and the reason a polyline can hold arcs
 * without a separate entity per segment.
 *
 * Returns null when the segment is effectively straight — callers must treat that
 * as a line, not as a degenerate arc.
 */
export function bulgeToArc(p1: Point, p2: Point, bulge: number): Arc | null {
  if (isZero(bulge)) return null;
  const chord = dist(p1, p2);
  if (isZero(chord)) return null;

  const sweep = 4 * Math.atan(bulge); // signed
  const halfSweep = sweep / 2;
  const radius = chord / (2 * Math.sin(halfSweep)); // signed with halfSweep
  // Centre sits on the chord's perpendicular bisector, offset by the apothem.
  // Both `radius` and `cos(halfSweep)` carry sign, so this lands on the correct
  // side for all four quadrants of bulge without a special case.
  const apothem = radius * Math.cos(halfSweep);
  const dir = scale(sub(p2, p1), 1 / chord);
  const centre = add(mid(p1, p2), scale(perp(dir), apothem));

  const absRadius = Math.abs(radius);
  const a1 = angleTo(centre, p1);
  const a2 = angleTo(centre, p2);
  // Stored CCW: a positive bulge already runs p1→p2 counter-clockwise.
  return bulge > 0
    ? { center: centre, radius: absRadius, startAngle: a1, endAngle: a2 }
    : { center: centre, radius: absRadius, startAngle: a2, endAngle: a1 };
}

/**
 * Arc → bulge, for the segment from `p1` to `p2`.
 *
 * `ccw` states whether the traversal p1→p2 runs counter-clockwise, which the
 * caller knows from the arc's stored direction. Sign of the result follows it.
 */
export function arcToBulge(arc: Arc, p1: Point, p2: Point, ccw: boolean): number {
  const a1 = angleTo(arc.center, p1);
  const a2 = angleTo(arc.center, p2);
  const sweep = ccw ? normalizeAngle(a2 - a1) : -normalizeAngle(a1 - a2);
  return Math.tan(sweep / 4);
}

/**
 * Signed bulge for the span `start` → `end` that passes through `through`.
 *
 * This is what PLINE needs when the user draws an arc span: three picks in, one
 * bulge out. Doing it here rather than in the command avoids reasoning about
 * which endpoint the kernel chose as the arc's stored start — the orientation
 * comes from the cross product of the three picks, which cannot wrap or tie.
 *
 * Returns 0 when the points are collinear, which callers must treat as a straight
 * span rather than an arc.
 */
export function bulgeFrom3Points(start: Point, through: Point, end: Point): number {
  const arc = arcFrom3Points(start, through, end);
  if (!arc) return 0;
  const sweep = arcSweep(arc);
  return Math.tan((isCCW(start, through, end) ? sweep : -sweep) / 4);
}

/** Sagitta — the bulge height of a chord, useful for tessellation tolerance. */
export function sagitta(p1: Point, p2: Point, bulge: number): number {
  return (dist(p1, p2) / 2) * Math.abs(bulge);
}

/**
 * Approximate an arc as a polyline, subdividing so no segment deviates from the
 * true curve by more than `tolerance` world units.
 *
 * Used for rendering and for the coarse pass of arc-vs-arc work. The step count
 * comes from the sagitta of each sub-chord, so a tiny arc costs a few segments
 * and a large one costs proportionally more — rather than a fixed count that is
 * both wasteful when small and visibly faceted when large.
 */
export function tessellateArc(arc: Arc, tolerance: Tolerance): Point[] {
  const sweep = arcSweep(arc);
  const r = arc.radius;
  let steps = 8;
  /**
   * ⚠⚠ **The RATIO is what the formula wants, so a relative tolerance is used
   * as-is rather than multiplied into a sagitta and divided back out.** That
   * round trip is not exact in floating point: `r/100` then `/r` at `r = 1e9`
   * came back a hair off `0.01`, `ceil` crossed an integer, and a circle a
   * billion units across got 25 points where a unit circle got 24. **Measured —
   * the scale-invariance this exists for was very nearly approximate.**
   */
  const ratio = typeof tolerance === "number" ? tolerance / r : tolerance.ofRadius;
  if (r > 0 && ratio > 0 && ratio < 1) {
    // sagitta = r(1 − cos(θ/2)) ⇒ θ = 2·acos(1 − tol/r)
    const maxStep = 2 * Math.acos(1 - ratio);
    if (maxStep > 0) steps = Math.ceil(sweep / maxStep);
  }
  steps = Math.max(2, Math.min(4096, steps));
  const out: Point[] = [];
  for (let i = 0; i <= steps; i++) out.push(arcPointAt(arc, i / steps));
  return out;
}

/**
 * Is the arc traversal p1→p2→p3 counter-clockwise?
 * Exposed because several commands need orientation without building an Arc.
 */
export const isCCW = (a: Point, b: Point, c: Point): boolean =>
  cross(sub(b, a), sub(c, a)) > 0;

/** Squared distance from p to the circle's perimeter — cheap ordering key. */
export const distToCircleSq = (p: Point, center: Point, radius: number): number => {
  const d = Math.hypot(p.x - center.x, p.y - center.y) - radius;
  return d * d;
};

/** Reverse an arc's direction (swap endpoints, keeping it stored CCW). */
export const reverseArc = (arc: Arc): Arc => ({
  center: arc.center,
  radius: arc.radius,
  startAngle: arc.endAngle,
  endAngle: arc.startAngle,
});

/** Guard against building geometry from a degenerate circle. */
export const isDegenerate = (radius: number): boolean => isZero(radius) || !Number.isFinite(radius);

/** Exported for tests that need the raw squared-length helper. */
export { lengthSq };
