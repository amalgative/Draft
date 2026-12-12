import { describe, expect, it } from "vitest";
import { evaluateRegionBoolean, type RegionLoops } from "./regionBoolean";
import { exactLoopArea, regionNetArea, reverseLoop } from "./regionArea";
import type { PolyVertex } from "./entity";

/**
 * An ORACLE for the kernel's 2D area booleans, owing nothing to the kernel.
 *
 * ⚠⚠ **Draft had nothing of its own to check them with.** `regionBoolean.test.ts`
 * asserts particular answers for particular shapes — a quarter overlap is
 * `2n² − (n/2)²` — which is a second hand-computed number per fixture and says
 * nothing about the shape that was not written down in advance. This asserts a
 * PROPERTY instead, over any pair: **|A ∪ B| + |A ∩ B| = |A| + |B|**, and its
 * partner **|A \ B| = |A| − |A ∩ B|**.
 *
 * ⚠ **The independence is the whole value, so it is worth saying exactly where
 * it comes from.** `exactLoopArea` is Draft's own shoelace plus circular-segment
 * sum; the booleans go out through `toKernelArea` to manifold and come back as
 * loops. The two share no arithmetic, so agreement is two instruments rather than
 * one instrument read twice — which `regionArea.test.ts` already warns about
 * where it labels its own round-trip check "the WEAKER check".
 *
 * ⚠⚠ **What this CANNOT see.** Area conservation is necessary, not sufficient: a
 * boolean returning wrongly-SHAPED loops of the right total area would pass. It
 * catches losses and duplications, not misplacements. That limit is stated
 * because the number of tests here is not a measure of the coverage.
 */

/** Total net area of a boolean's result — every region, every hole. */
const totalNetArea = (regions: readonly PolyVertex[][][]): number =>
  regions.reduce((n, r) => n + regionNetArea(r), 0);

type Op = "union" | "intersect" | "subtract";
type Ran =
  | { readonly kind: "ok"; readonly area: number; readonly regions: readonly PolyVertex[][][] }
  | { readonly kind: "noop" }
  | { readonly kind: "refusal"; readonly why: string };

function run(op: Op, a: RegionLoops, b: RegionLoops): Ran {
  const r = evaluateRegionBoolean(op, [a, b]);
  if (!r.ok) return { kind: "refusal", why: r.refusal.key };
  if ("noop" in r) return { kind: "noop" };
  return { kind: "ok", area: totalNetArea(r.regions), regions: r.regions };
}

/**
 * ⚠ A NO-OP is an answer, not a gap, and it has a defined area: §16.12's ruling
 * is that an operation changing nothing leaves the operands alone, so the union
 * of two disjoint areas measures `|A| + |B|` and their intersection measures 0.
 * Folding a no-op to `null` and skipping it would quietly drop every disjoint
 * pair out of the sweep — the cases where a boolean is most likely to be wrong.
 */
const areaOf = (r: Ran, whenNoop: number): number | null =>
  r.kind === "ok" ? r.area : r.kind === "noop" ? whenNoop : null;

const sq = (x: number, y: number, w: number, h: number): RegionLoops => [
  [
    { x, y, bulge: 0 },
    { x: x + w, y, bulge: 0 },
    { x: x + w, y: y + h, bulge: 0 },
    { x, y: y + h, bulge: 0 },
  ],
];

/** A circle as two half-turn bulges — §5.14's own spelling, and exact. */
const circ = (cx: number, cy: number, r: number): RegionLoops => [
  [
    { x: cx - r, y: cy, bulge: 1 },
    { x: cx + r, y: cy, bulge: 1 },
  ],
];

/**
 * A square with a square hole, the hole wound AGAINST the outer loop.
 *
 * ⚠⚠ The winding is not decoration: a hole wound WITH its outer loop is refused
 * by every boolean, which is pinned as a defect at the bottom of this file.
 */
