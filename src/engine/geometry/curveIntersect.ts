import {
  arcPointAt,
  arcSweep,
  pointAtAngle,
  tangentAtAngle,
  type Arc,
} from "./arc";
import {
  ellipseDerivativeAt,
  ellipsePointAt,
  ellipseSweep,
  flattenEllipse,
  type Ellipse,
} from "./ellipse";
import {
  cubicAt,
  cubicDerivativeAt,
  cubicSecondDerivativeAt,
  splineSpans,
  type Spline,
} from "./spline";
import {
  bsplineDeriv,
  bsplineDeriv2,
  bsplinePointAt,
  defaultSampleTolerance,
  domainOf,
  sampleBSplineWithin,
  type BSpline,
} from "./bspline";
import { arcArc, circleCircle, lineArc, lineLine } from "./intersect";
import {
  arcOf,
  bsplineOf,
  ellipseOf,
  polylineSegments,
  regionSegments,
  splineOf,
  entityBounds,
  type Entity,
  type FitPointSpline,
} from "../scene/entity";
import { asLongSegment } from "./xline";
import type { Bounds } from "../viewport/camera";

/**
 * How far a construction line is taken to reach when it is intersected.
 *
 * A fixed region rather than the drawing's, because `curvesOf` takes one entity
 * and has no drawing to ask. Large enough to cover any plausible model and small
 * enough that a float still resolves millimetres inside it.
 */
/**
 * The fallback region an infinite line is stood in for, when the caller cannot say
 * where the other geometry is.
 *
 * ⚠⚠ **This used to be the ONLY region, under a comment claiming the reach was
 * "derived from where the other geometry is". It was not** — it was derived from
 * this constant, and `asLongSegment` turns it into a segment reaching about
 * ±1.13e8 from the line's own point. **Measured 2026-09-17: a crossing at 1e8 was
 * found and one at 1.2e8 was silently missed**, along with everything beyond.
 * 1.13e8 mm is 113 km, which a survey or site drawing in millimetres reaches.
 *
 * ⛔ `intersectEntities` now passes the OTHER entity's bounds, which is what that
 * comment always claimed. This remains for callers holding a single entity —
 * `offset` and `trim` — where there is no other geometry to derive anything from.
 */
const XLINE_REACH = { minX: -1e7, minY: -1e7, maxX: 1e7, maxY: 1e7 };

/**
 * ⚠ An xline's own bounds are GENUINELY INFINITE (§5.9), so intersecting two of
 * them would hand `asLongSegment` an infinite span and produce `NaN` endpoints. A
 * non-finite box falls back to the constant, which is exactly what it is for.
 */
const finiteOr = (box: Bounds, fallback: Bounds): Bounds =>
  Number.isFinite(box.minX) &&
  Number.isFinite(box.minY) &&
  Number.isFinite(box.maxX) &&
  Number.isFinite(box.maxY)
    ? box
    : fallback;
import { dist, EPS, pt, sub, type Point } from "./vec";

/**
 * Where two curves cross (spec.md §2.5's Intersection snap, §6.8's TRIM).
 *
 * **Why this exists.** `intersect.ts` solves the line/arc family exactly and
 * knows nothing else, so the Intersection snap silently ignored ellipses and
 * splines and TRIM refused them. Both were recorded as gaps, and both traced to
 * the same absence: nothing computed where a conic or a cubic crosses another
 * curve.
 *
 * **The exact solvers are kept.** Line × line is a two-by-two solve and arc ×
 * arc is a circle intersection; replacing either with a numeric search would
 * trade precision for uniformity in the cases that need precision most, since
 * every drawing is mostly lines and arcs. This module dispatches to them and
 * uses the general path only when one side is a curve they cannot express.
 *
 * **The general path is sample-then-refine**, which is the honest way to
 * intersect two arbitrary parametric curves. Flatten both, find where the
 * polylines cross to locate each root's neighbourhood, then Newton on the
 * two-by-two system `A(u) − B(v) = 0` to land on the true crossing. The sampling
 * decides WHICH roots are found and the refinement decides how accurate each one
 * is; conflating the two — taking the polyline crossing as the answer — is what
 * makes a snap marker sit visibly off the geometry at high zoom.
 */

/**
 * A curve as this module needs it: a parameterisation and a way to sample it.
 *
 * `deriv2` is here rather than in a second abstraction because a curve you can
 * differentiate twice is a curve whose CURVATURE you can ask for, and §6.7's
 * offset needs exactly that — the offset of a curve degenerates where its
 * curvature is tighter than the offset distance. Two parameterisations of the
 * same ellipse, one per consumer, is how the two would drift apart.
 */
