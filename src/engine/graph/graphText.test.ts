import { describe, expect, it } from "vitest";
import { matchesGraph, parseGraph, printGraph } from "./graphText";
import type { NodeGraph } from "./nodeGraph";

/**
 * §17.7's graph as TEXT.
 *
 * ⚠⚠ The claim under test is that the text IS the graph — nothing in one that
 * is not in the other. A printer and parser that disagreed by a single wire
 * would silently rewrite a drafter's graph the first time they opened the tab
 * and pressed apply, which is the worst thing a second editor can do.
 */
const graph = (): NodeGraph => ({
  nodes: [
    { id: "n1", type: "number", params: { value: 5 } },
    { id: "n2", type: "number", params: { value: 0 } },
    { id: "n3", type: "point", params: {} },
    { id: "n4", type: "circle", params: {} },
  ],
  wires: [
    { from: { node: "n2", socket: "value" }, to: { node: "n3", socket: "x" } },
    { from: { node: "n2", socket: "value" }, to: { node: "n3", socket: "y" } },
    { from: { node: "n3", socket: "point" }, to: { node: "n4", socket: "centre" } },
    { from: { node: "n1", socket: "value" }, to: { node: "n4", socket: "radius" } },
  ],
});

const parsed = (text: string): NodeGraph => {
  const r = parseGraph(text);
  if ("problems" in r) throw new Error("refused: " + JSON.stringify(r.problems));
  return r.graph;
};

describe("printing", () => {
  it("writes one statement per node, wires before parameters", () => {
    expect(printGraph(graph())).toBe(
      [
        "n1 = number(value: 5)",
        "n2 = number(value: 0)",
        "n3 = point(x: n2.value, y: n2.value)",
        "n4 = circle(centre: n3.point, radius: n1.value)",
      ].join("\n"),
    );
  });

  it("⚠ is DETERMINISTIC, so a graph is diffable", () => {
    // Half of why a text view is worth having. A printer whose output moved
    // between runs would make every graph useless in a diff.
    expect(printGraph(graph())).toBe(printGraph(graph()));
  });

  it("prints a stored POSITION, and nothing when there is none", () => {
    const placed: NodeGraph = {
      nodes: [{ id: "a", type: "number", params: { value: 1 }, at: { x: 40, y: 32 } }],
      wires: [],
    };
    expect(printGraph(placed)).toBe("a = number(value: 1) @ 40,32");
    expect(printGraph({ nodes: [{ id: "a", type: "number", params: {} }], wires: [] })).toBe(
      "a = number()",
    );
  });
});

describe("⚠⚠ the round trip", () => {
  it("is exact", () => {
    expect(parsed(printGraph(graph()))).toEqual(graph());
  });

  it("is exact for a PLACED graph too", () => {
    const g: NodeGraph = {
      nodes: [
        { id: "a", type: "number", params: { value: 5 }, at: { x: 40, y: 32 } },
        { id: "b", type: "point", params: {}, at: { x: 250, y: 32 } },
      ],
      wires: [{ from: { node: "a", socket: "value" }, to: { node: "b", socket: "x" } }],
    };
    expect(parsed(printGraph(g))).toEqual(g);
  });

  it("⚠ carries every value TYPE back as itself", () => {
    // A boolean read back as the string "true" would leave a gate permanently
    // open — `Boolean("false")` is true — and a number read as a string would
    // concatenate the first time anything added to it.
    const g: NodeGraph = {
      nodes: [{ id: "a", type: "gate", params: { on: false, label: "wide, low", n: -2.5 } }],
      wires: [],
    };
    const back = parsed(printGraph(g));
    expect(back.nodes[0].params).toEqual({ on: false, label: "wide, low", n: -2.5 });
  });

  it("⚠⚠ keeps the WIRES INTO a node type this build has never heard of", () => {
    /**
     * The case a mutant found. An unknown type has no declared inputs, so EVERY
     * wire into it falls to the printer's "socket the type does not declare"
     * branch — and without that branch the text loses them silently, so opening
     * the tab and pressing apply would delete a drafter's connections.
     *
     * §17.8 requires a graph from a newer build to survive this build. A text
     * view that dropped half of it on the way through would be the same defect
     * the file reader is careful about, one layer up.
     */
    const g: NodeGraph = {
      nodes: [
        { id: "a", type: "number", params: { value: 5 } },
        { id: "z", type: "voronoi", params: { cells: 12 } },
      ],
      wires: [{ from: { node: "a", socket: "value" }, to: { node: "z", socket: "seed" } }],
    };
    expect(printGraph(g)).toContain("seed: a.value");
    expect(parsed(printGraph(g))).toEqual(g);
  });

  it("⚠ and a wire to a socket a KNOWN type does not declare", () => {
    // The same branch, reached the other way: a newer build may add a socket to
    // a type this one already has.
    const g: NodeGraph = {
      nodes: [
        { id: "a", type: "number", params: { value: 5 } },
        { id: "b", type: "point", params: {} },
      ],
      wires: [{ from: { node: "a", socket: "value" }, to: { node: "b", socket: "z" } }],
    };
    expect(printGraph(g)).toContain("z: a.value");
    expect(parsed(printGraph(g))).toEqual(g);
  });

  it("⚠⚠ keeps a node type this build has never heard of", () => {
    // §17.8's rule: the text of a graph written by a newer build must parse, so
    // the type is NOT checked here. What refuses it is evaluation, by name.
    const g: NodeGraph = {
      nodes: [{ id: "a", type: "voronoi", params: { cells: 12 } }],
      wires: [],
    };
    expect(parsed(printGraph(g))).toEqual(g);
  });
});

