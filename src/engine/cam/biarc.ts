import { cubicAt, cubicDerivativeAt, splineSpans } from "../geometry/spline";
import { bsplinePointAt, bsplineDeriv, bsplineRefusal, domainOf, type BSpline } from "../geometry/bspline";
import { ellipseDerivativeAt, ellipsePointAt, ellipseSweep, isFullEllipse } from "../geometry/ellipse";
import type { Point } from "../geometry/vec";
import {
  bsplineOf,
  ellipseOf,
  splineOf,
  type EllipseEntity,
  type FitPointSpline,
  type PolyVertex,
  type SplineEntity,
} from "../scene/entity";

/**
 * CAM slice S5 — ELLIPSES AND SPLINES AS ARCS (`docs/internal/CAM_SCOPE.md` §3), by BIARC
 * fitting within a stated tolerance.
 *
 * A laser's controller moves in lines and arcs. An ellipse or a spline sent to it
 * as straight facets is cut as facets; the same curve sent as ARCS that meet
 * tangent to tangent is cut smooth — and S6's kerf offsets an arc exactly, as a
 * concentric arc, where it offsets facets as facets.
 *
 * ## The fit
 *
 * A BIARC is two arcs, tangent to each other where they meet, that leave one
 * point along one direction and arrive at another along another. Given the
 * curve's two ends and its TANGENTS there, a biarc always exists; this module
 * uses the one with equal tangent lengths (`biarc`), the usual choice.
 *
 * The curve is cut into intervals — an ellipse into quarter-turns, a fit-point
 * spline into its cubic spans, a NURBS into its knot spans — and each interval
 * is fitted with one biarc. **The biarc's deviation from the curve is MEASURED**
 * (`deviationOf`, at `SAMPLES` points strictly inside the interval); if it is
 * more than half the tolerance, the interval is halved and each half fitted
 * again. Every interval end is a point ON the curve with the curve's own tangent,
 * shared by the biarcs either side, so **consecutive arcs meet tangent to
 * tangent** — at a biarc's own joint by construction, and at every halving
 * because both sides were handed the same direction there.
 *
 * ⚠ **Where the curve itself has a corner** — a NURBS with a knot of full
 * multiplicity — each side takes its OWN tangent: the arcs meet at the same
 * corner the curve has (real spline 13's 0.0097 rad is kept to 1e-5). Where the
 * curve is smooth the two sides agree to rounding, which the proof measures.
 *
 * ⚠⚠ **Two rules were REMOVED because mutation showed they did nothing**
 * (2026-09-23): closing up tangents closer than 1e-6 rad at a joint, and
 * refusing any arc sweeping more than a quarter turn. Deleting either left every
 * proof test green, and a probe of 44 splines — hairpins, loops, backward end
 * tangents, random — found the quarter-turn limit changed no fit at all at this
 * tolerance, and at a tolerance 3000 × coarser changed 36 of them while every
 * fit it allowed still measured within 0.54 × the tolerance both ways. The
 * deviation measure is what keeps a fit honest; a second rule beside it that
 * never decides anything is a rule nobody can tell is right.
 *
 * ## The tolerance, and its unit
 *
 * **`FIT_RELATIVE` of the linework's bounding diagonal** — S1's `extent`, the
 * length its own two tolerances and S3's healing tolerance are all proportional
 * to. So the same part drawn in millimetres or in metres is fitted alike (the
 * repo rule: an absolute epsilon has a unit). The fitter ACCEPTS a biarc only at
 * half the tolerance, over `SAMPLES` points; `biarc.test.ts` then measures every
 * fit far more densely, both ways — curve to arcs and arcs to curve — and asserts
 * the measured maximum is within the WHOLE tolerance.
 */

/**
 * The fitting tolerance as a fraction of the linework's extent.
 *
 * ⚠⚠ **A judgement, stated with its reason.** 1e-5 of the extent is 7 µm on a
 * 600 × 400 mm sheet and 1.4 µm on a 100 × 100 mm part — under a laser's own
 * positioning repeatability (tens of µm, *INFERRED*, typical rather than this
 * drafter's machine), and ten times S1's `near`, at which S1 calls two lines the
 * same line. A biarc's error falls with the cube of its length, so halving this
 * costs about a quarter more arcs, not twice as many.
 */
export const FIT_RELATIVE = 1e-5;

/** Interior points at which a candidate biarc is measured against the curve. */
export const SAMPLES = 32;

/** A biarc is accepted at this fraction of the tolerance, measured at `SAMPLES` points. */
export const ACCEPT = 0.5;

/** Halvings of one starting interval before the fit gives up. */
const MAX_DEPTH = 30;

/** One arc (or straight span) of a fit: from `a` to `b`, `bulge` as a polyline's. */
export interface FitSpan {
  readonly a: Point;
  readonly b: Point;
  readonly bulge: number;
}

