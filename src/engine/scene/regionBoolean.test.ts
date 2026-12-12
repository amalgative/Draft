import { describe, expect, it } from "vitest";
import { evaluateRegionBoolean, type RegionLoops } from "./regionBoolean";
import type { PolyVertex } from "./entity";

/**
 * ⚠⚠ **Asserted against areas computed by hand**, as `regionArea.test.ts` is and
 * for the same reason: the result is measured with Draft's own polygon area, not
 * with the kernel's — so the oracle is not the instrument under test.
 *
 * That distinction is not academic here. A "union returns zero area" report I
 * sent the kernel session was `loopArea` failing on a correct loop: I measured a
 * broken instrument with itself and attributed the result to the subject.
 */
const sq = (n: number, ox = 0, oy = 0): PolyVertex[] => [
  { x: ox, y: oy, bulge: 0 },
  { x: ox + n, y: oy, bulge: 0 },
  { x: ox + n, y: oy + n, bulge: 0 },
  { x: ox, y: oy + n, bulge: 0 },
];

/** Draft's own shoelace, localised — deliberately NOT the kernel's `loopArea`. */
const shoelace = (loop: readonly PolyVertex[]): number => {
  if (loop.length < 3) return 0;
  const o = loop[0]!;
  let twice = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!;
    const b = loop[(i + 1) % loop.length]!;
    twice += (a.x - o.x) * (b.y - o.y) - (b.x - o.x) * (a.y - o.y);
  }
  return Math.abs(twice) / 2;
};

/** Net area of a region: outer loop minus its holes. */
const netArea = (loops: PolyVertex[][]): number =>
  loops.reduce((n, l, i) => n + (i === 0 ? shoelace(l) : -shoelace(l)), 0);

const total = (regions: readonly PolyVertex[][][]): number =>
  regions.reduce((n, r) => n + netArea(r), 0);

const run = (op: "union" | "subtract" | "intersect", ops: RegionLoops[], targets = 1) => {
  const r = evaluateRegionBoolean(op, ops, targets);
  if (!r.ok) throw new Error(`refused: ${r.refusal.key}`);
  // ⚠ A no-op is thrown rather than returned, so a test asking for regions
  // cannot silently receive "nothing happened" and read it as an empty
  // result. The no-op cases assert on `evaluateRegionBoolean` directly.
  if ("noop" in r) throw new Error("expected a result, got a no-op");
  return r;
};

