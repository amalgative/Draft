import { describe, expect, it } from "vitest";
import { loopArea, areaBoolean, tolerance } from "@amalgative/geometry-kernel";
import {
  toKernelArea,
  fromKernelArea,
  toleranceFor,
  originFor,
  exactLoopArea,
  regionNetArea,
} from "./regionArea";
import type { PolyVertex } from "./entity";

/**
 * ⚠⚠ **ASSERTED AGAINST AREAS COMPUTED BY HAND, NOT AGAINST A ROUND TRIP.**
 *
 * A round trip is a comparison with itself: convert out and back under a
 * transposed convention and it still agrees, because both halves share the
 * mistake. What cannot be faked is the AREA — a square is 100 whichever way the
 * bulges are read, so a loop that measures 100 is the loop that was meant.
 *
 * A round-trip test is here too, but as the weaker of the two and labelled so.
 */
const sq = (n: number): PolyVertex[] => [
  { x: 0, y: 0, bulge: 0 },
  { x: n, y: 0, bulge: 0 },
  { x: n, y: n, bulge: 0 },
  { x: 0, y: n, bulge: 0 },
];

const TOL = 1e-9;

/**
 * The area a bulged edge adds to a chord of length 10, from the circular-segment
 * formula and nothing else: `r^2 (th - sin th) / 2`, `th = 4 atan(b)`,
 * `r = 5 / sin(th/2)`. Signed — a negative bulge removes area.
 *
 * ⚠ This is the oracle. It is built from `Math.PI` and the chord, so neither
 * Draft nor the kernel contributed a number to it, and a round trip cannot agree
 * with it by sharing a mistake.
 */
const segmentArea = (b: number): number => {
  const th = 4 * Math.atan(b);
  const r = 5 / Math.sin(th / 2);
  return (r * r * (th - Math.sin(th))) / 2;
};

