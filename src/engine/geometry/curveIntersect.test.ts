import { describe, expect, it } from "vitest";
import { curvesOf, intersectCurves, intersectEntities } from "./curveIntersect";
import {
  makeArc,
  makeCircle,
  makeEllipse,
  makeLine,
  makePolyline,
  makeSpline,
  makeText,
} from "../scene/entity";
import { closestOnEllipse, ellipsePointAt, type Ellipse } from "./ellipse";
import { closestOnSpline, type Spline } from "./spline";
import { dist, pt, TAU } from "./vec";

/**
 * Curve intersections (spec.md §2.5, §6.8).
 *
 * The property every case here is really checking: a reported crossing is a
 * point that lies on BOTH curves. That is what an Intersection snap promises and
 * what TRIM needs, and it is the one thing a sample-and-hope implementation gets
 * wrong — its answers are on the polylines, not on the curves.
 */

const near = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(tol);

/**
 * How far a point is from a curve, measured EXACTLY.
 *
 * Through the kernel's own Newton-refined nearest-point rather than by sampling:
 * a sampled measurement has an error of half the sample spacing, which on a
 * 35-unit curve at 4,000 samples is 0.004 — a hundred times looser than the
 * accuracy being checked, so it would report the measurement's error as the
 * intersector's. That is a mistake worth naming, because it is the same class of
 * error as taking a polyline crossing for a curve crossing.
 */
const offSpline = (s: Spline, p: { x: number; y: number }) => dist(p, closestOnSpline(s, p));
const offEllipse = (e: Ellipse, p: { x: number; y: number }) => dist(p, closestOnEllipse(e, p));

describe("an ellipse against a line", () => {
  const ellipse = makeEllipse("e", { center: pt(0, 0), major: pt(10, 0), ratio: 0.5 }, "0");

  it("finds BOTH crossings of a chord", () => {
    const line = makeLine("l", pt(-20, 1), pt(20, 1), "0");
    const hits = intersectEntities(ellipse, line);
    expect(hits).toHaveLength(2);
    // On the ellipse: x²/100 + y²/25 = 1.
    for (const h of hits) near((h.x * h.x) / 100 + (h.y * h.y) / 25, 1, 1e-9);
    // And on the line.
    for (const h of hits) near(h.y, 1, 1e-9);
  });

  it("finds NONE when the line misses", () => {
    expect(intersectEntities(ellipse, makeLine("l", pt(-20, 9), pt(20, 9), "0"))).toEqual([]);
  });

  it("stops at the LINE's own ends, not its extension", () => {
    // TRIM's boundaries are the entities on screen. A crossing found on the
    // infinite line through a segment is not a crossing a drafter can see.
    const stub = makeLine("l", pt(-20, 1), pt(-11, 1), "0");
    expect(intersectEntities(ellipse, stub)).toEqual([]);
  });

  it("stops at an ARC's own sweep", () => {
    const arc = makeEllipse(
      "e2",
      { center: pt(0, 0), major: pt(10, 0), ratio: 0.5, startParam: 0, endParam: Math.PI / 2 },
      "0",
    );
    // A horizontal line at y = 1 crosses the FULL ellipse twice and this
    // quarter-arc once.
    expect(intersectEntities(arc, makeLine("l", pt(-20, 1), pt(20, 1), "0"))).toHaveLength(1);
  });
});

describe("an ellipse against a circle", () => {
  it("finds all four crossings", () => {
    // The case the exact solvers cannot express at all: a conic against a
    // circle is a quartic.
    const e = makeEllipse("e", { center: pt(0, 0), major: pt(10, 0), ratio: 0.4 }, "0");
    const c = makeCircle("c", pt(0, 0), 5, "0");
    const hits = intersectEntities(e, c);
    expect(hits).toHaveLength(4);
    for (const h of hits) {
      near(Math.hypot(h.x, h.y), 5, 1e-6);
      near((h.x * h.x) / 100 + (h.y * h.y) / 16, 1, 1e-6);
    }
  });

  it("finds nothing when one is inside the other", () => {
    const e = makeEllipse("e", { center: pt(0, 0), major: pt(10, 0), ratio: 0.5 }, "0");
    expect(intersectEntities(e, makeCircle("c", pt(0, 0), 2, "0"))).toEqual([]);
  });
});

