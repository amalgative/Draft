import { describe, expect, it } from "vitest";
import { createDrawing } from "../engine/scene/drawing";
import { deserialize, serialize } from "./amdr";
import { DEFAULT_APPEARANCE, makeLine, type LineEntity } from "../engine/scene/entity";
import { componentContents } from "../engine/scene/component";
import type { Constraint2D } from "../engine/constraints/types";
import { makeBlockRefFields, type BlockDefinition } from "../engine/scene/block";
import { pt } from "../engine/geometry/vec";
import type { NodeGraph } from "../engine/graph/nodeGraph";

/**
 * §17.6 through the FILE — a component definition's graph and declared
 * parameters, and a reference's per-instance values.
 *
 * ⚠⚠ **Why this exists beside `adoptFromCoverage.test.ts`, which already
 * serializes a component and compares the result.**
 *
 * That gate compares **two serializations**, which is exactly right for the
 * question it asks — does `adoptFrom` carry everything `serialize` writes — and
 * structurally blind to a field dropped from `serialize` ITSELF: the field then
 * vanishes from both sides and the two documents still match. A mutant that
 * stopped writing a definition's declared parameters survived it, and the one
 * that stopped writing the GRAPH was killed only by accident, because a cached
 * bounds happened to differ once the reference drew something else.
 *
 * So every assertion here is against the ORIGINAL OBJECTS rather than against
 * another serialization. **A round trip compared to itself is a tautology**; the
 * only thing that catches a writer losing a field is comparing what came back to
 * what went in.
 */

const graph = (): NodeGraph => ({
  nodes: [
    { id: "n1", type: "number", params: { value: 5 } },
    { id: "n2", type: "point", params: {} },
    { id: "n3", type: "circle", params: {} },
  ],
  wires: [
    { from: { node: "n1", socket: "value" }, to: { node: "n2", socket: "x" } },
    { from: { node: "n2", socket: "point" }, to: { node: "n3", socket: "centre" } },
    { from: { node: "n1", socket: "value" }, to: { node: "n3", socket: "radius" } },
  ],
});

const component = (over: Partial<BlockDefinition> = {}): BlockDefinition => ({
  id: "Ring",
  name: "Ring",
  basePoint: pt(0, 0),
  entities: [makeLine("r1", pt(0, 0), pt(1, 0), "0")],
  graph: graph(),
  params: { "n1.value": 5 },
  ...over,
});

/** Save and load, through JSON, as a real file would. */
function roundTrip(build: (d: ReturnType<typeof createDrawing>) => void) {
  const source = createDrawing();
  build(source);
  const onDisk = JSON.parse(JSON.stringify(serialize(source)));
  // ⚠ Through `adoptFrom` as well, which is the third step `file.open` takes
  // and the seam this repository has lost fields at before. A test that stopped
  // at `deserialize` would be checking a different `Drawing` from the one the
  // app goes on using.
  const { drawing: loaded } = deserialize(onDisk, "target");
  const target = createDrawing();
  target.adoptFrom(loaded);
  return target;
}

describe("a component definition survives the file", () => {
  it("keeps its graph — every node, every wire, every parameter", () => {
    const back = roundTrip((d) => d.setBlock(component()));
    const def = back.block("Ring")!;
    expect(def.graph).toEqual(graph());
  });

  it("keeps its DECLARED parameters", () => {
    const back = roundTrip((d) => d.setBlock(component({ params: { "n1.value": 5, "n3.k": true } })));
    expect(back.block("Ring")!.params).toEqual({ "n1.value": 5, "n3.k": true });
  });

  it("⚠ an ordinary block is still an ordinary block", () => {
    // The sparseness claim: a §7.4 definition writes nothing about nodes, so no
    // existing drawing changes shape, and none comes back pretending to be one.
    const back = roundTrip((d) =>
      d.setBlock(component({ id: "Door", name: "Door", graph: undefined, params: undefined })),
    );
    const def = back.block("Door")!;
    expect(def.graph).toBeUndefined();
    expect(def.params).toBeUndefined();
  });

  it("⚠⚠ keeps a node type this build has never heard of", () => {
    // §17.8's rule, one level up. A component authored by a newer build must
    // come back out intact rather than losing the node it could not run.
    const future: NodeGraph = {
      nodes: [{ id: "n1", type: "voronoi", params: { cells: 12 } }],
      wires: [],
    };
    const back = roundTrip((d) => d.setBlock(component({ graph: future })));
    expect(back.block("Ring")!.graph).toEqual(future);
  });

  it("⚠ drops a wire naming a node that is not there", () => {
    // Stricter than "keep the row", and the same call the drawing's own reader
    // makes: the evaluator treats a dangling input as UNWIRED and would author
    // different geometry silently rather than failing.
    const dangling: NodeGraph = {
      nodes: [{ id: "n1", type: "number", params: {} }],
      wires: [{ from: { node: "n1", socket: "value" }, to: { node: "gone", socket: "x" } }],
    };
    const back = roundTrip((d) => d.setBlock(component({ graph: dangling })));
    expect(back.block("Ring")!.graph!.wires).toEqual([]);
    expect(back.block("Ring")!.graph!.nodes).toHaveLength(1);
  });
});

