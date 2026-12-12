import type { Bounds } from "../viewport/camera";
import type { Mat } from "./mat";
import { dist, dot, EPS, length, normalize, pt, sub, type Point } from "./vec";

/**
 * Spline geometry (spec.md §5.8, closing §14 gap 5).
 *
 * **A spline here is a curve THROUGH ITS POINTS**, not a curve steered by
 * control vertices sitting off it. That is the decision the whole module rests
 * on, and it is the one a drafter means: the tool is named after the physical
 * spline — a flexible strip bent through a row of pins — and the mathematical
 * model of that strip is exactly the C² interpolating cubic below. Every point
 * stored is a point the drafter picked and can see, which makes grips, snaps and
 * SPLINEDIT obvious rather than a second vocabulary to learn.
 *
 * The cost is honest and worth stating: there is no control-vertex editing, and
 * a NURBS read from another program cannot be represented exactly. §13.2 already
 * records that DXF SPLINE is not carried on read, and §0.1's rule is to carry
 * what is useful rather than the whole of another program's data model.
 *
 * **Everything downstream is BÉZIER maths.** The interpolating cubic is solved
 * once into a chain of cubic Bézier spans, and bounds, flattening, the nearest
 * point and arc length all work on those. One conversion, then well-trodden
 * ground — rather than a bespoke evaluator each consumer has to trust.
 */

/** A cubic Bézier span: two endpoints and the two controls between them. */
export interface Cubic {
  p0: Point;
  p1: Point;
  p2: Point;
  p3: Point;
}

/**
 * A spline as it is stored: the points it passes through, and how it ends.
 *
 * `startTangent`/`endTangent` are DIRECTIONS in radians. Absent means the
 * natural end condition — zero curvature, which is what an unheld strip does and
 * why it is the default.
 */
export interface Spline {
  points: Point[];
  closed: boolean;
  startTangent?: number;
  endTangent?: number;
}

/** Evaluate a cubic Bézier at `t ∈ [0,1]`. */
export function cubicAt(c: Cubic, t: number): Point {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const d = 3 * u * t * t;
  const e = t * t * t;
  return pt(
    a * c.p0.x + b * c.p1.x + d * c.p2.x + e * c.p3.x,
    a * c.p0.y + b * c.p1.y + d * c.p2.y + e * c.p3.y,
  );
}

/** First derivative at `t` — a tangent VECTOR, not a unit direction. */
export function cubicDerivativeAt(c: Cubic, t: number): Point {
  const u = 1 - t;
  const a = 3 * u * u;
  const b = 6 * u * t;
  const d = 3 * t * t;
  return pt(
    a * (c.p1.x - c.p0.x) + b * (c.p2.x - c.p1.x) + d * (c.p3.x - c.p2.x),
    a * (c.p1.y - c.p0.y) + b * (c.p2.y - c.p1.y) + d * (c.p3.y - c.p2.y),
  );
}

/**
 * Second derivative at `t`. Linear in `t`, which is what makes a cubic's
 * curvature — and therefore §6.7's offset — cheap to evaluate exactly.
 */
export function cubicSecondDerivativeAt(c: Cubic, t: number): Point {
  const u = 1 - t;
  return pt(
    6 * (u * (c.p2.x - 2 * c.p1.x + c.p0.x) + t * (c.p3.x - 2 * c.p2.x + c.p1.x)),
    6 * (u * (c.p2.y - 2 * c.p1.y + c.p0.y) + t * (c.p3.y - 2 * c.p2.y + c.p1.y)),
  );
}

/**
 * Solve the tridiagonal system for the DERIVATIVE at each point.
 *
 * This is the classic C² cubic interpolation: requiring the second derivative to
 * match across every interior point gives one equation per point, and the
 * resulting matrix is tridiagonal, so the Thomas algorithm solves it in one pass
 * each way. C² is what makes the curve look like a bent strip rather than a
 * chain of arcs — C¹ alone (which a Catmull-Rom gives) has visible curvature
 * jumps at every point under a wide lineweight or a linetype.
 *
 * `a`, `b`, `c` are the sub-, main- and super-diagonals; `d` the right-hand side.
 */
