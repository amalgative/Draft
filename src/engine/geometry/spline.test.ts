import { describe, expect, it } from "vitest";
import {
  closestOnSpline,
  cubicAt,
  cubicBounds,
  cubicDerivativeAt,
  cubicLength,
  flattenSpline,
  pointOnSpline,
  splineAt,
  splineBounds,
  splineLength,
  splineMidpoint,
  splineSpans,
  splineTangentAt,
  splitCubic,
  transformSpline,
  type Cubic,
  type Spline,
} from "./spline";
import { fromTRS, type Mat } from "./mat";
import { dist, length, pt } from "./vec";

/**
 * Spline geometry (spec.md §5.8, §14 gap 5).
 *
 * The property that matters most, and the one every case below is really
 * checking: **the curve passes THROUGH the points**. That is what the tool is
 * and what separates it from a control-vertex spline, where the stored points
 * are mostly not on the curve at all.
 *
 * Fixtures are deliberately UNEVENLY spaced and not symmetric — an evenly spaced
 * row of points makes the interior solve nearly trivial and hides an end
 * condition that was applied to the wrong end.
 */

const wavy = (): Spline => ({
  points: [pt(0, 0), pt(10, 8), pt(14, -2), pt(30, 4), pt(33, 12)],
  closed: false,
});

const ring = (): Spline => ({
  points: [pt(0, 0), pt(12, 3), pt(15, 14), pt(2, 11)],
  closed: true,
});

const near = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(tol);

describe("it passes through its points, which is what a spline IS", () => {
  it("starts and ends on the first and last point", () => {
    const spans = splineSpans(wavy());
    expect(spans[0].p0).toEqual(pt(0, 0));
    expect(spans[spans.length - 1].p3).toEqual(pt(33, 12));
  });

  it("hits every INTERIOR point exactly, not near it", () => {
    // The difference between an interpolating spline and a control-vertex one.
    // A curve that merely passed close would look right and would put every
    // grip and every snap somewhere the curve is not.
    const s = wavy();
    const spans = splineSpans(s);
    s.points.forEach((p, i) => {
      if (i < spans.length) expect(spans[i].p0).toEqual(p);
    });
    expect(spans).toHaveLength(4);
  });

  it("closes onto its first point without a seam", () => {
    const spans = splineSpans(ring());
    expect(spans).toHaveLength(4);
    expect(spans[spans.length - 1].p3).toEqual(pt(0, 0));
  });

  it("is a STRAIGHT LINE through two points", () => {
    // The degenerate case a general solve gets wrong by producing a bulge:
    // two points name no curvature, so anything but a straight line is invented.
    const s: Spline = { points: [pt(0, 0), pt(10, 5)], closed: false };
    for (const t of [0.25, 0.5, 0.75]) {
      const p = splineAt(s, t);
      near(p.y, p.x / 2, 1e-9);
    }
  });
});

