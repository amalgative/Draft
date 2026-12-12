import { pt, type Point } from "./vec";

/**
 * B-spline / NURBS evaluation, for reading DXF's SPLINE entity (spec.md §13.2).
 *
 * **This is not a curve type Draft has**, and it is deliberately not becoming
 * one. §5.8's spline is a uniform-knot INTERPOLATING cubic through fit points —
 * a different family from a NURBS, which is defined by control points the curve
 * does not pass through. This module exists so that a DXF spline can be READ,
 * by evaluating it and resampling; `plan.md` A6's "no hand-written NURBS kernel"
 * is untouched, because evaluating a curve is not modelling with one.
 *
 * de Boor's algorithm, in homogeneous coordinates so that a RATIONAL spline —
 * the R in NURBS, and how a DXF file expresses an exact circle or ellipse as a
 * spline — evaluates through the same path as a polynomial one rather than
 * through a special case.
 */

export interface BSpline {
  /** Degree, not order. DXF group 71 is the degree; a cubic is 3. */
  degree: number;
  controls: Point[];
  /** Clamped or not; length must be `controls.length + degree + 1`. */
  knots: number[];
  /** One per control point. Absent means all 1 — a polynomial B-spline. */
  weights?: number[];
}

/**
 * Is this a spline that can be evaluated at all?
 *
 * A REASON rather than a boolean, because the caller is a tolerant importer that
 * has to report what it skipped and why — a file whose knot count disagrees with
 * its control-point count is malformed, and saying so is more useful than
 * silently dropping a curve.
 */
export function bsplineRefusal(s: BSpline): string | null {
  if (!Number.isInteger(s.degree) || s.degree < 1) return "degree must be 1 or more";
  if (s.controls.length <= s.degree) {
    return `a degree-${s.degree} spline needs more than ${s.degree} control points`;
  }
  const expected = s.controls.length + s.degree + 1;
  if (s.knots.length !== expected) {
    return `expected ${expected} knots for ${s.controls.length} control points at degree ${s.degree}, found ${s.knots.length}`;
  }
  if (s.weights && s.weights.length !== s.controls.length) {
    return "there are weights, but not one per control point";
  }
  /**
   * ⚠⚠ **FINITENESS, and its absence produced a POINT AT THE ORIGIN.**
   *
   * The weight check below has required finite numbers since it was written.
   * Knots and controls were never checked, and a malformed curve does not fail
   * loudly — it evaluates:
   *
   * | input | `bsplineRefusal` | `bsplinePointAt(0.5)` |
   * |---|---|---|
   * | infinite END knots | accepted | **(0, 0)** |
   * | infinite trailing knot | accepted | **(0.75, 0.75)** |
   * | `-Infinity` leading knots | accepted | NaN |
   * | NaN or infinite control | accepted | NaN |
   *
   * The first two are the dangerous ones and the second is the worst of all: a
   * point at the origin, or a perfectly plausible point, from a curve that is
   * not a curve. It draws, it snaps, it exports, and nothing downstream
   * disagrees — which is the whole of *would anyone ever find out*. A NaN at
   * least announces itself wherever it lands.
   *
   * ⚠ Reachable from a FILE rather than only from a bug: a DXF or STEP whose
   * coordinates overflow, or arithmetic upstream that divided by a zero-length
   * span. Reported by the geometry-kernel session, which ran twelve adversarial
   * inputs through both implementations side by side; ten refused identically.
   *
   * ⚠ Checked BEFORE monotonicity, because a NaN knot passes a non-decreasing
   * test by being false in both directions — the comparison below cannot see it,
   * and would let it through to `findSpan`'s binary search as an unorderable
   * value.
   */
  if (!s.knots.every((k) => Number.isFinite(k))) {
    return "every knot must be a finite number";
  }
  if (!s.controls.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) {
    return "every control point must have finite coordinates";
  }
  if (!s.knots.every((k, i) => i === 0 || k >= s.knots[i - 1])) {
    return "the knot vector is not non-decreasing";
  }
  if (domainOf(s)[1] <= domainOf(s)[0]) return "the knot vector spans no parameter range";
  // The LAST span must be non-empty, and this is a narrower check than the
  // domain one above rather than the same check twice. A vector like
  // [0,0,0,1,1,1,1] at degree 2 spans [0, 1] perfectly well and is still
  // malformed: its end multiplicity is 4 where a clamped vector allows
  // degree + 1 = 3, so the final span has collapsed and the last control point
  // is unreachable. Evaluating it produces a curve that silently stops short of
  // its own geometry, which is worse than a skipped entity.
  //
  // ⚠⚠ **This sentence used to end "and it is the ONLY way to reach a zero-width
  // interval inside de Boor, which is why that function has no guard for one" —
  // and the check immediately below it is the proof that it was false.** A
  // collapsed START span reaches the same interval, was missing for the whole
  // life of this file, and was added without amending the claim six lines above
  // it. Anyone reading only this comment would conclude de Boor is safe for a
  // reason that stopped being true in the same commit that disproved it.
  //
  // ⚠ So: BOTH ends must be checked, they are checked here and below, and de
  // Boor's lack of a guard rests on the pair rather than on this one.
  const last = s.controls.length;
  if (s.knots[last - 1] >= s.knots[last]) {
    return "the last knot span is empty — the end multiplicity exceeds degree + 1";
  }
  // ⚠⚠ **The mirror of the check above, and it was missing for the whole life of
  // this file.** The comment above says a collapsed END span is "the ONLY way to
  // reach a zero-width interval inside de Boor". That was true of the end and
  // false of the start: `[0,0,0,0,1,1,1]` at degree 2 has start multiplicity 4
  // where a clamped vector allows degree + 1 = 3, `domainOf` returns a perfectly
  // good `[0, 1]`, the end check passes — and `findSpan` clamps to span `p`,
  // whose interval is `[0, 0]`, so de Boor divides by its width and the curve
  // evaluates to NaN. Draft ACCEPTED that vector and drew nothing, with no
  // reason given: §6.3's "unbuilt is not the same as refused", arriving through
  // the importer on a malformed DXF.
  //
  // Found by the geometry-kernel session, which refuses the same vector as
  // `collapsedStartSpan`, and reproduced here before being fixed.
  if (s.knots[s.degree] >= s.knots[s.degree + 1]) {
    return "the first knot span is empty — the start multiplicity exceeds degree + 1";
  }
  // ⚠ Positive weights are a REQUIREMENT, not a nicety, and `sampleBSplineWithin`
  // is why. Its bound rests on the convex-hull property, which holds for a
  // rational Bézier only when every weight is positive; a zero or negative
  // weight puts the curve outside the hull of its own control points and the
  // bound silently stops being one. A non-positive weight is also meaningless
  // geometry in every format Draft reads.
  if (s.weights && !s.weights.every((w) => w > 0 && Number.isFinite(w))) {
    return "every weight must be a positive, finite number";
  }
  return null;
}

