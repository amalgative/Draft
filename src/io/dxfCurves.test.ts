import { describe, expect, test } from "vitest";
import { importDxf } from "./dxfImport";
import {
  bsplinePointAt,
  bsplineRefusal,
  domainOf,
  sampleBSplineWithin,
  defaultSampleTolerance,
  type BSpline,
} from "../engine/geometry/bspline";
import { flattenSpline } from "../engine/geometry/spline";
import { isFullEllipse, majorRadius, minorRadius, ellipseTilt } from "../engine/geometry/ellipse";
import { pt } from "../engine/geometry/vec";
import type { EllipseEntity, SplineEntity, PolylineEntity, Entity } from "../engine/scene/entity";

/**
 * Reading DXF's SPLINE and ELLIPSE (spec.md §13.2).
 *
 * **Every fixture here is hand-written DXF**, and it has to be: Draft WRITES
 * R12, which has no SPLINE and no ELLIPSE, so a round trip through its own
 * exporter cannot exercise a single line of this. That is the asymmetry the
 * importer is built on — what a reader accepts is a question about other
 * people's files — and it means these tests are against the FORMAT rather than
 * against our writer, which is the stronger thing to test against anyway.
 */
let seq = 0;
const ids = () => `i${++seq}`;

const dxf = (...pairs: (string | number)[]) => pairs.join("\r\n") + "\r\n";

const entities = (...body: (string | number)[]): Entity[] =>
  importDxf(dxf(0, "SECTION", 2, "ENTITIES", ...body, 0, "ENDSEC", 0, "EOF"), ids).entities;

const only = <T extends Entity>(...body: (string | number)[]): T => {
  const es = entities(...body);
  expect(es).toHaveLength(1);
  return es[0] as T;
};