export interface CurveFit {
  /** In the curve's own direction; a closed curve's last span ends at the first's start. */
  readonly spans: readonly FitSpan[];
  readonly closed: boolean;
  /** The largest deviation MEASURED while fitting, in drawing units — at most `ACCEPT` × tolerance. */
  readonly deviation: number;
}

/** A curve over one interval: its point and its derivative. */
interface Piece {
  readonly t0: number;
  readonly t1: number;
  readonly at: (t: number) => Point;
  readonly d: (t: number) => Point;
}

/* ─────────────────────────────────────────────────────────── the curves */

/**
 * An ellipse or spline as parametric pieces, or null when it cannot be
 * evaluated (a malformed NURBS, fewer than two fit points).
 *
 * ⚠ The pieces run in the CURVE's own direction — an elliptical arc
 * anticlockwise in its parameter, a spline from its first point — which is also
 * the direction S1's piece has when it is not `reversed`.
 */
export function piecesOf(e: EllipseEntity | SplineEntity): { pieces: Piece[]; closed: boolean } | null {
  if (e.type === "ellipse") {
    const el = ellipseOf(e);
    const start = el.startParam ?? 0;
    const sweep = ellipseSweep(el);
    // Quarter turns at most: a biarc across more than that is rarely within any
    // useful tolerance, and starting there saves the halvings.
    const n = Math.max(1, Math.ceil(sweep / (Math.PI / 2) - 1e-9));
    const pieces: Piece[] = [];
    for (let i = 0; i < n; i++) {
      pieces.push({
        t0: start + (sweep * i) / n,
        t1: i === n - 1 ? start + sweep : start + (sweep * (i + 1)) / n,
        at: (t) => ellipsePointAt(el, t),
        d: (t) => ellipseDerivativeAt(el, t),
      });
    }
    return { pieces, closed: isFullEllipse(el) };
  }
  if (!e.nurbs) {
    if (e.points.length < 2) return null;
    const pieces = splineSpans(splineOf(e as FitPointSpline)).map(
      (c): Piece => ({ t0: 0, t1: 1, at: (t) => cubicAt(c, t), d: (t) => cubicDerivativeAt(c, t) }),
    );
    return pieces.length ? { pieces, closed: e.closed } : null;
  }
  const s: BSpline = bsplineOf(e.nurbs);
  if (bsplineRefusal(s)) return null;
  if (s.knots.length !== s.controls.length + s.degree + 1) return null;
  const [lo, hi] = domainOf(s);
  if (!(hi > lo)) return null;
  // One piece per non-empty knot span: inside one the curve is a single rational
  // polynomial, so a corner can only fall at a piece's end.
  const breaks = [...new Set(s.knots.filter((k) => k > lo && k < hi))].sort((a, b) => a - b);
  const ts = [lo, ...breaks, hi];
  const pieces: Piece[] = [];
  for (let i = 0; i + 1 < ts.length; i++) {
    const t0 = ts[i];
    const t1 = ts[i + 1];
    // ⚠ The derivative AT a knot is the right-hand span's. The piece's own end
    // takes it from just inside the piece, so a corner's two sides are each the
    // side they belong to.
    const inside = (t1 - t0) * 1e-9;
    pieces.push({
      t0,
      t1,
      at: (t) => bsplinePointAt(s, t),
      d: (t) => bsplineDeriv(s, t >= t1 ? t1 - inside : t),
    });
  }
  return { pieces, closed: e.closed };
}

/* ─────────────────────────────────────────────────────────── the biarc */

const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Point, b: Point): number => a.x * b.x + a.y * b.y;
const cross = (a: Point, b: Point): number => a.x * b.y - a.y * b.x;
const dist = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);
const unit = (a: Point): Point | null => {
  const l = Math.hypot(a.x, a.y);
  return l > 0 && Number.isFinite(l) ? { x: a.x / l, y: a.y / l } : null;
};
const turn = (a: Point, angle: number): Point => ({
  x: a.x * Math.cos(angle) - a.y * Math.sin(angle),
  y: a.x * Math.sin(angle) + a.y * Math.cos(angle),
});

/** A bulge this small is a straight span to every reader (`bulgeToArc`'s `isZero`). */
const STRAIGHT = 1e-9;

/**
 * The arc leaving `p` along unit `t` that reaches `q`, as a span, and the
 * direction it arrives in. The tangent–chord angle φ is half the arc's sweep, so
 * the bulge — tan(sweep / 4) — is tan(φ / 2).
 */
function arcTo(p: Point, t: Point, q: Point): { span: FitSpan; out: Point; sweep: number } {
  const c = sub(q, p);
  const phi = Math.atan2(cross(t, c), dot(t, c));
  const raw = Math.tan(phi / 2);
  const bulge = Math.abs(raw) <= STRAIGHT ? 0 : raw;
  return { span: { a: p, b: q, bulge }, out: turn(t, 2 * phi), sweep: 2 * phi };
}