/** The parameter range the curve is actually defined over. */
export function domainOf(s: BSpline): [number, number] {
  return [s.knots[s.degree], s.knots[s.controls.length]];
}

/**
 * The knot span containing `u`, by binary search.
 *
 * Clamped to the last non-empty span at the top of the domain, which is what
 * makes evaluating at the final knot return the last control point rather than
 * running off the end of the array.
 */
function findSpan(s: BSpline, u: number): number {
  const n = s.controls.length - 1;
  const p = s.degree;
  if (u >= s.knots[n + 1]) return n;
  if (u <= s.knots[p]) return p;
  let lo = p;
  let hi = n + 1;
  let mid = (lo + hi) >> 1;
  while (u < s.knots[mid] || u >= s.knots[mid + 1]) {
    if (u < s.knots[mid]) hi = mid;
    else lo = mid;
    mid = (lo + hi) >> 1;
  }
  return mid;
}

/**
 * The point at parameter `u`.
 *
 * Homogeneous throughout: each control point is carried as `(x·w, y·w, w)` and
 * divided at the end. That is the whole of what makes it rational, and doing it
 * this way rather than as a branch is why a weight of 1 costs nothing and needs
 * no separate path to be right.
 */
export function bsplinePointAt(s: BSpline, u: number): Point {
  const p = s.degree;
  const k = findSpan(s, u);

  const d: { x: number; y: number; w: number }[] = [];
  for (let j = 0; j <= p; j++) {
    const i = j + k - p;
    const w = s.weights?.[i] ?? 1;
    d.push({ x: s.controls[i].x * w, y: s.controls[i].y * w, w });
  }

  // **No zero-width guard, and that is a proof rather than an oversight.** At
  // stage `r` the interval is `[knots[i], knots[i + p - r + 1]]` for `i` from
  // `r + k - p` to `k`, so every one of them CONTAINS `[knots[k], knots[k+1]]` —
  // the span `findSpan` just returned, which is non-empty. The one way to reach
  // a degenerate interval is a collapsed final span, and `bsplineRefusal` turns
  // that away before it gets here. A guard was written first and removed: a
  // mutation pass showed it could take either answer with nothing noticing,
  // which is what a branch nothing can enter always looks like.
  for (let r = 1; r <= p; r++) {
    for (let j = p; j >= r; j--) {
      const i = j + k - p;
      const lo = s.knots[i];
      const hi = s.knots[i + p - r + 1];
      const a = (u - lo) / (hi - lo);
      d[j] = {
        x: (1 - a) * d[j - 1].x + a * d[j].x,
        y: (1 - a) * d[j - 1].y + a * d[j].y,
        w: (1 - a) * d[j - 1].w + a * d[j].w,
      };
    }
  }

  const out = d[p];
  // A zero total weight is a degenerate rational spline; returning the
  // unprojected point is meaningless but finite, which is what a tolerant
  // importer needs from a malformed file.
  return out.w === 0 ? pt(out.x, out.y) : pt(out.x / out.w, out.y / out.w);
}

/**
 * A control point carried through de Boor: `(x·w, y·w, w)`.
 *
 * Named because the derivative work below has to speak about the homogeneous
 * curve as a thing in its own right — its derivatives are what the quotient
 * rule needs, and they are not the derivatives of the curve you can see.
 */
interface HPoint {
  readonly x: number;
  readonly y: number;
  readonly w: number;
}

/** The control net in homogeneous form. A missing weight is 1. */
function homogeneous(s: BSpline): HPoint[] {
  return s.controls.map((c, i) => {
    const w = s.weights?.[i] ?? 1;
    return { x: c.x * w, y: c.y * w, w };
  });
}

/**
 * de Boor over an explicit homogeneous control net.
 *
 * Split out of `bsplinePointAt` so the derivative curves — which have their own
 * control points, their own knots and a lower degree — evaluate through the
 * SAME algorithm rather than a second copy of it. A second de Boor would be the
 * thing that disagrees with the first one about a repeated knot, eventually.
 */
function deBoorAt(
  controls: readonly HPoint[],
  knots: readonly number[],
  degree: number,
  u: number,
): HPoint {
  const n = controls.length - 1;
  const p = degree;
  // Span search, inlined against these arrays rather than against a `BSpline`.
  let k: number;
  if (u >= knots[n + 1]) k = n;
  else if (u <= knots[p]) k = p;
  else {
    let lo = p;
    let hi = n + 1;
    k = (lo + hi) >> 1;
    while (u < knots[k] || u >= knots[k + 1]) {
      if (u < knots[k]) hi = k;
      else lo = k;
      k = (lo + hi) >> 1;
    }
  }

  const d: HPoint[] = [];
  for (let j = 0; j <= p; j++) d.push(controls[j + k - p]);
  for (let r = 1; r <= p; r++) {
    for (let j = p; j >= r; j--) {
      const i = j + k - p;
      const lo = knots[i];
      const hi = knots[i + p - r + 1];
      const a = (u - lo) / (hi - lo);
      d[j] = {
        x: (1 - a) * d[j - 1].x + a * d[j].x,
        y: (1 - a) * d[j - 1].y + a * d[j].y,
        w: (1 - a) * d[j - 1].w + a * d[j].w,
      };
    }
  }
  return d[p];
}