describe("a component's NAMED CONFIGURATIONS survive the file", () => {
  const states = [
    { name: "Wide", params: { "n1.value": 20, "g.on": true } },
    { name: "Hidden", params: { "n1.value": 5, "g.on": false } },
  ];

  it("keeps every state, in order, with its values", () => {
    const back = roundTrip((d) => d.setBlock(component({ configurations: states })));
    expect(back.block("Ring")!.configurations).toEqual(states);
  });

  it("⚠ a definition with none writes nothing about states", () => {
    const back = roundTrip((d) => d.setBlock(component()));
    expect(back.block("Ring")!.configurations).toBeUndefined();
  });

  it("⚠⚠ a booleans state survives as a BOOLEAN, not as a string", () => {
    // The visibility half of the feature is a boolean parameter, and a reader
    // that coerced it would leave a gate permanently open — `Boolean("false")`
    // is true, which is exactly the kind of silently-wrong this file exists for.
    const back = roundTrip((d) => d.setBlock(component({ configurations: states })));
    expect(back.block("Ring")!.configurations![1].params["g.on"]).toBe(false);
  });
});

describe("`.amsys` §3.1's parameter PRESENTATION survives the file", () => {
  /**
   * ⚠⚠ Compared to the ORIGINAL OBJECT, for this file's reason: a field the
   * writer dropped would vanish from both sides of a serialize-vs-serialize
   * comparison. And every field is set at once, because a whitelist copier
   * that forgot ONE of them is the defect "a spread in a transform is a
   * whitelist" names — a test setting only `name` would pass it.
   */
  const schema = {
    "n1.value": { name: "Radius", visible: true, range: { min: 1, max: 40 }, kind: "length" },
    // Hidden, and a range with ONE end — each field on its own. ⚠ And a KIND
    // this build does not honour (§3.1's `area`, a newer build's): kept, so
    // the build that wrote it gets it back.
    "n2.value": { visible: false, range: { max: 9 }, kind: "area" },
    "n3.k": { name: "Flag" },
    // ⚠ §3.1's FORMULA, stored by id — the fifth field `copyParamSchema`
    // names, and a whitelist drops the one it does not.
    "n4.value": { name: "Diameter", formula: "2 * n1.value" },
  };

  it("keeps every name, every visibility, both ends of every range and every kind", () => {
    const back = roundTrip((d) => d.setBlock(component({ paramSchema: schema })));
    expect(back.block("Ring")!.paramSchema).toEqual(schema);
  });

  it("⚠ keeps a `visible: false` — the falsy value a sparse writer is likeliest to drop", () => {
    const back = roundTrip((d) => d.setBlock(component({ paramSchema: { "n1.value": { visible: false } } })));
    expect(back.block("Ring")!.paramSchema).toEqual({ "n1.value": { visible: false } });
  });

  it("⚠ a definition with none writes nothing about it", () => {
    const back = roundTrip((d) => d.setBlock(component()));
    expect("paramSchema" in back.block("Ring")!).toBe(false);
  });

  it("⚠⚠ keeps a formula as WRITTEN, even one that no longer works", () => {
    // ⚠ Not parsed on the way in or out: a formula naming a parameter that is
    // gone is the drafter's to see and fix (COMPPARAM says why), not the
    // reader's to throw away.
    const odd = { "n1.value": { formula: "(n9.value + 1)'  * 2" } };
    const back = roundTrip((d) => d.setBlock(component({ paramSchema: odd })));
    expect(back.block("Ring")!.paramSchema).toEqual(odd);
  });

  it("⚠ a DAMAGED formula costs the formula, never the rest of its entry", () => {
    const source = createDrawing();
    source.setBlock(component({ paramSchema: { "n1.value": { name: "Radius", formula: "2" } } }));
    const onDisk = JSON.parse(JSON.stringify(serialize(source)));
    onDisk.blocks[0].paramSchema["n1.value"].formula = 42;
    const { drawing } = deserialize(onDisk, "target");
    expect(drawing.block("Ring")!.paramSchema).toEqual({ "n1.value": { name: "Radius" } });
  });

  it("⚠⚠ a DAMAGED entry costs that entry, never its neighbours or the drawing", () => {
    const source = createDrawing();
    source.setBlock(component({ paramSchema: { "n1.value": { name: "Radius" } } }));
    const onDisk = JSON.parse(JSON.stringify(serialize(source)));
    onDisk.blocks[0].paramSchema["n2.value"] = { name: 7, visible: "yes", range: "wide" };
    onDisk.blocks[0].paramSchema["n3.k"] = "not an object";
    const { drawing } = deserialize(onDisk, "target");
    const def = drawing.block("Ring")!;
    expect(def.paramSchema).toEqual({ "n1.value": { name: "Radius" } });
    // The definition itself came through whole.
    expect(def.graph).toEqual(graph());
  });
});

