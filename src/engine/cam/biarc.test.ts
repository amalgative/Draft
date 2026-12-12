import { describe, expect, it } from "vitest";
import { bsplinePointAt, domainOf } from "../geometry/bspline";
import { cubicAt, splineSpans } from "../geometry/spline";
import type { Point } from "../geometry/vec";
import { makeEllipse, makeSpline, type EllipseEntity, type SplineEntity } from "../scene/entity";
import REAL from "../geometry/fixtures/realSplines.json";
import { ACCEPT, FIT_RELATIVE, fitCurve, type CurveFit, type FitSpan } from "./biarc";

/**
 * CAM S5 — THE PROOF that the biarc fit is within its stated tolerance
 * (`docs/internal/CAM_SCOPE.md` §3: "PROVE the tolerance").
 *
 * ⚠⚠ **Measured by THIS file's own arithmetic, not the fitter's.** The fitter
 * accepts a biarc at `ACCEPT` × tolerance over 32 samples; that is its OWN claim
 * and cannot be its own evidence. Here, independently:
 *
 * - each span's centre and radius from the sagitta (`arcOfSpan`), not the
 *   fitter's apothem;
 * - **curve → arcs:** thousands of points on the TRUE curve, each measured to the
 *   nearest span by a closed-form point-to-arc distance written here;
 * - **arcs → curve:** 64 points along every span, each measured to the TRUE
 *   curve by a dense table and a golden-section search on the curve's own
 *   parameter — so an arc that bulged away between the fitter's samples is seen;
 * - **tangent continuity:** each span's arriving and the next span's leaving
 *   direction from the chord and the sweep, compared as an angle.
 *
 * The TRUE curve is: for an ellipse, this file's own `x = a·cosθ, y = b·sinθ`,
 * rotated; for a spline, Draft's own evaluators (`cubicAt`, `bsplinePointAt`) —
 * they DEFINE the curve Draft draws, and have their own oracle
 * (`bsplineOracle.test.ts`).
 */

/* ───────────────────────────────────────────── this file's own geometry */

interface ArcOf {
  readonly straight: boolean;
  readonly c: Point;
  readonly r: number;
  /** Signed sweep, anticlockwise positive. */
  readonly sweep: number;
  readonly a0: number;
}

/** Centre and radius from the SAGITTA: r = chord·(1 + b²) / (4|b|). */
function arcOfSpan(s: FitSpan): ArcOf {
  const chord = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
  if (s.bulge === 0) return { straight: true, c: s.a, r: Infinity, sweep: 0, a0: 0 };
  const r = (chord * (1 + s.bulge * s.bulge)) / (4 * Math.abs(s.bulge));
  const sagitta = (Math.abs(s.bulge) * chord) / 2;
  // The arc's middle lies sagitta off the chord's midpoint, to the RIGHT of the
  // chord for an anticlockwise arc; the centre is r back from it.
  const ux = (s.b.x - s.a.x) / chord;
  const uy = (s.b.y - s.a.y) / chord;
  const side = s.bulge > 0 ? 1 : -1;
  const midArc = {
    x: (s.a.x + s.b.x) / 2 + uy * sagitta * side,
    y: (s.a.y + s.b.y) / 2 - ux * sagitta * side,
  };
  // The centre is r from the arc's middle, back across the chord.
  const cc = { x: midArc.x - uy * side * r, y: midArc.y + ux * side * r };
  return { straight: false, c: cc, r, sweep: 4 * Math.atan(s.bulge), a0: Math.atan2(s.a.y - cc.y, s.a.x - cc.x) };
}

function pointOnSpan(s: FitSpan, u: number): Point {
  const k = arcOfSpan(s);
  if (k.straight) return { x: s.a.x + (s.b.x - s.a.x) * u, y: s.a.y + (s.b.y - s.a.y) * u };
  const ang = k.a0 + k.sweep * u;
  return { x: k.c.x + k.r * Math.cos(ang), y: k.c.y + k.r * Math.sin(ang) };
}

