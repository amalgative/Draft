import { describe, expect, it } from "vitest";
import { bsplinePointAt, bsplineRefusal, type BSpline } from "./bspline";

/**
 * §5.8 refuses a curve whose numbers are not numbers.
 *
 * ⚠⚠ **Before this, four malformed curves were ACCEPTED and evaluated:**
 *
 * | input | `bsplinePointAt(0.5)` was |
 * |---|---|
 * | infinite END knots | **(0, 0)** — a point at the origin |
 * | infinite trailing knot | **(0.75, 0.75)** — entirely plausible |
 * | `-Infinity` leading knots | NaN |
 * | NaN or infinite control | NaN |
 *
 * The first two are the dangerous ones. A NaN announces itself wherever it
 * lands; **a point at the origin draws, snaps, exports, and nothing downstream
 * disagrees** — and (0.75, 0.75) is worse still, because it looks like an
 * answer. `bsplineRefusal` had checked finiteness of WEIGHTS since it was
 * written, and never of knots or controls.
 *
 * ⚠ Reported by the geometry-kernel session, which ran twelve adversarial inputs
 * through both implementations side by side; ten refused identically. Draft's
 * guards are not weak — this is an absence of one check in the one dimension a
 * mutation gate had forced them to be paranoid about.
 *
 * ⚠⚠ **My first attempt to reproduce it FAILED, and the fixture was at fault.**
 * I put the infinity at a middle knot, where it breaks the non-decreasing test,
 * and a different guard caught it — so I nearly reported their finding as not
 * reproducing. The infinity has to sit where monotonicity still holds. A fixture
 * that cannot ask the question answers a different one, confidently.
 */
const SANE = [
  { x: 0, y: 0 },
  { x: 1, y: 1 },
  { x: 2, y: 0 },
];
const curve = (knots: number[], controls = SANE): BSpline =>
  ({ degree: 2, knots, controls }) as BSpline;

describe("§5.8 non-finite numbers are refused, not evaluated", () => {
  const bad: [string, BSpline][] = [
    // ⚠ Placed where the non-decreasing test still passes. At a middle knot a
    // different guard catches it and this case proves nothing.
    ["an infinite trailing knot", curve([0, 0, 0, 1, Infinity, Infinity])],
    ["infinite end knots", curve([0, 0, 0, Infinity, Infinity, Infinity])],
    ["negative-infinite leading knots", curve([-Infinity, -Infinity, -Infinity, 1, 1, 1])],
    ["a NaN knot", curve([0, 0, 0, NaN, 1, 1])],
    ["a NaN control x", curve([0, 0, 0, 1, 1, 1], [{ x: NaN, y: 0 }, ...SANE.slice(1)])],
    ["a NaN control y", curve([0, 0, 0, 1, 1, 1], [{ x: 0, y: NaN }, ...SANE.slice(1)])],
    ["an infinite control", curve([0, 0, 0, 1, 1, 1], [{ x: Infinity, y: 0 }, ...SANE.slice(1)])],
  ];

  it.each(bad)("refuses %s", (_name, s) => {
    expect(bsplineRefusal(s)).not.toBeNull();
  });

  it("⚠⚠ and the refusals are what stands between a file and a point at the origin", () => {
    // Asserted through the CONSEQUENCE rather than the guard: if any of these
    // is ever accepted again, this says what it produces rather than only that
    // a string went missing.
    for (const [name, s] of bad) {
      if (bsplineRefusal(s) !== null) continue;
      const p = bsplinePointAt(s, 0.5);
      expect.fail(`${name} was accepted and evaluated to (${p.x}, ${p.y})`);
    }
  });

  it("⚠ a valid curve is untouched — the guard is not simply refusing everything", () => {
    const good = curve([0, 0, 0, 1, 1, 1]);
    expect(bsplineRefusal(good)).toBeNull();
    const p = bsplinePointAt(good, 0.5);
    expect(p.x).toBeCloseTo(1, 12);
    expect(p.y).toBeCloseTo(0.5, 12);
  });

  it("⚠ a NaN knot is caught by FINITENESS, not by the ordering test", () => {
    // A NaN passes a non-decreasing check by being false in both directions, so
    // ordering can never catch it — which is why finiteness runs first.
    const nan = curve([0, 0, 0, NaN, 1, 1]);
    expect(bsplineRefusal(nan)).toContain("finite");
  });
});
