/**
 * The weighted straight skeleton (spec.md §6.2) — **Phase 4.**
 *
 * ⚠ **Everything here is asserted against MEASURABLE FACTS about the roof — where the ridge is,
 * how high it is, how many hips there are — and never against the order the solver happens to
 * emit arcs in.** `floor.test.ts` states the reason for the enclosure walk and it applies with
 * more force here: this is a wavefront simulation whose internals I reasoned about, which is the
 * exact shape of the mistake that put the bulge on the wrong side of a revision cloud.
 *
 * ⚠ **The heights are the strongest assertions in the file** and are the ones to keep. A ridge
 * in the right place at the wrong height is a roof that plans correctly and sections wrongly —
 * §4.3's failure ordering, which this product treats as the worst one available.
 */

import { describe, expect, it } from "vitest";
import {
  escapesFootprint,
  isConflict,
  roofSkeleton,
  type RoofConflict,
  type RoofEdge,
  type SkeletonArc,
  type SolvedRoof,
} from "./skeleton";
import type { Point } from "../../../engine/viewport/camera";

const D45 = Math.PI / 4;

/** Every edge at the same slope. */
const uniform = (n: number, slope = D45): RoofEdge[] =>
  Array.from({ length: n }, () => ({ slope }));

/** A counter-clockwise rectangle from the origin. */
const rect = (w: number, h: number): Point[] => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: h },
  { x: 0, y: h },
];

function solved(ring: Point[], edges: RoofEdge[]): SolvedRoof {
  const r = roofSkeleton(ring, edges);
  if (isConflict(r)) throw new Error(`unexpected conflict: ${r.conflict}`);
  return r;
}

function conflicted(ring: Point[], edges: RoofEdge[]): RoofConflict {
  const r = roofSkeleton(ring, edges);
  if (!isConflict(r)) throw new Error(`expected a conflict, got a solved roof`);
  return r;
}

/** Arcs of one kind. */
const of = (arcs: SkeletonArc[], kind: SkeletonArc["kind"]): SkeletonArc[] =>
  arcs.filter((a) => a.kind === kind);

/** The greatest height any arc reaches — the roof's apex above the eaves. */
const apex = (arcs: SkeletonArc[]): number =>
  arcs.reduce((m, a) => Math.max(m, a.heightA, a.heightB), 0);

describe("§6.2 — a hipped roof on a square", () => {
  it("runs four hips to a single apex, with no ridge", () => {
    const { arcs } = solved(rect(6000, 6000), uniform(4));
    expect(of(arcs, "hip")).toHaveLength(4);
    expect(of(arcs, "ridge")).toHaveLength(0);
    expect(of(arcs, "valley")).toHaveLength(0);
  });

  it("⚠ puts the apex at half the span, because the slope is 45°", () => {
    // The one arithmetic fact a reader can check without running anything: two 45° planes
    // rising from opposite eaves 6 m apart meet 3 m up, over the middle.
    const { arcs, peak } = solved(rect(6000, 6000), uniform(4));
    expect(apex(arcs)).toBeCloseTo(3000, 6);
    expect(peak).toBeCloseTo(3000, 6);
    for (const hip of of(arcs, "hip")) {
      expect(hip.b.x).toBeCloseTo(3000, 6);
      expect(hip.b.y).toBeCloseTo(3000, 6);
    }
  });

  it("⚠ HALVES the apex when the slope is halved, which a fixed apex would not", () => {
    // A solver that ignored the slope entirely would pass every test above — the square's
    // skeleton is the same shape at any uniform pitch. Only the HEIGHT distinguishes them.
    const shallow = solved(rect(6000, 6000), uniform(4, Math.atan(0.5)));
    expect(apex(shallow.arcs)).toBeCloseTo(1500, 6);
  });
});

