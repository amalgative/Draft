import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { evaluateGraph } from "./evaluate";
import type { NodeGraph } from "./nodeGraph";
import type { CircleEntity, LineEntity } from "../scene/entity";
import {
  mirrorEntityInWorld,
  rotateEntityInWorld,
  scaleEntityInWorld,
  translateEntityInWorld,
} from "../geometry/transform";
import { offsetEntity } from "../geometry/offset";
import { arrayPlacements } from "../scene/arrayEntity";

/**
 * §17.3's transforms — the nodes the sink was built to make possible.
 *
 * ⚠⚠ **The first test is the whole point of the reversal.** While every curve
 * node authored as it ran, a `move` downstream of a `line` could not un-author
 * the line, so the drawing got the original AND the moved copy — which is not
 * what moving something means. That is why §17.3 changed, and this file is what
 * would go red if it changed back.
 */
let n = 0;
const ids = () => {
  n = 0;
  return () => `g${++n}`;
};
const run = (g: NodeGraph) => evaluateGraph(g, { nextId: ids(), layerId: "0" });
const node = (id: string, type: string, params: Record<string, number | string | boolean> = {}) =>
  ({ id, type, params });
const wire = (fn: string, fs: string, tn: string, ts: string) =>
  ({ from: { node: fn, socket: fs }, to: { node: tn, socket: ts } });

/** A horizontal line from (0,0) to (10,0), as nodes. */
const LINE_NODES = [
  node("z", "number", { value: 0 }),
  node("ten", "number", { value: 10 }),
  node("a", "point"),
  node("b", "point"),
  node("l", "line"),
];
const LINE_WIRES = [
  wire("z", "value", "a", "x"), wire("z", "value", "a", "y"),
  wire("ten", "value", "b", "x"), wire("z", "value", "b", "y"),
  wire("a", "point", "l", "start"), wire("b", "point", "l", "end"),
];

describe("§17.3 a transform REPLACES rather than adding", () => {
  it("⚠⚠ line -> move -> draw draws ONE line, in the moved place", () => {
    const r = run({
      nodes: [
        ...LINE_NODES,
        node("dx", "number", { value: 100 }), node("dy", "number", { value: 5 }),
        node("v", "vector"), node("mv", "move"), node("d", "draw"),
      ],
      wires: [
        ...LINE_WIRES,
        wire("dx", "value", "v", "dx"), wire("dy", "value", "v", "dy"),
        wire("l", "curve", "mv", "curve"), wire("v", "vector", "mv", "by"),
        wire("mv", "curve", "d", "curve"),
      ],
    });
    expect(r.refusal).toBeNull();
    // ⚠ ONE. The original line was computed and never committed, because
    // nothing wired IT to a draw node — only the moved result.
    expect(r.entities).toHaveLength(1);
    const l = r.entities[0] as LineEntity;
    expect(l.a).toEqual({ x: 100, y: 5 });
    expect(l.b).toEqual({ x: 110, y: 5 });
  });

  it("⚠ and BOTH appear if the drafter asks for both", () => {
    // The other half of the ruling: nothing forbids committing the original as
    // well. It is a second `draw`, which is an explicit act rather than a
    // side effect of having transformed something.
    const r = run({
      nodes: [
        ...LINE_NODES,
        node("dx", "number", { value: 100 }), node("dy", "number", { value: 0 }),
        node("v", "vector"), node("mv", "move"),
        node("d1", "draw"), node("d2", "draw"),
      ],
      wires: [
        ...LINE_WIRES,
        wire("dx", "value", "v", "dx"), wire("dy", "value", "v", "dy"),
        wire("l", "curve", "mv", "curve"), wire("v", "vector", "mv", "by"),
        wire("l", "curve", "d1", "curve"), wire("mv", "curve", "d2", "curve"),
      ],
    });
    expect(r.entities).toHaveLength(2);
    const xs = (r.entities as LineEntity[]).map((e) => e.a.x).sort((p, q) => p - q);
    expect(xs).toEqual([0, 100]);
  });

  it("⚠ ids are the transform's own, not the source's", () => {
    // `translateEntity` returns an entity carrying its INPUT's id. Committing
    // that would put the same id in the drawing twice for an array.
    const r = run({
      nodes: [
        ...LINE_NODES,
        node("dx", "number", { value: 1 }), node("dy", "number", { value: 0 }),
        node("v", "vector"), node("mv", "move"),
        node("d1", "draw"), node("d2", "draw"),
      ],
      wires: [
        ...LINE_WIRES,
        wire("dx", "value", "v", "dx"), wire("dy", "value", "v", "dy"),
        wire("l", "curve", "mv", "curve"), wire("v", "vector", "mv", "by"),
        wire("l", "curve", "d1", "curve"), wire("mv", "curve", "d2", "curve"),
      ],
    });
    const idSet = new Set(r.entities.map((e) => e.id));
    expect(idSet.size).toBe(r.entities.length);
  });
});

describe("§17.3 rotate and mirror", () => {
  it("turns about a centre, in radians off the angle node", () => {
    const r = run({
      nodes: [
        ...LINE_NODES,
        node("deg", "number", { value: 90 }), node("ang", "angle"),
        node("rot", "rotate"), node("d", "draw"),
      ],
      wires: [
        ...LINE_WIRES,
        wire("deg", "value", "ang", "degrees"),
        wire("l", "curve", "rot", "curve"), wire("a", "point", "rot", "centre"),
        wire("ang", "angle", "rot", "angle"),
        wire("rot", "curve", "d", "curve"),
      ],
    });
    const l = r.entities[0] as LineEntity;
    // (0,0)-(10,0) turned 90 degrees about (0,0) lands on the Y axis.
    expect(l.a.x).toBeCloseTo(0, 9);
    expect(l.b.x).toBeCloseTo(0, 9);
    expect(l.b.y).toBeCloseTo(10, 9);
  });

  it("reflects across the line through two points", () => {
    const r = run({
      nodes: [
        ...LINE_NODES,
        node("up", "number", { value: 1 }), node("axis", "point"),
        node("mir", "mirror"), node("d", "draw"),
      ],
      wires: [
        ...LINE_WIRES,
        wire("z", "value", "axis", "x"), wire("up", "value", "axis", "y"),
        // Mirror across the Y axis: the line from (0,0) to (0,1).
        wire("l", "curve", "mir", "curve"),
        wire("a", "point", "mir", "from"), wire("axis", "point", "mir", "to"),
        wire("mir", "curve", "d", "curve"),
      ],
    });
    const l = r.entities[0] as LineEntity;
    expect(l.a.x).toBeCloseTo(0, 9);
    expect(l.b.x).toBeCloseTo(-10, 9);
  });
});