/**
 * The control net and knots of the DERIVATIVE curve.
 *
 * A B-spline's derivative is another B-spline, one degree lower, with
 * `Q_i = p (P_{i+1} - P_i) / (u_{i+p+1} - u_{i+1})` and the first and last knots
 * dropped. Working this way rather than differentiating the basis functions is
 * what lets `deBoorAt` do the evaluating — the derivative is just another curve.
 *
 * ⚠ A zero-width knot interval yields a control point at infinity. It is skipped
 * to zero instead, which is the same tolerance `bsplinePointAt` shows a
 * degenerate rational: finite and meaningless beats NaN propagating into a
 * drawing. `bsplineRefusal` turns away the malformed vectors that can produce
 * one in the domain's interior.
 */
function differentiate(
  controls: readonly HPoint[],
  knots: readonly number[],
  degree: number,
): { controls: HPoint[]; knots: number[]; degree: number } {
  const p = degree;
  const out: HPoint[] = [];
  for (let i = 0; i + 1 < controls.length; i++) {
    const span = knots[i + p + 1] - knots[i + 1];
    const f = span === 0 ? 0 : p / span;
    out.push({
      x: f * (controls[i + 1].x - controls[i].x),
      y: f * (controls[i + 1].y - controls[i].y),
      w: f * (controls[i + 1].w - controls[i].w),
    });
  }
  return { controls: out, knots: knots.slice(1, -1), degree: p - 1 };
}

/**
 * Position and the first `order` derivatives at `u`, of the curve you can SEE.
 *
 * ⚠⚠ **The rational quotient rule is the whole of the difficulty, and getting it
 * wrong is invisible.** A NURBS is `C(u) = A(u) / w(u)` where `A` is the
 * homogeneous numerator. `A'` is NOT `C'` — for a weight of 1 everywhere they
 * happen to agree, which is exactly why a wrong implementation passes every test
 * written against a polynomial spline and then reports the wrong tangent on the
 * rational circle a DXF file expresses. The corrections are:
 *
 *     C'  = (A'  − w'·C) / w
 *     C'' = (A'' − 2·w'·C' − w''·C) / w
 *
 * ⚠ A curve of degree `p` has no meaningful derivative above `p`: the control
 * net runs out. Those come back as ZERO rather than as a refusal, because that
 * is the true answer — the second derivative of a straight line really is zero,
 * and a caller asking for curvature on one deserves the number rather than an
 * error.
 *
 * ⚠⚠ **`order` is 0, 1 or 2, enforced by the TYPE rather than by a runtime
 * check.** The general rule is a binomial sum over every lower derivative, and
 * writing it would be untested generality — nothing in Draft asks for a third.
 * `Curve` wants `at`, `deriv` and `deriv2` and no more. The first version of
 * this function took a plain `number` and silently returned a SHORTER array
 * above 2, which is the worst of the three options: a caller asking for four
 * got three and no reason. Widening this later is a deliberate act with its own
 * tests, not something a caller can trigger by passing a bigger number.
 */
export function bsplineDerivatives(s: BSpline, u: number, order: 0 | 1 | 2): Point[] {
  let cur = { controls: homogeneous(s), knots: s.knots as readonly number[], degree: s.degree };
  const h: HPoint[] = [];
  for (let k = 0; k <= order; k++) {
    if (cur.degree < 0 || cur.controls.length === 0) {
      h.push({ x: 0, y: 0, w: 0 });
      continue;
    }
    h.push(deBoorAt(cur.controls, cur.knots, cur.degree, u));
    if (k < order) cur = differentiate(cur.controls, cur.knots, cur.degree);
  }

  const w0 = h[0].w;
  // A zero total weight is a degenerate rational spline; the unprojected point
  // is meaningless but finite, which is what a tolerant importer needs.
  const out: Point[] = [w0 === 0 ? pt(h[0].x, h[0].y) : pt(h[0].x / w0, h[0].y / w0)];
  if (w0 === 0) {
    for (let k = 1; k <= order; k++) out.push(pt(0, 0));
    return out;
  }
  if (order >= 1) {
    out.push(pt((h[1].x - h[1].w * out[0].x) / w0, (h[1].y - h[1].w * out[0].y) / w0));
  }
  if (order >= 2) {
    out.push(
      pt(
        (h[2].x - 2 * h[1].w * out[1].x - h[2].w * out[0].x) / w0,
        (h[2].y - 2 * h[1].w * out[1].y - h[2].w * out[0].y) / w0,
      ),
    );
  }
  return out;
}

/** The tangent at `u`. Not a unit vector — it is dC/du. */
export function bsplineDeriv(s: BSpline, u: number): Point {
  return bsplineDerivatives(s, u, 1)[1];
}

/** The second derivative at `u`, for curvature. */
export function bsplineDeriv2(s: BSpline, u: number): Point {
  return bsplineDerivatives(s, u, 2)[2];
}

/**
 * Points along the curve, dense enough that the polyline through them never
 * departs from the curve by more than `tolerance`.
 *
 * ⚠⚠ **RENAMED, not re-parameterised, and that is deliberate.** The function
 * this replaces took `perSpan = 4` — a COUNT — in the same argument position
 * that now takes a DISTANCE. A caller left saying `4` would have gone on
 * compiling and silently meant "four units of error", which on a 100-unit curve
 * is no sampling at all. Renaming makes every call site a compiler error, so
 * each one is updated deliberately rather than by luck.
 *
 * ⚠⚠ **Why it was worth changing.** The fixed rate put FIVE points on a
 * single-span cubic and left the chord **4.7% of the curve's size** away from
 * it — and a single-span cubic is what `svgImport.ts` feeds this for every
 * bézier in every SVG. Measured, not estimated. The old note argued that
 * sampling per SPAN beats sampling uniformly over the domain, which is true and
 * is kept below; what it missed is that a span's own curvature varies, so a
 * fixed count per span is uniform sampling wearing a better argument.
 *
 * Subdivision is by FLATNESS: split a piece while its midpoint is further from
 * its chord than `tolerance`. That reads the curve's actual shape rather than
 * its knot structure, and it is why `bsplineDeriv2` had to exist first — the
 * flatness of a piece is what the second derivative describes.
 */
