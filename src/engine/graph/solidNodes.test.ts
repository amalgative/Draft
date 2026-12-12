import { describe, expect, it } from "vitest";
import { evaluateGraph } from "./evaluate";
import type { NodeGraph } from "./nodeGraph";
import type { SolidEntity } from "../scene/entity";

/**
 * §16.11's EXTRUDE as a node — the seam between §17 and §16.
 *
 * ⚠⚠ `solid` was a declared wire kind with NO DOOR since the graph landed,
 * alongside `string` and `boolean`: a vocabulary nothing could speak. This is
 * the first node that produces one, and `draw` learned to commit one.
 */
let n = 0;
const ids = () => { n = 0; return () => `g${++n}`; };
const run = (g: NodeGraph) => evaluateGraph(g, { nextId: ids(), layerId: "0" });
const node = (id: string, type: string, params: Record<string, number | string | boolean> = {}) =>
  ({ id, type, params });
const wire = (fn: string, fs: string, tn: string, ts: string) =>
  ({ from: { node: fn, socket: fs }, to: { node: tn, socket: ts } });

/** A 40x20 rectangle at the origin, as nodes. */
const RECT = [
  node("z", "number", { value: 0 }), node("w", "number", { value: 40 }),
  node("hh", "number", { value: 20 }),
  node("o", "point"), node("far", "point"), node("rect", "rectangle"),
];
const RECT_W = [
  wire("z", "value", "o", "x"), wire("z", "value", "o", "y"),
  wire("w", "value", "far", "x"), wire("hh", "value", "far", "y"),
  wire("o", "point", "rect", "corner"), wire("far", "point", "rect", "opposite"),
];