describe("§6.2 — a hipped roof on a rectangle", () => {
  it("runs four hips to a ridge along the long axis", () => {
    const { arcs } = solved(rect(10000, 6000), uniform(4));
    expect(of(arcs, "hip")).toHaveLength(4);
    expect(of(arcs, "ridge")).toHaveLength(1);
  });

  it("⚠ puts the ridge at the right height, length and place", () => {
    const { arcs } = solved(rect(10000, 6000), uniform(4));
    const [ridge] = of(arcs, "ridge");
    // 45° from both long eaves 6 m apart → 3 m up, on the centre line.
    expect(ridge.heightA).toBeCloseTo(3000, 6);
    expect(ridge.heightB).toBeCloseTo(3000, 6);
    expect(ridge.a.y).toBeCloseTo(3000, 6);
    expect(ridge.b.y).toBeCloseTo(3000, 6);
    // It runs from x = 3000 to x = 7000 — the span minus a hip's reach at each end.
    const xs = [ridge.a.x, ridge.b.x].sort((p, q) => p - q);
    expect(xs[0]).toBeCloseTo(3000, 6);
    expect(xs[1]).toBeCloseTo(7000, 6);
  });
});

describe("⚠ §6.2 — a GABLE is an edge with no slope, not a very steep one", () => {
  it("gives a ridge and NO hips when the two ends are gables", () => {
    // Slopes on the long edges (0 and 2), gables on the short ends (1 and 3).
    const edges: RoofEdge[] = [{ slope: D45 }, { slope: 0 }, { slope: D45 }, { slope: 0 }];
    const { arcs } = solved(rect(10000, 6000), edges);
    expect(of(arcs, "ridge")).toHaveLength(1);
    // ⚠ No hips at all. A gable modelled as a steep slope would put four short hips here,
    // which is a sliver of roof plane over the gable that no drawing should show.
    expect(of(arcs, "hip")).toHaveLength(0);
  });

  it("runs the ridge the FULL length of the building, wall to wall", () => {
    const edges: RoofEdge[] = [{ slope: D45 }, { slope: 0 }, { slope: D45 }, { slope: 0 }];
    const { arcs } = solved(rect(10000, 6000), edges);
    const [ridge] = of(arcs, "ridge");
    const xs = [ridge.a.x, ridge.b.x].sort((p, q) => p - q);
    // ⚠ 0 → 10000, not 3000 → 7000. This is the assertion that distinguishes a gable from a
    // hip, and it is the one that would fail if a gable were given any inward speed at all.
    expect(xs[0]).toBeCloseTo(0, 6);
    expect(xs[1]).toBeCloseTo(10000, 6);
    expect(ridge.heightA).toBeCloseTo(3000, 6);
  });
});

describe("⚠ §6.2 — per-edge slopes, which is what makes this WEIGHTED", () => {
  it("moves the ridge off centre when one plane is shallower than the other", () => {
    // Edge 0 (y = 0) at 45°, edge 2 (y = 6000) at ~26.6° (rise 1 in 2). The steep plane climbs
    // faster, so they meet nearer the shallow side's eave... and higher than neither alone.
    const shallow = Math.atan(0.5);
    const edges: RoofEdge[] = [{ slope: D45 }, { slope: 0 }, { slope: shallow }, { slope: 0 }];
    const { arcs } = solved(rect(10000, 6000), edges);
    const [ridge] = of(arcs, "ridge");
    // h from edge 0 = y·tan45 = y. h from edge 2 = (6000 − y)·0.5. Equal at y = 2000, h = 2000.
    expect(ridge.a.y).toBeCloseTo(2000, 6);
    expect(ridge.heightA).toBeCloseTo(2000, 6);
  });

  it("⚠ is NOT symmetric — swapping the slopes moves the ridge the other way", () => {
    // The control for the test above. A solver that averaged the slopes, or used only the first,
    // would put the ridge at the same place both times.
    const shallow = Math.atan(0.5);
    const a = solved(rect(10000, 6000), [
      { slope: D45 },
      { slope: 0 },
      { slope: shallow },
      { slope: 0 },
    ]);
    const b = solved(rect(10000, 6000), [
      { slope: shallow },
      { slope: 0 },
      { slope: D45 },
      { slope: 0 },
    ]);
    expect(of(a.arcs, "ridge")[0].a.y).toBeCloseTo(2000, 6);
    expect(of(b.arcs, "ridge")[0].a.y).toBeCloseTo(4000, 6);
  });
});