describe("an ellipse against another ellipse", () => {
  it("finds the crossings of two overlapping ovals", () => {
    const a = makeEllipse("a", { center: pt(0, 0), major: pt(10, 0), ratio: 0.4 }, "0");
    const b = makeEllipse("b", { center: pt(0, 0), major: pt(0, 10), ratio: 0.4 }, "0");
    const hits = intersectEntities(a, b);
    expect(hits).toHaveLength(4);
    for (const h of hits) {
      near((h.x * h.x) / 100 + (h.y * h.y) / 16, 1, 1e-6);
      near((h.y * h.y) / 100 + (h.x * h.x) / 16, 1, 1e-6);
    }
  });
});

describe("a spline against things", () => {
  const wavy = makeSpline(
    "s",
    { points: [pt(0, 0), pt(10, 8), pt(14, -2), pt(30, 4)], closed: false },
    "0",
  );

  it("crosses a line THREE times where the curve waves across it", () => {
    // A count a chord-based search gets wrong: the fit points alone cross the
    // line a different number of times from the curve through them.
    const line = makeLine("l", pt(-5, 3), pt(35, 3), "0");
    const hits = intersectEntities(wavy, line);
    expect(hits).toHaveLength(3);
    for (const h of hits) near(h.y, 3, 1e-6);
  });

  it("puts every hit ON the spline, not merely near it", () => {
    // The property that separates a refined answer from a sampled one.
    const line = makeLine("l", pt(-5, 3), pt(35, 3), "0");
    const shape: Spline = { points: wavy.points, closed: false };
    for (const h of intersectEntities(wavy, line)) {
      expect(offSpline(shape, h)).toBeLessThan(1e-6);
    }
  });

  it("crosses a circle", () => {
    const c = makeCircle("c", pt(14, 0), 4, "0");
    const hits = intersectEntities(wavy, c);
    expect(hits.length).toBeGreaterThanOrEqual(2);
    for (const h of hits) near(dist(h, pt(14, 0)), 4, 1e-6);
  });

  it("crosses ANOTHER spline", () => {
    // Neither side has an implicit form worth writing, so this is the case that
    // proves the general path is general.
    const other = makeSpline(
      "s2",
      { points: [pt(2, 10), pt(8, -6), pt(20, 10), pt(28, -6)], closed: false },
      "0",
    );
    const hits = intersectEntities(wavy, other);
    expect(hits.length).toBeGreaterThanOrEqual(2);
    for (const h of hits) {
      expect(offSpline({ points: wavy.points, closed: false }, h)).toBeLessThan(1e-6);
      expect(offSpline({ points: other.points, closed: false }, h)).toBeLessThan(1e-6);
    }
  });

  it("crosses an ellipse", () => {
    const e = makeEllipse("e", { center: pt(14, 2), major: pt(8, 0), ratio: 0.6 }, "0");
    const shape = { center: pt(14, 2), major: pt(8, 0), ratio: 0.6 };
    const hits = intersectEntities(wavy, e);
    expect(hits.length).toBeGreaterThanOrEqual(2);
    for (const h of hits) {
      expect(offSpline({ points: wavy.points, closed: false }, h)).toBeLessThan(1e-6);
      expect(offEllipse(shape, h)).toBeLessThan(1e-6);
    }
  });
});

describe("the exact solvers are still used for the classic family", () => {
  it("gives line × line the exact answer", () => {
    const a = makeLine("a", pt(0, 0), pt(10, 10), "0");
    const b = makeLine("b", pt(0, 10), pt(10, 0), "0");
    const [h] = intersectEntities(a, b);
    // EXACTLY 5,5 — not 5 ± a sampling tolerance, which is what a numeric
    // search would give and what would make a snap marker drift at high zoom.
    expect(h).toEqual(pt(5, 5));
  });

  it("gives circle × circle the exact answer", () => {
    const a = makeCircle("a", pt(0, 0), 5, "0");
    const b = makeCircle("b", pt(6, 0), 5, "0");
    const hits = intersectEntities(a, b);
    expect(hits).toHaveLength(2);
    for (const h of hits) expect(h.x).toBe(3);
  });

  it("still walks every span of a POLYLINE", () => {
    const poly = makePolyline(
      "p",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 10, y: 0, bulge: 0 },
        { x: 10, y: 10, bulge: 0 },
      ],
      false,
      "0",
    );
    const line = makeLine("l", pt(-5, 5), pt(15, 5), "0");
    // Crosses the vertical span once; the horizontal one not at all.
    expect(intersectEntities(poly, line)).toHaveLength(1);
  });

  it("finds an ellipse against a POLYLINE's ARC span", () => {
    // Mixed: the general path has to walk the polyline's spans too, or a bulged
    // span is silently invisible to it.
    //
    // The radius is chosen to CROSS: the ellipse's own radius runs from 9 to 10,
    // so a semicircle at 9.5 cuts it and one at 8 or 12 would not touch it at
    // all — a fixture that cannot cross proves nothing about a search for
    // crossings.
    const poly = makePolyline(
      "p",
      [
        { x: -9.5, y: 0, bulge: 1 },
        { x: 9.5, y: 0, bulge: 0 },
      ],
      false,
      "0",
    );
    const shape = { center: pt(0, 0), major: pt(10, 0), ratio: 0.9 };
    const e = makeEllipse("e", shape, "0");
    const hits = intersectEntities(e, poly);
    expect(hits).toHaveLength(2);
    for (const h of hits) {
      expect(offEllipse(shape, h)).toBeLessThan(1e-6);
      near(dist(h, pt(0, 0)), 9.5, 1e-6);
    }
  });
});

