import { describe, expect, it } from "vitest";
import { parseGraph } from "./graphText";
import { evaluateGraph } from "./evaluate";
import { GRAPH_RECIPES } from "./recipes";

describe("Node Graph starter recipes", () => {
  it("exposes 15 unique starter recipes that all parse and evaluate cleanly", () => {
    expect(GRAPH_RECIPES).toHaveLength(15);
    const ids = new Set(GRAPH_RECIPES.map((r) => r.id));
    expect(ids.size).toBe(15);

    for (const recipe of GRAPH_RECIPES) {
      const parsed = parseGraph(recipe.code);
      expect("problems" in parsed, `recipe ${recipe.id} failed to parse`).toBe(false);
      if ("problems" in parsed) continue;
      expect(parsed.graph.nodes.length).toBeGreaterThan(3);

      let idCounter = 0;
      const evalRes = evaluateGraph(parsed.graph, {
        nextId: () => `rec-${recipe.id}-${++idCounter}`,
        layerId: "0",
      });
      expect(evalRes.refusal, `recipe ${recipe.id} refused: ${JSON.stringify(evalRes.refusal)}`).toBeNull();
      expect(evalRes.entities.length, `recipe ${recipe.id} emitted zero entities`).toBeGreaterThan(0);
    }
  });
});
