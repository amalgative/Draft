import { t } from "../../i18n/t";
import { lineLine } from "./intersect";
import {
  closestOnCubic,
  cubicAt,
  splineSpans,
  type Cubic,
  type Spline,
} from "./spline";
import type { Curve } from "./curveIntersect";
import {
  add,
  cross,
  dist,
  EPS,
  length,
  normalize,
  perp,
  scale,
  sub,
  type Point,
} from "./vec";

/**
 * Offsetting a curve that has no offset of its own KIND (spec.md §6.7, and the
 * refusals recorded in §5.6 and §5.8).
 *
 * **The offset of an ellipse is not an ellipse and the offset of a cubic is not
 * a cubic.** Both are algebraic curves of much higher degree — a conic's offset
 * is degree 8 — so an exact result is not expressible in any entity Draft has,
 * and both commands refused for that reason. What was missing was something to
 * approximate the offset WITH, and §5.8's spline is now that thing: a C² curve
 * through points a drafter can see, which is what every other CAD produces here.
 * Emitting a polyline instead would look identical and would silently downgrade
 * a smooth curve to a tessellation.
 *
 * **The approximation is the easy half.** The offset point at a parameter is
 * exact — the curve's own point plus the offset along its normal — so the only
 * question is where to put them and how many are needed. The second is answered
 * by measuring: fit, check the middle of every span against the TRUE offset, and
 * DOUBLE the count while anything is out of tolerance. The error falls as the
 * fourth power of the spacing, so this converges in a handful of rounds.
 *
 * **The first is answered by equal ARC LENGTH, and the reason is a property of
 * the entity being fitted.** §5.8's spline is a UNIFORM-knot interpolating
 * cubic: the solve gives every span the same parameter step whatever the points
 * are, so uneven spacing makes the curve between them worse. Subdividing only
 * the spans that fail — the obvious adaptive scheme, and what this did first —
 * therefore FIGHTS ITSELF: measured on a 10 × 5 ellipse it went 9.3e-2 at 8
 * points to 1.6e-2 at 16 and then back UP to 2.0e-2 at 28, because each local
 * bisection left a 2:1 step next to its neighbour. It converged eventually, at
 * 120 points, where 32 evenly spaced ones do better. Spacing the points evenly
 * along the offset instead keeps every span's step matched to its chord, which
 * is the assumption the solve makes.
 *
 * **The hard half is knowing when there is no offset at all**, and that is what
 * makes this a piece of work rather than a loop. An offset curve degenerates
 * wherever the source bends tighter than the offset distance — the offsets of
 * neighbouring points cross, and the result folds back through a cusp into a
 * loop. Sampled naively the fold is invisible: every sample point is still on
 * the true offset, and the spline through them draws a plausible ribbon with a
 * knot in it. That is precisely the "broken geometry" §6.7 forbids emitting, so
 * it is detected and REFUSED, with the largest distance that would have worked.
 *
 * Two separate failures, because they have separate causes:
 *
 * - **Local**, from curvature: `Q' = (1 − mκ)·P'`, so the offset stops moving
 *   when `mκ = 1` and reverses beyond it. Found analytically from the curvature,
 *   which is exact and cheap — and which is why `Curve` gained a second
 *   derivative.
 * - **Global**, from the curve coming back near itself: a U bent no tighter than
 *   the offset distance anywhere still crosses its own offset if its two arms are
 *   closer together than twice that distance. No local test can see it, so the
 *   result is checked for self-crossings before it is handed back.
 */

/** Spans beyond which refinement stops, whatever the measured error. */
const MAX_SPANS = 256;
/** Spans the first fit is built from, before any refinement. */
const SEED_SPANS = 8;
/** Panels in the arc-length table the sample positions are inverted out of. */
const LENGTH_PANELS = 2048;
/** Samples in the curvature scan that brackets the worst point. */
const SCAN_SAMPLES = 512;
/** Chords per span in the self-crossing test — see `selfIntersects`. */
const CROSS_SAMPLES_PER_SPAN = 4;

export type OffsetCurveResult =
  | {
      ok: true;
      spline: Spline;
      /**
       * How far this fit may sit from the TRUE offset, in drawing units.
       *
       * ⚠⚠ **Returned rather than recomputed by the caller.** It is
       * `size * 1e-4` unless the caller supplied one, and a second site deriving
       * the same figure would be two definitions of one number, free to drift
       * the moment either changes. **The value a drafter is told has to be the
       * value the fit was actually held to.**
       */
      tolerance: number;
    }
  | { ok: false; reason: string };

/**
 * Signed curvature at `u` — positive where the curve turns toward its LEFT,
 * which is the same side the offset's sign is measured on.
 */
