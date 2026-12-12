import { describe, expect, it } from "vitest";
import {
  bsplineDeriv,
  bsplinePointAt,
  continueBSpline,
  continuationReach,
  continueBSplineBefore,
  domainOf,
  reverseBSpline,
  prolongBSpline,
  splitBSpline,
  type BSpline,
} from "./bspline";

/**
 * ⚠⚠ **TRIM AND EXTEND REFUSE EVERY SPLINE, FOR A REASON THAT IS TRUE OF 0.16%
 * OF THEM.**
 *
 * §5.8: *"a sub-range of a curve through its points is not a curve through any
 * subset of them"*. That is a statement about FIT POINTS, and it is right about
 * them. **It is not true of a NURBS**, where knot insertion yields two curves of
 * the same degree that are exactly the original over their halves.
 *
 * Measured across the three real drawings: **16 of 10,194 splines carry fit
 * points**, all sixteen in `basement_v1`. The refusal stays for those.
 *
 * ## ⚠⚠ What each fixture below can and CANNOT see
 *
 * ```
 * quarter circle, w = 1,√½,1   catches Boehm-on-controls (ignoring weights)
 *                             ⚠ CANNOT see a split at the wrong u -- both
 *                               halves lie on the unit circle either way
 * split parameter             the orthogonal half, asserted separately
 * rejoin                      the halves ARE the original -- and the mapping
 *                             between them is asserted to be the IDENTITY
 * polynomial                  so a homogeneous-only mistake is caught too
 * extreme weights             0.001 .. 1000, from `gen-rational-splines.dxf`
 * ```
 */

const near = (a: number, b: number, eps = 1e-12): boolean => Math.abs(a - b) <= eps;

/**
 * A quarter circle as a rational quadratic — the standard exact one.
 *
 * ⚠ Its exactness is checkable without a second implementation: every point of
 * a unit quarter circle satisfies `x² + y² = 1`. A polynomial fixture cannot
 * make that claim, and polynomial is what a generated fixture defaults to.
 */
const quarter = (): BSpline => ({
  degree: 2,
  controls: [
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ],
  knots: [0, 0, 0, 1, 1, 1],
  weights: [1, Math.SQRT1_2, 1],
});

/** A cubic through five points, no weights — the shape 10,178 real splines are. */
const polynomial = (): BSpline => ({
  degree: 3,
  controls: [
    { x: 0, y: 0 },
    { x: 1, y: 3 },
    { x: 3, y: -2 },
    { x: 5, y: 4 },
    { x: 7, y: 0 },
  ],
  knots: [0, 0, 0, 0, 0.5, 1, 1, 1, 1],
});

/** Weights spanning six orders of magnitude, from the repo's own corpus file. */
const extreme = (): BSpline => ({
  degree: 3,
  controls: [
    { x: 0, y: 0 },
    { x: 2, y: 5 },
    { x: 6, y: -3 },
    { x: 9, y: 2 },
    { x: 12, y: 1 },
  ],
  knots: [0, 0, 0, 0, 0.4, 1, 1, 1, 1],
  weights: [1, 0.001, 1000, 0.5, 10],
});

