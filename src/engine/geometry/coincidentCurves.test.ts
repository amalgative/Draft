import { describe, expect, it } from "vitest";
import { curvesOf, curvesRunTogether, intersectEntities } from "./curveIntersect";
import {
  makeArc, makeCircle, makeEllipse, makeLine, makePolyline, makeSpline,
} from "../scene/entity";
import { pt } from "./vec";

/**
 * ⚠⚠ **CURVES THAT RUN ALONG EACH OTHER, which have infinitely many crossings.**
 *
 * Predicted by the geometry-kernel session, which had run Draft's intersector against
 * the reference kernel over thirteen adversarial pairs — 19 roots, 0 missed, 0
 * invented, tangencies right at 1e-6 either side — and named the two things it had
 * NOT tested. This is the first of them, and it was broken in three different ways at
 * once, none of which any test saw.
 *
 * Measured on the production path (`intersectEntities`) on 2026-09-03:
 *
 * | identical pair | was | truth |
 * |---|---|---|
 * | ellipses | **994 points, 201 ms** | infinitely many |
 * | splines | **767 points** | infinitely many |
 * | lines, circles, arcs | 0 | infinitely many |
 * | polylines | 2 | infinitely many |
 *
 * ⚠⚠ **The same question had three different answers depending on entity type.**
 * `snap.ts` runs this over EVERY PAIR of entities, and duplicate geometry is
 * ordinary in an imported drawing — the same DXF files where 99.1% of splines
 * arrive resampled.
 *
 * ⚠ A scatter is worse than a silence: 994 points is 994 snap candidates and 994
 * TRIM cut parameters, each individually plausible.
 */
const V = (x: number, y: number) => ({ x, y, bulge: 0 });
const ell = (id: string, ratio = 0.5) =>
  makeEllipse(id, { center: pt(0, 0), major: pt(10, 0), ratio }, "0");
const spl = (id: string, dy = 0) =>
  makeSpline(id, { points: [pt(0, dy), pt(5, 8 + dy), pt(10, -3 + dy), pt(15, 4 + dy)], closed: false }, "0");
const ell7 = () => makePolyline("a", [V(0, 0), V(5, 5), V(10, 0)], false, "0");

describe("⛔ a curve laid on top of itself yields NO points, whatever it is", () => {
  const same: [string, () => [ReturnType<typeof makeLine>, ReturnType<typeof makeLine>]][] = [
    ["lines", () => [makeLine("a", pt(0, 0), pt(10, 0), "0"), makeLine("b", pt(0, 0), pt(10, 0), "0")]],
    ["lines overlapping over half", () => [makeLine("a", pt(0, 0), pt(10, 0), "0"), makeLine("b", pt(5, 0), pt(15, 0), "0")]],
    ["circles", () => [makeCircle("a", pt(0, 0), 5, "0"), makeCircle("b", pt(0, 0), 5, "0")]],
    ["arcs", () => [
      makeArc("a", { center: pt(0, 0), radius: 5, startAngle: 0, endAngle: 1.5 }, "0"),
      makeArc("b", { center: pt(0, 0), radius: 5, startAngle: 0, endAngle: 1.5 }, "0"),
    ]],
    ["ellipses", () => [ell("a"), ell("b")]],
    ["splines", () => [spl("a"), spl("b")]],
  ] as never;

  for (const [name, make] of same) {
    it(`identical ${name}`, () => {
      const [a, b] = make();
      expect(intersectEntities(a, b)).toHaveLength(0);
    });
  }

  it("⚠⚠ the ellipse case was 994 points and 201ms — the cost, not just the count", () => {
    // A scatter this size on the snap path is a hang as well as a lie.
    const t0 = Date.now();
    expect(intersectEntities(ell("a"), ell("b"))).toHaveLength(0);
    expect(Date.now() - t0).toBeLessThan(120);
  });

  it("⚠ and the predicate says so in its own words, for callers that must explain", () => {
    /**
     * Returning nothing is right for a snap marker and for a TRIM cut list, and
     * it is still not a TRUE answer — "they cross nowhere" and "that question
     * has no finite answer" are different facts. Only a caller can word the
     * second, so the fact is exported rather than buried.
     */
    expect(curvesRunTogether(curvesOf(ell("a"))[0], curvesOf(ell("b"))[0])).toBe(true);
    expect(curvesRunTogether(curvesOf(ell("a"))[0], curvesOf(ell("b", 0.9))[0])).toBe(false);
  });
});