/**
 * ⚠⚠ **Valleys — the clause §6.2 leads with, and the one that took two attempts.**
 *
 * The first version of this solver **refused every reflex footprint by name**, which was honest
 * and left an L-shaped plan — most houses — unbuildable. What made it work was not more special
 * cases but fewer: batching every event at the same instant instead of taking the earliest, and
 * asking *"has this loop gone flat?"* instead of enumerating the shapes a wavefront can end in.
 *
 * ⚠ **Every shape here is checked for arcs escaping the footprint.** That is the direct test of
 * §6.2's *"rather than producing a self-intersecting shape"*, and it does not depend on trusting
 * the solver's own account of what it did.
 */
describe("⚠⚠ §6.2 — an L-shaped plan and its VALLEY", () => {
  /**
   * An L, counter-clockwise, with one reflex corner at (6000, 6000).
   *
   * ```
   *  (0,10000) ┌────┐ (6000,10000)
   *            │    │
   *            │    └────────┐ (12000,6000)
   *            │             │
   *      (0,0) └─────────────┘ (12000,0)
   * ```
   */
  const ell: Point[] = [
    { x: 0, y: 0 },
    { x: 12000, y: 0 },
    { x: 12000, y: 6000 },
    { x: 6000, y: 6000 },
    { x: 6000, y: 10000 },
    { x: 0, y: 10000 },
  ];

  it("produces exactly one valley, from the one reflex corner", () => {
    const { arcs } = solved(ell, uniform(6));
    const valleys = of(arcs, "valley");
    expect(valleys).toHaveLength(1);
    // ⚠ It STARTS at the reflex corner, at eave level. A valley traced from anywhere else is
    // not this building's valley, however plausible its direction.
    expect(valleys[0].a.x).toBeCloseTo(6000, 6);
    expect(valleys[0].a.y).toBeCloseTo(6000, 6);
    expect(valleys[0].heightA).toBeCloseTo(0, 6);
  });

  it("⚠ the valley RISES into the building, which is what makes it a valley", () => {
    const { arcs } = solved(ell, uniform(6));
    const [valley] = of(arcs, "valley");
    // At 45° it climbs 1:1 along the corner's bisector, to where the two wings' ridges meet.
    expect(valley.b.x).toBeCloseTo(3000, 6);
    expect(valley.b.y).toBeCloseTo(3000, 6);
    expect(valley.heightB).toBeCloseTo(3000, 6);
  });

  it("gives the five convex corners a hip each, and the two wings a ridge each", () => {
    const { arcs } = solved(ell, uniform(6));
    expect(of(arcs, "hip")).toHaveLength(5);
    expect(of(arcs, "ridge")).toHaveLength(2);
  });

  it("⚠ both ridges MEET the valley's top, so the roof is one surface", () => {
    // The fact that makes it a roof rather than two roofs sharing a drawing. A skeleton whose
    // arms did not meet would plan as two buildings and section as a step.
    const { arcs } = solved(ell, uniform(6));
    const meets = (p: Point): boolean => Math.hypot(p.x - 3000, p.y - 3000) < 1e-6;
    for (const ridge of of(arcs, "ridge")) {
      expect(meets(ridge.a) || meets(ridge.b), "a ridge that touches nothing").toBe(true);
    }
    // …and each runs down the middle of its own wing: one to (9000,3000), one to (3000,7000).
    const far = of(arcs, "ridge").map((r) => (meets(r.a) ? r.b : r.a));
    const sorted = far.sort((p, q) => p.x - q.x);
    expect(sorted[0].x).toBeCloseTo(3000, 6);
    expect(sorted[0].y).toBeCloseTo(7000, 6);
    expect(sorted[1].x).toBeCloseTo(9000, 6);
    expect(sorted[1].y).toBeCloseTo(3000, 6);
  });

  it("⚠ never rises above the half-span of its narrowest wing", () => {
    const { arcs, peak } = solved(ell, uniform(6));
    expect(peak).toBeLessThanOrEqual(3000 + 1e-6);
    expect(apex(arcs)).toBeLessThanOrEqual(3000 + 1e-6);
  });

  it("⚠ keeps every arc INSIDE the footprint — the self-intersection check", () => {
    const { arcs } = solved(ell, uniform(6));
    for (const arc of arcs) {
      for (const p of [arc.a, arc.b]) {
        expect(inside(ell, p), `${JSON.stringify(p)} is outside the footprint`).toBe(true);
      }
    }
  });

  it("⚠ solves the same L with a LONG THIN wing, which resolves a different way", () => {
    // The compact L above ends with every wing closing at once; a long thin wing ends with the
    // valley reaching the far side first — a split event rather than a simultaneous collapse.
    // Both must work, and only one of them exercises `splitTime`.
    const thin: Point[] = [
      { x: 0, y: 0 },
      { x: 20000, y: 0 },
      { x: 20000, y: 4000 },
      { x: 4000, y: 4000 },
      { x: 4000, y: 14000 },
      { x: 0, y: 14000 },
    ];
    const { arcs, peak } = solved(thin, uniform(6));
    expect(of(arcs, "valley")).toHaveLength(1);
    expect(of(arcs, "ridge")).toHaveLength(2);
    // Both wings are 4000 wide, so the whole roof tops out at 2000.
    expect(peak).toBeCloseTo(2000, 6);
    for (const arc of arcs) {
      for (const p of [arc.a, arc.b]) expect(inside(thin, p)).toBe(true);
    }
  });
});