describe("§5.14 Draft's region loops as a kernel Area", () => {
  it("⚠⚠ a 10x10 square measures 100 — the area is the oracle", () => {
    const a = toKernelArea([sq(10)], TOL);
    expect(a).not.toBeNull();
    expect(Math.abs(loopArea(a!.outer))).toBeCloseTo(100, 9);
  });

  it("⚠⚠ a square with a SEMICIRCULAR bump measures 100 + pi r^2 / 2", () => {
    /**
     * The case that proves the bulge is read at all, and read correctly. The
     * bump is on the bottom edge, half a circle of radius 5 bulging OUT.
     *
     * ⚠ `bulge = 1` is the semicircle, and it is the one value that agrees under
     * BOTH a flipped normal and a sign error — so the sign is checked separately
     * below rather than here. What this pins is the MAGNITUDE: a `tan(θ/2)`
     * reading of the same number would give a different arc entirely.
     */
     const withBump: PolyVertex[] = [
      { x: 0, y: 0, bulge: 0 },
      // ⚠ Correspondence 2: this bulge describes the segment LEAVING (10,0).
      { x: 10, y: 0, bulge: 0 },
      { x: 10, y: 10, bulge: 0 },
      { x: 0, y: 10, bulge: 0 },
    ];
    const flat = Math.abs(loopArea(toKernelArea([withBump], TOL)!.outer));
    expect(flat).toBeCloseTo(100, 9);

    // Now bulge the segment from (10,10) to (0,10) into a semicircle of r = 5.
    const bumped = withBump.map((v, i) => (i === 2 ? { ...v, bulge: 1 } : v));
    const area = Math.abs(loopArea(toKernelArea([bumped], TOL)!.outer));
    const halfDisc = (Math.PI * 25) / 2;
    // Computed here from pi and the radius — nothing in the conversion produced
    // either number.
    expect(area).toBeCloseTo(100 + halfDisc, 6);
  });

  it("⚠ the SIGN of the bulge decides which way the arc bends", () => {
    // Same magnitude, opposite sign: one adds a segment, the other removes it.
    // ⚠ 0.5 rather than 1: at |bulge| = 1 the kernel loses the sign entirely.
    // See the defect block at the bottom of this file.
    const out = sq(10).map((v, i) => (i === 2 ? { ...v, bulge: 0.5 } : v));
    const inn = sq(10).map((v, i) => (i === 2 ? { ...v, bulge: -0.5 } : v));
    const a = loopArea(toKernelArea([out], TOL)!.outer);
    const b = loopArea(toKernelArea([inn], TOL)!.outer);
    const seg = segmentArea(0.5);
    expect(a).toBeCloseTo(100 + seg, 6);
    expect(b).toBeCloseTo(100 - seg, 6);
    // Genuinely different, so a sign-blind conversion cannot pass.
    expect(Math.abs(a - b)).toBeGreaterThan(1);
  });

  it("⚠⚠ CLOSURE is implicit — four vertices give FOUR edges, not three", () => {
    // Omitting the wrap-around loses one edge of every region and still yields
    // a shape; requiring a repeated first point would duplicate a vertex.
    expect(toKernelArea([sq(10)], TOL)!.outer.edges).toHaveLength(4);
  });

  it("⚠ holes follow the outer loop BY POSITION", () => {
    const a = toKernelArea([sq(10), sq(2)], TOL)!;
    expect(a.holes).toHaveLength(1);
    expect(Math.abs(loopArea(a.outer))).toBeCloseTo(100, 9);
    expect(Math.abs(loopArea(a.holes[0]!))).toBeCloseTo(4, 9);
  });

  it("a loop of fewer than three vertices bounds no area and is refused", () => {
    expect(toKernelArea([[{ x: 0, y: 0, bulge: 0 }]], TOL)).toBeNull();
    expect(toKernelArea([], TOL)).toBeNull();
  });

  it("⚠ round trip preserves the area — the WEAKER check, and labelled so", () => {
    // A transposed convention survives this, because both directions share it.
    // It is here to catch a lossy conversion, not a wrong one.
    const orig = sq(10).map((v, i) => (i === 2 ? { ...v, bulge: 0.5 } : v));
    const area = toKernelArea([orig], TOL)!;
    const back = fromKernelArea(area);
    expect(back).toHaveLength(1);
    const again = toKernelArea(back, TOL)!;
    expect(Math.abs(loopArea(again.outer))).toBeCloseTo(Math.abs(loopArea(area.outer)), 6);
  });

  it("⚠⚠ and the whole point: two squares actually union", () => {
    const a = toKernelArea([sq(10)], TOL)!;
    const b = toKernelArea([[
      { x: 5, y: 5, bulge: 0 },
      { x: 15, y: 5, bulge: 0 },
      { x: 15, y: 15, bulge: 0 },
      { x: 5, y: 15, bulge: 0 },
    ]], TOL)!;
    const tol = tolerance(TOL, 1e-3);
    expect(tol.ok).toBe(true);
    if (!tol.ok) return;
    const r = areaBoolean(a, b, "union", tol.value);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Two 10x10 squares overlapping in a 5x5: 100 + 100 - 25 = 175.
    const total = r.value.reduce((n, ar) => n + Math.abs(loopArea(ar.outer)), 0);
    expect(total).toBeCloseTo(175, 6);
  });
});