export function defaultSampleTolerance(s: BSpline): number {
  /**
   * ⚠ RELATIVE to the curve's own size, not absolute, because an importer does
   * not know the drawing's units. A tolerance of 0.01 is invisible on a
   * building and ruinous on a bolt, and a spline arrives from a file with no
   * statement of which it is. A fraction of the control net's diagonal bounds
   * the error at a knowable proportion either way — which is also what makes it
   * REPORTABLE under §13.2, where a fixed number would not be.
   *
   * ⚠⚠ **A thousandth, and the number survived being challenged with the wrong
   * data.** It was briefly changed to a 200th on the belief that the adaptive
   * sampler had made real files 6.8× heavier. **That figure was an assumption
   * dressed as a measurement** — it compared against "5 points per spline",
   * which is true of a single-span SVG bézier and wildly wrong for a DXF
   * spline, which carries around 32 knot spans. Measured properly against a
   * real architectural drawing with 6,740 control-point splines:
   *
   *     sampler                    vertices    mean/spline
   *     old fixed rate (4/span)     886,084          131.5
   *     adaptive at 1/1000          229,912           34.1
   *     adaptive at 1/200           227,420           33.7
   *
   * **The adaptive sampler is nearly FOUR TIMES LIGHTER than the fixed rate it
   * replaced, and more accurate.** The old rule spent points evenly whether a
   * span was straight or not; this one spends them where the curve bends. And
   * because the count is dominated by the knot structure rather than by the
   * tolerance, loosening from 1/1000 to 1/200 buys **1% of the weight for 4× the
   * error** — plainly the wrong trade once the real numbers are in.
   *
   * ⚠ On a single-span curve — every SVG bézier — this IS heavier than the
   * fixed rate: 33 points against 5. That is the case the fixed rate was worst
   * at, 4.678% error, and 64× the accuracy for 28 points is worth it.
   *
   * ⚠ **The flaw this does not fix, stated rather than hidden:** a purely
   * relative tolerance scales with the object, so the same 0.293% is half a
   * millimetre on a furniture symbol and three hundred millimetres on a
   * hundred-metre site curve. An absolute cap would bound that too, and it needs
   * a defensible absolute number that an importer — which does not know the
   * drawing's units — has no way to choose. Open.
   */
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const c of s.controls) {
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.x > maxX) maxX = c.x;
    if (c.y > maxY) maxY = c.y;
  }
  const diagonal = Math.hypot(maxX - minX, maxY - minY);
  // A degenerate net has no size to be relative to; the floor keeps the
  // subdivision terminating rather than running to the depth cap.
  return diagonal > 0 ? diagonal / 1000 : 1e-9;
}

/** A homogeneous point back in the plane. A degenerate `w` yields the origin
 * rather than an infinity, matching what `bsplinePointAt` shows a degenerate
 * rational: finite and meaningless beats NaN propagating into a drawing. */
function project(h: HPoint): Point {
  return h.w !== 0 ? { x: h.x / h.w, y: h.y / h.w } : { x: 0, y: 0 };
}

/**
 * Distance from a point to a SEGMENT, not to the infinite line.
 *
 * ⚠ The segment is the right one and the line is not. The chord is what the
 * sampler will actually emit, so a control point beyond either end is further
 * from the emitted geometry than its perpendicular offset suggests — the line
 * distance would under-report exactly where the piece doubles back, which is
 * the case the bound exists for. Distance to a segment is also convex, which is
 * what lets a maximum over the hull's VERTICES stand for a maximum over the
 * whole hull.
 */
function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * The blossom of a B-spline over one knot span, in homogeneous coordinates.
 *
 * This is `deBoorAt` with a DIFFERENT argument at each level instead of `u` at
 * every level — de Boor is the blossom's diagonal. Written as its own function
 * rather than by generalising `deBoorAt` in place, because `deBoorAt` is on the
 * path of every point evaluation in the app and this is not.
 */
function blossom(
  controls: readonly HPoint[],
  knots: readonly number[],
  degree: number,
  span: number,
  args: readonly number[],
): HPoint {
  const p = degree;
  const d: HPoint[] = [];
  for (let j = 0; j <= p; j++) d.push(controls[j + span - p]);
  for (let r = 1; r <= p; r++) {
    for (let j = p; j >= r; j--) {
      const i = j + span - p;
      const lo = knots[i];
      const hi = knots[i + p - r + 1];
      // A zero-width interval cannot occur inside the domain now that
      // `bsplineRefusal` turns away both collapsed end spans; guarded anyway so
      // a caller reaching this with an unchecked curve gets a finite answer.
      const a = hi > lo ? (args[r - 1] - lo) / (hi - lo) : 0;
      d[j] = {
        x: (1 - a) * d[j - 1].x + a * d[j].x,
        y: (1 - a) * d[j - 1].y + a * d[j].y,
        w: (1 - a) * d[j - 1].w + a * d[j].w,
      };
    }
  }
  return d[p];
}

/**
 * The Bézier control points of the piece of a B-spline over `[a, b]`.
 *
 * `b_i` is the blossom taken at `a` repeated `p - i` times and `b` repeated `i`
 * times — the standard identity, and the reason no knot insertion is needed
 * here. Extracting once per knot span and then subdividing the BÉZIER is what
 * makes the hull bound cheap: after this, the control net is the only thing
 * the sampler looks at.
 */
function bezierOfSpan(
  controls: readonly HPoint[],
  knots: readonly number[],
  degree: number,
  a: number,
  b: number,
): HPoint[] {
  const p = degree;
  const n = controls.length - 1;
  // The span containing [a, b]. `a` is a break, so it is the span starting at
  // it — clamped at the top exactly as `findSpan` clamps.
  let span: number;
  if (a >= knots[n + 1]) span = n;
  else if (a <= knots[p]) span = p;
  else {
    let lo = p;
    let hi = n + 1;
    span = (lo + hi) >> 1;
    while (a < knots[span] || a >= knots[span + 1]) {
      if (a < knots[span]) hi = span;
      else lo = span;
      span = (lo + hi) >> 1;
    }
  }
  const out: HPoint[] = [];
  for (let i = 0; i <= p; i++) {
    const args: number[] = [];
    for (let j = 0; j < p - i; j++) args.push(a);
    for (let j = 0; j < i; j++) args.push(b);
    out.push(blossom(controls, knots, p, span, args));
  }
  return out;
}

