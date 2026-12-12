import { describe, expect, it } from "vitest";
import { insetLoop, taperInset } from "./taper";
import type { Point } from "../geometry/vec";

/**
 * The offset under EXTRUDE's Taper (spec.md §16.11).
 *
 * The claim worth testing is the one the spec makes: a taper is an OFFSET, not a
 * scale. So the tests measure PERPENDICULAR distances between the original edge
 * and its image, which is the only thing the two constructions disagree about —
 * and they disagree about it on every shape but a circle.
 */

const closed = (...pts: [number, number][]): Point[] => {
  const loop = pts.map(([x, y]) => ({ x, y }));
  return [...loop, loop[0]];
};

/** Twice the signed area — positive CCW. */
const area2 = (loop: readonly Point[]) => {
  let sum = 0;
  for (let i = 0; i + 1 < loop.length; i++) {
    sum += loop[i].x * loop[i + 1].y - loop[i + 1].x * loop[i].y;
  }
  return sum;
};

const bounds = (loop: readonly Point[]) => ({
  minX: Math.min(...loop.map((q) => q.x)),
  maxX: Math.max(...loop.map((q) => q.x)),
  minY: Math.min(...loop.map((q) => q.y)),
  maxY: Math.max(...loop.map((q) => q.y)),
});

describe("insetLoop — a taper is an offset", () => {
  it("moves EVERY edge the same distance, which a scale does not", () => {
    // The whole reason this is not `scaleAbout`. A 20x4 rectangle scaled to fit
    // an inset of 1 on its long sides would pull its short sides in by 5 — so a
    // tapered opening would come out with different reveals on two sides of the
    // same hole. Deliberately a LONG thin rectangle, because on a square the two
    // constructions agree and the fixture would prove nothing.
    const rect = closed([0, 0], [20, 0], [20, 4], [0, 4]);
    const got = insetLoop(rect, 1)!;
    const b = bounds(got);
    expect(b.minX).toBeCloseTo(1, 9);
    expect(b.maxX).toBeCloseTo(19, 9);
    expect(b.minY).toBeCloseTo(1, 9);
    expect(b.maxY).toBeCloseTo(3, 9);
    // A scale about the centre that took the long sides in by 1 would have taken
    // the short ones in by 5, leaving a width of 4 rather than 18.
    expect(b.maxX - b.minX).toBeCloseTo(18, 9);
  });

  it("MITRES a corner, so the inset holds along both edges", () => {
    // At a 90° corner the mitred vertex sits at (d, d) — further from the
    // original vertex than d, which is exactly what keeps the perpendicular
    // distance to each edge equal to d.
    const sq = closed([0, 0], [10, 0], [10, 10], [0, 10]);
    const got = insetLoop(sq, 2)!;
    expect(got[0].x).toBeCloseTo(2, 9);
    expect(got[0].y).toBeCloseTo(2, 9);
  });

  it("GROWS on a negative distance", () => {
    // §16.11: "or, negative, grows". A flared column is as real as a tapered one.
    const b = bounds(insetLoop(closed([0, 0], [10, 0], [10, 10], [0, 10]), -3)!);
    expect(b.minX).toBeCloseTo(-3, 9);
    expect(b.maxX).toBeCloseTo(13, 9);
  });

  it("keeps the winding it was given", () => {
    const sq = closed([0, 0], [10, 0], [10, 10], [0, 10]);
    expect(area2(insetLoop(sq, 2)!)).toBeGreaterThan(0);
    // A CLOCKWISE loop tapers inward too, rather than exploding outward. The
    // direction of "in" is taken from the loop instead of assumed, which is what
    // makes that true.
    const cw = [...sq].reverse();
    const got = insetLoop(cw, 2)!;
    expect(area2(got)).toBeLessThan(0);
    expect(bounds(got).minX).toBeCloseTo(2, 9);
  });

  it("handles a CONCAVE outline — the L that a scale gets wrong", () => {
    // Every edge in by 1, including the two that face into the notch, which move
    // the other way in world terms. A scale cannot express this at all.
    const ell = closed([0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]);
    const got = insetLoop(ell, 1)!;
    const b = bounds(got);
    expect(b.minX).toBeCloseTo(1, 9);
    expect(b.maxX).toBeCloseTo(9, 9);
    // The reflex corner moves OUT of the notch, to (3, 3): both of its edges
    // came in by 1 and they meet on the inside of the turn.
    const reflex = got.find((q) => Math.abs(q.x - 3) < 1e-6 && Math.abs(q.y - 3) < 1e-6);
    expect(reflex).toBeDefined();
  });
});

