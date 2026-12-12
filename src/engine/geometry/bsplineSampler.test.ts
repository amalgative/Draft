import { describe, expect, it } from "vitest";
import {
  bsplinePointAt,
  defaultSampleTolerance,
  bsplineRefusal,
  sampleBSplineWithin,
  type BSpline,
} from "./bspline";

/**
 * `sampleBSplineWithin` must stay INSIDE the tolerance it is given.
 *
 * ⚠⚠ **The whole file exists because it did not.** The original test measured
 * the curve at one parameter — the midpoint — against the chord's midpoint, and
 * its comment claimed that distance was *"never smaller than"* the true
 * point-segment distance. On a symmetric span the two midpoints COINCIDE, so
 * the test read zero and the span was emitted as a single chord it deviated
 * from by 0.2494. **Tightening the tolerance never helped**, because the
 * decision was taken at depth 0.
 *
 * ⚠⚠ **A probe cannot be fixed by adding probes.** The geometry-kernel session
 * found this independently and had hit the same failure with THREE probes. What
 * replaces it is a BOUND that never looks at the curve: a rational Bézier with
 * positive weights lies inside the convex hull of its control points, so the
 * furthest control point from the chord bounds the furthest curve point from
 * it. Symmetry cannot fool something that is not sampling.
 *
 * ⚠ **The oracle here is a DENSE INDEPENDENT MEASUREMENT**, not the sampler's
 * own bound. Asking the bound whether the bound held would be the round trip
 * compared to itself. Every test below walks the true curve at 20001 parameters
 * and measures to the emitted polyline.
 */

