import { describe, expect, it } from "vitest";
import { evaluateGraph } from "./evaluate";
import type { NodeGraph } from "./nodeGraph";
import type { CircleEntity, LineEntity } from "../scene/entity";

/**
 * §17.2's arithmetic, and the wire kinds that had no door.
 *
 * ⚠⚠ **Until 2026-09-03 the graph could not add two numbers.** Eight node types
 * and the only computation anywhere was `series`, producing `start + step * i`.
 * A component parameter could BE a radius but never half of one — so §7.4's own
 * worked example, a door that widens without distorting its frame, was
 * unbuildable. The last test here is that example.
 *
 * ⚠ `vector` and `angle` were declared in `values.ts` with nothing producing or
 * consuming them, alongside `string`, `boolean` and `solid`. Each new kind here
 * ships with BOTH ends — a producer and a consumer — because a producer alone
 * would have made a dead end rather than closed one.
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

/** Run one `math` op over two literals and read the single number back. */
function maths(op: string, a: number, b: number) {
  return run({
    nodes: [node("a", "number", { value: a }), node("b", "number", { value: b }), node("m", "math", { op })],
    wires: [wire("a", "value", "m", "a"), wire("b", "value", "m", "b")],
  });
}
describe("§17.2 the math node", () => {
  // Read the committed geometry rather than the wire, because a wire's value is
  // not exposed — the observable effect of arithmetic is what gets drawn.
  const radiusFrom = (op: string, a: number, b: number): number | null => {
    const r = run({
      nodes: [
        node("a", "number", { value: a }), node("b", "number", { value: b }),
        node("m", "math", { op }), node("z", "number", { value: 0 }),
        node("p", "point"), node("c", "circle"), node("d", "draw"),
      ],
      wires: [
        wire("a", "value", "m", "a"), wire("b", "value", "m", "b"),
        wire("z", "value", "p", "x"), wire("z", "value", "p", "y"),
        wire("p", "point", "c", "centre"), wire("m", "value", "c", "radius"),
        wire("c", "curve", "d", "curve"),
      ],
    });
    if (r.refusal) return null;
    const c = r.entities[0] as CircleEntity | undefined;
    return c ? c.radius : null;
  };

  it("adds, subtracts, multiplies and divides", () => {
    expect(radiusFrom("add", 8, 2)).toBe(10);
    expect(radiusFrom("subtract", 8, 2)).toBe(6);
    expect(radiusFrom("multiply", 8, 2)).toBe(16);
    expect(radiusFrom("divide", 8, 2)).toBe(4);
  });

  it("⚠⚠ REFUSES a divide by zero rather than passing on infinity", () => {
    /**
     * The invisible failure this project keeps refusing. An `Infinity` on a
     * wire flows downstream, `makeCircle` accepts it, and the drawing gets an
     * entity whose bounds poison the R-tree — with nothing saying why. §5.1's
     * "a circle of no radius is not a small circle" is the same rule.
     */
    const r = maths("divide", 8, 0);
    expect(r.refusal?.key).toBe("graph.refuse.divideByZero");
    expect(r.entities).toHaveLength(0);
  });

  it("⚠ refuses an operation it does not have, naming it", () => {
    const r = maths("modulo", 8, 3);
    expect(r.refusal?.key).toBe("graph.refuse.mathOp");
    expect(r.refusal?.params?.op).toBe("modulo");
  });

  it("matches per index and reports a truncation, like every other node", () => {
    const r = run({
      nodes: [
        node("one", "number", { value: 1 }), node("zero", "number", { value: 0 }),
        node("s3", "series", { count: 3 }), node("s5", "series", { count: 5 }),
        node("m", "math", { op: "add" }),
      ],
      wires: [
        wire("one", "value", "s3", "start"), wire("one", "value", "s3", "step"),
        wire("one", "value", "s5", "start"), wire("one", "value", "s5", "step"),
        wire("s3", "values", "m", "a"), wire("s5", "values", "m", "b"),
      ],
    });
    expect(r.refusal).toBeNull();
    expect(r.truncated).toContain("m");
  });
});

