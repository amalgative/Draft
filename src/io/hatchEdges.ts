import { flatten, makeArc, makeEllipse } from "../engine/scene/entity";
import type { Point } from "../engine/geometry/vec";
import { bsplineRefusal, sampleBSplineWithin, type BSpline } from "../engine/geometry/bspline";
// ⚠ `spline.ts`'s tridiagonal solver, exported for `fitPointSpline` below: the same
// C² solve on chord-length parameters, not a second solver. ⚠ Nothing was added to
// `spline.ts` but the `export`: `tools/scaleTriage.mjs` pins its sites by LINE number.
import { thomas } from "../engine/geometry/spline";

/**
 * A hatch boundary's CURVED edges as runs of points — shared by the DXF and the
 * DWG readers, because the two formats store the same numbers.
 *
 * ⚠⚠ **WHY THIS IS ONE MODULE AND NOT TWO COPIES.** `dxfImport.ts` learned the
 * clockwise rule below in 2026-10 (`dxfHatchOracle.test.ts`), and the DWG reader,
 * which flattened its own arcs, never did: it ignored the clockwise flag outright.
 * Measured on a real drawing read both ways, a wall hatch ezdxf gives an area of
 * 266.70 came back from the DWG route as 170.82, and every hatch in that file with
 * a clockwise arc edge was wrong. A rule written down in one reader is not applied
 * in the other, so the rule lives here and both call it.
 *
 * ⚠ The formats agree because a DXF HATCH is a dump of the DWG object: group
 * codes 50/51/73 are §20.4.75's start angle, end angle and counter-clockwise bit,
 * in degrees where the DWG has radians. Callers convert to RADIANS before calling.
 *
 * ⚠⚠ **The same lesson a second time, for SPLINE edges (2026-10-18).** The DXF
 * reader refused them and the DWG reader took their control polygon for the curve —
 * two readers, two different wrong answers to one record. Both now call
 * `hatchSplineEdgeRun` below.
 */

/**
 * Chord tolerance for tessellating a hatch boundary, in drawing units.
 *
 * ⚠ A boundary is a REGION, not drawn linework: the loop only has to enclose
 * the right area well enough to fill and to clip islands. Matching the screen's
 * adaptive tolerance would store thousands of points per hatch in the file.
 *
 * ⚠ ABSOLUTE, not relative: at a radius of 4 units the enclosed area differs from
 * the true curve's by about 0.5%, at 400 by under 1e-4. That is why the oracle
 * fixtures are drawn at building scale.
 */
export const HATCH_TOL = 0.05;

const TAU = Math.PI * 2;

/** A circular arc edge as the FILE states it — angles in radians, complemented when clockwise. */
export interface HatchArcEdge {
  center: Point;
  radius: number;
  start: number;
  end: number;
  ccw: boolean;
}

/**
 * An elliptic arc edge as the FILE states it.
 *
 * ⚠⚠ **`start` and `end` are ANGLES, not ellipse parameters** — the angle from
 * the major axis to the point, as ezdxf 1.4.4 reads them (`EllipseEdge.start_param`
 * is `angle_to_param(ratio, radians(start_angle))`). Draft's ellipse stores
 * PARAMETERS, so they are converted here. The two agree only at 0°, 90°, 180° and
 * 270° or when the ratio is 1, which is exactly the fixture that would not notice
 * the difference: a half ellipse from 0° to 180°.
 */
export interface HatchEllipseEdge {
  center: Point;
  /** The major axis endpoint RELATIVE to the centre — DXF group 11/21. */
  major: Point;
  /** Minor over major — DXF group 40. */
  ratio: number;
  start: number;
  end: number;
  ccw: boolean;
}

/**
 * ⚠⚠ **A CLOCKWISE edge states COMPLEMENTARY angles, swapped.** When the flag
 * says clockwise, DXF writes each angle as `360 − angle` AND swaps the pair, so
 * undoing the swap alone turns a 4.8° arc into the 355.2° one going the other way
 * round — measured against a real basement plan, where a wall hatch of area 267
 * imported as 1538. The same rule holds for the ellipse edge (ezdxf's
 * `EllipseEdge.load_tags` applies it to both).
 *
 * Returns the counter-clockwise sweep `[from, to]` the edge covers.
 */