describe("§5.14 the bulge convention, swept against the segment formula", () => {
  /**
   * ⚠⚠ **This block replaces a pinned defect, and the pin is why it exists.**
   *
   * At `spike-6` nine of these twenty-two were wrong — every reflex arc plus
   * `-1` exactly — because `edgeFromBulge` built its angles with raw `atan2`,
   * which encodes position while the `Edge` contract wants direction. Found by
   * this formula, not by comparing the two codebases: the kernel's own oracle
   * asserted CENTRE and RADIUS, both of which were correct for all 22, so 43 of
   * 43 was a true statement about the quantities that were not broken. Their
   * fixture set also contained twenty arcs and no reflex ones.
   *
   * Fixed at `spike-7` with `to = from + sweep`, so the difference IS the signed
   * sweep by construction. Verified here across the whole range rather than at
   * the value that was reported.
   *
   * ⚠ `1.01` and `-1` are in the list deliberately. The boundary at exactly 1 is
   * correct for `+1` and was wrong for `-1`, so a sweep that brackets 1 without
   * straddling it reports the semicircle as fine and finds nothing.
   */
  const SWEEP = [
    0.1, 0.25, 0.5, 0.75, 0.9, 0.99, 1, 1.01, 1.5, 2, 3,
    -0.1, -0.25, -0.5, -0.75, -0.9, -0.99, -1, -1.01, -1.5, -2, -3,
  ] as const;

  it.each(SWEEP)("bulge %f gives the area the segment formula predicts", (b) => {
    const vs = sq(10).map((v, i) => (i === 2 ? { ...v, bulge: b } : v));
    expect(loopArea(toKernelArea([vs], 1e-12)!.outer)).toBeCloseTo(100 + segmentArea(b), 6);
  });

  /**
   * ⚠⚠ **A SQUARE CANNOT TEST WHICH VERTEX OWNS THE BULGE**, and every fixture
   * above is a square. Its four edges are the same length, so moving the bulge
   * one segment along changes nothing measurable — the area is identical.
   *
   * Found by mutation, not by reading: taking `b.bulge` instead of `a.bulge`
   * — the bulge of the ARRIVING vertex rather than the LEAVING one — passed all
   * thirty-one tests. That is precisely the defect the kernel's own `PolyVertex`
   * doc warns of: *"an off-by-one in that association rotates every arc in the
   * loop by one"*, giving a closed shape of the right size, made of the right
   * arcs, in the wrong places.
   *
   * A RECTANGLE breaks it, because the segment area depends on the CHORD, so the
   * same bulge on a 10-long edge and a 5-long edge add different amounts.
   */
  it("⚠⚠ the bulge belongs to the segment LEAVING its vertex, not arriving", () => {
    // 10 wide, 5 tall. Vertex 1 is (10,0); the segment leaving it is the RIGHT
    // edge, of length 5. The segment arriving at it is the BOTTOM, length 10.
    const rect: PolyVertex[] = [
      { x: 0, y: 0, bulge: 0 },
      { x: 10, y: 0, bulge: 0.5 },
      { x: 10, y: 5, bulge: 0 },
      { x: 0, y: 5, bulge: 0 },
    ];
    const seg = (chord: number, b: number): number => {
      const th = 4 * Math.atan(b);
      const r = chord / 2 / Math.sin(th / 2);
      return (r * r * (th - Math.sin(th))) / 2;
    };
    const area = loopArea(toKernelArea([rect], 1e-12)!.outer);
    // 50 plus the segment on a chord of 5 — the edge LEAVING (10,0).
    expect(area).toBeCloseTo(50 + seg(5, 0.5), 6);
    // ⚠ And explicitly NOT the chord of 10, which is what reading the arriving
    // vertex's bulge would give. Asserted so the two cannot be confused by a
    // reader either.
    expect(Math.abs(area - (50 + seg(10, 0.5)))).toBeGreaterThan(1);
  });

  it("⚠ and a REFLEX arc survives the round trip, which needs the signed sweep", () => {
    // `fromKernelArea` reads the direction from `to > from`. Before spike-7 that
    // was a coincidentally-ordered pair; now it is a true signed sweep, and a
    // reflex arc is the case that can tell the difference.
    for (const b of [1.5, -1.5, 2, -2]) {
      const orig = sq(10).map((v, i) => (i === 2 ? { ...v, bulge: b } : v));
      const area = toKernelArea([orig], 1e-12)!;
      const again = toKernelArea(fromKernelArea(area), 1e-12)!;
      expect(loopArea(again.outer)).toBeCloseTo(loopArea(area.outer), 6);
      // ⚠ And against the formula, not just against itself -- a round trip that
      // shares a mistake agrees with itself perfectly.
      expect(loopArea(again.outer)).toBeCloseTo(100 + segmentArea(b), 6);
    }
  });
});

