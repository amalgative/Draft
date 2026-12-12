import type { Bounds } from "../viewport/camera";
import type { Tolerance } from "./tolerance";
import type { Mat } from "./mat";
import {
  add,
  cross,
  dist,
  dot,
  EPS,
  isZero,
  length,
  normalize,
  normalizeAngle,
  pt,
  scale,
  sub,
  TAU,
  type Point,
} from "./vec";

/**
 * Ellipse geometry (spec.md §5.6).
 *
 * **Stored as centre + major axis VECTOR + ratio**, which is §5.6's storage and
 * also DXF's. The alternative — two radii plus a tilt angle — needs the same
 * three numbers and loses one property that matters: a vector composes under a
 * transform, so scaling and rotating an ellipse is arithmetic on `major` rather
 * than a re-derivation of an angle that has to be kept in the same branch as the
 * radii. See `transformEllipse`, where that pays for itself.
 *
 * **Angles here are PARAMETERS, not true angles**, and the difference is not
 * cosmetic. A parameter `p` names the point `C + a·cos p · x̂ + b·sin p · ŷ`; the
 * true angle from the centre to that point is `atan2(b sin p, a cos p)` rotated
 * by the tilt, and the two coincide only on a circle. DXF stores parameters
 * (groups 41/42) for the same reason every implementation does: evaluation,
 * subdivision and the CCW ordering below are all trivial in parameter space and
 * all transcendental in angle space. `angleAtParam` / `paramFromAngle` convert
 * at the two edges where a drafter genuinely means an angle — §5.6's ELLIPSE Arc
 * prompt and the properties palette.
 *
 * CONVENTION, matching `arc.ts`: an elliptical arc sweeps COUNTER-CLOCKWISE in
 * parameter space from `startParam` to `endParam`, and coincident parameters
 * read as a FULL ellipse rather than a zero sweep. Keeping one direction is what
 * lets trim, offset and rendering share the arc code's assumptions.
 */
export interface Ellipse {
  center: Point;
  /** Centre → major axis endpoint. Its length is the major semi-axis. */
  major: Point;
  /** Minor/major, in (0, 1]. A ratio of 1 is a circle. */
  ratio: number;
  /** Parameter, radians. Absent (with `endParam`) means a closed ellipse. */
  startParam?: number;
  endParam?: number;
}

/** Major semi-axis length. */
export const majorRadius = (e: Ellipse): number => length(e.major);

/** Minor semi-axis length. */
export const minorRadius = (e: Ellipse): number => length(e.major) * e.ratio;

/** Angle of the major axis from +X, radians CCW. */
export const ellipseTilt = (e: Ellipse): number => Math.atan2(e.major.y, e.major.x);

/** Is this a closed ellipse rather than an elliptical arc? */
export const isFullEllipse = (e: Ellipse): boolean =>
  e.startParam === undefined || e.endParam === undefined || isZero(normalizeAngle(e.endParam - e.startParam));

/**
 * CCW parameter sweep in (0, 2π]. A closed ellipse reads as 2π, never 0 —
 * the same rule `arcSweep` follows, and for the same reason: a curve with no
 * extent is not something any command should produce.
 */
export function ellipseSweep(e: Ellipse): number {
  if (isFullEllipse(e)) return TAU;
  return normalizeAngle(e.endParam! - e.startParam!);
}

/** The point at parameter `p`. */
export function ellipsePointAt(e: Ellipse, p: number): Point {
  const cos = Math.cos(p);
  const sin = Math.sin(p);
  // The minor axis vector is the major turned a quarter turn CCW and scaled —
  // derived rather than stored, so the two can never disagree about the tilt.
  const minor = pt(-e.major.y * e.ratio, e.major.x * e.ratio);
  return pt(
    e.center.x + e.major.x * cos + minor.x * sin,
    e.center.y + e.major.y * cos + minor.y * sin,
  );
}

/** Point at `t ∈ [0,1]` along the CCW sweep — the `arcPointAt` shape. */
export const ellipseAt = (e: Ellipse, t: number): Point =>
  ellipsePointAt(e, (e.startParam ?? 0) + ellipseSweep(e) * t);