describe("§5.14 region booleans", () => {
  it("UNION of two squares overlapping in a quarter is 2n^2 - (n/2)^2", () => {
    const r = run("union", [[sq(10)], [sq(10, 5, 5)]]);
    expect(r.regions).toHaveLength(1);
    expect(total(r.regions)).toBeCloseTo(175, 6);
  });

  it("INTERSECT of the same pair is the overlap alone", () => {
    const r = run("intersect", [[sq(10)], [sq(10, 5, 5)]]);
    expect(total(r.regions)).toBeCloseTo(25, 6);
  });

  it("SUBTRACT removes the overlap from the first", () => {
    const r = run("subtract", [[sq(10)], [sq(10, 5, 5)]]);
    expect(total(r.regions)).toBeCloseTo(75, 6);
  });

  it("⚠⚠ ONE ENTITY IS ONE CONNECTED AREA — disjoint shapes union to TWO regions", () => {
    // §5.14: "the drafter can select and move them independently, which is what
    // they would expect of two separate things."
    const r = run("union", [[sq(10)], [sq(10, 100, 100)]]);
    expect(r.regions).toHaveLength(2);
    expect(total(r.regions)).toBeCloseTo(200, 6);
  });

  it("⚠⚠ disjoint shapes INTERSECT to a NO-OP, and both are left alone", () => {
    /**
     * ⚠ **This asserted an empty RESULT until 2026-09-04**, and the command then
     * erased both regions and reported that nothing was left. The test was right
     * that it is not a refusal — the input is perfectly valid — but wrong that
     * the answer is an empty region.
     *
     * §16.12 already ruled on it for solids, and the argument is not about
     * dimension: *"report the no-op and leave the operands untouched, rather than
     * consuming them into a result identical to one of them — which the drafter
     * would then have to undo to escape."* Destroying two objects the drafter can
     * see, to express an empty intersection, is the worse of the two trades. The
     * solid half of these very commands already behaved this way, so INTERSECT
     * meant two different things depending on what was selected.
     */
    const r = evaluateRegionBoolean("intersect", [[sq(10)], [sq(10, 100, 100)]]);
    expect(r.ok).toBe(true);
    expect(r).toEqual({ ok: true, noop: true });
  });

  it("⚠⚠ the no-op tolerance is RELATIVE — an absolute one has a unit it never said", () => {
    /**
     * Draft stores unitless drawing units, so what an absolute `1e-6` means
     * physically depends entirely on `$INSUNITS`. In a millimetre drawing it is a
     * millionth of a millimetre; in a METRE drawing it is a square millimetre.
     *
     * Measured before the fix: subtracting half of a 0.001-unit square — an area
     * of 5e-7 — came back as a NO-OP, so the drafter was told the two regions did
     * not overlap when they plainly did.
     *
     * ⚠ The constant was absolute because it had been matched to `boolean.ts`\u0027s
     * `SAME_VOLUME`, so that a region and a solid would agree about what
     * "unchanged" means. They agreed, and both were wrong the same way.
     * Consistency with a defect is not a justification.
     *
     * ⚠⚠ Found by a geometry-kernel report about STEP units — *a number is only
     * meaningful with its frame, and the frame is the part that goes unsaid* —
     * run against Draft rather than agreed with.
     */
    for (const size of [100, 1, 0.01, 0.001, 0.0001]) {
      const r = evaluateRegionBoolean("subtract", [[sq(size)], [sq(size, size / 2)]]);
      expect(r.ok, `at ${size}`).toBe(true);
      // A real removal of half the square, at every scale.
      expect("noop" in r, `${size} reported as a no-op`).toBe(false);
      if (r.ok && !("noop" in r)) {
        expect(total(r.regions), `at ${size}`).toBeCloseTo((size * size) / 2, 12);
      }
    }

    // ⚠⚠ And the FACTOR is constrained, not just its relativity. Every case
    // above removes HALF the target, so a tolerance of 10% would pass them
    // all — a mutant setting it to 1e-1 survived twenty tests. This removes
    // 1% of the square: real work a drafter can see, far below any plausible
    // "nothing happened", and far above floating-point noise.
    const oneProcent = evaluateRegionBoolean("subtract", [[sq(10)], [sq(10, 9.9)]]);
    expect("noop" in oneProcent, "1% of the area removed read as a no-op").toBe(false);
    if (oneProcent.ok && !("noop" in oneProcent)) {
      expect(total(oneProcent.regions)).toBeCloseTo(99, 6);
    }

    // ⚠ And a genuine no-op is STILL a no-op at the small end — the fix must not
    // work by making the test unreachable.
    const miss = evaluateRegionBoolean("subtract", [[sq(0.001)], [sq(0.001, 10)]]);
    expect(miss).toEqual({ ok: true, noop: true });
  });

  it("⚠⚠ UNION of a region with one INSIDE it is a result, not a no-op", () => {
    /**
     * The area does not change — the small one is already inside — so a no-op
     * rule written as "did the area move?" calls this nothing happening. It is
     * not: two entities have become one, which is a real result the drafter
     * asked for and can see in the selection.
     *
     * ⚠ Found by mutation, not by thinking: replacing the union branch with
     * subtract's rule passed all eighteen tests. The solid sibling names this
     * exact case in its own comment — "even one solid entirely inside another
     * has become part of a single body" — so the rule was right and only the
     * evidence for it was missing.
     */
    const r = evaluateRegionBoolean("union", [[sq(10)], [sq(4, 3, 3)]]);
    expect(r).not.toEqual({ ok: true, noop: true });
    expect(r.ok).toBe(true);
    if (r.ok && !("noop" in r)) {
      expect(r.regions).toHaveLength(1);
      expect(total(r.regions)).toBeCloseTo(100, 6);
    }
  });

  it("⚠⚠ SUBTRACT that removes nothing is a no-op, not a copy of the target", () => {
    // The worse of the two, because it committed: both operands were consumed
    // and a region identical to the target was written in their place, which is
    // precisely what the solid path's comment says not to do.
    const r = evaluateRegionBoolean("subtract", [[sq(10)], [sq(10, 100, 100)]]);
    expect(r).toEqual({ ok: true, noop: true });
  });

  it("⚠ but an intersection that returns the WHOLE target is a real result", () => {
    // Not a no-op: the target genuinely lies inside the other, and reporting
    // "nothing in common" would be false. This is the case a rule written as
    // "did the area change?" would get wrong.
    const r = run("intersect", [[sq(4, 3, 3)], [sq(10)]]);
    expect(total(r.regions)).toBeCloseTo(16, 6);
  });


  it("⚠ subtracting a shape from itself is legitimately EMPTY", () => {
    // Not a refusal. The kernel session swept this in with `intersect` while
    // guarding empty results and their oracle caught it: union is the only
    // operation where empty is arithmetically impossible.
    const r = run("subtract", [[sq(10)], [sq(10)]]);
    expect(r.regions).toHaveLength(0);
  });

  it("⚠⚠ a subtraction that PIERCES leaves a hole, which a polyline cannot hold", () => {
    // The whole argument for REGION being an entity rather than a closed
    // polyline (§5.14). The result is one region with two loops.
    const r = run("subtract", [[sq(30)], [sq(10, 10, 10)]]);
    expect(r.regions).toHaveLength(1);
    expect(r.regions[0]!.length).toBe(2);
    expect(total(r.regions)).toBeCloseTo(900 - 100, 6);
  });

  it("⚠ a subtraction that SPLITS gives two regions", () => {
    // A bar across the middle cuts one square into two.
    const bar: PolyVertex[] = [
      { x: -5, y: 4, bulge: 0 },
      { x: 15, y: 4, bulge: 0 },
      { x: 15, y: 6, bulge: 0 },
      { x: -5, y: 6, bulge: 0 },
    ];
    const r = run("subtract", [[sq(10)], [bar]]);
    expect(r.regions).toHaveLength(2);
    expect(total(r.regions)).toBeCloseTo(100 - 20, 6);
  });

  it("⚠⚠ far from the origin, where the unlocalised version returned ZERO", () => {
    const r = run("union", [[sq(1, 1e9, 1e9)], [sq(1, 1e9 + 0.5, 1e9 + 0.5)]]);
    expect(total(r.regions)).toBeCloseTo(1.75, 6);
  });

  it("⚠ arcs survive: a square with a semicircular bump", () => {
    const bumped = sq(10).map((v, i) => (i === 2 ? { ...v, bulge: 1 } : v));
    const r = run("union", [[bumped], [sq(10, 5, 5)]]);
    // The bump is on the top edge and the second square covers part of it, so
    // assert only that the result exceeds both the plain union and one square.
    expect(total(r.regions)).toBeGreaterThan(175);
  });

  it("⚠⚠ SUBTRACT with TWO targets unions them first, then cuts", () => {
    /**
     * ⚠ Found by mutation: every other subtract fixture here uses a single
     * target, so `areas.slice(targets)` and `areas.slice(1)` are identical and
     * replacing one with the other killed NOTHING. §16.12 prompts for both sides
     * plural for exactly this reason — "the solids to subtract FROM" is a group.
     *
     * Two 10-squares side by side, touching along x = 10, with a 4-wide bar
     * removed from the middle of the pair.
     */
    const left = sq(10);
    const right = sq(10, 10, 0);
    const bar: PolyVertex[] = [
      { x: 8, y: -1, bulge: 0 },
      { x: 12, y: -1, bulge: 0 },
      { x: 12, y: 11, bulge: 0 },
      { x: 8, y: 11, bulge: 0 },
    ];
    const r = run("subtract", [[left], [right], [bar]], 2);
    // 200 minus the 4x10 the bar takes out of the middle.
    expect(total(r.regions)).toBeCloseTo(200 - 40, 6);
    // And it split the pair in two, which a single-target fixture cannot show.
    expect(r.regions).toHaveLength(2);
  });

  it("fewer than two operands is refused rather than answered", () => {
    const r = evaluateRegionBoolean("union", [[sq(10)]]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.refusal.key).toBe("regionBoolean.refuse.needsTwo");
  });

  it("⚠ THREE operands fold, and a bridge merges what was disjoint", () => {
    // A and C do not touch; B bridges them. Appending rather than absorbing
    // would leave two overlapping regions where one was asked for.
    const r = run("union", [[sq(10)], [sq(10, 20, 0)], [sq(10, 10, 0)]]);
    expect(r.regions).toHaveLength(1);
    expect(total(r.regions)).toBeCloseTo(300, 6);
  });
});

