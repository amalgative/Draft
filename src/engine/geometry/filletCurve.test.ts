import { describe, expect, it } from "vitest";
import { arcTrimmedTo, filletBetween, filletSweepsCCW, type FilletCurve } from "./filletCurve";
import { dist, pt } from "./vec";

/**
 * Filleting against ARCS (spec.md §6.9).
 *
 * Every test asks the same two questions of the answer, because they are what
 * makes a fillet a fillet: is the new arc TANGENT to both curves, and is it the
 * one the PICKS asked for. A construction that lands the right radius in the
 * wrong quadrant is wrong in the way that matters.
 */

const line = (a: [number, number], b: [number, number]): FilletCurve => ({
  kind: "line",
  a: pt(...a),
  b: pt(...b),
});
const arc = (c: [number, number], r: number): FilletCurve => ({
  kind: "arc",
  centre: pt(...c),
  radius: r,
});

/** Tangency, checked as the spec means it: r from the centre to each curve. */
function expectTangent(
  sol: { centre: { x: number; y: number }; t1: { x: number; y: number }; t2: { x: number; y: number } },
  c1: FilletCurve,
  c2: FilletCurve,
  r: number,
) {
  expect(dist(sol.centre, sol.t1)).toBeCloseTo(r, 6);
  expect(dist(sol.centre, sol.t2)).toBeCloseTo(r, 6);
  // And the tangent points are ON the curves they belong to.
  for (const [c, t] of [
    [c1, sol.t1],
    [c2, sol.t2],
  ] as const) {
    if (c.kind === "arc") expect(dist(c.centre, t)).toBeCloseTo(c.radius, 6);
    else {
      // Collinear with the line: the cross product of (b−a) and (t−a) is zero.
      const cross = (c.b.x - c.a.x) * (t.y - c.a.y) - (c.b.y - c.a.y) * (t.x - c.a.x);
      expect(cross).toBeCloseTo(0, 6);
    }
  }
}

describe("a LINE and an ARC", () => {
  // A circle of radius 10 at the origin, and the x axis 20 below it.
  const circle = arc([0, 0], 10);
  const floor = line([-100, -20], [100, -20]);

  it("fits a fillet in the gap between them", () => {
    // The gap below the circle is 10 deep, so a radius-5 fillet fits: its centre
    // sits 5 above the floor and 15 from the circle's centre — which is 10 + 5,
    // the OUTSIDE branch.
    const sol = filletBetween(circle, floor, pt(0, -10), pt(0, -20), 5)!;
    expect(sol).not.toBeNull();
    expectTangent(sol, circle, floor, 5);
    expect(sol.centre.y).toBeCloseTo(-15, 6);
    expect(dist(sol.centre, pt(0, 0))).toBeCloseTo(15, 6);
  });

  it("picks the side the PICKS are on", () => {
    // A line THROUGH the circle, which is the arrangement that genuinely has
    // mirror-image answers: four of them, at (±12.65, ±3) outside and (±6.32,
    // ±3) inside. The earlier fixture — a line clear of the circle — has exactly
    // ONE fillet of a given radius, at the point where the gap is narrowest, so
    // it could not have told a correct choice from a lucky one.
    const through = line([-100, 0], [100, 0]);
    const right = filletBetween(circle, through, pt(10, 1), pt(12, 0), 3)!;
    const left = filletBetween(circle, through, pt(-10, 1), pt(-12, 0), 3)!;
    expect(right.centre.x).toBeGreaterThan(0);
    expect(left.centre.x).toBeLessThan(0);
    expectTangent(right, circle, through, 3);
    expectTangent(left, circle, through, 3);
  });

  it("needs a radius big enough to BRIDGE the gap, and no upper limit", () => {
    // The constraint runs the opposite way to the intuition, and to what the
    // first version of this file assumed. The circle's underside is at y = −10
    // and the floor at y = −20, so the gap is 10: a fillet must be at least 5 to
    // reach across it, and anything smaller is tangent to neither. There is no
    // upper limit at all — a large fillet simply stops sitting IN the gap and
    // wraps round outside the circle instead, which is a real construction and
    // what a drafter asking for a sweeping curve wants.
    expect(filletBetween(circle, floor, pt(0, -10), pt(0, -20), 1)).toBeNull();
    expect(filletBetween(circle, floor, pt(0, -10), pt(0, -20), 4.9)).toBeNull();
    for (const r of [5, 20, 500]) {
      const sol = filletBetween(circle, floor, pt(0, -10), pt(0, -20), r);
      expect(sol, `radius ${r}`).not.toBeNull();
      expectTangent(sol!, circle, floor, r);
    }
  });

  it("fits INSIDE the circle when that is where the picks are", () => {
    // A line through the circle: the fillet can round the corner inside it as
    // well as outside, and the inner branch is the one at |R − r| from the
    // centre. Deliberately a case where both branches exist.
    const through = line([-100, 0], [100, 0]);
    const sol = filletBetween(circle, through, pt(0, 10), pt(0, 0), 3)!;
    expectTangent(sol, circle, through, 3);
    // Inside: the centre is nearer the circle's centre than the circle is.
    expect(dist(sol.centre, pt(0, 0))).toBeLessThan(10);
  });

  it("refuses a radius of zero or less", () => {
    // Zero radius is the CLEAN CORNER tool (§6.9) and belongs to the caller —
    // there is no arc to construct, so this reports that it built none.
    //
    // Asked of curves that CROSS, deliberately. At radius zero the two loci are
    // the curves themselves and their intersections are candidate "centres", so
    // a version that let zero through would hand back a degenerate fillet here —
    // while curves that never meet produce no candidates and answer null either
    // way, proving nothing.
    const through = line([-100, 0], [100, 0]);
    expect(filletBetween(circle, through, pt(10, 0), pt(10, 0), 0)).toBeNull();
    expect(filletBetween(circle, through, pt(10, 0), pt(10, 0), -5)).toBeNull();
  });
});