const holed = (x: number, y: number, w: number, hw: number): RegionLoops => {
  const c = w / 2;
  return [
    [
      { x, y, bulge: 0 },
      { x: x + w, y, bulge: 0 },
      { x: x + w, y: y + w, bulge: 0 },
      { x, y: y + w, bulge: 0 },
    ],
    [
      { x: x + c - hw, y: y + c - hw, bulge: 0 },
      { x: x + c - hw, y: y + c + hw, bulge: 0 },
      { x: x + c + hw, y: y + c + hw, bulge: 0 },
      { x: x + c + hw, y: y + c - hw, bulge: 0 },
    ],
  ];
};

/** Every pair the sweep runs, chosen to vary the overlap continuously. */
function pairs(): [string, RegionLoops, RegionLoops][] {
  const out: [string, RegionLoops, RegionLoops][] = [];
  // ⚠ The offsets are IRRATIONAL-ish and unequal in x and y on purpose: a pair
  // that slides along a diagonal in whole units meets edge-on at every step, and
  // the axis-aligned coincidences are exactly the cases a boolean gets right by
  // construction. Three fixtures in this session were blind for that reason.
  for (let k = 1; k <= 9; k++) out.push([`squares ${k}`, sq(0, 0, 10, 10), sq(k * 1.1, k * 0.7, 10, 10)]);
  for (let k = 0; k <= 6; k++) out.push([`square+circle ${k}`, sq(0, 0, 10, 10), circ(4 + k * 1.5, 5 + k * 0.3, 4)]);
  for (let k = 0; k <= 6; k++) out.push([`circles ${k}`, circ(0, 0, 5), circ(k * 1.7, k * 0.4, 4)]);
  for (let k = 0; k <= 5; k++) out.push([`holed+square ${k}`, holed(0, 0, 20, 4), sq(k * 3.1, k * 2.3, 12, 12)]);
  for (let k = 0; k <= 5; k++) out.push([`holed+circle ${k}`, holed(0, 0, 20, 4), circ(5 + k * 2.1, 10, 6)]);
  // ⚠ And the same shapes on a survey grid, where an area accumulator that
  // multiplies absolute coordinates cancels away — the defect `exactLoopArea`
  // itself was written against.
  for (const s of [1e2, 1e4, 1e5, 1e6, 1e7]) {
    out.push([`squares at ${s}`, sq(s, s, 10, 10), sq(s + 4.1, s + 3.3, 10, 10)]);
  }
  return out;
}

/**
 * The bound is MEASURED, not chosen.
 *
 * Over the sweep below the worst relative residual is **5.7e-16** — three
 * quarters of one ulp — and the smallest planted error the oracle was shown to
 * catch is a **1e-11** relative shrink, which lands at 2.4e-11. `1e-12` sits
 * between the two with three orders of margin above the noise, and the controls
 * below prove the gap is not empty: a tolerance nobody demonstrated a positive
 * for is a decision not to see.
 */
const RELATIVE_BOUND = 1e-12;

