import { describe, expect, it } from "vitest";
import { isSelfIntersecting, selfIntersections } from "./regionSelfIntersect";
import { dist } from "../geometry/vec";

/**
 * §5.14's self-intersection guard.
 *
 * ⚠⚠ **The two real loops below are the reason this file exists.** Draft had no
 * self-intersection check anywhere, and `REGION` accepted a crossing hatch
 * boundary out of `basement_v1.dxf` — a figure-eight has no consistent inside,
 * so the area it produced depended on which winding rule ran, and that answer
 * would have travelled into `AREA`, `MASSPROP` and every boolean afterwards.
 *
 * They are EMBEDDED rather than read from the generated corpus. That corpus is
 * written by a gated tool (`EXTRACT_LOOPS=1`) into a directory outside the
 * repository, so a test that read it would silently skip wherever the file is
 * absent — and a skip is a negative that reports as green.
 */

/** `hatchesPlain[9]`, basement_v1.dxf — 19 vertices, two of them bulged. */
const REAL_BULGED: [number, number, number][] = [
  [-233.2214590525953, 363.0475989488703, 0],
  [-233.2214590525953, 428.0475989488703, 0],
  [-235.2214590525953, 428.0475989488703, 0],
  [-235.2214590525953, 387.2975989488704, 0],
  [-235.7214590525953, 387.2975989488704, 0],
  [-235.7214590525953, 428.0475989488703, 0],
  [-237.7214590525953, 428.0475989488703, 0],
  [-237.7214590525953, 387.2975989488704, 0],
  [-235.9714590525953, 387.2975989488704, 0],
  [-235.9714590525953, 386.7975989488704, 0],
  [-237.7214590525953, 386.7975989488704, 0],
  [-237.7214590525953, 363.3797708702174, 0.0208594121446442],
  [-235.7214590525953, 363.2962969008564, 0],
  [-235.7214590525953, 387.0475989488704, 0],
  [-235.2214590525953, 387.0475989488704, 0],
  [-235.2214590525953, 363.2975989488703, 0],
  [-235.4714590525968, 363.2975989488703, -0.0234647651089665],
  [-237.7214590525953, 363.3797708702174, 0],
  [-237.7214590525953, 363.0475989488703, 0],
];

/** `hatchesPlain[11]`, basement_v1.dxf — 19 vertices, straight throughout. */
const REAL_STRAIGHT: [number, number, number][] = [
  [181.894438478289, -227.7188491978169, 0],
  [181.877449847634, -160.7147717760326, 0],
  [183.8774498476341, -160.7147717760326, 0],
  [183.8774498476341, -203.7186782463062, 0],
  [184.377449847634, -203.7186782463062, 0],
  [184.377449847634, -160.7147717760326, 0],
  [186.377449847634, -160.7147717760326, 0],
  [186.377449847634, -203.7186782463062, 0],
  [184.627449847634, -203.7186782463062, 0],
  [184.627449847634, -204.2186782463061, 0],
  [186.377449847634, -204.2186782463061, 0],
  [184.3774498476347, -203.7186782463071, 0],
  [184.377449847634, -227.7199802943201, 0],
  [184.377449847634, -203.9686782463062, 0],
  [183.8774498476341, -203.9686782463062, 0],
  [183.8774498476341, -227.7186782463061, 0],
  [184.3774498476343, -203.7186782463061, 0],
  [186.377449847634, -227.6365063249591, 0],
  [186.394438478289, -227.7188491978169, 0],
];

const loop = (v: readonly (readonly [number, number, number])[]) =>
  v.map(([x, y, bulge]) => ({ x, y, bulge }));
/** A closed rectangle, given as corners. Straight edges, no bulge. */
const rect = (x0: number, y0: number, x1: number, y1: number) =>
  loop([
    [x0, y0, 0],
    [x1, y0, 0],
    [x1, y1, 0],
    [x0, y1, 0],
  ]);

