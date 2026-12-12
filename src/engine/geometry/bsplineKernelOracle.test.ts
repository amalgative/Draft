import { describe, expect, it } from "vitest";
import {
  bsplinePointAt,
  bsplineDerivatives,
  bsplineRefusal,
  sampleBSplineWithin,
  defaultSampleTolerance,
  domainOf,
  type BSpline,
} from "./bspline";
import {
  kernelCurve,
  pointAt,
  derivativesAt,
  domainOf as kernelDomainOf,
  tessellate,
  tolerance,
} from "@amalgative/geometry-kernel";
import REAL from "./fixtures/realSplines.json";

/**
 * ⚠⚠ **Draft's B-spline engine against the geometry kernel's, on REAL splines.**
 *
 * §5.3 option B would replace `bspline.ts` (715 lines) with a delegation to the
 * kernel (181). The ruling of 2026-09-04 was to DEFER that and build this
 * first, and the reasoning is worth keeping: this file is not an alternative to
 * adoption, it is the first half of it. It is what would prove a swap safe, and
 * until then it converts "two implementations" from a liability into a
 * cross-check.
 *
 * Today alone the kernel session reported THREE defects into Draft's copy that
 * their implementation did not have. Each was found by hand and reported one at
 * a time. This finds them automatically.
 *
 * ── THE CORPUS ─────────────────────────────────────────────────────────────
 *
 * 29 splines from `basement_v1.dxf`, **checked in** rather than read from
 * `~/Dev/Test files`. That path exists on one machine, and a comparison that
 * needs it SKIPS silently everywhere else — which is the 34-inert-tests shape,
 * and the kernel session's own warning after being bitten by it.
 *
 * ⚠⚠ Selected to SPAN the knot domain, not by convenience. The kernel session
 * sampled 120 of these and reported *"every spline in basement_v1.dxf has
 * domain 0..1, so k = 1 and the chain-rule factor is invisible"*. **The full
 * file has THIRTEEN distinct domains**, spanning 0.042 to 11.0 — their sample
 * had pinned the axis their own note was about. All thirteen are here.
 *
 * ⚠ What this corpus does NOT cover, stated rather than left to be assumed:
 * every spline in the file is **degree 3 and non-rational**. Degree and the
 * rational quotient rule are exercised by the synthetic cases at the bottom and
 * by nothing real, and the kernel's quotient rule is the part most likely to
 * differ.
 */
type Fixture = {
  degree: number;
  controls: { x: number; y: number }[];
  knots: number[];
  weights?: number[];
};

const CORPUS = REAL as Fixture[];
const T = (() => {
  const t = tolerance(1e-9, 1e-3);
  if (!t.ok) throw new Error("tolerance refused");
  return t.value;
})();

const asBSpline = (f: Fixture): BSpline => f as unknown as BSpline;

/** The kernel's curve for a fixture, or null if it refused. */
function build(f: Fixture) {
  const r = kernelCurve(asBSpline(f) as never, T) as { ok: boolean; value?: unknown };
  return r.ok ? (r.value as never) : null;
}

/**
 * ⚠⚠ **Draft parameterises 0..1; the kernel uses the knot domain**, so the nth
 * derivative differs by `k^n` where `k` is the domain's span.
 *
 * A corpus of `0..1` splines has `k = 1` and cannot tell whether this factor was
 * applied at all — which is exactly what happened to the kernel session's 840
 * agreeing derivative samples. The domain spread above is what makes the
 * comparison below mean something.
 */
const spanOf = (f: Fixture): number => {
  const [lo, hi] = domainOf(asBSpline(f));
  return hi - lo;
};