/**
 * de Casteljau at the parameter midpoint, returning both halves.
 *
 * In HOMOGENEOUS coordinates, so a rational curve subdivides by the same code
 * as a polynomial one — the weights are carried along as a third coordinate and
 * projected only when the bound is taken.
 */
function subdivide(pts: readonly HPoint[]): [HPoint[], HPoint[]] {
  const n = pts.length;
  const left: HPoint[] = [pts[0]];
  const right: HPoint[] = new Array<HPoint>(n);
  right[n - 1] = pts[n - 1];
  const cur: HPoint[] = pts.slice();
  for (let r = 1; r < n; r++) {
    for (let i = 0; i < n - r; i++) {
      cur[i] = {
        x: (cur[i].x + cur[i + 1].x) / 2,
        y: (cur[i].y + cur[i + 1].y) / 2,
        w: (cur[i].w + cur[i + 1].w) / 2,
      };
    }
    left.push(cur[0]);
    right[n - 1 - r] = cur[n - r - 1];
  }
  return [left, right];
}

/**
 * The result of sampling, and `withinTolerance` is the point of it.
 *
 * ⚠⚠ **The sampler used to return a bare `Point[]`, which made a miss
 * indistinguishable from a success.** The depth cap ends the recursion with
 * `depth >= MAX_DEPTH || bound <= tol`, so a piece that has NOT converged is
 * emitted anyway — a best-effort answer presented as an exact one, which is
 * §13.2's whole subject. Measured on a symmetric cubic: inside tolerance at
 * 1e-6, and stuck at 2.9e-7 for 1e-8, 1e-9 and 1e-10 however tight the request.
 *
 * ⚠ With `defaultSampleTolerance` the cap is not reachable — that tolerance is
 * about a thousandth of the curve's size and the cap binds nearer a
 * hundred-millionth. **That is exactly why the flag exists rather than a
 * comment saying so:** "unreachable at today's default" is a property of the
 * default, and the day someone tightens it the guarantee would fail silently.
 */
/**
 * Split a curve at `u` into two curves that together ARE it.
 *
 * ⚠⚠ **§5.8 refuses TRIM on a spline because *"a sub-range of a curve through
 * its points is not a curve through any subset of them"* — and that is a
 * statement about FIT POINTS.** It is not true here. A NURBS split by knot
 * insertion yields two NURBS of the same degree that are exactly the original
 * over their halves: nothing is re-fitted and nothing is approximated.
 *
 * ⚠ **Measured: 16 of the corpus's 10,194 splines carry fit points — 0.16%.** The
 * refusal is right for those and wrong for the other 10,178, which is why this
 * exists.
 *
 * ## ⚠⚠ HOMOGENEOUS, and it is the whole correctness argument
 *
 * Boehm's recurrence run on `controls` while ignoring `weights` produces a curve
 * with **the right degree, the right knot vector and the right control-point
 * count — and a different shape.** Every structural check passes. On a circle it
 * stops being a circle, slightly, and it looks right in a screenshot.
 *
 * ⚠ So this runs on `homogeneous()`, the same net `bsplinePointAt` evaluates,
 * and projects at the end. A weight of 1 costs nothing and needs no branch,
 * which is the same reason the evaluator is built that way.
 */
export function splitBSpline(s: BSpline, u: number): [BSpline, BSpline] | null {
  const [lo, hi] = domainOf(s);
  // ⚠ The ENDS are not a split. Returning a degenerate half with no control
  // points would be a curve that evaluates to nothing, which is worse than a
  // refusal the caller can report.
  if (!(u > lo) || !(u < hi)) return null;
  const p = s.degree;

  let knots = [...s.knots];
  let net = homogeneous(s);

  /** How many times `u` already appears — an existing knot needs fewer inserts. */
  let multiplicity = 0;
  for (const k of knots) if (k === u) multiplicity++;

  // Boehm, once per insertion. ⚠ Inserting p−multiplicity times leaves `u` with
  // multiplicity p, which is exactly the condition under which the net splits:
  // the curve becomes interpolating there and the two halves share that point.
  for (let insert = multiplicity; insert < p; insert++) {
    const span = findSpan({ ...s, controls: net.map(project), knots }, u);
    const next: HPoint[] = [];
    for (let i = 0; i <= net.length; i++) {
      if (i <= span - p) {
        next.push(net[i]);
      } else if (i >= span + 1) {
        next.push(net[i - 1]);
      } else {
        const denom = knots[i + p] - knots[i];
        // A zero span cannot contribute; `alpha` is 0 there by convention and
        // the point is carried through unchanged rather than dividing by zero.
        const a = denom === 0 ? 0 : (u - knots[i]) / denom;
        const prev = net[i - 1];
        const cur = net[i];
        next.push({
          x: a * cur.x + (1 - a) * prev.x,
          y: a * cur.y + (1 - a) * prev.y,
          w: a * cur.w + (1 - a) * prev.w,
        });
      }
    }
    net = next;
    knots = [...knots.slice(0, span + 1), u, ...knots.slice(span + 1)];
  }

  // The first knot equal to `u`: the p copies start here, and the shared control
  // point is the one before them.
  const j = knots.indexOf(u);

  const asCurve = (hs: HPoint[], ks: number[]): BSpline => {
    const out: BSpline = { degree: p, controls: hs.map(project), knots: ks };
    // ⚠ Weights are carried only when the source had them. A polynomial curve
    // that came back with an all-ones `weights` array would be a different
    // OBJECT for the same curve, and `FitPointSpline`-style presence checks
    // elsewhere key on whether a field is there.
    if (s.weights) out.weights = hs.map((h) => h.w);
    return out;
  };

  return [
    asCurve(net.slice(0, j), [...knots.slice(0, j + p), u]),
    asCurve(net.slice(j - 1), [u, ...knots.slice(j)]),
  ];
}