export interface Curve {
  /** Point at `u ∈ [0,1]` across the whole curve. */
  at(u: number): Point;
  /** Derivative with respect to `u`. Not a unit vector. */
  deriv(u: number): Point;
  /** Second derivative with respect to `u`. */
  deriv2(u: number): Point;
  /** A polyline approximation, each point tagged with its own `u`. */
  samples(tolerance: number): { u: number; p: Point }[];
  /**
   * Parameter values in (0,1) where the curve's own structure changes — a
   * NURBS's interior knots. Absent when it has none to declare.
   *
   * ⚠⚠ **A UNIFORM scan cannot see a feature narrower than its step**, and real
   * drawings have them. Measured on `basement_v1`: 126 of 1,753 splines have an
   * end knot span narrower than `offsetCurve`'s 1/512 scan step — the narrowest
   * is 7.26e-5, twenty-seven times finer — and the second derivative half a span
   * in is a hundred and fifty times its value at the end. A scan that steps over
   * that span understates the peak curvature, and `regularity` then ACCEPTS an
   * offset distance it should refuse, producing a self-intersecting offset with
   * nothing to say so.
   *
   * This is the curve telling a sampler where to look, rather than the sampler
   * guessing finer and hoping. Optional because a line, an arc and an ellipse
   * have no interior structure to declare — the answer for them is genuinely
   * "nowhere", not "unknown".
   */
  readonly breaks?: readonly number[];
}

const lineCurve = (a: Point, b: Point): Curve => ({
  at: (u) => pt(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u),
  deriv: () => sub(b, a),
  deriv2: () => pt(0, 0),
  samples: () => [
    { u: 0, p: a },
    { u: 1, p: b },
  ],
});

const arcCurve = (arc: Arc): Curve => {
  const sweep = arcSweep(arc);
  return {
    at: (u) => arcPointAt(arc, u),
    deriv: (u) => {
      const t = tangentAtAngle(arc.startAngle + sweep * u);
      return pt(t.x * arc.radius * sweep, t.y * arc.radius * sweep);
    },
    // Straight at the centre, with magnitude r·sweep² — the centripetal term.
    deriv2: (u) => {
      const a = arc.startAngle + sweep * u;
      const k = -arc.radius * sweep * sweep;
      return pt(Math.cos(a) * k, Math.sin(a) * k);
    },
    samples: (tol) => {
      // Enough steps that the chord's sagitta stays inside the tolerance —
      // the same bound `tessellateArc` uses, restated here because this needs
      // the parameter of each sample and that does not.
      const r = Math.max(arc.radius, EPS);
      const step = 2 * Math.acos(Math.max(-1, Math.min(1, 1 - Math.min(tol, r) / r)));
      const n = Math.max(4, Math.ceil(sweep / Math.max(step, 1e-4)));
      return Array.from({ length: n + 1 }, (_, i) => ({
        u: i / n,
        p: pointAtAngle(arc.center, arc.radius, arc.startAngle + (sweep * i) / n),
      }));
    },
  };
};

const ellipseCurve = (e: Ellipse): Curve => {
  const start = e.startParam ?? 0;
  const sweep = ellipseSweep(e);
  return {
    at: (u) => ellipsePointAt(e, start + sweep * u),
    deriv: (u) => {
      const d = ellipseDerivativeAt(e, start + sweep * u);
      return pt(d.x * sweep, d.y * sweep);
    },
    // E(p) − C is a cosine and a sine of the two axis vectors, so its second
    // derivative in `p` is its own negative; the chain rule adds sweep².
    deriv2: (u) => {
      const r = sub(ellipsePointAt(e, start + sweep * u), e.center);
      return pt(-r.x * sweep * sweep, -r.y * sweep * sweep);
    },
    // `flattenEllipse` walks the sweep uniformly in the parameter, so the i-th
    // of n+1 points is at u = i/n — which is what lets the samples carry their
    // own `u` without re-deriving it.
    samples: (tol) => {
      const points = flattenEllipse(e, tol);
      const n = points.length - 1;
      return points.map((p, i) => ({ u: n > 0 ? i / n : 0, p }));
    },
  };
};

/**
 * A spline as one curve over `[0,1]`, spans equally weighted.
 *
 * Its samples are NOT uniform in `u` — `flattenSpline` subdivides adaptively —
 * so each one's parameter has to be reconstructed from which span it came from.
 * Sampling per span rather than reusing the flatten is simpler and gives the
 * same curve.
 */
/**
 * A NURBS as a `Curve`, reparameterised to `u in [0,1]`.
 *
 * ⚠ The derivatives are CHAIN-RULE scaled by the domain width. Without that the
 * intersector's Newton step is wrong by a constant factor on any curve whose
 * knot vector does not happen to span exactly 1 — which is most of them, and
 * the error is invisible because the meet-test still rejects the bad answers.
 */