describe("smoothness — the reason it is a cubic and not a chain of arcs", () => {
  /** Second derivative of a span at t, by the Bézier formula. */
  const secondAt = (c: Cubic, t: number) => ({
    x: 6 * ((1 - t) * (c.p2.x - 2 * c.p1.x + c.p0.x) + t * (c.p3.x - 2 * c.p2.x + c.p1.x)),
    y: 6 * ((1 - t) * (c.p2.y - 2 * c.p1.y + c.p0.y) + t * (c.p3.y - 2 * c.p2.y + c.p1.y)),
  });

  it("matches the TANGENT across every interior point", () => {
    const spans = splineSpans(wavy());
    for (let i = 0; i + 1 < spans.length; i++) {
      const before = cubicDerivativeAt(spans[i], 1);
      const after = cubicDerivativeAt(spans[i + 1], 0);
      near(before.x, after.x, 1e-9);
      near(before.y, after.y, 1e-9);
    }
  });

  it("matches the CURVATURE too — C², not merely C¹", () => {
    // C¹ alone is what a Catmull-Rom gives, and its curvature jumps are visible
    // at every point under a wide lineweight. This is the whole reason for the
    // tridiagonal solve rather than a local formula.
    const spans = splineSpans(wavy());
    for (let i = 0; i + 1 < spans.length; i++) {
      const before = secondAt(spans[i], 1);
      const after = secondAt(spans[i + 1], 0);
      near(before.x, after.x, 1e-9);
      near(before.y, after.y, 1e-9);
    }
  });

  it("is smooth ACROSS THE SEAM of a closed spline", () => {
    // The cyclic solve exists for exactly this. Duplicating an end point to
    // fake it leaves a curvature break where a closed curve is most obviously
    // smooth — and the seam is the one place nobody looks for a bug.
    const spans = splineSpans(ring());
    const last = spans[spans.length - 1];
    const first = spans[0];
    const d1 = cubicDerivativeAt(last, 1);
    const d2 = cubicDerivativeAt(first, 0);
    near(d1.x, d2.x, 1e-9);
    near(d1.y, d2.y, 1e-9);
    const s1 = secondAt(last, 1);
    const s2 = secondAt(first, 0);
    near(s1.x, s2.x, 1e-9);
    near(s1.y, s2.y, 1e-9);
  });

  it("has ZERO curvature at a NATURAL end", () => {
    // The default end condition, and what an unheld strip does. Without it the
    // curve flicks outward past the last point.
    const spans = splineSpans(wavy());
    const start = secondAt(spans[0], 0);
    near(start.x, 0, 1e-9);
    near(start.y, 0, 1e-9);
    const end = secondAt(spans[spans.length - 1], 1);
    near(end.x, 0, 1e-9);
    near(end.y, 0, 1e-9);
  });

  it("scales a held tangent by the CHORD, so the end curves rather than corners", () => {
    // A tangent ANGLE names a direction and says nothing about speed, so the
    // speed is a decision: it is the first chord's length. Given a UNIT
    // derivative instead, on a 12-unit chord, the held end barely leaves the
    // first point and then whips round to catch up — a corner wearing the word
    // tangent.
    const s: Spline = { ...wavy(), startTangent: 0.3, endTangent: 2 };
    const spans = splineSpans(s);
    const firstChord = dist(s.points[0], s.points[1]);
    const lastChord = dist(s.points[s.points.length - 2], s.points[s.points.length - 1]);
    expect(firstChord).toBeGreaterThan(5); // the fixture makes the two distinguishable
    near(length(cubicDerivativeAt(spans[0], 0)), firstChord, 1e-9);
    near(length(cubicDerivativeAt(spans[spans.length - 1], 1)), lastChord, 1e-9);
  });

  it("leaves a HELD end in the direction it was given", () => {
    const s: Spline = { ...wavy(), startTangent: Math.PI / 2 };
    const d = cubicDerivativeAt(splineSpans(s)[0], 0);
    near(Math.atan2(d.y, d.x), Math.PI / 2, 1e-9);
    // And the other end is still natural, so one tangent does not hold both.
    const spans = splineSpans(s);
    const endSecond = secondAt(spans[spans.length - 1], 1);
    near(endSecond.x, 0, 1e-9);
  });
});

describe("bounds", () => {
  it("are TIGHT against the curve, not the control hull", () => {
    // A span's hull can be far bigger than the curve. A box built from it would
    // inflate the R-tree and make a crossing selection catch splines nowhere
    // near the window.
    const s = wavy();
    const b = splineBounds(s);
    let maxY = -Infinity;
    for (let i = 0; i <= 2000; i++) maxY = Math.max(maxY, splineAt(s, i / 2000).y);
    near(b.maxY, maxY, 1e-3);
  });

  it("contains every sampled point", () => {
    for (const s of [wavy(), ring()]) {
      const b = splineBounds(s);
      for (let i = 0; i <= 500; i++) {
        const p = splineAt(s, i / 500);
        expect(p.x).toBeGreaterThanOrEqual(b.minX - 1e-9);
        expect(p.x).toBeLessThanOrEqual(b.maxX + 1e-9);
        expect(p.y).toBeGreaterThanOrEqual(b.minY - 1e-9);
        expect(p.y).toBeLessThanOrEqual(b.maxY + 1e-9);
      }
    }
  });

  it("reaches PAST the endpoints where the curve overshoots", () => {
    // The failure the derivative roots exist to catch: this fixture's curve
    // swings below its lowest point on the way between two of them.
    const s = wavy();
    const b = splineBounds(s);
    const lowest = Math.min(...s.points.map((p) => p.y));
    expect(b.minY).toBeLessThan(lowest - 1e-6);
  });

  it("solves a span with no interior extreme without inventing one", () => {
    const straight: Cubic = { p0: pt(0, 0), p1: pt(1, 1), p2: pt(2, 2), p3: pt(3, 3) };
    const b = cubicBounds(straight);
    expect(b).toEqual({ minX: 0, minY: 0, maxX: 3, maxY: 3 });
  });
});