/**
 * Append a span to a clamped curve, leaving the original portion UNTOUCHED.
 *
 * ⚠⚠ **The original is preserved by CONSTRUCTION, not by tolerance**, and that is
 * the whole reason this is a knot operation rather than a fitting one. Dropping
 * one copy of the end knot — multiplicity `p+1` down to `p` — and appending
 * `p+1` copies of the new end leaves **every basis function over the original
 * domain identical**, so the existing control points keep both their positions
 * and their meaning.
 *
 * ⚠ Worked through on a quadratic, which is the case where it is checkable by
 * hand. `[0,0,0,1,1,1]` becomes `[0,0,0,1,1,2,2,2]`; over `[0,1)` the new
 * `N_{2,2}` is `t²`, exactly as before, because the basis functions of the two
 * appended control points are supported entirely on `[1,2)`.
 *
 * ⚠⚠ **Reducing the multiplicity FURTHER does not work** and it is worth
 * recording, because it is the obvious next step and it silently changes the
 * curve: at multiplicity `p−1` the same `N_{2,2}` becomes `t²/2`. **The curve a
 * drafter already had would move.**
 *
 * ⚠ **So the KNOT STRUCTURE alone gives C0, and higher continuity has to come
 * from where the caller puts the new points.** That is a real constraint on this
 * function and not on the feature: `continueBSpline` passes the continuation's
 * OWN control points, which are determined rather than chosen, so the curve it
 * builds is C^∞ at the join by identity. **A caller placing points freely gets
 * C0 and should not assume otherwise.**
 *
 * ⚠ `newControls` must be exactly `degree` points — the last of them is the new
 * end and lies ON the curve, since the result is clamped there.
 *
 * Returns null when the curve is not clamped at that end, rather than producing
 * something whose original half has quietly moved.
 */
export function prolongBSpline(
  s: BSpline,
  newEnd: number,
  newControls: readonly Point[],
  newWeights?: readonly number[],
): BSpline | null {
  const p = s.degree;
  const n = s.controls.length - 1;
  if (newControls.length !== p) return null;
  const [, hi] = domainOf(s);
  if (!(newEnd > hi)) return null;
  // ⚠ CLAMPED, checked rather than assumed: the construction above is a
  // statement about a curve whose end knot has multiplicity p+1. On anything
  // else the appended span would change the shape before the join.
  for (let i = n + 1; i <= n + p + 1; i++) if (s.knots[i] !== hi) return null;
  if ((newWeights === undefined) !== (s.weights === undefined)) return null;
  if (newWeights && newWeights.length !== p) return null;

  return {
    degree: p,
    controls: [...s.controls, ...newControls],
    knots: [
      ...s.knots.slice(0, n + 1),
      ...Array<number>(p).fill(hi),
      ...Array<number>(p + 1).fill(newEnd),
    ],
    ...(s.weights && newWeights ? { weights: [...s.weights, ...newWeights] } : {}),
  };
}

/**
 * The curve's OWN continuation past its end, as one longer curve.
 *
 * ⚠⚠ **Nothing is invented.** §5.8's objection — *"a longer curve is not a spline
 * through the same points"* — is about FIT POINTS. A clamped B-spline's last span
 * is a polynomial, and that polynomial is defined everywhere; continuing it is
 * recovering what the curve already is, not choosing one of several curves that
 * would do. **This is the same argument that let TRIM cut, at the other end.**
 *
 * ⚠ **It also keeps the house rule.** A line extends along its infinite line, an
 * arc round its own circle, an ellipse round its ellipse. A spline extends along
 * its own continuation, and every other reading breaks that pattern.
 *
 * ## ⚠⚠ Why divergence is not the objection it looks like
 *
 * A cubic past its end knot diverges fast, and that was the argument against
 * this — **but EXTEND stops at a cutter and can never run unbounded.** The
 * distance is whatever the drafter's boundary is. Divergence is a property of
 * extending FAR, which this cannot do.
 *
 * ## The construction
 *
 * The appended control points are the **blossom of the last span**, taken at the
 * new knot tuples. That is the defining identity of a B-spline's control net, so
 * the extended curve reproduces the same polynomial by construction rather than
 * by fitting to samples of it.
 *
 * ⚠ Homogeneous throughout, so a rational curve continues as a rational curve
 * and its weights continue with it — a weight is blossomed exactly like a
 * coordinate.
 */
export function continueBSpline(s: BSpline, newEnd: number): BSpline | null {
  const p = s.degree;
  const n = s.controls.length - 1;
  const [, hi] = domainOf(s);
  if (!(newEnd > hi)) return null;
  for (let i = n + 1; i <= n + p + 1; i++) if (s.knots[i] !== hi) return null;

  // The knot vector the prolonged curve will have. Built here because the new
  // control points are blossoms taken AT ITS tuples.
  const knots = [
    ...s.knots.slice(0, n + 1),
    ...Array<number>(p).fill(hi),
    ...Array<number>(p + 1).fill(newEnd),
  ];

  const net = homogeneous(s);
  const controls: Point[] = [];
  const weights: number[] = [];
  for (let i = n + 1; i <= n + p; i++) {
    // ⚠ `span = n` — the LAST span. Its polynomial is the one being continued,
    // and blossoming any other span would extend a different piece of the curve.
    const h = blossom(net, s.knots, p, n, knots.slice(i + 1, i + p + 1));
    controls.push(project(h));
    weights.push(h.w);
  }

  return {
    degree: p,
    controls: [...s.controls, ...controls],
    knots,
    ...(s.weights ? { weights: [...s.weights, ...weights] } : {}),
  };
}

/**
 * The same curve, parameterised backwards.
 *
 * ⚠ **EXTEND takes either end** — `line` reads `nearA`, `arc` reads `nearStart`
 * — and `continueBSpline` only grows the top of the domain. Reversing, growing,
 * and reversing back is how the far end is reached without a second
 * continuation written mirror-image, which is the copy that eventually disagrees
 * with the first about a repeated knot.
 *
 * ⚠ The knot vector is reflected about the domain rather than merely reversed,
 * so the result occupies the SAME `[lo, hi]` and `reverse(reverse(s))` is the
 * identity — asserted, because a reflection that is off by the domain offset
 * still round-trips if you compose it with itself.
 */
export function reverseBSpline(s: BSpline): BSpline {
  const [lo, hi] = domainOf(s);
  const sum = lo + hi;
  return {
    degree: s.degree,
    controls: [...s.controls].reverse(),
    knots: [...s.knots].map((_, i) => sum - s.knots[s.knots.length - 1 - i]),
    ...(s.weights ? { weights: [...s.weights].reverse() } : {}),
  };
}

