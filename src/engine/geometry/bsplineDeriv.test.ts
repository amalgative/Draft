import { describe, expect, it } from "vitest";
import {
  bsplineDeriv,
  bsplineDeriv2,
  bsplineDerivatives,
  bsplinePointAt,
  bsplineRefusal,
  domainOf,
  type BSpline,
} from "./bspline";
import { pt } from "./vec";

/**
 * Derivatives of a B-spline / NURBS curve.
 *
 * ⚠⚠ **The oracle here is FINITE DIFFERENCES of `bsplinePointAt`** — a different
 * algorithm reaching the same answer. Checking an analytic derivative against a
 * numerical one is the only cheap way to catch the failure this code is most
 * exposed to, because the wrong implementation is not obviously wrong: **for a
 * polynomial spline (every weight 1) the homogeneous derivative and the real
 * derivative are the same number.** Omit the rational quotient rule entirely and
 * every polynomial test still passes. The rational circle below is what fails.
 *
 * ⚠ The second discriminator is CURVATURE, which uses both derivatives together
 * and is independent of how the curve is parameterised. A circle of radius r has
 * curvature 1/r at every point, whatever its knots say.
 */

/** Central difference of the shipped evaluator — the independent method. */
function fdDeriv(s: BSpline, u: number, h = 1e-6) {
  const a = bsplinePointAt(s, u - h);
  const b = bsplinePointAt(s, u + h);
  return pt((b.x - a.x) / (2 * h), (b.y - a.y) / (2 * h));
}

function fdDeriv2(s: BSpline, u: number, h = 1e-4) {
  const a = bsplinePointAt(s, u - h);
  const m = bsplinePointAt(s, u);
  const b = bsplinePointAt(s, u + h);
  return pt((a.x - 2 * m.x + b.x) / (h * h), (a.y - 2 * m.y + b.y) / (h * h));
}

/** κ = |x'y'' − y'x''| / (x'² + y'²)^{3/2}. Parameterisation-independent. */
function curvature(s: BSpline, u: number): number {
  const [, d1, d2] = bsplineDerivatives(s, u, 2);
  const num = Math.abs(d1.x * d2.y - d1.y * d2.x);
  return num / Math.pow(d1.x * d1.x + d1.y * d1.y, 1.5);
}

/**
 * The exact unit circle as a rational quadratic — how DXF, STEP and `.3dm` all
 * express a circle inside a spline. Nine control points, four quarter spans.
 */
const CIRCLE: BSpline = {
  degree: 2,
  controls: [
    pt(1, 0), pt(1, 1), pt(0, 1), pt(-1, 1), pt(-1, 0),
    pt(-1, -1), pt(0, -1), pt(1, -1), pt(1, 0),
  ],
  weights: [1, Math.SQRT1_2, 1, Math.SQRT1_2, 1, Math.SQRT1_2, 1, Math.SQRT1_2, 1],
  knots: [0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4],
};

/** A polynomial cubic — every weight 1, so the quotient rule is invisible here. */
const CUBIC: BSpline = {
  degree: 3,
  controls: [pt(0, 0), pt(10, 30), pt(30, -20), pt(50, 10), pt(70, 0)],
  knots: [0, 0, 0, 0, 1, 2, 2, 2, 2],
};

describe("the fixtures are what they claim to be", () => {
  it("both are evaluable", () => {
    expect(bsplineRefusal(CIRCLE)).toBeNull();
    expect(bsplineRefusal(CUBIC)).toBeNull();
  });

  it("⚠ the circle really is a unit circle — checked before deriving from it", () => {
    // A derivative test on a fixture that is not the shape it is named after
    // measures nothing. Radius first.
    for (let i = 0; i <= 40; i++) {
      const p = bsplinePointAt(CIRCLE, (4 * i) / 40);
      expect(Math.hypot(p.x, p.y)).toBeCloseTo(1, 12);
    }
  });
});

describe("the first derivative agrees with finite differences", () => {
  it("on a polynomial cubic", () => {
    for (const u of [0.1, 0.5, 0.9, 1.0, 1.3, 1.7, 1.95]) {
      const a = bsplineDeriv(CUBIC, u);
      const n = fdDeriv(CUBIC, u);
      expect(a.x).toBeCloseTo(n.x, 5);
      expect(a.y).toBeCloseTo(n.y, 5);
    }
  });

  it("⚠⚠ on the RATIONAL circle — this is the one a missing quotient rule fails", () => {
    for (const u of [0.2, 0.75, 1.4, 2.1, 2.6, 3.5, 3.9]) {
      const a = bsplineDeriv(CIRCLE, u);
      const n = fdDeriv(CIRCLE, u);
      expect(a.x).toBeCloseTo(n.x, 5);
      expect(a.y).toBeCloseTo(n.y, 5);
    }
  });

  it("⚠ the circle's tangent is perpendicular to its radius, everywhere", () => {
    // Analytic truth, independent of the numerical oracle above: for a curve on
    // the unit circle, P · P' = 0 whatever the parameterisation.
    for (let i = 1; i < 40; i++) {
      const u = (4 * i) / 40;
      const p = bsplinePointAt(CIRCLE, u);
      const d = bsplineDeriv(CIRCLE, u);
      expect(p.x * d.x + p.y * d.y).toBeCloseTo(0, 9);
    }
  });
});