export function curvatureAt(c: Curve, u: number): number {
  const d1 = c.deriv(u);
  const speed = length(d1);
  if (speed < EPS) return 0;
  return cross(d1, c.deriv2(u)) / (speed * speed * speed);
}

/** The offset point at `u`: `m` along the left normal, signed. */
function offsetAt(c: Curve, u: number, m: number): Point {
  const tangent = normalize(c.deriv(u));
  // A stationary point has no normal to offset along. `regularity` refuses the
  // whole curve for this, so reaching here means the caller ignored it.
  if (!tangent) return c.at(u);
  return add(c.at(u), scale(perp(tangent), m));
}

/**
 * The worst point on the curve for an offset of `m`, refined.
 *
 * `f(u) = 1 − m·κ(u)` is the factor the offset's speed is scaled by: positive
 * everywhere and the offset is a well-formed curve; zero and it has a cusp;
 * negative and it has folded back on itself between two cusps.
 *
 * A dense scan brackets the minimum and a ternary search inside that bracket
 * lands on it. The scan alone is not enough: it can report `f` comfortably
 * positive at every sample while the true minimum between two of them is
 * negative, which is exactly the case that would emit a knotted curve.
 */
function regularity(c: Curve, m: number, closed: boolean): { f: number; curvature: number } {
  const f = (u: number) => 1 - m * curvatureAt(c, u);
  const wrap = (u: number) => (closed ? ((u % 1) + 1) % 1 : Math.max(0, Math.min(1, u)));

  let bestU = 0;
  let bestF = Infinity;
  const consider = (u: number) => {
    const v = f(u);
    if (v < bestF) {
      bestF = v;
      bestU = u;
    }
  };
  const count = closed ? SCAN_SAMPLES : SCAN_SAMPLES + 1;
  for (let i = 0; i < count; i++) consider(i / SCAN_SAMPLES);

  /**
   * ⚠⚠ **AND wherever the curve says its structure changes**, because a uniform
   * scan cannot see a feature narrower than its step.
   *
   * Measured on `basement_v1`, 1,753 real splines: **126 have an end knot span
   * narrower than 1/512**, the narrowest 7.26e-5 — twenty-seven times finer than
   * this scan. On 119 of those 126 a dense sweep inside the end spans found MORE
   * curvature than the scan did, the worst by 20.6% (3.43 against 4.14).
   *
   * That understatement is not cosmetic. `regularity` refuses when the minimum of
   * `1 - m·k` is not positive, so a peak curvature read 20% low ACCEPTS offset
   * distances up to 1/3.43 where the true limit is 1/4.14 — and every distance
   * between them produces a self-intersecting offset that nothing reports.
   *
   * ⚠ The ternary refinement below cannot recover it: it brackets one scan step
   * either side of the best SAMPLE, and if no sample landed near the peak, the
   * bracket does not contain it.
   *
   * ⚠ Sampling INSIDE each break as well as at it. The second derivative at a
   * clamped end is tiny and rises steeply just inside — the geometry-kernel
   * session computed that curve's exact endpoint |C''| as 1.53e-6 in rational
   * arithmetic, against 2.29e-4 half a span in, a factor of 150. The value AT a
   * break is not representative of the span it opens.
   */
  const breaks = c.breaks;
  if (breaks?.length) {
    let prev = 0;
    for (const b of breaks) {
      consider(b);
      consider(wrap(prev + (b - prev) / 2));
      prev = b;
    }
    consider(wrap(prev + (1 - prev) / 2));
  }

  // Ternary search over the bracket either side of the best sample. `f` is
  // smooth and has one minimum inside a bracket this narrow.
  let lo = bestU - 1 / SCAN_SAMPLES;
  let hi = bestU + 1 / SCAN_SAMPLES;
  for (let i = 0; i < 60; i++) {
    const a = lo + (hi - lo) / 3;
    const b = hi - (hi - lo) / 3;
    if (f(wrap(a)) < f(wrap(b))) hi = b;
    else lo = a;
  }
  const u = wrap((lo + hi) / 2);
  const at = f(u);
  return at < bestF
    ? { f: at, curvature: curvatureAt(c, u) }
    : { f: bestF, curvature: curvatureAt(c, bestU) };
}

/** Build the interpolating spline through the offset points at `us`. */
function fit(c: Curve, us: number[], m: number, closed: boolean): Spline {
  const points = us.map((u) => offsetAt(c, u, m));
  if (closed) return { points, closed: true };
  // The ends are PINNED to the true offset's own direction, which is the
  // source's: an offset is parallel, so it leaves and arrives at the same
  // bearing. The natural end condition would instead assume zero curvature
  // there and bend the last span away from the curve it is approximating.
  const tangent = (u: number) => {
    const d = normalize(c.deriv(u));
    return d ? Math.atan2(d.y, d.x) : undefined;
  };
  const startTangent = tangent(0);
  const endTangent = tangent(1);
  return {
    points,
    closed: false,
    ...(startTangent === undefined ? {} : { startTangent }),
    ...(endTangent === undefined ? {} : { endTangent }),
  };
}