export const ellipseStart = (e: Ellipse): Point => ellipsePointAt(e, e.startParam ?? 0);
export const ellipseEnd = (e: Ellipse): Point =>
  ellipsePointAt(e, (e.startParam ?? 0) + ellipseSweep(e));

/**
 * Derivative with respect to the parameter — NOT a unit vector.
 *
 * Its magnitude is the speed, which varies around an ellipse (fastest at the
 * ends of the minor axis, slowest at the ends of the major). That variation is
 * exactly why arc length has no closed form, and callers wanting a direction
 * must normalize.
 */
export function ellipseDerivativeAt(e: Ellipse, p: number): Point {
  const cos = Math.cos(p);
  const sin = Math.sin(p);
  const minor = pt(-e.major.y * e.ratio, e.major.x * e.ratio);
  return pt(-e.major.x * sin + minor.x * cos, -e.major.y * sin + minor.y * cos);
}

/** Unit tangent at `p`, pointing along the CCW sweep. */
export function ellipseTangentAt(e: Ellipse, p: number): Point {
  return normalize(ellipseDerivativeAt(e, p)) ?? pt(1, 0);
}

/**
 * The ANGLE, measured from the major axis, of the point at parameter `p`.
 *
 * This is the conversion §5.6 needs at its edges. The spec says ELLIPSE's arc
 * mode "prompts for start and end angles", and the properties palette shows the
 * same thing — because an angle is what a drafter can measure on the drawing,
 * while a parameter is an implementation detail of how the curve is swept. The
 * two are equal only on a circle and at the four axis ends; in between, a
 * 45° parameter on a 2:1 ellipse sits at 26.6°.
 *
 * `paramFromAngle` is the inverse. Both stay in the ellipse's own frame, so a
 * caller wanting a WORLD bearing adds `ellipseTilt`.
 */
export const angleAtParam = (e: Ellipse, p: number): number =>
  normalizeAngle(Math.atan2(e.ratio * Math.sin(p), Math.cos(p)));

/** The parameter whose point sits at `angle` from the major axis. */
export const paramFromAngle = (e: Ellipse, angle: number): number =>
  normalizeAngle(Math.atan2(Math.sin(angle), e.ratio * Math.cos(angle)));

/**
 * The parameter of a point, whether or not it lies on the curve.
 *
 * Un-rotates into the ellipse's own frame and un-scales each axis, which turns
 * the ellipse into the unit circle and the answer into an `atan2`. A point off
 * the curve gets the parameter of the ray it lies on IN THAT FRAME — which is
 * not the nearest point on the ellipse (see `closestOnEllipse`), and is exactly
 * what `pointOnEllipse` and the transform below want.
 */
export function paramOfPoint(e: Ellipse, p: Point): number {
  const a = majorRadius(e);
  if (isZero(a)) return 0;
  const d = sub(p, e.center);
  const u = pt(e.major.x / a, e.major.y / a); // unit major
  const x = dot(d, u);
  const y = cross(u, d);
  const b = a * e.ratio;
  return normalizeAngle(Math.atan2(isZero(b) ? 0 : y / b, x / a));
}

/**
 * Does `p` lie on the swept portion?
 *
 * `tol` is a PARAMETER tolerance. Callers working from a linear tolerance should
 * divide it by the smallest local speed they care about — as with `angleOnArc`,
 * a fixed tolerance means different things at different scales.
 */
export function paramOnEllipse(e: Ellipse, p: number, tol = EPS): boolean {
  const sweep = ellipseSweep(e);
  if (sweep >= TAU - EPS) return true;
  const rel = normalizeAngle(p - (e.startParam ?? 0));
  return rel <= sweep + tol || rel >= TAU - tol;
}

/** Is this point on the curve (not merely on the full ellipse)? */
export function pointOnEllipse(e: Ellipse, p: Point, tol = EPS): boolean {
  const param = paramOfPoint(e, p);
  if (dist(ellipsePointAt(e, param), p) > tol) return false;
  const b = minorRadius(e);
  return paramOnEllipse(e, param, b > tol ? tol / b : Math.PI);
}