describe("what the notation distinguishes", () => {
  it("⚠⚠ node.socket is a WIRE; anything else is a PARAMETER", () => {
    // The whole reason for the dotted form. A bare number that could mean
    // either would make a parameter and a dependency indistinguishable.
    const g = parsed("a = number(value: 5)\nb = point(x: a.value)");
    expect(g.nodes.find((n) => n.id === "a")!.params).toEqual({ value: 5 });
    expect(g.nodes.find((n) => n.id === "b")!.params).toEqual({});
    expect(g.wires).toEqual([
      { from: { node: "a", socket: "value" }, to: { node: "b", socket: "x" } },
    ]);
  });

  it("⚠ splits on a semicolon as well as a newline, so it is typeable", () => {
    // A command reachable only from a text box would not be reachable by
    // anything driving Draft through the registry.
    const g = parsed("a = number(value: 5); b = point(x: a.value)");
    expect(g.nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(g.wires).toHaveLength(1);
  });

  it("⚠ a # comment runs to the end of the LINE, not to the next semicolon", () => {
    const g = parsed("a = number(value: 5) # note; not a statement\nb = number(value: 1)");
    expect(g.nodes.map((n) => n.id)).toEqual(["a", "b"]);
  });

  it("⚠⚠ a comma inside a STRING does not split the arguments", () => {
    // A hand-rolled split rather than `String.split(",")`: the day a value holds
    // a comma, a naive split cuts it in half and blames the drafter.
    const g = parsed('a = number(label: "wide, low", value: 5)');
    expect(g.nodes[0].params).toEqual({ label: "wide, low", value: 5 });
  });

  it("⚠ a wire may name a node declared FURTHER DOWN", () => {
    // The text is a graph, not a sequence. Requiring declaration order would
    // make the notation a different thing from the model it prints.
    const g = parsed("b = point(x: a.value)\na = number(value: 5)");
    expect(g.wires).toHaveLength(1);
  });
});

describe("what it refuses, and where", () => {
  const problems = (text: string) => {
    const r = parseGraph(text);
    if (!("problems" in r)) throw new Error("expected a refusal");
    return r.problems;
  };

  it("names the LINE, so the editor can point at it", () => {
    const p = problems("a = number(value: 5)\nthis is not a statement\nb = number(value: 1)");
    expect(p).toHaveLength(1);
    expect(p[0].line).toBe(2);
  });

  it("⚠⚠ collects EVERY problem, not just the first", () => {
    // Three mistyped lines should be three messages, or fixing a file becomes
    // three round trips.
    expect(problems("bad one\nbad two\nbad three")).toHaveLength(3);
  });

  it("refuses a duplicate id", () => {
    const p = problems("a = number(value: 1)\na = number(value: 2)");
    expect(p[0].key).toBe("graphText.refuse.duplicate");
  });

  it("refuses a wire to a node that is not declared", () => {
    const p = problems("a = point(x: gone.value)");
    expect(p[0].key).toBe("graphText.refuse.noNode");
  });

  it("refuses a value it cannot read", () => {
    expect(problems("a = number(value: %%%)")[0].key).toBe("graphText.refuse.value");
  });

  it("⚠ and every refusal is a KEY, never a sentence", () => {
    // The same rule `EvalRefusal` follows: the engine knows WHY, the surface
    // knows how to say it — so `echoInventory` can see the `t(...)` call.
    for (const p of problems("bad\na = number(value: %%%)\nb = point(x: gone.value)")) {
      expect(p.key.startsWith("graphText.refuse.")).toBe(true);
    }
  });

  it("an empty text is an empty graph, not a refusal", () => {
    expect(parsed("")).toEqual({ nodes: [], wires: [] });
    expect(parsed("\n\n  # only a comment\n")).toEqual({ nodes: [], wires: [] });
  });
});

describe("⚠⚠ has this text been applied?", () => {
  /**
   * The editor's own question, and it has to be asked this way rather than "did
   * the command succeed". A text can be refused by the PARSER, or parse and be
   * refused by EVALUATION; in both cases the drafter's text is unapplied, and
   * the first version of the tab cleared its dirty flag regardless — greying out
   * Revert and leaving a draft open to being silently overwritten.
   */
  it("yes when the graph says exactly what the text says", () => {
    expect(matchesGraph(printGraph(graph()), graph())).toBe(true);
  });

  it("no when the text has been edited and not applied", () => {
    expect(matchesGraph("n1 = number(value: 99)", graph())).toBe(false);
  });

  it("⚠ no when the text does not PARSE — which is the refused case", () => {
    expect(matchesGraph("this is not a statement", graph())).toBe(false);
  });

  it("⚠ and yes for a text that differs only in WHITESPACE", () => {
    // The comparison is between graphs, not strings, so re-indenting or adding
    // a comment does not read as an unapplied change.
    expect(matchesGraph("# a note\n\n" + printGraph(graph()) + "\n", graph())).toBe(true);
  });

  it("round-trips [locked] nodes while keeping unlocked statements unchanged", () => {
    const g = {
      nodes: [
        { id: "n1", type: "number", params: { value: 5 }, at: { x: 40, y: 20 }, locked: true },
        { id: "n2", type: "number", params: { value: 9 } },
      ],
      wires: [],
    };
    const printed = printGraph(g);
    expect(printed).toContain("n1 = number(value: 5) @ 40,20 [locked]");
    expect(printed).toContain("n2 = number(value: 9)");
    expect(printed).not.toContain("n2 = number(value: 9) [locked]");
    const reparsed = parseGraph(printed);
    expect("graph" in reparsed).toBe(true);
    if ("graph" in reparsed) {
      expect(reparsed.graph.nodes.find((n) => n.id === "n1")?.locked).toBe(true);
      expect(reparsed.graph.nodes.find((n) => n.id === "n2")?.locked).toBeUndefined();
    }
  });

  it("round-trips [group:Name] alongside [locked] in either order", () => {
    const g = {
      nodes: [
        { id: "n1", type: "number", params: { value: 5 }, at: { x: 40, y: 20 }, group: "Facade", locked: true },
        { id: "n2", type: "number", params: { value: 9 }, group: "Grid" },
      ],
      wires: [],
    };
    const printed = printGraph(g);
    expect(printed).toContain("[group:Facade] [locked]");
    expect(printed).toContain("[group:Grid]");
    const reparsed = parseGraph("n1 = number(value: 5) @ 40,20 [locked] [group:Facade]\nn2 = number(value: 9) [group:Grid]");
    expect("graph" in reparsed).toBe(true);
    if ("graph" in reparsed) {
      expect(reparsed.graph.nodes.find((n) => n.id === "n1")?.locked).toBe(true);
      expect(reparsed.graph.nodes.find((n) => n.id === "n1")?.group).toBe("Facade");
      expect(reparsed.graph.nodes.find((n) => n.id === "n2")?.group).toBe("Grid");
    }
  });
});