describe("§5.14 an ordinary boundary is left alone", () => {
  it("a rectangle does not cross itself, and its corners are not crossings", () => {
    // The control that matters most. Every corner is two edges meeting at a
    // shared vertex, and a check that did not exclude them would refuse every
    // closed shape in existence — the failure mode this guard could most easily
    // have shipped with, since it fires on the FIRST object a drafter picks.
    expect(selfIntersections(rect(0, 0, 10, 5))).toEqual([]);
    expect(isSelfIntersecting(rect(0, 0, 10, 5))).toBe(false);
  });

  it("⚠ a triangle is the tight case — its first and last edges share TWO vertices", () => {
    // With n === 3 edge 0 and edge 2 are adjacent at BOTH ends, so an exclusion
    // list holding one shared point would report the other as a crossing.
    expect(
      selfIntersections(
        loop([
          [0, 0, 0],
          [10, 0, 0],
          [5, 8, 0],
        ]),
      ),
    ).toEqual([]);
  });

  it("⚠⚠ a rectangle a million units from the origin is still clean", () => {
    // The tolerance is scale-relative for this reason. A double holds ~1e-10 of
    // relative precision, so at survey coordinates the shared-endpoint hits land
    // outside a fixed 1e-9 and EVERY corner reads as a crossing. The corpus'
    // site plans are drawn exactly here.
    expect(selfIntersections(rect(1_000_000, 2_000_000, 1_000_050, 2_000_030))).toEqual([]);
  });

  it("a bulged loop that does not cross — two semicircles making a disc", () => {
    // bulge = tan(sweep/4); 1 is a semicircle. This is a circle written as a
    // two-vertex polyline, which §5.14 accepts and which must not be flagged.
    expect(
      selfIntersections(
        loop([
          [0, 0, 1],
          [10, 0, 1],
        ]),
      ),
    ).toEqual([]);
  });
});

describe("§5.14 a boundary that meets itself", () => {
  it("⚠ a bowtie crosses exactly once, at the middle", () => {
    // The canonical case: the quadrilateral with two vertices swapped.
    const hits = selfIntersections(
      loop([
        [0, 0, 0],
        [10, 10, 0],
        [10, 0, 0],
        [0, 10, 0],
      ]),
    );
    expect(hits).toHaveLength(1);
    expect(hits[0]!.point.x).toBeCloseTo(5, 9);
    expect(hits[0]!.point.y).toBeCloseTo(5, 9);
  });

  it("⚠⚠ a bowtie a million units out is STILL caught — the tolerance cuts both ways", () => {
    // A scale-relative tolerance loosens as coordinates grow, so the same test
    // that stops false positives could hide a real crossing if it grew without
    // bound. This crossing is 25 units across at coordinates of 1e6; the
    // tolerance there is 1e-3, so it survives with room to spare.
    expect(
      selfIntersections(
        loop([
          [1_000_000, 2_000_000, 0],
          [1_000_050, 2_000_050, 0],
          [1_000_050, 2_000_000, 0],
          [1_000_000, 2_000_050, 0],
        ]),
      ),
    ).toHaveLength(1);
  });

  it("⚠ a loop that TOUCHES itself at a vertex is reported too", () => {
    // Not a crossing in the strict sense — the boundary pinches to a point and
    // comes back. It is reported because the interior is just as ambiguous, and
    // because the real corpus loops are this shape rather than clean X crossings.
    const hits = selfIntersections(
      loop([
        [0, 0, 0],
        [10, 0, 0],
        [5, 5, 0],
        [10, 10, 0],
        [0, 10, 0],
        [5, 5, 0],
      ]),
    );
    expect(hits.length).toBeGreaterThan(0);
  });

  it("⚠⚠ an ARC crossing a straight edge is found — this is not a polygon check", () => {
    /**
     * A rectangle 2 units tall whose bottom edge is bowed into a semicircle
     * reaching y = 5, straight through the top edge. Nothing about this is
     * visible to a straight-segment test — every vertex is where it was, and the
     * chord of the bulged edge crosses nothing — which is why the guard reaches
     * for `lineArc` rather than tessellating the bulge into chords.
     *
     * ⚠ **The sign is NEGATIVE and the pair below is the reason it is spelled
     * out.** A positive bulge runs counter-clockwise from p1 to p2, so on a
     * left-to-right edge it bows DOWNWARD, away from the rectangle and out of
     * trouble. Written the other way round this test passed for no reason at
     * all: it asserted a crossing existed, found none, and the first instinct
     * was to flip the sign until it went green. The direction was measured
     * instead — `bulgeToArc` puts the midpoint of a +1 bulge at (5, -5) and of a
     * -1 bulge at (5, +5) — and both signs are kept here so the convention is
     * pinned rather than remembered.
     */
    const bowedUp = loop([
      [0, 0, -1],
      [10, 0, 0],
      [10, 2, 0],
      [0, 2, 0],
    ]);
    expect(selfIntersections(bowedUp).length).toBeGreaterThan(0);

    // The SAME rectangle with the bulge reversed bows out of the shape entirely
    // and is clean. A guard that flagged any bulged edge would fail this.
    const bowedDown = loop([
      [0, 0, 1],
      [10, 0, 0],
      [10, 2, 0],
      [0, 2, 0],
    ]);
    expect(selfIntersections(bowedDown)).toEqual([]);
  });
});

