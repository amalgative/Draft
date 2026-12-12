import { describe, expect, it } from "vitest";
import { MAX_SKETCH_VERTICES, SketchTrail, decimate } from "./sketchTrail";
import { dist, pt } from "./vec";

/**
 * §5.15's freehand trail — the two rules SKETCH actually decides.
 *
 * Driven here rather than through the command, because both are arithmetic on a
 * stream of positions and neither needs a session to be wrong.
 */

/** Feed a straight run of positions `step` apart, and report what stuck. */
function walk(trail: SketchTrail, step: number, count: number, from = pt(0, 0)) {
  let accepted = 0;
  for (let i = 1; i <= count; i++) {
    if (trail.push(pt(from.x + i * step, from.y))) accepted++;
  }
  return accepted;
}

describe("§5.15 the trail samples by DISTANCE, not by how often it is asked", () => {
  it("ignores movement inside the increment however many samples arrive", () => {
    const trail = new SketchTrail(10, pt(0, 0));
    // Ninety samples covering nine units — a slow hand. None reaches 10.
    const accepted = walk(trail, 0.1, 90);
    expect(accepted).toBe(0);
    expect(trail.points).toHaveLength(1);
  });

  it("records the same vertices for a slow hand and a fast one", () => {
    const slow = new SketchTrail(5, pt(0, 0));
    const fast = new SketchTrail(5, pt(0, 0));
    // The SAME 50-unit run, sampled 100 times and 10 times.
    walk(slow, 0.5, 100);
    walk(fast, 5, 10);
    expect(slow.points.map((p) => p.x)).toEqual(fast.points.map((p) => p.x));
  });

  it("measures from the last VERTEX, so a wander that returns records nothing", () => {
    const trail = new SketchTrail(10, pt(0, 0));
    // Out to 9, back to 0, out to 9 again: never 10 from the vertex at origin.
    for (const x of [3, 6, 9, 6, 3, 0, 3, 6, 9]) trail.push(pt(x, 0));
    expect(trail.points).toHaveLength(1);
    // ...and the moment it does reach 10, it lands.
    expect(trail.push(pt(10, 0))).toBe(true);
  });

  it("keeps consecutive vertices at least an increment apart", () => {
    const trail = new SketchTrail(4, pt(0, 0));
    walk(trail, 1.3, 60);
    const gaps = trail.points.slice(1).map((p, i) => dist(trail.points[i], p));
    for (const g of gaps) expect(g).toBeGreaterThanOrEqual(4);
  });
});

describe("§5.15 decimate halves a chain and keeps its ends", () => {
  it("returns a chain sampled at twice the spacing", () => {
    const chain = Array.from({ length: 21 }, (_, i) => pt(i, 0));
    const out = decimate(chain);
    expect(out.map((p) => p.x)).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20]);
  });

  it("⚠ keeps the LAST point even when the count is even", () => {
    // Keeping even indices alone drops it here, and a trail whose end jumps
    // backwards under the cursor reads as the command losing the hand.
    const chain = Array.from({ length: 6 }, (_, i) => pt(i, 0));
    const out = decimate(chain);
    expect(out[out.length - 1]).toEqual(pt(5, 0));
    expect(out.map((p) => p.x)).toEqual([0, 2, 4, 5]);
  });

  it("leaves a chain too short to thin alone", () => {
    expect(decimate([pt(0, 0), pt(1, 0)]).map((p) => p.x)).toEqual([0, 1]);
  });

  it("copies rather than aliasing the input", () => {
    const chain = [pt(0, 0), pt(1, 0), pt(2, 0)];
    const out = decimate(chain);
    out[0].x = 99;
    expect(chain[0].x).toBe(0);
  });
});