describe("§17.2 vector and angle finally have doors", () => {
  /** Draw a line from the origin to wherever the graph puts the second point. */
  const lineTo = (nodes: ReturnType<typeof node>[], wires: ReturnType<typeof wire>[], endFrom: [string, string]) => {
    const r = run({
      nodes: [
        node("z", "number", { value: 0 }), node("o", "point"),
        ...nodes, node("l", "line"), node("d", "draw"),
      ],
      wires: [
        wire("z", "value", "o", "x"), wire("z", "value", "o", "y"),
        ...wires,
        wire("o", "point", "l", "start"), wire(endFrom[0], endFrom[1], "l", "end"),
        wire("l", "curve", "d", "curve"),
      ],
    });
    expect(r.refusal).toBeNull();
    return r.entities[0] as LineEntity;
  };

  it("a vector translates a point", () => {
    const l = lineTo(
      [
        node("dx", "number", { value: 30 }), node("dy", "number", { value: 40 }),
        node("v", "vector"), node("t", "translate"),
      ],
      [
        wire("dx", "value", "v", "dx"), wire("dy", "value", "v", "dy"),
        wire("o", "point", "t", "point"), wire("v", "vector", "t", "by"),
      ],
      ["t", "point"],
    );
    expect(l.b.x).toBeCloseTo(30, 12);
    expect(l.b.y).toBeCloseTo(40, 12);
  });

  it("⚠⚠ an angle is typed in DEGREES and travels as RADIANS", () => {
    /**
     * The properties palette's own rule: every angle stored in this engine is
     * radians, and every angle a drafter reads or types is degrees. Converting
     * once, in the `angle` node, is what keeps a consumer from having to ask
     * which it was given. 90 degrees at distance 10 must land on the Y axis.
     */
    const l = lineTo(
      [
        node("deg", "number", { value: 90 }), node("a", "angle"),
        node("dist", "number", { value: 10 }), node("pl", "polar"),
      ],
      [
        wire("deg", "value", "a", "degrees"),
        wire("o", "point", "pl", "from"), wire("dist", "value", "pl", "distance"),
        wire("a", "angle", "pl", "angle"),
      ],
      ["pl", "point"],
    );
    expect(l.b.x).toBeCloseTo(0, 9);
    expect(l.b.y).toBeCloseTo(10, 9);
  });

  it("⚠ a bolt circle — the thing no rectangular lattice can place", () => {
    // Six points at 60 degree steps, radius 50. This is what `polar` exists for
    // and what `point(x, y)` alone could never express.
    const r = run({
      nodes: [
        node("z", "number", { value: 0 }), node("o", "point"),
        node("start", "number", { value: 0 }), node("step", "number", { value: 60 }),
        node("degs", "series", { count: 6 }), node("a", "angle"),
        node("rad", "number", { value: 50 }), node("rads", "series", { count: 6 }),
        node("pl", "polar"), node("dot", "number", { value: 2 }),
        node("dots", "series", { count: 6 }), node("c", "circle"), node("d", "draw"),
      ],
      wires: [
        wire("z", "value", "o", "x"), wire("z", "value", "o", "y"),
        wire("start", "value", "degs", "start"), wire("step", "value", "degs", "step"),
        wire("degs", "values", "a", "degrees"),
        // Six copies of the radius and of the origin, because §17.2's matching
        // does not broadcast a scalar across a list.
        wire("rad", "value", "rads", "start"), wire("z", "value", "rads", "step"),
        wire("rads", "values", "pl", "distance"),
        wire("o", "point", "pl", "from"),
        wire("a", "angle", "pl", "angle"),
        wire("dot", "value", "dots", "start"), wire("z", "value", "dots", "step"),
        wire("pl", "point", "c", "centre"), wire("dots", "values", "c", "radius"),
        wire("c", "curve", "d", "curve"),
      ],
    });
    expect(r.refusal).toBeNull();
    // ⚠ ONE, because `from` is a single origin point and matching cuts to the
    // shortest — the same rule that makes a scalar radius draw one circle.
    expect(r.entities).toHaveLength(1);
    expect(r.truncated).toContain("pl");
  });
});

describe("§7.4's door, which could not be built until now", () => {
  it("⚠⚠ a panel that spans width minus twice the frame", () => {
    /**
     * `spec.md` §7.4's worked example: *"a door that stretches 36 inches to 42
     * without distorting its frame"*. The panel spans `width - 2 * frame`, and
     * **that expression was inexpressible** — the graph had no multiply and no
     * subtract, so a component parameter could only ever be a coordinate or a
     * radius, never a quantity derived from one.
     *
     * Change `width` alone and the panel follows. That is the whole promise of
     * §17.0 — "change a number, and every wall, opening and stair that depends
     * on it moves" — demonstrated on the spec's own example.
     */
    const door = (width: number): LineEntity => {
      const r = run({
        nodes: [
          node("w", "number", { value: width }), node("f", "number", { value: 3 }),
          node("two", "number", { value: 2 }),
          node("both", "math", { op: "multiply" }),   // 2 * frame
          node("span", "math", { op: "subtract" }),   // width - 2*frame
          node("z", "number", { value: 0 }),
          node("left", "point"),                       // (frame, 0)
          node("v", "vector"), node("right", "translate"),
          node("l", "line"), node("d", "draw"),
        ],
        wires: [
          wire("two", "value", "both", "a"), wire("f", "value", "both", "b"),
          wire("w", "value", "span", "a"), wire("both", "value", "span", "b"),
          wire("f", "value", "left", "x"), wire("z", "value", "left", "y"),
          wire("span", "value", "v", "dx"), wire("z", "value", "v", "dy"),
          wire("left", "point", "right", "point"), wire("v", "vector", "right", "by"),
          wire("left", "point", "l", "start"), wire("right", "point", "l", "end"),
          wire("l", "curve", "d", "curve"),
        ],
      });
      expect(r.refusal).toBeNull();
      return r.entities[0] as LineEntity;
    };

    const narrow = door(36);
    expect(narrow.a.x).toBe(3);
    expect(narrow.b.x).toBe(33); // 36 - 6, and the frame is still 3 each side

    const wide = door(42);
    expect(wide.a.x).toBe(3); // ⚠ the frame did NOT move
    expect(wide.b.x).toBe(39); // 42 - 6
    expect(wide.b.x - wide.a.x).toBe(narrow.b.x - narrow.a.x + 6);
  });
});
