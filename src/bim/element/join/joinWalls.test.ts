/**
 * B6's join subsystem — **Phase 1's exit gate, and the tests that decide whether it is
 * met.**
 *
 * §4.3 sets the bar itself: *"the result does not depend on which wall was drawn first. Two
 * identical models built in different orders produce identical joins. **This is testable and
 * is treated as a correctness requirement, not a nicety.**"* That test is in here, and it is
 * the one that matters most.
 */

import { describe, expect, it } from "vitest";
import { dist } from "../../../engine/geometry/vec";
import { joinWalls, type JoinStyle } from "./joinWalls";
import { findJunctions, singleLayer, type WallGeom } from "./junctions";
import type { LayerFunction } from "../wallType";
import { insideInterval, subtractIntervals, wallQuad } from "./clip";

const P = (x: number, y: number) => ({ x, y });
/** A one-layer wall, which is what every test here used before §4.2's stack existed. */
const w = (
  id: string,
  start: { x: number; y: number },
  end: { x: number; y: number },
  half = 100,
): WallGeom => singleLayer(id, start, end, half);

/** An L: east along the x axis, then north. */
const cornerPair = () => [w("a", P(0, 0), P(5000, 0)), w("b", P(5000, 0), P(5000, 4000))];

describe("junction detection classifies the three cases §4.3 names", () => {
  it("finds a corner where two ends coincide", () => {
    const js = findJunctions(cornerPair());
    expect(js).toHaveLength(1);
    expect(js[0].kind).toBe("corner");
    expect(js[0].point).toEqual(P(5000, 0));
  });

  it("finds a tee where an end lands on an interior", () => {
    const js = findJunctions([w("a", P(0, 0), P(5000, 0)), w("b", P(2500, 0), P(2500, 3000))]);
    expect(js).toHaveLength(1);
    expect(js[0].kind).toBe("tee");
    // The through wall is recorded as such, which is what decides who wins. Wall `b` is
    // drawn away from the junction, so it is its START that is here.
    expect(js[0].members.map((m) => m.at).sort()).toEqual(["start", "through"].sort());
  });

  it("finds a cross where two interiors meet", () => {
    const js = findJunctions([w("a", P(0, 0), P(5000, 0)), w("b", P(2500, -2000), P(2500, 2000))]);
    expect(js).toHaveLength(1);
    expect(js[0].kind).toBe("cross");
    expect(js[0].point.x).toBeCloseTo(2500);
  });

  it("⚠ classifies an endpoint touch as a CORNER even though it is also a crossing", () => {
    // The order of the tests IS the classification. Getting it wrong would trim a wall that
    // should have mitred — §4.3's "plausible wrong result".
    const js = findJunctions(cornerPair());
    expect(js[0].kind).toBe("corner");
  });

  it("finds nothing between walls that do not touch", () => {
    expect(findJunctions([w("a", P(0, 0), P(1000, 0)), w("b", P(0, 5000), P(1000, 5000))])).toEqual(
      [],
    );
  });

  it("tolerates human-typed coordinates a hair apart", () => {
    // ⚠ 0.1 units, not 1e-9: a corner that silently failed to join because two points
    // differed in the ninth decimal is the most infuriating failure available here.
    const js = findJunctions([w("a", P(0, 0), P(5000, 0)), w("b", P(5000.05, 0), P(5000, 4000))]);
    expect(js).toHaveLength(1);
    expect(js[0].kind).toBe("corner");
  });
});

