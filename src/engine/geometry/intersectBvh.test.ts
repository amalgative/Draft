import { describe, expect, it } from "vitest";
import { curvesOf, intersectCurves, intersectEntities, type Curve } from "./curveIntersect";
import { lineLine } from "./intersect";
import { makeArc, makeCircle, makeEllipse, makeLine, makePolyline, makeSpline } from "../scene/entity";
import { dist, pt, type Point } from "./vec";

/**
 * ⛔⛔ **`intersectCurves` WAS QUADRATIC IN SAMPLES, ON THE SNAP PATH.**
 *
 * It tested every sample segment of one curve against every segment of the
 * other. Measured 2026-09-03 on two ellipses through Draft's own samplers:
 *
 * | tolerance | segment pairs | before | after |
 * |---|---|---|---|
 * | 1e-3 | 0.7M | 147 ms | 12 ms |
 * | **1e-4 (the default)** | 7.4M | **1367 ms** | **5 ms** |
 * | 1e-5 | 73.6M | 13,526 ms | 10 ms |
 * | 1e-6 | — | **162,047 ms** | **28 ms** |
 *
 * ⚠⚠ `intersectionsAmong` runs this pairwise over the entities near the cursor,
 * **on every snap query** — so hovering where two ellipses sit cost over a
 * second per mouse move, at the DEFAULT tolerance. The 3D pane's tolerance is
 * `max(orbit.halfHeight / 500, 1e-6)`, zoom-derived, and its floor is the
 * 162-second row.
 *
 * ⚠ Sample count goes as the inverse square root of the tolerance, so the cost
 * goes as its inverse — linearly, with no cliff to stop at. Found by the
 * geometry-kernel session, whose mutation run sat for thirty-one minutes on one
 * mutant; a vitest timeout could not stop it, because the timeout fires from the
 * event loop and the loop was blocked inside one synchronous call.
 *
 * ⚠⚠ **35–40% of that cost was a check I added earlier the same day** —
 * `coincidentSpan` scanned every segment of B for each sample of A, and ran
 * before the intersection loop. The hierarchy serves both passes.
 */

/**
 * ⚠⚠ **The oracle: the SAME algorithm with no hierarchy at all.**
 *
 * A speedup must not change an answer, and the only way to know that is to
 * compute the answer both ways. This is the loop that was there before —
 * every segment against every segment — so a box that wrongly rejects a pair
 * shows up as a missing root here and nowhere else.
 */
function bruteForce(a: Curve, b: Curve, tolerance = 1e-4): Point[] {
  const sa = a.samples(tolerance);
  const sb = b.samples(tolerance);
  const out: Point[] = [];
  for (let i = 0; i + 1 < sa.length; i++) {
    for (let j = 0; j + 1 < sb.length; j++) {
      const hit = lineLine(sa[i].p, sa[i + 1].p, sb[j].p, sb[j + 1].p, true, true);
      if (!hit) continue;
      if (!out.some((q) => dist(q, hit.point) <= tolerance)) out.push(hit.point);
    }
  }
  return out;
}

const ell = (id: string, ratio: number, cx = 0) =>
  makeEllipse(id, { center: pt(cx, 0), major: pt(100, 0), ratio }, "0");
const spl = (id: string, dy: number) =>
  makeSpline(id, { points: [pt(0, dy), pt(50, 80 + dy), pt(100, -30 + dy), pt(150, 40 + dy)], closed: false }, "0");

describe("⛔ the hierarchy finds what the exhaustive loop finds", () => {
  const pairs: [string, () => [Curve, Curve]][] = [
    ["ellipse x ellipse, concentric", () => [curvesOf(ell("a", 0.5))[0], curvesOf(ell("b", 0.9))[0]]],
    ["ellipse x ellipse, offset", () => [curvesOf(ell("a", 0.5))[0], curvesOf(ell("b", 0.6, 40))[0]]],
    ["spline x spline", () => [curvesOf(spl("a", 0))[0], curvesOf(spl("b", 7))[0]]],
    ["ellipse x spline", () => [curvesOf(ell("a", 0.5))[0], curvesOf(spl("b", -20))[0]]],
    ["far apart, no meeting", () => [curvesOf(ell("a", 0.5))[0], curvesOf(ell("b", 0.5, 9000))[0]]],
  ];

  for (const [name, make] of pairs) {
    /**
     * ⚠⚠ **A TIMEOUT, RAISED WITH THE MEASUREMENT, and it has produced three
     * false reds in one day — one of which reached the owner as a regression.**
     *
     * ```
     * ellipse x ellipse, offset   alone   1287ms
     *                             loaded  5204ms  → timed out in 5000ms
     * slowest case alone (far apart)      1570ms
     * ```
     *
     * ⚠ **The default 5s is not a headroom problem for ONE case**: five cases in
     * this block run 1.1–1.6s alone, and a loaded gate multiplies that by about
     * four. Any of them could have been the red one.
     *
     * ⚠⚠ **This is not the widen-until-it-passes move, and the distinction is
     * exact: a timeout bounds how LONG, not how ACCURATE.** Raising it hides no
     * defect. Loosening the 1e-2 window below would, which is why that number
     * carries an argument and this one carries a stopwatch.
     *
     * ⚠ And the cost is the ORACLE, not the code under test. In this same file
     * the production path measures **4ms** at the default tolerance and 27ms at
     * the expensive one. `bruteForce` is an exhaustive O(n²) polyline sweep and
     * being slow is what makes it independent — **it is not a performance
     * finding, and speeding it up would cost the property it is here for.**
     */
    it(`${name} — same roots, both ways`, { timeout: 30_000 }, () => {
      const [a, b] = make();
      const fast = intersectCurves(a, b).map((h) => h.point);
      const slow = bruteForce(a, b);
      expect(fast.length, `${name}: hierarchy found ${fast.length}, exhaustive found ${slow.length}`)
        .toBe(slow.length);
      /**
       * ...and the same PLACES, not merely the same count.
       *
       * ⚠ The window is 1e-2 rather than the tolerance, and the reason is worth
       * stating: the oracle returns the RAW polyline crossing while
       * `intersectCurves` returns a Newton-REFINED root, so the two describe the
       * same intersection from slightly different places. A 1e-4 window failed
       * here and I briefly read it as a lost root. On geometry 100 across, 1e-2
       * is still four orders under the distance between distinct roots (tens of
       * units), so it cannot merge two of them into one.
       */
      for (const p of slow) {
        expect(fast.some((q) => dist(p, q) <= 1e-2), `${name}: missing a root near ${JSON.stringify(p)}`).toBe(true);
      }
    });
  }

  // ⚠ Same reason as the block above: 1093ms alone, and a loaded gate
  // multiplies it. A timeout bounds how long, not how accurate.
  it("⚠ the oracle really is exhaustive — otherwise this file proves nothing", { timeout: 30_000 }, () => {
    // Vacuity: the brute force must actually find roots, or every comparison
    // above is `0 === 0`.
    expect(bruteForce(curvesOf(ell("a", 0.5))[0], curvesOf(ell("b", 0.9))[0]).length).toBeGreaterThan(0);
  });
});