/**
 * Where to put `n` spans' worth of points: equally spaced along the OFFSET's own
 * arc length.
 *
 * The offset's speed is the source's scaled by `1 − mκ` — the same factor the
 * regularity test is built on, and the reason this needs no second curve to
 * measure. Integrated by the midpoint rule and inverted by interpolating inside
 * the panel the target falls in; snapping to the panel boundary instead caps the
 * accuracy of the whole fit at the panel width, which showed up as a fit that
 * stopped improving past 32 points however many more were added.
 */
function samplesByArcLength(c: Curve, m: number, closed: boolean, n: number): number[] {
  const cumulative = new Float64Array(LENGTH_PANELS + 1);
  for (let i = 1; i <= LENGTH_PANELS; i++) {
    const u = (i - 0.5) / LENGTH_PANELS;
    const speed = length(c.deriv(u)) * (1 - m * curvatureAt(c, u));
    cumulative[i] = cumulative[i - 1] + Math.abs(speed) / LENGTH_PANELS;
  }
  const total = cumulative[LENGTH_PANELS];
  const us: number[] = [];
  const count = closed ? n : n + 1;
  let k = 0;
  for (let i = 0; i < count; i++) {
    const target = (total * i) / n;
    while (k < LENGTH_PANELS - 1 && cumulative[k + 1] < target) k++;
    const span = cumulative[k + 1] - cumulative[k];
    const frac = span > 0 ? (target - cumulative[k]) / span : 0;
    us.push(Math.min(1, (k + frac) / LENGTH_PANELS));
  }
  // A GUARD, not a correction: the inversion above already lands on 0 and on 1
  // exactly, because the first target is 0 and the last is the whole length. It
  // is pinned anyway because the ends are the one place "almost" is visible — an
  // open offset that stopped a rounding error short of its source's end would
  // leave a gap at exactly the point a drafter snaps to.
  if (!closed) us[us.length - 1] = 1;
  us[0] = 0;
  return us;
}

/** How far the fitted spline strays from the true offset at one span's middle. */
const spanError = (span: Cubic, q: Point): number => dist(q, closestOnCubic(span, q).point);

/**
 * Does the curve cross itself?
 *
 * Sampled at a fixed few chords per span rather than adaptively, because the
 * crossings this looks for are LARGE-scale by construction: a loop small enough
 * to slip between these chords is one the curvature test has already refused.
 * The cost matters — this runs on every pointer move while the offset previews.
 */