describe("⚠⚠ JOIN_TOLERANCE is a DISTANCE, and it stays one far from the origin", () => {
  /**
   * ⚠ **The regression these tests exist for, and why none of the others could have caught
   * it.** `findJunctions` compared endpoints with `pointsEqual(a, b, JOIN_TOLERANCE)`, and
   * Draft's `eq` is **scale-relative** — `diff <= eps * max(|a|,|b|)`. That is correct for
   * `EPS = 1e-9`, which is a ratio, and catastrophic for `0.1`, which is a tenth of a
   * millimetre: the effective tolerance became **10% of the coordinate**.
   *
   * Every fixture above sits within a few metres of the origin and every pair either meets
   * exactly or misses by a lot, so all of them passed. The failure needs a gap that is
   * **large in millimetres and small relative to the coordinate** — which describes a real
   * building set out on a site grid, and describes no fixture anyone writes near 0,0.
   *
   * It was found by pushing a mass face in the running app. Fifth time in this project that
   * a defect has been invisible to a green suite (`NEXT_SESSION_PROMPT.md`).
   */
  it("does not join two walls a METRE apart at x = 10,000", () => {
    const js = findJunctions([
      w("a", P(0, 0), P(9016, 0)),
      w("b", P(10000, 0), P(12000, 0)),
    ]);
    expect(js).toEqual([]);
  });

  it("does not join two walls TEN metres apart at x = 100,000", () => {
    // The tolerance grew with the coordinate, so the further out a building was set, the
    // more wrong it got. A site grid at 100 m joined walls 10 m apart.
    const js = findJunctions([
      w("a", P(0, 0), P(90000, 0)),
      w("b", P(100000, 0), P(120000, 0)),
    ]);
    expect(js).toEqual([]);
  });

  it("STILL joins a corner far from the origin, to the same tenth of a millimetre", () => {
    // ⚠ The other half, and the reason the fix is not simply a smaller epsilon: the
    // tolerance exists so a hand-typed coordinate a fraction out still joins. That has to
    // keep working at x = 100,000, where a relative epsilon would have been *more* generous
    // and an absolute one is unchanged.
    const js = findJunctions([
      w("a", P(0, 0), P(100000, 0)),
      w("b", P(100000.05, 0), P(100000, 4000)),
    ]);
    expect(js).toHaveLength(1);
    expect(js[0].kind).toBe("corner");
  });

  it("refuses a corner just outside the tolerance, wherever it is", () => {
    // 0.2 apart — twice the tolerance — near the origin and far from it, same answer.
    expect(findJunctions([w("a", P(0, 0), P(1000, 0)), w("b", P(1000.2, 0), P(1000, 900))])).toEqual([]);
    expect(
      findJunctions([w("a", P(0, 0), P(500000, 0)), w("b", P(500000.2, 0), P(500000, 900))]),
    ).toEqual([]);
  });
});

describe("a corner MITRES — the thing users judge the product by", () => {
  it("brings the outer faces to a point and cuts the inner ones back", () => {
    const { walls, failures } = joinWalls(cornerPair());
    expect(failures).toEqual([]);

    const a = walls.find((x) => x.id === "a")!;
    const b = walls.find((x) => x.id === "b")!;
    // Each face is still one unbroken run — a corner extends and trims, it does not split.
    expect(a.boundaries[0]).toHaveLength(1);
    expect(a.boundaries[1]).toHaveLength(1);

    // The outer corner of this L is at (5100, -100); the inner at (4900, 100).
    const corners = [...a.boundaries.flat(), ...b.boundaries.flat()].flatMap((s) => [s.start, s.end]);
    expect(corners.some((p) => dist(p, P(5100, -100)) < 1e-6)).toBe(true);
    expect(corners.some((p) => dist(p, P(4900, 100)) < 1e-6)).toBe(true);
  });

  it("⚠ pairs the right faces regardless of how each wall was DRAWN", () => {
    // The subtle one. Wall `b` is drawn *towards* the corner instead of away from it, so its
    // stored direction is reversed and its `f0` is on the other side of the walk. If the
    // pairing rule ignored that, this corner would mitre to the wrong points — and it would
    // look fine on the other three orientations.
    const reversed = [w("a", P(0, 0), P(5000, 0)), w("b", P(5000, 4000), P(5000, 0))];
    const { walls } = joinWalls(reversed);
    const corners = walls.flatMap((x) => x.boundaries.flat()).flatMap((s) => [s.start, s.end]);
    expect(corners.some((p) => dist(p, P(5100, -100)) < 1e-6)).toBe(true);
    expect(corners.some((p) => dist(p, P(4900, 100)) < 1e-6)).toBe(true);
  });

  it("solves corners between walls of DIFFERENT thickness (§4.3)", () => {
    const { walls, failures } = joinWalls([
      w("a", P(0, 0), P(5000, 0), 100),
      w("b", P(5000, 0), P(5000, 4000), 250),
    ]);
    expect(failures).toEqual([]);
    const corners = walls.flatMap((x) => x.boundaries.flat()).flatMap((s) => [s.start, s.end]);
    // Outer corner takes a's offset in y and b's in x.
    expect(corners.some((p) => dist(p, P(5250, -100)) < 1e-6)).toBe(true);
  });

  it("honours a `butt` override by moving only the incoming wall", () => {
    const before = joinWalls(cornerPair());
    const butted = joinWalls(cornerPair(), () => "butt" as JoinStyle);
    const aBefore = before.walls.find((x) => x.id === "a")!.boundaries[0][0];
    const aButted = butted.walls.find((x) => x.id === "a")!.boundaries[0][0];
    // `a` is the wall that runs on; under `butt` its face is untouched.
    expect(aButted).not.toEqual(aBefore);
  });

  it("leaves everything alone when the join is disallowed", () => {
    const { walls } = joinWalls(cornerPair(), () => "none" as JoinStyle);
    const a = walls.find((x) => x.id === "a")!;
    // Full length, unmitred: the faces run past each other, which is what "disallow" means.
    expect(dist(a.boundaries[0][0].start, a.boundaries[0][0].end)).toBeCloseTo(5000);
  });
});