/** Distance from a point to a segment — the deviation the sampler bounds. */
function distToSegment(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L = dx * dx + dy * dy;
  const t = L === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

describe("the B-spline evaluator", () => {
  /** The canonical clamped cubic: 4 controls, knots 0,0,0,0,1,1,1,1 — one Bézier. */
  const bezier: BSpline = {
    degree: 3,
    controls: [pt(0, 0), pt(0, 10), pt(10, 10), pt(10, 0)],
    knots: [0, 0, 0, 0, 1, 1, 1, 1],
  };

  test("a clamped spline STARTS and ENDS on its outer control points", () => {
    // The defining property of a clamped knot vector, and the one thing that
    // separates "evaluated correctly" from "roughly the right shape".
    const [lo, hi] = domainOf(bezier);
    expect(bsplinePointAt(bezier, lo)).toEqual(pt(0, 0));
    const end = bsplinePointAt(bezier, hi);
    expect(end.x).toBeCloseTo(10, 9);
    expect(end.y).toBeCloseTo(0, 9);
  });

  test("it does NOT pass through its interior control points", () => {
    // The whole reason this module exists. Treating control points as fit points
    // is the trap `splineFrom` is written to avoid, and a test that could not
    // tell the two apart would be no defence against it. At the midpoint the
    // curve is far from both interior controls.
    const mid = bsplinePointAt(bezier, 0.5);
    expect(mid.x).toBeCloseTo(5, 9);
    // The Bézier through (0,10) and (10,10) reaches y = 7.5, not 10.
    expect(mid.y).toBeCloseTo(7.5, 9);
  });

  test("degree 1 IS the polyline through its controls", () => {
    // Exact, not approximate — which is why the importer gives it its own case.
    const linear: BSpline = {
      degree: 1,
      controls: [pt(0, 0), pt(10, 0), pt(10, 10)],
      knots: [0, 0, 1, 2, 2],
    };
    expect(bsplinePointAt(linear, 0.5)).toEqual(pt(5, 0));
    expect(bsplinePointAt(linear, 1)).toEqual(pt(10, 0));
    expect(bsplinePointAt(linear, 1.5)).toEqual(pt(10, 5));
  });

  test("a RATIONAL spline traces a true circular arc", () => {
    // The R in NURBS, and the sharpest available test of the homogeneous path:
    // a quadratic rational with the middle weight at cos(45°) is EXACTLY a
    // quarter circle, so every sample must sit on the unit circle to machine
    // precision. A polynomial-only evaluator gets the ends right and bulges
    // wrong in the middle, which no endpoint test would catch.
    const quarter: BSpline = {
      degree: 2,
      controls: [pt(1, 0), pt(1, 1), pt(0, 1)],
      knots: [0, 0, 0, 1, 1, 1],
      weights: [1, Math.SQRT1_2, 1],
    };
    for (let i = 0; i <= 8; i++) {
      const p = bsplinePointAt(quarter, i / 8);
      expect(Math.hypot(p.x, p.y)).toBeCloseTo(1, 12);
    }
  });

  test("weights of 1 give the same curve as no weights at all", () => {
    // Says the rational path is not a separate implementation that happens to
    // agree — it is the same one, with the division doing nothing.
    const weighted: BSpline = { ...bezier, weights: [1, 1, 1, 1] };
    for (let i = 0; i <= 4; i++) {
      const a = bsplinePointAt(bezier, i / 4);
      const b = bsplinePointAt(weighted, i / 4);
      expect(b.x).toBeCloseTo(a.x, 12);
      expect(b.y).toBeCloseTo(a.y, 12);
    }
  });

  test("sampling puts points AT the knots, not merely near them", () => {
    // Sampled per SPAN rather than uniformly, because a B-spline turns at its
    // knots and that is where a sample is worth most. Three spans, so the
    // interior knots must appear exactly.
    const three: BSpline = {
      degree: 2,
      controls: [pt(0, 0), pt(1, 2), pt(2, -2), pt(3, 2), pt(4, 0)],
      knots: [0, 0, 0, 1, 2, 3, 3, 3],
    };
    const tol = defaultSampleTolerance(three);
    const pts = sampleBSplineWithin(three, tol).points;
    const at1 = bsplinePointAt(three, 1);
    expect(pts.some((p) => Math.hypot(p.x - at1.x, p.y - at1.y) < 1e-12)).toBe(true);

    /**
     * ⚠ The COUNT is no longer the contract — the DEVIATION is. This asserted
     * "3 spans × 4 samples + 1 = 13" against the fixed-rate sampler; the
     * adaptive one spends points where the curve bends, so a count would pin an
     * implementation detail while saying nothing about accuracy. What is worth
     * holding is that the polyline stays within tolerance of the curve.
     */
    let worst = 0;
    for (let i = 0; i <= 400; i++) {
      const u = 3 * (i / 400);
      const q = bsplinePointAt(three, u);
      let best = Infinity;
      for (let k = 0; k + 1 < pts.length; k++) {
        best = Math.min(best, distToSegment(q, pts[k], pts[k + 1]));
      }
      worst = Math.max(worst, best);
    }
    expect(worst).toBeLessThanOrEqual(tol);
  });

  test("an INTERIOR repeated knot pins the curve to a control point", () => {
    // Every other fixture here is CLAMPED, and a clamped spline never reaches
    // de Boor's zero-width-interval branch — the repeats are at the ends, where
    // the arithmetic stays well defined. Only an INTERIOR knot repeated to the
    // degree collapses an interval, and that is the case the branch exists for:
    // it is what makes a spline able to have a corner. Without this fixture the
    // branch could take either answer and nothing would notice.
    const corner: BSpline = {
      degree: 3,
      controls: [pt(0, 0), pt(0, 5), pt(5, 10), pt(10, 10), pt(15, 10), pt(20, 5), pt(20, 0)],
      knots: [0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 2],
    };
    expect(bsplineRefusal(corner)).toBeNull();
    // Multiplicity 3 at u = 1 for a cubic: the curve interpolates the control
    // point exactly, which is the only value that is not an approximation.
    const at = bsplinePointAt(corner, 1);
    expect(at.x).toBeCloseTo(10, 12);
    expect(at.y).toBeCloseTo(10, 12);
  });

  test("an UNCLAMPED knot vector has a domain narrower than its knots", () => {
    // The other thing every clamped fixture hides: on a clamped spline the first
    // knot IS the start of the domain, so "the valid range" and "the whole knot
    // vector" are the same numbers. On a uniform vector they are not — and a
    // uniform vector is what a PERIODIC DXF spline arrives with, so this is a
    // real case rather than a constructed one. Evaluating outside [u_p, u_n+1]
    // is undefined, not merely inaccurate.
    const uniform: BSpline = {
      degree: 3,
      controls: [pt(0, 0), pt(0, 10), pt(10, 10), pt(10, 0)],
      knots: [0, 1, 2, 3, 4, 5, 6, 7],
    };
    expect(bsplineRefusal(uniform)).toBeNull();
    expect(domainOf(uniform)).toEqual([3, 4]);
    // And it is genuinely unclamped: the ends are NOT the outer control points.
    const start = bsplinePointAt(uniform, 3);
    expect(Math.hypot(start.x - 0, start.y - 0)).toBeGreaterThan(1);
    // Sampling stays inside the domain rather than walking off it.
    for (const q of sampleBSplineWithin(uniform, defaultSampleTolerance(uniform)).points) {
      expect(Number.isFinite(q.x) && Number.isFinite(q.y)).toBe(true);
      expect(q.y).toBeGreaterThan(0);
    }
  });

  test("a malformed knot vector is refused with the arithmetic, not a boolean", () => {
    expect(bsplineRefusal(bezier)).toBeNull();
    expect(bsplineRefusal({ ...bezier, knots: [0, 0, 0, 1, 1, 1] })).toMatch(/expected 8 knots/);
    expect(bsplineRefusal({ ...bezier, degree: 0 })).toMatch(/degree/);
    expect(bsplineRefusal({ ...bezier, controls: bezier.controls.slice(0, 2) })).toMatch(/control points/);
    expect(bsplineRefusal({ ...bezier, weights: [1, 1] })).toMatch(/one per control point/);
    expect(bsplineRefusal({ ...bezier, knots: [0, 0, 0, 0, 1, 1, 0, 1] })).toMatch(/non-decreasing/);
  });

  test("a COLLAPSED final span is refused, though the domain looks fine", () => {
    // The check that is narrower than "the domain is non-empty" rather than the
    // same check twice, and the one that took a probe to find. This vector spans
    // [0, 1] perfectly well, so the domain test waves it through — but its end
    // multiplicity is 4 where degree + 1 = 3, the last span has collapsed, and
    // the last control point is unreachable. Evaluated, it yields a curve that
    // stops short of its own geometry and says nothing about it.
    const collapsed: BSpline = {
      degree: 2,
      controls: [pt(0, 0), pt(5, 10), pt(10, 10), pt(15, 0)],
      knots: [0, 0, 0, 1, 1, 1, 1],
    };
    expect(domainOf(collapsed)).toEqual([0, 1]);
    expect(bsplineRefusal(collapsed)).toMatch(/last knot span is empty/);
  });
});

describe("reading a DXF SPLINE (spec.md §13.2)", () => {
  test("FIT POINTS are taken verbatim — the case that costs nothing", () => {
    // A spline authored from fit points carries exactly what §5.8 stores, so it
    // arrives exact rather than approximated.
    const s = only<SplineEntity>(
      0, "SPLINE", 8, "0", 70, 8, 71, 3, 74, 3,
      11, 0, 21, 0, 31, 0,
      11, 10, 21, 20, 31, 0,
      11, 20, 21, 0, 31, 0,
    );
    expect(s.type).toBe("spline");
    expect(s.points).toEqual([pt(0, 0), pt(10, 20), pt(20, 0)]);
    expect(s.closed).toBe(false);
  });

  test("fit points WIN when both they and control points are present", () => {
    // The reference application writes both. Taking the control points would be
    // choosing the approximation over the exact answer sitting beside it.
    const s = only<SplineEntity>(
      0, "SPLINE", 8, "0", 71, 3,
      10, 99, 20, 99, 10, 98, 20, 98, 10, 97, 20, 97, 10, 96, 20, 96,
      40, 0, 40, 0, 40, 0, 40, 0, 40, 1, 40, 1, 40, 1, 40, 1,
      11, 0, 21, 0,
      11, 5, 21, 5,
      11, 10, 21, 0,
    );
    expect(s.points).toEqual([pt(0, 0), pt(5, 5), pt(10, 0)]);
  });

  test("the CLOSED flag and the tangent vectors are carried", () => {
    // Tangents are DIRECTIONS in radians in §5.8 and vectors in DXF, and a zero
    // vector means "not given" rather than "pointing east".
    const s = only<SplineEntity>(
      0, "SPLINE", 8, "0", 70, 1,
      12, 0, 22, 1, 13, -1, 23, 0,
      11, 0, 21, 0, 11, 10, 21, 10, 11, 20, 21, 0,
    );
    expect(s.closed).toBe(true);
    expect(s.startTangent).toBeCloseTo(Math.PI / 2, 12);
    expect(s.endTangent).toBeCloseTo(Math.PI, 12);
  });

  test("absent tangents produce NO fields, not zero ones", () => {
    const s = only<SplineEntity>(0, "SPLINE", 8, "0", 11, 0, 21, 0, 11, 10, 21, 10);
    expect(s.startTangent).toBeUndefined();
    expect(s.endTangent).toBeUndefined();
  });

  test("DEGREE 1 becomes a polyline, exactly", () => {
    // A first-degree B-spline interpolates its controls linearly, so it IS the
    // polyline through them. No sampling, no approximation, and a polyline is
    // what a drafter can then edit.
    const p = only<PolylineEntity>(
      0, "SPLINE", 8, "0", 70, 8, 71, 1,
      10, 0, 20, 0, 10, 10, 20, 0, 10, 10, 20, 10,
      40, 0, 40, 0, 40, 1, 40, 2, 40, 2,
    );
    expect(p.type).toBe("polyline");
    expect(p.vertices.map((v) => [v.x, v.y])).toEqual([[0, 0], [10, 0], [10, 10]]);
  });

  test("CONTROL POINTS are evaluated, and the result passes through neither of the interior ones", () => {
    // The trap in one assertion. Treating control points as fit points would
    // put the curve through (0,10) and (10,10); evaluating puts it through
    // neither, and through (5, 7.5) instead.
    const s = only<SplineEntity>(
      0, "SPLINE", 8, "0", 70, 8, 71, 3,
      10, 0, 20, 0, 10, 0, 20, 10, 10, 10, 20, 10, 10, 10, 20, 0,
      40, 0, 40, 0, 40, 0, 40, 0, 40, 1, 40, 1, 40, 1, 40, 1,
    );
    expect(s.type).toBe("spline");
    expect(s.points[0]).toEqual(pt(0, 0));

    const near = (p: { x: number; y: number }) =>
      s.points.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1e-6);
    expect(near(pt(0, 10))).toBe(false);
    expect(near(pt(10, 10))).toBe(false);

    // And the curve it makes still goes where the NURBS went: §5.8 interpolates
    // every sample, so the drawn path passes through the true midpoint.
    const path = flattenSpline({ points: s.points, closed: s.closed }, 0.001);
    expect(path.some((q) => Math.hypot(q.x - 5, q.y - 7.5) < 1e-6)).toBe(true);
  });

  test("⚠⚠ a CONTROL-POINT spline is PRESERVED, and nothing is reported lost", () => {
    /**
     * ⚠⚠ **This test asserted `approximated === 1` until 2026-09-03**, and it was
     * right to: §13.2 resampled a control-vertex spline and §13.2's third loss
     * channel existed to say so. That was reversed, on a measurement rather
     * than a preference — **16 of 10,194 splines in three of the real drawings
     * carry fit points, 0.16%**, so the case §13.2 treated as rare was
     * essentially every curve in them.
     *
     * The curve now arrives as the NURBS the file described, so there is no
     * loss to report. ⚠ The check that `approximated` is ZERO is the load-bearing
     * one: a counter that quietly kept firing would mean the resampling was
     * still happening somewhere.
     */
    const r = importDxf(
      dxf(
        0, "SECTION", 2, "ENTITIES",
        0, "SPLINE", 8, "0", 71, 3,
        10, 0, 20, 0, 10, 5, 20, 10, 10, 15, 20, 10, 10, 20, 20, 0,
        40, 0, 40, 0, 40, 0, 40, 0, 40, 1, 40, 1, 40, 1, 40, 1,
        0, "ENDSEC", 0, "EOF",
      ),
      ids,
    );
    expect(r.entities).toHaveLength(1);
    const s = r.entities[0] as SplineEntity;
    expect(s.nurbs, "the control-vertex definition was not preserved").toBeDefined();
    expect(s.nurbs!.degree).toBe(3);
    expect(s.nurbs!.controls).toHaveLength(4);
    expect(r.approximated).toBe(0);
    // Still not the other two channels — nothing was unrepresentable or broken.
    expect(r.skipped).toBe(0);
    expect(r.unsupported.size).toBe(0);
  });

  test("⚠⚠ a FIT-POINT spline is exact, and is NOT counted", () => {
    /**
     * The distinction that makes the number worth having. A count that fired on
     * every spline would say "this file had splines" — which nobody needs — and
     * the question it exists to answer is how often a real file takes the path
     * where Draft does NOT store what it was given.
     */
    const r = importDxf(
      dxf(
        0, "SECTION", 2, "ENTITIES",
        0, "SPLINE", 8, "0", 71, 3,
        11, 0, 21, 0, 11, 5, 21, 10, 11, 10, 21, 0,
        0, "ENDSEC", 0, "EOF",
      ),
      ids,
    );
    expect(r.entities).toHaveLength(1);
    expect(r.approximated).toBe(0);
  });

  test("⚠ a DEGREE-1 spline becomes a polyline exactly, and is NOT counted", () => {
    // The third branch, and also exact: degree 1 IS a polyline through its
    // control points. Counting it would inflate the number with a lossless case.
    const r = importDxf(
      dxf(
        0, "SECTION", 2, "ENTITIES",
        0, "SPLINE", 8, "0", 71, 1,
        10, 0, 20, 0, 10, 10, 20, 0, 10, 10, 20, 10,
        40, 0, 40, 0, 40, 1, 40, 2, 40, 2,
        0, "ENDSEC", 0, "EOF",
      ),
      ids,
    );
    expect(r.entities[0].type).toBe("polyline");
    expect(r.approximated).toBe(0);
  });

  test("a spline whose knots do not match its controls is SKIPPED, not guessed", () => {
    const r = importDxf(
      dxf(
        0, "SECTION", 2, "ENTITIES",
        0, "SPLINE", 8, "0", 71, 3,
        10, 0, 20, 0, 10, 5, 20, 5, 10, 10, 20, 0, 10, 15, 20, 5,
        40, 0, 40, 1,
        0, "LINE", 8, "0", 10, 0, 20, 0, 11, 1, 21, 1,
        0, "ENDSEC", 0, "EOF",
      ),
      ids,
    );
    expect(r.entities).toHaveLength(1);
    // ⚠⚠ **This test's NAME said SKIPPED while its assertion said unsupported**,
    // and so did `splineFrom`'s own comment — both describing behaviour the
    // module did not have, because `toEntity` returned one value for "Draft
    // cannot represent this" and "this record is broken" alike. A spline whose
    // knot vector does not describe a curve is BROKEN; Draft reads splines.
    expect(r.skipped).toBe(1);
    expect(r.unsupported.has("SPLINE")).toBe(false);
  });
});

