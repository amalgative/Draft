import {
  arcOf,
  ellipseOf,
  splineOf,
  type Entity,
  type PolylineEntity,
  splinePolyline,
  type FitPointSpline,
} from "../scene/entity";
import { arcSweep, bulgeToArc, pointAtAngle } from "./arc";
import {
  ellipseDerivativeAt,
  ellipseLength,
  ellipsePointAt,
  isFullEllipse,
  paramAtDistance,
} from "./ellipse";
import {
  cubicAt,
  cubicDerivativeAt,
  cubicLength,
  splineSpans,
  splitCubic,
  type Cubic,
} from "./spline";
import { angleTo, dist, EPS, isZero, pt, type Point } from "./vec";

/**
 * Walking a curve BY LENGTH — what DIVIDE and MEASURE are (spec.md §5.10).
 *
 * §5.10 asks for "equal intervals along its true length" and says, in as many
 * words, "true arc length, not chord length". That is the whole of this module:
 * every curve in §5 reduced to a list of SPANS that can each answer "where am I
 * `d` units in, and which way am I pointing?", and a walker over that list.
 *
 * **A station carries a TANGENT as well as a point**, and that is not padding:
 * §5.10's other half is that both commands "offer inserting a **block** instead
 * of a point, rotated to the curve tangent at each position". A point ignores
 * the angle; a block reference is the reason it is computed.
 *
 * **The tangent is the direction of TRAVEL, not the curve's own sense.** DIVIDE
 * always walks forward, so the two coincide; MEASURE takes its direction from
 * the pick (§5.10), so a run measured from the far end has every block turned
 * about. That is the correct answer rather than an accident — the drafter chose
 * which end to start from, and a row of symbols marching backwards along their
 * own run would be the surprise.
 *
 * Exact where a closed form exists — line, arc, circle, and every span of a
 * polyline including its bulges. Quadrature and then INVERSION BY BISECTION
 * where one does not: an ellipse and a spline are integrated, and a length is
 * turned back into a parameter by a root find rather than by interpolation.
 * Interpolating parameter against length puts every station of a flat ellipse
 * visibly in the wrong place, which is the error a drafter reports as "DIVIDE is
 * wrong on ellipses" — `ellipse.ts`'s `paramAtDistance` was written for this
 * caller before it existed and says so.
 */

/** A position along a curve, and which way the walk is pointing there. */
export interface Station {
  /** Where the point (or the block's insertion point) goes, in the curve's own plane. */
  point: Point;
  /** Direction of travel here, radians CCW from +X. */
  angle: number;
}

/**
 * One piece of a curve, parameterised by DISTANCE from its own start.
 *
 * The whole module is built on this and nothing else: reduce an entity to spans
 * once, and DIVIDE, MEASURE and the length query are all the same walk. Adding
 * a curve type means adding a span builder, not a case in three algorithms.
 */
export interface Span {
  readonly length: number;
  at(d: number): Station;
}

function straightSpan(a: Point, b: Point): Span | null {
  const len = dist(a, b);
  if (len <= EPS) return null;
  const angle = angleTo(a, b);
  const ux = (b.x - a.x) / len;
  const uy = (b.y - a.y) / len;
  return {
    length: len,
    at: (d) => ({ point: pt(a.x + ux * d, a.y + uy * d), angle }),
  };
}

/**
 * An arc span given the angle it STARTS at and the SIGNED sweep it travels.
 *
 * Signed, and stated in terms of travel rather than of storage, because that is
 * the one thing a polyline bulge gets wrong if it is not. See `polylineSpans`.
 */
function arcSpan(center: Point, radius: number, from: number, sweep: number): Span | null {
  const len = Math.abs(sweep) * radius;
  if (len <= EPS) return null;
  const dir = sweep >= 0 ? 1 : -1;
  return {
    length: len,
    at: (d) => {
      const a = from + (dir * d) / radius;
      return { point: pointAtAngle(center, radius, a), angle: a + (dir * Math.PI) / 2 };
    },
  };
}