export function thomas(a: number[], b: number[], c: number[], d: number[]): number[] {
  const n = b.length;
  const cp = new Array<number>(n);
  const dp = new Array<number>(n);
  cp[0] = c[0] / b[0];
  dp[0] = d[0] / b[0];
  for (let i = 1; i < n; i++) {
    const m = b[i] - a[i] * cp[i - 1];
    cp[i] = c[i] / m;
    dp[i] = (d[i] - a[i] * dp[i - 1]) / m;
  }
  const x = new Array<number>(n);
  x[n - 1] = dp[n - 1];
  for (let i = n - 2; i >= 0; i--) x[i] = dp[i] - cp[i] * x[i + 1];
  return x;
}

/**
 * Derivatives at each point of an OPEN spline, one coordinate at a time.
 *
 * `t0` and `t1`, when given, clamp the ends to a known derivative; otherwise the
 * end condition is NATURAL — the second derivative is zero, which is a strip
 * left unheld at its ends and the reason the default curve does not flick
 * outward at the last point.
 */
function openSlopes(v: number[], t0: number | null, t1: number | null): number[] {
  const n = v.length;
  if (n === 2) {
    // Two points is a straight line unless an end is held; the general system
    // below degenerates here, so it is written out.
    const d = v[1] - v[0];
    return [t0 ?? d, t1 ?? d];
  }
  const a = new Array<number>(n).fill(1);
  const b = new Array<number>(n).fill(4);
  const c = new Array<number>(n).fill(1);
  const d = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i++) d[i] = 3 * (v[i + 1] - v[i - 1]);

  if (t0 === null) {
    // Natural: 2m₀ + m₁ = 3(v₁ − v₀).
    b[0] = 2;
    c[0] = 1;
    d[0] = 3 * (v[1] - v[0]);
  } else {
    b[0] = 1;
    c[0] = 0;
    d[0] = t0;
  }
  if (t1 === null) {
    a[n - 1] = 1;
    b[n - 1] = 2;
    d[n - 1] = 3 * (v[n - 1] - v[n - 2]);
  } else {
    a[n - 1] = 0;
    b[n - 1] = 1;
    d[n - 1] = t1;
  }
  return thomas(a, b, c, d);
}

/**
 * Derivatives for a CLOSED spline.
 *
 * The system is cyclic rather than tridiagonal — the first point's equation
 * mentions the last — so Thomas does not apply directly. Solved by
 * Sherman–Morrison: two tridiagonal solves whose combination cancels the corner
 * terms. Faking it by duplicating an end point instead would leave a curvature
 * discontinuity exactly where a closed curve is most obviously smooth.
 */
function closedSlopes(v: number[]): number[] {
  const n = v.length;
  if (n < 3) return v.map(() => 0);
  const d = v.map((_, i) => 3 * (v[(i + 1) % n] - v[(i - 1 + n) % n]));

  // The cyclic matrix is tridiag(1, 4, 1) plus corners at [0][n-1] and [n-1][0].
  const alpha = 1;
  const beta = 1;
  const gamma = -4; // any non-zero value; this one keeps b[0] well away from zero
  const a = new Array<number>(n).fill(1);
  const b = new Array<number>(n).fill(4);
  const c = new Array<number>(n).fill(1);
  b[0] = 4 - gamma;
  b[n - 1] = 4 - (alpha * beta) / gamma;

  const u = new Array<number>(n).fill(0);
  u[0] = gamma;
  u[n - 1] = alpha;

  const y = thomas([...a], [...b], [...c], d);
  const q = thomas([...a], [...b], [...c], u);
  const factor = (y[0] + (beta * y[n - 1]) / gamma) / (1 + q[0] + (beta * q[n - 1]) / gamma);
  return y.map((yi, i) => yi - factor * q[i]);
}

/**
 * The spline as a chain of cubic Bézier spans.
 *
 * A Bézier's controls sit a THIRD of the derivative from each endpoint — the
 * identity that turns a Hermite span (endpoints plus derivatives, which is what
 * the solve above produces) into the Bézier form everything below expects.
 */