function distToSpan(p: Point, s: FitSpan): number {
  const k = arcOfSpan(s);
  if (k.straight) {
    const dx = s.b.x - s.a.x;
    const dy = s.b.y - s.a.y;
    const u = Math.max(0, Math.min(1, ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(p.x - s.a.x - u * dx, p.y - s.a.y - u * dy);
  }
  let rel = Math.atan2(p.y - k.c.y, p.x - k.c.x) - k.a0;
  if (k.sweep < 0) rel = -rel;
  rel = ((rel % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  if (rel <= Math.abs(k.sweep)) return Math.abs(Math.hypot(p.x - k.c.x, p.y - k.c.y) - k.r);
  return Math.min(Math.hypot(p.x - s.a.x, p.y - s.a.y), Math.hypot(p.x - s.b.x, p.y - s.b.y));
}

/** Direction a span leaves `a` and arrives at `b`: the chord turned by ∓ half the sweep. */
function directions(s: FitSpan): { leave: number; arrive: number } {
  const chord = Math.atan2(s.b.y - s.a.y, s.b.x - s.a.x);
  const half = s.bulge === 0 ? 0 : 2 * Math.atan(s.bulge);
  return { leave: chord - half, arrive: chord + half };
}

const angleGap = (a: number, b: number): number => {
  const d = Math.abs(((a - b + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI);
  return d;
};

/** A true curve: points over a parameter range, possibly in several pieces. */
interface Truth {
  readonly pieces: readonly { t0: number; t1: number; at: (t: number) => Point }[];
  /** Where the TRUE curve has a corner, and its angle — a knot of full multiplicity. */
  readonly corners?: readonly { p: Point; angle: number }[];
}

interface Table {
  readonly pieces: readonly { readonly t: readonly number[]; readonly p: readonly Point[]; readonly box: readonly [number, number, number, number] }[];
}

/**
 * Distance from `q` to the true curve: the nearest table point IN EACH PIECE,
 * then a golden-section search either side of it, and the least over the pieces.
 *
 * ⚠ Per piece, because a nearest point at a piece's END brackets only that
 * piece's side — and the true nearest point can lie just past the joint, in the
 * next piece (measured: a closed ellipse's parameter wrap read 0.0156 where the
 * truth was 3e-4). A full ellipse is therefore given as TWO pieces. A piece whose
 * table's box is already farther than the best found is skipped — its points are
 * all at least that far, less one step, which the box pad covers.
 */
function distToTruth(q: Point, truth: Truth, table: Table): number {
  let out = Infinity;
  const order = table.pieces
    .map((tp, i) => {
      const [x0, y0, x1, y1] = tp.box;
      return { i, d: Math.hypot(Math.max(x0 - q.x, 0, q.x - x1), Math.max(y0 - q.y, 0, q.y - y1)) };
    })
    .sort((a, b) => a.d - b.d);
  for (const { i, d } of order) {
    if (d > out) break;
    const tp = table.pieces[i];
    let k = 0;
    let bestD = Infinity;
    tp.p.forEach((p, j) => {
      const dd = Math.hypot(p.x - q.x, p.y - q.y);
      if (dd < bestD) {
        bestD = dd;
        k = j;
      }
    });
    const piece = truth.pieces[i];
    let lo = tp.t[Math.max(0, k - 1)];
    let hi = tp.t[Math.min(tp.t.length - 1, k + 1)];
    const f = (t: number): number => {
      const p = piece.at(t);
      return Math.hypot(p.x - q.x, p.y - q.y);
    };
    const g = (Math.sqrt(5) - 1) / 2;
    for (let it = 0; it < 48; it++) {
      const m1 = hi - g * (hi - lo);
      const m2 = lo + g * (hi - lo);
      if (f(m1) < f(m2)) hi = m2;
      else lo = m1;
    }
    out = Math.min(out, bestD, f((lo + hi) / 2));
  }
  return out;
}

const TABLE_PER_PIECE = 200;

/**
 * Tangent to tangent, in radians: float noise and nothing more. ⚠ MEASURED, not
 * chosen first: 1.5e-9 at a smooth knot of real spline 16, where arcs a ten-
 * thousandth of a unit long sit at coordinates near 7 — a chord's direction is
 * only known to about ε·7 / 1e-4 there. A kink a laser could see is degrees.
 */
const KINK = 1e-8;
const CURVE_SAMPLES_PER_PIECE = 1500;
const SPAN_SAMPLES = 64;

interface Measured {
  /** The largest distance, either way, between the fit and the true curve. */
  readonly max: number;
  readonly curveToArcs: number;
  readonly arcsToCurve: number;
  /** The largest angle between one span's arrival and the next one's departure, away from the curve's own corners. */
  readonly kink: number;
  /** At the curve's own corners: the largest difference between the fit's angle there and the curve's. */
  readonly cornerMismatch: number;
  /** How many of the curve's corners the fit reproduced. */
  readonly cornersMet: number;
  readonly arcs: number;
}

function measure(fit: CurveFit, truth: Truth): Measured {
  const table: Table = {
    pieces: truth.pieces.map((pc) => {
      const t: number[] = [];
      const p: Point[] = [];
      for (let k = 0; k <= TABLE_PER_PIECE; k++) {
        t.push(pc.t0 + ((pc.t1 - pc.t0) * k) / TABLE_PER_PIECE);
        p.push(pc.at(t[k]));
      }
      // Padded by the longest step, so a point between two table points is inside.
      let step = 0;
      for (let k = 1; k < p.length; k++) step = Math.max(step, Math.hypot(p[k].x - p[k - 1].x, p[k].y - p[k - 1].y));
      const xs = p.map((z) => z.x);
      const ys = p.map((z) => z.y);
      const box: [number, number, number, number] = [
        Math.min(...xs) - step,
        Math.min(...ys) - step,
        Math.max(...xs) + step,
        Math.max(...ys) + step,
      ];
      return { t, p, box };
    }),
  };
  let curveToArcs = 0;
  for (const pc of truth.pieces) {
    for (let k = 0; k <= CURVE_SAMPLES_PER_PIECE; k++) {
      const p = pc.at(pc.t0 + ((pc.t1 - pc.t0) * k) / CURVE_SAMPLES_PER_PIECE);
      let d = Infinity;
      for (const s of fit.spans) d = Math.min(d, distToSpan(p, s));
      curveToArcs = Math.max(curveToArcs, d);
    }
  }
  let arcsToCurve = 0;
  for (const s of fit.spans) {
    for (let k = 0; k <= SPAN_SAMPLES; k++) {
      arcsToCurve = Math.max(arcsToCurve, distToTruth(pointOnSpan(s, k / SPAN_SAMPLES), truth, table));
    }
  }
  let kink = 0;
  let cornerMismatch = 0;
  const met = new Set<number>();
  const scale = Math.max(...table.pieces.flatMap((tp) => tp.p.map((e) => Math.hypot(e.x, e.y))), 1);
  const n = fit.spans.length;
  for (let i = 0; i < n; i++) {
    const j = i + 1 < n ? i + 1 : fit.closed ? 0 : -1;
    if (j < 0) continue;
    const gap = angleGap(directions(fit.spans[i]).arrive, directions(fit.spans[j]).leave);
    const v = fit.spans[i].b;
    const corner = (truth.corners ?? []).findIndex((c) => Math.hypot(c.p.x - v.x, c.p.y - v.y) <= 1e-9 * scale);
    if (corner < 0) kink = Math.max(kink, gap);
    else {
      met.add(corner);
      cornerMismatch = Math.max(cornerMismatch, Math.abs(gap - truth.corners![corner].angle));
    }
  }
  return {
    max: Math.max(curveToArcs, arcsToCurve),
    curveToArcs,
    arcsToCurve,
    kink,
    cornerMismatch,
    cornersMet: met.size,
    arcs: fit.spans.filter((s) => s.bulge !== 0).length,
  };
}

/* ─────────────────────────────────────────────────────── the true curves */

/** THIS file's ellipse: semi-axes a, b, tilted by `tilt`, centred at `c`. */
function ellipseTruth(c: Point, a: number, b: number, tilt: number, t0: number, t1: number): Truth {
  const at = (t: number): Point => {
    const x = a * Math.cos(t);
    const y = b * Math.sin(t);
    return { x: c.x + x * Math.cos(tilt) - y * Math.sin(tilt), y: c.y + x * Math.sin(tilt) + y * Math.cos(tilt) };
  };
  const m = (t0 + t1) / 2;
  return { pieces: [{ t0, t1: m, at }, { t0: m, t1, at }] };
}

function ellipse(c: Point, a: number, b: number, tilt: number, span?: [number, number]): EllipseEntity {
  return makeEllipse(
    "e",
    {
      center: c,
      major: { x: a * Math.cos(tilt), y: a * Math.sin(tilt) },
      ratio: b / a,
      ...(span ? { startParam: span[0], endParam: span[1] } : {}),
    },
    "0",
  );
}

const diag = (ps: readonly Point[]): number => {
  const xs = ps.map((p) => p.x);
  const ys = ps.map((p) => p.y);
  return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
};

/* ─────────────────────────────────────────────────────────────── tests */

describe("S5: a circle given as an ellipse is fitted EXACTLY", () => {
  it("⚠⚠ ratio 1: every arc has the circle's radius and centre, and the deviation is float noise", () => {
    const r = 25;
    const e = ellipse({ x: 10, y: -4 }, r, r, 0.3);
    const tol = 2 * r * Math.SQRT2 * FIT_RELATIVE;
    const fit = fitCurve(e, tol)!;
    expect(fit.closed).toBe(true);
    const m = measure(fit, ellipseTruth({ x: 10, y: -4 }, r, r, 0.3, 0, 2 * Math.PI));
    // The biarc of a circular arc IS the arc: no approximation to measure.
    expect(m.max, "measured deviation of a circle's fit").toBeLessThan(1e-12 * r);
    for (const s of fit.spans) {
      const k = arcOfSpan(s);
      expect(Math.abs(k.r - r), "every arc's radius, by the sagitta").toBeLessThan(1e-9 * r);
      expect(Math.hypot(k.c.x - 10, k.c.y + 4), "every arc's centre").toBeLessThan(1e-9 * r);
    }
    expect(m.kink).toBeLessThan(1e-12);
  });
});

/** The ellipses the proof runs over: eccentric, tilted, whole and partial. */
const ELLIPSES: { name: string; a: number; b: number; tilt: number; span?: [number, number] }[] = [
  { name: "2:1", a: 50, b: 25, tilt: 0 },
  { name: "5:1 tilted 30°", a: 50, b: 10, tilt: Math.PI / 6 },
  { name: "20:1 tilted -70°", a: 40, b: 2, tilt: (-7 * Math.PI) / 18 },
  { name: "100:1", a: 100, b: 1, tilt: 1 },
  { name: "3:2 arc 0.4 → 4.1", a: 30, b: 20, tilt: 0.2, span: [0.4, 4.1] },
  { name: "7:1 arc across the parameter's zero", a: 70, b: 10, tilt: -0.5, span: [5.5, 1.2] },
  { name: "tiny 2:1 in metres", a: 0.05, b: 0.025, tilt: 0.1 },
];

describe("S5: eccentric ellipses — MEASURED max deviation ≤ the stated tolerance, both ways", () => {
  for (const E of ELLIPSES) {
    it(`${E.name}`, () => {
      const c = { x: 3, y: 7 };
      const e = ellipse(c, E.a, E.b, E.tilt, E.span);
      // The tolerance as the pipeline states it: FIT_RELATIVE of the extent.
      const extent = 2 * Math.hypot(E.a, E.b);
      const tol = extent * FIT_RELATIVE;
      const fit = fitCurve(e, tol)!;
      expect(fit, "a fit was found").not.toBeNull();
      let t0 = 0;
      let t1 = 2 * Math.PI;
      if (E.span) {
        t0 = E.span[0];
        t1 = E.span[1] > E.span[0] ? E.span[1] : E.span[1] + 2 * Math.PI;
      }
      const m = measure(fit, ellipseTruth(c, E.a, E.b, E.tilt, t0, t1));
      expect(m.max, `measured ${m.curveToArcs.toExponential(3)} curve→arcs, ${m.arcsToCurve.toExponential(3)} arcs→curve over ${m.arcs} arcs, tolerance ${tol.toExponential(3)}`).toBeLessThanOrEqual(tol);
      // ⚠ And not vacuously: the fit is not so fine that it proves nothing about
      // the tolerance — the measured error is within a factor of the accept line.
      expect(m.max, "the fit USES its tolerance (an over-fine fit would pass any bound)").toBeGreaterThan(tol * ACCEPT * 0.05);
      expect(m.kink, "consecutive arcs meet tangent to tangent").toBeLessThan(KINK);
      if (!E.span) expect(fit.closed).toBe(true);
    });
  }

  it("⚠ the ends of an elliptical arc are the curve's own, exactly", () => {
    const e = ellipse({ x: 0, y: 0 }, 30, 20, 0.2, [0.4, 4.1]);
    const fit = fitCurve(e, 1e-4)!;
    const truth = ellipseTruth({ x: 0, y: 0 }, 30, 20, 0.2, 0.4, 4.1).pieces[0];
    const first = fit.spans[0].a;
    const last = fit.spans[fit.spans.length - 1].b;
    expect(Math.hypot(first.x - truth.at(0.4).x, first.y - truth.at(0.4).y)).toBeLessThan(1e-12);
    expect(Math.hypot(last.x - truth.at(4.1).x, last.y - truth.at(4.1).y)).toBeLessThan(1e-12);
  });

  it("⚠ a tighter tolerance is honoured too, with more arcs — the count follows the tolerance", () => {
    const c = { x: 0, y: 0 };
    const e = ellipse(c, 50, 10, 0.4);
    const truth = ellipseTruth(c, 50, 10, 0.4, 0, 2 * Math.PI);
    const loose = fitCurve(e, 1e-2)!;
    const tight = fitCurve(e, 1e-5)!;
    const mL = measure(loose, truth);
    const mT = measure(tight, truth);
    expect(mL.max).toBeLessThanOrEqual(1e-2);
    expect(mT.max).toBeLessThanOrEqual(1e-5);
    expect(mT.arcs).toBeGreaterThan(mL.arcs);
  });
});

describe("S5: splines — fit-point, synthetic NURBS and 29 REAL ones from the real drawings", () => {
  const fitPoint = (points: Point[], closed = false, tangents: { start?: number; end?: number } = {}): SplineEntity =>
    makeSpline("s", { points, closed, startTangent: tangents.start, endTangent: tangents.end }, "0");

  const fitPointTruth = (e: SplineEntity): Truth => ({
    pieces: splineSpans({ points: e.points, closed: e.closed, startTangent: e.startTangent, endTangent: e.endTangent }).map(
      (c) => ({ t0: 0, t1: 1, at: (t: number) => cubicAt(c, t) }),
    ),
  });

  const nurbsTruth = (e: SplineEntity): Truth => {
    const n = e.nurbs!;
    const s = { degree: n.degree, controls: n.controls, knots: n.knots, ...(n.weights ? { weights: n.weights } : {}) };
    const [lo, hi] = domainOf(s);
    const at = (t: number): Point => bsplinePointAt(s, t);
    // One piece per knot span, and the curve's own corners by finite differences
    // either side of each interior knot — this file's measure, not the fitter's.
    const knots = [lo, ...[...new Set(s.knots.filter((k) => k > lo && k < hi))].sort((a, b) => a - b), hi];
    const pieces = knots.slice(0, -1).map((t0, i) => ({ t0, t1: knots[i + 1], at }));
    const corners: { p: Point; angle: number }[] = [];
    // ⚠ By a Richardson step on the chord's DIRECTION, u* = 2·u(h) − u(2h), not
    // a single tiny chord: where a repeated control point makes the derivative
    // vanish (real spline 14), the curve leaves as h², and a chord of h = 1e-8
    // is below the coordinates' own rounding — it read 0.98 rad for 0.26.
    const dirOf = (from: Point, to: Point): Point => {
      const l = Math.hypot(to.x - from.x, to.y - from.y);
      return { x: (to.x - from.x) / l, y: (to.y - from.y) / l };
    };
    const richardson = (u1: Point, u2: Point): number => Math.atan2(2 * u1.y - u2.y, 2 * u1.x - u2.x);
    for (let i = 1; i + 1 < knots.length; i++) {
      const u = knots[i];
      const h = Math.min(u - knots[i - 1], knots[i + 1] - u) * 1e-4;
      const p = at(u);
      const left = richardson(dirOf(at(u - h), p), dirOf(at(u - 2 * h), p));
      const right = richardson(dirOf(p, at(u + h)), dirOf(p, at(u + 2 * h)));
      const angle = angleGap(left, right);
      if (angle > 1e-5) corners.push({ p, angle });
    }
    return { pieces, corners };
  };

  const cases: { name: string; e: SplineEntity; truth: (e: SplineEntity) => Truth }[] = [
    {
      name: "an S through six points",
      e: fitPoint([
        { x: 0, y: 0 },
        { x: 20, y: 15 },
        { x: 40, y: -10 },
        { x: 60, y: 12 },
        { x: 80, y: -3 },
        { x: 95, y: 20 },
      ]),
      truth: fitPointTruth,
    },
    {
      name: "a closed blob",
      e: fitPoint(
        [
          { x: 0, y: 0 },
          { x: 30, y: -5 },
          { x: 45, y: 20 },
          { x: 20, y: 40 },
          { x: -10, y: 25 },
        ],
        true,
      ),
      truth: fitPointTruth,
    },
    {
      name: "held end tangents",
      e: fitPoint(
        [
          { x: 0, y: 0 },
          { x: 10, y: 10 },
          { x: 30, y: 0 },
        ],
        false,
        { start: Math.PI / 2, end: -Math.PI / 3 },
      ),
      truth: fitPointTruth,
    },
    {
      name: "a clamped cubic NURBS",
      e: makeSpline("n", { points: [], closed: false }, "0", {
        degree: 3,
        controls: [
          { x: 0, y: 0 },
          { x: 10, y: 30 },
          { x: 30, y: -20 },
          { x: 50, y: 25 },
          { x: 70, y: 0 },
          { x: 80, y: 10 },
        ],
        knots: [0, 0, 0, 0, 0.3, 0.55, 1, 1, 1, 1],
      }),
      truth: nurbsTruth,
    },
    {
      name: "a RATIONAL quadratic NURBS — a quarter circle, exactly",
      e: makeSpline("q", { points: [], closed: false }, "0", {
        degree: 2,
        controls: [
          { x: 10, y: 0 },
          { x: 10, y: 10 },
          { x: 0, y: 10 },
        ],
        knots: [0, 0, 0, 1, 1, 1],
        weights: [1, Math.SQRT1_2, 1],
      }),
      truth: nurbsTruth,
    },
  ];

  for (const C of cases) {
    it(`${C.name}: MEASURED max ≤ the tolerance, arcs tangent at every join`, () => {
      const truth = C.truth(C.e);
      const pts = truth.pieces.flatMap((p) => [0, 0.25, 0.5, 0.75, 1].map((k) => p.at(p.t0 + (p.t1 - p.t0) * k)));
      const tol = diag(pts) * FIT_RELATIVE;
      const fit = fitCurve(C.e, tol)!;
      expect(fit).not.toBeNull();
      const m = measure(fit, truth);
      expect(m.max, `measured ${m.curveToArcs.toExponential(3)} curve→arcs, ${m.arcsToCurve.toExponential(3)} arcs→curve over ${m.arcs} arcs, tolerance ${tol.toExponential(3)}`).toBeLessThanOrEqual(tol);
      expect(m.kink).toBeLessThan(KINK);
    });
  }

  it("⚠ the rational quarter circle comes out as arcs of its own radius", () => {
    const e = cases[4].e;
    const fit = fitCurve(e, 1e-4)!;
    for (const s of fit.spans) expect(Math.abs(arcOfSpan(s).r - 10)).toBeLessThan(1e-6);
  });

  it("⚠⚠ 29 REAL splines from the real drawings: every one within the tolerance, both ways", () => {
    let worstRatio = 0;
    let arcs = 0;
    let corners = 0;
    for (const [i, n] of (REAL as { degree: number; controls: Point[]; knots: number[]; weights?: number[] }[]).entries()) {
      const e = makeSpline(`real${i}`, { points: [], closed: false }, "0", n);
      const truth = nurbsTruth(e);
      const pts = n.controls;
      const tol = diag(pts) * FIT_RELATIVE;
      const fit = fitCurve(e, tol);
      expect(fit, `real spline ${i} was fitted`).not.toBeNull();
      const m = measure(fit!, truth);
      expect(m.max, `real spline ${i}: measured ${m.max.toExponential(3)}, tolerance ${tol.toExponential(3)}`).toBeLessThanOrEqual(tol);
      expect(m.kink, `real spline ${i}: tangent at every join`).toBeLessThan(KINK);
      // ⚠ A real spline can have a CORNER — spline 13 has a knot of full
      // multiplicity, turning 0.0097 rad. The fit must keep it, at its angle.
      expect(m.cornersMet, `real spline ${i}: every corner of the curve is a corner of the fit`).toBe(truth.corners?.length ?? 0);
      expect(m.cornerMismatch, `real spline ${i}: at the curve's angle`).toBeLessThan(1e-5);
      corners += m.cornersMet;
      worstRatio = Math.max(worstRatio, m.max / tol);
      arcs += m.arcs;
    }
    expect(worstRatio).toBeLessThanOrEqual(1);
    expect(arcs).toBeGreaterThan(0);
    expect(corners, "the fixture holds at least one real corner, so the corner rule was exercised").toBeGreaterThan(0);
  }, 240_000); // ⚠ MEASURED 12 s idle and 64 s on a loaded host (a peer's gate running), which is the default 60 s EXCEEDED; 240 s is 3.7x the loaded figure.
});

describe("S5: the fit meets its neighbours where S1 chained them", () => {
  /**
   * ⚠ Added because the mutant "ends not pinned" SURVIVED: every curve in this
   * file is evaluated by the same functions S1 samples with, so its ends agreed
   * already and nothing could see the pin. The contract is stated directly: ends
   * handed in are the ends written, to the bit.
   */
  it("⚠ given start and end points, the fit starts and ends EXACTLY there", () => {
    const e = ellipse({ x: 0, y: 0 }, 30, 20, 0.2, [0.4, 4.1]);
    const truth = ellipseTruth({ x: 0, y: 0 }, 30, 20, 0.2, 0.4, 4.1).pieces[0];
    // S1's own points for the ends, moved by a rounding's worth.
    const start = { x: truth.at(0.4).x + 3e-13, y: truth.at(0.4).y };
    const end = { x: truth.at(4.1).x, y: truth.at(4.1).y - 3e-13 };
    const fit = fitCurve(e, 1e-4, start, end)!;
    expect(fit.spans[0].a).toEqual(start);
    expect(fit.spans[fit.spans.length - 1].b).toEqual(end);
  });
});

describe("S5: what it refuses to pretend", () => {
  it("a NURBS that cannot be evaluated is not fitted — the caller keeps S1's facets", () => {
    const bad = makeSpline("b", { points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], closed: false }, "0", {
      degree: 3,
      controls: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
      knots: [0, 0, 1, 1],
    });
    expect(fitCurve(bad, 1e-3)).toBeNull();
  });

  it("a zero or negative tolerance fits nothing rather than looping", () => {
    expect(fitCurve(ellipse({ x: 0, y: 0 }, 2, 1, 0), 0)).toBeNull();
  });
});