describe("what it refuses to report", () => {
  it("does not report a TANGENCY as a crossing", () => {
    // The curves DO meet there — this is not a claim that they miss. The root
    // is double and the system singular, so its position cannot be pinned
    // better than the sampling that found it, and a point that could be
    // visibly off the true touch is worse than none (§2.5).
    const e = makeEllipse("e", { center: pt(0, 0), major: pt(10, 0), ratio: 0.5 }, "0");
    const tangent = makeLine("l", pt(-20, 5), pt(20, 5), "0");
    expect(intersectEntities(e, tangent)).toEqual([]);
  });

  it("reports a TANGENCY at most once, never as a scatter", () => {
    // The case that reaches the singular-Jacobian guard. Two internally tangent
    // circles run so close near the touch that their sampled polylines cross
    // each other repeatedly — every one of those is a candidate, and every one
    // has parallel derivatives there. Without the guard the Intersection snap
    // offers a spray of points along the arc where there is ONE touch.
    //
    // The invariant is therefore "at most one, and if there is one it is the
    // true touch" rather than "none": where the sampling happens to include the
    // exact tangency, reporting it is the right answer.
    //
    // Forced through the GENERAL path: as entities these two would go to the
    // exact circle solver, which answers by algebra.
    const [big] = curvesOf(makeCircle("a", pt(0, 0), 10, "0"));
    const [small] = curvesOf(makeCircle("b", pt(2, 0), 8, "0"));
    const hits = intersectCurves(big, small);
    expect(hits.length).toBeLessThanOrEqual(1);
    for (const h of hits) expect(dist(h.point, pt(10, 0))).toBeLessThan(1e-6);
  });

  it("reports each crossing ONCE, not once per sample that found it", () => {
    const e = makeEllipse("e", { center: pt(0, 0), major: pt(10, 0), ratio: 0.5 }, "0");
    const line = makeLine("l", pt(0, -20), pt(0, 20), "0");
    expect(intersectEntities(e, line)).toHaveLength(2);
  });

  it("treats an entity as line work or as nothing, with no third case", () => {
    // A hatch's outline belongs to its boundary entities and a dimension is
    // annotation — the same exclusions the snap used to make by omission, now
    // made once and explicitly.
    expect(curvesOf(makeArc("a", { center: pt(0, 0), radius: 1, startAngle: 0, endAngle: 1 }, "0"))).toHaveLength(1);
    expect(curvesOf(makeText("t", pt(0, 0), "hi", 2, "0"))).toHaveLength(0);
  });
});