export function splineSpans(s: Spline): Cubic[] {
  const p = s.points;
  if (p.length < 2) return [];

  const xs = p.map((q) => q.x);
  const ys = p.map((q) => q.y);
  let mx: number[];
  let my: number[];

  if (s.closed && p.length >= 3) {
    mx = closedSlopes(xs);
    my = closedSlopes(ys);
  } else {
    // A tangent ANGLE names a direction, not a speed. Scaled by the first (or
    // last) chord so the held end curves like the rest of the strip instead of
    // shooting away from it — a unit-length derivative on a 50-unit chord is a
    // corner, not a tangent.
    const first = dist(p[0], p[1]);
    const last = dist(p[p.length - 2], p[p.length - 1]);
    const t0 = s.startTangent === undefined ? null : Math.cos(s.startTangent) * first;
    const t1 = s.endTangent === undefined ? null : Math.cos(s.endTangent) * last;
    const u0 = s.startTangent === undefined ? null : Math.sin(s.startTangent) * first;
    const u1 = s.endTangent === undefined ? null : Math.sin(s.endTangent) * last;
    mx = openSlopes(xs, t0, t1);
    my = openSlopes(ys, u0, u1);
  }

  const spans: Cubic[] = [];
  const last = s.closed && p.length >= 3 ? p.length : p.length - 1;
  for (let i = 0; i < last; i++) {
    const j = (i + 1) % p.length;
    spans.push({
      p0: p[i],
      p1: pt(p[i].x + mx[i] / 3, p[i].y + my[i] / 3),
      p2: pt(p[j].x - mx[j] / 3, p[j].y - my[j] / 3),
      p3: p[j],
    });
  }
  return spans;
}

/** The point at `t ∈ [0,1]` across the WHOLE curve, spans equally weighted. */
export function splineAt(s: Spline, t: number): Point {
  const spans = splineSpans(s);
  if (!spans.length) return s.points[0] ?? pt(0, 0);
  const scaled = Math.max(0, Math.min(1, t)) * spans.length;
  const i = Math.min(spans.length - 1, Math.floor(scaled));
  return cubicAt(spans[i], scaled - i);
}

/**
 * Exact bounds of one Bézier span.
 *
 * The endpoints alone are NOT enough and the control points are too generous: a
 * span's hull can be far larger than the curve, which would inflate the R-tree
 * and make selection catch splines that are nowhere near the box. The extremes
 * are where the derivative's component vanishes, which for a cubic is a
 * quadratic in `t` — solved rather than sampled, so the box is tight at any
 * scale.
 */
export function cubicBounds(c: Cubic): Bounds {
  let minX = Math.min(c.p0.x, c.p3.x);
  let maxX = Math.max(c.p0.x, c.p3.x);
  let minY = Math.min(c.p0.y, c.p3.y);
  let maxY = Math.max(c.p0.y, c.p3.y);

  const axis = (v0: number, v1: number, v2: number, v3: number, apply: (t: number) => void) => {
    // d/dt of the cubic, as a quadratic At² + Bt + C.
    const A = -v0 + 3 * v1 - 3 * v2 + v3;
    const B = 2 * (v0 - 2 * v1 + v2);
    const C = v1 - v0;
    const roots: number[] = [];
    if (Math.abs(A) < EPS) {
      if (Math.abs(B) > EPS) roots.push(-C / B);
    } else {
      const disc = B * B - 4 * A * C;
      if (disc >= 0) {
        const r = Math.sqrt(disc);
        roots.push((-B + r) / (2 * A), (-B - r) / (2 * A));
      }
    }
    for (const t of roots) if (t > 0 && t < 1) apply(t);
  };

  axis(c.p0.x, c.p1.x, c.p2.x, c.p3.x, (t) => {
    const x = cubicAt(c, t).x;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
  });
  axis(c.p0.y, c.p1.y, c.p2.y, c.p3.y, (t) => {
    const y = cubicAt(c, t).y;
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  });
  return { minX, minY, maxX, maxY };
}

export function splineBounds(s: Spline): Bounds {
  const spans = splineSpans(s);
  if (!spans.length) {
    const p = s.points[0] ?? pt(0, 0);
    return { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y };
  }
  const boxes = spans.map(cubicBounds);
  return {
    minX: Math.min(...boxes.map((b) => b.minX)),
    minY: Math.min(...boxes.map((b) => b.minY)),
    maxX: Math.max(...boxes.map((b) => b.maxX)),
    maxY: Math.max(...boxes.map((b) => b.maxY)),
  };
}

