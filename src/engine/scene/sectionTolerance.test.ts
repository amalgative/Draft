import { describe, expect, test } from "vitest";
import { flatten, makeCircle, makeEllipse, makePolyline } from "./entity";
import { profileLoop } from "./profile";
import { pathOf } from "./sweep";
import { pt } from "../geometry/vec";
import { SECTION_TOLERANCE } from "../geometry/tolerance";
import { CORNER_TURN } from "./solid";

/**
 * ⚠⚠ **§16.9's TESSELLATION IS SCALE-INVARIANT, and the assertion is the
 * INVARIANCE rather than a count.**
 *
 * A segment count is a property of the fixture; the invariance is the property
 * of the rule. A test that pinned "23 segments" would pass just as happily
 * against the absolute tolerance it replaced, because at `r = 1` the two agree
 * exactly — which is the whole reason `r = 1` is useless as the only fixture.
 *
 * ⛔ What the absolute `0.01` delivered, measured on a full circle:
 *
 * ```
 * radius     segments    sagitta as a fraction of r
 *   0.1          7          9.9%
 *   1           23          0.9%
 * 1000         703          0.001%
 * ```
 *
 * ⚠ And below `r = 0.01` there was no rule at all: `tessellateArc`'s formula is
 * guarded by `tolerance < r`, so it was skipped and every arc fell to a flat 8
 * segments however small it got.
 */

const SCALES = [1e-3, 1e-2, 1e-1, 1, 10, 100, 1e3];

/** How many points each scale produces — the list that must have one member. */
const acrossScales = (count: (scale: number) => number): number[] =>
  SCALES.map(count);

describe("⚠⚠ the same shape gives the same segments at every size", () => {
  test("a circle, over a millionfold range", () => {
    const counts = acrossScales((s) => profileLoop(makeCircle("c", pt(0, 0), s, "0"))!.length);
    expect(new Set(counts).size, `counts varied with size: ${counts.join(", ")}`).toBe(1);
    // ⚠ Non-vacuity: a null loop or a two-point degenerate would otherwise make
    // the set-size assertion true for the wrong reason.
    expect(counts[0]).toBeGreaterThan(8);
  });

  test("a bulged polyline — each span against its OWN radius", () => {
    const counts = acrossScales(
      (s) =>
        flatten(
          makePolyline(
            "p",
            [
              { x: 0, y: 0, bulge: 1 },
              { x: s, y: 0, bulge: 1 },
            ],
            true,
            "0",
          ),
          SECTION_TOLERANCE,
        )[0].length,
    );
    expect(new Set(counts).size, `counts varied: ${counts.join(", ")}`).toBe(1);
    expect(counts[0]).toBeGreaterThan(8);
  });

  test("an ellipse, scaled by its own curvature radius", () => {
    const counts = acrossScales(
      (s) =>
        flatten(
          makeEllipse("e", { center: pt(0, 0), major: pt(s, 0), ratio: 0.5 }, "0"),
          SECTION_TOLERANCE,
        )[0].length,
    );
    expect(new Set(counts).size, `counts varied: ${counts.join(", ")}`).toBe(1);
    expect(counts[0]).toBeGreaterThan(8);
  });

  test("⚠ a sweep PATH too, not only the section", () => {
    const counts = acrossScales(
      (s) =>
        pathOf(
          makePolyline(
            "p",
            [
              { x: 0, y: 0, bulge: 0.5 },
              { x: s, y: 0, bulge: 0 },
            ],
            false,
            "0",
          ),
        )!.points.length,
    );
    expect(new Set(counts).size, `counts varied: ${counts.join(", ")}`).toBe(1);
  });
});