/**
 * The equal-tangent-length biarc from `p0` (leaving along unit `t0`) to `p1`
 * (arriving along unit `t1`), or null when none with positive lengths exists.
 *
 * The joint `q` is where the two tangent lines, each of length `d`, meet with
 * |(p1 − d·t1) − (p0 + d·t0)| = 2d; that is a quadratic in d:
 * `a·d² + 2(v·s)·d − v·v = 0`, with v = p1 − p0, s = t0 + t1, a = 2(1 − t0·t1).
 *
 * ⚠ The SECOND arc is built from the joint along the FIRST arc's arriving
 * direction, so the two meet tangent exactly, whatever rounding put `q` where it
 * is; the second arc's own arrival is then measured, not assumed.
 */
export function biarc(p0: Point, t0: Point, p1: Point, t1: Point): { spans: [FitSpan, FitSpan]; sweeps: [number, number]; arrive: Point } | null {
  const v = sub(p1, p0);
  const vv = dot(v, v);
  if (!(vv > 0)) return null;
  const s = { x: t0.x + t1.x, y: t0.y + t1.y };
  const vs = dot(v, s);
  const a = 2 * (1 - dot(t0, t1));
  let d: number;
  if (a <= 1e-12) {
    if (!(vs > 0)) return null;
    d = vv / (2 * vs);
  } else {
    d = (-vs + Math.sqrt(vs * vs + a * vv)) / a;
  }
  if (!(d > 0) || !Number.isFinite(d)) return null;
  const q = {
    x: (p0.x + p1.x + d * (t0.x - t1.x)) / 2,
    y: (p0.y + p1.y + d * (t0.y - t1.y)) / 2,
  };
  const first = arcTo(p0, t0, q);
  const second = arcTo(q, first.out, p1);
  return { spans: [first.span, second.span], sweeps: [first.sweep, second.sweep], arrive: second.out };
}

/* ──────────────────────────────────────────────────────── measuring */

/**
 * Distance from `p` to one span — an arc or a straight — with its ends.
 *
 * ⚠ Exported for the fitter's own test to compare against ITS independent
 * measure; the proof in `biarc.test.ts` does not use it.
 */