/**
 * Flatten to a polyline within `tolerance` of the true curve.
 *
 * Subdivided by FLATNESS rather than by a fixed count: a span that is nearly
 * straight needs two points and one that doubles back needs many, and a uniform
 * count either facets the tight one or wastes segments on the straight one. The
 * flatness measure is the control points' distance from the chord, which bounds
 * the curve's own deviation — the standard result, and conservative, which is
 * the right direction to be wrong in.
 */
export function flattenSpline(s: Spline, tolerance = 0.01): Point[] {
  const spans = splineSpans(s);
  if (!spans.length) return s.points.length ? [s.points[0]] : [];
  const out: Point[] = [spans[0].p0];
  for (const span of spans) emit(span, Math.max(tolerance, EPS), out, 0);
  return out;
}

/** Depth-capped so a degenerate span cannot subdivide forever. */
function emit(c: Cubic, tol: number, out: Point[], depth: number): void {
  if (depth >= 16 || flatEnough(c, tol)) {
    out.push(c.p3);
    return;
  }
  const [l, r] = splitCubic(c, 0.5);
  emit(l, tol, out, depth + 1);
  emit(r, tol, out, depth + 1);
}

/** How far the controls stray from the chord — an upper bound on the curve's own. */
function flatEnough(c: Cubic, tol: number): boolean {
  const d = sub(c.p3, c.p0);
  const len = length(d);
  if (len <= EPS) {
    // A closed span whose ends coincide has no chord to measure against; fall
    // back to the controls' own spread, which is what "small" means there.
    return dist(c.p0, c.p1) <= tol && dist(c.p0, c.p2) <= tol;
  }
  const cross = (p: Point) => Math.abs(d.x * (p.y - c.p0.y) - d.y * (p.x - c.p0.x)) / len;
  return Math.max(cross(c.p1), cross(c.p2)) <= tol;
}

/** de Casteljau split, exact. */
export function splitCubic(c: Cubic, t: number): [Cubic, Cubic] {
  const lerp = (a: Point, b: Point) => pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
  const a1 = lerp(c.p0, c.p1);
  const a2 = lerp(c.p1, c.p2);
  const a3 = lerp(c.p2, c.p3);
  const b1 = lerp(a1, a2);
  const b2 = lerp(a2, a3);
  const m = lerp(b1, b2);
  return [
    { p0: c.p0, p1: a1, p2: b1, p3: m },
    { p0: m, p1: b2, p2: a3, p3: c.p3 },
  ];
}

/**
 * The nearest point on one span, refined.
 *
 * Sampled coarsely first, then Newton on `(P − C(t)) · C'(t) = 0` from the best
 * sample. A cubic can fold back on itself, so the objective has several minima
 * and Newton from a bad start finds the wrong one — which is the same reason the
 * ellipse's nearest point needs a quadrant-correct guess.
 */
export function closestOnCubic(c: Cubic, p: Point): { t: number; point: Point } {
  const SAMPLES = 16;
  let bestT = 0;
  let bestD = Infinity;
  for (let i = 0; i <= SAMPLES; i++) {
    const t = i / SAMPLES;
    const d = dist(p, cubicAt(c, t));
    if (d < bestD) {
      bestD = d;
      bestT = t;
    }
  }
  let t = bestT;
  for (let i = 0; i < 12; i++) {
    const on = cubicAt(c, t);
    const d1 = cubicDerivativeAt(c, t);
    const d2 = cubicSecondDerivativeAt(c, t);
    const r = sub(p, on);
    const f = dot(r, d1);
    const df = -dot(d1, d1) + dot(r, d2);
    if (Math.abs(df) < EPS) break;
    const step = f / df;
    const next = t - step;
    // Clamped to the span: the root is inside it or the answer is an END, and
    // an unclamped step wanders into the neighbouring span's parameters where
    // this cubic is not the curve.
    t = Math.max(0, Math.min(1, next));
    if (Math.abs(step) < 1e-12) break;
  }
  return { t, point: cubicAt(c, t) };
}

export function closestOnSpline(s: Spline, p: Point): Point {
  const spans = splineSpans(s);
  if (!spans.length) return s.points[0] ?? pt(0, 0);
  let best = spans[0].p0;
  let bestD = Infinity;
  for (const span of spans) {
    const c = closestOnCubic(span, p);
    const d = dist(p, c.point);
    if (d < bestD) {
      bestD = d;
      best = c.point;
    }
  }
  return best;
}

