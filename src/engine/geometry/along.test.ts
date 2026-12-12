import { describe, expect, it } from "vitest";
import {
  curveLength,
  distanceAlongTo,
  divideStations,
  isClosedCurve,
  isDivisible,
  measureStations,
  stationAt,
} from "./along";
import { dist, normalizeAngle, pt, TAU, type Point } from "./vec";
import {
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  makeEllipse,
  makeLine,
  makePoint,
  makePolyline,
  makeSpline,
  type Entity,
  type PolyVertex,
} from "../scene/entity";

/**
 * Walking a curve by length — DIVIDE and MEASURE's kernel (spec.md §5.10).
 *
 * **The reference implementation here is deliberately a DIFFERENT algorithm.**
 * `along.ts` integrates by Gauss–Legendre and inverts by bisection; `brute`
 * below samples the curve densely and sums CHORDS. A chord sum converges to the
 * true length from below, so on a smooth curve at ten thousand samples the two
 * agree to well inside a thousandth — and they cannot agree by sharing a bug,
 * which is the whole point of writing the slow one out.
 *
 * That matters most for the two curves with no closed form. Everything else
 * here is checked against arithmetic done by hand.
 */

const LAYER = "0";
let handle = 0;
const id = () => `E${++handle}`;

/** Length and station by dense chord sampling — an independent second opinion. */
function brute(sample: (t: number) => Point, steps = 20000): { length: number; at(d: number): Point } {
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i++) pts.push(sample(i / steps));
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  const total = cum[cum.length - 1];
  return {
    length: total,
    at(d) {
      const target = Math.max(0, Math.min(d, total));
      let i = 1;
      while (i < cum.length - 1 && cum[i] < target) i++;
      const span = cum[i] - cum[i - 1];
      const f = span > 0 ? (target - cum[i - 1]) / span : 0;
      return pt(
        pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f,
        pts[i - 1].y + (pts[i].y - pts[i - 1].y) * f,
      );
    },
  };
}

const near = (a: Point, b: Point, tol = 1e-6) => expect(dist(a, b)).toBeLessThan(tol);
/** Angles compare on the CIRCLE — π and −π are the same direction. */
const nearAngle = (a: number, b: number, tol = 1e-9) =>
  expect(Math.abs(normalizeAngle(a - b + Math.PI) - Math.PI)).toBeLessThan(tol);

describe("what can be walked at all", () => {
  it("refuses what has no length, and each for its own reason", () => {
    const xline: Entity = {
      id: id(),
      type: "xline",
      at: pt(0, 0),
      dir: pt(1, 0),
      layerId: LAYER,
      ...DEFAULT_APPEARANCE,
    };
    // Infinite: there is no length to divide into equal parts.
    expect(isDivisible(xline)).toBe(false);
    expect(curveLength(xline)).toBeNull();
    // A point has a position and no extent — §5.7 says so in as many words.
    expect(isDivisible(makePoint(id(), pt(1, 1), LAYER))).toBe(false);
  });

  it("accepts every §5 curve", () => {
    expect(isDivisible(makeLine(id(), pt(0, 0), pt(1, 0), LAYER))).toBe(true);
    expect(isDivisible(makeCircle(id(), pt(0, 0), 1, LAYER))).toBe(true);
    expect(isDivisible(makeArc(id(), { center: pt(0, 0), radius: 1, startAngle: 0, endAngle: 1 }, LAYER))).toBe(true);
  });
});

describe("a line — the case with a closed form", () => {
  /** 3-4-5, so every station lands on a number that can be checked by hand. */
  const line = () => makeLine(id(), pt(0, 0), pt(30, 40), LAYER);

  it("measures its true length", () => {
    expect(curveLength(line())).toBeCloseTo(50, 12);
  });

  it("DIVIDE places N−1 stations and leaves the ends alone", () => {
    const st = divideStations(line(), 5)!;
    expect(st).toHaveLength(4);
    near(st[0].point, pt(6, 8));
    near(st[1].point, pt(12, 16));
    near(st[2].point, pt(18, 24));
    near(st[3].point, pt(24, 32));
  });

  it("carries the tangent, which is what a block is rotated to", () => {
    for (const s of divideStations(line(), 5)!) nearAngle(s.angle, Math.atan2(40, 30));
  });
});