describe("§5.14 the area booleans conserve area — an oracle owing nothing to the kernel", () => {
  it("⚠⚠ |A u B| + |A n B| = |A| + |B|, over every pair", () => {
    const bad: string[] = [];
    let worst = 0;
    let measured = 0;
    for (const [name, A, B] of pairs()) {
      const aA = regionNetArea(A);
      const aB = regionNetArea(B);
      const u = areaOf(run("union", A, B), aA + aB);
      const i = areaOf(run("intersect", A, B), 0);
      if (u === null || i === null) {
        bad.push(`${name}: refused`);
        continue;
      }
      measured++;
      const rel = Math.abs(u + i - aA - aB) / Math.max(aA, aB);
      if (rel > worst) worst = rel;
      if (rel > RELATIVE_BOUND) bad.push(`${name}: residual ${rel.toExponential(2)}`);
    }
    // ⚠ A VACUITY FLOOR. Without it a change that made every pair refuse would
    // leave `bad` empty and this test green while measuring nothing at all.
    expect(measured, "the sweep measured almost nothing — check for refusals").toBeGreaterThan(25);
    expect(bad).toEqual([]);
    expect(worst).toBeLessThan(RELATIVE_BOUND);
  });

  it("⚠ |A \\ B| = |A| - |A n B|, which the identity above does not imply", () => {
    const bad: string[] = [];
    let measured = 0;
    for (const [name, A, B] of pairs()) {
      const aA = regionNetArea(A);
      const d = areaOf(run("subtract", A, B), aA);
      const i = areaOf(run("intersect", A, B), 0);
      if (d === null || i === null) continue;
      measured++;
      const rel = Math.abs(d - (aA - i)) / Math.max(aA, regionNetArea(B));
      if (rel > RELATIVE_BOUND) bad.push(`${name}: residual ${rel.toExponential(2)}`);
    }
    expect(measured, "the sweep measured almost nothing").toBeGreaterThan(25);
    expect(bad).toEqual([]);
  });

  /**
   * ⚠⚠ **THE POSITIVE CONTROLS, and the sweep above is worth nothing without
   * them.** A clean sweep is also what a dead oracle returns: if `totalNetArea`
   * answered the operands' own areas, or if every pair refused, both tests above
   * would pass while measuring nothing.
   *
   * Each control takes a REAL boolean result and damages it in a way a wrong
   * boolean plausibly would, then asks whether the identity notices. The fixture
   * is a 20x20 with a central hole unioned with a small square in a far CORNER,
   * so the result genuinely still carries a hole — the first version of this used
   * an overlapping square that swallowed the hole, and "drop the hole" then
   * dropped nothing and read as MISSED.
   *
   * ⚠ **Two of these compare against `RELATIVE_BOUND` and two against a fixed
   * `1e-3`, on purpose.** The gross plants — a dropped hole, a swapped loop —
   * must be caught whatever the bound is, so tying them to it would let a widened
   * bound excuse them. The two fine plants are tied to it precisely so that
   * widening it fails: mutating `RELATIVE_BOUND` to 1, a tolerance that cannot
   * fail, kills exactly those two and nothing else. That is what stops the bound
   * from being quietly loosened until the sweep passes.
   */
  describe("the oracle can produce a positive", () => {
    const A = holed(0, 0, 20, 4);
    const B = sq(18, 18, 6, 6);

    /** The honest run, and the residual of each planted damage. */
    function planted() {
      const u = run("union", A, B);
      const i = run("intersect", A, B);
      if (u.kind !== "ok" || i.kind !== "ok") return null;
      const aA = regionNetArea(A);
      const aB = regionNetArea(B);
      const denom = Math.max(aA, aB);
      const rel = (regions: readonly PolyVertex[][][]) =>
        Math.abs(totalNetArea(regions) + i.area - aA - aB) / denom;
      return { u, i, rel, honest: rel(u.regions) };
    }

    it("the base case is sound, and the result really does carry a hole", () => {
      const p = planted();
      expect(p, "the control's own boolean did not succeed").not.toBeNull();
      expect(p!.u.regions.some((r) => r.length > 1), "no hole in the result — the plants below would be inert").toBe(true);
      expect(p!.honest).toBeLessThan(RELATIVE_BOUND);
    });

    it("⚠⚠ notices a HOLE dropped from the result", () => {
      const p = planted()!;
      expect(p.rel(p.u.regions.map((r) => [r[0]!]))).toBeGreaterThan(1e-3);
    });

    it("⚠⚠ notices the outer loop and the hole SWAPPED", () => {
      const p = planted()!;
      const swapped = p.u.regions.map((r) => (r.length > 1 ? [r[1]!, r[0]!] : r));
      expect(p.rel(swapped)).toBeGreaterThan(1e-3);
    });

    it("⚠ notices a shrink of ONE PART PER MILLION, far below anything visible", () => {
      const p = planted()!;
      const shrunk = p.u.regions.map((r) =>
        r.map((l) => l.map((v) => ({ ...v, x: v.x * (1 - 1e-6), y: v.y * (1 - 1e-6) }))),
      );
      expect(p.rel(shrunk)).toBeGreaterThan(RELATIVE_BOUND);
    });

    it("⚠ and its FLOOR is stated: a 1e-11 shrink still registers", () => {
      const p = planted()!;
      const tiny = p.u.regions.map((r) =>
        r.map((l) => l.map((v) => ({ ...v, x: v.x * (1 - 1e-11), y: v.y * (1 - 1e-11) }))),
      );
      // ⚠ The gap between the noise floor (5.7e-16 measured) and the smallest
      // demonstrated catch is what `RELATIVE_BOUND` sits inside. Stated as a
      // measurement so the bound is arguable rather than inherited.
      expect(p.rel(tiny)).toBeGreaterThan(RELATIVE_BOUND);
    });

    it("⚠ and the instrument itself is not trivially zero — exactLoopArea disagrees when it should", () => {
      // A control on the ORACLE'S OWN measure: two different loops must not
      // report the same area, or every residual above would be zero for free.
      expect(Math.abs(exactLoopArea(sq(0, 0, 10, 10)[0]!))).toBeCloseTo(100, 9);
      expect(Math.abs(exactLoopArea(circ(0, 0, 5)[0]!))).toBeCloseTo(Math.PI * 25, 9);
    });
  });
});