const nurbsCurve = (s: BSpline): Curve => {
  const [lo, hi] = domainOf(s);
  const w = hi - lo;
  const at = (u: number) => bsplinePointAt(s, lo + w * Math.max(0, Math.min(1, u)));
  return {
    at,
    deriv: (u) => {
      const d = bsplineDeriv(s, lo + w * Math.max(0, Math.min(1, u)));
      return pt(d.x * w, d.y * w);
    },
    deriv2: (u) => {
      const d = bsplineDeriv2(s, lo + w * Math.max(0, Math.min(1, u)));
      return pt(d.x * w * w, d.y * w * w);
    },
    samples: (tolerance) => {
      const ps = sampleBSplineWithin(s, tolerance > 0 ? tolerance : defaultSampleTolerance(s)).points;
      const n = Math.max(1, ps.length - 1);
      return ps.map((p, i) => ({ u: i / n, p }));
    },
    // ⚠ The INTERIOR knots, normalised onto [0,1] and deduplicated — a repeated
    // knot is one break, not several. The ends are excluded because every
    // uniform scan already lands on 0 and 1; what it misses is between them.
    breaks: [...new Set(s.knots.filter((k) => k > lo && k < hi).map((k) => (k - lo) / w))].sort(
      (a, b) => a - b,
    ),
  };
};

const splineCurve = (s: Spline): Curve => {
  const spans = splineSpans(s);
  const n = Math.max(spans.length, 1);
  const locate = (u: number) => {
    const scaled = Math.max(0, Math.min(1, u)) * n;
    const i = Math.min(n - 1, Math.floor(scaled));
    return { i, t: scaled - i };
  };
  return {
    at: (u) => {
      const { i, t } = locate(u);
      return spans.length ? cubicAt(spans[i], t) : (s.points[0] ?? pt(0, 0));
    },
    deriv: (u) => {
      const { i, t } = locate(u);
      if (!spans.length) return pt(1, 0);
      const d = cubicDerivativeAt(spans[i], t);
      return pt(d.x * n, d.y * n);
    },
    deriv2: (u) => {
      const { i, t } = locate(u);
      if (!spans.length) return pt(0, 0);
      const d = cubicSecondDerivativeAt(spans[i], t);
      return pt(d.x * n * n, d.y * n * n);
    },
    samples: (tol) => {
      const out: { u: number; p: Point }[] = [];
      spans.forEach((span, i) => {
        // The span's OWN curve, not the chord between its fit points: a chord
        // would miss every bulge, and the crossing search would then look for
        // roots in the wrong place.
        flattenCubic(span, tol).forEach(({ t, p }, k) => {
          if (i > 0 && k === 0) return; // the previous span already ended here
          out.push({ u: (i + t) / n, p });
        });
      });
      return out.length ? out : [{ u: 0, p: s.points[0] ?? pt(0, 0) }];
    },
  };
};

/** Adaptive samples of one Bézier span, each tagged with its own `t`. */
function flattenCubic(
  c: { p0: Point; p1: Point; p2: Point; p3: Point },
  tol: number,
): { t: number; p: Point }[] {
  // Uniform in `t` at a count derived from the control polygon's length. The
  // adaptive splitter in `spline.ts` does not report parameters, and a crossing
  // search needs them; a slightly denser uniform sample costs nothing here
  // because the refinement below is what decides accuracy.
  const size =
    dist(c.p0, c.p1) + dist(c.p1, c.p2) + dist(c.p2, c.p3);
  const n = Math.max(8, Math.min(256, Math.ceil(Math.sqrt(size / Math.max(tol, EPS)))));
  return Array.from({ length: n + 1 }, (_, i) => ({
    t: i / n,
    p: cubicAt(c, i / n),
  }));
}

/**
 * An entity as curves — several for a polyline, one for everything else.
 *
 * Returns an empty list for anything that is not line work: a hatch's outline
 * belongs to its boundary entities, a dimension is annotation, and a solid is a
 * body. Those are the same exclusions the Intersection snap already made by
 * omission; making them explicit is what lets the caller stop special-casing.
 */