describe("an arc and a circle", () => {
  it("divides an arc by true arc length", () => {
    // A quarter circle of radius 10, from 0 to 90°.
    const arc = makeArc(id(), { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 }, LAYER);
    expect(curveLength(arc)).toBeCloseTo((10 * Math.PI) / 2, 12);
    const st = divideStations(arc, 3)!;
    expect(st).toHaveLength(2);
    near(st[0].point, pt(10 * Math.cos(Math.PI / 6), 10 * Math.sin(Math.PI / 6)));
    near(st[1].point, pt(10 * Math.cos(Math.PI / 3), 10 * Math.sin(Math.PI / 3)));
    // Travelling CCW, the tangent leads the radius by a quarter turn.
    nearAngle(st[0].angle, Math.PI / 6 + Math.PI / 2);
  });

  it("gives a CLOSED curve N stations, not N−1", () => {
    // The rule is a consequence of "equal intervals", not an exception to it:
    // four points on a circle divided into four leave one arc of double length.
    const circle = makeCircle(id(), pt(2, -3), 10, LAYER);
    expect(isClosedCurve(circle)).toBe(true);
    const st = divideStations(circle, 4)!;
    expect(st).toHaveLength(4);
    near(st[0].point, pt(12, -3));
    near(st[1].point, pt(2, 7));
    near(st[2].point, pt(-8, -3));
    near(st[3].point, pt(2, -13));
    // Equal intervals, stated as the thing being asserted rather than implied:
    // every consecutive gap is a quarter of the circumference.
    const L = curveLength(circle)!;
    for (let i = 0; i < 4; i++) {
      const a = stationAt(circle, (i * L) / 4)!;
      near(a.point, st[i].point);
    }
  });
});

