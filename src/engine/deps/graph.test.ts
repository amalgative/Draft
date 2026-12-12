import { describe, expect, test } from "vitest";
import { DependencyGraph } from "./graph";

describe("DependencyGraph", () => {
  test("invalidating a source returns its readers", () => {
    const g = new DependencyGraph();
    g.setDependencies("dim1", ["lineA"]);
    g.setDependencies("dim2", ["lineA", "lineB"]);

    expect(new Set(g.invalidate(["lineA"]).order)).toEqual(new Set(["dim1", "dim2"]));
    expect(g.invalidate(["lineB"]).order).toEqual(["dim2"]);
    expect(g.invalidate(["lineC"]).order).toEqual([]);
  });

  test("the seeds are NOT in the result", () => {
    // The change itself is not a consequence of the change. Including it would
    // make a recompute pass re-derive the very entity the user just edited.
    const g = new DependencyGraph();
    g.setDependencies("dim1", ["lineA"]);
    expect(g.invalidate(["lineA"]).order).not.toContain("lineA");
  });

  test("propagates transitively, in dependency order", () => {
    // hatch reads a boundary polyline; a dimension reads the hatch's extents.
    // Recomputing the dimension before the hatch would measure stale geometry.
    const g = new DependencyGraph();
    g.setDependencies("hatch", ["boundary"]);
    g.setDependencies("dim", ["hatch"]);

    expect(g.invalidate(["boundary"]).order).toEqual(["hatch", "dim"]);
  });

  test("a diamond emits each node once, after both of its sources", () => {
    const g = new DependencyGraph();
    g.setDependencies("b", ["a"]);
    g.setDependencies("c", ["a"]);
    g.setDependencies("d", ["b", "c"]);

    const { order } = g.invalidate(["a"]);
    expect(order.filter((n) => n === "d")).toHaveLength(1);
    expect(order.indexOf("d")).toBeGreaterThan(order.indexOf("b"));
    expect(order.indexOf("d")).toBeGreaterThan(order.indexOf("c"));
  });

  test("setDependencies REPLACES the previous set", () => {
    // Re-deriving a dimension against different geometry must not leave it
    // listening to the geometry it no longer measures.
    const g = new DependencyGraph();
    g.setDependencies("dim", ["lineA"]);
    g.setDependencies("dim", ["lineB"]);

    expect(g.invalidate(["lineA"]).order).toEqual([]);
    expect(g.invalidate(["lineB"]).order).toEqual(["dim"]);
  });

  test("clearDependencies detaches a node from everything it read", () => {
    const g = new DependencyGraph();
    g.setDependencies("dim", ["lineA", "lineB"]);
    g.clearDependencies("dim");

    expect(g.invalidate(["lineA"]).order).toEqual([]);
    expect(g.dependenciesOf("dim")).toEqual([]);
    expect(g.size).toBe(0);
  });

  test("a self-edge is refused rather than looping forever", () => {
    const g = new DependencyGraph();
    g.setDependencies("a", ["a"]);
    expect(g.invalidate(["a"]).order).toEqual([]);
    expect(g.dependenciesOf("a")).toEqual([]);
  });

  test("a cycle terminates and is REPORTED, not silently truncated", () => {
    // A cycle in an associativity graph is a modelling error — two dimensions
    // measuring each other. Hanging or quietly dropping half the pass would
    // leave the drawing wrong with nothing to point at.
    const g = new DependencyGraph();
    g.setDependencies("a", ["b"]);
    g.setDependencies("b", ["a"]);

    const { cycle } = g.invalidate(["a"]);
    expect(cycle.length).toBeGreaterThan(0);
  });

  test("removing a node leaves its READERS' edges intact", () => {
    // The reader has to find out its source is gone so it can decide to detach.
    // Deleting the edge here would make the source vanish silently instead.
    const g = new DependencyGraph();
    g.setDependencies("dim", ["lineA"]);
    g.remove("lineA");

    expect(g.dependenciesOf("dim")).toEqual(["lineA"]);
  });

  test("a long chain does not blow the stack", () => {
    const g = new DependencyGraph();
    for (let i = 1; i < 5000; i++) g.setDependencies(`n${i}`, [`n${i - 1}`]);
    expect(g.invalidate(["n0"]).order).toHaveLength(4999);
  });
});