describe("⚠⚠ a NURBS splits EXACTLY — the halves are the original", () => {
  const CASES: [string, () => BSpline, number][] = [
    ["quarter circle (rational, w = 1, √½, 1)", quarter, 0.5],
    ["polynomial cubic", polynomial, 0.5],
    ["extreme weights 0.001 .. 1000", extreme, 0.3],
    ["⚠ split ON an existing interior knot", polynomial, 0.5],
    ["⚠ split between knots, asymmetric", extreme, 0.77],
  ];

  for (const [name, make, u] of CASES) {
    it(`${name}: each half equals the original, at the SAME parameter`, () => {
      const s = make();
      const halves = splitBSpline(s, u);
      expect(halves, "the split refused a parameter inside the domain").not.toBeNull();
      if (!halves) return;
      const [left, right] = halves;

      /**
       * ⚠⚠ **THE MAPPING IS ASSERTED, NOT COMPUTED.** Knot insertion preserves
       * parameterisation, so the left half evaluated at `t` must equal the
       * original at `t` — there is no conversion to apply.
       *
       * ⚠ **If this test needed a formula to relate the two parameters, and that
       * formula came from the implementation, the test would be guaranteed to
       * pass.** A property test whose expected side calls the function under
       * test survives its own mutation.
       */
      expect(domainOf(left), "the left half's domain is not [lo, u]").toEqual([domainOf(s)[0], u]);
      expect(domainOf(right), "the right half's domain is not [u, hi]").toEqual([u, domainOf(s)[1]]);

      for (let i = 0; i <= 20; i++) {
        const tL = (domainOf(s)[0] * (20 - i) + u * i) / 20;
        const a = bsplinePointAt(s, tL);
        const b = bsplinePointAt(left, tL);
        expect(near(a.x, b.x), `left half differs at t=${tL}: ${a.x} vs ${b.x}`).toBe(true);
        expect(near(a.y, b.y), `left half differs at t=${tL}: ${a.y} vs ${b.y}`).toBe(true);

        const tR = (u * (20 - i) + domainOf(s)[1] * i) / 20;
        const c = bsplinePointAt(s, tR);
        const d = bsplinePointAt(right, tR);
        expect(near(c.x, d.x), `right half differs at t=${tR}: ${c.x} vs ${d.x}`).toBe(true);
        expect(near(c.y, d.y), `right half differs at t=${tR}: ${c.y} vs ${d.y}`).toBe(true);
      }
    });

    it(`${name}: ⚠⚠ the split lands at the parameter ASKED FOR`, () => {
      /**
       * ⚠⚠ **Orthogonal to exactness, and the quarter circle cannot see it.**
       * Both halves of a circle lie on the unit circle to machine precision
       * whether the cut landed at `u` or nowhere near it — circularity is
       * preserved by the operation regardless of whether the operation did what
       * was asked. **`u` here is a value chosen above, never read back out of
       * the result.**
       */
      const s = make();
      const halves = splitBSpline(s, u);
      if (!halves) throw new Error("refused");
      const at = bsplinePointAt(s, u);
      const endOfLeft = bsplinePointAt(halves[0], u);
      const startOfRight = bsplinePointAt(halves[1], u);
      expect(near(endOfLeft.x, at.x), `left ends at ${endOfLeft.x}, wanted C(${u}).x = ${at.x}`).toBe(true);
      expect(near(endOfLeft.y, at.y)).toBe(true);
      expect(near(startOfRight.x, at.x), `right starts at ${startOfRight.x}, wanted ${at.x}`).toBe(true);
      expect(near(startOfRight.y, at.y)).toBe(true);
    });
  }

  /**
   * ⚠⚠ **A SWEEP, BECAUSE THE FIVE CASES ABOVE COULD NOT SEE A WRONG ALPHA.**
   *
   * Mutating Boehm's denominator from `knots[i+p] − knots[i]` to
   * `knots[i+p] − knots[i-1]` — an off-by-one in the core of the recurrence —
   * failed **only 2 of 14** tests. Every split at `0.5` or `0.3` passed it,
   * because a clamped knot vector repeats its end knots, so the two
   * denominators agree wherever `knots[i] === knots[i-1]`, and a split on an
   * existing knot inserts fewer times.
   *
   * ⚠ **The fixtures were not wrong; they were all standing in the same place.**
   * This walks parameters across every span instead. ([[a-fixture-that-cannot-distinguish]])
   */
  it("⚠⚠ splits correctly at parameters ACROSS the domain, not just the middle", () => {
    for (const make of [quarter, polynomial, extreme]) {
      const s = make();
      const [lo, hi] = domainOf(s);
      for (let i = 1; i < 24; i++) {
        const u = lo + ((hi - lo) * i) / 24;
        const halves = splitBSpline(s, u);
        expect(halves, `refused u=${u}`).not.toBeNull();
        if (!halves) continue;
        // The split point itself, and one interior sample of each half — enough
        // to catch a wrong alpha, which moves the whole net rather than an end.
        const at = bsplinePointAt(s, u);
        for (const [half, t] of [
          [halves[0], u],
          [halves[1], u],
          [halves[0], (lo + u) / 2],
          [halves[1], (u + hi) / 2],
        ] as const) {
          const want = bsplinePointAt(s, t);
          const got = bsplinePointAt(half, t);
          expect(near(got.x, want.x), `u=${u} t=${t}: x ${got.x} vs ${want.x}`).toBe(true);
          expect(near(got.y, want.y), `u=${u} t=${t}: y ${got.y} vs ${want.y}`).toBe(true);
        }
        expect(near(bsplinePointAt(halves[0], u).x, at.x)).toBe(true);
      }
    }
  });

  it("⚠⚠ the quarter circle STAYS a circle — the weights survived", () => {
    /**
     * The assertion that kills Boehm-run-on-`controls`. Ignoring `weights` gives
     * the right degree, the right knot vector and the right control count, and a
     * curve that is no longer a circle — by about a part in 10³, which no
     * screenshot shows.
     */
    const halves = splitBSpline(quarter(), 0.4);
    if (!halves) throw new Error("refused");
    for (const half of halves) {
      for (let i = 0; i <= 16; i++) {
        const [lo, hi] = domainOf(half);
        const p = bsplinePointAt(half, lo + ((hi - lo) * i) / 16);
        expect(
          near(p.x * p.x + p.y * p.y, 1, 1e-12),
          `off the unit circle by ${Math.abs(p.x * p.x + p.y * p.y - 1)} at ${i}/16`,
        ).toBe(true);
      }
    }
  });

  it("⚠ carries weights only when the original had them", () => {
    // A polynomial curve returned with an all-ones `weights` array is a
    // different OBJECT for the same curve, and presence is what `FitPointSpline`
    // and the DXF writer key on.
    const [l, r] = splitBSpline(polynomial(), 0.5)!;
    expect(l.weights, "a polynomial half gained weights").toBeUndefined();
    expect(r.weights).toBeUndefined();
    const [lw] = splitBSpline(quarter(), 0.5)!;
    expect(lw.weights, "a rational half lost its weights").toBeDefined();
  });

  it("⚠ refuses the domain ENDS, which are not a split", () => {
    const s = polynomial();
    const [lo, hi] = domainOf(s);
    expect(splitBSpline(s, lo)).toBeNull();
    expect(splitBSpline(s, hi)).toBeNull();
    expect(splitBSpline(s, hi + 1)).toBeNull();
  });

  it("⚠ the degree is unchanged — a split is not a re-fit", () => {
    for (const make of [quarter, polynomial, extreme]) {
      const s = make();
      const [l, r] = splitBSpline(s, 0.5)!;
      expect(l.degree).toBe(s.degree);
      expect(r.degree).toBe(s.degree);
      // Structural: a clamped curve's knot count must equal controls + degree + 1.
      expect(l.knots.length).toBe(l.controls.length + l.degree + 1);
      expect(r.knots.length).toBe(r.controls.length + r.degree + 1);
    }
  });
});