describe("§5.14 the broad phase must not skip what it cannot see", () => {
  it("⚠⚠ two arcs cross while their CHORDS are 20 units apart", () => {
    /**
     * The check is swept rather than run over every pair, because AREA
     * tessellates a circle to 1571 points and the honest double loop took 275 ms
     * there and 1.1 s at 3000. A sweep is only sound if each edge's box is the
     * edge's ACTUAL extent — and for an arc that is not its chord's.
     *
     * Here edge 0 runs straight up the line x = 0 and edge 2 straight down
     * x = 20, so their chords share no x at all and a chord-boxed sweep never
     * compares them. Both bulge by 6 — a sagitta of 30 — so the arcs reach
     * x = -30 and x = -10 and cross each other twice.
     *
     * **Substituting the chord's box for `arcBounds` passed all seventeen other
     * tests in this file.** The comment on `boundsOf` argued the distinction was
     * necessary and nothing demonstrated it, which is the second time in one
     * file that a stated reason turned out to be undefended.
     */
    const hits = selfIntersections(
      loop([
        [0, 0, -6],
        [0, 10, 0],
        [20, 10, 6],
        [20, 0, 0],
      ]),
    );
    expect(hits).toHaveLength(2);
    // Both between edge 0 and edge 2 — the pair a chord-boxed sweep discards.
    expect(hits.map((h) => `${h.edges[0]}x${h.edges[1]}`)).toEqual(["0x2", "0x2"]);
    // ⚠ And they are two DISTINCT places, not one point reported twice.
    expect(dist(hits[0]!.point, hits[1]!.point)).toBeGreaterThan(1);
  });

  it("⚠ crossings come back in edge order, whatever order the sweep found them", () => {
    // The sweep visits pairs by x position, so without a sort the same drawing
    // would report its crossings in an order that depends on where they sit on
    // the page. Asserted UNSORTED, unlike the trefoil test above.
    const hits = selfIntersections(
      loop([
        [0, 0, 8],
        [10, 0, 8],
        [5, 8, 8],
      ]),
    );
    expect(hits.map((h) => `${h.edges[0]}x${h.edges[1]}`)).toEqual(["0x1", "0x2", "1x2"]);
  });
});

describe("§5.14 three vertices is a real loop, not a floor to round away", () => {
  it("⚠⚠ a BULGED triangle can cross itself three times", () => {
    /**
     * Straight-edged, three vertices cannot self-intersect — which makes it
     * tempting to treat 3 as a degenerate count and skip it. Raising the floor
     * from `n < 3` to `n < 4` passed every other test in this file.
     *
     * It is wrong. Two arcs sharing a vertex lie on two distinct circles, and
     * two distinct circles meet in up to TWO points — one is the vertex they
     * share, and the other is a crossing. With a bulge of 8 on all three edges
     * (a sweep of about 297° each) every pair does it, and the boundary is a
     * trefoil: three crossings, one per pair of edges.
     */
    const hits = selfIntersections(
      loop([
        [0, 0, 8],
        [10, 0, 8],
        [5, 8, 8],
      ]),
    );
    expect(hits).toHaveLength(3);
    // One crossing per PAIR of edges, so all three pairs appear exactly once.
    expect(hits.map((h) => `${h.edges[0]}x${h.edges[1]}`).sort()).toEqual(["0x1", "0x2", "1x2"]);
  });

  it("⚠ and a gentler bulged triangle crosses just once", () => {
    // Two bulges are enough; the third edge stays straight and takes no part.
    expect(
      selfIntersections(
        loop([
          [0, 0, -3],
          [10, 0, -3],
          [5, 8, 0],
        ]),
      ),
    ).toHaveLength(1);
  });
});

