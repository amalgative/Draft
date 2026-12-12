import { describe, expect, it } from "vitest";
import { rectanglePath, revisionCloud, scallopPoints, signedArea } from "./revcloud";
import { arcMidpoint, bulgeToArc } from "./arc";
import { dist } from "./vec";

/**
 * §5.13's revision cloud.
 *
 * ⚠⚠ It is a POLYLINE WITH BULGES, so everything here is about where the
 * scallops start and which way they bulge — the drawing already knows how to
 * hold, draw, plot and export the result.
 */
const SQUARE = rectanglePath({ x: 0, y: 0 }, { x: 100, y: 100 });

describe("where the scallops go", () => {
  it("⚠⚠ are EVENLY sized around the whole perimeter, not per segment", () => {
    /**
     * A long thin box clouded per-SEGMENT gives four scallops of wildly
     * different sizes; walking the perimeter gives one size everywhere. This is
     * the difference between something that reads as a cloud and something that
     * reads as a lumpy rectangle.
     */
    const thin = rectanglePath({ x: 0, y: 0 }, { x: 200, y: 10 });
    const points = scallopPoints(thin, 20);
    const gaps: number[] = [];
    for (let i = 0; i < points.length; i++) {
      gaps.push(dist(points[i], points[(i + 1) % points.length]));
    }
    const min = Math.min(...gaps);
    const max = Math.max(...gaps);
    // ⚠ Not exactly equal: a scallop that spans a CORNER has a shorter chord
    // than one along a straight run, which is geometry rather than a defect.
    // What matters is that none is a runt.
    expect(min).toBeGreaterThan(max * 0.6);
  });

  it("⚠⚠ never leaves a RUNT at the end", () => {
    /**
     * Dividing a perimeter by a chosen length almost never comes out whole, and
     * the remainder can be a fraction of a unit — a scallop that renders as a
     * dot on the outline. The step is stretched to fit a whole number instead.
     * Getting this the other way round is what makes most hand-rolled clouds
     * look wrong at exactly one corner.
     */
    // 400 / 30 = 13.33 — a naive walk would leave a final scallop of 10.
    const points = scallopPoints(SQUARE, 30);
    const gaps = points.map((p, i) => dist(p, points[(i + 1) % points.length]));
    expect(Math.min(...gaps)).toBeGreaterThan(20);
  });

  it("⚠ at least three, or it is a lens rather than a cloud", () => {
    // An arc length far longer than the perimeter would otherwise round to one
    // or two points: a chord and a bulge, enclosing nothing.
    expect(scallopPoints(SQUARE, 10_000).length).toBe(3);
  });

  it("⚠ refuses what cannot be walked", () => {
    expect(scallopPoints([], 10)).toEqual([]);
    expect(scallopPoints([{ x: 0, y: 0 }], 10)).toEqual([]);
    expect(scallopPoints(SQUARE, 0)).toEqual([]);
    // A degenerate rectangle — two picks in the same place.
    expect(scallopPoints(rectanglePath({ x: 5, y: 5 }, { x: 5, y: 5 }), 10)).toEqual([]);
  });
});

describe("which way they bulge", () => {
  it("⚠⚠ OUTWARD, whichever way the path winds", () => {
    /**
     * A cloud drawn round a region has to bulge AWAY from what it is marking, or
     * it eats into the very geometry the drafter is pointing at. The shoelace
     * area is positive counter-clockwise and a positive bulge sweeps
     * counter-clockwise, so the sign has to be flipped for one of them.
     *
     * ⚠ Asserted by MEASURING an arc's midpoint against the centroid rather than
     * by pinning the sign — a sign is the implementation, and "further from the
     * middle than the chord is" is the property.
     */
    for (const path of [SQUARE, [...SQUARE].reverse()]) {
      const v = revisionCloud(path, 30);
      expect(v.length).toBeGreaterThan(3);
      const centre = { x: 50, y: 50 };
      for (let i = 0; i < v.length; i++) {
        const a = v[i];
        const b = v[(i + 1) % v.length];
        const arc = bulgeToArc(a, b, a.bulge);
        expect(arc, "a scallop with no arc in it").not.toBeNull();
        if (!arc) continue;
        /**
         * ⚠ The arc's MIDPOINT against the chord's, which is the property
         * itself. The first version compared the arc's CENTRE instead and read
         * backwards — for an outward bulge the centre sits on the INNER side —
         * so it failed on correct geometry. **A test that reasons about the
         * construction rather than measuring the result gets the sign wrong.**
         */
        const chordMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        expect(
          dist(centre, arcMidpoint(arc)),
          "a scallop bulged INWARD, into what it is marking",
        ).toBeGreaterThan(dist(centre, chordMid));
      }
    }
  });

  it("⚠ the winding itself is measured, not assumed", () => {
    expect(signedArea(SQUARE)).toBeGreaterThan(0);
    expect(signedArea([...SQUARE].reverse())).toBeLessThan(0);
  });
});

describe("the rectangle two picks make", () => {
  it("⚠ is the same box whichever corner was picked first", () => {
    const a = rectanglePath({ x: 0, y: 0 }, { x: 10, y: 5 });
    const b = rectanglePath({ x: 10, y: 5 }, { x: 0, y: 0 });
    expect(a).toEqual(b);
  });

  it("⚠ winds counter-clockwise, which is what the bulge sign is taken from", () => {
    expect(signedArea(rectanglePath({ x: 0, y: 0 }, { x: 10, y: 5 }))).toBeGreaterThan(0);
  });
});