describe("§17.3 offset, divide and length — curves as SOURCES", () => {
  it("⚠ offset takes a SIDE POINT, not the sign of the distance", () => {
    /**
     * `offsetEntity` refuses a distance that is not positive and asks where the
     * drafter pointed, because "which side" is not a property of a number.
     * Deriving it from a sign would invent a rule about curve direction that
     * nothing else in Draft has — and §5.13's bulge is the standing warning
     * that reasoning your way to a sign lands on the wrong answer.
     */
    const r = run({
      nodes: [
        ...LINE_NODES,
        node("d", "number", { value: 4 }),
        node("up", "number", { value: 1 }), node("side", "point"),
        node("off", "offset"), node("dr", "draw"),
      ],
      wires: [
        ...LINE_WIRES,
        wire("z", "value", "side", "x"), wire("up", "value", "side", "y"),
        wire("l", "curve", "off", "curve"), wire("d", "value", "off", "distance"),
        wire("side", "point", "off", "side"),
        wire("off", "curve", "dr", "curve"),
      ],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(1);
    const l = r.entities[0] as LineEntity;
    // The side point is ABOVE the line, so the parallel goes up by 4.
    expect(l.a.y).toBeCloseTo(4, 9);
    expect(l.b.y).toBeCloseTo(4, 9);
  });

  it("⚠⚠ and the other side goes the other way — one side proves nothing", () => {
    /**
     * The test above passed with the side input replaced by a FIXED point above
     * the line, because its own side point was also above it. A mutant that
     * ignored the input entirely survived it. **Testing one side of a
     * two-sided operation is testing the constant, not the input.**
     */
    const offsetAt = (sideY: number) => {
      const r = run({
        nodes: [
          ...LINE_NODES,
          node("d", "number", { value: 4 }),
          node("sy", "number", { value: sideY }), node("side", "point"),
          node("off", "offset"), node("dr", "draw"),
        ],
        wires: [
          ...LINE_WIRES,
          wire("z", "value", "side", "x"), wire("sy", "value", "side", "y"),
          wire("l", "curve", "off", "curve"), wire("d", "value", "off", "distance"),
          wire("side", "point", "off", "side"),
          wire("off", "curve", "dr", "curve"),
        ],
      });
      expect(r.refusal).toBeNull();
      return (r.entities[0] as LineEntity).a.y;
    };
    expect(offsetAt(1)).toBeCloseTo(4, 9);
    expect(offsetAt(-1)).toBeCloseTo(-4, 9);
  });

  it("⚠⚠ a refused offset stops the graph and keeps its own words", () => {
    /**
     * REFUSES rather than skipping. Skipping shortens the list, and §17.2's
     * per-index matching would then truncate everything downstream in silence.
     * The reason arrives already TRANSLATED from `offsetEntity` and rides in a
     * parameter, so the graph keeps its key-based contract without the engine
     * having to re-word anything.
     */
    const r = run({
      nodes: [
        ...LINE_NODES,
        node("d", "number", { value: 0 }), // not positive: offsetEntity refuses
        node("side", "point"),
        node("off", "offset"), node("dr", "draw"),
      ],
      wires: [
        ...LINE_WIRES,
        wire("z", "value", "side", "x"), wire("ten", "value", "side", "y"),
        wire("l", "curve", "off", "curve"), wire("d", "value", "off", "distance"),
        wire("side", "point", "off", "side"),
        wire("off", "curve", "dr", "curve"),
      ],
    });
    expect(r.refusal?.key).toBe("graph.refuse.offsetRefused");
    expect(String(r.refusal?.params?.reason ?? "")).not.toBe("");
    expect(r.entities).toHaveLength(0);
  });

  it("⚠⚠ divide makes points out of GEOMETRY, which nothing else could", () => {
    // Every other point producer makes points out of NUMBERS. This is what lets
    // a graph put something at each division of a curve it drew.
    const r = run({
      nodes: [
        ...LINE_NODES,
        node("dv", "divide", { count: 5 }),
        node("r", "number", { value: 1 }), node("rs", "series", { count: 4 }),
        node("zz", "number", { value: 0 }),
        node("c", "circle"), node("dr", "draw"),
      ],
      wires: [
        ...LINE_WIRES,
        wire("l", "curve", "dv", "curve"),
        wire("r", "value", "rs", "start"), wire("zz", "value", "rs", "step"),
        wire("dv", "points", "c", "centre"), wire("rs", "values", "c", "radius"),
        wire("c", "curve", "dr", "curve"),
      ],
    });
    expect(r.refusal).toBeNull();
    // ⚠ FOUR, not five: dividing a 10-unit line into 5 gives 4 interior points,
    // which is §5.10's own rule — the divisions, not the ends.
    expect(r.entities).toHaveLength(4);
    const xs = (r.entities as CircleEntity[]).map((e) => e.center.x).sort((p, q) => p - q);
    expect(xs).toEqual([2, 4, 6, 8]);
  });

  it("⚠⚠ divide also gives the TANGENT, and the source must NOT be axis-aligned", () => {
    /**
     * `Station` carries the tangent, and throwing it away would make "place a
     * rib square to this curve" impossible from a node that had the answer in
     * hand.
     *
     * ⚠⚠ **The first version of this test used the horizontal fixture, whose
     * tangent is exactly 0 — so a mutant reporting every tangent as zero
     * survived it.** The source here runs at 90 degrees for that reason: when
     * the expected value equals the broken value, the test is measuring
     * nothing.
     */
    const r = run({
      nodes: [
        node("z", "number", { value: 0 }), node("ten", "number", { value: 10 }),
        node("a", "point"), node("bv", "point"), node("l", "line"),
        node("dv", "divide", { count: 3 }),
        node("len", "number", { value: 2 }), node("lens", "series", { count: 2 }),
        node("zz", "number", { value: 0 }),
        node("pl", "polar"), node("l2", "line"), node("dr", "draw"),
      ],
      wires: [
        // A VERTICAL source: (0,0) to (0,10).
        wire("z", "value", "a", "x"), wire("z", "value", "a", "y"),
        wire("z", "value", "bv", "x"), wire("ten", "value", "bv", "y"),
        wire("a", "point", "l", "start"), wire("bv", "point", "l", "end"),
        wire("l", "curve", "dv", "curve"),
        wire("len", "value", "lens", "start"), wire("zz", "value", "lens", "step"),
        // Walk 2 units along the tangent from each station.
        wire("dv", "points", "pl", "from"), wire("lens", "values", "pl", "distance"),
        wire("dv", "angle", "pl", "angle"),
        wire("dv", "points", "l2", "start"), wire("pl", "point", "l2", "end"),
        wire("l2", "curve", "dr", "curve"),
      ],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(2);
    // ⚠ The source runs along +Y, so every tangent must too — a zeroed tangent
    // would walk along +X and this would fail, which is the point.
    for (const e of r.entities as LineEntity[]) {
      expect(e.b.y - e.a.y).toBeCloseTo(2, 9);
      expect(e.b.x - e.a.x).toBeCloseTo(0, 9);
    }
  });

  it("⚠ divide of fewer than two makes nothing, rather than one end", () => {
    // A count of 1 has no interior division; a count of 0 is not a request.
    // Pinned because the guard is otherwise invisible.
    const at = (count: number) => {
      const r = run({
        nodes: [
          ...LINE_NODES,
          node("dv", "divide", { count }),
          node("rr", "number", { value: 1 }), node("rs", "series", { count: 8 }),
          node("zz", "number", { value: 0 }),
          node("c", "circle"), node("dr", "draw"),
        ],
        wires: [
          ...LINE_WIRES,
          wire("l", "curve", "dv", "curve"),
          wire("rr", "value", "rs", "start"), wire("zz", "value", "rs", "step"),
          wire("dv", "points", "c", "centre"), wire("rs", "values", "c", "radius"),
          wire("c", "curve", "dr", "curve"),
        ],
      });
      expect(r.refusal).toBeNull();
      return r.entities.length;
    };
    expect(at(1)).toBe(0);
    expect(at(0)).toBe(0);
    expect(at(2)).toBe(1); // the midpoint
    // ⚠⚠ The FLOOR is load-bearing here and is not in `series`.
    // `divideStations` rejects a non-integer outright, so without it 3.9 would
    // divide the curve into NOTHING rather than into three.
    expect(at(3.9)).toBe(2);
  });

  it("length measures the curve, and skips what has no length", () => {
    const r = run({
      nodes: [
        ...LINE_NODES,
        node("len", "length"), node("zz", "number", { value: 0 }),
        node("p2", "point"), node("c", "circle"), node("dr", "draw"),
      ],
      wires: [
        ...LINE_WIRES,
        wire("l", "curve", "len", "curve"),
        wire("zz", "value", "p2", "x"), wire("zz", "value", "p2", "y"),
        wire("p2", "point", "c", "centre"), wire("len", "length", "c", "radius"),
        wire("c", "curve", "dr", "curve"),
      ],
    });
    expect(r.refusal).toBeNull();
    // The line is 10 long, so the circle it drives has radius 10.
    expect((r.entities[0] as CircleEntity).radius).toBeCloseTo(10, 9);
  });
});

describe("§17.3 array is the one node that grows the list", () => {
  it("⚠ makes `count` copies INCLUDING the original, as §6.10's does", () => {
    const r = run({
      nodes: [
        ...LINE_NODES,
        node("dx", "number", { value: 20 }), node("dy", "number", { value: 0 }),
        node("v", "vector"), node("ar", "array", { count: 4 }), node("d", "draw"),
      ],
      wires: [
        ...LINE_WIRES,
        wire("dx", "value", "v", "dx"), wire("dy", "value", "v", "dy"),
        wire("l", "curve", "ar", "curve"), wire("v", "vector", "ar", "step"),
        wire("ar", "curve", "d", "curve"),
      ],
    });
    expect(r.entities).toHaveLength(4);
    const xs = (r.entities as LineEntity[]).map((e) => e.a.x).sort((p, q) => p - q);
    expect(xs).toEqual([0, 20, 40, 60]); // the first copy is the original, unmoved
  });

  it("⚠⚠ the result is a FLAT list — §17.2's no-trees rule is untouched", () => {
    // Two circles arrayed three times is SIX circles in one list, not two
    // branches of three. That is the whole reason this node is allowed to
    // expand: it grows a list, it does not create a structure.
    const r = run({
      nodes: [
        node("z", "number", { value: 0 }), node("st", "number", { value: 5 }),
        node("xs", "series", { count: 2 }), node("ys", "series", { count: 2 }),
        node("rs", "series", { count: 2 }), node("two", "number", { value: 2 }),
        node("p", "point"), node("c", "circle"),
        node("dx", "number", { value: 100 }), node("v", "vector"),
        node("ar", "array", { count: 3 }), node("d", "draw"),
      ],
      wires: [
        wire("st", "value", "xs", "start"), wire("st", "value", "xs", "step"),
        wire("z", "value", "ys", "start"), wire("z", "value", "ys", "step"),
        wire("two", "value", "rs", "start"), wire("z", "value", "rs", "step"),
        wire("xs", "values", "p", "x"), wire("ys", "values", "p", "y"),
        wire("p", "point", "c", "centre"), wire("rs", "values", "c", "radius"),
        wire("dx", "value", "v", "dx"), wire("z", "value", "v", "dy"),
        wire("c", "curve", "ar", "curve"), wire("v", "vector", "ar", "step"),
        wire("ar", "curve", "d", "curve"),
      ],
    });
    expect(r.refusal).toBeNull();
    // ⚠ TWO curves in, count 3 — but the STEP vector is a single item, so
    // §17.2's matching cuts the pair to one. One curve, three copies.
    expect(r.entities).toHaveLength(3);
    expect(r.truncated).toContain("ar");
    expect((r.entities as CircleEntity[]).every((e) => e.type === "circle")).toBe(true);
  });

  it("⚠⚠ clamps a count a drafter typed — negative, fractional, absurd", () => {
    /**
     * A surviving mutant found this untested, and the same clamp on `series`
     * was untested too — both have carried the comment *"a count read from a
     * parameter is a number a drafter typed, and a negative or fractional one
     * would either loop forever or author a fraction of an entity"* with
     * nothing checking it.
     *
     * ⚠ The fractional case is the one that matters: `Math.floor` is what stops
     * a count of 3.9 from meaning four, which is what a bare `<` comparison
     * against a float would silently do.
     */
    const copies = (count: number) => {
      const r = run({
        nodes: [
          ...LINE_NODES,
          node("dx", "number", { value: 20 }), node("dy", "number", { value: 0 }),
          node("v", "vector"), node("ar", "array", { count }), node("d", "draw"),
        ],
        wires: [
          ...LINE_WIRES,
          wire("dx", "value", "v", "dx"), wire("dy", "value", "v", "dy"),
          wire("l", "curve", "ar", "curve"), wire("v", "vector", "ar", "step"),
          wire("ar", "curve", "d", "curve"),
        ],
      });
      expect(r.refusal).toBeNull();
      return r.entities.length;
    };
    expect(copies(3.9)).toBe(3); // floored, not rounded
    expect(copies(-5)).toBe(0); // clamped, and it does not loop
    expect(copies(0.4)).toBe(0);
  });

  it("a count of zero makes nothing, and does not refuse", () => {
    const r = run({
      nodes: [
        ...LINE_NODES,
        node("dx", "number", { value: 20 }), node("dy", "number", { value: 0 }),
        node("v", "vector"), node("ar", "array", { count: 0 }), node("d", "draw"),
      ],
      wires: [
        ...LINE_WIRES,
        wire("dx", "value", "v", "dx"), wire("dy", "value", "v", "dy"),
        wire("l", "curve", "ar", "curve"), wire("v", "vector", "ar", "step"),
        wire("ar", "curve", "d", "curve"),
      ],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(0);
  });
});

/**
 * ⚠⚠ **§17 REACHES THE THIRD AXIS (added 2026-09-07).**
 *
 * The graph had no `z` anywhere: `vector` took two numbers, `Point` is `{x, y}`,
 * and `move`/`array`/`translate` were all 2D. So the claim that a graph array
 * could make a 3D grid by chaining steps was false — chaining three 2D steps
 * gives a 2D grid three times over.
 *
 * ⚠ `vector3` is a SEPARATE node rather than a `dz` port on `vector`, because
 * `evaluate.ts` reads an unwired input as an EMPTY LIST and `matchLengths` takes
 * the minimum: a third socket would have made every graph already saved with a
 * `vector` in it produce nothing at all.
 */
describe("⚠⚠ a displacement can have a HEIGHT, and an old graph cannot tell", () => {
  const vecLine = (vectorType: string, dz: number | null) => ({
    nodes: [
      ...LINE_NODES,
      node("dx", "number", { value: 100 }),
      node("dy", "number", { value: 0 }),
      ...(dz === null ? [] : [node("dz", "number", { value: dz })]),
      node("v", vectorType),
      node("m", "move"),
      node("out", "draw"),
    ],
    wires: [
      ...LINE_WIRES,
      wire("dx", "value", "v", "dx"),
      wire("dy", "value", "v", "dy"),
      ...(dz === null ? [] : [wire("dz", "value", "v", "dz")]),
      wire("l", "curve", "m", "curve"),
      wire("v", "vector", "m", "by"),
      wire("m", "curve", "out", "curve"),
    ],
  });

  /**
   * ⚠⚠ **THE COMPATIBILITY TEST, and it asserts ABSENCE rather than zero.**
   *
   * A graph written before today wires a two-input `vector`, which now emits
   * `z: 0`. `translateEntityInWorld` returns the entity untouched for a zero z —
   * so the moved line must carry **no `elevation` property at all**, not
   * `elevation: 0`. *A field that appears with a falsy value still changes what
   * `serialize` writes and what a diff of two files shows*, so "unchanged" has
   * to be asserted as unchanged.
   */
  it("⚠⚠ a plain `vector` leaves NO elevation on the entity — not zero, absent", () => {
    const r = run(vecLine("vector", null));
    const line = r.entities[0] as LineEntity;
    expect(line.a.x).toBe(100);
    expect("elevation" in line, "a zero z wrote a field where an old graph wrote none").toBe(false);
  });

  it("`vector3` with a height lifts the line, and keeps the plan move", () => {
    const r = run(vecLine("vector3", 7));
    const line = r.entities[0] as LineEntity;
    expect(line.a.x).toBe(100);
    expect(line.elevation).toBe(7);
  });

  /** ⚠ Zero through the THREE-input node must be as quiet as through the two. */
  it("⚠ and `vector3` with a zero height is equally absent", () => {
    const r = run(vecLine("vector3", 0));
    expect("elevation" in (r.entities[0] as LineEntity)).toBe(false);
  });

  /**
   * ⚠⚠ **The reason this whole item exists: a step with a height, ARRAYED.**
   *
   * ⚠ And the node's two standing rules are asserted here rather than trusted:
   * a FLAT LIST of 3 (not branches), and the count INCLUDING the original — so
   * the first item is undisplaced and sits at elevation 0.
   */
  it("⚠⚠ an arrayed vector3 step gives a real stack, original included", () => {
    const r = run({
      nodes: [
        ...LINE_NODES,
        node("zero", "number", { value: 0 }),
        node("h", "number", { value: 4 }),
        node("v", "vector3"),
        node("arr", "array", { count: 3 }),
        node("out", "draw"),
      ],
      wires: [
        ...LINE_WIRES,
        wire("zero", "value", "v", "dx"),
        wire("zero", "value", "v", "dy"),
        wire("h", "value", "v", "dz"),
        wire("l", "curve", "arr", "curve"),
        wire("v", "vector", "arr", "step"),
        wire("arr", "curve", "out", "curve"),
      ],
    });
    expect(r.entities.length, "a flat list of 3, and the count includes the original").toBe(3);
    const heights = (r.entities as LineEntity[]).map((e) => e.elevation ?? 0);
    expect(heights).toEqual([0, 4, 8]);
  });
});

/**
 * ⚠⚠ **A POINT HAS NO HEIGHT, AND `translate` SAYS SO RATHER THAN DROPPING IT.**
 *
 * ⚠ **This loss did not exist before `vector3` — there was no `z` to lose.** The
 * `translate` node read `pt(a.x + d.x, a.y + d.y)` and was complete; giving the
 * vector a third component made an unchanged line incomplete. **It is the only
 * such site: four vector ports, two producing, `move` and `array` consuming
 * entities and carrying `z` into `elevation`, and `translate` alone consuming a
 * POINT** — which feeds `line`/`circle`/`arc`, so a height has nowhere to go.
 *
 * ⚠ `offset`'s precedent, twenty lines from it: *"REFUSES rather than skipping…
 * would truncate everything downstream in silence."* Same failure, one
 * component rather than one item.
 */
describe("⚠⚠ a height wired into `translate` is REFUSED, not discarded", () => {
  const translated = (vectorType: string, dz: number | null) => ({
    nodes: [
      node("one", "number", { value: 1 }),
      node("two", "number", { value: 2 }),
      ...(dz === null ? [] : [node("h", "number", { value: dz })]),
      node("p", "point"),
      node("v", vectorType),
      node("t", "translate"),
    ],
    wires: [
      wire("one", "value", "p", "x"),
      wire("one", "value", "p", "y"),
      wire("two", "value", "v", "dx"),
      wire("two", "value", "v", "dy"),
      ...(dz === null ? [] : [wire("h", "value", "v", "dz")]),
      wire("p", "point", "t", "point"),
      wire("v", "vector", "t", "by"),
    ],
  });

  it("⚠⚠ a non-zero dz refuses, and names the value the drafter wired", () => {
    const r = run(translated("vector3", 5));
    expect(r.refusal?.key).toBe("graph.refuse.pointHasNoHeight");
    expect(r.refusal?.params?.dz, "the refusal must echo the height back").toBe("5");
  });

  /**
   * ⚠⚠ **THE HALF THAT MAKES IT FREE**, and the one worth mutating: a plain
   * `vector` emits `z: 0`, so every graph written before 2026-09-07 reaches
   * `translate` exactly as it always did. **A refusal that fired on zero would
   * break every existing graph containing a `translate`.**
   */
  it("⚠ a plain `vector` passes straight through — every old graph still works", () => {
    const r = run(translated("vector", null));
    expect(r.refusal).toBeNull();
  });

  it("⚠ and an explicit ZERO height passes too — it loses nothing", () => {
    const r = run(translated("vector3", 0));
    expect(r.refusal).toBeNull();
  });
});

/**
 * ⚠⚠ **THE PREMISE, GUARDED — not the path.**
 *
 * `translateEntityInWorld` has two branches, and the graph can only ever reach
 * the world-plane one: **no node authors a `normal`**, and `pick` yields points
 * rather than entities, so every curve in a graph satisfies `isOnWorldPlane`.
 * That fact is what makes a plain `vector`'s `z: 0` byte-identical to the old
 * `translateEntity` call.
 *
 * ⚠ **A test of the TILTED path would be false coverage** — it would have to
 * hand-build an entity outside any node, re-testing `transform.ts` while
 * appearing to cover a graph path that does not exist. *A green test asserting
 * a path nobody can reach reads as the path being safe.*
 *
 * ⚠⚠ **So the guard asserts the PREMISE instead**, and fails on the commit that
 * makes it untrue rather than depending on that commit's author finding a
 * comment. **A warning comment is not a guard.**
 */
describe("⚠⚠ no node authors a NORMAL — the fact the world-plane assumption rests on", () => {
  it("nodeTypes.ts sets no normal on anything it makes", () => {
    // ⚠ COMMENTS STRIPPED FIRST, preserving line counts. The `move` node's own
    // note explains this unreachability and says the word `normal` twice, so a
    // raw scan would fail on the sentence describing the thing it checks.
    // ⚠ `: string` on the read, not on the chain. `readFileSync` arrives
    // through a `@ts-expect-error` import so it is `any`, and every `.replace`
    // after it stays `any` — which makes each callback parameter an implicit
    // any that `npx vitest run` happily runs and `npm test`'s tsc refuses.
    const raw: string = readFileSync("src/engine/graph/nodeTypes.ts", "utf8");
    const src = raw
      .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
      .replace(/\/\/[^\n]*/g, "");

    // ⚠ Non-vacuity, on the STRIPPED text: a regex that stopped matching, or a
    // path that stopped resolving, would leave this passing forever. `type:` is
    // on every definition and cannot be commented away.
    expect(src.split(/\btype:/).length - 1, "nodeTypes.ts read as empty — this check is blind")
      .toBeGreaterThan(20);

    const hits = src
      .split("\n")
      .map((line, i) => ({ line: line.trim(), at: i + 1 }))
      .filter((r) => /\bnormal\b/.test(r.line))
      .map((r) => `nodeTypes.ts:${r.at}: ${r.line}`);
    expect(
      hits,
      "a node authors a normal — the graph can now hold a TILTED entity, so " +
        "`translateEntityInWorld`'s second branch is reachable from `move` and " +
        "`array` and needs a test that was refused as unreachable on 2026-09-07",
    ).toEqual([]);
  });
});


/**
 * ⚠⚠ **THE COMMAND ROUTE AND THE GRAPH ROUTE, COMPARED — and the first thing to
 * say is WHERE THEY DO NOT INDEPENDENTLY DIVERGE.**
 *
 * Six transforms have both a command and a graph route. **Five of them bottom
 * out in the SAME function:**
 *
 * ```
 * move    translateEntityInWorld   both               ⚠ same fn
 * rotate  rotateEntityInWorld -> rotateEntity  |  rotateEntity     ⚠ same fn on the world plane
 * mirror  mirrorEntityInWorld -> mirrorEntity  |  mirrorEntity     ⚠ same fn on the world plane
 * scale   scaleEntityInWorld       both (since 2026-09-07)         ⚠ same fn
 * offset  offsetEntity             both               ⚠ same fn
 * array   arrayPlacements + rectangular()  |  step x k   ⛔ GENUINELY INDEPENDENT
 * ```
 *
 * ⚠⚠ **So this is a PINNING test, not an independent oracle, and saying so is
 * the point.** *If both sides call one function, agreement is guaranteed and
 * proves nothing about the arithmetic.* What it does hold is that neither route
 * may quietly stop calling it — which is exactly how the divergence below got
 * in. **Only `array` compares two implementations, and that comparison waits on
 * the ARRAY entity gaining a third axis.**
 *
 * ⚠ Named as the feature rather than the field, deliberately: the field was
 * called `offset3d` for about an hour on 2026-09-07 before the name was
 * retired — *offset* is the array's internal word for an item's displacement and
 * reads from outside as the OFFSET command. **A comment naming a field that
 * does not exist is how a reader concludes the feature was cut.**
 *
 * ⚠ **It is run on LIFTED geometry, which is the only reason it finds
 * anything.** Every one of these agreed trivially while a graph entity could
 * not carry an elevation; `vector3` made the difference observable the same day.
 *
 * ⚠⚠ **Each case compares the WHOLE ENTITY, not one field.** It compared
 * `elevation` alone for its first hour — *a comparison narrowed to the field the
 * day's work was about* — and a mutation that broke a fast path's PLAN
 * arithmetic died in `transform.test.ts` while every case here stayed green.
 * **The centres are asymmetric for the same reason**: with a centre at (0, 0) a
 * swap of its two ordinates changes nothing, and the fixture cannot distinguish
 * the mutant from the original.
 *
 * ⚠⚠ **`move` IS NOT ISOLABLE HERE, and that is structural rather than sloppy.**
 * The only way to give a graph entity an elevation is `vector3` into `move`, so
 * **`move` builds every fixture below**: breaking it fails most of this block at
 * once, where breaking `scale` fails exactly the scale case. *A mutation that
 * kills many cases here means the FIXTURE broke rather than that the harness is
 * comparing something shared* — and `liftedLine`'s own assertion says so in its
 * message, so no downstream case reports a divergence that is not there.
 */
describe("⚠⚠ the graph route and the command route agree on LIFTED geometry", () => {
  /** A line at elevation 4, built entirely by nodes, plus a tail to transform it. */
  const lifted = (
    tailNodes: ReturnType<typeof node>[],
    tailWires: ReturnType<typeof wire>[],
  ) => ({
    nodes: [
      ...LINE_NODES,
      node("four", "number", { value: 4 }),
      node("three", "number", { value: 3 }),
      node("v", "vector3"),
      node("m", "move"),
      node("out", "draw"),
      ...tailNodes,
    ],
    wires: [
      ...LINE_WIRES,
      wire("z", "value", "v", "dx"),
      wire("z", "value", "v", "dy"),
      wire("four", "value", "v", "dz"),
      wire("l", "curve", "m", "curve"),
      wire("v", "vector", "m", "by"),
      ...tailWires,
    ],
  });

  const elevationOf = (e: unknown) => (e as { elevation?: number } | undefined)?.elevation;

  /**
   * ⚠⚠ **THE WHOLE ENTITY, not one scalar — and this comparator is the second
   * thing mutation testing corrected here.**
   *
   * These cases compared `elevation` alone until 2026-09-07. **A mutation that
   * broke a fast path's PLAN arithmetic — `{ x: origin.x, y: origin.x }` in
   * `rotateEntityInWorld` — died in `transform.test.ts` and left every case here
   * green.** *A comparison narrowed to the field the day's work was about is a
   * comparison that cannot see anything else*, which is the same shape as a
   * fixture that cannot distinguish.
   *
   * ⚠ `id` is dropped because the routes legitimately differ there: the graph
   * re-ids everything it authors. Nothing else is dropped — if a field ever
   * differs for a reason, it should fail here and be named, not filtered.
   */
  const geometryOf = (e: unknown) => {
    const { id: _id, ...rest } = (e ?? {}) as Record<string, unknown>;
    return rest;
  };

  /**
   * ⚠⚠ **NON-VACUITY ON THE INPUT, not on the answer.** Every case below reads
   * an elevation off a transformed entity, and *a harness whose fixture was
   * never lifted would compare `undefined` to `undefined` and pass perfectly*.
   * This asserts the geometry each case starts from is genuinely at height 4.
   */
  const liftedLine = (): LineEntity => {
    const r = run(lifted([], [wire("m", "curve", "out", "curve")]));
    const e = r.entities[0] as LineEntity;
    expect(e, "the fixture produced no entity — every case below is blind").toBeDefined();
    expect(
      elevationOf(e),
      "the fixture is not at the height every case below compares against — this is a " +
        "broken FIXTURE, not a divergence in the transform whose test reported it",
    ).toBe(4);
    return e;
  };

  it("move — a further plan move gives the same entity, both ways", () => {
    const base = liftedLine();
    const g = run(lifted(
      [node("v2", "vector"), node("t", "move")],
      [wire("ten", "value", "v2", "dx"), wire("z", "value", "v2", "dy"),
       wire("m", "curve", "t", "curve"), wire("v2", "vector", "t", "by"),
       wire("t", "curve", "out", "curve")],
    ));
    expect(geometryOf(g.entities[0]))
      .toEqual(geometryOf(translateEntityInWorld(base, { x: 10, y: 0, z: 0 })));
  });

  it("rotate — turning about a vertical axis gives the same entity, both ways", () => {
    const base = liftedLine();
    const g = run(lifted(
      [node("deg", "number", { value: 90 }), node("ang", "angle"), node("o", "point"), node("t", "rotate")],
      // ⚠ An ASYMMETRIC centre (3, 10). With (0,0) a mutation swapping the
      // centre's ordinates is invisible, because they are equal — the fixture
      // could not distinguish, and one in `transform.ts` proved it by dying
      // over there while every case here stayed green.
      [wire("deg", "value", "ang", "degrees"), wire("three", "value", "o", "x"), wire("ten", "value", "o", "y"),
       wire("m", "curve", "t", "curve"), wire("o", "point", "t", "centre"), wire("ang", "angle", "t", "angle"),
       wire("t", "curve", "out", "curve")],
    ));
    expect(geometryOf(g.entities[0])).toEqual(
      geometryOf(rotateEntityInWorld(base, { x: 3, y: 10, z: 0 }, { x: 0, y: 0, z: 1 }, Math.PI / 2)),
    );
  });

  it("mirror — reflecting in a vertical plane gives the same entity, both ways", () => {
    const base = liftedLine();
    const g = run(lifted(
      [node("p1", "point"), node("p2", "point"), node("t", "mirror")],
      [wire("z", "value", "p1", "x"), wire("z", "value", "p1", "y"),
       wire("z", "value", "p2", "x"), wire("ten", "value", "p2", "y"),
       wire("m", "curve", "t", "curve"), wire("p1", "point", "t", "from"), wire("p2", "point", "t", "to"),
       wire("t", "curve", "out", "curve")],
    ));
    expect(geometryOf(g.entities[0])).toEqual(
      geometryOf(mirrorEntityInWorld(base, { x: 0, y: 0, z: 0 }, { x: 0, y: 10, z: 0 }, { x: 0, y: 0, z: 1 })),
    );
  });

  /**
   * ⚠⚠ **THE ONE THAT WAS ACTUALLY WRONG, and the only case here that has ever
   * failed.** A uniform scale about a centre moves an entity's HEIGHT as well as
   * its plan position. The node called plain `scaleEntity`, which never touches
   * `elevation`: **a line at 4 scaled by two gave 4 through the graph and 8
   * through SCALE.**
   *
   * ⚠ Correct when written — until `vector3` let a graph entity carry an
   * elevation, the two functions were identical for every graph. **The line did
   * not change; the type underneath it widened.**
   */
  it("⚠⚠ scale — a uniform scale moves the HEIGHT too, and the rest agrees", () => {
    const base = liftedLine();
    const g = run(lifted(
      [node("two", "number", { value: 2 }), node("o", "point"), node("t", "scale")],
      // ⚠ Asymmetric centre, for the reason `rotate` above gives.
      [wire("three", "value", "o", "x"), wire("ten", "value", "o", "y"),
       wire("m", "curve", "t", "curve"), wire("o", "point", "t", "centre"), wire("two", "value", "t", "factor"),
       wire("t", "curve", "out", "curve")],
    ));
    const viaCommand = scaleEntityInWorld(base, { x: 3, y: 10, z: 0 }, 2);
    expect(elevationOf(viaCommand), "the command route must scale the height").toBe(8);
    expect(geometryOf(g.entities[0]), "the graph route must agree with SCALE").toEqual(
      geometryOf(viaCommand),
    );
  });

  it("offset — a parallel curve is the same entity, both ways", () => {
    const base = liftedLine();
    const g = run(lifted(
      // ⚠ `three` comes from the shared fixture — declaring a second node with
      // the same id here produced NO geometry and NO refusal, which is how this
      // case failed the moment it started comparing more than one field.
      [node("sp", "point"), node("t", "offset")],
      [wire("z", "value", "sp", "x"), wire("ten", "value", "sp", "y"),
       wire("m", "curve", "t", "curve"), wire("three", "value", "t", "distance"), wire("sp", "point", "t", "side"),
       wire("t", "curve", "out", "curve")],
    ));
    const oc = offsetEntity(base, 3, { x: 0, y: 10 });
    expect(oc.ok, "the offset fixture refused — the comparison below is blind").toBe(true);
    expect(geometryOf(g.entities[0])).toEqual(geometryOf(oc.ok ? oc.entity : undefined));
  });

  /**
   * ⚠ `array` is the one pair that computes positions INDEPENDENTLY — the
   * command derives them from columns/rows/spacing through `arrayPlacements`,
   * the graph from a step vector times a count. **The full agreement test waits
   * on the ARRAY entity's third axis** (see the block header on why no field is
   * named here); what is held for now is that a plan step leaves every item at
   * the height it started from.
   */
  it("array — a plan step keeps every item at its own height", () => {
    liftedLine();
    const g = run(lifted(
      [node("v2", "vector"), node("t", "array", { count: 3 })],
      [wire("ten", "value", "v2", "dx"), wire("z", "value", "v2", "dy"),
       wire("m", "curve", "t", "curve"), wire("v2", "vector", "t", "step"),
       wire("t", "curve", "out", "curve")],
    ));
    expect(g.entities.length).toBe(3);
    expect((g.entities as LineEntity[]).map(elevationOf)).toEqual([4, 4, 4]);
  });
});

/**
 * ⚠⚠ **THE AGREEMENT TEST — the one pair in this file that compares two
 * IMPLEMENTATIONS rather than pinning a shared function.**
 *
 * Both routes to a 3D array were taken: §6.10's `ARRAY` gained `levels` and
 * `levelSpacing`, and §17's graph gained a `z` on its step. **The caveat was
 * that a drafter must not get different results from the two**, and this is
 * that caveat as a question with an answer.
 *
 * ⚠ **The direction is "the graph reproduces ARRAY", not that the two are
 * equivalent.** The graph's axes are arbitrary vectors and the command's are
 * UCS-aligned, so the command is the subset and it is the one quoted.
 *
 * ⚠⚠ **THE ORDERING IS PART OF THE CONTRACT, ASSERTED IN ORDER.** *An unordered
 * comparison would silently permit a route that arrays in a different sequence*,
 * which a drafter meets as their items numbered differently. §6.10 is
 * level-major above row-major — along a row, up the rows, then up the storeys —
 * and the chain below is built `levels -> rows -> columns` **because the LAST
 * array node varies fastest**, which is what puts columns innermost.
 */
describe("⚠⚠ the graph reproduces ARRAY's positions, in ARRAY's order", () => {
  /**
   * ⚠⚠ **PAIRWISE DISTINCT, counts AND spacings, and that is the fixture doing
   * work rather than decoration.**
   *
   * This read `C = 3, R = 2, LV = 2` for its first hour. **Rows and levels were
   * both 2, so a route that transposed them produced the same SET of positions**
   * — and the case survived only because the ordered comparison saw the
   * sequence change and because `RS !== LS`. *That is two accidents standing in
   * for a fixture.*
   *
   * ⚠ The general shape, from the kernel session's surface oracle: *a suite of
   * square patches on [0,1]² agrees perfectly with an evaluator that has u and v
   * the wrong way round throughout.* **Only a case where the axes genuinely
   * DIFFER can see a transposition** — and equal SPACINGS hide one even when the
   * counts differ, because the positions come out the same set.
   *
   * ⚠ Both transpositions are mutated below the test and both die.
   */
  const C = 4, R = 3, LV = 2, CS = 10, RS = 5, LS = 100;

  const wireOf = (fn: string, fs: string, tn: string, ts: string) =>
    ({ from: { node: fn, socket: fs }, to: { node: tn, socket: ts } });

  /**
   * ⚠⚠ **THE STEP HAS TO BE REPLICATED, and finding that out was the finding.**
   *
   * §17.2 does not broadcast: *"a radius of 5 against ten centres draws ONE
   * circle and reports the truncation"*. **So chaining two `array` nodes does
   * NOT give a grid** — the second sees N curves against ONE step vector,
   * `matchLengths` takes the minimum, and only the first curve is arrayed.
   * Measured: two chained arrays of 2 and 3 give **three** items, not six, and
   * report `truncated: ["ar2"]`.
   *
   * ⚠ It is honest rather than silent, and it is expressible — §17.2's own
   * bargain is that *"ten circles of one radius need ten radii, which `series`
   * produces with a step of ZERO"*. **That is exactly what these two `series`
   * nodes per stage are**, and their `count` is the number of curves ARRIVING
   * at that stage: 1, then LV, then LV*R.
   */
  const gridGraph = () => {
    const nodes = [
      node("z", "number", { value: 0 }), node("one", "number", { value: 1 }),
      node("a", "point"), node("b", "point"), node("l", "line"), node("out", "draw"),
    ];
    const wires = [
      wireOf("z", "value", "a", "x"), wireOf("z", "value", "a", "y"),
      wireOf("one", "value", "b", "x"), wireOf("z", "value", "b", "y"),
      wireOf("a", "point", "l", "start"), wireOf("b", "point", "l", "end"),
    ];
    const stages: [string, number, number, number][] = [
      ["lv", LV, LS, 1],
      ["rw", R, RS, LV],
      ["cl", C, CS, LV * R],
    ];
    let src = "l";
    for (const [tag, count, step, incoming] of stages) {
      nodes.push(
        node(`${tag}s`, "number", { value: step }),
        node(`${tag}zero`, "series", { count: incoming }),
        node(`${tag}rep`, "series", { count: incoming }),
        node(`${tag}v`, "vector3"),
        node(`${tag}a`, "array", { count }),
      );
      wires.push(
        wireOf("z", "value", `${tag}zero`, "start"), wireOf("z", "value", `${tag}zero`, "step"),
        wireOf(`${tag}s`, "value", `${tag}rep`, "start"), wireOf("z", "value", `${tag}rep`, "step"),
        wireOf(tag === "cl" ? `${tag}rep` : `${tag}zero`, "values", `${tag}v`, "dx"),
        wireOf(tag === "rw" ? `${tag}rep` : `${tag}zero`, "values", `${tag}v`, "dy"),
        wireOf(tag === "lv" ? `${tag}rep` : `${tag}zero`, "values", `${tag}v`, "dz"),
        wireOf(src, "curve", `${tag}a`, "curve"), wireOf(`${tag}v`, "vector", `${tag}a`, "step"),
      );
      src = `${tag}a`;
    }
    wires.push(wireOf(src, "curve", "out", "curve"));
    return { nodes, wires };
  };

  const commandPlacements = () =>
    arrayPlacements(
      {
        kind: "rectangular",
        columns: C, rows: R, columnSpacing: CS, rowSpacing: RS,
        levels: LV, levelSpacing: LS,
      } as Parameters<typeof arrayPlacements>[0],
      { x: 0, y: 0 },
    );

  it("⚠⚠ every position, in order, including the sparse ground level", () => {
    const placements = commandPlacements();
    expect(Array.isArray(placements), "ARRAY refused — the comparison below is blind").toBe(true);
    const ps = placements as Extract<ReturnType<typeof arrayPlacements>, unknown[]>;

    const g = run(gridGraph());
    expect(g.refusal, "the graph refused — nothing to compare").toBeNull();
    expect(g.truncated, "the graph truncated — the step lists do not match the curves").toEqual([]);

    /**
     * ⚠ NON-VACUITY, on both sides and on the CONTENT. Two empty lists are
     * equal; so are two lists of twelve identical points. A grid whose items all
     * sat on the source would compare equal here and be a broken array.
     */
    expect(ps.length).toBe(C * R * LV);
    expect(g.entities.length).toBe(C * R * LV);
    expect(new Set(ps.map((p) => `${p.offset.x},${p.offset.y},${p.elevation ?? 0}`)).size)
      .toBe(C * R * LV);

    const fromGraph = (g.entities as LineEntity[]).map((e) => ({
      x: e.a.x, y: e.a.y, elevation: e.elevation,
    }));
    const fromCommand = ps.map((p) => ({
      x: p.offset.x, y: p.offset.y,
      // ⚠ `Placement.elevation` is a DELTA from the source and `Entity.elevation`
      // is ABSOLUTE — the same noun for different things. The source here has
      // none, so the sum is the delta; asserting it this way rather than reading
      // the delta straight across is what makes the distinction visible.
      elevation: p.elevation === undefined ? undefined : 0 + p.elevation,
    }));

    expect(fromGraph, "the two routes disagree about where the items go").toEqual(fromCommand);
  });

  /**
   * ⚠ The ground level carries NO `elevation` key, rather than a zero — sparse,
   * absent-means-0, exactly as `Entity.elevation` is. **A flat array must be
   * field-for-field what it was before the third axis existed**, so this asserts
   * the absence rather than the value.
   */
  it("⚠ the ground level has no elevation FIELD, on both sides", () => {
    const ps = commandPlacements() as Extract<ReturnType<typeof arrayPlacements>, unknown[]>;
    expect("elevation" in ps[0], "ARRAY wrote a field where it wrote none before").toBe(false);
    const g = run(gridGraph());
    expect("elevation" in (g.entities[0] as LineEntity), "the graph wrote a zero field").toBe(false);
  });
});