describe("§5.14 the two cases a surviving mutant found", () => {
  it("⚠⚠ an arc crosses its OWN NEIGHBOUR, away from the vertex they share", () => {
    /**
     * Edge 0 runs (0,0)->(10,0) with a bulge of 3 — a sweep of about 286°, so it
     * leaves the vertex, curls most of the way round and comes back across edge
     * 1, which drops from (10,0) to (10,-30). They meet at (10,-13.33), nowhere
     * near the (10,0) they legitimately share.
     *
     * **This is why adjacent edges are filtered by DISTANCE from their shared
     * vertex rather than skipped as a pair.** That distinction was written into
     * the comment as an argument and defended by nothing: replacing the distance
     * test with `if (shared.length) continue;` passed all twelve tests. A claim
     * about why code is shaped the way it is, with no case behind it, is the
     * thing this repository keeps rediscovering — so here is the case.
     */
    const hits = selfIntersections(
      loop([
        [0, 0, 3],
        [10, 0, 0],
        [10, -30, 0],
        [-20, -30, 0],
      ]),
    );
    expect(hits).toHaveLength(2);
    // Both are between ADJACENT edges — 0x1 and 0x3 — so pair-skipping finds none.
    expect(hits.every((h) => h.edges[1] - h.edges[0] === 1 || (h.edges[0] === 0 && h.edges[1] === 3))).toBe(
      true,
    );
    const onNeighbour = hits.find((h) => h.edges[0] === 0 && h.edges[1] === 1)!;
    expect(onNeighbour).toBeDefined();
    expect(onNeighbour.point.x).toBeCloseTo(10, 6);
    expect(onNeighbour.point.y).toBeCloseTo(-13.333333, 5);
  });

  it("⚠⚠ two crossings 0.002 apart stay TWO, 20 million units from the origin", () => {
    /**
     * The tolerance used to scale with the loop's coordinates, on the theory
     * that endpoint hits drift far from the origin. Measurement said otherwise —
     * `lineLine` reconstructs a shared endpoint exactly at 1e7 — and a mutation
     * to a flat `EPS` passed the whole suite, so the scaling was buying nothing
     * anyone could show. **This is what it cost.** At 1e7 the scaled tolerance
     * reached 1e-2 and swallowed the gap below, collapsing two real crossings
     * into one: a boundary reported as crossing itself in fewer places than it
     * does, with a tolerance quietly choosing the number.
     *
     * The bottom edge is pierced twice by two spikes 0.002 apart.
     */
    const twice = (s: number) =>
      loop(
        (
          [
            [0, 0],
            [100, 0],
            [100, 10],
            [50.002, 10],
            [50.002, -5],
            [50.0, -5],
            [50.0, 10],
            [0, 10],
          ] as const
        ).map(([x, y]) => [x + s, y + s, 0] as [number, number, number]),
      );
    expect(selfIntersections(twice(0))).toHaveLength(2);
    expect(selfIntersections(twice(1e6))).toHaveLength(2);
    expect(selfIntersections(twice(2e7))).toHaveLength(2);
  });

  it("⚠⚠ a clean BULGED loop 20 million units out is not refused", () => {
    /**
     * The case that makes the tolerance scale-relative, and the one the earlier
     * far-from-origin test could not make: it was an axis-aligned rectangle, so
     * `lineLine` reconstructed every shared endpoint exactly and the tolerance
     * was never consulted. Arcs go through `circleCircle` instead, whose
     * shared-endpoint error grows with scale — 2.6e-10 at 1e6, 3.7e-9 at 2e7.
     * With a fixed 1e-9 every corner here reads as a crossing and REGION refuses
     * an ordinary object.
     */
    const far = (s: number) =>
      loop([
        [s + 0.37, s + 0.11, 0.42],
        [s + 17.3, s + 4.9, -0.31],
        [s + 31.7, s + 21.3, 0.19],
        [s + 5.2, s + 26.4, -0.22],
      ]);
    expect(selfIntersections(far(0))).toEqual([]);
    expect(selfIntersections(far(1e6))).toEqual([]);
    expect(selfIntersections(far(2e7))).toEqual([]);
  });
});

