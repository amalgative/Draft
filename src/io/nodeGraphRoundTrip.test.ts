import { describe, expect, it } from "vitest";
import { deserialize, serialize } from "./amdr";
import { Drawing } from "../engine/scene/drawing";
import type { NodeGraph } from "../engine/graph/nodeGraph";

/**
 * §17.8 — the graph travels in the `.amdr`.
 *
 * ⚠⚠ The claim that needed a test more than round-tripping did is the FORWARD
 * one: *"a version that does not understand a node type must round-trip it
 * without corrupting it."* This reader is lenient per row, and lenient normally
 * means DROPPED — which for an unknown node type would be corruption wearing
 * leniency's clothes. The row survives because `type` is typed as a string
 * rather than validated against this build's node set, and that is asserted
 * below rather than left to the schema's shape.
 */
const graph: NodeGraph = {
  nodes: [
    { id: "n1", type: "number", params: { value: 7 } },
    { id: "n2", type: "series", params: { count: 4 } },
  ],
  wires: [{ from: { node: "n1", socket: "value" }, to: { node: "n2", socket: "start" } }],
};

const round = (g: NodeGraph): NodeGraph => {
  const d = new Drawing("d1", "Drawing1");
  d.setNodeGraph(g);
  return deserialize(JSON.parse(JSON.stringify(serialize(d))), "d2").drawing.nodeGraph();
};

describe("§17.8 — the graph is in the file", () => {
  it("round-trips nodes, their parameters and their wires", () => {
    expect(round(graph)).toEqual(graph);
  });

  it("round-trips locked nodes and omits locked flag when absent", () => {
    const lockedGraph: NodeGraph = {
      nodes: [
        { id: "n1", type: "number", params: { value: 7 }, locked: true, group: "Core" },
        { id: "n2", type: "number", params: { value: 3 } },
      ],
      wires: [],
    };
    const back = round(lockedGraph);
    expect(back.nodes[0]?.locked).toBe(true);
    expect(back.nodes[0]?.group).toBe("Core");
    expect(back.nodes[1]?.locked).toBeUndefined();
    expect(back.nodes[1]?.group).toBeUndefined();
  });

  it("⚠ a drawing with NO graph writes no field at all", () => {
    // The sparseness every optional table here keeps: a file from before nodes
    // existed, and a file that never had one, are the same bytes.
    const d = new Drawing("d1", "Drawing1");
    const dto = serialize(d) as Record<string, unknown>;
    expect("nodes" in dto).toBe(false);
    expect("wires" in dto).toBe(false);
  });

  it("⚠⚠ keeps a node type this build does NOT know — §17.8's forward rule", () => {
    const fromTheFuture: NodeGraph = {
      nodes: [
        { id: "n1", type: "number", params: { value: 1 } },
        { id: "n2", type: "voronoi", params: { seed: 42, mode: "relaxed" } },
      ],
      wires: [{ from: { node: "n1", socket: "value" }, to: { node: "n2", socket: "count" } }],
    };
    const back = round(fromTheFuture);
    expect(back.nodes.map((n) => n.type)).toEqual(["number", "voronoi"]);
    // Its parameters survive too — dropping them would corrupt it just as surely
    // as dropping the node, and a newer build would reopen its own file changed.
    expect(back.nodes[1].params).toEqual({ seed: 42, mode: "relaxed" });
    expect(back.wires).toHaveLength(1);
  });

  it("drops a wire that names no node, rather than keeping a dangle", () => {
    // ⚠ The one place this reader is stricter than "keep the row": the evaluator
    // treats a dangling input as UNWIRED, which authors different geometry
    // silently. A wire to nowhere is not data worth preserving.
    const dto = serialize(
      (() => {
        const d = new Drawing("d1", "Drawing1");
        d.setNodeGraph(graph);
        return d;
      })(),
    ) as Record<string, unknown>;
    (dto.wires as Record<string, string>[]).push({
      fromNode: "n1", fromSocket: "value", toNode: "ghost", toSocket: "x",
    });
    const back = deserialize(JSON.parse(JSON.stringify(dto)), "d2").drawing.nodeGraph();
    expect(back.wires).toHaveLength(1);
    expect(back.nodes).toHaveLength(2);
  });
});

describe("§17.8 — OPEN carries it, which is the seam that has lost things before", () => {
  it("⚠⚠ adoptFrom brings the graph across", () => {
    // `adoptFrom`'s own comment: "THIS LIST MUST MATCH `serialize`'s, AND NOTHING
    // BUT A TEST HOLDS THEM" — §18.2's author tag was lost on every OPEN with the
    // whole suite green. This is that test, for the graph.
    const loaded = new Drawing("d1", "Loaded");
    loaded.setNodeGraph(graph);
    const live = new Drawing("d2", "Live");
    live.adoptFrom(loaded);
    expect(live.nodeGraph()).toEqual(graph);
  });
});