describe("`.amsys` §3.1's AUTHORED list survives the file", () => {
  it("keeps `explicitParams`, and the list it governs, in declared order", () => {
    const back = roundTrip((d) =>
      d.setBlock(component({ params: { "n3.k": true, "n1.value": 5 }, explicitParams: true })),
    );
    const def = back.block("Ring")!;
    expect(def.explicitParams).toBe(true);
    expect(Object.keys(def.params!)).toEqual(["n3.k", "n1.value"]);
  });

  it("⚠⚠ keeps an EMPTY authored list as authored — the case a sparse `params` writer loses", () => {
    const back = roundTrip((d) => d.setBlock(component({ params: {}, explicitParams: true })));
    const def = back.block("Ring")!;
    expect(def.explicitParams).toBe(true);
    expect(Object.keys(def.params ?? {})).toEqual([]);
  });

  it("⚠ a definition with no authored list writes nothing about it", () => {
    const source = createDrawing();
    source.setBlock(component());
    expect(JSON.stringify(serialize(source))).not.toContain("explicitParams");
    expect("explicitParams" in roundTrip((d) => d.setBlock(component())).block("Ring")!).toBe(false);
  });

  it("⚠ a DAMAGED flag reads as absent — the derived rule — and costs nothing else", () => {
    const source = createDrawing();
    source.setBlock(component({ explicitParams: true }));
    const onDisk = JSON.parse(JSON.stringify(serialize(source)));
    onDisk.blocks[0].explicitParams = "yes";
    const { drawing } = deserialize(onDisk, "target");
    const def = drawing.block("Ring")!;
    expect(def.explicitParams).toBeUndefined();
    expect(def.params).toEqual({ "n1.value": 5 });
  });
});

describe("§7.4's ALIGNMENT flag survives the file", () => {
  it("keeps it, on an ORDINARY block as well as a component", () => {
    const back = roundTrip((d) => {
      d.setBlock(component({ aligns: true }));
      d.setBlock(
        component({ id: "Door", name: "Door", graph: undefined, params: undefined, aligns: true }),
      );
    });
    expect(back.block("Ring")!.aligns).toBe(true);
    expect(back.block("Door")!.aligns).toBe(true);
  });

  it("⚠ and a definition that does not align writes nothing about it", () => {
    // Sparse, so a drawing that has never heard of alignment is byte-identical
    // to what it was before the field existed.
    const back = roundTrip((d) => d.setBlock(component()));
    expect("aligns" in back.block("Ring")!).toBe(false);
  });
});

