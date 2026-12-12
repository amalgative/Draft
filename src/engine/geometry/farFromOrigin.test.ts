import { describe, expect, it } from "vitest";
import { lineLine, lineCircle, circleCircle } from "./intersect";
import { bulgeToArc } from "./arc";
import { curveLength, stationAt, distanceAlongTo } from "./along";
import { makeLine, makeCircle, makeArc, type Entity } from "../scene/entity";

/**
 * ⚠⚠ **Geometry is TRANSLATION-EQUIVARIANT: `f(x + d)` must equal `f(x) + d`.**
 *
 * True in exact arithmetic and not automatic in doubles. Where a function
 * multiplies two ABSOLUTE coordinates together, the products grow as the square
 * of the offset while the answer stays the size of the shape — and a double's
 * sixteen digits are spent on the position before the shape is reached.
 *
 * That is not hypothetical here. On 2026-09-04 eight of Draft's area
 * accumulators failed exactly this way, including the two behind the AREA and
 * MASSPROP commands: a box of volume 8 measured 2.67e9, and a hatch loop's
 * winding sum reached exactly zero, leaving it with no direction at all.
 *
 * ⚠ **This file is the NEGATIVE half of that sweep, and a negative is only worth
 * having if the instrument can produce a positive.** Proved by planting the
 * defect: replacing `curveLength`'s span sum with the algebraically identical
 * `b.x^2 - 2a.x·b.x + a.x^2` form makes a 10-unit line measure **11.31** at an
 * offset of 1e9. The sweep catches it by three orders of magnitude, so the
 * agreement below is a measurement rather than an absence of one.
 *
 * ⚠ A drawing in millimetres on a state-plane grid reaches 1e9 without anything
 * unusual happening, so these offsets are ordinary rather than adversarial.
 */
const P = (x: number, y: number) => ({ x, y });

/** Offsets a real drawing occupies, up to a millimetre grid on a state plane. */
const OFFSETS = [0, 1e3, 1e6, 1e7, 1e8, 1e9] as const;

/**
 * ⚠ The tolerance is DERIVED, not chosen. At an offset `d` a double resolves
 * about `d · 2^-52`, so no function can do better than a few ulps of the
 * coordinates it was handed. Asserting an absolute `1e-9` here would fail for
 * reasons that belong to IEEE 754 rather than to this repository — and loosening
 * it until it passed would teach nothing.
 */
const slack = (d: number) => Math.max(1e-9, d * 1e-12);

/**
 * ⚠⚠ **`distanceAlongTo` is an APPROXIMATE search and its own error is ~2e-8 at
 * the ORIGIN.** Measured before this bound was written, not chosen to make a
 * failure go away:
 *
 * ```
 * offset 0     line 6.2e-9   circle 1.9e-8   arc 4.8e-9
 * offset 1e3   line 6.2e-9   circle 1.9e-8   arc 4.8e-9   <- identical
 * offset 1e6   line 6.2e-9   circle 1.9e-8   arc 4.8e-9   <- identical
 * offset 1e9   line 9.1e-8   circle 4.3e-8   arc 6.0e-8   <- coordinates now
 * ```
 *
 * Flat from 0 to 1e6 and only rising at 1e9, which is the signature of a fixed
 * epsilon rather than of cancellation. My first version of this file asserted
 * `slack(1e3) = 1e-9` against it and failed — **and the failure was about my
 * tolerance, not about the code.** An absolute bound here would fail for reasons
 * belonging to the function's own contract; loosening one until it passed would
 * have taught nothing and hidden the real bound.
 */
const SEARCH_EPS = 5e-8;