describe("⚠⚠ prolonging a curve leaves the ORIGINAL portion untouched", () => {
  /**
   * ⚠⚠ **The load-bearing property, and the one that fails on a naive
   * implementation.** A B-spline's control points are not local to a span, so
   * appending points and extending the knot vector can perturb the shape BEFORE
   * the join. **A drafter who extends a wall by 200 mm and finds the other end
   * moved by a hair has lost trust in the tool, and nothing would have failed.**
   *
   * ⚠ Preserved by CONSTRUCTION here — the appended points' basis functions are
   * supported entirely beyond the old end — so this asserts EXACT equality
   * rather than a tolerance somebody chose.
   */
  for (const [name, make] of [
    ["quarter circle (rational)", quarter],
    ["polynomial cubic", polynomial],
    ["extreme weights", extreme],
  ] as const) {
    it(`${name}: identical over the original domain, to the last bit`, () => {
      const s = make();
      const [lo, hi] = domainOf(s);
      const tail = Array.from({ length: s.degree }, (_, i) => ({
        x: s.controls[s.controls.length - 1].x + (i + 1) * 3,
        y: s.controls[s.controls.length - 1].y + (i + 1) * 1.5,
      }));
      const weights = s.weights ? Array.from({ length: s.degree }, () => 1) : undefined;
      const out = prolongBSpline(s, hi + 2, tail, weights);
      expect(out, "a clamped curve refused to prolong").not.toBeNull();
      if (!out) return;
      // ⚠ EXACT. Not `toBeCloseTo` — a tolerance here is a decision not to see
      // the very perturbation this test exists to catch.
      for (let i = 0; i <= 200; i++) {
        const t = lo + ((hi - lo) * i) / 200;
        const a = bsplinePointAt(s, t);
        const b = bsplinePointAt(out, t);
        expect(b.x, `x moved at t=${t}`).toBe(a.x);
        expect(b.y, `y moved at t=${t}`).toBe(a.y);
      }
      expect(out.degree, "the degree changed").toBe(s.degree);
      expect(out.weights === undefined, "rationality changed").toBe(s.weights === undefined);
      expect(domainOf(out)).toEqual([lo, hi + 2]);
    });
  }

  it("⚠⚠ a 1e-9 nudge to an ORIGINAL control point is caught", () => {
    /**
     * ⚠ **The control on the control.** "Identical over the original domain" is
     * an equality, and an equality that cannot fail proves nothing — so this
     * perturbs one original point by a nanometre and requires the comparison to
     * see it. **A tolerance loose enough to pass this is the failure the test
     * above exists to prevent.**
     */
    const s = polynomial();
    const [lo, hi] = domainOf(s);
    const nudged: BSpline = {
      ...s,
      controls: s.controls.map((c, i) => (i === 2 ? { x: c.x + 1e-9, y: c.y } : c)),
    };
    let sawDifference = false;
    for (let i = 0; i <= 200; i++) {
      const t = lo + ((hi - lo) * i) / 200;
      if (bsplinePointAt(nudged, t).x !== bsplinePointAt(s, t).x) sawDifference = true;
    }
    expect(sawDifference, "a 1e-9 perturbation was invisible to this comparison").toBe(true);
  });

  it("⚠ refuses a curve that is not clamped at that end", () => {
    // The construction is a statement about multiplicity p+1. On anything else
    // the appended span would move the shape before the join, so it refuses
    // rather than producing that quietly.
    const open: BSpline = { ...polynomial(), knots: [0, 0, 0, 0, 0.5, 1, 1, 1, 1.5] };
    expect(prolongBSpline(open, 3, [{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }])).toBeNull();
  });

  it("⚠ refuses the wrong number of points, and a weights mismatch", () => {
    const s = polynomial();
    expect(prolongBSpline(s, 2, [{ x: 1, y: 1 }])).toBeNull();
    // ⚠ A polynomial curve must not gain weights, and a rational one must not
    // lose them — the same presence rule `splitBSpline` keeps.
    expect(prolongBSpline(s, 2, [{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }], [1, 1, 1])).toBeNull();
    expect(prolongBSpline(quarter(), 2, [{ x: 1, y: 1 }, { x: 2, y: 2 }])).toBeNull();
  });
});


