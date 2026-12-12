import { describe, expect, it } from "vitest";
import { componentGrips, gripValue } from "./componentGrips";
import { makeLine } from "./entity";
import { pt } from "../geometry/vec";
import type { BlockDefinition } from "./block";
import type { NodeGraph } from "../graph/nodeGraph";

/** A circle at the origin whose radius is `n1.value`. */
const circle = (): NodeGraph => ({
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

const def = (
  graph: NodeGraph,
  params: Record<string, number | string | boolean>,
): BlockDefinition => ({
  id: "C", name: "C", basePoint: pt(0, 0),
  // ⚠ STAMPED as the graph's (§17.3): unstamped it would be hand-drawn, a fixed
  // shape drawn at every parameter set inside what a grip measures (D2).
  entities: [{ ...makeLine("x", pt(0, 0), pt(1, 0), "0"), generatedBy: "node:draw" }],
  graph, params,
});

describe("deriving a handle by measuring the response", () => {
  it("finds the radius, and puts the handle on the geometry it moves", () => {
    const grips = componentGrips(def(circle(), { "n1.value": 5, "n2.value": 0 }), {});
    const radius = grips.find((g) => g.key === "n1.value");
    expect(radius).toBeDefined();
    // A circle's grips are its centre and quadrants: the point that moves when
    // the radius changes is a quadrant, at distance 5 from the centre.
    expect(Math.hypot(radius!.at.x, radius!.at.y)).toBeCloseTo(5, 9);
    // One unit of radius moves that quadrant one unit.
    expect(radius!.perUnit).toBeCloseTo(1, 9);
    // And it travels straight out from the centre.
    expect(radius!.dir.x * radius!.at.x + radius!.dir.y * radius!.at.y).toBeCloseTo(5, 9);
  });

  it("⚠ grabbing a handle without moving it changes nothing", () => {
    // §6.10's rule, and the whole reason the handle sits where it does.
    const g = componentGrips(def(circle(), { "n1.value": 5 }), {})[0];
    expect(gripValue(g, g.at)).toBeCloseTo(5, 9);
  });

  it("a drag along the direction reads off the new value", () => {
    const g = componentGrips(def(circle(), { "n1.value": 5 }), {})[0];
    const out = { x: g.at.x + g.dir.x * 7, y: g.at.y + g.dir.y * 7 };
    expect(gripValue(g, out)).toBeCloseTo(12, 9);
  });

  it("⚠ sideways wander does not change the number", () => {
    const g = componentGrips(def(circle(), { "n1.value": 5 }), {})[0];
    const side = { x: g.at.x - g.dir.y * 40, y: g.at.y + g.dir.x * 40 };
    expect(gripValue(g, side)).toBeCloseTo(5, 9);
  });

  it("reads the INSTANCE's value, not the definition's default", () => {
    const d = def(circle(), { "n1.value": 5 });
    const g = componentGrips(d, { params: { "n1.value": 20 } })[0];
    expect(g.value).toBe(20);
    expect(Math.hypot(g.at.x, g.at.y)).toBeCloseTo(20, 9);
  });
});

describe("⚠⚠ where the handle GOES when several points answer", () => {
  /**
   * A series whose START and STEP are the same number, so item `k` sits at
   * `k × n`. Raising `n` by one moves the first item by 1 and the third by 3.
   *
   * ⚠ The point of the fixture: every earlier one moved its points by EQUAL
   * amounts, so "the first point that moved" and "the point that moved most"
   * were the same answer and a mutant swapping them survived. The handle has to
   * go where the parameter has the most VISIBLE effect, or it lands on the part
   * of the drawing that barely responds and the drag feels ten times too slow.
   */
  const fan = (): NodeGraph => ({
    nodes: [
      { id: "n", type: "number", params: { value: 10 } },
      { id: "xs", type: "series", params: { count: 3 } },
      { id: "p", type: "point", params: {} },
      { id: "c", type: "circle", params: {} },
      // §17.3's sink: geometry is computed on the wire and COMMITTED here.
      { id: "draw_c", type: "draw", params: {} },
    ],
    wires: [
      { from: { node: "n", socket: "value" }, to: { node: "xs", socket: "start" } },
      { from: { node: "n", socket: "value" }, to: { node: "xs", socket: "step" } },
      { from: { node: "xs", socket: "values" }, to: { node: "p", socket: "x" } },
      { from: { node: "xs", socket: "values" }, to: { node: "p", socket: "y" } },
      { from: { node: "p", socket: "point" }, to: { node: "c", socket: "centre" } },
      { from: { node: "xs", socket: "values" }, to: { node: "c", socket: "radius" } },
      { from: { node: "c", socket: "curve" }, to: { node: "draw_c", socket: "curve" } },
    ],
  });

  it("⚠⚠ on the point that moves MOST, not the first one that moves", () => {
    const g = componentGrips(def(fan(), { "n.value": 10 }), {}).find((x) => x.key === "n.value")!;
    // Item 3 sits at 30,30 with radius 30 and moves 3 per unit; item 1 sits at
    // 10,10 and moves 1. The handle belongs on the far one.
    expect(g.perUnit).toBeGreaterThan(2.5);
    expect(Math.hypot(g.at.x, g.at.y)).toBeGreaterThan(30);
  });

  it("and the value still reads back exactly where the handle sits", () => {
    const g = componentGrips(def(fan(), { "n.value": 10 }), {}).find((x) => x.key === "n.value")!;
    expect(gripValue(g, g.at)).toBeCloseTo(10, 9);
    const out = { x: g.at.x + g.dir.x * g.perUnit * 2, y: g.at.y + g.dir.y * g.perUnit * 2 };
    expect(gripValue(g, out)).toBeCloseTo(12, 9);
  });
});

describe("⚠⚠ what gets NO handle", () => {
  it("⚠⚠ a parameter that is not a NUMBER — even one the node COERCES", () => {
    /**
     * A boolean or a string has no direction to drag in and no distance to mean;
     * `COMPEDIT` answers those, and a handle that opened a prompt would be a
     * button pretending to be a grip.
     *
     * ⚠⚠ **The case that makes this a guard rather than a formality is a STRING
     * THE NODE READS.** `number` does `Number(params.value ?? 0)`, so a declared
     * `"5"` produces geometry and a response is measurable — and without the
     * check the handle would carry `"5"` as its value, so dragging it would
     * CONCATENATE rather than add and set the radius to something like `"51.5"`.
     * A first version of this test used a parameter the node ignores, which no
     * response could be measured for, and the mutant survived it.
     */
    const grips = componentGrips(def(circle(), { "n1.value": "5", "n1.on": true }), {});
    expect(grips).toEqual([]);
  });

  it("⚠ and a numeric one beside it is still found", () => {
    // So the refusal above is about the TYPE and not about the fixture.
    const grips = componentGrips(def(circle(), { "n1.value": 5, "n1.on": true }), {});
    expect(grips.map((x) => x.key)).toEqual(["n1.value"]);
  });

  it("a parameter the geometry does not answer to", () => {
    // Structural, not a shortcut — the same shape as §6.10 refusing a PATH array
    // a spacing grip. If moving the number moves nothing, there is nowhere
    // honest to put a handle and nothing for a drag to mean.
    const g = circle();
    const spare: NodeGraph = {
      nodes: [...g.nodes, { id: "n9", type: "number", params: { value: 3 } }],
      wires: g.wires,
    };
    const grips = componentGrips(def(spare, { "n1.value": 5, "n9.value": 3 }), {});
    expect(grips.map((x) => x.key)).toEqual(["n1.value"]);
  });

  it("an ordinary block, which has no parameters at all", () => {
    expect(componentGrips({ id: "D", name: "D", basePoint: pt(0, 0), entities: [] }, {})).toEqual([]);
    expect(componentGrips(undefined, {})).toEqual([]);
  });
});

describe("a COUNT — the parameter that adds geometry rather than moving it", () => {
  /**
   * ⚠⚠ **Every list in the chain comes from the SAME series**, and it has to.
   * The strict §17.2 matching, as ruled, means a single value does not broadcast, so a
   * count wired into one input and a constant into another truncates back to one
   * item and the count parameter does NOTHING. The first version of this fixture
   * did exactly that and reported the feature as inert.
   */
  const rings = (): NodeGraph => ({
    nodes: [
      { id: "a", type: "number", params: { value: 10 } },
      { id: "b", type: "number", params: { value: 10 } },
      { id: "xs", type: "series", params: { count: 3 } },
      { id: "p", type: "point", params: {} },
      { id: "c", type: "circle", params: {} },
      // §17.3's sink: geometry is computed on the wire and COMMITTED here.
      { id: "draw_c", type: "draw", params: {} },
    ],
    wires: [
      { from: { node: "a", socket: "value" }, to: { node: "xs", socket: "start" } },
      { from: { node: "b", socket: "value" }, to: { node: "xs", socket: "step" } },
      { from: { node: "xs", socket: "values" }, to: { node: "p", socket: "x" } },
      { from: { node: "xs", socket: "values" }, to: { node: "p", socket: "y" } },
      { from: { node: "p", socket: "point" }, to: { node: "c", socket: "centre" } },
      { from: { node: "xs", socket: "values" }, to: { node: "c", socket: "radius" } },
      { from: { node: "c", socket: "curve" }, to: { node: "draw_c", socket: "curve" } },
    ],
  });

  it("⚠⚠ gets a handle on the leading edge, pointing the way it grows", () => {
    // A count moves no EXISTING point, so the response every other parameter is
    // measured by is zero for this one — and a count is the handle §6.10's
    // arrays most want. The EXTENT answers it instead.
    const grips = componentGrips(def(rings(), { "xs.count": 3 }), {});
    const count = grips.find((g) => g.key === "xs.count");
    expect(count).toBeDefined();
    expect(count!.perUnit).toBeGreaterThan(0);
    // It grows out along the diagonal the series lays items on.
    expect(count!.dir.x).toBeCloseTo(count!.dir.y, 9);
    expect(count!.dir.x).toBeGreaterThan(0);
  });

  it("⚠ grabbing it still changes nothing, and one step out adds one", () => {
    const g = componentGrips(def(rings(), { "xs.count": 3 }), {}).find(
      (x) => x.key === "xs.count",
    )!;
    expect(gripValue(g, g.at)).toBeCloseTo(3, 9);
    const out = { x: g.at.x + g.dir.x * g.perUnit, y: g.at.y + g.dir.y * g.perUnit };
    expect(gripValue(g, out)).toBeCloseTo(4, 9);
  });
});
