import { describe, expect, it } from "vitest";
import {
  componentContents,
  effectiveParams,
  graphWithParams,
  splitParamKey,
} from "./component";
import { flattenBlockRef } from "./blockGeometry";
import { makeBlockRefFields, type BlockDefinition } from "./block";
import { DEFAULT_APPEARANCE, makeCircle, type BlockRefEntity } from "./entity";
import { pt } from "../geometry/vec";
import type { NodeGraph } from "../graph/nodeGraph";

/**
 * §17.6's components — a block definition whose contents a graph makes.
 *
 * ⚠⚠ The claim under test is that a component is a BLOCK: the same table, the
 * same walk, the same nesting and clipping. Everything here goes through
 * `flattenBlockRef` at least once for that reason — a component that only worked
 * through its own entry point would be a second block system wearing the name.
 */

/** A graph that draws one circle, whose radius is `n1.value`. */
const circleGraph = (): NodeGraph => ({
  nodes: [
    { id: "n1", type: "number", params: { value: 5 } },
    { id: "n2", type: "number", params: { value: 0 } },
    { id: "n3", type: "point", params: {} },
    { id: "n4", type: "circle", params: {} },
    // §17.3's sink: geometry is computed on the wire and COMMITTED here.
    { id: "draw_n4", type: "draw", params: {} },
  ],
  wires: [
    { from: { node: "n2", socket: "value" }, to: { node: "n3", socket: "x" } },
    { from: { node: "n2", socket: "value" }, to: { node: "n3", socket: "y" } },
    { from: { node: "n3", socket: "point" }, to: { node: "n4", socket: "centre" } },
    { from: { node: "n1", socket: "value" }, to: { node: "n4", socket: "radius" } },
    { from: { node: "n4", socket: "curve" }, to: { node: "draw_n4", socket: "curve" } },
  ],
});

const component = (over: Partial<BlockDefinition> = {}): BlockDefinition => ({
  id: "b1",
  name: "Widget",
  basePoint: pt(0, 0),
  entities: [],
  graph: circleGraph(),
  params: { "n1.value": 5 },
  ...over,
});

describe("a parameter key", () => {
  it("is nodeId.paramName, the form NODESET prompts in", () => {
    expect(splitParamKey("n1.value")).toEqual({ node: "n1", param: "value" });
  });

  it("refuses the shapes that are not that", () => {
    for (const bad of ["", "n1", ".value", "n1.", "value"]) {
      expect(splitParamKey(bad), bad).toBeNull();
    }
  });

  it("⚠ keeps a dotted PARAMETER name whole", () => {
    // Split on the FIRST dot, not the last and not all of them: a node id has no
    // dot in it, and a parameter one day might.
    expect(splitParamKey("n1.a.b")).toEqual({ node: "n1", param: "a.b" });
  });
});

describe("what an instance's parameters are", () => {
  it("is the declared defaults when the instance says nothing", () => {
    expect(effectiveParams(component(), {})).toEqual({ "n1.value": 5 });
  });

  it("is the instance's value where it has one", () => {
    expect(effectiveParams(component(), { params: { "n1.value": 9 } })).toEqual({ "n1.value": 9 });
  });

  it("⚠⚠ IGNORES a key the definition does not declare, without dropping it", () => {
    // §17.8's rule one level up: a file written by a newer build must come back
    // out intact. The reference keeps the key; it simply does not act.
    const ref = { params: { "n1.value": 9, "n9.unknown": 3 } };
    expect(effectiveParams(component(), ref)).toEqual({ "n1.value": 9 });
    expect(ref.params["n9.unknown"]).toBe(3);
  });

  it("⚠⚠ returns the DECLARED keys in the DECLARED order, whatever the instance stored", () => {
    // Relied on by `componentRecords`, which keys a block record on this string:
    // two references that set the same values must key the same or the file gets
    // two records that draw identically. That guarantee lives HERE — the result
    // is built from the declared defaults and overridden in place — and it was
    // being defended over there by a `.sort()` that nothing could ever make fire.
    const def = component({ params: { "n1.value": 5, "n2.value": 0, "n3.k": 1 } });
    const order = (ref: Parameters<typeof effectiveParams>[1]) =>
      Object.keys(effectiveParams(def, ref));
    expect(order({})).toEqual(["n1.value", "n2.value", "n3.k"]);
    expect(order({ params: { "n3.k": 9, "n1.value": 7 } })).toEqual(order({}));
    expect(order({ params: { "n1.value": 7, "n3.k": 9 } })).toEqual(order({}));
  });

  it("⚠ a default the DEFINITION changes moves every instance that never overrode it", () => {
    // The behaviour a drafter expects from a default, and the reason overrides
    // are sparse rather than filled in at insert time.
    const later = component({ params: { "n1.value": 12 } });
    expect(effectiveParams(later, {})).toEqual({ "n1.value": 12 });
    expect(effectiveParams(later, { params: { "n1.value": 3 } })).toEqual({ "n1.value": 3 });
  });
});

describe("writing parameters into the graph", () => {
  it("replaces the named node's parameter and nothing else", () => {
    const g = graphWithParams(circleGraph(), { "n1.value": 11 });
    expect(g.nodes.find((n) => n.id === "n1")!.params).toEqual({ value: 11 });
    expect(g.nodes.find((n) => n.id === "n2")!.params).toEqual({ value: 0 });
    expect(g.wires).toEqual(circleGraph().wires);
  });

  it("does not mutate the graph it was given", () => {
    const g = circleGraph();
    graphWithParams(g, { "n1.value": 11 });
    expect(g.nodes.find((n) => n.id === "n1")!.params).toEqual({ value: 5 });
  });
});