export function curvesOf(e: Entity, near: Bounds = XLINE_REACH): Curve[] {
  switch (e.type) {
    case "xline": {
      // As a LONG SEGMENT, which for an intersection IS the line: the segment is
      // derived from where the other geometry is (`asLongSegment`), so a
      // crossing this misses is one that does not exist within reach of anything
      // in the drawing. Teaching the whole family what an infinite curve is
      // would be a much larger change for an answer that cannot differ.
      const [a, b] = asLongSegment(e, finiteOr(near, XLINE_REACH));
      return [lineCurve(a, b)];
    }
    case "line":
      return [lineCurve(e.a, e.b)];
    case "circle":
      return [arcCurve({ center: e.center, radius: e.radius, startAngle: 0, endAngle: 0 })];
    case "arc":
      return [arcCurve(arcOf(e))];
    case "ellipse":
      return [ellipseCurve(ellipseOf(e))];
    case "spline":
      return [e.nurbs ? nurbsCurve(bsplineOf(e.nurbs)) : splineCurve(splineOf(e as FitPointSpline))];
    case "polyline":
      return polylineSegments(e).map((seg) =>
        seg.arc ? arcCurve(seg.arc) : lineCurve(seg.a, seg.b),
      );
    // §5.14: every segment of every loop. A region's boundary is geometry a
    // drafter snaps to and cuts against, holes included — TRIM refuses a region
    // as a TARGET, and that is a different question from whether it can be a
    // cutting edge, which it can.
    case "region":
      return regionSegments(e).map((seg) =>
        seg.arc ? arcCurve(seg.arc) : lineCurve(seg.a, seg.b),
      );
    default:
      return [];
  }
}

/**
 * ⛔⛔ **A BOUNDING-VOLUME HIERARCHY OVER ONE POLYLINE'S SEGMENTS, because both
 * passes below were QUADRATIC and one of them is on the snap path.**
 *
 * Measured 2026-09-03, two ellipses through Draft's own samplers:
 *
 * | tolerance | segment pairs | time |
 * |---|---|---|
 * | 1e-3 | 0.7M | 147 ms |
 * | **1e-4 (the default)** | 7.4M | **1367 ms** |
 * | 1e-5 | 73.6M | **13.5 s** |
 *
 * Sample count goes as the inverse square root of the tolerance, so the cost
 * goes as its inverse — linearly, all the way down. ⚠⚠ **`intersectionsAmong`
 * runs this pairwise over the entities near the cursor, on every snap query**,
 * so hovering where two ellipses sit cost over a second per mouse move. The 3D
 * pane's tolerance is `max(halfHeight / 500, 1e-6)` — zoom-derived, and its
 * floor extrapolates to roughly two minutes for a single pair.
 *
 * ⚠ Found by the geometry-kernel session, whose mutation run sat for
 * thirty-one minutes on one mutant. A vitest per-test timeout cannot stop this:
 * the timeout fires from the event loop and the loop is blocked inside one
 * synchronous call.
 *
 * ⚠⚠ **Rejection by box is EXACT, not a heuristic.** Two segments can only
 * meet if their boxes overlap, and a point can only be within `tolerance` of a
 * segment if it is within `tolerance` of that segment's box. So nothing is
 * traded for the speed — this is the same answer, computed by not asking most
 * of the questions.
 */
interface Bvh {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  /** Segment indices `[lo, hi)` — a segment `j` spans `pts[j]` to `pts[j + 1]`. */
  readonly lo: number;
  readonly hi: number;
  readonly left?: Bvh;
  readonly right?: Bvh;
}

function buildBvh(pts: readonly { p: Point }[], lo: number, hi: number): Bvh {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let j = lo; j < hi; j++) {
    for (const q of [pts[j].p, pts[j + 1].p]) {
      if (q.x < minX) minX = q.x;
      if (q.y < minY) minY = q.y;
      if (q.x > maxX) maxX = q.x;
      if (q.y > maxY) maxY = q.y;
    }
  }
  // ⚠ Split by INDEX rather than by median coordinate. The segments are ordered
  // along the curve, so a contiguous run is already spatially local — the thing
  // a median split has to discover. It also keeps the build linear.
  if (hi - lo <= 8) return { minX, minY, maxX, maxY, lo, hi };
  const mid = (lo + hi) >> 1;
  return {
    minX, minY, maxX, maxY, lo, hi,
    left: buildBvh(pts, lo, mid),
    right: buildBvh(pts, mid, hi),
  };
}

/** Every segment index whose box comes within `pad` of the given box. */
function nearBox(
  node: Bvh,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  pad: number,
  out: (j: number) => boolean | void,
): boolean | void {
  if (
    node.maxX + pad < minX ||
    node.minX - pad > maxX ||
    node.maxY + pad < minY ||
    node.minY - pad > maxY
  ) {
    return;
  }
  if (!node.left || !node.right) {
    for (let j = node.lo; j < node.hi; j++) {
      if (out(j) === true) return true;
    }
    return;
  }
  if (nearBox(node.left, minX, minY, maxX, maxY, pad, out) === true) return true;
  if (nearBox(node.right, minX, minY, maxX, maxY, pad, out) === true) return true;
}