describe("§geometry primitives are translation-equivariant", () => {
  it.each(OFFSETS)("line/line, circle and arc intersections at offset %f", (d) => {
    const o = (p: { x: number; y: number }) => P(p.x + d, p.y + d);

    const base = lineLine(P(0, 0), P(10, 10), P(0, 10), P(10, 0));
    const far = lineLine(o(P(0, 0)), o(P(10, 10)), o(P(0, 10)), o(P(10, 0)));
    expect(base).not.toBeNull();
    expect(far).not.toBeNull();
    expect(far!.point.x - d).toBeCloseTo(base!.point.x, 6);
    expect(far!.t1).toBeCloseTo(base!.t1, 9);

    // ⚠ The COUNT first: losing a root is a different failure from moving one,
    // and a point-position check on an empty array passes vacuously.
    const bl = lineCircle(P(-10, 0), P(10, 0), P(0, 0), 5);
    const fl = lineCircle(o(P(-10, 0)), o(P(10, 0)), o(P(0, 0)), 5);
    expect(fl).toHaveLength(bl.length);
    expect(bl.length).toBe(2);
    for (let i = 0; i < bl.length; i++) {
      expect(Math.hypot(fl[i]!.point.x - d - bl[i]!.point.x, fl[i]!.point.y - d - bl[i]!.point.y))
        .toBeLessThan(slack(d));
    }

    const bc = circleCircle(P(0, 0), 5, P(6, 0), 5);
    const fc = circleCircle(o(P(0, 0)), 5, o(P(6, 0)), 5);
    expect(fc).toHaveLength(bc.length);
    expect(bc.length).toBe(2);
    for (let i = 0; i < bc.length; i++) {
      expect(Math.hypot(fc[i]!.point.x - d - bc[i]!.point.x, fc[i]!.point.y - d - bc[i]!.point.y))
        .toBeLessThan(slack(d));
    }

    const ba = bulgeToArc(P(0, 0), P(10, 0), 0.5);
    const fa = bulgeToArc(o(P(0, 0)), o(P(10, 0)), 0.5);
    expect(ba).not.toBeNull();
    expect(fa).not.toBeNull();
    expect(fa!.radius).toBeCloseTo(ba!.radius, 9);
    expect(Math.hypot(fa!.center.x - d - ba!.center.x, fa!.center.y - d - ba!.center.y))
      .toBeLessThan(slack(d));
  });

  it.each(OFFSETS)("curve length and stations at offset %f", (d) => {
    const t = (p: { x: number; y: number }) => P(p.x + d, p.y + d);
    const arc = (c: { x: number; y: number }) =>
      ({ center: c, radius: 5, startAngle: 0, endAngle: Math.PI / 2 });
    const mk = (shift: boolean): Entity[] => {
      const f = shift ? t : (p: { x: number; y: number }) => p;
      return [
        makeLine("l", f(P(0, 0)), f(P(10, 0)), "0"),
        makeCircle("c", f(P(0, 0)), 5, "0"),
        makeArc("a", arc(f(P(0, 0))), "0"),
      ];
    };
    const base = mk(false);
    const far = mk(true);

    for (let i = 0; i < base.length; i++) {
      const bl = curveLength(base[i]!);
      const fl = curveLength(far[i]!);
      // ⚠ Asserted non-null explicitly. `null` compared to `null` is "equal",
      // and a function that stopped answering would pass a bare comparison.
      expect(bl).not.toBeNull();
      expect(fl).not.toBeNull();
      expect(fl!).toBeCloseTo(bl!, 6);

      const bs = stationAt(base[i]!, bl! / 3);
      const fs = stationAt(far[i]!, fl! / 3);
      expect(bs).not.toBeNull();
      expect(fs).not.toBeNull();
      expect(Math.hypot(fs!.point.x - d - bs!.point.x, fs!.point.y - d - bs!.point.y))
        .toBeLessThan(slack(d));

      const bd = distanceAlongTo(base[i]!, bs!.point);
      const fd = distanceAlongTo(far[i]!, fs!.point);
      expect(bd).not.toBeNull();
      expect(fd).not.toBeNull();
      expect(Math.abs(fd! - bd!)).toBeLessThan(SEARCH_EPS + slack(d));
    }
  });
});