/** A whole ellipse or elliptical arc, walked by `ellipse.ts`'s own inversion. */
function ellipseSpan(e: ReturnType<typeof ellipseOf>): Span | null {
  const len = ellipseLength(e);
  if (len <= EPS) return null;
  return {
    length: len,
    at: (d) => {
      const p = paramAtDistance(e, d);
      const v = ellipseDerivativeAt(e, p);
      return { point: ellipsePointAt(e, p), angle: Math.atan2(v.y, v.x) };
    },
  };
}

/**
 * One cubic span of a spline.
 *
 * The parameter at a distance comes from BISECTION on the span's own partial
 * length, the arrangement `splineMidpoint` already uses: a cubic's speed varies
 * along it, so a proportional guess is not the answer. Bisection rather than
 * Newton because the span is short and 40 halvings is exact to double precision
 * — the safeguarding argument `paramAtDistance` documents applies to a whole
 * ellipse, where the speed can vary by three orders of magnitude, and not here.
 */
function cubicSpan(c: Cubic): Span | null {
  const len = cubicLength(c);
  if (len <= EPS) return null;
  return {
    length: len,
    at: (d) => {
      let lo = 0;
      let hi = 1;
      for (let k = 0; k < 40; k++) {
        const t = (lo + hi) / 2;
        const [left] = splitCubic(c, t);
        if (cubicLength(left) < d) lo = t;
        else hi = t;
      }
      const t = (lo + hi) / 2;
      const v = cubicDerivativeAt(c, t);
      return { point: cubicAt(c, t), angle: Math.atan2(v.y, v.x) };
    },
  };
}

/**
 * A polyline's spans, in traversal order.
 *
 * ⚠ **A NEGATIVE bulge is stored as the CCW arc from `b` to `a`** — that is
 * `bulgeToArc`'s own contract, and it is the trap this function exists to
 * absorb. Walking the span forward therefore means walking that stored arc
 * BACKWARD, and taking `startAngle` as the place to begin puts every station on
 * a clockwise span in mirror order.
 *
 * So the direction is taken from the BULGE rather than from the arc: the sweep
 * is `4·atan(bulge)`, which already carries the sign, and the traversal always
 * begins at `a`. Only the centre and the radius are read back off `bulgeToArc`,
 * and both are independent of which way round the arc was stored.
 */
function polylineSpans(e: PolylineEntity): Span[] {
  const v = e.vertices;
  const spans: Span[] = [];
  const last = e.closed ? v.length : v.length - 1;
  for (let i = 0; i < last; i++) {
    const a = v[i];
    const b = v[(i + 1) % v.length];
    const bulge = a.bulge;
    if (isZero(bulge)) {
      const s = straightSpan(a, b);
      if (s) spans.push(s);
      continue;
    }
    const arc = bulgeToArc(a, b, bulge);
    if (!arc) continue;
    const s = arcSpan(arc.center, arc.radius, angleTo(arc.center, a), 4 * Math.atan(bulge));
    if (s) spans.push(s);
  }
  return spans;
}

/**
 * The spans of anything §5.10 can divide, or null when the entity is not a
 * curve with a length.
 *
 * Null rather than an empty list, and the two mean different things: an XLINE is
 * refused because it is infinite, a zero-length polyline gives no spans and is
 * refused for having nothing to walk. Both stop the command, with different
 * sentences.
 */
function curveSpans(e: Entity): Span[] | null {
  switch (e.type) {
    case "line": {
      const s = straightSpan(e.a, e.b);
      return s ? [s] : [];
    }
    case "arc": {
      const a = arcOf(e);
      const s = arcSpan(a.center, a.radius, a.startAngle, arcSweep(a));
      return s ? [s] : [];
    }
    case "circle": {
      // A circle has no start, so one is chosen: angle zero, the point on the
      // +X side of the centre. Every quadrant snap and every bounds calculation
      // already treats that parameter as the origin, and a drafter dividing a
      // circle into six needs the six to be equal rather than to begin
      // somewhere in particular.
      const s = arcSpan(e.center, e.radius, 0, Math.PI * 2);
      return s ? [s] : [];
    }
    case "ellipse": {
      const s = ellipseSpan(ellipseOf(e));
      return s ? [s] : [];
    }
    case "spline": {
      const spans: Span[] = [];
      if (e.nurbs) {
        /**
         * ⚠ A control-vertex spline is walked as a fine POLYLINE rather than as
         * cubic spans, because a rational NURBS is not a polynomial cubic and
         * pretending otherwise is the very substitution §13.2 refuses. DIVIDE
         * and MEASURE want arc length, and a polyline within the sampling
         * tolerance gives it to within that tolerance — honestly approximate
         * rather than confidently wrong.
         */
        const pts = splinePolyline(e, 0);
        for (let i = 0; i + 1 < pts.length; i++) {
          const seg = straightSpan(pts[i], pts[i + 1]);
          if (seg) spans.push(seg);
        }
        return spans;
      }
      for (const c of splineSpans(splineOf(e as FitPointSpline))) {
        const s = cubicSpan(c);
        if (s) spans.push(s);
      }
      return spans;
    }
    case "polyline":
      return polylineSpans(e);
    default:
      return null;
  }
}