describe("⚠ an unsolvable join is REPORTED, not approximated (§4.3)", () => {
  it("reports two walls meeting end-to-end in a straight line", () => {
    const { failures } = joinWalls([w("a", P(0, 0), P(1000, 0)), w("b", P(1000, 0), P(2000, 0))]);
    expect(failures).toHaveLength(1);
    expect(failures[0].reason).toContain("no corner to clean up");
    // ⚠ And it says what to DO — invariant 8: a refusal is a message with a reason.
    expect(failures[0].reason).toContain("Join them into one wall");
  });

  it("does not invent geometry for the case it cannot solve", () => {
    const { walls } = joinWalls([w("a", P(0, 0), P(1000, 0)), w("b", P(1000, 0), P(2000, 0))]);
    // Both walls keep their honest full-length faces rather than being mitred to infinity.
    for (const x of walls) {
      expect(dist(x.boundaries[0][0].start, x.boundaries[0][0].end)).toBeCloseTo(1000);
    }
  });
});

describe("a tee interrupts the through wall's near face", () => {
  it("splits that face into two runs and stops the incoming wall", () => {
    const { walls, failures } = joinWalls([
      w("a", P(0, 0), P(5000, 0)),
      w("b", P(2500, 0), P(2500, 3000)),
    ]);
    expect(failures).toEqual([]);
    const a = walls.find((x) => x.id === "a")!;
    const b = walls.find((x) => x.id === "b")!;

    // ⚠ A hole in the middle of a line, which is what no amount of endpoint trimming
    // produces — it is why `clip.ts` exists beside the mitre.
    const runCounts = [a.boundaries[0].length, a.boundaries[1].length].sort();
    expect(runCounts).toEqual([1, 2]);

    // The incoming wall stops at the through wall's face rather than at its centre line.
    const bEnds = b.boundaries.flat().flatMap((s) => [s.start, s.end]);
    expect(bEnds.some((p) => Math.abs(p.y - 100) < 1e-6)).toBe(true);
  });

  it("makes the gap exactly the incoming wall's thickness", () => {
    const { walls } = joinWalls([
      w("a", P(0, 0), P(5000, 0)),
      w("b", P(2500, 0), P(2500, 3000), 150),
    ]);
    const a = walls.find((x) => x.id === "a")!;
    const split = a.boundaries.find((f) => f.length === 2)!;
    const gap = dist(split[0].end, split[1].start);
    expect(gap).toBeCloseTo(300); // 2 × 150
  });
});

describe("a cross interrupts both walls", () => {
  it("splits all four faces", () => {
    const { walls, failures } = joinWalls([
      w("a", P(0, 0), P(5000, 0)),
      w("b", P(2500, -2000), P(2500, 2000)),
    ]);
    expect(failures).toEqual([]);
    for (const x of walls) {
      expect(x.boundaries[0]).toHaveLength(2);
      expect(x.boundaries[1]).toHaveLength(2);
    }
  });
});