/**
 * Build an ellipse from ONE axis and the other's half-length (spec.md §5.6).
 *
 * This is §5.6's Axis-End construction and the grip edit that follows from it:
 * "The user's first two picks may describe the MINOR axis, so the axes must be
 * sorted on commit." That sorting lives here, once, rather than at each caller —
 * an ellipse whose stored `ratio` came out above 1 is not a slightly wrong
 * ellipse, it is one every consumer below reads inside out.
 *
 * Returns null on a degenerate result. §5.6: "a second axis distance of 0 must
 * be rejected or gracefully degraded to a line — never allowed to collapse the
 * math." Rejecting is what the command does with a null.
 */
export function ellipseFromAxes(
  center: Point,
  axisEnd: Point,
  otherHalf: number,
): Ellipse | null {
  const given = sub(axisEnd, center);
  const givenLen = length(given);
  if (givenLen <= EPS || otherHalf <= EPS) return null;

  if (givenLen >= otherHalf) return { center, major: given, ratio: otherHalf / givenLen };
  // The picked axis turned out to be the MINOR one: the major is perpendicular
  // to it, a quarter turn CCW, at the distance that was typed.
  const unit = scale(given, 1 / givenLen);
  return {
    center,
    major: pt(-unit.y * otherHalf, unit.x * otherHalf),
    ratio: givenLen / otherHalf,
  };
}

/**
 * The four QUADRANT points, as parameters (spec.md §2.5).
 *
 * The ends of the AXES, which is what a drafter means by an ellipse's quadrants
 * and what other CAD programs snap to — deliberately not the compass points of the
 * bounding box. On a tilted ellipse the two differ, and the axis ends are the
 * ones that are a property of the shape rather than of the coordinate system it
 * happens to be drawn in.
 */
export const QUADRANT_PARAMS = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2];

/**
 * Tight bounding box.
 *
 * A tilted ellipse reaches past both of its axis endpoints, so neither the axes
 * nor the sweep endpoints bound it. The extremes are where the derivative's
 * component vanishes:
 *
 *   x(p) = cx + Mx·cos p + mx·sin p   ⇒  dx/dp = 0  at  tan p = mx / Mx
 *
 * and likewise in y, each root giving two parameters half a turn apart. For a
 * closed ellipse all four are on the curve; for an arc only those inside the
 * sweep count, and the endpoints have to be included too. Getting this wrong
 * silently corrupts the R-tree — the same failure `arcBounds` documents.
 */
export function ellipseBounds(e: Ellipse): Bounds {
  const s = ellipseStart(e);
  const t = ellipseEnd(e);
  let minX = Math.min(s.x, t.x);
  let minY = Math.min(s.y, t.y);
  let maxX = Math.max(s.x, t.x);
  let maxY = Math.max(s.y, t.y);

  const minor = pt(-e.major.y * e.ratio, e.major.x * e.ratio);
  const roots = [Math.atan2(minor.x, e.major.x), Math.atan2(minor.y, e.major.y)];
  for (const root of roots) {
    for (const p of [root, root + Math.PI]) {
      if (!paramOnEllipse(e, normalizeAngle(p))) continue;
      const q = ellipsePointAt(e, p);
      minX = Math.min(minX, q.x);
      minY = Math.min(minY, q.y);
      maxX = Math.max(maxX, q.x);
      maxY = Math.max(maxY, q.y);
    }
  }
  return { minX, minY, maxX, maxY };
}

/**
 * The nearest point on the curve, as a parameter.
 *
 * There is no closed form — the condition `(P − E(p)) · E'(p) = 0` is a quartic
 * in `tan(p/2)` — so this is Newton's method from a good starting guess.
 *
 * **The guess is `paramOfPoint`**, the radial parameter in the ellipse's own
 * scaled frame. It is not the answer (on a flat ellipse the nearest point can be
 * most of a quadrant away from the radial one) but it is always in the right
 * quadrant, which is what Newton needs: the objective has up to four stationary
 * points and a guess in the wrong quadrant converges to the wrong one.
 *
 * Clamped to the sweep afterwards rather than during, because the nearest point
 * on an ARC is either an interior stationary point or an endpoint, and finding
 * the interior one first is what tells you which.
 */