describe("§16.11 a graph can drive a SOLID", () => {
  it("⚠⚠ extrudes a closed profile, and `draw` commits it", () => {
    const r = run({
      nodes: [
        ...RECT, node("h", "number", { value: 12 }),
        node("ex", "extrude"), node("d", "draw"),
      ],
      wires: [
        ...RECT_W,
        wire("rect", "curve", "ex", "curve"), wire("h", "value", "ex", "height"),
        wire("ex", "solid", "d", "solid"),
      ],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(1);
    const s = r.entities[0] as SolidEntity;
    expect(s.type).toBe("solid");
    expect(s.primitive.kind).toBe("extrusion");
    expect((s.primitive as { height: number }).height).toBe(12);
  });

  it("⚠⚠ the profile is DETACHED, because nothing committed it", () => {
    /**
     * The profile arrives on a WIRE — computed, never put in the drawing, since
     * only `draw` commits. So there is no entity for the solid to point at, and
     * storing an id that resolves to nothing would be a dangling reference that
     * survives into the file. The GRAPH is the history instead.
     */
    const r = run({
      nodes: [
        ...RECT, node("h", "number", { value: 5 }),
        node("ex", "extrude"), node("d", "draw"),
      ],
      wires: [
        ...RECT_W,
        wire("rect", "curve", "ex", "curve"), wire("h", "value", "ex", "height"),
        wire("ex", "solid", "d", "solid"),
      ],
    });
    const s = r.entities[0] as SolidEntity;
    expect((s.primitive as { profileId: string }).profileId).toBe("");
    // ⚠ And the rectangle itself is NOT in the drawing: only the solid reached
    // a sink. The profile is consumed by being unwired, not by a flag.
    expect(r.entities.filter((e) => e.type === "polyline")).toHaveLength(0);
  });

  it("⚠ REFUSES an open curve, naming its type", () => {
    // A line wired into an extrude would otherwise produce nothing, forever,
    // with the drafter looking at a correct-seeming graph. §16.11's command
    // refuses one too.
    const r = run({
      nodes: [
        node("z", "number", { value: 0 }), node("ten", "number", { value: 10 }),
        node("a", "point"), node("b", "point"), node("l", "line"),
        node("h", "number", { value: 3 }), node("ex", "extrude"), node("d", "draw"),
      ],
      wires: [
        wire("z", "value", "a", "x"), wire("z", "value", "a", "y"),
        wire("ten", "value", "b", "x"), wire("z", "value", "b", "y"),
        wire("a", "point", "l", "start"), wire("b", "point", "l", "end"),
        wire("l", "curve", "ex", "curve"), wire("h", "value", "ex", "height"),
        wire("ex", "solid", "d", "solid"),
      ],
    });
    expect(r.refusal?.key).toBe("graph.refuse.extrudeOpen");
    expect(r.refusal?.params?.type).toBe("line");
  });

  it("a height of zero makes no solid — a profile is not a thin body", () => {
    const r = run({
      nodes: [
        ...RECT, node("h", "number", { value: 0 }),
        node("ex", "extrude"), node("d", "draw"),
      ],
      wires: [
        ...RECT_W,
        wire("rect", "curve", "ex", "curve"), wire("h", "value", "ex", "height"),
        wire("ex", "solid", "d", "solid"),
      ],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(0);
  });

  it("⚠ ONE sink, two sockets — a curve and a solid together", () => {
    // A second `drawSolid` node would be a second answer to "what puts geometry
    // in the drawing", which is the thing §17.3 exists to have exactly one of.
    const r = run({
      nodes: [
        ...RECT, node("h", "number", { value: 7 }),
        node("ex", "extrude"), node("d", "draw"),
      ],
      wires: [
        ...RECT_W,
        wire("rect", "curve", "ex", "curve"), wire("h", "value", "ex", "height"),
        wire("rect", "curve", "d", "curve"), wire("ex", "solid", "d", "solid"),
      ],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(2);
    expect(r.entities.map((e) => e.type).sort()).toEqual(["polyline", "solid"]);
  });

  it("⚠ many profiles, many heights — per-index, like every other node", () => {
    /**
     * ⚠⚠ **Every point input needs a LIST, and building this fixture is what
     * teaches why §17.2's no-broadcast rule bites.** Two earlier versions of
     * this test wired a single `0` into a point's `y` and got ONE rectangle:
     * matching cuts to the shortest, so one scalar truncates the entire chain
     * downstream of it. `series` with a step of zero is how a constant is
     * spread, and §17.2 says exactly that — "ten need ten radii, which `series`
     * gives with a step of zero".
     */
    const r = run({
      nodes: [
        node("z", "number", { value: 0 }),
        node("fifty", "number", { value: 50 }),
        node("twenty", "number", { value: 20 }),
        node("five", "number", { value: 5 }),
        // Three of everything, including three zeroes and three twenties.
        node("xs", "series", { count: 3 }),      // 0, 50, 100
        node("zeros", "series", { count: 3 }),   // 0, 0, 0
        node("offs", "series", { count: 3 }),    // 20, 70, 120
        node("twenties", "series", { count: 3 }),// 20, 20, 20
        node("hs", "series", { count: 3 }),      // 5, 10, 15
        node("p0", "point"), node("p1", "point"),
        node("rect", "rectangle"), node("ex", "extrude"), node("d", "draw"),
      ],
      wires: [
        wire("z", "value", "xs", "start"), wire("fifty", "value", "xs", "step"),
        wire("z", "value", "zeros", "start"), wire("z", "value", "zeros", "step"),
        wire("twenty", "value", "offs", "start"), wire("fifty", "value", "offs", "step"),
        wire("twenty", "value", "twenties", "start"), wire("z", "value", "twenties", "step"),
        wire("five", "value", "hs", "start"), wire("five", "value", "hs", "step"),
        wire("xs", "values", "p0", "x"), wire("zeros", "values", "p0", "y"),
        wire("offs", "values", "p1", "x"), wire("twenties", "values", "p1", "y"),
        wire("p0", "point", "rect", "corner"), wire("p1", "point", "rect", "opposite"),
        wire("rect", "curve", "ex", "curve"), wire("hs", "values", "ex", "height"),
        wire("ex", "solid", "d", "solid"),
      ],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(3);
    const hs = (r.entities as SolidEntity[])
      .map((s) => (s.primitive as { height: number }).height).sort((a, b) => a - b);
    expect(hs).toEqual([5, 10, 15]);
  });
});