describe("⚠⚠ §5.14 SCALE and DISTANCE FROM ORIGIN, which no other fixture varies", () => {
  /**
   * ⚠⚠ **Every other fixture in this file is about 10 units across and sits at
   * the origin.** That is one point in a two-dimensional space of conditions, and
   * a CAD drawing occupies the rest of it: a site plan on a survey grid puts
   * every coordinate near 1e6, and a detail drawing works in fractions of a
   * millimetre.
   *
   * Prompted by the geometry-kernel session finding the same shape in their own
   * intersection tests — every fixture there used radii of 1 and 5, so a rule
   * comparing a length against a discriminant (units of length^4) agreed with
   * the correct rule on every case they had. Their fixtures were unit-scale;
   * mine were origin-centred; neither set could see what it was blind to.
   */
  const sqAt = (n: number, ox: number, oy: number): PolyVertex[] => [
    { x: ox, y: oy, bulge: 0 },
    { x: ox + n, y: oy, bulge: 0 },
    { x: ox + n, y: oy + n, bulge: 0 },
    { x: ox, y: oy + n, bulge: 0 },
  ];

  /** Two squares of side `n` overlapping in a quarter: 2n^2 - (n/2)^2. */
  const unionArea = (n: number, off: number, localise: boolean): number => {
    const la = [sqAt(n, off, off)];
    const lb = [sqAt(n, off + n / 2, off + n / 2)];
    const origin = localise ? originFor(la, lb) : { x: 0, y: 0 };
    const m = Math.min(toleranceFor(la), toleranceFor(lb));
    const tol = tolerance(m, m * 1e6);
    if (!tol.ok) throw new Error("tolerance refused");
    const a = toKernelArea(la, m, origin)!;
    const b = toKernelArea(lb, m, origin)!;
    const r = areaBoolean(a, b, "union", tol.value);
    if (!r.ok) throw new Error(`refused: ${r.refusal.key}`);
    return r.value.reduce((s, ar) => s + Math.abs(loopArea(ar.outer)), 0);
  };

  it.each([
    [1e-8, 0],
    [1e-3, 0],
    [1, 0],
    [1e6, 0],
    [1, 1e6],
    [1e-3, 1e6],
    [1e-2, 1e7],
    [1, 1e9],
  ])("side %f at offset %f unions correctly", (n, off) => {
    const want = 2 * n * n - (n / 2) * (n / 2);
    expect(unionArea(n, off, true)).toBeCloseTo(want, Math.max(0, -Math.log10(want) + 6));
  });

  it("⚠⚠ the kernel is robust now, and Draft localises ANYWAY — read this before deleting", () => {
    /**
     * ⚠⚠ **This block used to assert the opposite, and it FIRED as designed.**
     *
     * Until `spike-8` the unlocalised path was silently wrong far from the
     * origin: `1e-3 at 1e6` and `1 at 1e9` both returned **ZERO area** — not a
     * refusal, a successful result carrying nothing. The old test asserted that
     * failure, with a note saying it would break the day the kernel became
     * robust, *"at which point localising is merely unnecessary rather than
     * load-bearing, and this block should be re-read rather than deleted."*
     *
     * `spike-8` localises the boolean itself, so it broke. Measured before
     * rewriting: all four cases now agree localised or not.
     *
     * ⚠ **Draft still localises, and that is a decision rather than inertia.**
     * The seam owns the question of what coordinates the kernel is handed;
     * pushing it across means Draft's correctness depends on a property of a
     * version, and a pin can move. It costs one subtraction per vertex.
     *
     * ⚠ What is asserted now is AGREEMENT — the two paths give the same answer
     * — rather than that either is wrong. If the kernel ever regresses, the
     * localised path stays right and this test says the other one stopped
     * matching, which is the useful direction.
     */
    for (const [n, off] of [
      [1e-3, 1e6],
      [1e-2, 1e7],
      [1, 1e9],
    ] as const) {
      const want = 2 * n * n - (n / 2) * (n / 2);
      expect(unionArea(n, off, true)).toBeCloseTo(want, Math.max(0, -Math.log10(want) + 6));
      // ⚠ Not asserted equal to each other but each to the HAND-COMPUTED value,
      // so two paths sharing a mistake cannot agree their way to passing.
      expect(unionArea(n, off, false)).toBeCloseTo(want, Math.max(0, -Math.log10(want) + 6));
    }
  });
});


