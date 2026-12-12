import { describe, expect, it } from "vitest";
import {
  clipEntity,
  clipPaths,
  isUsableLoop,
  loopBounds,
} from "./xclip";
import {
  makeCircle,
  makeLine,
  makeText,
  type Entity,
} from "./entity";
import { flattenBlockRef, refMatrix } from "./blockGeometry";
import { applyToPoint, invert } from "../geometry/mat";
import { makeBlockRefFields } from "./block";
import type { BlockRefEntity } from "./entity";
import type { Point } from "../geometry/vec";

/**
 * XCLIP's geometry (spec.md §7.5).
 *
 * The rule under test is one sentence — "a polygonal clipping boundary limits
 * what part of the reference is shown" — and the whole of the difficulty is in
 * the word POLYGONAL: a concave boundary means a straight line can leave and
 * re-enter, so "the part inside" is a set of pieces rather than a piece.
 */

/** A 10 × 10 square from the origin. */
const SQUARE: Point[] = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
];

/**
 * A U-shape: the same square with a slot cut DOWN from the top between x = 4
 * and x = 6, reaching y = 2. A horizontal line at y = 5 crosses it four times.
 *
 * ⚠ **The first version of this notched the RIGHT EDGE instead, and could not
 * see the thing it was written for.** A bite taken out of an edge leaves nothing
 * beyond it, so the line went in at x = 0 and stayed out from x = 3 — one piece,
 * which is exactly what the wrong rule also produces. The slot has to be
 * INTERIOR in x for "leaves and comes back" to be a state the fixture is in.
 */
const CONCAVE: Point[] = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 6, y: 10 },
  { x: 6, y: 2 },
  { x: 4, y: 2 },
  { x: 4, y: 10 },
  { x: 0, y: 10 },
];

const xs = (paths: Point[][]): number[][] => paths.map((p) => p.map((q) => q.x));

const refAt = (at: Point, clip?: { loop: Point[]; enabled: boolean }): BlockRefEntity =>
  ({
    id: "r1",
    layerId: "0",
    color: "BYLAYER",
    linetype: "BYLAYER",
    lineweight: -1,
    ...makeBlockRefFields("site", at),
    ...(clip ? { clip } : {}),
  }) as BlockRefEntity;

describe("clipping a path to a loop", () => {
  it("keeps a path that is wholly inside, unchanged", () => {
    const path = [[{ x: 2, y: 2 }, { x: 8, y: 8 }]];
    expect(clipPaths(path, SQUARE)).toEqual(path);
  });

  it("drops a path that is wholly outside", () => {
    expect(clipPaths([[{ x: 20, y: 20 }, { x: 30, y: 30 }]], SQUARE)).toEqual([]);
  });

  it("cuts a path at the boundary, keeping the inside end", () => {
    const out = clipPaths([[{ x: -5, y: 5 }, { x: 5, y: 5 }]], SQUARE);
    expect(xs(out)).toEqual([[0, 5]]);
  });

  it("cuts BOTH ends of a path that crosses right through", () => {
    const out = clipPaths([[{ x: -5, y: 5 }, { x: 15, y: 5 }]], SQUARE);
    expect(xs(out)).toEqual([[0, 10]]);
  });

  it("returns TWO pieces for a line that leaves a concave boundary and comes back", () => {
    // ⚠ This is the fixture the whole module exists for. A convex boundary
    // cannot tell "keep the inside" from "keep between the first and last
    // crossing" — both answers are the same segment. The notch parts them: the
    // right answer is two pieces with a gap, the wrong one is a single span
    // straight across the notch.
    const out = clipPaths([[{ x: -5, y: 5 }, { x: 15, y: 5 }]], CONCAVE);
    expect(xs(out)).toEqual([[0, 4], [6, 10]]);
  });

  it("gives the same answer walked RIGHT TO LEFT", () => {
    // ⚠ A mutation found this, and it is the shape this project keeps meeting:
    // the fixture was not symmetric, it was DIRECTIONAL, and only one direction
    // was tested. `pointInLoop`'s ray cast uses a strict `p.x < intersectX`, so
    // a point exactly on the LEFT edge reads inside and one on the RIGHT edge
    // reads outside. Testing the span's START point instead of its MIDPOINT
    // therefore happens to give the right answer for a left-to-right line and
    // the wrong one going back — it drops the whole inside piece. The midpoint
    // is strictly interior to a span with no crossings in it, so it is never on
    // the boundary and never has to break a tie.
    const out = clipPaths([[{ x: 15, y: 5 }, { x: -5, y: 5 }]], SQUARE);
    expect(xs(out)).toEqual([[10, 0]]);
  });

  it("emits no zero-length stub when a path STARTS on the boundary", () => {
    // ⚠ Also a mutation: nothing in the suite produced two coincident
    // parameters, so the guard that drops them could be deleted unnoticed. A
    // segment beginning exactly on an edge is the ordinary way to get one —
    // 0 and the crossing are the same number — and without the guard the result
    // carries a duplicated vertex, which is a degenerate segment for everything
    // downstream to trip over.
    const out = clipPaths([[{ x: 0, y: 5 }, { x: 5, y: 5 }]], SQUARE);
    expect(xs(out)).toEqual([[0, 5]]);
    expect(out[0]).toHaveLength(2);
  });

  it("counts a path with several segments as one run while it stays inside", () => {
    // Two segments both inside must come back JOINED, not as two paths — the
    // gap-splitting rule must fire on leaving the boundary and on nothing else.
    const out = clipPaths(
      [[{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 9, y: 1 }]],
      SQUARE,
    );
    expect(xs(out)).toEqual([[1, 5, 9]]);
  });

  it("passes everything through when the loop is not a region", () => {
    // Two points bound nothing. Clipping to it would silently delete the
    // drawing, which is the worst possible reading of a degenerate boundary.
    const path = [[{ x: 100, y: 100 }, { x: 200, y: 200 }]];
    expect(clipPaths(path, [{ x: 0, y: 0 }, { x: 1, y: 1 }])).toEqual(path);
    expect(isUsableLoop(SQUARE)).toBe(true);
    expect(isUsableLoop([{ x: 0, y: 0 }, { x: 1, y: 1 }])).toBe(false);
  });
});

