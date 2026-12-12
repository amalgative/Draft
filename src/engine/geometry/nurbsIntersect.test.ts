import { describe, expect, it } from "vitest";
import {
  bsplineDeriv, bsplineDeriv2, bsplinePointAt, bsplineRefusal, domainOf, type BSpline,
} from "./bspline";
import { intersectCurves, type Curve } from "./curveIntersect";
import { pt, type Point } from "./vec";

/**
 * ⛔ **Draft's intersector over NURBS, against expectations the reference kernel
 * produced.**
 *
 * The fixture family came from the geometry-kernel session, which ran these
 * through the reference kernel's `BRepAlgoAPI_Section` and sent the root counts. They
 * approach SELF-intersection from the side, which is the honest way to reach it here:
 * `intersectCurves(a, b)` cannot be asked where ONE curve crosses itself, so
 * each case puts a second curve through a place where the first is doubly
 * covered — where a sampler meets two stretches of the same curve at once, and
 * where deduplicating by POSITION rather than by parameter would collapse two
 * genuine roots into one.
 *
 * ⚠⚠ **A cubic Bézier with coincident control points is NOT a cusp**, and that
 * error cost the kernel session a round before they sent this. With `P1 = P2`
 * the middle term of the derivative merely vanishes; the other two still sum to
 * something non-zero. A cusp needs the coincidence in a SPLINE with knot
 * multiplicity, which is what `CUSP` below has — and the fixture check asserts
 * `|C'| = 0` rather than trusting the construction.
 */

/**
 * A NURBS presented as a `Curve`. **This is the T1 seam**, built here because
 * Draft has no such adapter yet: `curvesOf` maps a spline entity through
 * `splineOf`, which yields §5.8's fit-point curve, not the NURBS a file
 * described.
 *
 * ⚠ `samples` is hand-rolled rather than delegating to `sampleBSplineWithin`,
 * and that is a finding rather than a shortcut: **the sampler returns points
 * with no parameters**, and `Curve.samples` must return `{ u, p }`. Whatever
 * T1 does about the entity, that mismatch is on the path.
 */
const nurbsCurve = (s: BSpline): Curve => {
  const [lo, hi] = domainOf(s);
  const span = hi - lo;
  const at = (u: number) => bsplinePointAt(s, lo + span * Math.max(0, Math.min(1, u)));
  return {
    at,
    // Chain rule: the adapter reparameterises to [0,1], so the derivatives scale.
    deriv: (u) => {
      const d = bsplineDeriv(s, lo + span * u);
      return pt(d.x * span, d.y * span);
    },
    deriv2: (u) => {
      const d = bsplineDeriv2(s, lo + span * u);
      return pt(d.x * span * span, d.y * span * span);
    },
    samples: (tol) => {
      const n = Math.max(64, Math.ceil(1 / Math.sqrt(Math.max(tol, 1e-9))));
      const out: { u: number; p: Point }[] = [];
      for (let i = 0; i <= n; i++) out.push({ u: i / n, p: at(i / n) });
      return out;
    },
  };
};

const lineCurve = (a: Point, b: Point): Curve => ({
  at: (u) => pt(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u),
  deriv: () => pt(b.x - a.x, b.y - a.y),
  deriv2: () => pt(0, 0),
  samples: () => [{ u: 0, p: a }, { u: 1, p: b }],
});

const cubic = (pts: [number, number][]): BSpline => ({
  degree: 3,
  controls: pts.map(([x, y]) => pt(x, y)),
  knots: [0, 0, 0, 0, 1, 1, 1, 1],
});

/**
 * A cubic whose control polygon crosses, so the curve doubles back on itself.
 * ⚠ The hand-off described the self-crossing as "near (0, 1.6)"; measured here
 * it is near **(0, 0.90)**, where parameters 0.1125 and 0.8875 come within
 * **2.4e-3** of each other. The root counts below are unaffected — the line at
 * y = 1.6 crosses the curve twice either way — but the fixture check asserts
 * what was measured rather than what was described.
 */
