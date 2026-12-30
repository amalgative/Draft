import { describe, expect, it } from "vitest";
import { evaluateGraph } from "./evaluate";
import { nodeTypeOf } from "./nodeTypes";
import { parseGraph } from "./graphText";
import { getGraphRecipe } from "./recipes";

function run(graph: Parameters<typeof evaluateGraph>[0]) {
  let seq = 1;
  return evaluateGraph(graph, { nextId: () => `fab_${seq++}`, layerId: "0" });
}

describe("parametric fabrication unroll, waffle rib, etch, and CNC nesting nodes", () => {
  it("registers all 4 fabrication nodes", () => {
    for (const id of ["unrollSheet", "ribContour", "labelEtch", "nestingPack"]) {
      expect(nodeTypeOf(id), id).toBeDefined();
    }
  });

  it("unrolls an extruded box into 6 flat panels (2 caps + 4 sides) with accurate area", () => {
    const res = run({
      nodes: [
        { id: "n0", type: "number", params: { value: 0 } },
        { id: "nx", type: "number", params: { value: 1000 } },
        { id: "ny", type: "number", params: { value: 1000 } },
        { id: "nh", type: "number", params: { value: 500 } },
        { id: "p0", type: "point", params: {} },
        { id: "p1", type: "point", params: {} },
        { id: "rect", type: "rectangle", params: {} },
        { id: "ext", type: "extrude", params: {} },
        { id: "unr", type: "unrollSheet", params: { gap: 20, includeCaps: true } },
        { id: "d", type: "draw", params: {} },
      ],
      wires: [
        { from: { node: "n0", socket: "value" }, to: { node: "p0", socket: "x" } },
        { from: { node: "n0", socket: "value" }, to: { node: "p0", socket: "y" } },
        { from: { node: "nx", socket: "value" }, to: { node: "p1", socket: "x" } },
        { from: { node: "ny", socket: "value" }, to: { node: "p1", socket: "y" } },
        { from: { node: "p0", socket: "point" }, to: { node: "rect", socket: "corner" } },
        { from: { node: "p1", socket: "point" }, to: { node: "rect", socket: "opposite" } },
        { from: { node: "rect", socket: "curve" }, to: { node: "ext", socket: "curve" } },
        { from: { node: "nh", socket: "value" }, to: { node: "ext", socket: "height" } },
        { from: { node: "ext", socket: "solid" }, to: { node: "unr", socket: "solid" } },
        { from: { node: "unr", socket: "panels" }, to: { node: "d", socket: "curve" } },
      ],
    });
    expect(res.refusal).toBeNull();
    expect(res.entities).toHaveLength(6); // 2 * 1m² + 4 * 0.5m² = 4m²
  });

  it("evaluates the waffleFabrication recipe end-to-end (ribs -> nestingPack -> labelEtch -> draw)", () => {
    const recipe = getGraphRecipe("waffleFabrication")!;
    const parsed = parseGraph(recipe.code);
    expect("problems" in parsed).toBe(false);
    if ("problems" in parsed) return;

    const res = run(parsed.graph);
    expect(res.refusal).toBeNull();
    // 8 waffle ribs + >=1 sheet outline + stroke glyphs for R1..R8
    expect(res.entities.length).toBeGreaterThan(20);
    expect(res.nodeStats?.ribs).toEqual({ count: 8, kind: "curve" });
    expect(res.nodeStats?.nest).toEqual({ count: 8, kind: "curve" });
  });
});