describe("two ARCS", () => {
  const left = arc([-20, 0], 10);
  const right = arc([20, 0], 10);

  it("fits a fillet in the gap between two circles", () => {
    // 20 apart at their nearest. A radius-15 fillet tangent OUTSIDE both has its
    // centre 25 from each, which puts it on the perpendicular bisector.
    const sol = filletBetween(left, right, pt(-10, 0), pt(10, 0), 15)!;
    expectTangent(sol, left, right, 15);
    expect(dist(sol.centre, pt(-20, 0))).toBeCloseTo(25, 6);
    expect(dist(sol.centre, pt(20, 0))).toBeCloseTo(25, 6);
  });

  it("chooses ABOVE or BELOW by the picks", () => {
    // The bisector answer is symmetric about the x axis: two fillets, identical
    // but for their sign, and only the picks distinguish them.
    const up = filletBetween(left, right, pt(-20, 10), pt(20, 10), 15)!;
    const down = filletBetween(left, right, pt(-20, -10), pt(20, -10), 15)!;
    expect(up.centre.y).toBeGreaterThan(0);
    expect(down.centre.y).toBeLessThan(0);
  });

  it("wraps AROUND both when the radius is large enough", () => {
    // A big fillet can be tangent to both from the outside — the |R − r| branch,
    // which is the one that makes a cove rather than a fillet. It is a real
    // construction and a drafter reaches it by picking on the far side.
    const sol = filletBetween(left, right, pt(-30, 0), pt(30, 0), 60)!;
    expectTangent(sol, left, right, 60);
  });

  it("refuses two circles that no arc of that radius can reach", () => {
    const far = arc([1000, 0], 10);
    expect(filletBetween(left, far, pt(-10, 0), pt(990, 0), 5)).toBeNull();
  });

  it("refuses CONCENTRIC circles", () => {
    // Their loci are concentric too, so they never meet: there is no point at
    // distance r from both unless the radii differ by exactly 2r, and even then
    // it is a ring of solutions rather than one.
    expect(filletBetween(arc([0, 0], 10), arc([0, 0], 20), pt(10, 0), pt(20, 0), 3)).toBeNull();
  });
});