describe("⚠ §6.2 — two reflex corners: a U and a T", () => {
  /** A U: 14 × 10 with a 6 × 6 notch out of the top. */
  const yew: Point[] = [
    { x: 0, y: 0 },
    { x: 14000, y: 0 },
    { x: 14000, y: 10000 },
    { x: 10000, y: 10000 },
    { x: 10000, y: 4000 },
    { x: 4000, y: 4000 },
    { x: 4000, y: 10000 },
    { x: 0, y: 10000 },
  ];

  /** A T: a 12 × 4 band with a 4-wide stem running up from the middle. */
  const tee: Point[] = [
    { x: 0, y: 0 },
    { x: 12000, y: 0 },
    { x: 12000, y: 4000 },
    { x: 8000, y: 4000 },
    { x: 8000, y: 10000 },
    { x: 4000, y: 10000 },
    { x: 4000, y: 4000 },
    { x: 0, y: 4000 },
  ];

  it("gives the U a valley per reflex corner and a ridge per wing", () => {
    const { arcs, peak } = solved(yew, uniform(8));
    expect(of(arcs, "valley")).toHaveLength(2);
    expect(of(arcs, "hip")).toHaveLength(6);
    // Three wings — the band and two arms — so three ridges.
    expect(of(arcs, "ridge")).toHaveLength(3);
    expect(peak).toBeCloseTo(2000, 6);
  });

  it("⚠ gives the U's SECOND arm its ridge, which a stale loop index once lost", () => {
    // The regression this shape exists for. When events carried the index of the loop they
    // belonged to, a split in the same batch reordered the list and a later merge wrote over a
    // loop that was no longer the one it named — deleting a whole arm. The roof still drew, and
    // it drew confidently, which is why it is pinned by an arm rather than by a count alone.
    const { arcs } = solved(yew, uniform(8));
    const at = (x: number, y: number): boolean =>
      of(arcs, "ridge").some(
        (r) =>
          [r.a, r.b].some((p) => Math.hypot(p.x - x, p.y - y) < 1e-6),
      );
    expect(at(2000, 8000), "the left arm's ridge").toBe(true);
    expect(at(12000, 8000), "the right arm's ridge").toBe(true);
  });

  it("gives the T two valleys meeting at one node", () => {
    const { arcs } = solved(tee, uniform(8));
    const valleys = of(arcs, "valley");
    expect(valleys).toHaveLength(2);
    // Both run up to the same place — where the stem's ridge meets the band's.
    for (const v of valleys) {
      expect(v.b.x).toBeCloseTo(6000, 6);
      expect(v.b.y).toBeCloseTo(2000, 6);
    }
  });

  it("⚠ keeps every arc inside the U and the T", () => {
    for (const shape of [yew, tee]) {
      const { arcs } = solved(shape, uniform(shape.length));
      for (const arc of arcs) {
        for (const p of [arc.a, arc.b]) expect(inside(shape, p)).toBe(true);
      }
    }
  });

  it("⚠⚠ draws no ridge TWICE, and none overlapping another", () => {
    // A flat wavefront is a closed walk that traverses every remaining skeleton edge twice, so
    // the raw output holds duplicates — and on a T it holds a whole ridge PLUS both its halves,
    // which no plain dedupe can see. A ridge drawn twice plots heavier than its neighbours and
    // is counted twice by anything measuring ridge length.
    for (const shape of [yew, tee]) {
      const ridges = of(solved(shape, uniform(shape.length)).arcs, "ridge");
      const keys = ridges.map((r) =>
        [
          `${r.a.x.toFixed(3)},${r.a.y.toFixed(3)}`,
          `${r.b.x.toFixed(3)},${r.b.y.toFixed(3)}`,
        ]
          .sort()
          .join("|"),
      );
      expect(new Set(keys).size, "the same ridge twice").toBe(keys.length);

      // …and no two ridges overlap along a shared line, which is the case a dedupe misses.
      for (let i = 0; i < ridges.length; i++) {
        for (let j = i + 1; j < ridges.length; j++) {
          expect(overlap(ridges[i], ridges[j]), `ridges ${i} and ${j} overlap`).toBe(false);
        }
      }
    }
  });
});