describe("⚠⚠ the continuation IS the curve's own polynomial — against an oracle", () => {
  /**
   * ⚠⚠ **THIS IS THE ORACLE THAT OPTION `A` WOULD NOT HAVE HAD.** The curve's own
   * continuation was chosen over an invented tangent span, and the consequence
   * is that the answer is computable independently of the implementation.
   *
   * ⚠ Both fixtures below are SINGLE-SPAN — knots `[0,0,0,1,1,1]` — so their
   * control points ARE the Bézier control points, and the rational Bernstein
   * form can be written out here without calling anything from `bspline.ts`.
   * **Evaluated past `t = 1`, that form is the analytic continuation.**
   */
  const bernsteinQuadratic = (
    ctrl: readonly { x: number; y: number }[],
    w: readonly number[],
    t: number,
  ): { x: number; y: number } => {
    const b = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t];
    let sx = 0;
    let sy = 0;
    let sw = 0;
    for (let i = 0; i < 3; i++) {
      sx += b[i] * w[i] * ctrl[i].x;
      sy += b[i] * w[i] * ctrl[i].y;
      sw += b[i] * w[i];
    }
    return { x: sx / sw, y: sy / sw };
  };

  it("⚠⚠ a RATIONAL curve continues rationally, and hits the oracle", () => {
    const s = quarter();
    const out = continueBSpline(s, 2);
    expect(out, "refused to continue a clamped curve").not.toBeNull();
    if (!out) return;
    expect(out.weights, "a rational curve lost its weights").toBeDefined();
    for (const t of [1.05, 1.25, 1.5, 1.75, 2]) {
      const want = bernsteinQuadratic(s.controls, s.weights!, t);
      const got = bsplinePointAt(out, t);
      expect(near(got.x, want.x, 1e-11), `x at t=${t}: ${got.x} vs ${want.x}`).toBe(true);
      expect(near(got.y, want.y, 1e-11), `y at t=${t}: ${got.y} vs ${want.y}`).toBe(true);
    }
  });

  it("a POLYNOMIAL single-span curve continues, and hits the same oracle", () => {
    const s: BSpline = {
      degree: 2,
      controls: [{ x: 0, y: 0 }, { x: 5, y: 8 }, { x: 10, y: 0 }],
      knots: [0, 0, 0, 1, 1, 1],
    };
    const out = continueBSpline(s, 1.8)!;
    expect(out.weights, "a polynomial curve gained weights").toBeUndefined();
    for (const t of [1.1, 1.4, 1.8]) {
      const want = bernsteinQuadratic(s.controls, [1, 1, 1], t);
      const got = bsplinePointAt(out, t);
      expect(near(got.x, want.x, 1e-11), `x at t=${t}`).toBe(true);
      expect(near(got.y, want.y, 1e-11), `y at t=${t}`).toBe(true);
    }
  });

  it("⚠⚠ and the ORIGINAL portion is still byte-identical", () => {
    // The same load-bearing property as `prolongBSpline`, asserted again here
    // because `continueBSpline` builds its own knot vector rather than calling
    // through — two constructions of the same thing is where they drift apart.
    for (const make of [quarter, polynomial, extreme]) {
      const s = make();
      const [lo, hi] = domainOf(s);
      const out = continueBSpline(s, hi + 1)!;
      for (let i = 0; i <= 200; i++) {
        const t = lo + ((hi - lo) * i) / 200;
        expect(bsplinePointAt(out, t).x, `x moved at t=${t}`).toBe(bsplinePointAt(s, t).x);
        expect(bsplinePointAt(out, t).y).toBe(bsplinePointAt(s, t).y);
      }
    }
  });

  it("⚠⚠ multi-span: the join is CONTINUOUS, proven by refinement not by a threshold", () => {
    /**
     * ⚠⚠ **The mistake this catches is blossoming the wrong span.** `polynomial`
     * has an interior knot at 0.5, so it is two spans with two different
     * polynomials. Continuing past 1 must continue the SECOND — a curve extended
     * along the first span's polynomial leaves the end in the wrong direction,
     * and every other assertion in this file still passes.
     *
     * ## ⚠⚠ Why this refines instead of comparing against a tolerance
     *
     * **My first version of this test failed, and the test was wrong.** It
     * compared finite-difference chords either side of the join against `1e-6`
     * and measured `4.0e-2` — but that is what CURVATURE produces across a
     * curved join, not a discontinuity. **A threshold cannot tell the two
     * apart at any single step size.**
     *
     * ⚠ Halving the step does. A continuous join's discrepancy is `O(ε)` and
     * halves with it; a JUMP is `O(1)` and does not move. So this asserts the
     * SIGNATURE rather than a chosen constant:
     *
     * ```
     * eps       |C'(+) − C'(−)|
     * 0.02000   6.788e+0
     * 0.01000   3.394e+0     <- exactly half
     * 0.00500   1.697e+0     <- exactly half
     * ```
     */
    const s = polynomial();
    const out = continueBSpline(s, 1.3)!;
    const gap = (eps: number): number => {
      const a = bsplineDeriv(out, 1 + eps);
      const b = bsplineDeriv(out, 1 - eps);
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    let previous = gap(0.02);
    for (const eps of [0.01, 0.005, 0.0025, 0.00125]) {
      const now = gap(eps);
      // ⚠ A jump would hold `now / previous` at 1. Continuity halves it. The band
      // is wide enough for floating point and far too narrow for a discontinuity.
      expect(now / previous, `derivative gap did not halve at eps=${eps} — a JUMP`).toBeGreaterThan(0.45);
      expect(now / previous).toBeLessThan(0.55);
      previous = now;
    }
    // ⚠ And it is going the same WAY, which a shrinking gap alone would not say:
    // a continuation doubling back has a vanishing gap too, at a reversed tangent.
    const inward = bsplineDeriv(s, 1);
    const outward = bsplineDeriv(out, 1.05);
    expect(inward.x * outward.x + inward.y * outward.y, "the continuation doubled back").toBeGreaterThan(0);
  });

  it("⚠ refuses an unclamped end and a non-forward target", () => {
    const s = polynomial();
    expect(continueBSpline(s, 1), "extending to its own end is not an extension").toBeNull();
    expect(continueBSpline(s, 0.5)).toBeNull();
    const open: BSpline = { ...s, knots: [0, 0, 0, 0, 0.5, 1, 1, 1, 1.5] };
    expect(continueBSpline(open, 3)).toBeNull();
  });
});