describe("⚠⚠ ORDER-INDEPENDENCE — §4.3 calls this a correctness requirement", () => {
  /** A closed rectangular room, four walls, described once. */
  const room = (): WallGeom[] => [
    w("w1", P(0, 0), P(5000, 0)),
    w("w2", P(5000, 0), P(5000, 4000)),
    w("w3", P(5000, 4000), P(0, 4000)),
    w("w4", P(0, 4000), P(0, 0)),
  ];

  it("gives byte-identical geometry for every ordering of the same four walls", () => {
    // Not two orderings — several, including reversals, because an order bug can survive one
    // swap. The result is compared as JSON, which is the strongest form of "identical".
    const reference = JSON.stringify(joinWalls(room()));
    const orderings: WallGeom[][] = [
      [...room()].reverse(),
      [room()[2], room()[0], room()[3], room()[1]],
      [room()[1], room()[3], room()[2], room()[0]],
      [room()[3], room()[2], room()[1], room()[0]],
    ];
    for (const [i, ordering] of orderings.entries()) {
      expect(JSON.stringify(joinWalls(ordering)), `ordering ${i} differs`).toBe(reference);
    }
  });

  it("closes all four corners of that room", () => {
    const { walls, failures } = joinWalls(room());
    expect(failures).toEqual([]);
    // Every face is one unbroken run: four corners, no tees, nothing interrupted.
    for (const x of walls) {
      expect(x.boundaries[0]).toHaveLength(1);
      expect(x.boundaries[1]).toHaveLength(1);
    }
    // The outer rectangle's corners are all present.
    const pts = walls.flatMap((x) => x.boundaries.flat()).flatMap((s) => [s.start, s.end]);
    for (const expected of [P(-100, -100), P(5100, -100), P(5100, 4100), P(-100, 4100)]) {
      expect(pts.some((p) => dist(p, expected) < 1e-6), `missing ${JSON.stringify(expected)}`).toBe(
        true,
      );
    }
  });

  it("is order-independent for a plan with a tee AND a cross in it", () => {
    // The clipping path is the one where order-dependence would hide, because two clips on
    // one face have to merge rather than be applied in sequence.
    const messy = (): WallGeom[] => [
      w("m1", P(0, 0), P(8000, 0)),
      w("m2", P(2000, 0), P(2000, 3000)),
      w("m3", P(5000, -1500), P(5000, 1500)),
      w("m4", P(8000, 0), P(8000, 3000)),
    ];
    const reference = JSON.stringify(joinWalls(messy()));
    expect(JSON.stringify(joinWalls([...messy()].reverse()))).toBe(reference);
    const shuffled = messy();
    expect(JSON.stringify(joinWalls([shuffled[2], shuffled[0], shuffled[3], shuffled[1]]))).toBe(
      reference,
    );
  });
});

describe("the clipper's own arithmetic", () => {
  it("finds the interval of a line inside a wall body", () => {
    const quad = wallQuad(P(2500, -2000), P(2500, 2000), 150)!;
    const inside = insideInterval(P(0, 0), P(5000, 0), quad)!;
    expect(inside.from).toBeCloseTo((2500 - 150) / 5000);
    expect(inside.to).toBeCloseTo((2500 + 150) / 5000);
  });

  it("returns null for a line that misses", () => {
    const quad = wallQuad(P(2500, 5000), P(2500, 6000), 150)!;
    expect(insideInterval(P(0, 0), P(5000, 0), quad)).toBeNull();
  });

  it("⚠ merges overlapping cuts rather than leaving a sliver between them", () => {
    // Two walls crossing at nearly the same place must leave ONE gap. Two slivers with a
    // sub-micron line between them plot as a smudge nobody can explain.
    const kept = subtractIntervals([
      { from: 0.4, to: 0.5 },
      { from: 0.45, to: 0.55 },
    ]);
    expect(kept).toEqual([
      { from: 0, to: 0.4 },
      { from: 0.55, to: 1 },
    ]);
  });

  it("is insensitive to the order the cuts arrive in", () => {
    const a = subtractIntervals([
      { from: 0.1, to: 0.2 },
      { from: 0.6, to: 0.7 },
    ]);
    const b = subtractIntervals([
      { from: 0.6, to: 0.7 },
      { from: 0.1, to: 0.2 },
    ]);
    expect(a).toEqual(b);
  });

  it("keeps nothing when a cut covers everything", () => {
    expect(subtractIntervals([{ from: -0.5, to: 1.5 }])).toEqual([]);
  });
});