describe("§5.14 the exact area of a loop, arcs included", () => {
  const sq = (s: number, ox = 0, oy = 0): PolyVertex[] => [
    { x: ox, y: oy, bulge: 0 },
    { x: ox + s, y: oy, bulge: 0 },
    { x: ox + s, y: oy + s, bulge: 0 },
    { x: ox, y: oy + s, bulge: 0 },
  ];

  it("⚠⚠ a circle written as two bulged semicircles measures pi r squared", () => {
    // The case that makes a shoelace useless: the POLYGON through these two
    // vertices has zero area, and the shape is a circle of radius 5.
    const circle: PolyVertex[] = [
      { x: 0, y: 0, bulge: 1 },
      { x: 10, y: 0, bulge: 1 },
    ];
    expect(Math.abs(exactLoopArea(circle))).toBeCloseTo(Math.PI * 25, 9);
    // ⚠ And a shoelace over the same vertices gives ZERO, which is the whole
    // reason this function exists rather than reusing `loopArea2`.
    expect(circle.reduce((s, a, i) => {
      const b = circle[(i + 1) % circle.length]!;
      return s + (a.x * b.y - b.x * a.y) / 2;
    }, 0)).toBeCloseTo(0, 12);
  });

  it("agrees with the KERNEL's own loopArea — a second implementation", () => {
    /**
     * ⚠ The kernel's `loopArea` walks a `Loop` of edges and was written by
     * another session against a different internal representation. Two
     * implementations agreeing on a shape neither could fake is the evidence a
     * round trip cannot give: a round trip compares a conversion with itself.
     */
    for (const loop of [
      sq(10),
      [{ x: 0, y: 0, bulge: 1 }, { x: 10, y: 0, bulge: 1 }] as PolyVertex[],
      [
        { x: 0, y: 0, bulge: 0.5 },
        { x: 20, y: 0, bulge: 0 },
        { x: 20, y: 12, bulge: -0.3 },
        { x: 0, y: 12, bulge: 0 },
      ] as PolyVertex[],
    ]) {
      const mine = Math.abs(exactLoopArea(loop));
      const theirs = Math.abs(loopArea(toKernelArea([loop], TOL)!.outer));
      expect(mine).toBeCloseTo(theirs, 9);
    }
  });

  it("⚠⚠ survives a survey grid, where a shoelace about the ORIGIN cancels", () => {
    /**
     * Written about the origin first, which is the defect found in EIGHT of
     * Draft's area accumulators and the one that made a union of two squares a
     * kilometre out return zero. At 1e6 the products are ~1e12 and a 10-unit
     * square is the difference between two nearly equal huge numbers.
     *
     * ⚠ Asserted to FULL precision at every magnitude, not to a loose bound — a
     * tolerance here would pass for the broken version at the smaller scales and
     * hide exactly where it starts to fail.
     */
    for (const k of [0, 1e3, 1e6, 1e9]) {
      expect(Math.abs(exactLoopArea(sq(10, k, k))), `at ${k}`).toBeCloseTo(100, 6);
    }
  });

  it("⚠⚠ a CO-WOUND hole still subtracts — the winding is not this function\u0027s to assume", () => {
    /**
     * `regionNetArea` summed SIGNED areas, and the comment here claimed that was
     * what made it safe. Exactly backwards: Draft's model is loops[0] outer and
     * the rest holes, so a hole wound the SAME way as its outer boundary ADDS.
     * Measured at 436 for a 20x20 square with a 6x6 hole, where the answer is 364.
     *
     * ⚠ The kernel's booleans do not produce co-wound holes — a subtract comes
     * back outer +400, hole -36 — so nothing in Draft reached it. Fixed anyway,
     * because the geometry-kernel session found the mirror of it on its own side:
     * one rarely-taken branch imposing a hole-winding convention no other part of
     * either system knew about. Draft's adapter deliberately preserves whatever
     * winding a drafter's region carries, so nothing declares one.
     */
    const outer = sq(20);
    const holeCW = [...sq(6, 7, 7)].reverse();
    const holeCCW = sq(6, 7, 7);
    expect(regionNetArea([outer, holeCW]), "counter-wound").toBeCloseTo(364, 9);
    expect(regionNetArea([outer, holeCCW]), "co-wound").toBeCloseTo(364, 9);
    // ⚠ And an outer loop wound the other way is the same region.
    expect(regionNetArea([[...outer].reverse(), holeCW]), "reversed outer").toBeCloseTo(364, 9);
    // Two holes, mixed winding, both subtract.
    expect(regionNetArea([outer, holeCW, sq(2, 2, 2)]), "two holes").toBeCloseTo(360, 9);
  });

  it("⚠ the SIGN follows the winding, so a hole can subtract", () => {
    // `Math.abs` at the wrong moment is how a region's holes stop being taken
    // off its outer boundary.
    const ccw = sq(10);
    const cw = [...sq(10)].reverse();
    expect(exactLoopArea(ccw)).toBeGreaterThan(0);
    expect(exactLoopArea(cw)).toBeLessThan(0);
    // And a region's NET area takes the outer less the hole.
    expect(regionNetArea([sq(10), [...sq(4, 3, 3)].reverse()])).toBeCloseTo(100 - 16, 9);
  });

  it("declines a loop with fewer than two vertices rather than guessing", () => {
    expect(exactLoopArea([])).toBe(0);
    expect(exactLoopArea([{ x: 1, y: 1, bulge: 0 }])).toBe(0);
  });
});