describe("⚠ reversing a curve, so EXTEND can reach either end", () => {
  it("⚠⚠ reverse twice is the IDENTITY", () => {
    for (const make of [quarter, polynomial, extreme]) {
      const s = make();
      const back = reverseBSpline(reverseBSpline(s));
      expect(back.knots).toEqual(s.knots);
      expect(back.controls).toEqual(s.controls);
      expect(back.weights).toEqual(s.weights);
    }
  });

  it("traces the same geometry, backwards, over the same domain", () => {
    /**
     * ⚠ The identity above is necessary and NOT sufficient — a reflection that is
     * off by the domain offset still round-trips when composed with itself. This
     * is what says the reversed curve is the same SHAPE.
     */
    for (const make of [quarter, polynomial, extreme]) {
      const s = make();
      const [lo, hi] = domainOf(s);
      const r = reverseBSpline(s);
      expect(domainOf(r), "the reversed curve moved off its domain").toEqual([lo, hi]);
      for (let i = 0; i <= 40; i++) {
        const t = lo + ((hi - lo) * i) / 40;
        const a = bsplinePointAt(s, t);
        const b = bsplinePointAt(r, lo + hi - t);
        expect(near(a.x, b.x, 1e-12), `x at t=${t}`).toBe(true);
        expect(near(a.y, b.y, 1e-12), `y at t=${t}`).toBe(true);
      }
    }
  });

  it("⚠⚠ extending BEFORE the start leaves the original at the SAME parameters", () => {
    /**
     * ⚠ The naive reverse-continue-reverse does not do this. It reflects about
     * the GROWN domain, so the original geometry comes back at `[lo+d, hi+d]` —
     * right shape, every parameter moved. **A caller asserting "unchanged at the
     * same t" would then be comparing two different places on the curve**, and
     * that is the guarantee TRIM makes next door.
     */
    for (const make of [quarter, polynomial, extreme]) {
      const s = make();
      const [lo, hi] = domainOf(s);
      const grown = continueBSplineBefore(s, lo - 0.5);
      expect(grown, "refused to continue before the start").not.toBeNull();
      if (!grown) continue;
      expect(domainOf(grown), "the domain is not [newStart, hi]").toEqual([lo - 0.5, hi]);
      for (let i = 0; i <= 100; i++) {
        const t = lo + ((hi - lo) * i) / 100;
        const a = bsplinePointAt(s, t);
        const b = bsplinePointAt(grown, t);
        expect(near(a.x, b.x, 1e-12), `x moved at t=${t}: ${a.x} vs ${b.x}`).toBe(true);
        expect(near(a.y, b.y, 1e-12), `y moved at t=${t}`).toBe(true);
      }
    }
  });

  it("⚠ refuses a target that is not before the start", () => {
    const s = polynomial();
    const [lo] = domainOf(s);
    expect(continueBSplineBefore(s, lo)).toBeNull();
    expect(continueBSplineBefore(s, lo + 0.1)).toBeNull();
  });
});


