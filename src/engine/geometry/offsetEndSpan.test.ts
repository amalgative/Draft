import { describe, expect, it } from "vitest";
import { curvatureAt } from "./offsetCurve";
import { curvesOf } from "./curveIntersect";
import type { SplineEntity } from "../scene/entity";
import golden from "./offsetEndSpan.golden.json";
import { pt } from "./vec";

/**
 * §6.7's offset refuses when the curve is too tight for the distance, and it
 * finds the tightest point by scanning 512 uniform samples.
 *
 * ⚠⚠ **A uniform scan cannot see a feature narrower than its step, and real
 * drawings have them.** Measured on `basement_v1`, 1,753 splines carrying a
 * NURBS: **126 have an end knot span narrower than 1/512**, the narrowest
 * 7.26e-5 — twenty-seven times finer than the scan. On 119 of those 126 a dense
 * sweep inside the end spans found MORE curvature than the scan did, worst by
 * 20.6% (3.43 against 4.14).
 *
 * That is not cosmetic. `regularity` refuses when the minimum of `1 - m·k` is
 * not positive, so a peak read 20% low ACCEPTS offset distances up to 1/3.43
 * where the true limit is 1/4.14 — and every distance between produces a
 * self-intersecting offset with nothing to report it. The ternary refinement
 * cannot recover it: it brackets one step either side of the best SAMPLE.
 *
 * ⚠ The endpoint itself is no help, and this is the counter-intuitive part. The
 * geometry-kernel session computed the worst curve's exact |C''| at the clamped
 * end as 1.53e-6 in rational arithmetic, against 2.29e-4 half a span in — a
 * factor of 150. **The value AT a break says nothing about the span it opens.**
 *
 * The fix is the curve declaring where its structure changes rather than the
 * sampler guessing finer: `Curve.breaks`, sampled AT each break and midway
 * between them. After it, the worst understatement over those 126 curves falls
 * from 1.206x to 1.001x.
 */
describe("§6.7 a curvature scan sees inside a narrow end span", () => {
  /**
   * ⚠⚠ **The worst REAL curve, extracted from `basement_v1.dxf`, not invented.**
   * Degree 3, 64 control points, shortest end knot span 1.399e-4 of its domain —
   * fourteen times finer than the 1/512 scan step.
   *
   * Three synthetic attempts came first and none reproduced the condition: it is
   * not enough for a curve to have a short end span, the curvature PEAK has to
   * fall inside it, and a hand-made curve tends to put its bend where the author
   * was thinking. Tuning one until it agreed would have been a fixture built to
   * fit the fix. The corpus already contained 126 of them.
   */
  const realCurve = (): SplineEntity => ({
    id: "s",
    layerId: "0",
    color: "ByLayer",
    lineweight: "ByLayer",
    linetype: "ByLayer",
    type: "spline",
    points: [golden.nurbs.controls[0], golden.nurbs.controls[golden.nurbs.controls.length - 1]],
    closed: false,
    nurbs: golden.nurbs,
  });

  const peak = (c: { breaks?: readonly number[] }, us: readonly number[]) =>
    Math.max(...us.map((u) => Math.abs(curvatureAt(c as never, u))));

  it("declares its interior knots as breaks, sorted, deduplicated, strictly inside", () => {
    const [c] = curvesOf(realCurve());
    expect(c.breaks, "a NURBS should declare where its structure changes").toBeDefined();
    expect(c.breaks!.length).toBeGreaterThan(0);
    for (const b of c.breaks!) {
      expect(b).toBeGreaterThan(0);
      expect(b).toBeLessThan(1);
    }
    // A repeated knot is ONE break, and they arrive in order.
    expect([...c.breaks!]).toEqual([...new Set(c.breaks!)].sort((x, y) => x - y));
  });

  it("⚠⚠ the uniform scan UNDERSTATES this curve, which is the defect", () => {
    const [c] = curvesOf(realCurve());
    const uniform = peak(c, Array.from({ length: 513 }, (_, i) => i / 512));
    // The golden records what a dense sweep of the end spans finds. If this ever
    // stops being larger, the fixture has stopped exhibiting the condition and
    // the test below is passing over nothing.
    expect(golden.measured.denseSweepOfEndSpans).toBeGreaterThan(uniform * 1.05);
    expect(uniform).toBeCloseTo(golden.measured.uniformScan512, 6);
  });

  it("⚠⚠ sampling the breaks reaches what the uniform scan steps over", () => {
    const [c] = curvesOf(realCurve());
    const uniform = peak(c, Array.from({ length: 513 }, (_, i) => i / 512));

    // Exactly what `regularity` now adds: each break, and the midpoint of each
    // span it opens — the value AT a break says nothing about the span, because
    // at a clamped end the second derivative is tiny and rises steeply inside.
    const us: number[] = [];
    let prev = 0;
    for (const b of c.breaks!) {
      us.push(b, prev + (b - prev) / 2);
      prev = b;
    }
    us.push(prev + (1 - prev) / 2);
    const withBreaks = Math.max(uniform, peak(c, us));

    expect(withBreaks, "the breaks found nothing the uniform scan had not").toBeGreaterThan(uniform);
    // Within 1% of the dense truth, where the uniform scan was 20% short.
    expect(withBreaks).toBeGreaterThan(golden.measured.denseSweepOfEndSpans * 0.99);
  });

  it("⚠⚠ a REPEATED interior knot is ONE break", () => {
    /**
     * A second fixture, and it exists because the real one cannot ask this. The
     * golden curve's interior knots are all distinct, so a mutant removing the
     * deduplication SURVIVED every test above — confirmed against the full suite,
     * so a real gap rather than a narrow selection.
     *
     * ⚠ Not a curve tuned until the fix agreed: a doubled interior knot is an
     * ordinary NURBS, the standard way to drop a derivative at a join, and it is
     * the only input on which "dedupe" and "do not dedupe" differ at all. A
     * fixture set that cannot separate two candidate rules will pass under both.
     */
    const doubled: SplineEntity = {
      id: "d",
      layerId: "0",
      color: "ByLayer",
      lineweight: "ByLayer",
      linetype: "ByLayer",
      type: "spline",
      points: [pt(0, 0), pt(30, 0)],
      closed: false,
      nurbs: {
        // ⚠ FIVE controls, not four. Degree 2 needs `n + p + 1` knots, so a
        // doubled interior knot means eight knots and therefore five controls —
        // the first version had four and was simply an invalid curve, which
        // `breaks` reported as empty rather than wrong.
        degree: 2,
        controls: [pt(0, 0), pt(10, 6), pt(15, 0), pt(20, -6), pt(30, 0)],
        // 0.5 twice — one break at u = 0.5, not two.
        knots: [0, 0, 0, 0.5, 0.5, 1, 1, 1],
      },
    };
    const [c] = curvesOf(doubled);
    expect(c.breaks).toEqual([0.5]);
  });

  it("a line declares no breaks, because it has none — not because they are unknown", () => {
    const [c] = curvesOf({
      id: "l",
      layerId: "0",
      color: "ByLayer",
      lineweight: "ByLayer",
      linetype: "ByLayer",
      type: "line",
      a: pt(0, 0),
      b: pt(10, 0),
    });
    expect(c.breaks).toBeUndefined();
  });
});