/**
 * The curve's own continuation BEFORE its start, as one longer curve.
 *
 * ⚠⚠ **The original portion keeps its parameters**, which is why this is not
 * simply reverse-continue-reverse. Reversing back leaves the whole curve
 * reflected about the GROWN domain, so the original geometry lands at
 * `[lo+d, hi+d]` — the shape is right and every parameter has moved. **A caller
 * that then asserts "unchanged at the same `t`" would be comparing two different
 * places on the curve**, and TRIM's own guarantee next door is exactly that
 * assertion.
 *
 * ⚠ So the knots are translated back by the amount grown, leaving `[newStart,
 * hi]` with the original at `[lo, hi]` where it was.
 */
export function continueBSplineBefore(s: BSpline, newStart: number): BSpline | null {
  const [lo, hi] = domainOf(s);
  if (!(newStart < lo)) return null;
  const grown = continueBSpline(reverseBSpline(s), hi + (lo - newStart));
  if (!grown) return null;
  const flipped = reverseBSpline(grown);
  const shift = -(lo - newStart);
  return { ...flipped, knots: flipped.knots.map((k) => k + shift) };
}

/**
 * How far past its end a curve's continuation can possibly matter.
 *
 * ⚠⚠ **EXTEND has to be EXHAUSTIVE or it lies.** Line EXTEND substitutes into
 * the infinite line's equation; arc EXTEND searches the whole circle. Both find
 * every boundary there is. **A spline's continuation is unbounded, so a search
 * that marches a fixed distance and stops would report "no boundary there" when
 * it means "I did not look far enough" — two different facts through one
 * sentence, which is the defect this repository fixed in the STEP reporting path
 * on the same day.**
 *
 * So the search gets a PROVABLE limit instead of a chosen one, and it is the
 * smaller of two things:
 *
 * ## ⚠ 1. Where the curve can still be inside the cutters' bounding box
 *
 * A crossing lies on a cutter, so it lies in `box`. In the last span's own
 * parameter τ the curve is `X(τ)/W(τ)`, so `x ≥ xmin` is `X − xmin·W ≥ 0` — a
 * polynomial. **Every real root of it obeys Cauchy's bound**, `1 + max|aᵢ|/|aₙ|`,
 * so beyond the largest such bound over all four box edges the curve is
 * permanently outside and no crossing can exist. **No root-finding needed.**
 *
 * ## ⚠⚠ 2. Where the curve STOPS EXISTING — a rational curve has poles
 *
 * `W(τ) = 0` is a pole: the point runs to infinity and past it the curve is on
 * the other branch, which is not "far away" — **it is not the curve at all.**
 * Measured on a quadratic with unit end weights, `W` has real roots exactly when
 * the middle weight is ≥ 1:
 *
 * ```
 * w = √½   no pole          w = 2      pole at 1.366
 * w = 1    no pole          w = 1000   pole at 1.0005  ⚠ reach is 0.05%
 * ```
 *
 * ⚠ **The box bound alone is not enough, because a pole leaves every box.** The
 * pole is found by positivity rather than by solving: in Bernstein form over a
 * span, `W`'s coefficients ARE the weights, so **all-positive weights prove `W`
 * has no root there** — a convex combination of positive numbers. Growing the
 * span until a weight turns non-positive brackets the first pole, and bisection
 * on that bracket locates it.
 *
 * ⚠ **Nothing in the real drawings can reach this**: all 10,194 of their splines
 * are polynomial, so `W ≡ 1`. It fires on imported rational geometry and on
 * nothing in the corpus — which is exactly why it is tested rather than commented.
 */
export interface ContinuationReach {
  /** The largest parameter past the end worth searching. */
  readonly limit: number;
  /**
   * The box bound alone, ignoring any pole.
   *
   * ⚠ Kept separately so a caller can look PAST a pole to find out whether the
   * boundary is out there at all. **"Your curve reaches it only through
   * infinity" and "there is no boundary that way" are different sentences, and
   * a caller that cannot tell them apart says the wrong one.**
   */
  readonly boxLimit: number;
  /**
   * Where the continuation ceases to exist, if it does before `limit`.
   *
   * ⚠ Not a search limitation. **A cutter beyond this is unreachable because the
   * drafter's own curve ends there**, which is a different sentence from "no
   * boundary in that direction" and wants a different one.
   */
  readonly poleAt: number | null;
}