describe("a polyline, and the bulge that is stored backwards", () => {
  /**
   * ⚠ The fixture that matters most in this file.
   *
   * A NEGATIVE bulge is stored as the CCW arc from `b` to `a`, so a walker that
   * starts at the stored `startAngle` begins at the WRONG END and lays every
   * station down in mirror order. Four divisions of a semicircle is the
   * smallest fixture that can see it: two divisions put the only station on the
   * axis of symmetry, where the mirror image of the answer IS the answer.
   */
  const semicircle = (bulge: number) =>
    makePolyline(
      id(),
      [
        { x: 0, y: 0, bulge } as PolyVertex,
        { x: 10, y: 0, bulge: 0 } as PolyVertex,
      ],
      false,
      LAYER,
    );

  it("walks a CLOCKWISE span forward, not its stored arc backward", () => {
    const pl = semicircle(-1);
    expect(curveLength(pl)).toBeCloseTo(5 * Math.PI, 10);
    const st = divideStations(pl, 4)!;
    expect(st).toHaveLength(3);
    // Clockwise from (0,0), over the top, to (10,0). The first station is on
    // the LEFT. Mirrored, it would be the third.
    near(st[0].point, pt(5 - 5 / Math.SQRT2, 5 / Math.SQRT2));
    near(st[1].point, pt(5, 5));
    near(st[2].point, pt(5 + 5 / Math.SQRT2, 5 / Math.SQRT2));
    // And the tangent goes with the travel: rising to the right at the first.
    nearAngle(st[0].angle, Math.PI / 4);
    nearAngle(st[2].angle, -Math.PI / 4);
  });

  it("walks a COUNTER-CLOCKWISE span the other way round", () => {
    const st = divideStations(semicircle(1), 4)!;
    near(st[0].point, pt(5 - 5 / Math.SQRT2, -5 / Math.SQRT2));
    near(st[2].point, pt(5 + 5 / Math.SQRT2, -5 / Math.SQRT2));
    nearAngle(st[0].angle, -Math.PI / 4);
  });

  it("crosses from one span into the next", () => {
    // Straight 10, then a quarter-circle bulge, then straight 10: the stations
    // asked for are chosen to land in all three.
    const q = Math.tan(Math.PI / 8); // a quarter turn
    const pl = makePolyline(
      id(),
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 10, y: 0, bulge: q },
        { x: 15, y: 5, bulge: 0 },
        { x: 15, y: 15, bulge: 0 },
      ] as PolyVertex[],
      false,
      LAYER,
    );
    const arcLen = (5 * Math.PI) / 2;
    expect(curveLength(pl)).toBeCloseTo(10 + arcLen + 10, 10);
    near(stationAt(pl, 4)!.point, pt(4, 0));
    near(stationAt(pl, 10 + arcLen / 2)!.point, pt(10 + 5 / Math.SQRT2, 5 - 5 / Math.SQRT2));
    near(stationAt(pl, 10 + arcLen + 3)!.point, pt(15, 8));
  });

  it("closes the loop on a closed polyline", () => {
    const sq = makePolyline(
      id(),
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 10, y: 0, bulge: 0 },
        { x: 10, y: 10, bulge: 0 },
        { x: 0, y: 10, bulge: 0 },
      ] as PolyVertex[],
      true,
      LAYER,
    );
    // 40, not 30: the closing span is walked too.
    expect(curveLength(sq)).toBeCloseTo(40, 12);
    near(stationAt(sq, 35)!.point, pt(0, 5));
    // And it counts as CLOSED, which the length alone cannot show — a mutation
    // that answered "open" for every polyline survived the two lines above,
    // because neither of them asks. Four divisions of a closed square is FOUR
    // markers, one per corner, not three.
    expect(isClosedCurve(sq)).toBe(true);
    const st = divideStations(sq, 4)!;
    expect(st).toHaveLength(4);
    near(st[0].point, pt(0, 0));
    near(st[2].point, pt(10, 10));
  });
});