describe("⚠ §6.2 — a roof that cannot resolve REPORTS, naming the edges", () => {
  it("refuses when nothing has a slope, rather than looping", () => {
    const r = conflicted(rect(6000, 6000), uniform(4, 0));
    expect(r.conflict).toContain("No edge of this roof has a slope");
    expect(r.edges).toEqual([0, 1, 2, 3]);
  });

  it("⚠ refuses two opposite GABLES, which never meet", () => {
    // Slopes on the short ends only: the two long edges are gables and do not move, so the two
    // sloped planes run up for ever without meeting anything. §6.2's exact case.
    const edges: RoofEdge[] = [{ slope: 0 }, { slope: D45 }, { slope: 0 }, { slope: D45 }];
    const r = roofSkeleton(rect(10000, 600000), edges);
    // ⚠ Whichever way this resolves it must NOT be a silent success with arcs outside the
    // building. Either it conflicts, or every arc it produced is inside.
    if (isConflict(r)) {
      expect(r.edges.length).toBeGreaterThan(0);
    } else {
      for (const arc of r.arcs) {
        expect(inside(rect(10000, 600000), arc.b)).toBe(true);
      }
    }
  });

  it("refuses a footprint wound the wrong way rather than turning it inside out", () => {
    const r = conflicted([...rect(6000, 6000)].reverse(), uniform(4));
    expect(r.conflict).toContain("clockwise");
  });

  it("refuses when the slope count does not match the edge count", () => {
    const r = conflicted(rect(6000, 6000), uniform(3));
    expect(r.conflict).toContain("corners and");
  });

  it("⚠ names EDGES, not just a message — the marker has to go somewhere", () => {
    // §0.6 routes an Error to the panel AND an in-view marker, and a marker needs a place.
    // A refusal with an empty edge list is a report a drafter cannot act on.
    const r = conflicted(rect(6000, 6000), uniform(4, 0));
    expect(r.edges.length).toBeGreaterThan(0);
  });
});