describe("clipping an entity", () => {
  it("returns a wholly-inside entity UNTOUCHED, keeping its type", () => {
    // The case that covers almost everything in a real clipped reference, and
    // the reason a clipped drawing does not become a bag of polylines.
    const c = makeCircle("c1", { x: 5, y: 5 }, 2, "0");
    const out = clipEntity(c, SQUARE);
    expect(out).toHaveLength(1);
    expect(out[0]).toBe(c);
    expect(out[0].type).toBe("circle");
  });

  it("drops a wholly-outside entity", () => {
    expect(clipEntity(makeCircle("c2", { x: 50, y: 50 }, 2, "0"), SQUARE)).toEqual([]);
  });

  it("cuts a LINE exactly, because a line's flattening IS the line", () => {
    const out = clipEntity(makeLine("l1", { x: -5, y: 5 }, { x: 5, y: 5 }, "0"), SQUARE);
    expect(out).toHaveLength(1);
    expect(out[0].type).toBe("polyline");
    const pl = out[0] as Extract<Entity, { type: "polyline" }>;
    expect(pl.vertices.map((v) => [v.x, v.y])).toEqual([
      [0, 5],
      [5, 5],
    ]);
  });

  it("cuts a CURVE that straddles, and says so by becoming a polyline", () => {
    // The one fidelity cost this design has, asserted rather than left implicit:
    // an arc crossing the boundary comes back tessellated.
    // ⚠ Centred ON the boundary, not near it. The first version put an arc at
    // (0,5) with radius 4 whose every point was inside the square, so it came
    // back untouched and the assertion was testing the fast path it was written
    // to avoid.
    const c = makeCircle("c3", { x: 10, y: 5 }, 3, "0");
    const out = clipEntity(c, SQUARE);
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((e) => e.type === "polyline")).toBe(true);
    // Finely, not at `tessellateArc`'s eight-segment floor: a cut curve has to
    // still read as a curve. At tolerance 0 this whole circle is 8 segments and
    // the kept half would be about 5; at diagonal/1000 it is 42, so the kept
    // half is about 21. The threshold sits between the two answers, which is
    // the only place it can tell them apart.
    const total = out.reduce(
      (n, e) => n + (e as Extract<Entity, { type: "polyline" }>).vertices.length,
      0,
    );
    expect(total).toBeGreaterThan(15);
  });

  it("keeps a curve's own APPEARANCE on the pieces it becomes", () => {
    // A clipped piece is the same object seen through a window. Losing its
    // colour on the way through would make the cut visible as a colour change.
    const a = {
      ...makeCircle("c4", { x: 10, y: 5 }, 3, "L1"),
      color: "#ff0000",
      linetype: "Dashed",
      lineweight: 0.5,
    };
    const out = clipEntity(a, SQUARE);
    expect(out.every((e) => e.type === "polyline")).toBe(true);
    expect(out[0]).toMatchObject({ color: "#ff0000", linetype: "Dashed", lineweight: 0.5, layerId: "L1" });
  });

  it("keeps TEXT whole when its anchor is inside, and drops it whole when it is out", () => {
    // Clipping glyphs means turning a font into outlines, which nothing in Draft
    // does — so half a letter is not one of the available answers.
    const inside = makeText("t1", { x: 5, y: 5 }, "ROOM 1", 2.5, "0");
    const outside = makeText("t2", { x: 50, y: 5 }, "ROOM 2", 2.5, "0");
    expect(clipEntity(inside, SQUARE)).toEqual([inside]);
    expect(clipEntity(outside, SQUARE)).toEqual([]);
  });

  it("keeps text whose anchor is inside even though its box overruns", () => {
    // The rule is the ANCHOR, not the box, and the two disagree here — which is
    // the only fixture that can tell one rule from the other.
    const t = makeText("t3", { x: 9.5, y: 5 }, "A VERY LONG LABEL INDEED", 2.5, "0");
    expect(clipEntity(t, SQUARE)).toEqual([t]);
  });

  it("leaves everything alone when the boundary is not a region", () => {
    const l = makeLine("l2", { x: -5, y: 5 }, { x: 5, y: 5 }, "0");
    expect(clipEntity(l, [{ x: 0, y: 0 }])).toEqual([l]);
  });
});