describe("two LINES, through the same construction", () => {
  it("agrees with the existing line–line fillet", () => {
    // The generalisation has to reproduce the case that already worked, or it is
    // a second answer to a question already settled. A right angle at the origin
    // with radius 5 puts the centre at (5, 5).
    const a = line([0, 0], [100, 0]);
    const b = line([0, 0], [0, 100]);
    const sol = filletBetween(a, b, pt(50, 0), pt(0, 50), 5)!;
    expect(sol.centre.x).toBeCloseTo(5, 6);
    expect(sol.centre.y).toBeCloseTo(5, 6);
    expect(sol.t1).toMatchObject({ x: expect.closeTo(5, 6), y: expect.closeTo(0, 6) });
    expect(sol.t2).toMatchObject({ x: expect.closeTo(0, 6), y: expect.closeTo(5, 6) });
  });

  it("puts the fillet in the QUADRANT that was picked", () => {
    // §6.9: "two intersecting lines create four quadrants — the pick points
    // determine which quadrant is filleted". Four picks, four centres.
    const a = line([-100, 0], [100, 0]);
    const b = line([0, -100], [0, 100]);
    const quadrants: [number, number, number, number][] = [
      [50, 50, 5, 5],
      [-50, 50, -5, 5],
      [-50, -50, -5, -5],
      [50, -50, 5, -5],
    ];
    for (const [px, py, cx, cy] of quadrants) {
      const sol = filletBetween(a, b, pt(px, 0), pt(0, py), 5)!;
      expect(sol.centre.x).toBeCloseTo(cx, 6);
      expect(sol.centre.y).toBeCloseTo(cy, 6);
    }
  });

  it("refuses PARALLEL lines", () => {
    // Their loci are parallel too and never meet. §6.9 gives parallel lines their
    // own answer — a semicircle joining the endpoints, ignoring the radius —
    // which is the caller's to build and not a fillet of radius r at all.
    const a = line([0, 0], [100, 0]);
    const b = line([0, 10], [100, 10]);
    expect(filletBetween(a, b, pt(50, 0), pt(50, 10), 5)).toBeNull();
  });
});

describe("which way the fillet arc runs", () => {
  it("takes the MINOR way round", () => {
    // A fillet is the short way by construction: the long way sweeps back across
    // the geometry it is rounding.
    expect(filletSweepsCCW(pt(0, 0), pt(1, 0), pt(0, 1))).toBe(true);
    expect(filletSweepsCCW(pt(0, 0), pt(0, 1), pt(1, 0))).toBe(false);
  });

  it("is decided at the SEAM too", () => {
    // Either side of ±180°, where a naive angle subtraction changes sign for
    // geometric reasons that are not there.
    const justBelow = pt(Math.cos(3.1), Math.sin(3.1));
    const justAbove = pt(Math.cos(-3.1), Math.sin(-3.1));
    expect(filletSweepsCCW(pt(0, 0), justBelow, justAbove)).toBe(true);
    expect(filletSweepsCCW(pt(0, 0), justAbove, justBelow)).toBe(false);
  });
});

describe("trimming an arc back to its tangent point", () => {
  // A quarter arc from east to north.
  const quarter = { centre: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 };
  const at = (deg: number) => pt(10 * Math.cos((deg * Math.PI) / 180), 10 * Math.sin((deg * Math.PI) / 180));

  it("keeps the side the PICK is on", () => {
    // §6.9's rule for lines, unchanged: the pick decides which tail goes. Picked
    // near the start, the surviving piece runs from the start to the tangent.
    const near = arcTrimmedTo(quarter, at(60), at(10))!;
    expect(near.startAngle).toBeCloseTo(0, 9);
    expect(near.endAngle).toBeCloseTo((60 * Math.PI) / 180, 9);
    // Picked beyond the tangent point, the other piece survives.
    const far = arcTrimmedTo(quarter, at(60), at(80))!;
    expect(far.startAngle).toBeCloseTo((60 * Math.PI) / 180, 9);
    expect(far.endAngle).toBeCloseTo(Math.PI / 2, 9);
  });

  it("refuses a tangent point the arc does not reach", () => {
    // A fillet can be tangent to the arc's underlying CIRCLE somewhere the arc
    // itself does not go. Rounding to a corner the drafter cannot see would be
    // worse than refusing.
    expect(arcTrimmedTo(quarter, at(200), at(10))).toBeNull();
  });

  it("refuses a pick that is not on the arc either", () => {
    expect(arcTrimmedTo(quarter, at(60), at(200))).toBeNull();
  });

  it("works across the ZERO-ANGLE seam", () => {
    // An arc running from 315 degrees round to 45: every angle test has to be a
    // SWEEP rather than a comparison, or the seam splits the arc in two.
    const across = { centre: pt(0, 0), radius: 10, startAngle: (315 * Math.PI) / 180, endAngle: (45 * Math.PI) / 180 };
    const kept = arcTrimmedTo(across, at(0), at(340))!;
    expect(kept.startAngle).toBeCloseTo((315 * Math.PI) / 180, 9);
    expect(kept.endAngle).toBeCloseTo(0, 9);
  });
});