describe("§5.14 a region a drafter can MAKE is a region they can COMBINE", () => {
  /**
   * ⚠⚠ **The two-vertex circle, which REGION accepts and the booleans refused.**
   * `regionCommand` sets its floor at 2 and says why — *"a circle written as two
   * bulged semicircles is exactly that shape"* — while `toLoop` required three
   * and its comment claimed fewer than three "bounds no area", which is true only
   * of straight edges.
   *
   * The result was not a wrong answer but a dead end: a drafter could make that
   * region and every union, subtract and intersect on it answered `notAnArea`.
   * Two files in the same feature, disagreeing about the same rule, each with a
   * comment asserting its own version.
   */
  const circle = (cx: number, r: number): readonly PolyVertex[][] => [[
    { x: cx - r, y: 0, bulge: 1 },
    { x: cx + r, y: 0, bulge: 1 },
  ]];

  it("⚠⚠ unions two circles drawn as two-vertex polylines", () => {
    const r = evaluateRegionBoolean("union", [circle(0, 5), circle(20, 5)]);
    expect(r.ok, r.ok ? "" : `refused ${JSON.stringify(r.refusal)}`).toBe(true);
    // Disjoint, so the union is both of them — not one, and not none.
    // ⚠ A union is never a no-op, so this must carry regions.
    expect("noop" in r).toBe(false);
    if (r.ok && !("noop" in r)) expect(r.regions).toHaveLength(2);
  });

  it("⚠ intersects two OVERLAPPING two-vertex circles", () => {
    const r = evaluateRegionBoolean("intersect", [circle(0, 5), circle(6, 5)]);
    expect(r.ok, r.ok ? "" : `refused ${JSON.stringify(r.refusal)}`).toBe(true);
    // ⚠ They OVERLAP, so this is a real intersection and not a no-op — the
    // case proving the two-vertex fix reaches the ARCS and not merely the
    // converter's vertex count.
    expect("noop" in r).toBe(false);
    if (r.ok && !("noop" in r)) expect(r.regions).toHaveLength(1);
  });

  it("⚠ and a two-vertex loop with NO arc is still refused, because it bounds nothing", () => {
    // The floor moved from 3 to 2, not to nothing. A chord out and the same
    // chord back encloses no area, and must not become an empty region.
    const flat: readonly PolyVertex[][] = [[
      { x: 0, y: 0, bulge: 0 },
      { x: 10, y: 0, bulge: 0 },
    ]];
    const r = evaluateRegionBoolean("union", [flat, circle(0, 5)]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.refusal.key).toBe("regionBoolean.refuse.notAnArea");
  });
});