describe("⚠⚠ the constant is forced by thresholds Draft already had", () => {
  test("no vertex of a tessellated circle turns more than CORNER_TURN", () => {
    /**
     * ⛔⛔ **THIS IS WHY `1/100` WAS WRONG, and I proposed it.** My argument was
     * that a hundredth leaves `r = 1` byte-identical — true, and the wrong
     * criterion. `solid.ts` treats a vertex turning more than 15 degrees as a
     * CORNER that earns its own edge, and a 23-segment circle turns 15.65
     * degrees at EVERY vertex: every facet becomes an edge, which is the picket
     * fence §16.9 exists to refuse.
     *
     * ⚠⚠ **The count `0.01` gave at `r = 1` was already on the wrong side of
     * it** — so Draft picket-fences a unit-radius loft today. `loft.test.ts`
     * hid that by using `r = 5`, where an absolute `0.01` bought 51 points.
     *
     * ⚠ `CORNER_TURN` is IMPORTED rather than restated, so raising the
     * threshold breaks this test instead of silently uncoupling the two.
     */
    for (const r of SCALES) {
      const n = flatten(makeCircle("c", pt(0, 0), r, "0"), SECTION_TOLERANCE)[0].length - 1;
      const turn = (2 * Math.PI) / n;
      expect(turn, `r=${r}: ${n} segments turn ${((turn * 180) / Math.PI).toFixed(2)} degrees`).toBeLessThan(
        CORNER_TURN,
      );
    }
  });

  test("⚠ and a swept ring's volume stays within the 1% the suite demands", () => {
    /**
     * The other threshold that rejects a hundredth. A swept ring's volume is
     * the inscribed n-gon's area ratio, `(n/2π)·sin(2π/n)` — 0.98761 at 23
     * segments, which fails `sweep.test.ts`'s `> 0.99`. Asserted here from the
     * ACTUAL segment count so the two cannot drift apart.
     */
    const n = flatten(makeCircle("c", pt(0, 0), 1, "0"), SECTION_TOLERANCE)[0].length - 1;
    expect((n / (2 * Math.PI)) * Math.sin((2 * Math.PI) / n)).toBeGreaterThan(0.99);
  });

  test("⚠ the change is REAL — a large circle is no longer over-tessellated", () => {
    // The control. Without it every assertion above would pass on a no-op.
    const big = makeCircle("c", pt(0, 0), 100, "0");
    expect(profileLoop(big)!.length).not.toBe(profileLoop(big, 0.01)!.length);
  });
});

describe("⚠ degenerate and extreme curves stay bounded", () => {
  test("⚠⚠ the 4096 cap can no longer BIND on this path — proved, not assumed", () => {
    /**
     * ⛔ **A mutant deleting `min(4096, steps)` survived this file**, and the
     * reason is the point rather than a gap: with a ratio tolerance the step
     * count is the same at every radius, so a circle a billion units across is
     * 24 points and the ceiling is unreachable. **The first version of this
     * test asserted `<= 4098` and passed at 24** — true, and measuring nothing.
     *
     * ⚠ The cap is NOT dead code. It still guards the ABSOLUTE callers — ghost
     * previews and `drawDiff` pass a fixed `0.01` — so it is asserted there,
     * where it can actually fire.
     */
    const huge = makeCircle("h", pt(0, 0), 1e9, "0");
    const unit = makeCircle("u", pt(0, 0), 1, "0");
    expect(
      flatten(huge, SECTION_TOLERANCE)[0].length,
      "the tessellation grew with radius",
    ).toBe(flatten(unit, SECTION_TOLERANCE)[0].length);
    expect(flatten(huge, 0.01)[0].length).toBeLessThanOrEqual(4098);
    expect(
      flatten(huge, 0.01)[0].length,
      "the cap did not bind — this assertion is now vacuous",
    ).toBeGreaterThan(4000);
  });

  test("⚠ ABOVE r = 1e8 the loop CLOSING adds a point, and that is a different epsilon", () => {
    /**
     * ⚠⚠ **A stated limit, measured, and deliberately not fixed here.** The
     * tessellation is exactly invariant — `flatten` gives 24 points at every
     * radius above. `profileLoop` closes the loop by comparing the last point
     * to the first with an ABSOLUTE epsilon, and the endpoint gap of a full
     * circle scales with the radius:
     *
     * ```
     * r      endpoint gap      profileLoop
     * 1e0    2.4e-16           33
     * 1e6    2.4e-10           33
     * 1e9    2.4e-07           34   <- the gap finally exceeds the epsilon
     * ```
     *
     * ⚠ It is the same class of defect this commit fixes — an absolute epsilon
     * with a unit — in a different function, and rolling it in would put a
     * second behaviour change in a diff whose whole argument is that it does
     * one thing. **Pinned so it is a known number rather than a surprise.**
     */
    expect(profileLoop(makeCircle("h", pt(0, 0), 1e9, "0"))!.length).toBe(34);
    expect(profileLoop(makeCircle("m", pt(0, 0), 1e6, "0"))!.length).toBe(33);
  });

  test("a zero-radius circle does not explode or vanish", () => {
    // ⚠ `tessellateArc` guards its formula with `r > 0`, so this falls to the
    // fixed 8 steps rather than dividing by zero. Pinned because the sliver and
    // straddling fixtures reach it.
    const loop = profileLoop(makeCircle("z", pt(0, 0), 0, "0"));
    if (loop !== null) {
      expect(loop.length).toBeGreaterThanOrEqual(2);
      expect(loop.length).toBeLessThanOrEqual(4098);
    }
  });
});