describe("flattening", () => {
  it("stays within tolerance of the true curve", () => {
    const s = wavy();
    const points = flattenSpline(s, 0.01);
    for (let i = 0; i < points.length - 1; i++) {
      const m = pt((points[i].x + points[i + 1].x) / 2, (points[i].y + points[i + 1].y) / 2);
      expect(dist(m, closestOnSpline(s, m))).toBeLessThanOrEqual(0.02);
    }
  });

  it("subdivides ADAPTIVELY — more where the curve turns", () => {
    // A uniform count either facets the tight part or wastes segments on the
    // straight one. The point of measuring flatness is that neither happens.
    const tight: Spline = { points: [pt(0, 0), pt(1, 6), pt(2, 0)], closed: false };
    const lazy: Spline = { points: [pt(0, 0), pt(50, 1), pt(100, 0)], closed: false };
    const per = (s: Spline) => flattenSpline(s, 0.01).length / splineSpans(s).length;
    expect(per(tight)).toBeGreaterThan(per(lazy));
  });

  it("starts and ends ON the spline's own ends", () => {
    const points = flattenSpline(wavy(), 0.01);
    expect(points[0]).toEqual(pt(0, 0));
    expect(points[points.length - 1]).toEqual(pt(33, 12));
  });

  it("returns to the start for a CLOSED one", () => {
    const points = flattenSpline(ring(), 0.01);
    expect(dist(points[0], points[points.length - 1])).toBeLessThan(1e-9);
  });

  it("subdivides more finely for a tighter tolerance", () => {
    expect(flattenSpline(wavy(), 0.001).length).toBeGreaterThan(
      flattenSpline(wavy(), 0.5).length,
    );
  });
});

describe("the nearest point", () => {
  it("beats every sampled point on the curve", () => {
    const s = wavy();
    for (const p of [pt(5, 10), pt(20, -8), pt(31, 0), pt(0, 0)]) {
      const best = dist(p, closestOnSpline(s, p));
      for (let i = 0; i <= 1000; i++) {
        expect(best).toBeLessThanOrEqual(dist(p, splineAt(s, i / 1000)) + 1e-6);
      }
    }
  });

  it("finds the RIGHT lobe when the curve folds back past itself", () => {
    // A cubic can double back, so the objective has several minima and Newton
    // from a bad start settles into the wrong one. The coarse sample before it
    // is what picks the right basin.
    const s: Spline = { points: [pt(0, 0), pt(10, 10), pt(0, 20), pt(10, 30)], closed: false };
    const p = pt(9, 29);
    const got = closestOnSpline(s, p);
    let best = Infinity;
    for (let i = 0; i <= 2000; i++) best = Math.min(best, dist(p, splineAt(s, i / 2000)));
    near(dist(p, got), best, 1e-3);
  });

  it("answers hit-testing against the true curve", () => {
    const s = wavy();
    expect(pointOnSpline(s, splineAt(s, 0.37), 1e-6)).toBe(true);
    expect(pointOnSpline(s, pt(15, 15), 0.5)).toBe(false);
  });
});

