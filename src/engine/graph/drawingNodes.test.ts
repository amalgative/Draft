import { describe, expect, it } from "vitest";
import { evaluateGraph } from "./evaluate";
import type { NodeGraph } from "./nodeGraph";
import type { ArcEntity, CircleEntity, PolylineEntity } from "../scene/entity";

/**
 * §17's drawing vocabulary — `scale`, `polyline`, `arc`, `rectangle`.
 *
 * ⚠⚠ `polyline` is the first REDUCTION in the set: it consumes a whole list and
 * makes ONE curve, where every other node matches per index. That is allowed
 * because the result is still flat — §17.2 refuses TREES, not reductions — and
 * the last test here pins the cost that choice carries.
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

/** (0,0) as a point node, plus the zero every graph here needs. */
const ORIGIN = [node("z", "number", { value: 0 }), node("o", "point")];
const ORIGIN_W = [wire("z", "value", "o", "x"), wire("z", "value", "o", "y")];

describe("§6.4's SCALE, as a node", () => {
  const scaled = (factor: number) => {
    const r = run({
      nodes: [
        ...ORIGIN,
        node("ten", "number", { value: 10 }), node("c", "circle"),
        node("f", "number", { value: factor }), node("sc", "scale"),
        node("d", "draw"),
      ],
      wires: [
        ...ORIGIN_W,
        wire("o", "point", "c", "centre"), wire("ten", "value", "c", "radius"),
        wire("c", "curve", "sc", "curve"), wire("o", "point", "sc", "centre"),
        wire("f", "value", "sc", "factor"),
        wire("sc", "curve", "d", "curve"),
      ],
    });
    expect(r.refusal).toBeNull();
    return r.entities as CircleEntity[];
  };

  it("scales about the centre", () => {
    const [c] = scaled(3);
    expect(c.radius).toBeCloseTo(30, 9);
  });

  it("⚠ skips a factor of zero or below, as §6.4 refuses them", () => {
    // Zero collapses geometry to a point; a negative factor is a MIRROR wearing
    // a scale's name. Skipped rather than refused, because unlike `offset` the
    // input is a number the drafter can see and fix on the next pass.
    expect(scaled(0)).toHaveLength(0);
    expect(scaled(-2)).toHaveLength(0);
  });
});