describe("reading a DXF ELLIPSE (spec.md §13.2)", () => {
  test("centre, major axis and ratio arrive unconverted", () => {
    // The one entity whose DXF form IS Draft's form: group 11 is the major axis
    // endpoint RELATIVE to the centre, which is what §5.6 stores.
    const e = only<EllipseEntity>(
      0, "ELLIPSE", 8, "0", 10, 5, 20, 5, 11, 10, 21, 0, 40, 0.5,
    );
    expect(e.type).toBe("ellipse");
    expect(e.center).toEqual(pt(5, 5));
    expect(majorRadius(e)).toBeCloseTo(10, 12);
    expect(minorRadius(e)).toBeCloseTo(5, 12);
    expect(isFullEllipse(e)).toBe(true);
  });

  test("a full ellipse carries NO parameter fields", () => {
    // 0 → 2π written out is a pair of numbers describing what absence says more
    // clearly, and `makeEllipse` reads the absence.
    const e = only<EllipseEntity>(
      0, "ELLIPSE", 8, "0", 10, 0, 20, 0, 11, 4, 21, 0, 40, 0.5, 41, 0, 42, Math.PI * 2,
    );
    expect(e.startParam).toBeUndefined();
    expect(e.endParam).toBeUndefined();
  });

  test("a partial sweep becomes an elliptical ARC", () => {
    const e = only<EllipseEntity>(
      0, "ELLIPSE", 8, "0", 10, 0, 20, 0, 11, 4, 21, 0, 40, 0.5, 41, 0, 42, Math.PI,
    );
    expect(e.startParam).toBeCloseTo(0, 12);
    expect(e.endParam).toBeCloseTo(Math.PI, 12);
    expect(isFullEllipse(e)).toBe(false);
  });

  test("a TILTED major axis keeps its angle", () => {
    const e = only<EllipseEntity>(0, "ELLIPSE", 8, "0", 10, 0, 20, 0, 11, 0, 21, 6, 40, 0.5);
    expect(ellipseTilt(e)).toBeCloseTo(Math.PI / 2, 12);
    expect(majorRadius(e)).toBeCloseTo(6, 12);
  });

  test("a ratio ABOVE 1 is the same ellipse stated backwards, and is corrected", () => {
    // Malformed — DXF requires (0, 1] — but emitted, and it means the axes are
    // the other way round. Refusing would drop a curve over a writer's
    // bookkeeping; turning the major axis a quarter and inverting the ratio is
    // the same ellipse, correctly stated.
    const e = only<EllipseEntity>(0, "ELLIPSE", 8, "0", 10, 0, 20, 0, 11, 5, 21, 0, 40, 2);
    expect(e.ratio).toBeCloseTo(0.5, 12);
    // The major axis is now the LONGER one, running along Y, and the geometry is
    // unchanged: 10 across the long way and 5 the short way.
    expect(majorRadius(e)).toBeCloseTo(10, 12);
    expect(minorRadius(e)).toBeCloseTo(5, 12);
    expect(ellipseTilt(e)).toBeCloseTo(Math.PI / 2, 12);
  });

  test("a degenerate ellipse is skipped rather than drawn as nothing", () => {
    const r = importDxf(
      dxf(
        0, "SECTION", 2, "ENTITIES",
        0, "ELLIPSE", 8, "0", 10, 0, 20, 0, 11, 0, 21, 0, 40, 0.5,
        0, "ELLIPSE", 8, "0", 10, 0, 20, 0, 11, 5, 21, 0, 40, 0,
        0, "ENDSEC", 0, "EOF",
      ),
      ids,
    );
    expect(r.entities).toHaveLength(0);
    // ⚠ Same correction as the spline above: an ellipse with no major axis, or a
    // ratio of zero, is a BROKEN record. Draft reads ellipses — in fact ELLIPSE
    // is the one entity whose DXF form IS Draft's form.
    expect(r.skipped).toBe(2);
    expect(r.unsupported.has("ELLIPSE")).toBe(false);
  });
});