export function closestParamOnEllipse(e: Ellipse, p: Point): number {
  let t = paramOfPoint(e, p);
  const minor = pt(-e.major.y * e.ratio, e.major.x * e.ratio);

  // f(t) = (P − E(t)) · E'(t); f'(t) = −|E'|² + (P − E)·E''
  for (let i = 0; i < 24; i++) {
    const cos = Math.cos(t);
    const sin = Math.sin(t);
    const on = pt(
      e.center.x + e.major.x * cos + minor.x * sin,
      e.center.y + e.major.y * cos + minor.y * sin,
    );
    const d1 = pt(-e.major.x * sin + minor.x * cos, -e.major.y * sin + minor.y * cos);
    const d2 = pt(-e.major.x * cos - minor.x * sin, -e.major.y * cos - minor.y * sin);
    const r = sub(p, on);
    const f = dot(r, d1);
    const df = -dot(d1, d1) + dot(r, d2);
    if (isZero(df)) break;
    const step = f / df;
    t -= step;
    if (Math.abs(step) < 1e-12) break;
  }
  return normalizeAngle(t);
}

/** The nearest point on the curve, honouring an arc's sweep. */
export function closestOnEllipse(e: Ellipse, p: Point): Point {
  const t = closestParamOnEllipse(e, p);
  if (paramOnEllipse(e, t)) return ellipsePointAt(e, t);
  // Outside the sweep the nearest point is whichever END is nearer: the
  // objective is monotone along each of the two arcs between the stationary
  // point and the ends, so no interior candidate can beat them.
  const s = ellipseStart(e);
  const q = ellipseEnd(e);
  return dist(p, s) <= dist(p, q) ? s : q;
}

/**
 * Arc length, by Gauss–Legendre quadrature over the sweep.
 *
 * No closed form exists — this is the elliptic integral the function is named
 * after. Five-point Gauss on each of several panels is exact for polynomials of
 * degree 9 and converges fast on a smooth speed function, which is what an
 * ellipse's is: DIVIDE and MEASURE (§5.10) need "true length", and a chord-sum
 * approximation would make N equal divisions visibly unequal on a flat ellipse.
 */
export function ellipseLength(e: Ellipse, panels = 16): number {
  return lengthOver(e, e.startParam ?? 0, ellipseSweep(e), panels);
}

/** 5-point Gauss–Legendre nodes and weights on [−1, 1]. */
const GAUSS_NODES = [
  -0.906179845938664, -0.5384693101056831, 0, 0.5384693101056831, 0.906179845938664,
];
const GAUSS_WEIGHTS = [
  0.23692688505618908, 0.47862867049936647, 0.5688888888888889, 0.47862867049936647,
  0.23692688505618908,
];

/** Length of the curve from parameter `from`, over a parameter span. */
function lengthOver(e: Ellipse, from: number, span: number, panels = 16): number {
  if (span <= 0) return 0;
  const n = Math.max(1, panels);
  const h = span / n;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = from + i * h;
    for (let k = 0; k < GAUSS_NODES.length; k++) {
      const p = a + (h * (GAUSS_NODES[k] + 1)) / 2;
      total += (GAUSS_WEIGHTS[k] * h * length(ellipseDerivativeAt(e, p))) / 2;
    }
  }
  return total;
}

/**
 * The parameter at a given DISTANCE along the curve from the start.
 *
 * Newton on the arc-length function, whose derivative is exactly the parameter
 * speed — so a step costs one quadrature and one evaluation, and it converges in
 * a handful. DIVIDE and MEASURE (§5.10) both need it: stepping by equal PARAMETER
 * instead would bunch the points towards the ends of the MINOR axis, where the
 * curve moves slowest, which is the visible error a drafter would report as
 * "DIVIDE is wrong on ellipses".
 *
 * Clamped to the curve. A distance past the end has no parameter on an open arc,
 * and returning the end is the answer every caller wants — DIVIDE never asks,
 * and MEASURE stops when it would.
 */
