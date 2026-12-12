import { describe, expect, test } from "vitest";
import {
  arcBounds,
  arcFrom3Points,
  arcLength,
  arcMidpoint,
  arcPointAt,
  arcSweep,
  arcToBulge,
  bulgeToArc,
  circleFrom3Points,
  pointOnArc,
  tessellateArc,
  type Arc,
} from "./arc";
import {
  arcArc,
  circleCircle,
  lineArc,
  lineCircle,
  lineLine,
  segmentIntersectsBox,
  sortByT1,
} from "./intersect";
import { ccwSweep, dist, eq, normalizeAngle, pointsEqual, pt, sideOf, TAU } from "./vec";

/** Deterministic PRNG so property tests fail reproducibly rather than flakily. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

const near = (a: number, b: number, tol = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(tol);

describe("vec", () => {
  test("eq is scale-relative, not just absolute", () => {
    // The reason plan.md §3.7 rejects toFixed(4): survey-scale coordinates. Two
    // values a micron apart at 1e7 must still compare distinct-ish sensibly,
    // while doubles' own noise at that magnitude must compare equal.
    expect(eq(1e7, 1e7 + 1e-9)).toBe(true); // below double resolution here
    expect(eq(1, 1.5)).toBe(false);
    expect(eq(0, 1e-12)).toBe(true); // absolute floor near zero
    expect(eq(0, 0.1)).toBe(false);
  });

  test("sideOf resolves left/right/collinear", () => {
    const a = pt(0, 0);
    const b = pt(10, 0);
    expect(sideOf(pt(5, 5), a, b)).toBe(1);
    expect(sideOf(pt(5, -5), a, b)).toBe(-1);
    expect(sideOf(pt(5, 0), a, b)).toBe(0);
    // Collinear must hold far from the origin too.
    expect(sideOf(pt(5e6, 0), a, pt(1e7, 0))).toBe(0);
  });
});

describe("circleFrom3Points", () => {
  test("recovers a known circle", () => {
    const c = circleFrom3Points(pt(1, 0), pt(0, 1), pt(-1, 0));
    expect(c).toBeTruthy();
    expect(pointsEqual(c!.center, pt(0, 0), 1e-9)).toBe(true);
    near(c!.radius, 1);
  });

  test("returns null for collinear input", () => {
    expect(circleFrom3Points(pt(0, 0), pt(1, 1), pt(2, 2))).toBeNull();
    expect(circleFrom3Points(pt(0, 0), pt(5, 0), pt(9, 0))).toBeNull();
  });

  test("stays accurate for a well-conditioned circle far from the origin", () => {
    const o = pt(6_500_000, 2_400_000);
    const r = 12.5;
    const c = circleFrom3Points(pt(o.x + r, o.y), pt(o.x, o.y + r), pt(o.x - r, o.y));
    expect(c).toBeTruthy();
    expect(dist(c!.center, o)).toBeLessThan(1e-6);
    expect(Math.abs(c!.radius - r)).toBeLessThan(1e-6);
  });

  test("stays accurate for a SHALLOW arc far from the origin", () => {
    // The case that actually forces relative-coordinate solving, and the reason
    // the implementation translates to `a` first.
    //
    // Three points spread widely around a circle are well conditioned even in
    // absolute coordinates. The hard case is a SHALLOW arc — points close
    // together, exactly what you get picking three nearby object snaps on a
    // small detail — combined with a large coordinate offset. There the
    // x² + y² terms are ~1e14 while the differences that matter are ~1e-2, and
    // absolute-coordinate solving loses the answer entirely.
    //
    // Measured on this input: relative form errs ~5e-8, textbook absolute form
    // errs ~53 world units. Not a rounding difference — a wrong answer.
    const o = pt(10_000_000, 3_700_000);
    const r = 0.1;
    const at = (t: number) => pt(o.x + r * Math.cos(t), o.y + r * Math.sin(t));

    const c = circleFrom3Points(at(0), at(0.08), at(0.16));
    expect(c).toBeTruthy();
    expect(dist(c!.center, o)).toBeLessThan(1e-4);
    expect(Math.abs(c!.radius - r)).toBeLessThan(1e-4);
  });
});

describe("arcFrom3Points", () => {
  test("passes through the middle point", () => {
    const through = pt(0, 1);
    const arc = arcFrom3Points(pt(1, 0), through, pt(-1, 0));
    expect(arc).toBeTruthy();
    expect(pointOnArc(arc!, through, 1e-9)).toBe(true);
  });

  test("picks the sweep containing the middle point, either way round", () => {
    // Same endpoints, middle point above vs below: the two must produce different
    // arcs, each containing its own middle point. Getting the sweep direction
    // wrong yields the inverse arc — the classic ARC bug.
    const s = pt(1, 0);
    const e = pt(-1, 0);
    const upper = arcFrom3Points(s, pt(0, 1), e)!;
    const lower = arcFrom3Points(s, pt(0, -1), e)!;

    expect(pointOnArc(upper, pt(0, 1), 1e-9)).toBe(true);
    expect(pointOnArc(upper, pt(0, -1), 1e-9)).toBe(false);
    expect(pointOnArc(lower, pt(0, -1), 1e-9)).toBe(true);
    expect(pointOnArc(lower, pt(0, 1), 1e-9)).toBe(false);
  });

  test("both endpoints always lie on the arc", () => {
    const r = rng(7);
    for (let i = 0; i < 300; i++) {
      const a = pt(r() * 200 - 100, r() * 200 - 100);
      const b = pt(r() * 200 - 100, r() * 200 - 100);
      const c = pt(r() * 200 - 100, r() * 200 - 100);
      const arc = arcFrom3Points(a, b, c);
      if (!arc) continue; // collinear
      const tol = Math.max(1e-7, arc.radius * 1e-9);
      expect(pointOnArc(arc, a, tol)).toBe(true);
      expect(pointOnArc(arc, c, tol)).toBe(true);
      expect(pointOnArc(arc, b, tol)).toBe(true);
    }
  });
});

describe("bulge", () => {
  test("bulge 1 is a semicircle", () => {
    const arc = bulgeToArc(pt(0, 0), pt(2, 0), 1)!;
    expect(arc).toBeTruthy();
    near(arc.radius, 1);
    near(arcSweep(arc), Math.PI, 1e-9);
    expect(pointsEqual(arc.center, pt(1, 0), 1e-9)).toBe(true);
  });

  test("zero bulge is straight, not a degenerate arc", () => {
    expect(bulgeToArc(pt(0, 0), pt(5, 0), 0)).toBeNull();
  });

  test("sign controls which side the arc bulges to", () => {
    const p1 = pt(0, 0);
    const p2 = pt(10, 0);
    const up = bulgeToArc(p1, p2, 0.5)!;
    const down = bulgeToArc(p1, p2, -0.5)!;
    // Mirror images: centres on opposite sides of the chord, same radius.
    near(up.radius, down.radius);
    expect(Math.sign(up.center.y)).toBe(-Math.sign(down.center.y));
    // Each arc's midpoint sits on its own side of the chord.
    expect(Math.sign(arcMidpoint(up).y)).toBe(-Math.sign(arcMidpoint(down).y));
  });

  test("round-trips bulge → arc → bulge across the full range", () => {
    // A property test rather than fixed cases: sign and quadrant errors in the
    // apothem hide from any single hand-picked example.
    const r = rng(42);
    for (let i = 0; i < 500; i++) {
      const p1 = pt(r() * 100 - 50, r() * 100 - 50);
      const p2 = pt(r() * 100 - 50, r() * 100 - 50);
      if (dist(p1, p2) < 1e-3) continue;
      // Avoid |bulge| extremes where tan() loses conditioning.
      const bulge = (r() * 2 - 1) * 2.5;
      if (Math.abs(bulge) < 1e-3) continue;

      const arc = bulgeToArc(p1, p2, bulge);
      expect(arc).toBeTruthy();
      // Endpoints must land back on the arc.
      expect(pointOnArc(arc!, p1, Math.max(1e-7, arc!.radius * 1e-9))).toBe(true);
      expect(pointOnArc(arc!, p2, Math.max(1e-7, arc!.radius * 1e-9))).toBe(true);

      const back = arcToBulge(arc!, p1, p2, bulge > 0);
      near(back, bulge, 1e-7);
    }
  });
});

describe("arcBounds", () => {
  test("includes axis extremes the sweep crosses, not just endpoints", () => {
    // Quarter arc from East to North: the box must be the quarter, and crucially
    // must NOT extend past the endpoints since no extreme is interior.
    const quarter: Arc = { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 };
    const b = arcBounds(quarter);
    near(b.minX, 0, 1e-9);
    near(b.minY, 0, 1e-9);
    near(b.maxX, 10, 1e-9);
    near(b.maxY, 10, 1e-9);
  });

  test("a sweep past an extreme reaches beyond both endpoints", () => {
    // From 45° to 135°: both endpoints are at y = r·sin45 ≈ 7.07, but the arc
    // tops out at y = 10 by crossing 90°. Endpoint-only bounds would be wrong,
    // and would silently corrupt the R-tree.
    const arc: Arc = {
      center: pt(0, 0),
      radius: 10,
      startAngle: Math.PI / 4,
      endAngle: (3 * Math.PI) / 4,
    };
    const b = arcBounds(arc);
    near(b.maxY, 10, 1e-9);
    expect(b.maxY).toBeGreaterThan(7.08);
  });

  test("a full circle bounds to its square", () => {
    const full: Arc = { center: pt(3, 4), radius: 5, startAngle: 0, endAngle: 0 };
    const b = arcBounds(full);
    near(b.minX, -2, 1e-9);
    near(b.maxX, 8, 1e-9);
    near(b.minY, -1, 1e-9);
    near(b.maxY, 9, 1e-9);
  });

  test("bounds contain every tessellated point", () => {
    const r = rng(99);
    for (let i = 0; i < 200; i++) {
      const arc: Arc = {
        center: pt(r() * 50, r() * 50),
        radius: 0.5 + r() * 40,
        startAngle: r() * TAU,
        endAngle: r() * TAU,
      };
      const b = arcBounds(arc);
      // The tessellated EXTENT, compared once per arc rather than four
      // assertions per point. The property is identical, and the cost is not:
      // 200 arcs at tolerance 1e-4 come to roughly a million points, so the
      // per-point form spent ~2s in `expect` alone and timed out at the default
      // 5s whenever the machine was busy — a green suite that failed at random.
      // It also reports better: a failure now names the arc's actual extent
      // instead of one stray point out of a million.
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of tessellateArc(arc, 1e-4)) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      expect(minX).toBeGreaterThanOrEqual(b.minX - 1e-6);
      expect(maxX).toBeLessThanOrEqual(b.maxX + 1e-6);
      expect(minY).toBeGreaterThanOrEqual(b.minY - 1e-6);
      expect(maxY).toBeLessThanOrEqual(b.maxY + 1e-6);
    }
  });
});

describe("arc sweep and length", () => {
  test("coincident angles mean a full circle, never zero extent", () => {
    const full: Arc = { center: pt(0, 0), radius: 2, startAngle: 1, endAngle: 1 };
    near(arcSweep(full), TAU, 1e-9);
    near(arcLength(full), 2 * TAU, 1e-9);
  });

  test("parameterisation spans start to end", () => {
    const arc: Arc = { center: pt(0, 0), radius: 1, startAngle: 0, endAngle: Math.PI };
    expect(pointsEqual(arcPointAt(arc, 0), pt(1, 0), 1e-9)).toBe(true);
    expect(pointsEqual(arcPointAt(arc, 1), pt(-1, 0), 1e-9)).toBe(true);
    expect(pointsEqual(arcMidpoint(arc), pt(0, 1), 1e-9)).toBe(true);
  });
});

describe("lineLine", () => {
  test("finds a crossing inside both segments", () => {
    const h = lineLine(pt(0, 0), pt(10, 0), pt(5, -5), pt(5, 5));
    expect(h).toBeTruthy();
    expect(pointsEqual(h!.point, pt(5, 0), 1e-9)).toBe(true);
    near(h!.t1, 0.5);
    near(h!.t2, 0.5);
  });

  test("respects segment bounds", () => {
    // They cross, but only beyond the first segment's end.
    expect(lineLine(pt(0, 0), pt(1, 0), pt(5, -5), pt(5, 5))).toBeNull();
    // Unbounded, the same pair does meet — this is what EXTEND relies on.
    const h = lineLine(pt(0, 0), pt(1, 0), pt(5, -5), pt(5, 5), false, true);
    expect(h).toBeTruthy();
    expect(pointsEqual(h!.point, pt(5, 0), 1e-9)).toBe(true);
    near(h!.t1, 5);
  });

  test("parallel and collinear yield no point", () => {
    expect(lineLine(pt(0, 0), pt(10, 0), pt(0, 1), pt(10, 1))).toBeNull();
    expect(lineLine(pt(0, 0), pt(10, 0), pt(2, 0), pt(8, 0))).toBeNull();
  });

  test("near-parallel long segments are not false positives", () => {
    // A fixed epsilon on the cross product fails here: the operands are large, so
    // the determinant is big even though the lines barely converge.
    const h = lineLine(pt(0, 0), pt(1e6, 1), pt(0, 5), pt(1e6, 6));
    expect(h).toBeNull();
  });
});

describe("lineCircle / lineArc", () => {
  test("secant gives two hits ordered along the line", () => {
    const hits = lineCircle(pt(-5, 0), pt(5, 0), pt(0, 0), 2);
    expect(hits.length).toBe(2);
    expect(hits[0].t1).toBeLessThan(hits[1].t1);
    expect(pointsEqual(hits[0].point, pt(-2, 0), 1e-9)).toBe(true);
    expect(pointsEqual(hits[1].point, pt(2, 0), 1e-9)).toBe(true);
  });

  test("tangent gives exactly one hit", () => {
    const hits = lineCircle(pt(-5, 2), pt(5, 2), pt(0, 0), 2);
    expect(hits.length).toBe(1);
    expect(pointsEqual(hits[0].point, pt(0, 2), 1e-7)).toBe(true);
  });

  test("miss gives none", () => {
    expect(lineCircle(pt(-5, 3), pt(5, 3), pt(0, 0), 2).length).toBe(0);
  });

  test("arc filters hits to its sweep", () => {
    // Upper half only: a horizontal line through the centre meets the circle at
    // two points but the arc at neither (both are on the boundary angles 0 and π).
    const upper: Arc = { center: pt(0, 0), radius: 2, startAngle: 0, endAngle: Math.PI };
    // A line through y = 1 crosses the upper arc twice.
    expect(lineArc(pt(-5, 1), pt(5, 1), upper).length).toBe(2);
    // The same line at y = −1 crosses the circle twice but the upper arc never.
    expect(lineArc(pt(-5, -1), pt(5, -1), upper).length).toBe(0);
  });
});

describe("circleCircle / arcArc", () => {
  test("two crossings", () => {
    const hits = circleCircle(pt(0, 0), 5, pt(6, 0), 5);
    expect(hits.length).toBe(2);
    for (const h of hits) {
      near(dist(h.point, pt(0, 0)), 5, 1e-9);
      near(dist(h.point, pt(6, 0)), 5, 1e-9);
    }
  });

  test("external and internal tangency give one", () => {
    expect(circleCircle(pt(0, 0), 2, pt(5, 0), 3).length).toBe(1);
    expect(circleCircle(pt(0, 0), 5, pt(2, 0), 3).length).toBe(1);
  });

  test("separate, nested and concentric give none", () => {
    expect(circleCircle(pt(0, 0), 1, pt(10, 0), 1).length).toBe(0);
    expect(circleCircle(pt(0, 0), 10, pt(1, 0), 2).length).toBe(0);
    expect(circleCircle(pt(0, 0), 5, pt(0, 0), 5).length).toBe(0);
  });

  test("arcArc requires the hit on both sweeps", () => {
    const upper: Arc = { center: pt(0, 0), radius: 5, startAngle: 0, endAngle: Math.PI };
    const lower: Arc = { center: pt(6, 0), radius: 5, startAngle: Math.PI, endAngle: TAU };
    // The circles cross above and below the x-axis; upper∩lower share neither.
    const all = circleCircle(pt(0, 0), 5, pt(6, 0), 5);
    expect(all.length).toBe(2);
    const both = arcArc(upper, lower);
    expect(both.length).toBe(0);

    // Two upper arcs do share the upper crossing.
    const upper2: Arc = { center: pt(6, 0), radius: 5, startAngle: 0, endAngle: Math.PI };
    expect(arcArc(upper, upper2).length).toBe(1);
  });
});

describe("selection narrow phase", () => {
  test("a diagonal missing a box is not a hit", () => {
    // The over-selection case: the segment's bounding box overlaps the box, but
    // the segment itself clears the far corner. The box's extreme corner is
    // (10,10), so the line x + y = 22 passes outside it while its bbox
    // ([0,22]²) still overlaps — a bbox-only test would wrongly select this.
    const box = { minX: 5, minY: 5, maxX: 10, maxY: 10 };
    expect(segmentIntersectsBox(pt(0, 22), pt(22, 0), box)).toBe(false);

    // x + y = 16 clips the top edge at (6,10), so it genuinely crosses.
    expect(segmentIntersectsBox(pt(0, 16), pt(16, 0), box)).toBe(true);
    expect(segmentIntersectsBox(pt(4, 8), pt(11, 8), box)).toBe(true);
  });

  test("a wholly contained segment is a hit", () => {
    const box = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
    expect(segmentIntersectsBox(pt(2, 2), pt(8, 8), box)).toBe(true);
  });

  test("a segment spanning clean through is a hit", () => {
    const box = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
    expect(segmentIntersectsBox(pt(-5, 5), pt(15, 5), box)).toBe(true);
  });
});

describe("sortByT1", () => {
  test("orders hits along the target, which TRIM depends on", () => {
    const hits = [
      { point: pt(3, 0), t1: 0.3, t2: 0 },
      { point: pt(1, 0), t1: 0.1, t2: 0 },
      { point: pt(9, 0), t1: 0.9, t2: 0 },
    ];
    expect(sortByT1(hits).map((h) => h.t1)).toEqual([0.1, 0.3, 0.9]);
  });
});

describe("angle helpers", () => {
  test("normalizeAngle lands in [0, 2π)", () => {
    near(normalizeAngle(-Math.PI / 2), (3 * Math.PI) / 2, 1e-9);
    near(normalizeAngle(TAU + 1), 1, 1e-9);
    near(normalizeAngle(0), 0, 1e-9);
  });

  /**
   * `ccwSweep` replaced TWO private copies — `chamferCurve.ts`'s and
   * `filletCurve.ts`'s — that carried the identical doc comment and computed it
   * differently (`%` against a `while` loop). See `vec.ts`.
   *
   * ⚠⚠ **The unmarked cases here pass against BOTH implementations, so on their
   * own they are decorative.** The two marked ones are the whole point: they are
   * the inputs where the loop and the remainder actually part company, which is
   * this project's rule that a check must be able to see the wrong answer.
   *
   * ⚠ **TEETH-CHECKED, not assumed** (2026-08-14): the loop was pasted back into
   * `ccwSweep` and the run reported **exactly those two failing and the rest
   * green** — including the 64-case property test below, which agrees in the
   * realistic domain and therefore cannot tell the two apart either. It is a
   * consistency guard, not a discriminator, and saying which is which is the
   * point of this note.
   */
  describe("ccwSweep — one definition, and the inputs that tell it from the old one", () => {
    test("measures counter-clockwise, wrapping through zero", () => {
      near(ccwSweep(0, Math.PI / 2), Math.PI / 2, 1e-12);
      near(ccwSweep((3 * Math.PI) / 2, Math.PI / 2), Math.PI, 1e-12);
      near(ccwSweep(1, 1), 0, 1e-12);
      near(ccwSweep(0, TAU), 0, 1e-12);
    });

    test("⚠ a LARGE angle stays exact — the loop version drifts by ~7e-5 rad", () => {
      // Repeated subtraction accumulates rounding; `%` does not. Measured at
      // 1e5 turns the two were 7.0e-5 apart, so 1e-12 here excludes the loop.
      const from = -485714.2857142857;
      const to = -4658000.000000001;
      expect(ccwSweep(from, to)).toBe(normalizeAngle(to - from));
      near(ccwSweep(from, to), 0.6570938169583656, 1e-12);
    });

    test("⚠⚠ a delta below TAU's ULP is a FULL TURN, not zero", () => {
      // The loop reads 0 here: it adds TAU (rounding to exactly TAU), then the
      // second loop subtracts it again. `%` keeps the full turn, which is the
      // convention `arcSweep` already uses for a zero span.
      expect(ccwSweep(0, -1e-16)).toBe(TAU);
      expect(ccwSweep(0, -1e-18)).toBe(TAU);
      // ⚠ And it is a genuine boundary, not a blanket rule: one order of
      // magnitude up, the delta survives the addition and both agree.
      expect(ccwSweep(0, -1e-14)).toBeLessThan(TAU);
    });

    test("is what chamfer and fillet now share, rather than each having one", () => {
      // A guard against the drift returning: both modules import this, so the
      // two surfaces cannot answer differently about the same arc again.
      for (let i = 0; i < 64; i++) {
        const from = (i / 64) * TAU - Math.PI;
        const to = (i * 1.37) % TAU;
        expect(ccwSweep(from, to)).toBe(normalizeAngle(to - from));
      }
    });
  });
});