/** Is this a curve DIVIDE and MEASURE can walk at all? */
export const isDivisible = (e: Entity): boolean => curveSpans(e) !== null;

/**
 * Does the curve close on itself?
 *
 * DIVIDE and MEASURE both branch on this, and neither branch is cosmetic — see
 * `divideStations` and `measureStations`.
 */
export function isClosedCurve(e: Entity): boolean {
  switch (e.type) {
    case "circle":
      return true;
    case "ellipse":
      return isFullEllipse(ellipseOf(e));
    case "polyline":
    case "spline":
      return e.closed;
    default:
      return false;
  }
}

/** True length along the curve — §5.10's "true length", never a chord sum. */
export function curveLength(e: Entity): number | null {
  const spans = curveSpans(e);
  if (!spans) return null;
  return spans.reduce((n, s) => n + s.length, 0);
}

/**
 * The station at a distance along the curve, measured from its start.
 *
 * Clamped to the curve, and wrapped for a closed one: a distance past the end of
 * a circle is a distance round it again, which is what makes MEASURE from an
 * arbitrary origin one loop rather than two cases.
 */
export function stationAt(e: Entity, distance: number): Station | null {
  const spans = curveSpans(e);
  if (!spans || !spans.length) return null;
  const total = spans.reduce((n, s) => n + s.length, 0);
  if (total <= EPS) return null;

  let d = distance;
  if (isClosedCurve(e)) {
    d -= Math.floor(d / total) * total;
  } else {
    d = Math.max(0, Math.min(d, total));
  }

  for (const s of spans) {
    if (d <= s.length) return s.at(d);
    d -= s.length;
  }
  return spans[spans.length - 1].at(spans[spans.length - 1].length);
}

/**
 * The distance along the curve of the point on it nearest `p`.
 *
 * MEASURE needs it on a CLOSED curve, where §5.10's "the end nearest the pick"
 * names nothing — see `measureStations`. Found by sampling each span and then
 * refining, which is enough for the job: the answer chooses where a run of
 * markers begins, and being a thousandth of a span out moves the whole run by
 * that much rather than misplacing any one of them.
 */
/**
 * ⚠ **Checked as a sibling of §6.7's uniform-scan defect, and it is clean.**
 *
 * `offsetCurve`'s curvature scan was found on 2026-09-04 stepping over features
 * narrower than its 1/512 step, understating peak curvature on 119 of 126 real
 * splines. This function has the same SHAPE — 65 uniform samples per span, then
 * a bracket of one sixty-fourth of the curve either side — and it feeds §6.13's
 * BREAK, where landing on the wrong local minimum would cut the curve somewhere
 * the drafter did not pick.
 *
 * Measured against a known-answer oracle rather than reasoned about: take a point
 * AT a station and require the search to return that station. Over `basement_v1`'s
 * 1,753 real splines at seven fractions each — **12,271 stations, worst error
 * 7.06e-10 of curve length, 7.6e-9 drawing units, none off by more than 0.1%.**
 *
 * Recorded so the sweep is not redone. The difference from `regularity` is that
 * this samples by ARC LENGTH per span rather than by parameter over the whole
 * curve, so a short knot span is not a short sampling interval here.
 */