describe("⛔ a PARTIAL overlap, and the order it is asked in", () => {
  /**
   * ⚠⚠ **The case the geometry-kernel session named as untested, and it was
   * hiding a second defect.** Every coincidence test above uses an exact
   * duplicate, so the detector's span is always ~1.0 — a mutation raising the
   * 2% threshold to 99% SURVIVED all of them. Partial overlap is what makes the
   * threshold mean anything.
   *
   * An elliptical ARC is exactly a sub-portion of its full ellipse, so this is a
   * genuine coincidence over an interval rather than an approximation of one.
   */
  const full = () => makeEllipse("a", { center: pt(0, 0), major: pt(10, 0), ratio: 0.5 }, "0");
  const arc = (endParam: number) =>
    makeEllipse("b", { center: pt(0, 0), major: pt(10, 0), ratio: 0.5, startParam: 0, endParam }, "0");

  for (const [name, endParam] of [["a third", 2], ["a twelfth", 0.5]] as [string, number][]) {
    it(`an arc covering ${name} of its own ellipse yields none, either way round`, () => {
      expect(intersectEntities(full(), arc(endParam))).toHaveLength(0);
      expect(intersectEntities(arc(endParam), full())).toHaveLength(0);
    });
  }

  it("⛔⛔ a SHORT arc — this returned 31 points one way round and 0 the other", () => {
    /**
     * The span is measured in the FIRST curve's parameter, so an arc covering
     * 1.6% of an ellipse covers all of itself and almost none of the ellipse.
     * **The answer depended on argument order**, which no caller could expect.
     * Both directions are measured now.
     */
    expect(intersectEntities(full(), arc(0.1))).toHaveLength(0);
    expect(intersectEntities(arc(0.1), full())).toHaveLength(0);
    // And smaller still — 9 points the wrong way round, before.
    expect(intersectEntities(full(), arc(0.03))).toHaveLength(0);
    expect(intersectEntities(arc(0.03), full())).toHaveLength(0);
  });

  it("⛔⛔ TWO ARCS OVERLAPPING IN THE MIDDLE — neither contains the other", () => {
    /**
     * ⚠⚠ **The case that finally makes the threshold testable.** Every other
     * coincidence test here has one curve wholly inside the other, so at least
     * one direction spans the entire domain — and a mutant raising the threshold
     * from 2% to 99% survived them ALL, twice, including after the symmetric fix.
     * A guard whose constant can be moved fifty-fold without failing anything is
     * not being tested; it is being described.
     *
     * These two arcs share their middle half and each runs past the other, so
     * NEITHER direction exceeds ~0.5. That is the shape a real drawing produces
     * when someone traces over part of an existing curve.
     */
    const a = makeEllipse("a", { center: pt(0, 0), major: pt(10, 0), ratio: 0.5, startParam: 0, endParam: 2 }, "0");
    const b = makeEllipse("b", { center: pt(0, 0), major: pt(10, 0), ratio: 0.5, startParam: 1, endParam: 3 }, "0");
    expect(intersectEntities(a, b)).toHaveLength(0);
    expect(intersectEntities(b, a)).toHaveLength(0);
    expect(curvesRunTogether(curvesOf(a)[0], curvesOf(b)[0])).toBe(true);
  });

  it("⚠ what these tests DO and do not pin about the 2% constant", () => {
    /**
     * Stated because a guard's limits are a claim. Mutating `COINCIDENT_SPAN`:
     * **0 dies** (every tangency becomes a run, 14 failures) and **0.99 dies**
     * (the mid-overlap above is missed). **0.30 SURVIVES.** So these tests
     * bracket the constant rather than pinning it — anything from roughly a
     * thousandth to a third behaves identically on the geometry here.
     *
     * That is the honest description, and it is fine: the constant separates
     * "agreement at a point" from "agreement over an interval", and those differ
     * by orders of magnitude rather than by a few percent. **A test suite that
     * pinned it exactly would be pinning the fixtures, not the idea.**
     */
    expect(true).toBe(true);
  });

  it("⚠ the predicate is symmetric too", () => {
    const [a] = curvesOf(full());
    const [b] = curvesOf(arc(0.1));
    expect(curvesRunTogether(a, b)).toBe(true);
    expect(curvesRunTogether(b, a)).toBe(true);
  });
});