/**
 * How much of `A`'s LENGTH runs ALONG `B` rather than crossing it, as a fraction.
 *
 * ⚠⚠ **Coincidence is agreement over an INTERVAL. A tangency is agreement at a
 * POINT.** That distinction is the whole detector, and it is why this measures
 * a parameter SPAN rather than counting close samples: near a tangency the two
 * curves separate quadratically, so a handful of samples sit within tolerance
 * and the span they cover is ~0; where the curves are genuinely the same, the
 * span is the whole domain. Counting samples instead would make the threshold a
 * function of the sampler's density, which is a different quantity that happens
 * to correlate.
 *
 * ⚠⚠ **MEASURED IN SPACE, NOT IN PARAMETER, and the difference is a defect this
 * fix caused and a reference-kernel fixture found.** The first version accumulated
 * `u`, and near a CUSP a curve covers a lot of parameter while barely moving: a line
 * through a cusp had three samples within tolerance spanning `u` 0.49→0.51 —
 * **exactly the 2% threshold** — so the pair was called coincident and
 * `intersectCurves` returned nothing, suppressing a real root before Newton was
 * ever reached. In LENGTH that same run is about 1e-4 of a curve 12 long, which
 * is 1e-5 — five orders under the threshold, and not a tuning question.
 *
 * ⚠ It is also the parameterisation-independent measure, which is the property
 * that makes the threshold mean the same thing on every curve. A parameter
 * fraction is an ADJACENT quantity: it agrees with length on a uniform curve and
 * diverges exactly where curves are interesting.
 *
 * Returns the longest contiguous run as a fraction of `A`'s sampled length.
 */
function coincidentSpan(
  sa: { u: number; p: Point }[],
  sb: { u: number; p: Point }[],
  tolerance: number,
  tree: Bvh,
): number {
  const near = (q: Point): boolean => {
    let hit = false;
    nearBox(tree, q.x, q.y, q.x, q.y, tolerance, (j) => {
      if (pointToSegment(q, sb[j].p, sb[j + 1].p) <= tolerance) {
        hit = true;
        return true;
      }
    });
    return hit;
  };
  let total = 0;
  for (let i = 0; i + 1 < sa.length; i++) total += dist(sa[i].p, sa[i + 1].p);
  if (total <= 0) return 0;

  let best = 0;
  let run = 0;
  let inside = false;
  for (let i = 0; i < sa.length; i++) {
    if (near(sa[i].p)) {
      if (inside && i > 0) run += dist(sa[i - 1].p, sa[i].p);
      inside = true;
      best = Math.max(best, run);
    } else {
      inside = false;
      run = 0;
    }
  }
  return best / total;
}

/** Distance from a point to a segment. */
function pointToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist(p, a);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * ⚠⚠ **BOTH DIRECTIONS, because an intersection is symmetric and this measure
 * is not.** `coincidentSpan` is expressed in the FIRST curve's parameter, so a
 * short arc lying on a long ellipse covers all of the arc and almost none of the
 * ellipse. Measured 2026-09-03 before this was fixed: a full ellipse against an
 * arc covering 1.6% of it returned **31 points one way round and 0 the other**,
 * and 0.5% gave 9 against 0. **The answer depended on argument order**, which no
 * caller could reasonably expect and no test had asked about.
 *
 * Found by a mutation that SURVIVED: raising the threshold from 0.02 to 0.99
 * changed nothing, because every coincidence case here was an exact duplicate
 * spanning the whole domain. The partial overlap — the case the geometry-kernel
 * session explicitly named as untested — was missing, and it was hiding this.
 */
function runTogether(
  sa: { u: number; p: Point }[],
  sb: { u: number; p: Point }[],
  tolerance: number,
  treeA: Bvh,
  treeB: Bvh,
): boolean {
  if (coincidentSpan(sa, sb, tolerance, treeB) >= COINCIDENT_SPAN) return true;
  return coincidentSpan(sb, sa, tolerance, treeA) >= COINCIDENT_SPAN;
}

/**
 * ⚠⚠ **A run this long is not a crossing, and answering with points is a lie.**
 *
 * 2% of the domain. A tangency produces ~0 and identical curves produce 1.0, so
 * anything in between is a wide margin rather than a tuned constant. Checked
 * against the hardest case available: two unit circles tangent to 1e-6, where
 * the curves are within the default 1e-4 tolerance over roughly a thousandth of
 * the domain — fifty times under this threshold and still resolving to the
 * single root it should.
 */
const COINCIDENT_SPAN = 0.02;

/**
 * Do these two curves run along each other over an interval?
 *
 * Exported because the honest answer to "where do they cross" is then NEITHER a
 * list of points NOR an empty list — it is "that question has no finite answer
 * here" — and only a CALLER can say that in its own words. `intersectCurves`
 * returns nothing in this case, which is the right value for a snap marker and
 * for a TRIM cut list; this predicate is how a command can also say why.
 */