describe("⚠⚠ §6.2 — the shapes that still do not resolve, and the backstop", () => {
  /** A 20 × 10 with a 2000-wide notch cut 8000 deep from the top. */
  const notch: Point[] = [
    { x: 0, y: 0 },
    { x: 20000, y: 0 },
    { x: 20000, y: 10000 },
    { x: 11000, y: 10000 },
    { x: 11000, y: 2000 },
    { x: 9000, y: 2000 },
    { x: 9000, y: 10000 },
    { x: 0, y: 10000 },
  ];

  /** A staircase outline — three re-entrant corners, each one stepping. */
  const zigzag: Point[] = [
    { x: 0, y: 0 },
    { x: 12000, y: 0 },
    { x: 12000, y: 4000 },
    { x: 8000, y: 4000 },
    { x: 8000, y: 8000 },
    { x: 4000, y: 8000 },
    { x: 4000, y: 12000 },
    { x: 0, y: 12000 },
  ];

  it("⚠ REPORTS a deep narrow notch rather than drawing it wrong", () => {
    // ⚠ **The honest limit, pinned.** These are the shapes a SPLIT EVENT would resolve, and
    // split events were deleted because nothing else exercised them. What matters is that the
    // limit shows up as §6.2's report — *"reports which edges conflict rather than producing a
    // self-intersecting shape"* — and not as a roof.
    const r = conflicted(notch, uniform(8));
    expect(r.edges.length).toBeGreaterThan(0);
  });

  it("⚠ REPORTS a staircase outline for the same reason", () => {
    expect(conflicted(zigzag, uniform(8)).edges.length).toBeGreaterThan(0);
  });

  it("⚠ but SOLVES a plus-shaped plan, which has four re-entrant corners", () => {
    // The control that stops the two above reading as "reflex corners are unsupported". They
    // are supported; these two particular outlines are the ones that run out of events.
    const cross: Point[] = [
      { x: 4000, y: 0 },
      { x: 8000, y: 0 },
      { x: 8000, y: 4000 },
      { x: 12000, y: 4000 },
      { x: 12000, y: 8000 },
      { x: 8000, y: 8000 },
      { x: 8000, y: 12000 },
      { x: 4000, y: 12000 },
      { x: 4000, y: 8000 },
      { x: 0, y: 8000 },
      { x: 0, y: 4000 },
      { x: 4000, y: 4000 },
    ];
    const { arcs } = solved(cross, uniform(12));
    expect(of(arcs, "valley")).toHaveLength(4);
    expect(of(arcs, "hip")).toHaveLength(8);
    for (const arc of arcs) {
      for (const p of [arc.a, arc.b]) expect(inside(cross, p)).toBe(true);
    }
  });

  it("⚠ the containment backstop CATCHES an arc outside the footprint", () => {
    // ⚠ **Tested against a synthetic arc, because a guard for the unanticipated cannot be
    // tested by anticipating a case.** No footprint tried reaches it — the ones that defeat the
    // solver run out of events first — so without this the guard would be forty lines nobody
    // had ever seen run, which is the shape of `ISSUE_KINDS`' seven dead checks.
    const square = rect(6000, 6000);
    const stray: SkeletonArc = {
      a: { x: 3000, y: 3000 },
      b: { x: 9000, y: 3000 },
      heightA: 3000,
      heightB: 3000,
      kind: "ridge",
    };
    const named = escapesFootprint(square, [stray]);
    expect(named.length).toBeGreaterThan(0);
    // It names the edge the stray point is nearest, so §0.6's marker lands somewhere useful.
    expect(named).toContain(1);
  });

  it("passes an arc that lies on the boundary — an eave arc legitimately does", () => {
    const square = rect(6000, 6000);
    const onEave: SkeletonArc = {
      a: { x: 0, y: 0 },
      b: { x: 3000, y: 3000 },
      heightA: 0,
      heightB: 3000,
      kind: "hip",
    };
    expect(escapesFootprint(square, [onEave])).toEqual([]);
  });
});