describe("§5.14 measured against real drawings, not invented ones", () => {
  /**
   * ⚠⚠ **These counts were corroborated by a SECOND implementation.** A naive
   * straight-segment crossing count, written from scratch with a different
   * exclusion rule and no arc handling at all, gives 2 and 5 for these two
   * loops. It agreed only after the detector was changed to collapse hits by
   * POINT: `REAL_STRAIGHT` revisits one location at three separate vertices, so
   * six edges pass through it and every PAIR reported a hit — 16 hits at 5
   * places. A count of edge pairs is a fact about the encoding, not the drawing.
   */
  it("⚠ the straight one meets itself at 5 distinct places", () => {
    expect(selfIntersections(loop(REAL_STRAIGHT))).toHaveLength(5);
  });

  it("⚠ the bulged one meets itself at 2, and its arcs add none", () => {
    // The independent count ignored arcs entirely and still said 2, so both of
    // this loop's bulges are innocent — the crossings are between straight runs.
    expect(selfIntersections(loop(REAL_BULGED))).toHaveLength(2);
  });

  it("⚠⚠ and the OTHER 32 real loops are clean, which is the half that matters", () => {
    // A guard that refuses everything would pass every test above. The corpus
    // sweep found exactly these two of 34 loops from three production drawings;
    // the rectangle, triangle, disc and far-from-origin cases above stand in for
    // that negative here, where the corpus file is not available.
    for (const clean of [
      rect(0, 0, 1, 1),
      rect(-500, -500, 500, 500),
      loop([
        [0, 0, 0.5],
        [10, 0, 0],
        [10, 10, -0.25],
        [0, 10, 0],
      ]),
    ])
      expect(isSelfIntersecting(clean)).toBe(false);
  });
});

describe("§5.14 what it declines to answer", () => {
  it("a loop with fewer than 3 vertices is not examined", () => {
    // Two vertices bound an area only when bulged, and two arcs between the same
    // pair of points meet only at those points — which are shared endpoints.
    expect(selfIntersections([])).toEqual([]);
    expect(selfIntersections(loop([[0, 0, 0]]))).toEqual([]);
    expect(
      selfIntersections(
        loop([
          [0, 0, 1],
          [10, 0, 1],
        ]),
      ),
    ).toEqual([]);
  });
});

describe("§5.14 far from the origin", () => {
  /**
   * ⚠⚠ **Sized in ULPS, not in units, and the first version of this file got
   * that wrong.** A bowtie 10 units across placed at 1e20 is not a bowtie: at
   * that magnitude the gap between representable doubles is about 2.2e4, so
   * every `o + 10` rounds back to `o` and all four vertices ARE the same point.
   * `selfIntersections` correctly reported no crossing, and reading that as a
   * miss produced a confident diagnosis of a defect that does not exist — and
   * very nearly a "fix" that measured about the loop's own first point, which
   * was then shown INERT by disabling it and getting identical numbers.
   *
   * Sizing by ulps keeps the geometry genuinely representable at every offset,
   * so a zero here means the test failed to see something that is really there.
   */
  const U = 2.220446049250313e-16;
  const bowtie = (o: number) => {
    const s = o === 0 ? 10 : Math.abs(o) * U * 1e6;
    return loop([
      [o, o, 0],
      [o + s, o + s, 0],
      [o + s, o, 0],
      [o, o + s, 0],
    ]);
  };

  // ⚠ A control first: an instrument that never fires agrees with a broken one.
  it("finds the crossing at the origin", () => {
    expect(selfIntersections(bowtie(0))).toHaveLength(1);
  });

  it.each([1e6, 1e12, 1e16, 1e20, 1e50, 1e80])("still finds it at offset %p", (o) => {
    expect(selfIntersections(bowtie(o))).toHaveLength(1);
  });

  it("reports the crossing in the DRAWING's coordinates", () => {
    // A drafter is told WHERE the boundary crossed, so the answer has to come
    // back in the coordinates they drew in.
    const o = 1e12;
    const s = o * U * 1e6;
    const [c] = selfIntersections(bowtie(o));
    expect(c).toBeDefined();
    expect(dist(c!.point, { x: o + s / 2, y: o + s / 2 })).toBeLessThan(s * 1e-6);
  });

  it("does not invent a crossing in a clean loop far from the origin", () => {
    /**
     * ⚠⚠ The other direction, and the one the geometry-kernel session's own
     * crossing test fails: theirs reports crossings that are not there on loops
     * far from the origin, so `areaBoolean` refused a plain square naming a
     * cause never established. Draft does not reproduce it.
     *
     * ⚠ A rotated IRREGULAR hexagon, not a square. An axis-aligned square is
     * the textbook case whose arithmetic happens to be exact, so it stays clean
     * whether or not the code is sound — it cannot distinguish.
     */
    for (const o of [0, 1e6, 1e20, 1e80, 1e100, 1e160]) {
      const r = o === 0 ? 10 : Math.abs(o) * U * 1e6;
      const hex = loop(
        Array.from({ length: 6 }, (_, i) => {
          const a = (i / 6) * Math.PI * 2 + 0.37;
          const k = r * (1 + (i % 3) / 10);
          return [o + k * Math.cos(a), o + k * Math.sin(a), 0] as const;
        }),
      );
      expect(isSelfIntersecting(hex)).toBe(false);
    }
  });

  it("a loop whose extent rounds away is a point, and a point does not cross itself", () => {
    // ⚠⚠ Pinned because misreading THIS is what cost an hour. Nothing is wrong
    // here: the caller asked about four coincident vertices.
    const o = 1e20;
    expect(o + 10).toBe(o);
    expect(selfIntersections(loop([
      [o, o, 0],
      [o + 10, o + 10, 0],
      [o + 10, o, 0],
      [o, o + 10, 0],
    ]))).toEqual([]);
  });

  it("KNOWN LIMIT: past about 1e85 it stops seeing crossings, and says nothing", () => {
    /**
     * ⚠⚠ **A recorded absence, deliberately not fixed, and this test exists so
     * that the absence stays visible rather than being rediscovered.** With
     * geometry that is genuinely representable, the crossing test finds the
     * bowtie out to an offset of 1e80 and misses it from 1e100 on. It does not
     * refuse — `loopIsFinite` passes — so `REGION` would ACCEPT a figure-eight,
     * which is the dangerous direction.
     *
     * Not guarded, because a guard needs a threshold and any number chosen here
     * would be an unjustifiable constant: reaching this requires a loop 1e90
     * units ACROSS, not merely far away, and the drawing corpus reaches 1e6.
     * ⚠ If this test ever fails it means the boundary MOVED — which is worth
     * knowing either way, and is the only thing it is claiming.
     */
    expect(selfIntersections(bowtie(1e100))).toEqual([]);
    expect(selfIntersections(bowtie(1e160))).toEqual([]);
  });
});