/**
 * ⚠⚠ **A RATIONAL CONTINUATION HAS POLES, AND NOTHING I OWNED COULD SEE ONE.**
 *
 * `W(t) = 0` is a pole: the point runs to infinity and past it the curve is on
 * the other branch — not far away, **not the curve at all**. For a quadratic
 * with unit end weights, `W(t) = 2(1−w)t² − 2(1−w)t + 1`, whose discriminant is
 * `4(w²−1)`: **real roots exactly when `w ≥ 1`.**
 *
 * ```
 * w = √½   no pole      ⚠ the quarter circle — safe, and continues to t=5 with
 *                         |C| = 1.0000 at every sample: still exactly the circle
 * w = 2    pole 1.3660
 * w = 1000 pole 1.0005  ⚠⚠ 0.05% of reach past the end
 * ```
 *
 * ⚠ **Every one of my existing fixtures is pole-free** — `extreme` included,
 * which I had assumed was the dangerous one because it carries a weight of 1000.
 * It carries it in the INTERIOR of a cubic and its end weight is 10; measured,
 * it has no pole at all. **A pole is a property of the whole denominator, not of
 * the largest weight**, so these two fixtures exist deliberately.
 *
 * ⚠⚠ **And none of the corpus's 10,194 splines can reach this**: all of them are
 * polynomial, so `W ≡ 1`. The corpus will never produce this case, which is why
 * it needs a test and not a comment.
 */