/** Binomials to degree 12; a spline beyond that is refused long before here. */
function binomial(n: number, k: number): number {
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

/** Bernstein coefficients to power-basis coefficients, lowest order first. */
function powerBasis(bernstein: readonly number[]): number[] {
  const p = bernstein.length - 1;
  const out: number[] = [];
  for (let k = 0; k <= p; k++) {
    let sum = 0;
    for (let i = 0; i <= k; i++) {
      sum += (-1) ** (k - i) * binomial(k, i) * bernstein[i];
    }
    out.push(binomial(p, k) * sum);
  }
  return out;
}

/** Cauchy's bound: every real root `r` obeys `|r| ≤ 1 + max|aᵢ|/|aₙ|`. */
function rootBound(coefficients: readonly number[]): number {
  let top = coefficients.length - 1;
  while (top > 0 && coefficients[top] === 0) top--;
  if (top === 0) return 1;
  let biggest = 0;
  for (let i = 0; i < top; i++) biggest = Math.max(biggest, Math.abs(coefficients[i]));
  return 1 + biggest / Math.abs(coefficients[top]);
}

/** The last span's Bézier control points, homogeneous, in its own τ ∈ [0,1]. */
function lastSpanBezier(s: BSpline): { points: HPoint[]; from: number; width: number } {
  const p = s.degree;
  const n = s.controls.length - 1;
  const [, hi] = domainOf(s);
  const from = s.knots[n];
  const net = homogeneous(s);
  const points: HPoint[] = [];
  for (let i = 0; i <= p; i++) {
    const args = [...Array<number>(p - i).fill(from), ...Array<number>(i).fill(hi)];
    points.push(blossom(net, s.knots, p, n, args));
  }
  return { points, from, width: hi - from };
}

export function continuationReach(
  s: BSpline,
  box: { minX: number; minY: number; maxX: number; maxY: number },
): ContinuationReach {
  const [, hi] = domainOf(s);
  const { points, from, width } = lastSpanBezier(s);
  const toT = (tau: number): number => from + tau * width;

  const X = powerBasis(points.map((h) => h.x));
  const Y = powerBasis(points.map((h) => h.y));
  const W = powerBasis(points.map((h) => h.w));
  const minus = (a: readonly number[], b: readonly number[], k: number): number[] =>
    a.map((v, i) => v - k * b[i]);

  let tau = 1;
  for (const poly of [
    minus(X, W, box.minX),
    minus(X, W, box.maxX),
    minus(Y, W, box.minY),
    minus(Y, W, box.maxY),
  ]) {
    tau = Math.max(tau, rootBound(poly));
  }
  const limit = Math.max(hi, toT(tau));

  // ⚠ The pole, by POSITIVITY rather than by solving. `continueBSpline`'s
  // appended weights are `W`'s Bernstein coefficients over the grown span, and a
  // convex combination of positive numbers cannot be zero — so all-positive
  // proves there is no pole, and the first non-positive one brackets it.
  if (!s.weights) return { limit, boxLimit: limit, poleAt: null };
  const positiveTo = (end: number): boolean => {
    const grown = continueBSpline(s, end);
    return grown !== null && (grown.weights ?? []).every((w) => w > 0);
  };
  if (positiveTo(limit)) return { limit, boxLimit: limit, poleAt: null };
  let good = hi;
  let bad = limit;
  for (let i = 0; i < 80; i++) {
    const mid = (good + bad) / 2;
    if (positiveTo(mid)) good = mid;
    else bad = mid;
  }
  return { limit: good, boxLimit: limit, poleAt: good };
}

export interface BSplineSampling {
  readonly points: Point[];
  /**
   * False when the depth cap ended a piece that had not converged.
   *
   * ⚠⚠ **This is a promise, not a measurement, and the two directions are not
   * symmetric.** `true` means every piece met the tolerance and the result is
   * guaranteed. `false` means at least one piece was cut off, so the sampler
   * **cannot promise** — NOT that the result actually misses. Measured on a
   * rational cubic with weights spanning 1e-3..1e3 at a tolerance of 1e-6: the
   * cap fired and the polyline still came out at 6.9e-7, inside the request.
   *
   * Read it as "was this checked all the way down", and treat a `false` as a
   * loss to report rather than as a proven error.
   */
  readonly withinTolerance: boolean;
}

export function sampleBSplineWithin(s: BSpline, tolerance: number): BSplineSampling {
  const [lo, hi] = domainOf(s);
  const tol = tolerance > 0 ? tolerance : 1e-6;

  // Knots first: a B-spline is one polynomial piece per span and turns only at
  // the knots, so they are the one place a sample is never wasted. Duplicates
  // are what pin the curve down, not extra places to sample.
  const breaks: number[] = [lo];
  for (const k of s.knots) {
    if (k > breaks[breaks.length - 1] + 1e-12 && k < hi) breaks.push(k);
  }
  breaks.push(hi);

  const out: Point[] = [bsplinePointAt(s, lo)];

  /**
   * ⚠ A depth CAP, and it is not a tolerance in disguise. Each level doubles
   * the point count, so 12 is 4096 points per span — far past anything a
   * drafter can use and still finite for a curve with a cusp, where the
   * deviation bound can never be satisfied because the true deviation does not
   * fall as the piece shrinks.
   */
  const MAX_DEPTH = 12;
  let capped = false;

  /**
   * ⚠⚠ **THIS WAS A PROBE AND IT HAD TO BECOME A BOUND.**
   *
   * The original test measured one point — the curve at the parameter midpoint
   * against the chord's midpoint — and split while that distance exceeded the
   * tolerance. Its comment claimed the measure was *"never smaller than"* the
   * true point-segment distance. **That claim was false, and it is what made
   * the defect invisible.** On a curve with a symmetric span the two midpoints
   * COINCIDE: for the S-curve below, `C(1.5)` is exactly the midpoint of the
   * chord from `C(1)` to `C(2)`, so the test read `0` and the span was emitted
   * whole while deviating from it by `0.2494`.
   *
   * ```
   * degree 3, controls (0,0) (1,6) (2,-6) (3,6) (4,-6) (5,0)
   * knots [0,0,0,0,1,2,3,3,3,3]
   * ```
   *
   * ⚠⚠ **Tightening the tolerance never helped**, which is the part worth
   * remembering: at 1e-2, 1e-3, 1e-4 and 1e-6 the error stayed 0.2494 and not
   * one of the 5278 points landed inside that span, because the decision was
   * taken at depth 0 and the extra budget was spent elsewhere. A probe that can
   * read zero on a curve that is not flat is not a conservative measure with a
   * bad constant — it is blind in a whole direction, and more probes only make
   * it rarer. **Found by the geometry-kernel session's independent
   * implementation, which hit the identical failure with THREE probes.**
   *
   * What replaces it never looks at the curve at all. A rational Bézier with
   * positive weights lies inside the convex hull of its control points, and
   * distance to a segment is convex, so the furthest CONTROL POINT from the
   * chord is an upper bound on the furthest CURVE point from it. Symmetry
   * cannot fool a bound that is not sampling anything. `bsplineRefusal` now
   * requires the positive weights this rests on.
   */
  const emitBezier = (pts: readonly HPoint[], depth: number): void => {
    const a = project(pts[0]);
    const b = project(pts[pts.length - 1]);
    let bound = 0;
    for (let i = 1; i + 1 < pts.length; i++) {
      const d = distanceToSegment(project(pts[i]), a, b);
      if (d > bound) bound = d;
    }
    if (bound <= tol) {
      out.push(b);
      return;
    }
    if (depth >= MAX_DEPTH) {
      // Emitted anyway — but no longer silently. The caller is told, and §13.2
      // decides what to do about it.
      capped = true;
      out.push(b);
      return;
    }
    const [left, right] = subdivide(pts);
    emitBezier(left, depth + 1);
    emitBezier(right, depth + 1);
  };

  const net = homogeneous(s);
  for (let i = 0; i + 1 < breaks.length; i++) {
    emitBezier(bezierOfSpan(net, s.knots, s.degree, breaks[i], breaks[i + 1]), 0);
  }
  return { points: out, withinTolerance: !capped };
}