describe("the second derivative agrees with finite differences", () => {
  it("on a polynomial cubic", () => {
    for (const u of [0.3, 0.6, 1.2, 1.6]) {
      const a = bsplineDeriv2(CUBIC, u);
      const n = fdDeriv2(CUBIC, u);
      expect(a.x).toBeCloseTo(n.x, 3);
      expect(a.y).toBeCloseTo(n.y, 3);
    }
  });

  it("⚠⚠ CURVATURE of the unit circle is 1 everywhere — the strongest check", () => {
    /**
     * This uses both derivatives together and is independent of how the curve is
     * parameterised, which the finite-difference tests are not: a wrong constant
     * factor in the derivative cancels in `fd` comparisons at the same `u` but
     * does NOT cancel here. It is also the test that fails loudest if the
     * rational correction is dropped — the homogeneous curve's curvature is
     * nothing like the circle's.
     */
    for (let i = 0; i <= 32; i++) {
      const u = (4 * i) / 32;
      // Skip the exact knots, where the quadratic pieces meet and the second
      // derivative is genuinely discontinuous.
      if (Math.abs(u - Math.round(u)) < 1e-9) continue;
      expect(curvature(CIRCLE, u)).toBeCloseTo(1, 6);
    }
  });
});

describe("what has no derivative", () => {
  it("a degree-1 spline has zero second derivative inside a span", () => {
    const poly: BSpline = {
      degree: 1,
      controls: [pt(0, 0), pt(10, 0), pt(10, 10)],
      knots: [0, 0, 1, 2, 2],
    };
    expect(bsplineRefusal(poly)).toBeNull();
    const d2 = bsplineDeriv2(poly, 0.5);
    expect(d2.x).toBeCloseTo(0, 12);
    expect(d2.y).toBeCloseTo(0, 12);
    // ...and the first derivative is the segment direction, not zero.
    const d1 = bsplineDeriv(poly, 0.5);
    expect(d1.x).toBeCloseTo(10, 9);
    expect(d1.y).toBeCloseTo(0, 9);
  });

  it("⚠⚠ order above 2 is a TYPE error, not a short array", () => {
    /**
     * The first version took a plain `number` and silently returned three
     * entries when asked for five — a caller got less than it asked for with no
     * reason, which is the worst of the available failures. The general rule is
     * a binomial sum over every lower derivative and nothing in Draft wants a
     * third derivative, so the API is narrowed instead of guessed at.
     */
    // @ts-expect-error `order` is 0 | 1 | 2 — this must not compile.
    bsplineDerivatives(CIRCLE, 1.5, 4);
    // And what IS offered returns exactly what it promises.
    expect(bsplineDerivatives(CIRCLE, 1.5, 0)).toHaveLength(1);
    expect(bsplineDerivatives(CIRCLE, 1.5, 1)).toHaveLength(2);
    expect(bsplineDerivatives(CIRCLE, 1.5, 2)).toHaveLength(3);
  });

  it("⚠ a degree-2 curve's own limit: the derivative net runs out, not the API", () => {
    // A quadratic has a constant second derivative per span and nothing above
    // it. That is the curve's property, and it is why `deriv2` is the ceiling
    // worth offering rather than an arbitrary one.
    const d2 = bsplineDeriv2(CIRCLE, 1.5);
    expect(Number.isFinite(d2.x)).toBe(true);
    expect(Number.isFinite(d2.y)).toBe(true);
  });

  it("position from `bsplineDerivatives` matches `bsplinePointAt`", () => {
    // The two entry points must not drift. Same curve, same parameter, same
    // point — or the derivative work has quietly forked the evaluator.
    for (const u of [0, 0.4, 1.0, 2.5, 4]) {
      const [p] = bsplineDerivatives(CIRCLE, u, 2);
      const q = bsplinePointAt(CIRCLE, u);
      expect(p.x).toBeCloseTo(q.x, 12);
      expect(p.y).toBeCloseTo(q.y, 12);
    }
  });

  it("evaluates across the whole domain without producing NaN", () => {
    const [lo, hi] = domainOf(CIRCLE);
    for (let i = 0; i <= 100; i++) {
      const ds = bsplineDerivatives(CIRCLE, lo + ((hi - lo) * i) / 100, 2);
      for (const d of ds) {
        expect(Number.isFinite(d.x)).toBe(true);
        expect(Number.isFinite(d.y)).toBe(true);
      }
    }
  });
});