function ccwSweep(start: number, end: number, ccw: boolean): [number, number] {
  return ccw ? [start, end] : [TAU - end, TAU - start];
}

/**
 * The points of a circular arc edge, in the order the boundary walks them.
 *
 * ⚠ Through `flatten` on a real arc, so the chord tolerance and the winding are
 * the ones the rest of Draft uses.
 *
 * ⚠ **And a clockwise run is REVERSED.** The un-complemented arc sweeps CCW from
 * the edge's END to its START, so appending it forwards ties the boundary into a
 * bowtie across that edge — a small error on a shallow arc and a silent one,
 * since the loop still closes and still looks like a hatch.
 */
export function hatchArcEdgeRun(edge: HatchArcEdge, tolerance: number = HATCH_TOL): Point[] {
  const [from, to] = ccwSweep(edge.start, edge.end, edge.ccw);
  const arc = makeArc("h", { center: edge.center, radius: edge.radius, startAngle: from, endAngle: to }, "0");
  const run: Point[] = [];
  for (const part of flatten(arc, tolerance)) run.push(...part);
  if (!edge.ccw) run.reverse();
  return run;
}

/**
 * The parameter of the point at `angle` from the major axis, on an ellipse of
 * this ratio — ezdxf's `angle_to_param`, which is the one witness to hand.
 *
 * The point at angle θ is `(r cos θ, r sin θ)` for some r, and on the ellipse it is
 * `(a cos p, b sin p)`, so `tan p = (a / b) tan θ`, in θ's own quadrant.
 */
function angleToParam(ratio: number, angle: number): number {
  return Math.atan2(Math.sin(angle) / ratio, Math.cos(angle));
}

/**
 * The points of an elliptic arc edge, in the order the boundary walks them — or
 * `null` when the edge describes no ellipse (a zero major axis, a ratio that is
 * not positive, a value that is not a number). A `null` is a BROKEN edge, and the
 * caller refuses the whole hatch rather than fill a region with a side missing.
 *
 * ⚠ Exact up to the same flattening every other curved hatch edge gets: Draft's
 * hatch `Loop` is a `Point[]`, so an arc edge and an ellipse edge are both stored as
 * chords within `tolerance` of the curve. `flattenEllipse` sizes its step by the
 * TIGHTEST curvature on the ellipse, so the bound holds everywhere along it.
 *
 * ⚠ A full turn (the stated sweep is 360°) is a closed ellipse, read before the
 * angles are converted: 0° and 360° are the same parameter, and a full ellipse
 * built from the pair would sweep nothing.
 *
 * ⚠ A ratio ABOVE 1 is outside DXF's (0, 1] but means the axes are the other way
 * round, as the ELLIPSE entity's reader argues: the major axis turns a quarter,
 * the ratio inverts, and the angles — measured from the old major axis — turn
 * back by the same quarter.
 */
export function hatchEllipseEdgeRun(edge: HatchEllipseEdge, tolerance: number = HATCH_TOL): Point[] | null {
  const { center, major, ratio, start, end } = edge;
  if (![center.x, center.y, major.x, major.y, ratio, start, end].every(Number.isFinite)) return null;
  if (major.x === 0 && major.y === 0) return null;
  if (!(ratio > 0)) return null;

  const swapped = ratio > 1;
  const axis = swapped ? { x: -major.y * ratio, y: major.x * ratio } : major;
  const r = swapped ? 1 / ratio : ratio;
  const turn = swapped ? -Math.PI / 2 : 0;

  const full = Math.abs(end - start) >= TAU - 1e-9;
  const [from, to] = ccwSweep(start, end, edge.ccw);
  const ellipse = makeEllipse(
    "h",
    {
      center,
      major: axis,
      ratio: r,
      ...(full ? {} : { startParam: angleToParam(r, from + turn), endParam: angleToParam(r, to + turn) }),
    },
    "0",
  );
  const run: Point[] = [];
  for (const part of flatten(ellipse, tolerance)) run.push(...part);
  if (!edge.ccw) run.reverse();
  return run;
}