export function distanceAlongTo(e: Entity, p: Point): number | null {
  const spans = curveSpans(e);
  if (!spans || !spans.length) return null;

  let best = 0;
  let bestD = Infinity;
  let base = 0;
  for (const s of spans) {
    const steps = 64;
    for (let i = 0; i <= steps; i++) {
      const d = (s.length * i) / steps;
      const q = s.at(d).point;
      const gap = dist(q, p);
      if (gap < bestD) {
        bestD = gap;
        best = base + d;
      }
    }
    base += s.length;
  }

  // Refine by golden-section-free bisection on the neighbourhood found above.
  const total = base;
  let lo = best - total / 64;
  let hi = best + total / 64;
  for (let k = 0; k < 40; k++) {
    const a = lo + (hi - lo) / 3;
    const b = hi - (hi - lo) / 3;
    const sa = stationAt(e, a);
    const sb = stationAt(e, b);
    if (!sa || !sb) break;
    if (dist(sa.point, p) < dist(sb.point, p)) hi = b;
    else lo = a;
  }
  const mid = (lo + hi) / 2;
  if (isClosedCurve(e)) return mid - Math.floor(mid / total) * total;
  return Math.max(0, Math.min(mid, total));
}

/**
 * DIVIDE's stations (spec.md §5.10).
 *
 * **N−1 on an open curve, and the ends are deliberately not marked**: a drafter
 * dividing a fence line into five bays wants four posts BETWEEN the two ends
 * they already have, and a point sitting on an existing endpoint is a marker
 * that marks nothing.
 *
 * **N on a CLOSED one**, which is the same rule and not an exception to it. A
 * closed curve has no ends to leave alone, and N−1 points on it would not be at
 * equal intervals in any sense: on a circle they leave one arc of double
 * length, which is precisely the thing "equal intervals" refuses. The count is
 * a consequence of the interval, not the other way round.
 */
export function divideStations(e: Entity, n: number): Station[] | null {
  const total = curveLength(e);
  if (total === null) return null;
  if (total <= EPS) return [];
  if (!Number.isInteger(n) || n < 2) return [];

  const step = total / n;
  const closed = isClosedCurve(e);
  const out: Station[] = [];
  for (let i = closed ? 0 : 1; i < n; i++) {
    const s = stationAt(e, i * step);
    if (s) out.push(s);
  }
  return out;
}

/**
 * MEASURE's stations (spec.md §5.10): one every `step` units.
 *
 * **The direction comes from the PICK**, which is the only thing distinguishing
 * MEASURE from DIVIDE on a symmetric curve — so the caller passes the clicked
 * point and not just the entity. On an OPEN curve the pick chooses which of the
 * two ends to start from; on a CLOSED one there is no end to be nearest, so the
 * pick chooses the ORIGIN instead and the walk runs the curve's own way. That is
 * the same input answering the same question — "where does this run begin?" —
 * in the only terms each curve has.
 *
 * **The start is marked exactly when it is not already a vertex**, which is one
 * rule and reads as two: an open curve's first marker is a full `step` in,
 * because a marker on an existing endpoint marks nothing, while a closed curve's
 * run begins AT the pick, because nothing is there yet. The far end is never
 * marked either way — MEASURE 5 on a line of 20 gives three points, not four.
 */
export function measureStations(e: Entity, step: number, pick: Point): Station[] | null {
  const total = curveLength(e);
  if (total === null) return null;
  if (total <= EPS || !(step > EPS)) return [];

  const out: Station[] = [];

  if (isClosedCurve(e)) {
    const origin = distanceAlongTo(e, pick) ?? 0;
    for (let k = 0; k * step < total - EPS; k++) {
      const s = stationAt(e, origin + k * step);
      if (s) out.push(s);
    }
    return out;
  }

  // Which end is nearest the pick? The distance ALONG the curve to the pick,
  // against half its length — a straight-line comparison against the two
  // endpoints gets a hooked polyline wrong, because the far end of a curve that
  // doubles back can be the nearer one in space.
  const along = distanceAlongTo(e, pick) ?? 0;
  const reversed = along > total / 2;
  for (let k = 1; k * step < total - EPS; k++) {
    const d = k * step;
    const s = stationAt(e, reversed ? total - d : d);
    if (!s) continue;
    // Reversed, the direction of TRAVEL is the curve's tangent turned about —
    // see the module note. A row of blocks marching backwards along the run the
    // drafter started would be the surprise, not this.
    out.push(reversed ? { point: s.point, angle: s.angle + Math.PI } : s);
  }
  return out;
}