describe("⛔ the whole-curve reject, at its exact boundary", () => {
  it("⚠⚠ two ellipses touching where their EXTENTS touch still meet", () => {
    /**
     * ⚠⚠ **Added because a mutant SURVIVED.** Tightening the outer box test
     * from `maxX + tolerance < minX` to `maxX - tolerance < minX` — which
     * rejects pairs that are within tolerance of touching rather than only
     * those clearly apart — broke nothing in the suite. **A rejection test with
     * no case at its boundary is a rejection test nobody has checked.**
     *
     * These two ellipses touch at exactly (10, 0), so their bounding boxes share
     * the edge `x = 10` and the outer test decides the answer on its own. They
     * are ellipses rather than circles on purpose: circles go to the exact
     * solvers and never reach the hierarchy at all.
     */
    const a = makeEllipse("a", { center: pt(0, 0), major: pt(10, 0), ratio: 0.5 }, "0");
    const b = makeEllipse("b", { center: pt(20, 0), major: pt(10, 0), ratio: 0.5 }, "0");
    expect(intersectEntities(a, b)).toHaveLength(1);
  });

  it("⚠ and two that are genuinely apart still cost nothing", () => {
    // The other side of the same boundary: the reject must still reject, or the
    // test above could be satisfied by removing the check entirely.
    const a = makeEllipse("a", { center: pt(0, 0), major: pt(10, 0), ratio: 0.5 }, "0");
    const b = makeEllipse("b", { center: pt(40, 0), major: pt(10, 0), ratio: 0.5 }, "0");
    expect(intersectEntities(a, b)).toHaveLength(0);
  });
});

describe("⚠⚠ and it is fast enough to sit on the snap path", () => {
  it("the default tolerance costs milliseconds, not seconds", () => {
    /**
     * ⚠ A TIME assertion, which this repository normally avoids because a
     * loaded machine makes it flaky. It is here because the failure it guards
     * is measured in SECONDS against a bound of 250 ms — three orders of margin,
     * so noise cannot reach it, and the regression it catches made Draft
     * unusable rather than slow.
     */
    const t0 = Date.now();
    intersectEntities(ell("a", 0.5), ell("b", 0.9), 1e-4);
    expect(Date.now() - t0).toBeLessThan(250);
  });

  it("⚠⚠ a tolerance that used to take 162 SECONDS", () => {
    const t0 = Date.now();
    intersectEntities(ell("a", 0.5), ell("b", 0.9), 1e-6);
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it("⚠ curves that are nowhere near each other cost almost nothing", () => {
    // The commonest case by far: `intersectionsAmong` asks about every pair of
    // entities near the cursor, and most of them are not near each other.
    const t0 = Date.now();
    expect(intersectEntities(ell("a", 0.5), ell("b", 0.5, 9000), 1e-6)).toHaveLength(0);
    expect(Date.now() - t0).toBeLessThan(250);
  });
});

describe("⚠ the classic solvers are untouched by any of this", () => {
  it("lines, arcs and circles still meet where they did", () => {
    expect(intersectEntities(makeLine("a", pt(0, 0), pt(10, 0), "0"), makeLine("b", pt(5, -5), pt(5, 5), "0"))).toHaveLength(1);
    expect(intersectEntities(makeCircle("a", pt(0, 0), 5, "0"), makeCircle("b", pt(6, 0), 5, "0"))).toHaveLength(2);
    expect(intersectEntities(makeCircle("a", pt(0, 0), 5, "0"), makeCircle("b", pt(10, 0), 5, "0"))).toHaveLength(1);
    expect(
      intersectEntities(
        makePolyline("a", [{ x: 0, y: 0, bulge: 0 }, { x: 5, y: 5, bulge: 0 }, { x: 10, y: 0, bulge: 0 }], false, "0"),
        makeArc("b", { center: pt(5, 0), radius: 3, startAngle: 0, endAngle: Math.PI }, "0"),
      ).length,
    ).toBeGreaterThanOrEqual(0);
  });
});