/**
 * A spline edge as the FILE states it — DXF groups 94 to 13/23, §20.4.75's
 * segment of type 4.
 *
 * ⚠ `periodic` is carried and changes nothing: the file states the knots and the
 * control net in full, wrapped where the curve closes, so the curve is what they
 * evaluate to over their own domain. ezdxf 1.4.4 reads the flag and builds the
 * same curve without it (`from_hatch_edge_path`'s `from_control_points`).
 */
export interface HatchSplineEdge {
  degree: number;
  /** DXF group 73 — "has weights". */
  rational: boolean;
  /** DXF group 74. */
  periodic: boolean;
  knots: number[];
  controls: Point[];
  /** DXF group 42, one per control point when `rational`; empty otherwise. */
  weights: number[];
  /** DXF groups 11/21 — used only when there is no control net. */
  fitPoints: Point[];
  /** DXF 12/22 and 13/23. Absent or a ZERO vector is "not given", as for the SPLINE entity. */
  startTangent?: Point;
  endTangent?: Point;
}

const given = (v: Point | undefined): v is Point =>
  v !== undefined && Number.isFinite(v.x) && Number.isFinite(v.y) && (v.x !== 0 || v.y !== 0);

/**
 * The cubic through FIT points the way CAD programs build one — ezdxf's
 * `fit_points_to_cad_cv`, which states the convention: degree 3 whatever degree
 * the file gives, CHORD-LENGTH parameters normalised to [0, 1], a knot at each
 * fit point, and either the two end tangents (when BOTH are given, scaled to the
 * total chord length) or zero second derivative at each end.
 *
 * ⚠ That is the C² cubic interpolant on those parameters, which is unique, so it
 * is solved here in Hermite form — the derivative at each fit point, one
 * tridiagonal system through `spline.ts`'s solver — and handed back as a B-spline
 * of Bézier spans (each interior knot `degree` times), which `sampleBSplineWithin`
 * evaluates like any other. It is NOT §5.8's spline: that is the same strip on
 * UNIFORM parameters, and on unevenly spaced fit points the two are different
 * curves.
 *
 * `null` for a run that cannot be interpolated: fewer than two points, a
 * coordinate that is not a number, or two consecutive points the same (a zero
 * chord is a zero-width parameter interval).
 */