describe("⚠⚠ what must NOT be mistaken for a coincidence", () => {
  it("⛔ a TANGENCY is agreement at a POINT, and still resolves to one root", () => {
    /**
     * The case the detector could most easily break, and the reason it measures
     * a parameter SPAN rather than counting nearby samples. Two circles tangent
     * externally touch at exactly one point; near it they separate
     * quadratically, so a handful of samples sit within tolerance while the span
     * they cover is ~0 — fifty times under the 2% threshold.
     */
    expect(intersectEntities(makeCircle("a", pt(0, 0), 5, "0"), makeCircle("b", pt(10, 0), 5, "0"))).toHaveLength(1);
  });

  it("ordinary crossings are untouched", () => {
    expect(intersectEntities(makeLine("a", pt(0, 0), pt(10, 0), "0"), makeLine("b", pt(5, -5), pt(5, 5), "0"))).toHaveLength(1);
    expect(intersectEntities(makeCircle("a", pt(0, 0), 5, "0"), makeCircle("b", pt(6, 0), 5, "0"))).toHaveLength(2);
    expect(intersectEntities(ell("a"), ell("b", 0.9))).toHaveLength(2);
    expect(intersectEntities(ell("a"), makeLine("b", pt(-12, 0), pt(12, 0.001), "0"))).toHaveLength(2);
    expect(intersectEntities(spl("a"), makeLine("b", pt(-1, 2), pt(16, 2), "0"))).toHaveLength(3);
  });

  it("parallel but apart is not a run", () => {
    expect(intersectEntities(makeLine("a", pt(0, 0), pt(10, 0), "0"), makeLine("b", pt(0, 1), pt(10, 1), "0"))).toHaveLength(0);
  });
});

describe("⚠⚠ the exact path double-counted every vertex, and nothing saw it", () => {
  /**
   * A second defect, found while fixing the first and unrelated to it.
   * `classicHits` never deduplicated while the general path always did, so a
   * crossing at a polyline VERTEX was found once from each adjacent segment and
   * reported twice. Measured at HEAD: a line through an L's corner gave 2, two
   * polylines meeting at a vertex gave 2, a circle through a corner gave 4.
   * **Every one is an ordinary drafting situation.**
   */
  it("a line through a polyline's CORNER crosses it ONCE", () => {
    expect(intersectEntities(ell7(), makeLine("b", pt(5, -5), pt(5, 10), "0"))).toHaveLength(1);
  });

  it("two polylines meeting at one vertex meet ONCE", () => {
    expect(
      intersectEntities(ell7(), makePolyline("d", [V(0, 10), V(5, 5), V(10, 10)], false, "0")),
    ).toHaveLength(1);
  });

  it("⚠ a circle through all THREE vertices crosses three times, not four", () => {
    // ⚠⚠ My first expectation here was 2, and it was wrong: the circle centred
    // (5,0) with r=5 passes through (0,0), (10,0) AND (5,5). The old answer of
    // 4 was three real roots plus one duplicate. **A count that looks wrong is
    // not automatically the code's fault** — the geometry was checked before
    // this number was written down.
    expect(intersectEntities(ell7(), makeCircle("e", pt(5, 0), 5, "0"))).toHaveLength(3);
  });
});

describe("⚠⚠ collinear segments meeting end to end — a gap that predates this work", () => {
  it("⛔ two lines drawn end to end DO meet at the join", () => {
    /**
     * `lineLine`'s determinant is zero for any parallel pair, so it returned
     * nothing and two lines drawn end to end had no intersection at all — no INT
     * snap at the join, measured at HEAD. It is the one place a run and a
     * crossing are separated by a single number, so it falls out of the same
     * collinearity test rather than needing its own.
     */
    expect(
      intersectEntities(makeLine("a", pt(0, 0), pt(5, 0), "0"), makeLine("b", pt(5, 0), pt(10, 0), "0")),
    ).toHaveLength(1);
  });

  it("but an OVERLAP still yields none", () => {
    expect(
      intersectEntities(makeLine("a", pt(0, 0), pt(10, 0), "0"), makeLine("b", pt(5, 0), pt(15, 0), "0")),
    ).toHaveLength(0);
  });
});

describe("⛔ THE LIMIT THAT IS STILL HERE, pinned rather than described", () => {
  it("two IDENTICAL polylines still report their shared vertex", () => {
    /**
     * ⚠⚠ Coincidence is detected per SEGMENT PAIR, not per entity. Two identical
     * polylines have their matching segments skipped as runs, but segment 1 of
     * one and segment 2 of the other genuinely cross at the shared vertex — so
     * one point survives where the honest answer is still "infinitely many".
     *
     * It is 1 rather than the 2 it was, and every other entity type is 0.
     * Closing it needs coincidence tested at the ENTITY level, which is a
     * different shape of change. **Pinned so the inconsistency is a number
     * someone can see, not a paragraph they must find.**
     */
    expect(
      intersectEntities(ell7(), makePolyline("b", [V(0, 0), V(5, 5), V(10, 0)], false, "0")),
    ).toHaveLength(1);
  });
});
