import { describe, expect, it } from "vitest";
import { coneAngles, filletLimit, tangentDistance } from "./filletLimit";
import type { SolidPrimitive } from "../scene/solid";

/**
 * §16.13's fillet radius limit, which Draft computes rather than asking a kernel.
 *
 * ⚠⚠ **Asserted as PROPERTIES, not as numbers this code produced.** Recording
 * `max` for a cone and checking it comes back is a test against itself: it would
 * pass on any formula, including the wrong one it was written from. What is
 * checked instead is what a limit MEANS — at the limit the binding constraint is
 * exactly tight, and a hair above it the fillet does not fit.
 *
 * The one exception is the right-angle cases, where an independent closed form
 * exists (`min/2` for a box) and is worth pinning precisely because the naive
 * rule is right there and wrong elsewhere.
 */
const box = (length: number, width: number, height: number): SolidPrimitive =>
  ({ kind: "box", length, width, height }) as SolidPrimitive;
const cyl = (radius: number, height: number): SolidPrimitive =>
  ({ kind: "cylinder", radius, height }) as SolidPrimitive;
const cone = (radius: number, topRadius: number, height: number): SolidPrimitive =>
  ({ kind: "cone", radius, topRadius, height }) as SolidPrimitive;

const max = (p: SolidPrimitive): number => {
  const r = filletLimit(p);
  if (r.kind !== "limit") throw new Error(`expected a limit, got ${r.kind}`);
  return r.max;
};

describe("§16.13 where every edge is a right angle", () => {
  it("a box is half its shortest dimension — the one case the naive rule owns", () => {
    expect(max(box(20, 30, 40))).toBeCloseTo(10, 12);
    expect(max(box(40, 30, 20))).toBeCloseTo(10, 12);
    expect(max(box(7, 7, 7))).toBeCloseTo(3.5, 12);
  });

  it("⚠ a cylinder is bound by its RADIUS when that is tighter than half its height", () => {
    // The naive "half the shortest dimension" gives 10 for this and is wrong:
    // a rim fillet eats into the plan as well as the elevation.
    expect(max(cyl(5, 20))).toBeCloseTo(5, 12);
    // And by the height when THAT is tighter.
    expect(max(cyl(50, 20))).toBeCloseTo(10, 12);
  });

  it("⚠⚠ refuses the radius the reference kernel accepted: r=11 on a prism 20 tall", () => {
    // The kernel session found `BRepFilletAPI` reporting IsDone() and a volume
    // of 17740.09 for a fillet that cannot exist — both rims need 11 of the 20.
    // Draft answers this from the geometry, so it does not matter what a library
    // says: 9.9 fits, 10 is the boundary, 11 does not.
    const limit = max(box(100, 100, 20));
    expect(limit).toBeCloseTo(10, 12);
    expect(11).toBeGreaterThan(limit);
    expect(9.9).toBeLessThan(limit);
  });
});