function selfIntersects(s: Spline): boolean {
  const spans = splineSpans(s);
  if (spans.length < 2) return false;
  const poly: Point[] = [];
  for (const span of spans) {
    for (let k = 0; k < CROSS_SAMPLES_PER_SPAN; k++) {
      poly.push(cubicAt(span, k / CROSS_SAMPLES_PER_SPAN));
    }
  }
  if (!s.closed) poly.push(spans[spans.length - 1].p3);

  const n = poly.length;
  const segments = s.closed ? n : n - 1;
  for (let i = 0; i < segments; i++) {
    for (let j = i + 2; j < segments; j++) {
      // Adjacent chords share an endpoint, and on a closed curve the first and
      // last are adjacent too. Neither is a crossing.
      if (s.closed && i === 0 && j === segments - 1) continue;
      if (lineLine(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n], true, true)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * A distance for a message, at six significant figures.
 *
 * NOT a fixed number of decimals: storage is unit-agnostic (plan.md §3.1), so
 * the same limit is 2.5 in one drawing and 0.0025 in another, and four decimals
 * reports the second as zero — a refusal that tells the drafter the largest
 * usable offset is nothing at all.
 */
const num = (v: number): string => String(Number(v.toPrecision(6)));

/**
 * A length that scales with the curve, for a tolerance that is unit-agnostic.
 *
 * ⚠ 33 uniform samples, which is the same shape as the curvature scan above and
 * was checked when that one was fixed. It errs in the SAFE direction: a curve
 * that bulges between samples has its size understated, which makes the derived
 * tolerance finer rather than coarser. Left alone deliberately — a bound that is
 * too tight costs time, and one that is too loose costs accuracy.
 */
function curveSize(c: Curve): number {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i <= 32; i++) {
    const p = c.at(i / 32);
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return Math.hypot(maxX - minX, maxY - minY);
}

/**
 * Offset `c` by `m` along its left normal (negative is the right), as a spline.
 *
 * `m` is SIGNED because the caller has already decided the side from the pick
 * point, and because the curvature test needs the sign: offsetting a curve away
 * from its centre of curvature never degenerates however far it goes, while
 * offsetting toward it always does eventually.
 */
export function offsetCurveAsSpline(
  c: Curve,
  m: number,
  closed: boolean,
  tolerance?: number,
): OffsetCurveResult {
  if (!Number.isFinite(m) || Math.abs(m) < EPS) {
    return { ok: false, reason: t("offset.validate.distance") };
  }
  const size = curveSize(c);
  if (!(size > EPS)) return { ok: false, reason: t("offset.refuse.tooSmall") };
  // Relative, because storage is unit-agnostic (plan.md §3.1): the same drawing
  // in millimetres and in metres must approximate to the same shape.
  const tol = tolerance ?? size * 1e-4;

  const { f, curvature } = regularity(c, m, closed);
  if (f <= 0) {
    // The largest offset on this side that stays regular is one radius of
    // curvature at the tightest bend. Reporting it turns a refusal into a
    // usable answer — the drafter retypes a distance rather than guessing why.
    const limit = Math.abs(curvature) > EPS ? 1 / Math.abs(curvature) : 0;
    return {
      ok: false,
      reason: t("offset.refuse.selfCross", { radius: num(Math.abs(m)), limit: num(limit) }),
    };
  }

  // Double until it fits, keeping the spacing even. A closed curve's parameters
  // stop short of 1, since u = 1 is u = 0 again and a duplicated point would
  // give the C² solve a zero-length span to divide by.
  let us = samplesByArcLength(c, m, closed, SEED_SPANS);
  let spline = fit(c, us, m, closed);
  for (let spans = SEED_SPANS * 2; spans <= MAX_SPANS; spans *= 2) {
    const built = splineSpans(spline);
    if (!built.length) break;
    let worst = 0;
    for (let i = 0; i < built.length; i++) {
      const a = us[i];
      const b = i + 1 < us.length ? us[i + 1] : 1;
      worst = Math.max(worst, spanError(built[i], offsetAt(c, (a + b) / 2, m)));
      if (worst > tol) break;
    }
    if (worst <= tol) break;
    us = samplesByArcLength(c, m, closed, spans);
    spline = fit(c, us, m, closed);
  }

  if (selfIntersects(spline)) {
    // Nothing local is wrong here — every point is at the right distance — so
    // there is no radius to quote. What is wrong is that the curve is closer to
    // itself elsewhere than twice the offset.
    return {
      ok: false,
      reason:
        t("offset.refuse.selfCrossDoubleBack"),
    };
  }
  return { ok: true, spline, tolerance: tol };
}

/**
 * The nearest point on a curve, generically — used to decide which SIDE a pick
 * is on and, in Through mode, how far away it is.
 *
 * The exact solvers in `ellipse.ts` and `spline.ts` answer this for one type
 * each and return different things; one search over the shared `Curve` gives the
 * PARAMETER too, which is what the side test needs, and gives it the same way
 * for both.
 */
export function nearestOnCurve(
  c: Curve,
  p: Point,
  tolerance = 1e-3,
): { u: number; point: Point; distance: number } {
  const samples = c.samples(tolerance);
  let best = 0;
  let bestD = Infinity;
  samples.forEach((s, i) => {
    const d = dist(p, s.p);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  // Ternary search between the neighbouring samples. The distance function has
  // one minimum inside a bracket this narrow, which a global Newton would not
  // be able to assume — a cubic can have four feet.
  let lo = samples[Math.max(0, best - 1)]?.u ?? 0;
  let hi = samples[Math.min(samples.length - 1, best + 1)]?.u ?? 1;
  const at = (u: number) => dist(p, c.at(u));
  for (let i = 0; i < 60; i++) {
    const a = lo + (hi - lo) / 3;
    const b = hi - (hi - lo) / 3;
    if (at(a) < at(b)) hi = b;
    else lo = a;
  }
  const u = (lo + hi) / 2;
  return { u, point: c.at(u), distance: at(u) };
}

/**
 * Which side of the curve `p` falls on: +1 left of travel, −1 right, 0 on it.
 *
 * Decided at the NEAREST point rather than at an end or a midpoint, so a pick
 * inside a curve that wraps around it gets the answer it looks like it should.
 */
export function sideOfCurve(c: Curve, p: Point): -1 | 0 | 1 {
  const near = nearestOnCurve(c, p);
  const tangent = normalize(c.deriv(near.u));
  if (!tangent) return 0;
  const r = sub(p, near.point);
  const s = cross(tangent, r);
  // Scale-relative: the pick is "on" the curve when its offset from it is
  // negligible against the curve itself, not against a fixed epsilon.
  const size = Math.max(curveSize(c), EPS);
  if (Math.abs(s) <= EPS * size) return 0;
  return s > 0 ? 1 : -1;
}