describe("the new curves reach the rest of the importer", () => {
  test("they take their layer, their plane and their elevation like anything else", () => {
    // Group 210 and the Z ordinate are read in `toEntity` before the switch, so
    // a new case gets them for free — but "for free" is worth one assertion,
    // because it is exactly the kind of thing a new branch quietly bypasses.
    const es = entities(
      0, "ELLIPSE", 8, "WALLS", 10, 0, 20, 0, 30, 12, 11, 4, 21, 0, 40, 0.5,
      0, "SPLINE", 8, "WALLS", 30, 12, 11, 0, 21, 0, 11, 5, 21, 5, 11, 10, 21, 0,
    );
    expect(es).toHaveLength(2);
    for (const e of es) {
      expect(e.layerId).toBe("WALLS");
      expect(e.elevation).toBe(12);
    }
  });

  test("a spline inside a BLOCK definition lands in the block, not in model space", () => {
    const r = importDxf(
      dxf(
        0, "SECTION", 2, "BLOCKS",
        0, "BLOCK", 2, "SQUIGGLE", 10, 0, 20, 0,
        0, "SPLINE", 8, "0", 11, 0, 21, 0, 11, 5, 21, 5, 11, 10, 21, 0,
        0, "ENDBLK",
        0, "ENDSEC", 0, "EOF",
      ),
      ids,
    );
    expect(r.entities).toHaveLength(0);
    expect(r.blocks[0].entities).toHaveLength(1);
    expect(r.blocks[0].entities[0].type).toBe("spline");
  });
});
