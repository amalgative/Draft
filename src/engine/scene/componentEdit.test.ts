import { describe, expect, it } from "vitest";
import { captureEdit } from "./blockEdit";
import { makeLine } from "./entity";
import { pt } from "../geometry/vec";
import type { BlockDefinition } from "./block";
import type { NodeGraph } from "../graph/nodeGraph";

/**
 * §17.6's components, edited and written back.
 *
 * ⚠⚠ **Promoting a graph was a ONE-WAY DOOR until 2026-09-02.** `NODEPROMOTE`
 * moved a graph into a definition and nothing could open it again — the data was
 * all there and there was no route to it, so a drafter wanting a change had to
 * delete the component and build the graph a second time. Everything here is
 * about the way back.
 */
const graph = (value: number): NodeGraph => ({
  nodes: [{ id: "n1", type: "number", params: { value } }],
  wires: [],
});

const component = (over: Partial<BlockDefinition> = {}): BlockDefinition => ({
  id: "Ring",
  name: "Ring",
  basePoint: pt(0, 0),
  entities: [makeLine("r1", pt(0, 0), pt(1, 0), "0")],
  graph: graph(5),
  params: { "n1.value": 5 },
  ...over,
});

describe("writing a component back out of its edit tab", () => {
  it("⚠⚠ carries the EDITED graph, which is what the tab is for", () => {
    const after = captureEdit(component(), [], graph(42));
    expect(after.graph).toEqual(graph(42));
  });

  it("keeps everything else the definition had", () => {
    const before = component({ configurations: [{ name: "Wide", params: { "n1.value": 9 } }] });
    const after = captureEdit(before, [makeLine("x", pt(0, 0), pt(2, 0), "0")], graph(42));
    expect(after.name).toBe("Ring");
    // ⚠⚠ This line PINNED THE DEFECT until 2026-09-23: it expected the
    // promoted default, 5, beside a graph that said 42 — and `effectiveParams`
    // then drew 5. The default now follows the graph (`redeclareParameters`).
    expect(after.params).toEqual({ "n1.value": 42 });
    expect(after.configurations).toEqual(before.configurations);
    expect(after.entities.map((e) => e.id)).toEqual(["x"]);
  });

  it("⚠ falls back to the definition's own graph when none is supplied", () => {
    // Every existing caller passes two arguments, and a component written back
    // by one of those must not lose its graph.
    expect(captureEdit(component(), []).graph).toEqual(graph(5));
  });

  /**
   * ⚠⚠ An ORDINARY block must NOT acquire a graph.
   *
   * `componentContents` decides what a definition draws by whether `graph`
   * exists. An empty one arriving from a tab that happened to have no nodes
   * would turn every plain §7.4 block into a component that draws NOTHING — its
   * stored entities would stop being read the moment the field appeared.
   */
  /**
   * ⚠ Built WITHOUT the key rather than with `graph: undefined`, which is what
   * `BLOCK` actually produces. Spreading `{ graph: undefined }` puts the key
   * there with an undefined value, so `"graph" in` is true before `captureEdit`
   * is even called — my first version of these two tests failed on the fixture
   * and read as a defect in the code.
   */
  const plain = (): BlockDefinition => ({
    id: "Door",
    name: "Door",
    basePoint: pt(0, 0),
    entities: [makeLine("d1", pt(0, 0), pt(3, 0), "0")],
  });

  it("⚠⚠ leaves a plain block plain, even handed an empty graph", () => {
    const after = captureEdit(plain(), plain().entities, { nodes: [], wires: [] });
    expect("graph" in after).toBe(false);
    expect(after.entities).toHaveLength(1);
  });

  it("⚠ and does not turn one into a component when handed a REAL graph either", () => {
    // The tab cannot promote by accident. `NODEPROMOTE` is the only door that
    // gives a definition a graph, and it asks for a name first.
    expect("graph" in captureEdit(plain(), plain().entities, graph(7))).toBe(false);
  });
});