describe("length and the midpoint", () => {
  it("measures a straight span exactly", () => {
    // The one case with a closed form, which is why it is worth pinning:
    // quadrature that was subtly wrong would still look plausible on a curve.
    const straight: Cubic = { p0: pt(0, 0), p1: pt(1, 0), p2: pt(2, 0), p3: pt(3, 0) };
    near(cubicLength(straight), 3, 1e-9);
  });

  it("agrees with a dense chord sum", () => {
    const s = wavy();
    let sum = 0;
    for (let i = 0; i < 20000; i++) {
      sum += dist(splineAt(s, i / 20000), splineAt(s, (i + 1) / 20000));
    }
    expect(Math.abs(splineLength(s) - sum) / sum).toBeLessThan(1e-5);
  });

  it("puts the MIDPOINT half the LENGTH along, not half the parameter", () => {
    // Those are different points on a spline with unevenly spaced fit points,
    // and a Midpoint snap that is not in the middle is what §2.5 forbids.
    const s = wavy();
    const m = splineMidpoint(s);
    const half = splineLength(s) / 2;
    // Walk to it and check the distance travelled.
    let travelled = 0;
    let prev = splineAt(s, 0);
    let reached = 0;
    for (let i = 1; i <= 20000; i++) {
      const q = splineAt(s, i / 20000);
      travelled += dist(prev, q);
      prev = q;
      if (travelled >= half && !reached) reached = i / 20000;
    }
    expect(dist(m, splineAt(s, reached))).toBeLessThan(0.05);
    // And it is genuinely NOT the parameter midpoint on this fixture.
    expect(dist(m, splineAt(s, 0.5))).toBeGreaterThan(0.1);
  });
});

describe("splitting a span", () => {
  it("gives two halves that trace the same curve", () => {
    const c: Cubic = { p0: pt(0, 0), p1: pt(2, 8), p2: pt(9, -3), p3: pt(12, 5) };
    const [l, r] = splitCubic(c, 0.4);
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      expect(dist(cubicAt(l, t), cubicAt(c, t * 0.4))).toBeLessThan(1e-9);
      expect(dist(cubicAt(r, t), cubicAt(c, 0.4 + t * 0.6))).toBeLessThan(1e-9);
    }
  });
});

describe("the tangent", () => {
  it("points along the curve", () => {
    const s = wavy();
    for (const t of [0.1, 0.45, 0.8]) {
      const dir = splineTangentAt(s, t);
      const ahead = splineAt(s, t + 1e-5);
      const here = splineAt(s, t);
      expect(dir.x * (ahead.x - here.x) + dir.y * (ahead.y - here.y)).toBeGreaterThan(0);
    }
  });
});

describe("through an affine transform", () => {
  const agrees = (s: Spline, m: Mat) => {
    const out = transformSpline(s, m);
    for (let i = 0; i <= 60; i++) {
      const p = splineAt(s, i / 60);
      const image = pt(p.x * m.a + p.y * m.c + m.e, p.x * m.b + p.y * m.d + m.f);
      expect(dist(image, splineAt(out, i / 60))).toBeLessThan(1e-6);
    }
    return out;
  };

  it("moves ONLY the points — the curve follows", () => {
    // The payoff for storing what the drafter picked: a transform is the same
    // three lines a polyline needs, with nothing to re-solve.
    const out = agrees(wavy(), fromTRS(pt(4, -3), 0.7, 2.5));
    expect(out.points).toHaveLength(5);
    expect(out.closed).toBe(false);
  });

  it("carries a CLOSED one through unchanged in kind", () => {
    const out = agrees(ring(), fromTRS(pt(1, 1), -0.4, 1));
    expect(out.closed).toBe(true);
  });

  it("ROTATES a held tangent without translating it", () => {
    // A tangent is a direction. Put through the point conversion it would pick
    // up the translation and hold the end in a direction nobody asked for.
    const s: Spline = { ...wavy(), startTangent: 0 };
    const out = transformSpline(s, fromTRS(pt(100, 100), Math.PI / 2, 1));
    near(out.startTangent!, Math.PI / 2, 1e-9);
  });

  it("REFLECTS a held tangent under a mirror", () => {
    const s: Spline = { ...wavy(), startTangent: Math.PI / 4 };
    const mirror: Mat = { a: -1, b: 0, c: 0, d: 1, e: 0, f: 0 };
    const out = agrees(s, mirror);
    near(Math.abs(out.startTangent!), (3 * Math.PI) / 4, 1e-9);
  });
});