export function paramAtDistance(e: Ellipse, distance: number): number {
  const start = e.startParam ?? 0;
  const sweep = ellipseSweep(e);
  const total = ellipseLength(e);
  if (total <= EPS) return start;
  const target = Math.max(0, Math.min(distance, total));

  // Newton alone is NOT enough, and the reason is specific: the step is
  // `error / speed`, and near the ends of the major axis of a flat ellipse the
  // speed is the MINOR radius. On a 1000:1 sliver that step is three orders of
  // magnitude too long, and the iteration walks off the curve and converges to
  // a parameter on another lap. Fuzzing 20,000 random ellipse-arcs found it in
  // 0.07% of cases — rare enough to ship, and wrong enough to matter when it
  // does, since DIVIDE would silently place a point somewhere else entirely.
  //
  // So: Newton SAFEGUARDED BY BISECTION. Arc length is strictly monotone in the
  // parameter, so `[lo, hi]` always brackets the root, and any Newton step that
  // leaves the bracket is replaced by a bisection.
  //
  // Worth being precise about which half does what: the BRACKET is what makes
  // the answer correct, and the Newton step is only what makes it fast. Break
  // the step — even reverse its sign — and every one of its proposals falls
  // outside the bracket, so the loop degenerates to pure bisection and still
  // converges. There is therefore no test that can distinguish a correct Newton
  // step from a broken one, and pretending otherwise would be a test that
  // asserts nothing.
  let lo = 0;
  let hi = sweep;
  let u = sweep * (target / total);
  for (let i = 0; i < 60; i++) {
    const err = lengthOver(e, start, u) - target;
    if (err > 0) hi = u;
    else lo = u;
    const speed = length(ellipseDerivativeAt(e, start + u));
    const next = speed > EPS ? u - err / speed : (lo + hi) / 2;
    const prev = u;
    u = next > lo && next < hi ? next : (lo + hi) / 2;
    if (Math.abs(u - prev) < 1e-14 * sweep) break;
  }
  return start + u;
}

/**
 * Flatten to a polyline within `tolerance` of the true curve.
 *
 * The subdivision count comes from the sagitta bound for a circular arc of the
 * LARGEST local radius of curvature (`a²/b` at the ends of the major axis),
 * which is the tightest uniform-parameter step that is safe everywhere. Uniform
 * in parameter rather than in arc length: the curvature and the parameter speed
 * vary together — parameter steps are naturally shortest where the curve turns
 * fastest — so the uniform-parameter subdivision is already adaptive in the
 * direction that matters.
 */
export function flattenEllipse(e: Ellipse, tolerance: Tolerance = 0.01): Point[] {
  const a = majorRadius(e);
  const b = minorRadius(e);
  const sweep = ellipseSweep(e);
  if (a <= EPS) return [e.center];

  // Sagitta of a chord subtending θ on a circle of radius R is R(1 − cos(θ/2)).
  const r = b > EPS ? (a * a) / b : a;
  // ⚠ Against `r`, the radius of curvature at the END OF THE MAJOR AXIS, which
  // is where the ellipse bends tightest — so a relative tolerance is sized by
  // the part of the curve that needs the most segments.
  // ⚠ The ratio directly, for the reason `tessellateArc` gives: multiplying by
  // `r` and dividing it back out does not round-trip exactly, and the whole
  // point of a relative tolerance is that the answer does not depend on size.
  const ratio =
    typeof tolerance === "number"
      ? Math.min(Math.max(tolerance, EPS), r) / r
      : tolerance.ofRadius;
  const step = 2 * Math.acos(Math.max(-1, Math.min(1, 1 - ratio)));
  const n = Math.max(8, Math.ceil(sweep / Math.max(step, 1e-4)));

  const start = e.startParam ?? 0;
  const out: Point[] = [];
  for (let i = 0; i <= n; i++) out.push(ellipsePointAt(e, start + (sweep * i) / n));
  return out;
}