describe("an ellipse and a spline — where the length has no closed form", () => {
  /** Flat enough that parameter and length disagree visibly: 10 by 2. */
  const flat = () => makeEllipse(id(), { center: pt(0, 0), major: pt(10, 0), ratio: 0.2 }, LAYER);

  it("agrees with a dense chord sum, which is a different algorithm", () => {
    const e = flat();
    const ref = brute((t) => pt(10 * Math.cos(t * TAU), 2 * Math.sin(t * TAU)));
    expect(curveLength(e)!).toBeCloseTo(ref.length, 3);
    for (const f of [0.1, 0.25, 0.4, 0.5, 0.75, 0.9]) {
      near(stationAt(e, f * ref.length)!.point, ref.at(f * ref.length), 2e-3);
    }
  });

  it("steps by LENGTH and not by parameter — §5.10's 'true length'", () => {
    // ⚠ The QUARTER mark cannot see this and an eighth can, which is worth
    // saying out loud: the four quadrants of any ellipse have equal arc length
    // by symmetry, so at L/4 the length-stepped answer and the
    // parameter-stepped one agree exactly however flat the curve is. The first
    // fixture written here was the quarter mark and it proved nothing.
    //
    // At an EIGHTH they part company. On a 10×2 ellipse the parameter moves
    // slowest near (10, 0) — the speed there is the MINOR radius — so the
    // length-stepped point has travelled visibly further round than π/4.
    const e = flat();
    const eighth = stationAt(e, curveLength(e)! / 8)!.point;
    const byParameter = pt(10 * Math.cos(Math.PI / 4), 2 * Math.sin(Math.PI / 4));
    expect(dist(eighth, byParameter)).toBeGreaterThan(1.5);
    // Where it actually lands, from the dense chord sum at 4,000,000 samples
    // with the final step interpolated. The tolerance is 1e-5 and the reason is
    // worth recording rather than tuning away: `ellipseLength`'s default of 16
    // Gauss panels puts this ellipse's circumference 3.4e-6 out (42.020085725
    // against 42.020089079, or 8e-8 relative), and `paramAtDistance` inverts
    // through the same integral. That is sub-micron on a 42-metre curve, it is
    // the accuracy every other caller of that function already gets, and
    // tightening it here would be asserting a precision the kernel does not
    // claim. 64 panels agree with the reference to 1.3e-11 if it ever matters.
    near(eighth, pt(5.240960991, 1.703318266), 1e-5);
  });

  it("tells an elliptical ARC from a whole ellipse", () => {
    // Another survivor that was purely the fixture: every ellipse above is a
    // WHOLE one, so "closed" and "an ellipse" are the same answer on all of
    // them and a mutation calling every ellipse closed passed. Half an ellipse
    // has two ends, so it takes N−1.
    const half = makeEllipse(
      id(),
      { center: pt(0, 0), major: pt(10, 0), ratio: 0.2, startParam: 0, endParam: Math.PI },
      LAYER,
    );
    expect(isClosedCurve(half)).toBe(false);
    expect(isClosedCurve(flat())).toBe(true);
    // 4 places, not 6: sixteen Gauss panels over π resolve the speed function
    // better than sixteen over 2π, so the half and the whole disagree by 1.7e-6
    // — the quadrature's own residual again, quantified above.
    expect(curveLength(half)!).toBeCloseTo(curveLength(flat())! / 2, 4);
    expect(divideStations(half, 4)!).toHaveLength(3);
    expect(divideStations(flat(), 4)!).toHaveLength(4);
  });

  it("divides a spline against the same second opinion", () => {
    const s = makeSpline(
      id(),
      { points: [pt(0, 0), pt(10, 12), pt(24, -6), pt(36, 4)], closed: false },
      LAYER,
    );
    const L = curveLength(s)!;
    const st = divideStations(s, 4)!;
    expect(st).toHaveLength(3);
    // Each station is where it says it is: the length along to it, computed by
    // the independent search, is the quarter mark it was asked for.
    for (let i = 0; i < st.length; i++) {
      expect(distanceAlongTo(s, st[i].point)!).toBeCloseTo(((i + 1) * L) / 4, 4);
    }
    // And the tangent is the curve's, not the chord's between fit points.
    const ahead = stationAt(s, L / 4 + 1e-4)!.point;
    const behind = stationAt(s, L / 4 - 1e-4)!.point;
    nearAngle(st[0].angle, Math.atan2(ahead.y - behind.y, ahead.x - behind.x), 1e-4);
  });
});

