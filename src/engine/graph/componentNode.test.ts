import { describe, expect, it } from "vitest";
import { evaluateGraph } from "./evaluate";
import type { NodeGraph } from "./nodeGraph";
import { pt } from "../geometry/vec";
import type { BlockDefinition } from "../scene/block";
import type { CircleEntity } from "../scene/entity";

/**
 * §17.2's ESCAPE FROM DATA TREES — the `component` node.
 *
 * ⚠⚠ **§17.2 refuses trees and names this as the answer** — *"a component
 * (§17.6) where a tree would have been"*, *"nested iteration becomes a
 * component graph invoked per item rather than a branch structure"*. That
 * refusal shipped 2026-09-01 and its replacement did not, so for two days the
 * graph could neither branch NOR nest. **A refusal whose alternative is unbuilt
 * is not a design; it is a gap with a rationale attached.**
 */
let n = 0;
const ids = () => {
  n = 0;
  return () => `g${++n}`;
};
const node = (id: string, type: string, params: Record<string, number | string | boolean> = {}) =>
  ({ id, type, params });
const wire = (fn: string, fs: string, tn: string, ts: string) =>
  ({ from: { node: fn, socket: fs }, to: { node: tn, socket: ts } });

/** A definition whose graph draws one circle, radius `n1.value`. */
const widget = (): BlockDefinition => ({
  id: "widget",
  name: "Widget",
  basePoint: pt(0, 0),
  entities: [],
  params: { "n1.value": 5 },
  graph: {
    nodes: [
      node("n1", "number", { value: 5 }),
      node("n2", "number", { value: 0 }),
      node("n3", "point"),
      node("n4", "circle"),
      node("n5", "draw"),
    ],
    wires: [
      wire("n2", "value", "n3", "x"), wire("n2", "value", "n3", "y"),
      wire("n3", "point", "n4", "centre"), wire("n1", "value", "n4", "radius"),
      wire("n4", "curve", "n5", "curve"),
    ],
  },
});

const run = (g: NodeGraph, defs: Record<string, BlockDefinition> = { widget: widget() }) =>
  evaluateGraph(g, {
    nextId: ids(),
    layerId: "0",
    definition: (id) => defs[id],
  });

describe("§17.2 a graph can instance a component", () => {
  it("draws it once at its own defaults when no parameter is named", () => {
    const r = run({
      nodes: [node("c", "component", { name: "widget" }), node("d", "draw")],
      wires: [wire("c", "curve", "d", "curve")],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(1);
    expect((r.entities[0] as CircleEntity).radius).toBe(5);
  });

  it("⚠⚠ ONE INSTANCE PER ITEM — the nested iteration trees were traded for", () => {
    /**
     * The whole point. A list of four radii draws four widgets, each at its own
     * size, from a definition that knows nothing about lists. This is what
     * §17.2 means by *"invoked per item"*, and it is the capability that made
     * refusing data trees a trade rather than a subtraction.
     */
    const r = run({
      nodes: [
        node("start", "number", { value: 2 }), node("step", "number", { value: 3 }),
        node("s", "series", { count: 4 }),
        node("c", "component", { name: "widget", parameter: "n1.value" }),
        node("d", "draw"),
      ],
      wires: [
        wire("start", "value", "s", "start"), wire("step", "value", "s", "step"),
        wire("s", "values", "c", "value"),
        wire("c", "curve", "d", "curve"),
      ],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(4);
    const radii = (r.entities as CircleEntity[]).map((e) => e.radius).sort((a, b) => a - b);
    expect(radii).toEqual([2, 5, 8, 11]);
  });

  it("⚠ a component still on its defaults is not a component nobody parameterised", () => {
    // Naming a parameter but wiring nothing gives an EMPTY list, so no
    // instances — not one at the default. An unwired input is nothing to do,
    // which is the rule every other node follows.
    const r = run({
      nodes: [
        node("c", "component", { name: "widget", parameter: "n1.value" }),
        node("d", "draw"),
      ],
      wires: [wire("c", "curve", "d", "curve")],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(0);
  });
});

describe("§17.2 what the component node refuses", () => {
  it("⚠⚠ REFUSES inside a component's own graph — this is what stops recursion", () => {
    /**
     * `componentContents` evaluates a definition's graph and passes NO
     * definition reader, exactly as it passes no `lookup`. So a component that
     * instanced itself would recurse until the stack went; instead the node
     * finds no reader and refuses with a reason.
     *
     * ⚠ The absence IS the guard. There is no depth counter and no visited set
     * to get wrong — the capability simply is not handed down.
     */
    const r = evaluateGraph(
      {
        nodes: [node("c", "component", { name: "widget" }), node("d", "draw")],
        wires: [wire("c", "curve", "d", "curve")],
      },
      { nextId: ids(), layerId: "0" }, // no `definition`, as a definition's own graph is run
    );
    expect(r.refusal?.key).toBe("graph.refuse.componentNested");
    expect(r.entities).toHaveLength(0);
  });

  it("⚠⚠ a self-referencing definition terminates instead of hanging", () => {
    /**
     * The case the refusal above exists for, built end to end: a definition
     * whose own graph instances itself. Without the guard this recurses
     * forever; with it, the OUTER evaluation refuses and says why.
     */
    const selfish: BlockDefinition = {
      id: "selfish",
      name: "Selfish",
      basePoint: pt(0, 0),
      entities: [],
      graph: {
        nodes: [node("c", "component", { name: "selfish" }), node("d", "draw")],
        wires: [wire("c", "curve", "d", "curve")],
      },
    };
    const r = run(
      {
        nodes: [node("c", "component", { name: "selfish" }), node("d", "draw")],
        wires: [wire("c", "curve", "d", "curve")],
      },
      { selfish },
    );
    // The inner evaluation refuses, and `componentContents` falls back to the
    // definition's stored entities — which are none. Terminates either way.
    expect(r.entities).toHaveLength(0);
  });

  it("⚠ refuses a definition that is not there, rather than drawing nothing", () => {
    // `pick`'s argument: drawing nothing is indistinguishable from a graph that
    // is still being built, and the drafter cannot tell which.
    const r = run({
      nodes: [node("c", "component", { name: "ghost" }), node("d", "draw")],
      wires: [wire("c", "curve", "d", "curve")],
    });
    expect(r.refusal?.key).toBe("graph.refuse.componentGone");
    expect(r.refusal?.params?.id).toBe("ghost");
  });

  it("an unnamed component is the ordinary state of a node just added", () => {
    const r = run({
      nodes: [node("c", "component"), node("d", "draw")],
      wires: [wire("c", "curve", "d", "curve")],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(0);
  });
});