describe("when a taper is refused (spec.md §16.11)", () => {
  it("refuses an inset that CLOSES the section", () => {
    // "A taper steep enough to close the section before the full height is
    // reached is rejected with the reason." A 10x10 square has nothing left at 5.
    expect(insetLoop(closed([0, 0], [10, 0], [10, 10], [0, 10]), 5)).toBeNull();
    expect(insetLoop(closed([0, 0], [10, 0], [10, 10], [0, 10]), 8)).toBeNull();
  });

  it("refuses at the exact point of closure, not one step past it", () => {
    // A 4-wide slot closes at exactly 2. Accepting it would hand the extrusion a
    // top face of zero area — a body whose faces are real and whose volume is
    // not, which §16.10's "a degenerate solid is not a solid" already refuses
    // elsewhere.
    expect(insetLoop(closed([0, 0], [20, 0], [20, 4], [0, 4]), 2)).toBeNull();
    expect(insetLoop(closed([0, 0], [20, 0], [20, 4], [0, 4]), 1.99)).not.toBeNull();
  });

  it("refuses a TRIANGLE past its incircle", () => {
    // A shape whose closure is not at half its width: this right triangle's
    // incircle has radius (3 + 4 − 5)/2 = 1, so it survives 0.9 and not 1.1.
    const tri = closed([0, 0], [4, 0], [0, 3]);
    expect(insetLoop(tri, 0.9)).not.toBeNull();
    expect(insetLoop(tri, 1.1)).toBeNull();
  });

  it("refuses when a NOTCH closes across the shape, not only when the whole does", () => {
    // The case a bounds check or an area check cannot catch: the outline is 20 by
    // 10 and plenty wide overall, but the NECK under the notch is only 4 thick,
    // so an inset of 2.5 takes 5 out of it and the two sides pass through each
    // other. The offset polygon then crosses itself — a body with an inside and
    // an outside that swap over halfway along — while its bounds and its area
    // both still look perfectly reasonable.
    const dumbbell = closed(
      [0, 0],
      [20, 0],
      [20, 10],
      [12, 10],
      [12, 4],
      [8, 4],
      [8, 10],
      [0, 10],
    );
    expect(insetLoop(dumbbell, 1)).not.toBeNull();
    expect(insetLoop(dumbbell, 2.5)).toBeNull();
  });

  it("refuses an outline with a zero-width SPIKE", () => {
    // A sliver that runs out and back along the same line: the two edges at its
    // tip are exact reversals, so there is no miter between them — no
    // intersection to find, and no interior to offset. Drawable (a polyline that
    // doubles back is valid geometry) and so worth refusing rather than
    // dividing by a cross product of zero.
    const spike = closed([0, 0], [10, 0], [10, 10], [5, 10], [5, 15], [5, 10], [0, 10]);
    expect(insetLoop(spike, 1)).toBeNull();
  });

  it("takes a zero inset as no change at all", () => {
    const sq = closed([0, 0], [10, 0], [10, 10], [0, 10]);
    expect(insetLoop(sq, 0)).toEqual(sq);
  });
});

describe("taperInset", () => {
  it("is height times the tangent of the angle", () => {
    expect(taperInset(10, Math.PI / 4)).toBeCloseTo(10, 9);
    expect(taperInset(10, 0)).toBeCloseTo(0, 12);
  });

  it("uses the MAGNITUDE of the height, so a downward extrusion tapers too", () => {
    // The angle is measured from the vertical either way. A signed height would
    // make a downward extrusion FLARE for a positive taper, which is not what a
    // drafter asking for a draft angle means.
    expect(taperInset(-10, Math.PI / 4)).toBeCloseTo(10, 9);
  });

  it("grows on a negative angle", () => {
    expect(taperInset(10, -Math.PI / 4)).toBeCloseTo(-10, 9);
  });
});