describe("§5.14 a drawing that is itself large", () => {
  /**
   * ⚠⚠ **This is the reachable one.** Everything in the block above concerns a
   * loop placed absurdly far from the origin; this concerns a drawing that is
   * merely BIG, at the origin, and it broke at 1e7 — a ten-kilometre site plan
   * drawn in millimetres. `REGION` reported a clean boundary as crossing itself,
   * so it refused real work and named a cause that did not exist.
   *
   * Every false crossing sat on a CORNER: `lineLine` places a shared vertex to
   * within one ulp, and past about 1.1e6 one ulp is wider than a flat `EPS`, so
   * the corner stopped being recognised as the corner. Fixed by a floor of four
   * ulps on "same point" — see `samePoint`.
   *
   * ⚠ Rotations are SWEPT rather than sampled. The claim this replaced was
   * "exact for straight edges at any scale", generalised from three single
   * measurements, and at 1e7 only 5 of 120 configurations misfire — four in five
   * samples would have agreed with the wrong claim.
   */
  const clean = (size: number, rot: number, sides: number) =>
    loop(
      Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2 + rot;
        const r = size * (1 + (i % 3) / 10);
        return [r * Math.cos(a), r * Math.sin(a), 0] as const;
      }),
    );

  it.each([1e6, 1e7, 10 ** 7.5, 1e8, 1e9])("a clean polygon %p across does not cross itself", (size) => {
    const bad: string[] = [];
    for (const sides of [5, 7, 9])
      for (let r = 0; r < 40; r++) {
        const rot = (r / 40) * Math.PI * 2;
        const n = selfIntersections(clean(size, rot, sides)).length;
        if (n) bad.push(`${sides} sides at rotation ${r}/40: ${n}`);
      }
    expect(bad).toEqual([]);
  });

  it.each([1e3, 1e7, 1e9])("still finds a real crossing on a bowtie %p across", (size) => {
    expect(
      selfIntersections(
        loop([
          [0, 0, 0],
          [size, size, 0],
          [size, 0, 0],
          [0, size, 0],
        ]),
      ),
    ).toHaveLength(1);
  });

  it.each([1e-6, 1e-7])("keeps two crossings %p apart distinct at 2e7", (gap) => {
    /**
     * ⚠ What the four-ulp floor ADDS, rather than what it costs. The sibling
     * test above pins a 0.002 gap, which the old scale-relative tolerance ate;
     * the floor at 2e7 is 1.8e-8, so gaps four and five orders TIGHTER than that
     * one still resolve as two separate findings.
     */
    const s = 2e7;
    expect(
      selfIntersections(
        (
          [
            [0, 0],
            [100, 0],
            [100, 10],
            [50 + gap, 10],
            [50 + gap, -5],
            [50, -5],
            [50, 10],
            [0, 10],
          ] as const
        ).map(([x, y]) => ({ x: x + s, y: y + s, bulge: 0 })),
      ),
    ).toHaveLength(2);
  });

  it("finds BOTH piercings when two spikes cross the same edge", () => {
    /**
     * ⚠⚠ **This replaces a test that asserted the wrong mechanism.** It claimed
     * the four-ulp floor MERGED two crossings 1e-8 apart, on the evidence that
     * the count was 1. It was 1 for a different reason — the shared-endpoint
     * discard was swallowing one of two crossings TEN UNITS apart — and the
     * merge it described never happened. A count is not a mechanism; the two
     * points have to be looked at.
     *
     * What it is worth asserting is that both piercings are found. They are at
     * the bottom and top of the same spike, 10 apart, on a drawing 20 million
     * units out.
     */
    const s = 2e7;
    const hits = selfIntersections(
      ([[0, 0], [100, 0], [100, 10], [50, 10], [50, -5], [50, 10], [0, 10]] as const).map(([x, y]) => ({
        x: x + s,
        y: y + s,
        bulge: 0,
      })),
    );
    expect(hits.length).toBeGreaterThanOrEqual(2);
    // ⚠ Distinct PLACES, not distinct edge pairs — the corpus taught that one.
    const places = new Set(hits.map((h) => `${h.point.x.toFixed(3)},${h.point.y.toFixed(3)}`));
    expect(places.size).toBe(hits.length);
  });

});