export function curvesRunTogether(a: Curve, b: Curve, tolerance = 1e-4): boolean {
  const sa = a.samples(tolerance);
  const sb = b.samples(tolerance);
  if (sa.length < 2 || sb.length < 2) return false;
  return runTogether(sa, sb, tolerance, buildBvh(sa, 0, sa.length - 1), buildBvh(sb, 0, sb.length - 1));
}

/** Where the two curves cross, refined. `u` and `v` are their own parameters. */
export function intersectCurves(
  a: Curve,
  b: Curve,
  tolerance = 1e-4,
): { u: number; v: number; point: Point }[] {
  const sa = a.samples(tolerance);
  const sb = b.samples(tolerance);

  /**
   * ⚠⚠ **Two curves that run along each other have INFINITELY many crossings,
   * and this used to answer with a scatter of them.** Measured 2026-09-03 on
   * the production path: two identical ellipses produced **994 points in 201
   * ms** and two identical splines **767** — every sample where the polylines
   * touched, refined into a "root" and kept because each was far enough from
   * the last to survive deduplication. `snap.ts` runs this over EVERY PAIR of
   * entities, and duplicate geometry is ordinary in an imported drawing.
   *
   * ⚠ The exact line/arc/circle solvers returned 0 for the same input, so the
   * answer to one question depended on which entity type asked it. Returning
   * nothing here makes the two paths agree. **It is still not a true answer** —
   * `curvesRunTogether` is exported so a caller can say what actually happened,
   * which is a thing only a caller can word.
   */
  if (sa.length < 2 || sb.length < 2) return [];
  const treeA = buildBvh(sa, 0, sa.length - 1);
  const treeB = buildBvh(sb, 0, sb.length - 1);

  /**
   * ⚠ The cheapest rejection of all, and the one that matters most in a real
   * drawing: two curves whose whole extents do not come within `tolerance` of
   * each other cannot meet, and `intersectionsAmong` asks about every pair of
   * entities near the cursor — most of which are nowhere near each other.
   */
  if (
    treeA.maxX + tolerance < treeB.minX ||
    treeA.minX - tolerance > treeB.maxX ||
    treeA.maxY + tolerance < treeB.minY ||
    treeA.minY - tolerance > treeB.maxY
  ) {
    return [];
  }

  if (runTogether(sa, sb, tolerance, treeA, treeB)) return [];

  const out: { u: number; v: number; point: Point }[] = [];

  for (let i = 0; i + 1 < sa.length; i++) {
    const ax0 = Math.min(sa[i].p.x, sa[i + 1].p.x);
    const ax1 = Math.max(sa[i].p.x, sa[i + 1].p.x);
    const ay0 = Math.min(sa[i].p.y, sa[i + 1].p.y);
    const ay1 = Math.max(sa[i].p.y, sa[i + 1].p.y);
    nearBox(treeB, ax0, ay0, ax1, ay1, 0, (j) => {
      const hit = lineLine(sa[i].p, sa[i + 1].p, sb[j].p, sb[j + 1].p, true, true);
      if (!hit) return;
      // The polyline crossing locates the root; it is not the answer. Taking it
      // as one puts the snap marker visibly off the geometry at high zoom.
      const refined = refine(
        a,
        b,
        sa[i].u + (sa[i + 1].u - sa[i].u) * hit.t1,
        sb[j].u + (sb[j + 1].u - sb[j].u) * hit.t2,
      );
      if (refined) push(out, refined, tolerance);
    });
  }
  return out;
}

/**
 * Newton on `A(u) − B(v) = 0`, a two-by-two system.
 *
 * The Jacobian's columns are the two derivatives, so the step is one 2×2 solve.
 * Bails out when the derivatives are parallel, which is a TANGENCY: the root is
 * double and the Jacobian singular, so the step would be a division by nearly
 * zero. That is a NUMERICAL guard and not what makes a tangency come out sane —
 * measured, removing it changes no answer, because the deduplication below
 * collapses the cluster of candidates a near-tangency produces and the
 * meet-on-both-curves check rejects whatever wanders. It is kept because a
 * division by zero producing NaN would propagate silently into a snap position,
 * which is a worse failure than a rejected candidate.
 *
 * What IS load-bearing about a tangency is the invariant the tests pin: at most
 * ONE point, and if there is one it is the true touch — never a scatter along
 * the arc where the two curves run close.
 */