/** Unit tangent at `t ∈ [0,1]` across the whole curve. */
export function splineTangentAt(s: Spline, t: number): Point {
  const spans = splineSpans(s);
  if (!spans.length) return pt(1, 0);
  const scaled = Math.max(0, Math.min(1, t)) * spans.length;
  const i = Math.min(spans.length - 1, Math.floor(scaled));
  return normalize(cubicDerivativeAt(spans[i], scaled - i)) ?? pt(1, 0);
}

/** 5-point Gauss–Legendre, as `ellipse.ts` uses and for the same reason. */
const GAUSS_NODES = [
  -0.906179845938664, -0.5384693101056831, 0, 0.5384693101056831, 0.906179845938664,
];
const GAUSS_WEIGHTS = [
  0.23692688505618908, 0.47862867049936647, 0.5688888888888889, 0.47862867049936647,
  0.23692688505618908,
];

/** Arc length of one span, by quadrature over its speed. */
export function cubicLength(c: Cubic, panels = 4): number {
  const h = 1 / panels;
  let total = 0;
  for (let i = 0; i < panels; i++) {
    const a = i * h;
    for (let k = 0; k < GAUSS_NODES.length; k++) {
      const t = a + (h * (GAUSS_NODES[k] + 1)) / 2;
      total += (GAUSS_WEIGHTS[k] * h * length(cubicDerivativeAt(c, t))) / 2;
    }
  }
  return total;
}

export const splineLength = (s: Spline): number =>
  splineSpans(s).reduce((n, c) => n + cubicLength(c), 0);

/**
 * A spline through an affine transform.
 *
 * Only the POINTS move — the curve is derived from them, so it follows. That is
 * the payoff for storing what the drafter picked instead of a control net: a
 * transform is the same three lines it is for a polyline, with nothing to
 * re-solve and no cached geometry to invalidate.
 *
 * The tangents are DIRECTIONS, so they rotate with the frame and do not
 * translate; under a MIRROR they reflect, which is what keeps a held end curving
 * the same way relative to the reflected curve.
 */
export function transformSpline(s: Spline, m: Mat): Spline {
  const p = (q: Point) => pt(q.x * m.a + q.y * m.c + m.e, q.x * m.b + q.y * m.d + m.f);
  const dir = (a: number) => {
    const v = pt(Math.cos(a), Math.sin(a));
    const out = pt(v.x * m.a + v.y * m.c, v.x * m.b + v.y * m.d);
    return Math.atan2(out.y, out.x);
  };
  return {
    points: s.points.map(p),
    closed: s.closed,
    ...(s.startTangent === undefined ? {} : { startTangent: dir(s.startTangent) }),
    ...(s.endTangent === undefined ? {} : { endTangent: dir(s.endTangent) }),
  };
}

/** Is this point on the curve, within `tol`? */
export const pointOnSpline = (s: Spline, p: Point, tol = EPS): boolean =>
  dist(p, closestOnSpline(s, p)) <= tol;

/** Midpoint by LENGTH, which is what a Midpoint snap means (§2.5). */
export function splineMidpoint(s: Spline): Point {
  const spans = splineSpans(s);
  if (!spans.length) return s.points[0] ?? pt(0, 0);
  const lengths = spans.map((c) => cubicLength(c));
  const total = lengths.reduce((a, b) => a + b, 0);
  let remaining = total / 2;
  for (let i = 0; i < spans.length; i++) {
    if (remaining <= lengths[i]) {
      // Within the span, by bisection on its own partial length — the speed
      // varies along a cubic, so a proportional guess is not the midpoint.
      let lo = 0;
      let hi = 1;
      for (let k = 0; k < 40; k++) {
        const mid = (lo + hi) / 2;
        const [left] = splitCubic(spans[i], mid);
        if (cubicLength(left) < remaining) lo = mid;
        else hi = mid;
      }
      return cubicAt(spans[i], (lo + hi) / 2);
    }
    remaining -= lengths[i];
  }
  return spans[spans.length - 1].p3;
}

/** Helpers a caller building a spline from picks needs. */
export const splineStart = (s: Spline): Point => s.points[0] ?? pt(0, 0);
export const splineEnd = (s: Spline): Point =>
  s.closed ? splineStart(s) : (s.points[s.points.length - 1] ?? pt(0, 0));