describe("⚠⚠ the continuation's reach — poles and the box bound", () => {
  const withWeight = (w: number): BSpline => ({
    degree: 2,
    controls: [{ x: 0, y: 0 }, { x: 1, y: 2 }, { x: 2, y: 0 }],
    knots: [0, 0, 0, 1, 1, 1],
    weights: [1, w, 1],
  });
  const BIG = { minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 };

  it("⚠⚠ finds the pole where the algebra says it is: w = 2 → 1.3660", () => {
    const reach = continuationReach(withWeight(2), BIG);
    expect(reach.poleAt, "no pole found on a curve that has one").not.toBeNull();
    expect(reach.poleAt!).toBeCloseTo(1.366025403784, 6);
  });

  it("⚠⚠ and at w = 1000 the curve has 0.05% of reach: pole → 1.0005", () => {
    const reach = continuationReach(withWeight(1000), BIG);
    expect(reach.poleAt).not.toBeNull();
    expect(reach.poleAt!).toBeCloseTo(1.000500375, 6);
    // ⚠ The number that makes it a real limitation rather than a curiosity: a
    // cutter anywhere beyond a twentieth of a percent past the end is
    // unreachable, because the drafter's own curve ends there.
    expect(reach.limit - 1).toBeLessThan(0.001);
  });

  it("⚠ a curve with w < 1 has NO pole — the case the real drawings are", () => {
    for (const w of [0.25, Math.SQRT1_2, 0.99]) {
      expect(continuationReach(withWeight(w), BIG).poleAt, `w=${w} invented a pole`).toBeNull();
    }
    // And every polynomial curve, which is 10,194 of 10,194 in the real files.
    for (const make of [polynomial, extreme]) {
      expect(continuationReach(make(), BIG).poleAt).toBeNull();
    }
  });

  it("⚠⚠ a circular arc's continuation IS the circle — the case everybody can check", () => {
    /**
     * ⚠⚠ **The strongest evidence that `continueBSpline` is right, and the
     * argument for the curve's-own-continuation reading that nobody made while
     * it was being decided.**
     *
     * A quarter circle is a rational quadratic with `w = √½`. Continued four
     * curve-lengths past its end, every sample still satisfies `x² + y² = 1` to
     * machine precision — **it is still exactly the circle.**
     *
     * ⚠ So an arc-shaped spline extends round its own arc, which is precisely
     * what EXTEND does to a real `arc` entity. **The house rule is not merely
     * preserved; it produces the identical geometry.** This is the case a future
     * reader should use to decide whether to trust this function, because the
     * right answer is knowable without computing anything.
     */
    const q = quarter();
    expect(continuationReach(q, BIG).poleAt).toBeNull();
    const out = continueBSpline(q, 5)!;
    for (const t of [1.5, 2, 3, 4, 5]) {
      const p = bsplinePointAt(out, t);
      expect(near(p.x * p.x + p.y * p.y, 1, 1e-9), `off the circle at t=${t}`).toBe(true);
    }
  });

  it("⚠ the box bound shrinks when the box does — it is not a constant", () => {
    /**
     * ⚠⚠ A "provable bound" that ignored its input would pass every test above,
     * since those all use a huge box. This is the control: a tight box around
     * the curve's own end must give a nearer limit than a box a million units
     * wide, or the bound is not reading the box at all.
     */
    const s = polynomial();
    const wide = continuationReach(s, BIG).limit;
    const tight = continuationReach(s, { minX: 6, minY: -1, maxX: 8, maxY: 1 }).limit;
    expect(tight, "the bound ignored the box").toBeLessThan(wide);
    expect(tight).toBeGreaterThan(1);
  });
});