export function distanceToSpan(p: Point, s: FitSpan): number {
  const chord = dist(s.a, s.b);
  if (s.bulge === 0 || chord === 0) {
    const dx = s.b.x - s.a.x;
    const dy = s.b.y - s.a.y;
    const l2 = dx * dx + dy * dy;
    const u = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / l2));
    return Math.hypot(p.x - (s.a.x + u * dx), p.y - (s.a.y + u * dy));
  }
  const sweep = 4 * Math.atan(s.bulge);
  const r = chord / (2 * Math.sin(Math.abs(sweep) / 2));
  // Centre on the chord's left for an anticlockwise arc, at the apothem.
  const apothem = r * Math.cos(Math.abs(sweep) / 2) * Math.sign(s.bulge);
  const mx = (s.a.x + s.b.x) / 2;
  const my = (s.a.y + s.b.y) / 2;
  const nx = -(s.b.y - s.a.y) / chord;
  const ny = (s.b.x - s.a.x) / chord;
  const c = { x: mx + nx * apothem, y: my + ny * apothem };
  const a0 = Math.atan2(s.a.y - c.y, s.a.x - c.x);
  const ap = Math.atan2(p.y - c.y, p.x - c.x);
  // How far round from the start, in the arc's own direction.
  let u = (ap - a0) * Math.sign(sweep);
  u = ((u % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  if (u <= Math.abs(sweep)) return Math.abs(Math.hypot(p.x - c.x, p.y - c.y) - r);
  return Math.min(dist(p, s.a), dist(p, s.b));
}

/** The largest distance from the curve to the biarc, at `SAMPLES` interior points. */
function deviationOf(piece: Piece, ta: number, tb: number, spans: readonly FitSpan[]): number {
  let worst = 0;
  for (let i = 1; i <= SAMPLES; i++) {
    const p = piece.at(ta + ((tb - ta) * i) / (SAMPLES + 1));
    let best = Infinity;
    for (const s of spans) best = Math.min(best, distanceToSpan(p, s));
    worst = Math.max(worst, best);
  }
  return worst;
}

/* ──────────────────────────────────────────────────────────── fitting */

/**
 * The curve's unit tangent at `t`, in its own direction. Where the derivative
 * vanishes (a clamped NURBS with repeated controls) the chord to a point just
 * inside the piece stands in for it — the limit of the direction there.
 */
function tangentOf(piece: Piece, t: number, side: "start" | "end"): Point | null {
  const d = unit(piece.d(t));
  if (d) return d;
  // ⚠ A Richardson step on the chord's direction, 2·u(h) − u(2h), not one tiny
  // chord: where the derivative vanishes the curve leaves as h², so a very short
  // chord is lost in the coordinates' rounding and a long one leans by O(h).
  // Measured on real spline 14 (a repeated control point): a single chord of
  // 1e-6 of the piece left the fit's corner 0.002 rad off the curve's.
  const h = (piece.t1 - piece.t0) * 1e-4;
  const chord = (k: number): Point | null =>
    side === "start" ? unit(sub(piece.at(t + k * h), piece.at(t))) : unit(sub(piece.at(t), piece.at(t - k * h)));
  const u1 = chord(1);
  const u2 = chord(2);
  return u1 && u2 ? unit({ x: 2 * u1.x - u2.x, y: 2 * u1.y - u2.y }) : u1;
}


/**
 * Fit an ellipse or spline with biarcs within `tolerance` (drawing units), or
 * null when it cannot be — a curve that will not evaluate, or one that still
 * misses after `MAX_DEPTH` halvings (a cusp). The caller then writes it as S1
 * tessellated it, and says so.
 *
 * `start` / `end` pin the fit's two ends to the points S1 chained the curve at,
 * so it still meets its neighbours exactly.
 */
export function fitCurve(
  e: EllipseEntity | SplineEntity,
  tolerance: number,
  start?: Point,
  end?: Point,
): CurveFit | null {
  if (!(tolerance > 0)) return null;
  const curve = piecesOf(e);
  if (!curve) return null;
  const { pieces, closed } = curve;

  // Every piece end, its point, and the tangent on each side of it.
  const ends = pieces.map((p) => ({ start: p.at(p.t0), end: p.at(p.t1) }));
  const tIn: (Point | null)[] = pieces.map((p) => tangentOf(p, p.t0, "start"));
  const tOut: (Point | null)[] = pieces.map((p) => tangentOf(p, p.t1, "end"));
  if (tIn.some((x) => !x) || tOut.some((x) => !x)) return null;
  // The same POINT either side of every joint: a spline's spans share their fit
  // point and an ellipse's quarter turns their parameter, but a rounding must
  // not open a gap between the arcs.
  const n = pieces.length;
  for (let i = 0; i < n; i++) {
    const j = i + 1 < n ? i + 1 : closed ? 0 : -1;
    if (j < 0) continue;
    ends[i] = { ...ends[i], end: j === 0 ? ends[0].start : ends[j].start };
  }
  if (start) ends[0] = { ...ends[0], start };
  if (!closed && end) ends[n - 1] = { ...ends[n - 1], end };
  if (closed) ends[n - 1] = { ...ends[n - 1], end: ends[0].start };

  const spans: FitSpan[] = [];
  let deviation = 0;
  const limit = tolerance * ACCEPT;

  const fit = (piece: Piece, ta: number, pa: Point, Ta: Point, tb: number, pb: Point, Tb: Point, depth: number): boolean => {
    // ⚠ A piece whose ends coincide (a closed spline of one span) has no biarc:
    // `biarc` answers null and the piece is halved before anything is tried.
    const b = biarc(pa, Ta, pb, Tb);
    if (b) {
      const dev = deviationOf(piece, ta, tb, b.spans);
      if (dev <= limit) {
        deviation = Math.max(deviation, dev);
        for (const s of b.spans) if (dist(s.a, s.b) > 0) spans.push(s);
        return true;
      }
    }
    if (depth >= MAX_DEPTH) return false;
    const tm = (ta + tb) / 2;
    const pm = piece.at(tm);
    const Tm = tangentOf(piece, tm, "start");
    if (!Tm) return false;
    return fit(piece, ta, pa, Ta, tm, pm, Tm, depth + 1) && fit(piece, tm, pm, Tm, tb, pb, Tb, depth + 1);
  };

  for (let i = 0; i < n; i++) {
    const p = pieces[i];
    if (!fit(p, p.t0, ends[i].start, tIn[i]!, p.t1, ends[i].end, tOut[i]!, 0)) return null;
  }
  return spans.length ? { spans, closed, deviation } : null;
}

/**
 * A fit as polyline vertices: CLOSED in `regionArea.ts`'s convention (closure
 * implicit), OPEN with the last point listed and bulge 0 — `CutPath`'s own.
 */
export function fitVertices(fit: CurveFit): PolyVertex[] {
  const out: PolyVertex[] = fit.spans.map((s) => ({ x: s.a.x, y: s.a.y, bulge: s.bulge }));
  if (!fit.closed) {
    const last = fit.spans[fit.spans.length - 1].b;
    out.push({ x: last.x, y: last.y, bulge: 0 });
  }
  return out;
}