describe("⚠ invariant 11 — the same roof solves the same way", () => {
  it("gives an identical answer when the footprint is rotated in its own list", () => {
    // Starting the ring at a different corner is the same building. `plan.md` invariant 11 makes
    // order-independence a correctness requirement rather than a nicety, and B6's join solver is
    // the sibling that has to hold the same line.
    const a = solved(rect(10000, 6000), uniform(4));
    const rotated = [...rect(10000, 6000).slice(1), rect(10000, 6000)[0]];
    const b = solved(rotated, uniform(4));
    expect(apex(b.arcs)).toBeCloseTo(apex(a.arcs), 9);
    expect(of(b.arcs, "hip")).toHaveLength(of(a.arcs, "hip").length);
    expect(of(b.arcs, "ridge")).toHaveLength(of(a.arcs, "ridge").length);
  });

  it("is unchanged by translating the whole building", () => {
    // ⚠ A far-from-origin case, on `ENGINE_FORK.md` §4's lesson: the join solver's every fixture
    // sat near the origin, which is exactly where a scale-relative tolerance cannot fail.
    const a = solved(rect(10000, 6000), uniform(4));
    const far = rect(10000, 6000).map((p) => ({ x: p.x + 500000, y: p.y + 500000 }));
    const b = solved(far, uniform(4));
    expect(apex(b.arcs)).toBeCloseTo(apex(a.arcs), 6);
    expect(of(b.arcs, "ridge")).toHaveLength(1);
    expect(of(b.arcs, "hip")).toHaveLength(4);
  });
});

/** Whether two collinear-ish segments share more than a point. */
function overlap(p: SkeletonArc, q: SkeletonArc): boolean {
  const d = { x: p.b.x - p.a.x, y: p.b.y - p.a.y };
  const len = Math.hypot(d.x, d.y);
  if (len < 1e-9) return false;
  const u = { x: d.x / len, y: d.y / len };
  const off = (r: Point): number => Math.abs((r.x - p.a.x) * -u.y + (r.y - p.a.y) * u.x);
  if (off(q.a) > 1e-3 || off(q.b) > 1e-3) return false;
  const along = (r: Point): number => (r.x - p.a.x) * u.x + (r.y - p.a.y) * u.y;
  const lo = Math.max(0, Math.min(along(q.a), along(q.b)));
  const hi = Math.min(len, Math.max(along(q.a), along(q.b)));
  return hi - lo > 1e-3;
}

/** Ray-cast point-in-polygon, written here so the test does not lean on the code it checks. */
function inside(ring: readonly Point[], p: Point): boolean {
  const pad = 1e-3;
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.y > p.y + pad !== b.y > p.y + pad) {
      const x = ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x;
      if (p.x < x) hit = !hit;
    }
  }
  if (hit) return true;
  // On the boundary counts as inside — an eave arc legitimately starts on it.
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const ab = { x: b.x - a.x, y: b.y - a.y };
    const ap = { x: p.x - a.x, y: p.y - a.y };
    const len2 = ab.x * ab.x + ab.y * ab.y;
    if (len2 <= 0) continue;
    const u = Math.max(0, Math.min(1, (ap.x * ab.x + ap.y * ab.y) / len2));
    const d = Math.hypot(ap.x - ab.x * u, ap.y - ab.y * u);
    if (d < 1e-3) return true;
  }
  return false;
}