describe("⚠⚠ what a component reference DRAWS", () => {
  it("is what its graph makes, at its own parameter values", () => {
    const def = component();
    const small = componentContents(def, {});
    const big = componentContents(def, { params: { "n1.value": 20 } });
    expect(small).toHaveLength(1);
    expect(big).toHaveLength(1);
    expect(small[0].type).toBe("circle");
    expect((small[0] as { radius: number }).radius).toBe(5);
    expect((big[0] as { radius: number }).radius).toBe(20);
  });

  it("⚠⚠ a definition whose graph commits NOTHING falls back to its stored entities", () => {
    /**
     * The dangerous case §17.3's reversal created, and the reason
     * `componentContents` checks `undrawn` as well as `refusal`.
     *
     * A definition graph authored before the sink existed — or one whose `draw`
     * node was deleted — evaluates successfully and returns no entities. Without
     * this fallback the component VANISHES from every drawing that references
     * it, silently, on the first edit after loading. §17.8 stores generated
     * entities, so the file opens looking right and empties later.
     *
     * ⚠ Worse than an ordinary regression because **a definition is not
     * something anyone is looking at while they change something else.** There
     * is nobody to notice, and the drawing that loses geometry is not the one
     * being edited.
     */
    /**
     * ⚠ The fixture is given STORED entities, because §17.8 stores what a graph
     * generated and that cache is exactly what the fallback returns. The
     * default fixture has none — with an empty `entities` the fallback and the
     * failure are indistinguishable, and this test would pass either way.
     */
    // ⚠ STAMPED, because it is the GRAPH's output (§17.3) — unstamped it would
    // be hand-drawn, and kept beside the regenerated circle (D2).
    const stored = { ...makeCircle("cached", pt(0, 0), 5, "0"), generatedBy: "node:draw_n4" };
    const def = component({ entities: [stored] });
    // Strip the sink, leaving the circle computing into nothing.
    const sinkless: BlockDefinition = {
      ...def,
      graph: {
        nodes: def.graph!.nodes.filter((n) => n.type !== "draw"),
        wires: def.graph!.wires.filter((w) => !w.to.node.startsWith("draw_")),
      },
    };
    const out = componentContents(sinkless, {});
    expect(out).toEqual([stored]);

    // ⚠ The control: WITH the sink it regenerates instead of falling back, so
    // the assertion above is about the missing sink and not about the fixture.
    const live = componentContents(def, {});
    expect(live).toHaveLength(1);
    expect(live[0].id).not.toBe("cached");
  });

  it("⚠ an INTENTIONALLY empty graph still draws nothing — the fallback is narrow", () => {
    // The distinction the fallback rests on. A gate that empties its points
    // means the curve node computed nothing, so `undrawn` is zero and there is
    // nothing to fall back from. A fallback that fired here would make a
    // deliberately empty component impossible to express.
    const def = component();
    const empty: BlockDefinition = {
      ...def,
      graph: { nodes: [{ id: "n1", type: "number", params: { value: 1 } }], wires: [] },
    };
    expect(componentContents(empty, {})).toHaveLength(0);
  });

  it("⚠⚠ reaches the ONE WALK, so all six consumers see it", () => {
    // Not through a private door. `flattenBlockRef` is what rendering, bounds,
    // hit-testing, crossing selection, snapping and plotting all read, and a
    // component that only worked elsewhere would be a second block system.
    const def = component();
    const ref: BlockRefEntity = {
      id: "r1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("b1", pt(100, 0), { params: { "n1.value": 7 } }),
    };
    const out = flattenBlockRef(ref, (id) => (id === "b1" ? def : undefined));
    expect(out).toHaveLength(1);
    expect((out[0] as { radius: number }).radius).toBe(7);
    // Placed, not just made: the reference's insertion point moved it.
    expect((out[0] as { center: { x: number } }).center.x).toBe(100);
  });

  it("an ORDINARY block is untouched — it has no graph and returns its entities", () => {
    const plain = component({ graph: undefined, params: undefined, entities: [] });
    expect(componentContents(plain, {})).toBe(plain.entities);
  });

  /**
   * ⚠⚠ A refused graph falls back rather than drawing nothing.
   *
   * A component whose graph a NEWER build wrote — §17.8's very case, an unknown
   * node type — still appears, at whatever its defaults produced, instead of
   * vanishing. A definition that silently emptied would look to a drafter like
   * they had erased it.
   */
  it("⚠⚠ falls back to the stored entities when the graph cannot run", () => {
    const stored = componentContents(component(), {});
    const future = component({
      graph: { nodes: [{ id: "n1", type: "voronoi", params: {} }], wires: [] },
      entities: [...stored],
    });
    const drawn = componentContents(future, {});
    expect(drawn).toHaveLength(1);
    expect((drawn[0] as { radius: number }).radius).toBe(5);
  });

  it("⚠ gives the same shape the same ids on every read", () => {
    // The drawing's rule is that a generated entity takes a FRESH id every pass,
    // which is affordable because §17.4 forbids anything holding one. Inside a
    // definition the contents are re-derived on every read, and the render,
    // bounds and hit-test caches all key on ids — so here they must be stable.
    const def = component();
    expect(componentContents(def, {}).map((e) => e.id)).toEqual(
      componentContents(def, {}).map((e) => e.id),
    );
  });
});
