import { describe, expect, it } from "vitest";
import {
  graphParameters,
  parameterChanges,
  reconcilePlacedValues,
  redeclareParameters,
  withoutRemovedOverrides,
} from "./componentRedeclare";
import { captureEdit } from "./blockEdit";
import { declaredParameters } from "./component";
import { makeBlockRefFields, type BlockDefinition } from "./block";
import { DEFAULT_APPEARANCE, type BlockRefEntity } from "./entity";
import { pt } from "../geometry/vec";
import type { NodeGraph, NodeInstance } from "../graph/nodeGraph";
import { doorComponent } from "./__fixtures__/doorComponent";

/**
 * §17.6 — the rules `redeclareParameters` applies when a component's graph is
 * replaced, one at a time and without a shell. `componentRedeclareBclose.test.ts`
 * beside `BCLOSE` drives the same rules through the real commands.
 */

const door = doorComponent;
const withNodes = (def: BlockDefinition, nodes: NodeInstance[]): NodeGraph => ({
  nodes,
  wires: def.graph!.wires.filter(
    (w) => nodes.some((n) => n.id === w.from.node) && nodes.some((n) => n.id === w.to.node),
  ),
});
const setValue = (g: NodeGraph, id: string, params: Record<string, number | string | boolean>): NodeGraph => ({
  nodes: g.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, ...params } } : n)),
  wires: g.wires,
});

describe("defaults follow the graph", () => {
  it("⚠⚠ a value changed in the graph IS the new default — the 36 → 50 case", () => {
    const def = door();
    const after = redeclareParameters(def, setValue(def.graph!, "n1", { value: 50 }));
    expect(after.params!["n1.value"]).toBe(50);
    // and nothing else moved
    expect(after.params).toEqual({ ...def.params, "n1.value": 50 });
  });

  it("captureEdit is where it happens, and only for a component", () => {
    const def = door();
    const after = captureEdit(def, [], setValue(def.graph!, "n1", { value: 50 }));
    expect(after.params!["n1.value"]).toBe(50);
  });
});

describe("⚠⚠ a parameter's identity is its node's id AND type", () => {
  it("a node deleted and replaced by another TYPE under the same id is a NEW parameter", () => {
    // `NODEADD` reuses the lowest free `n<k>`. The gate `n6` deleted and another
    // node added in its place gets `n6` back. The fixture gives the newcomer a
    // param spelled `on` too, so the KEY is identical on both sides and only
    // the type tells them apart — "Swing" must not name the stranger.
    const def = door({ paramSchema: { "n6.on": { name: "Swing", visible: true } } });
    const nodes = def.graph!.nodes.map((n) =>
      n.id === "n6" ? { id: "n6", type: "number", params: { on: 1 } } : n,
    );
    const after = redeclareParameters(def, withNodes(def, nodes));
    expect(after.paramSchema?.["n6.on"]).toBeUndefined();
    const changes = parameterChanges(def, after);
    expect(changes.removed.map((p) => p.id)).toContain("n6.on");
    expect(changes.added.map((p) => p.id)).toContain("n6.on");
  });

  it("the same type under the same id is the SAME parameter, and keeps its presentation", () => {
    const def = door({ paramSchema: { "n1.value": { name: "Width" } } });
    const after = redeclareParameters(def, setValue(def.graph!, "n1", { value: 40 }));
    expect(after.paramSchema).toEqual({ "n1.value": { name: "Width" } });
    expect(parameterChanges(def, after)).toEqual({
      added: [],
      removed: [],
      defaultOutsideRange: [],
      configurations: [],
      undeclared: [],
      formulasCleared: [],
    });
  });
});

describe("⚠ declared ORDER", () => {
  it("kept parameters keep their order even when the graph lists their nodes differently; new ones follow", () => {
    const def = door();
    const reversed = [...def.graph!.nodes].reverse();
    const after = redeclareParameters(def, {
      nodes: [{ id: "n9", type: "number", params: { value: 1 } }, ...reversed],
      wires: def.graph!.wires,
    });
    expect(Object.keys(after.params!)).toEqual([...Object.keys(def.params!), "n9.value"]);
  });
});

describe("new parameters", () => {
  it("⚠ arrive under the owner's rule: a number shown, anything else hidden", () => {
    const def = door();
    const after = redeclareParameters(def, {
      nodes: [
        ...def.graph!.nodes,
        { id: "n9", type: "number", params: { value: 1 } },
        { id: "n10", type: "gate", params: {} },
      ],
      wires: def.graph!.wires,
    });
    const byId = new Map(declaredParameters(after).map((p) => [p.id, p]));
    expect(byId.get("n9.value")!.visible).toBe(true);
    // A gate's `on` comes from the node TYPE's default — nobody typed it.
    expect(byId.get("n10.on")!.default).toBe(true);
    expect(byId.get("n10.on")!.visible).toBe(false);
  });

  it("graphParameters includes a node type's defaults", () => {
    expect(graphParameters({ nodes: [{ id: "n1", type: "number", params: {} }], wires: [] })).toEqual({
      "n1.value": 0,
    });
  });
});