function refine(
  a: Curve,
  b: Curve,
  u0: number,
  v0: number,
): { u: number; v: number; point: Point } | null {
  let u = u0;
  let v = v0;
  for (let i = 0; i < 24; i++) {
    const pa = a.at(u);
    const pb = b.at(v);
    const fx = pa.x - pb.x;
    const fy = pa.y - pb.y;
    if (Math.hypot(fx, fy) < 1e-12) break;
    const da = a.deriv(u);
    const db = b.deriv(v);
    const det = da.x * -db.y - -db.x * da.y;
    /**
     * ⚠ Bails out when the derivatives are parallel, which is a TANGENCY: the
     * root is double and the Jacobian singular, so the step would be a division
     * by nearly zero. It is a NUMERICAL guard: a division by zero producing NaN
     * would propagate silently into a snap position, which is worse than a
     * rejected candidate.
     *
     * ⚠⚠ **This line was suspected of a cusp defect on 2026-09-03 and is
     * INNOCENT.** A line through a cusp did return no root, and `|C'| = 0`
     * there makes this guard the obvious culprit. It was not: `coincidentSpan`
     * was measuring its run in PARAMETER, a cusp covers parameter while barely
     * moving, and the pair was called coincident before refinement began.
     *
     * ⚠ Two alternatives were written, measured and REMOVED, because on every
     * case available they change no answer: `break` in place of `return null`,
     * and a bracketed ternary search for where Newton cannot go. **A change that
     * no measurement distinguishes is not an improvement**, whatever the
     * reasoning that produced it. ⚠⚠ Deleting the guard outright is a different
     * thing again and was briefly done here by accident — the suite stayed green
     * while `du` and `dv` divided by ~0, because the meet-test below cleans up
     * after them. Green is not the same as correct.
     */
    if (Math.abs(det) < 1e-12) return null;
    const du = (-fx * -db.y - -db.x * -fy) / det;
    const dv = (da.x * -fy - -fx * da.y) / det;
    u += du;
    v += dv;
    if (Math.abs(du) + Math.abs(dv) < 1e-14) break;
  }
  const clampedU = Math.max(0, Math.min(1, u));
  const clampedV = Math.max(0, Math.min(1, v));
  const point = a.at(clampedU);
  // The one test that decides whether this is a crossing: the two curves must
  // actually MEET at the answer. It catches both ways Newton can go wrong —
  // converging to a point on one curve that is merely near the other, and
  // walking off the end of either, where clamping puts the two at endpoints
  // that do not coincide. That second case is what makes TRIM's boundaries the
  // entities on SCREEN rather than the infinite curves through them.
  //
  // A GUARD rather than a tested branch: the sampler only proposes candidates
  // between points that already lie on both polylines, so reaching it needs a
  // coarser sampler than this one has. It is kept because the alternative is a
  // silent wrong answer if that ever changes.
  if (dist(point, b.at(clampedV)) > 1e-6) return null;
  return { u: clampedU, v: clampedV, point };
}

/** Add unless an equal crossing is already there — samples find each root twice. */
function push(
  out: { u: number; v: number; point: Point }[],
  hit: { u: number; v: number; point: Point },
  tolerance: number,
): void {
  const near = Math.max(tolerance, 1e-9);
  if (out.some((o) => dist(o.point, hit.point) <= near)) return;
  out.push(hit);
}

/** Is this an entity the exact line/arc solvers already cover completely? */
const classic = (e: Entity): boolean =>
  e.type === "line" || e.type === "arc" || e.type === "circle" || e.type === "polyline";

/**
 * Where two ENTITIES cross.
 *
 * Dispatches: the classic family keeps its exact solvers, and anything
 * involving an ellipse or a spline goes through the general path. One function
 * for callers, so neither the snap nor TRIM has to know which case it is in.
 */
export function intersectEntities(a: Entity, b: Entity, tolerance = 1e-4): Point[] {
  if (classic(a) && classic(b)) return classicHits(a, b);
  const out: Point[] = [];
  /*
   * ⚠⚠ **Each entity's curves are built against the OTHER one's bounds.** An
   * infinite line has to become a segment somewhere, and the only region that can
   * matter is where the thing it is crossed with actually is. Passing its own
   * bounds, or a constant, is how a crossing beyond that constant goes missing
   * with nothing saying so.
   */
  const nearA = entityBounds(b);
  const nearB = entityBounds(a);
  for (const ca of curvesOf(a, nearA)) {
    for (const cb of curvesOf(b, nearB)) {
      for (const h of intersectCurves(ca, cb, tolerance)) {
        if (!out.some((p) => dist(p, h.point) <= tolerance)) out.push(h.point);
      }
    }
  }
  return out;
}

/**
 * How two COLLINEAR segments meet: over an interval, at one point, or not at all.
 *
 * The exact counterpart of `coincidentSpan` for the classic path, which cannot
 * afford to sample: `intersectEntities` runs over every pair of entities on the
 * snap path. Collinear AND overlapping — parallel-but-apart is not this, and
 * touching end-to-end at a single point is a crossing, not a run.
 */