describe("§16.13 where the faces are OBLIQUE, and the naive rule breaks", () => {
  it("the tangent distance is r only at 90 degrees", () => {
    // The identity the whole limit rests on. At a right angle t = r, which is
    // why every box and cylinder fixture is blind to the distinction.
    expect(tangentDistance(1, Math.PI / 2)).toBeCloseTo(1, 15);
    // Obtuse consumes LESS face per unit radius, acute consumes more.
    expect(tangentDistance(1, (2 * Math.PI) / 3)).toBeLessThan(1);
    expect(tangentDistance(1, Math.PI / 3)).toBeGreaterThan(1);
  });

  it("⚠⚠ the base angle comes from the CROSS-SECTION, not from a remembered sign", () => {
    /**
     * This asserted `base = PI/2 + alpha`, which is what `coneAngles` computed —
     * a test written from the same derivation as the code, agreeing with it and
     * with nothing else. It was the SUPPLEMENT of the true angle, so `tan` of
     * half each are reciprocals and Draft's limit came out 16.18 where the
     * reference kernel brackets 6.18.
     *
     * Derived here instead: at the base rim one edge runs along the base toward
     * the axis, direction (-1, 0), and the other up the slant, (r1 - r0, h)
     * normalised. The angle between them is the interior angle, by construction.
     */
    for (const [r0, r1, h] of [
      [10, 0, 20],
      [10, 2, 20],
      [10, 10, 20],
      [2, 10, 20],
    ] as const) {
      const n = Math.hypot(r1 - r0, h);
      const fromSection = Math.acos(-((r1 - r0) / n));
      expect(coneAngles(r0, r1, h).base).toBeCloseTo(fromSection, 12);
    }
    // ⚠ A cylinder cannot tell the two signs apart — both give a right angle at
    // alpha = 0, which is why every cylinder-like fixture was blind to this.
    expect(coneAngles(10, 10, 20).base).toBeCloseTo(Math.PI / 2, 15);
    expect(coneAngles(10, 10, 20).top).toBeCloseTo(Math.PI / 2, 15);
  });

  it("⚠⚠ and the limit matches the reference kernel's measured bracket — a THIRD party", () => {
    /**
     * Draft's limit came from a derivation, the geometry kernel's from a fit
     * check. Both were closed forms, both tested, both right-looking from their
     * own side. Two derivations agreeing would have been evidence; **two
     * disagreeing needed something that actually builds the solid.**
     *
     * The kernel session bracketed `BRepFilletAPI_MakeFillet` — it builds below
     * the limit and throws above it — and these are its measured values. Pinned
     * against the reference kernel rather than against the geometry kernel's own
     * number, which would be the same reading twice.
     */
    const refkernel: [number, number, number, number][] = [
      [10, 0, 20, 6.18034],
      [10, 2, 20, 2.954066],
    ];
    for (const [r0, r1, h, want] of refkernel) {
      expect(max(cone(r0, r1, h))).toBeCloseTo(want, 5);
    }
  });

  it("⚠⚠ AT the limit some constraint is exactly tight, and none is violated", () => {
    /**
     * The defining property. Checked over a range of shapes rather than one, so
     * a formula right for a single taper cannot pass.
     *
     * ⚠⚠ **This test SURVIVED the angle sign being wrong, and it is worth being
     * precise about why.** It expresses the property in terms of `coneAngles` —
     * the function under test — so it is self-consistent under either sign: flip
     * the sign and both the limit and the slack move together, and the tightness
     * still comes out exact. "Assert properties, not the numbers this code
     * produced" was the rule it was written under, and the rule was followed;
     * the property was simply *expressed in the vocabulary of the thing that was
     * wrong*. A property test is only as independent as its terms.
     *
     * The two tests above it are the ones with outside footing: one derives the
     * angle from the cross-section, one pins the limit to the reference kernel's
     * bracket.
     */
    for (const [r0, r1, h] of [
      [10, 2, 20],
      [2, 10, 20],
      [10, 0, 20],
      [10, 9, 3],
      [1, 0.5, 40],
    ] as const) {
      const p = cone(r0, r1, h);
      const r = max(p);
      const { base, top } = coneAngles(r0, r1, h);
      const slant = Math.hypot(r0 - r1, h);
      const apex = !(r1 > 0);

      const tb = tangentDistance(r, base);
      const tt = apex ? 0 : tangentDistance(r, top);

      const slack = [
        slant - (tb + tt), // both rim fillets along the slant
        r0 - tb, // the base fillet within the base disc
        apex ? Infinity : r1 - tt, // and the top within its own
      ];
      // Nothing violated: every constraint has non-negative slack at the limit.
      for (const s of slack) expect(s).toBeGreaterThan(-1e-9);
      // And at least one is tight — otherwise the limit is not the limit.
      expect(Math.min(...slack.filter((s) => Number.isFinite(s)))).toBeCloseTo(0, 9);
    }
  });

  it("⚠ a hair above the limit, a constraint is genuinely violated", () => {
    // Without this, a limit of zero would satisfy the test above.
    const p = cone(10, 2, 20);
    const r = max(p) * 1.01;
    const { base, top } = coneAngles(10, 2, 20);
    const slack = Math.min(
      Math.hypot(8, 20) - (tangentDistance(r, base) + tangentDistance(r, top)),
      10 - tangentDistance(r, base),
      2 - tangentDistance(r, top),
    );
    expect(slack).toBeLessThan(0);
  });

  it("⚠ an apex is not a rim — a true cone gets the whole slant", () => {
    // Treating the apex as a second rim would halve the available slant for a
    // fillet that is not there. A cone and a frustum with a tiny top must not
    // be wildly different, but the cone must be the LARGER of the two.
    expect(max(cone(10, 0, 20))).toBeGreaterThan(max(cone(10, 0.5, 20)));
  });
});

describe("§16.13 what it declines to answer", () => {
  it("⚠ a sphere gets `unknown`, not a number", () => {
    // Not a refusal and not zero: the caller refuses these on KIND before a
    // radius is asked for, and a number here would only be something to quote.
    expect(filletLimit({ kind: "sphere", radius: 5 } as SolidPrimitive).kind).toBe("unknown");
    expect(filletLimit({ kind: "torus" } as SolidPrimitive).kind).toBe("unknown");
  });

  it("⚠⚠ an INFINITE dimension is degenerate too — the other costume of one fault", () => {
    /**
     * A NaN already landed on `degenerate`, by accident: `!(NaN > 0)` is true and
     * every kind tests its dimensions that way. **Infinity passes `> 0`**, so a
     * box of infinite height came back `{ kind: "limit", max: 10 }` —
     * `Math.min(20, 20, Infinity) / 2` — a confident number for a solid that
     * cannot exist, and one FILLET quotes to the drafter when refusing a radius
     * as too large.
     *
     * ⚠ Infinity compares as ORDERED so a range check may or may not catch it;
     * NaN loses every comparison so `> 0` catches it by accident. **A check
     * written for one costume catches half the fault.** The geometry-kernel
     * session found the reference kernel doing this in both directions at once — its area
     * path lets NaN through and stops Infinity, its fillet path stops NaN and returns
     * 672.175693797 for a cylinder of infinite height.
     */
    expect(filletLimit(box(20, 20, Infinity)).kind).toBe("degenerate");
    expect(filletLimit(box(Infinity, 20, 20)).kind).toBe("degenerate");
    expect(filletLimit(cyl(Infinity, 40)).kind).toBe("degenerate");
    expect(filletLimit(cyl(10, Infinity)).kind).toBe("degenerate");
    expect(filletLimit(cone(10, 2, Infinity)).kind).toBe("degenerate");
    // ⚠ Both costumes give the SAME answer, which is the point of guarding the
    // fault rather than either symptom.
    expect(filletLimit(box(20, 20, NaN)).kind).toBe("degenerate");
    expect(filletLimit(cyl(NaN, 40)).kind).toBe("degenerate");
    // And an ordinary solid is untouched.
    expect(filletLimit(box(20, 30, 40)).kind).toBe("limit");
  });

  it("⚠ a degenerate solid is distinguished from a tight one", () => {
    // Zero height is not "a very small limit" — there is no edge at all, and a
    // caller that read it as a number would offer a fillet of 0.
    expect(filletLimit(box(10, 10, 0)).kind).toBe("degenerate");
    expect(filletLimit(cyl(0, 10)).kind).toBe("degenerate");
  });
});