/**
 * §5.14 combines a region however it was WOUND.
 *
 * ⚠⚠⚠ **A region a drafter drew CLOCKWISE could not be combined whenever the
 * operation had real work to do.** The kernel expects an outer loop wound
 * counter-clockwise and holes clockwise; Draft's entity promises neither, and the
 * adapter passed through whatever it carried. Measured, one 20x20 square unioned
 * with another placed six ways:
 *
 *     B position          A wound CCW    A wound CW
 *     inside                  ok            ok
 *     disjoint                ok            ok
 *     containing A            ok            ok
 *     overlapping (10,10)     ok          REFUSED
 *     overlapping (5,5)       ok          REFUSED
 *     edge-touching           ok          REFUSED
 *
 * ⚠⚠ **"A clockwise region is refused" was this file's first reading and it was
 * too strong.** The refusal appears only where the boundaries genuinely cross —
 * which is worse rather than better, because that is the case a drafter reaches
 * for a boolean to resolve, while the nested and disjoint cases that pass are the
 * ones whose answer is just an operand. The first fixtures here used an operand
 * INSIDE the square and so sat in the region where the defect does not appear:
 * removing the outer normalisation killed one test of four.
 *
 * Driven through `REGION` itself: a closed polyline drawn anticlockwise becomes a
 * region that unions, and the SAME square drawn clockwise becomes one that is
 * refused — with `regionBoolean.refuse.kernel`, naming no cause. Nothing tells a
 * drafter which way round they drew a PLINE, while the region renders, snaps,
 * grips, plots, exports and measures perfectly.
 *
 * ⚠ Normalised at the adapter rather than refused (the PM's ruling): Draft
 * accepts either winding everywhere else — `regionNetArea` takes hole areas by
 * MAGNITUDE precisely so "the answer does not depend on a convention nobody
 * declared" — so a boolean refusing what every other operation accepts is Draft
 * contradicting itself about one object, and there is nothing for the drafter
 * to act on.
 */