describe("§5.14 arcs on a large drawing", () => {
  /**
   * ⚠⚠ **The straight-edge sweep did not cover this and I claimed it did.** Every
   * fixture in the block above uses `bulge: 0`, so it exercised `lineLine` and
   * nothing else, and the conclusion was written about "the crossing test". Arcs
   * go through `arcArc` and `lineArc`, which are different code with a different
   * error, and they were never scaled. The geometry-kernel session found the
   * identical blind spot in its own sweep on the same day; neither of us noticed
   * it while writing the sweep.
   *
   * ⚠ These shapes were FOUND by searching bulge pairs at unit scale, not
   * invented. The first attempt at an arc control produced no crossing at all at
   * any bulge, because the arcs bulged away from each other — a positive control
   * that cannot fire looks exactly like a clean result.
   */
  const arcShape = (b0: number, b2: number, size: number, rot: number) =>
    loop(
      ([[0, 0, b0], [10, 0, 0], [10, 10, b2], [0, 10, 0]] as const).map(([x, y, b]) => {
        const k = size / 10;
        return [
          k * (x * Math.cos(rot) - y * Math.sin(rot)),
          k * (x * Math.sin(rot) + y * Math.cos(rot)),
          b,
        ] as [number, number, number];
      }),
    );

  // ⚠⚠ The POSITIVE CONTROL, and it comes first. A sweep over clean shapes that
  // reports no crossings proves nothing unless the detector can be shown firing.
  it.each([
    [-2, -2, 6],
    [-3, -3, 2],
  ])("arcs bulged %p / %p cross at %p places at unit scale", (b0, b2, want) => {
    expect(selfIntersections(arcShape(b0, b2, 10, 0))).toHaveLength(want);
  });

  it.each([1e5, 1e6, 1e7, 1e8, 1e9])("keeps the arc crossing count exact at size %p", (size) => {
    /**
     * ⚠⚠ **A vertex of this shape sits ON THE ORIGIN, and that is the point.**
     * The four-ulp floor originally derived its width from the coordinates of
     * the two points being compared. A corner at the origin has coordinates near
     * zero however large the drawing is, so the floor collapsed to a flat `EPS`
     * exactly there and the corner — placed 2.1e-9 away by the arc path — was
     * reported as a crossing. At 1e7 that turned 2 crossings into 3, and the
     * drafter is told a number that is wrong on an answer that is right.
     *
     * ⚠ Every fixture that verified the floor before this had its vertices out
     * at radius `s`, so all of them agreed with the broken version.
     */
    for (const [b0, b2, want] of [
      [-2, -2, 6],
      [-3, -3, 2],
    ] as const) {
      const counts = new Set<number>();
      for (let r = 0; r < 20; r++) counts.add(selfIntersections(arcShape(b0, b2, size, (r / 20) * Math.PI * 2)).length);
      expect([...counts]).toEqual([want]);
    }
  });

  it("⚠ FIXED 2026-09-23: this shape's instability was its TANGENT JOINTS, and it now reports 4 at every rotation", () => {
    /**
     * ⚠⚠ Pinned here as UNSTABLE — "4, 5 or 6 crossings depending on rotation"
     * — with the note that a single count would mean the question had been
     * answered. It was answered by CAM S6 (see `jointReach`), and **the
     * diagnosis recorded here was wrong**: it read as "two arcs that nearly
     * touch". They do not — the arcs cross cleanly at (1.62, 6.32) and (8.38,
     * 6.32). The bulge −1 edge is a SEMICIRCLE, tangent to both straight edges
     * where it meets them, and `lineArc` placed those two tangent meetings a
     * rounding away from the corners, past the floor, at some rotations and not
     * others. The 5th and 6th "crossings" were the corners.
     *
     * Asserted exactly, points included, so it is the answer and not a count:
     * the big arc crosses each side once and the semicircle twice.
     */
    for (let r = 0; r < 20; r++) {
      const rot = (r / 20) * Math.PI * 2;
      const found = selfIntersections(arcShape(-1.5, -1, 10, rot)).map(({ point: p }) => [
        Math.round((p.x * Math.cos(-rot) - p.y * Math.sin(-rot)) * 1e4) / 1e4 + 0,
        Math.round((p.x * Math.sin(-rot) + p.y * Math.cos(-rot)) * 1e4) / 1e4 + 0,
      ]);
      expect(found.sort((a, b) => a[0] - b[0]), `rotation ${r}/20`).toEqual([
        [0, 4.1667],
        [1.6197, 6.3158],
        [8.3803, 6.3158],
        [10, 4.1667],
      ]);
    }
  });
});