function collinearRelation(
  p: { a: Point; b: Point },
  q: { a: Point; b: Point },
): { kind: "overlap" } | { kind: "touch"; point: Point } | null {
  const ux = p.b.x - p.a.x;
  const uy = p.b.y - p.a.y;
  const len = Math.hypot(ux, uy);
  if (len <= 1e-12) return null;
  const cross = (r: Point) => Math.abs((r.x - p.a.x) * uy - (r.y - p.a.y) * ux) / len;
  if (cross(q.a) > 1e-9 || cross(q.b) > 1e-9) return null;
  const along = (r: Point) => ((r.x - p.a.x) * ux + (r.y - p.a.y) * uy) / (len * len);
  const [s0, s1] = [along(q.a), along(q.b)].sort((m, n) => m - n);
  const lo = Math.max(0, s0);
  const hi = Math.min(1, s1);
  if (hi - lo > 1e-9) return { kind: "overlap" };
  /**
   * ⚠⚠ **Collinear and meeting at ONE point, which `lineLine` cannot report.**
   * Its determinant is zero for any parallel pair, so it returns nothing and
   * two lines drawn end to end had NO intersection at their join — measured at
   * HEAD before this change, and an everyday drafting case: the INT snap simply
   * was not there. A shared endpoint is a crossing, not a run, and it is the
   * one place the two are distinguished by a single number.
   */
  if (Math.abs(hi - lo) <= 1e-9) {
    return { kind: "touch", point: { x: p.a.x + ux * lo, y: p.a.y + uy * lo } };
  }
  return null;
}

/** The exact solvers, over every segment and arc span of both entities. */
function classicHits(a: Entity, b: Entity): Point[] {
  const out: Point[] = [];
  /**
   * ⚠⚠ **This path did not deduplicate, and the general path does.** A polyline
   * meets its neighbour at a VERTEX, so a crossing there is found once from each
   * adjacent segment and pushed twice. Measured 2026-09-03: a line through an
   * L-shaped polyline's corner returned **2** points, two polylines meeting at
   * one vertex returned **2**, and a circle through a corner returned **4** —
   * every one of them an ordinary drafting situation, not an adversarial case.
   * The consequence is two identical snap candidates at one place and a repeated
   * TRIM cut parameter.
   *
   * ⚠ The epsilon is TIGHT, and deliberately not the `tolerance` the general
   * path dedups with. These roots come from exact solvers, so a duplicate is the
   * SAME root computed twice and differs only in the last bits; two roots
   * 1e-5 apart are two real roots and must survive. The general path needs a
   * loose epsilon for the opposite reason — its roots are Newton-refined from
   * samples, so one root can be found twice with genuine spread. **Same word,
   * two different jobs.**
   */
  const add = (p: Point): void => {
    if (out.some((q) => dist(q, p) <= 1e-9)) return;
    out.push(p);
  };
  const segs = (e: Entity): { a: Point; b: Point }[] => {
    if (e.type === "line") return [{ a: e.a, b: e.b }];
    if (e.type === "polyline") return polylineSegments(e).filter((s) => !s.arc);
    return [];
  };
  const arcs = (e: Entity): Arc[] => {
    if (e.type === "arc") return [arcOf(e)];
    if (e.type === "circle")
      return [{ center: e.center, radius: e.radius, startAngle: 0, endAngle: 0 }];
    if (e.type === "polyline")
      return polylineSegments(e)
        .map((s) => s.arc)
        .filter((x): x is Arc => x !== null);
    return [];
  };

  for (const sa of segs(a)) {
    for (const sb of segs(b)) {
      const rel = collinearRelation(sa, sb);
      if (rel) {
        // An overlap has infinitely many meetings and is reported as none, for
        // the reason `intersectCurves` gives. A touch is a single real crossing.
        if (rel.kind === "touch") add(rel.point);
        continue;
      }
      const h = lineLine(sa.a, sa.b, sb.a, sb.b, true, true);
      if (h) add(h.point);
    }
    for (const ab of arcs(b)) for (const h of lineArc(sa.a, sa.b, ab, true)) add(h.point);
  }
  for (const aa of arcs(a)) {
    for (const sb of segs(b)) for (const h of lineArc(sb.a, sb.b, aa, true)) add(h.point);
    for (const ab of arcs(b)) {
      const full = (x: Arc) => x.startAngle === x.endAngle;
      // ⚠ NO guard for two identical circles here, and that is checked rather
      // than assumed: `circleCircle` already returns nothing for a concentric
      // pair (`if (isZero(d)) return []; // concentric`), and `arcArc` the same.
      // A guard was written here first and a mutation run showed it SURVIVED
      // being deleted — it never fired. **Dead code with a confident comment is
      // worse than no code**: the next reader takes it for the thing that makes
      // the case safe.
      const hits =
        full(aa) && full(ab)
          ? circleCircle(aa.center, aa.radius, ab.center, ab.radius)
          : arcArc(aa, ab);
      for (const h of hits) add(h.point);
    }
  }
  return out;
}