/**
 * An ellipse through an affine transform (spec.md §6.3–6.5, §7.4).
 *
 * **The image of an ellipse under any affine map is an ellipse** — that is the
 * whole reason this can be a primitive rather than a flattened polyline, and it
 * is what makes a non-uniformly scaled block reference expressible (§7.4).
 *
 * The work is that `major` and the derived minor axis map to a pair of CONJUGATE
 * diameters, which are generally no longer perpendicular and so are not the new
 * ellipse's axes. Rytz's construction recovers them: writing the image as
 * `P(p) = u·cos p + v·sin p`, the axes are at the parameter where the radius is
 * stationary,
 *
 *   tan 2p₀ = 2(u·v) / (|u|² − |v|²)
 *
 * with `P(p₀)` and `P(p₀ + π/2)` the two semi-axis vectors. Flattening instead
 * would be lossy in the one place a drawing cannot afford it: a circle in a block
 * definition, scaled 2×1, must still be a curve you can snap a centre to.
 *
 * **A MIRRORING transform swaps the endpoints**, because a reflection reverses
 * the parameter direction and the CCW convention above is not optional — every
 * consumer assumes it.
 */
export function transformEllipse(e: Ellipse, m: Mat): Ellipse {
  const linear = (p: Point): Point => pt(p.x * m.a + p.y * m.c, p.x * m.b + p.y * m.d);
  const center = pt(
    e.center.x * m.a + e.center.y * m.c + m.e,
    e.center.x * m.b + e.center.y * m.d + m.f,
  );

  const u = linear(e.major);
  const v = linear(pt(-e.major.y * e.ratio, e.major.x * e.ratio));

  // Degenerate image (a singular transform): collapse to a zero-extent ellipse
  // rather than producing NaN axes downstream.
  const uu = dot(u, u);
  const vv = dot(v, v);
  if (uu + vv <= EPS * EPS) return { center, major: pt(0, 0), ratio: 1 };

  const p0 = 0.5 * Math.atan2(2 * dot(u, v), uu - vv);
  const axis1 = add(scale(u, Math.cos(p0)), scale(v, Math.sin(p0)));
  const axis2 = add(scale(u, Math.cos(p0 + Math.PI / 2)), scale(v, Math.sin(p0 + Math.PI / 2)));

  // `axis1` is ALWAYS the major, not merely usually. |P(p)|² is
  // (|u|²+|v|²)/2 + ((|u|²−|v|²)/2)·cos 2p + (u·v)·sin 2p, and substituting the
  // `atan2` above gives (|u|²+|v|²)/2 + R/2 with R = hypot(|u|²−|v|², 2u·v) ≥ 0 —
  // the MAXIMUM branch of the stationary pair, by construction. So there is no
  // longer/shorter test here: writing one would be a branch nothing can enter,
  // and §5.6's "the axes must be sorted on commit" is satisfied by the algebra.
  const majorLen = length(axis1);
  const minorLen = length(axis2);
  const out: Ellipse = {
    center,
    major: axis1,
    ratio: majorLen > EPS ? minorLen / majorLen : 1,
  };

  if (isFullEllipse(e)) return out;

  // Map the ENDPOINTS through and read their parameters off the new ellipse.
  // Re-deriving them from p0 would mean tracking which of the two axes won and
  // whether the frame flipped; the endpoints already know.
  const s = paramOfPoint(out, applyPoint(m, ellipseStart(e)));
  const t = paramOfPoint(out, applyPoint(m, ellipseEnd(e)));
  const mirrored = m.a * m.d - m.b * m.c < 0;
  out.startParam = mirrored ? t : s;
  out.endParam = mirrored ? s : t;
  return out;
}

const applyPoint = (m: Mat, p: Point): Point =>
  pt(p.x * m.a + p.y * m.c + m.e, p.x * m.b + p.y * m.d + m.f);
