import { describe, expect, it } from "vitest";
import { bsplinePointAt, domainOf, sampleBSplineWithin, type BSpline } from "./bspline";

/**
 * §5.8's sampler against a curve built to defeat a MIDPOINT PROBE.
 *
 * ⚠⚠ **A span whose midpoint lands exactly on its own chord's midpoint.** A
 * flatness test that probes one point reads **zero deviation** here and emits the
 * span as a single chord — while the span actually departs its chord by 0.2494.
 * The probe is not approximately fooled; it is exactly fooled, and no tolerance
 * makes it split.
 *
 * Draft's sampler was that probe until 2026-09-03, when it became a convex-hull
 * BOUND over the Bezier control net. A hull bound cannot be fooled this way: it
 * measures where the curve *can* be, not where one sample of it happens to fall.
 *
 * ⚠ The fixture is the geometry-kernel session's, from §1 of its hand-off notes to
 * Draft (internal, not in its public repository, 2026-10-18; the fixture and the
 * failure it targets are both stated in full here), where it is recorded as a live
 * Draft defect. **It is not live — measured here,
 * the sampler meets its tolerance at every level.** Taken as a regression test
 * rather than a bug report, because a case that defeats a whole class of flatness
 * test is worth owning whether or not it currently fires, and Draft's own suite
 * had nothing shaped like it.
 *
 * ⚠⚠ It is also why the fix must never be reverted to a probe for speed. The
 * failure would be silent, would need this exact fixture to see, and every
 * ordinary curve would keep passing.
 */
const TRAP: BSpline = {
  degree: 3,
  controls: [
    { x: 0, y: 0 },
    { x: 1, y: 6 },
    { x: 2, y: -6 },
    { x: 3, y: 6 },
    { x: 4, y: -6 },
    { x: 5, y: 0 },
  ],
  knots: [0, 0, 0, 0, 1, 2, 3, 3, 3, 3],
};

/** Max distance from the true curve to the emitted polyline. */
function deviation(s: BSpline, pts: readonly { x: number; y: number }[], n = 4000): number {
  const [lo, hi] = domainOf(s);
  let worst = 0;
  for (let i = 0; i <= n; i++) {
    const p = bsplinePointAt(s, lo + ((hi - lo) * i) / n);
    let best = Infinity;
    for (let k = 0; k + 1 < pts.length; k++) {
      const a = pts[k];
      const b = pts[k + 1];
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const len2 = vx * vx + vy * vy;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2)) : 0;
      const d = Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy));
      if (d < best) best = d;
    }
    if (best > worst) worst = best;
  }
  return worst;
}

describe("§5.8 a span that sits on its own chord midpoint", () => {
  it("⚠⚠ the trap is real: the probe point IS the chord midpoint, to the bit", () => {
    const a = bsplinePointAt(TRAP, 1);
    const m = bsplinePointAt(TRAP, 1.5);
    const b = bsplinePointAt(TRAP, 2);
    // Exact, not close: this is what makes a midpoint probe read zero rather
    // than small, and a test asserting "approximately" would pass on a curve
    // that does not have the property at all.
    expect(m.x).toBe((a.x + b.x) / 2);
    expect(m.y).toBe((a.y + b.y) / 2);
  });

  it("⚠ and the span genuinely departs that chord by 0.2494", () => {
    // Without this the fixture could be a straight span, where a probe reading
    // zero would be correct and the test would prove nothing.
    const a = bsplinePointAt(TRAP, 1);
    const b = bsplinePointAt(TRAP, 2);
    let worst = 0;
    for (let i = 0; i <= 4000; i++) {
      const p = bsplinePointAt(TRAP, 1 + i / 4000);
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const t = ((p.x - a.x) * vx + (p.y - a.y) * vy) / (vx * vx + vy * vy);
      worst = Math.max(worst, Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy)));
    }
    expect(worst).toBeCloseTo(0.2494, 3);
  });

  it("⚠⚠ the sampler MEETS its tolerance anyway, at every level", () => {
    for (const tol of [0.1, 0.05, 0.01, 0.005, 0.001]) {
      const r = sampleBSplineWithin(TRAP, tol);
      expect(r.withinTolerance, `tolerance ${tol} reported unmet`).toBe(true);
      expect(deviation(TRAP, r.points), `tolerance ${tol} exceeded`).toBeLessThanOrEqual(tol);
    }
  });

  it("⚠ and it subdivides more as the tolerance falls, rather than plateauing", () => {
    // A sampler fooled into one chord emits the same handful of points whatever
    // it is asked for. Rising counts are what says the span is being split.
    const counts = [0.1, 0.01, 0.001].map((t) => sampleBSplineWithin(TRAP, t).points.length);
    expect(counts[1]).toBeGreaterThan(counts[0]);
    expect(counts[2]).toBeGreaterThan(counts[1]);
  });
});