describe("a component REFERENCE survives the file", () => {
  it("keeps the STATE it is on, by name", () => {
    const back = roundTrip((d) => {
      d.setBlock(component({ configurations: [{ name: "Wide", params: { "n1.value": 20 } }] }));
      d.add({
        id: "ref1",
        layerId: "0",
        ...DEFAULT_APPEARANCE,
        ...makeBlockRefFields("Ring", pt(0, 0)),
        state: "Wide",
      });
    });
    const ref = [...back.modelSpace().all()].find((e) => e.type === "blockref")!;
    expect((ref as { state?: string }).state).toBe("Wide");
  });

  it("⚠⚠ and keeps a state name the definition no longer has", () => {
    // §17.8's rule again: the instance falls back to the declared defaults and
    // KEEPS the name, so a definition that regains the configuration puts every
    // instance back on it — and a file from a newer build comes back intact.
    const back = roundTrip((d) => {
      d.setBlock(component());
      d.add({
        id: "ref1",
        layerId: "0",
        ...DEFAULT_APPEARANCE,
        ...makeBlockRefFields("Ring", pt(0, 0)),
        state: "FromTheFuture",
      });
    });
    const ref = [...back.modelSpace().all()].find((e) => e.type === "blockref")!;
    expect((ref as { state?: string }).state).toBe("FromTheFuture");
  });

  it("keeps its per-instance parameter values", () => {
    const back = roundTrip((d) => {
      d.setBlock(component());
      d.add({
        id: "ref1",
        layerId: "0",
        ...DEFAULT_APPEARANCE,
        ...makeBlockRefFields("Ring", pt(20, 20), { params: { "n1.value": 9 } }),
      });
    });
    const ref = [...back.modelSpace().all()].find((e) => e.type === "blockref")!;
    expect((ref as { params?: Record<string, unknown> }).params).toEqual({ "n1.value": 9 });
  });

  it("⚠⚠ keeps a key the definition does not declare", () => {
    // It is ignored when the component is evaluated and it is NOT dropped on
    // the way through — the two halves of §17.8's rule, and the reason a file
    // written by a newer build can be opened here and saved without loss.
    const back = roundTrip((d) => {
      d.setBlock(component());
      d.add({
        id: "ref1",
        layerId: "0",
        ...DEFAULT_APPEARANCE,
        ...makeBlockRefFields("Ring", pt(0, 0), { params: { "n9.unknown": 3 } }),
      });
    });
    const ref = [...back.modelSpace().all()].find((e) => e.type === "blockref")!;
    expect((ref as { params?: Record<string, unknown> }).params).toEqual({ "n9.unknown": 3 });
  });

  it("⚠ an ordinary reference carries no parameter map at all", () => {
    const back = roundTrip((d) => {
      d.setBlock(component({ id: "Door", name: "Door", graph: undefined, params: undefined }));
      d.add({
        id: "ref1",
        layerId: "0",
        ...DEFAULT_APPEARANCE,
        ...makeBlockRefFields("Door", pt(0, 0)),
      });
    });
    const ref = [...back.modelSpace().all()].find((e) => e.type === "blockref")!;
    expect("params" in ref).toBe(false);
  });
});

describe("2D-constrained block definitions survive the file", () => {
  it("round-trips constraints on BlockDefinition cleanly and keeps ordinary blocks sparse", () => {
    const line = makeLine("l1", pt(0, 0), pt(10, 0), "0");
    const constraints: Constraint2D[] = [
      { id: "c1", kind: "fix", point: { entityId: "l1", part: "start" }, x: 0, y: 0 },
      { id: "c2", kind: "horizontal", a: { entityId: "l1", part: "start" }, b: { entityId: "l1", part: "end" } },
      { id: "c3", kind: "distance", a: { entityId: "l1", part: "start" }, b: { entityId: "l1", part: "end" }, value: 10, parameterId: "Length" },
    ];
    const source = createDrawing();
    source.setBlock({
      id: "Rod",
      name: "Rod",
      basePoint: pt(0, 0),
      entities: [line],
      constraints,
      params: { Length: 10 },
      paramSchema: { Length: { name: "Length", kind: "length" } },
      configurations: [{ name: "Long", params: { Length: 24 } }],
    });
    source.setBlock(component({ id: "Plain", name: "Plain", graph: undefined, params: undefined }));

    const disk = JSON.parse(JSON.stringify(serialize(source)));
    expect("constraints" in disk.blocks[1]).toBe(false);

    const { drawing: back } = deserialize(disk, "target");
    const rod = back.block("Rod")!;
    expect(rod.constraints).toEqual(constraints);
    expect("constraints" in back.block("Plain")!).toBe(false);

    const flexed = componentContents(rod, { params: { Length: 18 } });
    expect((flexed[0] as LineEntity).b.x).toBeCloseTo(18, 4);
    const cfg = componentContents(rod, { state: "Long" });
    expect((cfg[0] as LineEntity).b.x).toBeCloseTo(24, 4);
  });
});