/** Distance from a point to a segment — the emitted geometry, not a line. */
function segDist(p: Point2, a: Point2, b: Point2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = dx * dx + dy * dy;
  if (l === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
interface Point2 {
  x: number;
  y: number;
}

/**
 * The worst distance from the TRUE curve to the emitted polyline.
 *
 * ⚠ **Linear, not quadratic, and that is a correctness matter rather than a
 * speed one.** The obvious form — every curve sample against every segment —
 * is 20001 x 5069 distance calls on the finest case, which took long enough to
 * straddle vitest's default timeout and made this file fail one run in five. A
 * FLAKY test of a correctness fix is worse than no test: it trains the reader
 * to re-run until green. Both walks are ordered by parameter, so the nearest
 * segment index is non-decreasing and a moving window finds it.
 *
 * ⚠ The window is wide (64) and the pointer only ever advances to the argmin,
 * so a piece where the polyline doubles back cannot strand it. `expect` calls
 * below still compare against the sampler's STATED tolerance, never against its
 * own bound.
 */
function worstError(s: BSpline, pts: readonly Point2[], steps = 20000): number {
  const [lo, hi] = [s.knots[s.degree], s.knots[s.controls.length]];
  const segs = pts.length - 1;
  let worst = 0;
  let at = 0;
  for (let i = 0; i <= steps; i++) {
    const c = bsplinePointAt(s, lo + ((hi - lo) * i) / steps);
    let best = Infinity;
    let bestAt = at;
    const from = Math.max(0, at - 64);
    const to = Math.min(segs, at + 64);
    for (let j = from; j < to; j++) {
      const d = segDist(c, pts[j], pts[j + 1]);
      if (d < best) {
        best = d;
        bestAt = j;
      }
    }
    at = bestAt;
    if (best > worst) worst = best;
  }
  return worst;
}

/**
 * ⚠⚠ THE CURVE THAT DEFEATED THE PROBE. `C(1.5)` is EXACTLY the midpoint of the
 * chord from `C(1)` to `C(2)`, so the old flatness test read `0.00e+0`.
 */
const S_CURVE: BSpline = {
  degree: 3,
  controls: [
    { x: 0, y: 0 }, { x: 1, y: 6 }, { x: 2, y: -6 },
    { x: 3, y: 6 }, { x: 4, y: -6 }, { x: 5, y: 0 },
  ],
  knots: [0, 0, 0, 0, 1, 2, 3, 3, 3, 3],
};

/** The exact unit circle as a rational quadratic — weights that are not 1. */
const CIRCLE: BSpline = {
  degree: 2,
  controls: [
    { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }, { x: -1, y: 1 }, { x: -1, y: 0 },
    { x: -1, y: -1 }, { x: 0, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 0 },
  ],
  weights: [1, Math.SQRT1_2, 1, Math.SQRT1_2, 1, Math.SQRT1_2, 1, Math.SQRT1_2, 1],
  knots: [0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4],
};

describe("the fixture is the trap it is named for", () => {
  it("⚠⚠ the symmetric span's midpoint IS its chord's midpoint", () => {
    // If this ever stops holding, the regression test below stops testing the
    // regression and silently becomes an ordinary accuracy check.
    const a = bsplinePointAt(S_CURVE, 1);
    const m = bsplinePointAt(S_CURVE, 1.5);
    const b = bsplinePointAt(S_CURVE, 2);
    expect(m.x).toBeCloseTo((a.x + b.x) / 2, 12);
    expect(m.y).toBeCloseTo((a.y + b.y) / 2, 12);
    // ...and the span is NOT flat, which is what made the reading a lie.
    expect(worstError(S_CURVE, [a, b], 2000)).toBeGreaterThan(0.2);
  });
});

describe("⚠⚠ the sampler stays inside its tolerance", () => {
  for (const tol of [1e-2, 1e-3, 1e-4, 1e-6]) {
    it(`S-curve at ${tol} — the case that missed by 0.2494 at EVERY tolerance`, () => {
      const pts = sampleBSplineWithin(S_CURVE, tol).points;
      expect(worstError(S_CURVE, pts)).toBeLessThanOrEqual(tol);
    });
  }

  for (const tol of [1e-3, 1e-5]) {
    it(`rational circle at ${tol} — weights exercise the homogeneous path`, () => {
      const pts = sampleBSplineWithin(CIRCLE, tol).points;
      expect(worstError(CIRCLE, pts)).toBeLessThanOrEqual(tol);
      // Every emitted point is ON the circle: the sampler moves along the
      // curve, it does not approximate the control polygon.
      for (const p of pts) expect(Math.hypot(p.x, p.y)).toBeCloseTo(1, 12);
    });
  }

  it("⚠ tightening the tolerance tightens the ERROR — the old one did not", () => {
    // The defining symptom: 1e-2 through 1e-6 all left the same 0.2494.
    const coarse = worstError(S_CURVE, sampleBSplineWithin(S_CURVE, 1e-2).points);
    const fine = worstError(S_CURVE, sampleBSplineWithin(S_CURVE, 1e-5).points);
    expect(fine).toBeLessThan(coarse / 100);
  });

  /**
   * ⚠⚠ **Weights spanning six orders of magnitude**, from the geometry-kernel
   * session's own adversarial suite — it reported its `extreme-weights` case
   * missing by 7.3e-2 at every tolerance under the old probe. These are a
   * SECOND, independently chosen family: the S-curve above defeats a midpoint
   * probe by symmetry, and these defeat it by making the curve hug one control
   * point while the parameter midpoint sits nowhere near the geometric middle.
   */
  const EXTREME: [string, BSpline][] = [
    [
      "weights 1e-3..1e3",
      {
        degree: 3,
        controls: [{ x: 0, y: 0 }, { x: 1, y: 5 }, { x: 3, y: -5 }, { x: 5, y: 2 }, { x: 7, y: 0 }],
        weights: [1, 1e-3, 1e3, 1e-3, 1],
        knots: [0, 0, 0, 0, 1, 2, 2, 2, 2],
      },
    ],
    [
      "weights 1e-6..1e6",
      {
        degree: 3,
        controls: [{ x: 0, y: 0 }, { x: 2, y: 8 }, { x: 4, y: -8 }, { x: 6, y: 8 }, { x: 8, y: 0 }],
        weights: [1, 1e-6, 1e6, 1e-6, 1],
        knots: [0, 0, 0, 0, 1, 2, 2, 2, 2],
      },
    ],
  ];

  for (const [name, curve] of EXTREME) {
    it(`⚠⚠ stays inside tolerance on a rational cubic with ${name}`, () => {
      for (const tol of [1e-2, 1e-4, 1e-6]) {
        expect(worstError(curve, sampleBSplineWithin(curve, tol).points)).toBeLessThanOrEqual(tol);
      }
    });
  }

  it("⚠⚠ a FALSE flag is 'cannot promise', NOT 'missed' — the asymmetry", () => {
    /**
     * Measured 2026-09-03: on the first extreme-weight curve at 1e-6 the depth
     * cap fires — so the flag is false — and the polyline still lands at
     * 6.9e-7, inside the request. **The guarantee runs one way only.** A reader
     * who takes `false` as proof of error would report a loss that did not
     * happen, and §13.2's channels are supposed to be things a drafter can act
     * on.
     */
    const curve = EXTREME[0][1];
    const r = sampleBSplineWithin(curve, 1e-6);
    expect(r.withinTolerance).toBe(false);
    expect(worstError(curve, r.points)).toBeLessThanOrEqual(1e-6);
  });

  it("⚠ the bound is not paid for with points — it is CHEAPER than the probe", () => {
    // Measured 2026-09-03: the probe spent 5278 points and still missed; the
    // bound spends fewer and does not. Guards against a future "fix" that
    // simply subdivides everything.
    expect(sampleBSplineWithin(S_CURVE, 1e-6).points.length).toBeLessThan(5278);
  });
});

describe("⚠⚠ the two limits of this sampler, pinned so nobody claims exactness", () => {
  /**
   * ⚠⚠ **A HAIRPIN — the case that makes the SEGMENT the right measure.**
   *
   * `distanceToSegment` was written with a comment saying the segment is right
   * and the infinite line is not, and a mutation run found **no test could tell
   * the two apart** — the comment was an unproven claim. This is the case that
   * proves it. The chord is 0.001 long and lies on the x-axis; the middle
   * control point is at `(-10, 0.001)`, which is 10 from the SEGMENT and
   * 0.001 from the LINE. Measuring to the line would read the bound as 0.001,
   * call a piece flat at any ordinary tolerance, and emit a single chord for a
   * curve that swings out to x = -5.
   */
  const HAIRPIN: BSpline = {
    degree: 2,
    controls: [{ x: 0, y: 0 }, { x: -10, y: 0.001 }, { x: 0.001, y: 0 }],
    knots: [0, 0, 0, 1, 1, 1],
  };

  it("⚠⚠ a hairpin is not called flat — the LINE would have said it was", () => {
    // The curve really does leave the chord by about 5 units.
    expect(worstError(HAIRPIN, [{ x: 0, y: 0 }, { x: 0.001, y: 0 }], 2000)).toBeGreaterThan(4);
    const pts = sampleBSplineWithin(HAIRPIN, 0.01).points;
    expect(pts.length).toBeGreaterThan(2);
    expect(worstError(HAIRPIN, pts)).toBeLessThanOrEqual(0.01);
  });

  /**
   * ⚠⚠ **THE DEPTH CAP IS A SILENT TOLERANCE BREACH, and it is still here.**
   *
   * `MAX_DEPTH` ends the recursion with `depth >= MAX_DEPTH || bound <= tol`,
   * so a piece that has not converged is emitted ANYWAY and the caller is told
   * nothing. Measured 2026-09-03 on the S-curve: at 1e-6 the result is inside
   * tolerance, and at 1e-8, 1e-9 and 1e-10 the error sits at 2.9e-7 however
   * tight the request. That is the SAME SHAPE as the defect this file was
   * written for — a best-effort answer presented as exact — surviving at a
   * finer scale for a different reason.
   *
   * ⚠ It is pinned rather than fixed because fixing it means `sampleBSplineWithin`
   * reporting a shortfall, which is a signature change and §13.2's business.
   * **This test FAILS the day it is fixed, which is the point** — it cannot be
   * forgotten the way a comment can. The geometry-kernel session's tessellator
   * refuses instead of emitting; that is the model to copy.
   */
  it("⚠⚠ below ~1e-7 the result misses its tolerance — and now SAYS SO", () => {
    /**
     * ⚠⚠ **This test used to be named "...AND SAYS NOTHING", and that was true
     * until the sampler started returning `withinTolerance`.** The breach is
     * unchanged: the depth cap ends a piece that has not converged and emits it
     * anyway. What changed is that the caller is told, so §13.2 can act on it
     * instead of the miss being indistinguishable from a success.
     *
     * ⚠ Renaming it was not cosmetic. A test whose NAME asserts a limitation
     * that has since been fixed is the shape that outlives the thing it
     * describes, and the next reader believes the name.
     */
    const r = sampleBSplineWithin(S_CURVE, 1e-9);
    const err = worstError(S_CURVE, r.points);
    expect(err).toBeGreaterThan(1e-9); // the breach itself, still here
    expect(err).toBeLessThan(1e-6); // ...and bounded, not unbounded
    // ⛔ THE POINT: it is no longer silent.
    expect(r.withinTolerance).toBe(false);
  });

  it("⚠ and an ordinary request reports that it DID converge", () => {
    // Vacuity: a flag that were always false would satisfy the test above while
    // telling a caller nothing.
    const r = sampleBSplineWithin(S_CURVE, 1e-6);
    expect(r.withinTolerance).toBe(true);
    expect(worstError(S_CURVE, r.points)).toBeLessThanOrEqual(1e-6);
  });

  it("⚠⚠ the DEFAULT tolerance never trips the cap — measured, not assumed", () => {
    /**
     * The claim the returned flag exists to survive: at
     * `defaultSampleTolerance` (about a thousandth of the curve's size) the cap
     * is nowhere near binding, so no production caller is affected today.
     * **That is a property of the DEFAULT, which is why it is a test and not a
     * comment** — the day someone tightens that function, this fails and the
     * shortfall becomes a reported loss rather than a silent one.
     */
    for (const curve of [S_CURVE, CIRCLE]) {
      const r = sampleBSplineWithin(curve, defaultSampleTolerance(curve));
      expect(r.withinTolerance).toBe(true);
    }
  });

  it("a cusp terminates rather than recursing forever", () => {
    // What the cap is actually FOR: a repeated control point where the true
    // deviation does not fall as the piece shrinks.
    const cusp: BSpline = {
      degree: 3,
      controls: [
        { x: 0, y: 0 }, { x: 5, y: 10 }, { x: 5, y: 10 }, { x: 5, y: 10 }, { x: 10, y: 0 },
      ],
      knots: [0, 0, 0, 0, 1, 2, 2, 2, 2],
    };
    expect(sampleBSplineWithin(cusp, 1e-9).points.length).toBeLessThan(100000);
  });
});

describe("⚠⚠ knot vectors that used to evaluate to NaN", () => {
  const startCollapsed: BSpline = {
    degree: 2,
    controls: [{ x: 0, y: 0 }, { x: 1, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 0 }],
    knots: [0, 0, 0, 0, 1, 1, 1], // start multiplicity 4 > degree + 1 = 3
  };

  it("a collapsed START span is refused, as a collapsed end span always was", () => {
    expect(bsplineRefusal(startCollapsed)).toMatch(/first knot span is empty/);
  });

  it("⚠⚠ and it really did produce NaN — this is what the refusal prevents", () => {
    // The refusal is the fix; this pins WHY, so nobody relaxes it later.
    const p = bsplinePointAt(startCollapsed, 0);
    expect(Number.isNaN(p.x) || Number.isNaN(p.y)).toBe(true);
  });

  it("the end-span check still fires — the new one did not replace it", () => {
    expect(
      bsplineRefusal({
        degree: 2,
        controls: [{ x: 0, y: 0 }, { x: 1, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 0 }],
        knots: [0, 0, 0, 1, 1, 1, 1],
      }),
    ).toMatch(/last knot span is empty/);
  });
});

describe("⚠ positive weights, which the hull bound RESTS on", () => {
  it("a zero weight is refused", () => {
    expect(bsplineRefusal({ ...CIRCLE, weights: [1, 0, 1, 1, 1, 1, 1, 1, 1] })).toMatch(
      /positive, finite/,
    );
  });

  it("a negative weight is refused — the curve leaves its own hull", () => {
    expect(bsplineRefusal({ ...CIRCLE, weights: [1, -1, 1, 1, 1, 1, 1, 1, 1] })).toMatch(
      /positive, finite/,
    );
  });

  it("the ordinary rational circle is still accepted", () => {
    expect(bsplineRefusal(CIRCLE)).toBeNull();
  });
});