const EIGHT = cubic([[-1, 0], [3, 3], [-3, 3], [1, 0]]);
/** The same, turned over. */
const EIGHT_OVER = cubic([[-1, 3], [3, 0], [-3, 0], [1, 3]]);
/** A genuine cusp at (4, 0) — the coincidence is in the KNOTS. */
const CUSP: BSpline = {
  degree: 3,
  controls: [[0, 0], [2, 4], [4, 0], [4, 0], [4, 0], [6, -4], [8, 0]].map(([x, y]) => pt(x, y)),
  knots: [0, 0, 0, 0, 1, 2, 3, 4, 4, 4, 4],
};

describe("the fixtures are the shapes they are named for", () => {
  it("all three are evaluable curves", () => {
    for (const s of [EIGHT, EIGHT_OVER, CUSP]) expect(bsplineRefusal(s)).toBeNull();
  });

  it("⚠⚠ the CUSP really has a zero derivative — asserted, not assumed", () => {
    // The check the kernel session's first attempt would have failed. A fixture
    // that is not the shape it is named after measures nothing.
    const d = bsplineDeriv(CUSP, 2);
    expect(Math.hypot(d.x, d.y)).toBeLessThan(1e-12);
    // ...and it is a cusp rather than a stop: the speed is non-zero either side.
    for (const u of [1.9, 2.1]) {
      const e = bsplineDeriv(CUSP, u);
      expect(Math.hypot(e.x, e.y)).toBeGreaterThan(1e-4);
    }
  });

  it("⚠ the figure-eight really does double back on itself", () => {
    // Two WELL-SEPARATED parameters landing on nearly one point is what makes
    // it a figure eight rather than a bent arc, and it is what puts two
    // stretches of the same curve under a sampler at once.
    const N = 600;
    let best = Infinity;
    for (let i = 0; i <= N; i++) {
      for (let j = i + 1; j <= N; j++) {
        if ((j - i) / N < 0.15) continue; // distant in PARAMETER, close in space
        const a = bsplinePointAt(EIGHT, i / N);
        const b = bsplinePointAt(EIGHT, j / N);
        best = Math.min(best, Math.hypot(a.x - b.x, a.y - b.y));
      }
    }
    // Measured 2.4e-3 on a finer grid; the bound is loose because the true
    // minimum lies between samples and tightening it would pin the GRID.
    expect(best).toBeLessThan(0.01);
  });
});