describe("loop bounds", () => {
  it("box the loop, which is the cheap rejection every clip starts with", () => {
    expect(loopBounds(CONCAVE)).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 10 });
  });
});

describe("a clipped reference, through the one walk every consumer shares", () => {
  const lookup = () => ({
    id: "site",
    name: "site",
    basePoint: { x: 0, y: 0 },
    // Three lines: one inside the clip, one outside, one crossing it.
    entities: [
      makeLine("i", { x: 2, y: 2 }, { x: 4, y: 4 }, "0"),
      makeLine("o", { x: 40, y: 40 }, { x: 44, y: 44 }, "0"),
      makeLine("x", { x: 8, y: 5 }, { x: 20, y: 5 }, "0"),
    ] as Entity[],
  });

  it("shows everything when there is no clip", () => {
    expect(flattenBlockRef(refAt({ x: 0, y: 0 }), lookup)).toHaveLength(3);
  });

  it("keeps the inside one, drops the outside one and CUTS the crossing one", () => {
    const parts = flattenBlockRef(refAt({ x: 0, y: 0 }, { loop: SQUARE, enabled: true }), lookup);
    expect(parts).toHaveLength(2);
    expect(parts.map((p) => p.type)).toEqual(["line", "polyline"]);
    const cut = parts[1] as Extract<Entity, { type: "polyline" }>;
    expect(cut.vertices.map((v) => v.x)).toEqual([8, 10]);
  });

  it("shows everything again when the clip is switched OFF", () => {
    // The difference between OFF and Delete, which is the whole reason both
    // exist: the boundary is still there to come back to.
    const parts = flattenBlockRef(refAt({ x: 0, y: 0 }, { loop: SQUARE, enabled: false }), lookup);
    expect(parts).toHaveLength(3);
  });

  it("MOVES with the reference, because the loop is in definition coordinates", () => {
    // The reference moves 100 to the right; so does its window, so it shows the
    // same part of the same drawing. A world-space loop would have stayed put
    // and clipped away everything.
    const here = flattenBlockRef(refAt({ x: 0, y: 0 }, { loop: SQUARE, enabled: true }), lookup);
    const there = flattenBlockRef(
      refAt({ x: 100, y: 0 }, { loop: SQUARE, enabled: true }),
      lookup,
    );
    expect(there).toHaveLength(here.length);
    expect(there.map((p) => p.type)).toEqual(here.map((p) => p.type));
    const a = here[1] as Extract<Entity, { type: "polyline" }>;
    const b = there[1] as Extract<Entity, { type: "polyline" }>;
    expect(b.vertices.map((v) => v.x)).toEqual(a.vertices.map((v) => v.x + 100));
  });
});

describe("the map a boundary is picked through", () => {
  it("round-trips a world pick to definition space and back", () => {
    // XCLIP picks in WORLD and stores in DEFINITION coordinates, so the whole
    // feature rests on this inverse. A reference that is moved, turned AND
    // scaled is the only fixture that can tell a real inverse from an identity:
    // any one of the three alone leaves two of the matrix's terms untested.
    const def = { id: "d", name: "d", basePoint: { x: 1, y: 2 }, entities: [] };
    const ref = refAt({ x: 30, y: -7 });
    ref.rotation = 0.7;
    /**
     * ⚠⚠ **NON-UNIFORM, and this test is the reason to make it so.** Its own
     * comment says "any one of the three alone leaves two of the matrix's terms
     * untested" — and a UNIFORM scale leaves two more: it makes `a === d` and
     * `b === -c`, so an implementation applying the x factor to both axes
     * produces an identical matrix and an identical inverse. The widening from
     * a scalar to a pair is exactly that bug, and this fixture could not have
     * seen it.
     */
    ref.scale = { x: 2.5, y: 1.6 };
    const m = refMatrix(ref, def);
    const back = invert(m)!;
    expect(back).not.toBeNull();
    for (const p of [{ x: 0, y: 0 }, { x: 12, y: -4 }, { x: -3, y: 9 }]) {
      const there = applyToPoint(m, p);
      const home = applyToPoint(back, there);
      expect(home.x).toBeCloseTo(p.x, 9);
      expect(home.y).toBeCloseTo(p.y, 9);
    }
  });

  it("refuses a matrix that collapses the plane, rather than returning nonsense", () => {
    // A zero-scale reference. INSERT will not make one; a hand-edited file can,
    // and a clip silently landing at the origin would be worse than a refusal.
    expect(invert({ a: 0, b: 0, c: 0, d: 0, e: 5, f: 5 })).toBeNull();
  });
});