describe("MEASURE takes its direction from the pick", () => {
  /** 20 long, and 6 does not divide it — so the two directions genuinely differ. */
  const run = () => makeLine(id(), pt(0, 0), pt(20, 0), LAYER);

  it("starts from the end nearest the pick", () => {
    const near0 = measureStations(run(), 6, pt(1, 0))!;
    expect(near0.map((s) => s.point.x)).toEqual([6, 12, 18]);
    const near20 = measureStations(run(), 6, pt(19, 0))!;
    expect(near20.map((s) => s.point.x)).toEqual([14, 8, 2]);
  });

  it("turns the tangent about when it walks backwards", () => {
    for (const s of measureStations(run(), 6, pt(1, 0))!) nearAngle(s.angle, 0);
    for (const s of measureStations(run(), 6, pt(19, 0))!) nearAngle(s.angle, Math.PI);
  });

  it("marks neither end, even when the interval divides exactly", () => {
    // 20 ÷ 5 is four segments and THREE interior marks — the fourth would sit
    // on the endpoint, which is already there.
    expect(measureStations(run(), 5, pt(1, 0))!.map((s) => s.point.x)).toEqual([5, 10, 15]);
  });

  it("places nothing when the interval is longer than the object", () => {
    expect(measureStations(run(), 25, pt(1, 0))).toEqual([]);
  });

  it("finds the nearest END ALONG the curve, not the nearest end in space", () => {
    // ⚠ A hairpin, and the first version of this fixture could not tell the two
    // rules apart AT ALL — a mutation replacing "distance along, against half
    // the length" with "compare the two endpoints in space" survived it. Both
    // rules agree whenever the pick is near an end, which is most picks, so the
    // fixture has to be a pick that is NOT.
    //
    // Out along y=0 to x=100, up one, and back along y=1 to x=5. The pick sits
    // on the outward leg at x=20 — 20 units from the start along a curve 196
    // long — while in a STRAIGHT LINE the far end (5, 1) is fifteen units away
    // and the start is twenty. The endpoint comparison would turn the whole run
    // round.
    const hairpin = makePolyline(
      id(),
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 100, y: 0, bulge: 0 },
        { x: 100, y: 1, bulge: 0 },
        { x: 5, y: 1, bulge: 0 },
      ] as PolyVertex[],
      false,
      LAYER,
    );
    expect(curveLength(hairpin)).toBeCloseTo(196, 10);
    const pick = pt(20, 0.3);
    expect(dist(pick, pt(5, 1))).toBeLessThan(dist(pick, pt(0, 0)));
    expect(distanceAlongTo(hairpin, pick)!).toBeCloseTo(20, 3);

    const st = measureStations(hairpin, 30, pick)!;
    expect(st).toHaveLength(6);
    near(st[0].point, pt(30, 0));
    near(st[1].point, pt(60, 0));
    near(st[2].point, pt(90, 0));
    // Round the hairpin and back down the return leg.
    near(st[3].point, pt(81, 1));
    near(st[4].point, pt(51, 1));
    near(st[5].point, pt(21, 1));
  });

  it("begins AT the pick on a closed curve, which has no end to be nearest", () => {
    const c = makeCircle(id(), pt(0, 0), 10, LAYER);
    const st = measureStations(c, (TAU * 10) / 4, pt(0, 12))!;
    expect(st).toHaveLength(4);
    // Picked at the top, so the first mark is the top — nothing was there to
    // mark it already, which is the whole difference from an open curve.
    near(st[0].point, pt(0, 10));
    near(st[1].point, pt(-10, 0));
    near(st[2].point, pt(0, -10));
    near(st[3].point, pt(10, 0));
  });
});

describe("stationAt at the edges", () => {
  it("clamps on an open curve and wraps on a closed one", () => {
    const line = makeLine(id(), pt(0, 0), pt(10, 0), LAYER);
    near(stationAt(line, -5)!.point, pt(0, 0));
    near(stationAt(line, 99)!.point, pt(10, 0));

    const circle = makeCircle(id(), pt(0, 0), 10, LAYER);
    const L = TAU * 10;
    near(stationAt(circle, L + L / 4)!.point, pt(0, 10));
    near(stationAt(circle, -L / 4)!.point, pt(0, -10));
  });

  it("refuses a degenerate curve rather than dividing by its zero length", () => {
    const degenerate = makeLine(id(), pt(4, 4), pt(4, 4), LAYER);
    expect(curveLength(degenerate)).toBe(0);
    expect(stationAt(degenerate, 1)).toBeNull();
    expect(divideStations(degenerate, 4)).toEqual([]);
  });

  it("refuses a segment count that is not a whole number of parts", () => {
    const line = makeLine(id(), pt(0, 0), pt(10, 0), LAYER);
    expect(divideStations(line, 1)).toEqual([]);
    expect(divideStations(line, 2.5)).toEqual([]);
  });
});