describe("§5.15 a cap that did not come from the command", () => {
  /**
   * `SKETCHMAX` bounds what it accepts, but `settings.json` is a file a drafter
   * can edit by hand — so the cap also arrives unvalidated. A surviving mutant
   * found that nothing tested the floor.
   */
  it("⚠⚠ a cap of 1 still keeps THREE points, not two", () => {
    /**
     * ⚠ The assertion is `>= 3` and the number is the whole point. Unfloored,
     * a cap of 1 leaves a trail of TWO points — a single segment — however long
     * the stroke was, because it thins down to the pair on every push. Three is
     * the shortest thing `decimate` will not reduce, so it is the floor.
     *
     * ⚠ An earlier version of this test asserted `> 1`, which BOTH the floored
     * and the unfloored code satisfy. It read like cover and was none.
     */
    const trail = new SketchTrail(1, pt(0, 0), 1);
    for (let i = 1; i <= 40; i++) trail.push(pt(i, 0));
    expect(trail.points.length).toBeGreaterThanOrEqual(3);
  });

  it("⚠ a cap of 2 is floored the same way", () => {
    const trail = new SketchTrail(1, pt(0, 0), 2);
    for (let i = 1; i <= 20; i++) trail.push(pt(i, 0));
    expect(trail.points.length).toBeGreaterThanOrEqual(3);
  });

  /**
   * ⚠⚠ **`Math.floor` in the constructor is an EQUIVALENT mutant, recorded so
   * the next reader does not take the survivor for missing cover.**
   *
   * The cap is only ever read as `this.pts.length > this.cap`, and a length is
   * a whole number — so `> 10.7` and `> 10` both first fire at 11. Removing the
   * `Math.floor` changes no behaviour that any test could observe. It stays
   * because it states what the field MEANS, and because the day that comparison
   * becomes `>=` it stops being equivalent.
   */
  it("takes the cap it is GIVEN rather than the default, fraction or not", () => {
    const whole = new SketchTrail(1, pt(0, 0), 10);
    const fractional = new SketchTrail(1, pt(0, 0), 10.7);
    for (let i = 1; i <= 60; i++) {
      whole.push(pt(i, 0));
      fractional.push(pt(i, 0));
    }
    expect(whole.points.length).toBeLessThanOrEqual(10);
    // Equal, which is the equivalence above made visible rather than assumed.
    expect(fractional.points.length).toBe(whole.points.length);
  });

  it("takes the cap it is GIVEN, not the default", () => {
    const trail = new SketchTrail(1, pt(0, 0), 20);
    for (let i = 1; i <= 200; i++) trail.push(pt(i, 0));
    expect(trail.points.length).toBeLessThanOrEqual(20);
  });
});

describe("§5.15 the vertex budget COARSENS rather than stopping the pen", () => {
  it("never exceeds the cap however long the stroke runs", () => {
    const trail = new SketchTrail(1, pt(0, 0));
    walk(trail, 1, MAX_SKETCH_VERTICES * 5);
    expect(trail.points.length).toBeLessThanOrEqual(MAX_SKETCH_VERTICES);
    // ⚠ And it is still RECORDING at the end — the pen was never stopped.
    const before = trail.points.length;
    trail.push(pt(1e6, 0));
    expect(trail.points.length).toBe(before + 1);
  });

  it("doubles the increment when it thins, and says so", () => {
    const trail = new SketchTrail(1, pt(0, 0));
    expect(trail.coarsened).toBe(false);
    expect(trail.increment).toBe(1);
    walk(trail, 1, MAX_SKETCH_VERTICES + 5);
    expect(trail.coarsened).toBe(true);
    expect(trail.increment).toBe(2);
  });

  it("⚠ a stroke inside the budget is NOT reported as coarsened", () => {
    // The flag drives an echo. One that fired on every stroke would say nothing.
    const trail = new SketchTrail(1, pt(0, 0));
    walk(trail, 1, MAX_SKETCH_VERTICES - 10);
    expect(trail.coarsened).toBe(false);
    expect(trail.increment).toBe(1);
  });

  it("⚠⚠ the thinned trail is the chain the DOUBLED increment would have made", () => {
    // The whole argument for coarsening instead of refusing. A run sampled every
    // 1 that overflows and halves must match a run sampled every 2 from the
    // start — otherwise the drafter is left with a degraded line rather than a
    // coarser one.
    const overflowed = new SketchTrail(1, pt(0, 0));
    walk(overflowed, 1, MAX_SKETCH_VERTICES + 1);
    const direct = new SketchTrail(2, pt(0, 0));
    walk(direct, 1, MAX_SKETCH_VERTICES + 1);

    const a = overflowed.points.map((p) => p.x);
    const b = direct.points.map((p) => p.x);
    // Compare over the span both cover; the overflowed one thinned at the cap.
    expect(a.slice(0, 40)).toEqual(b.slice(0, 40));
  });

  it("coarsens repeatedly for a stroke that keeps going", () => {
    const trail = new SketchTrail(1, pt(0, 0));
    walk(trail, 1, MAX_SKETCH_VERTICES * 4);
    expect(trail.increment).toBeGreaterThanOrEqual(4);
    expect(trail.points.length).toBeLessThanOrEqual(MAX_SKETCH_VERTICES);
  });
});