describe("⛔ against the reference kernel's counts", () => {
  it("a line through a figure-eight's crossing meets it twice", () => {
    expect(
      intersectCurves(nurbsCurve(EIGHT), lineCurve(pt(-3, 1.6), pt(3, 1.6))),
    ).toHaveLength(2);
  });

  it("two figure-eights, one turned over, meet six times", () => {
    expect(intersectCurves(nurbsCurve(EIGHT), nurbsCurve(EIGHT_OVER))).toHaveLength(6);
  });

  it("⚠⚠ a line through a CUSP meets it once", () => {
    /**
     * ⚠⚠ **This asserted 0 for one commit, and my diagnosis of why was WRONG.**
     * The obvious suspect was `refine`'s `if (Math.abs(det) < 1e-12) return
     * null` — at a cusp `|C'| = 0`, so the Jacobian is singular against any
     * second curve. That line is innocent.
     *
     * The candidate never reached refinement. **`coincidentSpan` was measuring
     * its run in PARAMETER**, and a cusp covers parameter while barely moving:
     * three samples within tolerance spanned u 0.49→0.51, **exactly the 2%
     * threshold**, so the pair was called coincident and `intersectCurves`
     * returned nothing. ⚠⚠ **It was a regression I had introduced myself two
     * commits earlier**, not a defect the kernel session found in old code —
     * verified by running this fixture against the commit before the coincidence
     * work, where it passes.
     *
     * The fix is that the run is now measured in LENGTH. In space that same run
     * is ~1e-4 of a curve 12 long — five orders under the threshold, and not a
     * tuning question.
     */
    expect(intersectCurves(nurbsCurve(CUSP), lineCurve(pt(2, -1), pt(6, 1)))).toHaveLength(1);
  });

  it("⚠⚠ and when the cusp does NOT land on a sample — the general case", () => {
    /**
     * The fixture above puts the cusp at u = 0.5, which with this adapter's 100
     * samples means a sample sits ON it. **That is the lucky case**, and the
     * kernel session was caught by exactly this on its own side: its tessellator
     * emits a sample at every knot, the cusp is on a knot, so its fixture passed
     * because the polyline vertex landed on the root. **A fixture that passes
     * because of where the samples fell is not evidence about anything.**
     */
    for (const end of [4.13, 4.37, 5.11]) {
      const shifted: BSpline = { ...CUSP, knots: [0, 0, 0, 0, 1, 2, 3, end, end, end, end] };
      expect(bsplineRefusal(shifted), `end=${end}`).toBeNull();
      expect(
        intersectCurves(nurbsCurve(shifted), lineCurve(pt(2, -1), pt(6, 1))),
        `cusp off the sampling grid at end=${end}`,
      ).toHaveLength(1);
    }
  });

  it("⚠ a line crossing NEAR the cusp rather than through it", () => {
    // Moving the line off the cusp is what the kernel session used to show its
    // own fixture was an accident. Each of these is a genuine single crossing,
    // confirmed by counting sign changes over 400,000 parameters.
    for (const dy of [1e-3, 1e-6]) {
      expect(
        intersectCurves(nurbsCurve(CUSP), lineCurve(pt(2, -1 + dy), pt(6, 1 + dy))),
        `line offset ${dy}`,
      ).toHaveLength(1);
    }
  });

  it("⛔ BELOW THE TOLERANCE IT ASKS FOR, a near-cusp crossing is missed", () => {
    /**
     * ⚠ A limit, pinned rather than fixed, and pinned because it is the honest
     * shape of the thing rather than a defect: at an offset of **1e-9** — five
     * orders under the 1e-4 tolerance this call is given — the crossing is not
     * reported. ⚠⚠ **"Are these curves crossing?" has no answer without a
     * tolerance**, which is the kernel session's own point arriving here: at
     * 1e-4 the curve and the line are indistinguishable that close to the cusp.
     *
     * Two alternative treatments of the singular Jacobian were written and
     * measured against this exact case — `break` instead of `return null`, and a
     * bracketed ternary search. **Neither changes this answer**, which is why
     * neither is in the code. This test is what stops a third attempt being made
     * without evidence.
     */
    expect(
      intersectCurves(nurbsCurve(CUSP), lineCurve(pt(2, -1 + 1e-9), pt(6, 1 + 1e-9))),
    ).toHaveLength(0);
  });
});

describe("coincidence at the CURVE level, not just the entity level", () => {
  /**
   * `intersectEntities` is what `coincidentCurves.test.ts` drives; these run the
   * generic path directly, over curves Draft has no entity for yet. The kernel
   * session runs the same three against its own NURBS and gets the same answers.
   */
  it("two collinear segments overlapping in the MIDDLE, neither containing the other", () => {
    expect(
      intersectCurves(lineCurve(pt(-2, 0), pt(2, 0)), lineCurve(pt(0, 0), pt(4, 0))),
    ).toHaveLength(0);
  });

  it("the same cubic twice", () => {
    expect(intersectCurves(nurbsCurve(EIGHT), nurbsCurve(EIGHT))).toHaveLength(0);
  });

  it("⚠⚠ the same cubic a NANOMETRE away is COINCIDENT, not disjoint", () => {
    /**
     * ⚠⚠ **Coincidence is a property of the geometry AND the tolerance**, not of
     * the geometry alone — the kernel session's point, arriving from the
     * reference kernel, whose tolerance is 1e-7 and which calls this pair
     * coincident. Two curves are the same curve at some tolerances and not at
     * others, so "are these coincident?" has no answer without one.
     *
     * ⚠ Draft agrees here, and it agrees for the right reason rather than by
     * luck: the detector's inner test is a DISTANCE against the tolerance it was
     * given (default 1e-4), and only the SPAN threshold is a bare fraction.
     */
    const near = cubic([[-1, 1e-9], [3, 3 + 1e-9], [-3, 3 + 1e-9], [1, 1e-9]]);
    expect(intersectCurves(nurbsCurve(EIGHT), nurbsCurve(near))).toHaveLength(0);
  });
});