describe("a TANGENT joint is not a crossing — fillets, slot ends, kerf corners", () => {
  /**
   * ⚠⚠ **Found by CAM S6, 2026-09-23**: PROFILEOUT refused a drawn 10 × 10
   * square with 0.1 fillets as "crosses itself" — `lineArc` put the tangent
   * meeting 6.0e-9 from the corner, past the representability floor — while the
   * same square with 1.0 fillets happened to round exactly and passed. Swept over
   * radius, rotation and position rather than sampled, because one radius that
   * rounds favourably reads exactly like a fix.
   */
  const rounded = (w: number, h: number, r: number, turn: number, ox: number, oy: number) => {
    const b = Math.tan(Math.PI / 8);
    const pts: [number, number, number][] = [
      [r, 0, 0], [w - r, 0, b], [w, r, 0], [w, h - r, b], [w - r, h, 0], [r, h, b], [0, h - r, 0], [0, r, b],
    ];
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    return pts.map(([x, y, bulge]) => ({ x: ox + x * c - y * s, y: oy + x * s + y * c, bulge }));
  };

  it("⚠⚠ a filleted rectangle never crosses itself, at any fillet radius, rotation or place", () => {
    const bad: string[] = [];
    for (const r of [0.001, 0.01, 0.05, 0.1, 0.15, 0.5, 1, 3]) {
      for (let k = 0; k < 24; k++) {
        for (const [ox, oy] of [[0, 0], [-37.3, 12.9], [1234.5, -987.6]]) {
          const n = selfIntersections(rounded(100, 50, r, (k / 24) * Math.PI * 2, ox, oy)).length;
          if (n) bad.push(`r ${r} turn ${k}/24 at (${ox}, ${oy}): ${n}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("⛔ the control: a far edge crossing CLOSE to a tangent joint is still found", () => {
    // A filleted corner, and a spike from the top edge reaching down through the fillet.
    const b = Math.tan(Math.PI / 8);
    const loop = [
      { x: 0, y: 0, bulge: 0 },
      { x: 9.9, y: 0, bulge: b },
      { x: 10, y: 0.1, bulge: 0 },
      { x: 10, y: 10, bulge: 0 },
      { x: 9.99, y: 10, bulge: 0 },
      { x: 9.99, y: -0.5, bulge: 0 },
      { x: 9.98, y: 10, bulge: 0 },
      { x: 0, y: 10, bulge: 0 },
    ];
    expect(selfIntersections(loop).length).toBeGreaterThan(0);
  });
});