describe("removed parameters", () => {
  it("go from params, from paramSchema, and from every configuration — which keeps its name", () => {
    const def = door({
      paramSchema: { "n2.value": { name: "Height" } },
      configurations: [
        { name: "Tall", params: { "n2.value": 96 } },
        { name: "Wide", params: { "n1.value": 48, "n2.value": 90 } },
      ],
    });
    const after = redeclareParameters(def, withNodes(def, def.graph!.nodes.filter((n) => n.id !== "n2")));
    expect("n2.value" in after.params!).toBe(false);
    expect(after.paramSchema).toBeUndefined();
    expect(after.configurations).toEqual([
      { name: "Tall", params: {} },
      { name: "Wide", params: { "n1.value": 48 } },
    ]);
    const changes = parameterChanges(def, after);
    // Labelled by the name the drafter KNEW, which is only on the old side.
    expect(changes.removed.map((p) => p.name)).toEqual(["Height"]);
    expect(changes.configurations).toEqual(["Tall", "Wide"]);
  });

  it("⚠ a node type this build does not know keeps every key it had (§17.8)", () => {
    const def: BlockDefinition = {
      ...door(),
      graph: { nodes: [{ id: "f1", type: "voronoi", params: {} }], wires: [] },
      params: { "f1.cells": 12 },
    };
    const after = redeclareParameters(def, { nodes: [{ id: "f1", type: "voronoi", params: {} }], wires: [] });
    expect(after.params).toEqual({ "f1.cells": 12 });
  });
});

describe("⚠⚠ an instance's values for REMOVED parameters", () => {
  const ref = (params?: Record<string, number | string | boolean>): BlockRefEntity => ({
    id: "r",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields("Door", pt(0, 0), params ? { params } : {}),
  });

  it("are dropped, and only those", () => {
    const next = withoutRemovedOverrides(ref({ "n2.value": 90, "n1.value": 40 }), new Set(["n2.value"]));
    expect(next!.params).toEqual({ "n1.value": 40 });
  });

  it("⚠ a key the definition never declared — a newer build's — is not this edit's to remove", () => {
    const next = withoutRemovedOverrides(ref({ "n2.value": 90, "z9.future": 1 }), new Set(["n2.value"]));
    expect(next!.params).toEqual({ "z9.future": 1 });
  });

  it("an instance left with none has no params field at all", () => {
    const next = withoutRemovedOverrides(ref({ "n2.value": 90 }), new Set(["n2.value"]));
    expect(next).not.toBeNull();
    expect("params" in next!).toBe(false);
  });

  it("an instance holding none is untouched — null, so nothing is written", () => {
    expect(withoutRemovedOverrides(ref({ "n1.value": 40 }), new Set(["n2.value"]))).toBeNull();
    expect(withoutRemovedOverrides(ref(), new Set(["n2.value"]))).toBeNull();
  });
});

describe("a default outside a KEPT range", () => {
  it("is reported, and neither the default nor the range is changed", () => {
    const range = { min: 24, max: 48 };
    const def = door({ paramSchema: { "n1.value": { range } } });
    const after = redeclareParameters(def, setValue(def.graph!, "n1", { value: 50 }));
    expect(after.params!["n1.value"]).toBe(50);
    expect(after.paramSchema!["n1.value"].range).toEqual(range);
    expect(parameterChanges(def, after).defaultOutsideRange.map((p) => p.id)).toEqual(["n1.value"]);
  });

  it("⚠ below the smallest counts too, and inside does not", () => {
    const def = door({ paramSchema: { "n1.value": { range: { min: 24, max: 48 } } } });
    const low = redeclareParameters(def, setValue(def.graph!, "n1", { value: 10 }));
    expect(parameterChanges(def, low).defaultOutsideRange).toHaveLength(1);
    const high = redeclareParameters(def, setValue(def.graph!, "n1", { value: 48 }));
    expect(parameterChanges(def, high).defaultOutsideRange).toHaveLength(0);
    const lowEdge = redeclareParameters(def, setValue(def.graph!, "n1", { value: 24 }));
    expect(parameterChanges(def, lowEdge).defaultOutsideRange).toHaveLength(0);
  });
});

describe("reconcilePlacedValues — what a block edit's tab writes back for placed components", () => {
  // `componentRedeclareBclose.test.ts` drives the two-tab case through BEDIT and
  // BCLOSE; these are the two boundaries of the second rule, one at a time.
  const ref = (id: string, defId: string, params?: Record<string, number>): BlockRefEntity => ({
    id,
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields(defId, pt(0, 0), params ? { params } : {}),
  });
  const plain: BlockDefinition = { id: "Plain", name: "Plain", basePoint: pt(0, 0), entities: [] };
  const lookup = (id: string) => (id === "Door" ? door() : id === "Plain" ? plain : undefined);

  it("⚠ a key the component never declared, which the host still carries, is kept — a newer build's (§17.8)", () => {
    const w = ref("w1", "Door", { "zz.future": 7, "n1.value": 40 });
    const [out] = reconcilePlacedValues([w], [w], [w], lookup);
    expect((out as BlockRefEntity).params).toEqual({ "zz.future": 7, "n1.value": 40 });
  });

  it("⚠ a reference to a PLAIN block is not touched — it has no parameters to have removed", () => {
    const made = ref("p1", "Plain", { anything: 1 });
    const [out] = reconcilePlacedValues([made], [], [], lookup);
    expect(out).toBe(made);
  });
});