describe("⚠ §4.3's layer rule — matching functions join THROUGH, others butt", () => {
  /** A wall from an explicit boundary stack, exterior first. */
  const layered = (
    id: string,
    start: { x: number; y: number },
    end: { x: number; y: number },
    layers: readonly { t: number; f: LayerFunction }[],
  ): WallGeom => {
    const total = layers.reduce((s, l) => s + l.t, 0);
    const boundaries = [total / 2];
    for (const l of layers) boundaries.push(boundaries[boundaries.length - 1] - l.t);
    return { id, start, end, boundaries, functions: layers.map((l) => l.f) };
  };

  /** Brick / cavity / block / plaster — the wall §4.3's example is about. */
  const cavity = [
    { t: 100, f: "finish" as LayerFunction },
    { t: 100, f: "thermal" as LayerFunction },
    { t: 100, f: "structure" as LayerFunction },
    { t: 100, f: "finish" as LayerFunction },
  ];

  it("runs EVERY boundary through when two identical types meet", () => {
    // The common case by far: a wall type meeting itself. All four functions match, so all five
    // boundaries mitre and nothing is interrupted.
    const { walls, failures } = joinWalls([
      layered("a", P(0, 0), P(5000, 0), cavity),
      layered("b", P(5000, 0), P(5000, 4000), cavity),
    ]);
    expect(failures).toEqual([]);
    for (const x of walls) {
      expect(x.boundaries).toHaveLength(5);
      for (const runs of x.boundaries) expect(runs).toHaveLength(1);
    }
  });

  it("⚠ mitres the blockwork core THROUGH and butts what does not match", () => {
    // §4.3's own example, in reverse: two stacks that agree on the outer finish and then
    // diverge. The finish matches (1 layer in from the left), so boundary 1 runs through; the
    // rest have no partner and butt.
    const other = [
      { t: 100, f: "finish" as LayerFunction },
      { t: 200, f: "structure" as LayerFunction },
    ];
    const { walls, failures } = joinWalls([
      layered("a", P(0, 0), P(5000, 0), cavity),
      layered("b", P(5000, 0), P(5000, 4000), other),
    ]);
    expect(failures).toEqual([]);

    const a = walls.find((x) => x.id === "a")!;
    // Its outer face and the boundary behind the matching finish layer both survive whole.
    expect(a.boundaries[0]).toHaveLength(1);
    expect(a.boundaries[1]).toHaveLength(1);
    // And the interior boundaries that had no partner were butted rather than mitred, so they
    // are shorter than the full 5000.
    const interior = a.boundaries[2][0];
    expect(dist(interior.start, interior.end)).toBeLessThan(5000);
  });

  it("always closes the outermost boundaries, matched functions or not", () => {
    // ⚠ The faces are not a layer. A corner whose outsides did not meet would leave a gap in
    // the plan, which is a drawing that says something false.
    const { walls } = joinWalls([
      layered("a", P(0, 0), P(5000, 0), [{ t: 200, f: "structure" }]),
      layered("b", P(5000, 0), P(5000, 4000), [{ t: 300, f: "finish" }]),
    ]);
    const pts = walls.flatMap((x) => x.boundaries.flat()).flatMap((s) => [s.start, s.end]);
    // Outer corner: a's -100 in y, b's +150 in x.
    expect(pts.some((p) => dist(p, P(5150, -100)) < 1e-6)).toBe(true);
  });

  it("stays order-independent with layered walls", () => {
    // The layer-matching path runs from both ends and could easily have become order-dependent.
    const room = (): WallGeom[] => [
      layered("w1", P(0, 0), P(5000, 0), cavity),
      layered("w2", P(5000, 0), P(5000, 4000), cavity),
      layered("w3", P(5000, 4000), P(0, 4000), cavity),
      layered("w4", P(0, 4000), P(0, 0), cavity),
    ];
    const reference = JSON.stringify(joinWalls(room()));
    expect(JSON.stringify(joinWalls([...room()].reverse()))).toBe(reference);
    const r = room();
    expect(JSON.stringify(joinWalls([r[2], r[0], r[3], r[1]]))).toBe(reference);
  });

  it("interrupts every boundary of both walls at a cross", () => {
    const { walls } = joinWalls([
      layered("a", P(0, 0), P(5000, 0), cavity),
      layered("b", P(2500, -2000), P(2500, 2000), cavity),
    ]);
    for (const x of walls) {
      // All five boundaries of each wall are split by the other's body.
      for (const runs of x.boundaries) expect(runs).toHaveLength(2);
    }
  });
});