describe("the refinement, not the sampling, decides accuracy", () => {
  it("lands on the true crossing however coarse the sampling", () => {
    // The same crossing found at a coarse tolerance and a fine one must be the
    // SAME point. If the samples were the answer, the two would differ by the
    // sampling step.
    const e = curvesOf(makeEllipse("e", { center: pt(0, 0), major: pt(10, 0), ratio: 0.5 }, "0"))[0];
    const l = curvesOf(makeLine("l", pt(-20, 2), pt(20, 2), "0"))[0];
    const coarse = intersectCurves(e, l, 1);
    const fine = intersectCurves(e, l, 1e-6);
    expect(coarse).toHaveLength(2);
    expect(fine).toHaveLength(2);
    const sorted = (hits: typeof coarse) => [...hits].sort((a, b) => a.point.x - b.point.x);
    sorted(coarse).forEach((h, i) => {
      expect(dist(h.point, sorted(fine)[i].point)).toBeLessThan(1e-6);
    });
  });

  it("reports the parameter of each hit on BOTH curves", () => {
    // What TRIM needs: not just where they cross, but where along the target.
    const e = curvesOf(makeEllipse("e", { center: pt(0, 0), major: pt(10, 0), ratio: 0.5 }, "0"))[0];
    const l = curvesOf(makeLine("l", pt(0, -20), pt(0, 20), "0"))[0];
    for (const h of intersectCurves(e, l)) {
      expect(dist(e.at(h.u), h.point)).toBeLessThan(1e-6);
      expect(dist(l.at(h.v), h.point)).toBeLessThan(1e-6);
      // A full ellipse's parameter runs 0..1 across the whole sweep.
      expect(h.u).toBeGreaterThanOrEqual(0);
      expect(h.u).toBeLessThanOrEqual(1);
    }
  });

  it("agrees with the ellipse's own parameterisation", () => {
    const shape = { center: pt(0, 0), major: pt(10, 0), ratio: 0.5 };
    const e = curvesOf(makeEllipse("e", shape, "0"))[0];
    const l = curvesOf(makeLine("l", pt(-20, 0), pt(20, 0), "0"))[0];
    const hits = intersectCurves(e, l);
    expect(hits).toHaveLength(2);
    for (const h of hits) {
      expect(dist(ellipsePointAt(shape, h.u * TAU), h.point)).toBeLessThan(1e-6);
    }
  });
});

describe("the second derivative every curve promises", () => {
  /**
   * Checked against a CENTRAL DIFFERENCE of the first derivative, which is an
   * independent measurement rather than the same formula written twice.
   *
   * This is the contract, not a detail of one consumer: `Curve` says a curve can
   * be differentiated twice, and §6.7's offset asks every kind for its curvature.
   * A missing chain-rule factor is invisible to an intersection — which only ever
   * uses the first derivative — and silently scales the curvature of one curve
   * kind, so the offset of a spline would refuse or accept at the wrong distance
   * while every other test passed.
   */
  const agrees = (e: Parameters<typeof curvesOf>[0]) => {
    for (const c of curvesOf(e)) {
      for (const u of [0.17, 0.41, 0.73]) {
        const h = 1e-5;
        const a = c.deriv(u - h);
        const b = c.deriv(u + h);
        const fd = pt((b.x - a.x) / (2 * h), (b.y - a.y) / (2 * h));
        const got = c.deriv2(u);
        const scale = Math.max(1, Math.hypot(fd.x, fd.y));
        expect(Math.hypot(got.x - fd.x, got.y - fd.y) / scale).toBeLessThan(1e-4);
      }
    }
  };

  it("agrees with a finite difference on a line", () => {
    agrees(makeLine("l", pt(-4, 1), pt(9, 6), "0"));
  });

  it("agrees with a finite difference on a circle and an arc", () => {
    agrees(makeCircle("c", pt(3, 2), 7, "0"));
    agrees(makeArc("a", { center: pt(3, 2), radius: 7, startAngle: 0.4, endAngle: 2.9 }, "0"));
  });

  it("agrees with a finite difference on an ellipse and an elliptical arc", () => {
    const e: Ellipse = { center: pt(7, -3), major: pt(8.66, 5), ratio: 0.4 };
    agrees(makeEllipse("e", e, "0"));
    agrees(makeEllipse("e2", { ...e, startParam: 0.3, endParam: 2.4 }, "0"));
  });

  it("agrees with a finite difference on a spline, open and closed", () => {
    const points = [pt(0, 0), pt(10, 8), pt(14, -2), pt(30, 4), pt(33, 12)];
    agrees(makeSpline("s", { points, closed: false }, "0"));
    agrees(makeSpline("s2", { points, closed: true }, "0"));
  });

  it("agrees with a finite difference on every span of a polyline", () => {
    agrees(
      makePolyline(
        "p",
        [
          { x: 0, y: 0, bulge: 0 },
          { x: 10, y: 0, bulge: 0.6 },
          { x: 14, y: 9, bulge: 0 },
        ],
        false,
        "0",
      ),
    );
  });
});