function fitPointSpline(fit: readonly Point[], start?: Point, end?: Point): BSpline | null {
  const n = fit.length - 1;
  if (n < 1 || !fit.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) return null;
  const chords = fit.slice(1).map((p, i) => Math.hypot(p.x - fit[i]!.x, p.y - fit[i]!.y));
  if (!chords.every((d) => d > 0)) return null;
  const total = chords.reduce((s, d) => s + d, 0);
  const h = chords.map((d) => d / total);
  const t: number[] = [0];
  for (const w of h) t.push(t[t.length - 1]! + w);
  t[n] = 1;
  const clamped = given(start) && given(end);

  /** The derivative, with respect to the normalised parameter, at each fit point. */
  const solve = (v: (p: Point) => number, s: number, e: number): number[] => {
    const a = new Array<number>(n + 1).fill(0);
    const b = new Array<number>(n + 1).fill(0);
    const c = new Array<number>(n + 1).fill(0);
    const d = new Array<number>(n + 1).fill(0);
    // C² at each interior point, multiplied through by both interval widths.
    for (let i = 1; i < n; i++) {
      const [h0, h1] = [h[i - 1]!, h[i]!];
      a[i] = h1;
      b[i] = 2 * (h0 + h1);
      c[i] = h0;
      d[i] = 3 * ((h1 * (v(fit[i]!) - v(fit[i - 1]!))) / h0 + (h0 * (v(fit[i + 1]!) - v(fit[i]!))) / h1);
    }
    if (clamped) {
      b[0] = 1;
      d[0] = s;
      b[n] = 1;
      d[n] = e;
    } else {
      // C''(0) = 0 and C''(1) = 0 — an unheld strip.
      b[0] = 2;
      c[0] = 1;
      d[0] = (3 * (v(fit[1]!) - v(fit[0]!))) / h[0]!;
      a[n] = 1;
      b[n] = 2;
      d[n] = (3 * (v(fit[n]!) - v(fit[n - 1]!))) / h[n - 1]!;
    }
    return thomas(a, b, c, d);
  };
  const scaled = (p: Point | undefined): Point => {
    if (!given(p)) return { x: 0, y: 0 };
    const l = Math.hypot(p.x, p.y);
    return { x: (p.x / l) * total, y: (p.y / l) * total };
  };
  const s = scaled(start);
  const e = scaled(end);
  const mx = solve((p) => p.x, s.x, e.x);
  const my = solve((p) => p.y, s.y, e.y);

  // A Bézier's inner controls sit a third of the derivative times the span's width in.
  const controls: Point[] = [fit[0]!];
  const knots: number[] = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    controls.push(
      { x: fit[i]!.x + (h[i]! * mx[i]!) / 3, y: fit[i]!.y + (h[i]! * my[i]!) / 3 },
      { x: fit[i + 1]!.x - (h[i]! * mx[i + 1]!) / 3, y: fit[i + 1]!.y - (h[i]! * my[i + 1]!) / 3 },
      fit[i + 1]!,
    );
    if (i + 1 < n) knots.push(t[i + 1]!, t[i + 1]!, t[i + 1]!);
  }
  knots.push(1, 1, 1, 1);
  return { degree: 3, controls, knots };
}

/**
 * The points of a spline edge, from its parameter start to its end — or `null`
 * when the edge describes no curve, which refuses the whole hatch as a BROKEN
 * record, as a broken ellipse edge does. Never a chord across the gap.
 *
 * ⛔⛔ **THE CURVE, NOT ITS CONTROL POLYGON.** Until 2026-10-18 the DWG reader
 * took the control points as the boundary's vertices and the DXF reader refused
 * the hatch. A B-spline does not pass through its interior control points, so
 * the polygon encloses a different region — 27% more on a circle quadrant stated
 * as a NURBS — and nothing said so.
 *
 * ⚠ Evaluated by `engine/geometry/bspline.ts`, the evaluator the SPLINE entity's
 * readers use, at `HATCH_TOL`. Its sampler subdivides each knot span by a BOUND
 * — the control points' distance from the chord, which the convex hull makes an
 * upper bound on the curve's — so it spends points where the curve bends and
 * none where it is straight, and every chord is within the tolerance of the
 * curve, rational or not.
 *
 * ⚠ A control net wins over fit points, as in ezdxf: when both are stated the
 * net IS the curve and the fit points are what it was made from. Fit points are
 * read only when there is no net — see `fitPointSpline`.
 *
 * ⚠ Weights are used whenever they are stated; a `rational` edge whose weights do
 * not number one per control point is broken, not polynomial.
 */
export function hatchSplineEdgeRun(edge: HatchSplineEdge, tolerance: number = HATCH_TOL): Point[] | null {
  let spline: BSpline | null;
  if (edge.controls.length) {
    if (edge.rational && edge.weights.length !== edge.controls.length) return null;
    spline = {
      degree: edge.degree,
      controls: edge.controls,
      knots: edge.knots,
      ...(edge.weights.length ? { weights: edge.weights } : {}),
    };
  } else {
    spline = fitPointSpline(edge.fitPoints, edge.startTangent, edge.endTangent);
  }
  if (!spline || bsplineRefusal(spline)) return null;
  const { points } = sampleBSplineWithin(spline, tolerance);
  return points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)) ? points : null;
}