describe("§5.4's ARC and §5.5's RECTANG, as nodes", () => {
  it("an arc takes RADIANS off the angle node, and stores them", () => {
    const r = run({
      nodes: [
        ...ORIGIN,
        node("rad", "number", { value: 5 }),
        node("d0", "number", { value: 0 }), node("d90", "number", { value: 90 }),
        node("a0", "angle"), node("a1", "angle"),
        node("arc", "arc"), node("dr", "draw"),
      ],
      wires: [
        ...ORIGIN_W,
        wire("d0", "value", "a0", "degrees"), wire("d90", "value", "a1", "degrees"),
        wire("o", "point", "arc", "centre"), wire("rad", "value", "arc", "radius"),
        wire("a0", "angle", "arc", "start"), wire("a1", "angle", "arc", "end"),
        wire("arc", "curve", "dr", "curve"),
      ],
    });
    expect(r.refusal).toBeNull();
    const a = r.entities[0] as ArcEntity;
    expect(a.type).toBe("arc");
    expect(a.startAngle).toBeCloseTo(0, 12);
    // 90 degrees in, radians stored — the `angle` node converted once.
    expect(a.endAngle).toBeCloseTo(Math.PI / 2, 12);
  });

  it("a rectangle is a CLOSED polyline of four vertices, not five", () => {
    // A rectangle storing its closure as a duplicate vertex would grip-edit
    // into a shape with two coincident corners.
    const r = run({
      nodes: [
        ...ORIGIN,
        node("w", "number", { value: 40 }), node("h", "number", { value: 20 }),
        node("far", "point"), node("rect", "rectangle"), node("dr", "draw"),
      ],
      wires: [
        ...ORIGIN_W,
        wire("w", "value", "far", "x"), wire("h", "value", "far", "y"),
        wire("o", "point", "rect", "corner"), wire("far", "point", "rect", "opposite"),
        wire("rect", "curve", "dr", "curve"),
      ],
    });
    const p = r.entities[0] as PolylineEntity;
    expect(p.type).toBe("polyline");
    expect(p.closed).toBe(true);
    expect(p.vertices).toHaveLength(4);
    expect(p.vertices.map((v) => [v.x, v.y])).toEqual([[0, 0], [40, 0], [40, 20], [0, 20]]);
  });

  it("⚠ a degenerate rectangle is skipped — zero width is a line", () => {
    const r = run({
      nodes: [
        ...ORIGIN,
        node("h", "number", { value: 20 }), node("far", "point"),
        node("rect", "rectangle"), node("dr", "draw"),
      ],
      wires: [
        ...ORIGIN_W,
        // x is zero for BOTH corners.
        wire("z", "value", "far", "x"), wire("h", "value", "far", "y"),
        wire("o", "point", "rect", "corner"), wire("far", "point", "rect", "opposite"),
        wire("rect", "curve", "dr", "curve"),
      ],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(0);
  });
});

describe("§17.2 polyline is a REDUCTION — many points, one curve", () => {
  /** Five points along +X at 0,10,20,30,40, through a series. */
  const FIVE = [
    node("z", "number", { value: 0 }), node("ten", "number", { value: 10 }),
    node("xs", "series", { count: 5 }), node("ys", "series", { count: 5 }),
    node("p", "point"),
  ];
  const FIVE_W = [
    wire("z", "value", "xs", "start"), wire("ten", "value", "xs", "step"),
    wire("z", "value", "ys", "start"), wire("z", "value", "ys", "step"),
    wire("xs", "values", "p", "x"), wire("ys", "values", "p", "y"),
  ];

  it("⚠⚠ makes ONE curve from a whole list, unlike every other node", () => {
    const r = run({
      nodes: [...FIVE, node("pl", "polyline"), node("d", "draw")],
      wires: [...FIVE_W, wire("p", "point", "pl", "points"), wire("pl", "curve", "d", "curve")],
    });
    expect(r.refusal).toBeNull();
    // ONE polyline, not five. `line` over the same points would have matched
    // per index and made nothing without a second point list.
    expect(r.entities).toHaveLength(1);
    const p = r.entities[0] as PolylineEntity;
    expect(p.vertices.map((v) => v.x)).toEqual([0, 10, 20, 30, 40]);
    expect(p.closed).toBe(false);
    // Straight between samples — the curve is in the points, not in bulges.
    expect(p.vertices.every((v) => v.bulge === 0)).toBe(true);
  });

  it("closes when asked", () => {
    const r = run({
      nodes: [...FIVE, node("pl", "polyline", { closed: true }), node("d", "draw")],
      wires: [...FIVE_W, wire("p", "point", "pl", "points"), wire("pl", "curve", "d", "curve")],
    });
    expect((r.entities[0] as PolylineEntity).closed).toBe(true);
  });

  it("fewer than two points makes nothing rather than refusing", () => {
    // An empty or single-point list is the ordinary state of a graph mid-build.
    const r = run({
      nodes: [...ORIGIN, node("pl", "polyline"), node("d", "draw")],
      wires: [...ORIGIN_W, wire("o", "point", "pl", "points"), wire("pl", "curve", "d", "curve")],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(0);
  });

  it("⚠⚠ two curves' worth of points make ONE polyline — §17.2's stated cost", () => {
    /**
     * The bargain §17.2 struck, met in practice. Saying "one polyline per
     * group" is precisely what a data TREE expresses, and §17.2 refuses trees:
     * *"a component (§17.6) where a tree would have been"*. So this is not a
     * defect to fix here — it is the shape of the answer, and a drafter meets
     * it first at this node.
     */
    const r = run({
      nodes: [
        node("z", "number", { value: 0 }), node("ten", "number", { value: 10 }),
        node("xs", "series", { count: 6 }), node("ys", "series", { count: 6 }),
        node("p", "point"), node("pl", "polyline"), node("d", "draw"),
      ],
      wires: [
        wire("z", "value", "xs", "start"), wire("ten", "value", "xs", "step"),
        wire("z", "value", "ys", "start"), wire("z", "value", "ys", "step"),
        wire("xs", "values", "p", "x"), wire("ys", "values", "p", "y"),
        wire("p", "point", "pl", "points"), wire("pl", "curve", "d", "curve"),
      ],
    });
    expect(r.entities).toHaveLength(1);
    expect((r.entities[0] as PolylineEntity).vertices).toHaveLength(6);
  });

  it("⚠ a polyline through DIVIDED points — the loop closing on itself", () => {
    // Draw a line, divide it, thread a polyline back through the divisions.
    // Nothing in this chain could be expressed before today.
    const r = run({
      nodes: [
        node("z", "number", { value: 0 }), node("ten", "number", { value: 10 }),
        node("a", "point"), node("b", "point"), node("l", "line"),
        node("dv", "divide", { count: 5 }),
        node("pl", "polyline"), node("d", "draw"),
      ],
      wires: [
        wire("z", "value", "a", "x"), wire("z", "value", "a", "y"),
        wire("ten", "value", "b", "x"), wire("z", "value", "b", "y"),
        wire("a", "point", "l", "start"), wire("b", "point", "l", "end"),
        wire("l", "curve", "dv", "curve"),
        wire("dv", "points", "pl", "points"),
        wire("pl", "curve", "d", "curve"),
      ],
    });
    expect(r.refusal).toBeNull();
    // ONE polyline, through the FOUR interior divisions of the source line.
    expect(r.entities).toHaveLength(1);
    const p = r.entities[0] as PolylineEntity;
    expect(p.vertices.map((v) => v.x)).toEqual([2, 4, 6, 8]);
    // ⚠ And the source line is NOT drawn: only the polyline reached `draw`.
    expect(r.entities.filter((e) => e.type === "line")).toHaveLength(0);
  });
});