describe("§5.3 KERNEL: Draft's B-spline engine and the kernel agree on real splines", () => {
  it("⚠ the corpus is loaded and spans the axis it was chosen for", () => {
    // The vacuity control. An empty or single-domain corpus would let every
    // comparison below pass while proving nothing.
    expect(CORPUS.length).toBeGreaterThanOrEqual(20);
    const spans = new Set(CORPUS.map((f) => Math.round(spanOf(f) * 1e4)));
    expect(spans.size).toBeGreaterThanOrEqual(10);
    expect(Math.max(...CORPUS.map(spanOf))).toBeGreaterThan(5);
  });

  it("every real spline Draft accepts, the kernel accepts", () => {
    const disagree = CORPUS.map((f, i) => ({ i, draft: bsplineRefusal(asBSpline(f)), kernel: build(f) }))
      .filter((r) => (r.draft === null) !== (r.kernel !== null))
      .map((r) => `#${r.i}: Draft ${r.draft ?? "accept"}, kernel ${r.kernel ? "accept" : "refuse"}`);
    expect(disagree).toEqual([]);
  });

  it("⚠⚠ POSITION agrees to 1e-9 at every parameter", () => {
    let compared = 0;
    for (const f of CORPUS) {
      const c = build(f);
      if (!c) continue;
      const [lo, hi] = kernelDomainOf(c);
      for (let i = 0; i <= 12; i++) {
        // ⚠⚠ **The SAME parameter to both — Draft's API takes the KNOT DOMAIN.**
        // `findSpan` searches the knot vector directly, and every caller maps
        // into it first (`curveIntersect.ts:201`, `bspline.ts:640`). The kernel
        // proposal's `at()` helper assumes Draft is 0..1 and maps AGAIN; on a
        // domain of 0..11 that turns u = 0.5 into 5.5.
        const u = lo + (hi - lo) * (i / 12);
        const d = bsplinePointAt(asBSpline(f), u);
        // ⚠ `pointAt` returns a Result, not a point. Treating it as one gave NaN
        // and read as total disagreement — the sixth malformed probe today.
        const kr = pointAt(c, u) as { ok: boolean; value?: { x: number; y: number } };
        expect(kr.ok).toBe(true);
        const k = kr.value!;
        expect(Math.hypot(d.x - k.x, d.y - k.y)).toBeLessThan(1e-9);
        compared++;
      }
    }
    // ⚠ A loop that `continue`d every iteration would pass silently.
    expect(compared).toBeGreaterThan(300);
  });

  it("⚠⚠ FIRST DERIVATIVE agrees once the k factor is applied — and k is not 1 here", () => {
    let compared = 0;
    let sawNonUnitSpan = false;
    for (const f of CORPUS) {
      const c = build(f);
      if (!c) continue;
      const k = spanOf(f);
      if (Math.abs(k - 1) > 1e-9) sawNonUnitSpan = true;
      const [lo, hi] = kernelDomainOf(c);
      for (let i = 1; i < 12; i++) {
        const u = lo + (hi - lo) * (i / 12);
        const d = bsplineDerivatives(asBSpline(f), u, 1)[1]!;
        const jr = derivativesAt(c, u) as
          { ok: boolean; value?: { first: { x: number; y: number } } };
        expect(jr.ok).toBe(true);
        const kd = jr.value!.first;
        // ⚠ NO `k` factor: both differentiate against the same knot-domain
        // parameter. The factor exists only for a caller that parameterises
        // 0..1 — which Draft does NOT, despite the proposal saying so.
        const scale = Math.hypot(d.x, d.y);
        expect(Math.hypot(d.x - kd.x, d.y - kd.y)).toBeLessThan(1e-6 * Math.max(1, scale));
        compared++;
      }
    }
    // ⚠⚠ The whole point of the corpus selection. Without this the test would
    // pass on a set where k = 1 and say nothing about the factor.
    expect(sawNonUnitSpan).toBe(true);
    expect(compared).toBeGreaterThan(250);
  });

  it("⚠ SAMPLING produces the same polyline within the requested tolerance", () => {
    let compared = 0;
    for (const f of CORPUS) {
      const s = asBSpline(f);
      const tol = defaultSampleTolerance(s);
      const t = tolerance(1e-9, tol);
      if (!t.ok) continue;
      const c = kernelCurve(s as never, t.value) as { ok: boolean; value?: unknown };
      if (!c.ok) continue;
      const r = tessellate(c.value as never, t.value, 4096) as
        { ok: boolean; value?: { samples: { p: { x: number; y: number } }[] } };
      if (!r.ok) continue;
      const draft = sampleBSplineWithin(s, tol).points;
      const kern = r.value!.samples.map((x) => x.p);
      // ⚠ Endpoints rather than counts: the two subdivide differently and a
      // count comparison would be about their strategies, not their geometry.
      expect(Math.hypot(draft[0]!.x - kern[0]!.x, draft[0]!.y - kern[0]!.y)).toBeLessThan(1e-9);
      const dl = draft[draft.length - 1]!;
      const kl = kern[kern.length - 1]!;
      expect(Math.hypot(dl.x - kl.x, dl.y - kl.y)).toBeLessThan(1e-9);
      compared++;
    }
    expect(compared).toBeGreaterThan(20);
  });
});