describe("§5.14 a region combines however it was WOUND", () => {
  const outer = sq(0, 0, 20, 20)[0]!;
  const holeCw = holed(0, 0, 20, 4)[1]!;
  /**
   * ⚠⚠ **OVERLAPPING, not nested.** An operand inside the square passes with or
   * without the fix; only a genuine crossing exercises it.
   */
  const B = sq(10, 10, 20, 20);

  const WINDINGS: [string, readonly (readonly PolyVertex[])[]][] = [
    ["outer CCW, hole CW  (well formed)", [outer, holeCw]],
    ["outer CCW, hole CCW (co-wound)", [outer, [...holeCw].reverse()]],
    ["outer CW,  hole CCW (both flipped)", [reverseLoop(outer), [...holeCw].reverse()]],
    ["outer CW,  hole CW", [reverseLoop(outer), holeCw]],
  ];

  it.each(WINDINGS)("unions with %s", (_name, loops) => {
    expect(run("union", loops, B).kind, "refused for its winding").toBe("ok");
  });

  /**
   * ⚠⚠ **No hand-computed number, and that is deliberate.** The four windings
   * describe ONE shape, so the assertion that matters is that they all give the
   * SAME answer — a fixture number would only say what I expected the union of a
   * holed square to be, and would agree with a version that got all four equally
   * wrong.
   */
  it("⚠⚠ and every winding gives the SAME area, because they are one shape", () => {
    const areas = WINDINGS.map(([, loops]) => {
      const u = run("union", loops, B);
      return u.kind === "ok" ? u.area : NaN;
    });
    expect(areas.every(Number.isFinite), "a winding was refused").toBe(true);
    for (const a of areas) expect(a).toBeCloseTo(areas[0]!, 6);
  });

  it("⚠⚠ and a plain CLOCKWISE region with no holes at all — the reachable case", () => {
    const u = run("union", [reverseLoop(outer)], B);
    expect(u.kind, "a clockwise square was refused").toBe("ok");
    // Two 20x20 squares overlapping in a 10x10 corner: 400 + 400 - 100.
    if (u.kind === "ok") expect(u.area).toBeCloseTo(700, 6);
  });

  it("⚠ the net area is unchanged by normalising — it measures the same either way", () => {
    expect(regionNetArea([reverseLoop(outer), holeCw])).toBeCloseTo(336, 9);
    expect(regionNetArea([outer, holeCw])).toBeCloseTo(336, 9);
  });
});

/**
 * ⚠⚠ `reverseLoop` on its own, because a bulge belongs to the segment LEAVING
 * its vertex — so `[...loop].reverse()` keeps every bulge on the wrong edge and
 * flips none of them, turning each arc inside out while leaving the VERTICES
 * exactly right. Nothing about the outline's corners looks wrong.
 */
describe("§5.14 reversing a loop carries its arcs", () => {
  const half: PolyVertex[] = [
    { x: -5, y: 0, bulge: 1 },
    { x: 5, y: 0, bulge: 0 },
  ];

  it("⚠⚠ negates the signed area exactly, arcs and all", () => {
    // A half-disc of radius 5: the area is entirely in the arc term.
    expect(exactLoopArea(reverseLoop(half))).toBeCloseTo(-exactLoopArea(half), 9);
    expect(Math.abs(exactLoopArea(half))).toBeCloseTo((Math.PI * 25) / 2, 9);
  });

  it("⚠ reversing twice is the identity", () => {
    expect(reverseLoop(reverseLoop(half))).toEqual(half);
  });

  /**
   * ⚠⚠ The control that says the bulge handling does something at all: a naive
   * `[...loop].reverse()` visits the same vertex SET and gets the AREA wrong,
   * because every bulge stays on the vertex it was written against instead of
   * moving to the edge now being travelled.
   *
   * ⚠ Not the same ORDER, and asserting that was this test's own first mistake.
   * `reverseLoop` holds the first vertex and reverses the rest, so on a
   * TWO-vertex loop it changes no positions at all while the naive form swaps
   * them — the two differ by a rotation, and only on the bulges does it matter.
   * A four-vertex fixture is used here because a two-vertex one cannot show it.
   */
  it("⚠⚠ and a NAIVE array reverse gets the area wrong", () => {
    const bulged: PolyVertex[] = [
      { x: 0, y: 0, bulge: 0.5 },
      { x: 10, y: 0, bulge: 0 },
      { x: 10, y: 10, bulge: -0.3 },
      { x: 0, y: 10, bulge: 0 },
    ];
    const key = (l: readonly PolyVertex[]) =>
      l.map((v) => `${v.x},${v.y}`).sort().join(" ");
    const naive = [...bulged].reverse();
    // Same vertices, so nothing about the outline's corners looks wrong.
    expect(key(naive)).toBe(key(reverseLoop(bulged)));
    // And a magnitude that is NOT the original's: the arcs went the wrong way.
    expect(Math.abs(exactLoopArea(naive))).not.toBeCloseTo(Math.abs(exactLoopArea(bulged)), 6);
    // While the real reversal negates it exactly.
    expect(exactLoopArea(reverseLoop(bulged))).toBeCloseTo(-exactLoopArea(bulged), 9);
  });
});
